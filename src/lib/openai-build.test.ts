import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanOpenAIKey, directBuildProvider, ollamaBuildAllowed, openaiModelAllowed, parseOpenAIModels } from "./openai-build";
import { openaiModels } from "./openai-build.server";

afterEach(() => vi.unstubAllGlobals());
describe("OpenAI backup builds", () => {
  it("shows every model listed by the key, sorted by name", () => {
    const models = parseOpenAIModels({ data: [{ id: "gpt-5" }, { id: "gpt-4.1" }, { id: "dall-e-3" }, { bad: 1 }] });
    expect(models.map((model) => model.id)).toEqual(["dall-e-3", "gpt-4.1", "gpt-5"]);
  });
  it("only permits models actually listed for the key", () => {
    const models = parseOpenAIModels({ data: [{ id: "gpt-5" }] });
    expect(openaiModelAllowed(models, "gpt-5")).toBe(true);
    expect(openaiModelAllowed(models, "claude-sonnet-4-5")).toBe(false);
  });
  it("cleans pasted API keys", () => {
    expect(cleanOpenAIKey(" Bearer fake-test-key ")).toBe("fake-test-key");
  });
  it("tests the key using only a model-list GET, never paid inference", async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "gpt-5" }] }), { status: 200 }));
    vi.stubGlobal("fetch", request);
    expect(await openaiModels("fake-test-key")).toMatchObject({ ok: true, models: [{ id: "gpt-5" }] });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toBe("https://api.openai.com/v1/models");
    expect(request.mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: "Bearer fake-test-key" } });
    expect(request.mock.calls[0]?.[1]?.body).toBeUndefined();
  });
  it("a rejected OpenAI key stops without contacting another provider", async () => {
    const request = vi.fn().mockResolvedValue(new Response("", { status: 401 }));
    vi.stubGlobal("fetch", request);
    expect(await openaiModels("fake-test-key")).toEqual({ ok: false, error: "OpenAI rejected this key" });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("replaces Ollama with OpenAI for new builds", () => {
    expect(directBuildProvider("openai", null)).toBe("openai");
    expect(ollamaBuildAllowed(false, "ollama-saved")).toBe(false);
    expect(ollamaBuildAllowed(true, null)).toBe(false);
  });
  it("lets a pre-existing Ollama job finish without enabling new builds", () => {
    expect(ollamaBuildAllowed(true, "ollama-saved")).toBe(true);
  });
  it("keeps the saved OpenAI or Claude engine on recovery", () => {
    expect(directBuildProvider("claude", "build-openai")).toBe("openai");
    expect(directBuildProvider("openai", "build-claude")).toBe("claude");
  });
});