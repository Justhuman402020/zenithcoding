import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { CaptureManifest, LoginField, LoginProbe, RecloneStatus, RecloneStep } from "./reclone-policy";
import type { RecloneTaskRow } from "./reclone.server";

const task = z.object({ taskId: z.string().uuid() });
type Probe = { fields: LoginField[]; hint: string; alert: string; signOut: boolean; captcha: boolean };
type ViewTask = { id: string; site_url: string; status: RecloneStatus; login_fields: LoginField[]; hint: string | null; steps: RecloneStep[]; error: string | null; brief: string | null; pages: number; assets: number; failed: Array<{ url: string; reason: string }>; skipped: Array<{ url: string; reason: string }> };

function view(t: { id: string; site_url: string; status: string; login_fields: unknown; hint: string | null; steps: unknown; error: string | null; brief: string | null; manifest: unknown }): ViewTask {
  const m = (t.manifest ?? {}) as Partial<CaptureManifest>;
  return {
    id: t.id, site_url: t.site_url, status: t.status as RecloneStatus, login_fields: (t.login_fields as LoginField[]) ?? [], hint: t.hint,
    steps: (t.steps as RecloneStep[]) ?? [], error: t.error, brief: t.brief,
    pages: m.pages?.length ?? 0, assets: m.items?.filter((i) => i.kind === "asset").length ?? 0,
    failed: [...(m.failed ?? []), ...(m.copyFailed ?? [])].slice(0, 200), skipped: (m.skipped ?? []).slice(0, 100),
  };
}

export const startReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ projectId: z.string().uuid(), url: z.string().min(3).max(2000), permission: z.literal(true) }).parse(d))
  .handler(async ({ data, context }) => {
    const { normalizeSiteUrl } = await import("./reclone-policy");
    const site = normalizeSiteUrl(data.url);
    if (!site.ok) throw new Error(site.error);
    const { data: row, error } = await context.supabase.from("reclone_tasks")
      .insert({ project_id: data.projectId, user_id: context.userId, site_url: site.url, steps: [{ at: new Date().toISOString(), text: `Reclone started for ${site.url}. You confirmed you own it or have permission.`, state: "info" }] })
      .select("id").single();
    if (error || !row) throw new Error("Could not start the reclone");
    return { taskId: row.id };
  });

export const getReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: row } = await context.supabase.from("reclone_tasks").select("*").eq("project_id", data.projectId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    return row ? view(row) : null;
  });

/** Applies a login probe to the task: what to ask next, or that the login is confirmed. */
async function applyProbe(t: RecloneTaskRow, probe: Probe, filled: LoginField["kind"][], urlChanged: boolean) {
  const { classifyLogin } = await import("./reclone-policy");
  const { updateTask } = await import("./reclone.server");
  const p: LoginProbe = { fields: probe.fields, captcha: probe.captcha, signOutVisible: probe.signOut, urlChanged, ...(probe.alert ? { alert: probe.alert } : {}), ...(probe.hint ? { hint: probe.hint } : {}) };
  if (!filled.length) {
    if (p.captcha) return updateTask(t, { status: "blocked", error: "The website is showing a CAPTCHA or human check. Code Haven cannot complete it and will not bypass it." }, [{ text: "Stopped: the website shows a human check", state: "error" }]);
    if (p.signOutVisible) return updateTask(t, { status: "logged_in", error: null, login_fields: [] }, [{ text: "Already signed in: a sign-out control is visible", state: "ok" }]);
    const fields = p.fields.filter((f) => f.kind !== "text" || p.fields.some((x) => x.kind === "password"));
    return updateTask(t, { status: "needs_login", login_fields: fields, error: null }, [{ text: fields.length ? `Found the sign-in form: ${fields.map((f) => f.label).join(", ")}` : "No sign-in form found on this page", state: "wait" }]);
  }
  const outcome = classifyLogin(p, filled);
  if (outcome.state === "logged_in") return updateTask(t, { status: "logged_in", login_fields: [], hint: null, error: null }, [{ text: `Logged in. ${outcome.evidence}`, state: "ok" }]);
  if (outcome.state === "needs_code") return updateTask(t, { status: "needs_code", login_fields: p.fields.filter((f) => f.kind === "code"), hint: outcome.hint || null, error: null }, [{ text: "The website asked for a verification code", state: "wait" }]);
  if (outcome.state === "needs_login") return updateTask(t, { status: "needs_login", login_fields: outcome.fields, error: null }, [{ text: `The website asked for the next sign-in step: ${outcome.fields.map((f) => f.label).join(", ")}`, state: "wait" }]);
  if (outcome.state === "blocked") return updateTask(t, { status: "blocked", error: outcome.reason }, [{ text: outcome.reason, state: "error" }]);
  return updateTask(t, { status: filled.includes("code") ? "needs_code" : "needs_login", login_fields: p.fields.length ? p.fields : (t.login_fields as LoginField[]), error: outcome.reason }, [{ text: `Not signed in: ${outcome.reason}`, state: "error" }]);
}

