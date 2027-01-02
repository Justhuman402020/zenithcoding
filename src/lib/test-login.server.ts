// Signs the agent's browser in as one throwaway test account, without a password or a token ever reaching the model.
import { projectSecret } from "./supabase-keys.server";

const EMAIL = "wizard-browser-test@example.com";

export type TestLogin = { key: string; value: string; secrets: string[]; userId: string };

/** Only when the owner said yes to a test account in this project. */
async function allowed(projectId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as any).from("agent_questions").select("answer").eq("project_id", projectId).eq("status", "answered").ilike("question", "%test account%").order("created_at", { ascending: false }).limit(1);
  return /^\s*yes/i.test(String(data?.[0]?.answer ?? ""));
}

export async function createTestLogin(projectId: string): Promise<TestLogin | { error: string }> {
  if (!(await allowed(projectId))) return { error: 'Ask the owner first with ask_question: "May I use a test account?" (options "Yes, use a test account" / "No").' };
  const [url, anon, service] = await Promise.all([
    projectSecret(projectId, ["VITE_SUPABASE_URL", "SUPABASE_URL"]), projectSecret(projectId, ["VITE_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"]), projectSecret(projectId, ["SUPABASE_SERVICE_ROLE_KEY"]),
  ]);
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url ?? "")?.[1];
  if (!ref || !anon || !service) return { error: "This project has no connected backend with a private key, so a test sign-in can't be made." };
  const post = (path: string, key: string, body: unknown) => fetch(`https://${ref}.supabase.co/auth/v1/${path}`, {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  // "Already exists" is fine. Nothing is emailed by either call.
  await post("admin/users", service, { email: EMAIL, email_confirm: true, user_metadata: { test_account: true } });
  const link = await post("admin/generate_link", service, { type: "magiclink", email: EMAIL });
  const hash = (await link.json().catch(() => null))?.hashed_token;
  if (!hash) return { error: `The backend refused a test sign-in (${link.status}).` };
  const res = await post("verify", anon, { type: "magiclink", token_hash: hash });
  const session = await res.json().catch(() => null);
  if (!res.ok || !session?.access_token) return { error: `The test sign-in did not finish (${res.status}).` };
  return { key: `sb-${ref}-auth-token`, value: JSON.stringify(session), secrets: [session.access_token, session.refresh_token], userId: session.user.id };
}
