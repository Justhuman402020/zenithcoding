import { cn } from "@/lib/utils";
import { useChatScroll } from "@/hooks/use-chat-scroll";
import { useRunClock } from "@/hooks/use-run-clock";
import { durationLabel } from "@/lib/work-log";
import { uploadRows } from "@/lib/zip-upload";
import { importReportText, readImportReport, saveImportReport, type ImportReport } from "@/lib/import-report";
import { buildStoragePath } from "@/lib/publish-files";
import { ScrolltideTemplates } from "@/components/ScrolltideTemplates";
import { isScrolltideLookup } from "@/lib/runtime-mcp/scrolltide-policy";
import { latestImagesOnly, MAX_ATTACHED_IMAGES, editorRequestChoice, type EditorBuildMode } from "@/lib/image-delivery";
import { buildEngineLabel, isEditorBuildEngine, type EditorBuildEngine } from "@/lib/direct-build";
import { handoffPlanPrompt } from "@/lib/chat-handoff";
import { keyQuestion, isSSRBuildError, rebuildPlanPrompt, rebuildPrompt, ssrFrameworkFromPackage, type KeyIntake } from "@/lib/import-intake";
import { readAllProjectFiles } from "@/lib/project-files";
import { detectSSRFramework } from "@/lib/browser-build";
import { scanEnvKeys } from "@/lib/env-scanner";
import { NeuronsBar } from "@/components/CloudflarePoolPanel";
import { NeuronLog } from "@/components/NeuronLog";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { deployToCloudflarePages } from "@/lib/cloudflare-pages.functions";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { modelKey, readStoredModelRef } from "@/lib/ai-providers";
import { buildFollowUpSuggestions, detectSecretIntent, detectPastedApiKey, pastedKeyIsCertain, stripApiKey, type SecretIntent } from "@/lib/chat-followups";
import { cleanChatRows, readSavedMessages, mergeSavedMessages } from "@/lib/chat-history";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { WorkLogCard } from "@/components/WorkLogCard";
import { messageRunId } from "@/lib/work-log";
import { BrowserCheckView, type BrowserCheck } from "@/components/BrowserCheckView";
import { runBrowserCheck } from "@/lib/browser-check.functions";
import { startVisualCheck } from "@/lib/visual-check.functions";
import { nextFixRound, issueCount } from "@/lib/browser-check-policy";
import { zipCheckDecision, zipFixPrompt, ZIP_QUIET_MS, ZIP_SETTLE_MS } from "@/lib/zip-check";
import { repairGate, startRepairProgress, DEFAULT_LIMITS, type RepairProgress } from "@/lib/spend-guard";
import { getIntelSettings, recordRepairEvent } from "@/lib/agent-intel.functions";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { SecretRequestCard, hasWaitingSecretCard, openWaitingSecretCards } from "@/components/SecretRequestCard";
import { listProjectSecrets } from "@/lib/project-secrets.functions";
import {
  ArrowLeft,
  File as FileIcon,
  FilePlus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Loader2,
  MessageSquare,
  Eye,
  Code2,
  CheckCircle2,
  Pencil,
  FilePlus2,
  FileSearch,
  FileX2,
  ListTree,
  Paperclip,
  Camera,
  X,
  Globe,
  Copy,
  ExternalLink,
  Undo2,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  History as HistoryIcon,
  Hammer as HammerIcon,
  Menu,
  Play,
  Check,
  Zap,
  Wand2,
  Palette,
  Settings,
  Pause,
  ListPlus,
  Square,
  Upload,
} from "lucide-react";
import Editor from "@monaco-editor/react";
import { LightCodeEditor } from "@/components/LightCodeEditor";
import ReactMarkdown from "react-markdown";
import { stripLeakedToolJson } from "@/lib/chat-sanitize";
import { DomainsPanel } from "@/components/DomainsPanel";
import { PreviewFrame, injectConsoleBridge } from "@/components/PreviewFrame";
import { HistoryPanel } from "@/components/HistoryPanel";
import { ForgeMark } from "@/components/ForgeMark";
import { GithubPushDialog } from "@/components/GithubPushDialog";
import { SetupMatrix } from "@/components/SetupMatrix";
import { getPreviewEnv } from "@/lib/project-secrets.functions";
import { BuildDialog } from "@/components/BuildDialog";
import { isBuildable, buildInBrowser, type BuildFile } from "@/lib/browser-build";
import { injectPreviewAssets } from "@/lib/preview-assets";
import { Github, Image as ImageIcon, Download, Brain, Timer } from "lucide-react";
import { BuildApprovalHost, requestApproval } from "@/components/BuildApprovalDialog";
import { BrainPanel } from "@/components/BrainPanel";
import { EditorBuildControls } from "@/components/EditorBuildControls";
import { RecloneFlow } from "@/components/RecloneFlow";
import { listAgents, queueAgentTask } from "@/lib/agent-roster.functions";
import { getCollab, pauseInbox, sendToInbox } from "@/lib/agent-collab.functions";
import { getDraft, saveDraft, clearDraft } from "@/lib/chat-drafts.functions";
import { draftAction } from "@/lib/draft-handover";
import { UserRound, X as XIcon } from "lucide-react";
import { InboxTray, NextStepChips, PublishRequestCard, QuestionCard, SecretCard, type Q as AgentQ } from "@/components/AgentCollab";
import { commandMode } from "@/lib/brain-skills";
import { SkillMenu } from "@/components/SkillMenu";
import { AssetsPanel } from "@/components/AssetsPanel";
import { BackendBadge } from "@/components/BackendBadge";
import { BackendSetupCard } from "@/components/BackendSetupCard";
import { getBackendSetup } from "@/lib/project-backend.functions";
import { ChatModelControls, CLONE_MODE_STORAGE_KEY, VISION_MODEL_STORAGE_KEY } from "@/components/ChatModelControls";
import { stopChatJobs } from "@/lib/chat-stop.functions";
import { useServerFn as useStopServerFn, useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type PreviewErrorCtx = {
  count?: number;
  kind?: string;
  message?: string;
  stack?: string;
  file?: string;
  line?: number;
  col?: number;
  snapshot?: { title?: string; path?: string; text?: string; elements?: number; empty?: boolean } | null;
};

export const Route = createFileRoute("/_authenticated/p/$projectId")({
  head: () => ({ meta: [{ title: "Project editor — Code Haven" }, { name: "description", content: "Plan, build, preview, and publish your web project in Code Haven." }, { property: "og:title", content: "Project editor — Code Haven" }, { property: "og:description", content: "Plan, build, preview, and publish your web project in Code Haven." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  validateSearch: (search: Record<string, unknown>): { prompt?: string; scrolltide?: string; tab?: "preview"; zipcheck?: string; handoff?: string } => ({
    ...(typeof search.handoff === "string" && /^[0-9a-f-]{36}$/i.test(search.handoff) ? { handoff: search.handoff } : {}),
    ...(search.tab === "preview" ? { tab: "preview" as const } : {}),
    ...(typeof search.prompt === "string" ? { prompt: search.prompt } : {}),
    ...(typeof search.scrolltide === "string" ? { scrolltide: search.scrolltide } : {}),
    ...(search.zipcheck != null ? { zipcheck: String(search.zipcheck) } : {}),
  }),

  component: ProjectEditor,
});

type ProjectFile = { id: string; path: string; content: string };

type TabKey = "chat" | "preview" | "code" | "assets" | "history" | "brain";

function fmtElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

type AttachmentFrame = { name: string; mediaType: string; url: string };
type Attachment = AttachmentFrame & { frames?: AttachmentFrame[] };
type QueuedMessage = { id: string; text: string; attachments: Attachment[]; mode?: EditorBuildMode };

const CHAT_JOB_STALE_MS = 600_000;

type LatestJob = {
  id: string;
  status: string;
  progress: string | null;
  error: string | null;
  updated_at: string;
  outcome: string | null;
  steps_done: number;
  files_changed: number;
  rounds: number;
  auto_resumes?: number;
  pool_ledger?: any[] | null;
  paused_at_key?: number | null;
  prompt?: string;
  request_key?: string;
  created_at?: string;
  work_started_at?: string | null;
  work_paused_at?: string | null;
  work_paused_ms?: number;
  completed_at?: string | null;
};

function PoolLedger({ rows }: { rows: any[] }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px] tabular-nums">
        <thead className="text-muted-foreground">
          <tr className="text-left">
            {["Key", "Files", "This turn", "At handoff", "Left", "Source", "As of (Lagos)", "Reason", "Next", "Retries"].map((h) => (
              <th key={h} className="pr-2 font-normal">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t align-top">
              <td className="pr-2">#{r.key}</td>
              <td className="pr-2" title={(r.filesDone ?? []).join(", ")}>{(r.filesDone ?? []).length}</td>
              <td className="pr-2">{Number(r.neuronsThisTurn ?? 0).toLocaleString()}</td>
              <td className="pr-2">{Number(r.totalAtHandoff ?? 0).toLocaleString()}</td>
              <td className="pr-2">{Number(r.remaining ?? 0).toLocaleString()}</td>
              <td className="pr-2">{r.source}</td>
              <td className="pr-2 whitespace-nowrap">{r.lagos}</td>
              <td className="pr-2">{r.reason}</td>
              <td className="pr-2">{r.successor ? `#${r.successor}` : "—"}</td>
              <td>{r.retries}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function isActiveChatJob(job: { status: string; updated_at?: string | null }, now = Date.now()) {
  if (job.status !== "queued" && job.status !== "running") return false;
  const updatedAt = job.updated_at ? new Date(job.updated_at).getTime() : 0;
  return Number.isFinite(updatedAt) && now - updatedAt < CHAT_JOB_STALE_MS;
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** A big set is resized to a readable size so 50 phone photos still fit in one message. */
async function readImageForSet(file: File): Promise<{ url: string; mediaType: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.8);
    canvas.width = canvas.height = 0; // frees memory on iPhone between photos
    return { url, mediaType: "image/jpeg" };
  } finally { URL.revokeObjectURL(objectUrl); }
}

function formatRelativeTime(iso: string) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.max(0, Date.now() - then);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString();
}

function getChatErrorMessage(error: unknown): string {
  const raw = String((error as any)?.message ?? error ?? "").trim();
  let text = raw;
  try {
    const parsed = JSON.parse(raw) as { message?: unknown; error?: any };
    if (typeof parsed.message === "string" && parsed.message.trim()) text = parsed.message;
    else if (typeof parsed.error?.message === "string") text = parsed.error.message;
  } catch {
    // Plain-text and stream errors are already suitable for display.
  }
  if (!text || /^bad request$/i.test(text) || /\b400\b/.test(text)) {
    return "The AI model couldn't read that request. Forge will try another model — please send it once more.";
  }
  if (/maximum update depth/i.test(text)) return "The screen got stuck refreshing. Please reload the page.";
  return text.slice(0, 400);
}

async function sampleVideoFrames(file: File, maxFrames = 4): Promise<AttachmentFrame[]> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Could not read video"));
      video.load();
    });

    const sourceWidth = video.videoWidth || 640;
    const sourceHeight = video.videoHeight || 360;
    const width = Math.min(sourceWidth, 960);
    const height = Math.max(1, Math.round(width * (sourceHeight / sourceWidth)));
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const count = Math.min(maxFrames, Math.max(1, Math.ceil(duration)));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return [];

    const frames: AttachmentFrame[] = [];
    for (let index = 0; index < count; index += 1) {
      const targetTime = Math.min(duration - 0.05, Math.max(0, ((index + 1) / (count + 1)) * duration));
      await new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error("Could not sample video"));
        video.currentTime = Number.isFinite(targetTime) ? targetTime : 0;
      });
      context.drawImage(video, 0, 0, width, height);
      frames.push({
        name: `${file.name} frame ${index + 1}.jpg`,
        mediaType: "image/jpeg",
        url: canvas.toDataURL("image/jpeg", 0.78),
      });
    }
    return frames;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function toolLabel(toolName: string, input: any, state: string) {
  const verbing = state === "output-available" ? "done" : "active";
  const path = input?.path as string | undefined;
  switch (toolName) {
    case "write_file":
      return { icon: verbing === "done" ? CheckCircle2 : Pencil, label: verbing === "done" ? `Updated ${path ?? "file"}` : `Editing ${path ?? "file"}…` };
    case "read_file":
      return { icon: FileSearch, label: verbing === "done" ? `Read ${path ?? "file"}` : `Reading ${path ?? "file"}…` };
    case "delete_file":
      return { icon: FileX2, label: verbing === "done" ? `Deleted ${path ?? "file"}` : `Deleting ${path ?? "file"}…` };
    case "list_files":
      return { icon: ListTree, label: verbing === "done" ? "Listed files" : "Listing files…" };
    default:
      return { icon: FilePlus2, label: toolName };
  }
}

function languageOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "ts": case "tsx": return "typescript";
    case "js": case "jsx": case "mjs": return "javascript";
    case "json": return "json";
    case "html": case "htm": return "html";
    case "css": return "css";
    case "md": return "markdown";
    case "py": return "python";
    default: return "plaintext";
  }
}

function suggestSlug(name: string, projectId: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "site";
  if (base.length >= 3) return `${base}-${projectId.slice(0, 5)}`.slice(0, 40);
  return `site-${projectId.slice(0, 6)}`;
}

function normalizeSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

function normalizeAssetPath(path: string): string {
  return path.trim().replace(/^\.{0,2}\/+/, "").replace(/\/+/g, "/");
}

function isExternalNavigationTarget(path: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(path.trim());
}

