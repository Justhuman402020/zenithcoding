// Redaction applied before any telemetry leaves Code Haven (Langfuse) or is stored locally.

const PATTERNS: RegExp[] = [
  /sk-[a-z0-9_-]{12,}/gi,
  /(?:ghp|gho|ghs|github_pat)_[a-z0-9_]{12,}/gi,
  /(?:pk|sk)-lf-[a-z0-9-]{8,}/gi,
  /eyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{6,}/gi,
  /\b(?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?[^\s"',]{6,}/gi,
  /Bearer\s+[a-z0-9._-]{10,}/gi,
  /data:[^;]+;base64,[a-z0-9+/=]{40,}/gi,
];

export function redactText(text: string, max = 400): string {
  let out = text;
  for (const p of PATTERNS) out = out.replace(p, "[redacted]");
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

/** Keeps only scalar metadata; strings are redacted and trimmed. Content fields are dropped unless allowed. */
export function redactDetail(detail: Record<string, unknown>, allowContent = false): Record<string, unknown> {
  const CONTENT = /^(content|code|source|prompt|messages|text|update|original|merged|body)$/i;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (!allowContent && CONTENT.test(k)) continue;
    if (typeof v === "string") out[k] = redactText(v);
    else if (typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
  }
  return out;
}

/** Files never sent to Morph or Serena. */
export function isSensitivePath(path: string): boolean {
  return /(^|\/)\.env(\.|$)|(^|\/)\.npmrc$|secret|credential|\.pem$|\.key$|id_rsa/i.test(path);
}
