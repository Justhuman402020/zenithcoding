import { describe, expect, it } from "vitest";
import { draftAction } from "./draft-handover";

const d = (content: string, fromDevice = "phone") => ({ content, attachments: [], fromDevice, updatedAt: "t1" });

describe("draft hand-over", () => {
  it("fills an empty box on another device", () => expect(draftAction("", d("build it"), "pc", null)).toBe("fill"));
  it("offers instead of overwriting typed text", () => expect(draftAction("mine", d("build it"), "pc", null)).toBe("offer"));
  it("does not echo back to the sending device", () => expect(draftAction("", d("build it", "pc"), "pc", null)).toBe("ignore"));
  it("nothing after the draft is cleared by a send", () => expect(draftAction("", null, "pc", null)).toBe("ignore"));
  it("a dismissed draft stays dismissed", () => expect(draftAction("", d("build it"), "pc", "t1")).toBe("ignore"));
});
