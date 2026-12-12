import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ordinal, type AgentEngine } from "@/lib/agent-roster";
import { addAgent, listAgents, moveAgent, resumeAgent } from "@/lib/agent-roster.functions";

type Roster = Awaited<ReturnType<typeof listAgents>>;
const Ctx = createContext<{ roster: Roster | null; reload: () => Promise<void> } | null>(null);

/** Shares one agent list between every provider section on the AI Models page. */
export function AgentRosterProvider({ children }: { children: ReactNode }) {
  const load = useServerFn(listAgents);
  const [roster, setRoster] = useState<Roster | null>(null);
  const reload = useCallback(async () => { try { setRoster(await load()); } catch { /* shown as empty */ } }, [load]);
  useEffect(() => { void reload(); }, [reload]);
  return <Ctx.Provider value={{ roster, reload }}>{children}</Ctx.Provider>;
}

const NAMES: Record<AgentEngine, string> = { openrouter: "OpenRouter", openai: "ChatGPT", claude: "Claude" };

/** "Add as agent" beside a model row; the first extra agent also saves your current build model as the 1st. */
export function AddAgentButton({ engine, model, providerId, mainModel }: { engine: AgentEngine; model: string; providerId?: string | undefined; mainModel?: string | null | undefined }) {
  const ctx = useContext(Ctx);
  const add = useServerFn(addAgent);
  const [busy, setBusy] = useState(false);
  const mine = ctx?.roster?.agents.filter((a) => a.engine === engine) ?? [];
  const already = mine.find((a) => a.model === model);
  if (!ctx) return null;
  if (already) return <span className="self-center text-xs text-primary">{ordinal(already.slot)} agent</span>;
  return <Button type="button" size="sm" variant="outline" disabled={busy} title={`Add ${model} as the next ${NAMES[engine]} agent`} onClick={async () => {
    setBusy(true);
    try { const r = await add({ data: { engine, model, ...(providerId ? { providerId } : {}), ...(mainModel ? { mainModel } : {}) } }); toast.success(`Added as your ${ordinal(r.slot)} ${NAMES[engine]} agent`); await ctx.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not add agent"); }
    finally { setBusy(false); }
  }}><Plus className="h-3.5 w-3.5" /> Add as agent</Button>;
}

/** Ordered 1st, 2nd, 3rd… agents for one provider, with reorder, remove and resume. */
export function AgentRoster({ engine }: { engine: AgentEngine }) {
  const ctx = useContext(Ctx);
  const move = useServerFn(moveAgent);
  const resume = useServerFn(resumeAgent);
  const mine = ctx?.roster?.agents.filter((a) => a.engine === engine) ?? [];
  if (!ctx) return null;
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); await ctx.reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "That failed"); } };
  return <div className="space-y-1.5 rounded-md border border-border p-2">
    <p className="text-xs font-medium">{NAMES[engine]} agents {mine.length ? `· ${mine.length}` : ""}</p>
    {!mine.length && <p className="text-xs text-muted-foreground">Only your build model works now. Tap <b>Add as agent</b> on a model below to add a 2nd, 3rd, 4th or 5th agent, so new work starts on a free one while others are busy.</p>}
    {mine.map((a, i) => <div key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs">
      <span className="font-mono text-primary">{ordinal(a.slot)}</span>
      <span className="min-w-0"><span className="block truncate">{a.model}</span><span className={a.state === "paused" ? "text-destructive" : "text-muted-foreground"}>{a.state === "working" ? "Working" : a.state === "paused" ? `Paused: ${a.paused_reason ?? "provider limit"}` : "Ready"}</span></span>
      <span className="flex shrink-0 gap-0.5">
        {a.state === "paused" && <Button size="sm" variant="ghost" onClick={() => void run(() => resume({ data: { id: a.id } }))}>Resume</Button>}
        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Move ${a.model} up`} disabled={i === 0} onClick={() => void run(() => move({ data: { id: a.id, direction: "up" } }))}><ArrowUp className="h-3.5 w-3.5" /></Button>
        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Move ${a.model} down`} disabled={i === mine.length - 1} onClick={() => void run(() => move({ data: { id: a.id, direction: "down" } }))}><ArrowDown className="h-3.5 w-3.5" /></Button>
        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${a.model}`} onClick={() => void run(() => move({ data: { id: a.id, direction: "remove" } }))}><Trash2 className="h-3.5 w-3.5" /></Button>
      </span>
    </div>)}
  </div>;
}
