import { DIRECT_BUILD_CONFIG, cleanDirectBuildKey, directBuildModelAllowed, parseDirectBuildModels, type DirectBuildModel, type DirectBuildProvider } from "./direct-build";

/** A free authenticated model-list GET proves the key without sending inference. */
export async function directBuildModels(provider: DirectBuildProvider, apiKey: string): Promise<{ ok: true; models: DirectBuildModel[] } | { ok: false; error: string }> {
  const config = DIRECT_BUILD_CONFIG[provider];
  try {
    const res = await fetch(`${config.baseURL}/models`, {
      headers: { Authorization: `Bearer ${cleanDirectBuildKey(apiKey)}` },
      signal: AbortSignal.timeout(20_000),
    });
    const body = await res.text();
    if (!res.ok) {
      if (provider === "perplexity" && res.status === 401 && body.includes("insufficient_quota")) return { ok: false, error: "Perplexity API credits are exhausted. Buy API credits at https://console.perplexity.ai for this key's account; API credits are separate from Perplexity Pro." };
      return { ok: false, error: res.status === 401 || res.status === 403 ? `${config.shortLabel} rejected this key` : `${config.shortLabel} answered ${res.status}` };
    }
    let json: unknown;
    try { json = JSON.parse(body); } catch { return { ok: false, error: `${config.shortLabel} returned an unreadable model list` }; }
    const models = parseDirectBuildModels(json);
    if (!models.length) return { ok: false, error: `This ${config.shortLabel} key has no models` };
    return { ok: true, models };
  } catch {
    return { ok: false, error: `Could not reach ${config.shortLabel}` };
  }
}

async function upsert(provider: DirectBuildProvider, field: "apiKey" | "model", value: string, userId: string) {
  const config = DIRECT_BUILD_CONFIG[provider];
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptSecret } = await import("./secrets-crypto.server");
  const { error } = await supabaseAdmin.from("platform_integration_keys" as any).upsert({ service: config.service, field, value_encrypted: await encryptSecret(value), updated_by: userId, updated_at: new Date().toISOString() } as any);
  if (error) throw new Error(`Could not save ${config.shortLabel} setting`);
}

export async function readDirectBuildKey(provider: DirectBuildProvider) {
  const { getIntegrationKey } = await import("./integration-keys.server");
  return getIntegrationKey(DIRECT_BUILD_CONFIG[provider].service, "apiKey");
}

export async function readDirectBuildModel(provider: DirectBuildProvider) {
  const { getIntegrationKey } = await import("./integration-keys.server");
  return getIntegrationKey(DIRECT_BUILD_CONFIG[provider].service, "model");
}

/** Saves only after the provider's free model-list test passes. */
export async function saveDirectBuildKey(provider: DirectBuildProvider, apiKey: string, userId: string) {
  const result = await directBuildModels(provider, apiKey);
  if (!result.ok) throw new Error(result.error);
  await upsert(provider, "apiKey", cleanDirectBuildKey(apiKey), userId);
  return result.models.length;
}

export async function saveDirectBuildModel(provider: DirectBuildProvider, model: string, userId: string) {
  const config = DIRECT_BUILD_CONFIG[provider];
  const key = await readDirectBuildKey(provider);
  if (!key) throw new Error(`Activate your ${config.shortLabel} key first`);
  const result = await directBuildModels(provider, key);
  if (!result.ok) throw new Error(result.error);
  if (!directBuildModelAllowed(result.models, model)) throw new Error(`This model is not on your ${config.shortLabel} key. Refresh models.`);
  await upsert(provider, "model", model, userId);
}

/** Owner-chosen direct build. Recovery may pass the job's original model snapshot. */
export async function loadDirectBuild(provider: DirectBuildProvider, savedModel?: string): Promise<{ ok: true; providerId: string; baseURL: string; apiKey: string; model: string; label: string } | { ok: false; message: string }> {
  const config = DIRECT_BUILD_CONFIG[provider];
  const apiKey = await readDirectBuildKey(provider);
  const model = savedModel ?? await readDirectBuildModel(provider);
  if (!apiKey) return { ok: false, message: `No ${config.shortLabel} API key is active. Open Admin → AI Models → Build engine, paste your ${config.shortLabel} key, tap Test then Activate.` };
  if (!model) return { ok: false, message: `No ${config.shortLabel} build model is selected. Open Admin → AI Models → Build engine and choose one.` };
  return { ok: true, providerId: config.providerId, baseURL: config.baseURL, apiKey, model, label: config.label };
}
