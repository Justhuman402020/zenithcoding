import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const idInput = z.object({ projectId: z.string().uuid() });

/** Is a token saved, and which Supabase projects does it see? */
export const getSupabaseAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const s = await import("./supabase-account.server");
    const token = await s.loadAccessToken();
    if (!token) return { hasToken: false, projects: [], orgs: [], error: null as string | null };
    try {
      const [projects, orgs] = await Promise.all([s.listProjects(token), s.mgmt<any[]>(token, "/organizations")]);
      return { hasToken: true, projects, orgs: (orgs ?? []).map((o) => ({ id: o.id as string, name: o.name as string })), error: null };
    } catch (e) {
      return { hasToken: true, projects: [], orgs: [], error: e instanceof Error ? e.message : "Could not reach Supabase." };
    }
  });

/** Tests the token by listing projects; saves only if that works. */
export const saveSupabaseToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { token: string }) => z.object({ token: z.string().trim().min(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./supabase-account.server");
    try { await s.listProjects(data.token); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Token test failed." }; }
    await s.storeAccessToken(data.token, context.userId);
    return { ok: true, error: null };
  });

/** Connects one Supabase project to this Code Haven project: reads its keys, tests them, saves. */
export const connectSupabaseProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; ref: string }) => idInput.extend({ ref: z.string().regex(/^[a-z0-9]{20}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { assertOwnsProject } = await import("./project-secrets.server");
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const s = await import("./supabase-account.server");
    const token = await s.loadAccessToken();
    if (!token) return { ok: false, waiting: false, error: "Save your Supabase token first." };
    const p = (await s.listProjects(token)).find((x) => x.ref === data.ref);
    if (!p) return { ok: false, waiting: false, error: "That Supabase project was not found." };
    if (p.status !== "ACTIVE_HEALTHY") return { ok: false, waiting: /COMING_UP|RESTORING|UNKNOWN/i.test(p.status), error: `Supabase project is ${p.status.toLowerCase().replace(/_/g, " ")}.` };
    const k = await s.projectKeys(token, data.ref);
    if (!k.anonKey || !k.serviceKey) return { ok: false, waiting: true, error: "Supabase has not made the keys yet." };
    const { testAndStoreBackend } = await import("./project-backend.server");
    const err = await testAndStoreBackend({ projectId: data.projectId, userId: context.userId, url: k.url, anonKey: k.anonKey, serviceKey: k.serviceKey, accessToken: token });
    return err ? { ok: false, waiting: false, error: err } : { ok: true, waiting: false, error: null };
  });

/** Creates a free Supabase project; the card then keeps calling connect until it is ready. */
export const createSupabaseProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { projectId: string; name: string; orgId: string; region: string }) =>
    idInput.extend({ name: z.string().trim().min(1).max(60), orgId: z.string().min(1), region: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { assertOwnsProject } = await import("./project-secrets.server");
    await assertOwnsProject(context.supabase, context.userId, data.projectId);
    const s = await import("./supabase-account.server");
    const token = await s.loadAccessToken();
    if (!token) return { ok: false, ref: null, error: "Save your Supabase token first." };
    if (s.freeLimitReached(await s.listProjects(token), data.orgId))
      return { ok: false, ref: null, error: "This Supabase organization already has 2 active projects, the free limit. Pause one in Supabase, or pick an existing project." };
    const pass = crypto.randomUUID() + crypto.randomUUID();
    try {
      const p = await s.mgmt<any>(token, "/projects", { method: "POST", body: JSON.stringify({ name: data.name, organization_id: data.orgId, region: data.region, db_pass: pass, plan: "free" }) });
      return { ok: true, ref: (p.id ?? p.ref) as string, error: null };
    } catch (e) {
      return { ok: false, ref: null, error: e instanceof Error ? e.message : "Could not create the project." };
    }
  });
