import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { revealSavedBuildKey } from "@/lib/workspace.functions";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { EditorBuildEngine } from "@/lib/direct-build";

type Props = {
  provider: EditorBuildEngine;
  label: string;
};

/** Explicit owner-only reveal. The saved key is absent from the DOM until requested. */
export function SavedBuildKeyEye({ provider, label }: Props) {
  const reveal = useServerFn(revealSavedBuildKey);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const action = `${savedKey === null ? "Show" : "Hide"} saved ${label} API key`;

  async function toggle() {
    if (savedKey !== null) {
      setSavedKey(null);
      setCopied(false);
      return;
    }
    setBusy(true);
    try {
      const result = await reveal({ data: { provider } });
      setSavedKey(result.key);
      setCopied(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Could not reveal the saved ${label} key`);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (savedKey === null) return;
    try {
      await navigator.clipboard.writeText(savedKey);
      setCopied(true);
      toast.success(`${label} key copied`);
    } catch {
      toast.error("Could not copy automatically. Tap the key, then copy it.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={toggle} aria-label={action} title={action}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : savedKey === null ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}
          {savedKey === null ? "Show saved key" : "Hide saved key"}
        </Button>
        {savedKey !== null && (
          <Button type="button" variant="outline" size="sm" onClick={copy} aria-label={`Copy saved ${label} API key`}>
            {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        )}
      </div>
      {savedKey !== null && (
        <Input
          type="text"
          readOnly
          value={savedKey}
          aria-label={`Saved ${label} API key`}
          onFocus={(event) => event.target.select()}
          className="max-w-md font-mono text-xs"
        />
      )}
    </div>
  );
}
