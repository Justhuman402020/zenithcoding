import { estimateNeurons, loadCloudflarePool, readCloudflareCodingModel } from "./cloudflare-pool.server";
import { pickSiteChatModel } from "./project-ai-policy";
import { eligibleSiteKeys, safeSiteProviderUrl, siteRetryDecision } from "./site-ai-recovery-policy";

type Msg = { role: string; content: string };
export async function hashSiteToken(token: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2,"0")).join("");
}
export function newSiteToken() { return "chai_"+Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,"0")).join(""); }

/** One leased attempt per invocation. Database-owned retries survive viewer disconnect. */
export async function processSiteRequest(id: string) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: claimed, error } = await db.rpc("claim_site_ai", { _id: id });
  if (error) throw new Error("Could not claim site AI request");
  const job = claimed?.[0];
  if (!job) return;
  const settle = async (outcome: string, message: string | null, neurons = 0, delay = 1) => {
    const { error } = await db.rpc("settle_site_ai", { _id: id, _version: job.lease_version, _outcome: outcome, _error: message ?? "", _neurons: neurons, _delay: delay });
    if (error) throw new Error("Could not save site AI outcome");
    // The project's status follows real requests, so "Setting up" never sticks after the chat works.
    try {
      if (outcome === "complete") await db.from("project_ai_settings").update({ status: "on", last_error: null, last_checked_at: new Date().toISOString() }).eq("project_id", job.project_id).neq("status", "on");
      else if (outcome === "denied") await db.from("project_ai_settings").update({ status: "needs_fix", last_error: (message ?? "AI request failed").slice(0, 300), last_checked_at: new Date().toISOString() }).eq("project_id", job.project_id);
    } catch { /* the status label must never disturb the saved outcome */ }
  };
  const messages = job.messages as Msg[];
  const input = Math.ceil(messages.reduce((n,m)=>n+m.content.length,0)/4);
  const cost = estimateNeurons(input,2000);
  const allKeys = await loadCloudflarePool();
  let pool = eligibleSiteKeys(allKeys,job.key_position);
  if (job.provider_id && job.key_attempt > 0) {
    const pinned = pool.find(k=>k.id===job.provider_id);
    if (pinned) pool=[pinned];
  }
  const { data: providers } = await db.from("custom_ai_providers").select("id,base_url,key_encrypted").in("id",pool.map(k=>k.id));
  const { decryptSecret } = await import("./secrets-crypto.server");
  for (const key of pool) {
    const row = providers?.find(p=>p.id===key.id);
    if (!row || !safeSiteProviderUrl(row.base_url)) { await settle("denied","Cloudflare provider address is invalid. Check the saved account address."); return; }
    const { data: reserved, error } = await db.rpc("reserve_site_ai",{_id:id,_version:job.lease_version,_provider:key.id,_position:key.position,_cost:cost,_observed:key.used});
    if (error) throw new Error("Could not reserve shared Cloudflare allowance");
    if (!reserved) continue;
    let token:string;
    try { token = (await decryptSecret(row.key_encrypted)).replace(/^Bearer\s+/i,"").trim(); }
    catch { await settle("denied","Saved Cloudflare credential could not be read. Re-enter it in Admin.");return; }
    let response: Response;
    try {
      response = await fetch(`${row.base_url.replace(/\/$/,"")}/chat/completions`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({model:job.model,messages,stream:true,max_tokens:2000})});
    } catch { await settle("uncertain","Connection interrupted; provider outcome is unknown. No duplicate generation was sent.",cost); return; }
    if (!response.ok) {
      const body = await response.text();
      const attempts = job.provider_id===key.id ? job.key_attempt+1 : 1;
      const retryHeader = response.headers.get("retry-after");
      const retrySeconds = retryHeader ? (Number(retryHeader)||Math.max(0,Math.ceil((Date.parse(retryHeader)-Date.now())/1000))) : 0;
      const decision = siteRetryDecision(response.status,body,attempts,retrySeconds);
      await settle(decision.outcome,`Key #${key.position}: Cloudflare ${response.status}. ${decision.outcome==="retry" ? `Retry ${attempts}/4 scheduled.` : decision.outcome==="next" ? "Trying the next key after cooldown." : decision.outcome==="quota" ? "Daily quota used; moving to the next key." : "Request stopped; check provider access or request settings."}`,decision.outcome==="uncertain" ? cost : 0,decision.delay);
      return;
    }
    let reply="",pending="",done=false;
    const decoder=new TextDecoder();
    const heartbeat=setInterval(()=>{void db.from("site_ai_requests").update({lease_until:new Date(Date.now()+180000).toISOString(),updated_at:new Date().toISOString()}).eq("id",id).eq("lease_version",job.lease_version).eq("status","running").then(()=>undefined,()=>undefined);},20000);
    const handle=(frame:string)=>{
        for(const line of frame.split(/\r?\n/)) {
          if(!line.startsWith("data:")) continue;
          const data=line.slice(5).trim();if(data==="[DONE]"){done=true;continue;}
          const parsed=JSON.parse(data);if(parsed.error) throw new Error("Provider stream rejected");
          const choice=parsed.choices?.[0];
          if(choice?.delta?.refusal||choice?.finish_reason==="content_filter")throw new Error("Provider refused request");
          reply+=choice?.delta?.content??"";
          if(choice?.finish_reason==="stop")done=true;
        }
    };
    const saveReply=async()=>{
        const {data:saved,error}=await db.from("site_ai_requests").update({reply,lease_until:new Date(Date.now()+180000).toISOString(),updated_at:new Date().toISOString()}).eq("id",id).eq("lease_version",job.lease_version).eq("status","running").select("id");
        if(error||!saved?.length) throw new Error("Could not save partial reply or lease lost");
    };
    try {
      if (!response.body) throw new Error("Empty provider stream");
      const reader=response.body.getReader();
      while(true) {
        const chunk=await reader.read();if(chunk.done)break;
        pending+=decoder.decode(chunk.value,{stream:true});
        const frames=pending.split(/\r?\n\r?\n/);pending=frames.pop()??"";
        for(const frame of frames)handle(frame);
        await saveReply();
      }
      pending+=decoder.decode();if(pending.trim())handle(pending);
      await saveReply();
      if(!done||!reply.trim()) throw new Error("Incomplete provider reply");
      await settle("complete",null,estimateNeurons(input,Math.ceil(reply.length/4)));
    } catch { await settle("uncertain","Reply interrupted. Saved partial text retained; no duplicate generation sent.",cost); }
    finally { clearInterval(heartbeat); }
    return;
  }
  await settle("wait","All eligible keys are used, reserved or cooling down. Waiting automatically.",0,60);
}

