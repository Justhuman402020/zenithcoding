// Pure rules for agent question cards and inbox ordering (unit-tested).
export type QOption = { label: string; description?: string; in_use?: boolean };
export type QInput = { header: string; question: string; options?: QOption[]; multi_select?: boolean };

export function validateQuestion(q: QInput): string | null {
  if (!q.header.trim() || q.header.length > 40) return "header must be 1–40 characters";
  const text = q.question.trim();
  if (!text.endsWith("?")) return "ask exactly one question ending with ?";
  if ((text.match(/\?/g) ?? []).length > 1) return "one question per card — call ask_question again for the next one";
  if ((q.options?.length ?? 0) > 4) return "at most 4 options; the card already has an Other box";
  if (q.multi_select && !(q.options?.length)) return "multi_select needs options";
  const labels = (q.options ?? []).map((o) => o.label.trim().toLowerCase());
  if (labels.some((l) => !l) || new Set(labels).size !== labels.length) return "options need distinct labels";
  if (labels.some((l) => l === "other")) return "don't add an Other option; the card has one";
  return null;
}

/** Only Build and Image build agents may ask to publish; Plan and chat helpers never can. */
export type AgentMode = "build" | "image" | "plan" | "chat";
export const canRequestPublish = (mode: AgentMode) => mode === "build" || mode === "image";
/** Saved on the card row so only request_publish (never ask_question) can create a publish card. */
export const PUBLISH_ACTION = "publish";
export const publishRequestOptions = (reason: string) => [{ label: "Publish now", description: reason.trim().slice(0, 300), action: PUBLISH_ACTION }];
export const isPublishRequest = (options: unknown) =>
  Array.isArray(options) && options.length === 1 && (options[0] as { action?: unknown } | null)?.action === PUBLISH_ACTION;
/** A key box is saved on the card row too, so it still shows when the build runs on the server with the screen off. */
export const SECRET_ACTION = "secret";
export const secretRequestOptions = (key: string, reason: string, where?: string | null) => [{ label: key, description: reason.trim().slice(0, 300), action: SECRET_ACTION, ...(where ? { where: where.slice(0, 300) } : {}) }];
export const isSecretRequest = (options: unknown) =>
  Array.isArray(options) && options.length === 1 && (options[0] as { action?: unknown } | null)?.action === SECRET_ACTION;
export const cardKind = (options: unknown): "publish" | "secret" | "question" => (isPublishRequest(options) ? "publish" : isSecretRequest(options) ? "secret" : "question");
/** ask_question keeps only its own fields, so a model cannot forge a publish card. */
export const plainOptions = (options: QOption[] | undefined) =>
  (options ?? []).map((o) => ({ label: o.label, ...(o.description ? { description: o.description } : {}), ...(o.in_use ? { in_use: true } : {}) }));

/** The message the agent receives when the owner answers a card. */
export function answerMessage(header: string, question: string, answer: string) {
  return `<question_answer header="${header.replace(/"/g, "'")}">\n<question>${question}</question>\n<answer>${answer}</answer>\n</question_answer>`;
}

export type InboxRow = { id: string; mode: "now" | "queued"; position: number; status: string; content: string };
/** "Now" messages due at the next step, oldest first. */
export const dueNow = (rows: InboxRow[]) => rows.filter((r) => r.status === "pending" && r.mode === "now").sort((a, b) => a.position - b.position);
/** Next queued message to run after the current task, unless stopped. */
export const nextQueued = (rows: InboxRow[], stopped: boolean) =>
  stopped ? null : rows.filter((r) => r.status === "pending" && r.mode === "queued").sort((a, b) => a.position - b.position)[0] ?? null;

export const NOW_NOTE = "The owner sent this while you were working. First reply with one short line (max 25 words) saying what you're doing and when you'll get to it, add it to the task list with update_tasks, then adjust course or fold it in. Don't abandon in-progress work unless told to stop.";
