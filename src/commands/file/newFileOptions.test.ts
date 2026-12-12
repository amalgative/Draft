import { describe, expect, it } from "vitest";
import {
  DEFAULT_BRANCH,
  branchFor,
  defaultNewFileOptions,
  describeNewFile,
  newFileProblem,
  unitsFor,
} from "./newFileOptions";
import { DEFAULT_UNITS } from "../../engine/units/units";

/**
 * New File's answers, and what each one means.
 *
 * ⚠ Every rule here is a judgement that is wrong in a way nobody notices for a
 * week — a drawing set up in the wrong units, a tag that silently did not take,
 * a branch named something a merge cannot key on.
 */

const opts = (over: Partial<ReturnType<typeof defaultNewFileOptions>> = {}) => ({
  ...defaultNewFileOptions(),
  ...over,
});

describe("what the form starts with", () => {
  it("⚠ is the app's OWN defaults, so Create with no changes makes the usual drawing", () => {
    // If these drifted from `DEFAULT_UNITS`, opening New File and pressing
    // Create would quietly produce a different drawing from the one Draft opens
    // with — and nothing would say so.
    const d = defaultNewFileOptions();
    expect(d.lengthType).toBe(DEFAULT_UNITS.lengthType);
    expect(d.baseUnit).toBe(DEFAULT_UNITS.baseUnit);
    expect(d.templatePath).toBeNull();
    expect(newFileProblem(d)).toBeNull();
  });
});

describe("what is refused, and refused BEFORE anything is made", () => {
  it("rejects an author tag §18.2 cannot use", () => {
    expect(newFileProblem(opts({ authorTag: "A" }))).toMatch(/author tag/i);
    expect(newFileProblem(opts({ authorTag: "waytoolongtag" }))).toMatch(/author tag/i);
    expect(newFileProblem(opts({ authorTag: "ab_cd" }))).toMatch(/author tag/i);
  });

  it("accepts a valid tag, and an empty one meaning 'mint one'", () => {
    expect(newFileProblem(opts({ authorTag: "lr" }))).toBeNull();
    expect(newFileProblem(opts({ authorTag: "alice01" }))).toBeNull();
    expect(newFileProblem(opts({ authorTag: "" }))).toBeNull();
  });

  it("⚠ rejects a branch name with a trailing space", () => {
    // The one that hurts: §18.3 keys name tables by NAME, so "main " and "main"
    // are two branches that look identical in every list a drafter reads.
    expect(newFileProblem(opts({ branchName: "main " }))).toMatch(/space/i);
    expect(newFileProblem(opts({ branchName: " main" }))).toMatch(/space/i);
  });

  it("rejects a slash in a branch name", () => {
    expect(newFileProblem(opts({ branchName: "issue/12" }))).toMatch(/slash/i);
  });

  it("rejects a padded version name for the same reason", () => {
    expect(newFileProblem(opts({ firstVersion: "issued " }))).toMatch(/space/i);
  });
});

describe("what the answers mean", () => {
  it("an empty branch is the trunk, not an empty-named branch", () => {
    expect(branchFor(opts())).toBe(DEFAULT_BRANCH);
    expect(branchFor(opts({ branchName: "   " }))).toBe(DEFAULT_BRANCH);
    expect(branchFor(opts({ branchName: "wip" }))).toBe("wip");
  });

  it("units are the app's defaults with the two chosen fields over them", () => {
    // Not a fresh object: everything New File does NOT ask about — angle format,
    // decimal places, fraction denominator — must stay as Draft ships it.
    const u = unitsFor(opts({ lengthType: "architectural", baseUnit: "feet" }));
    expect(u.lengthType).toBe("architectural");
    expect(u.baseUnit).toBe("feet");
    expect(u.angleType).toBe(DEFAULT_UNITS.angleType);
    expect(u.fractionDenominator).toBe(DEFAULT_UNITS.fractionDenominator);
  });
});

describe("the summary a drafter reads before pressing Create", () => {
  it("⚠ names the TEMPLATE when there is one", () => {
    // The choice most likely to have been made by accident: every other field
    // shows its value, and "no template" looks like "a template I forgot".
    expect(describeNewFile(opts({ templatePath: "/t/office.amdt" }))).toContain("office.amdt");
    expect(describeNewFile(opts())).toContain("blank");
  });

  it("says the branch, and the tag and mark only when set", () => {
    const plain = describeNewFile(opts());
    expect(plain).toContain(`on ${DEFAULT_BRANCH}`);
    expect(plain).not.toMatch(/ as /);
    expect(plain).not.toContain("marked");

    const full = describeNewFile(opts({ authorTag: "lr", firstVersion: "issued", branchName: "wip" }));
    expect(full).toContain("on wip");
    expect(full).toContain("as lr");
    expect(full).toContain('marked "issued"');
  });
});
