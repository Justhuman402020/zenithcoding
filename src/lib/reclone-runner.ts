// Python run inside the reclone task's E2B kernel. The browser lives in the
// kernel between calls, so multi-step logins and verification codes keep their
// page. Login values arrive in one call, are typed into the page and dropped;
// results never include values, cookies or session tokens.

const PRELUDE = String.raw`
import json, os, sys, re, base64, subprocess, time
from urllib.parse import urljoin, urlparse, urldefrag
_rc_out = {"ok": True, "steps": []}
if not os.path.exists("/tmp/ch_pw_ready"):
    _r = subprocess.run(f"{sys.executable} -m pip install -q playwright && {sys.executable} -m playwright install --with-deps chromium", shell=True, capture_output=True, text=True, timeout=300)
    if _r.returncode == 0: open("/tmp/ch_pw_ready", "w").write("1")
    else: _rc_out = {"ok": False, "error": "Browser install failed: " + (_r.stderr or _r.stdout)[-300:]}
_RC_PRIVATE = re.compile(r"^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1|metadata)")
def _rc_base(h):
    h = (h or "").lower()
    return h[4:] if h.startswith("www.") else h
def _rc_same(u, base):
    h = _rc_base(urlparse(u).hostname)
    return h == base or h.endswith("." + base)
_RC_FIELDS_JS = r"""() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const all = [...document.querySelectorAll('input, textarea')];
  const out = [];
  all.forEach((e, i) => {
    const t = (e.getAttribute('type') || 'text').toLowerCase();
    if (['hidden','submit','button','checkbox','radio','file','search','image','reset','range','color'].includes(t) || !vis(e) || e.disabled) return;
    const lab = ((e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.getAttribute('name') || e.id || t).trim().slice(0, 60);
    const hay = [e.name, e.id, e.getAttribute('autocomplete'), lab, e.getAttribute('inputmode')].join(' ').toLowerCase();
    let kind = 'text';
    if (t === 'password') kind = 'password';
    else if (/one-time-code|otp|verif|2fa|mfa|passcode|security.?code|\bcode\b|\bpin\b/.test(hay) || (e.maxLength > 0 && e.maxLength <= 8 && /numeric/.test(hay))) kind = 'code';
    else if (t === 'email' || /e-?mail/.test(hay)) kind = 'email';
    else if (/user|login|account|phone|mobile|identifier/.test(hay)) kind = 'username';
    let sel = e.id ? '#' + CSS.escape(e.id) : (e.name ? e.tagName.toLowerCase() + '[name="' + e.name.replace(/"/g, '\\"') + '"]' : 'input >> nth=' + all.filter(x => x.tagName === 'INPUT').indexOf(e));
    out.push({ ref: 'f' + out.length, kind, label: lab, selector: sel });
  });
  const txt = (document.body && document.body.innerText) || '';
  const hintLine = txt.split('\n').map(s => s.trim()).find(s => s.length < 220 && /(sent|code|verification|authenticator|text message|sms)/i.test(s)) || '';
  const alertEl = [...document.querySelectorAll('[role=alert], .error, .alert, .invalid-feedback, [aria-live]')].find(e => vis(e) && e.innerText.trim());
  const signOut = [...document.querySelectorAll('a, button, [role=button], [role=menuitem]')].some(e => /^(log ?out|sign ?out|log off)$/i.test((e.innerText || e.getAttribute('aria-label') || '').trim()));
  const captcha = !!document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form');
  return { fields: out, hint: hintLine, alert: alertEl ? alertEl.innerText.trim().slice(0, 200) : '', signOut, captcha, title: document.title };
}"""
async def _rc_settle(p, ms=1200):
    try: await p.wait_for_load_state("networkidle", timeout=8000)
    except Exception: pass
    await p.wait_for_timeout(ms)
async def _rc_probe(p):
    r = await p.evaluate(_RC_FIELDS_JS)
    RC["fields"] = {f["ref"]: f["selector"] for f in r["fields"]}
    r["fields"] = [{"ref": f["ref"], "kind": f["kind"], "label": f["label"]} for f in r["fields"]]
    return r
async def _rc_start():
    from playwright.async_api import async_playwright
    pw = await async_playwright().start()
    br = await pw.chromium.launch()
    ctx = await br.new_context(viewport={"width": 1280, "height": 900})
    async def guard(route):
        h = (urlparse(route.request.url).hostname or "").lower()
        if _RC_PRIVATE.match(h) or not route.request.url.startswith(("https://", "http://", "data:", "blob:")): await route.abort()
        else: await route.continue_()
    await ctx.route("**/*", guard)
    page = await ctx.new_page()
    return {"pw": pw, "br": br, "ctx": ctx, "page": page, "fields": {}}
`;

