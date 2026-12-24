import { describe, it, expect } from "vitest";
import { detectProvider, suggestWww, zoneRoot } from "../src/lib/dns-providers";
import { buildChecks, checkRecord } from "../src/lib/domain-records";

describe("provider detection", () => {
  it("recognises common providers from nameservers", () => {
    expect(detectProvider(["dns1.registrar-servers.com."]).id).toBe("namecheap");
    expect(detectProvider(["ns23.domaincontrol.com"]).id).toBe("godaddy");
    expect(detectProvider(["ada.ns.cloudflare.com"]).id).toBe("cloudflare");
    expect(detectProvider(["ns1.example-dns.net"]).id).toBe("other");
    expect(detectProvider([]).id).toBe("other");
  });
  it("finds the zone and suggests www for root domains", () => {
    expect(zoneRoot("www.shop.site.co.uk")).toBe("site.co.uk");
    expect(suggestWww("site.com")).toBe("www.site.com");
    expect(suggestWww("www.site.com")).toBeNull();
  });
});

describe("record checks", () => {
  it("found / missing / wrong", () => {
    const r = { type: "CNAME" as const, name: "www.a.com", expected: "origin.x.com", why: "" };
    expect(checkRecord(r, ["origin.x.com."]).state).toBe("found");
    expect(checkRecord(r, []).state).toBe("missing");
    const w = checkRecord(r, ["parking.namecheap.com"]);
    expect(w.state).toBe("wrong");
    expect(w.fix).toContain("parking.namecheap.com");
  });
  it("flags an old A record only while the CNAME is absent", () => {
    const base = { hostname: "www.a.com", cnameTarget: "origin.x.com", verifyToken: "t", sslTxt: [] };
    const bad = buildChecks({ ...base, lookups: { cname: [], verifyTxt: [], a: ["185.158.133.1"], ssl: {} } });
    expect(bad[0]!.state).toBe("remove");
    const good = buildChecks({ ...base, lookups: { cname: ["origin.x.com"], verifyTxt: ["t"], a: ["104.1.1.1"], ssl: {} } });
    expect(good.every((c) => c.state === "found")).toBe(true);
  });
});
