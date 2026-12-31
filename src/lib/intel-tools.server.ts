// Agent tools for Serena (code intelligence) and Morph (fast merges). Both are optional:
// when unavailable the tool result tells the model to use read_file/search_code/write_file.
import { tool } from "ai";
import { z } from "zod";
import type { TraceLogger } from "./trace.server";
import type { ProjectFileStore } from "./chat-tools.server";
import { createSerenaSession } from "./serena.server";
import { morphApply, morphProvider } from "./morph.server";
import { validateMorphMerge } from "./morph-validate";
import { isSensitivePath } from "./telemetry-redact";
import { estimateMorphUsd, spendBlocked, TaskBudget } from "./spend-guard";
import type { IntelSettings } from "./intel-settings.server";

const FALLBACK = "Serena is unavailable for this task — use search_code, list_files and read_file instead.";

export function createIntelTools(opts: { projectId: string; userId: string; store: ProjectFileStore; trace?: TraceLogger; settings: IntelSettings; keepAlive?: () => void }) {
  const { settings, trace } = opts;
  const serena = createSerenaSession(opts.projectId);
  const budget = new TaskBudget(settings.limits.maxTaskUsd);
  const inFlight = new Set<string>();

  const serenaTool = (name: string, description: string, schema: z.ZodObject<any>, map: (a: any) => Record<string, unknown>) =>
    tool({
      description: `${description} (Serena semantic code intelligence; read-only.)`,
      inputSchema: schema,
      execute: async (args: any) => {
        if (serena.failed) return { ok: false, fallback: FALLBACK };
        const t0 = Date.now();
        const ping = opts.keepAlive ? setInterval(opts.keepAlive, 20_000) : null;
        try {
          const out = await serena.call(name, map(args));
          trace?.log(`tool.serena_${name}`, { durationMs: Date.now() - t0, detail: { provider: "serena" } });
          return { ok: true, result: out };
        } catch (e) {
          trace?.log(`tool.serena_${name}`, { status: "error", durationMs: Date.now() - t0, message: e instanceof Error ? e.message : "failed", detail: { provider: "serena", fallback: true } });
          return { ok: false, fallback: FALLBACK };
        } finally { if (ping) clearInterval(ping); }
      },
    });

  const tools: Record<string, any> = {};
  if (settings.serenaEnabled) {
    Object.assign(tools, {
      serena_find_symbol: serenaTool("find_symbol", "Find functions, classes, components or variables by name path (e.g. 'App' or 'Header/render') and show where they are defined.",
        z.object({ name_path: z.string(), relative_path: z.string().optional(), include_body: z.boolean().optional() }),
        (a) => ({ name_path_pattern: a.name_path, name_path: a.name_path, ...(a.relative_path ? { relative_path: a.relative_path } : {}), include_body: !!a.include_body })),
      serena_symbols_overview: serenaTool("get_symbols_overview", "List the top-level symbols of one file without reading its whole body.",
        z.object({ relative_path: z.string() }), (a) => ({ relative_path: a.relative_path })),
      serena_find_references: serenaTool("find_referencing_symbols", "Find every place that uses a symbol — check affected files before editing it.",
        z.object({ name_path: z.string(), relative_path: z.string() }), (a) => ({ name_path: a.name_path, relative_path: a.relative_path })),
      serena_search_pattern: serenaTool("search_for_pattern", "Regex search across source files with surrounding context.",
        z.object({ pattern: z.string(), relative_path: z.string().optional() }),
        (a) => ({ substring_pattern: a.pattern, ...(a.relative_path ? { relative_path: a.relative_path } : {}) })),
    });
  }

  if (settings.morphEnabled) {
    tools["morph_edit"] = tool({
      description: "Apply a targeted edit to one LARGE existing text file (roughly 200+ lines) with Morph. Send only the changed parts in `update`, using `// ... existing code ...` for unchanged sections. For small files or tiny edits use the normal edit/write tools instead. Independent files can be edited in parallel calls.",
      inputSchema: z.object({ path: z.string(), instruction: z.string().max(600).describe("One sentence in first person: what you are changing"), update: z.string() }),
      execute: async ({ path, instruction, update }) => {
        const fallback = "Use the normal edit/write tools for this file.";
        if (isSensitivePath(path)) return { ok: false, error: "This file is never sent to Morph.", fallback };
        if (inFlight.has(path)) return { ok: false, error: "Another Morph edit of this file is still running.", fallback };
        const first = await opts.store.read(path);
        if (first.content == null) return { ok: false, error: first.error ?? "File not found", fallback };
        if (first.content.startsWith("data:")) return { ok: false, error: "Binary assets are never edited by Morph." };
        const model = settings.morphModel;
        const estimate = estimateMorphUsd(model, first.content.length + update.length, first.content.length);
        const recorded = settings.limits.maxProjectUsd != null || settings.limits.maxProviderUsd != null
          ? await (await import("./intel-settings.server")).recordedSpend(opts.userId, opts.projectId, morphProvider() === "openrouter" ? "openrouter" : "morph")
          : { project: 0, provider: 0 };
        const blocked = spendBlocked(settings.limits, { task: budget.total, project: recorded.project, provider: recorded.provider }, estimate);
        if (blocked || !budget.reserve(estimate)) return { ok: false, error: blocked ?? "Task spending limit reached.", fallback };
        inFlight.add(path);
        let reservedLeft = estimate;
        try {
          let original = first.content;
          for (let attempt = 0; attempt < 2; attempt++) {
            const r = await morphApply({ model, instruction, code: original, update });
            const usd = r.ok && r.costUsd != null ? r.costUsd : r.ok && r.inputTokens != null ? estimateMorphUsd(model, (r.inputTokens ?? 0) * 4, (r.outputTokens ?? 0) * 4) : estimate;
            budget.settle(reservedLeft, r.ok ? usd : 0); reservedLeft = 0;
            if (!r.ok) {
              trace?.log("tool.morph_edit", { status: "error", durationMs: r.durationMs, message: r.error, detail: { provider: morphProvider() === "openrouter" ? "openrouter" : "morph", model, fallback: true } });
              return { ok: false, error: r.error, fallback };
            }
            const check = validateMorphMerge(path, original, r.merged);
            trace?.log("tool.morph_edit", { status: check.ok ? "ok" : "warn", durationMs: r.durationMs, detail: { provider: r.provider === "openrouter" ? "openrouter" : "morph", model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: usd, costSource: r.costUsd != null ? "provider" : "estimated", valid: check.ok } });
            if (!check.ok) return { ok: false, error: `Morph output rejected: ${check.reason}`, fallback };
            const latest = await opts.store.read(path);
            if (latest.content !== original) {
              // File changed while Morph was working: redo once against the latest version.
              if (attempt === 0 && latest.content != null && budget.reserve(estimate)) { original = latest.content; reservedLeft = estimate; continue; }
              return { ok: false, error: "The file changed during the edit (conflict).", fallback };
            }
            const w = await opts.store.write(path, r.merged);
            return { ok: true, path, result: w, note: "Merged by Morph and validated. Run check_build next." };
          }
          return { ok: false, error: "Conflict", fallback };
        } finally {
          if (reservedLeft) budget.settle(reservedLeft, 0);
          inFlight.delete(path);
        }
      },
    });
  }

  return { tools, close: () => serena.close().catch(() => {}) };
}
