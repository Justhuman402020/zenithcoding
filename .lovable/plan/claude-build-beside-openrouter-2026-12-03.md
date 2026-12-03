# Claude build (beside OpenRouter)

## What you'll get
- **Admin → AI Models → new "Claude build key" card**, next to the OpenRouter build key. Paste your Claude (Anthropic) API key, tap **Test**. The test only lists your models (free — no message is sent, no credits used).
- After a passing test, you see **every model your Claude key can use** (full names, searchable), and tap one to select it for builds. The key is saved only after the test passes; it is never shown again or sent to any prompt.
- **Build screen:** a **Claude** button beside the OpenRouter / Ollama toggle. When on, Build and Image build go to your selected Claude model; the approve button reads **"Approve & build with Claude"**. Tap it again to go back to OpenRouter.
- Cloudflare still does planning only. Chat side stays as it is.
- Nothing is called without your approval; each build still asks Yes first (Claude charges per use on your Anthropic account).

## Steps
1. Store the Claude key in the owner-only Admin AI Models key table (same protection as OpenRouter keys), with a "Test & list models" server function calling Anthropic's free model list.
2. Admin card UI: key input, Test, model list, Select for build.
3. Build engine: add "claude" next to "openrouter"/"ollama" in the build choice, saved per job snapshot so a running build never switches engine.
4. Claude call path for build/image build using the same file-edit tools the OpenRouter builder uses (tool calling via Anthropic Messages API).
5. Tests for: key saved only after passing test, model must come from the tested list, Claude build never falls back to another engine.

## Technical details
- Anthropic: `GET https://api.anthropic.com/v1/models` (headers `x-api-key`, `anthropic-version: 2023-06-01`) for the list; `POST /v1/messages` with `tools` for builds; translate the existing OpenAI-style tool schema to Anthropic format in a small adapter (`src/lib/claude-build.server.ts`).
- Extend `workspace.functions.ts` engine enum and the job engine/model snapshot; `p.$projectId.tsx` toggle stored like `forge.build.ollama`.
- Update AGENTS.md rule: "Build and Image build use OpenRouter, Ollama or Claude as the owner selects; never Cloudflare."
