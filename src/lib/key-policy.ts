// Pure rules for how agents may handle keys: names only, never values. No network calls.

/** Supabase reserves SUPABASE_*, and browser-facing names are already public, so neither goes to function secrets. */
export function isSyncableKey(name: string, exposeToClient = false) {
  return !exposeToClient && /^[A-Za-z_][A-Za-z0-9_]{0,255}$/.test(name) && !/^(SUPABASE_|VITE_|NEXT_PUBLIC_|PUBLIC_|REACT_APP_|EXPO_PUBLIC_)/.test(name);
}

/** The owner's own words: a question card also carries text the agent wrote, which must never count as an instruction. */
export function ownerWords(message: string) {
  const answer = /<answer>([\s\S]*?)<\/answer>/i.exec(message)?.[1]?.trim();
  if (answer === undefined) return message;
  const question = /<question>([\s\S]*?)<\/question>/i.exec(message)?.[1]?.trim() ?? "";
  // A clear yes adopts the question; addresses in it still stay the agent's, not the owner's.
  return /^(yes|yeah|yep|ok|okay|sure|go ahead|delete|remove)\b/i.test(answer) ? `${answer} — ${question.replace(/https?:\/\/\S+/gi, "")}` : answer;
}

const REPLACE_WORD = /\b(replace|swap|change|switch|update|overwrite|use|put)\b/i;
const REPLACE_REFUSED = /\b(don'?t|dont|do not|never|not to|without)\b[^.!?\n]{0,30}\b(replace|replacing|swap|change|changing|switch|update|overwrite|use|put)\b/i;
const DELETE_WORD = /\b(delete|deleting|remove|erase|wipe|get rid of|clear)\b/i;
const DELETE_REFUSED = /\b(don'?t|dont|do not|never|not to|without)\b[^.!?\n]{0,30}\b(delete|deleting|remove|erase|wipe|clear)\b/i;
const GENERIC = new Set(["api", "key", "keys", "secret", "token", "vite", "access", "url"]);
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Deleting a key can't be undone, so it needs the owner's own recent words: a delete request in one of
 * the last 3 messages, and this key named in one of the last 6 (or "all keys"). Messages are newest first.
 */
export function deletionAsked(messagesNewestFirst: string[], name: string, exactLabel = false): boolean {
  return asked(messagesNewestFirst, name, exactLabel, DELETE_WORD, DELETE_REFUSED);
}

/** Replacing a key loses the old value, so it follows the same rule as deleting one. */
export function replacementAsked(messagesNewestFirst: string[], name: string): boolean {
  return asked(messagesNewestFirst, name, false, REPLACE_WORD, REPLACE_REFUSED);
}

function asked(messagesNewestFirst: string[], name: string, exactLabel: boolean, wanted: RegExp, refused: RegExp): boolean {
  const said = messagesNewestFirst.map(ownerWords);
  const decision = said.slice(0, 3).find((m) => wanted.test(m));
  if (!decision || refused.test(decision)) return false;
  if (/\b(all|every|both)\b[^.!?\n]{0,25}\b(keys?|secrets?|credentials?)\b/i.test(decision)) return true;
  const recent = said.slice(0, 6).map(squash);
  if (squash(name) && recent.some((m) => m.includes(squash(name)))) return true;
  if (exactLabel) return false;
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC.has(w));
  return words.length > 0 && recent.some((m) => m.includes(words[0]!));
}

const KEY_SHAPES = /(eyJ[\w-]{8,}\.[\w-]+\.[\w-]+|sb_secret_[\w-]+|sb_publishable_[\w-]+|sbp_\w+|\bsk-[\w-]{16,}|\bsk_(?:live|test)_\w{12,}|\bgsk_\w{16,}|\bnvapi-[\w-]{16,}|\bpplx-\w{16,}|\bxai-\w{16,}|\bAIza[\w-]{25,}|\bgh[pous]_\w{20,}|\bhf_\w{16,})/g;

/** Removes saved values (and anything shaped like a key) from text before a model sees it. */
export function redactKeys(text: string, values: string[] = []) {
  let out = text;
  for (const v of [...values].sort((a, b) => b.length - a.length)) {
    if (v.length < 6) continue;
    for (const form of new Set([v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v)])) out = out.split(form).join("[hidden]");
    try { out = out.split(btoa(v)).join("[hidden]"); } catch { /* not latin1 */ }
  }
  return out.replace(KEY_SHAPES, "[hidden]");
}

