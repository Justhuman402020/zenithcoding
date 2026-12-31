import type { ModelRef } from "./ai-providers";

export type EditorBuildMode = "plan" | "build" | "image";
/** Plan always runs on Cloudflare; every build (text or image) runs on OpenRouter. */
export function editorRequestChoice(mode: EditorBuildMode, hasImages: boolean) {
  return {
    mode: mode === "plan" ? "plan" as const : "build" as const,
    engine: mode === "plan" ? "cloudflare" as const : "openrouter" as const,
    imageBuild: mode === "image" || (mode === "build" && hasImages),
  };
}

export function attachedImageUrls(messages: Array<{ role: string; parts?: unknown[] }>) {
  const latest = [...messages].reverse().find((m) => m.role === "user");
  return (latest?.parts ?? []).flatMap((part) => {
    const p = part as Record<string, any>;
    const mime = p.mediaType ?? p.mimeType;
    if (p.type !== "image" && !(p.type === "file" && typeof mime === "string" && mime.startsWith("image/"))) return [];
    const url = p.url ?? p.image ?? p.data;
    return typeof url === "string" && url.length ? [url] : [];
  });
}

/** Most images one message may carry; the upload box, the reader and the hand-over all use this number. */
export const MAX_ATTACHED_IMAGES = 50;
/** One reader request looks at this many, so a big set is described image by image instead of squeezed into one summary. */
export const IMAGES_PER_READ = 10;

/** Only this turn's images travel with a request; the server drops older ones anyway. */
export function latestImagesOnly<T extends { role: string; parts?: unknown[] }>(messages: T[]): T[] {
  const latest = messages.map((m) => m.role).lastIndexOf("user");
  const heavy = (part: unknown) => {
    const p = part as { type?: string; mediaType?: string; mimeType?: string };
    return p.type === "image" || (p.type === "file" && String(p.mediaType ?? p.mimeType ?? "").startsWith("image/"));
  };
  return messages.map((m, i) => (i === latest || !m.parts?.some(heavy) ? m : { ...m, parts: m.parts.filter((p) => !heavy(p)) }));
}

export type ImageBatch = { first: number; urls: string[] };
export function imageBatches(urls: string[], size = IMAGES_PER_READ): ImageBatch[] {
  const out: ImageBatch[] = [];
  for (let i = 0; i < urls.length; i += size) out.push({ first: i + 1, urls: urls.slice(i, i + size) });
  return out;
}
/** Image numbers a batch's answer never described. */
export function undescribedImages(brief: string, batch: ImageBatch) {
  return batch.urls.map((_, i) => batch.first + i).filter((n) => !new RegExp(`\\bimage\\s*#?\\s*${n}\\b`, "i").test(brief));
}

export function imageReaderRef(snapshot: ModelRef | null, selected: ModelRef | null, fallback: ModelRef | null) {
  return snapshot ?? selected ?? fallback;
}