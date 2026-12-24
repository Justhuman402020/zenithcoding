// Where a domain's DNS is managed, detected from its nameservers, plus plain step-by-step help per provider.
export type DnsProviderId = "namecheap" | "godaddy" | "cloudflare" | "squarespace" | "hostinger" | "porkbun" | "ionos" | "wix" | "namecom" | "other";

export type DnsProvider = {
  id: DnsProviderId;
  name: string;
  /** Matches lowercase nameserver hostnames. */
  ns: RegExp | null;
  login: string;
  where: string;
  /** What the provider calls the "Name" box and how to fill it. */
  hostTip: string;
  quirks: string[];
};

export const DNS_PROVIDERS: DnsProvider[] = [
  { id: "namecheap", name: "Namecheap", ns: /registrar-servers\.com$|namecheaphosting\.com$/, login: "namecheap.com → Sign in → Domain List",
    where: "Tap Manage next to your domain, then open the Advanced DNS tab and use Add New Record.",
    hostTip: "In Host, type only the short part (www, _forge-verify). Namecheap adds your domain itself.",
    quirks: ["Remove the default 'URL Redirect Record' and 'parkingpage' CNAME for the same host if they exist.", "Tap the green tick to save each record."] },
  { id: "godaddy", name: "GoDaddy", ns: /domaincontrol\.com$/, login: "godaddy.com → Sign in → My Products",
    where: "Next to your domain choose DNS (or Manage DNS), then Add New Record.",
    hostTip: "In Name, type only the short part (www, _forge-verify).",
    quirks: ["GoDaddy already has a 'www' CNAME pointing to @ — edit that one instead of adding a second.", "Leave any Forwarding turned off for www."] },
  { id: "cloudflare", name: "Cloudflare", ns: /ns\.cloudflare\.com$/, login: "dash.cloudflare.com → your domain",
    where: "Open DNS → Records → Add record.",
    hostTip: "In Name, type only the short part (www, _forge-verify).",
    quirks: ["Set the CNAME's Proxy status to 'DNS only' (grey cloud), not Proxied (orange)."] },
  { id: "squarespace", name: "Squarespace (ex-Google Domains)", ns: /googledomains\.com$|squarespacedns\.com$/, login: "account.squarespace.com/domains",
    where: "Pick your domain → DNS → DNS Settings → Add record under Custom records.",
    hostTip: "In Host, type only the short part (www, _forge-verify).", quirks: ["Delete Squarespace's default 'www' record first if it is there."] },
  { id: "hostinger", name: "Hostinger", ns: /dns-parking\.com$|hostinger\./, login: "hpanel.hostinger.com → Domains",
    where: "Choose your domain → DNS / Nameservers → Manage DNS records.",
    hostTip: "In Name, type only the short part (www, _forge-verify).", quirks: ["Delete the existing 'www' CNAME before adding the new one."] },
  { id: "porkbun", name: "Porkbun", ns: /porkbun\.com$/, login: "porkbun.com → Account → Domain Management",
    where: "Tap DNS next to your domain.", hostTip: "In Host, type only the short part; leave it blank only for the root (not needed here).",
    quirks: ["Delete the default ALIAS/CNAME parking records for www."] },
  { id: "ionos", name: "IONOS", ns: /ui-dns\.(com|de|org|biz)$/, login: "ionos.com → Domains & SSL",
    where: "Gear icon next to the domain → DNS → Add record.", hostTip: "In Host name, type only the short part (www, _forge-verify).", quirks: [] },
  { id: "wix", name: "Wix", ns: /wixdns\.net$/, login: "wix.com → Domains",
    where: "Domain actions (⋯) → Manage DNS records.", hostTip: "In Host name, type only the short part (www, _forge-verify).",
    quirks: ["Wix may show a 'www' CNAME already — edit it rather than adding another."] },
  { id: "namecom", name: "Name.com", ns: /name\.com$/, login: "name.com → My Domains",
    where: "Choose your domain → Manage DNS Records.", hostTip: "In Host, type only the short part (www, _forge-verify).", quirks: [] },
  { id: "other", name: "Another provider", ns: null, login: "Sign in where you bought the domain (or where its DNS is managed).",
    where: "Look for DNS, DNS records, Zone editor or Advanced DNS.",
    hostTip: "In Name/Host, usually type only the short part (www, _forge-verify). If records end up as www.site.com.site.com, type the full name instead.",
    quirks: ["If there's already a record for the same name, edit it instead of adding a second one."] },
];

export function providerById(id: string | null | undefined): DnsProvider {
  return DNS_PROVIDERS.find((p) => p.id === id) ?? DNS_PROVIDERS[DNS_PROVIDERS.length - 1]!;
}

export function detectProvider(nameservers: string[]): DnsProvider {
  const ns = nameservers.map((n) => n.toLowerCase().replace(/\.$/, ""));
  for (const p of DNS_PROVIDERS) if (p.ns && ns.some((n) => p.ns!.test(n))) return p;
  return providerById("other");
}

/** The registrable root used for the nameserver lookup ("www.shop.site.com" → "site.com"; keeps co.uk-style endings). */
export function zoneRoot(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  const two = parts.slice(-2).join(".");
  if (parts.length >= 3 && /^(co|com|net|org|gov|ac|edu)\.[a-z]{2}$/.test(two)) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

/** Root domains are never connected directly: suggest www instead (root records once captured other traffic). */
export function suggestWww(host: string): string | null {
  return host === zoneRoot(host) ? `www.${host}` : null;
}
