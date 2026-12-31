import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { AlertCircle, Check, ChevronDown, CircleStop, Loader2 } from "lucide-react";
import { useWorkActivity } from "@/hooks/use-work-activity";
import { durationLabel } from "@/lib/work-log";
import type { ActivityItem } from "@/lib/work-activity";

function Line({ item }: { item: ActivityItem }) {
  if (item.kind === "note")
    return <li className="prose prose-invert max-w-none break-words py-1 text-base text-foreground"><ReactMarkdown>{item.text}</ReactMarkdown></li>;
  const Icon = item.state === "running" ? Loader2 : item.state === "error" ? AlertCircle : item.state === "stopped" ? CircleStop : Check;
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${item.state === "running" ? "animate-spin text-primary" : item.state === "error" ? "text-destructive" : "text-muted-foreground"}`} />
      <div className="min-w-0 flex-1">
        <span className={`break-words [overflow-wrap:anywhere] ${item.state === "running" ? "text-foreground" : "text-muted-foreground"}`}>
          {item.text}{item.state === "error" && item.kind === "action" ? " — didn't work" : item.state === "stopped" ? " — stopped" : ""}
        </span>
        {item.ms != null && item.ms >= 1000 && <span className="ml-2 whitespace-nowrap text-xs text-muted-foreground">{durationLabel(item.ms)}</span>}
        {item.error && <p className="mt-0.5 line-clamp-4 whitespace-pre-wrap break-words text-xs text-destructive [overflow-wrap:anywhere]">{item.error}</p>}
      </div>
    </li>
  );
}

/** Seconds since the agent's current step last changed, so a slow step never looks frozen. */
function NowLine({ text }: { text: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [text]);
  return (
    <p className="mt-3 flex items-start gap-2 text-sm font-medium" role="status">
      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" />
      <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{text}</span>
      {seconds >= 3 && <span className="shrink-0 tabular-nums text-muted-foreground" aria-hidden="true">{durationLabel(seconds * 1000)}</span>}
    </p>
  );
}

/** Words appearing letter by letter as the model types them. */
export function Typing({ text, from = 0, saved = false }: { text: string; from?: number; saved?: boolean }) {
  const [shown, setShown] = useState(Math.min(from, text.length));
  const last = useRef(text);
  useEffect(() => {
    // New words, not more of the same ones: start again from the first letter.
    if (!text.startsWith(last.current.slice(0, 20))) setShown(0);
    last.current = text;
    const timer = window.setInterval(() => setShown((n) => {
      if (n >= text.length) { window.clearInterval(timer); return n; }
      return Math.min(text.length, n + Math.max(1, Math.ceil((text.length - n) / 20)));
    }), 50);
    return () => window.clearInterval(timer);
  }, [text]);
  return (
    <div className="prose prose-invert mt-2 max-w-none break-words text-base text-foreground [overflow-wrap:anywhere]" aria-label={saved && shown >= text.length ? undefined : "The agent is typing"}>
      <ReactMarkdown>{saved && shown >= text.length ? text : `${text.slice(0, shown)}▍`}</ReactMarkdown>
    </div>
  );
}

/** Live, open list of everything the agent says and does. */
export function LiveActivity({ traceId, jobId, now, hideNotes = false }: { traceId?: string | null | undefined; jobId?: string | undefined; now: string; hideNotes?: boolean }) {
  const { items, typing, loaded, failed } = useWorkActivity({ traceId, jobId, active: true });
  const shown = hideNotes ? items.filter((i) => i.kind !== "note") : items;
  // A short sentence can be typed and saved between two reads; type it out rather than have it pop in whole.
  const opened = useRef<Set<string> | null>(null);
  if (!opened.current && loaded) opened.current = new Set(items.map((i) => i.id));
  const lastTyped = useRef("");
  useEffect(() => { if (typing) lastTyped.current = typing; }, [typing]);
  const newest = shown.filter((i) => i.kind === "note").pop()?.id;
  return (
    <div className="mt-3 border-t border-border pt-3">
      {shown.length > 0 && <ol className="space-y-2" aria-label="What the agent is doing">{shown.map((i) => i.id === newest && opened.current && !opened.current.has(i.id)
        ? <li key={i.id}><Typing text={i.text} saved from={lastTyped.current && i.text.startsWith(lastTyped.current) ? lastTyped.current.length : 0} /></li>
        : <Line key={i.id} item={i} />)}</ol>}
      {typing && !hideNotes && <Typing text={typing} />}
      {failed && <p className="mt-2 text-sm text-muted-foreground">Couldn't load the newest steps. Trying again…</p>}
      <NowLine text={now} />
    </div>
  );
}

/** The same list for a run that has ended, loaded when it is opened. */
export function SavedActivity({ jobId, defaultOpen = false, hideNotes = false }: { jobId: string; defaultOpen?: boolean; hideNotes?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const { items: all, loaded, failed } = useWorkActivity({ jobId, active: false, enabled: open });
  const items = hideNotes ? all.filter((i) => i.kind !== "note") : all;
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        {open ? "Hide what I did" : "Show everything I did"}
      </button>
      {open && (items.length
        ? <ol className="mt-2 space-y-2" aria-label="Everything the agent did">{items.map((i) => <Line key={i.id} item={i} />)}</ol>
        : <p className="mt-1 text-sm text-muted-foreground">{failed ? "Couldn't load the steps. Close and open this again." : loaded ? "No steps were saved for this run." : "Loading steps…"}</p>)}
    </div>
  );
}
