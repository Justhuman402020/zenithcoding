# Smart detail boxes: GitHub first, only when needed, tested before saving

## What you'll see
1. **New project → GitHub check first.** When you create a new project, before any work starts, a card asks you to connect GitHub. If this project's brain already has working GitHub details, it skips the card and starts.
2. **Right number of boxes.** The card shows exactly the boxes the service needs:
   - GitHub token only → 1 box
   - GitHub token + repository → 2 boxes
   - Token + repository + branch → 3 boxes
   Each box has a label, a short hint of where to find it, and the eye button for hidden values.
3. **Proceed → test → save.** Tap Proceed. Wizard checks the details for real (free check, for GitHub: can this token see the account and the repository/branch). Only if the check passes are they saved. If it fails, the card says which box is wrong (for example "token rejected" or "repository not found") and keeps your other entries so you only fix that one.
4. **Saved in that project's brain.** Saved details appear in the project's Brain tab under a new **Saved details** section (names and "tested ✓ date"; secret values stay hidden). Each project has its own; nothing leaks to other projects. You can re-test, replace or delete them there.
5. **Asked again later only when needed.** During any build, if a step truly needs a missing or broken detail (GitHub, or any other service), the same card appears with the right boxes, and the work waits, then continues after a passing test.

## When a box should NOT appear
- Just mentioning words like "API key", "token" or "GitHub" in your message never opens a box.
- A box opens only when the agent is about to do a step that needs a specific detail that is missing, or a saved one just failed. The agent must name the step ("push to GitHub needs your token").
- If the detail is already saved and still passes, no box.
- Skip button on the new-project card: work starts without GitHub; you'll be asked again only when something actually needs it (like a push).

## Technical details
- New detail-request definitions in a shared catalog (src/lib/detail-catalog.ts): service id, fields (name, label, secret flag, hint), and a test function per service. GitHub test calls GET /user, then /repos/{repo} and /branches/{branch} when given. Unknown services fall back to a format check and say so honestly ("couldn't verify live").
- Replace the agent's single-field request_secret with request_details(service, reason, fields[]); the tool refuses to open a card unless the requested fields are missing or last test failed for this project, so keyword mentions can't trigger it.
- Remove any message-text keyword trigger for the paste box; the only path is the tool call (raw keys you paste are still caught and stored securely as today).
- Server function testAndSaveDetails: owner-checked, runs the test, saves encrypted into existing project secrets only on pass, records tested_at/status per project. Values never enter chat, prompts or logs.
- Brain panel: new "Saved details" list reading project secrets metadata plus test status.
- New-project flow: after creation, a pre-start GitHub step; first build waits until passed or skipped.
- Tests: field counts per request, no card on keyword-only messages, save only after passing test (mocked network), per-project isolation.
- No paid calls; GitHub checks are free.
