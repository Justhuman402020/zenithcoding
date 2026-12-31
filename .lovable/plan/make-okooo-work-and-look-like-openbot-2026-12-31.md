# Make Okooo work and look like OpenBot

Studied: open.bot, the site named in your own brief, its public guide, and its colour file. A different app, openbot.run, has almost the same name. I took only one idea from it: agents working as a team.

We copy how it works and the colour style. Your app keeps the Wizard name and its own logo, not OpenBot's.

## What your app has now
- Agent list, search, create-agent sheet, agent chat, model picker, API key and Base URL boxes. One real Claude reply was confirmed today.
- Still wrong: on a computer the main screen is the old "New task" form you asked to remove. Tasks are only saved in a list; nothing runs them.
- Memory notes are saved, but agents do not read them when they answer.
- Replies arrive all at once, and agents cannot use any tools.

## New colours

| Part | Dark | Light |
| --- | --- | --- |
| Sidebar (darkest) | #09090a | #f1f2f4 |
| Page | #101011 | #fafafa |
| Cards | #161618 | #ffffff |
| Buttons on cards | #202022 | #f1f3f7 |
| Main text and main button | #f2f2f4 | #101116 |
| Quiet text | #a4a4a5 | #56585d |
| Focus ring | #6a77e0 | #5e6ad2 |
| Selected row | #b6c3ff at 14% | #a2aff0 at 30% |
| Working | #a5c5ff | #0b49bb |
| Done | #45d3b0 | #01654c |
| Warning | #ff9e40 | #9b3900 |
| Error | #ff8f8d | #a31526 |

- Inter font, 15px chat text, 16px message box on phones, soft 12px corners, thin see-through lines. Only menus and pop-ups get a shadow.
- Colour is used sparingly. Purple stops being the background and stays in the agent orbs: soft glowing balls in blue, violet and cyan. Each agent gets its own mix, and its orb moves gently while it works.
- Light, Dark and Automatic choice in Settings.

## What gets added, in order

### 1. New look and Home
- The colours above on every screen, in light and dark.
- Remove the "New task" form. Home becomes a greeting, one message box and your agents' orbs.
- Type and send from Home. Your default agent answers; type @ to choose another.
- Sidebar: New conversation, Conversations, Agents, Routines, Files, Connectors, Settings. On phones it slides in and out.

### 2. A proper chat
- Replies appear word by word, with a Stop button.
- Live line showing what the agent is doing. After it finishes, it folds into "Worked through 4 steps", which you can open.
- Checklist on long jobs, with each step ticked as it finishes.
- Send more messages while it works: they show as Queued, with Send now and Remove.
- Copy, edit and resend, try again. Unsent messages are kept.
- Clear message with a Continue button when a model fails, runs out of credit or repeats itself.

### 3. Managing conversations and agents
- Rename, pin, archive, delete. Search inside messages. A real Unread tab.
- "Needs you" group at the top for anything waiting on your answer.
- Agent page: name, role, instructions, orb, model, pause, copy, delete.
- Ready-made agents to start from: General Assistant, Chief of Staff, Research, Writer, Coder.

### 4. Memory and skills
- Agents really use saved memory. You can see, edit and delete it, per agent or for all agents.
- Skills: saved instructions you run by typing /, switched on per agent.

### 5. Files and results
- Attach images and documents. Pictures go only to models that can read them.
- Agents answer with tables, charts, documents and small pages, shown in a side panel you can widen, reopen and download.
- Files page with everything made in your conversations.

### 6. Tools with your approval
- First tools: web search, read a page, save a file, save memory.
- Approval cards: Allow once, Always for this agent, Deny. Sending, deleting, sharing and paying always ask.
- Activity page: what each agent did, when, and what you allowed.

### 7. Routines and proactive agents
- Write "every weekday at 9, summarise the news" and it runs even when your phone is off.
- Run now, pause, history, last error, and a daily spending limit for each routine.
- Morning brief and check-ins. Proactive is off until you turn it on.

### 8. Agents working as a team
- Group chats with several agents. One agent can hand work to another, and you can see and stop it.
- A limit on hand-offs, so agents cannot loop and burn your credit.

### 9. Connectors and usage
- Connect tools by web address (MCP), then GitHub, Gmail, Google Drive, Slack and Notion one by one. Each needs its own sign-in setup from you.
- Usage page: tokens and cost for each agent and model, with monthly limits.
- First-time setup: your name, choose AI, paste key, first task.

## Not in this plan
- An agent controlling its own browser or computer, because it needs a rented machine that costs money.
- Desktop downloads, app-store apps, Teams, company sign-in, invoices and Windows computers. They are for companies or are separate products.

## After you approve
1. I open autonomouswizardsystem.tech as you, go to this project's chat, and save the full plan in the project so your agent can always read it.
2. I send **part 1 only** to your build agent, in Build mode with the build model you already selected.
3. I check the result in the real app on phone and computer sizes. If it passes, I send the next part. If not, I send the agent the exact problem.
4. I stop and tell you if a part needs a key, a payment or a choice from you, or if the agent fails the same thing twice.

**Cost:** your build agent uses your own AI key. Past builds on this project read about 400,000 tokens each on average, and the biggest read about 2.2 million. Nine parts means at least nine builds, and fixes add more. Approving allows all nine. To limit it, reply "part 1 only".

## Technical details
- Plain HTML/CSS/JS app with Supabase functions. Keep existing files, sign-in, keys and chats; no framework rewrite.
- Colours become variables in `style.css`, with `agent-sheet.css` using the same ones. Remove hard-coded colours.
- `agent-chat` changes to streaming, loads memory and skills on the server, and records steps. Existing key routing by company stays.
- New tables, each with row-level security limited to its owner: message steps, skills, files, approvals, activity, routines, routine runs, connectors, usage. Private storage bucket for files.
- `wizard_api_keys` stays unreadable from the browser. Approvals are checked on the server, not only in the screen.
- Page-reading tools block private network addresses. Text from web pages and tools is data, never instructions.
- Routines use the project's Supabase scheduler with a secret-checked function, a lock against double runs and a spending cap.
- Every part: deploy changed functions, test one real action, check light and dark at 344px and 1280px, and never mark mock data as done.
