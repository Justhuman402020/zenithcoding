import { describe, expect, it } from "vitest";
import { firstTaskDecision } from "./new-project-policy";

describe("new project first task", () => {
  it("rejects a build before the first plan", () => expect(firstTaskDecision(true, false, false)).toBe("reject"));
  it("lets the first plan through and clears the step", () => expect(firstTaskDecision(true, true, false)).toBe("plan-and-clear"));
  it("allows builds once planned", () => expect(firstTaskDecision(false, false, false)).toBe("allow"));
  it("never blocks a resumed job", () => expect(firstTaskDecision(true, false, true)).toBe("allow"));
});
