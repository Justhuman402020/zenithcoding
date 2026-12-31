// Agent tools for question cards, the project task list and next-step chips, plus the live inbox.
import { tool } from "ai";
import { z } from "zod";
import { validateQuestion, dueNow, nextQueued, canRequestPublish, isPublishRequest, isSecretRequest, plainOptions, secretRequestOptions, publishRequestOptions, type AgentMode, type InboxRow } from "./agent-collab";
import { pickNextSteps, type Suggestion } from "./next-steps";

type Opts = { projectId: string; userId: string; jobId?: string | null; checks: string[]; holder: { suggestions: Suggestion[] | null }; mode?: AgentMode };

async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any; }

/** Shows a paste box for one key; asking again for the same key reuses the open box. */
export async function showSecretCard(o: { projectId: string; userId: string; jobId?: string | null }, key: string, reason: string, where: string | null) {
  const d = await db();
  const { data: open } = await d.from("agent_questions").select("options").eq("project_id", o.projectId).eq("status", "open");
  if ((open ?? []).some((r: any) => isSecretRequest(r.options) && r.options[0].label === key)) return true;
  const { error } = await d.from("agent_questions").insert({ user_id: o.userId, project_id: o.projectId, job_id: o.jobId ?? null, header: "Key", question: `Paste your ${key}`, options: secretRequestOptions(key, reason, where), multi: false });
  return !error;
}

export function createCollabTools(o: Opts) {
  return {
    ask_question: tool({
      description:
        "Ask the owner ONE question as a tappable card (1–4 options plus an Other box they can type in). Use whenever only the owner knows something (names, prices, design choices, anything that could cost money) or you need a quick confirmation — never guess, and never ask in plain text. Don't ask what you can find in the project. Mark in_use on the option you build with meanwhile; keep building what doesn't depend on the answer and hold what does. Returns at once; the answer arrives later as a <question_answer> message. Before asking, tell the owner in one line what you'll do meanwhile.",
      inputSchema: z.object({
        header: z.string().describe("1–3 word topic"),
        question: z.string().describe("One question ending with ?"),
        options: z.array(z.object({ label: z.string(), description: z.string().optional(), in_use: z.boolean().optional() })).optional(),
        multi_select: z.boolean().optional(),
      }),
      execute: async (q) => {
        const bad = validateQuestion(q);
        if (bad) return { ok: false, error: `Question rejected: ${bad}. Fix it and ask again.` };
        const { error } = await (await db()).from("agent_questions").insert({ user_id: o.userId, project_id: o.projectId, job_id: o.jobId ?? null, header: q.header.trim(), question: q.question.trim(), options: plainOptions(q.options), multi: !!q.multi_select });
        if (error) return { ok: false, error: "Could not show the question." };
        const using = q.options?.find((x) => x.in_use)?.label;
        return { ok: true, shown: true, note: using ? `Card shown. Keep building with "${using}" until the owner answers.` : "Card shown. Keep building what doesn't depend on the answer; hold what does." };
      },
    }),
    request_publish: tool({
      description:
        "Ask the owner to publish this project. Shows a Publish card in the chat; the site goes live ONLY when the owner taps Publish now — you cannot publish yourself, and approving a build is not approval to publish. Call it only when the owner asked you to publish (or to publish when done), after your edits are finished and check_build passed. Returns at once: say the card is waiting, never that the site is live.",
      inputSchema: z.object({ reason: z.string().min(3).max(300).describe("One plain sentence: what will go live") }),
      execute: async ({ reason }) => {
        if (!canRequestPublish(o.mode ?? "plan")) return { ok: false, error: "Publishing can only be requested from Build or Image build." };
        const d = await db();
        const { data: open } = await d.from("agent_questions").select("id,options").eq("project_id", o.projectId).eq("status", "open");
        if ((open ?? []).some((r: any) => isPublishRequest(r.options))) return { ok: true, shown: true, note: "A Publish card is already waiting for the owner. Don't ask again." };
        const { error } = await d.from("agent_questions").insert({ user_id: o.userId, project_id: o.projectId, job_id: o.jobId ?? null, header: "Publish", question: "Publish this project now?", options: publishRequestOptions(reason), multi: false });
        if (error) return { ok: false, error: "Could not show the Publish card." };
        return { ok: true, shown: true, note: "Publish card shown. Nothing is live until the owner taps Publish now. Finish your reply and tell them the card is waiting." };
      },
    }),
    update_tasks: tool({
      description: "Keep this project's open-task list current: add new requests (including ones that arrive mid-task), mark finished ones done, or mark ones waiting on the owner with the reason. Next-step chips are built from this list.",
      inputSchema: z.object({
        add: z.array(z.string()).optional(),
        done: z.array(z.string()).optional(),
        waiting: z.array(z.object({ title: z.string(), reason: z.string() })).optional(),
      }),
      execute: async ({ add, done, waiting }) => {
        const d = await db();
        const now = new Date().toISOString();
        const { data: rows } = await d.from("project_tasks").select("id,title,status").eq("project_id", o.projectId);
        const find = (t: string) => (rows ?? []).find((r: any) => r.title.trim().toLowerCase() === t.trim().toLowerCase());
        for (const t of add ?? []) if (!find(t)) await d.from("project_tasks").insert({ user_id: o.userId, project_id: o.projectId, title: t.trim().slice(0, 200) });
        for (const t of done ?? []) { const r = find(t); if (r) await d.from("project_tasks").update({ status: "done", updated_at: now }).eq("id", r.id); }
        for (const w of waiting ?? []) {
          const r = find(w.title);
          if (r) await d.from("project_tasks").update({ status: "waiting", reason: w.reason, updated_at: now }).eq("id", r.id);
          else await d.from("project_tasks").insert({ user_id: o.userId, project_id: o.projectId, title: w.title.trim().slice(0, 200), status: "waiting", reason: w.reason });
        }
        return { ok: true };
      },
    }),
    suggest_next: tool({
      description:
        "Finish every task with 5–6 next-step chips. Base them on what you JUST did (changed, couldn't test, failed, waiting on the owner), then open tasks, then the plan. Each needs a real source: \"last:<what you did>\", \"file:<path>\", \"task:<exact open task title>\", \"check:<check name>\" or \"plan:<step>\". Never repeat chips from the previous replies; reword a still-open item to say what changed. Set costs=true if it would spend money or credits.",
      inputSchema: z.object({ items: z.array(z.object({ label: z.string(), prompt: z.string(), source: z.string(), costs: z.boolean().optional() })).min(1).max(10) }),
      execute: async ({ items }) => {
        const ctx = await loadContext(o);
        const { chips, needMore } = pickNextSteps(items, ctx);
        o.holder.suggestions = chips;
        return needMore
          ? { ok: true, kept: chips.map((c) => c.label), note: `Only ${chips.length} passed (repeats, finished tasks or unknown sources were dropped). Call suggest_next once more with fresh items from the open tasks: ${ctx.openTasks.slice(0, 8).join("; ") || "none"}.` }
          : { ok: true, kept: chips.map((c) => c.label) };
      },
    }),
  };
}

