// Checks Morph's merged output before it may replace a file.

export type MorphCheck = { ok: true } | { ok: false; reason: string };

function balanced(src: string): boolean {
  // Strip strings and comments roughly, then count bracket pairs.
  const s = src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, "");
  const pairs: Record<string, string> = { "}": "{", ")": "(", "]": "[" };
  const stack: string[] = [];
  for (const ch of s) {
    if (ch === "{" || ch === "(" || ch === "[") stack.push(ch);
    else if (ch in pairs) { if (stack.pop() !== pairs[ch]) return false; }
  }
  return stack.length === 0;
}

export function validateMorphMerge(path: string, original: string, merged: string): MorphCheck {
  if (!merged.trim()) return { ok: false, reason: "Morph returned an empty file." };
  if (merged === original) return { ok: false, reason: "Morph made no change." };
  if (/<\/?(code|update|instruction)>/.test(merged) && !/<\/?(code|update|instruction)>/.test(original))
    return { ok: false, reason: "Morph output still contains prompt tags." };
  if (original.length > 400 && merged.length < original.length * 0.5)
    return { ok: false, reason: "Morph output is less than half the original size — unrelated code may have been dropped." };
  if (/\.json$/i.test(path)) {
    try { JSON.parse(merged); } catch { return { ok: false, reason: "Merged JSON does not parse." }; }
  } else if (/\.(m?[jt]sx?|css|scss)$/i.test(path) && balanced(original) && !balanced(merged)) {
    return { ok: false, reason: "Merged code has unbalanced brackets." };
  }
  return { ok: true };
}
