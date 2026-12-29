// Live model discovery: asks every provider (with a saved API key) which models
// that key can actually use, so the admin board shows all of them instead of a
// short hand-picked list. Results are cached briefly to keep the board snappy.

import {
  PROVIDERS,
  findProvider,
  guessModelMeta,
  isChatModelId,
  type ModelOption,
  type ProviderOption,
} from "./ai-providers";
import type { ProviderKeys } from "./model-router.server";
import { listModelIds } from "./custom-providers.server";
import { catalogModels, type RouterModel } from "./openrouter-catalog";


export type DiscoveredModel = ModelOption & { curated: boolean; routerDetails?: RouterModel };

type CacheEntry = { at: number; models: DiscoveredModel[] };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 5 * 60 * 1000;
/** One slow provider must never hold up the whole model screen. */
const DISCOVERY_TIMEOUT_MS = 8000;

function withTimeout<T>(work: Promise<T>, fallback: () => T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback()), DISCOVERY_TIMEOUT_MS);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(fallback()); },
    );
  });
}

/** Provider-level credit/limit info, when the provider exposes it. */
export type ProviderQuota = {
  label: string;
  usage: number | null;
  limit: number | null;
  remaining: number | null;
  note: string | null;
};

export async function listProviderModels(
  providerId: string,
  apiKey: string,
  option?: ProviderOption,
  refresh = false,
): Promise<DiscoveredModel[]> {
  const provider = option ?? findProvider(providerId);
  if (!provider) return [];

  const cached = cache.get(providerId);
  if (!refresh && cached && Date.now() - cached.at < TTL_MS) return cached.models;

  if (/^https:\/\/openrouter\.ai\/api\/v1\/?$/.test(provider.baseURL)) {
    const response = await fetch(`${provider.baseURL.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS) });
    if (!response.ok) return cached?.models ?? provider.models.map((model) => ({ ...model, curated: false }));
    const json = await response.json() as { data?: Array<Record<string, any>> };
    const models = catalogModels(json.data ?? []).map((m) => ({ id: m.id, label: m.label, hint: m.description, vision: m.vision, tools: m.supportedParameters.includes("tools"), curated: false, routerDetails: m }));
    cache.set(providerId, { at: Date.now(), models });
    return models;
  }


  const curated = new Map(provider.models.map((m) => [m.id, m]));
  let ids: string[] = [];
  try {
    const listed = await listModelIds(provider.baseURL, apiKey);
    ids = listed.models;
  } catch {
    // fall back to the curated list below
  }

  const merged = new Map<string, DiscoveredModel>();
  for (const model of provider.models) merged.set(model.id, { ...model, curated: true });
  for (const id of ids) {
    if (!isChatModelId(id)) continue;
    if (merged.has(id)) continue;
    merged.set(id, { ...guessModelMeta(providerId, id), curated: false });
  }

  const models = [...merged.values()].sort((a, b) => {
    if (curated.has(a.id) !== curated.has(b.id)) return curated.has(a.id) ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  cache.set(providerId, { at: Date.now(), models });
  return models;
}

export function clearModelDiscoveryCache() {
  cache.clear();
}

/** OpenRouter exposes real credit usage for a key; others do not. */
export async function readProviderQuota(providerId: string, apiKey: string): Promise<ProviderQuota | null> {
  if (providerId !== "openrouter") return null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { usage?: number; limit?: number | null; limit_remaining?: number | null; is_free_tier?: boolean };
    };
    const d = json.data ?? {};
    const usage = typeof d.usage === "number" ? d.usage : null;
    const limit = typeof d.limit === "number" ? d.limit : null;
    const remaining =
      typeof d.limit_remaining === "number" ? d.limit_remaining : limit != null && usage != null ? limit - usage : null;
    return {
      label: "Key credits",
      usage,
      limit,
      remaining,
      note: d.is_free_tier ? "Free tier key" : null,
    };
  } catch {
    return null;
  }
}

export async function discoverAll(keys: ProviderKeys, providerList?: ProviderOption[]) {
  const list = providerList ?? PROVIDERS;
  const entries = await Promise.all(
    list.map(async (provider) => {
      const key = keys[provider.id];
      if (!key) {
        return {
          provider: provider.id,
          option: provider,
          models: provider.models.map((m) => ({ ...m, curated: true })) as DiscoveredModel[],
          quota: null as ProviderQuota | null,
        };
      }
      const fallbackModels = () =>
        cache.get(provider.id)?.models ?? (provider.models.map((m) => ({ ...m, curated: true })) as DiscoveredModel[]);
      const [models, quota] = await Promise.all([
        withTimeout(listProviderModels(provider.id, key, provider), fallbackModels),
        withTimeout(readProviderQuota(provider.id, key), () => null),
      ]);
      return { provider: provider.id, option: provider, models, quota };
    }),
  );

  return entries;
}
