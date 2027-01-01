// Pure rules that decide whether a build is really finished. No network calls.

export type ChangedFile = { path: string; content: string | null };

export type GateResult = { ok: true } | { ok: false; reason: string; nudge: string };

/** Tools whose successful result means a file really changed. Reads never count. */
export const CHANGE_TOOLS = new Set(["write_file", "edit_file", "patch_file", "delete_file"]);

/** Finished work that leaves no file behind: a deleted key or a function put live must not be sent back as "nothing changed". */
export const ACTION_TOOLS = new Set(["delete_key", "replace_key", "copy_key", "attach_credential", "deploy_edge_function", "request_secret", "connect_supabase_project", "power_site_chat"]);
export function actionDoneInStep(step: { toolResults?: any[] } | undefined): boolean {
  return (step?.toolResults ?? []).some((r) => ACTION_TOOLS.has(String(r?.toolName ?? "")) && (r?.output ?? r?.result)?.ok === true);
}

/** The Continue button's message: its work may already be saved by the run before it. */
export const isContinueRequest = (text: string) => /^\s*continue exactly where you stopped/i.test(text);

/** Paths that a step really changed (only successful write/edit/patch/delete results). */
export function changedPathsFromStep(step: { toolResults?: any[] } | undefined): string[] {
  const out: string[] = [];
  for (const r of step?.toolResults ?? []) {
    const name = String(r?.toolName ?? "");
    if (!CHANGE_TOOLS.has(name)) continue;
    const output = r?.output ?? r?.result;
    if (!output || output.ok !== true) continue;
    const path = output.path ?? r?.input?.path ?? r?.args?.path;
    if (typeof path === "string" && path) out.push(path.replace(/^\.?\/+/, ""));
  }
  return out;
}

/** Local files an HTML page links to (css/js/images) that don't exist in the project. */
export function missingLinks(html: string, allPaths: string[]): string[] {
  const have = new Set(allPaths.map((p) => p.replace(/^\.?\/+/, "")));
  const missing: string[] = [];
  for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)=["']([^"'#?]+)/gi)) {
    const ref = m[1]!.trim();
    if (!ref || /^(https?:|\/\/|data:|mailto:|tel:|javascript:|\{|\$)/i.test(ref)) continue;
    if (!/\.(css|js|mjs|png|jpe?g|gif|svg|webp)$/i.test(ref)) continue;
    const clean = ref.replace(/^\.?\/+/, "");
    if (!have.has(clean)) missing.push(clean);
  }
  return [...new Set(missing)];
}

/** Reads "Left: ..." from the agent's final checklist. Empty when nothing is left. */
export function leftoverWork(finalText: string): string {
  const m = /^\s*(?:[-*]\s*)?(?:left|remaining|not done)\s*:\s*(.+)$/im.exec(finalText);
  if (!m) return "";
  const v = m[1]!.trim();
  return /^(none|nothing|n\/a|-|—|0)\.?$/i.test(v) ? "" : v;
}

/**
 * The completion gate. A build only counts as finished when:
 *  - a change was asked for and at least one file really changed,
 *  - every changed HTML page only links to files that exist,
 *  - the agent's own checklist doesn't list leftover work.
 */
export function completionGate(input: {
  needsFileChange: boolean;
  actionDone?: boolean;
  /** Continue was tapped and the agent was already sent back once to look for unfinished work. */
  continueRechecked?: boolean;
  changed: ChangedFile[];
  allPaths: string[];
  finalText: string;
}): GateResult {
  if (input.needsFileChange && input.changed.length === 0 && !input.actionDone && !(input.continueRechecked && input.finalText.trim())) {
    return {
      ok: false,
      reason: "No file was changed",
      nudge:
        "Check failed: you were asked to change the project but no file was saved. Do the change now with edit_file (small changes) or write_file (new files), then end with the checklist.",
    };
  }
  for (const f of input.changed) {
    if (f.content == null || !/\.html?$/i.test(f.path)) continue;
    const missing = missingLinks(f.content, input.allPaths);
    if (missing.length) {
      return {
        ok: false,
        reason: `${f.path} links to missing file(s): ${missing.join(", ")}`,
        nudge: `Check failed: ${f.path} links to ${missing.join(", ")} but those files don't exist. Create them or fix the links, then end with the checklist.`,
      };
    }
  }
  const flat = flattenedFramework(input.changed, input.allPaths);
  if (flat) {
    return {
      ok: false,
      reason: `${flat} was rewritten as a self-contained page in a framework project`,
      nudge: `Check failed: this is a React/Vite project and Code Haven builds it. Do not inline the app into ${flat}. Restore a small index.html that loads the entry (e.g. <script type="module" src="/src/main.tsx">) and put the code in the real source files, then end with the checklist.`,
    };
  }
  const left = leftoverWork(input.finalText);
  if (left) {
    return {
      ok: false,
      reason: `Work left: ${left.slice(0, 200)}`,
      nudge: `You listed work that is not done yet: ${left.slice(0, 400)}. Do it now, then end with the checklist (Left: none).`,
    };
  }
  return { ok: true };
}

/** Path of an index.html that was turned into a big inline app inside a framework project, or null. */
export function flattenedFramework(changed: ChangedFile[], allPaths: string[]): string | null {
  const framework = allPaths.some((p) => p === "package.json" || /(^|\/)src\/(main|index|App)\.[jt]sx?$/.test(p));
  if (!framework) return null;
  for (const f of changed) {
    if (f.content == null || !/(^|\/)index\.html?$/i.test(f.path)) continue;
    const inline = [...f.content.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].reduce((n, m) => n + m[1].length, 0);
    if (inline > 6000) return f.path;
  }
  return null;
}

/** Max extra rounds the gate can ask for before the build stops with the reason. */
export const MAX_GATE_RETRIES = 2;

/** Removes <think>…</think> blocks some models put inside their visible reply. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").trim();
}

/**
 * Shrinks old tool outputs (mostly big read_file results) in carried history so
 * each step sends less text. The newest `keep` messages are left untouched.
 */
export function trimCarried<T>(messages: T[], keep = 4, maxChars = 1500): T[] {
  const cut = Math.max(0, messages.length - keep);
  return messages.map((msg: any, i) => {
    if (i >= cut || msg?.role !== "tool" || !Array.isArray(msg.content)) return msg;
    return {
      ...msg,
      content: msg.content.map((part: any) => {
        const out = part?.output;
        if (!out) return part;
        const raw = typeof out.value === "string" ? out.value : JSON.stringify(out.value ?? "");
        if (raw.length <= maxChars) return part;
        return { ...part, output: { type: "text", value: `${raw.slice(0, maxChars)}… [older output trimmed — read_file again if needed]` } };
      }),
    };
  }) as T[];
}
