// Pure rules for "Use Cloudflare for this project" (site AI chat through the owner's pool).

export const SITE_CHAT_DAILY_CAP = 500;
export const MAX_SITE_MESSAGES = 30;
export const MAX_SITE_CHARS = 24_000;
export const AI_URL_KEY = "VITE_CODE_HAVEN_AI_URL";
export const AI_TOKEN_KEY = "VITE_CODE_HAVEN_AI_TOKEN";

export type ProjectAiStatus = "off" | "setting_up" | "on" | "needs_fix";

/** Turning on requires the Cloudflare pool switch; turning off is always allowed. */
export function canEnable(poolEnabled: boolean): { ok: true } | { ok: false; reason: string } {
  return poolEnabled ? { ok: true } : { ok: false, reason: "Your Cloudflare pool is off. Turn it on in Admin → AI Models first." };
}

/** Decides whether a site chat request may run right now. */
export function siteChatDecision(s: { enabled: boolean; poolEnabled: boolean; dayRequests: number; cap?: number }) {
  if (!s.enabled) return { ok: false as const, status: 403, error: "AI is off for this site." };
  if (!s.poolEnabled) return { ok: false as const, status: 503, error: "AI is paused right now." };
  if (s.dayRequests >= (s.cap ?? SITE_CHAT_DAILY_CAP)) return { ok: false as const, status: 429, error: "Daily AI limit reached. Try again tomorrow." };
  return { ok: true as const };
}

/** Requests counted for today; resets when the UTC day changes. */
export function nextDayCount(prevDay: string | null, prevCount: number, today: string) {
  return prevDay === today ? prevCount + 1 : 1;
}

type Msg = { role: string; content: unknown };
/** Keeps only safe text messages within size limits; returns null if nothing usable. */
export function cleanMessages(input: unknown): Array<{ role: "system" | "user" | "assistant"; content: string }> | null {
  if (!Array.isArray(input)) return null;
  const out: Array<{ role: "system" | "user" | "assistant"; content: string }> = [];
  for (const m of input.slice(-MAX_SITE_MESSAGES) as Msg[]) {
    if (!m || !["system", "user", "assistant"].includes(m.role) || typeof m.content !== "string" || !m.content.trim()) continue;
    out.push({ role: m.role as "system" | "user" | "assistant", content: m.content });
  }
  let total = out.reduce((t, m) => t + m.content.length, 0);
  while (total > MAX_SITE_CHARS && out.length > 1) { const removed=out.shift();if(removed)total-=removed.content.length; }
  if (!out.length || total > MAX_SITE_CHARS) return null;
  return out.some((m) => m.role === "user") ? out : null;
}

/** Which model a site chat uses: the project's pick, else the owner's selected Cloudflare model. */
export function pickSiteChatModel(projectModel: string | null | undefined, fallbackModel: string) {
  const pick = (projectModel ?? "").trim();
  return pick && pick.length <= 120 ? pick : fallbackModel;
}

export type SiteAiSource = "cloudflare" | "brain";
export const AI_HELPER_FILE = "code-haven-ai.js";

/** The connector sits beside the code the site already loads: src/ for bundled apps, the root for plain pages. */
export function helperPath(hasBundledEntry: boolean) {
  return hasBundledEntry ? `src/${AI_HELPER_FILE}` : AI_HELPER_FILE;
}

/** Short reason a Brain key could not answer; never includes the key or the provider's raw text. */
export function brainFailure(status: number, text: string) {
  if (status === 401 || status === 403) return "The saved Brain key was rejected. Check it in Admin → Brain.";
  if (status === 402 || /credit|quota|billing|insufficient/i.test(text)) return "No credit or quota left on this Brain key.";
  if (status === 404 || /model.{0,40}(not found|does not exist|unknown|invalid)|no such model/i.test(text)) return "This model is not available on this Brain key. Pick another model.";
  if (status === 429) return "This Brain key is busy or at its limit right now. Try again in a minute.";
  if (status >= 500) return `The provider had a problem (${status}). Try again in a minute.`;
  return `The provider answered ${status}.`;
}

/** A Brain key can power a site chat only when its address is a real web address. */
export function usableBrainBase(base: string | null | undefined): string | null {
  if (!base) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(base.trim()) && !/^https?:\/\//i.test(base.trim())) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(base.trim()) ? base.trim() : `https://${base.trim()}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString().replace(/\/+$/, "") : null;
  } catch { return null; }
}

