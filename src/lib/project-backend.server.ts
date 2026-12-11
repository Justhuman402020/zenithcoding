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
