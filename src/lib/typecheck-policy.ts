// Pure rules for the typecheck that runs after every build: which checks a project
// needs, the script that runs them in the sandbox, and how their output is read.
import type { BuildCheckIssue } from "./build-check";
import { selectSandboxFiles, type ProjectFile } from "./agent-tools-policy";

const CODE = /\.[mc]?[jt]sx?$/;
const TS = /\.[mc]?tsx?$/;
const SKIP = /(^|\/)(node_modules|dist|build|\.next|\.output|\.code-haven-build)\/|\.min\.js$|\.d\.[mc]?ts$/;
const isDeno = (f: ProjectFile) => /(^|\/)supabase\/functions\/.+/.test(f.path) || (TS.test(f.path) && /from\s*["'](?:npm:|jsr:|https:\/\/)|\bDeno\.(serve|env|readTextFile)\b/.test(f.content));

export type TypecheckPlan = {
  /** Folders with their own package.json that own TypeScript files. */
  packages: string[];
  /** TypeScript files with no package.json above them. */
  loose: string[];
  /** Backend functions, checked with Deno. */
  deno: string[];
  /** Plain JavaScript, checked for code that cannot run. */
  js: string[];
};

/** Scripts written inside HTML pages, on their original lines, so they are checked too. */
export function inlineScripts(rows: ProjectFile[]): ProjectFile[] {
  const out: ProjectFile[] = [];
  for (const r of rows) {
    if (!/\.html?$/i.test(r.path) || SKIP.test(r.path)) continue;
    const html = r.content.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
    let i = 0;
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const attrs = m[1] ?? "", code = m[2] ?? "";
      const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() ?? "";
      if (/\bsrc\s*=/i.test(attrs) || !code.trim() || !/^(|module|text\/javascript|application\/javascript|text\/babel|text\/jsx)$/.test(type)) continue;
      const lines = html.slice(0, (m.index ?? 0) + m[0].indexOf(">") + 1).split("\n").length - 1;
      out.push({ path: `${r.path}.${i++}.inline.${/babel|jsx/.test(type) ? "jsx" : "js"}`, content: "\n".repeat(lines) + code });
    }
  }
  return out;
}

const norm = (rows: ProjectFile[]) => rows.map((r) => ({ path: r.path.replace(/^\/+/, ""), content: r.content ?? "" }));

export function planTypecheck(input: ProjectFile[]): TypecheckPlan {
  const rows = norm(input);
  const roots = rows.filter((r) => /(^|\/)package\.json$/.test(r.path) && !SKIP.test(r.path)).map((r) => r.path.replace(/\/?package\.json$/, "")).sort((a, b) => b.length - a.length);
  const plan: TypecheckPlan = { packages: [], loose: [], deno: [], js: [] };
  for (const r of rows) {
    if (!CODE.test(r.path) || SKIP.test(r.path)) continue;
    if (isDeno(r)) { plan.deno.push(r.path); continue; }
    if (!TS.test(r.path)) { plan.js.push(r.path); continue; }
    const root = roots.find((d) => !d || r.path.startsWith(`${d}/`));
    if (root === undefined) plan.loose.push(r.path);
    else if (!plan.packages.includes(root)) plan.packages.push(root);
  }
  plan.js.push(...inlineScripts(rows).map((f) => f.path));
  return plan;
}

/** True when the project has any code at all. */
export function canTypecheck(rows: ProjectFile[]): boolean {
  const p = planTypecheck(rows);
  return p.packages.length + p.loose.length + p.deno.length + p.js.length > 0;
}

/** Everything the check reads, as files for the sandbox. */
export function typecheckFiles(input: ProjectFile[]): ProjectFile[] {
  const rows = norm(input);
  return [...selectSandboxFiles(rows), ...inlineScripts(rows)];
}

/** Reads tsc and `deno check` output into file:line issues. */
export function parseTypeErrors(text: string, prefix = ""): BuildCheckIssue[] {
  const issues: BuildCheckIssue[] = [];
  const at = (p: string) => (prefix ? `${prefix}/` : "") + p.replace(/^\.\//, "").replace(/\.\d+\.inline\.jsx?$/, "");
  let pending: string | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const tsc = /^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/.exec(line);
    if (tsc) { issues.push({ file: at(tsc[1]!), line: Number(tsc[2]), message: `${tsc[3]} ${tsc[4]}` }); continue; }
    const config = /^error (TS\d+): (.+)$/.exec(line);
    if (config) { issues.push({ file: at("tsconfig.json"), line: 1, message: `${config[1]} ${config[2]}` }); continue; }
    const deno = /^(TS\d+) \[ERROR\]: (.+)$/.exec(line) ?? /^error: (?!Type checking failed|Found \d)()(.+)$/.exec(line);
    if (deno) { pending = `${deno[1]} ${deno[2]}`.trim(); continue; }
    const where = /^at file:\/\/\/home\/user\/app\/(.+?):(\d+)(?::\d+)?$/.exec(line);
    if (where && pending) { issues.push({ file: where[1]!, line: Number(where[2]), message: pending }); pending = null; }
  }
  return issues;
}

export type TypecheckPart = { name: string; prefix: string; code: number; out: string; error?: string };

export function readTypecheckResult(stdout: string): TypecheckPart[] | null {
  const i = stdout.lastIndexOf("@@TYPECHECK@@");
  if (i < 0) return null;
  try { return JSON.parse(stdout.slice(i + 13).trim().split("\n")[0]!) as TypecheckPart[]; } catch { return null; }
}

/** Joins every check into one answer; a check that could not run is never reported as passed. */
export function summarizeTypecheck(parts: TypecheckPart[], checked: number) {
  const issues: BuildCheckIssue[] = [];
  const blocked: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    if (p.error) { blocked.push(`${p.name}: ${p.error}`); continue; }
    // Backend functions belong to Deno; tsc cannot read their imports.
    const found = parseTypeErrors(p.out, p.prefix).filter((i) => p.name === "backend functions" || !/(^|\/)supabase\/functions\//.test(i.file));
    if (p.code !== 0 && !parseTypeErrors(p.out).length) blocked.push(`${p.name}: ${p.out.trim().slice(-400) || "stopped without a reason"}`);
    for (const i of found) {
      const key = `${i.file}:${i.line}:${i.message}`;
      if (!seen.has(key)) { seen.add(key); issues.push(i); }
    }
  }
  const files = `${checked} code file${checked === 1 ? "" : "s"}`;
  const note = blocked.length ? `Typecheck could not finish. ${blocked.join("\n")}` : issues.length ? "" : `Typecheck passed: ${files}, no errors.`;
  return { ran: !blocked.length, note, ...(issues.length || !blocked.length ? { result: { ok: !issues.length, checked, issues } } : {}) };
}

/** Python run in the sandbox. It installs whatever the check needs that the project lacks. */
export function typecheckScript(rows: ProjectFile[], root = "/home/user/app"): string {
  const enc = (v: unknown) => { let s = ""; for (const b of new TextEncoder().encode(JSON.stringify(v))) s += String.fromCharCode(b); return btoa(s); };
  const files = Object.fromEntries(typecheckFiles(rows).map((f) => [f.path, f.content]));
  return `import base64, json, os, re, subprocess
root = ${JSON.stringify(root)}
files = json.loads(base64.b64decode("${enc(files)}").decode("utf-8"))
plan = json.loads(base64.b64decode("${enc(planTypecheck(rows))}").decode("utf-8"))
for p, c in files.items():
    full = os.path.join(root, p)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, "w", encoding="utf-8").write(c)
env = {**os.environ, "NO_COLOR": "1", "CI": "1", "npm_config_update_notifier": "false"}
def run(args, cwd, t, extra={}):
    try:
        r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=t, env={**env, **extra})
        return r.returncode, (r.stdout or "") + (r.stderr or "")
    except subprocess.TimeoutExpired:
        return 124, "It took too long and was stopped."
    except FileNotFoundError as e:
        return 127, str(e)
NPM = ["npm", "install", "--no-audit", "--no-fund", "--ignore-scripts", "--legacy-peer-deps", "--loglevel=error"]
parts = []
def add(name, prefix, code, out, error=None):
    p = {"name": name, "prefix": prefix, "code": code, "out": out[:9000]}
    if error: p["error"] = error[-600:]
    parts.append(p)
tools = os.path.join(os.path.dirname(root), "typecheck-tools")
def tool(pkg, bin):
    path = os.path.join(tools, "node_modules", ".bin", bin)
    if not os.path.exists(path):
        os.makedirs(tools, exist_ok=True)
        if not os.path.exists(os.path.join(tools, "package.json")): open(os.path.join(tools, "package.json"), "w").write("{}")
        code, out = run([a for a in NPM if a != "--ignore-scripts"] + [pkg], tools, 150)
        if code != 0 or not os.path.exists(path): return None, "could not install " + pkg + ". " + out[-300:]
    return path, None
def config(cwd, name, listed, js, extra={}):
    opts = {"strict": False, "noEmit": True, "jsx": "preserve" if js else "react-jsx", "module": "esnext", "moduleResolution": "bundler", "target": "esnext", "lib": ["esnext", "dom", "dom.iterable"], "skipLibCheck": True, "esModuleInterop": True, "resolveJsonModule": True, "allowJs": js, "checkJs": False, "noResolve": js, "moduleDetection": "force", "types": [] if js else None, "baseUrl": ".", "paths": {"@/*": ["./src/*"], "~/*": ["./src/*"]}, **extra}
    opts = {k: v for k, v in opts.items() if v is not None}
    json.dump({"compilerOptions": opts, **listed}, open(os.path.join(cwd, name), "w"))
    return name
def imports(paths):
    found = set()
    for p in paths:
        for a, b in re.findall(r"""(?:from|import)\\s*["']([^"'./][^"']*)["']|(?:import|require)\\(\\s*["']([^"'./][^"']*)["']\\s*\\)""", files.get(p, "")):
            s = a or b
            if re.match(r"^(@/|~/|#|node:|https?:|npm:|jsr:|virtual:)", s): continue
            found.add("/".join(s.split("/")[:2]) if s.startswith("@") else s.split("/")[0])
    return found
BUILTIN = {"fs", "path", "os", "http", "https", "crypto", "url", "util", "stream", "events", "child_process", "buffer", "zlib", "net", "assert", "process", "querystring", "readline", "tls", "dns", "worker_threads"}
def helpers(cwd, deps, used):
    """Type packages the check needs and the project does not list."""
    want = []
    def major(n): 
        m = re.search(r"\\d+", str(deps.get(n, "")))
        return m.group(0) if m else "latest"
    if "react" in deps and "@types/react" not in deps: want.append("@types/react@" + major("react"))
    if "react-dom" in deps and "@types/react-dom" not in deps: want.append("@types/react-dom@" + major("react-dom"))
    if "@types/node" not in deps and (used & BUILTIN or any("process." in c or '"node:' in c or "'node:" in c for p, c in files.items() if re.search(r"\\.[mc]?tsx?$", p))): want.append("@types/node@22")
    if "typescript" not in deps: want.append("typescript@5")
    return want
def check(cwd, prefix, name, cfg):
    tsc = None
    d = cwd
    while len(d) >= len(root):
        if os.path.exists(os.path.join(d, "node_modules", ".bin", "tsc")): tsc = os.path.join(d, "node_modules", ".bin", "tsc"); break
        d = os.path.dirname(d)
    if not tsc:
        tsc, err = tool("typescript@5", "tsc")
        if err: return add(name, prefix, 1, "", err)
    code, out = run([tsc, "--noEmit", "--pretty", "false", "-p", cfg], cwd, 150)
    add(name, prefix, code, out)
def loads(path):
    try: return json.loads(re.sub(r",(\\s*[}\\]])", r"\\1", re.sub(r"^\\s*//.*$|/\\*[\\s\\S]*?\\*/", "", open(path, encoding="utf-8").read(), flags=re.M)))
    except Exception: return {}
for prefix in sorted(plan["packages"], key=len):
    cwd = os.path.join(root, prefix) if prefix else root
    name = prefix or "app"
    pkg = loads(os.path.join(cwd, "package.json"))
    deps = {**pkg.get("dependencies", {}), **pkg.get("devDependencies", {})}
    inside = [p for p in files if (not prefix or p.startswith(prefix + "/")) and re.search(r"\\.[mc]?tsx?$", p) and "supabase/functions/" not in p]
    if not (prefix and pkg.get("name") and os.path.isdir(os.path.join(root, "node_modules", pkg["name"]))):
        code, out = run(NPM, cwd, 200)
        if code != 0:
            add(name, prefix, 1, "", "the project's packages could not be installed. " + out); continue
    more = helpers(cwd, deps, imports(inside))
    if more:
        code, out = run(NPM + ["--no-save"] + more, cwd, 120)
        if code != 0:
            add(name, prefix, 1, "", "the typecheck packages could not be installed. " + out); continue
    main = "tsconfig.app.json" if os.path.exists(os.path.join(cwd, "tsconfig.app.json")) else "tsconfig.json"
    cfgs = [main] if os.path.exists(os.path.join(cwd, main)) else []
    if cfgs == ["tsconfig.json"]:
        t = loads(os.path.join(cwd, main))
        if t.get("references") and not t.get("files") and not t.get("include"):
            refs = [r.get("path", "") for r in t["references"]]
            cfgs = [r if r.endswith(".json") else r + "/tsconfig.json" for r in refs if r] or cfgs
    own = {"include": ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"], "exclude": ["node_modules", "dist", "build", "**/supabase/functions"]}
    if not cfgs: cfgs = [config(cwd, "tsconfig.codehaven.json", own, False, {"types": ["vite/client"]} if "vite" in deps else {})]
    before = len(parts)
    for cfg in cfgs: check(cwd, prefix, name, cfg)
    if any("TS18003" in p["out"] for p in parts[before:]):
        del parts[before:]
        check(cwd, prefix, name, config(cwd, "tsconfig.codehaven.json", own, False))
if plan["loose"]:
    used = sorted(imports(plan["loose"]) - BUILTIN)
    deps = {n: "latest" for n in used}
    base = root
    if not os.path.exists(os.path.join(base, "package.json")): json.dump({"private": True, "dependencies": deps}, open(os.path.join(base, "package.json"), "w"))
    code, out = run(NPM + ["--no-save"] + helpers(base, deps, imports(plan["loose"])), base, 200)
    if code != 0: add("app", "", 1, "", "the packages this code uses could not be installed. " + out)
    else: check(base, "", "app", config(base, "tsconfig.codehaven-loose.json", {"files": plan["loose"]}, False))
js = [p for p in plan["js"] if p in files]
if js: check(root, "", "pages and scripts", config(root, "tsconfig.codehaven-js.json", {"files": js}, True))
deno = [p for p in plan["deno"] if p in files]
if deno:
    bin, err = tool("deno@2", "deno")
    if err: add("backend functions", "", 1, "", err)
    else:
        groups = {}
        for p in deno:
            d = os.path.dirname(p); cfg = ""
            while d:
                hit = next((os.path.join(d, n) for n in ("deno.json", "deno.jsonc") if os.path.join(d, n) in files), "")
                if hit: cfg = hit; break
                d = os.path.dirname(d)
            groups.setdefault(cfg, []).append(p)
        fallback = os.path.join(tools, "deno.json")
        # strict off: only mistakes that break the function are reported, not missing annotations.
        json.dump({"compilerOptions": {"strict": False}}, open(fallback, "w"))
        maps = [p for p in files if re.search(r"supabase/functions/import_map\\.json$", p)]
        for cfg, group in groups.items():
            args = [bin, "check", "--quiet", "--no-lock", "--node-modules-dir=none", "--config", os.path.join(root, cfg) if cfg else fallback]
            if not cfg and maps: args += ["--import-map", os.path.join(root, maps[0])]
            denv = {"DENO_NO_PACKAGE_JSON": "1", "DENO_NO_UPDATE_CHECK": "1"}
            code, out = run(args + ["./" + p for p in group], root, 170, denv)
            # One unreadable file stops the whole run, so the others are checked on their own.
            if code not in (0, 124) and len(group) > 1 and not re.search(r"TS\\d+ \\[ERROR\\]", out):
                out = "\\n".join(run(args + ["./" + p], root, 60, denv)[1] for p in group[:25])
            add("backend functions", "", code, out.replace("file://" + root, "file:///home/user/app"))
print("@@TYPECHECK@@" + json.dumps(parts))
`;
}
