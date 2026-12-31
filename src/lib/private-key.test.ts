import { describe, expect, it } from "vitest";
import { isPrivateKey } from "./project-backend.server";
const jwt = (role: string) => `x.${btoa(JSON.stringify({ role }))}.y`;
describe("isPrivateKey", () => {
  it("blocks service_role and secret keys", () => { expect(isPrivateKey(jwt("service_role"))).toBe(true); expect(isPrivateKey("sb_secret_abc")).toBe(true); });
  it("allows anon and publishable keys", () => { expect(isPrivateKey(jwt("anon"))).toBe(false); expect(isPrivateKey("sb_publishable_abc")).toBe(false); });
});
