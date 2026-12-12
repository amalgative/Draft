import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeCircle, makeLine, makeText } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { PAPER_SIZES } from "../engine/scene/layout";
import { serialize } from "./amdr";
import { applyImportedBlock, blockNameFromPath, importDrawingAsBlock } from "./blockImport";

/**
 * §7.5a's engine piece: a drawing FILE becomes a block definition.
 *
 * ⚠⚠ The opposite of `loadXref`, which reads a file into a definition too and
 * stamps `source` on it. That stamp is what makes a REFERENCE — it reloads from
 * the other file, namespaces the layers it brings, and leaves the drawing
 * depending on a path. A library symbol is copied in and stops depending on
 * where it came from.
 */

/** A file on the fake disk: a symbol drawn on its own layer. */
function symbolFile(): string {
  const d = new Drawing("sym", "door");
  d.addLayer({ ...d.layers()[0], id: "A-DOOR", name: "A-DOOR", color: "#ff0000" });
  d.addMany([
    makeLine("l1", pt(0, 0), pt(10, 0), "A-DOOR"),
    makeCircle("c1", pt(5, 0), 3, "A-DOOR"),
  ]);
  return JSON.stringify(serialize(d));
}

const readFrom = (files: Record<string, string>) => async (p: string) => files[p] ?? null;

describe("importing a drawing as a block", () => {
  it("names the definition after the FILE, without §7.5's mangling", () => {
    expect(blockNameFromPath("/w/symbols/doors/single-leaf.amdr")).toBe("single-leaf");
    // ⚠ NOT upper-cased or sanitised: `xrefPrefix` does that because the stem
    // becomes part of every layer name it mangles. Nothing is mangled here, so
    // the name is the file the drafter recognises.
    expect(blockNameFromPath("/w/Door Frame.amdr")).toBe("Door Frame");
  });

  it("⚠⚠ stamps NO source — it is a copy, not a reference", async () => {
    const got = await importDrawingAsBlock({
      path: "/w/door.amdr",
      read: readFrom({ "/w/door.amdr": symbolFile() }),
    });
    expect("failed" in got, "the file did not read").toBe(false);
    if ("failed" in got) return;
    // The single assertion that separates a library symbol from an xref. With a
    // `source` the drawing would reload from the folder and depend on it.
    expect(got.definition.source, "the symbol came in as an external reference").toBeUndefined();
    expect(got.definition.name).toBe("door");
    expect(got.definition.entities.length).toBe(2);
  });

  it("brings the LAYERS its geometry is drawn on", async () => {
    // Without them the entities name a layer the host has never heard of.
    const got = await importDrawingAsBlock({
      path: "/w/door.amdr",
      read: readFrom({ "/w/door.amdr": symbolFile() }),
    });
    if ("failed" in got) throw new Error(got.failed);
    expect(got.layers.map((l) => l.name)).toContain("A-DOOR");
  });

  it("reports a missing file rather than throwing, and NAMES it", async () => {
    // ⚠⚠ The message is asserted, not just the failure. A mutant that fed the
    // deserializer `"{}"` instead of reporting the missing file SURVIVED the
    // first version of this test: that also fails, so "did it fail" could not
    // tell the two apart. A drafter needs to know WHICH file is not there —
    // "could not read the drawing" sends them nowhere.
    const got = await importDrawingAsBlock({ path: "/w/gone.amdr", read: readFrom({}) });
    expect("failed" in got).toBe(true);
    if (!("failed" in got)) return;
    expect(got.failed, "the refusal does not name the file").toContain("gone.amdr");
  });

  it("reports unreadable content rather than throwing", async () => {
    const got = await importDrawingAsBlock({
      path: "/w/bad.amdr",
      read: readFrom({ "/w/bad.amdr": "{ not json" }),
    });
    expect("failed" in got).toBe(true);
  });

  it("⚠⚠ takes the MODEL, whichever tab the library file was saved on", async () => {
    // `deserialize` restores the saved tab and `all()` is that tab: a symbol saved
    // with its sheet open imported as the title block, not the symbol.
    const d = new Drawing("sym", "door");
    d.addMany([makeLine("l1", pt(0, 0), pt(10, 0), "0"), makeCircle("c1", pt(5, 0), 3, "0")]);
    const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(sheet.id);
    d.add(makeText("tb", pt(0, 0), "TITLE", 2.5, "0"));
    const got = await importDrawingAsBlock({
      path: "/w/door.amdr",
      read: readFrom({ "/w/door.amdr": JSON.stringify(serialize(d)) }),
    });
    if ("failed" in got) throw new Error(got.failed);
    expect(got.definition.entities.map((e) => e.id).sort()).toEqual(["c1", "l1"]);
  });
});

describe("merging an imported symbol into a host", () => {
  const importInto = async (host: Drawing) => {
    const got = await importDrawingAsBlock({
      path: "/w/door.amdr",
      read: readFrom({ "/w/door.amdr": symbolFile() }),
    });
    if ("failed" in got) throw new Error(got.failed);
    return applyImportedBlock(host, got);
  };

  it("adds the definition and its layer", async () => {
    const host = new Drawing("h", "H");
    const { id, existed } = await importInto(host);
    expect(existed).toBe(false);
    expect(host.block(id)?.name).toBe("door");
    expect(host.layers().map((l) => l.name)).toContain("A-DOOR");
  });

  it("⚠⚠ the EXISTING definition wins, and says so", async () => {
    // §7.5a's recorded rule. Silently redefining reaches every reference already
    // placed, so a drafter with twenty doors down would watch them all change.
    const host = new Drawing("h", "H");
    host.setBlock({ id: "mine", name: "door", basePoint: pt(0, 0), entities: [] });
    const { id, existed } = await importInto(host);
    expect(existed, "the import silently redefined an existing block").toBe(true);
    expect(id).toBe("mine");
    expect(host.block("mine")!.entities.length, "the existing definition was overwritten").toBe(0);
  });

  it("⚠ an existing LAYER keeps the host's own colour", async () => {
    // One level down, same rule: the host's `A-DOOR` carries the drafter's
    // colour and lineweight, and a symbol's copy of that name must not take it.
    const host = new Drawing("h", "H");
    host.addLayer({ ...host.layers()[0], id: "A-DOOR", name: "A-DOOR", color: "#00ff00" });
    await importInto(host);
    expect(host.layers().find((l) => l.name === "A-DOOR")!.color).toBe("#00ff00");
  });

  it("⚠ does not duplicate a layer whose name differs only in CASE", async () => {
    // Every lookup in this app is case-insensitive (§2.1), so two names
    // differing only in case are one name to every consumer and two to the
    // table — the fault `renameRefusal` exists to catch, one level down.
    const host = new Drawing("h", "H");
    host.addLayer({ ...host.layers()[0], id: "a-door", name: "a-door" });
    const before = host.layers().length;
    await importInto(host);
    expect(host.layers().length, "a case-variant layer was added twice").toBe(before);
  });
});
