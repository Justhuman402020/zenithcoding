export type OpenAIModel = { id: string; name: string; created: string | null };
export const OPENAI_BUILD_ID = "build-openai";
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

export function parseOpenAIModels(json: unknown): OpenAIModel[] {
  if (!json || typeof json !== "object" || !("data" in json) || !Array.isArray(json.data)) return [];
  return json.data.flatMap((row: unknown) => {
    if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string" || !row.id) return [];
    const created = "created" in row && typeof row.created === "number" ? new Date(row.created * 1000).toISOString() : null;
    return [{ id: row.id, name: row.id, created }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}
export function openaiModelAllowed(models: OpenAIModel[], id: string): boolean {
  return models.some((model) => model.id === id);
}
export function cleanOpenAIKey(raw: string): string {
  return raw.trim().replace(/^Bearer\s+/i, "");
}

/** Ollama may finish an already-saved run, but cannot start a new build. */
export function ollamaBuildAllowed(isResume: boolean, savedProvider: string | null | undefined): boolean {
  return isResume && typeof savedProvider === "string" && savedProvider.startsWith("ollama-");
}
/** Saved engine wins over a changed header or toggle on recovery. */
export function directBuildProvider(header: string | null, savedProvider: string | null | undefined): "openai" | "claude" | "ollama" | null {
  if (savedProvider === OPENAI_BUILD_ID) return "openai";
  if (savedProvider === "build-claude") return "claude";
  if (savedProvider?.startsWith("ollama-")) return "ollama";
  return header === "openai" || header === "claude" || header === "ollama" ? header : null;
}
