import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Square, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { agentEngineLabel, ordinal } from "@/lib/agent-roster";
import { cancelQueued, listAgents, setAgentLimit, stopAgentTask } from "@/lib/agent-roster.functions";

type Roster = Awaited<ReturnType<typeof listAgents>>;
const money = (n: number) => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;

/** Every agent with its live state and task, plus work waiting for a free agent. */
export function AgentsInbox() {
  const load = useServerFn(listAgents);
  const stop = useServerFn(stopAgentTask);
  const cancel = useServerFn(cancelQueued);
  const saveLimit = useServerFn(setAgentLimit);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const refresh = () => void load().then(setRoster).catch(() => {});
    refresh();
    const channel = supabase.channel(`agents-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "build_agents" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_queue" }, refresh)
      .subscribe();
    const clock = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => { void supabase.removeChannel(channel); window.clearInterval(clock); };
  }, [load]);
  // Close to live while an agent works, slow while nothing runs.
  const busy = roster?.agents.some((a) => a.state === "working") ?? false;
  useEffect(() => {
    const timer = window.setInterval(() => void load().then(setRoster).catch(() => {}), busy ? 3000 : 15000);
    return () => window.clearInterval(timer);
  }, [load, busy]);
  if (!roster) return <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading agents…</p>;
  const working = roster.agents.filter((a) => a.state === "working").length;
  const engines = [...new Set(roster.agents.map((a) => a.engine))];
  const totalTokens = roster.agents.reduce((n, a) => n + a.totals.tokens, 0);
  const totalCost = roster.agents.reduce((n, a) => n + a.totals.costUsd, 0);
  return <section className="space-y-3" aria-label="Agents">
    <p className="text-xs text-muted-foreground">{roster.agents.length} agents · {working} working · {roster.agents.filter((a) => a.state === "ready").length} ready · {roster.queue.length} waiting</p>
    {totalTokens > 0 && <p className="text-xs text-muted-foreground">All agents: {totalTokens.toLocaleString()} tokens · {money(totalCost)} reported cost</p>}
    {engines.length > 0 && <div className="flex flex-wrap gap-3 rounded-md border border-border p-2 text-xs">
      {engines.map((e) => <label key={e} className="flex items-center gap-1.5">
        <span>{agentEngineLabel(e)} at once</span>
        <select className="rounded border border-border bg-background px-1 py-0.5" value={roster.limits[e] ?? ""} aria-label={`${agentEngineLabel(e)} agents working at once`}
          onChange={(ev) => void saveLimit({ data: { engine: e, max: ev.target.value ? Number(ev.target.value) : null } }).then(() => { toast.success("Limit saved"); return load().then(setRoster); }).catch(() => toast.error("Could not save the limit"))}>
          <option value="">No limit</option>
          {Array.from({ length: roster.agents.filter((a) => a.engine === e).length }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>)}
    </div>}
    {!roster.agents.length && <p className="rounded-md border border-border p-3 text-sm text-muted-foreground">No extra agents yet. Add a 2nd, 3rd, 4th or 5th model in Admin → AI Models with <b>Add as agent</b>.</p>}
    <ul className="space-y-2">{roster.agents.map((a) => {
      const secs = a.job?.started ? Math.max(0, Math.round((Date.now() - new Date(a.job.started).getTime()) / 1000)) : 0;
      return <li key={a.id} className="space-y-1 rounded-lg border border-border p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="min-w-0 truncate text-sm font-medium">{ordinal(a.slot)} {agentEngineLabel(a.engine)} · {a.model}</p>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${a.state === "working" ? "bg-primary/15 text-primary" : a.state === "paused" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}>{a.state === "working" ? "Working" : a.state === "paused" ? "Paused" : "Ready"}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">{a.totals.tasks} tasks done · {a.totals.tokens.toLocaleString()} tokens · {a.totals.costUsd ? `${money(a.totals.costUsd)} reported` : "cost not reported"}</p>
        {a.state === "paused" && <p className="text-xs text-destructive">{a.paused_reason}</p>}
        {a.job && a.project && <div className="space-y-1 text-xs text-muted-foreground">
          <p className="break-words"><Link to="/p/$projectId" params={{ projectId: a.project.id }} className="text-foreground underline">{a.project.name}</Link> · {a.job.prompt}</p>
          <p>{a.job.progress ?? "Working"} · {Math.floor(secs / 60)}m {secs % 60}s{a.job.steps ? ` · ${a.job.steps} steps` : ""}{a.job.files ? ` · ${a.job.files} files` : ""}{a.job.tokens ? ` · ${a.job.tokens.toLocaleString()} tokens` : ""}{a.job.costUsd ? ` · ${money(a.job.costUsd)}` : ""}</p>
          {a.job.typing && <p className="whitespace-pre-wrap break-words text-sm text-foreground">{a.job.typing}</p>}
          <div className="flex gap-2">
            <Link to="/work/$projectId/$runId" params={{ projectId: a.project.id, runId: `j-${a.job.id}` }} search={{ chatId: undefined }} className="text-primary underline">Work log</Link>
            <Button size="sm" variant="outline" className="h-7" onClick={() => void stop({ data: { jobId: a.job!.id } }).then(() => toast.success("Stopped")).catch(() => toast.error("Could not stop"))}><Square className="h-3 w-3" /> Stop</Button>
          </div>
        </div>}
      </li>;
    })}</ul>
    {roster.queue.length > 0 && <div className="space-y-2">
      <p className="text-xs font-medium">Waiting for an agent</p>
      {roster.queue.map((q, i) => <div key={q.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-dashed border-border p-2 text-xs">
        <span className="font-mono text-primary">#{i + 1}</span>
        <span className="min-w-0 break-words text-muted-foreground"><span className="text-foreground">{q.project.name}</span> · {agentEngineLabel(q.engine)} · {q.prompt}</span>
        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Cancel waiting task" onClick={() => void cancel({ data: { id: q.id } })}><X className="h-3.5 w-3.5" /></Button>
      </div>)}
    </div>}
  </section>;
}
