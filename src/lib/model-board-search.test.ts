import { describe, expect, it } from "vitest";
import { importedModelIds, matchesModelSearch } from "./model-board-search";

describe("AI model search", () => {
  it("finds every model under a saved provider name", () => {
    expect(matchesModelSearch(" NVIDIA #2 ", "Nvidia #2", "meta/llama-3.3-70b")).toBe(true);
    expect(matchesModelSearch("NVIDIA #2", "Nvidia #3", "meta/llama-3.3-70b")).toBe(false);
  });
  it("matches model and provider names together without case sensitivity", () => {
    expect(matchesModelSearch("groq llama", "Groq", "Meta Llama", "llama-3.3")).toBe(true);
    expect(matchesModelSearch("groq claude", "Groq", "Meta Llama", "llama-3.3")).toBe(false);
  });
  it("keeps all providers with an empty search", () => {
    expect(matchesModelSearch("   ", "Nvidia 1")).toBe(true);
  });
});

describe("Admin Brain imported catalogs", () => {
  it("keeps all imported model IDs, including more than the scan preview", () => {
    const models = Array.from({ length: 120 }, (_, n) => `model-${n}`);
    expect(importedModelIds(models)).toEqual(models);
  });
  it("rejects invalid entries and deduplicates without changing provider order", () => {
    expect(importedModelIds(["z/model", null, "", "a/model", "z/model", 12])).toEqual(["z/model", "a/model"]);
    expect(importedModelIds(null)).toEqual([]);
  });
});