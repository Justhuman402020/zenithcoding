// Moves a project's saved keys into its own Supabase, and puts its functions live. Values never reach a model.
import { functionBundle, functionEnvNames, isSyncableKey, redactKeys } from "./key-policy";

const API = "https://api.supabase.com/v1";
type Conn = { ref: string; token: string };
export type SyncResult = { status: "saved" | "skipped" | "not_connected" | "failed"; names: string[]; error?: string };

async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }

export async function readProjectSecrets(projectId: string, names?: string[]) {
  const { decryptSecret } = await import("./secrets-crypto.server");
  let q = (await admin()).from("project_secrets").select("key,value_encrypted,expose_to_client").eq("project_id", projectId);
  if (names) q = q.in("key", names);
  const { data, error } = await q;
  if (error) throw new Error("Could not read the saved keys.");
  const out: { key: string; value: string; exposed: boolean }[] = [];
  for (const r of data ?? []) {
    try { out.push({ key: r.key, value: await decryptSecret(r.value_encrypted), exposed: r.expose_to_client }); } catch { /* unreadable row */ }
  }
  return out;
}

export async function projectSecret(projectId: string, keys: string[]) {
  const rows = await readProjectSecrets(projectId, keys);
  return keys.map((k) => rows.find((r) => r.key === k)?.value).find(Boolean) ?? null;
}

/** Private values only, for scrubbing tool output. */
export async function secretValues(projectId: string) {
  return (await readProjectSecrets(projectId)).filter((r) => !r.exposed).map((r) => r.value);
}

async function connection(projectId: string): Promise<Conn | null> {
  const url = await projectSecret(projectId, ["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  const ref = url ? /https?:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url)?.[1] : null;
  if (!ref) return null;
  const token = (await projectSecret(projectId, ["SUPABASE_ACCESS_TOKEN"])) ?? (await (await import("./supabase-account.server")).loadAccessToken());
  return token ? { ref, token } : null;
}

async function call(c: Conn, method: string, path: string, body?: unknown) {
  const form = body instanceof FormData ? body : null;
  const res = await fetch(`${API}/projects/${c.ref}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${c.token}`, ...(form || body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: form ?? JSON.stringify(body) }),
    signal: AbortSignal.timeout(form ? 90_000 : 20_000),
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, text: "Supabase did not answer in time." };
  return { ok: res.ok, status: res.status, text: await res.text() };
}

async function remoteNames(c: Conn) {
  const r = await call(c, "GET", "secrets");
  if (!r.ok) return null;
  try { return (JSON.parse(r.text) as { name: string }[]).map((s) => s.name); } catch { return null; }
}

/** Copies saved keys into the project's Supabase function secrets. onlyMissing never replaces one already there. */
export async function syncKeysToSupabase(projectId: string, names?: string[], onlyMissing = false): Promise<SyncResult> {
  try {
    let rows = (await readProjectSecrets(projectId, names)).filter((r) => isSyncableKey(r.key, r.exposed));
    if (!rows.length) return { status: "skipped", names: [] };
    const c = await connection(projectId);
    if (!c) return { status: "not_connected", names: [] };
    if (onlyMissing) {
      const there = await remoteNames(c);
      if (!there) return { status: "failed", names: [], error: "Could not read the names already saved in Supabase." };
      rows = rows.filter((r) => !there.includes(r.key));
      if (!rows.length) return { status: "skipped", names: [] };
    }
    const done: string[] = [];
    for (let i = 0; i < rows.length; i += 100) {
      const part = rows.slice(i, i + 100);
      const r = await call(c, "POST", "secrets", part.map((x) => ({ name: x.key, value: x.value })));
      if (!r.ok) return { status: "failed", names: done, error: redactKeys(`Supabase answered ${r.status || "nothing"}: ${r.text.slice(0, 300)}`, rows.map((x) => x.value)) };
      done.push(...part.map((x) => x.key));
    }
    return { status: "saved", names: done };
  } catch (e) { return { status: "failed", names: [], error: e instanceof Error ? e.message : "Could not reach Supabase." }; }
}

/** Deletes function secrets by name and re-reads the list, so "deleted" is only said when it is true. */
export async function deleteSupabaseKeys(projectId: string, names: string[]): Promise<{ status: "deleted" | "not_there" | "not_connected" | "failed"; error?: string }> {
  const c = await connection(projectId);
  if (!c) return { status: "not_connected" };
  const before = await remoteNames(c);
  if (!before) return { status: "failed", error: "Could not read the keys saved in Supabase." };
  const hit = names.filter((n) => before.includes(n));
  if (!hit.length) return { status: "not_there" };
  const r = await call(c, "DELETE", "secrets", hit);
  if (!r.ok) return { status: "failed", error: `Supabase answered ${r.status || "nothing"}: ${redactKeys(r.text.slice(0, 300))}` };
  const after = await remoteNames(c);
  if (!after || hit.some((n) => after.includes(n))) return { status: "failed", error: "Supabase accepted the request but the key is still listed." };
  return { status: "deleted" };
}

/** Puts one function from the project's files live, with the saved keys its code reads. */
export async function deployFunction(projectId: string, slug: string, verifyJwt?: boolean) {
  const c = await connection(projectId);
  if (!c) return { ok: false as const, error: "No Supabase connected. Use list_supabase_projects then connect_supabase_project." };
  const { readAllProjectFiles } = await import("./project-files");
  const files = await readAllProjectFiles<{ path: string; content: string }>(await admin(), projectId);
  const b = functionBundle(files, slug);
  if ("error" in b) return { ok: false as const, error: b.error };
  let jwt = verifyJwt ?? b.verifyJwt;
  if (jwt === undefined) {
    // Keep the live setting; a new function starts protected.
    const live = await call(c, "GET", `functions/${slug}`);
    try { jwt = live.ok ? JSON.parse(live.text).verify_jwt !== false : true; } catch { jwt = true; }
  }
  const needs = functionEnvNames(b.files.map((f) => f.content));
  const synced = needs.length ? await syncKeysToSupabase(projectId, needs, true) : null;
  const form = new FormData();
  form.append("metadata", JSON.stringify({ name: slug, entrypoint_path: b.entry, verify_jwt: jwt, ...(b.importMap ? { import_map_path: b.importMap } : {}) }));
  for (const f of b.files) form.append("file", new File([f.content], f.path, { type: "application/typescript" }), f.path);
  const r = await call(c, "POST", `functions/deploy?slug=${encodeURIComponent(slug)}`, form);
  if (!r.ok) return { ok: false as const, error: `Supabase answered ${r.status || "nothing"}: ${redactKeys(r.text.slice(0, 1200))}` };
  let version: number | null = null;
  try { version = Number(JSON.parse(r.text).version) || null; } catch { /* no body */ }
  const there = needs.length ? await remoteNames(c) : [];
  return {
    ok: true as const, live: slug, version, verify_jwt: jwt, files: b.files.map((f) => f.path),
    keys_copied: synced?.names ?? [],
    missing_keys: there ? needs.filter((n) => !there.includes(n)) : null,
  };
}
