import type { SpendLimits } from "./spend-guard";

export type IntelSettings = {
  serenaEnabled: boolean; morphEnabled: boolean; morphModel: string; langfuseEnabled: boolean; captureContent: boolean;
  limits: SpendLimits;
};

export const DEFAULT_INTEL: IntelSettings = {
  serenaEnabled: true, morphEnabled: true, morphModel: "morph-v3-fast", langfuseEnabled: true, captureContent: false,
  limits: { noProgressPauseMinutes: 5 },
};

const num = (v: unknown) => (v == null ? null : Number(v));

export function rowToSettings(row: Record<string, unknown> | null | undefined): IntelSettings {
  if (!row) return DEFAULT_INTEL;
  return {
    serenaEnabled: row["serena_enabled"] !== false,
    morphEnabled: row["morph_enabled"] !== false,
    morphModel: String(row["morph_model"] || "morph-v3-fast"),
    langfuseEnabled: row["langfuse_enabled"] !== false,
    captureContent: row["capture_content"] === true,
    limits: {
      noProgressPauseMinutes: Number(row["no_progress_pause_minutes"] ?? 5) || 5,
      maxTaskUsd: num(row["max_task_usd"]), maxProjectUsd: num(row["max_project_usd"]), maxProviderUsd: num(row["max_provider_usd"]),
      maxRepairRounds: num(row["max_repair_rounds"]), maxDurationMinutes: num(row["max_duration_minutes"]),
    },
  };
}

export async function loadIntelSettings(userId: string): Promise<IntelSettings> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.from("agent_intel_settings").select("*").eq("user_id", userId).maybeSingle();
    return rowToSettings(data as Record<string, unknown> | null);
  } catch { return DEFAULT_INTEL; }
}

/** Confirmed + estimated spend already recorded (for project/provider limits). */
export async function recordedSpend(userId: string, projectId: string, provider: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Morph and reasoning calls share OpenRouter balance, even when the saved key has a custom id.
  const providerIds = [provider];
  if (provider === "openrouter" || provider === "build-openrouter") {
    const { providers } = await (await import("./model-router.server")).loadProviderRegistry();
    providerIds.push("openrouter", "build-openrouter", ...providers.filter((p) => p.baseURL.replace(/\/$/, "") === "https://openrouter.ai/api/v1").map((p) => p.id));
  }
  const sum = async (col: "project_id" | "provider", val: string) => {
    let query = supabaseAdmin.from("agent_telemetry_events").select("cost_usd").eq("user_id", userId);
    query = col === "provider" ? query.in(col, [...new Set(providerIds)]) : query.eq(col, val);
    const { data } = await query.not("cost_usd", "is", null).limit(5000);
    return (data ?? []).reduce((a, r) => a + Number(r.cost_usd ?? 0), 0);
  };
  return { project: await sum("project_id", projectId), provider: await sum("provider", provider) };
}
