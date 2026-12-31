import { describe, it, expect } from "vitest";
import { keyQuestion, isSSRBuildError, rebuildPlanPrompt, rebuildPrompt, ssrFrameworkFromPackage } from "./import-intake";
import { detectSSRFramework } from "./browser-build";

describe("import key intake", () => {
  it("counts missing and saved keys", () => {
    const q = keyQuestion(["A", "B", "C"], ["a"], null, null);
    expect(q?.missing).toEqual(["B", "C"]);
    expect(q?.text).toContain("3 keys");
    expect(q?.text).toContain("1 already saved");
  });
  it("does not ask again after skip for the same keys", () => {
    expect(keyQuestion(["A", "B"], [], "skipped", ["A", "B"])).toBeNull();
  });
  it("asks again when new keys appear", () => {
    expect(keyQuestion(["A", "B", "C"], [], "skipped", ["A", "B"])?.missing).toEqual(["A", "B", "C"]);
  });
  it("asks nothing when all keys are saved", () => {
    expect(keyQuestion(["A"], ["A"], null, null)).toBeNull();
  });
  it("builds server-rendered imports immediately but preserves planning outside imports", () => {
    expect(rebuildPrompt("Next.js")).toContain("Rebuild it NOW");
    expect(rebuildPrompt("Next.js")).toContain("manually selected OpenRouter build model");
    expect(rebuildPlanPrompt("Next.js")).toContain("wait for my approval");
  });
  it("detects server-rendered imports so a rebuild is offered", () => {
    expect(ssrFrameworkFromPackage(JSON.stringify({ dependencies: { "@tanstack/react-start": "1" } }), detectSSRFramework)).toBe("TanStack Start");
    expect(ssrFrameworkFromPackage(JSON.stringify({ dependencies: { react: "19" } }), detectSSRFramework)).toBeNull();
    expect(isSSRBuildError("TanStack Start is a server-rendered framework and can't be built")).toBe(true);
  });
});