export async function runSiteChat(opts:{projectId:string;userId:string;messages:Msg[];stream:boolean;model?:string|null;requestKey?:string}) {
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const model=pickSiteChatModel(opts.model,await readCloudflareCodingModel());
  const {data:id,error}=await db.rpc("admit_site_ai",{_project:opts.projectId,_user:opts.userId,_key:opts.requestKey??crypto.randomUUID(),_messages:opts.messages,_model:model});
  if(error||!id) return {ok:false as const,status:/limit/i.test(error?.message??"")?429:/off for this site/i.test(error?.message??"")?403:503,error:error?.message??"Could not save AI request"};
  const {error:dispatchError}=await db.rpc("dispatch_site_ai",{_id:id});
  if(dispatchError) return {ok:false as const,status:503,error:"Request saved; automatic recovery will retry starting it."};
  const read=async()=>{const {data}=await db.from("site_ai_requests").select("status,reply,error,next_attempt_at").eq("id",id).single();return data;};
  if(!opts.stream){
    for(let i=0;i<60;i++){const state=await read();if(state?.status==="completed")return {ok:true as const,reply:state.reply};if(state?.status==="failed")return {ok:false as const,status:502,error:state.error??"AI request failed"};await new Promise(r=>setTimeout(r,1000));}
    return {ok:false as const,status:202,error:"Request continues in the background.",requestId:id};
  }
  const encoder=new TextEncoder();let cancelled=false;
  const body=new ReadableStream<Uint8Array>({async start(controller){let cursor=0;try{while(!cancelled){const state=await read();if(!state)throw new Error("Saved request missing");if(state.reply.length>cursor){controller.enqueue(encoder.encode(`data: ${JSON.stringify({choices:[{delta:{content:state.reply.slice(cursor)}}],requestId:id})}\n\n`));cursor=state.reply.length;}if(state.status==="completed"){controller.enqueue(encoder.encode("data: [DONE]\n\n"));break;}if(state.status==="failed"){controller.enqueue(encoder.encode(`data: ${JSON.stringify({error:state.error,requestId:id})}\n\ndata: [DONE]\n\n`));break;}controller.enqueue(encoder.encode(`: ${state.status} ${id}\n\n`));await new Promise(r=>setTimeout(r,1500));}if(!cancelled)controller.close();}catch{if(!cancelled)controller.error(new Error("Reconnect using the same request ID to read saved progress."));}},cancel(){cancelled=true;}});
  return {ok:true as const,body,requestId:id};
}
// ---------- Shared setup + Brain-key source ----------
type SiteAiSource = "cloudflare" | "brain";

