import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { MAX_AGENTS, nextSlot, totalsFor, jobUsage, type AgentEngine } from "./agent-roster";

const engine = z.enum(["openrouter", "openai", "claude"]);
const modelId = z.string().min(1).max(200).regex(/^[\w.:/@+-]+$/);

export const listAgents = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ data: agents }, { data: queue }, { data: limits }] = await Promise.all([
      context.supabase.from("build_agents").select("*").eq("user_id", context.userId).order("engine").order("slot"),
      context.supabase.from("agent_queue").select("id,project_id,engine,prompt,created_at,status").eq("user_id", context.userId).eq("status", "waiting").order("created_at"),
      context.supabase.from("agent_limits").select("engine,max_working").eq("user_id", context.userId),
    ]);
    const agentIds = (agents ?? []).map((a) => a.id);
    const { data: usage } = agentIds.length
      ? await context.supabase.from("chat_jobs").select("agent_id,tokens_in,tokens_out,cost_usd,status,request_key").eq("user_id", context.userId).in("agent_id", agentIds).limit(5000)
      : { data: [] as Array<{ agent_id: string | null; tokens_in: number; tokens_out: number; cost_usd: number; status: string; request_key: string }> };
    const keys = (agents ?? []).map((a) => a.current_request_key).filter((k): k is string => Boolean(k));
    const projectIds = [...new Set([...(agents ?? []).map((a) => a.current_project_id), ...(queue ?? []).map((q) => q.project_id)].filter((p): p is string => Boolean(p)))];
    const [{ data: jobs }, { data: projects }] = await Promise.all([
      keys.length ? context.supabase.from("chat_jobs").select("id,request_key,prompt,progress,status,created_at,steps_done,files_changed").eq("user_id", context.userId).in("request_key", keys) : Promise.resolve({ data: [] as any[] }),
      projectIds.length ? context.supabase.from("projects").select("id,name").in("id", projectIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    const name = new Map((projects ?? []).map((p: any) => [p.id, p.name as string]));
    return {
      agents: (agents ?? []).map((a) => {
        const job = (jobs ?? []).find((j: any) => j.request_key === a.current_request_key);
        return { id: a.id, engine: a.engine as AgentEngine, model: a.model, slot: a.slot, state: a.state, paused_reason: a.paused_reason, last_used_at: a.last_used_at,
          project: a.current_project_id ? { id: a.current_project_id, name: name.get(a.current_project_id) ?? "Project" } : null,
          totals: totalsFor(usage ?? [], a.id),
          job: job ? { id: job.id, prompt: String(job.prompt ?? "").slice(0, 160), progress: job.progress, status: job.status, started: job.created_at, steps: job.steps_done, files: job.files_changed, ...jobUsage(usage ?? [], job.request_key) } : null };
      }),
      limits: Object.fromEntries((limits ?? []).map((l) => [l.engine, l.max_working])) as Partial<Record<AgentEngine, number>>,
      queue: (queue ?? []).map((q) => ({ id: q.id, engine: q.engine as AgentEngine, prompt: q.prompt.slice(0, 160), created_at: q.created_at, project: { id: q.project_id, name: name.get(q.project_id) ?? "Project" } })),
    };
  });

export const addAgent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ engine, model: modelId, providerId: z.string().max(80).optional(), mainModel: modelId.optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows } = await context.supabase.from("build_agents").select("engine,slot,model").eq("user_id", context.userId);
    const all = (rows ?? []).map((r) => ({ engine: r.engine as AgentEngine, slot: r.slot }));
    const inserts: Array<{ engine: string; model: string; provider_id: string | null; slot: number; user_id: string }> = [];
    // The first extra agent also records your current build model as the 1st agent.
    if (!all.some((a) => a.engine === data.engine) && data.mainModel && data.mainModel !== data.model) {
      inserts.push({ engine: data.engine, model: data.mainModel, provider_id: data.providerId ?? null, slot: 1, user_id: context.userId });
      all.push({ engine: data.engine, slot: 1 });
    }
    const slot = nextSlot(all, data.engine);
    if (slot == null) throw new Error(`You can have at most ${MAX_AGENTS} agents.`);
    inserts.push({ engine: data.engine, model: data.model, provider_id: data.providerId ?? null, slot, user_id: context.userId });
    const { error } = await context.supabase.from("build_agents").insert(inserts);
    if (error) throw new Error("Could not add that agent");
    return { slot };
  });

