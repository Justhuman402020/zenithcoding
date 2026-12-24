// Owner's Supabase access token: lists, connects and creates Supabase projects through the Management API.
const API = "https://api.supabase.com/v1";
const SERVICE = "supabase_management";

export type SbProject = { ref: string; name: string; region: string; status: string; orgId: string };

export async function loadAccessToken(): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { decryptSecret } = await import("./secrets-crypto.server");
  const { data } = await supabaseAdmin.from("platform_integration_keys").select("value_encrypted").eq("service", SERVICE).eq("field", "access_token").maybeSingle();
  if (!data?.value_encrypted) return process.env.SB_MAIN_ACCESS_TOKEN?.trim() || null;
  try { return await decryptSecret(data.value_encrypted); } catch { return null; }
}

export async function storeAccessToken(token: string, userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptSecret } = await import("./secrets-crypto.server");
  await supabaseAdmin.from("platform_integration_keys").delete().eq("service", SERVICE).eq("field", "access_token");
  const { error } = await supabaseAdmin.from("platform_integration_keys").insert({ service: SERVICE, field: "access_token", value_encrypted: await encryptSecret(token), updated_by: userId });
  if (error) throw new Error("Could not save the token.");
}

export async function mgmt<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (res.status === 401) throw new Error("Supabase rejected the token. Make a new one and save it again.");
  if (!res.ok) throw new Error(`Supabase answered ${res.status}: ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

export async function listProjects(token: string): Promise<SbProject[]> {
  const rows = await mgmt<any[]>(token, "/projects");
  return (rows ?? []).map((p) => ({ ref: p.id ?? p.ref, name: p.name, region: p.region, status: p.status, orgId: p.organization_id }));
}

/** Free plan allows 2 active projects per organization. */
export function freeLimitReached(projects: SbProject[], orgId: string) {
  return projects.filter((p) => p.orgId === orgId && !/INACTIVE|PAUSED|REMOVED/i.test(p.status)).length >= 2;
}

export async function projectKeys(token: string, ref: string) {
  const keys = await mgmt<any[]>(token, `/projects/${ref}/api-keys?reveal=true`);
  const pick = (names: string[], types: string[]) => keys.find((k) => names.includes(k.name) || types.includes(k.type))?.api_key as string | undefined;
  return { url: `https://${ref}.supabase.co`, anonKey: pick(["anon"], ["publishable"]), serviceKey: pick(["service_role"], ["secret"]) };
}
