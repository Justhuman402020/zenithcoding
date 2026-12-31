import { describe, expect, it } from "vitest";
import { freeLimitReached } from "./supabase-account.server";
const p = (status: string, orgId = "o") => ({ ref: "r", name: "n", region: "x", status, orgId });
describe("freeLimitReached", () => {
  it("stops at 2 active projects", () => expect(freeLimitReached([p("ACTIVE_HEALTHY"), p("COMING_UP")], "o")).toBe(true));
  it("ignores paused projects and other organizations", () => expect(freeLimitReached([p("ACTIVE_HEALTHY"), p("INACTIVE"), p("ACTIVE_HEALTHY", "z")], "o")).toBe(false));
});
