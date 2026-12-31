// Agent tools that copy, delete, test and use saved keys by name. The model never receives a value.
import { tool } from "ai";
import { z } from "zod";
import { deletionAsked, isSyncableKey, keyHostAllowed, redactKeys, replaceKeySql, replacementAsked, wrongKeyFor } from "./key-policy";
import { deleteSupabaseKeys, deployFunction, projectSecret, readProjectSecrets, secretValues, syncKeysToSupabase } from "./supabase-keys.server";

type Opts = {
  projectId: string;
  userId: string;
  ownerText?: string;
  log: (phase: string, detail: Record<string, unknown>) => void;
  isAdmin: (userId: string) => Promise<boolean>;
  runSql: (projectId: string, sql: string) => Promise<{ ok: boolean; error?: string }>;
};

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
async function vaultKey(label: string) { return (await import("./admin-vault.server")).readVaultSecret(label); }

export function createKeyTools(opts: Opts) {
  const { projectId, userId, log } = opts;
  /** The owner's latest messages here, newest first: the only thing that can authorize a delete or a new address. */
  const ownerMessages = async () => {
    const { data } = await (await db()).from("chat_messages").select("content").eq("project_id", projectId).eq("user_id", userId).eq("role", "user").order("created_at", { ascending: false }).limit(8);
    const saved = (data ?? []).map((r) => r.content);
    return saved.length ? saved : opts.ownerText ? [opts.ownerText] : [];
  };
  return {
    copy_key: tool({
      description:
        "Copy an already saved key without ever seeing it. from 'project' = this project's saved keys (name from list_secrets), from 'brain' = the admin Brain (exact label). to 'supabase' = the connected Supabase's function secrets, read with Deno.env.get(NAME); 'vault' = Supabase Vault, read in SQL from vault.decrypted_secrets inside a security definer function; 'project' = this project's saved keys. as = the new name (required from brain). Leave name out, with from project and to supabase, to copy every private key at once.",
      inputSchema: z.object({
        from: z.enum(["project", "brain"]),
        name: z.string().min(1).max(200).optional(),
        to: z.enum(["supabase", "vault", "project"]),
        as: z.string().max(64).optional(),
      }),
      execute: async ({ from, name, to, as }) => {
        const done = (r: { ok: boolean; error?: string; copied?: string[] }) => { log("tool.copy_key", { ok: r.ok, from, to, name: as ?? name ?? "all" }); return r; };
        if (!name) {
          if (from !== "project" || to !== "supabase") return done({ ok: false, error: "Give the key's name." });
          const r = await syncKeysToSupabase(projectId);
          return done({ ok: r.status === "saved", copied: r.names, ...(r.status === "saved" ? {} : { error: r.error ?? (r.status === "not_connected" ? "No Supabase connected to this project." : "No private keys saved in this project yet.") }) });
        }
        if (from === "brain" && !as) return done({ ok: false, error: "Give as: the name to save it under, e.g. OPENROUTER_API_KEY." });
        const target = as ?? name;
        if (!NAME.test(target)) return done({ ok: false, error: "Give as: a plain name like OPENROUTER_API_KEY." });
        const value = from === "brain" ? (await vaultKey(name))?.key : (await readProjectSecrets(projectId, [name]))[0]?.value;
        if (!value) return done({ ok: false, error: `No saved key named "${name}".` });
        const wrong = wrongKeyFor(target, value);
        if (wrong) return done({ ok: false, error: `Nothing was copied. ${wrong.message} Use the name ${wrong.saveAs} and send it to ${wrong.belongsTo}.` });
        if (to === "vault") {
          const tag = `$k${crypto.randomUUID().replace(/-/g, "")}$`;
          const literal = `${tag}${value}${tag}`;
          const r = await opts.runSql(projectId, `do $copy$ declare v_id uuid; begin select id into v_id from vault.secrets where name = '${target}'; if v_id is null then perform vault.create_secret(${literal}, '${target}'); else perform vault.update_secret(v_id, ${literal}); end if; end $copy$;`);
          return done(r.ok ? { ok: true, copied: [target] } : { ok: false, error: redactKeys(r.error ?? "Supabase refused it.", [value]) });
        }
        if (from === "brain" || target !== name) {
          const { encryptSecret } = await import("./secrets-crypto.server");
          const { error } = await (await db()).from("project_secrets").upsert({ project_id: projectId, user_id: userId, key: target, value_encrypted: await encryptSecret(value), expose_to_client: false, description: `Copied from ${name}` }, { onConflict: "project_id,key" });
          if (error) return done({ ok: false, error: "Could not save the copy." });
        }
        if (to === "project") return done({ ok: true, copied: [target] });
        const r = await syncKeysToSupabase(projectId, [target]);
        return done({ ok: r.status === "saved", copied: r.names, ...(r.status === "saved" ? {} : { error: r.error ?? (r.status === "not_connected" ? "No Supabase connected to this project." : "Supabase provides SUPABASE_ names itself and public names are not private keys, so this one is not copied.") }) });
      },
    }),
    replace_key: tool({
      description:
        "Replace a key that is already in the project's Supabase with another saved key, when the owner asked for it. The new key is tested first when its provider is known, and a rejected key never replaces a working one. You never see either value. new_from/new_name = the key to put in ('project': a name from list_secrets, 'brain': exact Brain label; if the owner must paste it, call request_secret first and continue once it is saved). replaces = the key being replaced, in the owner's words or its name (e.g. OPENROUTER_API_KEY). where 'supabase' = function secret, 'vault' = Supabase Vault, 'table' = one row of a table (give table, column and match, e.g. match {provider: 'openrouter', user_id: '...'}; find them with execute_sql). After a table replace, also update any hint column kept beside it, then test the feature once.",
      inputSchema: z.object({
        new_from: z.enum(["project", "brain"]),
        new_name: z.string().min(1).max(200),
        replaces: z.string().min(1).max(200),
        where: z.enum(["supabase", "vault", "table"]),
        table: z.string().max(130).optional(),
        column: z.string().max(63).optional(),
        match: z.record(z.string(), z.string()).optional(),
      }),
      execute: async ({ new_from, new_name, replaces, where, table, column, match }) => {
        const done = (r: { ok: boolean; error?: string; [k: string]: unknown }) => { log("tool.replace_key", { ok: r.ok, where, replaces }); return r; };
        if (!replacementAsked(await ownerMessages(), replaces)) return done({ ok: false, error: `The owner has not asked to replace "${replaces}". Ask with ask_question, then wait for the answer.` });
        const brain = new_from === "brain" ? await vaultKey(new_name) : null;
        const value = (new_from === "brain" ? brain?.key : (await readProjectSecrets(projectId, [new_name]))[0]?.value)?.trim();
        if (!value) return done({ ok: false, error: `No saved key named "${new_name}".` });
        const wrong = wrongKeyFor(replaces, value);
        if (wrong) return done({ ok: false, error: `Nothing was replaced. ${wrong.message}` });
        const { providerBaseUrlForKey } = await import("./chat-followups");
        const base = brain ? (await (await import("./project-ai.server")).loadBrainEndpoint(brain.id))?.base : providerBaseUrlForKey(new_name) ?? providerBaseUrlForKey(replaces);
        if (base) {
          const t = await (await import("./custom-providers.server")).testProviderKey(base, value);
          if (!t.ok) return done({ ok: false, error: redactKeys(`Nothing was replaced: the new key was rejected. ${t.error ?? ""}`, [value]) });
        }
        const tested = base ? "accepted by its provider" : "not tested: provider unknown";
        const tag = crypto.randomUUID().replace(/-/g, "");
        if (where === "table") {
          const sql = table && column && match ? replaceKeySql(table, column, match, value, tag) : null;
          if (!sql) return done({ ok: false, error: "For a table give table, column and match with plain names." });
          const r = await opts.runSql(projectId, sql);
          return done(r.ok ? { ok: true, replaced: `${table}.${column}`, new_key: tested } : { ok: false, error: redactKeys(`Nothing was replaced. ${r.error ?? ""}`, [value]) });
        }
        if (!NAME.test(replaces)) return done({ ok: false, error: "replaces must be the exact saved name, e.g. OPENROUTER_API_KEY." });
        if (where === "vault") {
          const lit = `$k${tag}$${value}$k${tag}$`;
          const r = await opts.runSql(projectId, `do $run${tag}$ declare v_id uuid; begin select id into v_id from vault.secrets where name = '${replaces}'; if v_id is null then raise exception 'no Vault key with that name'; end if; perform vault.update_secret(v_id, ${lit}); end $run${tag}$;`);
          return done(r.ok ? { ok: true, replaced: replaces, where, new_key: tested } : { ok: false, error: redactKeys(`Nothing was replaced. ${r.error ?? ""}`, [value]) });
        }
        if (!isSyncableKey(replaces)) return done({ ok: false, error: "Supabase manages SUPABASE_ names itself, and public names are not private keys." });
        const { encryptSecret } = await import("./secrets-crypto.server");
        const { error } = await (await db()).from("project_secrets").upsert({ project_id: projectId, user_id: userId, key: replaces, value_encrypted: await encryptSecret(value), expose_to_client: false, description: `Replaced with ${new_name}` }, { onConflict: "project_id,key" });
        if (error) return done({ ok: false, error: "Could not save the new key." });
        const r = await syncKeysToSupabase(projectId, [replaces]);
        return done(r.status === "saved" ? { ok: true, replaced: replaces, where, new_key: tested, note: "Functions read the new value from now on." } : { ok: false, error: `Replaced in this project, but not in Supabase. ${r.error ?? "No Supabase is connected."}` });
      },
    }),
    delete_key: tool({
      description:
        "Delete a saved key, only when the owner asked for it in their own recent message. from 'project' (default) removes it from this project AND from its Supabase function secrets; 'supabase' removes only the Supabase copy; 'brain' removes a key from the admin Brain (exact label). It cannot be undone. Repeat exactly what the result says was removed, never more.",
      inputSchema: z.object({ name: z.string().min(1).max(200), from: z.enum(["project", "supabase", "brain"]).optional() }),
      execute: async ({ name, from = "project" }) => {
        if (!deletionAsked(await ownerMessages(), name, from === "brain")) {
          log("tool.delete_key", { ok: false, blocked: "not_asked", name });
          return { ok: false, error: `The owner has not asked to delete "${name}" by name. Ask with ask_question whether to delete ${name}, then wait for the answer.` };
        }
        const d = await db();
        if (from === "brain") {
          if (!(await opts.isAdmin(userId))) return { ok: false, error: "Only the admin can delete Brain keys." };
          const cred = await vaultKey(name);
          if (!cred) return { ok: false, error: `No Brain key named "${name}".` };
          const { count } = await d.from("project_ai_settings").select("project_id", { count: "exact", head: true }).eq("brain_credential_id", cred.id);
          const { error } = await d.from("admin_credentials").delete().eq("id", cred.id);
          log("tool.delete_key", { ok: !error, from, name });
          return error ? { ok: false, error: "Could not delete it." } : { ok: true, deleted: cred.label, from: "Brain", ...(count ? { warning: `${count} project chat(s) used this key and need another one.` } : {}) };
        }
        const remote = await deleteSupabaseKeys(projectId, [name]);
        let local: "deleted" | "not_there" | "kept" = "kept";
        if (from === "project") {
          const { data, error } = await d.from("project_secrets").delete().eq("project_id", projectId).eq("key", name).select("id");
          if (error) return { ok: false, error: "Could not delete it from this project.", supabase: remote.status };
          local = data?.length ? "deleted" : "not_there";
        }
        const ok = remote.status !== "failed" && (local === "deleted" || remote.status === "deleted");
        log("tool.delete_key", { ok, from, name });
        return { ok, project: local, supabase: remote.status, ...(ok ? {} : { error: remote.error ?? `No saved key named "${name}". Check list_secrets.` }) };
      },
    }),
    deploy_edge_function: tool({
      description:
        "Put one Supabase function live from this project's files (its folder plus the _shared folder). Writing the file does NOT make it live: call this after every change to a function, then test it. Saved keys the code reads with Deno.env.get are copied to Supabase automatically; missing_keys lists the ones still needed (ask with request_secret). Leave verify_jwt out to keep the current setting.",
      inputSchema: z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/), verify_jwt: z.boolean().optional() }),
      execute: async ({ name, verify_jwt }) => {
        const r = await deployFunction(projectId, name, verify_jwt);
        log("tool.deploy_edge_function", { ok: r.ok, name });
        return r;
      },
    }),
    call_api_with_key: tool({
      description:
        "Make one real https request with a saved key you never see, to test that a key or endpoint works. The sandbox and browser do not have the owner's keys; this does. key_from 'project' uses a name from list_secrets, 'brain' a Brain label. Allowed addresses: the key's own provider, its saved address, the connected Supabase, or an https address the owner typed. Prefer free requests such as a model list; send one paid AI request only when the owner asked for a test.",
      inputSchema: z.object({
        key_name: z.string().min(1).max(200),
        key_from: z.enum(["project", "brain"]).optional(),
        url: z.string().url().max(1000),
        method: z.enum(["GET", "POST"]).optional(),
        key_header: z.enum(["authorization", "x-api-key", "apikey", "x-goog-api-key"]).optional().describe("authorization (default) sends Bearer <key>"),
        headers: z.record(z.string(), z.string()).optional(),
        json: z.string().max(60000).optional().describe("Request body as JSON text"),
      }),
      execute: async ({ key_name, key_from = "project", url, method = "GET", key_header = "authorization", headers, json }) => {
        const { providerBaseUrlForKey } = await import("./chat-followups");
        const brain = key_from === "brain" ? await vaultKey(key_name) : null;
        const key = key_from === "brain" ? brain?.key : (await readProjectSecrets(projectId, [key_name]))[0]?.value;
        if (!key) return { ok: false, error: `No saved key named "${key_name}".` };
        const trusted = [brain?.base_url, key_from === "project" ? providerBaseUrlForKey(key_name) : null, await projectSecret(projectId, ["SUPABASE_URL", "VITE_SUPABASE_URL"])];
        if (!keyHostAllowed(url, trusted, await ownerMessages())) {
          log("tool.call_api_with_key", { ok: false, blocked: "host" });
          return { ok: false, error: "Blocked: this key may only go to its own provider or an https address the owner typed in this chat. Ask the owner for the address." };
        }
        const extra = Object.fromEntries(Object.entries(headers ?? {}).filter(([k]) => !/^(host|authorization|cookie|x-api-key|apikey|x-goog-api-key)$/i.test(k)));
        const res = await fetch(url, {
          method, redirect: "manual", signal: AbortSignal.timeout(45_000),
          headers: { ...extra, ...(json ? { "content-type": "application/json" } : {}), [key_header]: key_header === "authorization" ? `Bearer ${key.replace(/^Bearer\s+/i, "")}` : key },
          ...(json && method === "POST" ? { body: json } : {}),
        }).catch(() => null);
        log("tool.call_api_with_key", { ok: !!res?.ok, host: new URL(url).hostname, status: res?.status ?? 0 });
        if (!res) return { ok: false, error: "No answer from that address." };
        const text = redactKeys((await res.text()).slice(0, 200_000), [key, ...(await secretValues(projectId))]);
        return { ok: res.ok, status: res.status, body: text.slice(0, 8000) };
      },
    }),
  };
}
