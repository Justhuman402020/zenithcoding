// Morph is an editing-only override of the existing authenticated provider client.
import { generateText } from "ai";
import { createGroqProvider } from "./chat-tools.server";
import { loadProviderRegistry } from "./model-router.server";
import { readWorkspaceAI, routerModels } from "./workspace-ai.server";
import { MORPH_DIRECT_BASE, MORPH_ROUTER_BASE, morphAvailable, morphModelId, type MorphProvider } from "./morph-routing";

export const MORPH_BASE = MORPH_ROUTER_BASE;
export const MORPH_MODELS = ["morph-v3-fast", "morph-v3-large"] as const;

// Direct Morph support is opt-in only; failure never switches to it automatically.
export function morphProvider(): MorphProvider {
  return process.env["MORPH_PROVIDER"] === "direct" ? "direct" : "openrouter";
}
async function connection() {
  const provider = morphProvider();
  if (provider === "direct") {
    const key = process.env["MORPH_API_KEY"];
    return key ? { key, provider, baseURL: MORPH_DIRECT_BASE } : null;
  }
  const { keys, providers } = await loadProviderRegistry();
  const workspace = await readWorkspaceAI();
  const selected = workspace.text?.provider;
  const eligible = (id: string) => providers.some((p) => p.id === id && p.baseURL.replace(/\/$/, "") === MORPH_ROUTER_BASE) && !!keys[id];
  // Same manually chosen OpenRouter key where present; otherwise the saved Build key.
  const id = selected && eligible(selected) ? selected : eligible("build-openrouter") ? "build-openrouter" : eligible("openrouter") ? "openrouter" : null;
  const key = id ? keys[id] : null;
  return key ? { key, provider, baseURL: MORPH_ROUTER_BASE } : null;
}
export async function morphConfigured() {
  try { return !!(await connection()); } catch { return false; }
}

export type MorphResult =
  | { ok: true; merged: string; inputTokens: number | null; outputTokens: number | null; durationMs: number; costUsd: number | null; provider: MorphProvider; model: string }
  | { ok: false; error: string; durationMs: number };

export async function morphApply(args: { model: string; instruction: string; code: string; update: string; signal?: AbortSignal }): Promise<MorphResult> {
  const t0 = Date.now();
  try {
    const c = await connection();
    if (!c) return { ok: false, error: "No saved connection for the Morph editing provider. Use normal edit tools.", durationMs: 0 };
    const model = morphModelId(args.model, c.provider);
    if (c.provider === "openrouter") {
      const catalog = await routerModels(c.key);
      if (!catalog.ok) return { ok: false, error: catalog.error, durationMs: Date.now() - t0 };
      if (!morphAvailable(catalog.models, args.model)) return { ok: false, error: `OpenRouter does not list ${model}. Use normal edit tools.`, durationMs: Date.now() - t0 };
    }
    let costUsd: number | null = null;
    // Reuse the agent's authenticated OpenAI-compatible client, with only a per-call model override.
    const client = createGroqProvider(c.key, c.baseURL, async (input, init) => {
      const response = await fetch(input, init);
      if (response.ok) {
        const body = await response.clone().json().catch(() => null) as { usage?: { cost?: number } } | null;
        const cost = body?.usage?.cost;
        if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) costUsd = cost;
      }
      return response;
    });
    const result = await generateText({
      model: client(model), maxRetries: 0, temperature: 0,
      abortSignal: args.signal ? AbortSignal.any([args.signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000),
      messages: [{ role: "user", content: `<instruction>${args.instruction}</instruction>\n<code>${args.code}</code>\n<update>${args.update}</update>` }],
    });
    return { ok: true, merged: result.text, inputTokens: result.usage.inputTokens ?? null, outputTokens: result.usage.outputTokens ?? null,
      durationMs: Date.now() - t0, costUsd, provider: c.provider, model };
  } catch (e) {
    // Provider errors can echo request bodies; never return those bodies or credentials.
    const status = e && typeof e === "object" && "statusCode" in e ? String(e.statusCode) : null;
    return { ok: false, error: status ? `Morph editing provider answered HTTP ${status}. Use normal edit tools.` : "Morph editing request failed or timed out. Use normal edit tools.", durationMs: Date.now() - t0 };
  }
}

/** Authenticated catalog check only: generates no completion and spends no inference balance. */
export async function testMorph(): Promise<{ ok: boolean; message: string }> {
  try {
    const c = await connection();
    if (!c) return { ok: false, message: "No saved connection for the Morph editing provider." };
    if (c.provider === "direct") {
      const r = await fetch(`${c.baseURL}/models`, { headers: { Authorization: `Bearer ${c.key}` }, signal: AbortSignal.timeout(10_000) });
      return { ok: r.ok, message: r.ok ? "Direct Morph accepted the connection; no edit was generated." : `Direct Morph answered HTTP ${r.status}.` };
    }
    const catalog = await routerModels(c.key);
    if (!catalog.ok) return { ok: false, message: catalog.error };
    const missing = MORPH_MODELS.filter((m) => !morphAvailable(catalog.models, m));
    return missing.length ? { ok: false, message: `OpenRouter does not list: ${missing.map((m) => morphModelId(m)).join(", ")}. Normal edit tools remain available.` }
      : { ok: true, message: "Saved OpenRouter connection accepted; morph/morph-v3-fast and morph/morph-v3-large are listed. No paid edit generated." };
  } catch { return { ok: false, message: "Morph connection check failed. Normal edit tools remain available." }; }
}