export const inspectReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const { siteBase, sameSite } = await import("./reclone-policy");
    const t = await s.loadTask(context.userId, data.taskId);
    await s.updateTask(t, { status: "inspecting", error: null }, [{ text: "Starting a private remote browser (E2B time is billed while it runs)", state: "info" }]);
    const r = await s.runOp<{ probe: Probe; host: string; url: string }>(t.id, "inspect", { url: t.site_url }, { create: true, timeoutSec: 420 });
    if (!r.ok) return view(await s.updateTask(t, { status: "failed", error: r.error ?? "Could not open the website" }, [{ text: r.error ?? "Could not open the website", state: "error" }]));
    await s.updateTask(t, {}, (r.steps ?? []).map((text) => ({ text, state: "ok" as const })));
    const base = siteBase(new URL(t.site_url).hostname);
    if (!sameSite(r.url, base) && !(t.login_host && sameSite(r.url, t.login_host))) {
      return view(await s.updateTask(t, { status: "other_domain", hint: r.host, login_fields: r.probe.fields, error: null }, [{ text: `The sign-in page is on a different website (${r.host}). Waiting for your approval before entering anything.`, state: "wait" }]));
    }
    return view(await applyProbe(t, r.probe, [], false));
  });

export const approveLoginHost = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const t = await s.loadTask(context.userId, data.taskId);
    if (t.status !== "other_domain" || !t.hint) throw new Error("Nothing is waiting for approval");
    return view(await s.updateTask(t, { status: "needs_login", login_host: t.hint, hint: null }, [{ text: `You allowed sign-in on ${t.hint}`, state: "ok" }]));
  });

export const submitReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.extend({ values: z.record(z.string().regex(/^f\d{1,2}$/), z.string().max(500)) }).parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const { siteBase } = await import("./reclone-policy");
    const t = await s.loadTask(context.userId, data.taskId);
    if (t.status !== "needs_login" && t.status !== "needs_code") throw new Error("Code Haven is not waiting for login details");
    const fields = (t.login_fields as LoginField[]) ?? [];
    const filled = Object.keys(data.values).map((ref) => fields.find((f) => f.ref === ref)?.kind).filter((k): k is LoginField["kind"] => Boolean(k));
    if (filled.length !== Object.keys(data.values).length || !filled.length) throw new Error("Those fields are no longer on the page. Start the sign-in again.");
    const allowed = [siteBase(new URL(t.site_url).hostname), ...(t.login_host ? [t.login_host] : [])];
    // Values go only to the sandbox browser; nothing below stores or logs them.
    const r = await s.runOp<{ probe?: Probe; otherDomain?: string; urlChanged?: boolean }>(t.id, "login", { allowed, values: data.values }, { timeoutSec: 90 });
    if (!r.ok) return view(await s.updateTask(t, { status: r.expired ? "failed" : t.status as RecloneStatus, error: r.error ?? "Sign-in failed" }, [{ text: r.error ?? "Sign-in failed", state: "error" }]));
    if (r.otherDomain) return view(await s.updateTask(t, { status: "other_domain", hint: r.otherDomain }, [{ text: `The form moved to ${r.otherDomain}. Nothing was entered; waiting for your approval.`, state: "wait" }]));
    if (r.error || !r.probe) return view(await s.updateTask(t, { error: r.error ?? "Sign-in failed" }, [{ text: r.error ?? "Sign-in failed", state: "error" }]));
    await s.updateTask(t, {}, (r.steps ?? []).map((text) => ({ text, state: "ok" as const })));
    return view(await applyProbe(t, r.probe, filled, Boolean(r.urlChanged)));
  });

export const skipReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const t = await s.loadTask(context.userId, data.taskId);
    if (t.status !== "needs_login") throw new Error("Nothing to skip");
    return view(await s.updateTask(t, { status: "logged_in", login_fields: [] }, [{ text: "Continuing without signing in: only public pages will be copied", state: "info" }]));
  });

