// Pure aggregation for the Agent Intelligence dashboard. Only recorded events are counted.
export type TelemetryRow = {
  kind: string; workflow: string | null; provider: string | null; model: string | null; tool: string | null;
  status: string; duration_ms: number | null; input_tokens: number | null; output_tokens: number | null;
  cost_usd: number | string | null; cost_source: string | null; error: string | null; project_id: string | null; created_at: string; trace_id: string | null;
};

type Group = { key: string; count: number; failed: number; avgMs: number | null; costUsd: number };

function group(rows: TelemetryRow[], keyOf: (r: TelemetryRow) => string | null): Group[] {
  const m = new Map<string, { count: number; failed: number; ms: number; msN: number; cost: number }>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    const g = m.get(k) ?? { count: 0, failed: 0, ms: 0, msN: 0, cost: 0 };
    g.count++; if (r.status === "error") g.failed++;
    if (r.duration_ms != null) { g.ms += r.duration_ms; g.msN++; }
    g.cost += Number(r.cost_usd ?? 0);
    m.set(k, g);
  }
  return [...m.entries()].map(([key, g]) => ({ key, count: g.count, failed: g.failed, avgMs: g.msN ? Math.round(g.ms / g.msN) : null, costUsd: g.cost }))
    .sort((a, b) => b.count - a.count);
}

export function summarize(rows: TelemetryRow[], bucket: "day" | "week" | "month" = "day") {
  const models = rows.filter((r) => r.kind === "model");
  const repairs = rows.filter((r) => r.kind === "repair");
  const confirmed = rows.filter((r) => r.cost_source === "provider").reduce((a, r) => a + Number(r.cost_usd ?? 0), 0);
  const estimated = rows.filter((r) => r.cost_source === "estimated").reduce((a, r) => a + Number(r.cost_usd ?? 0), 0);
  const tasks = new Set(models.filter((r) => r.status === "ok" && r.trace_id).map((r) => r.trace_id));
  const durations = models.map((r) => r.duration_ms).filter((v): v is number => v != null);
  const repairSessions = new Map<string, { rounds: number; fixed: boolean }>();
  for (const r of repairs) {
    const k = r.trace_id ?? r.project_id ?? "?";
    const s = repairSessions.get(k) ?? { rounds: 0, fixed: false };
    if (r.tool === "round") s.rounds++;
    if (r.tool === "live") s.fixed = true;
    repairSessions.set(k, s);
  }
  const sessions = [...repairSessions.values()];
  const errors = new Map<string, number>();
  for (const r of rows) if (r.status === "error" && r.error) errors.set(r.error.slice(0, 120), (errors.get(r.error.slice(0, 120)) ?? 0) + 1);
  const bucketKey = (iso: string) => {
    const d = new Date(iso);
    if (bucket === "month") return iso.slice(0, 7);
    if (bucket === "week") { const s = new Date(d); s.setUTCDate(d.getUTCDate() - d.getUTCDay()); return s.toISOString().slice(0, 10); }
    return iso.slice(0, 10);
  };
  return {
    requests: models.length,
    succeeded: models.filter((r) => r.status === "ok").length,
    failed: models.filter((r) => r.status === "error").length,
    inputTokens: models.reduce((a, r) => a + (r.input_tokens ?? 0), 0),
    outputTokens: models.reduce((a, r) => a + (r.output_tokens ?? 0), 0),
    confirmedUsd: confirmed, estimatedUsd: estimated,
    costPerTaskUsd: tasks.size ? (confirmed + estimated) / tasks.size : null,
    avgDurationMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    byModel: group(models, (r) => r.model),
    morph: group(rows.filter((r) => r.tool === "morph_edit"), (r) => r.model ?? "morph"),
    serena: group(rows.filter((r) => r.tool?.startsWith("serena_")), (r) => r.tool),
    tools: group(rows.filter((r) => r.kind === "tool"), (r) => r.tool),
    fallbacks: rows.filter((r) => r.kind === "fallback").length,
    repairSessions: sessions.length,
    repairFixed: sessions.filter((s) => s.fixed).length,
    avgRepairRounds: sessions.length ? sessions.reduce((a, s) => a + s.rounds, 0) / sessions.length : null,
    topErrors: [...errors.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([error, count]) => ({ error, count })),
    byProject: group(rows, (r) => r.project_id),
    timeline: group(rows, (r) => bucketKey(r.created_at)).sort((a, b) => a.key.localeCompare(b.key)),
  };
}
export type IntelSummary = ReturnType<typeof summarize>;
