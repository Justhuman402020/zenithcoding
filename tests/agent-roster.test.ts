import { describe, it, expect } from "vitest";
import { agentEngineFor, nextSlot, ordinal, pausesAgent, MAX_AGENTS } from "../src/lib/agent-roster";
const base = { planMode: false, editorAuto: false, imageBuild: false, openaiBuild: false, claudeBuild: false, ollamaBuild: false };
describe("agent roster", () => {
  it("names slots 1st..5th", () => expect([1, 2, 3, 4, 5, 11, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "5th", "11th", "22nd"]));
  it("only provider builds use an agent, never another provider", () => {
    expect(agentEngineFor(base)).toBe("openrouter");
    expect(agentEngineFor({ ...base, claudeBuild: true })).toBe("claude");
    expect(agentEngineFor({ ...base, openaiBuild: true })).toBe("openai");
    expect(agentEngineFor({ ...base, planMode: true })).toBeNull();
    expect(agentEngineFor({ ...base, editorAuto: true })).toBeNull();
  });
  it("adds the next slot per provider and stops at 20 agents", () => {
    expect(nextSlot([{ engine: "openai", slot: 1 }, { engine: "openai", slot: 2 }, { engine: "claude", slot: 1 }], "openai")).toBe(3);
    expect(nextSlot([], "claude")).toBe(1);
    expect(nextSlot(Array.from({ length: MAX_AGENTS }, (_, i) => ({ engine: "openrouter" as const, slot: i + 1 })), "claude")).toBeNull();
  });
  it("pauses on rate limits and credit errors only", () => {
    expect(pausesAgent("OpenRouter 429 Too Many Requests")).toBe(true);
    expect(pausesAgent("402 insufficient credits")).toBe(true);
    expect(pausesAgent("TypeError in file")).toBe(false);
  });
});
import { staleWrite } from "../src/lib/agent-roster";
describe("parallel agents on one project", () => {
  it("rejects a write when another agent changed the file after it was read", () => {
    expect(staleWrite("old", "changed by agent 2")).toBe(true);
    expect(staleWrite("same", "same")).toBe(false);
    expect(staleWrite(null, "created by agent 2")).toBe(true);
  });
});
import { totalsFor, jobUsage, atLimit } from "../src/lib/agent-roster";
describe("agent usage and limits", () => {
  const rows = [
    { agent_id: "a", tokens_in: 100, tokens_out: 50, cost_usd: "0.01", status: "done", request_key: "k1" },
    { agent_id: "a", tokens_in: 10, tokens_out: 5, cost_usd: 0.002, status: "running", request_key: "k2" },
    { agent_id: "b", tokens_in: 7, tokens_out: 3, cost_usd: 0, status: "done", request_key: "k3" },
  ];
  it("totals only that agent's jobs and counts finished tasks", () => {
    const t = totalsFor(rows, "a");
    expect(t.tokens).toBe(165); expect(t.tasks).toBe(1); expect(t.costUsd).toBeCloseTo(0.012);
  });
  it("reads the running job's usage", () => expect(jobUsage(rows, "k2").tokens).toBe(15));
  it("blocks new work only once the limit is reached", () => {
    expect(atLimit(2, 3)).toBe(false); expect(atLimit(3, 3)).toBe(true); expect(atLimit(9, undefined)).toBe(false);
  });
});
