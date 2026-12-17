// Pure rules for website recloning: which addresses may be opened, which links
// are unsafe to follow, how login results are classified, and what text may
// leave the browser. No I/O here so every rule stays unit-testable.
import { isBlockedUrl } from "./agent-tools-policy";

export type LoginFieldKind = "email" | "username" | "password" | "code" | "text";
export type LoginField = { ref: string; kind: LoginFieldKind; label: string };
export type RecloneStatus =
  | "new" | "inspecting" | "needs_login" | "needs_code" | "other_domain" | "blocked" | "failed"
  | "logged_in" | "capturing" | "copying" | "captured" | "planned" | "stopped";
export type RecloneStep = { at: string; text: string; state: "ok" | "info" | "wait" | "error" };
export type CaptureItem = { kind: "page" | "asset"; url: string; file: string; type: string; size: number; title?: string };
export type CapturePage = { url: string; title: string; text: string };
export type CaptureManifest = {
  pages: CapturePage[]; items: CaptureItem[]; failed: Array<{ url: string; reason: string }>;
  skipped: Array<{ url: string; reason: string }>; copied?: number; copyFailed?: Array<{ url: string; reason: string }>;
};

export const RECLONE_MAX_PAGES = 40;
export const RECLONE_SESSION_MINUTES = 20;

/** Accepts a public https website address, adding https:// when the owner left it out. */
export function normalizeSiteUrl(raw: string): { ok: true; url: string; base: string } | { ok: false; error: string } {
  let v = raw.trim();
  if (!v) return { ok: false, error: "Enter the website address." };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
  if (/^http:\/\//i.test(v)) v = v.replace(/^http:/i, "https:");
  if (isBlockedUrl(v)) return { ok: false, error: "Use a public website address that starts with https://." };
  const u = new URL(v);
  u.hash = "";
  return { ok: true, url: u.toString(), base: siteBase(u.hostname) };
}

/** The site's own name without www., used to decide what counts as the same website. */
export function siteBase(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** True for the website itself and its own subdomains. */
export function sameSite(url: string, base: string): boolean {
  let h: string;
  try { h = siteBase(new URL(url).hostname); } catch { return false; }
  return h === base || h.endsWith(`.${base}`);
}

const UNSAFE = /(log-?out|sign-?out|logoff|delete|remove|destroy|unsubscribe|deactivate|cancel|checkout|purchase|\bpay\b|payment|billing\/|order\/new|reset|revoke|disconnect|transfer|withdraw)/i;

/** Links that could change the source website or end the session are never followed. */
export function unsafeLink(url: string): boolean {
  try {
    const u = new URL(url);
    return UNSAFE.test(u.pathname + u.search) || !/^https?:$/.test(u.protocol);
  } catch { return true; }
}

/** Removes emails, phone numbers and long token-like strings before text reaches a model or log. */
export function redactText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:eyJ[\w-]+\.[\w-]+\.[\w-]+|[A-Za-z0-9_-]{32,}|[a-f0-9]{24,})\b/g, "[redacted]")
    .replace(/(?:\+?\d[\d ().-]{8,}\d)/g, "[number]");
}

export type LoginProbe = {
  fields: LoginField[]; captcha: boolean; signOutVisible: boolean; urlChanged: boolean;
  alert?: string; hint?: string;
};

export type LoginOutcome =
  | { state: "blocked"; reason: string }
  | { state: "needs_code"; hint: string }
  | { state: "failed"; reason: string }
  | { state: "needs_login"; fields: LoginField[] }
  | { state: "logged_in"; evidence: string };

/** Decides what happened after a login form was submitted, from what the page shows. */
export function classifyLogin(probe: LoginProbe, filled: LoginFieldKind[]): LoginOutcome {
  if (probe.captcha) return { state: "blocked", reason: "The website is showing a CAPTCHA or human check. Code Haven will not bypass it." };
  const code = probe.fields.filter((f) => f.kind === "code");
  if (code.length && !filled.includes("code")) return { state: "needs_code", hint: probe.hint ? redactHint(probe.hint) : "" };
  const hasPassword = probe.fields.some((f) => f.kind === "password");
  if ((hasPassword && filled.includes("password")) || (code.length && filled.includes("code"))) {
    return { state: "failed", reason: probe.alert ? redactText(probe.alert).slice(0, 200) : filled.includes("code") ? "The website did not accept that code." : "The website did not accept those login details." };
  }
  const credentialFields = probe.fields.filter((f) => f.kind !== "text");
  if (credentialFields.length) return { state: "needs_login", fields: probe.fields };
  if (probe.signOutVisible) return { state: "logged_in", evidence: "A sign-out control is visible on the signed-in page." };
  if (probe.urlChanged) return { state: "logged_in", evidence: "The sign-in form is gone and the website moved to a new page." };
  return { state: "failed", reason: "Code Haven could not confirm the login from the page." };
}

