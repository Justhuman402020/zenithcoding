import { OPENAI_BASE_URL, OPENAI_BUILD_ID, cleanOpenAIKey, openaiModelAllowed, parseOpenAIModels, type OpenAIModel } from "./openai-build";

/** Lists the models an OpenAI key can use. Free: no message is sent, no tokens used. */
export async function openaiModels(apiKey: string): Promise<{ ok: true; models: OpenAIModel[] } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${OPENAI_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${cleanOpenAIKey(apiKey)}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { ok: false, error: res.status === 401 || res.status === 403 ? "OpenAI rejected this key" : `OpenAI answered ${res.status}` };
    const models = parseOpenAIModels(await res.json());
    if (!models.length) return { ok: false, error: "This OpenAI key has no models" };
    return { ok: true, models };
  } catch {
    return { ok: false, error: "Could not reach OpenAI" };
  }
}

async function upsert(field: "apiKey" | "model", value: string, userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptSecret } = await import("./secrets-crypto.server");
  const { error } = await supabaseAdmin.from("platform_integration_keys" as any).upsert({ service: "build_openai", field, value_encrypted: await encryptSecret(value), updated_by: userId, updated_at: new Date().toISOString() } as any);
  if (error) throw new Error("Could not save OpenAI setting");
}

export async function readOpenAIKey() {
  const { getIntegrationKey } = await import("./integration-keys.server");
  return getIntegrationKey("build_openai", "apiKey");
}
export async function readOpenAIModel() {
  const { getIntegrationKey } = await import("./integration-keys.server");
  return getIntegrationKey("build_openai", "model");
}
/** Saved only after the key passes a live model-list test. */
export async function saveOpenAIKey(apiKey: string, userId: string) {
  const r = await openaiModels(apiKey);
  if (!r.ok) throw new Error(r.error);
  await upsert("apiKey", cleanOpenAIKey(apiKey), userId);
  return r.models.length;
}
export async function saveOpenAIModel(model: string, userId: string) {
  const key = await readOpenAIKey();
  if (!key) throw new Error("Activate your OpenAI key first");
  const r = await openaiModels(key);
  if (!r.ok) throw new Error(r.error);
  if (!openaiModelAllowed(r.models, model)) throw new Error("This model is not on your OpenAI key. Refresh models.");
  await upsert("model", model, userId);
}

/** Owner-chosen OpenAI build. Never falls back to another engine. */
export async function loadOpenAIBuild(savedModel?: string): Promise<{ ok: true; providerId: string; baseURL: string; apiKey: string; model: string } | { ok: false; message: string }> {
  const apiKey = await readOpenAIKey();
  const model = savedModel ?? await readOpenAIModel();
  if (!apiKey) return { ok: false, message: "No OpenAI API key is active. A ChatGPT subscription is not an API key. Open Admin → AI Models → Build engine, paste your OpenAI key, tap Test then Activate." };
  if (!model) return { ok: false, message: "No OpenAI build model is selected. Open Admin → AI Models → Build engine and choose one." };
  return { ok: true, providerId: OPENAI_BUILD_ID, baseURL: OPENAI_BASE_URL, apiKey, model };
}
