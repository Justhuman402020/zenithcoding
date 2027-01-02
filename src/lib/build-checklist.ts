// Big briefs are built in many small runs. The checklist file, not the agent's words,
// decides whether the work is finished. Pure rules, no network calls.

export const CHECKLIST_PATH = "BUILD_CHECKLIST.md";
export const MAX_PARTS = 80;
export const MAX_IDLE_PARTS = 3;
/** File-changing completion nudges remain; feature proof is a later owner-requested phase. */
export const PART_NUDGES = 8;

export type ChecklistRow = { id: string; title: string; status: string; note: string; closed: boolean };
export type PartState = { part: number; closed: number; total: number; idle: number; spent: number; budget: number };

const ROW = /^\s*[-*]\s*\[(NOT STARTED|IN PROGRESS|IMPLEMENTED|TESTED|VERIFIED|BLOCKED)\]\s*(\d+(?:\.\d+)*)\s+(.+?)\s*$/i;

/** The agent's own note admits the code is not connected, so the item stays open. */
const UNWIRED = /\b(not (used|wired|connected|called|built|implemented)|unused|placeholder|stub(bed)?|todo|coming soon)\b/i;

/** Implemented code with named wiring, verified evidence, or an explained blocker closes the build phase. */
export function readChecklist(text: string): ChecklistRow[] {
  const rows: ChecklistRow[] = [];
  for (const line of text.split("\n")) {
    const m = ROW.exec(line);
    if (!m) continue;
    const [title, ...rest] = m[3]!.split(/\s\|\s/);
    const note = rest.join(" | ").trim();
    const status = m[1]!.toUpperCase();
    const proof = /^(implementation|evidence|blocker)\s*:\s*(.+)$/i.exec(note);
    const wanted = status === "IMPLEMENTED" ? "implementation" : status === "VERIFIED" ? "evidence" : status === "BLOCKED" ? "blocker" : null;
    const unwired = status === "IMPLEMENTED" && UNWIRED.test(note);
    const closed = !!wanted && !unwired && proof?.[1]?.toLowerCase() === wanted && proof[2]!.trim().length >= 15;
    rows.push({ id: m[2]!, title: title!.trim(), status, note, closed });
  }
  return rows;
}

const MARK = /\[part (\d+) · closed (\d+)\/(\d+) · idle (\d+) · spent \$([\d.]+) of \$([\d.]+)\]/;

export function partState(text: string): PartState | null {
  const m = MARK.exec(text);
  return m ? { part: +m[1]!, closed: +m[2]!, total: +m[3]!, idle: +m[4]!, spent: +m[5]!, budget: +m[6]! } : null;
}

/** The checklist run this request belongs to, or null for an ordinary build. */
export function checklistRun(userTexts: string[], ownerTappedContinue: boolean): PartState | null {
  const last = userTexts[userTexts.length - 1] ?? "";
  const own = partState(last);
  if (own) return own;
  if (!/^\s*continue exactly where you stopped/i.test(last)) return null;
  const earlier = [...userTexts].reverse().map(partState).find(Boolean) ?? null;
  // The owner's tap allows one more budget; an automatic restart never does.
  return earlier && ownerTappedContinue ? { ...earlier, spent: 0, idle: 0 } : earlier;
}

/** Items per part: large enough that little time goes to starting up and re-reading files. */
export const PART_ITEMS = 24;

/** New work first, in checklist order, so one stuck item never holds up the rest; unfinished leftovers come back at the end. */
export function assignedRows(rows: ChecklistRow[], max = PART_ITEMS): ChecklistRow[] {
  const open = rows.filter((r) => !r.closed);
  const fresh = open.filter((r) => r.status === "NOT STARTED");
  return (fresh.length ? fresh : open).slice(0, max);
}

/** Files the agent really built; ticking or annotating the checklist alone is not progress. */
export const builtFiles = (paths: Iterable<string>) => [...paths].filter((p) => p !== CHECKLIST_PATH).length;

