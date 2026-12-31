/** Quiet time with no errors before an imported project counts as live. */
export const ZIP_QUIET_MS = 8000;
/** Wait after a fix finishes so the preview rebuilds before checking again. */
export const ZIP_SETTLE_MS = 5000;

export type ZipCheckDecision =
  | { action: "pass" }
  | { action: "fix"; round: number; report: string }
  | { action: "stop"; reason: string };

/** Imports keep repairing until the preview is clean or the owner taps Stop. */
export function zipCheckDecision(input: { buildError?: string | null; previewError?: string | null; roundsUsed: number }): ZipCheckDecision {
  const report = input.buildError
    ? `The project could not be built for the preview:\n${input.buildError}`
    : input.previewError || "";
  if (!report.trim()) return { action: "pass" };
  return { action: "fix", round: input.roundsUsed + 1, report };
}

export function zipFixPrompt(report: string, round: number) {
  return `This project was just imported and the preview has an error (automatic repair round ${round}). Fix the root cause so the site looks and works exactly like the original. Keep every page, route, component, style, image and text. Change only what is needed — do not redesign, remove sections or rewrite unrelated code. Use the existing environment variable names and safe placeholders for missing keys. Start the repair now; do not switch models or wait for another approval:\n\n${report}`;
}