/** Secret names a function's code reads, minus the ones Supabase always provides. */
export function functionEnvNames(sources: string[]) {
  const names = new Set<string>();
  for (const s of sources) for (const m of s.matchAll(/Deno\.env\.get\(\s*["'`]([A-Za-z_]\w*)["'`]\s*\)/g)) names.add(m[1]!);
  return [...names].filter((n) => !/^(SUPABASE_|SB_|DENO_)/.test(n));
}

/** SQL that swaps one key held in a table row; it changes nothing unless exactly one row matches. */
export function replaceKeySql(table: string, column: string, match: Record<string, string>, value: string, tag: string): string | null {
  const ident = /^[a-z_][a-z0-9_]{0,62}$/i;
  const [schema, name] = table.includes(".") ? table.split(".", 2) : ["public", table];
  const where = Object.entries(match);
  if (![schema, name, column, ...where.map(([k]) => k)].every((x) => ident.test(x ?? "")) || !where.length || !/^[a-z0-9]{8,}$/i.test(tag)) return null;
  if ([value, ...where.map(([, v]) => v)].some((v) => v.includes(tag))) return null;
  const lit = (v: string) => `$k${tag}$${v}$k${tag}$`;
  return `do $run${tag}$ declare n integer; begin update "${schema}"."${name}" set "${column}" = ${lit(value)} where ${where.map(([k, v]) => `"${k}"::text = ${lit(v)}`).join(" and ")}; get diagnostics n = row_count; if n <> 1 then raise exception 'expected 1 matching row, found %', n; end if; end $run${tag}$;`;
}

type SourceFile = { path: string; content: string };
const ROOT = "supabase/functions";

/** Everything one edge function needs to go live, or why it can't. */
export function functionBundle(files: SourceFile[], slug: string) {
  const dir = `${ROOT}/${slug}/`;
  const all = files.map((f) => ({ path: f.path.replace(/^\.?\/+/, ""), content: f.content ?? "" }));
  // The function's own folder, shared folders (_shared) and files sitting next to them.
  const bundle = all.filter((f) => f.path.startsWith(dir) || (f.path.startsWith(`${ROOT}/`) && /^(_[^/]*\/|[^/]+$)/.test(f.path.slice(ROOT.length + 1))));
  const has = (p: string) => bundle.some((f) => f.path === p);
  const entry = ["index.ts", "index.tsx", "index.js", "index.mjs"].map((n) => dir + n).find(has);
  if (!entry) return { error: `No ${dir}index.ts in this project. Write that file first.` } as const;
  const importMap = [`${dir}deno.json`, `${dir}deno.jsonc`, `${dir}import_map.json`, `${ROOT}/deno.json`, `${ROOT}/import_map.json`].find(has);
  const config = all.find((f) => f.path === "supabase/config.toml")?.content ?? "";
  const section = config.split(/^\s*\[/m).find((s) => s.startsWith(`functions.${slug}]`) || s.startsWith(`functions."${slug}"]`));
  const jwt = /^\s*verify_jwt\s*=\s*(true|false)/m.exec(section ?? "")?.[1];
  return { entry, importMap, files: bundle, verifyJwt: jwt ? jwt === "true" : undefined } as const;
}

/** Hosts a key may be sent to: its own provider, its saved address, the project's backend, or one the owner typed. */
export function keyHostAllowed(url: string, trusted: (string | null | undefined)[], ownerMessages: string[]) {
  const host = httpsHost(url);
  if (!host) return false;
  if (trusted.some((t) => t && httpsHost(t) === host)) return true;
  return ownerMessages.map(ownerWords).some((m) => [...m.matchAll(/https:\/\/[^\s<>"')]+/gi)].some((x) => httpsHost(x[0]) === host));
}

function httpsHost(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const h = u.hostname.toLowerCase();
    return !h.includes(".") || h.includes(":") || /^[\d.]+$/.test(h) || /\.(local|internal|localhost)$/.test(h) ? null : h;
  } catch { return null; }
}

/** Companies whose keys start in a way no other company uses. A bare "sk-" is shared, so it is never guessed. */
const KEY_OWNERS: Array<{ shape: RegExp; label: string; key: string; names: RegExp }> = [
  { shape: /^sk-or-/, label: "OpenRouter", key: "OPENROUTER_API_KEY", names: /OPEN_?ROUTER/ },
  { shape: /^sk-ant-/, label: "Claude", key: "ANTHROPIC_API_KEY", names: /ANTHROPIC|CLAUDE/ },
  { shape: /^sk-proj-/, label: "ChatGPT (OpenAI)", key: "OPENAI_API_KEY", names: /OPEN_?AI|CHATGPT/ },
  { shape: /^gsk_/, label: "Groq", key: "GROQ_API_KEY", names: /GROQ/ },
  { shape: /^xai-/, label: "Grok (xAI)", key: "XAI_API_KEY", names: /XAI|GROK/ },
  { shape: /^nvapi-/, label: "NVIDIA", key: "NVIDIA_API_KEY", names: /NVIDIA/ },
  { shape: /^pplx-/, label: "Perplexity", key: "PERPLEXITY_API_KEY", names: /PERPLEXITY/ },
];

export type WrongKey = { belongsTo: string; saveAs: string; message: string };

/** A real key saved under another company's name is refused by that company, which looks like a bad key. */
export function wrongKeyFor(name: string, value: string): WrongKey | null {
  const owner = KEY_OWNERS.find((o) => o.shape.test(value.trim()));
  const named = KEY_OWNERS.find((o) => o.names.test(name.toUpperCase()));
  if (!owner || !named || owner === named) return null;
  return { belongsTo: owner.label, saveAs: owner.key, message: `This is a ${owner.label} key, not ${/^[AEIO]/.test(named.label) ? "an" : "a"} ${named.label} key. ${named.label} would refuse it.` };
}
