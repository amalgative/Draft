import { describe, expect, it, vi } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type EntityId } from "../engine/scene/entity";
import type { BlockDefinition } from "../engine/scene/block";
import { isAbsoluteReference, packageDrawing, wrap } from "./transmittal";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * §13.4's ETRANSMIT, package half.
 *
 * ⚠⚠ **The archive is STORED, so every assertion here can read the payload
 * straight out of the bytes** — the manifest included. A test that had to
 * decompress to check its own output would be the thing `zipStore`'s header
 * argues against, one layer up.
 */

let n = 0;
const nextId = () => `t${++n}` as EntityId;
const enc = new TextEncoder();
const text = (z: Uint8Array): string => new TextDecoder().decode(z);
const has = (z: Uint8Array, s: string): boolean => text(z).includes(s);

const xref = (name: string, path: string, loaded = true, problem?: string): BlockDefinition =>
  ({
    id: name,
    name,
    basePoint: { x: 0, y: 0 },
    entities: [],
    source: { path, mode: "attach", status: loaded ? "loaded" : "unresolved", ...(problem ? { problem } : {}) },
  }) as unknown as BlockDefinition;

const underlay = (path: string): Entity =>
  ({
    id: nextId(),
    type: "underlay",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    source: { path, page: 1, kind: "pdf" },
    at: { x: 0, y: 0 },
    rotation: 0,
    scale: 1,
    fade: 50,
    size: { width: 100, height: 100 },
  }) as unknown as Entity;

const DWG = { name: "basement.dwg", bytes: enc.encode("AC1032 the drawing itself") };
const reads = (files: Record<string, string>) =>
  vi.fn(async (p: string) => {
    const hit = files[p];
    if (hit === undefined) throw new Error("no such file or directory");
    return enc.encode(hit);
  });
const pack = (drawing: Drawing, files: Record<string, string>) =>
  packageDrawing({ drawing, title: drawing.name, drawingFile: DWG, read: reads(files), at: new Date(2026, 8, 5) });

describe("⛔⛔ a reference that cannot be found does NOT fail the archive", () => {
  it("⛔⛔ the drawing is packaged anyway, and the missing file is NAMED", () => {
    /**
     * ⚠⚠ The constraint this half exists to hold. Refusing to package until
     * everything resolves fails exactly the drafter who needs the command most:
     * the one whose drawing is already broken and who is trying to send it to
     * somebody who can look at it.
     */
    const d = new Drawing("e", "Basement");
    d.setBlock(xref("M", "../4000 masonry/4000-001 MASONRY.dwg", false, "not found"));
    return pack(d, {}).then((t) => {
      expect(has(t.zip, "AC1032 the drawing itself")).toBe(true);
      expect(t.missing.map((m) => m.path)).toEqual(["../4000 masonry/4000-001 MASONRY.dwg"]);
      expect(has(t.zip, "MISSING - NOT IN THIS ARCHIVE")).toBe(true);
      expect(has(t.zip, "4000-001 MASONRY.dwg")).toBe(true);
    });
  });

  it("⛔ a reader that THROWS is caught, not propagated", async () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("M", "gone.dwg"));
    const t = await packageDrawing({
      drawing: d,
      title: d.name,
      drawingFile: DWG,
      read: async () => {
        throw new Error("EACCES: permission denied");
      },
    });
    expect(t.missing).toHaveLength(1);
    // ⚠ The real reason reaches the recipient rather than a generic "not found":
    // "permission denied" and "no such file" are different repairs.
    expect(t.missing[0].problem).toContain("permission denied");
    expect(has(t.zip, "permission denied")).toBe(true);
  });

  it("⚠ and the ones that DID resolve are still packaged alongside it", async () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("OK", "site.dwg"));
    d.setBlock(xref("GONE", "missing.dwg", false));
    const t = await pack(d, { "site.dwg": "the site plan" });
    expect(has(t.zip, "the site plan")).toBe(true);
    expect(t.files.filter((f) => f.status === "packaged")).toHaveLength(1);
    expect(t.missing).toHaveLength(1);
  });
});

