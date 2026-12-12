export const EFFORTS = ["auto", "low", "medium", "high", "xhigh", "max"] as const;
export type BuildEffort = typeof EFFORTS[number];
export type EffortEngine = "openrouter" | "openai" | "claude";
export function parseEffort(value: unknown): BuildEffort {
  return EFFORTS.find((effort) => effort === value) ?? "auto";
}
export function normalizeEfforts(value: unknown): Record<EffortEngine, BuildEffort> {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { openrouter: parseEffort(row['openrouter']), openai: parseEffort(row['openai']), claude: "auto" };
}
export function effortSupported(engine: EffortEngine, model: string, parameters: string[] = []) {
  if (engine === "claude") return false; // The existing compatibility endpoint does not declare output_config support.
  if (engine === "openrouter") return parameters.includes("reasoning") || parameters.includes("reasoning.effort");
  return /^(o[134](?:-|$)|gpt-[5-9](?:[.-]|$))/.test(model);
}
export function effortBody(effort: BuildEffort, baseURL: string) {
  return effort !== "auto" && /^https:\/\/openrouter\.ai\/api\/v1\/?$/.test(baseURL) ? { reasoning: { effort } } : {};
}
export function usageSummary(value: { inputTokens?: number | null; outputTokens?: number | null; reasoningTokens?: number | null; costUsd?: number | null; costSource?: string | null; effort?: string }) {
  const count = (n: number | null | undefined) => typeof n === "number" ? n.toLocaleString("en-US") : "not reported";
  return `Effort: ${value.effort ?? "auto"} · Input tokens: ${count(value.inputTokens)} · Output tokens: ${count(value.outputTokens)} · Reasoning tokens: ${count(value.reasoningTokens)} · Cost: ${typeof value.costUsd === "number" ? `$${value.costUsd.toFixed(6)} (${value.costSource === "provider" ? "confirmed" : "estimated"})` : "not reported by provider"}`;
}
