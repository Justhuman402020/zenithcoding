// Agent telemetry: a local event row (always, owner-scoped) plus an optional
// asynchronous copy to Langfuse. Never throws and never blocks the agent.
import { redactText } from "./telemetry-redact";

export type TelemetryEvent = {
  userId: string;
  projectId?: string | null;
  traceId?: string | null;
  kind: "model" | "tool" | "repair" | "import" | "build" | "deploy" | "fallback";
  workflow?: string | null;
  provider?: string | null;
  model?: string | null;
  tool?: string | null;
  status: "ok" | "error" | "warn";
  durationMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  costUsd?: number | null;
  /** "provider" = confirmed by the provider's usage data; "estimated" = Code Haven's own estimate. */
  costSource?: "provider" | "estimated" | null;
  error?: string | null;
  detail?: Record<string, unknown>;
};

// Circuit breaker for Langfuse: after 3 failures, skip sending for 5 minutes.
let lfFailures = 0;
let lfOpenUntil = 0;

function langfuseConfig() {
  const pk = process.env["LANGFUSE_PUBLIC_KEY"];
  const sk = process.env["LANGFUSE_SECRET_KEY"];
  const base = (process.env["LANGFUSE_BASE_URL"] || "").replace(/\/+$/, "");
  if (!pk || !sk || !/^https:\/\//.test(base)) return null;
  return { auth: `Basic ${btoa(`${pk}:${sk}`)}`, base };
}

export function langfuseConfigured() { return !!langfuseConfig(); }

async function sendLangfuse(events: TelemetryEvent[]) {
  const cfg = langfuseConfig();
  if (!cfg || Date.now() < lfOpenUntil) return;
  const { buildOtlpPayload, LANGFUSE_OTEL_PATH, LANGFUSE_INGESTION_HEADERS } = await import("./langfuse-otel");
  const payload = buildOtlpPayload(events);
  try {
    const r = await fetch(`${cfg.base}${LANGFUSE_OTEL_PATH}`, {
      method: "POST", headers: { Authorization: cfg.auth, ...LANGFUSE_INGESTION_HEADERS },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Langfuse ${r.status}`);
    lfFailures = 0;
  } catch (e) {
    lfFailures++;
    if (lfFailures >= 3) { lfOpenUntil = Date.now() + 5 * 60_000; lfFailures = 0; }
    console.warn("[telemetry] Langfuse send failed (agent continues)", e instanceof Error ? e.message : e);
  }
}

/** Records events locally and (if enabled and configured) in Langfuse. Fire-and-forget safe. */
export async function recordTelemetry(events: TelemetryEvent[], opts: { langfuse?: boolean } = {}) {
  if (!events.length) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows = events.map((e) => ({
      user_id: e.userId, project_id: e.projectId ?? null, trace_id: e.traceId ?? null, kind: e.kind,
      workflow: e.workflow ?? null, provider: e.provider ?? null, model: e.model ?? null, tool: e.tool ?? null,
      status: e.status, duration_ms: e.durationMs != null ? Math.round(e.durationMs) : null,
      input_tokens: e.inputTokens ?? null, output_tokens: e.outputTokens ?? null,
      cost_usd: e.costUsd ?? null, cost_source: e.costSource ?? null, error: e.error ? redactText(e.error) : null,
    }));
    const { error } = await supabaseAdmin.from("agent_telemetry_events").insert(rows);
    if (error) console.warn("[telemetry] local save failed", error.message);
  } catch (e) {
    console.warn("[telemetry] local save failed", e instanceof Error ? e.message : e);
  }
  if (opts.langfuse !== false) await sendLangfuse(events);
}

/** Free Langfuse auth check (lists the key's project). */
export async function testLangfuse(): Promise<{ ok: boolean; message: string }> {
  const cfg = langfuseConfig();
  if (!cfg) return { ok: false, message: "Langfuse keys or base URL are not saved yet." };
  try {
    const r = await fetch(`${cfg.base}/api/public/projects`, { headers: { Authorization: cfg.auth }, signal: AbortSignal.timeout(10_000) });
    return r.ok ? { ok: true, message: "Langfuse accepted the keys." } : { ok: false, message: `Langfuse answered ${r.status}. Check the keys and region URL.` };
  } catch { return { ok: false, message: "Langfuse did not answer." }; }
}
