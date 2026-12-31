// Agent tools powered by the admin-saved integration keys.
import { tool } from "ai";
import { z } from "zod";
import type { TraceLogger } from "./trace.server";
import { redactKeys } from "./key-policy";
import { createKeyTools } from "./key-tools.server";
import { projectSecret, secretValues, syncKeysToSupabase } from "./supabase-keys.server";
import { e2bRunCode, neonCreateDatabase, tavilySearch, unsplashSearch } from "./integration-keys.server";

export function createIntegrationTools(opts: { projectId: string; userId: string; projectName: string; trace?: TraceLogger; ownerText?: string }) {
  const log = (phase: string, detail: Record<string, unknown>) => opts.trace?.log(phase, { detail });
  return {
    ...createKeyTools({ projectId: opts.projectId, userId: opts.userId, ownerText: opts.ownerText, log, isAdmin, runSql: runProjectSql }),
    web_search: tool({
      description: "Search the web and documentation (Tavily). Use for up-to-date library docs, APIs, or facts.",
      inputSchema: z.object({ query: z.string().min(2), maxResults: z.number().int().min(1).max(10).optional() }),
      execute: async ({ query, maxResults }) => {
        const r = await tavilySearch(query, maxResults ?? 5);
        log("tool.web_search", { query, ok: r.ok });
        return r;
      },
    }),
    search_images: tool({
      description:
        "Find high-resolution Unsplash photos. Use the returned url directly in <img src> and include the credit text somewhere visible.",
      inputSchema: z.object({ query: z.string().min(2), count: z.number().int().min(1).max(20).optional() }),
      execute: async ({ query, count }) => {
        const r = await unsplashSearch(query, count ?? 6);
        log("tool.search_images", { query, ok: r.ok });
        return r;
      },
    }),
    run_code: tool({
      description: "Run a short Python or JavaScript snippet in a safe cloud sandbox (E2B) and get its output.",
      inputSchema: z.object({ code: z.string().min(1).max(20000), language: z.enum(["python", "js"]).optional() }),
      execute: async ({ code, language }) => {
        const r = await e2bRunCode(code, language ?? "python");
        log("tool.run_code", { ok: r.ok });
        return r;
      },
    }),
    create_database: tool({
      description:
        "Create a Neon Postgres database for this project. Saves the connection string as the server-only project secret DATABASE_URL. Only call when the user wants a Postgres database.",
      inputSchema: z.object({}),
      execute: async () => {
        const r = await neonCreateDatabase(`forge-${opts.projectName}`);
        log("tool.create_database", { ok: r.ok });
        if (!r.ok) return r;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { encryptSecret } = await import("./secrets-crypto.server");
        await supabaseAdmin.from("project_secrets").upsert(
          {
            project_id: opts.projectId,
            user_id: opts.userId,
            key: "DATABASE_URL",
            value_encrypted: await encryptSecret(r.connectionUri),
            expose_to_client: false,
            description: "Neon Postgres database",
          },
          { onConflict: "project_id,key" },
        );
        return { ok: true, saved: "DATABASE_URL", neonProjectId: r.neonProjectId };
      },
    }),
    execute_sql: tool({
      description:
        "Run SQL (DDL like CREATE TABLE IF NOT EXISTS / ALTER TABLE / CREATE POLICY, or DML) on this project's connected Supabase database. Use it when a table is missing instead of telling the user to do it. Always enable RLS and add policies on new tables.",
      inputSchema: z.object({ sql: z.string().min(3).max(50000) }),
      execute: async ({ sql }) => {
        if (touchesSavedKeys(sql)) {
          log("tool.execute_sql", { ok: false, blocked: "saved_keys" });
          return { ok: false, error: "Blocked: saved key tables can't be changed with SQL. Use delete_key for a key the owner asked you to delete, or copy_key to copy one." };
        }
        const raw = await runProjectSql(opts.projectId, sql);
        // Rows can hold saved keys; the model never reads them.
        const r = JSON.parse(redactKeys(JSON.stringify(raw), await secretValues(opts.projectId))) as typeof raw;
        log("tool.execute_sql", { ok: r.ok });
        return r;
      },
    }),
    supabase_manage: tool({
      description:
        "Manage this project's connected Supabase through the Supabase Management API with the owner's main key: auth settings (config/auth), database info, edge functions (functions), storage (storage/buckets), logs, branches and more. path is relative to /v1/projects/{ref}/, e.g. \"config/auth\"; scope account reaches the whole account. Everything is allowed except deleting a Supabase project. Use execute_sql for SQL. Key values are shown as [hidden]. To delete keys use delete_key, to put a function live use deploy_edge_function, to copy keys use copy_key. When an endpoint takes a list instead of an object, put it in list_json.",
      inputSchema: z.object({
        method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
        path: z.string().min(1).max(300),
        body: z.record(z.string(), z.unknown()).optional(),
        list_json: z.string().max(100000).optional().describe("A JSON list as text, only for endpoints whose body is a list"),
        scope: z.enum(["project", "account"]).optional().describe("project (default): path under /v1/projects/{ref}/. account: path under /v1/, e.g. organizations or projects."),
      }),
      execute: async ({ method, path, body, list_json, scope }) => {
        let list: unknown[] | undefined;
        if (list_json) {
          try { const v = JSON.parse(list_json); if (Array.isArray(v)) list = v; } catch { /* answered below */ }
          if (!list) return { ok: false, error: 'list_json must be a JSON list, like ["a","b"].' };
        }
        const r = await supabaseManage(opts.projectId, method, path, list ?? body, scope ?? "project");
        log("tool.supabase_manage", { ok: r.ok, method, path: path.split("?")[0] });
        return r;
      },
    }),
    list_supabase_projects: tool({
      description: "List the Supabase projects in the owner's account (name, status, region, ref) and which one this project uses.",
      inputSchema: z.object({}),
      execute: async () => {
        const s = await import("./supabase-account.server");
        const token = await s.loadAccessToken();
        if (!token) return { ok: false, error: "No Supabase main key saved. The owner can add it in Admin → Backend connection." };
        const url = await projectSecret(opts.projectId, ["SUPABASE_URL", "VITE_SUPABASE_URL"]);
        const current = url ? /https?:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url)?.[1] ?? null : null;
        try { return { ok: true, current, projects: await s.listProjects(token) }; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Supabase unreachable" }; }
      },
    }),
    connect_supabase_project: tool({
      description: "Connect one of the owner's existing Supabase projects (by ref from list_supabase_projects) to this project: reads its keys, tests them and saves them. Only when this project has no working Supabase or the owner asked to switch.",
      inputSchema: z.object({ ref: z.string().regex(/^[a-z0-9]{20}$/) }),
      execute: async ({ ref }) => {
        const s = await import("./supabase-account.server");
        const token = await s.loadAccessToken();
        if (!token) return { ok: false, error: "No Supabase main key saved." };
        try {
          const k = await s.projectKeys(token, ref);
          if (!k.anonKey || !k.serviceKey) return { ok: false, error: "That project has no keys yet." };
          const { testAndStoreBackend } = await import("./project-backend.server");
          const err = await testAndStoreBackend({ projectId: opts.projectId, userId: opts.userId, url: k.url, anonKey: k.anonKey, serviceKey: k.serviceKey, accessToken: token });
          log("tool.connect_supabase_project", { ok: !err });
          return err ? { ok: false, error: err } : { ok: true, connected: k.url };
        } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Could not connect" }; }
      },
    }),
    power_site_chat: tool({
      description:
        "Give this site's own AI chat a working, safe backend. Use this (never attach_credential, a Worker or a provider call in site code) whenever the site's chat must answer: site code runs in the visitor's browser and can never hold a private key, and Workers in the project are not deployed by Code Haven. source 'brain' = a key saved in the admin Brain (credential_label from list_saved_credentials plus model; leave model out to get that key's model list). source 'cloudflare' = the owner's Cloudflare pool, only when the owner already switched it on for this project. It writes the ready connector file and returns exactly how to call it.",
      inputSchema: z.object({ source: z.enum(["brain", "cloudflare"]), credential_label: z.string().min(1).max(200).optional(), model: z.string().min(1).max(200).optional() }),
      execute: async ({ source, credential_label, model }) => {
        const ai = await import("./project-ai.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        if (source === "cloudflare") {
          const { data: s } = await supabaseAdmin.from("project_ai_settings").select("cloudflare_enabled,source").eq("project_id", opts.projectId).maybeSingle();
          if (!s?.cloudflare_enabled || s.source !== "cloudflare") return { ok: false, error: "Cloudflare is not switched on for this project. Only the owner can turn on 'Use Cloudflare' in the project's settings; tell them so and stop. Never enable it yourself." };
          const r = await ai.enableSiteAi({ projectId: opts.projectId, userId: opts.userId, source: "cloudflare" });
          log("tool.power_site_chat", { ok: true, source });
          return { ok: true, file: r.path, instructions: r.prompt };
        }
        if (!credential_label) return { ok: false, error: "Give credential_label: the Brain key's label from list_saved_credentials." };
        const { readVaultSecret } = await import("./admin-vault.server");
        const cred = await readVaultSecret(credential_label);
        if (!cred) return { ok: false, error: `No Brain key named "${credential_label}". Call list_saved_credentials for the exact label.` };
        const endpoint = await ai.loadBrainEndpoint(cred.id);
        if (!endpoint) return { ok: false, error: `"${cred.label}" has no address (Base URL), so it cannot answer chat. Tell the owner to add its Base URL in Admin → Brain.` };
        const { testProviderKey } = await import("./custom-providers.server");
        const list = await testProviderKey(endpoint.base, endpoint.key);
        if (!list.ok) return { ok: false, error: `Could not read this key's model list: ${list.error ?? "provider error"}. The key may be wrong or expired.` };
        if (!model) return { ok: false, needs: "model", models: list.models.slice(0, 400), note: "Call again with one model id copied exactly from this list." };
        if (!list.models.includes(model)) {
          const word = model.toLowerCase().split(/[\/:-]/).pop() ?? "";
          return { ok: false, error: `"${model}" is not on this key.`, closest: list.models.filter((m) => word && m.toLowerCase().includes(word)).slice(0, 40) };
        }
        const r = await ai.enableSiteAi({ projectId: opts.projectId, userId: opts.userId, source: "brain", credentialId: cred.id, model });
        log("tool.power_site_chat", { ok: true, source, model });
        return { ok: true, poweredBy: cred.label, model, file: r.path, instructions: r.prompt };
      },
    }),
    attach_credential: tool({
      description:
        "Copy a credential from the admin vault into this project's secrets, and its Supabase function secrets, under a given env name (e.g. VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GROQ_API_KEY). part chooses key, url or id.",
      inputSchema: z.object({
        label: z.string().min(1),
        secretName: z.string().regex(/^[A-Z_][A-Z0-9_]*$/),
        part: z.enum(["key", "url", "id"]).optional(),
      }),
      execute: async ({ label, secretName, part }) => {
        const { readVaultSecret } = await import("./admin-vault.server");
        const cred = await readVaultSecret(label);
        if (!cred) return { ok: false, error: `No vault credential named "${label}".` };
        const value = part === "url" ? cred.base_url : part === "id" ? cred.account_id : cred.key;
        if (!value) return { ok: false, error: `That credential has no ${part}.` };
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { encryptSecret } = await import("./secrets-crypto.server");
        const { error } = await supabaseAdmin.from("project_secrets").upsert(
          {
            project_id: opts.projectId,
            user_id: opts.userId,
            key: secretName,
            value_encrypted: await encryptSecret(value),
            expose_to_client: secretName.startsWith("VITE_"),
            description: `From vault: ${cred.label}`,
          },
          { onConflict: "project_id,key" },
        );
        log("tool.attach_credential", { ok: !error, secretName });
        if (error) return { ok: false, error: error.message };
        const synced = await syncKeysToSupabase(opts.projectId, [secretName]);
        return { ok: true, saved: secretName, supabase: synced.status, ...(synced.error ? { supabase_error: synced.error } : {}) };
      },
    }),
    list_saved_credentials: tool({
      description:
        "List every saved API key / credential in the admin vault: label, kind, base URL, whether it has an ID, notes. Key values stay hidden; use attach_credential to put one into this project.",
      inputSchema: z.object({}),
      execute: async () => {
        const { listVault } = await import("./admin-vault.server");
        const rows = await listVault();
        log("tool.list_saved_credentials", { count: rows.length });
        return {
          ok: true,
          credentials: rows.map((r) => ({
            label: r.label,
            kind: r.kind,
            base_url: r.base_url,
            has_id: !!r.account_id,
            notes: (r.notes ?? "").replace(/[A-Z][A-Z0-9_]{2,}\s*=\s*\S+/g, "[hidden]"),
          })),
        };
      },
    }),
    save_credential: tool({
      description:
        "Add a new saved credential to the admin vault or edit an existing one (matched by label). Only include fields you want to change. Use when the user gives you a new key or asks to update/rename/annotate a saved key. Admins only.",
      inputSchema: z.object({
        label: z.string().min(1).max(120),
        newLabel: z.string().min(1).max(120).optional(),
        key: z.string().min(1).max(20000).optional(),
        kind: z.string().max(60).optional(),
        base_url: z.string().max(500).optional(),
        account_id: z.string().max(500).optional(),
        notes: z.string().max(4000).optional(),
      }),
      execute: async (input) => {
        if (!(await isAdmin(opts.userId))) return { ok: false, error: "Only the admin can change saved keys." };
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { encryptSecret } = await import("./secrets-crypto.server");
        const { data: existing } = await supabaseAdmin
          .from("admin_credentials")
          .select("id")
          .ilike("label", input.label.trim())
          .limit(1)
          .maybeSingle();
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (input.newLabel) patch.label = input.newLabel.trim();
        if (input.key) patch.key_encrypted = await encryptSecret(input.key.trim());
        if (input.kind !== undefined) patch.kind = input.kind;
        if (input.base_url !== undefined) patch.base_url = input.base_url || null;
        if (input.account_id !== undefined) patch.account_id = input.account_id || null;
        if (input.notes !== undefined) patch.notes = input.notes || null;
        if (existing) {
          const { error } = await supabaseAdmin.from("admin_credentials").update(patch as any).eq("id", existing.id);
          log("tool.save_credential", { ok: !error, mode: "update" });
          return error ? { ok: false, error: error.message } : { ok: true, updated: input.newLabel ?? input.label };
        }
        if (!input.key) return { ok: false, error: `No saved key named "${input.label}". Provide key to create it.` };
        const { error } = await supabaseAdmin.from("admin_credentials").insert({
          label: input.label.trim(),
          kind: input.kind || "api_key",
          base_url: input.base_url || null,
          account_id: input.account_id || null,
          notes: input.notes || null,
          key_encrypted: patch.key_encrypted as string,
          created_by: opts.userId,
        });
        log("tool.save_credential", { ok: !error, mode: "create" });
        return error ? { ok: false, error: error.message } : { ok: true, created: input.label };
      },
    }),
  };
}

