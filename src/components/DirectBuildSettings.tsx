import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { activateDirectBuildKey, getDirectBuildModels, selectDirectBuildModel, testDirectBuildKey } from "@/lib/workspace.functions";
import { DIRECT_BUILD_CONFIG, type DirectBuildProvider } from "@/lib/direct-build";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { BuildEffortPicker } from "./BuildEffortPicker";
import { BuildEngineHiTest } from "./BuildEngineHiTest";
import { AddAgentButton, AgentRoster } from "./AgentRoster";
import { SavedBuildKeyEye } from "./SavedBuildKeyEye";

/** Shared setup for Grok, Perplexity and Kimi: free test, activate, model and agents. */
export function DirectBuildSettings({ provider }: { provider: DirectBuildProvider }) {
  const config = DIRECT_BUILD_CONFIG[provider];
  const test = useServerFn(testDirectBuildKey);
  const activate = useServerFn(activateDirectBuildKey);
  const load = useServerFn(getDirectBuildModels);
  const select = useServerFn(selectDirectBuildModel);
  const [pasted, setPasted] = useState("");
  const [tested, setTested] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [state, setState] = useState<Awaited<ReturnType<typeof getDirectBuildModels>> | null>(null);
  useEffect(() => { void load({ data: { provider } }).then(setState).catch(() => {}); }, [load, provider]);
  const shown = useMemo(() => (state?.models ?? []).filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(search.toLowerCase())), [state, search]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (error: any) { toast.error(error?.message ?? "Failed"); } finally { setBusy(false); } };
  const refresh = async () => setState(await load({ data: { provider } }));

  return <section className="space-y-3 border-b pb-5">
    <span className="text-sm">{config.label} build key {state?.active ? <b className="text-primary">· active ({state.models.length} models)</b> : "· not active"}</span>
    <div className="flex flex-wrap gap-2">
      <Input type="password" autoComplete="off" aria-label={`${config.shortLabel} API key`} placeholder={config.placeholder} value={pasted} onChange={(event) => { setPasted(event.target.value); setTested(null); }} className="max-w-sm" />
      <Button variant="outline" disabled={busy || pasted.length < 10} onClick={() => run(async () => { const result = await test({ data: { provider, apiKey: pasted } }); setTested(result.ok ? pasted : null); result.ok ? toast.success(`${config.shortLabel} key works · ${result.count} models`) : toast.error(result.error ?? "Key failed"); })}>Test</Button>
      <Button disabled={busy || !pasted || tested !== pasted} onClick={() => run(async () => { await activate({ data: { provider, apiKey: pasted } }); setPasted(""); setTested(null); await refresh(); toast.success(`${config.shortLabel} key activated — choose a model below`); })}>Activate</Button>
      <Button variant="ghost" size="sm" disabled={busy || !state?.active} onClick={() => run(refresh)}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    {state?.active ? <SavedBuildKeyEye provider={provider} label={config.shortLabel} /> : null}
    {state?.error && <p className="text-xs text-destructive">{state.error}</p>}
    {state?.active && <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Build model: <b className="text-foreground">{state.models.find((model) => model.id === state.selected)?.name ?? state.selected ?? "none chosen"}</b>. Choose {config.shortLabel} on the build screen to use it. API usage is billed by {config.shortLabel}.</p>
      <BuildEffortPicker engine={provider} model={state.selected ?? ""} />
      <AgentRoster engine={provider} />
      <Input aria-label={`Search ${config.shortLabel} models`} placeholder={`Search ${config.shortLabel} models`} value={search} onChange={(event) => setSearch(event.target.value)} className="max-w-sm" />
      <ul className="max-h-72 space-y-1 overflow-y-auto">{shown.map((model) => <li key={model.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
        <div className="min-w-0 flex-1 basis-40"><p className="truncate text-sm font-medium">{model.name}</p><p className="truncate text-xs text-muted-foreground">{model.id}</p></div>
        <div className="flex flex-wrap items-start gap-2">
          <BuildEngineHiTest engine={provider} model={model.id} />
          <AddAgentButton engine={provider} model={model.id} mainModel={state.selected} />
          <Button size="sm" variant={state.selected === model.id ? "default" : "outline"} disabled={busy || state.selected === model.id} onClick={() => run(async () => { await select({ data: { provider, model: model.id } }); setState({ ...state, selected: model.id }); toast.success(`${model.name} selected for ${config.shortLabel} builds`); })}>{state.selected === model.id ? "Selected" : "Select for build"}</Button>
        </div>
      </li>)}</ul>
    </div>}
  </section>;
}
