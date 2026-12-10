# Guided domain setup + Langfuse telemetry fix

## 1. Guided custom-domain setup (Option A)

What the owner will see when connecting a domain:

```text
Enter domain ──> We detect your provider ──> Provider-specific steps ──> Check ──> Clear result
 (www.site.com)   (Namecheap / GoDaddy /      (each record explained      (per-record   (Live / exact
                   Cloudflare / other)          before you add it)          status)       fix needed)
```

- **Provider detection (free):** look up the domain's nameservers with the free public DNS lookup already used for checks, and match them to a known provider list: Namecheap, GoDaddy, Cloudflare, Google/Squarespace, Hostinger, Porkbun, IONOS, Wix, Name.com, plus a generic "Any other provider" fallback. The owner can change the detected provider by hand.
- **Step-by-step screens per provider:** where to log in, which menu holds DNS ("Advanced DNS" on Namecheap, "DNS → Manage" on GoDaddy, etc.), what to type in each box (Host, Value, TTL), and provider quirks (e.g. Namecheap host is `www` not `www.site.com`; Cloudflare must be "DNS only", not proxied).
- **Every record explained first:** a plain card for each record — what it does, why it's needed, and the exact copy-ready values (the CNAME for `www`, the `_forge-verify` TXT, and any Cloudflare validation TXT).
- **www recommended, root avoided:** typing `site.com` suggests `www.site.com`; root-domain A records are never requested, and the existing warning about old A records stays, now with "delete this record" steps for the detected provider.
- **Clear per-record results:** after "Check", each record shows Found / Missing / Wrong value (showing what was found vs. what's expected) / Waiting to spread, plus SSL and "site answers" status, instead of one joined error line.
- **Unchanged:** the Cloudflare for SaaS hostname + Worker routing flow, the HMAC host header, primary/redirect and disconnect behaviour. Users never touch Code Haven's Cloudflare.

### Admin → one-time Cloudflare Domains setup
- A setup checklist in Admin → Integrations / Domains: token saved, account found, main zone found, Cloudflare for SaaS enabled, fallback origin set, Worker deployable, route creatable — each with Done / Missing / Not yet checked and a one-line fix.
- A single "Setup complete and working" badge only when every check passed; read-only checks are never shown as proving edit permissions (existing rule kept). The exact five token permissions stay as documented.

No paid services (no Entri), no Namecheap API auto-connect.

## 2. Fix the failed Langfuse test (HTTP 410)

- Cause (from the earlier test): the key check passed, but the legacy `/api/public/ingestion` endpoint answered 410 Gone.
- Change telemetry sending to Langfuse's OpenTelemetry endpoint `/api/public/otel/v1/traces` with the `x-langfuse-ingestion-version: 4` header, sending OTLP JSON spans (model calls as generations with model, token usage and cost; tools/repairs/imports as spans).
- Keep everything else: redaction, no raw code/prompts by default, fire-and-forget, the 3-failure / 5-minute circuit breaker, local event rows.
- Before building, confirm the exact OTLP attribute names from Langfuse's current docs.

## 3. Tests after building (all free)
- Unit tests: provider detection from nameservers, per-record status (missing / wrong / found), root-domain avoidance, OTLP payload shape and redaction. No network.
- Rerun the free Langfuse test: key check + one small test event, then read it back. Report honestly whether it arrived.
- No paid model calls, no Serena/E2B, no live Cloudflare changes, no new credentials, no key deletion, no publishing.

## Technical details
- New `src/lib/dns-providers.ts` (nameserver patterns + step text, pure) and `src/lib/domain-records.ts` (expected vs found → per-record status, pure), with tests.
- `domains.functions.ts`: add `detectDomainProvider` (NS lookup via existing `dohLookup`, add `NS` type); `verifyDomain` returns structured `records[]` alongside the existing message; optional `dns_provider` column on `project_domains` to remember the choice.
- `DomainsPanel.tsx`: wizard steps (domain → provider → records → check).
- Admin checklist: new server fn reusing `cloudflare-saas.server.ts` read endpoints and `cloudflare-domain-permissions.ts` mapping.
- `telemetry.server.ts`: replace `sendLangfuse` body with an OTLP/HTTP JSON exporter; `testLangfuse` unchanged.