/** Keeps where the website says the code went, hiding most of the address. */
export function redactHint(hint: string): string {
  return hint
    .replace(/([A-Z0-9._%+-])[A-Z0-9._%+-]*(@[A-Z0-9.-]+\.[A-Z]{2,})/gi, "$1•••$2")
    .replace(/\d(?=[\d ().-]*\d{2}\b)/g, "•")
    .slice(0, 200);
}

/** Project-file path for a captured page or asset, kept inside the reference folder. */
export function referencePath(item: { kind: "page" | "asset"; url: string; type: string }, index: number): string {
  const u = new URL(item.url);
  const clean = (s: string) => s.replace(/[^\w.@-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  if (item.kind === "page") {
    const slug = clean(u.pathname.replace(/\/+$/, "") || "home") || "home";
    return `reclone-reference/pages/${String(index).padStart(3, "0")}-${slug}.html`;
  }
  const parts = u.pathname.split("/").filter(Boolean).map(clean).filter((p) => p && p !== "..");
  const name = parts.pop() || `asset-${index}`;
  const ext = /\.[a-z0-9]{1,6}$/i.test(name) ? "" : ({ stylesheet: ".css", script: ".js", font: ".woff2", image: ".img" } as Record<string, string>)[item.type] ?? "";
  return ["reclone-reference", "assets", clean(u.hostname), ...parts.slice(-4), `${name}${ext}`].join("/");
}

/** Removes form secrets that pages sometimes carry before a page is stored. */
export function scrubHtml(html: string): string {
  return html
    .replace(/(<input\b[^>]*\btype=["']?(?:hidden|password)["']?[^>]*\bvalue=)(["'])[^"']*\2/gi, "$1$2$2")
    .replace(/(<meta\b[^>]*name=["'](?:csrf-token|csrf-param|_token)["'][^>]*content=)(["'])[^"']*\2/gi, "$1$2$2")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "hello@example.com");
}

/** The sanitized planning request sent to the Cloudflare planner. Contains no login details. */
export function reclonePlanPrompt(site: string, m: CaptureManifest): string {
  const pages = m.pages.slice(0, RECLONE_MAX_PAGES).map((p, i) => `${i + 1}. ${redactText(p.title || "Untitled")} — ${p.url}\n   ${redactText(p.text).replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
  const assets = m.items.filter((i) => i.kind === "asset");
  const byType = assets.reduce<Record<string, number>>((acc, a) => { acc[a.type] = (acc[a.type] ?? 0) + 1; return acc; }, {});
  const failed = [...m.failed, ...(m.copyFailed ?? [])];
  return `PLAN ONLY. Create a complete build plan to recreate the website ${site} as it is, with a checklist and estimated Neuron cost. Wait for my approval before changing files.

The signed-in pages were captured with a real browser. Their HTML and every copied asset are saved in this project under reclone-reference/ (read reclone-reference/manifest.json first). Reuse copied images, fonts and styles from there; never call the original website or its APIs, and never ask for its login details.

Captured pages (${m.pages.length}):
${pages || "none"}

Copied assets: ${assets.length} (${Object.entries(byType).map(([k, v]) => `${v} ${k}`).join(", ") || "none"}).
Not captured: ${failed.length ? failed.slice(0, 30).map((f) => `${f.url} (${f.reason})`).join("; ") : "nothing"}.
Not followed for safety: ${m.skipped.length ? m.skipped.slice(0, 20).map((s) => s.url).join(", ") : "nothing"}.

Limits to state honestly in the plan: browsing shows delivered pages, styles, scripts and media only. The original server code, database, private keys and data are not available; list each backend feature that must be reconstructed, use safe sample data instead of personal records, and mark which parts are copied versus rebuilt. If a part cannot be rebuilt without the original source code, say so and ask me to provide that code, a ZIP or a repository.`;
}