function resolveProjectPath(path: string, fromPath = "index.html"): string {
  const raw = path.trim().split("#")[0].split("?")[0];
  if (!raw || raw === "/") return "index.html";
  if (raw.startsWith("/")) return normalizeAssetPath(raw);
  const baseDir = fromPath.includes("/") ? `${fromPath.split("/").slice(0, -1).join("/")}/` : "";
  const parts: string[] = [];
  for (const part of `${baseDir}${raw}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/") || "index.html";
}

function ProjectEditor() {
  const { projectId } = Route.useParams();
  const { prompt: initialPrompt, scrolltide: scrolltideParam, tab: tabParam, zipcheck: zipcheckParam, handoff: handoffParam } = Route.useSearch();
  const navigate = useNavigate();

  const [projectName, setProjectName] = useState("");
  const [allProjects, setAllProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewPath, setPreviewPath] = useState("index.html");
  const [token, setToken] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>(tabParam === "preview" ? "preview" : "chat");

  // publish state
  const [published, setPublished] = useState(false);
  const [slug, setSlug] = useState("");
  const [slugDraft, setSlugDraft] = useState("");
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [cfPagesUrl, setCfPagesUrl] = useState<string | null>(null);
  const [cfDeploying, setCfDeploying] = useState(false);
  const cfDeployFn = useStopServerFn(deployToCloudflarePages);
  const [buildDialogOpen, setBuildDialogOpen] = useState(false);
  const [pendingPublishSlug, setPendingPublishSlug] = useState<string | null>(null);

  // GitHub link/push state
  const [githubLinked, setGithubLinked] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [lastPush, setLastPush] = useState<{
    branch: string | null;
    sha: string | null;
    at: string | null;
    message: string | null;
  } | null>(null);

  // chat state
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [initialMessages, setInitialMessages] = useState<UIMessage[]>([]);
  const [chatReady, setChatReady] = useState(false);
  const [pendingSecret, setPendingSecret] = useState<SecretIntent | null>(null);
  const [savedSecretKeys, setSavedSecretKeys] = useState<string[]>([]);
  const [keyIntake, setKeyIntake] = useState<{ loaded: boolean; answer: KeyIntake; keys: string[] | null; form: boolean }>({ loaded: false, answer: null, keys: null, form: false });
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [importSession, setImportSession] = useState(false);
  const [rebuildDismissed, setRebuildDismissed] = useState(false);
  const [nextBuildPrompts, setNextBuildPrompts] = useState<string[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  // Auto-switch: when a model stops mid-work, count 0→10 then hand the job to
  // the next available model. Turning it off stops all automatic picking.
  const [autoSwitch, setAutoSwitch] = useState(true);
  const autoSwitchRef = useRef(true);
  const [switchCountdown, setSwitchCountdown] = useState<number | null>(null);
  const userStoppedRef = useRef(false);
  const switchTriesRef = useRef(0);
  useEffect(() => {
    const saved = window.localStorage.getItem("forge:auto-switch");
    const on = saved !== "off";
    setAutoSwitch(on);
    autoSwitchRef.current = on;
  }, []);
  const toggleAutoSwitch = useCallback(() => {
    setAutoSwitch((prev) => {
      const next = !prev;
      autoSwitchRef.current = next;
      window.localStorage.setItem("forge:auto-switch", next ? "on" : "off");
      if (!next) setSwitchCountdown(null);
      toast.success(next ? "Auto-switch on" : "Auto-switch off — Code Haven will only use the chosen model");
      return next;
    });
  }, []);
  // Plan first (think + approve) or build straight away.
  const listAgentsFn = useServerFn(listAgents);
  const queueAgentTaskFn = useServerFn(queueAgentTask);
  const queryClient = useQueryClient();
  const getCollabFn = useServerFn(getCollab);
  const sendToInboxFn = useServerFn(sendToInbox);
  const pauseInboxFn = useServerFn(pauseInbox);
  const [mode, setMode] = useState<EditorBuildMode>("build");
  const modeRef = useRef<EditorBuildMode>("build");
  const [buildProvider, setBuildProvider] = useState<EditorBuildEngine>("openrouter");
  const buildProviderRef = useRef<EditorBuildEngine>("openrouter");
  useEffect(() => {
    const saved = window.localStorage.getItem("forge.build.provider");
    const legacy = window.localStorage.getItem("forge.build.claude") === "on" ? "claude" : window.localStorage.getItem("forge.build.openai") === "on" ? "openai" : "openrouter";
    const initial = isEditorBuildEngine(saved) ? saved : legacy;
    setBuildProvider(initial);
    buildProviderRef.current = initial;
  }, []);
  const requestModeRef = useRef<EditorBuildMode | null>(null);
  // One-shot approval for each automatic import repair. These requests always
  // use the manually selected OpenRouter build model, never a direct provider or Cloudflare.
  const zipAutoApproveRef = useRef(false);
  // One-shot: the owner already said Yes in the side chat to Cloudflare planning this work.
  const handoffApproveRef = useRef(false);
  const requestImagesRef = useRef(false);
  // Set when a build started on another device (or before a reload) is running.
  const [remoteWorking, setRemoteWorking] = useState<string | null>(null);
  // Messages typed while Forge is working wait here instead of being lost.
  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  const [queuePaused, setQueuePaused] = useState(false);
  const queueLoadedRef = useRef(false);
  const drainingRef = useRef(false);
  const autoContinueRef = useRef(0);
  const poolFromRef = useRef<number | null>(null);
  // Key number that just stopped (read from the error text "Key #N ...").
  const failedKeyRef = useRef<number | null>(null);
  const continuedMessagesRef = useRef<Set<string>>(new Set());
  const requestKeyRef = useRef<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const refreshedToolResultsRef = useRef<Set<string>>(new Set());
  const suggestedMessagesRef = useRef<Set<string>>(new Set());
  const lastSavedSignatureRef = useRef<string>("");
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    const saved = window.localStorage.getItem("forge:chat-mode");
    if (saved === "plan" || saved === "build" || saved === "image") {
      setMode(saved);
      modeRef.current = saved;
    }
  }, []);
  useEffect(() => {
    modeRef.current = mode;
    window.localStorage.setItem("forge:chat-mode", mode);
  }, [mode]);

  useEffect(() => {
    let wasOnline = navigator.onLine;
    let hiddenAt = 0;
    const report = () =>
      void supabase
        .from("chat_jobs")
        .select("status,progress,error,updated_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(1)
        .then(({ data }) => {
          const job = data?.[0];
          if (job && isActiveChatJob(job)) {
            toast.info(`Connected again · Code Haven kept working: ${job.progress ?? "AI is working"}`, { id: "forge-online" });
          } else if (job?.status === "completed" && hiddenAt && new Date(job.updated_at).getTime() > hiddenAt) {
            toast.success("Connected again · Your task finished while you were away", { id: "forge-online" });
          } else if (job?.status === "completed" || !hiddenAt) {
            toast.success("Connected again", { id: "forge-online" });
          }
          hiddenAt = 0;
        });
    const sync = () => {
      const now = navigator.onLine;
      setIsOnline(now);
      if (now && !wasOnline) report();
      else if (!now && wasOnline) {
        hiddenAt = Date.now();
        toast.warning("Offline · Code Haven keeps working on the server", { id: "forge-online" });
      }
      wasOnline = now;
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 5000 && navigator.onLine) report();
    };
    setIsOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [projectId]);

  // Which API keys are already saved for this project. Used so the secure paste
  // box never reappears for a key the user has already given us.
  const refreshSavedSecrets = async () => {
    try {
      const res: any = await listProjectSecrets({ data: { projectId } });
      setSavedSecretKeys((res?.secrets ?? []).map((s: any) => String(s.key).toUpperCase()));
    } catch {
      // a failed read must never block chatting
    }
  };
  useEffect(() => {
    void refreshSavedSecrets();
    setImportReport(readImportReport(projectId));
  }, [projectId]);

  // load project + files + history + token
  useEffect(() => {
    (async () => {
      const [{ data: proj }, fileData, msgs, { data: sess }] = await Promise.all([
        supabase.from("projects").select("name,published,slug,cloudflare_pages_url,key_intake,key_intake_keys").eq("id", projectId).maybeSingle(),
        readAllProjectFiles<ProjectFile>(supabase, projectId, "id,path,content", true),
        readSavedMessages<any>(supabase, "chat_messages", "project_id", projectId, "id,role,content,created_at"),
        supabase.auth.getSession(),
      ]);
      if (!proj) {
        toast.error("Project not found");
        navigate({ to: "/" });
        return;
      }
      setProjectName(proj.name);
      setKeyIntake({ loaded: true, answer: ((proj as any).key_intake ?? null) as KeyIntake, keys: (proj as any).key_intake_keys ?? null, form: false });
      setPublished(!!(proj as any).published);
      setCfPagesUrl((proj as any).cloudflare_pages_url ?? null);
      const existingSlug = (proj as any).slug ?? "";
      setSlug(existingSlug);
      setSlugDraft(existingSlug || suggestSlug(proj.name, projectId));
      const { data: ghLink } = await supabase
        .from("project_github_links" as any)
        .select("project_id, last_pushed_branch, last_pushed_sha, last_pushed_at, last_pushed_message")
        .eq("project_id", projectId)
        .maybeSingle();
      setGithubLinked(!!ghLink);
      if (ghLink) {
        const g = ghLink as any;
        setLastPush({
          branch: g.last_pushed_branch ?? null,
          sha: g.last_pushed_sha ?? null,
          at: g.last_pushed_at ?? null,
          message: g.last_pushed_message ?? null,
        });
      }
      const list = fileData;
      setFiles(list);
      setActivePath(list.find((f) => f.path === "index.html")?.path ?? list[0]?.path ?? null);
      setLoadingFiles(false);
      setToken(sess.session?.access_token ?? null);
      // Display every saved turn; model-context trimming must not erase history.
      const deduped = cleanChatRows((msgs ?? []) as any[]);
      setInitialMessages(
        deduped.map((m) => ({
          id: m.id,
          role: m.role as "user" | "assistant",
          parts: [{ type: "text", text: m.content }],
        })) as UIMessage[],
      );
      setChatReady(true);
    })().catch(() => { toast.error("Could not load saved messages. Reopen this chat to retry; your history is still saved."); });
  }, [projectId, navigate]);

  // load list of user's other projects for the switcher
  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("projects")
        .select("id,name")
        .order("updated_at", { ascending: false })
        .limit(50);
      setAllProjects((data ?? []) as Array<{ id: string; name: string }>);
    })();
  }, [projectId]);

  const activeFile = useMemo(() => files.find((f) => f.path === activePath) ?? null, [files, activePath]);

  async function refreshFiles() {
    const data = await readAllProjectFiles<ProjectFile>(supabase, projectId, "id,path,content", true);
    setFiles(data);
  }

  async function saveActive(content: string) {
    if (!activeFile) return;
    setFiles((fs) => fs.map((f) => (f.id === activeFile.id ? { ...f, content } : f)));
    await supabase.from("files").update({ content }).eq("id", activeFile.id);
  }

  async function createFile() {
    const path = prompt("New file path (e.g. style.css)");
    if (!path) return;
    const { data: userRes } = await supabase.auth.getUser();
    if (!userRes.user) return;
    const { error } = await supabase.from("files").insert({
      project_id: projectId,
      user_id: userRes.user.id,
      path,
      content: "",
    });
    if (error) return toast.error(error.message);
    await refreshFiles();
    setActivePath(path);
  }

  const zipInputRef = useRef<HTMLInputElement>(null);
  const [lightEditor, setLightEditor] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px), (pointer: coarse)");
    const update = () => setLightEditor(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const [zipImporting, setZipImporting] = useState(false);
  async function importZip(file: File | undefined | null) {
    if (!file) return;
    { const { isZipFile } = await import("@/lib/zip-import"); if (!(await isZipFile(file))) return toast.error("That file is not a zip — please choose a .zip file"); }
    setZipImporting(true);
    const t = toast.loading(`Unpacking ${file.name}…`);
    try {
      const { unpackZip } = await import("@/lib/zip-import");
      const { files: unpacked, skippedFiles } = await unpackZip(file);
      if (!unpacked.length) throw new Error("No usable files found in that zip");
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes.user) throw new Error("Please sign in again");
      const paths = unpacked.map((f) => f.path);
      for (let i = 0; i < paths.length; i += 100) {
        await supabase.from("files").delete().eq("project_id", projectId).in("path", paths.slice(i, i + 100));
      }
      const rows = unpacked.map((f) => ({ project_id: projectId, user_id: userRes.user!.id, path: f.path, content: f.content }));
      await uploadRows(
        rows,
        (batch, signal) => supabase.from("files").upsert(batch, { onConflict: "project_id,path" }).abortSignal(signal),
        (done, total) => toast.loading(`Uploading ${file.name} · ${done}/${total} files (${total ? Math.round((done / total) * 100) : 0}%)`, { id: t }),
      );
      await refreshFiles();
      setActivePath(paths.find((p) => /(^|\/)index\.html$/i.test(p)) ?? paths[0]);
      setPreviewKey((k) => k + 1);
      const report: ImportReport = { source: "ZIP", skipped: skippedFiles };
      saveImportReport(projectId, report);
      setImportReport(report);
      startZipCheck();
      toast.success(`Imported ${unpacked.length} files · rebuilding and checking the preview`, { id: t });
      if (skippedFiles.length) toast.warning(`${skippedFiles.length} ZIP files were not copied`, { description: importReportText(report), duration: 15000 });
    } catch (e: any) {
      toast.error(e?.message || "Could not import that zip", { id: t });
    } finally {
      setZipImporting(false);
      if (zipInputRef.current) zipInputRef.current.value = "";
    }
  }

  async function exportZip() {
    const { zipSync, strToU8 } = await import("fflate");
    const data = await readAllProjectFiles<{ path: string; content: string }>(supabase, projectId, "path,content", true);
    const tree: Record<string, Uint8Array> = {};
    for (const f of data) {
      const m = /^data:[^;]+;base64,(.*)$/s.exec(f.content);
      tree[f.path.replace(/^\/+/, "")] = m ? Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0)) : strToU8(f.content);
    }
    const blob = new Blob([zipSync(tree) as BlobPart], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(projectName || "project").replace(/[^a-z0-9-_]+/gi, "-")}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast.success(`Saved ${Object.keys(tree).length} files as a .zip`);
  }

  async function clearAllCode() {
    if (!confirm("Delete ALL code in this project? A copy is saved in History first so you can restore it.")) return;
    const data = await readAllProjectFiles<{ path: string; content: string }>(supabase, projectId, "path,content", true);
    const { data: u } = await supabase.auth.getUser();
    if (u.user && data.length) await supabase.from("project_snapshots").insert({ project_id: projectId, user_id: u.user.id, label: "Before clearing all code", files: data as any });
    const { error } = await supabase.from("files").delete().eq("project_id", projectId);
    if (error) return toast.error(error.message);
    setActivePath(null);
    await refreshFiles();
    setPreviewKey((k) => k + 1);
    toast.success("All code cleared — drop a new .zip to start fresh");
  }

  async function deleteFile(path: string) {
    if (!confirm(`Delete ${path}?`)) return;
    await supabase.from("files").delete().eq("project_id", projectId).eq("path", path);
    await refreshFiles();
    if (activePath === path) setActivePath(null);
  }

  const getBackendSetupFn = useServerFn(getBackendSetup);
  const backendSetupQ = useQuery({
    queryKey: ["backend-setup", projectId],
    queryFn: () => getBackendSetupFn({ data: { projectId } }),
  });

  // build preview srcDoc
  // Auto-build framework projects (Vite/React etc.) so the preview shows the real site, not a blank page.
  const needsBuild = useMemo(() => isBuildable(files.map((f) => ({ path: f.path, content: f.content }))).buildable, [files]);
  const [autoBuild, setAutoBuild] = useState<{ files: BuildFile[] | null; status: "idle" | "building" | "error"; error?: string }>({ files: null, status: "idle" });
  const buildSeq = useRef(0);
  const getPreviewEnvFn = useServerFn(getPreviewEnv);
  const previewEnvQ = useQuery({
    queryKey: ["preview-env", projectId],
    queryFn: () => getPreviewEnvFn({ data: { projectId } }),
  });
  const previewEnv = previewEnvQ.data?.env;
  useEffect(() => {
    if (!needsBuild) { setAutoBuild({ files: null, status: "idle" }); return; }
    const seq = ++buildSeq.current;
    setAutoBuild((b) => ({ ...b, status: "building" }));
    const t = setTimeout(async () => {
      const res = await buildInBrowser(files.map((f) => ({ path: f.path, content: f.content })), undefined, { env: previewEnv ?? {} });
      if (seq !== buildSeq.current) return;
      if (res.ok) setAutoBuild({ files: res.files, status: "idle" });
      else setAutoBuild((b) => ({ files: b.files, status: "error", error: res.error }));
    }, 700);
    return () => clearTimeout(t);
  }, [files, needsBuild, previewEnv]);

  const previewDoc = useMemo(() => {
    if (needsBuild && !autoBuild.files) {
      const msg = autoBuild.status === "error"
        ? `Could not build this project yet: ${String(autoBuild.error || "").replace(/[<>&]/g, "").slice(0, 600)}`
        : "Building your site…";
      return injectConsoleBridge(`<html><body style='font-family:sans-serif;background:#1a1525;color:#bbb;padding:2rem;white-space:pre-wrap'>${msg}</body></html>`);
    }
    const sourceFiles = needsBuild && autoBuild.files ? autoBuild.files : files;
    const fileMap = new Map(sourceFiles.map((f) => [normalizeAssetPath(f.path), f.content]));
    const currentPath = fileMap.has(normalizeAssetPath(previewPath)) ? normalizeAssetPath(previewPath) : "index.html";
    const currentHtml = fileMap.get(currentPath);
    if (!currentHtml) return "<html><body style='font-family:sans-serif;background:#1a1525;color:#bbb;padding:2rem'>No <code>index.html</code> yet. Ask the AI to create one.</body></html>";
    // inline <link href="x.css"> and <script src="x.js">
    let html = currentHtml.replace(/<link\s+[^>]*href=["']([^"']+)["'][^>]*>/g, (m, href) => {
      if (/^(https?:)?\/\//i.test(href) || href.startsWith("data:") || href.startsWith("#")) return m;
      const css = fileMap.get(resolveProjectPath(href, currentPath));
      if (css == null) return m;
      return `<style data-from="${href}">${css}</style>`;
    });
    html = html.replace(/<script\s+([^>]*?)src=["']([^"']+)["']([^>]*)>\s*<\/script>/g, (m, pre, src, post) => {
      if (/^(https?:)?\/\//i.test(src) || src.startsWith("data:") || src.startsWith("#")) return m;
      const js = fileMap.get(resolveProjectPath(src, currentPath));
      if (js == null) return m;
      const attrs = `${pre}${post}`.trim();
      return `<script${attrs ? ` ${attrs}` : ""} data-from="${src}">${js}\n//# sourceURL=${src}</script>`;
    });
    const navigationBridge = `<script>\n(() => {\n  document.addEventListener('click', (event) => {\n    const link = event.target.closest && event.target.closest('a[href]');\n    if (!link) return;\n    const href = link.getAttribute('href') || '';\n    if (!href || /^(?:[a-z][a-z0-9+.-]*:|\\/\\/|#)/i.test(href)) return;\n    event.preventDefault();\n    parent.postMessage({ type: 'forge-preview-navigate', path: href }, '*');\n  });\n})();\n<\/script>`;
    // Plain HTML sites read their connected backend from window.FORGE_SUPABASE, as the published page provides.
    const sbUrl = previewEnv?.["VITE_SUPABASE_URL"];
    const sbKey = previewEnv?.["VITE_SUPABASE_ANON_KEY"];
    if (!needsBuild && sbUrl && sbKey) {
      const tag = `<script>window.FORGE_SUPABASE=${JSON.stringify({ url: sbUrl, anonKey: sbKey }).replace(/</g, "\\u003c")};<\/script>`;
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${tag}`) : `${tag}${html}`;
    }
    const withNav = html.includes("</body>") ? html.replace(/<\/body>/i, `${navigationBridge}</body>`) : `${html}${navigationBridge}`;
    // Project pictures/fonts/media (e.g. /layers/sky.webp) load from the project, not Code Haven's site.
    return injectConsoleBridge(injectPreviewAssets(withNav, sourceFiles));
  }, [files, previewPath, needsBuild, autoBuild, previewEnv]);

  useEffect(() => {
    const available = new Set(files.map((file) => normalizeAssetPath(file.path)));
    if (files.length > 0 && !available.has(normalizeAssetPath(previewPath)) && available.has("index.html")) {
      setPreviewPath("index.html");
    }
  }, [files, previewPath]);

  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewErrorCtxRef = useRef<PreviewErrorCtx | null>(null);
  const [previewErrorCount, setPreviewErrorCount] = useState(0);
  useEffect(() => {
    if (!previewError) setPreviewErrorCount(0);
  }, [previewError]);
  /** Full, exact error context for the agent: message, stack, line, code around it and what the page showed. */
  function buildErrorReport(fallback: string | null) {
    const ctx = previewErrorCtxRef.current;
    const lines: string[] = [`Current preview page: ${previewPath}`];
    if (!ctx) return `${lines.join("\n")}\nError:\n${fallback ?? ""}`;
    lines.push(`Error type: ${ctx.kind ?? "error"}`, `Message: ${ctx.message ?? fallback ?? ""}`);
    if ((ctx.count ?? 1) > 1) lines.push(`Occurrences: this same error repeated ${ctx.count} times (likely inside a loop, timer or re-render).`);
    if (ctx.line) {
      const where = /srcdoc|about:/i.test(ctx.file ?? "") || !ctx.file ? `inline code of ${previewPath}` : ctx.file;
      lines.push(`Location: ${where}, line ${ctx.line}, column ${ctx.col ?? 0} (line numbers of the rendered preview document)`);
      const doc = injectConsoleBridge(previewDoc).split("\n");
      const from = Math.max(0, ctx.line - 5);
      const excerpt = doc.slice(from, ctx.line + 4).map((l, i) => `${from + i + 1 === ctx.line ? ">" : " "} ${from + i + 1}| ${l.slice(0, 240)}`);
      if (excerpt.length) lines.push("Code around the failing line (exact code the preview ran):", ...excerpt);
    }
    if (ctx.stack) lines.push("Stack trace:", ctx.stack.slice(0, 2000));
    if (fallback && ctx.message && !fallback.includes(ctx.message)) lines.push("Console error:", fallback);
    const snap = ctx.snapshot;
    if (snap) {
      lines.push(
        `Rendered preview state: title "${snap.title ?? ""}", ${snap.elements ?? 0} elements${snap.empty ? ", PAGE IS BLANK (no visible text)" : ""}.`,
        `Visible text: ${snap.text ? snap.text : "(none)"}`,
      );
    }
    return lines.join("\n");
  }
  const [latestJob, setLatestJob] = useState<LatestJob | null>(null);
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null);
  const [lastProgress, setLastProgress] = useState<{ status?: string; lastRequest?: string; error?: string | null } | null>(null);
  // Only clear the error when the page itself really changed. Re-fetching the
  // same files used to wipe the error while the iframe (unchanged) never
  // re-reported it, so crashes went undetected.
  const lastDocRef = useRef(previewDoc);
  useEffect(() => {
    if (lastDocRef.current === previewDoc) return;
    lastDocRef.current = previewDoc;
    setPreviewError((cur) => (cur === null ? cur : null));
    previewErrorCtxRef.current = null;
    autoFixAttemptsRef.current.clear();
  }, [previewDoc]);

  useEffect(() => {
    function onPreviewMessage(event: MessageEvent) {
      const data = event.data as { type?: string; path?: string; level?: string; text?: string } | undefined;
      if ((data as { type?: string } | undefined)?.type === "forge-preview-error") {
        previewErrorCtxRef.current = data as unknown as PreviewErrorCtx;
        const msg = String((data as unknown as PreviewErrorCtx).message ?? "").slice(0, 3000);
        if (msg) {
          const n = Number((data as unknown as PreviewErrorCtx).count ?? 1);
          setPreviewErrorCount((c) => Math.max(c + 1, n));
          setPreviewError((cur) => cur ?? msg);
        }
        return;
      }
      if (data?.type === "forge-preview-log" && data.level === "error" && data.text) {
        const nextError = String(data.text).slice(0, 3000);
        setPreviewError((cur) => (cur === nextError ? cur : nextError));
        return;
      }
      if (data?.type !== "forge-preview-navigate" || !data.path || isExternalNavigationTarget(data.path)) return;
      const targetPath = resolveProjectPath(data.path, previewPath);
      const available = new Set(files.map((file) => normalizeAssetPath(file.path)));
      const finalPath = available.has(targetPath) ? targetPath : available.has(`${targetPath}.html`) ? `${targetPath}.html` : null;
      if (!finalPath) {
        toast.error(`${targetPath} was not created yet`);
        return;
      }
      setPreviewPath(finalPath);
      setPreviewKey((key) => key + 1);
    }
    window.addEventListener("message", onPreviewMessage);
    return () => window.removeEventListener("message", onPreviewMessage);
  }, [files, previewPath]);

  // Track the waiting request without deleting its history when a turn fails.
  const pendingUserRowRef = useRef<string | null>(null);
  const scrolltideDraftRef = useRef<string | null>(null);
  const [scrolltideQuery, setScrolltideQuery] = useState("");
  const [scrolltideOpen, setScrolltideOpen] = useState(0);
  // Arriving from the Scrolltide library page with ?scrolltide=1 opens the
  // template panel so the saved draft's approval card is right there.
  useEffect(() => {
    if (!scrolltideParam) return;
    setScrolltideOpen((v) => v + 1);
    navigate({ to: "/p/$projectId", params: { projectId }, search: {}, replace: true });
  }, [scrolltideParam, projectId, navigate]);
  async function discardUnansweredMessage() {
    // A failed request releases its pending marker, never the owner's history.
    pendingUserRowRef.current = null;
  }

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/public/chat",
        prepareSendMessagesRequest: ({ id, messages: all, trigger, messageId, body }) => ({ body: { ...body, id, trigger, messageId, messages: latestImagesOnly(all) } }),
        headers: async (): Promise<Record<string, string>> => {
          const { data } = await supabase.auth.getSession();
          const accessToken = data.session?.access_token ?? tokenRef.current;
          const ref = readStoredModelRef();
          const headers: Record<string, string> = { "x-project-id": projectId };
          if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
          if (ref) headers["x-forge-model"] = modelKey(ref);
          const visionRef = window.localStorage.getItem(VISION_MODEL_STORAGE_KEY);
          if (visionRef) headers["x-forge-vision-model"] = visionRef;
          const choice = editorRequestChoice(requestModeRef.current ?? modeRef.current, requestImagesRef.current);
          headers["x-forge-mode"] = choice.mode;
          headers["x-forge-engine"] = choice.engine;
          if (choice.imageBuild) headers["x-forge-image-build"] = "yes";
          const zipAutoApproved = zipAutoApproveRef.current && choice.mode === "build" && choice.engine === "openrouter" && !choice.imageBuild;
          const selectedBuildProvider = buildProviderRef.current;
          const useDirectProvider = !zipAutoApproved && selectedBuildProvider !== "openrouter" && choice.mode === "build" && choice.engine === "openrouter";
          if (useDirectProvider) headers["x-forge-build-provider"] = selectedBuildProvider;
          zipAutoApproveRef.current = false;
          const handoffApproved = handoffApproveRef.current && choice.engine === "cloudflare";
          handoffApproveRef.current = false;
          const approvalKind = choice.engine === "cloudflare" ? "cloudflare" : choice.imageBuild ? "openrouter-image" : useDirectProvider ? selectedBuildProvider : "openrouter";
          const approvalMessage = choice.engine === "cloudflare" ? "Use Cloudflare for this request? Yes approves Neuron usage." : useDirectProvider ? `Send this build to your selected ${buildEngineLabel(selectedBuildProvider)} model?` : choice.imageBuild ? "Send the image and text to your selected OpenRouter image model?" : "Send this build to your selected OpenRouter model?";
          if (handoffApproved) { /* Yes was given in the side chat for this Cloudflare plan. */ }
          else if (scrolltideDraftRef.current) headers["x-forge-scrolltide-draft"] = scrolltideDraftRef.current;
          else if (zipAutoApproved) { /* The import approval covers immediate repairs with the selected OpenRouter build model. */ }
          else if (!(await requestApproval(approvalKind, approvalMessage))) throw new Error("Request not approved");
          headers["x-forge-approved"] = "yes";
          headers["x-forge-auto"] = choice.engine === "cloudflare" ? "on" : "off";
          if (poolFromRef.current) {
            headers["x-forge-pool-from"] = String(poolFromRef.current);
            poolFromRef.current = null;
          }
          if (window.localStorage.getItem(CLONE_MODE_STORAGE_KEY) === "1") headers["x-forge-clone"] = "1";
          if (requestKeyRef.current) headers["x-forge-request-key"] = requestKeyRef.current;
          return headers;
        },
      }),
    [projectId],
  );

  const { messages, setMessages, sendMessage, status, stop } = useChat({
    id: token ? projectId : `${projectId}:pending`,
    messages: initialMessages,
    transport,
    // Batch streamed chunks: re-rendering on every token (plus effects that
    // react to messages) could exceed React's nested-update limit (#185).
    experimental_throttle: 100,
    onError: (err) => {
      const m = /Key #(\d+)/i.exec(err?.message ?? "");
      if (m) failedKeyRef.current = Number(m[1]);
      // A build is already running on the server: never resend on top of it.
      if (/pool_busy|already going/i.test(err?.message ?? "")) {
        void discardUnansweredMessage();
        toast.message("A build is still running on the server. It will show here when it finishes.", { id: "forge-chat-error" });
        return;
      }
      // Retry handling must preserve the owner's visible and saved history.
      if (!userStoppedRef.current && editorRequestChoice(requestModeRef.current ?? modeRef.current, requestImagesRef.current).engine === "cloudflare" && autoSwitchRef.current && navigator.onLine && switchTriesRef.current < 3) {
        switchTriesRef.current += 1;
        setSwitchCountdown(0);
        return;
      }
      void discardUnansweredMessage();
      toast.error(getChatErrorMessage(err), { id: "forge-chat-error" });
    },
    onFinish: ({ isError, isAbort }: { isError?: boolean; isAbort?: boolean }) => {
      // Server watchdog aborted a hung model (35s silence): hand over to the
      // next key with the same countdown used for errors.
      if (isAbort && !userStoppedRef.current && editorRequestChoice(requestModeRef.current ?? modeRef.current, requestImagesRef.current).engine === "cloudflare" && autoSwitchRef.current && navigator.onLine && switchTriesRef.current < 3) {
        switchTriesRef.current += 1;
        setSwitchCountdown(0);
      } else if (!isError && !isAbort) switchTriesRef.current = 0;
      pendingUserRowRef.current = null;
      // AI may have written files via tools
      refreshFiles();
      setPreviewKey((k) => k + 1);
      setTimeout(() => inputRef.current?.focus(), 50);
    },
  });

  const { scrollRef, scrollHandlers, showJumpDown, jumpToLatest, restoreScroll } = useChatScroll(messages, tab);
  useEffect(() => {
    if (!chatReady || tab !== "chat") return;
    const saved = sessionStorage.getItem(`work-scroll:${projectId}`);
    if (saved != null) requestAnimationFrame(() => restoreScroll(Number(saved)));
  }, [chatReady, projectId, tab]);

  const isStreaming = status === "submitted" || status === "streaming";
  // Busy = this device is streaming, or another device/earlier run is working.
  const isBusy = isStreaming || !!remoteWorking;
  const collab = useQuery({
    queryKey: ["agent-collab", projectId],
    queryFn: () => getCollabFn({ data: { projectId } }),
    refetchInterval: isBusy ? 3000 : 15000,
  });

  // 👤 hand-over: a typed message saved for this chat shows up on your other devices.
  const getDraftFn = useServerFn(getDraft);
  const saveDraftFn = useServerFn(saveDraft);
  const clearDraftFn = useServerFn(clearDraft);
  const deviceId = useMemo(() => {
    if (typeof window === "undefined") return "";
    let id = localStorage.getItem("ch-device-id");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("ch-device-id", id); }
    return id;
  }, []);
  const draftQ = useQuery({
    queryKey: ["chat-draft", projectId],
    queryFn: () => getDraftFn({ data: { projectId } }),
    refetchInterval: 4000,
    enabled: !!token,
  });
  const [draftDismissed, setDraftDismissed] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState<"filled" | "offer" | null>(null);
  const [handingOver, setHandingOver] = useState(false);
  useEffect(() => {
    const d = draftQ.data ?? null;
    const act = draftAction(input, d, deviceId, draftDismissed);
    if (act === "fill" && d) {
      setInput(d.content);
      if (d.attachments.length) setAttachments(d.attachments as any);
      setDraftDismissed(d.updatedAt);
      setDraftNote("filled");
    } else if (act === "offer") setDraftNote("offer");
    else if (!d) setDraftNote(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftQ.data, deviceId]);
  async function handOver() {
    if (!input.trim() && attachments.length === 0) return;
    setHandingOver(true);
    try {
      await saveDraftFn({ data: { projectId, content: input, attachments: attachments as any[], device: deviceId } });
      toast.success("Sent to your other devices. Open this chat there to send it.");
      void draftQ.refetch();
    } catch { toast.error("Couldn't hand it over. Try again."); }
    finally { setHandingOver(false); }
  }
  function dropDraft() {
    setDraftNote(null);
    setDraftDismissed(draftQ.data?.updatedAt ?? null);
    void clearDraftFn({ data: { projectId } }).then(() => draftQ.refetch());
  }

  // "Test it like a real visitor": opens the preview/published site in Cloudflare's real browser.
  const [browserCheck, setBrowserCheck] = useState<BrowserCheck | null>(null);
  const startVisualCheckFn = useServerFn(startVisualCheck);
  const [startingVisualCheck, setStartingVisualCheck] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [fixRounds, setFixRounds] = useState(0);
  const pendingAutoTest = useRef(false);
  const fixingFromTest = useRef(false);
  const wasBusyRef = useRef(false);
  const runTest = useCallback(async (target: "preview" | "published" = "preview", show = true) => {
    if (browserCheck?.status === "running") return;
    setBrowserCheck({ status: "running", target });
    if (show) setCheckOpen(true);
    try {
      const res = await runBrowserCheck({ data: { projectId, target, html: target === "preview" ? previewDoc : undefined } });
      if (res.ok) {
        setBrowserCheck({ status: "done", target, findings: res.findings, shots: res.shots, durationMs: res.durationMs });
        const n = issueCount(res.findings);
        if (!n) setFixRounds(0);
        if (!show) n ? toast.warning(`Browser test found ${n} problem${n === 1 ? "" : "s"}`, { action: { label: "View", onClick: () => setCheckOpen(true) } }) : toast.success("Browser test passed");
      } else {
        setBrowserCheck({ status: "failed", target, error: res.error, missingPermission: res.missingPermission });
        if (!show) toast.error("Browser test couldn't run", { action: { label: "Why", onClick: () => setCheckOpen(true) } });
      }
    } catch (e) {
      setBrowserCheck({ status: "failed", target, error: e instanceof Error ? e.message : "Browser test failed", missingPermission: [] });
    }
  }, [browserCheck?.status, projectId, previewDoc]);
  const fixGate = nextFixRound(fixRounds);
  const fixFromTest = useCallback((findings: string) => {
    const gate = nextFixRound(fixRounds);
    if (!gate.allowed) { toast.error(gate.reason); return; }
    setFixRounds((r) => r + 1);
    setCheckOpen(false);
    fixingFromTest.current = true;
    void sendMessage({ text: `A real-browser test of the preview found these problems. Fix the root cause of each one without changing unrelated code:\n\n${findings}` });
  }, [fixRounds, sendMessage]);
  // After a build finishes, test it automatically once the preview has rebuilt.
  useEffect(() => {
    if (wasBusyRef.current && !isBusy) {
      const last = [...messages].reverse().find((m) => m.role === "assistant");
      const text = last ? last.parts.map((p: any) => (p.type === "text" ? p.text : "")).join("") : "";
      if (/<!-- worklog -->[\s\S]*Files changed:/.test(text)) pendingAutoTest.current = true;
      else fixingFromTest.current = false;
    }
    wasBusyRef.current = isBusy;
  }, [isBusy, messages]);
  useEffect(() => {
    if (!pendingAutoTest.current || isBusy || autoBuild.status === "building") return;
    if (previewDoc.includes("Building your site…")) return;
    pendingAutoTest.current = false;
    fixingFromTest.current = false;
    const t = setTimeout(() => void runTest("preview", false), 1500);
    return () => clearTimeout(t);
  }, [isBusy, autoBuild.status, previewDoc, runTest]);

  const workClock = useRunClock(latestJob ?? {});
  const liveNeurons = useMemo(() => {
    if (!isStreaming) return null;
    const last = messages[messages.length - 1] as { role: string; metadata?: { neurons?: { start: number; used: number; cap: number } } } | undefined;
    return last?.role === "assistant" ? last.metadata?.neurons ?? null : null;
  }, [messages, isStreaming]);

  // Safe fixes: a copy of every file is saved before a fix runs.
  const [fixBackup, setFixBackup] = useState<{ files: { path: string; content: string }[]; at: number } | null>(null);
  async function takeFixSnapshot() {
    const snap = await readAllProjectFiles<{ path: string; content: string }>(supabase, projectId, "path,content", true);
    setFixBackup({ files: snap, at: Date.now() });
    const { data: u } = await supabase.auth.getUser();
    if (u.user) await supabase.from("project_snapshots").insert({ project_id: projectId, user_id: u.user.id, label: "Before fix", files: snap as any });
  }
  async function undoFix() {
    if (!fixBackup) return;
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const t = toast.loading("Restoring your files from before the fix…");
    await supabase.from("files").delete().eq("project_id", projectId).or("kind.is.null,kind.neq.build");
    const rows = fixBackup.files.map((f) => ({ project_id: projectId, user_id: u.user!.id, path: f.path, content: f.content }));
    for (let i = 0; i < rows.length; i += 50) await supabase.from("files").insert(rows.slice(i, i + 50));
    setFixBackup(null);
    setPreviewError(null);
    await refreshFiles();
    setPreviewKey((k) => k + 1);
    toast.success("Fix undone — your files are back", { id: t });
  }

  // Live typing across devices: the message box mirrors through the database.
  const deviceIdRef = useRef<string>("");
  const remoteDraftRef = useRef(false);
  useEffect(() => {
    let id = sessionStorage.getItem("forge:device-id");
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem("forge:device-id", id); }
    deviceIdRef.current = id;
    const ch = supabase
      .channel(`draft-${projectId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "project_drafts", filter: `project_id=eq.${projectId}` }, (payload: any) => {
        const row = payload.new;
        if (!row || row.device_id === deviceIdRef.current) return;
        remoteDraftRef.current = true;
        setInput(row.text ?? "");
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [projectId]);
  useEffect(() => {
    if (remoteDraftRef.current) { remoteDraftRef.current = false; return; }
    if (!deviceIdRef.current) return;
    const t = window.setTimeout(async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      await supabase.from("project_drafts").upsert({ project_id: projectId, user_id: u.user.id, text: input, device_id: deviceIdRef.current, updated_at: new Date().toISOString() });
    }, 400);
    return () => window.clearTimeout(t);
  }, [input, projectId]);
  // Live badge: the model named on the newest assistant reply. Each fallback
  // hand-off starts a new reply, so the badge follows whichever model took over.
  const activeModel = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const meta = (messages[i] as { role: string; metadata?: { model?: string } }).metadata;
      if (messages[i]!.role === "assistant" && meta?.model) return meta.model;
    }
    return null;
  }, [messages]);

  // Preview errors are fixed automatically only right after a ZIP import (owner request); otherwise the user taps "Fix this error".
  const autoFixAttemptsRef = useRef<Map<string, number>>(new Map());
  const [fixSending, setFixSending] = useState(false);
  useEffect(() => {
    if (!isBusy) setFixSending(false);
  }, [isBusy]);

  // ---- Import check: GitHub and ZIP both repair until the preview is clean.
  // There is deliberately no round cap; the visible Stop control ends the loop.
  const zipCheckRef = useRef<{ rounds: number; settleUntil: number } | null>(null);
  // Spending protection: pause after the configured minutes without progress (owner default 5).
  const repairProgressRef = useRef<RepairProgress | null>(null);
  const repairSessionRef = useRef<string>("");
  const [zipPaused, setZipPaused] = useState<string | null>(null);
  const loadIntel = useServerFn(getIntelSettings);
  const logRepair = useServerFn(recordRepairEvent);
  const intelQuery = useQuery({ queryKey: ["intel-settings"], queryFn: () => loadIntel(), staleTime: 60_000 });
  const reportRepair = (event: "round" | "live" | "paused" | "stopped" | "continued", detail?: string) => {
    if (!repairSessionRef.current) repairSessionRef.current = crypto.randomUUID();
    void logRepair({ data: { projectId, session: repairSessionRef.current, event, ...(detail ? { detail: detail.slice(0, 400) } : {}) } }).catch(() => {});
  };
  const [zipCheckSeq, setZipCheckSeq] = useState(0);
  const [zipCheckActive, setZipCheckActive] = useState(false);
  const [zipCheckMessage, setZipCheckMessage] = useState("Watching the imported preview…");
  const [zipCheckLog, setZipCheckLog] = useState<Array<{ round: number; detail: string; state: "working" | "checking" | "done" | "stopped" }>>([]);
  const zipLatestRef = useRef({ autoBuild, previewError, isBusy, previewDoc, needsBuild });
  zipLatestRef.current = { autoBuild, previewError, isBusy, previewDoc, needsBuild };
  const zipWasBusyRef = useRef(false);
  // Kept in this tab's session storage so the check survives the page re-mounting after an import.
  const zipKey = `codehaven:zipcheck:${projectId}`;
  function saveZipCheck(rounds: number | null) {
    try { if (rounds == null) sessionStorage.removeItem(zipKey); else sessionStorage.setItem(zipKey, String(rounds)); } catch { /* private mode */ }
  }
  function startZipCheck(rounds = 0) {
    const existing = zipCheckRef.current;
    const actualRounds = existing?.rounds ?? rounds;
    zipCheckRef.current = { rounds: actualRounds, settleUntil: Date.now() + 1500 };
    if (!existing) { repairProgressRef.current = startRepairProgress(Date.now()); if (actualRounds === 0) repairSessionRef.current = crypto.randomUUID(); }
    setZipPaused(null);
    zipWasBusyRef.current = false;
    saveZipCheck(actualRounds);
    setImportSession(true);
    setZipCheckActive(true);
    setZipCheckMessage(actualRounds ? `Continuing after ${actualRounds} repair rounds…` : "Watching the imported preview…");
    setZipCheckLog((previous) => {
      if (existing) return previous;
      if (actualRounds === 0) return [];
      if (previous.length >= actualRounds) return previous;
      return Array.from({ length: actualRounds }, (_, index) => ({ round: index + 1, detail: "Saved import repair", state: "done" as const }));
    });
    setTab("preview");
    setZipCheckSeq((n) => n + 1);
  }
  useEffect(() => {
    if (zipcheckParam) {
      startZipCheck();
      navigate({ to: "/p/$projectId", params: { projectId }, search: {}, replace: true });
      return;
    }
    let saved: string | null = null;
    try { saved = sessionStorage.getItem(zipKey); } catch { /* private mode */ }
    if (saved != null && !zipCheckRef.current) startZipCheck(Number(saved) || 0);
  }, [zipcheckParam, navigate, projectId]);
  useEffect(() => {
    const check = zipCheckRef.current;
    if (!check) return;
    if (zipWasBusyRef.current && !isBusy) {
      check.settleUntil = Date.now() + ZIP_SETTLE_MS;
      setZipCheckMessage(`Repair round ${check.rounds} finished · checking the preview again…`);
      setZipCheckLog((previous) => previous.map((item) => item.round === check.rounds ? { ...item, state: "checking" } : item));
      setTab("preview");
    }
    zipWasBusyRef.current = isBusy;
    if (isBusy || autoBuild.status === "building" || files.length === 0) return;
    const hasError = autoBuild.status === "error" || !!previewError;
    const delay = Math.max(check.settleUntil - Date.now(), hasError ? 1500 : ZIP_QUIET_MS);
    const timer = window.setTimeout(() => {
      const now = zipLatestRef.current;
      const current = zipCheckRef.current;
      if (!current || now.isBusy || now.autoBuild.status === "building") return;
      if (now.needsBuild && now.previewDoc.includes("Building your site…")) return;
      const buildError = now.autoBuild.status === "error" ? String(now.autoBuild.error || "Unknown build error") : null;
      const decision = zipCheckDecision({
        buildError,
        previewError: now.previewError ? buildErrorReport(now.previewError) : null,
        roundsUsed: current.rounds,
      });
      if (decision.action === "pass") {
        zipCheckRef.current = null;
        saveZipCheck(null);
        setZipCheckActive(false);
        setZipCheckMessage("Preview is live · no errors found");
        reportRepair("live");
        setZipCheckLog((previous) => previous.map((item) => ({ ...item, state: "done" })));
        setTab("preview");
        toast.success(current.rounds ? `Import preview is live — no errors after ${current.rounds} repair round${current.rounds === 1 ? "" : "s"}` : "Import preview is live — no errors found", { id: "zip-check" });
        return;
      }
      if (decision.action === "stop") {
        zipCheckRef.current = null;
        saveZipCheck(null);
        setZipCheckActive(false);
        setZipCheckMessage(decision.reason);
        toast.error(decision.reason, { id: "zip-check", duration: 15000 });
        return;
      }
      const gate = repairGate(repairProgressRef.current ?? startRepairProgress(Date.now()), decision.report, Date.now(), intelQuery.data?.limits ?? DEFAULT_LIMITS);
      repairProgressRef.current = gate.progress;
      if (gate.action === "pause") {
        zipCheckRef.current = null;
        saveZipCheck(null);
        setZipCheckActive(false);
        setZipPaused(gate.reason);
        setZipCheckMessage(`${gate.reason} No new model calls will be made until you tap Continue.`);
        reportRepair("paused", gate.reason);
        toast.warning(gate.reason, { id: "zip-check", duration: 15000 });
        return;
      }
      current.rounds = decision.round;
      saveZipCheck(decision.round);
      reportRepair("round", decision.report);
      setPreviewError(null);
      const convertingSSR = isSSRBuildError(buildError);
      const framework = convertingSSR
        ? ssrFrameworkFromPackage(files.find((file) => file.path.replace(/^\//, "") === "package.json")?.content, detectSSRFramework) ?? "This framework"
        : null;
      const detail = framework ? `Convert ${framework} to a preview-ready site` : "Repair the reported preview error";
      setZipCheckLog((previous) => [...previous.filter((item) => item.round !== decision.round), { round: decision.round, detail, state: "working" }]);
      setZipCheckMessage(`Repair round ${decision.round} · ${detail}`);
      toast.loading(`Import repair round ${decision.round} · using your selected OpenRouter build model`, { id: "zip-check" });
      void (async () => {
        await takeFixSnapshot();
        setMode("build");
        modeRef.current = "build";
        requestModeRef.current = "build";
        requestImagesRef.current = false;
        requestKeyRef.current = crypto.randomUUID();
        zipAutoApproveRef.current = true;
        setTab("chat");
        try {
          await sendMessage({ text: framework ? rebuildPrompt(framework) : zipFixPrompt(decision.report, decision.round) });
        } catch (error) {
          zipAutoApproveRef.current = false;
          toast.error(error instanceof Error ? error.message : "Could not start this import repair", { id: "zip-check" });
        }
      })();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [zipCheckSeq, isBusy, autoBuild.status, autoBuild.error, previewError, files.length, previewDoc]);
  const stopJobs = useStopServerFn(stopChatJobs);
  // Count 0 → 5, then continue the unfinished job on the next working model.
  useEffect(() => {
    if (switchCountdown === null) return;
    if (!autoSwitch) {
      setSwitchCountdown(null);
      return;
    }
    if (switchCountdown >= 5) {
      setSwitchCountdown(null);
      requestKeyRef.current = crypto.randomUUID();
      // Resume on the key after the one that stopped, never back at key #1.
      let lastPos = failedKeyRef.current ?? 0;
      failedKeyRef.current = null;
      for (let i = messages.length - 1; i >= 0; i--) {
        const pos = (messages[i] as { role: string; metadata?: { keyPos?: number | null } }).metadata?.keyPos;
        if (messages[i]!.role === "assistant" && typeof pos === "number") { lastPos = Math.max(lastPos, pos); break; }
        if (messages[i]!.role === "user") continue;
      }
      if (lastPos > 0) poolFromRef.current = lastPos + 1;
      void sendMessage({
        text: "The previous model stopped mid-work (limit reached). Read \"Where the last session stopped\" and continue exactly where it stopped. Do not repeat finished work, and finish the remaining steps.",
      });
      return;
    }
    const t = setTimeout(() => setSwitchCountdown((c) => (c === null ? null : c + 1)), 1000);
    return () => clearTimeout(t);
  }, [switchCountdown, autoSwitch, sendMessage, messages]);

  const handleStop = useCallback(() => {
    userStoppedRef.current = true;
    void pauseInboxFn({ data: { projectId } }).catch(() => {});
    setSwitchCountdown(null);
    setTimeout(() => {
      userStoppedRef.current = false;
    }, 3000);
    // Instant on screen: cut the stream and clear the spinner right away.
    try {
      void stop();
    } catch {
      /* already stopped */
    }
    zipCheckRef.current = null;
    saveZipCheck(null);
    setZipCheckActive(false);
    setZipCheckMessage("Stopped by you · requests already sent may still be charged by the provider");
    setZipPaused(null);
    if (repairSessionRef.current) reportRepair("stopped");
    setZipCheckLog((previous) => previous.map((item) => item.state === "working" || item.state === "checking" ? { ...item, state: "stopped" } : item));
    setRemoteWorking(null);
    toast.success("Stopped", { id: "zip-check" });
    // Then tell the server so the agent stops writing files too.
    void stopJobs({ data: { projectId } }).catch(() => {});
  }, [stop, stopJobs, projectId]);

  // The queue survives a reload or a switch to another phone.
  const queueStorageKey = `forge:chat-queue:${projectId}`;
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(queueStorageKey);
      const savedQueue = raw ? (JSON.parse(raw) as QueuedMessage[]) : [];
      setQueue(savedQueue);
      // Pausing only applies to messages that are actually waiting. Persisting
      // an empty paused queue made every future message appear to send while it
      // was silently held forever.
      setQueuePaused(savedQueue.length > 0 && window.localStorage.getItem(`${queueStorageKey}:paused`) === "1");
    } catch {}
    queueLoadedRef.current = true;
  }, [queueStorageKey]);
  useEffect(() => {
    if (!queueLoadedRef.current) return;
    try {
      window.localStorage.setItem(queueStorageKey, JSON.stringify(queue));
      window.localStorage.setItem(`${queueStorageKey}:paused`, queuePaused ? "1" : "0");
    } catch {}
  }, [queue, queuePaused, queueStorageKey]);

  // Send the next queued message as soon as Forge is free — unless paused.
  useEffect(() => {
    if (!chatReady || !token || queuePaused || isBusy || queue.length === 0) return;
    if (drainingRef.current || !isOnline) return;
    const next = queue[0];
    if (!next) return;
    drainingRef.current = true;
    setQueue((cur) => cur.filter((item) => item.id !== next.id));
    void (async () => {
      try {
        await deliverMessage(next.text, next.attachments, next.mode);
      } catch {
        // put it back so nothing typed is ever lost
        setQueue((cur) => [next, ...cur]);
      } finally {
        drainingRef.current = false;
      }
    })();
  }, [queue, queuePaused, isBusy, chatReady, token, isOnline]);


  // Keeps this screen truthful on every device: it watches the durable job
  // list and the saved chat, so a second phone shows "still working" and the
  // finished reply/preview arrive even if this device never held the stream.
  useEffect(() => {
    if (!token || !chatReady) return;
    let disposed = false;
    let sawActiveJob = false;
    let knownMessageCount = -1;
    const reloadSavedChat = async () => {
      let saved: any[];
      try {
        saved = await readSavedMessages<any>(supabase, "chat_messages", "project_id", projectId, "id,role,content,created_at");
      } catch {
        return -1; // Keep visible messages and retry on the next recovery tick.
      }
      if (disposed) return 0;
      const seen = new Set<string>();
      const rows = cleanChatRows((saved ?? []) as any[]).filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
      const next = rows.map((message) => ({
        id: message.id,
        role: message.role as "user" | "assistant",
        parts: [{ type: "text" as const, text: message.content }],
      })) as UIMessage[];
      const signature = next.map((m) => `${m.id}:${(m.parts[0] as any).text.length}`).join("|");
      // Only touch chat state when the saved chat really changed.
      if (signature !== lastSavedSignatureRef.current) {
        lastSavedSignatureRef.current = signature;
        // Keep prompts the user just sent visible even if the saved copy has
        // not landed yet — never let a reload wipe an in-flight message.
        setMessages((prev) => mergeSavedMessages(prev, next));
      }
      return (saved ?? []).length;
    };
    const recover = async () => {
      if (disposed || !navigator.onLine) return;
      const { data: jobs } = await supabase
        .from("chat_jobs")
        .select("id,status,progress,error,updated_at,outcome,steps_done,files_changed,rounds,auto_resumes,pool_ledger,paused_at_key,prompt,request_key,created_at,work_started_at,work_paused_at,work_paused_ms,completed_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(5);
      if (disposed) return;
      setLatestJob(((jobs ?? [])[0] as LatestJob | undefined) ?? null);
      // A crashed request cannot update its final state. The server heartbeats
      // healthy work, so an old timestamp is safe evidence that this job died.
      const activeJob = (jobs ?? []).find((job) => isActiveChatJob(job));
      if (activeJob) sawActiveJob = true;
      // Only announce remote work when this device is not the one streaming.
      setRemoteWorking(activeJob && !isStreaming ? (activeJob.progress ?? "AI is working") : null);
      if (!activeJob && sawActiveJob) {
        sawActiveJob = false;
        knownMessageCount = await reloadSavedChat();
        if (disposed) return;
        await refreshFiles();
        setPreviewKey((key) => key + 1);
        // Only the newest job decides the outcome; older failures are history.
        const latest = (jobs ?? [])[0];
        const outcome = (latest as any)?.outcome as string | null | undefined;
        const counts = latest ? `${(latest as any).steps_done ?? 0} steps, ${(latest as any).files_changed ?? 0} files changed` : "";
        if (outcome === "finished" || (!outcome && latest?.status === "completed")) toast.success(`Build finished · ${counts}`);
        else if (outcome === "stopped_early") toast.warning(`Stopped early · ${counts}. Tap Continue to finish.`, { id: "forge-chat-error" });
        else if (outcome === "out_of_keys") toast.error(`Out of saved AI keys · ${counts}`, { id: "forge-chat-error" });
        else if (latest?.status === "failed" && !/stopped by you/i.test(latest.error ?? "") && latest.error)
          toast.error(getChatErrorMessage(new Error(latest.error)), { id: "forge-chat-error" });
        return;
      }

      // Nothing running here: if another device added messages, show them.
      if (isStreaming || activeJob) return;
      const { count } = await supabase
        .from("chat_messages")
        .select("id", { count: "exact", head: true })
        .eq("project_id", projectId);
      if (disposed || count == null) return;
      if (knownMessageCount === -1) {
        knownMessageCount = count;
        return;
      }
      if (count !== knownMessageCount) {
        knownMessageCount = await reloadSavedChat();
        await refreshFiles();
        setPreviewKey((key) => key + 1);
      }
    };
    void recover();
    const timer = window.setInterval(() => void recover(), 1500);
    const onBack = () => void recover();
    const onVisible = () => { if (document.visibilityState === "visible") void recover(); };
    window.addEventListener("online", onBack);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("online", onBack);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [token, chatReady, projectId, setMessages, isStreaming]);

  useEffect(() => {
    if (isStreaming) return;
    let cancelled = false;
    void supabase
      .from("projects")
      .select("agent_progress")
      .eq("id", projectId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setLastProgress(((data as any)?.agent_progress as any) ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, isStreaming]);

  // A reply that hit the model's length cap carries a marker. Ask it to carry
  // on by itself instead of stopping mid-conversation waiting for "continue".
  useEffect(() => {
    if (isStreaming || !chatReady || !token) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return;
    const text = last.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
    if (!text.includes("[[FORGE_CONTINUE]]")) return;
    if (continuedMessagesRef.current.has(last.id)) return;
    continuedMessagesRef.current.add(last.id);
    if (autoContinueRef.current >= 3) return;
    autoContinueRef.current += 1;
    requestKeyRef.current = crypto.randomUUID();
    void sendMessage({
      text: "Continue exactly where you stopped. Do not repeat finished work, and finish the remaining steps.",
    });
  }, [messages, isStreaming, chatReady, token, sendMessage]);

  // After EVERY completed assistant turn, offer one contextual next step based
  // on that exact request and any files that changed. Never a static prompt.
  useEffect(() => {
    if (isStreaming) return;
    const assistant = [...messages].reverse().find((message) => message.role === "assistant");
    if (!assistant || suggestedMessagesRef.current.has(assistant.id)) return;
    if (initialMessages.some((m) => m.id === assistant.id)) {
      suggestedMessagesRef.current.add(assistant.id);
      return;
    }
    const changedPaths = assistant.parts.flatMap((part: any) => {
      if (part?.type !== "tool-write_file" || part?.state !== "output-available" || part?.output?.ok !== true) return [];
      return [String(part.output.path ?? part.input?.path ?? "")].filter(Boolean);
    });
    const assistantIndex = messages.findIndex((message) => message.id === assistant.id);
    const user = messages.slice(0, assistantIndex).reverse().find((message) => message.role === "user");
    const prompt = user?.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ") ?? "";
    suggestedMessagesRef.current.add(assistant.id);
    setNextBuildPrompts(buildFollowUpSuggestions(prompt, changedPaths));
  }, [messages, isStreaming, initialMessages]);




  // Work sent from the side chat (?handoff=): Cloudflare plans it first, then the owner approves the OpenRouter build.
  const handoffSentRef = useRef(false);
  useEffect(() => {
    if (handoffSentRef.current || !handoffParam || !chatReady || !token || isStreaming || remoteWorking) return;
    handoffSentRef.current = true;
    (async () => {
      navigate({ to: "/p/$projectId", params: { projectId }, search: {}, replace: true });
      const { data: req } = await supabase.from("assistant_edit_requests").select("prompt,kind,report,project_id").eq("id", handoffParam).maybeSingle();
      const report = (req?.report ?? {}) as Record<string, any>;
      if (!req || req.project_id !== projectId || !report.handoff || report.handoff.consumed) return;
      await supabase.from("assistant_edit_requests").update({ report: { ...report, handoff: { ...report.handoff, consumed: true } } }).eq("id", handoffParam);
      setTab("chat");
      setMode("plan");
      modeRef.current = "plan";
      handoffApproveRef.current = true;
      try { await deliverMessage(handoffPlanPrompt(req.kind, req.prompt, report.name), [], "plan"); }
      catch (e) { handoffApproveRef.current = false; toast.error(e instanceof Error ? e.message : "Could not start planning"); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoffParam, chatReady, token, isStreaming, remoteWorking, projectId]);

  // Auto-send a prompt passed in via ?prompt= (from the home composer)
  const autoSentRef = useRef(false);
  useEffect(() => {
    if (autoSentRef.current || !initialPrompt || !chatReady || !token || isStreaming) return;
    // Wait for the new-project Supabase step; the prompt is sent as soon as it's done or skipped.
    if (!backendSetupQ.data || backendSetupQ.data.state === "pending") return;
    if (initialMessages.length > 0) { autoSentRef.current = true; return; }
    autoSentRef.current = true;
    (async () => {
      // Persist the user message FIRST so chat history keeps the right order
      // (sendMessage only resolves once the assistant stream finishes).
      const { data: userRes } = await supabase.auth.getUser();
      if (userRes.user) {
        const { data: row } = await supabase
          .from("chat_messages")
          .insert({
            project_id: projectId,
            user_id: userRes.user.id,
            role: "user",
            content: initialPrompt,
          })
          .select("id")
          .single();
        pendingUserRowRef.current = row?.id ?? null;
      }
      if (backendSetupQ.data?.needsFirstPlan) requestModeRef.current = "plan";
      await sendMessage({ text: initialPrompt });
      void backendSetupQ.refetch();
      navigate({ to: "/p/$projectId", params: { projectId }, search: {}, replace: true });
    })();

  }, [initialPrompt, chatReady, token, isStreaming, initialMessages.length, sendMessage, projectId, navigate, backendSetupQ.data]);

  useEffect(() => {
    let shouldRefresh = false;
    let nextPreviewPath: string | null = null;
    for (const message of messages) {
      for (const part of message.parts) {
        if (typeof part.type !== "string" || !part.type.startsWith("tool-")) continue;
        const toolPart = part as any;
        const toolName = toolPart.type.replace("tool-", "");
        const key = `${message.id}:${toolName}:${toolPart.toolCallId ?? toolPart.input?.path ?? "tool"}`;
        if (toolPart.state !== "output-available" || refreshedToolResultsRef.current.has(key)) continue;
        refreshedToolResultsRef.current.add(key);
        if (toolName === "write_file" || toolName === "delete_file") shouldRefresh = true;
        const writtenPath = normalizeAssetPath(String(toolPart.input?.path ?? toolPart.output?.path ?? ""));
        if (toolName === "write_file" && /\.html?$/i.test(writtenPath)) {
          if (/(auth|sign|signup|login|register)/i.test(writtenPath)) nextPreviewPath = writtenPath;
          else nextPreviewPath ??= writtenPath;
        }
      }
    }
    if (!shouldRefresh) return;
    refreshFiles();
    if (nextPreviewPath) setPreviewPath(nextPreviewPath);
    setTab("preview");
    setPreviewKey((k) => k + 1);
  }, [messages]);

  // keep input focused
  useEffect(() => {
    if (chatReady) inputRef.current?.focus();
  }, [chatReady, tab]);

  // Actually hands one message to the agent. Used both for an immediate send
  // and for a message that waited in the queue while Code Haven was busy.
  async function deliverMessage(text: string, atts: Attachment[], requestedMode = modeRef.current) {
    requestedMode = commandMode(text, requestedMode);
    if (backendSetupQ.data?.state === "pending") {
      toast.error("Finish the Supabase setup above first, or tap Skip for now.");
      return;
    }
    // A new project's first task always goes through Cloudflare planning first.
    if (backendSetupQ.data?.needsFirstPlan && requestedMode !== "plan") {
      requestedMode = "plan";
      toast.message("First task of a new project: planning first, then you approve the build.");
      setTimeout(() => void backendSetupQ.refetch(), 4000);
    }
    if (isScrolltideLookup(text)) {
      setScrolltideQuery(text.replace(/scrolltide/ig, "").replace(/\b(find|search|show|templates?)\b/ig, "").trim() || "templates");
      setScrolltideOpen(n => n + 1);
      return;
    }
    if (requestedMode === "image" && !atts.some((a) => a.mediaType.startsWith("image/") || (a.frames?.length ?? 0) > 0)) {
      toast.error("Attach an image for Image build.");
      return;
    }
    requestModeRef.current = requestedMode;
    requestImagesRef.current = atts.some((a) => a.mediaType.startsWith("image/") || (a.frames?.length ?? 0) > 0);
    requestKeyRef.current = crypto.randomUUID();
    autoContinueRef.current = 0;

    // Snapshot current files BEFORE the AI changes them, so users can roll back
    // any AI turn from the History panel.
    const filesAtSend = files.map((f) => ({ path: f.path, content: f.content }));
    if (filesAtSend.length > 0) {
      (async () => {
        try {
          const { data: userRes } = await supabase.auth.getUser();
          if (!userRes.user) return;
          const label = text ? text.slice(0, 80) : "Before image edit";
          await supabase.from("project_snapshots").insert({
            project_id: projectId,
            user_id: userRes.user.id,
            label,
            files: filesAtSend as any,
          });
        } catch {}
      })();
    }
    const videoNotes = atts
      .filter((a) => a.mediaType.startsWith("video/"))
      .map((a) => `Attached video: ${a.name}. I extracted ${a.frames?.length ?? 0} visual frames for you to inspect.`);
    const messageText = [text, ...videoNotes].filter(Boolean).join("\n\n");
    const attachmentFiles = atts.flatMap((a) => {
      const visualParts = a.mediaType.startsWith("video/") ? (a.frames ?? []) : [a];
      return visualParts.map((part) => ({ type: "file" as const, mediaType: part.mediaType, url: part.url, filename: part.name }));
    });
    // persist user message BEFORE streaming, otherwise the assistant reply is
    // stored first and reloaded history shows answers above their questions.
    const { data: userRes } = await supabase.auth.getUser();
    if (userRes.user) {
      const { data: row } = await supabase
        .from("chat_messages")
        .insert({
          project_id: projectId,
          user_id: userRes.user.id,
          role: "user",
          content: messageText,
        })
        .select("id")
        .single();
      pendingUserRowRef.current = row?.id ?? null;
    }
    try {
      await sendMessage({ text: messageText || "(see attached image)", files: attachmentFiles });
    } catch (error) {
      await discardUnansweredMessage();
      throw error;
    }
  }

  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const [dismissedSlash, setDismissedSlash] = useState<string | null>(null);
  function pickSkill(command: string) {
    const rest = input.replace(/^\s*\/\S*\s*/, "");
    const next = `/${command}${rest ? ` ${rest}` : " "}`;
    setInput(next);
    const nextMode = commandMode(next, modeRef.current);
    setMode(nextMode); modeRef.current = nextMode; requestModeRef.current = null;
    setSkillMenuOpen(false);
    setDismissedSlash(next);
    inputRef.current?.focus();
  }
  const slashMatch = /^\s*\/([\w-]*)$/.exec(input);
  const showSkillMenu = skillMenuOpen || (!!slashMatch && input !== dismissedSlash);

  // An answer reaches a running task at its next step; otherwise it starts the next turn.
  async function sendAnswer(m: string) {
    if (isBusy) {
      const r = await sendToInboxFn({ data: { projectId, content: m, mode: "now" } }).catch(() => ({ held: false }));
      if (r.held) { void queryClient.invalidateQueries({ queryKey: ["agent-collab", projectId] }); return; }
    }
    await deliverMessage(m, []);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if ((!text && attachments.length === 0) || !token) return;
    if (!navigator.onLine) {
      setIsOnline(false);
      toast.error("You’re offline. Reconnect before sending so your instruction is not lost.");
      return;
    }
    if (/^\s*(please\s+)?(test|check)\s+(my\s+|the\s+)?(site|preview|app|website)(\s+like\s+a\s+(real\s+)?visitor)?\W*$/i.test(text) && attachments.length === 0) {
      setInput("");
      void runTest(/published|live/i.test(text) ? "published" : "preview");
      return;
    }
    if (/^\s*i\s+have\s+(it|the\s+key)(\s+(now|ready))?\W*$/i.test(text) && hasWaitingSecretCard()) {
      openWaitingSecretCards();
      setInput("");
      return;
    }
    const pasted = detectPastedApiKey(text);
    // Only intercept when a raw key was pasted, or the key they mention is not
    // saved yet. Otherwise "build with my saved key" must reach the agent.
    const mentioned = detectSecretIntent(text);
    if (pasted && attachments.length === 0) {
      // A raw key must never reach the model: show the secure box only.
      setPendingSecret(pasted);
      setInput("");
      return;
    }
    // Mentioning a missing key opens the secure box, but the instruction still
    // reaches the agent so no message of yours is ever left unanswered.
    // Mentioning a key never opens a box: the agent asks with a secure card only
    // when a step truly needs a missing detail.
    void mentioned;
    const atts = attachments;
    setInput("");
    setAttachments([]);
    if (draftQ.data) { setDraftNote(null); void clearDraftFn({ data: { projectId } }).then(() => draftQ.refetch()); }
    setNextBuildPrompts([]);

    // Busy or paused: never drop the message and never interrupt the current
    // build — line it up and send it the moment Forge is free again.
    // A pause can only hold an existing queue. An empty, stale pause flag must
    // never swallow the next instruction.
    // Busy: the running task takes the message (queued; Send now delivers it at the next step), so nothing starts twice.
    if (isBusy && !atts.length) {
      try {
        const r = await sendToInboxFn({ data: { projectId, content: text } });
        if (r.held) { void queryClient.invalidateQueries({ queryKey: ["agent-collab", projectId] }); return; }
      } catch { /* fall back to the local line below */ }
    }
    if (isBusy || (queuePaused && queue.length > 0)) {
      setQueue((cur) => [...cur, { id: crypto.randomUUID(), text, attachments: atts, mode: modeRef.current }]);
      return;
    }
    if (queuePaused) setQueuePaused(false);
    await deliverMessage(text, atts);
  }


  async function onPickFiles(list: FileList | null) {
    if (!list) return;
    const all = Array.from(list);
    const room = MAX_ATTACHED_IMAGES - attachments.length;
    const arr = all.slice(0, Math.max(0, room));
    if (all.length > arr.length) toast.warning(`${MAX_ATTACHED_IMAGES} is the most for one message. ${all.length - arr.length} left out.`);
    if (!arr.length) return;
    const isSet = arr.length + attachments.length > 4;
    const failed: string[] = [];
    // Four at a time keeps a phone from running out of memory.
    for (let i = 0; i < arr.length; i += 4) {
      if (isSet) toast.loading(`Adding ${Math.min(i + 4, arr.length)} of ${arr.length}…`, { id: "adding-images" });
      const reads = await Promise.all(arr.slice(i, i + 4).map(async (f): Promise<Attachment | null> => {
        try {
        const mediaType = f.type || (f.name.toLowerCase().endsWith(".mp4") ? "video/mp4" : "image/png");
        if (isSet && mediaType.startsWith("image/")) return { name: f.name, ...(await readImageForSet(f)) };
        const url = await readFileAsDataUrl(f);
        if (mediaType.startsWith("video/")) {
          const frames = await sampleVideoFrames(f).catch(() => []);
          return { name: f.name, mediaType, url, frames };
        }
        return { name: f.name, mediaType, url };
        } catch { failed.push(f.name); return null; }
      }));
      const ready = reads.filter((r): r is Attachment => !!r);
      setAttachments((cur) => [...cur, ...ready].slice(0, MAX_ATTACHED_IMAGES));
    }
    if (isSet) toast.success(`${arr.length - failed.length} added`, { id: "adding-images" });
    if (failed.length) toast.error(`Could not read ${failed.length}: ${failed.slice(0, 3).join(", ")}`);
  }

  const publicUrl = useMemo(() => {
    if (typeof window === "undefined" || !slug) return "";
    return `${window.location.origin}/s/${slug}`;
  }, [slug]);

  async function handlePublish() {
    const cleanSlug = normalizeSlug(slugDraft);
    if (cleanSlug.length < 3) {
      toast.error("URL name must be at least 3 characters (letters, numbers, dashes)");
      return;
    }
    setPublishing(true);
    // Check slug availability (only if it changed)
    if (cleanSlug !== slug) {
      const { data: clash } = await supabase
        .from("projects")
        .select("id")
        .eq("slug", cleanSlug)
        .neq("id", projectId)
        .maybeSingle();
      if (clash) {
        setPublishing(false);
        toast.error("That URL name is taken. Try another one.");
        return;
      }
    }
    // Static sites need no build step — publish straight away.
    const buildCheck = isBuildable(files.map((f) => ({ path: f.path, content: f.content })));
    if (!buildCheck.buildable) {
      setPendingPublishSlug(cleanSlug);
      setPublishing(false);
      await finalizePublish(null, cleanSlug);
      return;
    }
    // Otherwise open the build dialog; it builds then calls back.
    setPendingPublishSlug(cleanSlug);
    setPublishOpen(false);
    setBuildDialogOpen(true);
    setPublishing(false);

  }

  async function finalizePublish(builtFiles: BuildFile[] | null, slugOverride?: string) {
    const cleanSlug = slugOverride ?? pendingPublishSlug;
    setBuildDialogOpen(false);
    setPendingPublishSlug(null);
    if (!cleanSlug) return;
    setPublishing(true);
    try {
      // Wipe old built artifacts.
      const { error: cleanupError } = await supabase.from("files").delete().eq("project_id", projectId).eq("kind" as any, "build");
      if (cleanupError) throw cleanupError;
      // Insert new built artifacts (if any).
      if (builtFiles && builtFiles.length) {
        const { data: userRes } = await supabase.auth.getUser();
        const uid = userRes.user?.id;
        if (!uid) throw new Error("Not signed in");
        const uniqueFiles = [...new Map(builtFiles.map((f) => [buildStoragePath(f.path), f])).values()];
        const rows = uniqueFiles.map((f) => ({
          project_id: projectId,
          user_id: uid,
          path: buildStoragePath(f.path),
          content: f.content,
          kind: "build",
        }));
        // Insert in chunks to stay under payload limits.
        for (let i = 0; i < rows.length; i += 50) {
          const chunk = rows.slice(i, i + 50);
          const { error } = await supabase.from("files").upsert(chunk as any, { onConflict: "project_id,path" });
          if (error) throw error;
        }
      }
      const { error } = await supabase
        .from("projects")
        .update({ slug: cleanSlug, published: true })
        .eq("id", projectId);
      if (error) throw error;
      setSlug(cleanSlug);
      setPublished(true);
      setPublishOpen(false);
      toast.success(builtFiles && builtFiles.length ? "Built & published" : "Site published", { description: `${window.location.origin}/s/${cleanSlug}` });
    } catch (e: any) {
      toast.error(e?.message || "Publish failed");
    } finally {
      setPublishing(false);
    }
  }

  async function handleCfDeploy() {
    setCfDeploying(true);
    try {
      const r = await cfDeployFn({ data: { projectId } });
      setCfPagesUrl(r.url);
      toast.success(`Live on Cloudflare: ${r.url}`);
    } catch (e: any) {
      toast.error(e?.message || "Cloudflare deploy failed");
    } finally {
      setCfDeploying(false);
    }
  }

  async function handleUnpublish() {
    setPublishing(true);
    const { error } = await supabase
      .from("projects")
      .update({ published: false })
      .eq("id", projectId);
    setPublishing(false);
    if (error) return toast.error(error.message);
    setPublished(false);
    toast.success("Site unpublished");
  }

  async function copyPublicUrl() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  const [reverting, setReverting] = useState(false);
  const [snapshotLabels, setSnapshotLabels] = useState<Set<string>>(new Set());
  useEffect(() => {
    void supabase.from("project_snapshots").select("label").eq("project_id", projectId).order("created_at", { ascending: false }).limit(200)
      .then(({ data }) => setSnapshotLabels(new Set((data ?? []).map((r: any) => String(r.label)))));
  }, [projectId, messages.length, reverting]);
  async function revertToLastStable() {
    return revertToSnapshot(null);
  }
  /** Restores the copy saved before a build. label=null → most recent build. Saves the current files first so a revert can be undone. */
  async function revertToSnapshot(label: string | null) {
    if (reverting) return;
    const ok = await requestApproval("revert", label ? "Revert this project to the version saved before this build?" : "Revert this project to the version saved before your most recent build?");
    if (!ok) return;
    setReverting(true);
    try {
      let q = supabase.from("project_snapshots").select("id,files,created_at,label").eq("project_id", projectId).neq("label", "Before revert");
      if (label) q = q.eq("label", label);
      const { data: snap, error: snapErr } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (snapErr) throw snapErr;
      if (!snap) { toast.error("No saved version found for that build"); return; }
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes.user) { toast.error("Please sign in again"); return; }
      const current = await readAllProjectFiles<{ path: string; content: string }>(supabase, projectId);
      const { error: saveErr } = await supabase.from("project_snapshots").insert({ project_id: projectId, user_id: userRes.user.id, label: "Before revert", files: current as any });
      if (saveErr) throw saveErr;
      const snapFiles = (snap.files as Array<{ path: string; content: string }>) ?? [];
      const { error: delErr } = await supabase.from("files").delete().eq("project_id", projectId);
      if (delErr) throw delErr;
      if (snapFiles.length > 0) {
        const { error: insErr } = await supabase.from("files").insert(snapFiles.map((f) => ({ project_id: projectId, user_id: userRes.user!.id, path: f.path, content: f.content })));
        if (insErr) throw insErr;
      }
      await supabase.from("chat_messages").insert({ project_id: projectId, user_id: userRes.user.id, role: "assistant", content: `Reverted to the version saved before: "${String(snap.label).slice(0, 80)}". A copy of the previous files is in History as "Before revert".` });
      await refreshFiles();
      setPreviewKey((k) => k + 1);
      toast.success("Reverted. You can undo it from History.");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not revert");
    } finally {
      setReverting(false);
    }
  }

  return (
    <div className="project-workspace h-[100dvh] w-full min-w-0 flex flex-col bg-background overflow-hidden">
      <BuildApprovalHost />
      {/* Header */}
      <header className="project-topbar min-h-12 border-b grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 px-3 py-1.5 shrink-0 bg-background sm:flex sm:gap-3">
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetTrigger asChild>
            <button
              className="p-2 -ml-2 rounded-md text-muted-foreground hover:text-primary hover:bg-accent/40 transition-colors"
              aria-label="Open projects menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 p-0 flex flex-col">
            <SheetHeader className="p-4 hairline-bottom-gold">
              <SheetTitle className="flex items-center gap-2 font-display text-gold">
                 <ForgeMark className="h-6 w-6" /> Code Haven
              </SheetTitle>
            </SheetHeader>
            <div className="p-2">
              <Link
                to="/"
                onClick={() => setSidebarOpen(false)}
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-primary hover:bg-accent/40"
              >
                <ArrowLeft className="h-4 w-4" /> All projects
              </Link>
            </div>
            <div className="px-3 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-muted-foreground/70">
              Projects
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5">
              {allProjects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setSidebarOpen(false);
                    if (p.id !== projectId) navigate({ to: "/p/$projectId", params: { projectId: p.id } });
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm text-left transition-colors ${
                    p.id === projectId
                      ? "bg-accent/40 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/30"
                  }`}
                >
                  {p.id === projectId ? <Check className="h-3.5 w-3.5" /> : <FileIcon className="h-3.5 w-3.5 opacity-60" />}
                  <span className="truncate">{p.name}</span>
                </button>
              ))}
            </div>
          </SheetContent>
        </Sheet>
        <div className="flex min-w-0 items-center justify-start sm:flex-1 sm:justify-center">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 hairline-gold bg-card/60 transition-colors hover:bg-accent/40 sm:max-w-[40vw]">
                <ForgeMark className="h-5 w-5 shrink-0" />
                <span className="text-sm font-semibold truncate text-foreground">{projectName || "Untitled"}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-64 max-h-[60vh] overflow-y-auto">
              <DropdownMenuLabel>Switch project</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {allProjects.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  onSelect={() => {
                    if (p.id !== projectId) navigate({ to: "/p/$projectId", params: { projectId: p.id } });
                  }}
                  className="gap-2"
                >
                  {p.id === projectId ? <Check className="h-3.5 w-3.5 text-primary" /> : <span className="w-3.5" />}
                  <span className="truncate">{p.name}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate({ to: "/" })}>
                <ArrowLeft className="h-3.5 w-3.5" /> All projects
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <input
          ref={zipInputRef}
          type="file"
          accept="*/*"
          className="hidden"
          onClick={(e) => { e.currentTarget.value = ""; }}
          onChange={(e) => void importZip(e.target.files?.[0])}
        />
        <div className="flex shrink-0 items-center justify-end gap-0.5 sm:ml-auto sm:gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="outline" className="project-view-picker h-9 w-9 shrink-0 rounded-full" aria-label="Choose project view" title={`Current view: ${tab}`}>
                {tab === "chat" ? <MessageSquare className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Project views</DropdownMenuLabel>
              {(["chat", "preview", "code", "assets", "history", "brain"] as const).map((view) => (
                <DropdownMenuItem key={view} onSelect={() => setTab(view)}>
                  {view === tab ? <Check className="h-4 w-4" /> : <span className="w-4" />}
                  {view.charAt(0).toUpperCase() + view.slice(1)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            size="icon"
            variant={tab === "preview" ? "secondary" : "outline"}
            onClick={() => setTab("preview")}
            className="project-desktop-preview h-9 w-9 shrink-0 rounded-full"
            title="Open preview"
            aria-label="Open preview"
          >
            <Play className="h-4 w-4 fill-current" />
          </Button>
          <div className="project-desktop-actions hidden items-center gap-1 sm:flex">
          <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            await refreshFiles();
            setPreviewKey((k) => k + 1);
            if (tab !== "preview") setTab("preview");
            toast.success("Rebuilt preview from latest files");
          }}
          className="h-9 gap-1.5 text-muted-foreground hover:text-primary"
          title="Rebuild and revert preview to the latest saved files"
        >
          <RefreshCw className="h-4 w-4" />
          <span className="hidden xs:inline text-xs">Rebuild</span>
          </Button>
          <Button
          size="sm"
          variant="ghost"
          onClick={revertToLastStable}
          disabled={reverting}
          className="h-9 gap-1.5 text-muted-foreground hover:text-primary"
          title="Undo the most recent build and restore the previous version"
        >
          {reverting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
          <span className="hidden xs:inline text-xs">Revert</span>
          </Button>
          {githubLinked && (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setPushOpen(true)}
              className="h-9 gap-1.5 text-muted-foreground hover:text-primary"
              title={
                lastPush?.at
                  ? `Last push: ${lastPush.branch} @ ${lastPush.sha?.slice(0, 7)} · ${new Date(lastPush.at).toLocaleString()}${lastPush.message ? ` · ${lastPush.message}` : ""}`
                  : "Commit and push current files to GitHub"
              }
            >
              <Github className="h-4 w-4" />
              <span className="hidden xs:inline text-xs">Push</span>
            </Button>
            {lastPush?.at && lastPush.sha && (
              <span
                className="hidden md:inline-flex items-center gap-1 rounded-full hairline-gold px-2 py-0.5 text-[10px] text-muted-foreground"
                title={`${lastPush.message || ""}\n${new Date(lastPush.at).toLocaleString()}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span className="text-foreground/80">{lastPush.branch}</span>
                <span className="opacity-60">·</span>
                <span className="font-mono">{lastPush.sha.slice(0, 7)}</span>
                <span className="opacity-60">·</span>
                <span>{formatRelativeTime(lastPush.at)}</span>
              </span>
            )}
          </div>
          )}
          <BackendBadge projectId={projectId} compact />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="project-compact-actions h-8 w-8 sm:hidden" aria-label="Project actions"><ChevronDown className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => { void refreshFiles(); setPreviewKey((k) => k + 1); setTab("preview"); }}><RefreshCw className="h-4 w-4" />Rebuild preview</DropdownMenuItem>
              <DropdownMenuItem disabled={reverting} onSelect={() => void revertToLastStable()}><Undo2 className="h-4 w-4" />Revert last build</DropdownMenuItem>
              {githubLinked && <DropdownMenuItem onSelect={() => setPushOpen(true)}><Github className="h-4 w-4" />Push to GitHub</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => navigate({ to: "/p/$projectId/settings", params: { projectId } })}><Settings className="h-4 w-4" />Project settings</DropdownMenuItem>
              <div className="px-2 py-2"><BackendBadge projectId={projectId} compact /></div>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
          size="sm"
          variant={published ? "outline" : "default"}
          onClick={() => setPublishOpen(true)}
          className={
            published
              ? "h-9 gap-1.5 hairline-gold text-primary hover:bg-primary/10"
              : "h-9 gap-1.5 bg-gold-gradient text-primary-foreground hover:opacity-95 shadow-gold-glow"
          }
          title={published ? "Manage published site" : "Publish this site"}
        >
          <Globe className="h-4 w-4" />
          <span className="hidden xs:inline">{published ? "Published" : "Publish"}</span>
          </Button>
          <Link
          to="/p/$projectId/settings"
          params={{ projectId }}
          className="project-desktop-settings hidden h-9 w-9 sm:inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-primary hover:bg-accent/40"
          title="Project settings, domains and publishing"
          aria-label="Project settings"
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {githubLinked && (
        <GithubPushDialog
          open={pushOpen}
          onOpenChange={setPushOpen}
          projectId={projectId}
          onPushed={(p) =>
            setLastPush({ branch: p.branch, sha: p.sha, at: p.at, message: p.message })
          }
        />
      )}

      {/* Tabs */}
      <nav aria-label="Project views" className="project-view-tabs flex min-w-0 overflow-x-auto border-b shrink-0 bg-background">
        {([
          { k: "chat", label: "Chat", icon: MessageSquare },
          { k: "preview", label: "Preview", icon: Eye },
          { k: "code", label: "Code", icon: Code2 },
          { k: "assets", label: "Assets", icon: ImageIcon },
          { k: "history", label: "History", icon: HistoryIcon },
          { k: "brain", label: "Brain", icon: Brain },
        ] as const).map(({ k, label, icon: Icon }) => (
          <Button variant="ghost" title={label} aria-label={label} aria-pressed={tab === k}
            key={k}
            onClick={() => setTab(k)}
            className={`h-10 min-w-12 shrink-0 flex-1 rounded-none flex items-center justify-center gap-1 px-2 text-xs font-medium transition-colors border-b-2 -mb-px ${
              tab === k
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="h-4 w-4" />
            <span className={tab === k ? "inline" : "hidden sm:inline"}>{label}</span>
          </Button>
        ))}
      </nav>

      {/* Tab content */}
      <div className="flex-1 min-h-0 flex flex-col">
        {tab === "chat" && (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="relative flex-1 min-h-0 flex flex-col">
            {showJumpDown && (
              <button
                type="button"
                aria-label="Jump to latest message"
                onClick={jumpToLatest}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-foreground shadow-lg hover:bg-muted"
              >
                ↓ {isBusy ? "Latest progress" : "Jump to latest"}
              </button>
            )}
            <div
              ref={scrollRef}
              {...scrollHandlers}
              role="log"
              aria-label="Project messages"
              data-work-chat-scroll
              className="project-transcript min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-5 space-y-4"
            >
              {chatReady && messages.length === 0 && (
                <div className="text-center py-12 space-y-3">
                  <ForgeMark className="h-14 w-14 mx-auto" glow />
                  <h2 className="font-display text-2xl">What will we build?</h2>
                  <p className="text-sm text-muted-foreground max-w-xs mx-auto">
                    Describe what you want and I'll build it. You'll see it take shape live in <em className="text-primary not-italic">Preview</em>.
                  </p>
                  <div className="grid gap-2 max-w-xs mx-auto pt-2">
                    {[
                      "An editorial portfolio in gold and noir",
                      "A reservation page for a private restaurant",
                      "A landing page for a luxury watch brand",
                    ].map((s) => (
                      <button
                        key={s}
                        onClick={() => setInput(s)}
                        className="text-left text-sm px-3.5 py-2 rounded-lg hairline-gold hover:bg-accent/30 text-muted-foreground hover:text-primary transition-colors"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, mi) => {
                // Separate text parts with a blank line so multi-step replies
                // render as distinct paragraphs instead of one jam-packed blob.
                const rawText = m.parts
                  .map((p) => (p.type === "text" ? p.text : ""))
                  .filter((t) => t.trim())
                  .join(m.role === "assistant" ? "\n\n" : "")
                  .replace("[[FORGE_CONTINUE]]", "")
                  .trim();
                const text = m.role === "assistant" ? stripLeakedToolJson(rawText) : rawText;
                const toolParts = m.parts.filter((p): p is any => typeof p.type === "string" && p.type.startsWith("tool-"));
                return (
                  <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
                    <div
                      className={
                        m.role === "user"
                          ? "rounded-2xl rounded-br-sm px-4 py-2.5 max-w-[85%] bg-primary text-primary-foreground text-base whitespace-pre-wrap"
                          : "max-w-full text-base flex flex-col gap-2 w-full"
                      }
                    >
                      {toolParts
                        .filter(
                          (t: any) =>
                            t.type === "tool-request_secret" &&
                            (t.output ?? t.result)?.needsInput &&
                            !savedSecretKeys.includes(String((t.output ?? t.result)?.key ?? "").toUpperCase()),
                        )
                        .map((t: any, i: number) => {
                          const out = (t.output ?? t.result) as any;
                          return (
                            <SecretRequestCard
                              key={`secret-${m.id}-${i}`}
                              projectId={projectId}
                              secretKey={out.key}
                              reason={out.reason}
                              whereToGet={out.where_to_get}
                              onSaved={(key) => {
                                setSavedSecretKeys((prev) =>
                                  prev.includes(key.toUpperCase()) ? prev : [...prev, key.toUpperCase()],
                                );
                                if (!isBusy) {
                                  requestKeyRef.current = crypto.randomUUID();
                                  void sendMessage({ text: `${key} is saved now. Continue the task from exactly where you stopped — do not restart finished work.` });
                                }
                              }}
                            />
                          );
                        })}
                      {(() => {
                        const imageParts = m.parts.filter(
                          (p: any) =>
                            (p?.type === "file" || p?.type === "image") &&
                            typeof p?.mediaType === "string" &&
                            p.mediaType.startsWith("image/") &&
                            typeof (p.url ?? p.data) === "string",
                        ) as any[];
                        if (imageParts.length === 0) return null;
                        return (
                          <div className="flex flex-wrap gap-2 mb-2">
                            {imageParts.map((p, i) => (
                              <img
                                key={`img-${m.id}-${i}`}
                                src={p.url ?? p.data}
                                alt={p.filename ?? "attached image"}
                                className="h-24 w-24 rounded-lg object-cover border border-border/60"
                              />
                            ))}
                          </div>
                        );
                      })()}
                      {m.role === "assistant"
                        ? text && (() => {
                            const [body, log] = text.split("\n\n<!-- worklog -->\n");
                            return (
                              <>
                                <div className="prose prose-invert max-w-none break-words text-base">
                                  <ReactMarkdown>{body}</ReactMarkdown>
                                </div>
                                {log && (
                                  <WorkLogCard
                                    projectId={projectId}
                                    runId={messageRunId(text, m.id)}
                                    checks={mi === messages.length - 1 || messages.slice(mi + 1).every((x) => x.role !== "assistant") ? <BrowserCheckView check={browserCheck} onFix={fixFromTest} fixBlockedReason={fixGate.reason} /> : undefined}
                                    log={log}
                                    title={(() => {
                                      const prev = [...messages.slice(0, mi)].reverse().find((x) => x.role === "user");
                                      return prev ? prev.parts.map((p: any) => (p.type === "text" ? p.text : "")).join("").trim().slice(0, 60) : "Build";
                                    })()}
                                  />
                                )}
                              </>
                            );
                          })()
                        : <span>{text}</span>}
                      {m.role === "assistant" && !isStreaming && (() => {
                        const prev = [...messages.slice(0, mi)].reverse().find((x) => x.role === "user");
                        const label = prev ? prev.parts.map((p: any) => (p.type === "text" ? p.text : "")).join("").trim().slice(0, 120) : "";
                        if (!label || !snapshotLabels.has(label)) return null;
                        return (
                          <div className="mt-1 flex justify-end">
                            <button onClick={() => void revertToSnapshot(label)} disabled={reverting} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-sm text-muted-foreground hover:text-primary hover:bg-accent/40" title="Revert to before this build" aria-label="Revert to before this build">
                              <Undo2 className="h-3.5 w-3.5" /> Revert
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
              {(zipCheckActive || zipPaused || (importSession && zipCheckLog.length > 0)) && (
                <div className="rounded-lg border border-border bg-card p-3" aria-label="Import preview repair">
                  <div className="flex items-center gap-2">
                    {zipCheckActive ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" /> : <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />}
                    <span className="min-w-0 flex-1 text-sm font-medium">Import preview repair</span>
                    {zipCheckActive && <Button type="button" size="sm" variant="outline" onClick={handleStop} aria-label="Stop import repairs"><Square className="h-3.5 w-3.5" /> Stop</Button>}
                    {!zipCheckActive && zipPaused && <Button type="button" size="sm" onClick={() => { reportRepair("continued"); startZipCheck(zipCheckLog.length); }} aria-label="Continue import repairs">Continue</Button>}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">{zipCheckMessage}</p>
                  {zipCheckLog.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-border pt-2">
                      {zipCheckLog.map((item) => (
                        <div key={item.round} className="flex items-start gap-2 text-xs">
                          <span className="shrink-0 font-mono text-primary">Round {item.round}</span>
                          <span className="min-w-0 flex-1 break-words text-muted-foreground">{item.detail}</span>
                          <span className="shrink-0 text-muted-foreground">{item.state === "working" ? "Repairing" : item.state === "checking" ? "Checking" : item.state === "stopped" ? "Stopped" : "Done"}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <RecloneFlow projectId={projectId} onPlan={(brief) => deliverMessage(brief, [], "plan")} />
              {importReport && importReport.skipped.length > 0 && (
                <details className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                  <summary className="cursor-pointer text-xs font-medium">{importReport.source} copy report · {importReport.skipped.length} file{importReport.skipped.length === 1 ? "" : "s"} not copied</summary>
                  <div className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">
                    {importReport.skipped.map((item, index) => (
                      <p key={`${item.path}-${index}`} className="break-all text-[11px] text-muted-foreground"><span className="font-medium text-foreground">{item.path}</span> — {item.reason}</p>
                    ))}
                  </div>
                </details>
              )}
              {isBusy && <WorkLogCard projectId={projectId} runId={latestJob && ["running", "queued"].includes(latestJob.status) ? `j-${latestJob.id}` : `k-${requestKeyRef.current ?? "pending"}`} title={latestJob?.prompt ?? "Current task"} running progress={remoteWorking ?? latestJob?.progress ?? "Working…"} stepCount={latestJob?.steps_done} fileCount={latestJob?.files_changed} clock={latestJob ?? undefined} />}
              {isStreaming && (() => {
                const last = messages[messages.length - 1];
                const lastTools = last?.parts.filter((p: any) => typeof p.type === "string" && p.type.startsWith("tool-")) ?? [];
                const activeTool = [...lastTools].reverse().find((t: any) => t.state !== "output-available") as any;
                const latestTool = lastTools[lastTools.length - 1] as any;
                const text = last?.parts.map((p: any) => (p.type === "text" ? p.text : "")).join("") ?? "";
                let stage: "thinking" | "working" = "thinking";
                let label = "Thinking…";
                if (activeTool) {
                  stage = "working";
                  const name = String(activeTool.type).replace("tool-", "");
                  label = toolLabel(name, activeTool.input, activeTool.state).label;
                } else if (text.length > 0) {
                  stage = "working";
                  label = "Writing response…";
                } else if (latestTool) {
                  stage = "working";
                  const name = String(latestTool.type).replace("tool-", "");
                  label = toolLabel(name, latestTool.input, latestTool.state).label;
                }
                return (
                  <div className="flex items-center gap-2 rounded-xl hairline-gold bg-card/60 px-3 py-2 text-sm">
                    {stage === "working" ? (
                      <HammerIcon className="h-4 w-4 text-primary animate-pulse shrink-0" />
                    ) : (
                      <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
                    )}
                    <span className="font-medium text-foreground">
                      {stage === "working" ? "Working" : "Thinking"}
                    </span>
                    <span className="text-muted-foreground truncate">· {label}</span>
                  </div>
                );
              })()}
              {backendSetupQ.data?.state === "pending" ? (
                <BackendSetupCard projectId={projectId} hasSaved={backendSetupQ.data.hasSaved} onDone={() => void backendSetupQ.refetch()} />
              ) : null}
              {pendingSecret ? (
                <SecretRequestCard
                  key={pendingSecret.value ?? pendingSecret.key}
                  projectId={projectId}
                  secretKey={pendingSecret.key}
                  reason={pendingSecret.reason}
                  initialValue={pendingSecret.value}
                  autoSave={!!pendingSecret.value && pastedKeyIsCertain(pendingSecret.value)}
                  onSaved={(key) => {
                    setSavedSecretKeys((prev) =>
                      prev.includes(key.toUpperCase()) ? prev : [...prev, key.toUpperCase()],
                    );
                    setTimeout(() => setPendingSecret(null), 6000);
                    void refreshSavedSecrets();
                    setInput(`Use my saved ${key} to finish the integration and test one real request`);
                    setTimeout(() => inputRef.current?.focus(), 50);
                  }}
                />

              ) : null}
              {(() => {
                if (!keyIntake.loaded || isStreaming || files.length === 0) return null;
                const detected = scanEnvKeys(files).map((d) => d.key);
                const q = keyQuestion(detected, savedSecretKeys, keyIntake.answer, keyIntake.keys);
                const record = async (answer: "provided" | "skipped") => {
                  setKeyIntake((k) => ({ ...k, answer, keys: detected, form: false }));
                  // For an import, either answer explicitly authorizes the rebuild.
                  // Empty boxes use placeholders and never hold the preview hostage.
                  if (importSession || zipcheckParam) startZipCheck();
                  await supabase.from("projects").update({ key_intake: answer, key_intake_keys: detected } as any).eq("id", projectId);
                };
                if (!q) return null;
                if (keyIntake.form) return (
                  <div className="rounded-lg border border-border bg-card/60 p-3 space-y-2">
                    <p className="text-xs font-medium">Paste the keys you have. Leave any empty to skip it.</p>
                    {q.missing.map((key) => (
                      <SecretRequestCard key={key} projectId={projectId} secretKey={key} initialValue=""
                        onSaved={(k) => { setSavedSecretKeys((prev) => prev.includes(k.toUpperCase()) ? prev : [...prev, k.toUpperCase()]); void refreshSavedSecrets(); }} />
                    ))}
                    <Button type="button" size="sm" className="w-full" onClick={() => { void record("provided"); toast.success("Keys saved. Any you left empty are skipped."); }}>Done</Button>
                  </div>
                );
                return (
                  <div className="rounded-lg border border-border bg-card/60 p-3 space-y-2">
                    <p className="text-xs">{q.text}</p>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" className="flex-1" onClick={() => setKeyIntake((k) => ({ ...k, form: true }))}>Yes</Button>
                      <Button type="button" size="sm" variant="outline" className="flex-1" onClick={() => { void record("skipped"); toast("Keys skipped. You can add them later in Setup."); }}>No</Button>
                    </div>
                  </div>
                );
              })()}
              {autoBuild.status === "error" && isSSRBuildError(autoBuild.error) && !importSession && !rebuildDismissed && !isBusy ? (() => {
                const fw = ssrFrameworkFromPackage(files.find((f) => f.path.replace(/^\//, "") === "package.json")?.content, detectSSRFramework) ?? "This framework";
                return (
                  <div className="rounded-lg border border-border bg-card/60 p-3 space-y-2">
                    <p className="text-xs">{fw} can't run in the preview. Rebuild as a preview-ready site? Cloudflare plans it first, then you approve the build.</p>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" className="flex-1" onClick={async () => {
                        setRebuildDismissed(true);
                        setMode("plan"); modeRef.current = "plan";
                        try { await deliverMessage(rebuildPlanPrompt(fw), [], "plan"); }
                        catch (e) { toast.error(e instanceof Error ? e.message : "Could not start planning"); }
                      }}>Yes</Button>
                      <Button type="button" size="sm" variant="outline" className="flex-1" onClick={() => setRebuildDismissed(true)}>No</Button>
                    </div>
                  </div>
                );
              })() : null}
              {previewError && !isBusy ? (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 space-y-2">
                  <p className="text-xs font-medium text-destructive">
                    Something is broken in the preview
                    {previewErrorCount > 1 ? ` · repeated ${previewErrorCount > 99 ? "99+" : previewErrorCount}×` : ""}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono line-clamp-3 break-all">{previewError}</p>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1 bg-gold-gradient text-primary-foreground"
                      disabled={fixSending}
                      onClick={async () => {
                        if (fixSending) return;
                        setFixSending(true);
                        const err = buildErrorReport(previewError);
                        setPreviewError(null);
                        await takeFixSnapshot();
                        setMode("build");
                        modeRef.current = "build";
                        requestKeyRef.current = crypto.randomUUID();
                        await sendMessage({ text: `Fix this error in the preview. Use the exact message, line number, code excerpt and stack below instead of guessing, then fix the root cause. Change only what is needed — do not rewrite or remove unrelated code:\n\n${err}` });
                      }}
                    >
                      {fixSending ? "Fixing…" : "🛠️ Fix this error"}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setPreviewError(null)}>
                      Dismiss
                    </Button>
                  </div>
                </div>
              ) : null}
              {fixBackup && !isBusy ? (
                <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${previewError ? "border-destructive/50 bg-destructive/10" : "border-border bg-card/60"}`}>
                  <span className="flex-1 text-muted-foreground">
                    {previewError ? "The fix didn't work. Your files from before the fix are saved." : "A copy of your files from before the fix is saved."}
                  </span>
                  <Button type="button" size="sm" variant={previewError ? "default" : "outline"} onClick={undoFix}>
                    <Undo2 className="h-3.5 w-3.5 mr-1" /> Undo this fix
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setFixBackup(null)}>Keep</Button>
                </div>
              ) : null}
              {(() => {
                if (!latestJob || isBusy || dismissedJobId === latestJob.id) return null;
                const active = latestJob.status === "queued" || latestJob.status === "running";
                const interrupted = active && !isActiveChatJob(latestJob);
                if (active && !interrupted) return null;
                const kind = interrupted ? "interrupted" : (latestJob.outcome ?? (latestJob.status === "completed" ? "finished" : null));
                if (kind === "paused") {
                  const at = latestJob.paused_at_key ?? 1;
                  const resume = async (from: number) => {
                    setDismissedJobId(latestJob.id);
                    setMode("build");
                    modeRef.current = "build";
                    poolFromRef.current = from;
                    requestKeyRef.current = crypto.randomUUID();
                    await sendMessage({ text: "Continue exactly where you stopped. Read the handoff note, do not repeat finished work, and finish the remaining steps." });
                  };
                  return (
                    <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] uppercase text-muted-foreground">Last build · paused</span>
                          <span className="block text-xs text-muted-foreground">{latestJob.error}</span>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button type="button" size="sm" variant="outline" onClick={() => resume(at)}>Retry key #{at}</Button>
                          <Button type="button" size="sm" onClick={() => resume(at + 1)}>Approve key #{at + 1}</Button>
                        </div>
                      </div>
                      <PoolLedger rows={latestJob.pool_ledger ?? []} />
                    </div>
                  );
                }
                if (!kind || kind === "stopped" || kind === "failed") return null;
                const restarts = latestJob.auto_resumes ?? 0;
                const counts = `${latestJob.steps_done} step${latestJob.steps_done === 1 ? "" : "s"}, ${latestJob.files_changed} file${latestJob.files_changed === 1 ? "" : "s"} changed${restarts ? ` · restarted ${restarts} time${restarts === 1 ? "" : "s"} by the server` : ""}`;
                const title =
                  kind === "finished" ? "Finished" : kind === "stopped_early" ? "Stopped early" : kind === "out_of_keys" ? "Out of AI keys" : "Interrupted";
                const detail =
                  kind === "finished"
                    ? counts
                    : kind === "stopped_early"
                      ? `${counts} · ran ${latestJob.rounds} round(s) and hit the step limit`
                      : kind === "out_of_keys"
                        ? `${counts} · every saved key was used up before the work finished`
                        : "The server stopped in the middle of this job";
                const canContinue = kind !== "finished";
                return (
                  <div className={cn("rounded-lg border px-3 py-2.5 text-sm", kind === "finished" ? "border-primary/30 bg-primary/5" : "border-destructive/40 bg-destructive/5")}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="block text-[10px] uppercase text-muted-foreground">Last build</span>
                        <span className="font-semibold">{title}</span>
                        <span className="block text-xs text-muted-foreground">{detail}</span>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        {canContinue ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={async () => {
                              setDismissedJobId(latestJob.id);
                              setLastProgress(null);
                              setMode("build");
                              modeRef.current = "build";
                              requestKeyRef.current = crypto.randomUUID();
                              await sendMessage({ text: "Continue exactly where you stopped. Do not repeat finished work, and finish the remaining steps." });
                            }}
                          >
                            Continue
                          </Button>
                        ) : null}
                        <Button type="button" size="sm" variant="ghost" onClick={() => setDismissedJobId(latestJob.id)}>
                          Hide
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })()}
              {lastProgress && lastProgress.status !== "finished" && !isBusy && !latestJob?.outcome && messages.length > 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    setLastProgress(null);
                    setMode("build");
                    modeRef.current = "build";
                    requestKeyRef.current = crypto.randomUUID();
                    await sendMessage({
                      text:
                        lastProgress.status === "failed"
                          ? `The last job failed${lastProgress.error ? ` with: ${lastProgress.error}` : ""}. Fix it and finish the work from where it stopped.`
                          : "Continue where you left off and finish the unfinished work.",
                    });
                  }}
                  className="w-full rounded-lg border border-primary/40 bg-primary/5 px-3 py-2.5 text-left text-sm text-primary hover:bg-primary/10"
                >
                  <span className="block text-[10px] uppercase text-muted-foreground mb-1">
                    {lastProgress.status === "failed" ? "Last job stopped with an error" : "Unfinished work"}
                  </span>
                  Continue where you left off{lastProgress.lastRequest ? ` — "${lastProgress.lastRequest.slice(0, 80)}"` : ""}
                </button>
              ) : null}
              {collab.data?.questions.map((q: AgentQ) => (
                q.kind === "publish"
                  ? <PublishRequestCard key={q.id} projectId={projectId} q={q}
                      address={typeof window === "undefined" || !normalizeSlug(slugDraft) ? "" : `${window.location.origin}/s/${normalizeSlug(slugDraft)}`}
                      onPublish={() => void handlePublish()} />
                  : q.kind === "secret"
                  ? <SecretCard key={q.id} projectId={projectId} q={q} onSaved={(k, m) => {
                      setSavedSecretKeys((prev) => (prev.includes(k.toUpperCase()) ? prev : [...prev, k.toUpperCase()]));
                      void sendAnswer(m);
                    }} />
                  : <QuestionCard key={q.id} projectId={projectId} q={q} onAnswer={(m) => void sendAnswer(m)} />
              ))}
              {isBusy && collab.data?.inbox.length ? <InboxTray projectId={projectId} items={collab.data.inbox} /> : null}
              {!isBusy && collab.data?.suggestions.length ? (
                <NextStepChips items={collab.data.suggestions} onPick={(p) => { setInput(p); inputRef.current?.focus(); }} />
              ) : null}
              {(() => {
                const last = [...messages].reverse().find((message) => message.role === "assistant");
                const lastText = last?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
                if (isStreaming || !/approve this plan/i.test(lastText)) return null;
                return (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      className="flex-1 bg-gold-gradient text-primary-foreground"
                      onClick={async () => {
                        setMode("build");
                        modeRef.current = "build";
                        autoContinueRef.current = 0;
                        requestKeyRef.current = crypto.randomUUID();
                        await sendMessage({
                          text: "I approve the plan above. Build it now, exactly as planned.",
                        });
                      }}
                    >
                      <HammerIcon className="h-4 w-4" /> Approve &amp; build with {buildEngineLabel(buildProvider)}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setInput("Change the plan: ");
                        inputRef.current?.focus();
                      }}
                    >
                      Change the plan
                    </Button>
                  </div>
                );
              })()}
            </div>
            </div>
            <form onSubmit={handleSend} className="project-composer relative max-h-[40dvh] shrink-0 overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-background space-y-2">
              {switchCountdown !== null ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs">
                  <span>
                    The model stopped mid-work. Switching to the next approved key… <strong className="tabular-nums">{switchCountdown}</strong>/5
                  </span>
                  <button type="button" className="font-medium underline" onClick={() => setSwitchCountdown(null)}>
                    Cancel
                  </button>
                </div>
              ) : null}
              {!isOnline && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  Offline — Code Haven keeps working on the server. You'll see where it is when you reconnect.
                </div>
              )}
              {(queue.length > 0 || queuePaused) && (
                <div className="rounded-md hairline-gold bg-card/60 px-3 py-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      {queuePaused
                        ? `Paused${queue.length ? ` · ${queue.length} waiting` : ""}`
                        : queue.length
                          ? `${queue.length} message${queue.length > 1 ? "s" : ""} lined up — sent when Forge is free`
                          : "Type now; anything you send lines up behind this build"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQueuePaused((p) => !p)}
                      className="inline-flex items-center gap-1.5 rounded-full hairline-gold px-2.5 py-1 text-[11px] text-muted-foreground hover:text-primary transition-colors shrink-0"
                    >
                      {queuePaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      {queuePaused ? "Resume" : "Pause"}
                    </button>
                  </div>
                  {queue.map((item, index) => (
                    <div key={item.id} className="flex items-start gap-2 rounded-md bg-background/50 px-2 py-1.5">
                      <span className="text-[10px] text-muted-foreground mt-0.5">{index + 1}</span>
                      <span className="flex-1 text-xs text-foreground/90 line-clamp-2">
                        {item.text || `${item.attachments.length} attachment(s)`}
                      </span>
                      <button
                        type="button"
                        title="Edit this message"
                        onClick={() => {
                          setQueue((cur) => cur.filter((q) => q.id !== item.id));
                          setInput(item.text);
                          setAttachments(item.attachments);
                          inputRef.current?.focus();
                        }}
                        className="text-[11px] text-muted-foreground hover:text-primary"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        title="Remove from the queue"
                        onClick={() => setQueue((cur) => cur.filter((q) => q.id !== item.id))}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {attachments.length > 4 && <p className="text-xs text-muted-foreground" role="status">{attachments.length} of {MAX_ATTACHED_IMAGES} attached</p>}
              {attachments.length > 0 && (
                <div className="flex gap-2 overflow-x-auto">
                  {attachments.map((a, i) => (
                    <div key={i} className="relative shrink-0">
                      {a.mediaType.startsWith("video/") ? (
                        <video src={a.url} className="h-16 w-16 object-cover rounded-lg border border-border" muted playsInline />
                      ) : (
                        <img src={a.url} alt={a.name} className="h-16 w-16 object-cover rounded-lg border border-border" />
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${a.name}`}
                        onClick={() => setAttachments((cur) => cur.filter((_, j) => j !== i))}
                        className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-background border border-border flex items-center justify-center"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {showSkillMenu && (
                <SkillMenu filter={slashMatch?.[1] ?? ""} onPick={pickSkill} />
              )}
              <div className="flex min-w-0 flex-col gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  className="hidden"
                  onChange={(e) => { onPickFiles(e.target.files); e.target.value = ""; }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*,video/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => { onPickFiles(e.target.files); e.target.value = ""; }}
                />
                {draftNote && draftQ.data ? (
                  <div className="mb-1 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-2 py-1 text-xs">
                    <UserRound className="h-3.5 w-3.5 shrink-0" />
                    {draftNote === "offer" ? (
                      <button type="button" className="min-w-0 flex-1 truncate text-left underline" onClick={() => { const d = draftQ.data!; setInput(d.content); if (d.attachments.length) setAttachments(d.attachments as any); setDraftDismissed(d.updatedAt); setDraftNote("filled"); }}>Use draft from other device</button>
                    ) : (
                      <span className="min-w-0 flex-1 truncate">Draft from your other device</span>
                    )}
                    <button type="button" aria-label="Throw away draft" className="shrink-0" onClick={dropDraft}><XIcon className="h-3.5 w-3.5" /></button>
                  </div>
                ) : null}
                <div className="w-full min-w-0 rounded-xl border border-input bg-transparent shadow-sm focus-within:ring-1 focus-within:ring-ring">
                  <Textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => {
                      const next = e.target.value;
                      // Opening the secure box the moment a key appears means zero
                      // extra clicks — and the key never reaches the model.
                      const pasted = detectPastedApiKey(next);
                      if (pasted) {
                        setPendingSecret(pasted);
                        setInput(stripApiKey(next, pasted.value!));
                        setTab("chat");
                        return;
                      }
                      setInput(next);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") { setSkillMenuOpen(false); setDismissedSlash(input); }
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend(e as any);
                      }
                    }}
                    placeholder={isBusy || queuePaused ? "Add the next instruction to the queue…" : "Ask Code Haven to build…"}
                    disabled={!token}
                    rows={2}
                    className="resize-none w-full h-[52px] min-h-[52px] max-h-[20dvh] border-0 bg-transparent shadow-none px-3 py-2.5 text-base leading-relaxed focus-visible:ring-0"
                  />
                  <div className="flex items-center gap-1 px-2 pb-2">
                    <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" onClick={() => fileInputRef.current?.click()} title="Attach image or video" aria-label="Attach image or video">
                        <Paperclip className="h-4 w-4" />
                      </Button>
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" onClick={() => cameraInputRef.current?.click()} title="Take photo or video" aria-label="Take photo or video">
                        <Camera className="h-4 w-4" />
                      </Button>
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0 font-mono text-base" onClick={() => { if (showSkillMenu) { setSkillMenuOpen(false); setDismissedSlash(input); } else { setSkillMenuOpen(true); setDismissedSlash(null); } }} title="Commands" aria-label="Commands" aria-expanded={showSkillMenu}>
                        /
                      </Button>
                      <ScrolltideTemplates projectId={projectId} disabled={isBusy || !token} initialQuery={scrolltideQuery} openRequested={scrolltideOpen} onBuild={async (draftId, title) => {
                        scrolltideDraftRef.current = draftId;
                        try { await deliverMessage(`Build the approved Scrolltide template: ${title}`, [], "build"); }
                        finally { scrolltideDraftRef.current = null; }
                      }} />
                      <div className="flex shrink-0 items-center gap-0.5 border-l border-border pl-1" role="group" aria-label="Build mode">
                        {([
                          { key: "plan", label: "Plan", icon: Lightbulb },
                          { key: "build", label: "Build", icon: HammerIcon },
                          { key: "image", label: "Image build", icon: ImageIcon },
                        ] as const).map((option) => (
                          <Button
                            key={option.key}
                            type="button"
                            size="icon"
                            variant={mode === option.key ? "secondary" : "ghost"}
                            className="h-9 w-9 shrink-0"
                            aria-label={option.label}
                            aria-pressed={mode === option.key}
                            title={option.label}
                            onClick={() => { setMode(option.key); modeRef.current = option.key; requestModeRef.current = null; }}
                          >
                            <option.icon className="h-4 w-4" />
                          </Button>
                        ))}
                      </div>
                    </div>
                    <Popover><PopoverTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground" aria-label="Model and usage settings" title="Model, usage and build provider settings"><Settings className="h-4 w-4" /></Button></PopoverTrigger>
                <PopoverContent align="start" side="top" className="w-80 max-h-[70dvh] overflow-y-auto max-w-[calc(100vw-1.5rem)] bg-popover text-popover-foreground">
                <div className="flex flex-wrap items-center gap-3">
                {isBusy && workClock.ms != null ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 px-2.5 py-0.5 text-[11px] text-primary tabular-nums" title="Time this job has been running">
                    <Timer className="h-3 w-3" />
                    {durationLabel(workClock.ms ?? 0)}
                  </span>
                ) : null}
                {liveNeurons ? (
                  <NeuronLog><span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                    ⚡ start {(liveNeurons.start / 1000).toFixed(1)}k · used {(liveNeurons.used / 1000).toFixed(1)}k · left {(Math.max(0, liveNeurons.cap - liveNeurons.start - liveNeurons.used) / 1000).toFixed(1)}k of {liveNeurons.cap / 1000}k
                  </span></NeuronLog>
                ) : null}
                <NeuronsBar />
                <ChatModelControls />
                {activeModel ? (
                  <span
                    className={`inline-flex max-w-full items-center gap-1.5 break-all rounded-md border px-2.5 py-1 text-xs ${isBusy ? "border-primary/50 text-primary" : "text-muted-foreground"}`}
                    title={isBusy ? "Model writing this reply" : "Model that wrote the last reply"}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isBusy ? "bg-primary animate-pulse" : "bg-muted-foreground"}`} />
                    {activeModel}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={toggleAutoSwitch}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] ${autoSwitch ? "border-primary/50 text-primary" : "text-muted-foreground"}`}
                  title="When on, Forge switches to another model if one stops mid-work"
                >
                  Auto-switch: {autoSwitch ? "On" : "Off"}
                </button>
                </div><div className="mt-3 border-t border-border pt-3 space-y-3">              <EditorBuildControls mode={mode} engine={buildProvider}
                onModeChange={(next) => { setMode(next); modeRef.current = next; requestModeRef.current = null; }}
                onEngineChange={(engine) => {
                  setBuildProvider(engine);
                  buildProviderRef.current = engine;
                  window.localStorage.setItem("forge.build.provider", engine);
                  window.localStorage.setItem("forge.build.openai", engine === "openai" ? "on" : "off");
                  window.localStorage.setItem("forge.build.claude", engine === "claude" ? "on" : "off");
                }} />
              {!isStreaming && !remoteWorking && (
                <details className="text-xs text-muted-foreground"><summary className="cursor-pointer py-1">Suggestions</summary><div className="flex gap-2 overflow-x-auto py-2">
                  {[
                    { icon: Wand2, label: "Refine the design" },
                    { icon: Palette, label: "Change color scheme" },
                    { icon: Zap, label: "Add a new section" },
                    { icon: Sparkles, label: "Make it responsive" },
                  ].map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => { setInput(s.label); inputRef.current?.focus(); }}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-full hairline-gold bg-card/50 px-3 py-1.5 text-xs text-muted-foreground hover:text-primary hover:bg-accent/40 transition-colors"
                    >
                      <s.icon className="h-3 w-3" />
                      {s.label}
                    </button>
                  ))}
                </div></details>
              )}
</div></PopoverContent></Popover>
                    {isBusy && workClock.ms != null && <span className="min-w-0 truncate text-xs tabular-nums text-muted-foreground">{durationLabel(workClock.ms ?? 0)}</span>}
                    {input.trim() ? (
                      <Button type="button" size="icon" variant="ghost" className="h-10 w-10 shrink-0" onClick={handOver} disabled={handingOver} title="Send to my other device" aria-label="Send to my other device">
                        <UserRound className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {isBusy ? (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        className="h-10 w-10 shrink-0 rounded-xl border-destructive/50 text-destructive"
                        title="Stop"
                        aria-label="Stop"
                        onClick={handleStop}
                      >
                        <Square className="h-4 w-4 fill-current" />
                      </Button>
                    ) : null}
                    <Button
                      type="submit"
                      size="icon"
                      className="h-10 w-10 shrink-0 bg-gold-gradient text-primary-foreground hover:opacity-95 shadow-gold-glow rounded-xl"
                      disabled={(!input.trim() && attachments.length === 0) || !token || !isOnline}
                      title={isBusy || queuePaused ? "Add to the queue" : "Send"}
                    >
                      {isBusy || queuePaused ? <ListPlus className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>

              </div>
            </form>
          </div>
        )}

        {tab === "preview" && (
          <SetupMatrix projectId={projectId} files={files} />
        )}
        {checkOpen && (
          <div className="fixed inset-0 z-50 flex flex-col bg-background">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-3">
              <span className="text-base font-medium">Browser test</span>
              <button onClick={() => void runTest("preview")} disabled={browserCheck?.status === "running"} className="rounded-full border border-border px-3 py-1.5 text-sm disabled:opacity-60">Test preview</button>
              {published && slug && <button onClick={() => void runTest("published")} disabled={browserCheck?.status === "running"} className="rounded-full border border-border px-3 py-1.5 text-sm disabled:opacity-60">Test published site</button>}
              <button onClick={() => setCheckOpen(false)} className="ml-auto rounded-full border border-border px-3 py-1.5 text-sm">Close</button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <BrowserCheckView check={browserCheck} onFix={fixFromTest} fixBlockedReason={fixGate.reason} />
            </div>
          </div>
        )}
        {tab === "preview" && (
          <div className="flex shrink-0 justify-end border-b px-3 py-1"><Button variant="ghost" size="sm" className="h-8 text-xs" disabled={startingVisualCheck || isBusy} title="Uses browser and selected image-reader credit" onClick={async () => {
            setStartingVisualCheck(true);
            try { await startVisualCheckFn({ data: { projectId, html: previewDoc } }); toast.success("Screenshot inspection started. Results will be saved in your work log."); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not start visual check"); } finally { setStartingVisualCheck(false); }
          }}><Eye className="h-3.5 w-3.5" />Inspect screenshots</Button></div>
        )}
        {tab === "preview" && (
          <PreviewFrame
            srcDoc={previewDoc}
            previewKey={previewKey}
            onRefresh={async () => {
              await refreshFiles();
              setPreviewKey((k) => k + 1);
            }}
            onTest={() => void runTest("preview")}
            testing={browserCheck?.status === "running"}
            openInNewTab={
              published && slug
                ? () => window.open(`/s/${slug}`, "_blank")
                : undefined
            }
          />
        )}

        {tab === "assets" && <AssetsPanel projectId={projectId} />}
        {tab === "brain" && <BrainPanel projectId={projectId} />}
        {tab === "history" && (
          <HistoryPanel
            projectId={projectId}
            onRestored={async () => {
              await refreshFiles();
              setPreviewKey((k) => k + 1);
              setTab("preview");
            }}
          />
        )}

        {tab === "code" && (
          <div
            className="flex-1 min-h-0 flex flex-col"
            onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
            onDrop={(e) => {
              const f = Array.from(e.dataTransfer.files).find((x) => /\.zip$/i.test(x.name) || /zip/i.test(x.type)) ?? e.dataTransfer.files[0];
              if (f) { e.preventDefault(); void importZip(f); }
            }}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 border-b border-border bg-card/40 shrink-0">
              <div className="flex min-w-0 items-center overflow-x-auto">
                {loadingFiles ? (
                  <span className="truncate px-3 py-2 text-xs text-muted-foreground">Loading…</span>
                ) : files.length === 0 ? (
                  <span className="truncate px-3 py-2 text-xs text-muted-foreground">No files yet — ask Code Haven to create one</span>
                ) : (
                  files.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setActivePath(f.path)}
                    className={`group flex items-center gap-1.5 px-3 py-2 text-xs whitespace-nowrap border-b-2 ${
                      activePath === f.path
                        ? "border-primary text-foreground"
                        : "border-transparent text-muted-foreground"
                    }`}
                  >
                    <FileIcon className="h-3 w-3" />
                    {f.path}
                    <Trash2
                      onClick={(e) => { e.stopPropagation(); deleteFile(f.path); }}
                      className="h-3 w-3 ml-1 opacity-40 hover:opacity-100 hover:text-destructive"
                    />
                  </button>
                  ))
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 pr-1">
                <Button variant="ghost" size="icon" onClick={createFile} className="h-8 w-8 text-primary" title="Create file" aria-label="Create file">
                  <FilePlus className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => zipInputRef.current?.click()}
                  disabled={zipImporting}
                  className="h-8 shrink-0 gap-1.5 px-2 text-primary"
                  title="Import a .zip (or drop one here)"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {zipImporting ? "Importing…" : "Import .zip"}
                </Button>
                <Button variant="ghost" size="icon" onClick={exportZip} disabled={files.length === 0} className="h-8 w-8 text-primary" title="Download all code as .zip" aria-label="Download all code as .zip">
                  <Download className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" onClick={clearAllCode} disabled={files.length === 0} className="h-8 w-8 text-destructive" title="Delete all code" aria-label="Delete all code">
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            {activeFile ? (
              lightEditor || activeFile.content.length > 150_000 ? (
                <LightCodeEditor
                  path={activeFile.path}
                  value={activeFile.content}
                  onSave={async (text) => {
                    setFiles((fs) => fs.map((f) => (f.id === activeFile.id ? { ...f, content: text } : f)));
                    await supabase.from("files").update({ content: text }).eq("id", activeFile.id);
                  }}
                />
              ) : (
              <Editor
                height="100%"
                theme="vs-dark"
                path={activeFile.path}
                language={languageOf(activeFile.path)}
                value={activeFile.content}
                onChange={(v) => saveActive(v ?? "")}
                options={{
                  fontSize: 13,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  wordWrap: "on",
                }}
              />
              )
            ) : files.length === 0 ? (
              <div className="flex h-full items-center justify-center p-5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => zipInputRef.current?.click()}
                  disabled={zipImporting}
                  className="min-h-40 w-full max-w-md flex-col gap-3 whitespace-normal border-dashed border-primary/50 bg-card/30 px-6 text-center hover:border-primary hover:bg-accent/20"
                >
                  {zipImporting ? <Loader2 className="h-8 w-8 animate-spin text-primary" /> : <Upload className="h-8 w-8 text-primary" />}
                  <span className="font-medium text-foreground">{zipImporting ? "Unpacking your project…" : "Upload or drop .zip"}</span>
                  <span className="text-xs text-muted-foreground">Choose a project export such as trust-wallet-clone.zip</span>
                </Button>
              </div>
            ) : (
              <div className="h-full grid place-items-center text-sm text-muted-foreground p-6 text-center">
                Select a file above to view or edit its code
              </div>
            )}
          </div>
        )}
      </div>

      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Globe className="h-5 w-5 text-primary" />
              <span className="font-display text-2xl">
                {published ? "Your site is live" : "Publish your site"}
              </span>
            </DialogTitle>
            <DialogDescription>
              {published
                ? "Anyone with the link can view your site. You can update it or connect a Namecheap domain below."
                : "Pick a URL name, publish your Forge site, then connect a Namecheap domain below."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="slug">URL name</Label>
              <div className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 focus-within:ring-2 focus-within:ring-ring">
                <span className="text-xs text-muted-foreground select-none">/s/</span>
                <Input
                  id="slug"
                  value={slugDraft}
                  onChange={(e) => setSlugDraft(normalizeSlug(e.target.value))}
                  placeholder="my-cool-site"
                  className="border-0 bg-transparent px-0 focus-visible:ring-0 h-10"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Letters, numbers and dashes — 3 to 40 characters.
              </p>
            </div>

            {published && publicUrl && (
              <div className="space-y-1.5">
                <Label>Public link</Label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 truncate rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                    {publicUrl}
                  </div>
                  <Button type="button" size="icon" variant="outline" onClick={copyPublicUrl} className="h-9 w-9 shrink-0" title="Copy link">
                    <Copy className="h-4 w-4" />
                  </Button>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border hover:bg-accent shrink-0"
                    title="Open in new tab"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              </div>
            )}

            <div className="space-y-1.5 border-t border-border pt-4">
              <Label>Cloudflare Pages link</Label>
              {cfPagesUrl && (
                <a href={cfPagesUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-xs text-primary hover:underline">
                  {cfPagesUrl} <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              )}
              <Button type="button" size="sm" variant="outline" disabled={cfDeploying} onClick={handleCfDeploy}>
                {cfDeploying ? <Loader2 className="h-4 w-4 animate-spin" /> : cfPagesUrl ? "Redeploy to Cloudflare" : "Deploy to Cloudflare Pages"}
              </Button>
              <p className="text-xs text-muted-foreground">Puts your site on its own free .pages.dev address. First time can take a minute to appear.</p>
            </div>

            <div className="border-t border-border pt-4">
              <DomainsPanel projectId={projectId} />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            {published && (
              <Button
                type="button"
                variant="outline"
                onClick={handleUnpublish}
                disabled={publishing}
              >
                Unpublish
              </Button>
            )}
            <Button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="bg-gold-gradient text-primary-foreground hover:opacity-95 shadow-gold-glow"
            >
              {publishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : published ? (
                "Update"
              ) : (
                "Publish"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BuildDialog
        open={buildDialogOpen}
        onOpenChange={(v) => {
          setBuildDialogOpen(v);
          if (!v) setPendingPublishSlug(null);
        }}
        files={files.map((f) => ({ path: f.path, content: f.content }))}
        onDone={(built) => finalizePublish(built)}
        title="Build & publish"
        actionLabel="Publish"
      />
    </div>
  );
}