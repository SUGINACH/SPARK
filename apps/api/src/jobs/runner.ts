import { eq } from "drizzle-orm";
import { Worker } from "node:worker_threads";
import { withTenant, type Database } from "../db/database";
import { jobs } from "../db/schema";
import type { JobMessage, WorkerReply } from "./job-worker";

export interface JobSpec {
  id: string;
  tenantId: string;
  message: JobMessage;
}

export interface JobRunnerOptions {
  /** Jobs run at the same time (each in its own worker thread). */
  concurrency?: number;
  /** A job still running after this long is stopped and fails with TIMEOUT. */
  timeoutMs?: number;
}

/** Where the worker's code is: the TypeScript source in development and tests, the bundle in production. */
function workerEntry(): { url: URL; execArgv: string[] } {
  const here = import.meta.url;
  return here.endsWith(".ts")
    ? { url: new URL("./job-worker.ts", here), execArgv: ["--import", "tsx"] }
    : { url: new URL("./job-worker.mjs", here), execArgv: [] };
}

/**
 * Runs background jobs (B-07) in worker threads, a few at a time, and keeps their state in the `jobs` table
 * (status, progress, result or error) under the job's company. The queue lives in this process: a job whose
 * process stopped is reported as interrupted when it is read (see `jobDto`).
 */
export class JobRunner {
  private readonly queue: JobSpec[] = [];
  private readonly active = new Map<string, Worker>();
  private readonly concurrency: number;
  private readonly timeoutMs: number;
  private closed = false;
  private idleWaiters: (() => void)[] = [];

  constructor(
    private readonly database: Database,
    options: JobRunnerOptions = {},
  ) {
    this.concurrency = Math.max(1, options.concurrency ?? 1);
    this.timeoutMs = options.timeoutMs ?? 120_000;
  }

  /** Whether this process has the job queued or running. */
  has(id: string): boolean {
    return this.active.has(id) || this.queue.some((j) => j.id === id);
  }

  submit(job: JobSpec): void {
    if (this.closed) throw new Error("The job runner is closed.");
    this.queue.push(job);
    this.pump();
  }

  /** Resolves when nothing is queued or running (tests). */
  idle(): Promise<void> {
    if (this.queue.length === 0 && this.active.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  async close(): Promise<void> {
    this.closed = true;
    this.queue.length = 0;
    await Promise.all([...this.active.values()].map((w) => w.terminate()));
    this.active.clear();
    this.notifyIdle();
  }

  private notifyIdle() {
    if (this.queue.length > 0 || this.active.size > 0) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const w of waiters) w();
  }

  private pump() {
    while (!this.closed && this.active.size < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift()!;
      void this.run(job);
    }
  }

  private update(job: JobSpec, values: Partial<typeof jobs.$inferInsert>) {
    return withTenant(this.database, job.tenantId, (t) =>
      t.update(jobs).set(values).where(eq(jobs.id, job.id)),
    );
  }

  private async run(job: JobSpec): Promise<void> {
    const { url, execArgv } = workerEntry();
    let worker: Worker;
    try {
      worker = new Worker(url, { execArgv });
    } catch (e) {
      await this.finish(job, { error: { code: "INTERNAL", message: (e as Error).message } });
      return;
    }
    this.active.set(job.id, worker);
    let settled = false;
    let lastWrite = 0;
    let lastProgress = 0;
    let pendingProgress: Promise<unknown> = Promise.resolve();
    const outcome = await new Promise<{ result?: unknown; error?: { code: string; message: string } }>(
      (resolve) => {
        const done = (o: { result?: unknown; error?: { code: string; message: string } }) => {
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
            // a few writes a second at most, and only for a visible change
            const now = Date.now();
            if (now - lastWrite >= 400 && m.value - lastProgress >= 0.02 && m.value < 1) {
              lastWrite = now;
              lastProgress = m.value;
              pendingProgress = this.update(job, { progress: m.value }).catch(() => undefined);
            }
          } else if (m.type === "done") done({ result: m.result });
          else done({ error: m.error });
        });
        worker.on("error", (e) => done({ error: { code: "INTERNAL", message: e.message } }));
        worker.on("exit", (code) => {
          if (!settled)
            done({ error: { code: "INTERNAL", message: `The worker stopped (exit code ${code}).` } });
        });
        this.update(job, { status: "running", startedAt: new Date() })
          .then(() => worker.postMessage(job.message))
          .catch((e: Error) => done({ error: { code: "INTERNAL", message: e.message } }));
      },
    );
    await pendingProgress;
    await worker.terminate();
    await this.finish(job, outcome);
  }

  private async finish(job: JobSpec, o: { result?: unknown; error?: { code: string; message: string } }) {
    try {
      if (!this.closed) {
        await this.update(
          job,
          o.error
            ? { status: "failed", error: o.error, finishedAt: new Date() }
            : { status: "done", progress: 1, result: o.result, finishedAt: new Date() },
        );
      }
    } catch {
      // the row is read as interrupted later; nothing else to do here
    } finally {
      this.active.delete(job.id);
      this.pump();
      this.notifyIdle();
    }
  }
}