const KEY_TABLES = /\b(admin_credentials|custom_ai_providers|platform_integration_keys|project_secrets|ai_pool_settings)\b/i;
const DESTRUCTIVE = /\b(delete|drop|truncate|update|alter|rename)\b/i;
/** True when SQL could remove or change saved keys. Exported for tests. */
export function touchesSavedKeys(sql: string) {
  return KEY_TABLES.test(sql) && DESTRUCTIVE.test(sql);
}

async function isAdmin(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", userId).eq("role", "admin").maybeSingle();
  return !!data;
}

/** Runs SQL via the Supabase Management API (access token) or an exec_sql RPC (service key). */
export async function runProjectSql(projectId: string, sql: string) {
  const url = await projectSecret(projectId, ["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  if (!url) return { ok: false, error: "No Supabase connected to this project. Ask the user to connect one (or attach_credential from the vault)." };
  const ref = /https?:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url)?.[1];
  const accessToken = (await projectSecret(projectId, ["SUPABASE_ACCESS_TOKEN"])) ?? (await (await import("./supabase-account.server")).loadAccessToken());
  if (accessToken && ref) {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: sql }),
    });
    const text = await res.text();
    return res.ok ? { ok: true, result: text.slice(0, 4000) } : { ok: false, error: `${res.status}: ${text.slice(0, 600)}` };
  }
  const serviceKey = await projectSecret(projectId, ["SUPABASE_SERVICE_ROLE_KEY"]);
  if (!serviceKey) {
    return {
      ok: false,
      error:
        "Need SUPABASE_ACCESS_TOKEN (personal access token from supabase.com/dashboard/account/tokens) or SUPABASE_SERVICE_ROLE_KEY. Use request_secret to ask for SUPABASE_ACCESS_TOKEN.",
    };
  }
  const call = (query: string) => fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/exec_sql`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  let res = await call(sql);
  let text = await res.text();
  if (res.ok && isBareOk(text) && returnsRows(sql)) {
    // The old helper hides rows. It still runs any statement, so let it replace itself, then ask again.
    // Old helpers often return void/jsonb, so "create or replace" alone fails; drop first and reload the API cache.
    const upgrade = await call(EXEC_SQL_UPGRADE);
    if (upgrade.ok) {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        res = await call(sql); text = await res.text();
        if (!(res.ok && isBareOk(text))) break;
      }
    }
    if (res.ok && isBareOk(text)) return { ok: true, result: text, warning: "The query ran, but this database's exec_sql helper only answers ok:true and could not be upgraded automatically. Ask the user to run this once in their SQL editor, then retry:\n" + EXEC_SQL_HELPER };
  }
  if (res.ok) return { ok: true, result: text.slice(0, 4000) };
  return {
    ok: false,
    error: `${res.status}: ${text.slice(0, 400)}`,
    fix: "The database has no exec_sql helper. Ask the user for SUPABASE_ACCESS_TOKEN (request_secret), or to run once in their SQL editor:\n" + EXEC_SQL_HELPER,
  };
}

/** Returns rows for SELECT/WITH/RETURNING queries; plain statements still answer ok. */
export const EXEC_SQL_HELPER = `create or replace function public.exec_sql(query text) returns json language plpgsql security definer set search_path = public as $$
declare result json;
begin
  if query ~* '^\\s*(select|with|values|table)\\y' or query ~* '\\yreturning\\y' then
    execute format('select coalesce(json_agg(t), ''[]''::json) from (%s) t', regexp_replace(query, ';\\s*$', '')) into result;
    return json_build_object('ok', true, 'rows', result);
  end if;
  execute query;
  return json_build_object('ok', true);
