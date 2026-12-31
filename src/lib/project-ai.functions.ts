import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertOwnsProject } from "./project-secrets.server";
import { canEnable } from "./project-ai-policy";
import { assertAdminRole } from "./admin-auth.server";
import { BAD_CF_MODEL, FREE_CF_CODER } from "./model-controls.functions";

/** Owner's projects with their "Use Cloudflare" switch, status and picked model. */
export const listProjectAi = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: projects } = await context.supabase.from("projects").select("id,name,updated_at").eq("user_id", context.userId).order("updated_at", { ascending: false }).limit(300);
    const { data: settings } = await context.supabase.from("project_ai_settings").select("project_id,cloudflare_enabled,status,last_error,last_reply,last_checked_at,day_requests,usage_day,model,source,brain_credential_id");
    const by = new Map((settings ?? []).map((s) => [s.project_id, s]));
    return (projects ?? []).map((p) => ({ id: p.id, name: p.name, ...(by.get(p.id) ?? { cloudflare_enabled: false, status: "off", last_error: null, last_reply: null, last_checked_at: null, day_requests: 0, usage_day: null, model: null, source: "cloudflare", brain_credential_id: null }) }));
  });

export const setProjectCloudflare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; enabled: boolean; origin: string }) => z.object({ projectId: z.string().uuid(), enabled: z.boolean(), origin: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.enabled) {
      await supabaseAdmin.from("project_ai_settings").upsert({ project_id: data.projectId, user_id: context.userId, cloudflare_enabled: false, status: "off", updated_at: new Date().toISOString() });
      return { ok: true as const, status: "off", prompt: null };
    }
    const { enableSiteAi } = await import("./project-ai.server");
    const { data: current } = await supabaseAdmin.from("project_ai_settings").select("source,brain_credential_id,model").eq("project_id", data.projectId).maybeSingle();
    // Turning the switch back on keeps a Brain key the owner already picked for this project.
    if (current?.source === "brain" && current.brain_credential_id && current.model) {
      const r = await enableSiteAi({ projectId: data.projectId, userId: context.userId, origin: data.origin, source: "brain", credentialId: current.brain_credential_id, model: current.model });
      return { ok: true as const, status: "setting_up", prompt: r.prompt };
    }
    const { readPoolSettings } = await import("./cf-pool-settings.server");
    const gate = canEnable((await readPoolSettings()).poolEnabled);
    if (!gate.ok) return { ok: false as const, error: gate.reason };
    const r = await enableSiteAi({ projectId: data.projectId, userId: context.userId, origin: data.origin, source: "cloudflare" });
    return { ok: true as const, status: "setting_up", prompt: r.prompt };
  });

/** Brain keys that have an address, so they can answer chat (names only, never values). */
export const listBrainAiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdminRole(context);
    const { listVault } = await import("./admin-vault.server");
    const { resolveBrainBase } = await import("./brain-base");
    const { usableBrainBase } = await import("./project-ai-policy");
    return (await listVault()).filter((v) => usableBrainBase(resolveBrainBase(v.kind, v.base_url, v.account_id, v.label))).map((v) => ({ id: v.id, label: v.label }));
  });

/** Every model one Brain key offers (the provider's free model list; no AI call). */
export const listBrainKeyModels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminRole(context);
    const { loadBrainEndpoint } = await import("./project-ai.server");
    const endpoint = await loadBrainEndpoint(data.id);
    if (!endpoint) return { models: [] as string[], error: "This Brain key has no address. Add its Base URL in Admin → Brain." };
    const { testProviderKey } = await import("./custom-providers.server");
    const { sortModelsAZ } = await import("./chosen-models");
    const r = await testProviderKey(endpoint.base, endpoint.key);
    return { models: sortModelsAZ(r.models), error: r.ok ? null : (r.error ?? "Could not list this key's models") };
  });

