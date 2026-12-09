export type ImportedProjectFile = { path: string; content: string };
export type SkippedImportFile = { path: string; reason: string };

const BINARY_MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  ico: "image/x-icon", avif: "image/avif", bmp: "image/bmp", apng: "image/apng",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", eot: "application/vnd.ms-fontobject",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", avi: "video/x-msvideo",
  pdf: "application/pdf", zip: "application/zip", gz: "application/gzip", tar: "application/x-tar",
  wasm: "application/wasm", glb: "model/gltf-binary", hdr: "image/vnd.radiance",
};

const TEXT_EXTENSION = /\.(?:html?|css|s[ac]ss|less|js|jsx|ts|tsx|mjs|cjs|json|jsonc|md|mdx|txt|svg|xml|ya?ml|vue|svelte|astro|toml|ini|cfg|conf|csv|tsv|sql|sh|bash|zsh|py|rb|php|java|go|rs|cs|cpp|cc|c|h|hpp|swift|kt|kts|dart|lua|pl|env|gitignore|npmrc|nvmrc|lock)$/i;
const TEXT_NAME = /(?:^|\/)(?:README|LICENSE|LICENCE|CHANGELOG|CONTRIBUTING|Dockerfile|Makefile|Procfile|\.env[^/]*|\.gitignore|\.gitattributes|\.npmrc|\.nvmrc)$/i;

export function importMime(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return BINARY_MIME[ext] ?? "application/octet-stream";
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * Store text as text and every other file as a base64 data URL. Decoding a data
 * URL during export or GitHub push restores exactly the bytes that were read.
 */
export function importedFileContent(path: string, bytes: Uint8Array): string {
  if (TEXT_EXTENSION.test(path) || TEXT_NAME.test(path)) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // A source file with a non-UTF-8 encoding still keeps its original bytes.
    }
  }
  return `data:${importMime(path)};base64,${bytesToBase64(bytes)}`;
}

export function safeImportedPath(path: string): boolean {
  return Boolean(
    path &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.includes("\0") &&
    !path.split("/").includes("..") &&
    !/^[a-z]:/i.test(path),
  );
}
