import { it, expect, describe } from "vitest";
import { findSkill, activeSkillSection } from "../src/lib/brain-skills";
const cmds = ["spec","plan","build","test","review","simplify","ship"];
const notes = cmds.map((c) => ({ purpose: `Skill /${c}: x`, body: `body ${c}` }));
it("each of the seven commands finds its note", () => {
  for (const c of cmds) expect(findSkill(`/${c} do it`, notes)?.body).toBe(`body ${c}`);
});
it("/specs does not match /spec", () => expect(findSkill("/specs x", notes)).toBeNull());
it("plain text activates nothing", () => expect(activeSkillSection("add a form", notes)).toBe(""));
import { listSkills } from "../src/lib/brain-skills";
describe("slash skill menu", () => {
  it("lists every Brain skill note, ignoring regular notes", () => {
    const s = listSkills([{ purpose: "Skill /spec: write a spec first", body: "x" }, { purpose: "How to handle sql", body: "y" }, { purpose: "Skill /ship: release", body: "z" }]);
    expect(s.map((k) => k.command)).toEqual(["spec", "ship", "plan", "build", "test", "review", "simplify"]);
  });
});

import { commandMode, slashCommand } from "../src/lib/brain-skills";
it("standard commands are available without saved Brain notes", () => {
  expect(listSkills([]).map((item) => item.command)).toEqual(["spec", "plan", "build", "test", "review", "simplify"]);
  expect(activeSkillSection("/plan add a form", [])).toContain("Do not edit files or publish");
});
it("preserves owner-authored command instructions", () => {
  expect(findSkill("/plan form", [{ purpose: "Skill /plan: owner plan", body: "Owner custom instructions" }])?.body).toBe("Owner custom instructions");
});
it("matches whole slash commands and not command prefixes", () => {
  expect(slashCommand("/plan: hi")).toBeNull();
  expect(findSkill("/planner hi", [])).toBeNull();
});
it("planning and review commands remain read-only modes", () => {
  expect(commandMode("/plan new page", "build")).toBe("plan");
  expect(commandMode("/review styles", "image")).toBe("plan");
  expect(commandMode("/build new page", "plan")).toBe("build");
  expect(commandMode("new page", "image")).toBe("image");
});
