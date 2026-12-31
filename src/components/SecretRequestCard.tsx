import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, CheckCircle2, ExternalLink, AlertTriangle } from "lucide-react";
import { wrongKeyFor, type WrongKey } from "@/lib/key-policy";
import { upsertProjectSecret, testProjectSecret } from "@/lib/project-secrets.functions";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";

type Props = {
  projectId: string;
  secretKey: string;
  reason?: string | null;
  whereToGet?: string | null;
  initialValue?: string;
  /** Save the given value at once, without another tap. */
  autoSave?: boolean;
  /** Show the paste box right away. */
  startOpen?: boolean;
  onSaved?: (key: string) => void;
};

/** Cards still waiting for the user to say "I have the key ready". */
const waiting = new Set<string>();
/** The key names those cards ask for. */
export const waitingSecretKeys = () => [...waiting].map((id) => id.replace(/-[^-]*$/, ""));
export const hasWaitingSecretCard = () => waiting.size > 0;
export const openWaitingSecretCards = () => window.dispatchEvent(new Event("forge:secret-ready"));

type TestState = { status: "idle" | "testing" | "ok" | "failed"; message?: string };

/**
 * Rendered inline in chat whenever the AI calls `request_secret`. It gives the
 * user the one thing they were missing: a safe place to paste the API key.
 */
export function SecretRequestCard({ projectId, secretKey: askedKey, reason, whereToGet, initialValue, autoSave, startOpen, onSaved }: Props) {
  const [secretKey, setSecretKey] = useState(askedKey);
  const [wrong, setWrong] = useState<WrongKey | null>(null);
  const [value, setValue] = useState(initialValue ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(Boolean(initialValue) || Boolean(startOpen));
  const [supabaseNote, setSupabaseNote] = useState<{ ok: boolean; text: string } | null>(null);
  const autoSaved = useRef<string | null>(null);
  useEffect(() => {
    if (ready || saved) return;
    const id = `${secretKey}-${Math.random()}`;
    waiting.add(id);
    const open = () => setReady(true);
    window.addEventListener("forge:secret-ready", open);
    return () => {
      waiting.delete(id);
      window.removeEventListener("forge:secret-ready", open);
    };
  }, [ready, saved, secretKey]);

  useEffect(() => {
    if (initialValue) setValue(initialValue);
  }, [initialValue]);

  useEffect(() => {
    if (!autoSave || !initialValue || autoSaved.current === initialValue) return;
    autoSaved.current = initialValue;
    void save(initialValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, initialValue]);

  async function save(given = value, name = secretKey) {
    if (!given.trim() || saving) return;
    const mismatch = wrongKeyFor(name, given);
    setWrong(mismatch);
    if (mismatch) return;
    setSecretKey(name);
    setSaving(true);
    try {
      const result = await upsertProjectSecret({
        data: {
          projectId,
          key: name,
          value: given.trim(),
          expose_to_client: false,
          description: reason ?? undefined,
        },
      });
      setSaved(true);
      setValue("");
      const s = result.supabase;
      setSupabaseNote(
        s.status === "saved" ? { ok: true, text: "Also saved in this project's Supabase." }
          : s.status === "not_connected" ? { ok: false, text: "Not in Supabase yet: none is connected to this project. It goes there when you connect one." }
          : s.status === "failed" ? { ok: false, text: `Saved here, but not in Supabase. ${s.error ?? "It did not answer."}` }
          : null,
      );
      await queryClient.invalidateQueries({ queryKey: ["project-secrets", projectId] });
      onSaved?.(name);
      toast.success(`${name} saved securely`);
      // Read it back from storage and hit the provider so the result is known
      // before the user continues.
      setTest({ status: "testing" });
      try {
        const result: any = await testProjectSecret({ data: { projectId, key: name } });
        if (result?.ok) {
          setTest({
            status: "ok",
            message: result.tested
              ? `Connection test passed — ${result.modelCount ?? 0} models reachable.`
              : "Saved and read back from storage successfully.",
          });
        } else {
          setTest({ status: "failed", message: result?.error ?? "The provider rejected that key." });
        }
      } catch (error) {
        setTest({
          status: "failed",
          message: error instanceof Error ? error.message : "Could not test that key",
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save that key");
    } finally {
      setSaving(false);
    }
  }

  if (saved) {
    return (
      <div className="rounded-xl hairline-gold bg-card/60 px-3 py-2.5 text-sm space-y-1.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
          <span className="text-foreground">
            {secretKey} is saved and encrypted. It stays saved after you refresh.
          </span>
        </div>
        {supabaseNote && (
          <div className={`flex items-start gap-2 text-xs ${supabaseNote.ok ? "text-primary" : "text-destructive"}`}>
            {supabaseNote.ok ? <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />}
            <span className="min-w-0 break-words">{supabaseNote.text}</span>
          </div>
        )}
        {test.status === "testing" && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Testing the connection…
          </div>
        )}
        {test.status === "ok" && (
          <div className="flex items-center gap-2 text-xs text-primary">
            <CheckCircle2 className="h-3.5 w-3.5" /> {test.message}
          </div>
        )}
        {test.status === "failed" && (
          <div className="flex items-start gap-2 text-xs text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" /> {test.message}
          </div>
        )}
      </div>
    );
  }


  if (!ready) {
    return (
      <div className="rounded-xl hairline-gold bg-card/60 p-3 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <KeyRound className="h-4 w-4 text-primary shrink-0" />
          This needs your {secretKey}
        </div>
        {reason && <p className="text-xs text-muted-foreground leading-relaxed">{reason}</p>}
        {whereToGet && (
          <p className="text-xs text-muted-foreground/90 flex items-start gap-1.5">
            <ExternalLink className="h-3.5 w-3.5 mt-0.5 shrink-0 text-primary/70" />
            <span>How to get it: {whereToGet}</span>
          </p>
        )}
        <p className="text-xs text-muted-foreground">When you have it, tap the button below or reply "I have it now".</p>
        <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setReady(true)}>
          I have the key ready
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-xl hairline-gold bg-card/60 p-3 space-y-2.5">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <KeyRound className="h-4 w-4 text-primary shrink-0" />
        Paste your {secretKey}
      </div>
      {reason && <p className="text-xs text-muted-foreground leading-relaxed">{reason}</p>}
      {whereToGet && (
        <p className="text-xs text-muted-foreground/90 flex items-start gap-1.5">
          <ExternalLink className="h-3.5 w-3.5 mt-0.5 shrink-0 text-primary/70" />
          <span>{whereToGet}</span>
        </p>
      )}
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => { setValue(e.target.value); setWrong(null); }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text").trim();
            if (!text || (value && !wrong)) return;
            e.preventDefault();
            setValue(text);
            void save(text);
          }}
          aria-label={secretKey}
          placeholder={`Paste ${secretKey} here`}
          className="min-w-0 flex-1 rounded-lg border border-border bg-background/60 px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <Button
          type="button"
          onClick={() => void save()}
          disabled={saving || !value.trim()}
          className="shrink-0"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Save
        </Button>
      </div>
      {wrong && (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{wrong.message} Nothing was saved.</p>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => void save(value, wrong.saveAs)}>Save it as my {wrong.belongsTo} key</Button>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground/70">
        Paste it and it saves by itself: encrypted here and in this project's Supabase. It is never shown in chat, to the agent or in your code.
      </p>
    </div>
  );
}
