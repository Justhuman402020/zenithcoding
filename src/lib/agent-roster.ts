// Pure rules for the build-agent roster: slot names, which requests use an
// agent, agents are unlimited, and which failures pause an agent.
import { buildEngineLabel, type EditorBuildEngine } from "./direct-build";

export type AgentEngine = EditorBuildEngine;
export const agentEngineLabel = buildEngineLabel;
export type AgentState = "ready" | "working" | "paused";

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/** Only real builds on a chosen provider take an agent; planning, Cloudflare and image builds never do. */
export function agentEngineFor(r: { planMode: boolean; editorAuto: boolean; imageBuild: boolean; openaiBuild: boolean; claudeBuild: boolean; xaiBuild: boolean; perplexityBuild: boolean; kimiBuild: boolean; ollamaBuild: boolean }): AgentEngine | null {
  if (r.planMode || r.editorAuto || r.imageBuild || r.ollamaBuild) return null;
  if (r.openaiBuild) return "openai";
  if (r.claudeBuild) return "claude";
  if (r.xaiBuild) return "xai";
  if (r.perplexityBuild) return "perplexity";
  if (r.kimiBuild) return "kimi";
  return "openrouter";
}

/** Next slot number for an engine; there is no limit on how many agents you add. */
export function nextSlot(agents: Array<{ engine: AgentEngine; slot: number }>, engine: AgentEngine): number {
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

type UsageRow = { agent_id: string | null; tokens_in: number; tokens_out: number; cost_usd: number | string; status: string; request_key: string };

/** Lifetime totals for one agent from its saved jobs. */
export function totalsFor(rows: UsageRow[], agentId: string) {
  const mine = rows.filter((r) => r.agent_id === agentId);
  return {
    tasks: mine.filter((r) => r.status !== "queued" && r.status !== "running").length,
    tokens: mine.reduce((n, r) => n + Number(r.tokens_in) + Number(r.tokens_out), 0),
    costUsd: mine.reduce((n, r) => n + Number(r.cost_usd), 0),
  };
}

/** Tokens and cost so far for the running job. */
export function jobUsage(rows: UsageRow[], requestKey: string) {
  const r = rows.find((x) => x.request_key === requestKey);
  return { tokens: r ? Number(r.tokens_in) + Number(r.tokens_out) : 0, costUsd: r ? Number(r.cost_usd) : 0 };
}

/** Whether a provider already has as many working agents as its limit allows. */
export function atLimit(working: number, limit: number | undefined) {
  return limit != null && working >= limit;
}
