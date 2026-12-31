import { isDirectBuildProvider, type EditorBuildEngine } from "./direct-build";

// Sends one tiny "hi" to a build engine so the owner can see which one answers.
export type HiResult = { ok: boolean; engine: string; model: string; reply: string; ms: number };

export async function sayHi(engine: EditorBuildEngine, ref?: { provider?: string; model: string }): Promise<HiResult> {
  const { generateText } = await import("ai");
  const started = Date.now();
  let model = ref?.model ?? "";
  try {
    let llm: any;
    if (engine === "openai") {
      const { loadOpenAIBuild } = await import("./openai-build.server");
      const cb = await loadOpenAIBuild();
      if (!cb.ok) return { ok: false, engine, model, reply: cb.message, ms: 0 };
      model = ref?.model || cb.model;
      llm = (await import("@ai-sdk/openai")).createOpenAI({ apiKey: cb.apiKey, baseURL: cb.baseURL }).responses(model);
    } else if (isDirectBuildProvider(engine)) {
      const { loadDirectBuild } = await import("./direct-build.server");
      const cb = await loadDirectBuild(engine);
      if (!cb.ok) return { ok: false, engine, model, reply: cb.message, ms: 0 };
      model = ref?.model || cb.model;
      const { createGroqProvider } = await import("./chat-tools.server");
      llm = createGroqProvider(cb.apiKey, cb.baseURL)(model);
    } else {
      const { createGroqProvider } = await import("./chat-tools.server");
      if (engine === "claude") {
        const { loadClaudeBuild } = await import("./claude-build.server");
        const cb = await loadClaudeBuild();
        if (!cb.ok) return { ok: false, engine, model, reply: cb.message, ms: 0 };
        model = ref?.model || cb.model;
        llm = createGroqProvider(cb.apiKey, cb.baseURL)(model);
      } else {
        if (!ref) return { ok: false, engine, model, reply: "Pick an OpenRouter build model first.", ms: 0 };
        const { loadProviderRegistry } = await import("./model-router.server");
        const { providers, keys } = await loadProviderRegistry();
        const p = providers.find((x) => x.id === ref.provider);
        if (!p || !keys[p.id] || !/^https:\/\/openrouter\.ai\/api\/v1/.test(p.baseURL)) return { ok: false, engine, model, reply: "The selected model is not on a saved OpenRouter key.", ms: 0 };
        const key = keys[p.id];
        if (!key) return { ok: false, engine, model, reply: "No saved OpenRouter key.", ms: 0 };
        llm = createGroqProvider(key, p.baseURL)(ref.model);
      }
    }
    const r = await generateText({ model: llm, prompt: "hi", maxRetries: 0, maxOutputTokens: 60, abortSignal: AbortSignal.timeout(45_000) });
    return { ok: true, engine, model, reply: r.text.trim().slice(0, 300) || "(empty reply)", ms: Date.now() - started };
  } catch (e: any) {
    const status = e?.statusCode ? `HTTP ${e.statusCode}: ` : "";
    let msg = "";
    try { msg = JSON.parse(e?.responseBody ?? "")?.error?.message ?? ""; } catch {}
    return { ok: false, engine, model, reply: (status + (msg || e?.message || "Failed")).slice(0, 300), ms: Date.now() - started };
  }
}
