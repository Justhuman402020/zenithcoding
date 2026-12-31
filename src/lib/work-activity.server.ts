import type { TraceLogger } from "./trace.server";
import { actionLabel, actionTarget } from "./work-activity";
import { redactKeys } from "./key-policy";
import { safeLogText } from "./work-log";

const clean = (text: string, max: number) => safeLogText(redactKeys(text)).slice(0, max);

/** The agent's words exactly as they are saved, so live and saved text can be matched. */
export const noteText = (text: string) => clean(text.trim(), 20_000);

/** Saves what the agent said, so its words show in the chat when the build runs on the server. */
export function noteActivity(trace: TraceLogger, text: string) {
  const message = noteText(text);
  if (!message) return;
  trace.log("agent.note", { message });
  void trace.flush();
}

/** Records every tool the moment it starts and again when it ends, so no action can run unseen. */
export function withActivity<T extends Record<string, any>>(tools: T, trace: TraceLogger, onStart: (label: string) => void): T {
  const out: Record<string, any> = {};
  for (const [name, def] of Object.entries(tools)) {
    if (typeof def?.execute !== "function") { out[name] = def; continue; }
    out[name] = {
      ...def,
      execute: async (input: unknown, options: any) => {
        const callId = String(options?.toolCallId ?? crypto.randomUUID());
        const target = clean(actionTarget(name, input), 160);
        const started = Date.now();
        trace.log("step.start", { detail: { tool: name, callId, target } });
        void trace.flush();
        onStart(actionLabel(name, target));
        const done = (error?: string) => {
          trace.log("step.done", { status: error === undefined ? "ok" : "error", durationMs: Date.now() - started, ...(error ? { message: clean(error, 600) } : {}), detail: { tool: name, callId, target } });
          void trace.flush();
        };
        try {
          const result = await def.execute(input, options);
          const r = result as { ok?: unknown; error?: unknown; report?: unknown } | null | undefined;
          const failed = !!r && typeof r === "object" && (r.ok === false || !!r.error);
          done(failed ? String((typeof r.error === "string" && r.error) || (typeof r.report === "string" && r.report) || "This step did not work.") : undefined);
          return result;
        } catch (e) {
          done(e instanceof Error ? e.message : String(e));
          throw e;
        }
      },
    };
  }
  return out as T;
}
