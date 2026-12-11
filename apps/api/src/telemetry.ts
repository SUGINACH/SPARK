import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  TracerProvider,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import type { FastifyRequest } from "fastify";

/**
 * Tracing (B-11, OpenTelemetry): a server span for each API request, with spans inside it for database
 * transactions, the engine, PDF rendering, email and jobs. W3C trace context is read from incoming requests.
 * Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set; when off, every call here is a no-op of the API package.
 * Spans carry ids, routes, sizes and status codes, never customer data (NFR-10).
 */

const VERSION = "0.1.0";
const tracer = trace.getTracer("spark-api", VERSION);

export interface TelemetryOptions {
  serviceName: string;
  /** OTLP/HTTP collector, e.g. http://localhost:4318 (traces go to /v1/traces). */
  endpoint?: string | undefined;
  /** Share of new traces kept (0..1); a request that comes with a sampled parent is always kept. */
  sampleRatio?: number | undefined;
  /** Instead of the OTLP exporter (tests). */
  processor?: SpanProcessor | undefined;
}

export interface Telemetry {
  shutdown(): Promise<void>;
}

/** Starts tracing, or returns null when there is nowhere to send it. */
export function startTelemetry(options: TelemetryOptions): Telemetry | null {
  const processor =
    options.processor ??
    (options.endpoint
      ? new BatchSpanProcessor({
          exporter: new OTLPTraceExporter({ url: `${options.endpoint.replace(/\/+$/, "")}/v1/traces` }),
        })
      : null);
  if (!processor) return null;
  const contextManager = new AsyncLocalStorageContextManager().enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(
    new CompositePropagator({ propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()] }),
  );
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: options.serviceName,
      [ATTR_SERVICE_VERSION]: VERSION,
    }),
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(options.sampleRatio ?? 1) }),
    spanProcessors: [processor],
  });
  trace.setGlobalTracerProvider(provider);
  return {
    async shutdown() {
      await provider.shutdown();
      trace.disable();
      propagation.disable();
      context.disable();
    },
  };
}

const requestSpans = new WeakMap<FastifyRequest, Span>();

/** Runs a route's handler inside a server span; the span ends with the response (`endRequestSpan`). */
export function inRequestSpan<T>(req: FastifyRequest, route: string, fn: () => Promise<T>): Promise<T> {
  const parent = propagation.extract(ROOT_CONTEXT, req.headers);
  const span = tracer.startSpan(
    `${req.method} ${route}`,
    {
      kind: SpanKind.SERVER,
      attributes: {
        "http.request.method": req.method,
        "http.route": route,
        "spark.request_id": req.id,
      },
    },
    parent,
  );
  requestSpans.set(req, span);
  return context.with(trace.setSpan(parent, span), fn);
}

/** Ends the request's span with the status code sent (Fastify's onResponse hook). */
export function endRequestSpan(req: FastifyRequest, statusCode: number): void {
  const span = requestSpans.get(req);
  if (!span) return;
  requestSpans.delete(req);
  span.setAttribute("http.response.status_code", statusCode);
  if (statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
  span.end();
}

/** A span around a piece of work, child of the current span. */
export async function traced<T>(name: string, attributes: Attributes, fn: () => Promise<T>): Promise<T> {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      return await fn();
    } catch (e) {
      span.recordException(e as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw e;
    } finally {
      span.end();
    }
  });
}

/** The same for synchronous work (the engine). */
export function tracedSync<T>(name: string, attributes: Attributes, fn: () => T): T {
  return tracer.startActiveSpan(name, { attributes }, (span) => {
    try {
      return fn();
    } catch (e) {
      span.recordException(e as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw e;
    } finally {
      span.end();
    }
  });
}

/** The current trace and span ids, for log lines. */
export function traceIds(): { trace_id: string; span_id: string } | Record<string, never> {
  const span = trace.getActiveSpan();
  if (!span) return {};
  const c = span.spanContext();
  return trace.isSpanContextValid(c) ? { trace_id: c.traceId, span_id: c.spanId } : {};
}
