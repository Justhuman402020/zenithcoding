import { Image, Hammer, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { buildEngineLabel, type EditorBuildEngine } from "@/lib/direct-build";

const ENGINES: EditorBuildEngine[] = ["openrouter", "openai", "claude", "xai", "perplexity", "kimi"];

export function EditorBuildControls({ mode, engine, onModeChange, onEngineChange }: {
  mode: "plan" | "build" | "image";
  engine: EditorBuildEngine;
  onModeChange: (mode: "plan" | "build" | "image") => void;
  onEngineChange: (engine: EditorBuildEngine) => void;
}) {
  return <div className="min-w-0 space-y-2">
    <div className="grid grid-cols-3 gap-1 rounded-md border border-border p-1" role="group" aria-label="Task mode">
      {([
        { key: "plan", label: "Plan", icon: Lightbulb },
        { key: "build", label: "Build", icon: Hammer },
        { key: "image", label: "Image build", icon: Image },
      ] as const).map((option) => <Button key={option.key} type="button" variant={mode === option.key ? "secondary" : "ghost"} aria-pressed={mode === option.key} onClick={() => onModeChange(option.key)} className="h-10 min-w-0 gap-1.5 px-1 text-xs">
        <option.icon className="h-3.5 w-3.5 shrink-0" /><span>{option.label}</span>
      </Button>)}
    </div>
    {mode !== "plan" && <div className="flex min-w-0 items-center justify-between gap-3">
      <span className="shrink-0 text-xs text-muted-foreground">Build with</span>
      <Select value={engine} onValueChange={(value) => { if (value === "openrouter" || value === "openai" || value === "claude" || value === "xai" || value === "perplexity" || value === "kimi") onEngineChange(value); }}>
        <SelectTrigger aria-label="Build provider" className="h-9 w-40 min-w-0 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>{ENGINES.map((item) => <SelectItem key={item} value={item}>{buildEngineLabel(item)}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
  </div>;
}
