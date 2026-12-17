// Expected DNS records vs what public DNS returns, as plain per-record results with explanations.
export type RecordCheck = {
  type: "CNAME" | "TXT" | "A";
  name: string;
  expected: string;
  found: string[];
  state: "found" | "missing" | "wrong" | "remove";
  why: string;
  fix: string;
};

const norm = (s: string) => s.trim().replace(/^"|"$/g, "").replace(/\.$/, "").toLowerCase();

export function checkRecord(r: { type: "CNAME" | "TXT"; name: string; expected: string; why: string }, found: string[]): RecordCheck {
  const f = found.map(norm).filter(Boolean);
  const ok = f.includes(norm(r.expected));
  const state = ok ? "found" : f.length ? "wrong" : "missing";
  const fix = state === "found" ? "Nothing to do." : state === "wrong"
    ? `This name currently has ${f.join(", ")}. Change it to exactly ${r.expected}.`
    : `Add a ${r.type} record for ${r.name} with value ${r.expected}. New records can take 5–30 minutes to appear.`;
  return { type: r.type, name: r.name, expected: r.expected, found: f, state, why: r.why, fix };
}

/** Old A records on the connected name that send visitors somewhere else. */
export function staleARecord(name: string, aValues: string[], cnameFound: boolean): RecordCheck | null {
  const a = aValues.map(norm).filter((v) => /^\d+\.\d+\.\d+\.\d+$/.test(v));
  if (!a.length || cnameFound) return null;
  return { type: "A", name, expected: "(none)", found: a, state: "remove",
    why: "An A record on this name sends visitors to another server, and a name can't have both an A record and a CNAME.",
    fix: `Delete the A record(s) for ${name} (${a.join(", ")}), then add the CNAME.` };
}

export function buildChecks(input: {
  hostname: string; cnameTarget: string | null; verifyToken: string; sslTxt: Array<{ name: string; value: string }>;
  lookups: { cname: string[]; verifyTxt: string[]; a: string[]; ssl: Record<string, string[]> };
}): RecordCheck[] {
  const out: RecordCheck[] = [];
  let cnameOk = false;
  if (input.cnameTarget) {
    const c = checkRecord({ type: "CNAME", name: input.hostname, expected: input.cnameTarget, why: "Points your address at Code Haven so visitors see your site." }, input.lookups.cname);
    cnameOk = c.state === "found";
    out.push(c);
  }
  out.push(checkRecord({ type: "TXT", name: `_forge-verify.${input.hostname}`, expected: input.verifyToken, why: "Proves you own the domain. Visitors never see it." }, input.lookups.verifyTxt));
  for (const t of input.sslTxt)
    out.push(checkRecord({ type: "TXT", name: t.name, expected: t.value, why: "Lets the security certificate (the padlock / https) be issued." }, input.lookups.ssl[t.name] ?? []));
  const stale = staleARecord(input.hostname, input.lookups.a, cnameOk);
  if (stale) out.unshift(stale);
  return out;
}
