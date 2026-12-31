import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { buildActivity, typingNow, type ActivityRow } from "@/lib/work-activity";

const PAGE = 500;

/** Reads a run's saved steps, and keeps adding new ones while it is active. */
export function useWorkActivity(run: { jobId?: string | undefined; traceId?: string | null | undefined; active: boolean; enabled?: boolean }) {
  const { jobId, traceId, active, enabled = true } = run;
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [live, setLive] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setRows([]);
    setLive(null);
    setLoaded(false);
    setFailed(false);
    if (!enabled || (!jobId && !traceId)) return;
    let disposed = false;
    let busy = false;
    let trace = traceId ?? null;
    let since: string | null = null;
    const seen = new Map<string, ActivityRow>();
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        let typed: string | null = null;
        if (jobId && (active || !trace)) {
          const { data, error } = await supabase.from("chat_jobs").select("trace_id,live_text").eq("id", jobId).maybeSingle();
          if (error) throw error;
          trace ??= data?.trace_id ?? null;
          typed = data?.live_text ?? null;
        }
        if (!trace) { if (!disposed && !active) setLoaded(true); return; }
        for (let offset = 0; ; ) {
          let query = supabase.from("chat_traces")
            .select("id,seq,phase,status,message,detail,duration_ms,created_at")
            .eq("trace_id", trace).neq("phase", "file.change");
          if (since) query = query.gte("created_at", since);
          const { data, error } = await query.order("created_at").order("seq").order("id").range(offset, offset + PAGE - 1);
          if (error) throw error;
          for (const r of data) seen.set(r.id, r as unknown as ActivityRow);
          offset += data.length;
          if (!data.length || since) break;
        }
        // Step back a few seconds so a save that landed late is never skipped.
        const last = [...seen.values()].reduce((m, r) => (r.created_at > m ? r.created_at : m), "");
        if (last) since = new Date(Date.parse(last) - 10_000).toISOString();
        if (disposed) return;
        setLive(typed);
        setRows((prev) => (prev.length === seen.size ? prev : [...seen.values()]));
        setLoaded(true);
        setFailed(false);
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        busy = false;
      }
    };
    void load();
    if (!active) return () => { disposed = true; };
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 1500);
    const wake = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", wake);
    return () => { disposed = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", wake); };
  }, [jobId, traceId, active, enabled]);
  const items = useMemo(() => buildActivity(rows, active), [rows, active]);
  return { items, typing: active ? typingNow(items, live) : "", loaded, failed };
}
