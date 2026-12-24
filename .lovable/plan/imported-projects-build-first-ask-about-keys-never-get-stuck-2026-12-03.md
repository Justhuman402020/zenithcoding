# Imported projects: build first, ask about keys, never get stuck

## What's really wrong today
- Your last import isn't blank because of missing keys. Missing keys already get safe stand-ins. It's blank because the imported project is a TanStack Start site, and the preview says "can't be built in the browser". Nothing tries to fix that.
- The big "12 of 14 keys missing" table opens on top of the screen and makes it look like keys are the problem.

## New import flow
1. You import a project (GitHub or ZIP).
2. Code Haven scans it straight away: which kind of site it is, and which API keys it uses.
3. A message shows up in the build chat:
   "I found 14 keys this project uses (2 already saved). Do you have the API keys? Yes / No"
4. **Yes**: a form opens in the chat with one box for each missing key (name, what it's for, where to get it). Saving stores the keys safely. Any box you leave empty counts as skipped.
5. **No**: the chat says "Keys skipped. You can add them later in Setup." The build carries on with safe stand-ins.
6. Then it builds:
   - If the site can run in the preview as it is, it builds and shows the preview.
   - If it can't (like TanStack Start or Next.js), the chat says so and offers "Rebuild as a preview-ready site? Yes / No". Yes sends it through your usual route: Cloudflare plans the conversion, you approve, and OpenRouter (or Claude/ChatGPT if you picked one) rebuilds it as a Vite + React site that works in the preview. Your original files are kept in history.
7. Missing keys never stop a build. Features that need a key show a small "add key" note instead.

## Smaller changes
- The Setup table starts closed after an import and shows "Keys skipped. Add any time" instead of the red warning when you chose No.
- Your Yes/No answer is saved for each project, so the question isn't asked again on reload. A new import, or new keys found later, asks again.

## Technical details
- `src/lib/import-intake.ts` (pure, tested): `detectFramework(files)` reuses the SSR check from `browser-build.ts`; `keyQuestion(detected, saved)`; `nextStep(answer, framework)` → `build` | `offer-rebuild`.
- Store the answer in the project's settings (`key_intake: "asked" | "provided" | "skipped"`, plus the detected key list) through a small migration on the existing projects table, with RLS left unchanged.
- In `p.$projectId.tsx`, after import, put an intake card into the build chat. Yes reuses `SecretRequestCard` in multi-key mode. No records "skipped" and continues.
- In the SSR case, the "can't be built" preview error becomes a chat card. Yes goes through the existing handoff: Cloudflare Plan first, then Approve & build with the selected build engine. The plan prompt asks for a Vite + React conversion that keeps the pages, styles and env names.
- `SetupMatrix` starts collapsed and reads the saved intake state.
- Tests: the key-question counts, Yes → form, No → skipped → build continues, SSR → offer rebuild. No live model calls in tests.
- Nothing builds or rebuilds without your Yes. The rebuild runs on your selected engine, so it uses your normal build credits.
