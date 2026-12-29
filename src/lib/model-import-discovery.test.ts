import { afterEach, expect, it, vi } from "vitest";
import { clearModelDiscoveryCache, listProviderModels } from "./model-discovery.server";
import { guessModelMeta, type ProviderOption } from "./ai-providers";

afterEach(() => { vi.unstubAllGlobals(); clearModelDiscoveryCache(); });

it.each(["https://example.test/v1", "https://openrouter.ai/api/v1"])("retains the complete imported catalog when %s is unavailable", async (baseURL) => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("Unavailable", { status: 503 })));
  const ids = Array.from({ length: 120 }, (_, n) => `saved-model-${n}`);
  const provider: ProviderOption = { id: "saved-brain", label: "Brain provider", envKey: "TEST_ONLY", baseURL, docs: baseURL, models: ids.map((id) => guessModelMeta("saved-brain", id)) };
  const models = await listProviderModels(provider.id, "test-only-not-a-real-key", provider);
  expect(models.map((model) => model.id).sort()).toEqual([...ids].sort());
});