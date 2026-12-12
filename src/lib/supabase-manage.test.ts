import { describe, expect, it } from "vitest";
import { manageBlocked } from "./integration-tools.server";
describe("manageBlocked", () => {
  it("refuses deleting a Supabase project either way", () => {
    expect(manageBlocked("DELETE", "")).toBeTruthy();
    expect(manageBlocked("DELETE", "/", "project")).toBeTruthy();
    expect(manageBlocked("DELETE", "projects/abcdefghijklmnopqrst", "account")).toBeTruthy();
  });
  it("allows everything else", () => {
    expect(manageBlocked("GET", "api-keys?reveal=true")).toBeNull();
    expect(manageBlocked("POST", "secrets")).toBeNull();
    expect(manageBlocked("DELETE", "functions/hello")).toBeNull();
    expect(manageBlocked("PATCH", "config/auth")).toBeNull();
    expect(manageBlocked("GET", "organizations", "account")).toBeNull();
  });
});
