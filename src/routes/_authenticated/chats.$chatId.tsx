import { useChatScroll } from "@/hooks/use-chat-scroll";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { ArrowLeft, ArrowUp, Check, ChevronRight, FileText, FolderKanban, KeyRound, Loader2, MessageSquare, Download, Paperclip, Plus, Search, Square, X, ImagePlus, BookOpen, Eye, Rocket, Clock, ListPlus, Pencil, Trash2, Layers, PanelRightClose } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { NeuronLog } from "@/components/NeuronLog";
import { ChatModelsPanel } from "@/components/ChatModelsPanel";
import { WorkLogCard } from "@/components/WorkLogCard";
import { Typing } from "@/components/WorkActivity";
import { AttachedProjectPreview } from "@/components/AttachedProjectPreview";
import { attachedPreviewProject } from "@/lib/project-preview";
import { runClock, type RunClock } from "@/lib/run-clock";
import { replyTimeMs } from "@/lib/chat-timing";
import { notifyChatCompletion, openChatNotification } from "@/lib/notification-links";
import { editQueued, loadQueue, mustQueue, nextToSend, removeQueued, saveQueue, type QueuedMessage } from "@/lib/chat-queue";
import { durationLabel } from "@/lib/work-log";
import { NeuronsBar } from "@/components/CloudflarePoolPanel";
import { getWorkspaceAI } from "@/lib/workspace.functions";
import { applyPlatformBackend } from "@/lib/admin-supabase.functions";
import { isEnvFile, redactEnv } from "@/lib/assistant-policy";
import { canSendChat, chatMessageText, isChatImage, type ChatImage } from "@/lib/assistant-images";
import { checkEdit, decideEdit, getChat, listChatProjects, listChats, listProjectFiles, readLiveReply, retryImageWithOpenRouter, sendChatMessage, setupChat, stopEdit } from "@/lib/assistant.functions";

