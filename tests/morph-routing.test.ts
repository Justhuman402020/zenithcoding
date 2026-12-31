import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { morphAvailable, morphModelId, MORPH_ROUTER_BASE } from "../src/lib/morph-routing";

const mocks = vi.hoisted(() => ({ registry: vi.fn(), workspace: vi.fn(), catalog: vi.fn(), generate: vi.fn(), client: vi.fn() }));
vi.mock("../src/lib/model-router.server", () => ({ loadProviderRegistry: mocks.registry }));
vi.mock("../src/lib/workspace-ai.server", () => ({ readWorkspaceAI: mocks.workspace, routerModels: mocks.catalog }));
vi.mock("../src/lib/chat-tools.server", () => ({ createGroqProvider: mocks.client }));
vi.mock("ai", () => ({ generateText: mocks.generate }));
import { morphApply, morphProvider, testMorph } from "../src/lib/morph.server";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("MORPH_PROVIDER", "");
  mocks.registry.mockResolvedValue({ providers: [{ id: "build-openrouter", baseURL: MORPH_ROUTER_BASE }], keys: { "build-openrouter": "test-only-credential" } });
  mocks.workspace.mockResolvedValue({ text: { provider: "build-openrouter", model: "reasoning/unchanged" } });
  mocks.catalog.mockResolvedValue({ ok: true, models: [{ id: "morph/morph-v3-fast" }, { id: "morph/morph-v3-large" }] });
  mocks.client.mockReturnValue((id: string) => ({ modelId: id }));
  mocks.generate.mockResolvedValue({ text: "export const value = 2;", usage: { inputTokens: 10, outputTokens: 6 } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Morph editing override through existing OpenRouter", () => {
  it("uses exactly the requested fast and large OpenRouter ids", () => {
    expect(morphModelId("morph-v3-fast")).toBe("morph/morph-v3-fast");
    expect(morphModelId("morph-v3-large")).toBe("morph/morph-v3-large");
    expect(() => morphModelId("reasoning/model")).toThrow();
  });
  it("keeps direct Morph disabled by default and optional only by explicit configuration", () => {
    expect(morphProvider()).toBe("openrouter");
    vi.stubEnv("MORPH_PROVIDER", "direct");
    expect(morphProvider()).toBe("direct");
    expect(morphModelId("morph/morph-v3-fast", "direct")).toBe("morph-v3-fast");
  });
  it("does not substitute another model when fast is missing", () => {
    expect(morphAvailable([{ id: "morph/morph-v3-large" }], "morph-v3-fast")).toBe(false);
  });
  it("checks the saved connection without inference or returning credentials", async () => {
    const result = await testMorph();
    expect(result.ok).toBe(true);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("test-only-credential");
  });
  it("reuses the agent client and only overrides the edit request model", async () => {
    const result = await morphApply({ model: "morph-v3-fast", instruction: "Change value", code: "export const value = 1;", update: "export const value = 2;" });
    expect(result.ok).toBe(true);
    expect(mocks.client).toHaveBeenCalledWith("test-only-credential", MORPH_ROUTER_BASE, expect.any(Function));
    expect(mocks.generate).toHaveBeenCalledWith(expect.objectContaining({ model: { modelId: "morph/morph-v3-fast" }, maxRetries: 0 }));
    expect((await mocks.workspace()).text.model).toBe("reasoning/unchanged");
  });
  it("falls back without a paid request when the model is unavailable", async () => {
    mocks.catalog.mockResolvedValue({ ok: true, models: [] });
    const result = await morphApply({ model: "morph-v3-fast", instruction: "Change value", code: "original", update: "updated" });
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: "OpenRouter does not list morph/morph-v3-fast. Use normal edit tools." });
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("routes the advanced edit to large without changing reasoning selection", async () => {
    await morphApply({ model: "morph-v3-large", instruction: "Change value", code: "original", update: "updated" });
    expect(mocks.generate).toHaveBeenCalledWith(expect.objectContaining({ model: { modelId: "morph/morph-v3-large" } }));
  });
  it("captures confirmed OpenRouter charges separately on the Morph result", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ usage: { cost: 0.000012 } }), { status: 200 })));
    mocks.generate.mockImplementationOnce(async () => {
      const call = mocks.client.mock.calls[0];
      if (!call) throw new Error("Missing agent client");
      const fetchImpl = call[2] as typeof fetch;
      await fetchImpl(`${MORPH_ROUTER_BASE}/chat/completions`);
      return { text: "updated", usage: { inputTokens: 10, outputTokens: 6 } };
    });
    expect(await morphApply({ model: "morph-v3-fast", instruction: "Change value", code: "original", update: "updated" }))
      .toMatchObject({ ok: true, costUsd: 0.000012, provider: "openrouter", model: "morph/morph-v3-fast" });
  });
  it("uses normal edits when no existing OpenRouter connection is present", async () => {
    mocks.registry.mockResolvedValue({ providers: [], keys: {} });
    expect((await testMorph()).ok).toBe(false);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("returns the actual authentication status without switching to direct Morph", async () => {
    mocks.catalog.mockResolvedValue({ ok: false, error: "OpenRouter rejected this key" });
    expect(await testMorph()).toEqual({ ok: false, message: "OpenRouter rejected this key" });
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("does not expose provider error bodies or retry ambiguous paid failures", async () => {
    mocks.generate.mockRejectedValue({ statusCode: 429, responseBody: "test-only-credential private code" });
    const result = await morphApply({ model: "morph-v3-fast", instruction: "Change value", code: "original", update: "updated" });
    expect(result).toMatchObject({ ok: false, error: "Morph editing provider answered HTTP 429. Use normal edit tools." });
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain("test-only-credential");
  });
});