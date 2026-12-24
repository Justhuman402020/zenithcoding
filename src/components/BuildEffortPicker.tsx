import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getBuildEfforts, saveBuildEfforts } from "@/lib/build-effort.functions";
import { EFFORTS, effortSupported, normalizeEfforts, parseEffort, type EffortEngine } from "@/lib/build-effort";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
export function BuildEffortPicker({ engine, model, parameters = [] }: { engine: EffortEngine; model: string; parameters?: string[] }) {
  const load = useServerFn(getBuildEfforts);
  const save = useServerFn(saveBuildEfforts);
  const [values, setValues] = useState(normalizeEfforts(null));
  const [busy, setBusy] = useState(true);
  useEffect(() => { void load().then(setValues).catch(() => toast.error("Could not load effort settings")).finally(() => setBusy(false)); }, [load]);
  const supported = effortSupported(engine, model, parameters);
  return <div className="min-w-0 space-y-1">
    <label className="text-xs text-muted-foreground">Reasoning effort</label>
    <Select value={supported ? values[engine] : "auto"} disabled={busy || !supported} onValueChange={async (value) => {
      setBusy(true);
      try { const current = await load(); const next = { ...current, [engine]: parseEffort(value) }; setValues(await save({ data: next })); }
      catch { toast.error("Could not save effort"); } finally { setBusy(false); }
    }}><SelectTrigger aria-label={`${engine} reasoning effort`}><SelectValue /></SelectTrigger><SelectContent>{EFFORTS.filter((effort) => engine !== "openai" || effort !== "max").map((effort) => <SelectItem key={effort} value={effort}>{effort === "xhigh" ? "Extra high" : effort[0]?.toUpperCase() + effort.slice(1)}</SelectItem>)}</SelectContent></Select>
    {!supported && <p className="text-xs text-muted-foreground">{engine === "claude" ? "Not supported by the current Claude connection" : "Not supported by this model"}</p>}
  </div>;
}
