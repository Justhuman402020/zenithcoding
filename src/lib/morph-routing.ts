export const MORPH_ROUTER_BASE = "https://openrouter.ai/api/v1";
export const MORPH_DIRECT_BASE = "https://api.morphllm.com/v1";
export type MorphProvider = "openrouter" | "direct";
export function morphModelId(model: string, provider: MorphProvider = "openrouter") {
  const id = model.replace(/^morph\//, "");
  if (id !== "morph-v3-fast" && id !== "morph-v3-large") throw new Error("Unsupported Morph editing model.");
  return provider === "openrouter" ? `morph/${id}` : id;
}
export function morphAvailable(models: Array<{ id: string }>, model: string) {
  return models.some((m) => m.id === morphModelId(model));
}