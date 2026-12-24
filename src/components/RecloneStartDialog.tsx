import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { normalizeSiteUrl } from "@/lib/reclone-policy";
import { startReclone } from "@/lib/reclone.functions";

/** Home-menu entry: asks for the website, creates its own project, and opens the reclone chat. */
export function RecloneStartDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const start = useServerFn(startReclone);
  const [url, setUrl] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const checked = url.trim() ? normalizeSiteUrl(url) : null;

  async function begin() {
    if (!checked?.ok || !allowed) return;
    setBusy(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes.user) throw new Error("Please sign in again");
      const host = new URL(checked.url).hostname.replace(/^www\./, "");
      const { data: project, error } = await supabase.from("projects")
        .insert({ name: `Reclone of ${host}`.slice(0, 60), description: `Reclone of ${checked.url}`, user_id: userRes.user.id, backend_setup: "done", needs_first_plan: false })
        .select("id").single();
      if (error || !project) throw new Error(error?.message ?? "Could not create the project");
      await start({ data: { projectId: project.id, url: checked.url, permission: true } });
      onOpenChange(false); setUrl(""); setAllowed(false);
      navigate({ to: "/p/$projectId", params: { projectId: project.id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start the reclone");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reclone a website</DialogTitle>
          <DialogDescription>Code Haven opens the site in a private remote browser, asks for any login it needs, copies what it can see, then plans the rebuild for your approval.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Website address</span>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.yoursite.com" inputMode="url" autoCapitalize="none" autoCorrect="off" onKeyDown={(e) => { if (e.key === "Enter") void begin(); }} />
          </label>
          {checked && !checked.ok && <p className="text-xs text-destructive">{checked.error}</p>}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
            <span>I own this website or have permission to copy it.</span>
          </label>
          <p className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">The remote browser uses E2B time while it runs, and the plan and build use your selected models. Login details are never saved or shown in chat. Server code and databases can't be copied from a browser; those parts get rebuilt.</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={() => void begin()} disabled={!checked?.ok || !allowed || busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Start</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
