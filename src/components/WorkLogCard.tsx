import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Clock, ListChecks, Loader2, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parseWorkLog, workedFor, rememberChatScroll } from "@/lib/work-log";
import { durationLabel } from "@/lib/work-log";
import { useRunClock } from "@/hooks/use-run-clock";
import type { RunClock } from "@/lib/run-clock";
import { useQuery } from "@tanstack/react-query";
import { LiveActivity, SavedActivity } from "@/components/WorkActivity";
import { getWorkScreenshot } from "@/lib/work-screenshot.functions";

export function WorkLogCard({
  log = "",
  title,
  checks,
  projectId,
  runId,
  chatId,
  running = false,
  progress,
  stepCount,
  fileCount,
  clock: savedClock,
  live,
}: {
  log?: string;
  title: string;
  checks?: ReactNode;
  projectId: string;
  runId: string;
  chatId?: string;
  running?: boolean;
  progress?: string;
  stepCount?: number;
  fileCount?: number;
  clock?: RunClock;
  /** Shows every step of a running build here instead of one status line. */
  live?: { traceId?: string | null; jobId?: string; hideNotes?: boolean };
}) {
  const { steps, files } = parseWorkLog(log);
  const {data:screenshot}=useQuery({queryKey:["work-screenshot",projectId,runId],queryFn:()=>getWorkScreenshot({data:{projectId,runId}}),enabled:/^[jk]-/.test(runId),refetchInterval:running?5000:false,staleTime:60000});
  const clock = useRunClock(savedClock ?? {});
  const dur = clock.ms == null ? workedFor(steps) : durationLabel(clock.ms);
  return (
    <div className="mt-3 rounded-lg border border-border bg-card p-3">
      <Link
        to="/work/$projectId/$runId"
        params={{ projectId, runId }}
        search={{ chatId }}
        onClick={() => rememberChatScroll(projectId, chatId)}
        className="block"
        aria-label={`Work log: ${title}`}
      >
        <div className="flex items-start gap-2">
          <ListChecks className="mt-1 h-4 w-4 shrink-0 text-primary" />
          <span className="line-clamp-2 min-w-0 flex-1 break-words text-base font-medium">
            {title || "Build"}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </div>
        {!live && <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          {running ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span className="line-clamp-1 min-w-0 break-all">
            {progress ||
              (running ? "Working…" : (steps[steps.length - 1]?.text ?? "Saved work log"))}
          </span>
        </div>}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {dur && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {clock.ms == null ? "" : `${clock.label} `}{dur}
            </span>
          )}
          <span>
            {stepCount ?? steps.length} steps · {fileCount ?? files.length} files
          </span>
        </div>
      </Link>
      {live && <LiveActivity traceId={live.traceId} jobId={live.jobId} hideNotes={live.hideNotes ?? false} now={progress || "Working…"} />}
      {!running && runId.startsWith("j-") && <SavedActivity jobId={runId.slice(2)} />}
      {screenshot && <Link to="/work/$projectId/$runId" params={{projectId,runId}} search={{chatId}} className="mt-3 flex items-center gap-3" aria-label="Open saved preview screenshot"><img src={screenshot.url} alt={screenshot.label} className="h-16 w-24 shrink-0 rounded-md border object-cover object-top" /><span className="text-sm text-muted-foreground">{screenshot.phase} · {screenshot.status}</span></Link>}
      <Button asChild variant="ghost" size="sm" className="mt-1 h-7 px-0 text-muted-foreground">
        <Link
          to="/work/$projectId/$runId"
          params={{ projectId, runId }}
          search={{ chatId }}
          onClick={() => rememberChatScroll(projectId, chatId)}
        >
          Details
        </Link>
      </Button>
      {checks && (
        <details className="mt-2 text-sm text-muted-foreground">
          <summary className="cursor-pointer">Checks</summary>
          <div className="mt-2">{checks}</div>
        </details>
      )}
    </div>
  );
}
