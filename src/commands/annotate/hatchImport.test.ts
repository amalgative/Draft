import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠ Only the two IPC calls are mocked — the file picker and the read. Everything
 * else is the real command through a real `CommandSession`, so the assertions
 * are about what `HATCHIMPORT` did to a drawing rather than about a stub.
 */
let picked: string | null = null;
let contents = "";
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickFileToRead: vi.fn(async () => picked),
    readTextFile: vi.fn(async () => {
      if (contents === "THROW") throw new Error("unreadable");
      return contents;
    }),
  };
});

import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { useSettingsStore } from "../../state/settingsStore";
import { patternUnitScaleFor } from "../../engine/hatch/pattern";

/**
 * `HATCHIMPORT` (spec.md §11.6), the name chosen over `PATIMPORT` and
 * `PATTERNIMPORT`.
 *
 * ⛔⛔ **THE ASSERTION THAT WOULD HAVE FAILED BEFORE THIS COMMAND EXISTED IS
 * REACHABILITY.** `parsePat` was tested, `importPatterns` was tested, the
 * per-drawing store was tested and round-tripped, and **a drafter had no way to
 * reach any of it** — the shape this project caught four times in one day and
 * knew about in advance this time.
 */
const ANSI31_PAT = "*ANSI31, ANSI Iron, Brick, Stone masonry\n45, 0, 0, 0, 0.125";
const OFFICE_PAT = ["*AR-B816, 8x16 block", "0, 0, 0, 0, 8", "90, 0, 0, 0, 16"].join("\n");

afterEach(() => {
  picked = null;
  contents = "";
  useSettingsStore.setState({ units: { ...useSettingsStore.getState().units, baseUnit: "inches" } });
});

/** Drive the command with typed answers; hand back the drawing and the echoes. */
async function run(answers: string[], unit: "inches" | "millimeters" = "inches") {
  const d = new Drawing("d", "D");
  d.patternUnitScale = patternUnitScaleFor(unit);
  useSettingsStore.setState({ units: { ...useSettingsStore.getState().units, baseUnit: unit } });
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("annotate.hatchimport")!);
  for (let i = 0; i < 6; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  session.cancel();
  return { d, log };
}

describe("⛔⛔ a drafter can reach the parser at all", () => {
  it("⛔ the command is registered and typeable", () => {
    const def = registry.get("annotate.hatchimport");
    expect(def, "HATCHIMPORT is not in the registry, so nothing can run it").toBeDefined();
    expect(def!.aliases).toContain("hatchimport");
    expect(def!.aliases, "no shorthand — `hpi`, since `hi` is view.hide").toContain("hpi");
  });

  it("⛔ imports a pattern into the drawing and says so", async () => {
    picked = "office.pat";
    contents = OFFICE_PAT;
    const { d, log } = await run(["Inches"]);
    expect(
      d.patternDefinitions().map((p) => p.name),
      "the file was read and nothing reached the drawing",
    ).toEqual(["AR-B816"]);
    expect(log.join(" "), "the drafter was told nothing").toMatch(/1 pattern imported/);
  });

  it("⚠ a cancelled picker does nothing at all", async () => {
    picked = null;
    contents = OFFICE_PAT;
    const { d, log } = await run([]);
    expect(d.patternDefinitions()).toEqual([]);
    // ⚠ The session echoes the command NAME on start, which is its own doing and
    // not this command reporting anything — so the assertion is about the absence
    // of an import message rather than of all output.
    expect(log, "the session stopped announcing the command, so this is now vacuous").toEqual([
      "HATCHIMPORT",
    ]);
  });

  it("⚠ an unreadable file is NAMED rather than silent", async () => {
    picked = "office.pat";
    contents = "THROW";
    const { d, log } = await run([]);
    expect(d.patternDefinitions()).toEqual([]);
    expect(log.join(" ")).toMatch(/could not be read/i);
  });
});

