# Agent roster: multiple models per provider, parallel work, agent inbox

## Result
Each build provider (OpenRouter, ChatGPT, Claude) gets an ordered list of agents: 1st, 2nd, 3rd, 4th, 5th model and more, up to 20 agents in total. Example: OpenRouter 1st = Haiku, 2nd = another model, 3rd = DeepSeek. When you send new work while something is already running, it goes straight to the next free agent instead of waiting. A new **Agents** section in the chat inbox shows every agent as **Working**, **Ready** or **Paused/Failed**, with the project and task it's on, so you can run up to 10 projects at once.

## 1. Choosing agents
- In AI Models, each provider row gets **Add 2nd model / 3rd / 4th / 5th…** slots, each a model picker with its own **Test hi** button. Drag or arrow buttons reorder them; remove any slot.
- A slot is saved only after its free check passes (same rule as today). Up to 20 slots across all providers.
- The 1st slot stays your main build model; nothing changes for single-agent use.

## 2. Picking an agent for new work
- New work takes the lowest-numbered **Ready** agent of the provider you selected in **Build with**. If all of that provider's agents are busy, it waits in line and starts the moment one frees up (shown as "Waiting for an agent").
- If an agent hits a rate limit or runs out of credit, it's marked **Paused** with the real reason and the work moves to the next Ready agent of the same provider. It never switches to Cloudflare or another provider by itself.
- Running work keeps the agent it started on (engine, model and effort are snapshotted, as today).
- Planning still runs on Cloudflare; only approved builds use the roster.

## 3. One task per agent, always
- An agent never holds two tasks. A second task, in the same project or any other, goes straight to a different free agent and runs at the same time.
- If two tasks in the same project change the same file, the later one re-reads it and redoes its change instead of overwriting the other's work.
- Only when every agent of the selected provider is busy does work wait, and it starts on the first agent that frees up.

## 4. Agents inbox
- New **Agents** tab in the chat inbox: one card per agent with provider, model, slot number, state, current project/task with its live work log, run time, tokens and cost, and today's totals.
- Tap a working card to open its work log; tap **Stop** to stop only that task.
- Waiting work is listed under the agents with its position in line and a cancel button.
- Works across devices and survives the phone going offline (state comes from saved jobs, not the open tab).

## 5. Limits and costs
- Optional per-agent and total running-task caps in Admin (off by default), plus the existing spending limits and 5-minute no-progress pause.
- Running 10 tasks at once costs roughly 10 times as much as one; the inbox shows the live total.
- No paid tests during the build. Afterwards I'll propose one small two-agent test with its estimated cost for your approval. Nothing publishes.

## Technical details
- New owner-only table `build_agents` (user_id, provider, model, slot, label, state, paused_reason, last_used_at), RLS by owner; existing single build-model settings become slot 1 by backfill.
- `chat_jobs` gets nullable `agent_id`; a database function `claim_build_agent(provider)` atomically picks the lowest free Ready slot (row lock) so two requests can't grab the same agent. Release on completion, failure, stop or stale heartbeat in the existing recovery path.
- chat.ts: replace the client-side "busy, queue it" wait for builds with claim → run; when none free, insert a `queued` job that the existing database starter dispatches when an agent is released (event-driven, no polling cron).
- Rate-limit/credit errors (429/402) set the agent Paused and re-queue the job once to the next agent of the same provider.
- Same-project conflicts: per-file content hashes recorded on read; the write tool rejects stale writes and makes the agent re-read (pure rule in a policy module with tests).
- UI: AgentSlotsEditor inside OpenAI/Claude/OpenRouter build settings; AgentsInbox tab in chats.index.tsx using realtime updates on build_agents and chat_jobs.
- Tests: slot ordering, claim exclusivity, pause-and-move rule, no cross-provider fallback, stale-write rejection.
