import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isPublishRequest } from "./agent-collab";

const pid = z.object({ projectId: z.string().uuid() });
async function owns(ctx: any, projectId: string) {
  const { assertOwnsProject } = await import("./project-secrets.server");
  await assertOwnsProject(ctx.supabase, ctx.userId, projectId);
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

/** Open questions, waiting inbox messages and the task list for one project. */
export const getCollab = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string }) => pid.parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    const [{ data: q }, { data: inbox }, { data: tasks }, { data: job }, { data: lastMsg }] = await Promise.all([
      db.from("agent_questions").select("id,header,question,options,multi,status,answer,created_at").eq("project_id", data.projectId).eq("status", "open").order("created_at"),
      db.from("agent_inbox").select("id,content,mode,status,position").eq("project_id", data.projectId).eq("status", "pending").order("position"),
      db.from("project_tasks").select("id,title,status,reason,updated_at").eq("project_id", data.projectId).order("updated_at", { ascending: false }).limit(60),
      db.from("chat_jobs").select("id,stop_requested").eq("project_id", data.projectId).in("status", ["running", "queued"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("chat_messages").select("id,suggestions").eq("project_id", data.projectId).eq("role", "assistant").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    return {
      questions: (q ?? []).map((r: any) => ({ id: r.id as string, header: r.header as string, question: r.question as string, multi: !!r.multi, kind: (isPublishRequest(r.options) ? "publish" : "question") as "publish" | "question", options: ((r.options ?? []) as any[]).map((o) => ({ label: String(o.label), description: o.description ? String(o.description) : "", in_use: !!o.in_use })) })),
      inbox: (inbox ?? []).map((r: any) => ({ id: r.id as string, content: r.content as string, mode: r.mode as "now" | "queued" })),
      tasks: (tasks ?? []).map((r: any) => ({ id: r.id as string, title: r.title as string, status: r.status as string, reason: (r.reason ?? "") as string })),
      // Only the newest reply's chips are shown; older ones disappear.
      suggestions: ((lastMsg?.suggestions ?? []) as any[]).map((x) => ({ label: String(x.label), prompt: String(x.prompt ?? x.label), costs: !!x.costs })),
      runningJob: job ? { id: job.id as string, paused: !!job.stop_requested } : null,
    };
  });

/** While a task runs, a new message joins its inbox (queued by default) instead of starting a second job. */
export const sendToInbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; content: string; mode?: "now" | "queued" }) => pid.extend({ content: z.string().trim().min(1).max(20000), mode: z.enum(["now", "queued"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    const { data: job } = await db.from("chat_jobs").select("id").eq("project_id", data.projectId).eq("user_id", context.userId).in("status", ["running", "queued"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!job) return { held: false };
    const { error } = await db.from("agent_inbox").insert({ user_id: context.userId, project_id: data.projectId, job_id: job.id, content: data.content, mode: data.mode ?? "queued" });
    if (error) return { held: false };
    // A new message after Stop starts the queue again.
    await db.from("chat_jobs").update({ stop_requested: false }).eq("id", job.id);
    return { held: true };
  });

export const updateInbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; id: string; action: "now" | "remove" | "edit"; content?: string }) =>
    pid.extend({ id: z.string().uuid(), action: z.enum(["now", "remove", "edit"]), content: z.string().trim().min(1).max(20000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    const patch = data.action === "now" ? { mode: "now" } : data.action === "remove" ? { status: "removed" } : { content: data.content };
    await db.from("agent_inbox").update(patch).eq("id", data.id).eq("project_id", data.projectId).eq("user_id", context.userId).eq("status", "pending");
    return { ok: true };
  });

/** Stop pauses the queue; the running step finishes, queued messages wait. */
export const pauseInbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string }) => pid.parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    await db.from("chat_jobs").update({ stop_requested: true }).eq("project_id", data.projectId).eq("user_id", context.userId).in("status", ["running", "queued"]);
    return { ok: true };
  });

/** Marks a question answered and returns the message to send to the agent. */
export const answerQuestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; id: string; answer: string }) => pid.extend({ id: z.string().uuid(), answer: z.string().trim().min(1).max(4000) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await owns(context, data.projectId);
    const { data: q } = await db.from("agent_questions").update({ status: "answered", answer: data.answer, answered_at: new Date().toISOString() })
      .eq("id", data.id).eq("project_id", data.projectId).eq("status", "open").select("header,question").maybeSingle();
    if (!q) return { ok: false, message: null as string | null };
    const { answerMessage } = await import("./agent-collab");
    return { ok: true, message: answerMessage(q.header, q.question, data.answer) };
  });
