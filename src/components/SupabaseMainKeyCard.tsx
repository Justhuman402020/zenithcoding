import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabaseAccount, saveSupabaseToken } from "@/lib/supabase-account.functions";

/** Admin: the Supabase main key (access token) new projects use to list and create Supabase projects. */
export function SupabaseMainKeyCard() {
  const qc = useQueryClient();
  const getAcc = useServerFn(getSupabaseAccount);
  const save = useServerFn(saveSupabaseToken);
  const acc = useQuery({ queryKey: ["supabase-account"], queryFn: () => getAcc() });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const a = acc.data;
  return (
    <div className="rounded-xl border p-4 space-y-3 text-sm">
      <div className="flex items-center gap-2 font-medium"><KeyRound className="h-4 w-4" /> Supabase main key</div>
      {acc.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : a?.hasToken && !a.error ? (
        <p className="flex items-center gap-2 text-emerald-500"><CheckCircle2 className="h-4 w-4" /> Working — sees {a.projects.length} Supabase project{a.projects.length === 1 ? "" : "s"}</p>
      ) : (
        <p className="text-xs text-muted-foreground">{a?.error ?? "Not saved yet. New projects use it to list your Supabase projects or create a free one."}</p>
      )}
      <Input type="password" autoComplete="off" placeholder={a?.hasToken ? "Paste a new key to replace it" : "sbp_…"} value={token} onChange={(e) => setToken(e.target.value)} />
      <Button className="w-full bg-gold-gradient text-primary-foreground gap-1.5" disabled={token.trim().length < 20 || busy} onClick={async () => {
        setBusy(true); setMsg(null);
        try {
          const r = await save({ data: { token: token.trim() } });
          if (r.ok) { setToken(""); setMsg("Saved — the key works."); await qc.invalidateQueries({ queryKey: ["supabase-account"] }); }
          else setMsg(r.error);
        } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(false); }
      }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy ? "Testing…" : "Test & save"}</Button>
      {msg ? <p className="text-xs text-muted-foreground break-words">{msg}</p> : null}
    </div>
  );
}