/** Base URL and key of a saved Brain key; values stay on the server. */
export async function loadBrainEndpoint(credentialId: string) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: row } = await db.from("admin_credentials").select("id,label,kind,base_url,account_id,key_encrypted").eq("id", credentialId).maybeSingle();
  if (!row) return null;
  const { resolveBrainBase } = await import("./brain-base");
  const { usableBrainBase } = await import("./project-ai-policy");
  const { normalizeBaseUrl } = await import("./custom-providers.server");
  const resolved = usableBrainBase(resolveBrainBase(row.kind, row.base_url, row.account_id, row.label));
  if (!resolved) return null;
  const { decryptSecret } = await import("./secrets-crypto.server");
  let key: string;
  try { key = (await decryptSecret(row.key_encrypted)).replace(/^Bearer\s+/i, "").trim(); } catch { return null; }
  return { id: row.id as string, label: row.label as string, base: normalizeBaseUrl(resolved), key };
}

/**
 * Turns the site's AI chat on for one source and writes the ready connector file into the project.
 * The site token is reused when one is already saved, so sites already published keep working.
 */
export async function enableSiteAi(opts: { projectId: string; userId: string; origin?: string | null; source: SiteAiSource; credentialId?: string | null; model?: string | null }) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { encryptSecret, decryptSecret } = await import("./secrets-crypto.server");
  const { AI_TOKEN_KEY, AI_URL_KEY, helperPath, helperSource, rewirePrompt } = await import("./project-ai-policy");
  const { publicCaptureOrigin } = await import("./visual-check.server");
  const url = `${publicCaptureOrigin(opts.origin ?? "")}/api/public/sites/ai/chat`;

  const { data: existing } = await db.from("project_ai_settings").select("token_hash,source,model").eq("project_id", opts.projectId).maybeSingle();
  let token = "";
  const { data: savedToken } = await db.from("project_secrets").select("value_encrypted").eq("project_id", opts.projectId).eq("key", AI_TOKEN_KEY).maybeSingle();
  if (savedToken && existing?.token_hash) {
    try { const t = await decryptSecret(savedToken.value_encrypted); if ((await hashSiteToken(t)) === existing.token_hash) token = t; } catch { /* make a new one */ }
  }
  if (!token) token = newSiteToken();

  for (const [key, value, description] of [[AI_URL_KEY, url, "Code Haven AI chat address"], [AI_TOKEN_KEY, token, "Code Haven site AI key for this project only"]] as const) {
    const { error } = await db.from("project_secrets").upsert({ project_id: opts.projectId, user_id: opts.userId, key, value_encrypted: await encryptSecret(value), expose_to_client: true, description }, { onConflict: "project_id,key" });
    if (error) throw new Error(error.message);
  }
  const model = opts.source === "brain" ? (opts.model ?? null) : existing?.source === "brain" ? null : (existing?.model ?? null);
  const { error } = await db.from("project_ai_settings").upsert({ project_id: opts.projectId, user_id: opts.userId, cloudflare_enabled: true, status: "setting_up", token_hash: await hashSiteToken(token), source: opts.source, brain_credential_id: opts.source === "brain" ? (opts.credentialId ?? null) : null, model, last_error: null, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);

  const { data: entry } = await db.from("files").select("path").eq("project_id", opts.projectId).or("path.like.src/main.%,path.like.src/App.%,path.like.src/index.%").limit(1);
  const path = helperPath(!!entry?.length);
  const { error: fileError } = await db.from("files").upsert({ project_id: opts.projectId, user_id: opts.userId, path, content: helperSource(url, token), updated_at: new Date().toISOString() }, { onConflict: "project_id,path" });
  if (fileError) throw new Error(fileError.message);
  return { path, prompt: rewirePrompt(path, opts.source) };
}

