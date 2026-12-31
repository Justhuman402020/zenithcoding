// Server side of website recloning. Each task owns one E2B sandbox whose kernel
// keeps the signed-in browser; its address lives in a service-role-only table.
// Login values pass straight through to the sandbox and are never stored.
import type { E2BSandbox } from "./integration-keys.server";
import { recloneKernelCode, readRecloneResult, type RecloneOp } from "./reclone-runner";
import { RECLONE_SESSION_MINUTES, redactText, type RecloneStatus, type RecloneStep } from "./reclone-policy";

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export type RecloneTaskRow = {
  id: string; user_id: string; project_id: string; site_url: string; login_host: string | null; status: string;
  login_fields: unknown; hint: string | null; steps: unknown; manifest: unknown; brief: string | null; error: string | null;
};

export async function loadTask(userId: string, taskId: string): Promise<RecloneTaskRow> {
  const db = await admin();
  const { data, error } = await db.from("reclone_tasks").select("*").eq("id", taskId).eq("user_id", userId).maybeSingle();
  if (error || !data) throw new Error("Reclone task not found");
  return data as RecloneTaskRow;
}

/** Saves new state and appends log lines (redacted, capped at 200 entries). */
export async function updateTask(task: RecloneTaskRow, patch: Partial<Omit<RecloneTaskRow, "id" | "user_id" | "project_id" | "steps">>, lines: Array<Omit<RecloneStep, "at">> = []) {
  const steps = [...((task.steps as RecloneStep[]) ?? []), ...lines.map((l) => ({ ...l, text: redactText(l.text).slice(0, 300), at: new Date().toISOString() }))].slice(-200);
  const db = await admin();
  const next = { ...patch, steps, updated_at: new Date().toISOString() };
  const { error } = await db.from("reclone_tasks").update(next as never).eq("id", task.id);
  if (error) throw new Error("Could not save reclone progress");
  Object.assign(task, next);
  return task;
}

async function sandboxFor(taskId: string, create: boolean): Promise<E2BSandbox | null> {
  const db = await admin();
  const keys = await import("./integration-keys.server");
  const key = await keys.getIntegrationKey("e2b", "apiKey");
  if (!key) throw new Error("The remote browser needs the E2B key saved in Admin → Integrations.");
  const { data } = await db.from("reclone_sessions").select("*").eq("task_id", taskId).maybeSingle();
  const seconds = RECLONE_SESSION_MINUTES * 60;
  if (data && new Date(data.expires_at).getTime() > Date.now()) {
    const sb: E2BSandbox = { id: data.sandbox_id, host: data.sandbox_host, key, ...(data.sandbox_token ? { token: data.sandbox_token } : {}) };
    if (await keys.e2bExtend(sb, seconds)) {
      await db.from("reclone_sessions").update({ expires_at: new Date(Date.now() + seconds * 1000).toISOString() }).eq("task_id", taskId);
      return sb;
    }
  }
  if (data) await db.from("reclone_sessions").delete().eq("task_id", taskId);
  if (!create) return null;
  const made = await keys.e2bCreateSandbox(seconds);
  if (!made.ok) throw new Error(made.error);
  await db.from("reclone_sessions").upsert({ task_id: taskId, sandbox_id: made.sandbox.id, sandbox_host: made.sandbox.host, sandbox_token: made.sandbox.token ?? null, expires_at: new Date(Date.now() + seconds * 1000).toISOString() });
  return made.sandbox;
}

/** Runs one operation in the task's browser. `expired` means the signed-in session is gone. */
export async function runOp<T = Record<string, unknown>>(taskId: string, op: RecloneOp, cfg: Record<string, unknown>, opts: { create?: boolean; timeoutSec?: number } = {}) {
  const sb = await sandboxFor(taskId, opts.create ?? false);
  if (!sb) return { ok: false as const, expired: true as const, error: "The browser session expired. Sign in again." };
  const { e2bExecute } = await import("./integration-keys.server");
  const r = await e2bExecute(sb, recloneKernelCode(op, cfg), { timeoutSec: opts.timeoutSec ?? 120, maxOut: 4_000_000 });
  if (!r.ok) return { ok: false as const, expired: r.gone, error: r.gone ? "The browser session expired. Sign in again." : "The remote browser did not answer." };
  const result = readRecloneResult<T>(r.stdout);
  if (!result) return { ok: false as const, expired: false, error: "The remote browser gave no result." };
  return result;
}

/** Ends the browser, clearing cookies and any login state. */
export async function closeSession(taskId: string) {
  const db = await admin();
  const keys = await import("./integration-keys.server");
  const { data } = await db.from("reclone_sessions").select("*").eq("task_id", taskId).maybeSingle();
  if (!data) return;
  await db.from("reclone_sessions").delete().eq("task_id", taskId);
  const key = await keys.getIntegrationKey("e2b", "apiKey");
  if (key) await keys.e2bKill({ id: data.sandbox_id, host: data.sandbox_host, key });
}

