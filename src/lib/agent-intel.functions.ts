// Agent Intelligence: settings, integration status/tests and dashboard data. Owner only.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isOwner } from "./owner-policy";
import { summarize } from "./intel-stats";

async function ownerOnly(context: any): Promise<string> {
  const { data } = await context.supabase.auth.getUser();
  if (!data.user || !isOwner(data.user)) throw new Error("Not available");
  return data.user.id;
}

const settingsSchema = z.object({
  serenaEnabled: z.boolean(), morphEnabled: z.boolean(), morphModel: z.enum(["morph-v3-fast", "morph-v3-large"]),
  langfuseEnabled: z.boolean(), captureContent: z.boolean(),
  noProgressPauseMinutes: z.number().int().min(1).max(240),
  maxTaskUsd: z.number().min(0).max(1000).nullable(), maxProjectUsd: z.number().min(0).max(10000).nullable(),
  maxProviderUsd: z.number().min(0).max(10000).nullable(), maxRepairRounds: z.number().int().min(1).max(1000).nullable(),
  maxDurationMinutes: z.number().int().min(1).max(1440).nullable(),
});

export const getIntelSettings = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const uid = await ownerOnly(context);
  const { loadIntelSettings } = await import("./intel-settings.server");
  return loadIntelSettings(uid);
});

export const saveIntelSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => settingsSchema.parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { error } = await context.supabase.from("agent_intel_settings").upsert({
      user_id: uid, serena_enabled: data.serenaEnabled, morph_enabled: data.morphEnabled, morph_model: data.morphModel,
      langfuse_enabled: data.langfuseEnabled, capture_content: data.captureContent, no_progress_pause_minutes: data.noProgressPauseMinutes,
      max_task_usd: data.maxTaskUsd, max_project_usd: data.maxProjectUsd, max_provider_usd: data.maxProviderUsd,
      max_repair_rounds: data.maxRepairRounds, max_duration_minutes: data.maxDurationMinutes, updated_at: new Date().toISOString(),
    });
    if (error) throw new Error("Could not save settings");
    return { ok: true };
  });

/** Status per integration from configuration + recorded events. No external calls. */
export const getIntegrationStatus = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const uid = await ownerOnly(context);
  const { morphConfigured } = await import("./morph.server");
  const { langfuseConfigured } = await import("./telemetry.server");
  const { getIntegrationKey } = await import("./integration-keys.server");
  const morphReady = await morphConfigured();
  const e2b = !!(await getIntegrationKey("e2b", "apiKey").catch(() => null));
  const last = async (filter: (q: any) => any) => {
    const base = () => filter(context.supabase.from("agent_telemetry_events").select("created_at, error, status").eq("user_id", uid));
    const ok = await base().eq("status", "ok").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const err = await base().eq("status", "error").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const { count } = await base().select("id", { count: "exact", head: true });
    return { lastOk: ok.data?.created_at ?? null, lastError: err.data ? { at: err.data.created_at, error: err.data.error } : null, uses: count ?? 0 };
  };
  return {
    serena: { configured: e2b, note: e2b ? "Runs in your E2B sandbox (no API key needed)." : "Needs the E2B key in Admin → Integrations.", ...(await last((q) => q.like("tool", "serena_%"))) },
    morph: { configured: morphReady, note: morphReady ? "Uses the saved OpenRouter connection by default; catalog check required before edits. Direct Morph is disabled unless explicitly configured." : "Saved OpenRouter connection unavailable; normal edit tools remain available.", ...(await last((q) => q.eq("tool", "morph_edit"))) },
    langfuse: { configured: langfuseConfigured(), note: langfuseConfigured() ? "Langfuse keys and URL saved." : "Langfuse keys or URL not saved.", ...(await last((q) => q.eq("kind", "model"))) },
  };
});