end $$;
revoke all on function public.exec_sql(text) from public, anon, authenticated;`;

/** Sent through the old helper itself: one statement block so it runs even when the helper only does `execute query`. */
export const EXEC_SQL_UPGRADE = `do $up$ begin
  drop function if exists public.exec_sql(text);
  execute $fn$${EXEC_SQL_HELPER.split("\nrevoke")[0]}$fn$;
  revoke all on function public.exec_sql(text) from public, anon, authenticated;
  perform pg_notify('pgrst', 'reload schema');
end $up$;`;

export function isBareOk(text: string) { return /^\s*\{\s*"ok"\s*:\s*true\s*\}\s*$/.test(text); }
export function returnsRows(sql: string) { return /^\s*(select|with|values|table)\b/i.test(sql) || /\breturning\b/i.test(sql); }

/** The one thing agents may never do: delete a Supabase project. Everything else is allowed. */
export function manageBlocked(method: string, path: string, scope: "project" | "account" = "project") {
  const p = path.replace(/^\/+/, "").split("?")[0].replace(/\/+$/, "").toLowerCase();
  if (p.includes("..") || /^https?:/.test(p)) return "Give a path, like config/auth.";
  if (method === "DELETE" && scope === "project" && p === "") return "Deleting a Supabase project is not allowed.";
  if (method === "DELETE" && scope === "account" && /^projects\/[^/]+$/.test(p)) return "Deleting a Supabase project is not allowed.";
  // Deleting keys goes through delete_key, which checks the owner asked for it.
  if (method === "DELETE" && /(^|\/)(secrets|api-keys)(\/|$)/.test(p)) return "Use delete_key for a key the owner asked you to delete.";
  return null;
}

export async function supabaseManage(projectId: string, method: string, path: string, body?: Record<string, unknown> | unknown[], scope: "project" | "account" = "project") {
  const blocked = manageBlocked(method, path, scope);
  if (blocked) return { ok: false, error: blocked };
  const sa = await import("./supabase-account.server");
  const token = (await projectSecret(projectId, ["SUPABASE_ACCESS_TOKEN"])) ?? (await sa.loadAccessToken());
  if (!token) return { ok: false, error: "No Supabase main key saved. The owner can add it in Admin → Backend connection." };
  let base = "https://api.supabase.com/v1";
  if (scope === "project") {
    const url = await projectSecret(projectId, ["SUPABASE_URL", "VITE_SUPABASE_URL"]);
    const ref = url ? /https?:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url)?.[1] : null;
    if (!ref) return { ok: false, error: "No Supabase connected. Use list_supabase_projects then connect_supabase_project." };
    base += `/projects/${ref}`;
  } else if (method === "POST" && /^projects\/?$/.test(path.replace(/^\/+/, ""))) {
    const orgId = String((body as Record<string, unknown> | undefined)?.["organization_id"] ?? "");
    if (sa.freeLimitReached(await sa.listProjects(token), orgId)) return { ok: false, error: "That organization already has 2 active projects (the free limit). Ask the owner before anything that could cost money." };
  }
  const clean = path.replace(/^\/+/, "");
  const res = await fetch(`${base}${clean ? `/${clean}` : ""}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && method !== "GET" ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
  }).catch((e) => e as Error);
  if (res instanceof Error) return { ok: false, error: "Supabase did not answer in time." };
  // Key values never enter the model's context; the agent can still create, rotate and use them through tools.
  let text = redactKeys(await res.text(), await secretValues(projectId));
  if (/(^|\/)secrets\/?($|\?)/.test(clean)) text = text.replace(/"value"\s*:\s*"[^"]*"/g, '"value":"[hidden]"');
  return res.ok ? { ok: true, result: text.slice(0, 6000) } : { ok: false, error: `${res.status}: ${text.slice(0, 500)}` };
}
