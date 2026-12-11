import { eq, inArray } from "drizzle-orm";
import { hostname } from "node:os";
import { Worker } from "node:worker_threads";
import { withTenant, type Database } from "../db/database";
import { jobs } from "../db/schema";
import type { JobMessage, WorkerReply } from "./job-worker";
import { traced } from "../telemetry";

export interface JobSpec {
  id: string;
  tenantId: string;
  message: JobMessage;
}

export interface JobRunnerOptions {
  /** Jobs this process runs at the same time (each in its own worker thread). */
  concurrency?: number;
  /** A job still running after this long is stopped and fails with TIMEOUT. */
  timeoutMs?: number;
  /** How often the queue is checked when nothing told the runner about a new job. */
  pollMs?: number;
  /**
   * false: this process only adds jobs to the queue, and a separate worker process runs them
   * (JOBS_MODE=worker). Default true: the process runs jobs itself.
   */
  runsJobs?: boolean;
  /** Recorded on each job it takes, to tell which process ran it. */
  workerId?: string;
}

/** How often a runner tells the database its jobs are still alive. */
export const HEARTBEAT_MS = 15_000;
/** A running job without a heartbeat for this long stopped with its process. */
export const HEARTBEAT_STALE_MS = 2 * 60_000;
/** A queued job nobody took in this long: no runner is working. */
export const QUEUED_STALE_MS = 10 * 60_000;

/** Where the worker's code is: the TypeScript source in development and tests, the bundle in production. */
function workerEntry(): { url: URL; execArgv: string[] } {
  const here = import.meta.url;
  return here.endsWith(".ts")
    ? { url: new URL("./job-worker.ts", here), execArgv: ["--import", "tsx"] }
    : { url: new URL("./job-worker.mjs", here), execArgv: [] };
}

type Outcome = { result?: unknown; error?: { code: string; message: string } };

/**
 * Background jobs (B-07). The queue is the `jobs` table: any number of server or worker processes take
 * queued jobs with SKIP LOCKED (`app_jobs_claim`), run each in a worker thread, report progress and a
 * heartbeat under the job's company, and write the result or the error. A process that stops leaves its jobs
 * without a heartbeat; they are then reported as interrupted (see `jobDto`). On a clean shutdown its running
 * jobs go back to the queue, for another process to take.
 */
export class JobRunner {
  private readonly active = new Map<string, { worker: Worker; tenantId: string }>();
  private readonly concurrency: number;
  private readonly timeoutMs: number;
  private readonly pollMs: number;
  readonly runsJobs: boolean;
  readonly workerId: string;
  private closed = false;
  private polling: Promise<void> | null = null;
  private again = false;
  private timers: NodeJS.Timeout[] = [];
  private idleWaiters: (() => void)[] = [];

  constructor(
    private readonly database: Database,
    options: JobRunnerOptions = {},
  ) {
    this.concurrency = Math.max(1, options.concurrency ?? 1);
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.pollMs = options.pollMs ?? 2_000;
    this.runsJobs = options.runsJobs ?? true;
    this.workerId = options.workerId ?? `${hostname()}:${process.pid}`;
    if (this.runsJobs) {
      this.timers.push(setInterval(() => this.notify(), this.pollMs));
      this.timers.push(setInterval(() => void this.beat(), HEARTBEAT_MS));
      for (const t of this.timers) t.unref();
    }
  }

  /** A job was committed to the queue: look for work now rather than at the next check. */
  notify(): void {
    if (!this.runsJobs || this.closed) return;
    if (this.polling) {
      this.again = true;
      return;
    }
    this.polling = this.poll().finally(() => {
      this.polling = null;
      if (this.again) {
        this.again = false;
        this.notify();
      }
      this.notifyIdle();
    });
  }

  /** Resolves when this process has nothing running and found nothing to take (tests). */
  idle(): Promise<void> {
    if (!this.polling && this.active.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const t of this.timers) clearInterval(t);
    await this.polling;
    const running = [...this.active.entries()];
    await Promise.all(running.map(([, a]) => a.worker.terminate()));
    // back to the queue: another process takes them (or this one, after a restart)
    for (const [id, a] of running) {
      await withTenant(this.database, a.tenantId, (t) =>
        t
          .update(jobs)
          .set({ status: "queued", progress: 0, worker: null, startedAt: null })
          .where(eq(jobs.id, id)),
      ).catch(() => undefined);
    }
    this.active.clear();
    this.notifyIdle();
  }

