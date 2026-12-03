import { CLAUDE_BASE_URL, CLAUDE_BUILD_ID, cleanClaudeKey, claudeModelAllowed, parseClaudeModels, type ClaudeModel } from "./claude-build";

/** Lists the models a Claude key can use. Free: no message is sent, no tokens used. */
export async function claudeModels(apiKey: string): Promise<{ ok: true; models: ClaudeModel[] } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${CLAUDE_BASE_URL}/models?limit=1000`, {
      headers: { "x-api-key": cleanClaudeKey(apiKey), "anthropic-version": "2023-06-01" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { ok: false, error: res.status === 401 || res.status === 403 ? "Claude rejected this key" : `Claude answered ${res.status}` };
    const models = parseClaudeModels(await res.json());
    if (!models.length) return { ok: false, error: "This Claude key has no models" };
    return { ok: true, models };
  } catch {
    return { ok: false, error: "Could not reach Claude" };
  }
}

async function upsert(field: "apiKey" | "model", value: string, userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptSecret } = await import("./secrets-crypto.server");
  const { error } = await supabaseAdmin.from("platform_integration_keys" as any).upsert({ service: "build_claude", field, value_encrypted: await encryptSecret(value), updated_by: userId, updated_at: new Date().toISOString() } as any);
  if (error) throw new Error("Could not save Claude setting");
}

export async function readClaudeKey() {
  const { getIntegrationKey } = await import("./integration-keys.server");
  return getIntegrationKey("build_claude", "apiKey");
}
export async function readClaudeModel() {
  const { getIntegrationKey } = await import("./integration-keys.server");
  return getIntegrationKey("build_claude", "model");
}
/** Saved only after the key passes a live model-list test. */
export async function saveClaudeKey(apiKey: string, userId: string) {
  const r = await claudeModels(apiKey);
  if (!r.ok) throw new Error(r.error);
  await upsert("apiKey", cleanClaudeKey(apiKey), userId);
  return r.models.length;
}
export async function saveClaudeModel(model: string, userId: string) {
  const key = await readClaudeKey();
  if (!key) throw new Error("Activate your Claude key first");
  const r = await claudeModels(key);
  if (!r.ok) throw new Error(r.error);
  if (!claudeModelAllowed(r.models, model)) throw new Error("This model is not on your Claude key. Refresh models.");
  await upsert("model", model, userId);
}

/** Owner-chosen Claude build. Never falls back to another engine. */
export async function loadClaudeBuild(savedModel?: string): Promise<{ ok: true; providerId: string; baseURL: string; apiKey: string; model: string } | { ok: false; message: string }> {
  const apiKey = await readClaudeKey();
  const model = savedModel ?? await readClaudeModel();
  if (!apiKey) return { ok: false, message: "No Claude key is active. Open Admin → AI Models → Build engine, paste your Claude key, tap Test then Activate." };
  if (!model) return { ok: false, message: "No Claude build model is selected. Open Admin → AI Models → Build engine and choose one." };
  return { ok: true, providerId: CLAUDE_BUILD_ID, baseURL: CLAUDE_BASE_URL, apiKey, model };
}
