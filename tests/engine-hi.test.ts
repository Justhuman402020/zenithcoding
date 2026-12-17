import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ generate: vi.fn(), response: vi.fn(), compatible: vi.fn() }));
vi.mock("ai", () => ({ generateText: mocks.generate }));
vi.mock("@ai-sdk/openai", () => ({ createOpenAI: () => ({ responses: mocks.response }) }));
vi.mock("../src/lib/openai-build.server", () => ({ loadOpenAIBuild: async () => ({ ok: true, model: "saved-gpt", apiKey: "test", baseURL: "https://example.invalid" }) }));
vi.mock("../src/lib/claude-build.server", () => ({ loadClaudeBuild: async () => ({ ok: true, model: "saved-claude", apiKey: "test", baseURL: "https://example.invalid" }) }));
vi.mock("../src/lib/direct-build.server", () => ({ loadDirectBuild: async (provider: string) => ({ ok: true, model: `saved-${provider}`, apiKey: "test", baseURL: "https://example.invalid" }) }));
vi.mock("../src/lib/chat-tools.server", () => ({ createGroqProvider: () => mocks.compatible }));
vi.mock("../src/lib/model-router.server", () => ({ loadProviderRegistry: async () => ({ providers: [{ id: "router", baseURL: "https://openrouter.ai/api/v1" }], keys: { router: "test" } }) }));
import { sayHi } from "../src/lib/engine-hi.server";
beforeEach(() => { vi.clearAllMocks(); mocks.generate.mockResolvedValue({ text: "Hello!" }); });
it("tests the clicked GPT model instead of the saved build model", async () => {
  const result = await sayHi("openai", { model: "clicked-gpt" });
  expect(mocks.response).toHaveBeenCalledWith("clicked-gpt");
  expect(result.model).toBe("clicked-gpt");
  expect(mocks.generate).toHaveBeenCalledTimes(1);
});
it("tests the clicked Claude model instead of the saved build model", async () => {
  const result = await sayHi("claude", { model: "clicked-claude" });
  expect(mocks.compatible).toHaveBeenCalledWith("clicked-claude");
  expect(result.model).toBe("clicked-claude");
  expect(mocks.generate).toHaveBeenCalledTimes(1);
});
it("tests the clicked Grok, Perplexity or Kimi model with that provider's saved key", async () => {
  for (const engine of ["xai", "perplexity", "kimi"] as const) {
    const result = await sayHi(engine, { model: `clicked-${engine}` });
    expect(mocks.compatible).toHaveBeenCalledWith(`clicked-${engine}`);
    expect(result.model).toBe(`clicked-${engine}`);
  }
  expect(mocks.generate).toHaveBeenCalledTimes(3);
});
it("tests only the clicked OpenRouter model using its saved provider", async () => {
  const result = await sayHi("openrouter", { provider: "router", model: "clicked-router" });
  expect(mocks.compatible).toHaveBeenCalledWith("clicked-router");
  expect(result.reply).toBe("Hello!");
  expect(mocks.generate).toHaveBeenCalledTimes(1);
});
