import { describe, it, expect } from "vitest";
import { sqlWriteInStep, lookOnlyAction } from "./edit-budget-policy";
describe("look-only step budget", () => {
  it("nudges after 6 steps without edits", () => { expect(lookOnlyAction(5, true)).toBe("none"); expect(lookOnlyAction(6, true)).toBe("nudge"); });
  it("stops after 10 steps without edits", () => { expect(lookOnlyAction(10, true)).toBe("stop"); });
  it("gives a part of a big brief more room, and counts database changes as work", () => {
    expect(lookOnlyAction(14, true, true)).toBe("none"); expect(lookOnlyAction(25, true, true)).toBe("stop");
    const step = (sql: string) => ({ toolResults: [{ toolName: "execute_sql", input: { sql }, output: { ok: true } }] });
    expect(sqlWriteInStep(step("create table a(id int)"))).toBe(true); expect(sqlWriteInStep(step("select updated_at from a"))).toBe(false);
  });
  it("never limits plain chat", () => { expect(lookOnlyAction(20, false)).toBe("none"); });
});
