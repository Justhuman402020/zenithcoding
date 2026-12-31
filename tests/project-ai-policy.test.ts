import { describe, it, expect } from "vitest";
import { canEnable, siteChatDecision, nextDayCount, cleanMessages, pickSiteChatModel, SITE_CHAT_DAILY_CAP } from "@/lib/project-ai-policy";

describe("Use Cloudflare for this project", () => {
  it("won't turn on while the Cloudflare pool is off", () => {
    expect(canEnable(false).ok).toBe(false);
    expect(canEnable(true).ok).toBe(true);
  });
  it("switch off stops the site's AI right away", () => {
    expect(siteChatDecision({ enabled: false, poolEnabled: true, dayRequests: 0 })).toMatchObject({ ok: false, status: 403 });
  });
  it("pool off pauses site chat", () => {
    expect(siteChatDecision({ enabled: true, poolEnabled: false, dayRequests: 0 })).toMatchObject({ ok: false, status: 503 });
  });
  it("daily cap blocks extra requests", () => {
    expect(siteChatDecision({ enabled: true, poolEnabled: true, dayRequests: SITE_CHAT_DAILY_CAP })).toMatchObject({ ok: false, status: 429 });
    expect(siteChatDecision({ enabled: true, poolEnabled: true, dayRequests: 3 }).ok).toBe(true);
  });
  it("daily count resets on a new day", () => {
    expect(nextDayCount("2026-11-04", 40, "2026-11-05")).toBe(1);
    expect(nextDayCount("2026-11-05", 40, "2026-11-05")).toBe(41);
  });
  it("rejects messages without a user turn", () => {
    expect(cleanMessages([{ role: "system", content: "hi" }])).toBeNull();
    expect(cleanMessages([{ role: "user", content: "hi" }])).toHaveLength(1);
  });
  it("uses the project's picked model, else the owner's selected model", () => {
    expect(pickSiteChatModel("@cf/zai-org/glm-4.7", "@cf/qwen/qwen3.8-27b")).toBe("@cf/zai-org/glm-4.7");
    expect(pickSiteChatModel(null, "@cf/qwen/qwen3.8-27b")).toBe("@cf/qwen/qwen3.8-27b");
    expect(pickSiteChatModel("   ", "@cf/qwen/qwen3.8-27b")).toBe("@cf/qwen/qwen3.8-27b");
    expect(pickSiteChatModel("x".repeat(121), "@cf/qwen/qwen3.8-27b")).toBe("@cf/qwen/qwen3.8-27b");
  });
});

import { brainFailure, helperPath, helperSource, rewirePrompt, usableBrainBase } from "@/lib/project-ai-policy";
import { resolveBrainBase } from "@/lib/brain-base";

describe("site chat connector", () => {
  const sse = (frames: string[]) => new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(new TextEncoder().encode(f)); c.close(); } }), { status: 200 });
  const load = (fetchImpl: (url: string, init: any) => Promise<Response>) => {
    const win: any = {};
    new Function("window", "fetch", helperSource("https://app.example/api/public/sites/ai/chat", "chai_test"))(win, fetchImpl);
    return win.CodeHavenAI as { chat: (m: unknown[], o?: any) => Promise<string> };
  };

  it("sits in src/ for bundled apps and at the root for plain pages", () => {
    expect(helperPath(true)).toBe("src/code-haven-ai.js");
    expect(helperPath(false)).toBe("code-haven-ai.js");
  });
  it("sends the site token and streams the reply, even when a frame is split", async () => {
    let seen: any;
    const ai = load(async (url, init) => { seen = { url, init }; return sse(['data: {"choices":[{"delta":{"content":"Hel"}}]}\n\ndata: {"choi', 'ces":[{"delta":{"content":"lo"}}]}\n\n: waiting\n\ndata: [DONE]\n\n']); });
    const pieces: string[] = [];
    await expect(ai.chat([{ role: "user", content: "Hi" }], { onText: (p: string) => pieces.push(p) })).resolves.toBe("Hello");
    expect(pieces).toEqual(["Hel", "lo"]);
    expect(seen.url).toBe("https://app.example/api/public/sites/ai/chat");
    expect(seen.init.headers.authorization).toBe("Bearer chai_test");
    expect(JSON.parse(seen.init.body)).toMatchObject({ stream: true, messages: [{ role: "user", content: "Hi" }] });
  });
  it("reports AI off as status 403", async () => {
    const ai = load(async () => new Response(JSON.stringify({ error: "AI is off for this site." }), { status: 403 }));
    await expect(ai.chat([])).rejects.toMatchObject({ status: 403, message: "AI is off for this site." });
  });
  it("fails instead of pretending when no reply text arrives", async () => {
    const ai = load(async () => sse(["data: [DONE]\n\n"]));
    await expect(ai.chat([])).rejects.toThrow("no reply");
  });
  it("surfaces an error frame from the stream", async () => {
    const ai = load(async () => sse(['data: {"error":"Daily quota used"}\n\n']));
    await expect(ai.chat([])).rejects.toThrow("Daily quota used");
  });
  it("tells the agent to load the file the right way and never use a key or Worker", () => {
    expect(rewirePrompt("code-haven-ai.js", "brain")).toContain('<script src="code-haven-ai.js"></script>');
    expect(rewirePrompt("src/code-haven-ai.js", "cloudflare")).toContain('import "./code-haven-ai.js";');
    expect(rewirePrompt()).toMatch(/Never call an AI provider, a Worker/);
  });
});

describe("Brain key as the site chat source", () => {
  it("finds the address from the saved URL, else from a known provider name", () => {
    expect(resolveBrainBase("url_key", "https://x.test/v1", null, "Nvidia 1")).toBe("https://x.test/v1");
    expect(resolveBrainBase("key", null, null, "Nvidia #2")).toBe("https://integrate.api.nvidia.com/v1");
    expect(resolveBrainBase("key", null, null, "Pixabay api key")).toBeNull();
  });
  it("accepts only real web addresses", () => {
    expect(usableBrainBase("https://x.test/v1/")).toBe("https://x.test/v1");
    expect(usableBrainBase(null)).toBeNull();
    expect(usableBrainBase("ftp://x.test")).toBeNull();
  });
  it("explains failures without provider text", () => {
    expect(brainFailure(401, "bad key sk-123")).not.toContain("sk-123");
    expect(brainFailure(404, "model not found")).toMatch(/not available/);
    expect(brainFailure(429, "")).toMatch(/busy/);
  });
});
