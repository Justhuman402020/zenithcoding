// Morph Apply (https://docs.morphllm.com/api-reference/endpoint/apply): OpenAI-compatible
// POST /v1/chat/completions with <instruction>/<code>/<update>. Morph only merges;
// the selected reasoning model still decides what to change.
export const MORPH_BASE = "https://api.morphllm.com/v1";
export const MORPH_MODELS = ["morph-v3-fast", "morph-v3-large"] as const;

export function morphConfigured() { return !!process.env["MORPH_API_KEY"]; }

export type MorphResult =
  | { ok: true; merged: string; inputTokens: number | null; outputTokens: number | null; durationMs: number }
  | { ok: false; error: string; durationMs: number };

export async function morphApply(args: { model: string; instruction: string; code: string; update: string; signal?: AbortSignal }): Promise<MorphResult> {
  const key = process.env["MORPH_API_KEY"];
  const t0 = Date.now();
  if (!key) return { ok: false, error: "MORPH_API_KEY is not saved.", durationMs: 0 };
  try {
    const r = await fetch(`${MORPH_BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: args.model, stream: false, temperature: 0,
        messages: [{ role: "user", content: `<instruction>${args.instruction}</instruction>\n<code>${args.code}</code>\n<update>${args.update}</update>` }],
      }),
      signal: args.signal ?? AbortSignal.timeout(90_000),
    });
    const durationMs = Date.now() - t0;
    if (!r.ok) return { ok: false, error: `Morph ${r.status}: ${(await r.text().catch(() => "")).slice(0, 160)}`, durationMs };
    const j = (await r.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const merged = j.choices?.[0]?.message?.content ?? "";
    return { ok: true, merged, inputTokens: j.usage?.prompt_tokens ?? null, outputTokens: j.usage?.completion_tokens ?? null, durationMs };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Morph did not answer", durationMs: Date.now() - t0 };
  }
}

/** Key check against the models list (no completion is generated). */
export async function testMorph(): Promise<{ ok: boolean; message: string }> {
  const key = process.env["MORPH_API_KEY"];
  if (!key) return { ok: false, message: "MORPH_API_KEY is not saved yet." };
  try {
    const r = await fetch(`${MORPH_BASE}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
    return r.ok ? { ok: true, message: "Morph accepted the key." } : { ok: false, message: `Morph answered ${r.status}.` };
  } catch { return { ok: false, message: "Morph did not answer." }; }
}