/** Powers this project's site chat with a saved Brain key and model instead of the Cloudflare pool. */
export const setProjectBrainAi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; credentialId: string; model: string; origin: string }) => z.object({ projectId: z.string().uuid(), credentialId: z.string().uuid(), model: z.string().trim().min(1).max(200), origin: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminRole(context);
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const { enableSiteAi, loadBrainEndpoint } = await import("./project-ai.server");
    if (!(await loadBrainEndpoint(data.credentialId))) return { ok: false as const, error: "This Brain key has no address. Add its Base URL in Admin → Brain." };
    const r = await enableSiteAi({ projectId: data.projectId, userId: context.userId, origin: data.origin, source: "brain", credentialId: data.credentialId, model: data.model });
    return { ok: true as const, status: "setting_up", prompt: r.prompt };
  });

/** Back to the Cloudflare pool for this project's site chat. */
export const setProjectCloudflareSource = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; origin: string }) => z.object({ projectId: z.string().uuid(), origin: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const { readPoolSettings } = await import("./cf-pool-settings.server");
    const gate = canEnable((await readPoolSettings()).poolEnabled);
    if (!gate.ok) return { ok: false as const, error: gate.reason };
    const { enableSiteAi } = await import("./project-ai.server");
    const r = await enableSiteAi({ projectId: data.projectId, userId: context.userId, origin: data.origin, source: "cloudflare" });
    return { ok: true as const, status: "setting_up", prompt: r.prompt };
  });

/** Sends one real test message through the project's Cloudflare connection. */
export const testProjectCloudflare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string }) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: s } = await supabaseAdmin.from("project_ai_settings").select("cloudflare_enabled,model,source,brain_credential_id,status,usage_day,day_requests").eq("project_id", data.projectId).maybeSingle();
    if (!s?.cloudflare_enabled) return { ok: false, error: "Turn the switch on first." };
    const { runSiteChat, runBrainSiteChat } = await import("./project-ai.server");
    if (s.source === "brain") {
      const b = await runBrainSiteChat({ projectId: data.projectId, credentialId: s.brain_credential_id, model: s.model, status: s.status, usageDay: s.usage_day, dayRequests: s.day_requests ?? 0, stream: false, messages: [{ role: "user", content: "Reply with one short friendly sentence." }] });
      return b.ok && "reply" in b ? { ok: true, reply: b.reply } : { ok: false, error: String((b as any).error ?? "Empty reply") };
    }
    const r = await runSiteChat({ projectId: data.projectId, userId: context.userId, stream: false, model: s.model, messages: [{ role: "user", content: "Reply with one short friendly sentence." }] });
    const ok = r.ok && "reply" in r && !!r.reply;
    await supabaseAdmin.from("project_ai_settings").update({ status: ok ? "on" : "needs_fix", last_reply: ok ? (r as any).reply.slice(0, 300) : null, last_error: ok ? null : (r as any).error ?? "Empty reply", last_checked_at: new Date().toISOString() }).eq("project_id", data.projectId);
    return ok ? { ok: true, reply: (r as any).reply as string } : { ok: false, error: String((r as any).error ?? "Empty reply") };
  });

/** Models this project's site chat can use: Cloudflare pool models plus the owner's selected one. */
export const listProjectAiModels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { loadCloudflarePool, readCloudflareCodingModel } = await import("./cloudflare-pool.server");
    const { loadProviderRegistry } = await import("./model-router.server");
    const { listProviderModels } = await import("./model-discovery.server");
    const pool = await loadCloudflarePool();
    const { providers, keys } = await loadProviderRegistry();
    const models: Array<{ model: string; label: string; vision: boolean }> = [];
    for (const key of pool) {
      const provider = providers.find((p) => p.id === key.id);
      const apiKey = keys[key.id];
      if (!provider || !apiKey) continue;
      for (const m of await listProviderModels(provider.id, apiKey, provider)) {
        if (BAD_CF_MODEL.test(m.id)) continue;
        if (!m.vision && !FREE_CF_CODER.test(m.id)) continue;
        if (!models.some((x) => x.model === m.id)) models.push({ model: m.id, label: m.label, vision: m.vision });
      }
    }
    return { models, defaultModel: await readCloudflareCodingModel() };
  });

/** Saves which model this project's site chat uses (null = the owner's selected model). */
export const setProjectAiModel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; model: string | null }) => z.object({ projectId: z.string().uuid(), model: z.string().max(120).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("project_ai_settings")
      .update({ model: data.model?.trim() || null, updated_at: new Date().toISOString() })
      .eq("project_id", data.projectId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
