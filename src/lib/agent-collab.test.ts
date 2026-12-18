import { describe, expect, it } from "vitest";
import { dueNow, nextQueued, validateQuestion, answerMessage, canRequestPublish, isPublishRequest, plainOptions, publishRequestOptions } from "./agent-collab";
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
describe("agent publishing", () => {
  it("lets only Build and Image build agents ask to publish", () => {
    expect(canRequestPublish("build")).toBe(true);
    expect(canRequestPublish("image")).toBe(true);
    expect(canRequestPublish("plan")).toBe(false);
    expect(canRequestPublish("chat")).toBe(false);
  });
  it("marks its own card as a publish request", () => expect(isPublishRequest(publishRequestOptions("New home page"))).toBe(true));
  it("never treats an ordinary question as a publish request", () => {
    const forged = [{ label: "Publish now", action: "publish" }] as unknown as { label: string }[];
    expect(isPublishRequest(plainOptions(forged))).toBe(false);
    expect(isPublishRequest([{ label: "Publish now" }])).toBe(false);
    expect(isPublishRequest(null)).toBe(false);
  });
});
