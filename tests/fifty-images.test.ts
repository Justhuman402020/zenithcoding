import { describe, expect, it, vi } from "vitest";
import type { UIMessage } from "ai";
import { attachedImageUrls, imageBatches, latestImagesOnly } from "../src/lib/image-delivery";
import { compactChatMessages } from "../src/lib/chat-agent.server";
import { persistRecoveryImages } from "../src/lib/build-recovery.server";
import { describeSet } from "../src/lib/vision-planner.server";

const data = (n: number) => `data:image/jpeg;base64,${btoa(`picture ${n}`)}`;
const turn = (id: string, count: number) => ({ id, role: "user", parts: [{ type: "text", text: "Use them all" }, ...Array.from({ length: count }, (_, i) => ({ type: "file", mediaType: "image/jpeg", url: data(i + 1) }))] }) as unknown as UIMessage;

describe("50 images in one message", () => {
  it("keeps all 50, in order, from the phone to the agent", async () => {
    const createSignedUrl = vi.fn(async (path: string) => ({ data: { signedUrl: `https://private.example/${path}` }, error: null }));
    const upload = vi.fn().mockResolvedValue({ error: null });
    const sent = latestImagesOnly([turn("old", 3), turn("new", 50)]);
    expect(sent[0]!.parts).toHaveLength(1);
    const saved = compactChatMessages(await persistRecoveryImages(sent, { upload, createSignedUrl }, "o/p/job"));
    const urls = attachedImageUrls(saved);
    expect(new Set(urls).size).toBe(50);
    expect(upload).toHaveBeenCalledTimes(50);
    const order = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
      const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`picture ${i + 1}`));
      return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
    }));
    expect(urls.map((u) => u.split("/").pop())).toEqual(order);
  });
  it("describes every image and asks again for one the reader skipped", async () => {
    const urls = Array.from({ length: 50 }, (_, i) => `u${i + 1}`);
    const read = vi.fn(async (b: { first: number; urls: string[] }) => b.urls.map((u, i) => (b.urls.length > 1 && b.first + i === 17 ? "" : `Image ${b.first + i}: ${u}`)).join("\n"));
    const brief = (await describeSet(urls, read))!;
    expect(imageBatches(urls)).toHaveLength(5);
    expect(read).toHaveBeenCalledTimes(6);
    for (let n = 1; n <= 50; n++) expect(brief).toContain(`Image ${n}: u${n}`);
  });
  it("stops instead of pretending when a group could not be read", async () => {
    expect(await describeSet(["a", "b"], async () => "")).toBeNull();
  });
});
