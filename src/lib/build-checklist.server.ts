// Starts the next part of a checklist build on the server, so it never depends on an open page.
import { CHECKLIST_PATH, nextPart, partPrompt, progressNote, readChecklist, type NextPart, type PartState } from "./build-checklist";

/** What this run cost at the model's public price. An unknown price counts high, so the limit still protects the owner. */
async function partCost(db: any, jobId: string, model: string): Promise<number> {
  const { data: job } = await db.from("chat_jobs").select("tokens_in,tokens_out,cost_usd").eq("id", jobId).maybeSingle();
  if (Number(job?.cost_usd) > 0) return Number(job.cost_usd);
  let price = { prompt: 3e-6, completion: 15e-6 };
  try {
    const list = await (await fetch("https://openrouter.ai/api/v1/models")).json() as { data?: { id: string; pricing?: any }[] };
    const p = list.data?.find((m) => m.id === model)?.pricing;
    if (p) price = { prompt: Number(p.prompt), completion: Number(p.completion) };
  } catch { /* the high estimate stays */ }
  return Number(job?.tokens_in ?? 0) * price.prompt + Number(job?.tokens_out ?? 0) * price.completion;
}

export async function planNextPart(i: { projectId: string; jobId: string; model: string; state: PartState; filesChanged: number; stopped: boolean; error: string | null }): Promise<{ next: NextPart; note: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const { data } = await db.from("files").select("content").eq("project_id", i.projectId).eq("path", CHECKLIST_PATH).maybeSingle();
  const rows = readChecklist(String(data?.content ?? ""));
  const { data: job } = await db.from("chat_jobs").select("stop_requested").eq("id", i.jobId).maybeSingle();
  const next = nextPart({ ...i, stopped: i.stopped || !!job?.stop_requested, rows, partCost: await partCost(db, i.jobId, i.model) });
  return { next, note: progressNote(i.state, rows, next) };
}

/** Items proven so far, to see whether this part proved any. */
export async function closedCount(projectId: string): Promise<number> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("files").select("content").eq("project_id", projectId).eq("path", CHECKLIST_PATH).maybeSingle();
  return readChecklist(String(data?.content ?? "")).filter((r) => r.closed).length;
}

/** A fresh run with only the part's instructions: cheaper than dragging the whole chat along. */
export async function startPart(i: { projectId: string; userId: string; state: PartState; headers: Record<string, string>; notes?: string }): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const { data: busy } = await db.from("chat_jobs").select("id").eq("project_id", i.projectId).in("status", ["queued", "running"]).limit(1);
  if (busy?.length) throw new Error("Another build is already running");
  const { data: file } = await db.from("files").select("content").eq("project_id", i.projectId).eq("path", CHECKLIST_PATH).maybeSingle();
  const prompt = partPrompt(i.state, i.notes, readChecklist(String(file?.content ?? "")));
  const { data: job, error } = await db.from("chat_jobs").insert({
    project_id: i.projectId, user_id: i.userId, request_key: crypto.randomUUID(), status: "queued", prompt, visual_required: false,
    resume_payload: { messages: [{ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: prompt }] }], headers: i.headers },
  }).select("id").single();
  if (error || !job) throw new Error("Could not save the next part");
  await db.from("chat_messages").insert({ project_id: i.projectId, user_id: i.userId, role: "user", content: prompt });
  const { error: failed } = await db.rpc("dispatch_saved_build", { _job: job.id });
  if (failed) {
    await db.from("chat_jobs").update({ status: "failed", outcome: "failed", error: "Could not start the next part. Tap Continue.", completed_at: new Date().toISOString() }).eq("id", job.id);
    throw new Error("Could not start the next part");
  }
  return job.id;
}
