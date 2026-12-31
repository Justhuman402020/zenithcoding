export type Draft = { content: string; attachments: unknown[]; fromDevice: string; updatedAt: string } | null;

/** What a device does with a handed-over draft: fill an empty box, offer it when the box has text, or ignore it. */
export function draftAction(input: string, draft: Draft, myDevice: string, dismissedAt: string | null): "fill" | "offer" | "ignore" {
  if (!draft || (!draft.content.trim() && draft.attachments.length === 0)) return "ignore";
  if (draft.fromDevice === myDevice) return "ignore";
  if (dismissedAt && dismissedAt === draft.updatedAt) return "ignore";
  if (input.trim() === draft.content.trim()) return "ignore";
  return input.trim() ? "offer" : "fill";
}
