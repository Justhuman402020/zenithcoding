import { describe, expect, it } from "vitest";
import { pickNextSteps, type Context } from "./next-steps";
const ctx: Context = { files: ["index.html", "app.js"], openTasks: ["Build Phase 2", "Add billing"], doneTasks: ["Fix sign-in"], checks: ["build"], hasPlan: true, recent: [["Publish and test sign-in"], ["Old idea"], ["Ancient"]] };
const s = (label: string, source: string) => ({ label, prompt: label, source });
describe("pickNextSteps", () => {
  it("never repeats a chip shown in the last two replies", () => {
    const r = pickNextSteps([s("Publish and test sign-in", "plan:x"), s("Old idea", "plan:x"), s("Ancient", "plan:x")], ctx);
    expect(r.chips.map((c) => c.label)).toEqual(["Ancient"]);
  });
  it("drops chips that point at nothing real", () => {
    const r = pickNextSteps([s("Edit missing", "file:nope.js"), s("Unknown task", "task:Nope"), s("Edit app", "file:app.js")], ctx);
    expect(r.chips.map((c) => c.label)).toEqual(["Edit app"]);
  });
  it("drops finished tasks", () => {
    expect(pickNextSteps([s("Fix sign-in", "plan:x")], ctx).chips).toHaveLength(0);
  });
  it("keeps at most 6, latest work first, and asks for more under 5", () => {
    const many = [s("P1", "plan:a"), s("T1", "task:Build Phase 2"), s("L1", "last:changed app.js"), s("P2", "plan:b"), s("P3", "plan:c"), s("P4", "plan:d"), s("P5", "plan:e")];
    const r = pickNextSteps(many, ctx);
    expect(r.chips).toHaveLength(6);
    expect(r.chips[0]!.label).toBe("L1");
    expect(r.chips[1]!.label).toBe("T1");
    expect(r.needMore).toBe(false);
    expect(pickNextSteps([s("L1", "last:x")], ctx).needMore).toBe(true);
  });
});
