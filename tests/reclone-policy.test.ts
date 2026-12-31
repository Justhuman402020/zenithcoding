import { describe, it, expect } from "vitest";
import { classifyLogin, normalizeSiteUrl, redactText, referencePath, sameSite, scrubHtml, unsafeLink, reclonePlanPrompt, redactHint } from "../src/lib/reclone-policy";

const f = (kind: "email" | "password" | "code" | "username" | "text") => ({ ref: kind, kind, label: kind });
const probe = { fields: [], captcha: false, signOutVisible: false, urlChanged: false };

describe("website address", () => {
  it("adds https and rejects private addresses", () => {
    expect(normalizeSiteUrl("example.com")).toMatchObject({ ok: true, url: "https://example.com/", base: "example.com" });
    expect(normalizeSiteUrl("http://localhost:3000").ok).toBe(false);
    expect(normalizeSiteUrl("https://192.168.1.4").ok).toBe(false);
  });
  it("treats www and subdomains as the same site, others not", () => {
    expect(sameSite("https://www.example.com/a", "example.com")).toBe(true);
    expect(sameSite("https://app.example.com", "example.com")).toBe(true);
    expect(sameSite("https://example.com.evil.io", "example.com")).toBe(false);
  });
  it("never follows links that could change the site", () => {
    expect(unsafeLink("https://example.com/logout")).toBe(true);
    expect(unsafeLink("https://example.com/account/delete?id=1")).toBe(true);
    expect(unsafeLink("https://example.com/dashboard")).toBe(false);
  });
});

describe("login outcome", () => {
  it("stops at a CAPTCHA", () => expect(classifyLogin({ ...probe, captcha: true }, ["email", "password"]).state).toBe("blocked"));
  it("asks for a verification code when the site wants one", () => {
    expect(classifyLogin({ ...probe, fields: [f("code")], hint: "We sent a code to john@site.com" }, ["email", "password"])).toEqual({ state: "needs_code", hint: "We sent a code to j•••@site.com" });
  });
  it("reports a rejected code instead of asking again silently", () => expect(classifyLogin({ ...probe, fields: [f("code")] }, ["code"]).state).toBe("failed"));
  it("reports wrong passwords", () => expect(classifyLogin({ ...probe, fields: [f("email"), f("password")], alert: "Wrong password" }, ["email", "password"])).toEqual({ state: "failed", reason: "Wrong password" }));
  it("asks for the next step of an email-first form", () => expect(classifyLogin({ ...probe, fields: [f("password")] }, ["email"]).state).toBe("needs_login"));
  it("needs page evidence to claim success", () => {
    expect(classifyLogin({ ...probe, signOutVisible: true }, ["email", "password"]).state).toBe("logged_in");
    expect(classifyLogin(probe, ["email", "password"]).state).toBe("failed");
  });
});

describe("privacy", () => {
  it("redacts emails, tokens and numbers", () => {
    expect(redactText("mail a@b.co token eyJabc.def.ghi call +1 415 555 0100")).toBe("mail [email] token [redacted] call [number]");
    expect(redactHint("sent to +1 415 555 0123")).toBe("sent to +• ••• ••• ••23");
  });
  it("scrubs hidden form values from stored pages", () => {
    expect(scrubHtml('<input type="hidden" name="csrf" value="secret123">')).toBe('<input type="hidden" name="csrf" value="">');
  });
  it("plan prompt never carries login details and stays plan-only", () => {
    const p = reclonePlanPrompt("https://example.com", { pages: [{ url: "https://example.com/", title: "Home", text: "Hi me@x.com" }], items: [], failed: [], skipped: [] });
    expect(p.startsWith("PLAN ONLY.")).toBe(true);
    expect(p).not.toContain("me@x.com");
  });
  it("keeps captured files inside the reference folder", () => {
    expect(referencePath({ kind: "asset", url: "https://cdn.x.com/a/../../b.png", type: "image" }, 1)).toBe("reclone-reference/assets/cdn.x.com/b.png");
    expect(referencePath({ kind: "page", url: "https://x.com/", type: "document" }, 0)).toBe("reclone-reference/pages/000-home.html");
  });
});
