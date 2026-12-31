// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  deleteCustomSkill,
  exportSkillsJson,
  getProjectBrief,
  importSkillsJson,
  listCustomSkills,
  listSkills,
  saveCustomSkill,
  setProjectBrief,
  starterSkills,
} from "./skills";

beforeEach(() => {
  localStorage.clear();
});

describe("assistant skills and project briefs", () => {
  it("ships 15 built-in starter skills", () => {
    const builtIn = starterSkills();
    expect(builtIn).toHaveLength(15);
    expect(builtIn.some((s) => s.id === "builtin.visualCritic")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.renderStylist")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.cdAutoDrafter")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.planToBim")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.codeEgressAuditor")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.valueEngineer")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.openBimGatekeeper")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.fmTwinArchitect")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.visualSelfCritic")).toBe(true);
    expect(builtIn.some((s) => s.id === "builtin.projectArchitect")).toBe(true);
    expect(builtIn.every((s) => s.builtIn && s.name.length > 0 && s.prompt.length > 0)).toBe(true);
  });

  it("creates, deletes, exports, and imports custom skills cleanly", () => {
    const created = saveCustomSkill({
      name: "Roof Audit",
      description: "Check roof attachments",
      prompt: "Run bim.clash and inspect roofs.",
    });
    expect(created).not.toBeNull();
    expect(listCustomSkills()).toHaveLength(1);
    expect(listSkills()).toHaveLength(16);

    const exported = exportSkillsJson();
    expect(deleteCustomSkill(created!.id)).toBe(true);
    expect(listCustomSkills()).toHaveLength(0);
    // Built-in skills cannot be deleted
    expect(deleteCustomSkill(starterSkills()[0]!.id)).toBe(false);

    const res = importSkillsJson(exported);
    expect(res).toEqual({ ok: true, imported: 1 });
    expect(listCustomSkills().map((s) => s.name)).toEqual(["Roof Audit"]);
  });

  it("refuses malformed skill JSON safely without throwing", () => {
    expect(importSkillsJson("{not-json")).toEqual({
      ok: false,
      imported: 0,
      error: "invalid-json",
    });
    expect(importSkillsJson(JSON.stringify({ wrong: [] }))).toEqual({
      ok: false,
      imported: 0,
      error: "missing-skills-array",
    });
    expect(importSkillsJson(JSON.stringify({ skills: [{ bad: true }] }))).toEqual({
      ok: false,
      imported: 0,
      error: "no-valid-skills",
    });
  });

  it("persists and clears per-drawing project briefs", () => {
    expect(getProjectBrief("d1")).toBe("");
    setProjectBrief("d1", "Use metric mm and AIA layer names.");
    expect(getProjectBrief("d1")).toBe("Use metric mm and AIA layer names.");
    expect(getProjectBrief("d2")).toBe("");
    setProjectBrief("d1", "   ");
    expect(getProjectBrief("d1")).toBe("");
  });
});
