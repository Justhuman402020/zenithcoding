// Client-safe helpers for the Claude build key (Admin → AI Models → Build engine).
export type ClaudeModel = { id: string; name: string; created: string | null };
export const CLAUDE_BUILD_ID = "build-claude";
export const CLAUDE_BASE_URL = "https://api.anthropic.com/v1";
export const CLAUDE_BUILD_HEADER_VALUE = "claude";

/** Anthropic's free model list → sorted A–Z by display name. */
export function parseClaudeModels(json: unknown): ClaudeModel[] {
  const rows = Array.isArray((json as any)?.data) ? ((json as any).data as any[]) : [];
  return rows
    .filter((m) => typeof m?.id === "string" && m.id)
    .map((m) => ({ id: String(m.id), name: String(m.display_name || m.id), created: typeof m.created_at === "string" ? m.created_at : null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A Claude build model may only be one the tested key really lists. */
export function claudeModelAllowed(models: ClaudeModel[], id: string): boolean {
  return models.some((m) => m.id === id);
}

export function cleanClaudeKey(raw: string): string {
  return raw.trim().replace(/^Bearer\s+/i, "");
}