export function partPrompt(s: PartState, notes = "", rows: ChecklistRow[] = []): string {
  const mine = assignedRows(rows);
  return `Continue the build in ${CHECKLIST_PATH}. [part ${s.part} · closed ${s.closed}/${s.total} · idle ${s.idle} · spent $${s.spent.toFixed(2)} of $${s.budget.toFixed(2)}]

Read ${CHECKLIST_PATH} first (its rules are at the top), then the files you need. ${mine.length ? `Your items for this part:\n${mine.map((r) => `- ${r.id} ${r.title}`).join("\n")}\nBuild all of them for real in the existing app, group by group. Read and edit several files in one step where you can. Leave other items alone.` : "Take the first group that still has open items and build it for real in the existing app."}
If one item waits on something, note it and carry on with the others. Never stop because one item is stuck.
OWNER UPDATE: Build everything first. This overrides old proof instructions and previous-part notes. Do not run live browser checks, test-account tests, AI test calls or PC tests until the owner asks for proof later. Keep automatic typecheck and fix compile errors. For each item: implement and wire real code, deploy the changed functions when needed, then record IMPLEMENTED with "| implementation: file paths and what is wired". A disconnected helper, placeholder or checklist-only edit is not implementation. A note that says "not used", "not wired" or "placeholder" stays open and comes back. Never claim untested features work or mark them VERIFIED. BLOCKED needs "| blocker: what is missing and who must supply it", only for something you truly cannot supply. Build all related items and move on without demanding feature evidence.
Save progress in ${CHECKLIST_PATH} as you go. Give short live progress messages while working. End with one short summary: what was built (unverified), what is blocked, what is next. Do not say the whole project is done; the checklist decides that, and the next part starts by itself.${notes.trim() ? `\n\nNotes from the last part (trust them, do not read everything again):\n${notes.trim()}` : ""}`;
}

export type NextPart = { go: true; state: PartState } | { go: false; reason: "done" | "stopped" | "key" | "stuck" | "budget" | "limit" };

export function nextPart(i: { state: PartState; rows: ChecklistRow[]; filesChanged: number; partCost: number; stopped: boolean; error: string | null }): NextPart {
  const closed = i.rows.filter((r) => r.closed).length;
  if (i.stopped) return { go: false, reason: "stopped" };
  if (i.rows.length && closed === i.rows.length) return { go: false, reason: "done" };
  if (i.error && /\b(401|402|403)\b|key limit|credits|insufficient|unauthori[sz]ed|invalid api key|user not found/i.test(i.error)) return { go: false, reason: "key" };
  // A list that became shorter or unreadable is never progress.
  const moved = i.rows.length >= i.state.total && (closed > i.state.closed || i.filesChanged > 0) && !i.error;
  const idle = moved ? 0 : i.state.idle + 1;
  const spent = i.state.spent + i.partCost;
  if (idle >= MAX_IDLE_PARTS) return { go: false, reason: "stuck" };
  if (spent >= i.state.budget) return { go: false, reason: "budget" };
  if (i.state.part >= MAX_PARTS) return { go: false, reason: "limit" };
  return { go: true, state: { part: i.state.part + 1, closed, total: Math.max(i.rows.length, i.state.total), idle, spent, budget: i.state.budget } };
}

/** The real count, added under every reply so the agent's own "done" can't mislead. */
export function progressNote(state: PartState, rows: ChecklistRow[], next: NextPart): string {
  const proven = rows.filter((r) => r.closed && r.status === "VERIFIED").length;
  const blocked = rows.filter((r) => r.closed && r.status === "BLOCKED").length;
  const implemented = rows.filter((r) => r.closed && r.status === "IMPLEMENTED").length;
  const open = Math.max(rows.length, state.total) - proven - blocked - implemented;
  const count = `**Real progress:** ${implemented} built (unverified) · ${proven} proven · ${blocked} blocked · ${open} still open.`;
  if (next.go) return `${count} Part ${next.state.part} is starting by itself.`;
  const why = {
    done: "Build phase saved. Feature proof is deferred until you ask; blocked items remain listed. This is not a verified completion claim.",
    stopped: "Stopped by you. Tap Continue to carry on.",
    key: "Paused: the AI key was refused or is out of credit. Fix the key, then tap Continue.",
    stuck: `Paused: ${MAX_IDLE_PARTS} parts in a row made no progress. Tap Continue to try again.`,
    budget: `Paused: this build reached its $${state.budget.toFixed(2)} spending limit. Tap Continue to allow the same amount again.`,
    limit: `Paused after ${MAX_PARTS} parts. Tap Continue to carry on.`,
  }[next.reason];
  return `${count} ${why}`;
}
