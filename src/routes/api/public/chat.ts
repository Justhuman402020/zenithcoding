import { parseEffort, normalizeEfforts, effortSupported, usageSummary } from "@/lib/build-effort";
import { shouldHandoff, emptyBaton, mergeBaton, batonNote } from "@/lib/neuron-budget";
import { countCall as countCallSync, preflightAllowed, PREFLIGHT_MAX } from "@/lib/cf-pool-policy";
import { actionDoneInStep, changedPathsFromStep, completionGate, isContinueRequest, MAX_GATE_RETRIES, stripThinking, trimCarried } from "@/lib/completion-gate";
import { createFileRoute } from "@tanstack/react-router";
import { sqlWriteInStep, lookOnlyAction, LOOK_ONLY_NOTE, LOOK_ONLY_STOP } from "@/lib/edit-budget-policy";
import { createStallTracker, STALL_NOTE } from "@/lib/agent-tools-policy";
import { consumeStream, convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, stepCountIs, tool, type UIMessage } from "ai";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { builtFiles, checklistRun, PART_MIN_PROVEN, PART_NUDGES } from "@/lib/build-checklist";
import { ranOutOfRoom, recoveryHeaders } from "@/lib/build-recovery";
import { readAllProjectFiles } from "@/lib/project-files";
import { debit, ensureWelcomeGrant, hasUnlimitedCredits } from "@/lib/credits.server";
import { createTrace } from "@/lib/trace.server";
import {
  createGroqProvider,
  createProjectFileTools,
  createSecretTools,
  createSupabaseFileStore,
  createSupabaseSecretStore,
} from "@/lib/chat-tools.server";
import {
  buildPlanSystemPrompt,
  buildSystemPrompt,
  compactChatMessages,
  createPrepareStep,
  detectFileChangeIntent,
  isVisualPart,
} from "@/lib/chat-agent.server";

import {
  buildModelChain,
  maxOutputTokensFor,
  modelSupportsVision,
  parseModelKey,
  pickPlanPreference,
  type ModelRef,
} from "@/lib/ai-providers";
import {
  loadProviderRegistry,
  pickAvailableModel,
  readActiveModelRef,
  recordModelStatus,
} from "@/lib/model-router.server";

export { createGroqProvider };

// Extra-provider model lists, reused across requests so replies start faster.
// Text-only copy of the conversation for restarts (images were already
// turned into a written brief on the first run).
function compactMessages0(messages: UIMessage[]) {
  return compactChatMessages(messages).map((m: any) => ({
    ...m,
    parts: (m.parts ?? []).filter((p: any) => p.type === "text"),
  }));
}

const extraModelCache = new Map<string, { at: number; models: any[] }>();

