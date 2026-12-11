# New projects: Supabase setup first, Cloudflare planning always, smart detail boxes

Today a project can already connect its own Supabase (Project address, Public key, optional Private key, Test, Connect) and reuse a saved default from Admin → Backend, but only if you open the Backend badge yourself. This makes it part of starting every new project.

## What you'll see on a new project
1. Create a project. Before any work starts, a card appears: **Set up Supabase**.
   - **Accept saved one** (shown only if you have a saved default): it is tested first; on pass the card says **Successful — Supabase connected**.
   - **Have new one**: boxes open for exactly what's needed — Project address, Public key, and Private key only when the project needs server-side access. Tap **Test** (or Proceed): Wizard checks they really work. Only on pass are they saved and the project shows **Supabase connected**. On fail it says which box is wrong and keeps the rest.
   - **Skip**: work starts without Supabase; you are asked again only when a step truly needs it.
2. **Planning always runs through Cloudflare for a new project's first task**, even if you are in Build mode. You approve the plan, then your selected build engine builds it. Later tasks follow your normal mode.
3. Everything you save shows in **that project's Brain** under **Saved details** (name, "tested ✓ date", values hidden), with Re-test, Replace and Delete. Each project has its own; nothing is shared unless you pick "Accept saved one".

## Boxes only when truly needed (any service, later too)
- The number of boxes matches what that service needs: 1, 2 or 3 boxes, each labelled with where to find it, with the eye button on secret ones.
- Proceed → live free check → save only on pass.
- A box appears only when the agent is about to do a specific step that needs a detail that is missing or just failed, and it names the step. Typing words like "API key" or "Supabase" never opens a box. Already saved and passing → no box.

## Technical details
- Detail catalog (src/lib/detail-catalog.ts): per service the fields (label, secret flag, required-when) and a test. Supabase test = reuse existing project-backend test (reach auth/rest health with public key; private key verified with an admin-only call). Unknown services: format check, labelled "not verified live".
- New-project gate: project gets `setup_state` (pending/connected/skipped); first message waits on the setup card; reuse existing connect/default functions, adding a test-before-save step for the saved default.
- First-task routing: when the project has no completed build yet, chat.ts forces plan mode (Cloudflare) then the existing approval → selected engine flow.
- Agent tool `request_details(service, reason, fields)` replaces single-field request_secret; server refuses to show a card unless those fields are missing or failing for this project. Remove any keyword trigger.
- Brain panel "Saved details" lists project secrets + backend connection metadata with test status; values never shown, sent to models or logged.
- Tests (mocked network, no cost): box count per service, no card on keyword-only text, save only after passing test, saved default re-tested, first task forced to planning, per-project isolation.
