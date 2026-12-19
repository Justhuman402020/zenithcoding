import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Cloud, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { requestApproval } from "@/components/BuildApprovalDialog";
import { listBrainAiKeys, listBrainKeyModels, listProjectAiModels, setProjectAiModel, setProjectBrainAi, setProjectCloudflare, setProjectCloudflareSource, testProjectCloudflare } from "@/lib/project-ai.functions";

const LABEL: Record<string, string> = { off: "Off", setting_up: "Setting up", on: "On", needs_fix: "Needs fix" };
const TONE: Record<string, string> = { off: "text-muted-foreground", setting_up: "text-primary", on: "text-emerald-500", needs_fix: "text-destructive" };

export type ProjectAiRow = { id: string; name: string; cloudflare_enabled: boolean; status: string; last_error: string | null; last_reply: string | null; model: string | null; source?: string | null; brain_credential_id?: string | null };

export function ProjectCloudflareSwitch({ row, onChange }: { row: ProjectAiRow; onChange: () => void }) {
  const navigate = useNavigate();
  const setFn = useServerFn(setProjectCloudflare);
  const testFn = useServerFn(testProjectCloudflare);
  const modelsFn = useServerFn(listProjectAiModels);
  const saveModel = useServerFn(setProjectAiModel);
  const brainKeysFn = useServerFn(listBrainAiKeys);
  const brainModelsFn = useServerFn(listBrainKeyModels);
  const useBrainFn = useServerFn(setProjectBrainAi);
  const useCloudflareFn = useServerFn(setProjectCloudflareSource);
  const onBrain = row.source === "brain";
  const [busy, setBusy] = useState<"" | "switch" | "test" | "model" | "source">("");
  const [pickBrain, setPickBrain] = useState(onBrain);
  const [brainKey, setBrainKey] = useState(row.brain_credential_id ?? "");
  const [brainModel, setBrainModel] = useState(onBrain ? (row.model ?? "") : "");
  const modelsQ = useQuery({ queryKey: ["project-ai-models"], queryFn: () => modelsFn(), enabled: row.cloudflare_enabled && !onBrain, staleTime: 5 * 60_000 });
  const brainKeysQ = useQuery({ queryKey: ["brain-ai-keys"], queryFn: () => brainKeysFn(), enabled: pickBrain, staleTime: 5 * 60_000 });
  const brainModelsQ = useQuery({ queryKey: ["brain-ai-models", brainKey], queryFn: () => brainModelsFn({ data: { id: brainKey } }), enabled: pickBrain && !!brainKey, staleTime: 5 * 60_000 });

  const rewire = async (prompt: string | null, title: string) => {
    if (!prompt) return;
    const ok = await requestApproval("cloudflare", title);
    if (ok) navigate({ to: "/p/$projectId", params: { projectId: row.id }, search: { prompt } });
    else toast("The connection is ready. Approve the chat change any time by tapping the switch off and on.");
  };

  const useBrain = async () => {
    if (!brainKey || !brainModel) { toast.error("Pick a Brain key and a model first."); return; }
    setBusy("source");
    try {
      const r = await useBrainFn({ data: { projectId: row.id, credentialId: brainKey, model: brainModel, origin: window.location.origin } });
      if (!r.ok) { toast.error(r.error); return; }
      onChange();
      await rewire(r.prompt, "Connect this project's AI chat to your Brain key");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not use this Brain key");
    } finally { setBusy(""); }
  };

  const useCloudflare = async () => {
    setPickBrain(false);
    if (!onBrain) return;
    setBusy("source");
    try {
      const r = await useCloudflareFn({ data: { projectId: row.id, origin: window.location.origin } });
      if (!r.ok) { toast.error(r.error); setPickBrain(true); return; }
      onChange();
      await rewire(r.prompt, "Switch this project's AI chat to Cloudflare");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not switch to Cloudflare");
    } finally { setBusy(""); }
  };

  const toggle = async (on: boolean) => {
    setBusy("switch");
    try {
      const r = await setFn({ data: { projectId: row.id, enabled: on, origin: window.location.origin } });
      if (!r.ok) { toast.error(r.error); return; }
      onChange();
      if (on && r.prompt) await rewire(r.prompt, onBrain ? "Connect this project's AI chat to your Brain key" : "Switch this project's AI chat to Cloudflare");
      else if (!on) toast("AI chat stopped for this project.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change the switch");
    } finally { setBusy(""); }
  };

  const pickModel = async (value: string) => {
    setBusy("model");
    try {
      await saveModel({ data: { projectId: row.id, model: value || null } });
      toast.success(value ? "This project now uses the model you picked" : "This project now follows your selected Cloudflare model");
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change the model");
    } finally {
      setBusy("");
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await testFn({ data: { projectId: row.id } });
      r.ok ? toast.success(`${onBrain ? "Your Brain key" : "Cloudflare"} replied: ${r.reply}`) : toast.error(r.error);
      onChange();
    } finally { setBusy(""); }
  };

  return (
    <div className="rounded-xl border border-border bg-card/60 p-3 space-y-2">
      <div className="flex items-center gap-3">
        <Cloud className="h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{row.name}</div>
          <div className={`text-xs ${TONE[row.status] ?? ""}`}>{LABEL[row.status] ?? row.status}</div>
        </div>
        {busy === "switch" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        <Switch aria-label={`AI chat for ${row.name}`} checked={row.cloudflare_enabled} disabled={!!busy} onCheckedChange={toggle} />
      </div>
      <div className="space-y-2">
        <div role="group" aria-label={`AI source for ${row.name}`} className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1 text-xs">
          <button type="button" aria-pressed={!pickBrain} disabled={!!busy} onClick={useCloudflare} className={`h-8 rounded-md ${!pickBrain ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Cloudflare pool</button>
          <button type="button" aria-pressed={pickBrain} disabled={!!busy} onClick={() => setPickBrain(true)} className={`h-8 rounded-md ${pickBrain ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Brain key</button>
        </div>
        {pickBrain ? (
          <div className="space-y-2">
            <select aria-label={`Brain key for ${row.name}`} className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs" value={brainKey} disabled={!!busy || !brainKeysQ.data} onChange={(e) => { setBrainKey(e.target.value); setBrainModel(""); }}>
              <option value="">{brainKeysQ.isLoading ? "Loading your Brain keys…" : "Choose a Brain key"}</option>
              {(brainKeysQ.data ?? []).map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
            {brainKey ? (
              <select aria-label={`Brain key model for ${row.name}`} className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs" value={brainModel} disabled={!!busy || !brainModelsQ.data} onChange={(e) => setBrainModel(e.target.value)}>
                <option value="">{brainModelsQ.isLoading ? "Loading this key's models…" : `Choose a model (${brainModelsQ.data?.models.length ?? 0})`}</option>
                {brainModel && !(brainModelsQ.data?.models ?? []).includes(brainModel) ? <option value={brainModel}>{brainModel}</option> : null}
                {(brainModelsQ.data?.models ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            ) : null}
            {brainModelsQ.data?.error ? <p className="text-xs text-destructive">{brainModelsQ.data.error}</p> : null}
            {brainKeysQ.error ? <p className="text-xs text-destructive">{(brainKeysQ.error as Error).message}</p> : null}
            <Button size="sm" disabled={!!busy || !brainKey || !brainModel} onClick={useBrain} className="h-8">
              {busy === "source" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {onBrain && row.cloudflare_enabled ? "Save this key and model" : "Power the chat with this key"}
            </Button>
          </div>
        ) : null}
      </div>
      {row.cloudflare_enabled ? (
        <div className="space-y-2">
          {onBrain ? null : <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs text-muted-foreground">AI model</span>
            <select
              aria-label={`AI model for ${row.name}`}
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs"
              value={row.model ?? ""}
              disabled={busy !== "" || !modelsQ.data}
              onChange={(e) => pickModel(e.target.value)}
            >
              <option value="">
                {modelsQ.data?.defaultModel ? `Selected model (${modelsQ.data.defaultModel})` : "Your selected model"}
              </option>
              {(modelsQ.data?.models ?? []).map((m) => (
                <option key={m.model} value={m.model}>{m.label}{m.vision ? " (vision)" : ""} — {m.model}</option>
              ))}
            </select>
            {busy === "model" ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null}
          </div>}
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={!!busy} onClick={test} className="h-8">
              {busy === "test" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Send test message
            </Button>
            <span className="truncate text-xs text-muted-foreground">{row.status === "needs_fix" ? row.last_error : row.last_reply}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
