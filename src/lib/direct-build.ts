// Client-safe configuration for the OpenAI-compatible direct build engines.
export const DIRECT_BUILD_CONFIG = {
  xai: {
    label: "Grok (xAI)",
    shortLabel: "Grok",
    service: "build_xai",
    providerId: "build-xai",
    baseURL: "https://api.x.ai/v1",
    placeholder: "xai-...",
  },
  perplexity: {
    label: "Perplexity",
    shortLabel: "Perplexity",
    service: "build_perplexity",
    providerId: "build-perplexity",
    baseURL: "https://api.perplexity.ai/orchestrator/v1",
    placeholder: "pplx-...",
  },
  kimi: {
    label: "Kimi",
    shortLabel: "Kimi",
    service: "build_kimi",
    providerId: "build-kimi",
    baseURL: "https://api.moonshot.ai/v1",
    placeholder: "sk-...",
  },
} as const;

export type DirectBuildProvider = keyof typeof DIRECT_BUILD_CONFIG;
export type EditorBuildEngine = "openrouter" | "openai" | "claude" | DirectBuildProvider;
export type DirectBuildEngine = EditorBuildEngine | "ollama";
export type DirectBuildModel = { id: string; name: string; created: string | null };

export function isDirectBuildProvider(value: string): value is DirectBuildProvider {
  return Object.prototype.hasOwnProperty.call(DIRECT_BUILD_CONFIG, value);
}

export function isEditorBuildEngine(value: string | null): value is EditorBuildEngine {
  return value === "openrouter" || value === "openai" || value === "claude" || isDirectBuildProvider(value ?? "");
}

export function buildEngineLabel(engine: EditorBuildEngine): string {
  if (engine === "openrouter") return "OpenRouter";
  if (engine === "openai") return "ChatGPT";
  if (engine === "claude") return "Claude";
  return DIRECT_BUILD_CONFIG[engine].shortLabel;
}

/** The model/provider saved on a running job always wins over a later header change. */
export function directBuildProvider(header: string | null, savedProvider: string | null | undefined): DirectBuildEngine | null {
  if (savedProvider === "build-openai") return "openai";
  if (savedProvider === "build-claude") return "claude";
  if (savedProvider === DIRECT_BUILD_CONFIG.xai.providerId) return "xai";
  if (savedProvider === DIRECT_BUILD_CONFIG.perplexity.providerId) return "perplexity";
  if (savedProvider === DIRECT_BUILD_CONFIG.kimi.providerId) return "kimi";
  if (savedProvider?.startsWith("ollama-")) return "ollama";
  return header === "openai" || header === "claude" || header === "ollama" || isDirectBuildProvider(header ?? "") ? header as DirectBuildEngine : null;
}

/** All three providers expose the OpenAI-compatible model-list shape. */
export function parseDirectBuildModels(json: unknown): DirectBuildModel[] {
  if (!json || typeof json !== "object" || !("data" in json) || !Array.isArray(json.data)) return [];
  return json.data.flatMap((row: unknown) => {
    if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string" || !row.id) return [];
    const created = "created" in row && typeof row.created === "number" ? new Date(row.created * 1000).toISOString() : "created" in row && typeof row.created === "string" ? row.created : null;
    const name = "display_name" in row && typeof row.display_name === "string" && row.display_name ? row.display_name : row.id;
    return [{ id: row.id, name, created }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export function directBuildModelAllowed(models: DirectBuildModel[], id: string): boolean {
  return models.some((model) => model.id === id);
}

export function cleanDirectBuildKey(raw: string): string {
  return raw.trim().replace(/^Bearer\s+/i, "");
}
