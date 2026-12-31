import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { inspectDomainDns } from "@/lib/domains.functions";
import { DNS_PROVIDERS, providerById, type DnsProviderId } from "@/lib/dns-providers";
import type { RecordCheck } from "@/lib/domain-records";
import { CheckCircle2, CircleAlert, CircleDashed, Copy, Loader2, Trash2 } from "lucide-react";

type Rec = { type: string; name: string; value: string };

function relName(full: string, hostname: string) {
  const parts = hostname.split(".");
  const root = parts.slice(-2).join(".");
  if (full === root) return "@";
  return full.endsWith(`.${root}`) ? full.slice(0, -(root.length + 1)) : full;
}

const STATE = {
  found: { label: "Found", cls: "text-primary", Icon: CheckCircle2 },
  missing: { label: "Not added yet", cls: "text-muted-foreground", Icon: CircleDashed },
  wrong: { label: "Wrong value", cls: "text-destructive", Icon: CircleAlert },
  remove: { label: "Delete this", cls: "text-destructive", Icon: Trash2 },
} as const;

export function DomainGuide({ domainId, hostname, token, records, refreshKey, copy }: {
  domainId: string; hostname: string; token: string; records: Rec[]; refreshKey: number; copy: (t: string, l: string) => void;
}) {
  const inspect = useServerFn(inspectDomainDns);
  const [provider, setProvider] = useState<DnsProviderId | null>(null);
  const [detected, setDetected] = useState<DnsProviderId | null>(null);
  const [checks, setChecks] = useState<RecordCheck[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    inspect({ data: { domainId } }).then((r) => {
      if (!alive) return;
      setDetected(r.providerId as DnsProviderId);
      setProvider((p) => p ?? (r.providerId as DnsProviderId));
      setChecks(r.checks);
    }).catch(() => null).finally(() => alive && setBusy(false));
    return () => { alive = false; };
  }, [domainId, refreshKey]);

  const p = providerById(provider);
  const cname = records.find((r) => r.type === "CNAME");
  const wanted: Array<{ title: string; why: string; type: string; name: string; value: string }> = [
    ...(cname ? [{ title: "CNAME — connects your address", why: "Points your address at Code Haven so visitors see your site.", type: "CNAME", name: cname.name, value: cname.value }] : []),
    { title: "TXT — proves you own it", why: "A private note only Code Haven reads. Visitors never see it.", type: "TXT", name: `_forge-verify.${hostname}`, value: token },
    ...records.filter((r) => r.type === "TXT").map((r) => ({ title: "TXT — turns on the padlock (https)", why: "Lets the security certificate be issued for your address.", type: "TXT", name: r.name, value: r.value })),
  ];
  const stateFor = (name: string) => checks?.find((c) => c.name === name && c.type !== "A");
  const stale = checks?.filter((c) => c.state === "remove") ?? [];

  return (
    <div className="space-y-2 text-xs">
      <div className="rounded-md bg-muted/20 p-2.5 space-y-1.5">
        <label className="text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor={`prov-${domainId}`}>Where your domain's DNS is managed</label>
        <select id={`prov-${domainId}`} value={p.id} onChange={(e) => setProvider(e.target.value as DnsProviderId)} className="w-full h-9 rounded-md bg-background/60 border border-border/60 px-2 text-sm">
          {DNS_PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === detected ? " (detected)" : ""}</option>)}
        </select>
        {detected && <p className="text-[11px] text-muted-foreground">{detected === "other" ? "We couldn't tell the provider from its nameservers — the general steps work anywhere." : `Detected from your domain's nameservers.`}</p>}
      </div>

      <ol className="space-y-1.5 list-decimal pl-4 text-muted-foreground leading-relaxed">
        <li><span className="text-foreground">Sign in:</span> {p.login}</li>
        <li><span className="text-foreground">Open DNS:</span> {p.where}</li>
        {stale.length > 0 && <li><span className="text-destructive">Delete old records:</span> {stale.map((s) => s.fix).join(" ")}</li>}
        <li><span className="text-foreground">Add the records below.</span> {p.hostTip}</li>
        {p.quirks.map((q, i) => <li key={i}>{q}</li>)}
        <li>Come back — Code Haven checks every 30 seconds. Changes usually appear in 5–30 minutes.</li>
      </ol>

      {wanted.map((w) => {
        const c = stateFor(w.name);
        const s = c ? STATE[c.state] : null;
        return (
          <div key={w.name + w.type} className="rounded-md hairline-gold bg-muted/20 p-2.5 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wider text-primary/80 font-medium flex-1 min-w-0 truncate">{w.title}</span>
              {busy && !c ? <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" /> : s && (
                <span className={`inline-flex items-center gap-1 text-[10px] shrink-0 ${s.cls}`}><s.Icon className="h-3 w-3" />{s.label}</span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">{w.why}</p>
            <div className="font-mono space-y-1">
              {([["Type", w.type], ["Name / Host", relName(w.name, hostname)], ["Value", w.value], ["TTL", "Automatic"]] as const).map(([l, v]) => (
                <div key={l} className="flex items-center gap-2 text-[11px]">
                  <span className="text-muted-foreground w-20 shrink-0 font-sans">{l}</span>
                  <span className="flex-1 min-w-0 truncate text-foreground">{v}</span>
                  <button type="button" onClick={() => copy(v, l)} className="p-1 text-muted-foreground hover:text-foreground" aria-label={`Copy ${l}`}><Copy className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
            {c && c.state !== "found" && <p className={`text-[11px] ${c.state === "wrong" ? "text-destructive" : "text-muted-foreground"}`}>{c.fix}</p>}
          </div>
        );
      })}
      {!cname && <p className="text-[11px] text-muted-foreground italic">Preparing your connection record… tap Check again in a moment.</p>}
    </div>
  );
}
