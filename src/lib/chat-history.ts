export type ChatRow = { id: string; role: string; content: string; created_at?: string };

/**
 * Remove back-to-back rows with the same role and identical text. These came
 * from an older double-save bug and only add noise to the model context.
 */
export function dedupeChatRows<T extends ChatRow>(rows: T[]): T[] {
  return rows.filter(
    (row, index, all) =>
      index === 0 ||
      row.role !== all[index - 1]!.role ||
      row.content.trim() !== all[index - 1]!.content.trim(),
  );
}

/**
 * Drop questions that never got an answer. An unanswered question is any user
 * row with no assistant row after it. Keeping them made every later build
 * resend a growing pile of dead text, which pushed real work out of the
 * model's context window and cut replies short.
 */
export function dropUnansweredUserRows<T extends ChatRow>(rows: T[]): T[] {
  const kept: T[] = [];
  for (let index = rows.length - 1, seenAssistant = false; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.role === "assistant") {
      seenAssistant = true;
      kept.push(row);
      continue;
    }
    if (row.role === "user" && !seenAssistant) continue;
    if (row.role === "user") seenAssistant = false;
    kept.push(row);
  }
  return kept.reverse();
}

export function cleanChatRows<T extends ChatRow>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

/** History reads must finish successfully before a caller replaces its screen. */
export async function readSavedMessages<T>(client: { from: (table: string) => any }, table: string, scope: string, id: string, select: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; ) {
    const { data, error } = await client.from(table).select(select).eq(scope, id)
      .order("created_at").order("id").range(offset, offset + 199);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    if (!page.length) return rows;
    rows.push(...page);
    offset += page.length;
  }
}

/** A delayed saved copy must never wipe messages already visible on this device. */
export function mergeSavedMessages<T extends { id: string; role: string; parts: unknown[] }>(current: T[], saved: T[]): T[] {
  const ids = new Set(saved.map((message) => message.id));
  const text = (message: T) => message.parts.map((part) => {
    const p = part as { type?: string; text?: string };
    return p.type === "text" ? p.text ?? "" : "";
  }).join("").trim();
  const savedUserTexts = new Set(saved.filter((message) => message.role === "user").map(text));
  const pending = current.filter((message) => !ids.has(message.id) &&
    // Fixed status lines from older versions were never real replies.
    !(message.role === "assistant" && /^(I'm on it\. You can turn your screen off\.|Your build is running on the server\.)$/.test(text(message))) &&
    !(message.role === "user" && text(message) && savedUserTexts.has(text(message))));
  return [...saved, ...pending];
}
