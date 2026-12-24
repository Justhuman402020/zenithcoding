import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { isOwner, sectionTotals } from "./owner-policy";
import type { RouterModel } from "./openrouter-catalog";
import { DIRECT_BUILD_CONFIG } from "./direct-build";
export const verifyWorkspaceAccess = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.rpc("workspace_session_allowed");
  if (error) throw new Error("Access check unavailable");
  if (!data) throw new Error("Not available");
  return { allowed: true };
});
export const getWorkspaceAI = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async () => {
  const { readWorkspaceAI } = await import("./workspace-ai.server");
  return readWorkspaceAI();
});
export const saveWorkspaceAI = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ engine: z.enum(["openrouter", "cloudflare"]), chatEngine: z.enum(["openrouter", "ollama", "chosen"]).optional(), text: z.object({ provider: z.string(), model: z.string() }).nullable(), image: z.object({ provider: z.string(), model: z.string() }).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: user } = await context.supabase.auth.getUser();
    if (!isOwner(user.user)) throw new Error("Not available");
    const { loadProviderRegistry } = await import("./model-router.server");
    const { providers, keys } = await loadProviderRegistry();
    const { BUILD_ROUTER_ID, routerModels } = await import("./workspace-ai.server");
    for (const ref of [data.text, data.image]) {
      if (ref && (ref.provider !== BUILD_ROUTER_ID || !keys[ref.provider] || !providers.some((p) => p.id === ref.provider && /^https:\/\/openrouter\.ai\/api\/v1\/?$/.test(p.baseURL)))) throw new Error("Choose a model from your activated build key");
    }
    if (data.text || data.image) {
      const key = keys[BUILD_ROUTER_ID];
      if (!key) throw new Error("Activate your build key first");
      const catalog = await routerModels(key);
      if (!catalog.ok) throw new Error(catalog.error);
      for (const ref of [data.text, data.image]) if (ref && !catalog.models.some((m) => m.id === ref.model)) throw new Error("This model is no longer in the build key catalog. Refresh models.");
      if (data.image && !catalog.models.find((m) => m.id === data.image?.model)?.vision) throw new Error("This model does not declare image input. Choose an image-capable model.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("workspace_ai_settings").upsert({ id: "global", build_engine: data.engine, ...(data.chatEngine ? { chat_engine: data.chatEngine } : {}), text_provider: data.text?.provider ?? null, text_model: data.text?.model ?? null, image_provider: data.image?.provider ?? null, image_model: data.image?.model ?? null, updated_at: new Date().toISOString() });
    if (error) throw new Error("Could not save build engine");
    return { ok: true };
  });
export const getNeuronLedger = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await context.supabase.from("neuron_call_ledger").select("*").gte("created_at", `${today}T00:00:00Z`).order("created_at", { ascending: false }).range(from, from + 999);
    if (error) throw new Error("Could not read Neuron log");
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { rows, totals: sectionTotals(rows) };
});async function ownerOnly(context: any) {
  const { data: user } = await context.supabase.auth.getUser();
  if (!isOwner(user.user)) throw new Error("Not available");
  if (!user.user) throw new Error("Not available");
  return user.user.id;
}
export const testBuildRouterKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string }) => z.object({ apiKey: z.string().min(10).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    await ownerOnly(context);
    const { routerModels } = await import("./workspace-ai.server");
    const r = await routerModels(data.apiKey);
    return r.ok ? { ok: true, count: r.models.length, error: null } : { ok: false, count: 0, error: r.error };
  });
export const activateBuildRouterKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string }) => z.object({ apiKey: z.string().min(10).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { routerModels, saveBuildRouterKey } = await import("./workspace-ai.server");
    const r = await routerModels(data.apiKey);
    if (!r.ok) throw new Error(r.error);
    await saveBuildRouterKey(data.apiKey, uid);
    return { ok: true };
  });
export const getBuildRouterModels = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await ownerOnly(context);
  const { routerModels, readBuildRouterKey, BUILD_ROUTER_ID } = await import("./workspace-ai.server");
  const key = await readBuildRouterKey();
  if (!key) return { active: false, provider: BUILD_ROUTER_ID, models: [] as RouterModel[], error: null as string | null };
  const r = await routerModels(key);
  return { active: true, provider: BUILD_ROUTER_ID, models: r.ok ? r.models : [], error: r.ok ? null : r.error };
});
export const revealSavedBuildKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ provider: z.enum(["openrouter", "openai", "claude", "xai", "perplexity", "kimi"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await ownerOnly(context);
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    let key: string | null;
    if (data.provider === "openrouter") {
      const { readBuildRouterKey } = await import("./workspace-ai.server");
      key = await readBuildRouterKey();
    } else if (data.provider === "openai") {
      const { readOpenAIKey } = await import("./openai-build.server");
      key = await readOpenAIKey();
    } else if (data.provider === "claude") {
      const { readClaudeKey } = await import("./claude-build.server");
      key = await readClaudeKey();
    } else {
      const { readDirectBuildKey } = await import("./direct-build.server");
      key = await readDirectBuildKey(data.provider);
    }
    if (!key) throw new Error(`No saved ${data.provider === "openai" ? "OpenAI" : data.provider === "openrouter" ? "OpenRouter" : data.provider === "claude" ? "Claude" : DIRECT_BUILD_CONFIG[data.provider].shortLabel} key`);
    return { key };
  });
