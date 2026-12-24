import { describe, expect, it } from "vitest";
import { cleanChatRows, readSavedMessages, mergeSavedMessages } from "../src/lib/chat-history";
const row = (id: string, role = "user", content = "same") => ({ id, role, content });
const message = (id: string, role = "user", text = id) => ({ id, role, parts: [{ type: "text", text }] });
describe("saved history stays visible", () => {
  it("keeps unanswered and repeated turns with different IDs", () => {
    expect(cleanChatRows([row("1"), row("2"), row("3", "assistant"), row("4")]).map(r => r.id)).toEqual(["1", "2", "3", "4"]);
  });
  it("only removes repeated IDs", () => expect(cleanChatRows([row("1"), row("1"), row("2")]).map(r => r.id)).toEqual(["1", "2"]));
  it("keeps older visible replies and more than four pending messages", () => {
    const current = Array.from({ length: 8 }, (_, i) => message(String(i), i === 0 ? "assistant" : "user"));
    expect(mergeSavedMessages(current, [message("saved", "assistant")])).toHaveLength(9);
  });
  it("reconciles a saved prompt without a duplicate optimistic copy", () => {
    expect(mergeSavedMessages([message("local", "user", "hello")], [message("saved", "user", "hello")]).map(m => m.id)).toEqual(["saved"]);
  });
  it("loads beyond API page caps and orders ties by ID", async () => {
    const source = Array.from({ length: 1045 }, (_, i) => row(String(i)));
    const orders: string[] = [];
    const client = { from: () => { const q = { select: () => q, eq: () => q, order: (key: string) => { orders.push(key); return q; }, range: async (a: number, b: number) => ({ data: source.slice(a, Math.min(b + 1, a + 73)), error: null }) }; return q; } };
    expect(await readSavedMessages(client, "chat_messages", "project_id", "p", "*")).toEqual(source);
    expect(orders.slice(0, 2)).toEqual(["created_at", "id"]);
  });
  it("rejects failed reads instead of returning empty history", async () => {
    const client = { from: () => { const q = { select: () => q, eq: () => q, order: () => q, range: async () => ({ data: null, error: { message: "offline" } }) }; return q; } };
    await expect(readSavedMessages(client, "chat_messages", "project_id", "p", "*")).rejects.toThrow("offline");
  });
});