/**
 * ⛔⛔ **THE UNIT ANSWER IS THE ONE THING THE FILE CANNOT TELL US**, so the
 * command asks — and what the drafter answers has to reach the geometry. These
 * assert the ARITHMETIC of that answer, not that a prompt appeared.
 */
describe("⛔⛔ the answered unit reaches the stored geometry", () => {
  it("⛔ an inch file into an inch drawing keeps the file's own numbers", async () => {
    picked = "acad.pat";
    contents = ANSI31_PAT;
    const { d } = await run(["Inches"], "inches");
    expect(
      d.patternDefinition("ANSI31")!.lines[0]!.deltaY,
      "0.125 in an inch drawing must stay 0.125 — the answer was ignored or inverted",
    ).toBeCloseTo(0.125, 9);
  });

  it("⛔ an inch file into a MILLIMETRE drawing scales by 25.4", async () => {
    picked = "acad.pat";
    contents = ANSI31_PAT;
    const { d } = await run(["Inches"], "millimeters");
    expect(d.patternDefinition("ANSI31")!.lines[0]!.deltaY).toBeCloseTo(3.175, 9);
  });

  it("⛔ and answering Millimeters for the same file scales the other way", async () => {
    picked = "acadiso.pat";
    contents = ANSI31_PAT;
    const { d } = await run(["Millimeters"], "inches");
    expect(
      d.patternDefinition("ANSI31")!.lines[0]!.deltaY,
      "0.125 read as millimetres on an inch drawing is 0.0049 in — if this is " +
        "0.125 the answer is being ignored",
    ).toBeCloseTo(0.125 / 25.4, 9);
  });

  /** ⚠ The default is retypeable and is what an empty answer takes. */
  it("⚠ an empty answer takes Inches, the shown default", async () => {
    picked = "acad.pat";
    contents = ANSI31_PAT;
    const { d } = await run([""], "millimeters");
    expect(d.patternDefinition("ANSI31")!.lines[0]!.deltaY).toBeCloseTo(3.175, 9);
  });
});

describe("⛔ a name the drawing already carries is kept and REPORTED", () => {
  it("⛔ says which names it kept, rather than replacing them silently", async () => {
    picked = "office.pat";
    contents = OFFICE_PAT;
    const d0 = await run(["Inches"]);
    // A second import of the same file, into a drawing that now has it.
    picked = "office.pat";
    contents = OFFICE_PAT;
    const log: string[] = [];
    const session = new CommandSession(d0.d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });
    void session.run(registry.get("annotate.hatchimport")!);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    session.submitText("Inches");
    for (let i = 0; i < 8; i++) await Promise.resolve();
    session.cancel();

    expect(d0.d.patternDefinitions(), "the second import duplicated the pattern").toHaveLength(1);
    expect(
      log.join(" "),
      "a collision happened silently — a drafter loading a newer office.pat has " +
        "to be told which definitions the drawing kept",
    ).toMatch(/AR-B816/);
  });
});

describe("⚠ what the parser could not read is reported with its line numbers", () => {
  it("⚠ names the line, because a typo on line 412 is not an unreadable file", async () => {
    picked = "office.pat";
    contents = "*GOOD, g\n0,0,0,0,1\n*BAD, b\n45,0,0,0,zero";
    const { d, log } = await run(["Inches"]);
    expect(d.patternDefinitions().map((p) => p.name)).toEqual(["GOOD"]);
    const said = log.join(" ");
    expect(said, "the bad line was not mentioned at all").toMatch(/could not be read/i);
    expect(said, "the line NUMBER is what makes the message actionable").toMatch(/\b4\b/);
  });

  it("⚠ a file with no patterns is not an error, and is not silence either", async () => {
    picked = "empty.pat";
    contents = ";; just a comment\n";
    const { d, log } = await run(["Inches"]);
    expect(d.patternDefinitions()).toEqual([]);
    expect(log.join(" ")).toMatch(/no hatch patterns/i);
  });
});
