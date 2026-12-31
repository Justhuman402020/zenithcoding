import { describe, it, expect } from "vitest";
import { buildOtlpPayload, LANGFUSE_OTEL_PATH, LANGFUSE_INGESTION_HEADERS } from "../src/lib/langfuse-otel";

describe("Langfuse OTLP payload", () => {
  it("uses the v4 OpenTelemetry endpoint and header", () => {
    expect(LANGFUSE_OTEL_PATH).toBe("/api/public/otel/v1/traces");
    expect(LANGFUSE_INGESTION_HEADERS["x-langfuse-ingestion-version"]).toBe("4");
  });
  it("model events become generations with tokens and cost", () => {
    const p = buildOtlpPayload([{ userId: "u", kind: "model", model: "m", status: "ok", inputTokens: 5, outputTokens: 7, costUsd: 0.001 }], 1000);
    const s = p.resourceSpans[0]!.scopeSpans[0]!.spans[0]!;
    const get = (k: string) => s.attributes.find((a) => a.key === k)?.value;
    expect(get("langfuse.observation.type")?.stringValue).toBe("generation");
    expect(get("gen_ai.usage.input_tokens")?.intValue).toBe("5");
    expect(get("gen_ai.usage.cost")?.doubleValue).toBe(0.001);
    expect(s.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(s.spanId).toMatch(/^[0-9a-f]{16}$/);
  });
  it("drops content and redacts secrets", () => {
    const p = buildOtlpPayload([{ userId: "u", kind: "tool", tool: "t", status: "error", error: "Bearer abcdefghijklmnop", detail: { code: "secret src", path: "a.ts" } }]);
    const json = JSON.stringify(p);
    expect(json).not.toContain("secret src");
    expect(json).not.toContain("abcdefghijklmnop");
    expect(json).toContain("a.ts");
  });
});
