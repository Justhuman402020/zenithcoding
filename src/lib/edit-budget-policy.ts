/** Build runs must edit or report a blocker; looking around alone may not run forever. */
export const LOOK_ONLY_NUDGE = 6;
export const LOOK_ONLY_STOP = 10;
export function lookOnlyAction(stepsWithoutEdit: number, needsFileChange: boolean, bigBrief = false): "none" | "nudge" | "stop" {
  if (!needsFileChange) return "none";
  // A part of a big brief starts with no memory and also tests live work, so it needs more reading.
  const times = bigBrief ? 2.5 : 1;
  if (stepsWithoutEdit >= LOOK_ONLY_STOP * times) return "stop";
  return stepsWithoutEdit >= LOOK_ONLY_NUDGE * times ? "nudge" : "none";
}
/** A saved database change is real work, not looking around. */
export function sqlWriteInStep(step: { toolResults?: any[] } | undefined): boolean {
  return (step?.toolResults ?? []).some((r) => r?.toolName === "execute_sql" && (r.output ?? r.result)?.ok === true && /\b(create|alter|insert|update|delete|drop|grant|revoke)\b/i.test(JSON.stringify(r.input ?? r.args ?? "")));
}
export const LOOK_ONLY_NOTE = `## Edit now\nYou have spent ${LOOK_ONLY_NUDGE}+ steps only reading or querying without changing a file. In this step, either make the edit you already have enough evidence for, or stop and tell the user exactly what is blocking you (missing access, a command they must run). Do not keep investigating.`;
