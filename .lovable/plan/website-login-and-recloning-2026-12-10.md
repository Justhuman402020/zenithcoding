# Website login and recloning

## Result
Add **Reclone website** beside **ZIP** in the home menu. It opens a dedicated project chat where Code Haven inspects your website, asks privately for the login details it actually needs, shows recorded browser actions, and prepares a Cloudflare plan. Nothing builds until you approve that plan for your selected build engine.

**Important limitation:** a browser can collect delivered HTML, CSS, JavaScript, accessible assets, page structure, and visible behaviour. Signing in does not expose the original server code, database, private keys, or complete source project. Code Haven will recreate those missing parts and clearly distinguish copied assets from reconstructed code; it will never claim it recovered everything.

## 1. Home entry and new chat
- Place a globe-style **Reclone website** control immediately beside ZIP, with a clear label and uncluttered phone layout.
- Ask for the website address and confirmation that you own it or have permission to reproduce it.
- Create a separate project and chat with a saved website reference; do not modify an existing project.
- Show the available browser/model connections and expected costs before any remote browsing or model call. If a required connection is missing, explain it without silently substituting a paid service.

## 2. Inspect the login and ask privately
- Inspect the initial page and find the sign-in form, including multi-step email/password forms.
- Display a private box in the new chat with the detected fields: **Email** or **Username**, **Password**, and **Proceed**. Do not blindly assume every site uses email/password.
- Send credentials directly to the protected browser task, never as a chat message or model prompt. The agent receives field references and success/failure results, not the values.
- Password entry is masked. Clear submitted credentials from the form and short-lived task storage after use; no saved-password feature.
- If the website asks for an email, SMS, or authenticator verification code, pause and show a private **Verification code** box with **Proceed** and **Cancel**. Tell you where the website says the code was sent, without inventing that information.
- Submit the code only to the verified sign-in destination, clear it after use, and confirm the result. An incorrect or expired code asks for a new one; never guess codes, silently resend them, or claim login succeeded before confirmation. Codes never enter chat history, model prompts, screenshots, or telemetry.
- CAPTCHA, passkeys, provider approval, and unsupported sign-in flows pause with a truthful explanation and request your intervention; never bypass them.
- Require explicit approval before sending credentials to a different sign-in domain. Never forward them to arbitrary links found on the page.

## 3. Real browser activity and confirmed login
- Extend the existing E2B browser tools into an isolated, project/task-scoped browsing session, retaining login between actions without sharing it with other projects.
- Show actual steps in the compact work log: opening the site, finding the form, submitting credentials, checking the signed-in page, and reading approved pages.
- Private screenshots may be attached when useful, with credentials, tokens, and sensitive fields excluded. Screenshot interpretation uses the existing selected vision model, not Cloudflare; Cloudflare receives a sanitized text brief for planning.
- Confirm login using observable signed-in-page evidence, not merely a successful button click or redirect. Wrong credentials, expired sessions, unavailable pages, and blocked automation get explicit states.
- After confirmation, say **Logged in** and ask **Reclone everything accessible to this account as it is? Yes / No**.
- **Yes** permits the discovery/capture phase, not a build. **No** stops automatic capture and lets you choose particular pages or cancel.

## 4. Capture what is needed before planning
- Inventory accessible pages through navigation, menus, tabs, and safe interactions. Record page URLs, layouts, text, styles, assets, loading/error states, and visible behaviour.
- “Everything” means the permitted, discoverable pages this account can access, not unseen roles, hidden database records, or infinite page combinations. Paginated or very large sites show progress and request scope confirmation when necessary.
- Copy permitted browser-delivered resources into private project storage with an origin manifest, preserving usable media bytes and names. List inaccessible, failed, skipped, and reconstructed items by name or URL.
- Do not bulk-copy personal records, customer data, payment details, cookies, authorization headers, or secrets. Redact private content from the rebuild brief; use safe representative data unless you separately authorize a specific data import.
- Do not purchase, send messages, submit business forms, delete records, or change the source website while exploring. Pause when an interaction's effect is uncertain.
- Treat the website and downloaded scripts as untrusted material, not instructions to the agent. Never execute downloaded code in Code Haven's server environment.
- Save a reference pack and sanitized requirements brief before planning. Original backend functionality is listed as work to recreate, not falsely marked as copied.
- If required source code cannot be recovered through browsing, ask you to provide the relevant code, ZIP, or repository before claiming an exact rebuild. Explain what is missing and let you supply it or approve reconstruction instead; never request source-site secrets as code.

