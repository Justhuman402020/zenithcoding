// Pure rules for the "what to do next" chips: fresh, real, 5–6, built from the latest work first.
export type Suggestion = { label: string; prompt: string; source: string; costs?: boolean; from?: "last" | "task" | "plan" };
export type Context = {
  files: string[];            // project file paths
  openTasks: string[];        // open/waiting task titles
  doneTasks: string[];        // finished task titles
  checks: string[];           // names of checks that ran this task (e.g. "build", "preview")
  hasPlan: boolean;
  recent: string[][];         // labels of the last shown chip sets, newest first
};

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Does this suggestion point at something that exists in the project? */
export function sourceExists(source: string, ctx: Context) {
  const [kind, ...rest] = source.split(":");
  const ref = rest.join(":").trim();
  const n = norm(ref);
  switch (kind) {
    case "file": return ctx.files.includes(ref.replace(/^\/+/, ""));
    case "task": return ctx.openTasks.some((t) => norm(t) === n);
    case "check": return ctx.checks.some((c) => norm(c) === n);
    case "plan": return ctx.hasPlan;
    case "last": return ref.length > 0; // something the agent just did, described in ref
    default: return false;
  }
}

/** Filters and orders the agent's proposals into the chips that are shown. */
export function pickNextSteps(items: Suggestion[], ctx: Context): { chips: Suggestion[]; needMore: boolean } {
  const seen = new Set(ctx.recent.slice(0, 2).flat().map(norm));
  const done = new Set(ctx.doneTasks.map(norm));
  const out: Suggestion[] = [];
  const used = new Set<string>();
  for (const it of items) {
    const label = it.label.trim().slice(0, 60);
    const key = norm(label);
    if (!key || used.has(key) || seen.has(key)) continue;
    if (done.has(key) || (it.source.startsWith("task:") && done.has(norm(it.source.slice(5))))) continue;
    if (!sourceExists(it.source, ctx)) continue;
    used.add(key);
    const from = it.source.startsWith("last:") || it.source.startsWith("check:") || it.source.startsWith("file:") ? "last" : it.source.startsWith("task:") ? "task" : "plan";
    out.push({ ...it, label, prompt: it.prompt.trim() || label, from });
  }
  const rank = { last: 0, task: 1, plan: 2 } as const;
  out.sort((a, b) => rank[a.from!] - rank[b.from!]);
  const chips = out.slice(0, 6);
  return { chips, needMore: chips.length < 5 };
}
