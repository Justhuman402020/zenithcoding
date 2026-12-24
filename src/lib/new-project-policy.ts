/** A new project's first task must be planned (Cloudflare) before any build; resumes keep their saved mode. */
export function firstTaskDecision(needsFirstPlan: boolean, planMode: boolean, isResume: boolean): "allow" | "plan-and-clear" | "reject" {
  if (!needsFirstPlan || isResume) return "allow";
  return planMode ? "plan-and-clear" : "reject";
}
