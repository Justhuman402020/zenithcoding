import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Database, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SupabaseAccountPicker } from "@/components/SupabaseAccountPicker";
import { acceptSavedBackend, saveProjectBackend, skipBackendSetup } from "@/lib/project-backend.functions";

/** New-project step: connect Supabase (saved or new, tested before saving) before work starts. */
export function BackendSetupCard({ projectId, hasSaved, onDone }: { projectId: string; hasSaved: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const accept = useServerFn(acceptSavedBackend);
  const save = useServerFn(saveProjectBackend);
  const skip = useServerFn(skipBackendSetup);
  const [view, setView] = useState<"choose" | "new" | "account" | "done">("choose");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ projectUrl: "", anonKey: "", serviceKey: "" });
  const ready = form.projectUrl.trim().length > 8 && form.anonKey.trim().length > 10;

  const finish = async () => {
    setView("done");
    await qc.invalidateQueries({ queryKey: ["project-backend", projectId] });
    await qc.invalidateQueries({ queryKey: ["saved-details", projectId] });
    setTimeout(onDone, 1500);
  };

  async function run(kind: string, fn: () => Promise<void>) {
    setBusy(kind); setMsg(null);
    try { await fn(); } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(null); }
  }

  if (view === "done") return (
    <div className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm flex items-center gap-2">
      <CheckCircle2 className="h-4 w-4 text-primary shrink-0" /> Successful — Supabase connected
    </div>
  );

  return (
    <div className="rounded-lg border border-border bg-card/60 p-3 space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium"><Database className="h-4 w-4 shrink-0" /> Set up Supabase for this new project</div>
      {view === "choose" ? (
        <>
          <p className="text-xs text-muted-foreground">Work starts after this step. Your details are tested before they are saved.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {hasSaved ? (
              <Button disabled={!!busy} className="bg-gold-gradient text-primary-foreground" onClick={() => run("accept", async () => {
                const r = await accept({ data: { projectId } });
                if (r.ok) await finish(); else setMsg(r.error);
              })}>{busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Accept saved one</Button>
            ) : null}
            <Button variant="outline" disabled={!!busy} onClick={() => setView("account")}>Pick from my Supabase</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => setView("new")}>Have new one</Button>
          </div>
          <Button variant="ghost" size="sm" className="w-full text-xs" disabled={!!busy} onClick={() => run("skip", async () => {
            await skip({ data: { projectId } }); onDone();
          })}>Skip for now</Button>
        </>
      ) : view === "account" ? (
        <SupabaseAccountPicker projectId={projectId} onConnected={() => void finish()} onBack={() => setView("choose")} />
      ) : (
        <>
          <label className="block space-y-1 text-xs">
            <span>Project address</span>
            <Input placeholder="https://…supabase.co" value={form.projectUrl} onChange={(e) => setForm({ ...form, projectUrl: e.target.value })} />
            <span className="text-muted-foreground">In Supabase: Project Settings → API → Project URL.</span>
          </label>
          <label className="block space-y-1 text-xs">
            <span>Public key</span>
            <Input type="password" autoComplete="off" placeholder="anon / publishable key" value={form.anonKey} onChange={(e) => setForm({ ...form, anonKey: e.target.value })} />
            <span className="text-muted-foreground">Same page: anon or publishable key.</span>
          </label>
          <label className="block space-y-1 text-xs">
            <span>Private key (only if your site needs server access)</span>
            <Input type="password" autoComplete="off" placeholder="service_role / secret key — optional" value={form.serviceKey} onChange={(e) => setForm({ ...form, serviceKey: e.target.value })} />
          </label>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" disabled={!!busy} onClick={() => { setView("choose"); setMsg(null); }}>Back</Button>
            <Button className="flex-1 bg-gold-gradient text-primary-foreground" disabled={!ready || !!busy} onClick={() => run("save", async () => {
              await save({ data: { projectId, projectUrl: form.projectUrl.trim(), anonKey: form.anonKey.trim(), serviceKey: form.serviceKey.trim() || undefined } });
              setForm({ projectUrl: "", anonKey: "", serviceKey: "" });
              await finish();
            })}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy === "save" ? "Testing…" : "Test & save"}</Button>
          </div>
        </>
      )}
      {msg ? <p className="text-xs text-destructive break-words">{msg}</p> : null}
    </div>
  );
}
