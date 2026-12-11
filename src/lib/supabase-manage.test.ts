import { describe, expect, it } from "vitest";
import { manageBlocked } from "./integration-tools.server";
describe("manageBlocked", () => {
  it("hides keys and secrets", () => { expect(manageBlocked("GET", "api-keys?reveal=true")).toBeTruthy(); expect(manageBlocked("GET", "secrets")).toBeTruthy(); });
  it("refuses deleting the whole project", () => expect(manageBlocked("DELETE", "")).toBeTruthy());
  it("allows normal settings", () => { expect(manageBlocked("GET", "config/auth")).toBeNull(); expect(manageBlocked("PATCH", "config/auth")).toBeNull(); });
});
