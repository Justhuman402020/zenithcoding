import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { testEngineHi } from "@/lib/engine-hi.functions";
import { Button } from "@/components/ui/button";

export function BuildEngineHiTest({ provider, model }: { provider: string | undefined; model: string | undefined }) {
  const test = useServerFn(testEngineHi);
  const [testing, setTesting] = useState(false);
  const [results, setResults] = useState<Array<{ ok: boolean; engine: string; model: string; reply: string; ms: number }>>([]);
  async function run() {
    setTesting(true);
    setResults([]);
    const jobs = [
      { engine: "OpenRouter", request: test({ data: { engine: "openrouter", provider, model } }) },
      { engine: "Claude", request: test({ data: { engine: "claude" } }) },
      { engine: "ChatGPT", request: test({ data: { engine: "openai" } }) },
    ];
    const next = await Promise.all(jobs.map(({ engine, request }) => request
      .then((result) => ({ ...result, engine }))
      .catch((error: unknown) => ({ ok: false, engine, model: "", reply: error instanceof Error ? error.message : "Failed", ms: 0 }))));
    setResults(next);
    setTesting(false);
  }
  return <div className="min-w-0 space-y-2">
    <Button type="button" variant="outline" size="sm" aria-label="Test all build engines with hi" title="Send hi to OpenRouter, Claude and ChatGPT" disabled={testing} onClick={run}>
      {testing ? "Testing…" : "Test hi"}
    </Button>
    {results.length > 0 && <div className="space-y-2 rounded-md border border-border p-2 text-xs" aria-live="polite">
      {results.map((result) => <div key={result.engine} className="min-w-0 break-words">
        <b className={result.ok ? "text-primary" : "text-destructive"}>{result.ok ? "✓" : "✗"} {result.engine}</b>
        {result.model && <span className="text-muted-foreground"> · {result.model}{result.ok ? ` · ${(result.ms / 1000).toFixed(1)}s` : ""}</span>}
        <div className="text-muted-foreground">{result.reply}</div>
      </div>)}
      <Button type="button" variant="ghost" size="sm" onClick={() => setResults([])}>Hide</Button>
    </div>}
  </div>;
}