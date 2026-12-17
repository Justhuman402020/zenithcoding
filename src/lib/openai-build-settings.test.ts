import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saved = vi.hoisted(() => new Map<string, string>());
const upsert = vi.hoisted(() => vi.fn(async (row: { field: string; value_encrypted: string }) => {
  saved.set(row.field, row.value_encrypted.replace(/^encrypted:/, ""));
  return { error: null };
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ upsert }) } }));
vi.mock("./secrets-crypto.server", () => ({ encryptSecret: async (value: string) => `encrypted:${value}` }));
vi.mock("./integration-keys.server", () => ({ getIntegrationKey: async (_service: string, field: string) => saved.get(field) ?? null }));
import { loadOpenAIBuild, readOpenAIModel, saveOpenAIKey, saveOpenAIModel } from "./openai-build.server";

beforeEach(() => { saved.clear(); upsert.mockClear(); });
afterEach(() => vi.unstubAllGlobals());
describe("OpenAI saved build settings", () => {
  it("saves the tested key encrypted and reads back the chosen build model", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "gpt-5" }, { id: "gpt-4.1" }] }))));
    await saveOpenAIKey("fake-test-key", "owner-test");
    await saveOpenAIModel("gpt-5", "owner-test");
    expect(Object.fromEntries(saved)).toEqual({ apiKey: "fake-test-key", model: "gpt-5" });
    expect(await readOpenAIModel()).toBe("gpt-5");
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ service: "build_openai", field: "apiKey", value_encrypted: "encrypted:fake-test-key" }));
    expect(await loadOpenAIBuild()).toEqual({ ok: true, providerId: "build-openai", baseURL: "https://api.openai.com/v1", apiKey: "fake-test-key", model: "gpt-5" });
  });
  it("does not replace a saved key when a new key fails its test", async () => {
    saved.set("apiKey", "previous-fake-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    await expect(saveOpenAIKey("rejected-fake-key", "owner-test")).rejects.toThrow("OpenAI rejected this key");
    expect(upsert).not.toHaveBeenCalled();
    expect(saved.get("apiKey")).toBe("previous-fake-key");
  });
  it("rejects selecting a model missing from the key catalog", async () => {
    saved.set("apiKey", "fake-test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "gpt-5" }] }))));
    await expect(saveOpenAIModel("unlisted-model", "owner-test")).rejects.toThrow("This model is not on your OpenAI key");
    expect(upsert).not.toHaveBeenCalled();
  });
  it("requires both a key and model without issuing inference or falling back", async () => {
    const request = vi.fn(); vi.stubGlobal("fetch", request);
    expect(await loadOpenAIBuild()).toMatchObject({ ok: false });
    saved.set("apiKey", "fake-test-key");
    expect(await loadOpenAIBuild()).toMatchObject({ ok: false });
    expect(request).not.toHaveBeenCalled();
  });
  it("resumes with the saved job model despite a later selection change", async () => {
    saved.set("apiKey", "fake-test-key"); saved.set("model", "gpt-5");
    expect(await loadOpenAIBuild("gpt-4.1")).toMatchObject({ ok: true, model: "gpt-4.1" });
  });
});