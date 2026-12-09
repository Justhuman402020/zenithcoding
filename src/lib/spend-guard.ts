// Spending protection shared by the import repair loop and paid agent tools.
// Pure logic: no network, no database, safe for browser and server.

export type SpendLimits = {
  /** Pause when this many minutes pass without the error measurably changing. Owner default 5. */
  noProgressPauseMinutes: number;
  maxTaskUsd?: number | null;
  maxProjectUsd?: number | null;
  maxProviderUsd?: number | null;
  maxRepairRounds?: number | null;
  maxDurationMinutes?: number | null;
};

export const DEFAULT_LIMITS: SpendLimits = { noProgressPauseMinutes: 5 };

/** Normalizes an error so the same failure with different line numbers/hashes counts as unchanged. */
export function errorSignature(report: string): string {
  return report
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/[0-9a-f]{8,}/g, "<hash>")
    .replace(/\d+/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

export type RepairProgress = {
  startedAt: number;
  /** When the current error signature was first seen (progress clock). */
  lastProgressAt: number;
  signature: string | null;
  rounds: number;
};

export function startRepairProgress(now: number): RepairProgress {
  return { startedAt: now, lastProgressAt: now, signature: null, rounds: 0 };
}

export type RepairGate =
  | { action: "continue"; progress: RepairProgress; changed: boolean }
  | { action: "pause"; progress: RepairProgress; reason: string };

/**
 * Called before each paid repair round. A different error signature counts as progress
 * (the clock resets); the same error past the no-progress window pauses for approval.
 */
export function repairGate(p: RepairProgress, report: string, now: number, limits: SpendLimits = DEFAULT_LIMITS): RepairGate {
  const sig = errorSignature(report);
  const changed = p.signature !== sig;
  const next: RepairProgress = { ...p, signature: sig, lastProgressAt: changed ? now : p.lastProgressAt };
  if (limits.maxRepairRounds != null && p.rounds >= limits.maxRepairRounds)
    return { action: "pause", progress: next, reason: `Paused: reached the limit of ${limits.maxRepairRounds} repair rounds.` };
  if (limits.maxDurationMinutes != null && now - p.startedAt >= limits.maxDurationMinutes * 60_000)
    return { action: "pause", progress: next, reason: `Paused: repairs ran for the ${limits.maxDurationMinutes}-minute limit.` };
  if (!changed && now - p.lastProgressAt >= limits.noProgressPauseMinutes * 60_000)
    return { action: "pause", progress: next, reason: `Paused: ${limits.noProgressPauseMinutes} minutes without fixing anything — the same error keeps coming back.` };
  return { action: "continue", progress: { ...next, rounds: p.rounds + 1 }, changed };
}

/** Budget for one task. Parallel paid calls must reserve before they are sent. */
export class TaskBudget {
  private spent = 0;
  private reserved = 0;
  constructor(private readonly maxUsd: number | null | undefined) {}
  /** Returns false (and reserves nothing) when the reservation would cross the limit. */
  reserve(usd: number): boolean {
    if (this.maxUsd != null && this.spent + this.reserved + usd > this.maxUsd) return false;
    this.reserved += usd;
    return true;
  }
  settle(reservedUsd: number, actualUsd: number) {
    this.reserved = Math.max(0, this.reserved - reservedUsd);
    this.spent += actualUsd;
  }
  get total() { return this.spent; }
}

/** Morph list prices (USD per million tokens) used only for estimates; confirmed charges come from Morph billing. */
export const MORPH_PRICE: Record<string, { input: number; output: number }> = {
  "morph-v3-fast": { input: 0.8, output: 1.2 },
  "morph-v3-large": { input: 0.9, output: 1.9 },
};

/** Rough estimate: ~4 characters per token. */
export function estimateMorphUsd(model: string, inputChars: number, outputChars = inputChars): number {
  const p = MORPH_PRICE[model] ?? MORPH_PRICE["morph-v3-large"]!;
  return (inputChars / 4 / 1e6) * p.input + (outputChars / 4 / 1e6) * p.output;
}

/** Limits that block a new paid call given what has already been spent. */
export function spendBlocked(limits: SpendLimits, spent: { task: number; project: number; provider: number }, nextUsd: number): string | null {
  if (limits.maxTaskUsd != null && spent.task + nextUsd > limits.maxTaskUsd) return `Task spending limit ($${limits.maxTaskUsd}) reached.`;
  if (limits.maxProjectUsd != null && spent.project + nextUsd > limits.maxProjectUsd) return `Project spending limit ($${limits.maxProjectUsd}) reached.`;
  if (limits.maxProviderUsd != null && spent.provider + nextUsd > limits.maxProviderUsd) return `Provider spending limit ($${limits.maxProviderUsd}) reached.`;
  return null;
}