async function markSiteAi(projectId: string, ok: boolean, detail: string | null) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  await db.from("project_ai_settings").update(ok ? { status: "on", last_error: null, last_checked_at: new Date().toISOString(), ...(detail ? { last_reply: detail.slice(0, 300) } : {}) } : { status: "needs_fix", last_error: (detail ?? "AI request failed").slice(0, 300), last_checked_at: new Date().toISOString() }).eq("project_id", projectId).then(() => undefined, () => undefined);
}

/** Site chat powered by a saved Brain key: one direct call, streamed straight through, never the Cloudflare pool. */
export async function runBrainSiteChat(opts: { projectId: string; credentialId: string | null; model: string | null; status: string | null; usageDay: string | null; dayRequests: number; messages: Msg[]; stream: boolean }) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { SITE_CHAT_DAILY_CAP, brainFailure, nextDayCount } = await import("./project-ai-policy");
  const today = new Date().toISOString().slice(0, 10);
  if (opts.usageDay === today && opts.dayRequests >= SITE_CHAT_DAILY_CAP) return { ok: false as const, status: 429, error: "Daily AI limit reached. Try again tomorrow." };
  const endpoint = opts.credentialId ? await loadBrainEndpoint(opts.credentialId) : null;
  if (!endpoint || !opts.model) {
    const error = !opts.model ? "No model picked for this site's Brain key." : "The saved Brain key was removed or has no address. Pick a key again in project settings.";
    await markSiteAi(opts.projectId, false, error);
    return { ok: false as const, status: 503, error };
  }
  await db.from("project_ai_settings").update({ usage_day: today, day_requests: nextDayCount(opts.usageDay, opts.dayRequests, today) }).eq("project_id", opts.projectId).then(() => undefined, () => undefined);
  const { isSettingsComplaint, replyText } = await import("./chosen-models");
  let response: Response | null = null;
  let failure = { status: 0, text: "" };
  for (const extra of [{ max_tokens: 2000 }, {}]) {
    try {
      response = await fetch(`${endpoint.base}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${endpoint.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: opts.model, messages: opts.messages, stream: opts.stream, ...extra }), signal: opts.stream ? undefined : AbortSignal.timeout(120_000) });
    } catch {
      const error = "Could not reach the Brain key's provider. Try again.";
      await markSiteAi(opts.projectId, false, error);
      return { ok: false as const, status: 502, error };
    }
    if (response.ok) break;
    failure = { status: response.status, text: await response.text().catch(() => "") };
    response = null;
    if (!isSettingsComplaint(failure.status, failure.text)) break;
  }
  if (!response) {
    const error = brainFailure(failure.status, failure.text);
    await markSiteAi(opts.projectId, false, error);
    return { ok: false as const, status: failure.status === 429 ? 429 : 502, error };
  }
  if (opts.stream) {
    if (!response.body) return { ok: false as const, status: 502, error: "The provider sent an empty reply." };
    if (opts.status !== "on") await markSiteAi(opts.projectId, true, null);
    return { ok: true as const, body: response.body, requestId: crypto.randomUUID() };
  }
  const json: any = await response.json().catch(() => null);
  const reply = replyText(json?.choices?.[0]?.message);
  if (!reply.trim()) {
    const error = "The provider answered without a reply. Pick another model.";
    await markSiteAi(opts.projectId, false, error);
    return { ok: false as const, status: 502, error };
  }
  await markSiteAi(opts.projectId, true, reply);
  return { ok: true as const, reply };
}
