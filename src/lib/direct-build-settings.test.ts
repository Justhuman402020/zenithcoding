import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saved = vi.hoisted(() => new Map<string, string>());
const upsert = vi.hoisted(() => vi.fn(async (row: { service: string; field: string; value_encrypted: string }) => {
  saved.set(`${row.service}.${row.field}`, row.value_encrypted.replace(/^encrypted:/, ""));
  return { error: null };
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ upsert }) } }));
vi.mock("./secrets-crypto.server", () => ({ encryptSecret: async (value: string) => `encrypted:${value}` }));
vi.mock("./integration-keys.server", () => ({ getIntegrationKey: async (service: string, field: string) => saved.get(`${service}.${field}`) ?? null }));

import { DIRECT_BUILD_CONFIG } from "./direct-build";
import { loadDirectBuild, saveDirectBuildKey, saveDirectBuildModel } from "./direct-build.server";

beforeEach(() => { saved.clear(); upsert.mockClear(); });
afterEach(() => vi.unstubAllGlobals());

describe("additional saved build settings", () => {
  it("encrypts a tested key and reads back the chosen model for each provider", async () => {
    for (const provider of ["xai", "perplexity", "kimi"] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: `${provider}-model` }] }))));
      await saveDirectBuildKey(provider, `fake-${provider}-key`, "owner-test");
      await saveDirectBuildModel(provider, `${provider}-model`, "owner-test");
      const service = DIRECT_BUILD_CONFIG[provider].service;
      expect(saved.get(`${service}.apiKey`)).toBe(`fake-${provider}-key`);
      expect(saved.get(`${service}.model`)).toBe(`${provider}-model`);
      expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ service, field: "apiKey", value_encrypted: `encrypted:fake-${provider}-key` }));
      expect(await loadDirectBuild(provider)).toMatchObject({ ok: true, providerId: DIRECT_BUILD_CONFIG[provider].providerId, model: `${provider}-model` });
    }
  });

  it("keeps the old key when its replacement fails the test", async () => {
    saved.set(`${DIRECT_BUILD_CONFIG.xai.service}.apiKey`, "previous-fake-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    await expect(saveDirectBuildKey("xai", "rejected-fake-key", "owner-test")).rejects.toThrow("Grok rejected this key");
    expect(upsert).not.toHaveBeenCalled();
    expect(saved.get(`${DIRECT_BUILD_CONFIG.xai.service}.apiKey`)).toBe("previous-fake-key");
  });

  it("rejects a model that the tested key does not list", async () => {
    saved.set(`${DIRECT_BUILD_CONFIG.kimi.service}.apiKey`, "fake-test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "kimi-k3.1-pro" }] }))));
    await expect(saveDirectBuildModel("kimi", "unlisted-model", "owner-test")).rejects.toThrow("This model is not on your Kimi key");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("resumes the job's saved model even after the default selection changes", async () => {
    saved.set(`${DIRECT_BUILD_CONFIG.perplexity.service}.apiKey`, "fake-test-key");
    saved.set(`${DIRECT_BUILD_CONFIG.perplexity.service}.model`, "new-default");
    expect(await loadDirectBuild("perplexity", "job-original")).toMatchObject({ ok: true, model: "job-original" });
  });
});