export const Route = createFileRoute("/api/public/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = request.headers.get("authorization") ?? "";
        const token = auth.replace(/^Bearer\s+/i, "");
        const projectId = request.headers.get("x-project-id");
        console.log("[chat] POST", { hasToken: !!token, projectId });
        // Server-side restarts (from /api/public/jobs/resume) carry a one-time
        // internal token instead of a user sign-in, and are never charged again.
        const resumeUser = request.headers.get("x-forge-resume-user");
        let isResume = false;
        if (resumeUser) {
          const { verifyResumeToken } = await import("@/lib/job-resume.server");
          isResume = await verifyResumeToken(request.headers.get("x-forge-resume-token"));
          if (!isResume) return new Response("Unauthorized", { status: 401 });
        }
        if (!token && !isResume) return new Response("Unauthorized: missing token", { status: 401 });
        if (!projectId) return new Response("Missing project", { status: 400 });

        const { providers: providerRegistry, keys: providerKeys } = await loadProviderRegistry();
        if (Object.keys(providerKeys).length === 0) {
          return new Response("No AI provider API key is configured", { status: 500 });
        }


        const supabaseUrl = process.env.SUPABASE_URL!;
        const supabasePublishable = process.env.SUPABASE_PUBLISHABLE_KEY!;
        let supabase: any;
        let userId: string;
        if (isResume) {
          const { supabaseAdmin: adminClient } = await import("@/integrations/supabase/client.server");
          supabase = adminClient;
          userId = String(resumeUser);
          const { data: resumedOwner } = await adminClient.auth.admin.getUserById(userId);
          const { isOwner } = await import("@/lib/owner-policy");
          if (!isOwner(resumedOwner.user)) return new Response("Not available", { status: 403 });
        } else {
          supabase = createClient(supabaseUrl, supabasePublishable, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data: userRes, error: userErr } = await supabase.auth.getUser(token);
          if (userErr || !userRes.user) {
            console.log("[chat] getUser failed", userErr?.message);
            return new Response(`Unauthorized: ${userErr?.message ?? "no user"}`, { status: 401 });
          }
          const { isOwner } = await import("@/lib/owner-policy");
          if (!isOwner(userRes.user)) return new Response("Not available", { status: 403 });
          const { data: allowed } = await supabase.rpc("workspace_session_allowed");
          if (!allowed) return new Response("Not available", { status: 403 });
          userId = userRes.user.id;
        }

        const previousTrace = isResume ? await supabase.from("chat_jobs").select("trace_id").eq("project_id", projectId).eq("user_id", userId).eq("request_key", request.headers.get("x-forge-request-key") ?? "").maybeSingle() : { data: null };
        const trace = createTrace({ projectId, userId, traceId: previousTrace.data?.trace_id ?? undefined });
        const traceHeaders = { "x-forge-trace-id": trace.traceId };
        const fail = async (status: number, body: string, contentType = "text/plain") => {
          const key = request.headers.get("x-forge-request-key");
          if (key) {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            await supabaseAdmin.from("chat_jobs").update({ status: "failed", outcome: "failed", error: body.slice(0, 600), progress: "Could not start", completed_at: new Date().toISOString() }).eq("request_key", key).eq("user_id", userId).in("status", ["queued", "running"]);
          }
          await trace.flush();
          return new Response(body, { status, headers: { "Content-Type": contentType, ...traceHeaders } });
        };
        trace.log("request.authenticated", { detail: { projectId } });


        // confirm project belongs to user
        const { data: proj } = await supabase
          .from("projects")
          .select("id,name,description,needs_first_plan")
          .eq("id", projectId)
          .eq("user_id", userId)
          .maybeSingle();
        if (!proj) {
          trace.log("project.lookup", { status: "error", message: "project not found" });
          return fail(404, "Project not found");
        }

        // Only the authenticated database starter may run this read-only durable check.
        if (request.headers.get("x-forge-visual-only") === "yes") {
          if (!isResume) return fail(403, "Saved visual-check approval required");
          const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
          const { data: job } = await db.from("chat_jobs").select("id,status,resume_payload").eq("request_key", request.headers.get("x-forge-request-key") ?? "").eq("project_id", projectId).eq("user_id", userId).maybeSingle();
          if (!job || job.status !== "running") return fail(409, "Visual check is not running");
          const payload = job.resume_payload as { visualHtml?: string } | null;
          if (!payload?.visualHtml) return fail(422, "Saved preview missing");
          const { checkProjectVisually } = await import("@/lib/visual-check.server");
          await db.from("chat_jobs").update({ trace_id: trace.traceId, progress: "Taking and inspecting preview screenshots" }).eq("id", job.id);
          let report: string;
          try {
            const result = await checkProjectVisually({ projectId, userId, jobId: job.id, origin: new URL(request.url).origin, trace, html: payload.visualHtml });
            report = `Visual check: ${result.status}.\n${result.report}\nNo files changed. Repairs require approval.`;
          } catch (e) { report = `Visual check: could not verify. ${e instanceof Error ? e.message : "Check failed"}\nNo files changed.`; }
          await db.from("chat_jobs").update({ status: "completed", outcome: "finished", assistant_reply: report, progress: "Visual check finished", completed_at: new Date().toISOString() }).eq("id", job.id);
          await db.from("chat_messages").insert({ project_id: projectId, user_id: userId, role: "assistant", content: `${report}\n\n<!-- worklog -->\n<!-- run:${job.id} -->` });
          await trace.flush();
          return new Response(report, { headers: { "Content-Type": "text/plain" } });
        }

        const body = (await request.json()) as { messages?: UIMessage[] };
        if (!Array.isArray(body.messages)) {
          trace.log("request.invalid", { status: "error", message: "messages required" });
          return fail(400, "messages required");
        }

        let lastUserText = [...body.messages]
          .reverse()
          .find((message) => message.role === "user")
          ?.parts
          ?.map((part) => (part.type === "text" ? part.text : ""))
          .join(" ") ?? "";
        // Plan mode thinks and proposes; build mode writes files.
        const planMode = (request.headers.get("x-forge-mode") ?? "build").toLowerCase() === "plan";
        const imageBuild = !planMode && request.headers.get("x-forge-image-build") === "yes";
        const cloneMode = request.headers.get("x-forge-clone") === "1";
        const needsFileChange = planMode ? false : detectFileChangeIntent(lastUserText);
        // A big brief is built in parts until its checklist is proven (build-checklist.ts).
        const checklist = planMode ? null : checklistRun(
          body.messages.filter((m) => m.role === "user").map((m) => (m.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ")), !isResume);
        const requestKey = request.headers.get("x-forge-request-key") || crypto.randomUUID();
        const scrolltideDraftId = request.headers.get("x-forge-scrolltide-draft");
        if (scrolltideDraftId) {
          if (!/^[0-9a-f-]{36}$/i.test(scrolltideDraftId) || planMode || imageBuild) return fail(400, "Invalid template build mode.");
          const { supabaseAdmin: draftDb } = await import("@/integrations/supabase/client.server");
          const { data: draft } = await draftDb.from("scrolltide_drafts").select("*").eq("id", scrolltideDraftId).eq("user_id", userId).eq("project_id", projectId).maybeSingle();
          const { canUseTemplateDraft } = await import("@/lib/runtime-mcp/oauth-policy");
          if (!draft || !canUseTemplateDraft(draft, userId, projectId, requestKey, isResume)) return fail(403, "Template approval required or already used.");
          const { templateBuildText } = await import("@/lib/runtime-mcp/scrolltide-policy");
          lastUserText = templateBuildText(draft.title, draft.brief, draft.requirements);
          const reversedUserIndex = [...body.messages].reverse().findIndex(m => m.role === "user");
          const lastUserIndex = reversedUserIndex < 0 ? -1 : body.messages.length - 1 - reversedUserIndex;
          if (lastUserIndex < 0) return fail(400, "Template build requires a message.");
          if (!isResume) body.messages[lastUserIndex] = { ...body.messages[lastUserIndex], parts: [{ type: "text", text: lastUserText }] };
          else if (!body.messages.some(m => m.parts?.some(p => p.type === "text" && p.text.includes("<scrolltide-reference>")))) body.messages.splice(lastUserIndex, 0, { id: `template-${draft.id}`, role: "user", parts: [{ type: "text", text: lastUserText }] });
        }
        // A new project's first task always goes through Cloudflare planning before any build.
        const { firstTaskDecision } = await import("@/lib/new-project-policy");
        const firstTask = firstTaskDecision(!!proj.needs_first_plan, planMode, isResume);
        if (firstTask !== "allow") {
          if (firstTask === "reject") return fail(409, "This new project's first task goes through planning first. Send it again to get the plan.");
          const { supabaseAdmin: firstDb } = await import("@/integrations/supabase/client.server");
          await firstDb.from("projects").update({ needs_first_plan: false }).eq("id", projectId);
        }
        if (!planMode && needsFileChange && !isResume && request.headers.get("x-forge-approved") !== "yes") return fail(403, "Build approval required");
        const { isScrolltideLookup } = await import("@/lib/runtime-mcp/scrolltide-policy");
        if (isScrolltideLookup(lastUserText)) {
          let reply: string;
          try {
            const { searchTemplates } = await import("@/lib/runtime-mcp/templates.server");
            const found = await searchTemplates(userId, lastUserText.replace(/scrolltide/ig, "").slice(0, 500));
            reply = found.items.length ? found.items.map(i => `**${i.title}** — ${i.description}\n${i.source}`).join("\n\n") + "\n\nChoose a template using the Scrolltide templates button." : found.note || "No matching Scrolltide templates found.";
          } catch { reply = "Scrolltide could not be searched. Check its connection in Admin → Integrations & API keys."; }
          await supabase.from("chat_messages").insert({ project_id: projectId, user_id: userId, role: "assistant", content: reply + `\n\n<!-- worklog -->\n- ${new Date().toISOString().slice(11, 19)} UTC · Scrolltide lookup; no build started` });
          return createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: ({ writer }) => { const id = crypto.randomUUID(); writer.write({ type: "text-start", id }); writer.write({ type: "text-delta", id, delta: reply }); writer.write({ type: "text-end", id }); } }) });
        }
        trace.log("request.parsed", {
          detail: { messages: body.messages.length, planMode, needsFileChange, prompt: lastUserText, requestKey },
        });

        // Casual guard: greetings/acks get an instant one-line reply with no model,
        // no tools and no file tree — zero Neurons spent.
        const casual = lastUserText.trim().toLowerCase().replace(/[!.?,\s]+$/g, "");
        if (/^(hi+|hello+|hey+|yo|sup|hiya|howdy|good (morning|afternoon|evening)|gm|ok(ay)?|k|cool|nice|great|thanks?|thank you|thx|ty|alright|got it|sounds good|perfect|awesome|lol)( (there|forge|bro|man|again))?$/.test(casual)) {
          const thanks = /thank|thx|ty/.test(casual);
          const ack = /^(ok|okay|k|cool|nice|great|alright|got it|sounds good|perfect|awesome|lol)/.test(casual);
          const text = thanks ? "Anytime — what's next?" : ack ? "Got it. What should we build next?" : "Ready when you are. What are we building next?";
          trace.log("request.casual", { detail: { prompt: casual } });
          const id = crypto.randomUUID();
          return createUIMessageStreamResponse({
            stream: createUIMessageStream({
              execute: ({ writer }) => {
                writer.write({ type: "text-start", id });
                writer.write({ type: "text-delta", id, delta: text });
                writer.write({ type: "text-end", id });
              },
            }),
          });
        }

        // Ensure the user has a welcome balance, then debit one credit per message.
        // Admins build for free — their jobs must never be blocked by credits.
        // Casual replies above already returned, so they never reach this debit.
        // Run the credit checks together to shave a round-trip before replying.
        const [, unlimitedCredits] = await Promise.all([ensureWelcomeGrant(userId), hasUnlimitedCredits(userId)]);
        // Server restarts continue an already-paid build: never charge twice.
        const unlimited = unlimitedCredits || isResume;
        if (unlimited) {
          trace.log("credits.debit", { detail: { unlimited: true } });
        } else {
          const debitResult = await debit(userId, 1, `chat:${projectId}`);
          if (!debitResult.ok) {
            trace.log("credits.debit", { status: "error", message: "out of credits" });
            return fail(
              402,
              JSON.stringify({ error: "out_of_credits", message: "You're out of credits. Ask Samsung admin to add more credits." }),
              "application/json",
            );
          }
          trace.log("credits.debit", { detail: { balance: debitResult.balance } });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // Recover jobs whose request died before its completion handler ran.
        // Healthy jobs refresh updated_at every 15 seconds below.
        // Stale-job cleanup is housekeeping: don't make the reply wait for it.
        void supabaseAdmin
          .from("chat_jobs")
          .update({
            status: "failed",
            progress: "Stopped before completion",
            error: "The previous AI request stopped unexpectedly. Your next message can run normally.",
            completed_at: new Date().toISOString(),
          })
          .eq("project_id", projectId)
          .eq("user_id", userId)
          .in("status", ["queued", "running"])
          // Leave cut-off builds alone while the server can still restart them.
          .or("resume_payload.is.null,auto_resumes.gte.6")
          .lt("updated_at", new Date(Date.now() - 180_000).toISOString())
          .then(() => undefined, () => undefined);

        const { data: existingJob } = await supabase
          .from("chat_jobs")
          .select("id,status,assistant_reply,error,build_engine,engine_provider,engine_model")
          .eq("project_id", projectId)
          .eq("user_id", userId)
          .eq("request_key", requestKey)
          .maybeSingle();
        if (existingJob?.status === "completed" && existingJob.assistant_reply) {
          return new Response(existingJob.assistant_reply, {
            headers: { "content-type": "text/plain; charset=utf-8", "x-forge-job-id": existingJob.id, ...traceHeaders },
          });
        }
        const { data: createdJob } = existingJob
          ? { data: existingJob }
          : await supabase
              .from("chat_jobs")
              .insert({ project_id: projectId, user_id: userId, request_key: requestKey, prompt: lastUserText, status: "running", progress: "AI is working" })
              .select("id")
              .single();
        const jobId = createdJob?.id;
        // A retry from the viewer must observe the saved job, never launch it twice.
        if (!isResume && existingJob && ["queued", "running"].includes(existingJob.status)) {
          return createUIMessageStreamResponse({
            // No filler text: the chat shows the run's real steps instead.
            stream: createUIMessageStream({ execute: () => {} }),
          });
        }
        const { retryRecoverySave, persistRecoveryImages } = await import("@/lib/build-recovery.server");
        // Getting ready can take 20+ seconds; say what is happening instead of staying silent.
        const stage = (text: string) => {
          trace.log("work.progress", { message: text });
          void trace.flush();
          if (jobId) void supabaseAdmin.from("chat_jobs").update({ progress: text, updated_at: new Date().toISOString() }).eq("id", jobId).in("status", ["queued", "running"]).then(() => undefined, () => undefined);
        };
        // Save what's needed to restart this build on the server if the worker
        if (jobId) await supabaseAdmin.from("chat_jobs").update({ trace_id: trace.traceId, live_text: null }).eq("id", jobId);
        stage(isResume ? "Reading your request and project" : "Saving your request");
        // is cut off after the phone disconnects, then arm the restart check.
        if (jobId && !planMode) {
          try {
            body.messages = await persistRecoveryImages(body.messages, supabaseAdmin.storage.from("project-assets"), `${userId}/${projectId}/build-recovery/${jobId}`);
          } catch (error) {
            trace.log("recovery.attachments", { status: "error", message: error instanceof Error ? error.message : "Attachment persistence failed" });
            return fail(503, "Could not safely save your build attachments. Please retry; no model work has started.");
          }
          const resumePayload = {
            messages: compactChatMessages(body.messages),
            headers: recoveryHeaders(request.headers),
          };
          const { error: saveError } = await retryRecoverySave(() => supabaseAdmin.from("chat_jobs").update({ resume_payload: resumePayload as any, ...(isResume ? {} : { auto_resumes: 0 }) }).eq("id", jobId));
          const { error: armError } = saveError ? { error: saveError } : await retryRecoverySave(() => supabaseAdmin.rpc("arm_job_resume" as any));
          if (saveError || armError) {
            trace.log("recovery.register", { status: "error", detail: { phase: saveError ? "payload" : "timer", code: (saveError ?? armError)?.code ?? "unknown" } });
            return fail(503, "Could not secure background recovery. Please retry; no model work has started.");
          }
        }

        // Snapshot current files BEFORE the AI mutates anything, so the user
        // can one-click revert to this stable version if the build fails.
        if (needsFileChange) {
          // Read files now (before any edit) but save the snapshot in the background.
          const currentFiles = await readAllProjectFiles<{ path: string; content: string }>(supabase, projectId);
          void trace.time("snapshot.create", async () => {
            await supabase.from("project_snapshots").insert({
              project_id: projectId,
              user_id: userId,
              label: lastUserText.slice(0, 120) || "pre-build",
              files: currentFiles,
            });
          });
        }

        // Old image/tool/reasoning parts made every later request larger until
        // Groq rejected it. Keep recent text context and only this turn's media.
        const compactMessages = compactChatMessages(body.messages);

        // Does the current turn carry images (screenshots, mockups, video frames)?
        const hasImages = compactMessages.some((message) =>
          (message.parts ?? []).some(
            (part: any) => isVisualPart(part),
          ),
        );
        if (imageBuild && !hasImages) return fail(422, "Attach an image for Image build.");

        const requestedRef = parseModelKey(request.headers.get("x-forge-model"));
        const { ref: adminRef, autoFallback } = await readActiveModelRef();
        const availableProviders = Object.keys(providerKeys);
        // In plan mode prefer a strong reasoning model so it thinks longer.
        // The admin's chosen model (e.g. Grok 4.6) leads; for signup/login/admin/data
        // work it always leads, even over a per-editor pick.
        const backendIntent = /\b(sign ?up|sign ?in|log ?in|login|register|registration|auth|admin|dashboard|database|supabase|users?|account|save|data)\b/i.test(lastUserText);
        const planPreference = planMode && !adminRef ? pickPlanPreference(availableProviders, hasImages) : null;
        // A model picked by hand always leads; it is only replaced when it stops working.
        const preferred: ModelRef | null = requestedRef ?? (backendIntent && adminRef ? adminRef : (adminRef ?? planPreference));
        const fullChain = buildModelChain(preferred, { vision: false, availableProviders }) // images go to the vision planner; the coder gets a text blueprint;
        // Providers the admin added by pasting a key join the backup chain too.
        const { isCloudflareBaseUrl } = await import("@/lib/cloudflare-pool.server");
        // Cloudflare uses the saved pool coding model, never an implied selection.
        const extraProviders = providerRegistry.filter((p) => p.id.startsWith("custom-") && providerKeys[p.id] && !isCloudflareBaseUrl(p.baseURL));
        if (extraProviders.length) {
          const { listProviderModels } = await import("@/lib/model-discovery.server");
          // Ask every extra provider at once, and reuse answers for 10 minutes.
          const lists = await Promise.all(
            extraProviders.map(async (provider) => {
              const hit = extraModelCache.get(provider.id);
              if (hit && hit.at > Date.now() - 600_000) return hit.models;
              const models = await listProviderModels(provider.id, providerKeys[provider.id]!, provider).catch(() => [] as any[]);
              extraModelCache.set(provider.id, { at: Date.now(), models });
              return models;
            }),
          );
          for (const [index, provider] of extraProviders.entries()) {
            const models = lists[index]!;
            for (const model of models.filter((m) => m.tools).slice(0, 3)) {
              if (!fullChain.some((r) => r.provider === provider.id && r.model === model.id)) {
                fullChain.push({ provider: provider.id, model: model.id });
              }
            }
          }
        }
        // The admin-only Cloudflare pool toggle decides (default OFF).
        // OFF: the selected non-Cloudflare model only, no Cloudflare calls, no silent fallback.
        // ON: keys 1 → 60 in strict order, handing off at 9,000.
        const { readPoolSettings } = await import("@/lib/cf-pool-settings.server");
        const poolSettings = await readPoolSettings();
        const { workspacePick } = await import("@/lib/workspace-ai.server");
        const editorEngine = !imageBuild && !hasImages && request.headers.get("x-forge-engine") === "cloudflare" ? "cloudflare" : null;
        const selection = await workspacePick(planMode ? "plan" : "build", (existingJob?.build_engine as "openrouter" | "cloudflare" | null) ?? editorEngine, hasImages);
        const editorAuto = selection.engine === "cloudflare";
        const { directBuildProvider, ollamaBuildAllowed } = await import("@/lib/openai-build");
        const directProvider = directBuildProvider(request.headers.get("x-forge-build-provider"), existingJob?.engine_provider);
        if (!planMode && directProvider === "ollama" && !ollamaBuildAllowed(isResume, existingJob?.engine_provider)) {
          return fail(424, "Ollama is chat-only now. Choose OpenRouter, ChatGPT, Claude, Grok, Perplexity, or Kimi for builds.");
        }
        const ollamaBuild = !editorAuto && !planMode && directProvider === "ollama";
        // Owner's Claude build switch: Build and Image build go straight to the selected Claude model; never Plan, never a fallback.
        const claudeBuild = !editorAuto && !planMode && directProvider === "claude";
        const openaiBuild = !editorAuto && !planMode && directProvider === "openai";
        const xaiBuild = !editorAuto && !planMode && directProvider === "xai";
        const perplexityBuild = !editorAuto && !planMode && directProvider === "perplexity";
        const kimiBuild = !editorAuto && !planMode && directProvider === "kimi";
        const additionalDirectProvider = directProvider === "xai" || directProvider === "perplexity" || directProvider === "kimi" ? directProvider : null;
        const additionalDirectBuild = additionalDirectProvider !== null && !editorAuto && !planMode;
        const effortEngine = openaiBuild ? "openai" : claudeBuild ? "claude" : xaiBuild ? "xai" : perplexityBuild ? "perplexity" : kimiBuild ? "kimi" : "openrouter";
        let requestedEffort = parseEffort(request.headers.get("x-forge-effort"));
        if (!isResume && !request.headers.has("x-forge-effort") && !planMode && !editorAuto) {
          const { data: prefs, error: prefsError } = await supabase.from("user_settings").select("build_efforts").eq("user_id", userId).maybeSingle();
          if (prefsError) return fail(503, "Could not load saved effort settings");
          requestedEffort = normalizeEfforts(prefs?.build_efforts)[effortEngine];
        }
        if (planMode || editorAuto || claudeBuild || additionalDirectBuild) requestedEffort = "auto";
        // Persist the chosen effort in every recovery payload before inference.
        const effortHeaders = new Headers(request.headers);
        effortHeaders.set("x-forge-effort", requestedEffort);
        let ollamaPick: { ok: true; ref: ModelRef; apiKey: string; baseURL: string } | null = null;
        if (editorAuto) {
          const approvalId = request.headers.get("x-forge-approval");
          const { data: approval } = approvalId ? await supabaseAdmin.from("assistant_edit_requests").select("id").eq("id", approvalId).eq("user_id", userId).eq("project_id", projectId).eq("request_key", requestKey).eq("status", "running").maybeSingle() : { data: null };
          if (!approval && request.headers.get("x-forge-approved") !== "yes") return fail(403, "Cloudflare approval required");
          if (!poolSettings.poolEnabled) return fail(424, "Cloudflare pool is off. Enable it in AI Models before approving a plan.");
        }
        const engineRef = existingJob?.engine_provider && existingJob.engine_model ? { provider: existingJob.engine_provider, model: existingJob.engine_model } : selection.ref;
        if (jobId) await supabaseAdmin.from("chat_jobs").update({ build_engine: selection.engine, engine_provider: engineRef?.provider ?? null, engine_model: engineRef?.model ?? null, status: "running" }).eq("id", jobId);
        // One task per agent: a build takes the lowest free slot of its provider; when all are busy it waits in line.
        const { agentEngineFor, agentEngineLabel } = await import("@/lib/agent-roster");
        const agentEngine = agentEngineFor({ planMode, editorAuto, imageBuild, openaiBuild, claudeBuild, xaiBuild, perplexityBuild, kimiBuild, ollamaBuild });
        let agent: { id: string; model: string; provider_id: string | null; slot: number } | null = null;
        if (agentEngine && jobId && !existingJob?.engine_model) {
          const headerAgent = isResume ? request.headers.get("x-forge-agent") : null;
          if (headerAgent) {
            const { data: a } = await supabaseAdmin.from("build_agents").select("id,model,provider_id,slot").eq("id", headerAgent).eq("user_id", userId).eq("current_request_key", requestKey).maybeSingle();
            agent = a ?? null;
          } else {
            const { count } = await supabaseAdmin.from("build_agents").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("engine", agentEngine);
            if (count) {
              const { data: a } = await supabaseAdmin.rpc("claim_build_agent", { _user: userId, _engine: agentEngine, _request_key: requestKey, _project: projectId });
              agent = a?.id ? a : null;
              if (!agent) {
                await supabaseAdmin.from("chat_jobs").delete().eq("id", jobId);
                await supabaseAdmin.from("agent_queue").upsert({ user_id: userId, project_id: projectId, engine: agentEngine, request_key: requestKey, prompt: lastUserText }, { onConflict: "request_key" });
                const { count: waiting } = await supabaseAdmin.from("agent_queue").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("engine", agentEngine).eq("status", "waiting");
                await trace.flush();
                return createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: ({ writer }) => {
                  const id = crypto.randomUUID();
                  writer.write({ type: "text-start", id });
                  writer.write({ type: "text-delta", id, delta: `All your ${agentEngineLabel(agentEngine)} agents are busy. This task is #${waiting ?? 1} in line and starts on the first agent that frees up — see Chats → Agents.` });
                  writer.write({ type: "text-end", id });
                } }), headers: { ...traceHeaders } });
              }
            }
          }
          if (agent) await supabaseAdmin.from("chat_jobs").update({ agent_id: agent.id }).eq("id", jobId);
        }
        const poolPositions = new Map<string, number>();
        let chain: ModelRef[] = [];
        let runCap: number | null = null;
        if (editorAuto) {
          const { loadCloudflarePool, readCloudflareCodingModel } = await import("@/lib/cloudflare-pool.server");
          const { orderPool, validateRunCap } = await import("@/lib/cf-pool-policy");
          const fullPool = orderPool(await loadCloudflarePool());
          for (const k of fullPool) poolPositions.set(k.id, k.position);
          const todayRemaining = fullPool.length ? fullPool.reduce((t, k) => t + Math.max(0, 9000 - k.used), 0) : null;
          const capCheck = validateRunCap(poolSettings.capEnabled, poolSettings.cap, todayRemaining);
          if (!capCheck.ok) return fail(422, JSON.stringify({ error: "run_cap_invalid", message: capCheck.error }), "application/json");
          runCap = capCheck.cap;
          // Retry / Approve-next-key buttons send the position to start from.
          const from = Math.max(1, Number(request.headers.get("x-forge-pool-from")) || 1);
          const codingModel = await readCloudflareCodingModel();
          // Skip keys already at the 9k hand-off line so a restart never lands back on a spent key.
          chain = fullPool.filter((k) => k.position >= from && k.used < 9000 && providerKeys[k.id]).map((k) => ({ provider: k.id, model: codingModel }));
          if (!chain.length) return fail(424, JSON.stringify({ error: "pool_empty", message: `No saved Cloudflare key from #${from} onward.` }), "application/json");
        } else if (openaiBuild) {
          const { loadOpenAIBuild } = await import("@/lib/openai-build.server");
          const cb = await loadOpenAIBuild(existingJob?.engine_model ?? agent?.model ?? undefined);
          if (!cb.ok) return fail(424, JSON.stringify({ error: "openai_unavailable", message: cb.message }), "application/json");
          (providerRegistry as any[]).push({ id: cb.providerId, label: "OpenAI (Build key)", envKey: "", baseURL: cb.baseURL, docs: "", models: [] });
          (providerKeys as Record<string, string>)[cb.providerId] = cb.apiKey;
          ollamaPick = { ok: true, ref: { provider: cb.providerId, model: cb.model }, apiKey: cb.apiKey, baseURL: cb.baseURL };
          chain = [ollamaPick.ref];
        } else if (claudeBuild) {
          const { loadClaudeBuild } = await import("@/lib/claude-build.server");
          const cb = await loadClaudeBuild(existingJob?.engine_model ?? agent?.model ?? undefined);
          if (!cb.ok) return fail(424, JSON.stringify({ error: "claude_unavailable", message: cb.message }), "application/json");
          (providerRegistry as any[]).push({ id: cb.providerId, label: "Claude (Build key)", envKey: "", baseURL: cb.baseURL, docs: "", models: [] });
          (providerKeys as Record<string, string>)[cb.providerId] = cb.apiKey;
          ollamaPick = { ok: true, ref: { provider: cb.providerId, model: cb.model }, apiKey: cb.apiKey, baseURL: cb.baseURL };
          chain = [ollamaPick.ref];
        } else if (additionalDirectBuild) {
          const { loadDirectBuild } = await import("@/lib/direct-build.server");
          const cb = await loadDirectBuild(additionalDirectProvider, existingJob?.engine_model ?? agent?.model ?? undefined);
          if (!cb.ok) return fail(424, JSON.stringify({ error: `${additionalDirectProvider}_unavailable`, message: cb.message }), "application/json");
          (providerRegistry as any[]).push({ id: cb.providerId, label: `${cb.label} (Build key)`, envKey: "", baseURL: cb.baseURL, docs: "", models: [] });
          (providerKeys as Record<string, string>)[cb.providerId] = cb.apiKey;
          ollamaPick = { ok: true, ref: { provider: cb.providerId, model: cb.model }, apiKey: cb.apiKey, baseURL: cb.baseURL };
          chain = [ollamaPick.ref];
        } else if (ollamaBuild) {
          const { loadOllamaBuild } = await import("@/lib/ollama-build.server");
          const ob = await loadOllamaBuild(userId);
          if (!ob.ok) return fail(424, JSON.stringify({ error: "ollama_offline", message: ob.message }), "application/json");
          (providerRegistry as any[]).push({ id: ob.providerId, label: ob.label, envKey: "", baseURL: ob.baseURL, docs: "", models: [] });
          (providerKeys as Record<string, string>)[ob.providerId] = ob.apiKey;
          ollamaPick = { ok: true, ref: { provider: ob.providerId, model: existingJob?.engine_model ?? ob.model }, apiKey: ob.apiKey, baseURL: ob.baseURL };
          chain = [ollamaPick.ref];
        } else {
          const { withoutCloudflare } = await import("@/lib/cf-pool-routing");
          const allowed = new Set(withoutCloudflare(providerRegistry).map((p) => p.id));
          const manual = requestedRef && providerRegistry.some((p) => p.id === requestedRef.provider && /^https:\/\/openrouter\.ai\/api\/v1/.test(p.baseURL)) ? requestedRef : null;
          const agentRef = agent ? { provider: agent.provider_id ?? engineRef?.provider ?? "", model: agent.model } : null;
          const locked = existingJob?.engine_provider ? engineRef : hasImages ? selection.ref : agentRef ?? manual ?? engineRef;
          if (!locked || !allowed.has(locked.provider) || !providerRegistry.some((p) => p.id === locked.provider && /^https:\/\/openrouter\.ai\/api\/v1/.test(p.baseURL))) return fail(424, "Select your OpenRouter text/image model in AI Models first.");
          if (!locked) return fail(424, JSON.stringify({ error: "model_unavailable", message: "The Cloudflare pool is off and no non-Cloudflare coding model is selected. Pick one in Admin → Models, or turn the pool on." }), "application/json");
          chain = [locked];
        }

        // The database owns the initial build connection, not the phone.
        // Persist all media and the exact selected model before dispatching it.
        if (!planMode && !isResume && needsFileChange) {
          const selected = chain[0];
          if (!jobId || !selected) return fail(503, "Could not save the background build.");
          const { error: savedError } = await retryRecoverySave(() => supabaseAdmin.from("chat_jobs").update({
            status: "queued", progress: "Build queued on the server",
            build_engine: selection.engine, engine_provider: selected.provider, engine_model: selected.model,
            resume_payload: { messages: body.messages, headers: recoveryHeaders(effortHeaders, { engine: selection.engine, ...selected }) } as any,
          }).eq("id", jobId));
          if (savedError) return fail(503, "Could not save the background build. No model work has started.");
          if (scrolltideDraftId) {
            const { data: claimed, error: claimError } = await supabaseAdmin.rpc("claim_scrolltide_draft", { p_id: scrolltideDraftId, p_user: userId, p_project: projectId, p_key: requestKey });
            if (claimError || !claimed?.length) return fail(409, "This template build was already started.");
          }
          const { error: dispatchError } = await (supabaseAdmin as any).rpc("dispatch_saved_build", { _job: jobId });
          if (dispatchError) return fail(503, "Could not start the background build. No model work has started.");
          await trace.flush();
          return createUIMessageStreamResponse({
            // No filler text: it is never saved, so it stayed under the real reply.
            stream: createUIMessageStream({ execute: () => {} }),
            headers: { ...traceHeaders, "x-forge-job-id": jobId },
          });
        }


        // One pool run at a time, enforced by a unique index on running pool jobs.
        if (editorAuto && jobId) {
          // A dead run (no heartbeat for 3 minutes) must never hold the pool lock.
          // A server restart of this same job keeps its own lock.
          await supabaseAdmin
            .from("chat_jobs")
            .update({ status: "failed", pool_run: false, progress: "Stopped before completion", error: "The previous build stopped unexpectedly.", completed_at: new Date().toISOString() } as any)
            .eq("pool_run" as any, true)
            .neq("id", jobId)
            .in("status", ["queued", "running"])
            .lt("updated_at", new Date(Date.now() - 180_000).toISOString())
            .then(() => undefined, () => undefined);
          const { error: lockErr } = await supabaseAdmin.from("chat_jobs").update({ pool_run: true } as any).eq("id", jobId);
          if (lockErr) {
            await supabaseAdmin.from("chat_jobs").update({ status: "failed", error: "Another Cloudflare pool run is already going.", completed_at: new Date().toISOString() }).eq("id", jobId);
            return fail(409, JSON.stringify({ error: "pool_busy", message: "Another Cloudflare pool run is already going. Wait for it to finish or press Stop." }), "application/json");
          }
        }
        const { readAiGatewaySetting } = await import("@/lib/model-router.server");
        const gateway = await readAiGatewaySetting();
        let visualBrief = "";
        if (hasImages && !planMode && needsFileChange && !ollamaBuild && !claudeBuild && !openaiBuild && !additionalDirectBuild) {
          const selectedVision = parseModelKey(request.headers.get("x-forge-vision-model"));
          const { data: poolSettings } = await supabaseAdmin
            .from("ai_pool_settings")
            .select("vision_provider,vision_model")
            .eq("id", "global")
            .maybeSingle();
          const visionPreference = selectedVision ?? (poolSettings?.vision_provider && poolSettings?.vision_model
            ? { provider: poolSettings.vision_provider, model: poolSettings.vision_model }
            : null);
          stage("Looking at your images");
          const { planAttachedImages } = await import("@/lib/vision-planner.server");
          const { imageReaderRef } = await import("@/lib/image-delivery");
          const visualPlan = await planAttachedImages({
            messages: compactMessages,
            providers: providerRegistry.filter((p) => /^https:\/\/openrouter\.ai\/api\/v1/.test(p.baseURL)),
            keys: providerKeys,
            preferred: imageReaderRef(existingJob?.engine_provider ? engineRef : null, imageBuild ? chain[0] ?? null : selectedVision, engineRef ?? visionPreference),
            strict: true,
            gateway,
            onSwitch: async () => {},
          });
          if (!visualPlan) return fail(424, JSON.stringify({ error: "vision_unavailable", message: "No working image model could read this image. Refresh the first lightning menu or add a vision-capable key." }), "application/json");
          visualBrief = visualPlan.brief;
          await supabaseAdmin.from("project_visual_briefs").insert({
            project_id: projectId,
            user_id: userId,
            source_name: "Attached image",
            vision_provider: visualPlan.ref.provider,
            vision_model: visualPlan.ref.model,
            brief: visualPlan.brief,
          });
          trace.log("vision.plan", { detail: { provider: visualPlan.ref.provider, model: visualPlan.ref.model, failed: visualPlan.failed.length } });
        }
        // Ollama was already checked online; skip the ping (slow laptop models take a minute to answer).
        stage("Connecting to your model");
        const pick = ollamaPick ?? await trace.time("model.pick", () =>
          pickAvailableModel(chain, providerKeys, providerRegistry, gateway),
        );
        if (pick.ok) {
          // Spending protection: project/provider limits (off unless set in Admin → Agent intelligence).
          const { loadIntelSettings, recordedSpend } = await import("@/lib/intel-settings.server");
          const intel = await loadIntelSettings(userId);
          if (intel.limits.maxProjectUsd != null || intel.limits.maxProviderUsd != null) {
            const { spendBlocked } = await import("@/lib/spend-guard");
            const spent = await recordedSpend(userId, projectId, pick.ref.provider);
            const blocked = spendBlocked(intel.limits, { task: 0, project: spent.project, provider: spent.provider }, 0);
            if (blocked) return fail(402, `${blocked} Raise or clear the limit in Admin → Agent intelligence to continue.`);
          }
        }
        if (!pick.ok) {
          trace.log("model.unavailable", { status: "error", message: pick.error });
          // With Auto off there is no fallback by design — say plainly that the
          // chosen model or its key is the problem instead of a generic message.
          const raw = String(pick.error ?? "");
          const reason = /not available on the Workers Free plan/i.test(raw)
            ? " Cloudflare only offers this model on its paid Workers plan."
            : /insufficient_quota|free quota exhausted|free tier only/i.test(raw)
              ? " This key's free allowance is used up. Add funds to that account, or turn off its \"use free tier only\" setting, then try again."
              : /max_tokens/i.test(raw)
                ? " The provider rejected the reply length."
                : /401|403|unauthori|invalid api key/i.test(raw)
                  ? " The provider key was rejected."
                  : /429|rate limit|quota/i.test(raw)
                    ? " The provider's limit has been reached for now."
                    : "";
          // Name the model that was actually tried, never an unrelated saved pick.
          const lockedRef = !(editorAuto) ? (chain[0] ?? null) : null;
          const locked = !!lockedRef;
          const message = locked
            ? `The model you picked (${lockedRef!.model}) can't answer right now.${reason} Builds stay on ${agentEngine ? agentEngineLabel(agentEngine) : "OpenRouter"} — check its Build key or pick another model for that engine in AI Models.`
            : pick.error;
          // A locked model being out of quota is an expected, explained outcome,
          // not a server crash — answer with a 4xx so it isn't reported as one.
          return fail(
            locked ? 424 : pick.status,
            JSON.stringify({ error: "model_unavailable", message }),
            "application/json",
          );
        }
        if (requestedEffort !== "auto") {
          if (openaiBuild && (!effortSupported("openai", pick.ref.model) || requestedEffort === "max")) return fail(422, "This ChatGPT model does not support the selected effort. Choose Auto or a supported level.");
          if (!openaiBuild && !claudeBuild && !additionalDirectBuild) {
            const { routerModels } = await import("@/lib/workspace-ai.server");
            const catalog = await routerModels(pick.apiKey);
            if (!catalog.ok) return fail(424, catalog.error);
            const entry = catalog.models.find((model) => model.id === pick.ref.model);
            if (!entry || !effortSupported("openrouter", pick.ref.model, entry.supportedParameters)) return fail(422, "This OpenRouter model does not declare reasoning effort support. Choose Auto.");
          }
        }
        trace.log("model.selected", {
          detail: {
            provider: pick.ref.provider,
            model: pick.ref.model,
            hasImages,
            autoFallback,
            inputMessages: body.messages.length,
            sentMessages: compactMessages.length,
          },
        });

        // Save the actual locked selection before inference, including media.
        if (jobId && !planMode) {
          const { error } = await retryRecoverySave(() => supabaseAdmin.from("chat_jobs").update({
            build_engine: "openrouter", engine_provider: pick.ref.provider, engine_model: pick.ref.model,
            resume_payload: { messages: compactMessages, headers: recoveryHeaders(effortHeaders, { engine: "openrouter", provider: pick.ref.provider, model: pick.ref.model }) } as any,
          }).eq("id", jobId));
          if (error) return fail(503, "Could not save the selected build model for background recovery. Please retry.");
        }

        const provider = createGroqProvider(pick.apiKey, pick.baseURL);
        const model = provider(pick.ref.model);
        const { withWorkEvidence } = await import("@/lib/work-log.server");
        const store = withWorkEvidence(createSupabaseFileStore(supabase, projectId, userId), trace);
        const { createIntegrationTools } = await import("@/lib/integration-tools.server");
        const integrationTools = createIntegrationTools({ projectId, userId, projectName: proj.name, trace, ownerText: lastUserText });
        const { createBrainZipTools, listBrainZips } = await import("@/lib/brain-zip.server");
        const { brainZipContext } = await import("@/lib/brain-zip");
        const brainZipTools = createBrainZipTools(supabase, projectId, store, trace);
        const brainReferences = await listBrainZips(supabase, projectId);
        const { visualVerificationNeeded } = await import("@/lib/visual-check-policy");
        const { data: visualJob } = jobId ? await supabaseAdmin.from("chat_jobs").select("visual_required").eq("id", jobId).maybeSingle() : { data: null };
        const visualApproved = visualJob?.visual_required ?? visualVerificationNeeded(lastUserText, needsFileChange);
        if (jobId && visualJob?.visual_required == null) await supabaseAdmin.from("chat_jobs").update({ visual_required: visualApproved }).eq("id", jobId);
        const { visualCheckTools, checkProjectVisually } = await import("@/lib/visual-check.server");
        const { createAgentTools, withKeepAlive } = await import("@/lib/agent-tools.server");
        // One warm Playwright browser for this whole Build / Image build / Ollama build task.
        const { createBrowserSession } = await import("@/lib/browser-session.server");
        const browserSession = createBrowserSession();
        let browserReaderRef: Promise<import("@/lib/browser-vision.server").ReaderRef | null> | null = null;
        const browserReader = () => (browserReaderRef ??= import("@/lib/browser-vision.server").then((m) =>
          m.resolveScreenshotReader({ provider: pick.ref.provider, model: pick.ref.model, baseURL: pick.baseURL, apiKey: pick.apiKey }, ollamaBuild || claudeBuild || openaiBuild || additionalDirectBuild)));
        // Long sandbox tools ping this so the step watchdog doesn't abort them.
        const alive = { ping: () => {} };
        const visualArgs = { projectId, userId, jobId: jobId ?? "", origin: new URL(request.url).origin, trace };
        // Required preview repairs must capture even when the coding model omits the tool.
        let lastVisualResult: { status: string; report: string } | null = null;
        const inspectRequiredPreview = async (phase: "before" | "after" | "recheck" = "after") => {
          try {
            lastVisualResult = await checkProjectVisually({ ...visualArgs, phase });
            return lastVisualResult;
          } catch (e) {
            const report = e instanceof Error ? e.message : "Screenshot check unavailable";
            trace.log("preview.visual", { status: "error", message: report });
            return { status: "unverified" as const, report };
          }
        };
        let requiredVisualContext = "";
        if (visualApproved && jobId) {
          stage("Taking screenshots of your preview before I start");
          const before = await inspectRequiredPreview("before");
          requiredVisualContext = `\n\n## Required preview screenshot evidence\nStatus: ${before.status}\n${before.report}\nThis preview repair requires real screenshots before and after edits. Use the captured evidence to repair the existing source. If unverified, report the exact blocker; never claim live capture is absent without a failed check, or claim a visual pass. After edits the runner will capture again and return visible problems for repair. Do not publish.`;
        }
        const { createIntelTools } = await import("@/lib/intel-tools.server");
        const { loadIntelSettings } = await import("@/lib/intel-settings.server");
        const intelTools = createIntelTools({ projectId, userId, store, trace, settings: await loadIntelSettings(userId), keepAlive: () => alive.ping() });
        const typecheck = (await import("@/lib/agent-tools.server")).createTypecheckRunner();
        const allTools = {
          ...createProjectFileTools(store, trace),
          check_build: tool({
            description: "Check that every import exists, then typecheck the whole project (TypeScript, JavaScript, scripts in HTML pages, backend functions), with file:line errors. Works for every project. Fix every error before saying done; the same check also runs by itself when you finish.",
            inputSchema: z.object({}),
            execute: async () => {
              const data = await readAllProjectFiles<{ path: string; content: string }>(supabaseAdmin, projectId);
              const { checkProjectBuild, formatBuildIssues, isBundledProject } = await import("@/lib/build-check");
              const r = isBundledProject(data.map((f) => f.path)) ? checkProjectBuild(data) : { ok: true, checked: data.length, issues: [] };
              trace.log("tool.check_build", { status: r.ok ? "ok" : "error", detail: { issues: r.issues.length } });
              if (!r.ok) return { ok: false, report: formatBuildIssues(r) };
              const t = await withKeepAlive(() => alive.ping(), () => typecheck(data));
              trace.log("tool.typecheck", { status: t.result ? (t.result.ok ? "ok" : "error") : "warn", detail: { issues: t.result?.issues.length ?? 0 } });
              if (t.result && !t.result.ok) return { ok: false, report: formatBuildIssues(t.result).replace("Build check", "Typecheck") };
              // A check that could not run is said plainly, never counted as passed.
              return { ok: t.ran, report: t.note };
            },
          }),
          ...intelTools.tools,
          ...createAgentTools({
            projectId, origin: visualArgs.origin, trace, typecheck, keepAlive: () => alive.ping(),
            browser: { session: browserSession, userId, jobId, goal: lastUserText.slice(0, 300), reader: browserReader },
          }),
          ...visualCheckTools(visualArgs, !!jobId),
          ...brainZipTools.readTools,
          copy_brain_zip_file: brainZipTools.copy_brain_zip_file,
          ...createSecretTools(createSupabaseSecretStore(supabase, projectId), trace, async (key, reason, where) => (await import("@/lib/agent-collab.server")).showSecretCard({ projectId, userId, jobId }, key, reason, where)),
          ...((/models\.github\.ai/i.test(pick.baseURL) ? {} : integrationTools) as typeof integrationTools),
        };
        const collabHolder: { suggestions: import("@/lib/next-steps").Suggestion[] | null } = { suggestions: null };
        const collabChecks: string[] = [];
        const collabTools = (await import("@/lib/agent-collab.server")).createCollabTools({ projectId, userId, jobId, checks: collabChecks, holder: collabHolder, mode: planMode ? "plan" : imageBuild ? "image" : "build" });
        Object.assign(allTools, collabTools);
        // Plan mode is read-only: it can look at the project but never change it.
        const rawTools = planMode
          ? ({
              list_files: allTools.list_files,
              read_file: allTools.read_file,
              inspect_preview: allTools.inspect_preview,
              list_secrets: allTools.list_secrets,
              ...brainZipTools.readTools,
              web_search: integrationTools.web_search,
              search_images: integrationTools.search_images,
              ...createAgentTools({ projectId, origin: visualArgs.origin, trace, readOnly: true, keepAlive: () => alive.ping() }),
              ask_question: collabTools.ask_question,
              suggest_next: collabTools.suggest_next,
              update_tasks: collabTools.update_tasks,
            } as unknown as typeof allTools)
          : allTools;
        const { withActivity, noteActivity, noteText } = await import("@/lib/work-activity.server");
        const { actionLabel } = await import("@/lib/work-activity");
        const tools = withActivity(rawTools, trace, (label) => setNow(label));

        // Brief the model on what this project IS. Chat history gets compacted
        // away over time and the fallback chain can hand the turn to a model
        // that has never seen this project, so the purpose is restated every turn.
        const [{ data: briefFiles }, { data: firstUserMessage }] = await Promise.all([
          supabase.from("files").select("path").eq("project_id", projectId).limit(200),
          supabase
            .from("chat_messages")
            .select("content")
            .eq("project_id", projectId)
            .eq("role", "user")
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle(),
        ]);
        const { loadProjectBackend } = await import("@/lib/project-backend.server");
        const [projectBackend, { data: progressRow }, { data: brainRow }] = await Promise.all([
          loadProjectBackend(projectId),
          supabaseAdmin.from("projects").select("agent_progress").eq("id", projectId).maybeSingle(),
          supabaseAdmin.from("project_brain_notes").select("content").eq("project_id", projectId).maybeSingle(),
        ]);
        const progressModel: { name?: string; files: Set<string> } = { files: new Set() };
        progressModel.name = `${pick.ref.model} (${pick.ref.provider})`;
        const saveProgress = (progress: Record<string, unknown>) =>
          supabaseAdmin.from("projects").update({
            agent_progress: { ...progress, model: progressModel.name ?? null, filesChanged: [...progressModel.files].slice(0, 40) } as any,
          }).eq("id", projectId);
        const projectBrief = {
          backend: projectBackend,
          progress: (progressRow?.agent_progress as any) ?? null,
          description: proj.description,
          originalGoal: firstUserMessage?.content ?? null,
          filePaths: (briefFiles ?? []).map((file: any) => file.path),
          userNotes: `${brainRow?.content ?? ""}${visualBrief ? `\n\nLatest visual brief:\n${visualBrief}` : ""}`,
        };
        trace.log("project.brief", {
          detail: { files: projectBrief.filePaths.length, hasGoal: Boolean(projectBrief.originalGoal) },
        });

        // A text-only model would 400 on image parts — drop them rather than fail.
        const { listProviderModels: listPickedModels } = await import("@/lib/model-discovery.server");
        const pickedProvider = providerRegistry.find((p) => p.id === pick.ref.provider);
        // Ollama: the owner chose this model for pictures; send them as they are.
        const visionOk = ollamaBuild || claudeBuild || openaiBuild || additionalDirectBuild ? hasImages : hasImages && pickedProvider && /^https:\/\/openrouter\.ai\/api\/v1/.test(pickedProvider.baseURL)
          ? (await listPickedModels(pick.ref.provider, pick.apiKey, pickedProvider)).find((m) => m.id === pick.ref.model)?.vision === true
          : modelSupportsVision(pick.ref);
        if (hasImages && !planMode && !visualBrief && !visionOk) return fail(424, "The selected model does not declare image input. Choose an image-capable OpenRouter model.");
        // GitHub Models' free tier only accepts ~8k input / 4k output tokens per
        // request, so send a much shorter history there or it silently rejects.
        const isGitHubModels = /models\.github\.ai/i.test(pick.baseURL);
        const turnMessages = isGitHubModels ? compactChatMessages(body.messages, 3) : compactMessages;
        const strippedMessages = visionOk && (!visualBrief || imageBuild)
          ? turnMessages
          : turnMessages.map((message) => ({
              ...message,
              parts: (message.parts ?? []).filter(
                (part: any) => !isVisualPart(part),
              ),
            }));
        // Empty turns (e.g. a reply that only "thought") make providers answer
        // 400 Bad Request. Drop them and merge back-to-back user turns.
        const outgoingMessages: typeof strippedMessages = [];
        for (const message of strippedMessages) {
          const parts = (message.parts ?? []).filter((part: any) =>
            part?.type === "text" ? String(part.text ?? "").trim().length > 0 : part?.type !== "reasoning",
          );
          if (parts.length === 0) continue;
          const prev = outgoingMessages[outgoingMessages.length - 1];
          if (prev && prev.role === "user" && message.role === "user") {
            prev.parts = [...(prev.parts ?? []), ...parts];
            continue;
          }
          outgoingMessages.push({ ...message, parts });
        }
        if (outgoingMessages.length === 0) return fail(400, "Please type a message first.");

        // ---- Server-side agent loop ----------------------------------------
        // The whole job (every step, every key hand-over) runs here on the
        // server, independent of the browser. If a model hangs for 35s, or a
        // Cloudflare key hits its daily Neuron/quota limit, or the stream
        // breaks, the server switches to the next key itself and continues
        // from the last finished step. The browser only watches.
        const STEP_TIMEOUT_MS = 35_000;
        const MAX_ATTEMPTS = 12;
        const STEP_LIMIT = 40;
        const MAX_ROUNDS = 3; // total rounds, including the first one
        const isCfUrl = (url: string) => /api\.cloudflare\.com\/client\/v4\/accounts\/[^/]+\/ai/i.test(url);
        const errText = (e: unknown) => (e instanceof Error ? e.message : String(e ?? ""));

        let userStopped = false;
        let currentAbort: AbortController | null = null;
        let stepNo = 0;
        let progressText = "AI is working";
        const recentCalls: string[] = [];
        const replyTexts: string[] = [];

        let beats = 0;
        const heartbeat = jobId
          ? setInterval(async () => {
              beats += 1;
              const { data: jobRow } = await supabaseAdmin.from("chat_jobs").select("status").eq("id", jobId).maybeSingle();
              if (jobRow && jobRow.status !== "queued" && jobRow.status !== "running") {
                userStopped = true;
                currentAbort?.abort();
                return;
              }
              if (beats % 2 === 0) {
                void supabaseAdmin
                  .from("chat_jobs")
                  .update({ progress: progressText, updated_at: new Date().toISOString() })
                  .eq("id", jobId)
                  .in("status", ["queued", "running"])
                  .then(() => undefined, () => undefined);
              }
            }, 2_000)
          : undefined;
        const stopHeartbeat = () => {
          if (heartbeat) clearInterval(heartbeat);
        };
        const timeline: string[] = [];
        timeline.push(`${new Date().toISOString().slice(11, 19)} UTC · Selected reasoning effort: ${requestedEffort}`);
        if (scrolltideDraftId) timeline.push(`${new Date().toISOString().slice(11, 19)} UTC · Approved Scrolltide template restored from saved draft`);
        // The agent's words as it types them. They stay until the next words start, so the
        // screen never goes blank between typing and the saved line.
        let spoken = "";
        let lastSpoken = "";
        // One save at a time, newest text wins, so an older step never overwrites a newer one.
        let savingNow = false;
        function setNow(text: string) {
          progressText = text;
          if (!jobId || savingNow) return;
          savingNow = true;
          void (async () => {
            let saved = "";
            for (;;) {
              const live = spoken ? noteText(stripThinking(spoken)) : lastSpoken;
              const now = `${progressText}\n${live}`;
              if (saved === now) break;
              saved = now;
              await supabaseAdmin.from("chat_jobs").update({ progress: progressText, live_text: live || null, steps_done: stepNo, files_changed: progressModel.files.size, updated_at: new Date().toISOString() }).eq("id", jobId).in("status", ["queued", "running"]).then(() => undefined, () => undefined);
              await new Promise((r) => setTimeout(r, 500));
            }
            savingNow = false;
          })();
        }
        const setProgress = (text: string) => {
          trace.log("work.progress", { message: text });
          void trace.flush();
          if (timeline[timeline.length - 1]?.endsWith(text) !== true) timeline.push(`${new Date().toISOString().slice(11, 19)} UTC · ${text}`);
          setNow(text);
        };

        // Shared work record so a fallback model never starts blind.
        const workLog: string[] = [];
        for (const message of body.messages as any[]) {
          if (message?.role !== "assistant") continue;
          for (const part of message.parts ?? []) {
            const type = String(part?.type ?? "");
            if (!type.startsWith("tool-")) continue;
            const input = part?.input ?? {};
            const target = input.path ?? input.file ?? input.query ?? "";
            const state = part?.state === "output-error" ? " (failed)" : "";
            workLog.push(`- ${type.slice(5)}${target ? ` ${String(target).slice(0, 160)}` : ""}${state}`);
          }
        }
        const sharedContext = workLog.length
          ? `\n\nWork already done earlier in this chat (most recent last; previous models may have made these changes — read files before editing, do not redo finished work):\n${workLog.slice(-40).join("\n")}`
          : "";
        // Named asset library: the agent maps "@handle" to the exact URL.
        const { data: assetRows } = await supabaseAdmin
          .from("project_assets")
          .select("handle, url, content_type")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false })
          .limit(60);
        const mentionedHandles = Array.from(lastUserText.matchAll(/@([A-Za-z0-9_\-.]+)/g)).map((m) => m[1]!.toLowerCase().replace(/[.]+$/, ""));
        const requiredAssets = (assetRows ?? []).filter((a) => mentionedHandles.includes(a.handle.toLowerCase()));
        const missingHandles = mentionedHandles.filter((h) => !(assetRows ?? []).some((a) => a.handle.toLowerCase() === h) && !h.includes("."));
        const assetContext =
          (assetRows?.length
            ? `\n\n## Named assets (use these EXACT URLs when the user mentions @name)\n${assetRows
                .map((a) => `- @${a.handle} (${a.content_type?.startsWith("video/") ? "video" : "image"}): ${a.url}`)
                .join("\n")}\nImages go in <img src>, videos in <video src controls playsinline>. Never invent or alter these URLs.`
            : "") +
          (requiredAssets.length
            ? `\n\n## REQUIRED in this turn\nThe user referenced these assets. You MUST write_file so the code literally contains each exact URL below where they asked. Saying it was used without writing the file is a failure.\n${requiredAssets.map((a) => `- @${a.handle} → ${a.url}`).join("\n")}`
            : "") +
          (missingHandles.length && assetRows
            ? `\n\nThese @names are NOT in the asset library: ${missingHandles.map((h) => `@${h}`).join(", ")}. Tell the user plainly instead of inserting a random image.`
            : "");
        let assetRetryDone = false;
        const findUnusedAssets = async () => {
          const missing: typeof requiredAssets = [];
          for (const a of requiredAssets) {
            const { count } = await supabaseAdmin
              .from("files")
              .select("id", { count: "exact", head: true })
              .eq("project_id", projectId)
              .ilike("content", `%${a.url.replace(/[%_]/g, "\\$&")}%`);
            if (!count) missing.push(a);
          }
          return missing;
        };
        // Website cloner: compact blueprint of a linked site. Clone mode (third
        // ⚡ button) or a "clone <url>" message triggers it. MiroMiro (saved admin
        // key) gives a rich design read; the simple fetcher is the fallback.
        const { detectCloneUrl, buildSiteBlueprint } = await import("@/lib/site-cloner.server");
        const anyUrl = lastUserText.match(/https?:\/\/[^\s<>"')]+/i)?.[0]?.replace(/[.,;]+$/, "") ?? null;
        const cloneUrl = detectCloneUrl(lastUserText) ?? (cloneMode ? anyUrl : null);
        let blueprint: string | null = null;
        let cloneSource = "simple";
        if (cloneUrl) {
          const { cloneSiteWithMiroMiro } = await import("@/lib/miromiro.server");
          const miro = await cloneSiteWithMiroMiro(cloneUrl).catch(() => null);
          if (miro) {
            blueprint = miro.blueprint;
            cloneSource = "miromiro";
            if (miro.creditsLeft != null && miro.creditsLeft < 30) {
              trace.log("clone.quota_low", { detail: { creditsLeft: miro.creditsLeft } });
            }
          }
          if (!blueprint) blueprint = await buildSiteBlueprint(cloneUrl);
        }
        if (cloneUrl) trace.log("clone.blueprint", { detail: { url: cloneUrl, ok: Boolean(blueprint), source: cloneSource } });
        const cloneContext = blueprint
          ? `\n\n## Design blueprint of the site to replicate\n${blueprint}\nBuild a responsive page matching this layout, colors, navigation and text. Write original code; use the listed image URLs where fitting.`
          : cloneUrl
            ? `\n\nThe user linked ${cloneUrl} to replicate, but it could not be read. Build your best matching page and say in one line that the site couldn't be read.`
            : "";
        const visualContext = visualBrief ? `\n\n## Visual planner brief\n${visualBrief}\nThis brief was created by the image reader. You are the coding boss: use it as the source of truth and edit the files now. Do not spend tokens re-describing the image.` : "";
        const { vaultPromptSection } = await import("@/lib/admin-vault.server");
        const adminVaultContext = await vaultPromptSection();
        // "/spec", "/plan", "/build"… at the start of a message activates that Brain skill.
        const { loadBrainNotes } = await import("@/lib/admin-vault.server");
        const { activeSkillSection } = await import("@/lib/brain-skills");
        const skillContext = activeSkillSection(lastUserText, await loadBrainNotes());
        const systemPrompt =
          (planMode ? buildPlanSystemPrompt(proj.name, projectBrief) : buildSystemPrompt(proj.name, projectBrief)) +
          sharedContext + assetContext + cloneContext + visualContext + requiredVisualContext + adminVaultContext + skillContext + brainZipContext(brainReferences);
        const baseMessages = await convertToModelMessages(outgoingMessages as UIMessage[]);
        // Messages produced by finished steps of earlier (failed) attempts.
        let carried: any[] = [];

        type Pick = { ref: ModelRef; apiKey: string; baseURL: string };
        let current: Pick = pick;
        const tried = new Set<string>([`${pick.ref.provider}:${pick.ref.model}`]);

        // Browser disconnects must never cost a key or switch models: writes to a
        // closed stream are swallowed and the job keeps running here.
        const safeWriter = (w?: { merge: (s: ReadableStream<any>) => void; write: (c: any) => void }) =>
          w && {
            merge: (st: ReadableStream<any>) => { try { w.merge(st); } catch { /* browser gone */ } },
            write: (c: any) => { try { w.write(c); } catch { /* browser gone */ } },
          };
        const isClientDrop = (msg: string) => /client (closed|disconnect)|ResponseAborted|BodyStreamBuffer|socket hang up|premature close/i.test(msg);
        let clientDropRetries = 0;
        let sameKeyRetries = 0;
        let runUsed = 0;
        let capHit = false;
        let pausedAtKey: number | null = null;
        let stopNote: string | null = null;
        const ledger: any[] = [];
        let lastFinalText = "";
        let actionDone = false;
        const runJob = async (rawWriter?: { merge: (s: ReadableStream<any>) => void; write: (c: any) => void }) => {
          const writer = safeWriter(rawWriter);
          let finalReason: string | undefined;
          let lastError: string | null = null;
          let rounds = 1;
          let stoppedEarly = false;
          let stopCause = "";
          let outOfKeys = false;
          let gateRetries = 0;
          // A part has a whole group to build, so it may be sent back more often.
          const maxNudges = checklist ? PART_NUDGES : MAX_GATE_RETRIES;
          let effortNow = requestedEffort;
          let buildCheckRounds = 0;
          let incompleteReason: string | null = null;
          // Added under the agent's own answer; it must never take that answer's place.
          let buildNote = "";
          let baton = emptyBaton();
          const replyLog: string[] = [];
          const keyNo = (id: string) => poolPositions.get(id) ?? "?";

          for (let attempt = 0; attempt < MAX_ATTEMPTS && !userStopped; attempt++) {
            const isGh = /models\.github\.ai/i.test(current.baseURL);
            const isCf = isCfUrl(current.baseURL);
            progressModel.name = `${current.ref.model} (${current.ref.provider})`;
            const attemptAbort = new AbortController();
            currentAbort = attemptAbort;
            let timedOut = false;
            let handoff = false;
            let attemptNeurons = 0;
            let baseNeurons = 0;
            const cfPool = isCf ? await import("@/lib/cloudflare-pool.server") : null;
            const stepCosts: number[] = [];
            let streamedChars = 0;
            let countSource: "cloudflare" | "estimate" | "uncertain" = "estimate";
            if (cfPool) {
              // Start from the real count Cloudflare shows; fall back to our own count.
              const { data: u } = await supabaseAdmin
                .from("cloudflare_neuron_usage" as any)
                .select("neurons_used")
                .eq("provider_id", current.ref.provider)
                .eq("day", cfPool.utcDay())
                .maybeSingle();
              baseNeurons = Number((u as any)?.neurons_used ?? 0);
              try {
                const acct = /accounts\/([^/]+)\//i.exec(current.baseURL)?.[1];
                const real = acct ? await cfPool.fetchRealNeurons(acct, current.apiKey) : null;
                if (real != null) baseNeurons = Math.max(baseNeurons, real);
              } catch { /* estimate stays */ }
            }
            let failure: string | null = null;
            let finished = false;
            let attemptSteps: any[] = [];
            let attemptStepCount = 0;
            let loopHit = false;
            let stepsWithoutEdit = 0;
            const stall = createStallTracker();
            let stalled = false;
            let lookOnlyHit = false;
            let watchdog: ReturnType<typeof setTimeout> | undefined;
            // Reasoning models on OpenRouter can think silently for a while; give them longer.
            // Ollama on a home PC reads slowly; its connector pings `kick` while it works.
            const isOllama = /^ollama-/.test(current.ref.provider);
            const stepTimeout = isCf ? STEP_TIMEOUT_MS : isOllama ? 180_000 : 90_000;
            const kick = () => {
              if (watchdog) clearTimeout(watchdog);
              watchdog = setTimeout(() => {
                timedOut = true;
                attemptAbort.abort();
              }, stepTimeout);
            };
            kick();
            alive.ping = kick;
            const ollamaFetch = isOllama
              ? (await import("@/lib/ollama-native")).createOllamaNativeFetch({
                  base: current.baseURL,
                  onProgress: (p) => {
                    kick();
                    if (p.stage) progressModel.name = `${current.ref.model} (your PC is reading the request: part ${p.stage} of ${p.stages})`;
                    else if (p.phase === "streaming") progressModel.name = `${current.ref.model} (${current.ref.provider})`;
                  },
                })
              : undefined;
            const model = current.ref.provider === "build-openai"
              ? (await import("@ai-sdk/openai")).createOpenAI({ apiKey: current.apiKey, baseURL: current.baseURL }).responses(current.ref.model)
              : createGroqProvider(current.apiKey, current.baseURL, ollamaFetch, effortNow)(current.ref.model);
            trace.log("attempt.start", { detail: { attempt, provider: current.ref.provider, model: current.ref.model, carried: carried.length } });

            const callStarted = Date.now();
            let firstTokenAt: number | null = null;
            const streamStartedAt = Date.now();
            const injected: { at: number; msg: any }[] = [];
            // The agent's own words are saved before the action they introduce.
            const flushSpoken = () => {
              const text = stripThinking(spoken);
              spoken = "";
              if (text) lastSpoken = noteText(text);
              noteActivity(trace, text);
            };
            const basePrepare = (opts: any): any => {
                createPrepareStep(needsFileChange, trace)(opts);
                const editNote = (lookOnlyAction(stepsWithoutEdit, needsFileChange, !!checklist) === "nudge" ? `\n\n${LOOK_ONLY_NOTE}` : "") + (stalled ? `\n\n${STALL_NOTE}` : "");
                stalled = false;
                if (!cfPool) return editNote ? { system: systemPrompt + editNote } : undefined;
                const total = Math.round(baseNeurons + attemptNeurons);
                // Preflight guard: never send a call whose worst case could pass 9,500.
                const lastCost = stepCosts.length ? Math.max(stepCosts[stepCosts.length - 1]!, stepCosts.reduce((a, b) => a + b, 0) / stepCosts.length) * 1.25 : 500;
                if (editorAuto && (total >= 9000 || !preflightAllowed(total, lastCost))) {
                  handoff = true;
                  trace.log("pool.preflight_block", { detail: { total, projected: total + lastCost, max: PREFLIGHT_MAX } });
                  attemptAbort.abort();
                  return undefined;
                }
                return {
                  system: `${systemPrompt}\n\n## Neuron budget (this key)\nStarted at ${Math.round(baseNeurons)}, used this turn ${Math.round(attemptNeurons)}, now ${total} of the 9,000 soft cap (${Math.max(0, 9000 - total)} left). Finish each step completely; if close to 9,000, end the current step cleanly so the next key can continue.${editNote}${baton.items.length || baton.keyLog.length ? `\n\n${batonNote(baton, `Key #${keyNo(current.ref.provider)}`)}` : ""}`,
                };
              };
            const result = streamText({
              model,
              ...(current.ref.provider === "build-openai" && effortNow !== "auto" && effortSupported("openai", current.ref.model) ? { providerOptions: { openai: { reasoningEffort: effortNow } } } : {}),
              system: systemPrompt,
              messages: [...baseMessages, ...(checklist ? trimCarried(carried, 60, 4_000) : trimCarried(carried))] /* a part keeps the code it read, so it need not read it twice */,
              tools,
              abortSignal: attemptAbort.signal,
              onChunk: ({ chunk }: any) => {
                kick();
                if (chunk?.type === "text-delta") { spoken += String(chunk.text ?? chunk.delta ?? ""); setNow("Typing"); }
                else if (chunk?.type === "tool-input-start") { flushSpoken(); setNow(`Preparing: ${actionLabel(String(chunk.toolName ?? "tool")).toLowerCase()}`); }
                else if (chunk?.type === "tool-call") flushSpoken();
                if (firstTokenAt == null && (chunk?.type === "text-delta" || chunk?.type === "reasoning-delta" || chunk?.type === "tool-call")) firstTokenAt = Date.now();
                if (chunk?.type === "text-delta" || chunk?.type === "reasoning-delta") streamedChars += String(chunk.text ?? chunk.delta ?? "").length;
              },
              onStepFinish: async (step: any) => {
                kick();
                flushSpoken();
                stepNo += 1;
                attemptStepCount += 1;
                attemptSteps = step?.response?.messages ?? attemptSteps;
                const visible = stripThinking(String(step?.text ?? ""));
                // Retries/rounds re-summarize; keep each distinct text once so the
                // final reply never repeats itself.
                if (visible && !replyTexts.some((t) => t.trim() === visible.trim())) replyTexts.push(visible);
                // Only successful writes/edits/deletes count as changed files; reads don't.
                const editedNow = changedPathsFromStep(step);
                for (const p of editedNow) progressModel.files.add(p);
                const acted = actionDoneInStep(step);
                if (acted) actionDone = true;
                stepsWithoutEdit = editedNow.length || acted || sqlWriteInStep(step) ? 0 : stepsWithoutEdit + 1;
                if (lookOnlyAction(stepsWithoutEdit, needsFileChange, !!checklist) === "stop") { lookOnlyHit = true; trace.log("budget.look_only_stop", { detail: { steps: stepsWithoutEdit } }); replyTexts.push(`I stopped after ${stepsWithoutEdit} steps of looking around without changing any file, so I don't keep running without progress. Tell me to continue, or give me the access or command I said is missing.`); }
                let last = "";
                for (const c of (step?.toolCalls ?? []) as any[]) {
                  const path = c?.input?.path ?? c?.args?.path;
                  const name = String(c?.toolName ?? "tool");
                  last = `${name.replace(/_/g, " ")}${typeof path === "string" ? ` ${path}` : ""}`;
                  recentCalls.push(`${name}:${JSON.stringify(c?.input ?? c?.args ?? {}).slice(0, 400)}`);
                  if (/inspect_preview|browser|build_check|typecheck|run_tests/.test(name) && !collabChecks.includes(name)) collabChecks.push(name, name.replace(/_/g, " "));
                }
                if (cfPool) {
                  const counted = countCallSync({ model: current.ref.model, inputTokens: step?.usage?.inputTokens, outputTokens: step?.usage?.outputTokens, chars: String(step?.text ?? "").length });
                  if (counted.source === "uncertain") countSource = "uncertain";
                  const cost = counted.neurons;
                  const { recordNeuronCall } = await import("@/lib/workspace-ai.server");
                  await recordNeuronCall({ user_id: userId, project_id: projectId, request_key: requestKey, section: planMode ? "plan" : needsFileChange ? "build" : "chat", provider_id: current.ref.provider, key_number: poolPositions.get(current.ref.provider), model: current.ref.model, step: stepNo, input_tokens: step?.usage?.inputTokens, output_tokens: step?.usage?.outputTokens, neurons: cost, source: counted.source, action: last || (planMode ? "Planning step" : "Response") });
                  attemptNeurons += cost;
                  stepCosts.push(cost);
                  // Look ahead: stop now if the next step would cross 9,000 (1,000 reserve kept).
                  if (editorAuto && shouldHandoff(baseNeurons + attemptNeurons, stepCosts)) handoff = true;
                  if (runCap != null && runUsed + attemptNeurons >= runCap) { handoff = true; capHit = true; }
                  const tot = Math.round(baseNeurons + attemptNeurons);
                  replyLog.push(`Key #${keyNo(current.ref.provider)} · step cost ${cost} · ${tot.toLocaleString()} / 9,000 · ${Math.max(0, 9000 - tot).toLocaleString()} left`);
                  writer?.write({
                    type: "message-metadata",
                    messageMetadata: { neurons: { key: current.ref.provider, keyNo: keyNo(current.ref.provider), start: Math.round(baseNeurons), used: Math.round(attemptNeurons), step: stepCosts[stepCosts.length - 1] ?? 0, cap: cfPool.SOFT_CAP_NEURONS, log: replyLog.slice(-20) } },
                  });
                }
                for (const tr of (step?.toolResults ?? []) as any[]) {
                  const out = tr?.output ?? tr?.result;
                  const failed = !!out && typeof out === "object" && (out.ok === false || "error" in out && !!out.error);
                  if (stall.record(`${tr?.toolName}:${JSON.stringify(tr?.input ?? tr?.args ?? {}).slice(0, 300)}`, failed)) { stalled = true; trace.log("budget.stall", { detail: { tool: tr?.toolName } }); }
                }
                if (recentCalls.length > 12) recentCalls.splice(0, recentCalls.length - 12);
                const neuronNote = cfPool ? ` · ${(Math.round(baseNeurons + attemptNeurons) / 1000).toFixed(1)}k/9k Neurons` : "";
                setProgress(`Step ${stepNo}${last ? ` · ${last}` : " · thinking"} · ${progressModel.files.size} file(s) changed${neuronNote}`);
              },
              prepareStep: async (opts: any) => {
                const base = basePrepare(opts);
                setNow(opts.stepNumber ? "Thinking about the next step" : "Thinking about your request");
                if (jobId) {
                  const { takeNowMessages } = await import("@/lib/agent-collab.server");
                  const { NOW_NOTE } = await import("@/lib/agent-collab");
                  for (const m of await takeNowMessages(jobId).catch(() => [])) {
                    injected.push({ at: opts.messages.length, msg: { role: "user", content: `${NOW_NOTE}\n\n${m.content}` } });
                    await supabaseAdmin.from("chat_messages").insert({ project_id: projectId, user_id: userId, role: "user", content: m.content });
                    trace.log("inbox.now", { detail: { id: m.id } });
                  }
                }
                if (!injected.length) return base;
                const msgs = [...opts.messages];
                for (const it of [...injected].sort((a, b) => b.at - a.at)) msgs.splice(Math.min(it.at, msgs.length), 0, it.msg);
                return { ...(base ?? {}), messages: msgs };
              },
              stopWhen: [
                stepCountIs(STEP_LIMIT),
                () => handoff,
                () => lookOnlyHit,
                () => {
                  const n = recentCalls.length;
                  const looping = n >= 3 && recentCalls[n - 1] === recentCalls[n - 2] && recentCalls[n - 2] === recentCalls[n - 3];
                  if (looping) loopHit = true;
                  return looping;
                },
              ],
              // Alibaba Model Studio only accepts reply lengths between 10 and 2048.
              maxOutputTokens: isGh
                ? 4_000
                : /aliyuncs\.com|dashscope/i.test(current.baseURL)
                  ? 2_048
                  : maxOutputTokensFor(current.ref),
              onFinish: async ({ finishReason, totalUsage: usage, steps }) => {
                finished = true;
                finalReason = finishReason;
                const costs = steps.map((step) => (step.providerMetadata as any)?.openrouter?.usage?.cost);
                const orCost = costs.length > 0 && costs.every((cost) => typeof cost === "number" && Number.isFinite(cost)) ? costs.reduce((sum, cost) => sum + cost, 0) : undefined;
                const measured = { inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, reasoningTokens: usage?.outputTokenDetails?.reasoningTokens ?? null, effort: effortNow, ...(typeof orCost === "number" ? { costUsd: orCost, costSource: "provider" } : {}) };
                const summary = usageSummary(measured);
                const stepIn = steps.reduce((n, st) => n + (st.usage?.inputTokens ?? 0), 0), stepOut = steps.reduce((n, st) => n + (st.usage?.outputTokens ?? 0), 0);
                if (jobId) await supabaseAdmin.rpc("add_job_usage", { _job: jobId, _in: measured.inputTokens || stepIn, _out: measured.outputTokens || stepOut, _cost: typeof orCost === "number" ? orCost : 0 }).then(() => {}, () => {});
                timeline.push(`${new Date().toISOString().slice(11, 19)} UTC · ${summary}`);
                trace.log("stream.finish", { message: summary, durationMs: Date.now() - streamStartedAt, detail: { finishReason, ...measured, provider: current.ref.provider, model: current.ref.model, section: planMode ? "plan" : needsFileChange ? "build" : "chat" } });
                await trace.flush();
              },
              onError: ({ error }) => {
                failure = errText(error) || "Stream failed";
              },
              onAbort: () => {
                if (timedOut) failure = `${current.ref.model} sent nothing for ${Math.round(stepTimeout / 1000)} seconds`;
              },
            });

            if (writer) {
              // Drop "abort" chunks: a key hand-off or retry aborts one attempt, but the
              // job keeps going on the server. Passing it on made the editor think the
              // whole build stopped and resend it, which then collided with the live run.
              writer.merge(
                result
                  .toUIMessageStream({ sendStart: attempt === 0, sendFinish: false, sendReasoning: true })
                  .pipeThrough(new TransformStream({ transform(chunk, ctl) { if ((chunk as { type?: string }).type !== "abort") ctl.enqueue(chunk); } })),
              );
            }
            // Drain the stream on the server no matter what the browser does.
            await result.consumeStream({ onError: (e) => { failure ??= errText(e); } });
            if (watchdog) clearTimeout(watchdog);
            flushSpoken(); // words from a step that was cut off
            {
              const { recordModelCall } = await import("@/lib/workspace-ai.server");
              const { classifySection } = await import("@/lib/model-calls");
              await recordModelCall({ user_id: userId, project_id: projectId, provider: current.ref.provider, model: current.ref.model, base_url: current.baseURL, section: classifySection({ plan: planMode, imageBuild, fileChange: needsFileChange, skill: request.headers.has("x-forge-skill") }), key_index: poolPositions.get(current.ref.provider) ?? null, started_at: callStarted, first_token_at: firstTokenAt, status: failure || timedOut ? "failed" : "ok", error: failure ?? (timedOut ? "Timed out" : null) });
            }

            // Record the sum of every step's cost. Failed calls that streamed text but
            // reported no tokens are counted from characters, labeled uncertain.
            if (cfPool && attemptStepCount === 0) {
              const { countCall } = await import("@/lib/cf-pool-policy");
              const c = countCall({ model: current.ref.model, chars: streamedChars });
              attemptNeurons = c.neurons;
              countSource = "uncertain";
              const { recordNeuronCall } = await import("@/lib/workspace-ai.server");
              await recordNeuronCall({ user_id: userId, project_id: projectId, request_key: requestKey, section: planMode ? "plan" : "build", provider_id: current.ref.provider, key_number: poolPositions.get(current.ref.provider), model: current.ref.model, neurons: c.neurons, source: c.source, action: "Interrupted call", status: "partial" });
            }
            // The ledger trigger atomically updates the daily key total.
            runUsed += attemptNeurons;
            if (handoff && cfPool) {
              if (attemptSteps.length) carried = [...carried, ...attemptSteps];
              const label = `Key #${keyNo(current.ref.provider)}`;
              baton = mergeBaton(baton, {
                files: [...progressModel.files],
                next: `continue after: ${progressText}`,
                keyLog: [{ key: label, neurons: Math.round(baseNeurons + attemptNeurons), items: `${attemptStepCount} step(s)` }],
              });
              const { handoffNote } = await import("@/lib/cf-pool-policy");
              const nextPos = (Number(keyNo(current.ref.provider)) || 0) + 1;
              carried.push({
                role: "user",
                content: `${batonNote(baton, `Key #${nextPos}`)}\n\n${handoffNote({ completed: [...progressModel.files], remaining: "the rest of the original request", lastError, next: `continue after: ${progressText}`, position: nextPos })}`,
              });
              writer?.write({ type: "message-metadata", messageMetadata: { handoff: { from: label, neurons: Math.round(baseNeurons + attemptNeurons), files: progressModel.files.size } } });
              trace.log("attempt.handoff", { detail: { attempt, provider: current.ref.provider, neurons: baseNeurons + attemptNeurons } });
              failure = null;
              attempt -= 1; // a handoff is not a failure and never uses up an attempt
            }
            const success = finished && !failure && !timedOut && !handoff;
            if (success && requiredAssets.length && !assetRetryDone && !userStopped) {
              const unused = await findUnusedAssets();
              if (unused.length) {
                assetRetryDone = true;
                if (attemptSteps.length) carried = [...carried, ...attemptSteps];
                carried.push({
                  role: "user",
                  content: `Check failed: no project file contains these asset URLs yet: ${unused.map((a) => `@${a.handle} → ${a.url}`).join("; ")}. read_file the page, then write_file it with each exact URL placed where I asked. Do not claim it is done until written.`,
                });
                trace.log("asset.recheck", { detail: { missing: unused.map((a) => a.handle) } });
                finished = false;
                finalReason = undefined;
                attempt -= 1;
                continue;
              }
            }
            // An empty stream with no output counts as a failure too.
            if (success && (stepNo > 0 || replyTexts.length)) {
              // Only a natural finish counts. The 40-step limit and the
              // repeated-call guard mean the work is not done yet.
              const outOfRoom = ranOutOfRoom(finalReason, needsFileChange, planMode);
              const hitLimit = loopHit || outOfRoom || attemptStepCount >= STEP_LIMIT;
              if (!hitLimit) {
                stoppedEarly = false;
                // "Is it really done?" check before calling it Finished.
                if (!planMode && !userStopped) {
                  const changedList = [...progressModel.files];
                  const [changedResult, pathRows] = await Promise.all([
                    changedList.length
                      ? supabaseAdmin.from("files").select("path,content").eq("project_id", projectId).in("path", changedList)
                      : Promise.resolve({ data: [] as any[] }),
                    readAllProjectFiles<{ path: string }>(supabaseAdmin, projectId, "path"),
                  ]);
                  const changedRows = changedResult.data;
                  let gate = completionGate({
                    needsFileChange,
                    actionDone,
                    continueRechecked: gateRetries > 0 && isContinueRequest(lastUserText),
                    changed: changedList.map((p) => ({ path: p, content: (changedRows ?? []).find((r: any) => r.path === p)?.content ?? null })),
                    allPaths: pathRows.map((r) => r.path),
                    // A checklist build always has work left; its file decides, not a "Left:" line.
                    finalText: checklist ? "Part saved" : replyTexts[replyTexts.length - 1] ?? "",
                  });
                  const proven = checklist ? (await (await import("@/lib/build-checklist.server")).closedCount(projectId)) - checklist.closed : 0;
                  if (gate.ok && checklist && !lookOnlyHit && proven < PART_MIN_PROVEN && checklist.closed + proven < checklist.total) {
                    gate = { ok: false, reason: `${proven} checklist item(s) proven in this part so far`, nudge: "You stopped by yourself, but this part is not finished: too few of your items in BUILD_CHECKLIST.md are proven. You have plenty of room left. Do not write another summary; your next output must be a tool call that carries on with the next step you named. Take your items for this part that you can build now, build them, put them live, test them against the live app (browser with as_test_user: true, execute_sql, or the PC), and update their lines with what you ran and what came back. Skip any item that is stuck." };
                  }
                  trace.log("gate.check", { status: gate.ok ? "ok" : "warn", message: gate.ok ? undefined : gate.reason, detail: { changed: changedList.length, retries: gateRetries } });
                  if (!gate.ok) {
                    incompleteReason = lookOnlyHit ? `${gate.reason} after ${LOOK_ONLY_STOP} look-only steps` : gate.reason;
                    if (gateRetries < maxNudges && !lookOnlyHit) {
                      gateRetries += 1;
                      if (attemptSteps.length) carried = [...carried, ...attemptSteps];
                      carried.push({ role: "user", content: isContinueRequest(lastUserText) && !changedList.length ? `${gate.nudge}\nIf every requested change is already saved in the files, change nothing: say so plainly and list only what is still open.` : gate.nudge });
                      recentCalls.length = 0;
                      setProgress(`Check: ${gate.reason} · sending it back to finish (${gateRetries}/${maxNudges})`);
                      finished = false;
                      finalReason = undefined;
                      attempt -= 1;
                      continue;
                    }
                  } else {
                    incompleteReason = null;
                  }
                  // A restarted run no longer knows what it changed before, so it is always checked.
                  if (gate.ok && (needsFileChange || changedList.length || isResume)) {
                    const rows = await readAllProjectFiles<{ path: string; content: string }>(supabaseAdmin, projectId);
                    const { checkProjectBuild, formatBuildIssues, isBundledProject } = await import("@/lib/build-check");
                    const { canTypecheck } = await import("@/lib/typecheck-policy");
                    const bundled = isBundledProject(rows.map((r) => r.path));
                    if (bundled || canTypecheck(rows)) {
                      let bc = bundled ? checkProjectBuild(rows) : { ok: true, checked: rows.length, issues: [] };
                      let label = "Build check";
                      let typeNote = "";
                      if (bc.ok) {
                        label = "Typecheck";
                        // Shown in the chat as its own step, with the result.
                        const shown = withActivity({ typecheck: { execute: async () => {
                          const t = await typecheck(rows);
                          if (t.result && !t.result.ok) bc = t.result;
                          typeNote = t.note;
                          if (!t.ran && canTypecheck(rows)) incompleteReason = t.note;
                          return { ok: t.ran && bc.ok, report: bc.ok ? t.note : formatBuildIssues(bc).replace("Build check", "Typecheck") };
                        } } }, trace, (now) => setNow(now));
                        await shown.typecheck.execute();
                        if (!collabChecks.includes("typecheck")) collabChecks.push("typecheck");
                        trace.log("gate.typecheck", { status: bc.ok ? (/passed/.test(typeNote) ? "ok" : "warn") : "error", message: bc.ok ? typeNote.slice(0, 600) : `${bc.issues.length} error(s) found, sending them back to be fixed` });
                      }
                      const report = formatBuildIssues(bc).replace("Build check", label);
                      if (label === "Build check") trace.log("gate.build_check", { status: "error", message: report.slice(0, 500) });
                      if (!bc.ok) {
                        incompleteReason = `${label} failed: ${bc.issues[0]?.file}:${bc.issues[0]?.line} ${bc.issues[0]?.message}`;
                        if (buildCheckRounds < 3) {
                          buildCheckRounds += 1;
                          if (attemptSteps.length) carried = [...carried, ...attemptSteps];
                          carried.push({ role: "user", content: `${report}\nFix each error in the existing files, changing nothing else, then stop for another check. After changing a backend function, deploy it again. Do not say done while it fails.` });
                          recentCalls.length = 0;
                          finished = false;
                          finalReason = undefined;
                          attempt -= 1;
                          continue;
                        }
                        replyTexts.push(`Not done: the typecheck still fails after 3 repair rounds.\n${report}`);
                      } else {
                        buildNote = `\n\n${typeNote}`;
                      }
                    }
                  }
                  if (gate.ok && !incompleteReason && visualApproved && jobId) {
                    setProgress("Taking real screenshots of the repaired preview");
                    const after = await inspectRequiredPreview();
                    if (after.status === "problems") {
                      incompleteReason = "Screenshot inspection still found preview problems";
                      if (gateRetries < MAX_GATE_RETRIES) {
                        gateRetries += 1;
                        if (attemptSteps.length) carried = [...carried, ...attemptSteps];
                        carried.push({ role: "user", content: `Actual rendered screenshot inspection found problems:\n${after.report}\nRepair these visible problems in the existing source, then stop for another screenshot check. Do not rewrite the project or claim the preview passed.` });
                        recentCalls.length = 0;
                        setProgress("Screenshot check found problems · returning the evidence for repair");
                        finished = false;
                        finalReason = undefined;
                        attempt -= 1;
                        continue;
                      }
                    }
                  }
                }
                break;
              }
              stoppedEarly = true;
              stopCause = loopHit ? "repeated-tool-call guard" : outOfRoom ? "reply length limit" : `${STEP_LIMIT}-step limit`;
              trace.log("round.limit", { detail: { round: rounds, cause: stopCause, steps: stepNo } });
              if (rounds >= MAX_ROUNDS || userStopped) break;
              if (attemptSteps.length) carried = [...carried, ...attemptSteps];
              carried.push({
                role: "user",
                content: `Continuation (round ${rounds + 1} of ${MAX_ROUNDS}): the previous round was cut off by the ${stopCause}, the task is NOT finished. Files already written (trust them): ${[...progressModel.files].slice(-20).join(", ") || "none"}. Do not repeat the same tool call with the same input. Do the remaining work of the original request, then stop with a short summary.${outOfRoom ? " Your last reply reached its length limit, mostly from thinking. Think briefly and start writing now: change ONE file in each step with edit_file or write_file, and keep every step small." : ""}`,
              });
              // Asking again at the same effort only runs out of room again.
              if (outOfRoom && effortNow !== "auto") effortNow = "low";
              recentCalls.length = 0;
              rounds += 1;
              if (editorAuto) {
                const remaining = chain.filter((r) => !tried.has(`${r.provider}:${r.model}`));
                const next = remaining.length ? await pickAvailableModel(remaining, providerKeys, providerRegistry, gateway) : null;
                if (!next || !next.ok) {
                  if (next && !next.ok) lastError = null;
                  outOfKeys = true;
                  break;
                }
                current = next;
                tried.add(`${next.ref.provider}:${next.ref.model}`);
                writer?.write({ type: "message-metadata", messageMetadata: { model: `${next.ref.model.split("/").pop()} · ${next.ref.provider}`, keyPos: poolPositions.get(next.ref.provider) ?? null } });
              }
              setProgress(outOfRoom ? `The model ran out of room in that reply, so it is carrying on with shorter thinking (${rounds} of ${MAX_ROUNDS})` : `Round ${rounds} of ${MAX_ROUNDS} · continuing · ${progressModel.files.size} file(s) changed`);
              finalReason = undefined;
              continue;
            }
            if (userStopped) break;
            lastError = handoff ? "Soft cap handoff" : failure ?? (timedOut ? "Timed out" : "The model returned nothing");
            // A dropped browser connection is not the key's fault: retry the same key.
            if (!handoff && !timedOut && failure && isClientDrop(failure) && clientDropRetries < 3) {
              clientDropRetries += 1;
              if (attemptSteps.length) carried = [...carried, ...attemptSteps];
              lastError = null;
              continue;
            }

            // Keep the finished steps so the next key continues where this stopped.
            if (attemptSteps.length) carried = [...carried, ...attemptSteps];
            if (!handoff) await recordModelStatus(current.ref, /429|rate.?limit/i.test(lastError) ? "rate_limited" : "unavailable", null, lastError);
            trace.log("attempt.failover", { status: "error", message: lastError, detail: { attempt, provider: current.ref.provider } });

            if (!(editorAuto)) {
              // Single-model builds (OpenRouter): a silent or flaky call retries the same
              // model from the last finished step instead of stopping the whole build.
              const { shouldRetrySameModel } = await import("@/lib/build-recovery");
              if (!handoff && !isCf && shouldRetrySameModel(lastError, timedOut, sameKeyRetries)) {
                sameKeyRetries += 1;
                setProgress(`Model went quiet · retrying from step ${stepNo} (${sameKeyRetries}/3)`);
                trace.log("attempt.retry_same", { detail: { attempt, retry: sameKeyRetries, reason: lastError } });
                lastError = null;
                failure = null;
                continue;
              }
              break;
            }
            const P = await import("@/lib/cf-pool-policy");
            const pos = Number(keyNo(current.ref.provider)) || 0;
            if (!handoff) {
              // Only a confirmed daily-allocation error counts as quota; a bare 429 never marks a key used up.
              const kind = P.classifyError(/\b429\b/.test(lastError) ? 429 : null, lastError);
              const decision = P.onKeyError(kind, sameKeyRetries);
              if (decision.action === "retry") {
                sameKeyRetries += 1;
                ledger.push(P.ledgerEntry({ key: pos, filesDone: [...progressModel.files], neuronsThisTurn: Math.round(attemptNeurons), totalAtHandoff: Math.round(baseNeurons + attemptNeurons), source: countSource, reason: `rate limited — retry ${decision.attempt} of ${P.SAME_KEY_RETRIES} in 60s`, successor: pos, retries: sameKeyRetries }));
                setProgress(`Key #${pos} rate limited · retry ${decision.attempt}/${P.SAME_KEY_RETRIES} in 60s`);
                await new Promise((r) => setTimeout(r, decision.delayMs));
                lastError = null;
                attempt -= 1;
                continue;
              }
              if (decision.action === "pause") {
                pausedAtKey = pos;
                ledger.push(P.ledgerEntry({ key: pos, filesDone: [...progressModel.files], neuronsThisTurn: Math.round(attemptNeurons), totalAtHandoff: Math.round(baseNeurons + attemptNeurons), source: countSource, reason: `paused: ${lastError.slice(0, 200)}`, successor: null, retries: sameKeyRetries }));
                break;
              }
            }
            // Handoff or confirmed quota → next key in strict order. Re-check the toggle and cap.
            const live = await readPoolSettings();
            const stop = P.runStopReason({ runUsed, cap: runCap, poolEnabled: editorAuto, userStopped, taskDone: false, atLastKey: !P.nextKey(chain.map((r) => ({ position: Number(keyNo(r.provider)) || 0 })), pos) });
            ledger.push(P.ledgerEntry({ key: pos, filesDone: [...progressModel.files], neuronsThisTurn: Math.round(attemptNeurons), totalAtHandoff: Math.round(baseNeurons + attemptNeurons), source: countSource, reason: handoff ? (capHit ? "run cap reached" : "handoff at 9,000") : `quota: ${lastError.slice(0, 160)}`, successor: stop ? null : pos + 1, retries: sameKeyRetries }));
            sameKeyRetries = 0;
            if (stop) {
              stopNote = stop;
              if (stop === "last_key") outOfKeys = true;
              break;
            }
            const remaining = chain.filter((r) => !tried.has(`${r.provider}:${r.model}`) && (Number(keyNo(r.provider)) || 0) > pos);
            if (!remaining.length) {
              outOfKeys = true;
              break;
            }
            setProgress(`${progressText} · switching to the next key`);
            if (writer) writer.write({ type: "message-metadata", messageMetadata: { model: "switching to the next key…" } });
            const next = await pickAvailableModel(remaining, providerKeys, providerRegistry, gateway);
            if (!next.ok) {
              lastError = next.error;
              outOfKeys = true;
              break;
            }
            current = next;
            tried.add(`${next.ref.provider}:${next.ref.model}`);
            if (writer) {
              writer.write({ type: "message-metadata", messageMetadata: { model: `${next.ref.model.split("/").pop()} · ${next.ref.provider}`, keyPos: poolPositions.get(next.ref.provider) ?? null } });
            }
            lastError = null;
            finalReason = undefined;
          }

          stopHeartbeat();
          currentAbort = null;
          const succeeded = !userStopped && !lastError && finalReason !== undefined;
          const truncated = finalReason === "length";
          const fileCount = progressModel.files.size;
          const counts = `${stepNo} step${stepNo === 1 ? "" : "s"}, ${fileCount} file${fileCount === 1 ? "" : "s"} changed`;
          const isPaused = pausedAtKey != null || stopNote === "cap" || stopNote === "toggle_off";
          let outcome: "finished" | "incomplete" | "stopped_early" | "out_of_keys" | "failed" | "stopped" | "paused" = userStopped
            ? "stopped"
            : succeeded && !stoppedEarly
              ? incompleteReason ? "incomplete" : "finished"
              : isPaused
                ? "paused"
                : outOfKeys
                  ? "out_of_keys"
                  : succeeded && stoppedEarly
                    ? "stopped_early"
                    : "failed";
          if (outcome === "paused") {
            lastError =
              stopNote === "cap" ? `Run cap of ${runCap?.toLocaleString()} Neurons reached (${Math.round(runUsed).toLocaleString()} used).`
              : stopNote === "toggle_off" ? "The Cloudflare pool was turned off."
              : `Key #${pausedAtKey} paused: ${lastError ?? "error"}. Tap Retry or Approve next key.`;
          }
          let startNext: null | (() => Promise<unknown>) = null;
          if (checklist && jobId) {
            const { planNextPart, startPart } = await import("@/lib/build-checklist.server");
            const { next, note } = await planNextPart({ projectId, jobId, model: current.ref.model, state: checklist, filesChanged: builtFiles(progressModel.files), stopped: userStopped, error: outcome === "failed" || outcome === "out_of_keys" ? lastError ?? "The AI build stopped" : null });
            trace.log("checklist.part", { message: note, detail: next as any });
            const problem = outcome === "incomplete" ? `This part still has a problem to fix: ${incompleteReason}\n\n` : "";
            buildNote += `\n\n${problem}${note}`;
            if (next.go) {
              const headers = recoveryHeaders(effortHeaders, { engine: "openrouter", provider: current.ref.provider, model: current.ref.model });
              startNext = () => startPart({ projectId, userId, state: next.state, headers, notes: replyTexts.join("\n\n").slice(-2500) });
              // The part ended, not the build: the next one carries on from the saved files.
              if (!userStopped && outcome !== "finished") { if (outcome === "failed" && lastError) buildNote = `\n\nThis part was cut off: ${lastError.slice(0, 200)}${buildNote}`; outcome = "finished"; }
            } else if (outcome !== "finished") replyTexts.push(note);
          }
          const jobStats = {
            outcome, steps_done: stepNo, files_changed: fileCount, rounds, trace_id: trace.traceId, live_text: null,
            pool_run: false, pool_ledger: ledger.length ? ledger : null, paused_at_key: pausedAtKey,
          } as any;
          const workLogBlock = () => `\n\n<!-- worklog -->\n${jobId ? `<!-- run:${jobId} -->\n` : ""}${timeline.slice(-200).map((t) => `- ${t}`).join("\n")}${progressModel.files.size ? `\n\nFiles changed:\n${[...progressModel.files].map((f) => `- \`${f}\``).join("\n")}` : ""}`;
          if (outcome === "finished") {
            let visualSummary = "";
            if (visualApproved && jobId) {
              try {
                const result = lastVisualResult ?? await inspectRequiredPreview("after");
                visualSummary = `\n\nVisual verification: ${result.status}.\n${result.report}`;
              } catch (e) {
                visualSummary = `\n\nVisual verification: could not verify. ${e instanceof Error ? e.message : "Check unavailable"}`;
              }
            }
            // Everything it said stays in the chat, not only its last words.
            const finalText =
              (replyTexts.join("\n\n").trim() || (truncated ? "" : checklist ? `Part saved: ${counts}.` : `Finished: ${counts}.`)) + buildNote +
              (truncated && !checklist ? "\n\n[[FORGE_CONTINUE]]" : "") + visualSummary;
            if (jobId) {
              await supabaseAdmin.from("chat_jobs").update({
                ...jobStats,
                status: "completed",
                progress: truncated ? "Continuing…" : startNext ? `Part ${checklist!.part} saved · ${counts}` : `Finished · ${counts}`,
                assistant_reply: finalText,
                error: null,
                completed_at: new Date().toISOString(),
              }).eq("id", jobId);
            }
            lastFinalText = finalText;
            if (collabHolder.suggestions?.length) writer?.write({ type: "message-metadata", messageMetadata: { suggestions: collabHolder.suggestions } });
            if (!planMode) await supabaseAdmin.from("chat_messages").insert({ project_id: projectId, user_id: userId, role: "assistant", suggestions: collabHolder.suggestions as any, content: finalText + workLogBlock() });
            await saveProgress({
              status: truncated ? "unfinished" : "finished",
              lastRequest: lastUserText.slice(0, 600),
              lastReply: finalText.slice(-800),
              error: null,
              at: new Date().toISOString(),
            });
          } else {
            const reason =
              outcome === "stopped"
                ? "Stopped by you"
                : outcome === "incomplete"
                  ? `Not finished: ${incompleteReason} · ${counts}. Tap Continue to finish.`
                  : outcome === "stopped_early"
                  ? `Stopped early by the ${stopCause} after ${rounds} round(s) · ${counts}. Tap Continue to finish.`
                  : outcome === "out_of_keys"
                    ? `Out of saved AI keys before the work finished · ${counts}.${lastError ? ` Last error: ${lastError}` : ""}`
                    : lastError || "The AI build stopped";
            const partial = replyTexts.join("\n\n").trim();
            if (jobId) {
              await supabaseAdmin.from("chat_jobs").update({
                ...jobStats,
                status: "failed",
                progress: outcome === "stopped" ? "Stopped" : `${outcome.replace("_", " ")} · ${counts}`,
                assistant_reply: partial || null,
                error: reason,
                completed_at: new Date().toISOString(),
              }).eq("id", jobId).in("status", ["queued", "running"]);
            }
            // What it said before it stopped stays in the chat after your next message too.
            if (partial && !planMode) await supabaseAdmin.from("chat_messages").insert({ project_id: projectId, user_id: userId, role: "assistant", content: partial + workLogBlock() });
            await saveProgress({
              status: userStopped || outcome === "stopped_early" || outcome === "incomplete" ? "unfinished" : "failed",
              outcome,
              lastRequest: lastUserText.slice(0, 600),
              error: reason.slice(0, 600),
              at: new Date().toISOString(),
            });
            if (!userStopped && writer) writer.write({ type: "error", errorText: reason });
          }
          // Queued messages sent while working run next in this same job, in order, so each gets its own reply.
          if (outcome === "finished" && jobId && !planMode && !userStopped) {
            const { takeNextQueued } = await import("@/lib/agent-collab.server");
            const next = await takeNextQueued(jobId).catch(() => null);
            if (next) {
              await supabaseAdmin.from("chat_messages").insert({ project_id: projectId, user_id: userId, role: "user", content: next.content });
              await supabaseAdmin.from("chat_jobs").update({ status: "running", progress: "Working on your next message", completed_at: null }).eq("id", jobId);
              carried.push({ role: "assistant", content: lastFinalText || "Done." }, { role: "user", content: next.content });
              replyTexts.length = 0;
              lastSpoken = "";
              collabHolder.suggestions = null;
              trace.log("inbox.queued", { detail: { id: next.id } });
              return runJob(rawWriter);
            }
          }
          if (startNext) await startNext().catch((e) => trace.log("checklist.start", { status: "error", message: e instanceof Error ? e.message : "Could not start the next part" }));
          if (writer) writer.write({ type: "finish" });
          void browserSession.close();
          void intelTools.close();
          await trace.flush();
        };

        const { keepAlive } = await import("@/lib/wait-until.server");
        const stream = createUIMessageStream({
          originalMessages: body.messages,
          execute: async ({ writer }) => {
            writer.write({
              type: "message-metadata",
              messageMetadata: { model: `${pick.ref.model.split("/").pop()} · ${pick.ref.provider}`, keyPos: poolPositions.get(pick.ref.provider) ?? null },
            });
            // The job is detached from the browser response: a dropped or
            // aborted connection never stops it, and the worker is kept alive
            // until every step and file write has finished.
            const job = runJob(writer as any);
            keepAlive(job);
            await job;
          },
          onError: (error) => errText(error) || "The AI build failed before it could write files.",
        });

        return createUIMessageStreamResponse({
          stream,
          headers: { ...traceHeaders, "x-forge-model-used": `${pick.ref.provider}:${pick.ref.model}`, ...(jobId ? { "x-forge-job-id": jobId } : {}) },
          // Keep the whole job running on the server after the browser disconnects.
          consumeSseStream: ({ stream: s }) => consumeStream({ stream: s }),
        });
      },
    },
  },
});
