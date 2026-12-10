// Pure rules for the build-agent roster: slot names, which requests use an
// agent, the 20-agent limit and which failures pause an agent.
export type AgentEngine = "openrouter" | "openai" | "claude";
export type AgentState = "ready" | "working" | "paused";
export const MAX_AGENTS = 20;

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/** Only real builds on a chosen provider take an agent; planning, Cloudflare and image builds never do. */
export function agentEngineFor(r: { planMode: boolean; editorAuto: boolean; imageBuild: boolean; openaiBuild: boolean; claudeBuild: boolean; ollamaBuild: boolean }): AgentEngine | null {
  if (r.planMode || r.editorAuto || r.imageBuild || r.ollamaBuild) return null;
  return r.openaiBuild ? "openai" : r.claudeBuild ? "claude" : "openrouter";
}

/** Next free slot number for an engine, or null when the total limit is reached. */
export function nextSlot(agents: Array<{ engine: AgentEngine; slot: number }>, engine: AgentEngine): number | null {
  if (agents.length >= MAX_AGENTS) return null;
  return Math.max(0, ...agents.filter((a) => a.engine === engine).map((a) => a.slot)) + 1;
}

/** Same rule as the database trigger: rate limits and credit errors pause the agent. */
export function pausesAgent(error: string | null | undefined): boolean {
  return /(\b429\b|\b402\b|rate.?limit|too many requests|insufficient|credit|quota)/i.test(error ?? "");
}

/** Slots renumbered 1..n in the given order (after a move or removal). */
export function renumber<T extends { id: string }>(ordered: T[]): Array<{ id: string; slot: number }> {
  return ordered.map((a, i) => ({ id: a.id, slot: i + 1 }));
}

export const STALE_WRITE_ERROR = "Another agent changed this file while you were working. Read it again, then redo your change on top of theirs.";
/** True when the file changed since this task read it (another agent saved first). */
export function staleWrite(seenContent: string | null, currentContent: string | null): boolean {
  return seenContent !== currentContent;
}