describe("⚠⚠ packaged and STILL broken — the state an absolute path forces", () => {
  it("⚠⚠ 6200-004's real absolute references are reported, though the bytes are in", async () => {
    /**
     * ⚠ Measured, not invented: two of that drawing's five references are
     * written to a mapped drive. **Packaging cannot redirect a path baked into
     * the file**, and `src/io/` is entirely import — there is no DWG writer
     * here to rewrite it with. So it is named.
     */
    const d = new Drawing("e", "6200-004");
    d.setBlock(xref("A200", "P:\\fenwick\\architecture\\A200-PLAN-FENWICK.dwg"));
    const t = await pack(d, { "P:\\fenwick\\architecture\\A200-PLAN-FENWICK.dwg": "plan bytes" });
    expect(has(t.zip, "plan bytes")).toBe(true); // it IS in the archive
    expect(t.missing).toEqual([]); // and it is NOT missing
    expect(t.unresolvable.map((f) => f.path)).toEqual([
      "P:\\fenwick\\architecture\\A200-PLAN-FENWICK.dwg",
    ]);
    expect(has(t.zip, "WILL NOT RESOLVE EVEN THOUGH THEY ARE HERE")).toBe(true);
  });

  it("⚠ a relative reference is NOT flagged — the flag would be meaningless if everything got it", async () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("M", "../4000 masonry/M.dwg"));
    const t = await pack(d, { "../4000 masonry/M.dwg": "x" });
    expect(t.unresolvable).toEqual([]);
    expect(t.files[0].status).toBe("packaged");
  });

  it("⚠ drive letters, UNC shares and POSIX roots all count as absolute", () => {
    expect(isAbsoluteReference("P:\\fenwick\\x.dwg")).toBe(true);
    expect(isAbsoluteReference("C:/plans/x.dwg")).toBe(true);
    expect(isAbsoluteReference("\\\\server\\share\\x.dwg")).toBe(true);
    expect(isAbsoluteReference("/home/me/x.dwg")).toBe(true);
    expect(isAbsoluteReference("../shops/x.dwg")).toBe(false);
    expect(isAbsoluteReference("x.dwg")).toBe(false);
  });
});

describe("⚠⚠ the manifest, which is written for the RECIPIENT", () => {
  it("⚠⚠ it is IN the archive, because that is the only place they can read it", async () => {
    const d = new Drawing("e", "Basement");
    const t = await pack(d, {});
    expect(has(t.zip, "TRANSMITTAL.txt")).toBe(true);
    expect(has(t.zip, "Transmittal for: Basement")).toBe(true);
    expect(has(t.zip, "Drawing: basement.dwg")).toBe(true);
  });

  it("⚠⚠ it warns that the flat layout leaves references pointing at the old paths", async () => {
    /**
     * ⚠ A relative reference cannot be a zip entry — a leading `..` is what
     * makes an archive dangerous and extractors refuse it. So flat is the only
     * option, and the consequence is **stated rather than hidden**.
     */
    const d = new Drawing("e", "E");
    d.setBlock(xref("M", "../m/M.dwg"));
    const t = await pack(d, { "../m/M.dwg": "x" });
    expect(has(t.zip, "still refers to its ORIGINAL locations")).toBe(true);
    expect(has(t.zip, "STORED, not compressed")).toBe(true);
  });

  it("⚠ a drawing that needs nothing says so, rather than printing an empty list", async () => {
    const t = await pack(new Drawing("e", "E"), {});
    expect(has(t.zip, "this drawing depends on no other file")).toBe(true);
    expect(has(t.zip, "Nothing is missing")).toBe(true);
  });

  it("⚠⚠ it renders in the SENDER's language — the only locale anything knows", async () => {
    /**
     * ⚠⚠ **This test replaced one asserting the manifest was plain ASCII**, and
     * the reason is the ruling rather than a bug: *audience and language are
     * different axes, and hardcoded English is not neutral — it is English.*
     * An ASCII exemption reads as a decision not to translate; it was really a
     * decision to translate into English and stop.
     *
     * ⚠ We cannot know the RECIPIENT's locale and neither can other CAD
     * programs, whose own eTransmit reports render in the sender's. **Rendering in
     * the sender's is the only arrangement that gives a French drafter any way to
     * hand a French colleague something they can read** — hardcoding gives them no
     * control at all, and the drafter is the one person in this transaction who
     * sees the manifest before it goes.
     */
    setLanguageSource(() => "fr-FR");
    try {
      const d = new Drawing("e", "E");
      d.setBlock(xref("M", "gone.dwg", false));
      const t = await pack(d, {});
      expect(has(t.zip, "Cette archive est STOCKÉE")).toBe(true);
      expect(has(t.zip, "MANQUANTS")).toBe(true);
      // ⚠ The control: the English is GONE, not merely joined by French.
      expect(has(t.zip, "This archive is STORED")).toBe(false);
    } finally {
      resetLanguageSource();
    }
  });

  it("⚠ the writer wraps, because a translated paragraph does not break where English does", () => {
    /**
     * ⚠⚠ The catalogue holds whole PARAGRAPHS and the line breaks are made
     * here. The four lines the flat-path explanation used to occupy were
     * layout, not meaning — so they became one key, and this is what keeps the
     * output readable once a translation makes it a different length.
     */
    const lines = wrap(
      "All files are at the top level of the archive, because a reference written " +
        "as ..\\folder\\file.dwg cannot be stored as a path in a zip.",
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(72);
    // ⚠ Nothing is lost or duplicated in the breaking.
    expect(lines.join(" ").split(/\s+/).length).toBe(
      "All files are at the top level of the archive, because a reference written as ..\\folder\\file.dwg cannot be stored as a path in a zip."
        .split(/\s+/).length,
    );
  });

  it("⚠⚠ a long PATH is never broken across lines — a broken path is unsearchable", () => {
    const long = "P:\\fenwick\\architecture\\07 shops\\3500 rammed earth\\3500-001-RE-very-long.dwg";
    expect(wrap(`See ${long.replace(/ /g, "-")} for details`)).toContain(long.replace(/ /g, "-"));
  });

  it("⚠ every kind reaches the manifest, not only xrefs", async () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("S", "site.dwg"));
    d.setImageDef({ id: "i", path: "north.jpg", size: { width: 8, height: 8 }, loaded: true });
    d.addMany([underlay("A-101.pdf")]);
    const t = await pack(d, { "site.dwg": "s", "north.jpg": "j", "A-101.pdf": "p" });
    expect(t.files).toHaveLength(3);
    for (const k of ["xref", "image", "underlay"]) expect(has(t.zip, k)).toBe(true);
  });
});

