// Serena (https://github.com/oraios/serena) semantic code intelligence, run inside the
// existing E2B sandbox infrastructure as a local MCP server (no external API key).
// One sandbox per agent task, reused for every Serena call in that task; files are
// re-synced before each call. Serena is read-only here: edits still go through the
// project file store so checkpoints, Morph validation and the preview stay authoritative.
import type { E2BSandbox } from "./integration-keys.server";
import { isSensitivePath } from "./telemetry-redact";

const PORT = 9121;
const ROOT = "/home/user/proj";
const SERENA_SOURCE = "git+https://github.com/oraios/serena";
export const SERENA_LANG_EXT = /\.(m?[jt]sx?|py|go|rs|java|kt|rb|php|cs|c|cc|cpp|h|hpp|swift|dart|lua|ex|exs|scala|vue|svelte)$/i;

type FileRow = { path: string; content: string };

export function serenaEligible(path: string, content: string) {
  return SERENA_LANG_EXT.test(path) && !content.startsWith("data:") && !isSensitivePath(path) && !/(^|\/)(node_modules|\.code-haven-build)\//.test(path);
}

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

export function createSerenaSession(projectId: string) {
  let sb: E2BSandbox | null = null;
  let sessionId: string | null = null;
  let failed: string | null = null;
  let rpcId = 1;
  const synced = new Map<string, number>();
  const keys = () => import("./integration-keys.server");

  async function rows(): Promise<FileRow[]> {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readAllProjectFiles } = await import("./project-files");
    return (await readAllProjectFiles<FileRow>(supabaseAdmin, projectId)).filter((r) => serenaEligible(r.path, r.content));
  }

  async function sync(box: E2BSandbox) {
    const files = await rows();
    const live = new Set(files.map((f) => f.path));
    const write = files.filter((f) => synced.get(f.path) !== hash(f.content));
    const remove = [...synced.keys()].filter((p) => !live.has(p));
    if (!write.length && !remove.length) return;
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify({ write: write.map((f) => [f.path, f.content]), remove }))));
    const code = `import json,base64,os\nd=json.loads(base64.b64decode("${payload}").decode())\nfor p,c in d["write"]:\n  f=os.path.join("${ROOT}",p)\n  os.makedirs(os.path.dirname(f),exist_ok=True)\n  open(f,"w").write(c)\nfor p in d["remove"]:\n  try: os.remove(os.path.join("${ROOT}",p))\n  except FileNotFoundError: pass\nprint("SYNC_OK")`;
    const r = await (await keys()).e2bExecute(box, code, { timeoutSec: 120 });
    if (!r.ok || !r.stdout.includes("SYNC_OK")) throw new Error("Could not sync files to the Serena sandbox");
    for (const f of write) synced.set(f.path, hash(f.content));
    for (const p of remove) synced.delete(p);
  }

  function mcpUrl(box: E2BSandbox) { return `${box.host.replace(/^https:\/\/49999-/, `https://${PORT}-`)}/mcp`; }

  async function rpc(box: E2BSandbox, method: string, params: unknown, notify = false) {
    const res = await fetch(mcpUrl(box), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(sessionId ? { "mcp-session-id": sessionId } : {}) },
      body: JSON.stringify(notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: rpcId++, method, params }),
      signal: AbortSignal.timeout(120_000),
    });
    const sid = res.headers.get("mcp-session-id");
    if (sid) sessionId = sid;
    if (notify) return null;
    const text = await res.text();
    if (!res.ok) throw new Error(`Serena ${res.status}`);
    const json = text.trim().startsWith("{") ? text : text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop() ?? "{}";
    const msg = JSON.parse(json) as { result?: any; error?: { message?: string } };
    if (msg.error) throw new Error(msg.error.message || "Serena error");
    return msg.result;
  }

  async function start(): Promise<E2BSandbox> {
    if (failed) throw new Error(failed);
    if (sb) { await (await keys()).e2bExtend(sb, 900); return sb; }
    const k = await keys();
    const created = await k.e2bCreateSandbox(900);
    if (!created.ok) throw new Error(created.error);
    const box = created.sandbox;
    await sync(box);
    const boot = `import subprocess,time,urllib.request,os\nsubprocess.run(["pip","install","-q","uv"],check=False)\nlog=open("/tmp/serena.log","w")\nsubprocess.Popen(["uvx","--from","${SERENA_SOURCE}","serena","start-mcp-server","--project","${ROOT}","--transport","streamable-http","--port","${PORT}","--host","0.0.0.0","--context","ide-assistant","--enable-web-dashboard","false"],stdout=log,stderr=log,cwd="${ROOT}")\nok=False\nfor i in range(150):\n  try:\n    urllib.request.urlopen("http://127.0.0.1:${PORT}/mcp",timeout=2)\n    ok=True;break\n  except Exception as e:\n    if hasattr(e,"code"): ok=True;break\n    time.sleep(2)\nprint("SERENA_UP" if ok else "SERENA_DOWN "+open("/tmp/serena.log").read()[-600:])`;
    const r = await k.e2bExecute(box, boot, { timeoutSec: 360 });
    if (!r.ok || !r.stdout.includes("SERENA_UP")) { await k.e2bKill(box); throw new Error(`Serena did not start${r.ok ? `: ${r.stdout.slice(-300)}` : ""}`); }
    await rpc(box, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "CodeHaven", version: "1.0" } });
    await rpc(box, "notifications/initialized", {}, true);
    sb = box;
    return box;
  }

  /** Calls a Serena MCP tool. On any failure the session is marked failed so callers fall back. */
  async function call(name: string, args: Record<string, unknown>): Promise<string> {
    try {
      const box = await start();
      await sync(box);
      const result = await rpc(box, "tools/call", { name, arguments: args });
      const text = (result?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("\n");
      return text.slice(0, 20_000) || "(no results)";
    } catch (e) {
      failed = e instanceof Error ? e.message : "Serena unavailable";
      throw new Error(failed);
    }
  }

  async function close() { if (sb) await (await keys()).e2bKill(sb); sb = null; }

  return { call, close, get failed() { return failed; } };
}
export type SerenaSession = ReturnType<typeof createSerenaSession>;
