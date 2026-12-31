import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Globe, HelpCircle, Loader2, Pencil, Send, X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SecretRequestCard } from "@/components/SecretRequestCard";
import { answerQuestion, updateInbox } from "@/lib/agent-collab.functions";

export type Q = { id: string; header: string; question: string; multi: boolean; kind?: "publish" | "secret" | "question"; options: { label: string; description: string; in_use: boolean; where?: string }[] };

/** One agent question: tap an answer (or several), or type your own, then Send. */
export function QuestionCard({ projectId, q, onAnswer }: { projectId: string; q: Q; onAnswer: (message: string) => void }) {
  const qc = useQueryClient();
  const answer = useServerFn(answerQuestion);
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (l: string) => setPicked((cur) => (q.multi ? (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]) : cur[0] === l ? [] : [l]));
  const value = [...picked, ...(other.trim() ? [other.trim()] : [])].join(", ");
  return (
    <div className="rounded-lg border border-primary/40 bg-card/70 p-3 space-y-2 text-sm">
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><HelpCircle className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{q.header}</span></div>
      <p className="font-medium">{q.question}</p>
      {q.options.length ? (
        <div className="grid gap-1.5">
          {q.options.map((o) => (
            <button key={o.label} type="button" onClick={() => toggle(o.label)}
              className={`rounded-md border p-2 text-left ${picked.includes(o.label) ? "border-primary bg-primary/10" : "border-border"}`}>
              <span className="block">{o.label}{o.in_use ? <span className="ml-2 text-[10px] text-primary">in use for now</span> : null}</span>
              {o.description ? <span className="block text-xs text-muted-foreground">{o.description}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <Input placeholder="Other — type your own answer" value={other} onChange={(e) => setOther(e.target.value)} />
      <Button size="sm" className="w-full gap-1.5" disabled={!value || busy} onClick={async () => {
        setBusy(true);
        try {
          const r = await answer({ data: { projectId, id: q.id, answer: value } });
          if (r.ok && r.message) onAnswer(r.message);
          await qc.invalidateQueries({ queryKey: ["agent-collab", projectId] });
        } finally { setBusy(false); }
      }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send</Button>
    </div>
  );
}

/** The agent asked to publish: nothing goes live until the owner taps Publish now. */
export function PublishRequestCard({ projectId, q, address, onPublish }: { projectId: string; q: Q; address: string; onPublish: () => void }) {
  const qc = useQueryClient();
  const answer = useServerFn(answerQuestion);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const settle = async (choice: "yes" | "no") => {
    setBusy(choice);
    try {
      const r = await answer({ data: { projectId, id: q.id, answer: choice === "yes" ? "Approved: publish now" : "Not now" } });
      if (r.ok && choice === "yes") onPublish();
      await qc.invalidateQueries({ queryKey: ["agent-collab", projectId] });
    } finally { setBusy(null); }
  };
  const reason = q.options[0]?.description;
  return (
    <div className="rounded-lg border border-primary/40 bg-card/70 p-3 space-y-2 text-sm" data-testid="publish-request-card">
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><Globe className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Your agent asks to publish</span></div>
      <p className="font-medium">Publish this project now?</p>
      {reason ? <p className="text-xs text-muted-foreground break-words">{reason}</p> : null}
      {address ? <p className="text-xs text-muted-foreground break-all">It will be public at {address}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void settle("no")}>{busy === "no" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Not now</Button>
        <Button size="sm" className="gap-1.5" disabled={!!busy} onClick={() => void settle("yes")}>{busy === "yes" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-3.5 w-3.5" />} Publish now</Button>
      </div>
    </div>
  );
}

/** The agent needs a key: paste it and it is saved at once, here and in the project's Supabase. */
export function SecretCard({ projectId, q, onSaved }: { projectId: string; q: Q; onSaved: (key: string, message: string) => void }) {
  const qc = useQueryClient();
  const answer = useServerFn(answerQuestion);
  const [busy, setBusy] = useState(false);
  const settle = async (text: string) => (await answer({ data: { projectId, id: q.id, answer: text } })).ok;
  const refresh = () => qc.invalidateQueries({ queryKey: ["agent-collab", projectId] });
  return (
    <div className="space-y-1.5" data-testid="secret-request-card">
      <SecretRequestCard projectId={projectId} secretKey={q.options[0]?.label ?? "API_KEY"} reason={q.options[0]?.description} whereToGet={q.options[0]?.where || null} startOpen
        onSaved={async (k) => {
          if (!(await settle("Saved"))) return;
          onSaved(k, `${k} is saved now. Continue the task from exactly where you stopped — do not restart finished work.`);
          // Leave the result on screen long enough to read before the card closes.
          setTimeout(() => void refresh(), 6000);
        }} />
      <Button size="sm" variant="ghost" className="w-full" disabled={busy} onClick={async () => { setBusy(true); try { await settle("Not now"); await refresh(); } finally { setBusy(false); } }}>Not now</Button>
    </div>
  );
}

/** Latest next-step chips: a tap fills the message box, never sends. */
export function NextStepChips({ items, onPick }: { items: { label: string; prompt: string; costs?: boolean }[]; onPick: (prompt: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
      {items.map((s) => (
        <button key={s.label} type="button" onClick={() => onPick(s.prompt)}
          className="shrink-0 rounded-full border border-border bg-card/70 px-3 py-1.5 text-xs hover:bg-muted">
          {s.label}{s.costs ? <span className="ml-1.5 text-[10px] text-amber-500">costs credits</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Messages sent while the agent works: Send now, Edit or Remove. */
export function InboxTray({ projectId, items }: { projectId: string; items: { id: string; content: string; mode: "now" | "queued" }[] }) {
  const qc = useQueryClient();
  const upd = useServerFn(updateInbox);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  if (!items.length) return null;
  const act = async (id: string, action: "now" | "remove" | "edit", content?: string) => {
    await upd({ data: { projectId, id, action, content } });
    await qc.invalidateQueries({ queryKey: ["agent-collab", projectId] });
  };
  return (
    <div className="space-y-1.5">
      {items.map((m, i) => (
        <div key={m.id} className="rounded-md border border-border bg-muted/40 p-2 text-xs grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
          {editing === m.id ? (
            <Input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) { void act(m.id, "edit", text.trim()); setEditing(null); } }} />
          ) : (
            <span className="min-w-0 truncate"><span className="text-muted-foreground">{m.mode === "now" ? "Next step · " : `Queued #${i + 1} · `}</span>{m.content}</span>
          )}
          <span className="flex shrink-0 gap-1">
            {m.mode === "queued" ? <Button size="sm" variant="outline" className="h-7 gap-1 px-2" onClick={() => act(m.id, "now")}><Zap className="h-3 w-3" />Send now</Button> : null}
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edit" onClick={() => { setEditing(m.id); setText(m.content); }}><Pencil className="h-3 w-3" /></Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Remove" onClick={() => act(m.id, "remove")}><X className="h-3 w-3" /></Button>
          </span>
        </div>
      ))}
    </div>
  );
}
