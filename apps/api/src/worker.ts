import { mailerFrom, startBackground } from "./background";
import { loadConfig } from "./config";
import { openPostgres } from "./db/postgres";
import { JobRunner } from "./jobs/runner";
import { startTelemetry } from "./telemetry";

/**
 * A worker process (B-07, JOBS_MODE=worker): takes jobs from the shared queue in PostgreSQL, delivers the
 * email outbox and runs the retention sweep. Run as many as needed, beside any number of servers.
 */
async function main(): Promise<void> {
  process.env.SPARK_PROCESS = "worker";
  const config = loadConfig();
  const telemetry = startTelemetry({
    serviceName: config.OTEL_SERVICE_NAME ?? "spark-worker",
    endpoint: config.OTEL_EXPORTER_OTLP_ENDPOINT,
    sampleRatio: config.OTEL_TRACES_SAMPLER_ARG,
  });
  if (!config.DATABASE_URL)
    throw new Error("A worker needs DATABASE_URL: the queue is shared in PostgreSQL.");
  const log = {
    info: (obj: object, msg: string) => console.warn(JSON.stringify({ level: 30, msg, ...obj })),
    error: (obj: object, msg: string) => console.error(JSON.stringify({ level: 50, msg, ...obj })),
  };
  const database = openPostgres(config.DATABASE_URL, {
    assumeRole: config.DB_ASSUME_ROLE === "true",
    onError: (err) => log.error({ err: err.message }, "database connection error"),
  });
  const runner = new JobRunner(database, { concurrency: config.JOB_CONCURRENCY, runsJobs: true });
  const stop = startBackground(database, mailerFrom(config), log);
  runner.notify();
  log.info({ worker: runner.workerId, concurrency: config.JOB_CONCURRENCY }, "worker started");
  const close = async () => {
    stop();
    await runner.close();
    await database.close();
    await telemetry?.shutdown();
    process.exit(0);
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