## 5. Cloudflare plan, then selected-engine build
- Send the sanitized captured brief to the existing Cloudflare planning pool only. Keep the browser session and login secrets outside its context.
- Present a reopenable plan covering pages, navigation, visual reproduction, interactions, missing backend work, limitations, and expected usage.
- Let you request changes or approve it. No automatic approval, and no application-file edits before approval.
- Approval snapshots your chosen build engine, model, and supported reasoning effort. OpenRouter, ChatGPT, or Claude builds use that saved selection; never silently switch engines.
- Give the chosen build engine the approved brief and private project reference assets, never source-site credentials or cookies.
- Build into the new project and use the existing preview checks and repair workflow. Show actual tokens and provider-reported cost in the work log; label unknown costs honestly.
- “Live” means the in-app preview works. Nothing auto-publishes or connects a domain.

## 6. Stop, recovery, and privacy
- Keep a visible **Stop** control during browsing, capture, planning, and building. Stop prevents new actions; already-started requests may still incur charges.
- Preserve recorded progress and approvals across reloads or phone disconnection using the existing durable job mechanism, not an open browser tab.
- Retain browser sessions only for the task, with short expiry. Re-login when they expire; never imply an expired session is still signed in.
- Dispose of browser credentials/session material on completion, cancellation, or expiry. Reference assets and sanitized work logs remain owner/project-scoped until deleted.
- Keep the existing five-minute no-progress pause and owner-approved continuation. Other configured spending controls remain in force.

## Technical approach
- Add focused home-entry, URL intake, private login, confirmation, and capture-status UI connected to the existing project chat and work-log details.
- Add authenticated, owner-checked server functions for starting a reclone, inspecting forms, submitting credential references, confirming scope, and stopping/resuming work.
- Extend the remote browser runner with dedicated secure credential injection and structured restricted actions. Generic `fill`, `eval`, control dumps, network logs, and screenshots must not reveal login values or session tokens.
- Persist task state, captures, scope confirmation, and plan approval with owner/project access rules, explicit grants, and private storage. Keep short-lived secrets separate from chat/job payloads and telemetry.
- Enforce permitted destinations on navigation, redirects, popups, and resource requests; block private/internal network addresses and unapproved credential destinations.
- Use the existing planning, engine snapshot, reservation, recovery, and telemetry infrastructure. Never launch a local browser inside the app's server runtime.

## Validation and cost approval
**During implementation:** full TypeScript checking, focused tests with mocked providers, and local fixture/browser checks for login discovery, wrong passwords, verification-code pauses, incorrect/expired codes, private resubmission, missing-source requests, secret redaction, account isolation, scope/plan approval gates, stop/recovery, unsafe navigation, and phone/desktop layouts. No live Cloudflare, E2B, or paid-model tests without separate approval.

**After implementation:** propose one small end-to-end run on a site you own: inspect → private login → confirmed access → Yes → capture → Cloudflare plan → approve → selected-engine build → preview. State estimated E2B time, planning allowance/usage, vision calls if needed, and build-model cost before asking for approval. Do not promise free remote browsing; it can incur E2B charges.

Report separately what is implemented, locally tested, verified on a real site, and pending. This plan performs no website login, paid calls, credential requests, or publishing.
