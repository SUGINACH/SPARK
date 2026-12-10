import { SizingInput } from "@spark/domain";
import { EngineError } from "@spark/engine";
import { parentPort } from "node:worker_threads";
import type { DesignContext } from "../modules/designs/evaluate";
import { JobError, runSizing } from "../modules/sizing/run";

/**
 * A worker thread runs one job and ends (B-07): engine runs take seconds of CPU, which must not hold up the
 * server's other requests. Messages: in, `{ kind, input, context }`; out, progress, then the result or the
 * error.
 */

export type JobMessage = { kind: "sizing"; input: unknown; context: DesignContext };
export type WorkerReply =
  | { type: "progress"; value: number }
  | { type: "done"; result: unknown }
  | { type: "error"; error: { code: string; message: string } };

const port = parentPort;
if (!port) throw new Error("job-worker runs as a worker thread only");

port.once("message", (job: JobMessage) => {
  const send = (m: WorkerReply) => port.postMessage(m);
  try {
    switch (job.kind) {
      case "sizing": {
        // validated again here: the worker trusts nothing it did not check itself
        const input = SizingInput.parse(job.input);
        send({
          type: "done",
          result: runSizing(input, job.context, (v) => send({ type: "progress", value: v })),
        });
        break;
      }
      default:
        send({ type: "error", error: { code: "UNKNOWN_JOB", message: "Unknown job kind." } });
    }
  } catch (e) {
    const code = e instanceof JobError || e instanceof EngineError ? e.code : "INTERNAL";
    send({ type: "error", error: { code, message: e instanceof Error ? e.message : String(e) } });
  }
});
