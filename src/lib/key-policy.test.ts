import { resolveBrainBase } from "./brain-base";
import { describe, expect, it } from "vitest";
import { deletionAsked, functionBundle, functionEnvNames, isSyncableKey, keyHostAllowed, redactKeys, replaceKeySql, replacementAsked, wrongKeyFor } from "./key-policy";
import { completionGate, actionDoneInStep } from "./completion-gate";
import { cardKind, plainOptions, secretRequestOptions } from "./agent-collab";
import { detectPastedApiKey, pastedKeyRequest, detectSecretIntent, pastedKeyIsCertain, providerBaseUrlForKey } from "./chat-followups";

describe("deleting keys", () => {
  it("accepts the owner's real request, even split over messages", () => {
    expect(deletionAsked(["I told u to delete the open router api key so ill paste new one . Now delete it"], "OPENROUTER_API_KEY")).toBe(true);
    expect(deletionAsked(["Have u deletex", "I told u to delete it", "Now request for the open router api key now"], "OPENROUTER_API_KEY")).toBe(true);
    expect(deletionAsked(["delete all my api keys"], "GROQ_API_KEY")).toBe(true);
  });
  it("refuses a key the owner did not name, a refusal, or an old request", () => {
    expect(deletionAsked(["delete the open router key"], "ANTHROPIC_API_KEY")).toBe(false);
    expect(deletionAsked(["don't delete my openrouter key"], "OPENROUTER_API_KEY")).toBe(false);
    expect(deletionAsked(["make it red", "add a page", "nice", "delete the openrouter key"], "OPENROUTER_API_KEY")).toBe(false);
  });
  it("does not let an agent's question count as the owner's words", () => {
    const card = (a: string) => `<question_answer header="Key"><question>Delete OPENROUTER_API_KEY?</question><answer>${a}</answer></question_answer>`;
    expect(deletionAsked([card("No")], "OPENROUTER_API_KEY")).toBe(false);
    expect(deletionAsked([card("Yes")], "OPENROUTER_API_KEY")).toBe(true);
  });
  it("needs the full label for Brain keys", () => {
    expect(deletionAsked(["delete my nvidia key"], "Nvidia 1", true)).toBe(false);
    expect(deletionAsked(["delete Nvidia 1"], "Nvidia 1", true)).toBe(true);
  });
});

it("replaces a key only when the owner asked for that key", () => {
  expect(replacementAsked(["replace the open router key in supabase with my new one"], "OPENROUTER_API_KEY")).toBe(true);
  expect(replacementAsked(["replace the open router key"], "GROQ_API_KEY")).toBe(false);
  expect(replacementAsked(["don't change my openrouter key"], "OPENROUTER_API_KEY")).toBe(false);
});

it("swaps exactly one table row and refuses unsafe names", () => {
  const sql = replaceKeySql("wizard_api_keys", "key_value", { provider: "openrouter" }, "it's'; drop table x", "abcdef1234")!;
  expect(sql).toContain('update "public"."wizard_api_keys" set "key_value" = $kabcdef1234$it\'s\'; drop table x$kabcdef1234$ where "provider"::text');
  expect(sql).toContain("n <> 1");
  expect(replaceKeySql('a"; drop table b', "c", { d: "e" }, "v", "abcdef1234")).toBeNull();
  expect(replaceKeySql("a", "c", {}, "v", "abcdef1234")).toBeNull();
});

it("hides saved values and key shapes from the model", () => {
  const out = redactKeys(`a my-custom-value-1 b ${btoa("my-custom-value-1")} sk-or-v1-${"a".repeat(30)}`, ["my-custom-value-1"]);
  expect(out).toBe("a [hidden] b [hidden] [hidden]");
});

it("only private, non-reserved keys go to Supabase", () => {
  expect(isSyncableKey("OPENROUTER_API_KEY")).toBe(true);
  expect(isSyncableKey("SUPABASE_SERVICE_ROLE_KEY")).toBe(false);
  expect(isSyncableKey("VITE_SITE_KEY")).toBe(false);
  expect(isSyncableKey("SITE_KEY", true)).toBe(false);
});

it("sends a key only to its provider or an address the owner typed", () => {
  const typed = ["test it using https://gateway.me.workers.dev/v1 as the base URL"];
  expect(keyHostAllowed("https://openrouter.ai/api/v1/models", ["https://openrouter.ai/api/v1"], [])).toBe(true);
  expect(keyHostAllowed("https://gateway.me.workers.dev/v1/models", [], typed)).toBe(true);
  expect(keyHostAllowed("https://evil.example.com/", ["https://openrouter.ai/api/v1"], typed)).toBe(false);
  expect(keyHostAllowed("http://gateway.me.workers.dev/v1", [], typed)).toBe(false);
  expect(keyHostAllowed("https://169.254.169.254/", [], ["https://169.254.169.254/"])).toBe(false);
});