/**
 * The ready-made connector Code Haven writes into the project. Plain script (no imports or build step),
 * so it works from a <script> tag in a plain page and from a side-effect import in a bundled app,
 * in Preview, on the published link and on custom domains alike.
 */
export function helperSource(url: string, token: string) {
  return `// Made by Code Haven: the AI chat connection for this site. Do not edit; it is rewritten when the site's AI settings change.
// Use: var reply = await window.CodeHavenAI.chat([{ role: "user", content: "Hi" }], { onText: function (piece, fullText) {} });
(function () {
  var AI_URL = ${JSON.stringify(url)};
  var AI_TOKEN = ${JSON.stringify(token)};
  function fail(message, status) { var e = new Error(message); e.status = status || 0; return e; }
  function chat(messages, opts) {
    opts = opts || {};
    var requestId = opts.requestId || "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    return fetch(AI_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + AI_TOKEN },
      body: JSON.stringify({ messages: messages, stream: true, request_id: requestId }),
      signal: opts.signal
    }).then(function (res) {
      if (!res.ok || !res.body) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          throw fail(res.status === 403 ? "AI is off for this site." : (j && j.error) || "AI request failed (" + res.status + ")", res.status);
        });
      }
      var reader = res.body.getReader(), decoder = new TextDecoder(), pending = "", text = "";
      function line(raw) {
        if (raw.indexOf("data:") !== 0) return;
        var data = raw.slice(5).trim();
        if (!data || data === "[DONE]") return;
        var parsed = null;
        try { parsed = JSON.parse(data); } catch (e) { return; }
        if (parsed && parsed.error) throw fail(typeof parsed.error === "string" ? parsed.error : (parsed.error.message || "AI request failed"), 502);
        var choice = parsed && parsed.choices && parsed.choices[0];
        var piece = choice && choice.delta && typeof choice.delta.content === "string" ? choice.delta.content : "";
        if (piece) { text += piece; if (opts.onText) opts.onText(piece, text); }
      }
      function pump() {
        return reader.read().then(function (part) {
          if (!part.done) pending += decoder.decode(part.value, { stream: true });
          var lines = pending.split(/\\r?\\n/);
          pending = part.done ? "" : lines.pop() || "";
          for (var i = 0; i < lines.length; i++) line(lines[i]);
          if (!part.done) return pump();
          if (!text.trim()) throw fail("The AI sent no reply. Try again.", 502);
          return text;
        });
      }
      return pump();
    });
  }
  window.CodeHavenAI = { chat: chat };
})();
`;
}

/** What the build agent is told after the connection is ready. */
export function rewirePrompt(path: string = AI_HELPER_FILE, source: SiteAiSource = "cloudflare") {
  const bundled = path.startsWith("src/");
  return [
    `Connect this site's AI chat to Code Haven (${source === "brain" ? "powered by the owner's saved Brain key" : "powered by the owner's Cloudflare pool"}).`,
    `The connection is already set up and the file ${path} is already written. Do not edit, move or recreate it.`,
    bundled
      ? `Load it once: add  import "./${AI_HELPER_FILE}";  at the top of the app's entry file (src/main.*).`
      : `Load it once: add  <script src="${path}"></script>  in index.html before the script that runs the chat.`,
    "In the chat code, replace the current AI call with:",
    "  const reply = await window.CodeHavenAI.chat(messages, { onText: (piece, fullText) => { /* show fullText while it streams */ } });",
    "messages is [{ role: 'system' | 'user' | 'assistant', content: string }]. The promise resolves to the full reply text and rejects with an Error (error.status 403 means AI is off for this site: show 'AI is off'; otherwise show error.message).",
    "This is the ONLY backend the site's chat may call. Never call an AI provider, a Worker or a gateway address from the site's chat, never read import.meta.env or window settings for it, and never put any API key in the code: site code runs in the visitor's browser.",
    "Find the existing AI chat and switch only its provider call; keep its design, history and other files as they are. If the site has no AI chat yet, add a simple chat panel that uses it.",
    "When finished, open the preview in your browser once, send one short message and confirm a real reply appears before saying it works.",
  ].join("\n");
}
