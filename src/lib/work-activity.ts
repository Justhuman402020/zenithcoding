// What the agent said and did, in plain words, built from the saved run records.

export type ActivityRow = {
  id: string; seq: number; phase: string; status: string; message: string | null;
  detail: Record<string, unknown> | null; duration_ms: number | null; created_at: string;
};
export type ActivityItem = {
  id: string; kind: "note" | "action" | "status"; text: string;
  state: "running" | "done" | "error" | "stopped"; error?: string; ms?: number;
};

const LABELS: Record<string, [doing: string, done: string]> = {
  list_files: ["Looking at your project's files", "Looked at your project's files"],
  read_file: ["Reading", "Read"],
  write_file: ["Writing", "Wrote"],
  edit_file: ["Editing", "Edited"],
  patch_file: ["Editing", "Edited"],
  morph_edit: ["Editing", "Edited"],
  delete_file: ["Deleting", "Deleted"],
  search_code: ["Searching the code for", "Searched the code for"],
  check_build: ["Running the typecheck", "Ran the typecheck"],
  typecheck: ["Running the typecheck", "Ran the typecheck"],
  run_tests: ["Running tests", "Ran tests"],
  browser: ["Testing in a real browser", "Tested in a real browser"],
  inspect_preview: ["Taking screenshots of the preview", "Checked screenshots of the preview"],
  fetch_url: ["Opening", "Opened"],
  probe_url: ["Checking the page", "Checked the page"],
  read_site_logs: ["Reading the site's error log", "Read the site's error log"],
  web_search: ["Searching the web for", "Searched the web for"],
  search_images: ["Searching for images of", "Searched for images of"],
  run_code: ["Running code", "Ran code"],
  execute_sql: ["Running a database command", "Ran a database command"],
  create_database: ["Creating the database", "Created the database"],
  supabase_manage: ["Working in Supabase", "Worked in Supabase"],
  list_supabase_projects: ["Listing your Supabase projects", "Listed your Supabase projects"],
  connect_supabase_project: ["Connecting Supabase", "Connected Supabase"],
  deploy_edge_function: ["Putting live the function", "Put live the function"],
  list_secrets: ["Checking which keys are saved", "Checked which keys are saved"],
  request_secret: ["Asking you for the key", "Asked you for the key"],
  copy_key: ["Copying the key", "Copied the key"],
  replace_key: ["Replacing the key", "Replaced the key"],
  delete_key: ["Deleting the key", "Deleted the key"],
  call_api_with_key: ["Testing the key on", "Tested the key on"],
  ask_question: ["Asking you a question", "Asked you a question"],
  update_tasks: ["Updating the task list", "Updated the task list"],
  suggest_next: ["Preparing next steps", "Prepared next steps"],
  request_publish: ["Asking to publish", "Asked to publish"],
};

/** The few inputs worth showing. File contents, code and key values are never included. */
export function actionTarget(tool: string, input: unknown): string {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const pick = tool === "search_code" ? i["pattern"]
    : tool === "supabase_manage" ? [i["method"], i["path"]].filter(Boolean).join(" ")
    : i["path"] ?? i["url"] ?? i["query"] ?? i["key"] ?? i["name"] ?? i["new_name"] ?? i["question"];
  // save_credential's "key" is a raw key, so nothing from it is shown.
  if (tool === "save_credential" || typeof pick !== "string") return "";
  return pick.replace(/\s+/g, " ").trim().slice(0, 160);
}

export function actionLabel(tool: string, target = "", done = false): string {
  const known = LABELS[tool];
  const base = known ? known[done ? 1 : 0] : `${done ? "Used" : "Using"} ${tool.replace(/_/g, " ")}`;
  return target ? `${base} ${target}` : base;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const HIDDEN = /^(request\.|credits\.|project\.|snapshot\.|model\.(step|pick)|stream\.|pool\.|file\.change)/;

function statusText(r: ActivityRow): string | null {
  switch (r.phase) {
    case "model.selected": return `Using ${str(r.detail?.["model"]) || "your selected model"}`;
    case "vision.plan": return "Looked at your images";
    case "attempt.failover": return `The model stopped${r.message ? ` (${r.message.slice(0, 200)})` : ""}, so I'm trying again`;
    case "attempt.start": case "attempt.retry_same": return null;
    case "inbox.now": return "Read the message you just sent";
    case "inbox.queued": return "Started your next message";
    case "gate.check": return r.status === "ok" ? null : `Not finished yet: ${r.message ?? "more work is needed"}`;
    case "gate.build_check": return r.status === "error" ? r.message : null;
    default: return r.message;
  }
}

/** The words being typed now, or "" once they are saved as a line of their own. */
export function typingNow(items: ActivityItem[], live: string | null | undefined): string {
  if (!live) return "";
  const last = items.filter((i) => i.kind === "note").pop();
  return last?.text.startsWith(live) ? "" : live;
}

/** Every note, action and check in order. A started action stays listed until its own result arrives. */
export function buildActivity(rows: ActivityRow[], active: boolean): ActivityItem[] {
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.seq - b.seq);
  const detailed = sorted.some((r) => r.phase === "step.start");
  const items: ActivityItem[] = [];
  const open = new Map<string, ActivityItem>();
  for (const r of sorted) {
    const tool = str(r.detail?.["tool"]);
    const callId = str(r.detail?.["callId"]);
    if (r.phase === "model.selected") {
      // A restarted run: whatever the cut-off one had open never finished.
      for (const item of open.values()) item.state = "stopped";
      open.clear();
    }
    if (r.phase === "agent.note") {
      if (r.message) items.push({ id: r.id, kind: "note", text: r.message, state: "done" });
    } else if (r.phase === "step.start") {
      const item: ActivityItem = { id: r.id, kind: "action", text: actionLabel(tool, str(r.detail?.["target"])), state: "running" };
      items.push(item);
      open.set(callId, item);
    } else if (r.phase === "step.done") {
      const item = open.get(callId);
      if (!item) continue;
      open.delete(callId);
      item.state = r.status === "error" ? "error" : "done";
      // A failed action never reads as if it had worked.
      if (item.state === "done") item.text = actionLabel(tool, str(r.detail?.["target"]), true);
      if (r.message) item.error = r.message;
      if (r.duration_ms != null) item.ms = r.duration_ms;
    } else if (r.phase.startsWith("tool.")) {
      if (detailed) continue; // the same action is already listed with its result
      const name = r.phase.slice(5);
      items.push({ id: r.id, kind: "action", text: actionLabel(name, str(r.detail?.["path"]) || str(r.detail?.["pattern"]), r.status !== "error"), state: r.status === "error" ? "error" : "done", ...(r.message ? { error: r.message } : {}), ...(r.duration_ms != null ? { ms: r.duration_ms } : {}) });
    } else if (!HIDDEN.test(r.phase)) {
      // "Step 4 · read file…" only repeats the action above it.
      const text = r.phase === "work.progress" && /^Step \d+ ·/.test(r.message ?? "") ? null : statusText(r);
      if (text && items[items.length - 1]?.text !== text) items.push({ id: r.id, kind: "status", text, state: r.status === "error" ? "error" : "done" });
    }
  }
  if (!active) for (const item of open.values()) item.state = "stopped";
  return items;
}
