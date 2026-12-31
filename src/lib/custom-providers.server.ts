// Extra AI providers the admin adds from the panel (name + API base URL + key).
// Keys are encrypted at rest and only ever decrypted on the server.

import type { ProviderOption } from "./ai-providers";
import { guessModelMeta } from "./ai-providers";
import { importedModelIds } from "./model-board-search";

export type CustomProviderRow = {
  id: string;
  label: string;
  base_url: string;
  key_encrypted: string;
  created_at: string;
};

export function slugifyProviderId(label: string) {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug ? `custom-${slug}` : `custom-${Date.now()}`;
}

/** Normalises whatever the admin pastes into an OpenAI-compatible base URL. */
export function normalizeBaseUrl(input: string) {
  let url = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/(chat\/completions|models)$/i, "");
  return url;
}

export async function loadCustomProviders(): Promise<Array<ProviderOption & { apiKey: string; savedAt: string | null }>> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decryptSecret } = await import("./secrets-crypto.server");
    const { data } = await supabaseAdmin
      .from("custom_ai_providers")
      .select("id, label, base_url, key_encrypted, created_at, imported_models")
      .order("created_at", { ascending: true });
    const out: Array<ProviderOption & { apiKey: string; savedAt: string | null }> = [];
    for (const row of data ?? []) {
      let apiKey = "";
      try {
        apiKey = await decryptSecret(row.key_encrypted as string);
      } catch {
        continue;
      }
      out.push({
        id: row.id as string,
        label: row.label as string,
        envKey: `CUSTOM_${(row.id as string).toUpperCase()}`,
        baseURL: row.base_url as string,
        docs: row.base_url as string,
        models: importedModelIds(row.imported_models).map((id) => guessModelMeta(row.id as string, id)),
        apiKey: apiKey.trim(),
        savedAt: (row.created_at as string | null) ?? null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Adds the securely saved GitHub access token as its own entry, unless that exact token is already saved. */
function withGitHubToken(list: Array<ProviderOption & { apiKey: string }>) {
  const token = (process.env["GITHUB_MODELS_TOKEN"] ?? "").trim();
  if (!token) return list;
  if (list.some((p) => p.apiKey === token)) return list;
  const id = list.some((p) => p.id === "custom-github-models") ? "custom-github-models-chat" : "custom-github-models";
  const count = list.filter((p) => p.label.startsWith("GitHub Models")).length;
  list.push({
    id,
    label: count ? `GitHub Models #${count + 1}` : "GitHub Models",
    envKey: "GITHUB_MODELS_TOKEN",
    baseURL: "https://models.github.ai/inference",
    docs: "https://github.com/marketplace/models",
    models: [],
    apiKey: token,
  });
  return list;
}

/**
 * Lists the chat model ids a credential can reach, using each provider's own listing endpoint.
 * GitHub Models is special: the credential is a personal access token (sent as a Bearer token)
 * and its catalog lives at /catalog/models, not under the inference base URL.
 */
export async function listModelIds(
  baseURL: string,
  apiKey: string,
): Promise<{ ok: boolean; error: string | null; models: string[] }> {
  try {
    const isGitHub = /models\.github\.ai/i.test(baseURL);
    apiKey = apiKey.trim().replace(/^Bearer\s+/i, "");
    const cf = /api\.cloudflare\.com\/client\/v4\/accounts\/([^/]+)\/ai/i.exec(baseURL);
    if (cf) {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${cf[1]}/ai/models/search?per_page=200`,
        { headers: { Authorization: `Bearer ${apiKey}` } },
      );
      const text = await res.text().catch(() => "");
      let json: { success?: boolean; result?: Array<{ name?: string; task?: { name?: string } | string }>; errors?: Array<{ message?: string }> } | null = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (!res.ok || !json?.success) {
        const msg = json?.errors?.[0]?.message ?? text.slice(0, 200) ?? "request rejected";
        const hint = res.status === 403 || res.status === 401 ? " (check the token has Workers AI Read permission and the Account ID is right)" : "";
        return { ok: false, error: `${res.status}: ${msg}${hint}`, models: [] };
      }
      const models = (json.result ?? [])
        .filter((m) => {
          const task = typeof m.task === "string" ? m.task : m.task?.name;
          return !task || /text generation|text-to-text|image-text|vision|multimodal/i.test(task);
        })
        .map((m) => m.name)
        .filter((n): n is string => !!n);
      if (!models.includes("@cf/meta/llama-3.2-11b-vision-instruct")) models.push("@cf/meta/llama-3.2-11b-vision-instruct");
      if (!models.length) return { ok: false, error: "The token worked but no text models were returned.", models };
      return { ok: true, error: null, models };
    }
    if (isGitHub && !apiKey) apiKey = (process.env["GITHUB_MODELS_TOKEN"] ?? "").trim();
    const url = isGitHub ? "https://models.github.ai/catalog/models" : `${baseURL}/models`;
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
    if (isGitHub) headers["X-GitHub-Api-Version"] = "2022-11-28";
    if (isGitHub) headers.Accept = "application/vnd.github+json";
    let res = await fetch(url, { headers });
    // Ollama tunnels (and other relays) answer 404 at /models but list models at /v1/models
    // — the same path Chat helper keys already uses. Retry once at /v1/models before failing.
    if (!res.ok && res.status === 404 && !isGitHub) {
      const retry = await fetch(`${baseURL}/v1/models`, { headers });
      if (retry.ok) res = retry;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `${res.status}: ${text.slice(0, 200) || "request rejected"}`, models: [] };
    }
    const body = await res.text().catch(() => "");
    let json: { data?: Array<{ id?: string }> } | Array<{ id?: string }> | null = null;
    try {
      json = JSON.parse(body);
    } catch {
      json = null;
    }
    const raw = json ? (Array.isArray(json) ? json : (json.data ?? [])) : [];
    let models = raw.map((m) => m.id).filter((id): id is string => !!id);
    // Some networks answer with a plain "OK" instead of the list — the token was accepted, so use known GitHub models.
    if (!models.length && isGitHub) models = [...GITHUB_FALLBACK_MODELS];
    // Alibaba Model Studio: make sure the main Qwen coding/chat models are always offered.
    if (/aliyuncs\.com/i.test(baseURL)) models = [...new Set([...QWEN_MODELS, ...models])];
    if (!models.length) return { ok: false, error: "The credential worked but no models were returned.", models };
    return { ok: true, error: null, models };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not reach that address", models: [] };
  }
}

const QWEN_MODELS = ["qwen2.5-coder-32b-instruct", "qwen-plus", "qwen-max", "qwen-turbo", "qwen3-coder-plus"];

const GITHUB_FALLBACK_MODELS = [
  "openai/gpt-4.1",
  "openai/gpt-4.1-mini",
  "openai/gpt-4o",
  "openai/gpt-4o-mini",
  "meta/llama-3.3-70b-instruct",
  "mistral-ai/mistral-small-2503",
  "deepseek/deepseek-v3-0324",
];

/** Verifies a pasted credential by listing the models it can reach. */
export async function testProviderKey(baseURL: string, apiKey: string) {
  // OpenRouter lists its models to anyone, so only its key endpoint proves the key is real.
  if (/^https:\/\/openrouter\.ai\//i.test(baseURL)) {
    const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${apiKey.trim().replace(/^Bearer\s+/i, "")}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res) return { ok: false, error: "OpenRouter did not answer. Try again.", models: [] as string[] };
    if (!res.ok) return { ok: false, error: "OpenRouter rejected this key. OpenRouter keys start with sk-or- and come from openrouter.ai/keys.", models: [] as string[] };
  }
  return listModelIds(baseURL, apiKey);
}