  private notifyIdle() {
    if (this.polling || this.active.size > 0) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const w of waiters) w();
  }

  private async poll(): Promise<void> {
    try {
      while (!this.closed && this.active.size < this.concurrency) {
        const rows = await this.database.queryRaw<{ id: string; tenant_id: string; payload: unknown }>(
          "select id, tenant_id, payload from app_jobs_claim($1, $2)",
          [this.workerId, this.concurrency - this.active.size],
        );
        if (rows.length === 0) break;
        for (const r of rows) {
          const payload = typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload;
          this.start({ id: r.id, tenantId: r.tenant_id, message: payload as JobMessage });
        }
      }
    } catch {
      // the database is not reachable now: the next check tries again
    }
  }

  /** Tells the database the jobs of this process are alive. */
  private async beat(): Promise<void> {
    const byTenant = new Map<string, string[]>();
    for (const [id, a] of this.active) byTenant.set(a.tenantId, [...(byTenant.get(a.tenantId) ?? []), id]);
    for (const [tenantId, ids] of byTenant) {
      await withTenant(this.database, tenantId, (t) =>
        t.update(jobs).set({ heartbeatAt: new Date() }).where(inArray(jobs.id, ids)),
      ).catch(() => undefined);
    }
  }

  private update(job: JobSpec, values: Partial<typeof jobs.$inferInsert>) {
    return withTenant(this.database, job.tenantId, (t) =>
      t.update(jobs).set(values).where(eq(jobs.id, job.id)),
    );
  }

  private start(job: JobSpec): void {
    const { url, execArgv } = workerEntry();
    let worker: Worker;
    try {
      worker = new Worker(url, { execArgv });
    } catch (e) {
      void this.finish(job, { error: { code: "INTERNAL", message: (e as Error).message } });
      return;
    }
    this.active.set(job.id, { worker, tenantId: job.tenantId });
    void this.run(job, worker);
  }

  private async run(job: JobSpec, worker: Worker): Promise<void> {
    await traced(
      "job.run",
      { "spark.job_id": job.id, "spark.job_kind": job.message?.kind ?? "unknown" },
      () => this.runTraced(job, worker),
    );
  }

  private async runTraced(job: JobSpec, worker: Worker): Promise<void> {
    let settled = false;
    let lastWrite = 0;
    let lastProgress = 0;
    let pendingProgress: Promise<unknown> = Promise.resolve();
    const outcome = await new Promise<Outcome>((resolve) => {
      const done = (o: Outcome) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(o);
      };
      const timer = setTimeout(() => {
        void worker.terminate();
        done({ error: { code: "TIMEOUT", message: `The job ran longer than ${this.timeoutMs} ms.` } });
      }, this.timeoutMs);
      worker.on("message", (m: WorkerReply) => {
        if (m.type === "progress") {
          const now = Date.now();
          if (now - lastWrite >= 400 && m.value - lastProgress >= 0.02 && m.value < 1) {
            lastWrite = now;
            lastProgress = m.value;
            pendingProgress = this.update(job, { progress: m.value, heartbeatAt: new Date() }).catch(
              () => undefined,
            );
          }
        } else if (m.type === "done") done({ result: m.result });
        else done({ error: m.error });
      });
      worker.on("error", (e) => done({ error: { code: "INTERNAL", message: e.message } }));
      worker.on("exit", (code) => {
        if (!settled)
          done({ error: { code: "INTERNAL", message: `The worker stopped (exit code ${code}).` } });
      });
      if (!job.message || typeof job.message !== "object") {
        done({ error: { code: "INTERNAL", message: "The job has no payload." } });
        return;
      }
      worker.postMessage(job.message);
    });
    await pendingProgress;
    await worker.terminate();
    if (!this.closed) await this.finish(job, outcome);
  }

  private async finish(job: JobSpec, o: Outcome) {
    try {
      // the payload is only needed to run: it can hold a whole year of meter readings
      await this.update(
        job,
        o.error
          ? { status: "failed", error: o.error, finishedAt: new Date(), payload: null }
          : { status: "done", progress: 1, result: o.result, finishedAt: new Date(), payload: null },
      );
    } catch {
      // the row is read as interrupted later; nothing else to do here
    } finally {
      this.active.delete(job.id);
      this.notify();
      this.notifyIdle();
    }
  }
}
