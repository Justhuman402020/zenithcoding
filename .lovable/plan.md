# Build agents: question cards and next-step suggestions

## What you'll get

**1. Question cards, like mine**
- When the agent is unsure or needs a quick yes/no, it shows a card in the chat: a short question, 1–4 tappable answers, and an "Other" box where you can type your own answer.
- Some questions allow picking several answers (for example, which pages to include).
- The agent marks the answer it is using for now. It keeps working on the parts that don't depend on your answer, and holds the parts that do.
- Your answer arrives as a normal message. If it differs from what the agent assumed, the agent redoes that part.
- Several cards can be open at once, one question per card. A card stays answerable after the agent finishes, and also after you close and reopen the app.
- Asking is required: the agent must ask, never guess, when something only you know is unclear, such as a name, a price, a choice between two designs, or whether something should cost money. It must not ask about things it can find out from the project itself.

**2. "What to do next" chips, like the ones in your screenshot**
- After each finished task, the agent shows 2–4 short tappable suggestions under its reply, such as "Publish and test sign-in" or "Build Phase 2".
- Suggestions come from the project's own plan and task list, plus anything left unfinished or untested.
- Tapping a chip puts the text in the message box, so you can edit it before you send. It never starts work by itself.
- A chip that would cost money is labelled "costs credits" and still needs your normal approval.

**3. Talk to the agent while it works, like you do with me**
- You can keep sending messages while the agent is working. Nothing gets lost, and nothing waits in the wrong place.
- Each message you send during a task shows above the message box with two choices:
  - **Send now**: the agent reads it at its next step and adjusts without stopping. It first replies with one short line, like "Got it, adding that after this step."
  - **Queue** (default): the agent replies to it after the current task, in the order you sent them. You can edit or remove a queued message before it starts.
- You can send 2, 3 or more in a row. Each one gets its own reply.
- **Stop** pauses the queue. Sending a new message starts it again.
- This works with the screen off, because the messages are saved in the database.

**4. A task list per project**
- Each project keeps a short "Open tasks" list in its Brain: done, waiting on you, and next.
- The agent updates it as it works, and the next-step chips are taken from it.

## How it works (technical)

- New agent tools in `chat-tools.server.ts`:
  - `ask_question({ header, question, options?[{label, description}], multi_select?, in_use? })` saves a row in a new `agent_questions` table (project, chat, job, status, answer) and returns at once, so the agent keeps working.
  - `suggest_next({ items[{label, prompt, costs?}] })` saves the suggestions on the assistant message.
  - `update_tasks({ add?, done?, waiting? })` keeps the task list in a `project_tasks` table.
- Migration: `agent_questions`, `project_tasks`, `agent_inbox`, and `chat_messages.suggestions` (jsonb). Owner-only row-level security, like the existing project tables.
- UI:
  - `QuestionCard.tsx`: options as buttons, an "Other" input, a multi-select mode, and a Send button. Answering sends `<answer header=…>` as a user message and marks the row answered.
  - `NextStepChips.tsx`: a horizontal scrolling row under the last reply. A tap fills the composer.
  - A Brain "Open tasks" section.
- Live messages:
  - New table `agent_inbox`: job, message, mode (now/queued), status (pending, delivered, done), and position.
  - While a job is running, chat.ts saves new messages there instead of rejecting them or starting a second job.
  - The agent loop checks `agent_inbox` before each step. "Now" messages go into the running conversation as a user turn with an instruction to acknowledge first. "Queued" messages run one after another when the job ends, through the existing saved-build starter, so attachments and settings are kept.
  - Edit, remove and Send-now actions are owner-only server functions. A Stop flag on the job pauses dispatch.
  - This replaces the busy-editor shortcut, so fresh, queued and now messages all pass the same approval and plan-first checks.
- Agent instructions in `chat-agent.server.ts`: ask through the tool instead of in text; one fact per question; check the project first; keep building while waiting; finish with `suggest_next` taken from the task list.
- A pending answer is replayed into resumed and queued jobs through the saved build payload, so it works when the screen is off.
- Server rule: a question with more than 4 options, or with several questions in one, is rejected so the agent re-asks properly.
- Tests: the inbox order, Send-now delivery at the next step, and the Stop pause; plus the question payload rules, how an answer turns into the next message, and how suggestions are picked from tasks. No paid model calls.

## Not included
- Voice answers and image-choice questions. These can be added later.
