import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  getIntegrationStatus, getIntelDashboard, getIntelSettings, saveIntelSettings, testIntelIntegration,
} from "@/lib/agent-intel.functions";

const searchSchema = z.object({
  days: z.number().default(30).catch(30),
  bucket: z.string().default("day").catch("day"),
  project: z.string().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  tool: z.string().optional(),
  workflow: z.string().optional(),
});

export const Route = createFileRoute("/_authenticated/admin/intelligence")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Wizard — Agent intelligence" },
      { name: "description", content: "Serena, Morph and Langfuse status, spending limits and agent performance." },
      { property: "og:title", content: "Wizard — Agent intelligence" },
      { property: "og:description", content: "Agent performance, cost and integration health." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: IntelligencePage,
});

const usd = (n: number | null | undefined) => (n == null ? "—" : `$${n.toFixed(n < 1 ? 4 : 2)}`);
const ms = (n: number | null | undefined) => (n == null ? "—" : n > 1500 ? `${(n / 1000).toFixed(1)}s` : `${n}ms`);

function IntelligencePage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const bucket = (["day", "week", "month"].includes(search.bucket) ? search.bucket : "day") as "day" | "week" | "month";
  const days = Math.min(365, Math.max(1, Math.round(search.days)));
  const load = useServerFn(getIntelDashboard);
  const dash = useQuery({
    queryKey: ["intel-dashboard", days, bucket, search.project, search.model, search.provider, search.tool, search.workflow],
    queryFn: () => load({ data: { days, bucket, ...(search.project ? { projectId: search.project } : {}), ...(search.model ? { model: search.model } : {}), ...(search.provider ? { provider: search.provider } : {}), ...(search.tool ? { tool: search.tool } : {}), ...(search.workflow ? { workflow: search.workflow } : {}) } }),
  });
  const s = dash.data?.summary;
  const opts = dash.data?.options;
  const set = (k: string, v: string) => navigate({ to: ".", search: (prev) => ({ ...prev, [k]: v || undefined }) });

  return (
    <div className="min-h-[100dvh] bg-background px-4 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center gap-3">
          <Link to="/admin" className="text-muted-foreground hover:text-foreground" aria-label="Back to admin"><ArrowLeft className="h-5 w-5" /></Link>
          <div className="min-w-0">
            <h1 className="font-display text-xl">Agent intelligence</h1>
            <p className="text-xs text-muted-foreground">Only recorded events are shown. "Confirmed" cost comes from the provider; "estimated" is Wizard's own estimate.</p>
          </div>
        </div>

        <IntegrationCards projects={dash.data?.projects ?? []} />
        <LimitsCard />

        <section className="rounded-xl hairline-gold bg-card/70 p-4 space-y-4">
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
            <Select label="Range" value={String(days)} onChange={(v) => navigate({ to: ".", search: (prev) => ({ ...prev, days: Number(v) }) })} options={[["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "Year"]]} />
            <Select label="Group" value={bucket} onChange={(v) => set("bucket", v)} options={[["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]]} />
            <Select label="Project" value={search.project ?? ""} onChange={(v) => set("project", v)} options={[["", "All"], ...(dash.data?.projects ?? []).map((p) => [p.id, p.name] as [string, string])]} />
            <Select label="Model" value={search.model ?? ""} onChange={(v) => set("model", v)} options={[["", "All"], ...(opts?.models ?? []).map((m) => [m, m] as [string, string])]} />
            <Select label="Provider" value={search.provider ?? ""} onChange={(v) => set("provider", v)} options={[["", "All"], ...(opts?.providers ?? []).map((m) => [m, m] as [string, string])]} />
            <Select label="Tool" value={search.tool ?? ""} onChange={(v) => set("tool", v)} options={[["", "All"], ...(opts?.tools ?? []).map((m) => [m, m] as [string, string])]} />
            <Select label="Workflow" value={search.workflow ?? ""} onChange={(v) => set("workflow", v)} options={[["", "All"], ...(opts?.workflows ?? []).map((m) => [m, m] as [string, string])]} />
          </div>
          {dash.isLoading ? <div className="grid place-items-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div>
            : dash.error ? <p className="text-sm text-destructive">Could not load agent data.</p>
            : s && (
              <>
                <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
                  <Stat label="Agent requests" value={String(s.requests)} sub={`${s.succeeded} ok · ${s.failed} failed`} />
                  <Stat label="Tokens" value={(s.inputTokens + s.outputTokens).toLocaleString()} sub={`${s.inputTokens.toLocaleString()} in · ${s.outputTokens.toLocaleString()} out`} />
                  <Stat label="Spend" value={usd(s.confirmedUsd + s.estimatedUsd)} sub={`${usd(s.confirmedUsd)} confirmed · ${usd(s.estimatedUsd)} estimated`} />
                  <Stat label="Cost per completed task" value={usd(s.costPerTaskUsd)} sub={`avg ${ms(s.avgDurationMs)} per request`} />
                  <Stat label="Repair sessions" value={String(s.repairSessions)} sub={`${s.repairFixed} reached a live preview`} />
                  <Stat label="Avg repair rounds" value={s.avgRepairRounds == null ? "—" : s.avgRepairRounds.toFixed(1)} sub="per session" />
                  <Stat label="Fallbacks" value={String(s.fallbacks)} sub="model fallbacks recorded" />
                  <Stat label="Tool calls" value={String(s.tools.reduce((a, t) => a + t.count, 0))} sub={`${s.tools.reduce((a, t) => a + t.failed, 0)} failed`} />
                </div>
                <Table title="Models" rows={s.byModel} />
                <Table title="Morph edits" rows={s.morph} empty="No Morph edits recorded yet." />
                <Table title="Serena tools" rows={s.serena} empty="No Serena calls recorded yet." />
                <Table title="All tools" rows={s.tools} />
                <Table title={`Activity (${bucket})`} rows={s.timeline} />
                <Table title="Projects" rows={s.byProject.map((r) => ({ ...r, key: dash.data?.projects.find((p) => p.id === r.key)?.name ?? r.key }))} />
                <div>
                  <h3 className="text-sm font-medium mb-1">Most frequent errors</h3>
                  {s.topErrors.length ? <ul className="space-y-1 text-xs">{s.topErrors.map((e) => <li key={e.error} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><span className="min-w-0 truncate text-muted-foreground">{e.error}</span><span>{e.count}</span></li>)}</ul>
                    : <p className="text-xs text-muted-foreground">No errors recorded.</p>}
                </div>
              </>
            )}
        </section>
      </div>
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="text-xs text-muted-foreground space-y-1 min-w-0">
      <span>{label}</span>
      <select className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-border bg-background/50 p-3 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold truncate">{value}</p>
      <p className="text-[11px] text-muted-foreground truncate">{sub}</p>
    </div>
  );
}

function Table({ title, rows, empty = "Nothing recorded yet." }: { title: string; rows: Array<{ key: string; count: number; failed: number; avgMs: number | null; costUsd: number }>; empty?: string }) {
  return (
    <div>
      <h3 className="text-sm font-medium mb-1">{title}</h3>
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">{empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground"><tr><th className="text-left font-normal py-1">Name</th><th className="text-right font-normal">Calls</th><th className="text-right font-normal">Success</th><th className="text-right font-normal">Avg time</th><th className="text-right font-normal">Cost</th></tr></thead>
            <tbody>{rows.slice(0, 20).map((r) => (
              <tr key={r.key} className="border-t border-border"><td className="py-1 pr-2 max-w-[14rem] truncate">{r.key}</td><td className="text-right">{r.count}</td><td className="text-right">{r.count ? `${Math.round(((r.count - r.failed) / r.count) * 100)}%` : "—"}</td><td className="text-right">{ms(r.avgMs)}</td><td className="text-right">{usd(r.costUsd)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function IntegrationCards({ projects }: { projects: Array<{ id: string; name: string }> }) {
  const loadStatus = useServerFn(getIntegrationStatus);
  const test = useServerFn(testIntelIntegration);
  const status = useQuery({ queryKey: ["intel-status"], queryFn: () => loadStatus() });
  const qc = useQueryClient();
  const [serenaProject, setSerenaProject] = useState("");
  const run = useMutation({
    mutationFn: (v: { service: "langfuse" | "morph" | "serena"; projectId?: string; confirmPaid?: boolean }) => test({ data: v }),
    onSuccess: (r) => { (r.ok ? toast.success : toast.error)(r.message); void qc.invalidateQueries({ queryKey: ["intel-status"] }); },
    onError: () => toast.error("Test could not run"),
  });
  const cards = [
    { id: "serena" as const, name: "Serena", role: "Semantic code search, symbols and references (read-only)", testNote: "Uses E2B sandbox time" },
    { id: "morph" as const, name: "Morph", role: "Fast targeted merges of large files", testNote: "Free key check" },
    { id: "langfuse" as const, name: "Langfuse", role: "Observability, cost and evaluation", testNote: "Free key check" },
  ];
  return (
    <section className="grid gap-3 sm:grid-cols-3">
      {cards.map((c) => {
        const st = status.data?.[c.id];
        return (
          <div key={c.id} className="rounded-xl hairline-gold bg-card/70 p-4 space-y-2 min-w-0">
            <div className="flex items-center gap-2">
              {st?.configured ? <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" /> : <XCircle className="h-4 w-4 shrink-0 text-muted-foreground" />}
              <h2 className="font-medium">{c.name}</h2>
            </div>
            <p className="text-xs text-muted-foreground">{c.role}</p>
            <p className="text-xs">{st?.note ?? "Checking…"}</p>
            <p className="text-[11px] text-muted-foreground">Uses: {st?.uses ?? 0} · Last success: {st?.lastOk ? new Date(st.lastOk).toLocaleString() : "never"}</p>
            {st?.lastError && <p className="text-[11px] text-destructive truncate">Last error: {st.lastError.error ?? "unknown"}</p>}
            <p className="text-[11px] text-muted-foreground">Fallback: {c.id === "serena" ? "file reading + code search" : c.id === "morph" ? "normal edit tools" : "agent keeps running; local log only"}</p>
            {c.id === "serena" && (
              <select aria-label="Project for Serena test" className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs" value={serenaProject} onChange={(e) => setSerenaProject(e.target.value)}>
                <option value="">Pick a project to test…</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <Button size="sm" variant="outline" className="w-full" disabled={run.isPending || (c.id === "serena" && !serenaProject)}
              onClick={() => {
                if (c.id === "serena" && !window.confirm("This starts an E2B sandbox for a few minutes and uses E2B time. Continue?")) return;
                run.mutate(c.id === "serena" ? { service: c.id, projectId: serenaProject, confirmPaid: true } : { service: c.id });
              }}>
              {run.isPending && run.variables?.service === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Test connection · {c.testNote}
            </Button>
          </div>
        );
      })}
    </section>
  );
}

type Form = { serenaEnabled: boolean; morphEnabled: boolean; morphModel: "morph-v3-fast" | "morph-v3-large"; langfuseEnabled: boolean; captureContent: boolean; noProgressPauseMinutes: string; maxTaskUsd: string; maxProjectUsd: string; maxProviderUsd: string; maxRepairRounds: string; maxDurationMinutes: string };

function LimitsCard() {
  const load = useServerFn(getIntelSettings);
  const save = useServerFn(saveIntelSettings);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["intel-settings"], queryFn: () => load() });
  const [f, setF] = useState<Form | null>(null);
  useEffect(() => {
    if (!q.data || f) return;
    const l = q.data.limits;
    const t = (v: number | null | undefined) => (v == null ? "" : String(v));
    setF({ serenaEnabled: q.data.serenaEnabled, morphEnabled: q.data.morphEnabled, morphModel: q.data.morphModel === "morph-v3-large" ? "morph-v3-large" : "morph-v3-fast", langfuseEnabled: q.data.langfuseEnabled, captureContent: q.data.captureContent,
      noProgressPauseMinutes: String(l.noProgressPauseMinutes), maxTaskUsd: t(l.maxTaskUsd), maxProjectUsd: t(l.maxProjectUsd), maxProviderUsd: t(l.maxProviderUsd), maxRepairRounds: t(l.maxRepairRounds), maxDurationMinutes: t(l.maxDurationMinutes) });
  }, [q.data, f]);
  const m = useMutation({
    mutationFn: (v: Form) => {
      const n = (s: string) => (s.trim() === "" ? null : Number(s));
      return save({ data: { serenaEnabled: v.serenaEnabled, morphEnabled: v.morphEnabled, morphModel: v.morphModel, langfuseEnabled: v.langfuseEnabled, captureContent: v.captureContent,
        noProgressPauseMinutes: Math.round(Number(v.noProgressPauseMinutes) || 5), maxTaskUsd: n(v.maxTaskUsd), maxProjectUsd: n(v.maxProjectUsd), maxProviderUsd: n(v.maxProviderUsd),
        maxRepairRounds: n(v.maxRepairRounds) == null ? null : Math.round(n(v.maxRepairRounds)!), maxDurationMinutes: n(v.maxDurationMinutes) == null ? null : Math.round(n(v.maxDurationMinutes)!) } });
    },
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["intel-settings"] }); },
    onError: () => toast.error("Could not save — check the numbers"),
  });
  if (!f) return <section className="rounded-xl hairline-gold bg-card/70 p-4"><Loader2 className="h-4 w-4 animate-spin" /></section>;
  const toggle = (k: "serenaEnabled" | "morphEnabled" | "langfuseEnabled" | "captureContent", label: string) => (
    <label className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0">{label}</span><Switch checked={f[k]} onCheckedChange={(c) => setF({ ...f, [k]: c })} /></label>
  );
  const num = (k: "noProgressPauseMinutes" | "maxTaskUsd" | "maxProjectUsd" | "maxProviderUsd" | "maxRepairRounds" | "maxDurationMinutes", label: string, ph = "Off") => (
    <label className="text-xs text-muted-foreground space-y-1"><span>{label}</span><Input inputMode="decimal" value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <section className="rounded-xl hairline-gold bg-card/70 p-4 space-y-4">
      <h2 className="font-medium">Switches and spending protection</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {toggle("serenaEnabled", "Serena code intelligence")}
        {toggle("morphEnabled", "Morph fast edits")}
        {toggle("langfuseEnabled", "Send telemetry to Langfuse")}
        {toggle("captureContent", "Include code and prompts in telemetry (off is safer)")}
        <label className="text-xs text-muted-foreground space-y-1"><span>Morph model</span>
          <select className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground" value={f.morphModel} onChange={(e) => setF({ ...f, morphModel: e.target.value === "morph-v3-large" ? "morph-v3-large" : "morph-v3-fast" })}>
            <option value="morph-v3-fast">morph-v3-fast</option><option value="morph-v3-large">morph-v3-large</option>
          </select>
        </label>
      </div>
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
        {num("noProgressPauseMinutes", "Pause after minutes without progress", "5")}
        {num("maxTaskUsd", "Max $ per task")}
        {num("maxProjectUsd", "Max $ per project")}
        {num("maxProviderUsd", "Max $ per provider")}
        {num("maxRepairRounds", "Max repair rounds")}
        {num("maxDurationMinutes", "Max repair minutes")}
      </div>
      <p className="text-[11px] text-muted-foreground">Empty boxes mean off. When a limit is reached the repair pauses and waits for you to tap Continue. Stop prevents new model calls immediately; requests already sent may still be charged.</p>
      <Button size="sm" onClick={() => m.mutate(f)} disabled={m.isPending}>{m.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save</Button>
    </section>
  );
}
