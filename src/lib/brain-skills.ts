// Brain notes titled "Skill /name: ..." become slash commands the user can type.
type Note = { purpose: string; body: string };
const BUILTIN_NOTES: Note[] = [
  { purpose: "Skill /spec: Specification", body: "Write a clear specification covering requirements, constraints and acceptance criteria. Do not edit files or publish. Wait for approval." },
  { purpose: "Skill /plan: Plan", body: "Read relevant project files and propose a concise implementation plan. Do not edit files or publish. Wait for approval." },
  { purpose: "Skill /build: Build", body: "Implement the requested approved changes, preserving existing functionality. Existing build approval and spending protections still apply. Never publish automatically." },
  { purpose: "Skill /test: Test", body: "Inspect and test the requested behavior. Explain any costs before paid tests and wait for approval. Do not change files unless separately approved. Report actual results." },
  { purpose: "Skill /review: Review", body: "Review the requested code or behavior and report concrete findings. Do not edit files or publish." },
  { purpose: "Skill /simplify: Simplify", body: "Propose a focused simplification preserving behavior. Wait for approval before editing files. Never publish automatically." },
];
export function slashCommand(text: string) { return /^\s*\/([a-z][\w-]*)(?=\s|$)/i.exec(text)?.[1]?.toLowerCase() ?? null; }
export function commandMode(text: string, fallback: "plan" | "build" | "image") {
  const command = slashCommand(text);
  if (command === "build") return "build";
  return command && ["spec", "plan", "review", "simplify", "test"].includes(command) ? "plan" : fallback;
}

export function findSkill(text: string, notes: Note[]): Note | null {
  const cmd = slashCommand(text);
  if (!cmd) return null;
  return [...notes, ...BUILTIN_NOTES].find((n) => new RegExp(`skill\\s*/${cmd}\\b`, "i").test(n.purpose) && n.body.trim()) ?? null;
}

export function activeSkillSection(text: string, notes: Note[]): string {
  const skill = findSkill(text, notes);
  if (!skill) return "";
  return `\n\n## ACTIVE SKILL — overrides the action-first rules above\nThe user typed ${/^\s*(\/\S+)/.exec(text)?.[1]}. Follow this skill exactly, step by step, before doing anything else. If it says to write a spec, plan, review or confirm first, do that and do NOT edit files until the user approves.\n### ${skill.purpose}\n${skill.body.trim()}`;
}

export type SkillItem = { command: string; title: string; summary: string };

/** Every Brain note titled "Skill /name: ..." as a pickable slash command (new ones appear automatically). */
export function listSkills(notes: Note[]): SkillItem[] {
  const out: SkillItem[] = [];
  const seen = new Set<string>();
  for (const n of [...notes, ...BUILTIN_NOTES]) {
    const m = /skill\s*\/([a-z][\w-]*)\s*:?\s*(.*)/i.exec(n.purpose);
    if (!m || !n.body.trim()) continue;
    const command = m[1]?.toLowerCase();
    if (!command) continue;
    if (seen.has(command)) continue;
    seen.add(command);
    out.push({ command, title: m[2]?.trim() || command, summary: n.body.trim().split("\n").find((l) => l.trim())?.slice(0, 120) ?? "" });
  }
  return out;
}
