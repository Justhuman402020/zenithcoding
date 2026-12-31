import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { testEngineHi } from "@/lib/engine-hi.functions";
import { Button } from "@/components/ui/button";
import type { EditorBuildEngine } from "@/lib/direct-build";

export function BuildEngineHiTest({ engine, provider, model }: { engine: EditorBuildEngine; provider?: string | undefined; model: string }) {
  const test = useServerFn(testEngineHi);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; reply: string; ms: number } | null>(null);
  async function run() {
    setTesting(true);
    setResult(null);
    try { setResult(await test({ data: { engine, model, ...(provider ? { provider } : {}) } })); }
    catch (error: unknown) { setResult({ ok: false, reply: error instanceof Error ? error.message : "Failed", ms: 0 }); }
    finally { setTesting(false); }
  }
  return <div className="min-w-0 space-y-1">
    <Button type="button" variant="outline" size="sm" aria-label={`Test ${model} with hi`} title="Send hi to this model using your saved key; provider usage charges apply" disabled={testing} onClick={run}>
      {testing ? "Testing…" : "Test hi"}
    </Button>
    {result && <div className="max-w-64 break-words text-xs" aria-live="polite">
      <b className={result.ok ? "text-primary" : "text-destructive"}>{result.ok ? "✓" : "✗"}{result.ok ? ` ${(result.ms / 1000).toFixed(1)}s` : ""}</b>
      <div className="text-muted-foreground">{result.reply}</div>
      <Button type="button" variant="ghost" size="sm" onClick={() => setResult(null)}>Hide</Button>
    </div>}
  </div>;
}