const OPS: Record<string, string> = {
  inspect: String.raw`
if "RC" not in globals(): RC = await _rc_start()
_p = RC["page"]
await _p.goto(_rc_cfg["url"], wait_until="load", timeout=45000); await _rc_settle(_p)
_rc_out["steps"].append("Opened " + _p.url[:160])
_r = await _rc_probe(_p)
if not any(f["kind"] in ("password", "email", "username") for f in _r["fields"]) and not _r["signOut"]:
    _links = _p.locator("a, button").filter(has_text=re.compile(r"^\s*(log ?in|sign ?in|member login|account)\s*$", re.I))
    if await _links.count():
        await _links.first.click(timeout=10000); await _rc_settle(_p)
        _rc_out["steps"].append("Opened the sign-in page " + _p.url[:160])
        _r = await _rc_probe(_p)
_rc_out.update(url=_p.url, host=_rc_base(urlparse(_p.url).hostname), probe=_r)
`,
  login: String.raw`
if "RC" not in globals(): _rc_out = {"ok": False, "expired": True}
else:
    _p = RC["page"]
    _host = _rc_base(urlparse(_p.url).hostname)
    if not any(_rc_same(_p.url, b) for b in _rc_cfg["allowed"]):
        _rc_out.update(otherDomain=_host)
    else:
        _start = _p.url; _last = None; _missing = []
        for _ref, _v in _rc_cfg["values"].items():
            _sel = RC["fields"].get(_ref)
            if not _sel: _missing.append(_ref); continue
            await _p.locator(_sel).first.fill(_v, timeout=10000); _last = _sel
        _rc_cfg["values"] = {}; _v = None
        if _missing: _rc_out.update(error="The form changed before the details were entered. Please try again.")
        elif _last:
            _rc_out["steps"].append("Entered the requested details privately and submitted the form")
            _btn = _p.locator("form button[type=submit], form input[type=submit], button[type=submit]").filter(visible=True)
            if await _btn.count(): await _btn.first.click(timeout=10000)
            else: await _p.locator(_last).first.press("Enter")
            await _rc_settle(_p, 2500)
            _r = await _rc_probe(_p)
            _rc_out.update(url=_p.url, host=_rc_base(urlparse(_p.url).hostname), probe=_r, urlChanged=_p.url.split("?")[0] != _start.split("?")[0])
`,
  capture: String.raw`
if "RC" not in globals(): _rc_out = {"ok": False, "expired": True}
else:
    import shutil
    CAP = "/tmp/rc_cap"; shutil.rmtree(CAP, ignore_errors=True); os.makedirs(CAP)
    base = _rc_cfg["base"]; unsafe = re.compile(_rc_cfg["unsafe"], re.I)
    queue = [urldefrag(u)[0] for u in _rc_cfg["start"]]; seen = set(); items = []; pages = []; failed = []; skipped = []; res = {}
    cp = await RC["ctx"].new_page()
    def on_resp(r):
        t = r.request.resource_type
        if t in ("image", "stylesheet", "script", "font", "media") and r.status == 200 and r.url.startswith("http") and len(res) < 400: res.setdefault(r.url, t)
    cp.on("response", on_resp)
    t0 = time.time()
    while queue and len(pages) < _rc_cfg["maxPages"] and time.time() - t0 < _rc_cfg["budget"]:
        u = queue.pop(0)
        if u in seen: continue
        seen.add(u)
        try:
            await cp.goto(u, wait_until="load", timeout=30000); await _rc_settle(cp, 800)
            if not _rc_same(cp.url, base): skipped.append({"url": cp.url[:300], "reason": "left the website"}); continue
            if await cp.locator("input[type=password]").filter(visible=True).count(): failed.append({"url": u[:300], "reason": "asked to sign in again"}); continue
            html = await cp.content(); text = (await cp.locator("body").inner_text(timeout=5000))[:4000]
            f = "p%d.html" % len(pages); open(CAP + "/" + f, "w").write(html)
            title = await cp.title()
            pages.append({"url": cp.url, "title": title[:200], "text": text})
            items.append({"kind": "page", "url": cp.url, "file": f, "type": "document", "size": len(html), "title": title[:200]})
            _rc_out["steps"].append("Read page %d: %s" % (len(pages), cp.url[:140]))
            for h in await cp.eval_on_selector_all("a[href]", "els => els.map(e => e.href)"):
                h = urldefrag(h)[0]
                if not h.startswith("http") or h in seen or h in queue: continue
                if not _rc_same(h, base): continue
                if unsafe.search(urlparse(h).path + "?" + urlparse(h).query): 
                    if len(skipped) < 60 and not any(s["url"] == h for s in skipped): skipped.append({"url": h[:300], "reason": "could change the website or end the session"})
                    continue
                if re.search(r"\.(pdf|zip|exe|dmg|mp4|mov)$", h, re.I): continue
                queue.append(h)
        except Exception as e:
            failed.append({"url": u[:300], "reason": str(e).split("\n")[0][:160]})
    await cp.close()
    total = 0
    for url, t in list(res.items()):
        if total > 30_000_000: failed.append({"url": url[:300], "reason": "copy size limit reached"}); continue
        try:
            r = await RC["ctx"].request.get(url, timeout=20000)
            if not r.ok: failed.append({"url": url[:300], "reason": "HTTP %d" % r.status}); continue
            b = await r.body()
            if len(b) > 8_000_000: failed.append({"url": url[:300], "reason": "larger than 8 MB"}); continue
            f = "a%d" % len(items); open(CAP + "/" + f, "wb").write(b); total += len(b)
            items.append({"kind": "asset", "url": url, "file": f, "type": t, "size": len(b)})
        except Exception as e:
            failed.append({"url": url[:300], "reason": str(e).split("\n")[0][:160]})
    if queue: skipped.extend({"url": q[:300], "reason": "page limit reached"} for q in queue[:30])
    json.dump({"items": items}, open(CAP + "/manifest.json", "w"))
    _rc_out["steps"].append("Copied %d assets (%d KB)" % (sum(1 for i in items if i["kind"] == "asset"), total // 1024))
    _rc_out.update(manifest={"pages": pages, "items": items, "failed": failed[:200], "skipped": skipped[:100]})
`,
  pull: String.raw`
_m = json.load(open("/tmp/rc_cap/manifest.json"))["items"]; _i = _rc_cfg["offset"]; _budget = 600000; _got = []
while _i < len(_m) and _budget > 0:
    _b = base64.b64encode(open("/tmp/rc_cap/" + _m[_i]["file"], "rb").read()).decode()
    if _got and len(_b) > _budget: break
    _got.append({"i": _i, "b64": _b}); _budget -= len(_b); _i += 1
_rc_out.update(items=_got, next=_i, total=len(_m))
`,
  close: String.raw`
if "RC" in globals():
    try: await RC["br"].close(); await RC["pw"].stop()
    except Exception: pass
    del RC
import shutil; shutil.rmtree("/tmp/rc_cap", ignore_errors=True)
`,
};

export type RecloneOp = "inspect" | "login" | "capture" | "pull" | "close";

/** Kernel code for one reclone operation; `cfg` is embedded as JSON and never echoed back. */
export function recloneKernelCode(op: RecloneOp, cfg: Record<string, unknown>): string {
  const body = OPS[op] ?? "";
  const indented = body.split("\n").map((l) => (l ? `    ${l}` : l)).join("\n");
  return `${PRELUDE}
_rc_cfg = json.loads(${JSON.stringify(JSON.stringify(cfg))})
if _rc_out.get("ok"):
  try:
${indented.split("\n").map((l) => (l ? `  ${l}` : l)).join("\n")}
  except Exception as _e:
    _rc_out = {"ok": False, "error": str(_e).split("\\n")[0][:300]}
_rc_cfg = None
print("@@RC@@" + json.dumps(_rc_out))`;
}

export function readRecloneResult<T = Record<string, unknown>>(stdout: string): (T & { ok: boolean; error?: string; expired?: boolean; steps?: string[] }) | null {
  const i = stdout.lastIndexOf("@@RC@@");
  if (i < 0) return null;
  try { return JSON.parse(stdout.slice(i + 6).trim()); } catch { return null; }
}
