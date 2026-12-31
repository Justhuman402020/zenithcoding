import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { connectSupabaseProject, createSupabaseProject, getSupabaseAccount, saveSupabaseToken } from "@/lib/supabase-account.functions";

const REGIONS = [["eu-central-1", "Europe (Frankfurt)"], ["eu-west-2", "Europe (London)"], ["us-east-1", "US East"], ["us-west-1", "US West"], ["ap-southeast-1", "Asia (Singapore)"]];

/** Pick a project from the owner's Supabase account, or create a free one, then connect it. */
export function SupabaseAccountPicker({ projectId, onConnected, onBack }: { projectId: string; onConnected: () => void; onBack: () => void }) {
  const qc = useQueryClient();
  const getAcc = useServerFn(getSupabaseAccount);
  const saveTok = useServerFn(saveSupabaseToken);
  const connect = useServerFn(connectSupabaseProject);
  const create = useServerFn(createSupabaseProject);
  const acc = useQuery({ queryKey: ["supabase-account"], queryFn: () => getAcc() });
  const [token, setToken] = useState("");
  const [ref, setRef] = useState("");
  const [mode, setMode] = useState<"pick" | "create">("pick");
  const [editKey, setEditKey] = useState(false);
  const [name, setName] = useState("");
  const [orgId, setOrgId] = useState("");
  const [region, setRegion] = useState("eu-central-1");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function run(kind: string, fn: () => Promise<void>) {
    setBusy(kind); setMsg(null);
    try { await fn(); } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(null); }
  }

  async function connectWhenReady(r: string) {
    for (let i = 0; i < 40; i++) {
      const res = await connect({ data: { projectId, ref: r } });
      if (res.ok) return onConnected();
      if (!res.waiting) throw new Error(res.error ?? "Could not connect.");
      setMsg("Supabase is setting up the new project. This usually takes 1–3 minutes…");
      await new Promise((ok) => setTimeout(ok, 8000));
    }
    throw new Error("Supabase is still setting up. Try Connect again in a minute.");
  }

  const back = <Button variant="ghost" className="flex-1" disabled={!!busy} onClick={onBack}>Back</Button>;
  if (acc.isLoading) return <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Checking your Supabase account…</p>;
  const a = acc.data;

  if (!a?.hasToken || a.error || editKey) return (
    <div className="space-y-2 text-xs">
      {a?.error ? <p className="text-destructive">{a.error}</p> : null}
      <label className="block space-y-1">
        <span>Supabase main key (access token)</span>
        <Input type="password" autoComplete="off" placeholder="sbp_…" value={token} onChange={(e) => setToken(e.target.value)} />
        <span className="text-muted-foreground">Make one at supabase.com/dashboard/account/tokens. Saved once, used for all new projects.</span>
      </label>
      <div className="flex gap-2">{editKey ? <Button variant="ghost" className="flex-1" disabled={!!busy} onClick={() => setEditKey(false)}>Cancel</Button> : back}
        <Button className="flex-1 bg-gold-gradient text-primary-foreground" disabled={token.trim().length < 20 || !!busy} onClick={() => run("tok", async () => {
          const r = await saveTok({ data: { token: token.trim() } });
          if (!r.ok) throw new Error(r.error ?? "Token test failed.");
          setToken(""); setEditKey(false); await qc.invalidateQueries({ queryKey: ["supabase-account"] });
        })}>{busy === "tok" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy === "tok" ? "Testing…" : "Test & save"}</Button>
      </div>
      {msg ? <p className="text-destructive break-words">{msg}</p> : null}
    </div>
  );

  const orgs = a.orgs;
  const org = orgId || orgs[0]?.id || "";
  return (
    <div className="space-y-2 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant={mode === "pick" ? "default" : "outline"} onClick={() => setMode("pick")}>Use existing</Button>
        <Button size="sm" variant={mode === "create" ? "default" : "outline"} onClick={() => setMode("create")}>Create new one</Button>
      </div>
      <button type="button" className="text-primary underline" onClick={() => setEditKey(true)}>Change main key</button>
      {mode === "pick" ? (
        a.projects.length ? (
          <div className="max-h-56 overflow-y-auto space-y-1">
            {a.projects.map((p) => (
              <button key={p.ref} type="button" onClick={() => setRef(p.ref)}
                className={`w-full rounded-md border p-2 text-left grid grid-cols-[minmax(0,1fr)_auto] gap-2 ${ref === p.ref ? "border-primary bg-primary/10" : "border-border"}`}>
                <span className="min-w-0 truncate">{p.name}</span>
                <span className="shrink-0 text-muted-foreground">{p.status === "ACTIVE_HEALTHY" ? "ready" : p.status.toLowerCase().replace(/_/g, " ")}</span>
              </button>
            ))}
          </div>
        ) : <p className="text-muted-foreground">No Supabase projects yet. Tap Create new one.</p>
      ) : (
        <>
          <label className="block space-y-1"><span>Name</span><Input value={name} placeholder="my-new-site" onChange={(e) => setName(e.target.value)} /></label>
          {orgs.length > 1 ? (
            <label className="block space-y-1"><span>Organization</span>
              <select className="w-full rounded-md border border-border bg-background p-2" value={org} onChange={(e) => setOrgId(e.target.value)}>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select></label>
          ) : null}
          <label className="block space-y-1"><span>Location</span>
            <select className="w-full rounded-md border border-border bg-background p-2" value={region} onChange={(e) => setRegion(e.target.value)}>
              {REGIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></label>
          <p className="text-muted-foreground">Free plan. Code Haven won't create a third active project, so nothing gets billed.</p>
        </>
      )}
      <div className="flex gap-2">{back}
        {mode === "pick" ? (
          <Button className="flex-1 bg-gold-gradient text-primary-foreground" disabled={!ref || !!busy} onClick={() => run("con", () => connectWhenReady(ref))}>
            {busy === "con" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy === "con" ? "Testing…" : "Connect"}</Button>
        ) : (
          <Button className="flex-1 bg-gold-gradient text-primary-foreground" disabled={!name.trim() || !org || !!busy} onClick={() => run("new", async () => {
            const r = await create({ data: { projectId, name: name.trim(), orgId: org, region } });
            if (!r.ok || !r.ref) throw new Error(r.error ?? "Could not create the project.");
            await connectWhenReady(r.ref);
          })}>{busy === "new" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy === "new" ? "Creating…" : "Create & connect"}</Button>
        )}
      </div>
      {msg ? <p className={`break-words ${busy ? "text-muted-foreground" : "text-destructive"}`}>{msg}</p> : null}
    </div>
  );
}
