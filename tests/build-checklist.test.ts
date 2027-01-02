import { describe, expect, it } from "vitest";
import { assignedRows, builtFiles, checklistRun, nextPart, partPrompt, partState, progressNote, readChecklist } from "@/lib/build-checklist";
import { detectFileChangeIntent } from "@/lib/chat-agent.server";

const state = { part: 2, closed: 1, total: 3, idle: 0, spent: 0.5, budget: 5 };
const list = (...s: string[]) => readChecklist(s.map((x, i) => `- [${x.split("|")[0]!.trim()}] 1.${i + 1} Item ${i}${x.includes("|") ? ` | ${x.split("|")[1]!.trim()}` : ""}`).join("\n"));
const proof = "VERIFIED | evidence: ran the schedule test, 4 rows written";
const base = { state, filesChanged: 1, partCost: 0.2, stopped: false, error: null };

describe("the checklist, not the agent, decides what is done", () => {
  it("closes only proven or explained items", () => {
    expect(list(proof, "VERIFIED", "TESTED | evidence: ran the unit tests, all pass", "BLOCKED", "BLOCKED | blocker: needs the owner's Slack token").map((r) => r.closed)).toEqual([true, false, false, false, true]);
  });
  it("keeps going while anything is open and stops when all is proven", () => {
    expect(nextPart({ ...base, rows: list(proof, "IMPLEMENTED", "NOT STARTED") })).toMatchObject({ go: true, state: { part: 3, spent: 0.7 } });
    expect(nextPart({ ...base, rows: list(proof, proof, proof) })).toEqual({ go: false, reason: "done" });
  });
  it("never counts a deleted list as done", () => {
    expect(nextPart({ ...base, rows: [] })).toMatchObject({ go: true, state: { idle: 1, total: 3 } });
  });
  it("stops for the owner, the key, the budget and no progress", () => {
    const rows = list(proof, "NOT STARTED", "NOT STARTED");
    expect(nextPart({ ...base, rows, stopped: true })).toMatchObject({ reason: "stopped" });
    expect(nextPart({ ...base, rows, error: "Key limit exceeded (total limit)" })).toMatchObject({ reason: "key" });
    expect(nextPart({ ...base, rows, partCost: 4.6 })).toMatchObject({ reason: "budget" });
    expect(nextPart({ ...base, rows, filesChanged: 0, state: { ...state, idle: 2 } })).toMatchObject({ reason: "stuck" });
  });
  it("carries its state in the request and treats it as a build", () => {
    expect(partState(partPrompt(state))).toEqual(state);
    expect(detectFileChangeIntent(partPrompt(state))).toBe(true);
    expect(checklistRun(["hi", "fix the button"], true)).toBeNull();
    expect(checklistRun([partPrompt(state), "Continue exactly where you stopped. Do"], true)?.spent).toBe(0);
    expect(checklistRun([partPrompt(state), "Continue exactly where you stopped. Do"], false)?.spent).toBe(0.5);
  });
  it("hands out new items first, so a stuck one never blocks the rest", () => {
    const rows = readChecklist("- [IMPLEMENTED] 0.1 a\n- [NOT STARTED] 1.1 b\n- [VERIFIED] 1.2 c | evidence: ran it and saw 3 rows\n- [NOT STARTED] 1.3 d\n- [NOT STARTED] 2.1 e");
    expect(assignedRows(rows).map((r) => r.id)).toEqual(["1.1", "1.3", "2.1"]);
    expect(assignedRows(rows.filter((r) => r.status !== "NOT STARTED")).map((r) => r.id)).toEqual(["0.1"]);
    expect(builtFiles(["BUILD_CHECKLIST.md"])).toBe(0);
  });
  it("shows the real count under the agent's reply", () => {
    const rows = list(proof, "NOT STARTED", "NOT STARTED");
    expect(progressNote(state, rows, nextPart({ ...base, rows }))).toContain("0 built (unverified) · 1 proven · 0 blocked · 2 still open");
  });
});

describe("owner build-first instruction", () => {
  it("advances on real implementation notes without demanding proof", () => {
    const rows = list("IMPLEMENTED | implementation: engine-tools.ts wired into agent-chat dispatch", "IMPLEMENTED", "NOT STARTED");
    expect(rows.map(r => r.closed)).toEqual([true, false, false]);
    expect(nextPart({ ...base, rows })).toMatchObject({ go: true });
    expect(assignedRows(rows).map(r => r.id)).toEqual(["1.3"]);
    expect(progressNote(state, rows, nextPart({ ...base, rows }))).toContain("1 built (unverified)");
  });
  it("defers live proof and never equates built with verified", () => {
    expect(partPrompt(state)).toContain("Do not run live browser checks");
    const rows = list(...Array(3).fill("IMPLEMENTED | implementation: real handler wired in agent-chat/index.ts"));
    const next = nextPart({ ...base, rows });
    expect(next).toEqual({ go: false, reason: "done" });
    expect(progressNote(state, rows, next)).toContain("not a verified completion claim");
  });
  it("keeps an item open when its own note says the code is not connected", () => {
    expect(list("IMPLEMENTED | implementation: engine-tools.ts holds the parallel runner (not used)")[0]!.closed).toBe(false);
  });
});
