import { describe, expect, it } from "vitest";
import { canTypecheck, inlineScripts, parseTypeErrors, planTypecheck, summarizeTypecheck } from "../src/lib/typecheck-policy";
const f = (path: string, content = "") => ({ path, content });
const fn = ["supabase", "functions", "chat", "index.ts"].join("/");

describe("typecheck after every build", () => {
  it("checks a plain site with backend functions and no package.json", () => {
    const rows = [f("index.html", "<h1>Hi</h1>"), f("app.js"), f(fn)];
    expect(planTypecheck(rows)).toEqual({ packages: [], loose: [], deno: [fn], js: ["app.js"] });
    expect(canTypecheck(rows)).toBe(true);
  });
  it("finds apps in subfolders and code outside any package", () => {
    const plan = planTypecheck([f("web/package.json"), f("web/src/a.tsx"), f("node_modules/x/i.ts"), f("tool.ts")]);
    expect(plan).toMatchObject({ packages: ["web"], loose: ["tool.ts"] });
  });
  it("checks scripts inside a page on their real lines", () => {
    const [s] = inlineScripts([f("index.html", '<html>\n<script type="application/json">{}</script>\n<script>\nlet a = ;\n</script>')]);
    expect(s!.content.split("\n")[3]).toBe("let a = ;");
    expect(parseTypeErrors(`${s!.path}(4,9): error TS1109: Expression expected.`)).toEqual([{ file: "index.html", line: 4, message: "TS1109 Expression expected." }]);
  });
  it("reads backend function errors", () => {
    expect(parseTypeErrors(`TS2322 [ERROR]: Type 'string' is not assignable to type 'number'.\n const n\n    at file:///home/user/app/${fn}:3:8`))
      .toEqual([{ file: fn, line: 3, message: "TS2322 Type 'string' is not assignable to type 'number'." }]);
  });
  it("never reports a check that could not run as passed", () => {
    const r = summarizeTypecheck([{ name: "app", prefix: "", code: 0, out: "" }, { name: "backend functions", prefix: "", code: 1, out: "", error: "no network" }], 3);
    expect(r.ran).toBe(false);
    expect(r.note).not.toMatch(/passed/);
    expect(r.result).toBeUndefined();
  });
});
