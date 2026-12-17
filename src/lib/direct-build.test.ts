import { afterEach, describe, expect, it, vi } from "vitest";
import { DIRECT_BUILD_CONFIG, buildEngineLabel, cleanDirectBuildKey, directBuildModelAllowed, directBuildProvider, parseDirectBuildModels } from "./direct-build";
import { directBuildModels } from "./direct-build.server";
import { agentEngineFor } from "./agent-roster";

afterEach(() => vi.unstubAllGlobals());

describe("additional direct build engines", () => {
  it("parses and sorts the OpenAI-compatible model lists", () => {
    const models = parseDirectBuildModels({ data: [{ id: "grok-4.7" }, { id: "kimi-k3.1-pro", display_name: "Kimi K3.1 Pro" }, { bad: true }] });
    expect(models.map((model) => model.id)).toEqual(["grok-4.7", "kimi-k3.1-pro"]);
    expect(directBuildModelAllowed(models, "grok-4.7")).toBe(true);
    expect(directBuildModelAllowed(models, "unlisted")).toBe(false);
  });

  it("cleans pasted keys and names every editor choice", () => {
    expect(cleanDirectBuildKey(" Bearer fake-key ")).toBe("fake-key");
    expect(buildEngineLabel("xai")).toBe("Grok");
    expect(buildEngineLabel("perplexity")).toBe("Perplexity");
    expect(buildEngineLabel("kimi")).toBe("Kimi");
  });

  it("keeps each saved job on its original provider", () => {
    expect(directBuildProvider("xai", null)).toBe("xai");
    expect(directBuildProvider("perplexity", null)).toBe("perplexity");
    expect(directBuildProvider("kimi", null)).toBe("kimi");
    expect(directBuildProvider("openai", DIRECT_BUILD_CONFIG.xai.providerId)).toBe("xai");
    expect(directBuildProvider("xai", DIRECT_BUILD_CONFIG.perplexity.providerId)).toBe("perplexity");
    expect(directBuildProvider("perplexity", DIRECT_BUILD_CONFIG.kimi.providerId)).toBe("kimi");
  });

  for (const provider of ["xai", "perplexity", "kimi"] as const) {
    it(`tests ${provider} with one free model-list GET and no inference body`, async () => {
      const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: `${provider}-model` }] }), { status: 200 }));
      vi.stubGlobal("fetch", request);
      expect(await directBuildModels(provider, "fake-test-key")).toMatchObject({ ok: true, models: [{ id: `${provider}-model` }] });
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0]?.[0]).toBe(`${DIRECT_BUILD_CONFIG[provider].baseURL}/models`);
      expect(request.mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: "Bearer fake-test-key" } });
      expect(request.mock.calls[0]?.[1]?.body).toBeUndefined();
    });
  }

  it("assigns new work to the chosen provider's own agent roster", () => {
    const flags = { planMode: false, editorAuto: false, imageBuild: false, openaiBuild: false, claudeBuild: false, xaiBuild: false, perplexityBuild: false, kimiBuild: false, ollamaBuild: false };
    expect(agentEngineFor({ ...flags, xaiBuild: true })).toBe("xai");
    expect(agentEngineFor({ ...flags, perplexityBuild: true })).toBe("perplexity");
    expect(agentEngineFor({ ...flags, kimiBuild: true })).toBe("kimi");
    expect(agentEngineFor({ ...flags, xaiBuild: true, planMode: true })).toBeNull();
    expect(agentEngineFor({ ...flags, kimiBuild: true, imageBuild: true })).toBeNull();
  });

  it("does not fall back when a provider rejects its key", async () => {
    const request = vi.fn().mockResolvedValue(new Response("", { status: 401 }));
    vi.stubGlobal("fetch", request);
    expect(await directBuildModels("xai", "fake-test-key")).toEqual({ ok: false, error: "Grok rejected this key" });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("explains exhausted Perplexity API credits without retrying", async () => {
    const request = vi.fn().mockResolvedValue(new Response("insufficient_quota", { status: 401 }));
    vi.stubGlobal("fetch", request);
    expect(await directBuildModels("perplexity", "fake-test-key")).toMatchObject({ ok: false, error: expect.stringContaining("API credits are exhausted") });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