export const moveAgent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), direction: z.enum(["up", "down", "remove"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: me } = await context.supabase.from("build_agents").select("id,engine,state").eq("id", data.id).maybeSingle();
    if (!me) throw new Error("Agent not found");
    const { data: rows } = await context.supabase.from("build_agents").select("id,slot").eq("engine", me.engine).order("slot");
    let ordered = [...(rows ?? [])];
    const i = ordered.findIndex((r) => r.id === data.id);
    if (data.direction === "remove") {
      if (me.state === "working") throw new Error("This agent is working. Stop its task first.");
      await context.supabase.from("build_agents").delete().eq("id", data.id);
      ordered = ordered.filter((r) => r.id !== data.id);
    } else {
      const j = data.direction === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= ordered.length) return { ok: true };
      const a = ordered[i]!; ordered[i] = ordered[j]!; ordered[j] = a;
    }
    // Two passes so the unique slot index never collides mid-way.
    for (const [n, r] of ordered.entries()) await context.supabase.from("build_agents").update({ slot: 1000 + n }).eq("id", r.id);
    for (const [n, r] of ordered.entries()) await context.supabase.from("build_agents").update({ slot: n + 1 }).eq("id", r.id);
    return { ok: true };
  });

export const resumeAgent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await context.supabase.from("build_agents").update({ state: "ready", paused_reason: null }).eq("id", data.id).eq("state", "paused");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.rpc("dispatch_agent_queue", { _user: context.userId });
    return { ok: true };
  });

export const cancelQueued = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await context.supabase.from("agent_queue").update({ status: "cancelled" }).eq("id", data.id).eq("status", "waiting");
    return { ok: true };
  });

/** Stops only this agent's task; the agent frees itself when the task ends. */
export const stopAgentTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("chat_jobs").update({ status: "failed", outcome: "stopped", progress: "Stopped by you", error: "Stopped by you", completed_at: new Date().toISOString() })
      .eq("id", data.jobId).eq("user_id", context.userId).in("status", ["queued", "running"]);
    if (error) throw new Error("Could not stop that task");
    return { ok: true };
  });

/** Sends work to the next free agent of an engine while another task runs; waits in line when all are busy. */
export const queueAgentTask = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ projectId: z.string().uuid(), engine, prompt: z.string().min(1).max(20000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: project } = await context.supabase.from("projects").select("id").eq("id", data.projectId).eq("user_id", context.userId).maybeSingle();
    if (!project) throw new Error("Project not available");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const requestKey = crypto.randomUUID();
    const { error } = await supabaseAdmin.from("agent_queue").insert({ user_id: context.userId, project_id: data.projectId, engine: data.engine, request_key: requestKey, prompt: data.prompt });
    if (error) throw new Error("Could not send the task");
    await supabaseAdmin.from("chat_messages").insert({ project_id: data.projectId, user_id: context.userId, role: "user", content: data.prompt });
    const { data: started } = await supabaseAdmin.rpc("dispatch_agent_queue", { _user: context.userId });
    const { data: row } = await supabaseAdmin.from("agent_queue").select("status").eq("request_key", requestKey).maybeSingle();
    return { started: row?.status === "dispatched", dispatched: started ?? 0 };
  });

export const setAgentLimit = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ engine, max: z.number().int().min(1).max(MAX_AGENTS).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.max == null) {
      await context.supabase.from("agent_limits").delete().eq("user_id", context.userId).eq("engine", data.engine);
    } else {
      const { error } = await context.supabase.from("agent_limits").upsert({ user_id: context.userId, engine: data.engine, max_working: data.max, updated_at: new Date().toISOString() });
      if (error) throw new Error("Could not save the limit");
    }
    // A raised or removed limit may free room for waiting work.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.rpc("dispatch_agent_queue", { _user: context.userId });
    return { ok: true };
  });