export const listRecentModelCalls = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ section: z.string().optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    let q = (context.supabase as any).from("model_call_log").select("id,provider,model,base_url,section,key_index,created_at,first_token_ms,total_ms,status,error_short").eq("user_id", context.userId).order("created_at", { ascending: false }).limit(200);
    if (data.section && data.section !== "all") q = q.eq("section", data.section);
    const { data: rows, error } = await q;
    if (error) throw new Error("Could not load recent models");
    return { rows: (rows ?? []) as Array<{ id: string; provider: string; model: string; base_url: string | null; section: string; key_index: number | null; created_at: string; first_token_ms: number | null; total_ms: number | null; status: string; error_short: string | null }> };
  });
export const testClaudeKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string }) => z.object({ apiKey: z.string().min(10).max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    await ownerOnly(context);
    const { claudeModels } = await import("./claude-build.server");
    const r = await claudeModels(data.apiKey);
    return r.ok ? { ok: true, count: r.models.length, error: null as string | null } : { ok: false, count: 0, error: r.error };
  });
export const activateClaudeKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string }) => z.object({ apiKey: z.string().min(10).max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { saveClaudeKey } = await import("./claude-build.server");
    return { ok: true, count: await saveClaudeKey(data.apiKey, uid) };
  });
export const getClaudeModels = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await ownerOnly(context);
  const { claudeModels, readClaudeKey, readClaudeModel } = await import("./claude-build.server");
  const key = await readClaudeKey();
  if (!key) return { active: false, selected: null as string | null, models: [] as import("./claude-build").ClaudeModel[], error: null as string | null };
  const [r, selected] = await Promise.all([claudeModels(key), readClaudeModel()]);
  return { active: true, selected, models: r.ok ? r.models : [], error: r.ok ? null : r.error };
});
export const selectClaudeModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { model: string }) => z.object({ model: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { saveClaudeModel } = await import("./claude-build.server");
    await saveClaudeModel(data.model, uid);
    return { ok: true };
  });

export const testOpenAIKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string }) => z.object({ apiKey: z.string().min(10).max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    await ownerOnly(context);
    const { openaiModels } = await import("./openai-build.server");
    const r = await openaiModels(data.apiKey);
    return r.ok ? { ok: true, count: r.models.length, error: null as string | null } : { ok: false, count: 0, error: r.error };
  });
export const activateOpenAIKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { apiKey: string }) => z.object({ apiKey: z.string().min(10).max(400) }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { saveOpenAIKey } = await import("./openai-build.server");
    return { ok: true, count: await saveOpenAIKey(data.apiKey, uid) };
  });
export const getOpenAIModels = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await ownerOnly(context);
  const { openaiModels, readOpenAIKey, readOpenAIModel } = await import("./openai-build.server");
  const key = await readOpenAIKey();
  if (!key) return { active: false, selected: null as string | null, models: [] as import("./openai-build").OpenAIModel[], error: null as string | null };
  const [r, selected] = await Promise.all([openaiModels(key), readOpenAIModel()]);
  return { active: true, selected, models: r.ok ? r.models : [], error: r.ok ? null : r.error };
});
export const selectOpenAIModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: { model: string }) => z.object({ model: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { saveOpenAIModel } = await import("./openai-build.server");
    await saveOpenAIModel(data.model, uid);
    return { ok: true };
  });

const directProviderInput = z.enum(["xai", "perplexity", "kimi"]);
const directKeyInput = (d: unknown) => z.object({ provider: directProviderInput, apiKey: z.string().min(10).max(400) }).parse(d);

export const testDirectBuildKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(directKeyInput)
  .handler(async ({ data, context }) => {
    await ownerOnly(context);
    const { directBuildModels } = await import("./direct-build.server");
    const result = await directBuildModels(data.provider, data.apiKey);
    return result.ok ? { ok: true, count: result.models.length, error: null as string | null } : { ok: false, count: 0, error: result.error };
  });

export const activateDirectBuildKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(directKeyInput)
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { saveDirectBuildKey } = await import("./direct-build.server");
    return { ok: true, count: await saveDirectBuildKey(data.provider, data.apiKey, uid) };
  });

export const getDirectBuildModels = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ provider: directProviderInput }).parse(d))
  .handler(async ({ data, context }) => {
    await ownerOnly(context);
    const { directBuildModels, readDirectBuildKey, readDirectBuildModel } = await import("./direct-build.server");
    const key = await readDirectBuildKey(data.provider);
    if (!key) return { active: false, selected: null as string | null, models: [] as import("./direct-build").DirectBuildModel[], error: null as string | null };
    const [result, selected] = await Promise.all([directBuildModels(data.provider, key), readDirectBuildModel(data.provider)]);
    return { active: true, selected, models: result.ok ? result.models : [], error: result.ok ? null : result.error };
  });

export const selectDirectBuildModel = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ provider: directProviderInput, model: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const uid = await ownerOnly(context);
    const { saveDirectBuildModel } = await import("./direct-build.server");
    await saveDirectBuildModel(data.provider, data.model, uid);
    return { ok: true };
  });
