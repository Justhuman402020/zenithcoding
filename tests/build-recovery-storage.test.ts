import { describe, expect, it, vi } from "vitest";
import type { UIMessage } from "ai";
import { persistRecoveryImages, retryRecoverySave } from "../src/lib/build-recovery.server";

describe("durable image build recovery", () => {
  it("keeps every attachment privately referenced and uploads duplicate bytes once", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: "https://private.example/signed-image" }, error: null });
    const image = `data:image/png;base64,${btoa("x".repeat(2_000_000))}`;
    const messages = [{ id: "turn", role: "user", parts: [{ type: "text", text: "Build from both images" }, { type: "file", mediaType: "image/png", url: image }, { type: "image", image }] }] as unknown as UIMessage[];
    const saved = await persistRecoveryImages(messages, { upload, createSignedUrl }, "owner/project/build-recovery/job");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]?.[0]).toMatch(/^owner\/project\/build-recovery\/job\/[a-f0-9]{64}$/);
    expect(upload.mock.calls[0]?.[1].length).toBe(2_000_000);
    expect(saved[0]?.parts).toHaveLength(3);
    expect(JSON.stringify(saved).length).toBeLessThan(1000);
    expect((saved[0]?.parts[1] as any).url).toBe("https://private.example/signed-image");
    expect(JSON.stringify(saved)).not.toContain("base64");
    expect((messages[0]?.parts[1] as any).url).toBe(image);
  });
  it("leaves existing URLs and instructions unchanged", async () => {
    const upload = vi.fn();
    const messages = [{ id: "turn", role: "user", parts: [{ type: "text", text: "Keep my model" }, { type: "file", mediaType: "image/png", url: "https://private.example/image" }] }] as UIMessage[];
    expect(await persistRecoveryImages(messages, { upload, createSignedUrl: vi.fn() }, "owner/project/job")).toEqual(messages);
    expect(upload).not.toHaveBeenCalled();
  });
  it("retries transient persistence failures, never more than three attempts", async () => {
    const operation = vi.fn().mockResolvedValueOnce({ error: { message: "TypeError: fetch failed" } }).mockResolvedValue({ error: null });
    expect((await retryRecoverySave(operation)).error).toBeNull();
    expect(operation).toHaveBeenCalledTimes(2);
    const failing = vi.fn().mockRejectedValue(new Error("network"));
    expect((await retryRecoverySave(failing)).error).not.toBeNull();
    expect(failing).toHaveBeenCalledTimes(3);
  });
  it("does not retry permissions or constraints and blocks failed attachment saves", async () => {
    const upload = vi.fn().mockResolvedValue({ error: { code: "42501", message: "permission denied" } });
    expect((await retryRecoverySave(upload)).error?.code).toBe("42501");
    expect(upload).toHaveBeenCalledTimes(1);
    await expect(persistRecoveryImages([{ id: "turn", role: "user", parts: [{ type: "file", mediaType: "image/png", url: "data:image/png;base64,eA==" }] }] as UIMessage[], { upload, createSignedUrl: vi.fn() }, "owner/project/job")).rejects.toThrow("upload failed");
  });
});
