/** Imported-project intake: ask about keys once, never block the build on them. */
export type KeyIntake = "provided" | "skipped" | null;

export function ssrFrameworkFromPackage(pkgRaw: string | undefined, detect: (d: Record<string, string>) => string | null): string | null {
  if (!pkgRaw) return null;
  try {
    const p = JSON.parse(pkgRaw);
    return detect({ ...(p.dependencies ?? {}), ...(p.devDependencies ?? {}) });
  } catch { return null; }
}

/** Keys still missing, or null when there is nothing to ask (answered for these keys, or none missing). */
export function keyQuestion(detected: string[], saved: string[], answer: KeyIntake, askedKeys: string[] | null) {
  const have = new Set(saved.map((k) => k.toUpperCase()));
  const missing = detected.filter((k) => !have.has(k.toUpperCase()));
  if (!missing.length) return null;
  const asked = new Set((askedKeys ?? []).map((k) => k.toUpperCase()));
  if (answer && missing.every((k) => asked.has(k.toUpperCase()))) return null;
  return { missing, text: `I found ${detected.length} keys this project uses (${detected.length - missing.length} already saved). Do you have the API keys?` };
}

export function isSSRBuildError(err: string | null | undefined) {
  return !!err && /server-rendered framework/i.test(err);
}

export function rebuildPlanPrompt(framework: string) {
  return `This project uses ${framework}, which can't run in the browser preview. Plan a conversion to a Vite + React single-page site that runs in the preview: keep every page, route, component, style, image and text; replace server-only code with client calls or clearly marked stubs; keep the same environment variable names and use safe placeholders for any missing keys so nothing blocks the build. List the steps, then wait for my approval.`;
}

export function rebuildPrompt(framework: string) {
  return `This imported project uses ${framework}, which can't run in the browser preview. Rebuild it NOW as a preview-ready Vite + React site: keep every page, route, component, style, image and text; replace server-only code with client calls or clearly marked stubs; keep the same environment variable names and use safe placeholders for any missing keys so nothing blocks the build. Do not flatten the project into one giant HTML file. Work directly with the manually selected OpenRouter build model, do not switch to Cloudflare or another provider, and do not wait for planning or another approval.`;
}
