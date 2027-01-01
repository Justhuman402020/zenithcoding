import { describe, expect, it } from "vitest";
import { completionGate, isContinueRequest } from "@/lib/completion-gate";

const base = { needsFileChange: true, changed: [], allPaths: ["index.html"], finalText: "Everything was already saved." };

describe("Continue when the work is already saved", () => {
  it("sends the agent back once, then counts as finished instead of failed", () => {
    expect(completionGate({ ...base, continueRechecked: false }).ok).toBe(false);
    expect(completionGate({ ...base, continueRechecked: true }).ok).toBe(true);
  });
  it("still fails when the agent lists work that is left", () => {
    expect(completionGate({ ...base, finalText: "Left: the home page", continueRechecked: true }).ok).toBe(false);
  });
  it("only applies to the Continue button, never to a new request", () => {
    expect(isContinueRequest("Continue exactly where you stopped. Do not repeat finished work.")).toBe(true);
    expect(isContinueRequest("Build a new page and continue")).toBe(false);
  });
});