async function loadContext(o: Opts) {
  const d = await db();
  const [{ data: files }, { data: tasks }, { data: recentMsgs }, { data: plan }] = await Promise.all([
    d.from("files").select("path").eq("project_id", o.projectId).limit(3000),
    d.from("project_tasks").select("title,status").eq("project_id", o.projectId),
    d.from("chat_messages").select("suggestions").eq("project_id", o.projectId).eq("role", "assistant").not("suggestions", "is", null).order("created_at", { ascending: false }).limit(2),
    d.from("files").select("path").eq("project_id", o.projectId).in("path", ["roadmap.md", "PLAN.md", "plan.md", ".lovable/plan.md"]).limit(1),
  ]);
  return {
    files: (files ?? []).map((f: any) => String(f.path)),
    openTasks: (tasks ?? []).filter((t: any) => t.status !== "done").map((t: any) => t.title),
    doneTasks: (tasks ?? []).filter((t: any) => t.status === "done").map((t: any) => t.title),
    checks: o.checks,
    hasPlan: (plan ?? []).length > 0 || (tasks ?? []).length > 0,
    recent: (recentMsgs ?? []).map((m: any) => ((m.suggestions ?? []) as any[]).map((s) => String(s.label ?? ""))),
  };
}

/** Takes the "now" messages due at this step and marks them delivered. */
export async function takeNowMessages(jobId: string): Promise<InboxRow[]> {
  const d = await db();
  const { data } = await d.from("agent_inbox").select("id,mode,position,status,content").eq("job_id", jobId).eq("status", "pending").eq("mode", "now");
  const due = dueNow((data ?? []) as InboxRow[]);
  if (due.length) await d.from("agent_inbox").update({ status: "delivered" }).in("id", due.map((r) => r.id)).eq("status", "pending");
  return due;
}

/** Takes the next queued message for this job (unless Stop was pressed) and marks it delivered. */
export async function takeNextQueued(jobId: string): Promise<InboxRow | null> {
  const d = await db();
  const [{ data: job }, { data }] = await Promise.all([
    d.from("chat_jobs").select("stop_requested").eq("id", jobId).maybeSingle(),
    d.from("agent_inbox").select("id,mode,position,status,content").eq("job_id", jobId).eq("status", "pending"),
  ]);
  const next = nextQueued((data ?? []) as InboxRow[], !!job?.stop_requested);
  if (!next) return null;
  const { data: claimed } = await d.from("agent_inbox").update({ status: "delivered" }).eq("id", next.id).eq("status", "pending").select("id");
  return claimed?.length ? next : null;
}
