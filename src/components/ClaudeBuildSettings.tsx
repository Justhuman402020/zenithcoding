import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { activateClaudeKey, getClaudeModels, selectClaudeModel, testClaudeKey } from "@/lib/workspace.functions";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { BuildEffortPicker } from "./BuildEffortPicker";
import { BuildEngineHiTest } from "./BuildEngineHiTest";
import { AddAgentButton, AgentRoster } from "./AgentRoster";
import { SavedBuildKeyEye } from "./SavedBuildKeyEye";

/** Claude build key: test (free model list), activate, then pick the build model. */
export function ClaudeBuildSettings() {
  const test = useServerFn(testClaudeKey);
  const activate = useServerFn(activateClaudeKey);
  const load = useServerFn(getClaudeModels);
  const select = useServerFn(selectClaudeModel);
  const [pasted, setPasted] = useState("");
  const [tested, setTested] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [state, setState] = useState<Awaited<ReturnType<typeof getClaudeModels>> | null>(null);
  useEffect(() => { void load().then(setState).catch(() => {}); }, [load]);
  const shown = useMemo(() => (state?.models ?? []).filter((m) => `${m.name} ${m.id}`.toLowerCase().includes(search.toLowerCase())), [state, search]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e: any) { toast.error(e?.message ?? "Failed"); } finally { setBusy(false); } };
  return <section className="space-y-3 border-b pb-5">
    <span className="text-sm">Claude build key {state?.active ? <b className="text-primary">· active ({state.models.length} models)</b> : "· not active"}</span>
    <div className="flex flex-wrap gap-2">
      <Input type="password" autoComplete="off" aria-label="Claude API key" placeholder="sk-ant-..." value={pasted} onChange={(e) => { setPasted(e.target.value); setTested(null); }} className="max-w-sm" />
      <Button variant="outline" disabled={busy || pasted.length < 10} onClick={() => run(async () => { const r = await test({ data: { apiKey: pasted } }); setTested(r.ok ? pasted : null); r.ok ? toast.success(`Claude key works · ${r.count} models`) : toast.error(r.error ?? "Key failed"); })}>Test</Button>
      <Button disabled={busy || !pasted || tested !== pasted} onClick={() => run(async () => { await activate({ data: { apiKey: pasted } }); setPasted(""); setTested(null); setState(await load()); toast.success("Claude key activated — choose a model below"); })}>Activate</Button>
      <Button variant="ghost" size="sm" disabled={busy || !state?.active} onClick={() => run(async () => setState(await load()))}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    {state?.active ? <SavedBuildKeyEye provider="claude" label="Claude" /> : null}
    {state?.error && <p className="text-xs text-destructive">{state.error}</p>}
    {state?.active && <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Build model: <b className="text-foreground">{state.models.find((m) => m.id === state.selected)?.name ?? state.selected ?? "none chosen"}</b>. Turn on the Claude button on the build screen to use it.</p>
      <BuildEffortPicker engine="claude" model={state.selected ?? ""} />
      <AgentRoster engine="claude" />
      <Input aria-label="Search Claude models" placeholder="Search Claude models" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
      <ul className="max-h-72 space-y-1 overflow-y-auto">{shown.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
        <div className="min-w-0 flex-1 basis-40"><p className="truncate text-sm font-medium">{m.name}</p><p className="truncate text-xs text-muted-foreground">{m.id}</p></div>
        <div className="flex flex-wrap items-start gap-2">
        <BuildEngineHiTest engine="claude" model={m.id} />
        <AddAgentButton engine="claude" model={m.id} mainModel={state.selected} />
        <Button size="sm" variant={state.selected === m.id ? "default" : "outline"} disabled={busy || state.selected === m.id} onClick={() => run(async () => { await select({ data: { model: m.id } }); setState({ ...state, selected: m.id }); toast.success(`${m.name} selected for Claude builds`); })}>{state.selected === m.id ? "Selected" : "Select for build"}</Button>
        </div>
      </li>)}</ul>
    </div>}
  </section>;
}
