import { describe, expect, it } from "vitest";
import { dueNow, nextQueued, validateQuestion, answerMessage } from "./agent-collab";
describe("validateQuestion", () => {
  it("accepts one question with up to 4 options", () => expect(validateQuestion({ header: "Color", question: "Which color?", options: [{ label: "Red" }, { label: "Blue" }] })).toBeNull());
  it("rejects two questions in one card", () => expect(validateQuestion({ header: "X", question: "Which color? And size?" })).toBeTruthy());
  it("rejects more than 4 options", () => expect(validateQuestion({ header: "X", question: "Pick?", options: ["a", "b", "c", "d", "e"].map((label) => ({ label })) })).toBeTruthy());
  it("rejects an Other option", () => expect(validateQuestion({ header: "X", question: "Pick?", options: [{ label: "Other" }] })).toBeTruthy());
});
describe("inbox", () => {
  const rows = [
    { id: "q2", mode: "queued" as const, position: 3, status: "pending", content: "b" },
    { id: "n1", mode: "now" as const, position: 2, status: "pending", content: "n" },
    { id: "q1", mode: "queued" as const, position: 1, status: "pending", content: "a" },
    { id: "d", mode: "now" as const, position: 0, status: "delivered", content: "x" },
  ];
  it("delivers now messages at the next step, in order", () => expect(dueNow(rows).map((r) => r.id)).toEqual(["n1"]));
  it("runs queued messages in the order sent", () => expect(nextQueued(rows, false)?.id).toBe("q1"));
  it("Stop pauses the queue", () => expect(nextQueued(rows, true)).toBeNull());
  it("formats the answer", () => expect(answerMessage("A", "Q?", "Yes")).toContain("<answer>Yes</answer>"));
});
