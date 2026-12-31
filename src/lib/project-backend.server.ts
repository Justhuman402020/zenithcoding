// Reads a project's connected backend (signup/login/data) from its encrypted secrets.
export async function loadProjectBackend(
  projectId: string,
): Promise<{ url: string; anonKey: string; hasServiceKey: boolean } | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decryptSecret } = await import("./secrets-crypto.server");
    const { data } = await supabaseAdmin
      .from("project_secrets")
      .select("key, value_encrypted")
      .eq("project_id", projectId)
      .in("key", ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
    const rows = data ?? [];
    const get = async (k: string) => {
      const r = rows.find((x) => x.key === k);
      return r ? await decryptSecret(r.value_encrypted) : null;
    };
    const url = await get("VITE_SUPABASE_URL");
    const anonKey = await get("VITE_SUPABASE_ANON_KEY");
    if (!url || !anonKey || isPrivateKey(anonKey)) return null;
    return { url, anonKey, hasServiceKey: rows.some((r) => r.key === "SUPABASE_SERVICE_ROLE_KEY") };
  } catch {
    return null;
  }
}

/** A "public" key that is really a private (service_role / secret) key must never reach a page. */
export function isPrivateKey(key: string) {
  if (/^sb_secret_/.test(key)) return true;
  const part = key.split(".")[1];
  if (!part) return false;
  try {
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return json?.role === "service_role";
  } catch { return false; }
}

/** Tests public and private keys for real, then saves them (and the access token) to the project. Returns an error or null. */
export async function testAndStoreBackend(a: { projectId: string; userId: string; url: string; anonKey: string; serviceKey: string; accessToken?: string }) {
  if (isPrivateKey(a.anonKey)) return "Public key failed — that is a private key.";
  const h = (k: string) => ({ apikey: k, ...(k.startsWith("sb_") ? {} : { Authorization: `Bearer ${k}` }) });
  const r1 = await fetch(`${a.url}/auth/v1/settings`, { headers: h(a.anonKey), signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r1?.ok) return `Public key failed — Supabase answered ${r1?.status ?? "nothing"}.`;
  const r2 = await fetch(`${a.url}/rest/v1/`, { headers: h(a.serviceKey), signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r2?.ok) return `Private key failed — Supabase answered ${r2?.status ?? "nothing"}.`;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptSecret } = await import("./secrets-crypto.server");
  const now = new Date().toISOString();
  const rows = [
    { key: "VITE_SUPABASE_URL", value: a.url, expose_to_client: true, description: "Backend address for signup, login and data" },
    { key: "VITE_SUPABASE_ANON_KEY", value: a.anonKey, expose_to_client: true, description: "Public backend key used by the site" },
    { key: "SUPABASE_SERVICE_ROLE_KEY", value: a.serviceKey, expose_to_client: false, description: "Private backend key (server only)" },
    ...(a.accessToken ? [{ key: "SUPABASE_ACCESS_TOKEN", value: a.accessToken, expose_to_client: false, description: "Lets the agent run database setup" }] : []),
  ];
  for (const r of rows) {
    const { error } = await supabaseAdmin.from("project_secrets").upsert({ project_id: a.projectId, user_id: a.userId, key: r.key, value_encrypted: await encryptSecret(r.value), expose_to_client: r.expose_to_client, description: r.description, tested_at: now }, { onConflict: "project_id,key" });
    if (error) return "Could not save the details.";
  }
  await supabaseAdmin.from("projects").update({ backend_setup: "connected" }).eq("id", a.projectId);
  // Keys saved before Supabase was connected go in now; ones already there are never replaced.
  await (await import("./supabase-keys.server")).syncKeysToSupabase(a.projectId, undefined, true);
  return null;
}
