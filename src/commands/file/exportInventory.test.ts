import { describe, expect, it } from "vitest";
import { registry } from "../registry";
import { SAVE_FORMATS } from "./saveFormats";
import { EXPORT_TARGETS } from "./transferCommands";

/**
 * ⛔⛔ **THREE INVENTORIES OF "WHAT DRAFT CAN WRITE", AND NOTHING COMPARED THEM.**
 *
 * `SAVE_FORMATS` held DXF, STL and OBJ. `EXPORT` held a keyword list — `["DXF",
 * "STL", "OBJ", "PDF"]` — and, beside it, a second map from those keywords to
 * command ids. Adding a writer meant remembering all three, and they already
 * disagreed about **PDF**, with the reason for the disagreement recorded in only
 * one of them.
 *
 * ⚠⚠ It is the shape found in `OPEN` the same night, one door over: *two lists
 * that must agree, and a fix that repairs one instance leaves the next.* So
 * `EXPORT_TARGETS` is DERIVED from `SAVE_FORMATS`, and this asserts the two
 * things a derivation cannot check about itself — that the command ids it names
 * are real, and that the one deliberate addition stays one.
 */

const fromSaveFormats = new Set(SAVE_FORMATS.map((f) => f.extension.toUpperCase()));

describe("⛔ one inventory of what Draft can write", () => {
  it("the tables are not empty — the control", () => {
    // Without this an empty SAVE_FORMATS would make every case below vacuous:
    // nothing to route, nothing to resolve, nothing to disagree.
    expect(SAVE_FORMATS.length).toBeGreaterThan(2);
    expect(Object.keys(EXPORT_TARGETS).length).toBeGreaterThan(SAVE_FORMATS.length - 1);
    expect(registry.all().length).toBeGreaterThan(200);
  });

  /**
   * ⛔⛔ **A command id that does not resolve.** `delegate` answers
   * `transfer.refuse.notBuilt` for one — so a typo here is a format that offers
   * itself in the prompt and then refuses, and nothing would say so until a
   * drafter picked it.
   */
  it.each(SAVE_FORMATS.map((f) => [f.label, f.command] as const))(
    "⛔⛔ %s names a command that exists: %s",
    (_label, id) => {
      expect(registry.get(id), `${id} is not a registered command`).toBeDefined();
    },
  );

  it.each(Object.entries(EXPORT_TARGETS))("⛔ EXPORT's %s routes to a real command (%s)", (_k, id) => {
    expect(registry.get(id), `${id} is not a registered command`).toBeDefined();
  });

  /**
   * ⛔⛔ **Every save format is reachable from EXPORT.** This is the direction
   * that was manual: adding a writer to `SAVE_FORMATS` used to leave EXPORT's
   * keyword list behind, so the format existed in Save As and could not be
   * NAMED — which §11.1 requires.
   */
  it.each([...fromSaveFormats])("⛔ %s is offered by EXPORT", (ext) => {
    expect(EXPORT_TARGETS[ext], `${ext} can be saved but not exported by name`).toBeDefined();
  });

  /**
   * ⛔⛔ **The other direction, and the reason this is a guard rather than a
   * derivation alone.** PDF is a DELIBERATE addition: §13.1a's plot IS the PDF
   * exporter, and it is absent from `SAVE_FORMATS` because a PDF needs a paper
   * size and a scale that the Save As chooser cannot ask for. **One such
   * exception is a decision; a second added quietly is the old defect back**, so
   * the set is pinned rather than merely allowed to be non-empty.
   */
  it("⛔⛔ PDF is the ONLY thing EXPORT offers that Save As does not", () => {
    const extra = Object.keys(EXPORT_TARGETS).filter((k) => !fromSaveFormats.has(k));
    expect(
      extra,
      "EXPORT offers something Save As cannot write. If that is deliberate, say why " +
        "beside EXPORT_TARGETS and add it here; if not, it belongs in SAVE_FORMATS:\n  " +
        extra.join(", "),
    ).toEqual(["PDF"]);
    expect(EXPORT_TARGETS.PDF, "PDF must route to the plot, not to a second writer").toBe(
      "layout.plot",
    );
  });

  /** ⚠ And the ids are distinct: two formats sharing one command is a copy-paste. */
  it("⚠ no two formats share a command", () => {
    const ids = SAVE_FORMATS.map((f) => f.command);
    expect(new Set(ids).size, `duplicate command ids: ${ids.join(", ")}`).toBe(ids.length);
  });
});
