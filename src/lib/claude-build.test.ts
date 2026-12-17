import { describe, expect, it } from "vitest";
import { claudeModelAllowed, cleanClaudeKey, parseClaudeModels } from "./claude-build";

describe("Claude build key", () => {
  const models = parseClaudeModels({ data: [{ id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5" }, { id: "claude-haiku-4-5", display_name: "Claude Haiku 4.5" }, { bad: 1 }] });
  it("lists every model from the key, A–Z by name", () => {
    expect(models.map((m) => m.id)).toEqual(["claude-haiku-4-5", "claude-sonnet-4-5"]);
  });
  it("only allows a model the tested key lists", () => {
    expect(claudeModelAllowed(models, "claude-sonnet-4-5")).toBe(true);
    expect(claudeModelAllowed(models, "gpt-4o")).toBe(false);
  });
  it("strips a pasted Bearer prefix", () => {
    expect(cleanClaudeKey("  Bearer sk-ant-x ")).toBe("sk-ant-x");
  });
});
