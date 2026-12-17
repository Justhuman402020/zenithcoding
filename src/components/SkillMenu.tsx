import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Slash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listSkills } from "@/lib/brain-skills";
import { listBrainSkills } from "@/lib/admin-brain.functions";

/** "/" menu: every Brain skill. Refetches on open so newly saved skills show up. */
export function SkillMenu({ filter, onPick }: { filter: string; onPick: (command: string) => void }) {
  const load = useServerFn(listBrainSkills);
  const { data, isLoading, isError } = useQuery({ queryKey: ["brain-skills"], queryFn: () => load(), staleTime: 0, refetchOnMount: "always" });
  const q = filter.toLowerCase();
  const skills = (data?.skills ?? listSkills([])).filter((s) => s.command.startsWith(q) || s.title.toLowerCase().includes(q));
  return (
    <div className="rounded-md border bg-popover text-popover-foreground shadow-lg max-h-64 overflow-y-auto">
      <div className="px-3 py-2 text-[11px] uppercase tracking-wide text-muted-foreground flex items-center gap-1">
        <Slash className="h-3 w-3" /> Commands
      </div>
      {isError && <p className="px-3 pb-2 text-xs text-muted-foreground">Saved Brain commands could not load. Standard commands are available.</p>}
      {isLoading ? (
        <p className="px-3 pb-3 text-sm text-muted-foreground">Loading skills…</p>
      ) : skills.length === 0 ? (
        <p className="px-3 pb-3 text-sm text-muted-foreground">No matching command.</p>
      ) : (
        skills.map((s) => (
          <Button type="button" variant="ghost"
            key={s.command}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(s.command)}
            className="h-auto w-full flex-col items-start whitespace-normal rounded-none text-left px-3 py-2 border-t"
          >
            <div className="text-sm"><span className="font-mono text-primary">/{s.command}</span> <span className="text-muted-foreground">· {s.title}</span></div>
            {s.summary ? <div className="text-xs text-muted-foreground truncate">{s.summary}</div> : null}
          </Button>
        ))
      )}
    </div>
  );
}
