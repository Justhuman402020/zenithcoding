import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getDomainSetupChecklist } from "@/lib/admin-domains.functions";
import { Button } from "@/components/ui/button";
import { CheckCircle2, CircleAlert, CircleDashed, Loader2 } from "lucide-react";

export function DomainSetupChecklist() {
  const fn = useServerFn(getDomainSetupChecklist);
  const m = useMutation({ mutationFn: () => fn() });
  const r = m.data;
  return (
    <section className="rounded-xl border border-border/60 bg-card/40 p-4 space-y-3" aria-label="Cloudflare Domains setup status">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <h2 className="font-medium">One-time domain setup</h2>
          <p className="text-xs text-muted-foreground">Checks your Cloudflare Domains setup by reading it only. Edit permissions are confirmed when a domain actually connects.</p>
        </div>
        <Button size="sm" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : r ? "Check again" : "Check setup"}</Button>
      </div>
      {m.error && <p className="text-xs text-destructive">{(m.error as Error).message}</p>}
      {r && (
        <>
          <p className={`text-sm font-medium ${r.complete ? "text-primary" : "text-muted-foreground"}`}>
            {r.complete ? "Setup complete — everything Code Haven can read is in place." : "Setup not finished yet — see the items below."}
          </p>
          <ul className="space-y-1.5">
            {r.checks.map((c) => {
              const Icon = c.state === "done" ? CheckCircle2 : c.state === "missing" ? CircleAlert : CircleDashed;
              return (
                <li key={c.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-sm">
                  <Icon className={`h-4 w-4 mt-0.5 ${c.state === "done" ? "text-primary" : c.state === "missing" ? "text-destructive" : "text-muted-foreground"}`} />
                  <div className="min-w-0"><div>{c.label}</div>{c.fix && <div className="text-xs text-muted-foreground">{c.fix}</div>}</div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