describe("⚠⚠ names inside the archive", () => {
  it("⚠⚠ two references with ONE basename do not collide into one entry", async () => {
    /**
     * ⚠ `zipStore` refuses duplicates rather than letting one silently replace
     * the other, so they must be separated HERE — where the original paths are
     * still in hand to put in the manifest.
     */
    const d = new Drawing("e", "E");
    d.setBlock(xref("A", "site/plan.dwg"));
    d.setBlock(xref("B", "old/plan.dwg"));
    const t = await pack(d, { "site/plan.dwg": "the new one", "old/plan.dwg": "the old one" });
    expect(t.files.map((f) => f.name)).toEqual(["plan.dwg", "plan (2).dwg"]);
    // ⚠⚠ Both sets of bytes are actually there — the point of not colliding.
    expect(has(t.zip, "the new one")).toBe(true);
    expect(has(t.zip, "the old one")).toBe(true);
    // ⚠ And the manifest maps each back to where it came from.
    expect(has(t.zip, "site/plan.dwg")).toBe(true);
    expect(has(t.zip, "old/plan.dwg")).toBe(true);
  });

  it("⚠ a dependency whose basename is the DRAWING's is renamed too", async () => {
    const d = new Drawing("e", "E");
    d.setBlock(xref("SELF", "backup/basement.dwg"));
    const t = await pack(d, { "backup/basement.dwg": "the backup" });
    expect(t.files[0].name).toBe("basement (2).dwg");
    expect(has(t.zip, "AC1032 the drawing itself")).toBe(true);
    expect(has(t.zip, "the backup")).toBe(true);
  });

  it("⚠ the drawing itself is stored by BASENAME, not by whatever path it came from", async () => {
    const d = new Drawing("e", "E");
    const t = await packageDrawing({
      drawing: d,
      title: d.name,
      drawingFile: { name: "/home/me/plans/basement.dwg", bytes: enc.encode("x") },
      read: reads({}),
    });
    expect(has(t.zip, "Drawing: basement.dwg")).toBe(true);
    expect(has(t.zip, "/home/me/plans/basement.dwg")).toBe(false);
  });
});

describe("⚠ one file used ten times is read ONCE", () => {
  it("⚠⚠ ten placements of a scan are one entry and one read", async () => {
    const d = new Drawing("e", "E");
    for (let i = 0; i < 10; i++) d.addMany([underlay("A-101.pdf")]);
    const read = reads({ "A-101.pdf": "the sheet" });
    const t = await packageDrawing({ drawing: d, title: d.name, drawingFile: DWG, read });
    expect(read).toHaveBeenCalledTimes(1);
    expect(t.files).toHaveLength(1);
    expect(t.files[0].uses).toBe(10);
  });
});

/**
 * ⛔⛔ **`TRANSMITTAL.txt` WAS APPENDED WITHOUT CLAIMING ITS NAME.** Every other
 * entry goes through the disambiguation that turns a second `base.dwg` into
 * `base (2).dwg` — the manifest did not, so a dependency legitimately called
 * `TRANSMITTAL.txt` collided with it and `zipStore` threw, **in English, in
 * every language.**
 *
 * ⚠⚠ **Unreachable through the app today** — a `.txt` is neither a drawing nor
 * a valid underlay — **and unreachable-in-the-app is not untestable.** This case
 * hands it one directly, which is what makes the guard a tested one-line fix
 * rather than defensive code nothing exercises. *It stops being unreachable the
 * day somebody adds a dependency kind, and that person will not be reading a
 * note about it.*
 */
describe("⛔ the manifest claims its name like everything else", () => {
  it("⛔⛔ a dependency called TRANSMITTAL.txt does not collide with the manifest", async () => {
    const d = new Drawing("t", "T");
    d.setBlock(xref("M", "TRANSMITTAL.txt"));
    const result = await pack(d, { "TRANSMITTAL.txt": "i am a dependency" });
    // ⚠ It does not throw — which is the whole case — and BOTH survive: the
    // dependency keeps the name the drawing refers to it by, and the manifest
    // is the one that moved aside.
    expect(has(result.zip, "i am a dependency")).toBe(true);
    expect(has(result.zip, "TRANSMITTAL (2).txt")).toBe(true);
    expect(result.files.map((f) => f.name)).toEqual(["TRANSMITTAL.txt"]);
  });

  /** ⚠ The control: without a collision the manifest keeps its plain name. */
  it("⚠ and with no collision it is still called TRANSMITTAL.txt", async () => {
    const d = new Drawing("t", "T");
    const result = await pack(d, {});
    expect(new TextDecoder().decode(result.zip)).toContain("TRANSMITTAL.txt");
  });
});
