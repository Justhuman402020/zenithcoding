# src/lib notes

- Model-row greeting tests use the clicked model as a request-only override with the engine's saved credentials; never change build selection or test other engines implicitly.

- Whole-project file reads use readAllProjectFiles (src/lib/project-files.ts) in 500-row pages so imports over 1,000 files reach preview, build checks, export, push and publish without truncation.
- Cloudflare pool rules live as pure functions in src/lib/cf-pool-policy.ts; chat.ts only calls them, so rules stay unit-testable.
- Retain every ZIP/GitHub file: source stays text, binary and unknown formats keep exact bytes as data URLs, failed paths are named, and uploads use timed, retried batches (src/lib/zip-upload.ts). Both import types run the same preview repair loop with the manually selected OpenRouter build model and no round cap until clean or stopped. Namespace builds under .code-haven-build/.
- Site AI chat can run on the owner's Cloudflare pool via a per-project token (src/lib/project-ai-policy.ts rules, /api/public/sites/ai/chat); pool keys never leave Code Haven and the switch stops access instantly.
- Finished React/Vite edits pass build-check.ts links then real tsc in E2B (agent-tools.server.ts), max 3 repairs.
- Legacy saved Ollama builds only go through src/lib/ollama-native.ts (native /api/chat with num_ctx and sliced prompt warm-up); Ollama's /v1 cannot raise its 4k default context and tunnels drop silent waits after ~100s.
- Side chat (assistant.functions.ts) only reads and plans; Yes hands work to the build screen via ?handoff=, where Cloudflare Plan runs before the OpenRouter build, so chat never starts build jobs. Chat images go only to the in-charge chat engine; OpenRouter reads one only after the owner taps Retry with OpenRouter (chat-handoff.ts).
- Claude build (claude-build*.ts): key + model in platform_integration_keys service build_claude, saved only after a free /v1/models test; build screen sends x-forge-build-provider: claude and chat.ts uses Anthropic's OpenAI-compatible endpoint directly with no ping and no fallback to OpenRouter/Cloudflare.

- OpenAI build mirrors Claude settings in service build_openai; use the OpenAI SDK Responses API for tools/images and skip inference pings. New builds cannot use Ollama; recovery retains the saved engine/model.
- Imported projects ask about keys once (projects.key_intake, src/lib/import-intake.ts); missing keys keep their names with safe placeholders and never block a build. No/Done immediately continues the import repair, and SSR imports automatically rebuild as preview-ready Vite + React without a Cloudflare planning card.
- Agent intelligence: Serena runs as a read-only MCP server inside one E2B sandbox per agent task (serena.server.ts, files re-synced before each call); Morph only merges edits the selected model wrote, validated by morph-validate.ts before the store write; both fall back to the normal tools on failure (intel-tools.server.ts).
- Telemetry flows from TraceLogger flush into agent_telemetry_events and, asynchronously with a circuit breaker, Langfuse (telemetry.server.ts); redact via telemetry-redact.ts and never block the agent on telemetry.
- Spending protection rules are pure functions in spend-guard.ts; the import repair loop pauses after the configured minutes without a changed error signature and resumes only on owner Continue.
- Langfuse telemetry uses OTLP/HTTP JSON at /api/public/otel/v1/traces with x-langfuse-ingestion-version: 4 (langfuse-otel.ts); the legacy ingestion and v1 read endpoints answer 410. Read back via /api/public/v2/observations.
- Domain guide: provider detection and step text are pure data in dns-providers.ts, per-record status in domain-records.ts; inspectDomainDns uses only free public DNS. Root domains are steered to www and never get records.

- Build effort is owner-scoped in user_settings, snapshotted in recovery headers before inference, and never applied to Cloudflare planning or unsupported compatibility endpoints; work logs distinguish measured tokens, reported cost, and unknown cost.

- Slash commands share brain-skills parsing and built-in instructions, with saved owner Brain notes taking priority; choosing a command fills the composer instead of sending or granting approval.

- Website reclone (reclone*.ts): one E2B kernel per task keeps the signed-in Playwright browser between calls; its address lives in service-role-only reclone_sessions. Login values and codes go straight to the sandbox and are never stored, logged or sent to a model; only redacted text reaches Cloudflare planning via reclonePlanPrompt.

- Build agents: roster rows in build_agents; chat.ts claims the lowest free slot via claim_build_agent (row lock, one task per agent) and snapshots its model; when all are busy the request becomes an agent_queue row dispatched by the chat_jobs release trigger through pg_net. Rate-limit/credit failures pause the agent and move work once within the same engine only. The Supabase file store rejects stale writes (agent-roster.ts staleWrite) so parallel agents re-read instead of overwriting.
- Agent cards show tokens/cost saved per job (chat_jobs.tokens_in/out, cost_usd via add_job_usage); per-provider concurrency caps live in agent_limits and are enforced inside claim_build_agent so dispatch and direct builds share one rule.
- New projects (projects.backend_setup='pending', needs_first_plan=true by default) show BackendSetupCard before work; saved or new Supabase details are tested before saving. Imports/reclones opt out at insert. chat.ts rejects a non-plan first task via new-project-policy.ts. Key boxes open only from the agent's request_secret tool or a pasted raw key, never from words in a message.
- Project backend public keys pass isPrivateKey (project-backend.server.ts) before any page, preview or test browser gets them; a service_role key in the public slot is treated as not connected.
- Owner's Supabase Management token lives in platform_integration_keys (service supabase_management), falling back to the SB_MAIN_ACCESS_TOKEN secret; Admin → Backend connection replaces it; new-project setup lists/creates projects with it (supabase-account.*), never creates a third active project per org, and copies keys plus the token into the project only after a live test.
- Build agents reach Supabase via execute_sql, supabase_manage (Management API, project or account scope; only deleting a Supabase project is blocked; key values redacted from output), list_supabase_projects and connect_supabase_project; all use the project token or the owner's main key.
