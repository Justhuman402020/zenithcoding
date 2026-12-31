import { describe, expect, it } from "vitest";
import { actionTarget, buildActivity, typingNow, type ActivityRow } from "../src/lib/work-activity";
import { withActivity } from "../src/lib/work-activity.server";
import { mergeSavedMessages } from "../src/lib/chat-history";
import type { TraceLogger } from "../src/lib/trace.server";

let n = 0;
const row = (phase: string, r: Partial<ActivityRow> = {}): ActivityRow => ({ id: `r${++n}`, seq: n, phase, status: "ok", message: null, detail: {}, duration_ms: null, created_at: "2026-12-31T12:00:00Z", ...r });
const start = (tool: string, callId: string, target = "") => row("step.start", { detail: { tool, callId, target } });
const done = (tool: string, callId: string, target = "", r: Partial<ActivityRow> = {}) => row("step.done", { detail: { tool, callId, target }, ...r });

describe("everything the agent does shows in the chat", () => {
  it("lists every action and every note in order, missing none", () => {
    const items = buildActivity([
      row("work.progress", { message: "Connecting to your model" }),
      row("agent.note", { message: "I'll check the key page first." }),
      start("read_file", "a", "keys.js"), start("read_file", "b", "app.js"),
      done("read_file", "b", "app.js"), done("read_file", "a", "keys.js"),
      row("tool.read_file", { detail: { path: "keys.js" } }),
      start("brand_new_tool", "c"),
    ], true);
    expect(items.map((i) => [i.text, i.state])).toEqual([
      ["Connecting to your model", "done"], ["I'll check the key page first.", "done"],
      ["Read keys.js", "done"], ["Read app.js", "done"], ["Using brand new tool", "running"],
    ]);
  });
  it("shows a failed action as failed with its reason, not as done", () => {
    const [item] = buildActivity([start("edit_file", "a", "app.js"), done("edit_file", "a", "app.js", { status: "error", message: "Not saved" })], true);
    expect(item).toMatchObject({ text: "Editing app.js", state: "error", error: "Not saved" });
  });
  it("never leaves an action spinning after the run ended or restarted", () => {
    const rows = [start("run_tests", "a")];
    expect(buildActivity(rows, false)[0]!.state).toBe("stopped");
    expect(buildActivity([...rows, row("model.selected")], true)[0]!.state).toBe("stopped");
  });
  it("records the start before the tool runs, and records a crash", async () => {
    const log: string[] = [];
    const trace = { traceId: "t", log: (p, o) => log.push(`${p}:${o?.status ?? ""}`), flush: async () => {}, time: async (_p, f) => f() } as TraceLogger;
    const tools = withActivity({ boom: { execute: async () => { log.push("ran"); throw new Error("no"); } } }, trace, () => {});
    await expect((tools.boom.execute as any)({}, { toolCallId: "x" })).rejects.toThrow("no");
    expect(log).toEqual(["step.start:", "ran", "step.done:error"]);
  });
  it("never shows a pasted key", () => {
    expect(actionTarget("save_credential", { label: "x", key: "raw-key-value" })).toBe("");
  });
  it("drops the old 'turn your screen off' line but keeps real replies", () => {
    const msg = (id: string, text: string) => ({ id, role: "assistant", parts: [{ type: "text", text }] });
    const merged = mergeSavedMessages([msg("1", "I'm on it. You can turn your screen off."), msg("2", "Fixed it.")], []);
    expect(merged.map((m) => m.id)).toEqual(["2"]);
  });
  it("shows words while they are typed, and never twice or blank once saved", () => {
    const old = buildActivity([row("agent.note", { message: "First." })], true);
    expect(typingNow(old, "Now I'll fix")).toBe("Now I'll fix");
    const saved = buildActivity([row("agent.note", { message: "First." }), row("agent.note", { message: "Now I'll fix it." })], true);
    expect(typingNow(saved, "Now I'll fix")).toBe("");
  });
});
