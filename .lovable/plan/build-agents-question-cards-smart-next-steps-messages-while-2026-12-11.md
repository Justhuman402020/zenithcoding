# Build agents: question cards, smart next steps, messages while working, task list

## 1. Question cards, like mine
- When the agent is unsure or needs a quick confirmation, it shows a card in the chat: a short question, 1–4 tappable answers, and an "Other" box where you can type your own answer.
- Some questions allow picking several answers.
- The agent marks the answer it is using for now. It keeps building the parts that don't depend on your answer, and holds the parts that do. If your answer is different, it redoes that part.
- One question per card. Several cards can be open at once, and they stay answerable after the task ends and after you reopen the app.
- Asking is required whenever only you know something: names, prices, a choice between designs, or anything that could cost money. The agent must not ask about things it can find out from the project itself.
- Before asking, the agent tells you in one line what it is working on in the meantime.

## 2. Smart "what to do next" chips (fixed)
- After each finished task, 5–6 tappable suggestions appear under the reply, like the ones in your screenshot.
- They are built from what the agent **just did**: what it changed, what it couldn't test, what failed, and what is waiting on you. Then come the next unfinished items from the project's plan and task list.
- **No repeats.** A suggestion that is already done, was already shown in the last two replies, or no longer fits is left out. If a task is still open, it comes back with updated wording that says what changed. It never comes back as the same text again.
- **No wrong suggestions.** Every chip must point at something real in this project, such as a file, a task, a failed check or the plan. Anything that can't be matched is dropped before it is shown.
- Old chips disappear when a new reply comes in. Only the latest set is tappable.
- Tapping a chip puts its text in the message box, so you can edit it. It never starts work by itself.
- A chip that would cost money is labelled "costs credits" and still needs your approval.

## 3. Talk to the agent while it works, like you do with me
- Keep sending messages while the agent is working. 2, 3 or more in a row, nothing is lost, and each gets its own reply.
- Each message sent during a task shows above the message box with:
  - **Send now**: the agent reads it at its next step and adjusts without stopping. It first replies with one short line, such as "Got it, adding that after this step."
  - **Queued** (default): the agent replies after the current task, in the order you sent them. You can edit or remove a queued message before it starts.
- **Stop** pauses the queue. Sending a new message starts it again.
- Works with the screen off, because the messages are saved in the database.

## 4. A task list per project
- Each project's Brain gets an "Open tasks" list: done, waiting on you, and next.
- The agent updates it as it works. A new request that arrives mid-task is added straight away. The next-step chips use this list.

## How it works (technical)
- Migration (owner-only row-level security):
  - `agent_questions`: project, chat, job, header, question, options, multi, in_use, status, answer
  - `project_tasks`: project, title, status (open/waiting/done), reason, source_message, updated_at
  - `agent_inbox`: job, chat, content, attachments, mode (now/queued), position, status (pending/delivered/done)
  - `chat_messages.suggestions` (jsonb)
  - `chat_jobs.stop_requested` (bool)
- Agent tools (chat-tools.server.ts):
  - `ask_question`: saves a row and returns at once. Rejected if it has more than 4 options or more than one question.
  - `update_tasks`: add, finish or mark waiting.
  - `suggest_next(items[{label, prompt, source, costs?}])`, where `source` names the task, file, check or plan step it comes from.
- Suggestion filter (pure `next-steps.ts`, unit-tested):
  - Drops items whose source doesn't exist, items whose task is done, and repeats of the last two shown sets (normalized text match).
  - Keeps 5–6 items, ordered: from the last task's results first, then open tasks, then plan.
  - If fewer than 5 remain, it asks the agent once for fresh items from the task list.
- Live messages: while a job runs, chat.ts writes new messages to `agent_inbox` instead of rejecting them or starting a second job.
  - The agent loop checks the inbox before each step. A "now" message joins the running conversation, with an instruction to acknowledge in one line and add it to the task list.
  - Queued messages start one by one through the existing saved-build starter, which keeps attachments, effort and engine.
  - This replaces the busy-editor shortcut, so every path passes the same approval and plan-first checks.
  - Edit, remove and Send-now actions are owner-only server functions.
- UI: `QuestionCard.tsx` (buttons, Other input, multi-select, Send; the answer is sent as a user message), `NextStepChips.tsx` (scrolling row, latest only, fills the message box), `InboxTray.tsx` (pending messages with Send now/Edit/Remove), and a Brain "Open tasks" section.
- Agent instructions (chat-agent.server.ts): ask through the tool, never in plain text; one fact per question; check the project first; keep working while waiting; acknowledge mid-task messages first; finish with `suggest_next`.
- Tests:
  - suggestion filter: no repeats, no unmatched source, done tasks removed, 5–6 limit
  - inbox: order, Send-now delivery at the next step, Stop pause
  - question validation
  - no paid model calls

## Not included
- Voice answers and picture-choice questions. These can be added later.
