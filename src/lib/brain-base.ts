// Where a saved Brain key's OpenAI-style API lives (pure, shared by Admin Brain and site AI chat).
export function resolveBrainBase(kind: string, baseUrl?: string | null, accountId?: string | null, label?: string | null): string | null {
  if (baseUrl) return baseUrl;
  if (accountId) return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`;
  const l = (label ?? "").toLowerCase();
  // First, because an OpenRouter key is often named after the models it runs, e.g. "OpenRouter Gemini".
  if (/open ?router/.test(l)) return "https://openrouter.ai/api/v1";
  if (/google|gemini|studio/.test(l)) return "https://generativelanguage.googleapis.com/v1beta/openai";
  if (/groq/.test(l)) return "https://api.groq.com/openai/v1";
  if (/cerebras/.test(l)) return "https://api.cerebras.ai/v1";
  if (/mistral/.test(l)) return "https://api.mistral.ai/v1";
  if (/deepinfra/.test(l)) return "https://api.deepinfra.com/v1/openai";
  if (/nvidia/.test(l)) return "https://integrate.api.nvidia.com/v1";
  if (/perplexity/.test(l)) return "https://api.perplexity.ai";
  if (/deep ?seek/.test(l)) return "https://api.deepseek.com/v1";
  void kind;
  return null;
}
