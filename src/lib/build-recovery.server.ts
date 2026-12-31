import type { UIMessage } from "ai";

type SaveError = { code?: string; message?: string; status?: number };
type Result<T> = { data?: T | null; error: SaveError | null; status?: number };

/** Retry only idempotent persistence, never inference or initial build dispatch. */
export async function retryRecoverySave<T>(operation: () => PromiseLike<Result<T>>, attempts = 3): Promise<Result<T>> {
  let result: Result<T> = { error: { code: "RECOVERY_NOT_SAVED" } };
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { result = await operation(); }
    catch { result = { error: { code: "NETWORK_ERROR", message: "fetch failed" } }; }
    if (!result.error) return result;
    const code = result.error.code ?? "";
    const transient = code === "NETWORK_ERROR" || result.status === 429 || (result.status ?? 0) >= 500 || /fetch|network|timeout|timed out|connection|socket/i.test(result.error.message ?? "");
    if (!transient || attempt === attempts - 1) break;
    await new Promise(resolve => setTimeout(resolve, 200 * (attempt + 1)));
  }
  return result;
}

type RecoveryStorage = {
  upload: (path: string, bytes: Uint8Array, options: { contentType: string; upsert: boolean }) => PromiseLike<Result<unknown>>;
  createSignedUrl: (path: string, seconds: number) => PromiseLike<Result<{ signedUrl: string }>>;
};

function imageData(part: unknown): string | null {
  const p = part as { type?: string; image?: unknown; url?: unknown; data?: unknown };
  const original = p.type === "image" ? p.image ?? p.url ?? p.data : p.type === "file" ? p.url : null;
  return typeof original === "string" && original.startsWith("data:image/") ? original : null;
}

async function storeImage(original: string, storage: RecoveryStorage, prefix: string): Promise<string> {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(original);
  if (!match) throw new Error("Invalid recovery attachment.");
  const bytes = Uint8Array.from(atob(match[2]!.replace(/\s/g, "")), c => c.charCodeAt(0));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const path = `${prefix}/${hash}`;
  const upload = await retryRecoverySave(() => storage.upload(path, bytes, { contentType: match[1]!, upsert: true }));
  if (upload.error) throw new Error(`Recovery attachment upload failed (${upload.error.code ?? upload.status ?? "storage"}).`);
  // Covers the bounded recovery window; the bucket itself remains private.
  const signed = await retryRecoverySave(() => storage.createSignedUrl(path, 24 * 60 * 60));
  if (signed.error || !signed.data?.signedUrl) throw new Error("Recovery attachment link failed.");
  return signed.data.signedUrl;
}

/** Keep attachment bytes in private storage, not repeated in every job update. */
export async function persistRecoveryImages(messages: UIMessage[], storage: RecoveryStorage, prefix: string): Promise<UIMessage[]> {
  const urls = new Map<string, string>();
  const originals = new Set<string>();
  for (const message of messages) for (const part of message.parts ?? []) {
    const original = imageData(part);
    if (original) originals.add(original);
  }
  // A few at a time: 50 one by one would hold the request too long, all at once too much memory.
  const waiting = [...originals];
  await Promise.all(Array.from({ length: Math.min(6, waiting.length) }, async () => {
    for (let original = waiting.shift(); original; original = waiting.shift()) urls.set(original, await storeImage(original, storage, prefix));
  }));
  const saved: UIMessage[] = [];
  for (const message of messages) {
    const parts: UIMessage["parts"] = [];
    for (const part of message.parts ?? []) {
      const p = part as any;
      const original = imageData(part);
      const url = original ? urls.get(original) : null;
      if (!original || !url) { parts.push(part); continue; }
      parts.push({ ...p, type: "file", mediaType: p.mediaType ?? p.mimeType ?? original.slice(5, original.indexOf(";")), url, ...(p.type === "image" ? { image: undefined, data: undefined } : {}) });
    }
    saved.push({ ...message, parts });
  }
  return saved;
}
