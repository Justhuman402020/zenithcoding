// Pure builder for Langfuse's OTLP/HTTP JSON trace format (v4 ingestion path).
// Legacy /api/public/ingestion answers 410 Gone; Langfuse now receives OpenTelemetry spans.
import { redactDetail, redactText } from "./telemetry-redact";

export const LANGFUSE_OTEL_PATH = "/api/public/otel/v1/traces";
export const LANGFUSE_INGESTION_HEADERS = { "x-langfuse-ingestion-version": "4", "content-type": "application/json" } as const;

export type OtelInput = {
  userId: string; projectId?: string | null; traceId?: string | null; kind: string; workflow?: string | null;
  provider?: string | null; model?: string | null; tool?: string | null; status: "ok" | "error" | "warn";
  durationMs?: number | null; inputTokens?: number | null; outputTokens?: number | null; costUsd?: number | null;
  costSource?: string | null; error?: string | null; detail?: Record<string, unknown>;
};

type Attr = { key: string; value: { stringValue?: string; intValue?: string; doubleValue?: number; boolValue?: boolean } };

function hex(bytes: number, seed?: string | null): string {
  const clean = (seed ?? "").replace(/[^0-9a-f]/gi, "").toLowerCase();
  if (clean.length >= bytes * 2) return clean.slice(0, bytes * 2);
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
function attr(key: string, v: unknown): Attr | null {
  if (v == null) return null;
  if (typeof v === "string") return { key, value: { stringValue: v } };
  if (typeof v === "boolean") return { key, value: { boolValue: v } };
  if (typeof v === "number") return Number.isInteger(v) ? { key, value: { intValue: String(v) } } : { key, value: { doubleValue: v } };
  return null;
}

export function buildOtlpPayload(events: OtelInput[], nowMs = Date.now()) {
  const spans = events.map((e) => {
    const isGen = e.kind === "model";
    const meta = { ...redactDetail(e.detail ?? {}), kind: e.kind, workflow: e.workflow ?? null, provider: e.provider ?? null, costSource: e.costSource ?? null, projectId: e.projectId ?? null };
    const attrs = [
      attr("langfuse.observation.type", isGen ? "generation" : "span"),
      attr("langfuse.trace.name", e.workflow || "agent"),
      attr("user.id", e.userId),
      attr("langfuse.observation.level", e.status === "error" ? "ERROR" : e.status === "warn" ? "WARNING" : "DEFAULT"),
      e.error ? attr("langfuse.observation.status_message", redactText(e.error)) : null,
      ...(isGen ? [
        attr("gen_ai.request.model", e.model ?? undefined),
        attr("gen_ai.system", e.provider ?? undefined),
        attr("gen_ai.usage.input_tokens", e.inputTokens ?? 0),
        attr("gen_ai.usage.output_tokens", e.outputTokens ?? 0),
        e.costUsd != null ? attr("gen_ai.usage.cost", e.costUsd) : null,
      ] : []),
      ...Object.entries(meta).map(([k, v]) => attr(`langfuse.observation.metadata.${k}`, v)),
    ].filter((a): a is Attr => !!a);
    const end = BigInt(nowMs) * 1_000_000n;
    const start = end - BigInt(Math.max(0, Math.round(e.durationMs ?? 0))) * 1_000_000n;
    return {
      traceId: hex(16, e.traceId), spanId: hex(8), name: (isGen ? e.model : e.tool) || e.kind,
      kind: 1, startTimeUnixNano: String(start), endTimeUnixNano: String(end), attributes: attrs,
      status: { code: e.status === "error" ? 2 : 1 },
    };
  });
  return { resourceSpans: [{ resource: { attributes: [attr("service.name", "code-haven")!] }, scopeSpans: [{ scope: { name: "code-haven-telemetry", version: "1" }, spans }] }] };
}
