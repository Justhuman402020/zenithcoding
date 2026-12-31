import { describe, expect, it } from "vitest";
import { errorSignature, repairGate, startRepairProgress, spendBlocked, TaskBudget } from "../src/lib/spend-guard";
import { validateMorphMerge } from "../src/lib/morph-validate";
import { redactText, isSensitivePath } from "../src/lib/telemetry-redact";

const MIN = 60_000;

describe("repair loop no-progress pause (owner default 5 minutes)", () => {
  it("pauses after 5 minutes of the same error", () => {
    let p = startRepairProgress(0);
    let g = repairGate(p, "TypeError at line 10", 0);
    expect(g.action).toBe("continue");
    p = g.progress;
    g = repairGate(p, "TypeError at line 12", 4 * MIN);
    expect(g.action).toBe("continue");
    g = repairGate(g.progress, "TypeError at line 14", 5 * MIN);
    expect(g.action).toBe("pause");
  });
  it("keeps going when the error changes (real progress)", () => {
    let g = repairGate(startRepairProgress(0), "Cannot find module a", 0);
    g = repairGate(g.progress, "Missing export b", 6 * MIN);
    expect(g.action).toBe("continue");
  });
  it("optional max rounds and duration are off by default but pause when set", () => {
    const p = { ...startRepairProgress(0), rounds: 3 };
    expect(repairGate(p, "x", 0, { noProgressPauseMinutes: 5 }).action).toBe("continue");
    expect(repairGate(p, "x", 0, { noProgressPauseMinutes: 5, maxRepairRounds: 3 }).action).toBe("pause");
    expect(repairGate(p, "y", 11 * MIN, { noProgressPauseMinutes: 60, maxDurationMinutes: 10 }).action).toBe("pause");
  });
  it("ignores numbers and hashes in signatures", () => {
    expect(errorSignature("err at 12:4 abc123def456")).toBe(errorSignature("err at 99:1 fff000aaa111"));
  });
});

describe("spending limits", () => {
  it("blocks reservations past the task limit", () => {
    const b = new TaskBudget(0.01);
    expect(b.reserve(0.006)).toBe(true);
    expect(b.reserve(0.006)).toBe(false);
    b.settle(0.006, 0.004);
    expect(b.reserve(0.006)).toBe(true);
  });
  it("no limits means nothing blocks", () => {
    expect(spendBlocked({ noProgressPauseMinutes: 5 }, { task: 99, project: 99, provider: 99 }, 1)).toBeNull();
    expect(spendBlocked({ noProgressPauseMinutes: 5, maxProjectUsd: 1 }, { task: 0, project: 0.9, provider: 0 }, 0.2)).toMatch(/Project/);
  });
});

describe("Morph merge validation", () => {
  const orig = "export function a() {\n  return 1;\n}\n".repeat(20);
  it("rejects outputs that drop most of the file", () => {
    expect(validateMorphMerge("a.ts", orig, "export function a() { return 2; }").ok).toBe(false);
  });
  it("rejects unbalanced code and bad JSON", () => {
    expect(validateMorphMerge("a.ts", orig, orig + "function b() {").ok).toBe(false);
    expect(validateMorphMerge("p.json", '{"a":1}', '{"a":2').ok).toBe(false);
  });
  it("accepts a targeted edit", () => {
    expect(validateMorphMerge("a.ts", orig, orig.replace("return 1", "return 2")).ok).toBe(true);
  });
});

describe("telemetry redaction", () => {
  it("removes keys and never-send files", () => {
    expect(redactText("key sk-or-v1-abcdefghijklmnop used")).not.toContain("abcdefghijklmnop");
    expect(isSensitivePath(".env.local")).toBe(true);
    expect(isSensitivePath("src/App.tsx")).toBe(false);
  });
});

import { summarize } from "../src/lib/intel-stats";
describe("dashboard summary", () => {
  it("separates confirmed and estimated cost and counts repairs", () => {
    const base = { workflow: "build", provider: "openrouter", model: "m", tool: null, duration_ms: 100, input_tokens: 10, output_tokens: 5, error: null, project_id: "p", created_at: "2026-12-01T00:00:00Z", trace_id: "t" };
    const s = summarize([
      { ...base, kind: "model", status: "ok", cost_usd: 0.02, cost_source: "provider" },
      { ...base, kind: "tool", tool: "morph_edit", status: "ok", cost_usd: 0.001, cost_source: "estimated" },
      { ...base, kind: "repair", tool: "round", status: "ok", cost_usd: null, cost_source: null, trace_id: "r" },
      { ...base, kind: "repair", tool: "live", status: "ok", cost_usd: null, cost_source: null, trace_id: "r" },
    ]);
    expect(s.confirmedUsd).toBeCloseTo(0.02);
    expect(s.estimatedUsd).toBeCloseTo(0.001);
    expect(s.repairFixed).toBe(1);
    expect(s.avgRepairRounds).toBe(1);
  });
});