/** Connection test. Langfuse and Morph checks are free key checks; Serena starts an E2B sandbox (uses E2B time). */
export const testIntelIntegration = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ service: z.enum(["langfuse", "morph", "serena"]), projectId: z.string().uuid().optional(), confirmPaid: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    if (data.service === "langfuse") return (await import("./telemetry.server")).testLangfuse();
    if (data.service === "morph") return (await import("./morph.server")).testMorph();
    if (!data.confirmPaid) return { ok: false, message: "The Serena test starts an E2B sandbox and uses E2B time. Confirm to run it." };
    if (!data.projectId) return { ok: false, message: "Pick a project to test Serena on." };
    const { data: proj } = await context.supabase.from("projects").select("id").eq("id", data.projectId).maybeSingle();
    if (!proj) return { ok: false, message: "Project not found." };
    const { createSerenaSession } = await import("./serena.server");
    const s = createSerenaSession(data.projectId);
    const t0 = Date.now();
    try {
      const out = await s.call("search_for_pattern", { substring_pattern: "function|class|const" });
      const { recordTelemetry } = await import("./telemetry.server");
      await recordTelemetry([{ userId: uid, projectId: data.projectId, kind: "tool", tool: "serena_test", provider: "serena", status: "ok", durationMs: Date.now() - t0 }]);
      return { ok: true, message: `Serena answered in ${Math.round((Date.now() - t0) / 1000)}s (${out.length} characters).` };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message.slice(0, 200) : "Serena failed" };
    } finally { await s.close(); }
  });

/** The browser repair loop reports each round/pause/live result here. */
export const recordRepairEvent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ projectId: z.string().uuid(), session: z.string().max(80), event: z.enum(["round", "live", "paused", "stopped", "continued"]), detail: z.string().max(400).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { recordTelemetry } = await import("./telemetry.server");
    const { loadIntelSettings } = await import("./intel-settings.server");
    const s = await loadIntelSettings(uid);
    await recordTelemetry([{ userId: uid, projectId: data.projectId, traceId: data.session, kind: "repair", workflow: "import-repair", tool: data.event,
      status: data.event === "paused" ? "warn" : "ok", error: data.event === "round" ? data.detail ?? null : null }], { langfuse: s.langfuseEnabled });
    return { ok: true };
  });

export const getIntelSettingsForRepair = getIntelSettings;

export const getIntelDashboard = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    days: z.number().int().min(1).max(365), bucket: z.enum(["day", "week", "month"]),
    projectId: z.string().optional(), model: z.string().optional(), provider: z.string().optional(), tool: z.string().optional(), workflow: z.string().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const since = new Date(Date.now() - data.days * 86_400_000).toISOString();
    const rows: any[] = [];
    for (let from = 0; from < 20_000; from += 1000) {
      let q = context.supabase.from("agent_telemetry_events").select("kind, workflow, provider, model, tool, status, duration_ms, input_tokens, output_tokens, cost_usd, cost_source, error, project_id, created_at, trace_id")
        .eq("user_id", uid).gte("created_at", since);
      if (data.projectId) q = q.eq("project_id", data.projectId);
      if (data.model) q = q.eq("model", data.model);
      if (data.provider) q = q.eq("provider", data.provider);
      if (data.tool) q = q.eq("tool", data.tool);
      if (data.workflow) q = q.eq("workflow", data.workflow);
      const { data: page, error } = await q.order("created_at", { ascending: false }).range(from, from + 999);
      if (error) throw new Error("Could not read agent telemetry");
      rows.push(...(page ?? []));
      if (!page || page.length < 1000) break;
    }
    const { data: projects } = await context.supabase.from("projects").select("id, name").order("updated_at", { ascending: false }).limit(200);
    const distinct = (k: string) => [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort() as string[];
    return { summary: summarize(rows, data.bucket), projects: (projects ?? []) as Array<{ id: string; name: string }>, options: { models: distinct("model"), providers: distinct("provider"), tools: distinct("tool"), workflows: distinct("workflow") } };
  });