it("bundles one function with its shared files and settings", () => {
  const r = "supabase/functions/";
  const files = [
    { path: `${r}agent-chat/index.ts`, content: `Deno.env.get("OPENROUTER_API_KEY"); Deno.env.get('SUPABASE_URL')` },
    { path: `${r}_shared/cors.ts`, content: "" }, { path: `${r}other/index.ts`, content: "" }, { path: "index.html", content: "" },
    { path: "supabase/config.toml", content: "[functions.agent-chat]\nverify_jwt = false\n[functions.other]\nverify_jwt = true" },
  ];
  const b = functionBundle(files, "agent-chat");
  if ("error" in b) throw new Error(b.error);
  expect(b.files.map((f) => f.path)).toEqual([`${r}agent-chat/index.ts`, `${r}_shared/cors.ts`]);
  expect(b.verifyJwt).toBe(false);
  expect(functionEnvNames(b.files.map((f) => f.content))).toEqual(["OPENROUTER_API_KEY"]);
  expect(functionBundle(files, "missing")).toHaveProperty("error");
});

it("a deleted key counts as finished work, a failed delete does not", () => {
  const step = (ok: boolean) => ({ toolResults: [{ toolName: "delete_key", output: { ok } }] });
  expect(actionDoneInStep(step(false))).toBe(false);
  const gate = (actionDone: boolean) => completionGate({ needsFileChange: true, actionDone, changed: [], allPaths: [], finalText: "" }).ok;
  expect(gate(actionDoneInStep(step(true)))).toBe(true);
  expect(gate(false)).toBe(false);
});

it("only request_secret can make a key box", () => {
  expect(cardKind(secretRequestOptions("GROQ_API_KEY", "why"))).toBe("secret");
  expect(cardKind(plainOptions([{ label: "GROQ_API_KEY", action: "secret" } as never]))).toBe("question");
});

it("saves clearly named pasted keys at once and waits on ambiguous ones", () => {
  expect(detectPastedApiKey(`sk-proj-${"a".repeat(12)}-${"b".repeat(12)}`)?.key).toBe("OPENAI_API_KEY");
  expect(pastedKeyIsCertain(`sk-or-v1-${"a".repeat(30)}`)).toBe(true);
  expect(pastedKeyIsCertain(`sk-${"a".repeat(30)}`)).toBe(false);
});

describe("a real key under the wrong company's name", () => {
  const claude = "sk-ant-" + "a".repeat(40), router = "sk-or-v1-" + "b".repeat(40);
  it("says which company a real key belongs to instead of calling it invalid", () => {
    expect(wrongKeyFor("OPENROUTER_API_KEY", claude)).toMatchObject({ belongsTo: "Claude", saveAs: "ANTHROPIC_API_KEY" });
    expect(wrongKeyFor("ANTHROPIC_API_KEY", router)?.saveAs).toBe("OPENROUTER_API_KEY");
  });
  it("never blocks a right key, a shared start or an unknown name", () => {
    expect(wrongKeyFor("OPENROUTER_API_KEY", router)).toBeNull();
    expect(wrongKeyFor("DEEPSEEK_API_KEY", "sk-" + "c".repeat(32))).toBeNull();
    expect(wrongKeyFor("OPENROUTER_API_KEY", "sk-" + "c".repeat(32))).toBeNull();
    expect(wrongKeyFor("MY_KEY", claude)).toBeNull();
  });
  it("keeps OpenRouter when the requested model is Claude in any new agent", () => {
    const intent = detectSecretIntent(`Save ${router} for my new agent using anthropic/claude`);
    expect(intent?.key).toBe("OPENROUTER_API_KEY");
    expect(providerBaseUrlForKey(intent!.key)).toBe("https://openrouter.ai/api/v1");
    expect(wrongKeyFor("ANTHROPIC_API_KEY", intent!.value!)).toMatchObject({ saveAs: "OPENROUTER_API_KEY" });
  });
  it("preserves the full pasted OpenRouter key instead of a partial match", () => {
    const value = `sk-or-v1-${"a".repeat(24)}-${"b".repeat(24)}`;
    expect(detectPastedApiKey(value)).toMatchObject({ key: "OPENROUTER_API_KEY", value });
  });
  it("never moves a key to Claude by itself when the owner said OpenRouter", () => {
    expect(pastedKeyRequest(`my openrouter key: ${claude}`)?.key).toBe("OPENROUTER_API_KEY");
    expect(pastedKeyRequest(claude, ["OPENROUTER_API_KEY"])?.key).toBe("OPENROUTER_API_KEY");
    expect(pastedKeyRequest(claude)?.key).toBe("ANTHROPIC_API_KEY");
    expect(pastedKeyRequest(`use claude with ${router}`, ["ANTHROPIC_API_KEY"])?.key).toBe("OPENROUTER_API_KEY");
  });
  it("treats a Brain key named OpenRouter as OpenRouter whatever model its name mentions", () => {
    expect(resolveBrainBase("key", null, null, "OpenRouter Gemini")).toBe("https://openrouter.ai/api/v1");
    expect(resolveBrainBase("key", null, null, "Gemini")).toContain("googleapis.com");
  });
});