export const captureReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.extend({ pages: z.array(z.string().max(2000)).max(40).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const p = await import("./reclone-policy");
    const t = await s.loadTask(context.userId, data.taskId);
    if (t.status !== "logged_in") throw new Error("Sign in first");
    const base = p.siteBase(new URL(t.site_url).hostname);
    const chosen = (data.pages ?? []).map((u) => { try { return new URL(u, t.site_url).toString(); } catch { return ""; } }).filter((u) => u && p.sameSite(u, base) && !p.unsafeLink(u));
    if (data.pages && !chosen.length) throw new Error("Enter at least one page address on this website");
    await s.updateTask(t, { status: "capturing", error: null }, [{ text: chosen.length ? `Copying ${chosen.length} chosen page${chosen.length === 1 ? "" : "s"}` : "Copying every page this account can reach (up to 40)", state: "info" }]);
    const r = await s.runOp<{ manifest: CaptureManifest }>(t.id, "capture", {
      base, start: chosen.length ? chosen : [t.site_url], maxPages: chosen.length || p.RECLONE_MAX_PAGES, budget: 330,
      unsafe: "(log-?out|sign-?out|logoff|delete|remove|destroy|unsubscribe|deactivate|cancel|checkout|purchase|\\bpay\\b|payment|billing/|order/new|reset|revoke|disconnect|transfer|withdraw)",
    }, { timeoutSec: 480 });
    if (!r.ok || !r.manifest) return view(await s.updateTask(t, { status: r.expired ? "failed" : "logged_in", error: r.error ?? "Copying failed" }, [{ text: r.error ?? "Copying failed", state: "error" }]));
    const manifest: CaptureManifest = { ...r.manifest, pages: r.manifest.pages.map((pg) => ({ ...pg, title: p.redactText(pg.title), text: p.redactText(pg.text) })) };
    return view(await s.updateTask(t, { status: "copying", manifest }, [...(r.steps ?? []).map((text) => ({ text, state: "ok" as const })), { text: "Saving the copied files into this project", state: "info" }]));
  });

export const copyReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.extend({ offset: z.number().int().min(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const p = await import("./reclone-policy");
    const { importedFileContent } = await import("./import-files");
    const t = await s.loadTask(context.userId, data.taskId);
    if (t.status !== "copying") throw new Error("Nothing is being copied");
    const m = t.manifest as CaptureManifest;
    const r = await s.runOp<{ items: Array<{ i: number; b64: string }>; next: number; total: number }>(t.id, "pull", { offset: data.offset }, { timeoutSec: 90 });
    if (!r.ok) return { ...view(await s.updateTask(t, { status: "failed", error: r.error ?? "Copying stopped" }, [{ text: r.error ?? "Copying stopped", state: "error" }])), next: data.offset, total: m.items.length };
    const pageIndex = new Map(m.items.filter((i) => i.kind === "page").map((i, n) => [i.file, n]));
    const rows = r.items.flatMap(({ i, b64 }) => {
      const item = m.items[i];
      if (!item) return [];
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const path = p.referencePath(item, pageIndex.get(item.file) ?? i);
      const content = item.kind === "page" ? p.scrubHtml(new TextDecoder().decode(bytes)) : importedFileContent(path, bytes);
      return [{ project_id: t.project_id, user_id: t.user_id, path, content }];
    });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const copyFailed = [...(m.copyFailed ?? [])];
    for (let i = 0; i < rows.length; i += 20) {
      const batch = rows.slice(i, i + 20);
      const { error } = await supabaseAdmin.from("files").upsert(batch, { onConflict: "project_id,path" });
      if (error) copyFailed.push(...batch.map((b) => ({ url: b.path, reason: "could not be saved" })));
    }
    const copied = (m.copied ?? 0) + rows.length - (copyFailed.length - (m.copyFailed?.length ?? 0));
    const done = r.next >= r.total;
    const next: CaptureManifest = { ...m, copied, copyFailed };
    if (!done) return { ...view(await s.updateTask(t, { manifest: next })), next: r.next, total: r.total };
    const index = m.items.map((item, i) => ({ kind: item.kind, url: item.url, type: item.type, size: item.size, path: p.referencePath(item, pageIndex.get(item.file) ?? i), ...(item.title ? { title: p.redactText(item.title) } : {}) }));
    await supabaseAdmin.from("files").upsert({ project_id: t.project_id, user_id: t.user_id, path: "reclone-reference/manifest.json", content: JSON.stringify({ site: t.site_url, copiedAt: new Date().toISOString(), note: "Browser-delivered pages and assets only. Server code, databases and private keys were not available.", items: index, notCaptured: [...m.failed, ...copyFailed], notFollowed: m.skipped }, null, 2) }, { onConflict: "project_id,path" });
    await s.closeSession(t.id);
    const brief = p.reclonePlanPrompt(t.site_url, next);
    return { ...view(await s.updateTask(t, { status: "captured", manifest: next, brief }, [
      { text: `Saved ${copied} files into reclone-reference/`, state: "ok" },
      { text: "Closed the remote browser and cleared the login session", state: "ok" },
    ])), next: r.next, total: r.total };
  });

export const markReclonePlanned = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const t = await s.loadTask(context.userId, data.taskId);
    if (t.status !== "captured") throw new Error("Nothing is ready to plan");
    return view(await s.updateTask(t, { status: "planned" }, [{ text: "Sent the cleaned summary to Cloudflare for planning. Approve the plan to start your build engine.", state: "ok" }]));
  });

export const stopReclone = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => task.parse(d))
  .handler(async ({ data, context }) => {
    const s = await import("./reclone.server");
    const t = await s.loadTask(context.userId, data.taskId);
    await s.closeSession(t.id);
    return view(await s.updateTask(t, { status: "stopped", login_fields: [] }, [{ text: "Stopped by you. The remote browser was closed and the login session cleared.", state: "info" }]));
  });

export type RecloneView = ViewTask;
