import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, CircleAlert, Globe, Loader2, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { RecloneView } from "@/lib/reclone.functions";
import { approveLoginHost, captureReclone, copyReclone, getReclone, inspectReclone, markReclonePlanned, skipReclone, stopReclone, submitReclone } from "@/lib/reclone.functions";

const BUSY = new Set(["inspecting", "capturing", "copying"]);

/** The reclone conversation inside a project: private login boxes, live steps, Yes/No, then Cloudflare planning. */
export function RecloneFlow({ projectId, onPlan }: { projectId: string; onPlan: (brief: string) => Promise<void> | void }) {
  const fns = {
    get: useServerFn(getReclone), inspect: useServerFn(inspectReclone), approve: useServerFn(approveLoginHost), submit: useServerFn(submitReclone),
    skip: useServerFn(skipReclone), capture: useServerFn(captureReclone), copy: useServerFn(copyReclone), planned: useServerFn(markReclonePlanned), stop: useServerFn(stopReclone),
  };
  const [task, setTask] = useState<RecloneView | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [choosing, setChoosing] = useState(false);
  const [pages, setPages] = useState("");
  const [progress, setProgress] = useState<string | null>(null);
  const stopped = useRef(false);
  const started = useRef(false);

  useEffect(() => { void fns.get({ data: { projectId } }).then(setTask).catch(() => {}); }, [projectId]);

  async function act(label: string, fn: () => Promise<RecloneView | null>) {
    setWorking(label);
    try { const next = await fn(); if (next) setTask(next); }
    catch (e) { toast.error(e instanceof Error ? e.message : "That step failed"); void fns.get({ data: { projectId } }).then(setTask).catch(() => {}); }
    finally { setWorking(null); }
  }

  // Opening the reclone chat starts the browser once; later states wait for you.
  useEffect(() => {
    if (task?.status === "new" && !started.current) { started.current = true; void act("Opening the website", () => fns.inspect({ data: { taskId: task.id } })); }
  }, [task?.status]);

  // Copy captured files in batches, then hand the cleaned summary to Cloudflare planning.
  useEffect(() => {
    if (!task || task.status !== "copying" || working) return;
    stopped.current = false;
    void act("Saving copied files", async () => {
      let offset = 0; let last: RecloneView | null = null;
      for (;;) {
        if (stopped.current) return last;
        const r = await fns.copy({ data: { taskId: task.id, offset } });
        last = r; setProgress(`Saved ${Math.min(r.next, r.total)} of ${r.total} files`);
        if (r.status !== "copying" || r.next >= r.total) return r;
        offset = r.next;
      }
    });
  }, [task?.status]);

  useEffect(() => {
    if (!task || task.status !== "captured" || !task.brief || working) return;
    const brief = task.brief;
    void act("Asking Cloudflare for the plan", async () => { await onPlan(brief); return fns.planned({ data: { taskId: task.id } }); });
  }, [task?.status]);

  if (!task) return null;
  const busy = Boolean(working) || BUSY.has(task.status);
  const fields = task.login_fields;
  const send = () => {
    const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ""));
    setValues({});
    void act("Signing in", () => fns.submit({ data: { taskId: task.id, values: filled } }));
  };
  const finished = task.status === "planned" || task.status === "stopped";

  return (
    <section className="space-y-3 rounded-lg border border-primary/40 bg-card p-3" aria-label="Website reclone">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-primary" />
          <p className="truncate text-sm font-medium">Reclone · {task.site_url}</p>
        </div>
        {!finished && <Button size="sm" variant="outline" onClick={() => { stopped.current = true; void act("Stopping", () => fns.stop({ data: { taskId: task.id } })); }}><Square className="h-3.5 w-3.5" /> Stop</Button>}
      </header>

      <ol className="max-h-56 space-y-1 overflow-y-auto text-xs">
        {task.steps.map((s, i) => (
          <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            {s.state === "error" ? <CircleAlert className="mt-0.5 h-3.5 w-3.5 text-destructive" /> : s.state === "ok" ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-primary" /> : <span className="mt-1 h-2 w-2 rounded-full bg-muted-foreground" />}
            <span className="break-words text-muted-foreground">{s.text}</span>
          </li>
        ))}
        {working && <li className="flex items-center gap-2 text-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {working}{progress && task.status === "copying" ? ` · ${progress}` : "…"}</li>}
      </ol>

      {task.error && !busy && <p className="text-xs text-destructive">{task.error}</p>}

      {!busy && (task.status === "needs_login" || task.status === "needs_code") && fields.length > 0 && (
        <form className="space-y-2 rounded-md border border-border p-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <p className="text-sm font-medium">{task.status === "needs_code" ? "Verification code" : "Login details for this website"}</p>
          {task.status === "needs_code" && <p className="text-xs text-muted-foreground">{task.hint ? `The website says: ${task.hint}` : "The website asked for a code. Check where the website sends your codes."}</p>}
          {fields.map((f) => (
            <label key={f.ref} className="block space-y-1 text-xs">
              <span className="text-muted-foreground">{f.kind === "password" ? "Password" : f.kind === "code" ? "Code" : f.kind === "email" ? "Email" : f.label}</span>
              <Input type={f.kind === "password" ? "password" : f.kind === "email" ? "email" : "text"} inputMode={f.kind === "code" ? "numeric" : undefined}
                autoComplete={f.kind === "code" ? "one-time-code" : "off"} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                value={values[f.ref] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.ref]: e.target.value }))} />
            </label>
          ))}
          <p className="text-[11px] text-muted-foreground">Sent only to the private browser for this website. Never saved, shown in chat or given to an AI model.</p>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!Object.values(values).some(Boolean)}>Proceed</Button>
            {task.status === "needs_code" && <Button type="button" size="sm" variant="ghost" onClick={() => void act("Stopping", () => fns.stop({ data: { taskId: task.id } }))}>Cancel</Button>}
          </div>
        </form>
      )}

      {!busy && task.status === "needs_login" && fields.length === 0 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void act("Continuing", () => fns.skip({ data: { taskId: task.id } }))}>Continue without signing in</Button>
          <Button size="sm" variant="outline" onClick={() => void act("Opening the website", () => fns.inspect({ data: { taskId: task.id } }))}>Look again</Button>
        </div>
      )}

      {!busy && task.status === "other_domain" && (
        <div className="space-y-2 rounded-md border border-border p-3 text-sm">
          <p>The sign-in page is on <span className="font-medium">{task.hint}</span>, not the website you entered. Allow Code Haven to enter your login there?</p>
          <div className="flex gap-2"><Button size="sm" onClick={() => void act("Allowing", () => fns.approve({ data: { taskId: task.id } }))}>Allow</Button><Button size="sm" variant="ghost" onClick={() => void act("Stopping", () => fns.stop({ data: { taskId: task.id } }))}>Stop</Button></div>
        </div>
      )}

      {!busy && (task.status === "failed" || task.status === "blocked") && (
        <Button size="sm" variant="outline" onClick={() => void act("Opening the website", () => fns.inspect({ data: { taskId: task.id } }))}>Start sign-in again</Button>
      )}

      {!busy && task.status === "logged_in" && !choosing && (
        <div className="space-y-2 rounded-md border border-border p-3 text-sm">
          <p className="font-medium">Logged in. Reclone everything this account can see, as it is?</p>
          <p className="text-xs text-muted-foreground">Code Haven reads up to 40 pages and copies their styles, scripts and media. It won't click anything that buys, deletes, sends or signs out.</p>
          <div className="flex gap-2"><Button size="sm" onClick={() => void act("Copying the website", () => fns.capture({ data: { taskId: task.id } }))}>Yes</Button><Button size="sm" variant="outline" onClick={() => setChoosing(true)}>No</Button></div>
        </div>
      )}

      {!busy && task.status === "logged_in" && choosing && (
        <div className="space-y-2 rounded-md border border-border p-3 text-sm">
          <p className="font-medium">Which pages should be copied?</p>
          <Textarea rows={3} value={pages} onChange={(e) => setPages(e.target.value)} placeholder={"/dashboard\n/settings"} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!pages.trim()} onClick={() => void act("Copying chosen pages", () => fns.capture({ data: { taskId: task.id, pages: pages.split(/[\n,]+/).map((p) => p.trim()).filter(Boolean).slice(0, 40) } }))}>Copy these pages</Button>
            <Button size="sm" variant="ghost" onClick={() => setChoosing(false)}>Back</Button>
            <Button size="sm" variant="ghost" onClick={() => void act("Stopping", () => fns.stop({ data: { taskId: task.id } }))}>Cancel reclone</Button>
          </div>
        </div>
      )}

      {(task.pages > 0 || task.failed.length > 0) && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">{task.pages} pages · {task.assets} assets copied · {task.failed.length} not copied · {task.skipped.length} not followed</summary>
          <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
            {task.failed.map((f, i) => <p key={`f${i}`} className="break-all"><span className="text-foreground">{f.url}</span> — {f.reason}</p>)}
            {task.skipped.map((f, i) => <p key={`s${i}`} className="break-all"><span className="text-foreground">{f.url}</span> — {f.reason}</p>)}
          </div>
        </details>
      )}
      {task.status === "planned" && <p className="text-xs text-muted-foreground">The plan is in the chat below. Nothing builds until you approve it for your selected build engine.</p>}
    </section>
  );
}
