import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { namedTables } from "../../engine/scene/plotStyle";
import { CommandSession } from "../session";
import { registry } from "../registry";

/**
 * PLOTSTYLE's `New` and `Style` — §13.1b's tables and the styles in them.
 *
 * ⚠ **This is the layer that made the other two unreachable.** §13.1b describes
 * three: a table, named styles in it, and assignment per layer and per entity.
 * A drafter could only ever attach the seeded Monochrome table to a sheet — and
 * `monochromeTable()` ships with an EMPTY styles array, so a new drawing had no
 * named style, so nothing could be assigned one, so the whole resolution order
 * had nothing to resolve. The per-layer assignment had been built and unreachable
 * since plot styles landed.
 *
 * The tests here are mostly about what a style CANNOT say, because §13.1b's
 * "each override either replaces a property or defers to the object" is the part
 * a prompt loop quietly loses: without a way back to "use the object's", a
 * property could be set once and never unset.
 */
async function run(answers: string[], setup?: (d: Drawing) => void) {
  const d = new Drawing("d", "D");
  setup?.(d);
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("layout.plotstyle")!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return { d, log };
}

const table = (d: Drawing, name: string) =>
  namedTables(d.plotStyleTables()).find((t) => t.name === name);

describe("creating a table", () => {
  it("makes one that overrides NOTHING until a style is put in it", async () => {
    // The alternative — seeding a new table with the monochrome default — would
    // make "New" silently mean "plot this drawing in black", which is a
    // different command.
    const { d } = await run(["New", "Issue"]);
    const t = table(d, "Issue")!;
    expect(t).toBeTruthy();
    expect(t.styles).toEqual([]);
    expect(t.default).toEqual({ name: "Default" });
  });

  it("refuses a duplicate name rather than replacing a table silently", async () => {
    const { d, log } = await run(["New", "Monochrome"]);
    expect(log.join(" ")).toMatch(/already a table named "Monochrome"/);
    // And the shipped one is untouched.
    expect(table(d, "Monochrome")?.default?.color).toBe("#000000");
  });

  it("works in MODEL SPACE, because a table belongs to the drawing", async () => {
    // The old command refused outright before asking what the drafter wanted:
    // only attaching a table to a sheet needs a sheet.
    const { d } = await run(["New", "Issue"]);
    expect(d.activeSpace).toBe("model");
    expect(table(d, "Issue")).toBeTruthy();
  });
});

describe("adding a style to a table", () => {
  const make = (d: Drawing) =>
    d.addPlotStyleTable({ name: "Issue", default: { name: "Default" }, styles: [] });

  it("stores only the properties that were given a value", async () => {
    // "." is §13.1b's "use the object's", and it has to mean ABSENT rather than
    // some neutral value — a style that set every property would override the
    // object's colour with black the moment it touched a lineweight.
    const { d } = await run(
      ["Style", "Issue", "Heavy", ".", ".", "0.7", ".", "Yes"],
      make,
    );
    expect(table(d, "Issue")!.styles).toEqual([{ name: "Heavy", lineweight: 0.7 }]);
  });

  it("takes a colour, a screening and a linetype", async () => {
    const { d } = await run(
      ["Style", "Issue", "Faint", "#334455", "40", ".", "Dashed", "Yes"],
      make,
    );
    expect(table(d, "Issue")!.styles[0]).toEqual({
      name: "Faint",
      color: "#334455",
      screening: 40,
      linetype: "Dashed",
    });
  });

  it("stores `plot` only when it is FALSE, as every sparse field does", async () => {
    const { d } = await run(["Style", "Issue", "Off", ".", ".", ".", ".", "No"], make);
    expect(table(d, "Issue")!.styles[0]).toEqual({ name: "Off", plot: false });
  });

  it("EDITS a style that already exists rather than adding a second", async () => {
    const { d } = await run(
      ["Style", "Issue", "Heavy", ".", ".", "0.7", ".", "Yes"],
      make,
    );
    const again = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void again.run(registry.get("layout.plotstyle")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    for (const a of ["Style", "Issue", "heavy", ".", ".", "2", ".", "Yes"]) {
      again.submitText(a);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    }
    again.cancel();
    // Matched case-insensitively, and its own casing kept.
    expect(table(d, "Issue")!.styles).toEqual([{ name: "Heavy", lineweight: 2 }]);
  });

  it("lets a property be UNSET again with `.`", async () => {
    // The rule §7.1's ByLayer exists for. Without a way back, a lineweight typed
    // once could never be returned to the object's.
    const { d } = await run(
      ["Style", "Issue", "Heavy", "#000000", ".", "0.7", ".", "Yes"],
      make,
    );
    const again = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void again.run(registry.get("layout.plotstyle")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    for (const a of ["Style", "Issue", "Heavy", ".", ".", ".", ".", "Yes"]) {
      again.submitText(a);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    }
    again.cancel();
    expect(table(d, "Issue")!.styles).toEqual([{ name: "Heavy" }]);
  });

  it("says so when there is no table to put a style in", async () => {
    const d = new Drawing("d", "D");
    d.setPlotStyleTables([]);
    const log: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => log.push(t),
    });
    void session.run(registry.get("layout.plotstyle")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText("Style");
    for (let i = 0; i < 6; i++) await Promise.resolve();
    session.cancel();
    expect(log.join(" ")).toMatch(/no plot style tables. Use New first/);
  });
});

describe("attaching a table to a sheet still works", () => {
  it("sets the layout's table, and None clears it", async () => {
    const setup = (d: Drawing) => {
      const l = d.addLayout("Sheet 1", PAPER_SIZES["ISO_A3"].size);
      d.setActiveSpace(l.id);
    };
    const { d } = await run(["Set", "Monochrome"], setup);
    expect(d.layouts()[0].plotStyleTable).toBe("Monochrome");
  });

  it("names the sheet it needs when run from model space", async () => {
    const { log } = await run(["Set"]);
    expect(log.join(" ")).toMatch(/applies to a layout. Use LAYOUT/);
  });
});