export const Route = createFileRoute("/_authenticated/chats/$chatId")({
  head: () => ({ meta: [{ title: "Chat — Code Haven" }, { name: "description", content: "Chat with your Code Haven helper." }, { property: "og:title", content: "Chat — Code Haven" }, { property: "og:description", content: "Chat with your Code Haven helper." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ChatPage,
});

type Data = Awaited<ReturnType<typeof getChat>>;
type Attach = { name: string; text: string };

function ChatPage() {
  const { chatId } = Route.useParams();
  const navigate = useNavigate();
  const load = useServerFn(getChat);
  const send = useServerFn(sendChatMessage);
  const setup = useServerFn(setupChat);
  const decide = useServerFn(decideEdit);
  const check = useServerFn(checkEdit);
  const stopFn = useServerFn(stopEdit);
  const applyBackend = useServerFn(applyPlatformBackend);
  const retryImageFn = useServerFn(retryImageWithOpenRouter);
  // Only this tap ever sends a chat image to OpenRouter.
  async function retryWithOpenRouter(messageId: string) {
    if (busy || sendingRef.current) return;
    sendingRef.current = true; setBusy(true);
    try { await retryImageFn({ data: { chatId, messageId } }); }
    catch (e: any) { toast.error(e?.message ?? "Retry failed"); }
    await reload(); setBusy(false); sendingRef.current = false;
  }
  const [liveLog, setLiveLog] = useState<Record<string, string[]>>({});
  const [runStats, setRunStats] = useState<Record<string, { jobId: string; traceId: string | null; clock: RunClock; stepCount: number; fileCount: number }>>({});
  const [data, setData] = useState<Data | null>(null);
  const [text, setText] = useState("");
  const [images, setImages] = useState<ChatImage[]>([]);
  const [readingImages, setReadingImages] = useState(false);
  const imageRef = useRef<HTMLInputElement>(null);
  const aiFn = useServerFn(getWorkspaceAI);
  const [ai, setAi] = useState<Awaited<ReturnType<typeof getWorkspaceAI>> | null>(null);
  useEffect(() => { void aiFn().then(setAi); }, [aiFn]);
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState<Attach[]>([]);
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [modelsOpen, setModelsOpen] = useState(false);
  const [dockHidden, setDockHidden] = useState(false);
  const [openedPreview, setOpenedPreview] = useState<string | null>(null);
  const [changingProject, setChangingProject] = useState(false);
  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  const [editingQueued, setEditingQueued] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const queueChat = useRef<string | null>(null);
  useEffect(() => { queueChat.current = chatId; setQueue(loadQueue(chatId)); }, [chatId]);
  useEffect(() => { if (queueChat.current === chatId) saveQueue(chatId, queue); }, [queue]);
  const previewProject = attachedPreviewProject(data?.chat.projectId ?? null, openedPreview);
  useEffect(() => { setOpenedPreview(null); }, [chatId, data?.chat.projectId]);
  const { scrollRef, scrollHandlers, showJumpDown, jumpToLatest, restoreScroll } = useChatScroll(data);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const reload = useCallback(() => load({ data: { id: chatId } }).then(setData).catch((e) => toast.error(String(e?.message ?? e))), [chatId, load]);
  useEffect(() => { void reload(); inputRef.current?.focus(); }, [reload]);
  useEffect(() => {
    const saved = sessionStorage.getItem(`work-scroll:${chatId}`);
    if (saved != null && data) requestAnimationFrame(() => restoreScroll(Number(saved)));
  }, [chatId, data?.chat.id]);
  const panelEngine = ai?.chatEngine === "chosen" || ai?.chatEngine === "ollama" ? ai.chatEngine : null;
  const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  const docked = !!panelEngine && !previewProject && !dockHidden;
  // Desktop without the preview: the docked list; phone or preview open: the slide-in list.
  const showModels = (toggle = false) => { if (wide() && !previewProject) setDockHidden((h) => (toggle ? !h : false)); else setModelsOpen(true); };
  useEffect(() => { if (data && !data.chat.initialized && ai?.chatEngine === "ollama") showModels(); }, [data?.chat.initialized, ai?.chatEngine]);

  // Watch running Cloudflare edits: live log + alert when finished.
  const running = data?.edits.filter((e) => e.status === "running") ?? [];
  useEffect(() => {
    if (!running.length) return;
    const t = setInterval(async () => {
      for (const e of running) {
        const r = await check({ data: { id: e.id } }).catch(() => null);
        if (r?.progress) { const value = r.progress; setProgress((p) => ({ ...p, [e.id]: value })); }
        if (r?.log?.length) setLiveLog((l) => ({ ...l, [e.id]: r.log }));
        if (r && "clock" in r && r.clock) setRunStats((stats) => ({ ...stats, [e.id]: { jobId: r.jobId, traceId: r.traceId, clock: r.clock, stepCount: r.stepCount, fileCount: r.fileCount } }));
        if (r && r.status !== "running") {
          const msg = r.status === "done" ? "Finished ✅" : "Stopped — see why below";
          const alertOptions = { action: { label: "Open chat", onClick: () => openChatNotification(chatId) } };
          if (r.status === "done") toast.success(msg, alertOptions); else toast.error(msg, alertOptions);
          notifyChatCompletion(chatId, msg);
          void reload();
        }
      }
    }, 3000);
    return () => clearInterval(t);
  }, [running.map((e) => e.id).join(","), check, reload, chatId]);

  // The model's words appear while it is still typing them.
  const readLive = useServerFn(readLiveReply);
  const [typing, setTyping] = useState("");
  useEffect(() => {
    setTyping("");
    if (!busy) return;
    let off = false, reading = false;
    const t = setInterval(() => {
      if (reading) return;
      reading = true;
      void readLive({ data: { id: chatId } }).then((r) => { if (!off && r.text) setTyping(r.text); }).catch(() => {}).finally(() => { reading = false; });
    }, 700);
    return () => { off = true; clearInterval(t); };
  }, [busy, chatId, readLive]);

  async function sendNow(item: QueuedMessage) {
    const msg = chatMessageText(item.text, item.images, item.attachments.length);
    sendingRef.current = true; setBusy(true);
    setData((d) => d ? { ...d, messages: [...d.messages, { id: "tmp", role: "user", content: msg, parts: { images: item.images }, created_at: new Date().toISOString() }] } : d);
    let ok = true;
    try { await send({ data: { id: chatId, text: msg, attachments: item.attachments, images: item.images } }); }
    catch (e: any) { ok = false; toast.error(e?.message ?? "Send failed"); }
    await reload(); setBusy(false); sendingRef.current = false;
    return ok;
  }

  async function submit() {
    if (!canSendChat(text, images, attachments.length) || readingImages) return;
    const item: QueuedMessage = { id: crypto.randomUUID(), text, images, attachments };
    setText(""); setImages([]); setAttachments([]);
    if (mustQueue({ busy: busy || sendingRef.current, runningWork: running.length })) {
      setQueue((q) => [...q, item]);
      inputRef.current?.focus();
      return;
    }
    const ok = await sendNow(item);
    if (!ok) { setText(item.text); setImages(item.images); setAttachments(item.attachments); }
    inputRef.current?.focus();
  }

  // The next queued message goes out as soon as the reply and any running work finish.
  useEffect(() => {
    if (sendingRef.current || editingQueued) return;
    const next = nextToSend(queue, { busy, runningWork: running.length });
    if (!next) return;
    setQueue((q) => removeQueued(q, next.id));
    void sendNow(next).then((ok) => { if (!ok) setQueue((q) => [{ ...next, failed: true }, ...q]); });
  }, [queue, busy, running.length, editingQueued]);

  async function addImages(files: File[]) {
    setReadingImages(true);
    try {
      const added: ChatImage[] = [];
      for (const file of files.filter(isChatImage).slice(0, 3)) {
        if (file.size > 5000000) { toast.error("Image must be smaller than 5 MB"); continue; }
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read image"));
          reader.readAsDataURL(file);
        });
        added.push({ type: "file", mediaType: file.type, url });
      }
      setImages((current) => [...current, ...added].slice(0, 3));
    } catch { toast.error("Could not attach image. Please try again."); }
    finally { setReadingImages(false); }
  }

  // Yes opens the project's build screen, where Cloudflare plans the work before the OpenRouter build.
  const [handingOff, setHandingOff] = useState<string | null>(null);
  async function approve(editId: string) {
    if (handingOff) return;
    setHandingOff(editId);
    try {
      const r = await decide({ data: { id: editId, answer: "yes" } });
      if (!r.projectId) { await reload(); return; }
      if (r.newProject) await applyBackend({ data: { projectId: r.projectId } }).catch(() => {});
      navigate({ to: "/p/$projectId", params: { projectId: r.projectId }, search: { handoff: editId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open the build screen");
      await reload();
    } finally { setHandingOff(null); }
  }

  async function stopRunning(editId: string) {
    await stopFn({ data: { id: editId } }).catch((e) => toast.error(String(e?.message ?? e)));
    setProgress((p) => ({ ...p, [editId]: "Stopping…" }));
  }

  async function changeProject(projectId: string | null) {
    if (changingProject) return;
    setOpenedPreview(null); setChangingProject(true);
    try {
      await setup({ data: { id: chatId, projectId, initialize: false } });
      await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not change project"); }
    finally { setChangingProject(false); }
  }

  if (!data) return <div className="min-h-screen grid place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const items = [
    ...data.messages.map((m) => ({ kind: "msg" as const, at: m.created_at, m })),
    ...data.edits.map((e) => ({ kind: "edit" as const, at: e.created_at, e })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const replyTime = (index: number) => {
    const it = items[index];
    const prev = items[index - 1];
    if (it?.kind !== "msg") return null;
    const ms = replyTimeMs(it.m, prev?.kind === "msg" ? prev.m : null);
    return ms == null ? null : durationLabel(ms);
  };
  const workedTime = (clock: RunClock | null | undefined) => {
    if (!clock) return null;
    const c = runClock(clock, Date.now());
    return c.ms == null || c.running ? null : durationLabel(c.ms);
  };

  return (
    <div className="flex h-[100dvh] min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <header className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b px-3 py-2">
        <Button variant="ghost" size="icon" onClick={() => navigate({ to: "/chats" })} aria-label="Back"><ArrowLeft className="h-5 w-5" /></Button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{data.chat.title}</div>
          <div className="truncate text-xs text-muted-foreground">{data.chat.projectName ?? "No project"} · {ai?.chatEngine === "chosen" ? data.chat.chosenModel ?? "Pick a chosen model" : ai?.chatEngine === "openrouter" ? ai.text?.model ?? "Select OpenRouter model in Admin" : data.chat.model ?? "no model"}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
        {panelEngine && <Button variant="ghost" size="icon" className={docked ? "lg:bg-secondary" : ""} aria-label="Models" title="Models" onClick={() => showModels(true)}><Layers className="h-4 w-4" /></Button>}
        {data.chat.projectId && <Button variant={previewProject ? "secondary" : "ghost"} size="icon" aria-label="Preview attached project" title="Preview attached project" disabled={changingProject} onClick={() => setOpenedPreview(previewProject ? null : data.chat.projectId)}><Eye className="h-4 w-4" /></Button>}
        <Popover><PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="Chat settings" title="Chat settings"><KeyRound className="h-4 w-4" /></Button></PopoverTrigger>
        <PopoverContent align="end" className="w-64 space-y-3">
        {data.chat.projectId && <div className="flex gap-1">
          <Button asChild variant="outline" size="sm" title="Scrolltide templates"><Link to="/p/$projectId" params={{ projectId: data.chat.projectId }} search={{ scrolltide: "1" }}><BookOpen className="h-4 w-4" /></Link></Button>
          <Button asChild variant="outline" size="sm" title="Build and publish"><Link to="/p/$projectId" params={{ projectId: data.chat.projectId }}><Rocket className="h-4 w-4" /></Link></Button>
        </div>}
        <NeuronLog />{panelEngine ? <Button variant="outline" size="sm" onClick={() => showModels()}><KeyRound className="h-4 w-4 mr-1" />Model</Button> : <Button variant="outline" size="sm" onClick={() => navigate({ to: "/admin/models" })}><KeyRound className="h-4 w-4 mr-1" />Model</Button>}
        <NeuronsBar />
        </PopoverContent></Popover>
        </div>
      </header>
      {data.chat.projectId && <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b px-3 py-1.5 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2"><FolderKanban className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{data.chat.projectName}</span></span>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Remove attached project" title="Remove project" disabled={changingProject} onClick={() => void changeProject(null)}><X className="h-3.5 w-3.5" /></Button>
      </div>}
      <div className="flex min-h-0 min-w-0 flex-1">
      <div className={`${previewProject ? "hidden lg:flex lg:w-[42%] lg:max-w-xl lg:border-r" : "flex flex-1"} min-h-0 min-w-0 flex-col`}>
      <main ref={scrollRef} {...scrollHandlers} role="log" aria-label="Chat messages" data-work-chat-scroll className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-5">
        <div className="mx-auto max-w-2xl space-y-4">
          {items.length === 0 && <p className="text-center text-sm text-muted-foreground mt-10">Tell me what you want to build, or attach a project with + to check it.</p>}
          {items.map((it, index) => it.kind === "msg" ? (
            it.m.role === "user"
              ? <div key={it.m.id + it.at} className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-primary px-4 py-2 text-primary-foreground">
                  {Array.isArray(it.m.parts?.images) && <div className="mb-2 flex flex-wrap gap-2">{it.m.parts.images.map((image: ChatImage, i: number) => <img key={i} src={image.url} alt={`Attached image ${i + 1}`} className="max-h-48 max-w-full rounded-md object-contain" />)}</div>}
                  {it.m.content}
                </div>
              : <div key={it.m.id} className="max-w-full">
                  <div className="prose prose-sm dark:prose-invert max-w-none"><ReactMarkdown>{it.m.content}</ReactMarkdown></div>
                  {replyTime(index) && <div className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3 w-3" />Replied in {replyTime(index)}{it.kind === "msg" && it.m.parts?.model ? ` · ${String(it.m.parts.model)}` : ""}</div>}
                  {it.m.parts?.imageRetry && !it.m.parts.imageRetry.used && <Button size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => void retryWithOpenRouter(it.m.id)}><ImagePlus className="h-4 w-4 mr-1" />Retry with OpenRouter</Button>}
                  {it.m.parts?.planning && <div className="mt-3 border rounded-md p-3 text-xs"><NeuronLog><span className="ml-1">Planning · {it.m.parts.planning.used} Neurons</span></NeuronLog>{it.m.parts.planning.steps.map((step: any, i: number) => <div key={i} className="flex justify-between gap-2 border-b py-1"><span>Step {step.step} · Key #{step.key_number}</span><span>{step.neurons} Neurons</span></div>)}</div>}
                  {Array.isArray(it.m.parts?.log) && it.m.parts.log.length > 0 && (
                    data.chat.projectId && <WorkLogCard projectId={data.chat.projectId} chatId={chatId} runId={`a-${it.m.id}`} title="Saved work" log={it.m.parts.log.join("\n")} />
                  )}
                </div>
          ) : (
            <div key={it.e.id} className="rounded-xl border bg-card p-3">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">{it.e.kind === "new_project" ? `New project plan · ${String(it.e.report?.name ?? "New project")}` : it.e.report?.handoff || it.e.status === "pending" ? "Send to build" : it.e.kind === "plan" ? "Plan with Cloudflare" : "Approved build"}</div>
              <div className="mt-1 max-h-80 overflow-y-auto break-words text-sm prose prose-sm dark:prose-invert max-w-none"><ReactMarkdown>{it.e.prompt}</ReactMarkdown></div>
              {it.e.status === "pending" && <>
                <div className="mt-3 text-sm font-medium">{it.e.kind === "new_project" ? "Proceed with build?" : "Send this to your build engine?"}</div>
                <div className="mt-1 text-xs text-muted-foreground">{it.e.kind === "new_project" ? "Yes creates the project and opens its build screen. Cloudflare plans it first, then you approve the OpenRouter build." : "Yes opens this project's build screen. Cloudflare plans the fix first, then you approve the OpenRouter build."}</div>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" disabled={!!handingOff} onClick={() => approve(it.e.id)}>{handingOff === it.e.id ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}Yes</Button>
                  <Button size="sm" variant="outline" onClick={async () => { await decide({ data: { id: it.e.id, answer: "no" } }); void reload(); }}><X className="h-4 w-4 mr-1" />No</Button>
                </div>
              </>}
              {it.e.status === "running" && <>
                <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span className="min-w-0 flex-1">{progress[it.e.id] ?? "Working…"}</span>
                  <Button size="sm" variant="destructive" onClick={() => stopRunning(it.e.id)}><Square className="h-3.5 w-3.5 mr-1" />Stop</Button>
                </div>
              </>}
              {it.e.status === "declined" && <div className="mt-2 text-sm text-muted-foreground">Not sent.</div>}
              {it.e.status === "done" && it.e.report?.handoff && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-primary">Sent to the build screen.{it.e.project_id && <Button asChild size="sm" variant="outline"><Link to="/p/$projectId" params={{ projectId: it.e.project_id }}><Rocket className="h-4 w-4 mr-1" />Open build screen</Link></Button>}</div>}
              {it.e.status === "done" && !it.e.report?.handoff && <div className="mt-2 text-sm text-primary">Finished{workedTime(it.e.clock) ? ` in ${workedTime(it.e.clock)}` : ""} — summary below.</div>}
              {it.e.status === "failed" && <div className="mt-2 text-sm text-destructive">Stopped{workedTime(it.e.clock) ? ` after ${workedTime(it.e.clock)}` : ""} — see summary below.</div>}
              {data.chat.projectId && !it.e.report?.handoff && ["running", "done", "failed"].includes(it.e.status) && <WorkLogCard projectId={data.chat.projectId} chatId={chatId} runId={`e-${it.e.id}`} title={it.e.prompt} running={it.e.status === "running"} progress={progress[it.e.id]} clock={runStats[it.e.id]?.clock ?? it.e.clock ?? undefined} stepCount={runStats[it.e.id]?.stepCount} fileCount={runStats[it.e.id]?.fileCount} {...(it.e.status === "running" && runStats[it.e.id]?.jobId ? { live: { jobId: runStats[it.e.id]!.jobId, traceId: runStats[it.e.id]!.traceId } } : {})} log={(liveLog[it.e.id] ?? it.e.report?.log ?? []).join("\n")} />}
            </div>
          ))}
          {busy && (typing
            ? <Typing text={typing} />
            : <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Thinking…</div>)}
        </div>
      </main>
      {showJumpDown && <button type="button" aria-label="Jump to latest message" onClick={jumpToLatest} className="shrink-0 self-center rounded-full border border-border bg-card px-3 py-1.5 text-xs">↓ Jump to latest</button>}
      <footer className="max-h-[40dvh] shrink-0 overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-2xl flex flex-wrap gap-2 mb-2">
          <Button size="sm" variant="outline" title={`Image goes to your chat model (${ai?.chatEngine === "ollama" ? "Ollama" : ai?.chatEngine === "chosen" ? "Chosen model" : "OpenRouter"})`} aria-label="Attach image" onClick={() => imageRef.current?.click()}><ImagePlus className="h-4 w-4" /></Button>
          {images.length > 0 && <Button size="sm" variant="ghost" onClick={() => setImages([])}>{images.length} image(s) <X className="h-3 w-3 ml-1" /></Button>}
          <input ref={imageRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={async (e) => {
            await addImages(Array.from(e.target.files ?? [])); e.target.value = "";
          }} />
        </div>
        <div className="mx-auto max-w-2xl">
          {queue.length > 0 && <section aria-label="Queued messages" className="mb-2 rounded-xl border bg-card p-2">
            <div className="mb-1 flex items-center gap-1 px-1 text-xs text-muted-foreground"><ListPlus className="h-3.5 w-3.5" />Queued · {queue.length} · sends when the current reply or work finishes</div>
            <ol className="space-y-1">{queue.map((q, i) => <li key={q.id} className="flex items-start gap-2 rounded-lg bg-muted/50 px-2 py-1.5 text-sm">
              <span className="mt-0.5 shrink-0 text-xs text-muted-foreground">{i + 1}.</span>
              {editingQueued === q.id
                ? <Textarea autoFocus rows={2} value={q.text} onChange={(e) => setQueue((list) => editQueued(list, q.id, e.target.value))} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); setEditingQueued(null); } }} className="min-h-10 min-w-0 flex-1 resize-none text-sm" aria-label={`Edit queued message ${i + 1}`} />
                : <span className="min-w-0 flex-1 break-words"><span className="line-clamp-2">{q.text || (q.images.length ? `${q.images.length} image(s)` : `${q.attachments.length} file(s)`)}</span>{q.failed && <button type="button" className="mt-0.5 block text-xs text-destructive underline" onClick={() => setQueue((list) => list.map((m) => m.id === q.id ? { ...m, failed: false } : m))}>Didn't send · tap to retry</button>}</span>}
              {editingQueued === q.id
                ? <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label="Done editing" onClick={() => { if (!q.text.trim() && !q.images.length && !q.attachments.length) setQueue((list) => removeQueued(list, q.id)); setEditingQueued(null); }}><Check className="h-3.5 w-3.5" /></Button>
                : <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Edit queued message ${i + 1}`} onClick={() => setEditingQueued(q.id)}><Pencil className="h-3.5 w-3.5" /></Button>}
              <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Remove queued message ${i + 1}`} onClick={() => { setQueue((list) => removeQueued(list, q.id)); if (editingQueued === q.id) setEditingQueued(null); }}><Trash2 className="h-3.5 w-3.5" /></Button>
            </li>)}</ol>
          </section>}
          {images.length > 0 && <div className="mb-2 flex gap-2 overflow-x-auto" aria-label="Image attachments">{images.map((image, i) => <div key={image.url + i} className="relative shrink-0">
            <img src={image.url} alt={`Image to send ${i + 1}`} className="h-16 w-20 rounded-md border object-cover" />
            <Button size="icon" variant="secondary" className="absolute right-0 top-0 h-6 w-6" aria-label={`Remove image ${i + 1}`} onClick={() => setImages((current) => current.filter((_, index) => index !== i))}><X className="h-3 w-3" /></Button>
          </div>)}</div>}
          {attachments.length > 0 && <div className="mb-2 flex flex-wrap gap-1">{attachments.map((a, i) => <span key={i} className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">{a.name}<button aria-label="Remove" onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button></span>)}</div>}
          <div className="flex items-end gap-2 rounded-2xl border bg-card p-2">
            <PlusMenu chatId={chatId} projectId={data.chat.projectId} onProject={(id) => void changeProject(id)} onAttach={(a) => setAttachments((x) => [...x, a].slice(0, 5))} onImages={addImages} />
            <Textarea ref={inputRef} rows={1} value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => {
              const files = Array.from(e.clipboardData.items).filter((item) => item.kind === "file").map((item) => item.getAsFile()).filter((file): file is File => file !== null && isChatImage(file));
              if (files.length) { e.preventDefault(); const caption = e.clipboardData.getData("text/plain"); if (caption) setText((current) => current + caption); void addImages(files); }
            }} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }} placeholder="Ask, plan a new site, or check a project…" className="min-h-10 min-w-0 max-h-40 w-0 flex-1 resize-none border-0 bg-transparent focus-visible:ring-0" />
            {panelEngine && <Button size="icon" variant="ghost" className="rounded-full shrink-0" aria-label="Choose model" title="Choose model" onClick={() => showModels()}><Layers className="h-4 w-4" /></Button>}
            {(() => { const queueing = busy || running.length > 0; return <Button size="icon" className="rounded-full shrink-0" disabled={readingImages || !canSendChat(text, images, attachments.length)} onClick={submit} aria-label={queueing ? "Add to queue" : "Send"} title={queueing ? "Add to queue" : "Send"}>{readingImages ? <Loader2 className="h-4 w-4 animate-spin" /> : queueing ? <ListPlus className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}</Button>; })()}
          </div>
        </div>
      </footer>
      </div>
      {previewProject && <AttachedProjectPreview key={`${chatId}:${previewProject}`} projectId={previewProject} name={data.chat.projectName ?? "Project"} onClose={() => setOpenedPreview(null)} />}
      {docked && panelEngine && <aside aria-label="Models" className="hidden w-72 shrink-0 flex-col border-l bg-card lg:flex">
        <div className="flex shrink-0 justify-end px-1 pt-1"><Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Hide models" title="Hide models" onClick={() => setDockHidden(true)}><PanelRightClose className="h-4 w-4" /></Button></div>
        <ChatModelsPanel key={panelEngine} engine={panelEngine} chat={data.chat} onChanged={() => void reload()} />
      </aside>}
      </div>
      {panelEngine && <Sheet open={modelsOpen} onOpenChange={setModelsOpen}>
        <SheetContent side="right" className="flex w-[85vw] max-w-sm flex-col gap-0 bg-popover p-0">
          <SheetHeader className="border-b px-4 py-3"><SheetTitle>Models</SheetTitle></SheetHeader>
          {modelsOpen && <ChatModelsPanel key={panelEngine} engine={panelEngine} chat={data.chat} onChanged={() => void reload()} onPicked={() => setModelsOpen(false)} />}
        </SheetContent>
      </Sheet>}
    </div>
  );
}

function PlusMenu({ chatId, projectId, onProject, onAttach, onImages }: { chatId: string; projectId: string | null; onProject: (id: string) => void; onAttach: (a: Attach) => void; onImages: (files: File[]) => Promise<void> }) {
  const projectsFn = useServerFn(listChatProjects);
  const chatsFn = useServerFn(listChats);
  const filesFn = useServerFn(listProjectFiles);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"root" | "projects" | "chats" | "files" | "projectFiles">("root");
  const [filesProject, setFilesProject] = useState<{ id: string; label: string } | null>(null);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Array<{ id: string; label: string; text?: string }>>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  async function go(v: typeof view) {
    setView(v); setQ(""); setRows([]);
    if (v === "projects") setRows((await projectsFn()).map((p) => ({ id: p.id, label: p.name })));
    if (v === "chats") setRows((await chatsFn()).filter((c) => c.id !== chatId).map((c) => ({ id: c.id, label: c.title })));
    if (v === "files") setRows((await projectsFn()).map((p) => ({ id: p.id, label: p.name })));
  }
  async function openProjectFiles(p: { id: string; label: string }) {
    setFilesProject(p); setView("projectFiles"); setQ(""); setRows([]);
    try { setRows((await filesFn({ data: { projectId: p.id } })).map((f) => ({ id: f.path, label: f.path, text: f.text }))); } catch (e: any) { toast.error(e.message); }
  }
  async function downloadZip() {
    if (!filesProject) return;
    const files = rows.length ? rows : (await filesFn({ data: { projectId: filesProject.id } })).map((f) => ({ id: f.path, label: f.path, text: f.text }));
    const { zipSync, strToU8 } = await import("fflate");
    const tree: Record<string, Uint8Array> = {};
    for (const f of files) tree[f.id.replace(/^\/+/, "")] = strToU8(f.text ?? "");
    const blob = new Blob([zipSync(tree)], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `${filesProject.label.replace(/[^\w.-]+/g, "-") || "project"}.zip`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const root = [
    { k: "projects" as const, icon: FolderKanban, label: "Projects" },
    { k: "chats" as const, icon: MessageSquare, label: "Chats" },
    { k: "files" as const, icon: FileText, label: "Your files" },
  ];
  const shownRoot = root.filter((r) => !q || r.label.toLowerCase().includes(q.toLowerCase()));
  const shownRows = rows.filter((r) => !q || r.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setView("root"); }}>
      <PopoverTrigger asChild><Button size="icon" variant="outline" className="rounded-full shrink-0" aria-label="Add"><Plus className="h-4 w-4" /></Button></PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 max-w-[calc(100vw-1.5rem)] p-0">
        <div className="flex items-center gap-2 border-b px-3 py-2"><Search className="h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." className="h-8 border-0 p-0 focus-visible:ring-0" /></div>
        <div className="max-h-80 overflow-y-auto p-1">
          {view === "root" ? <>
            {shownRoot.map((r) => <button key={r.k} onClick={() => go(r.k)} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-muted"><r.icon className="h-5 w-5" /><span className="flex-1">{r.label}</span><ChevronRight className="h-4 w-4 text-muted-foreground" /></button>)}
            {(!q || "attach files".includes(q.toLowerCase())) && <button onClick={() => fileRef.current?.click()} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-muted"><Paperclip className="h-5 w-5" /><span>Attach files</span></button>}
          </> : <>
            <button onClick={() => setView(view === "projectFiles" ? "files" : "root")} className="flex w-full items-center gap-2 px-3 py-2 text-xs text-muted-foreground"><ArrowLeft className="h-3 w-3" />Back</button>
            {view === "projectFiles" && <div className="flex items-center justify-between gap-2 px-3 pb-2"><span className="truncate text-xs text-muted-foreground">{filesProject?.label} · {rows.length} files</span><Button size="sm" variant="outline" onClick={() => void downloadZip()}><Download className="h-4 w-4 mr-1" />Download as zip</Button></div>}
            {shownRows.length === 0 && <div className="px-3 py-4 text-xs text-muted-foreground">Nothing here.</div>}
            {shownRows.map((r) => <button key={r.id} onClick={() => {
              if (view === "projects") { onProject(r.id); toast.success(`Reading ${r.label}…`); }
              if (view === "chats") navigate({ to: "/chats/$chatId", params: { chatId: r.id } });
              if (view === "files") { void openProjectFiles(r); return; }
              if (view === "projectFiles") onAttach({ name: r.label, text: isEnvFile(r.label) ? redactEnv(r.text ?? "").slice(0, 20000) : (r.text ?? "").slice(0, 20000) });
              setOpen(false); setView("root");
            }} className={`flex w-full items-center gap-2 truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-muted ${r.id === projectId ? "text-primary" : ""}`}>{r.label}</button>)}
          </>}
        </div>
        <input ref={fileRef} type="file" multiple hidden onChange={async (e) => {
          const files = Array.from(e.target.files ?? []).slice(0, 5);
          await onImages(files.filter(isChatImage));
          for (const f of files.filter((file) => !isChatImage(file))) {
            const isText = f.type.startsWith("text") || /\.(tsx?|jsx?|css|html|json|md|txt)$/i.test(f.name);
            onAttach({ name: f.name, text: isText ? (await f.text()).slice(0, 20000) : `(${f.type || "file"}, ${Math.round(f.size / 1024)} KB — contents not readable as text)` });
          }
          e.target.value = ""; setOpen(false);
        }} />
      </PopoverContent>
    </Popover>
  );
}

