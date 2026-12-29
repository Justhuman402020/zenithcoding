export function matchesModelSearch(query: string, ...names: string[]) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = names.join(" ").toLowerCase();
  return terms.every((term) => text.includes(term));
}

export function importedModelIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.trim().length > 0))] : [];
}