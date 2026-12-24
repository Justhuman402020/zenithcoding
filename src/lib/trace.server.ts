// Request tracing for AI chat edits.
// Every step of a build (auth, credits, model pick, each tool call, stream end)
// is logged to the console AND persisted to public.chat_traces so a failed edit
// can be diagnosed in production without reproducing it locally.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { safeLogText, sanitizeDetail } from "./work-log";

export type TraceStatus = "ok" | "error" | "warn";

export type TraceLogOptions = {
  status?: TraceStatus;
  message?: string;
  detail?: Record<string, unknown>;
  durationMs?: number;
};

export type TraceLogger = {
  traceId: string;
  log: (phase: string, options?: TraceLogOptions) => void;
  time: <T>(phase: string, fn: () => Promise<T>, detail?: Record<string, unknown>) => Promise<T>;
  flush: () => Promise<void>;
};

type TraceRow = {
  trace_id: string;
  project_id: string;
  user_id: string;
  seq: number;
  phase: string;
  status: TraceStatus;
  message: string | null;
  detail: Record<string, unknown>;
  duration_ms: number | null;
};

function newTraceId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

/** Truncates long values so a trace row never stores a whole file. */
function trim(detail: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!detail) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) {
    out[key] = typeof value === "string" && value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  return out;
}

export function createTrace(params: {
  projectId: string;
  userId: string;
  traceId?: string;
  /** Persist to the database. Off in tests. */
  persist?: boolean;
}): TraceLogger {
  const traceId = params.traceId ?? newTraceId();
  const persist = params.persist !== false;
  let seq = 0;
  let pending: TraceRow[] = [];
  let inFlight: Promise<void> = Promise.resolve();

  async function flush(): Promise<void> {
    if (!persist) return;
    if (pending.length === 0) { await inFlight; return; }
    const batch = pending;
    pending = [];
    inFlight = inFlight.then(async () => {
      const { error } = await supabaseAdmin.from("chat_traces").insert(batch as never);
      if (error) console.error(`[trace ${traceId}] persist failed`, error.message);
    });
    forwardTelemetry(batch);
    await inFlight;
  }

  // Model and tool phases also become agent telemetry (local + Langfuse), asynchronously.
  let langfuseOn: Promise<boolean> | null = null;
  function forwardTelemetry(batch: TraceRow[]) {
    const picked = batch.filter((r) => r.phase === "stream.finish" || r.phase.startsWith("tool.") || r.phase === "model.fallback");
    if (!picked.length) return;
    void (async () => {
      const { recordTelemetry } = await import("./telemetry.server");
      const { loadIntelSettings } = await import("./intel-settings.server");
      langfuseOn ??= loadIntelSettings(params.userId).then((s) => s.langfuseEnabled);
      const n = (v: unknown) => (typeof v === "number" ? v : null);
      const str = (v: unknown) => (typeof v === "string" ? v : null);
      await recordTelemetry(picked.map((r) => ({
        userId: params.userId, projectId: params.projectId, traceId,
        kind: r.phase === "stream.finish" ? "model" as const : r.phase === "model.fallback" ? "fallback" as const : "tool" as const,
        workflow: str(r.detail["section"]), provider: str(r.detail["provider"]), model: str(r.detail["model"]),
        tool: r.phase.startsWith("tool.") ? r.phase.slice(5) : null, status: r.status, durationMs: r.duration_ms,
        inputTokens: n(r.detail["inputTokens"]), outputTokens: n(r.detail["outputTokens"]),
        costUsd: n(r.detail["costUsd"]), costSource: (str(r.detail["costSource"]) as "provider" | "estimated" | null),
        error: r.status === "error" ? r.message : null, detail: r.detail,
      })), { langfuse: await langfuseOn });
    })().catch(() => {});
  }

  function log(phase: string, options: TraceLogOptions = {}) {
    const status = options.status ?? "ok";
    const row: TraceRow = {
      trace_id: traceId,
      project_id: params.projectId,
      user_id: params.userId,
      seq: seq++,
      phase,
      status,
      message: options.message ? safeLogText(options.message) : null,
      detail: (phase === "file.change" ? sanitizeDetail(options.detail ?? {}) : sanitizeDetail(trim(options.detail))) as Record<string, unknown>,
      duration_ms: options.durationMs ?? null,
    };
    const line = `[trace ${traceId}] ${phase} ${status}${options.durationMs != null ? ` ${options.durationMs}ms` : ""}`;
    if (status === "error") console.error(line, row.message ?? "", row.detail);
    else console.log(line, row.detail);
    pending.push(row);
    if (pending.length >= 10) void flush();
  }

  async function time<T>(phase: string, fn: () => Promise<T>, detail?: Record<string, unknown>): Promise<T> {
    const started = Date.now();
    try {
      const result = await fn();
      log(phase, { durationMs: Date.now() - started, detail });
      return result;
    } catch (error) {
      log(phase, {
        status: "error",
        durationMs: Date.now() - started,
        message: error instanceof Error ? error.message : String(error),
        detail,
      });
      throw error;
    }
  }

  return { traceId, log, time, flush };
}
