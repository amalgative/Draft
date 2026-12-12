import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import type { ImageEntity } from "../engine/scene/entity";

/**
 * §7.5c's IMAGE, read from DXF.
 *
 * ⚠⚠ **THE TRAP THIS FILE EXISTS FOR: `WIPEOUT` IS ALREADY IMPLEMENTED, AND IT
 * IS THE SAME DXF SUBCLASS.** A wipeout *is* a raster image — `AcDbRasterImage`,
 * codes `10`/`11`/`12`/`14`/`24` — and the existing case uses `11` and `12`
 * directly as the whole-image edge vectors. **That is correct for a wipeout and
 * catastrophic for an image**, because a wipeout's pixel size is always 1 × 1,
 * which makes "per pixel" and "per image" the same number.
 *
 * ⚠ Confirmed in the real `6200-004 GUEST ROOM.dxf`: both real wipeouts carry
 * `13 = 1.0`, `23 = 1.0`. So the existing reader is right, and copying it would
 * have put a 64-unit photograph on the sheet at a tenth of a unit — present,
 * pickable, and invisible at any sane zoom.
 *
 * ⚠⚠ **The records below are ezdxf's**, taken from the oracles
 * `amalgative-draft-58` authored. ezdxf is an independent IMPLEMENTATION and not
 * an independent AUTHORITY — it can be wrong in the same direction as a
 * specification reading. What makes these worth pinning is the arithmetic: the
 * magnitudes are round numbers in world units (`0.1 × 640 = 64`) and they are
 * only round if the per-pixel reading is the right one.
 */

let n = 0;
const nextId = () => `e${++n}` as EntityId;

/** A DXF around one entity section, in the two-line pair form the reader parses. */
const dxf = (body: string) =>
  // ⚠ Blank lines are DROPPED, not merely trimmed. A DXF is read two lines at a
  // time, so one empty line shifts the parity of every pair after it and the
  // rest of the file becomes silent nonsense — which is what joining two of
  // these templates did, and it cost two failing tests to notice.
  ["0", "SECTION", "2", "ENTITIES",
   ...body.trim().split("\n").map((l) => l.trim()).filter((l) => l !== ""),
   "0", "ENDSEC", "0", "SECTION", "2", "OBJECTS", ...OBJECTS, "0", "ENDSEC", "0", "EOF"].join("\n");

/** The oracle's own two definitions: `plan.png` 640 × 480 and a 1024 × 256 PNG. */
const OBJECTS = [
  "0", "IMAGEDEF", "5", "31", "100", "AcDbRasterImageDef",
  "1", "plan.png", "10", "640.0", "20", "480.0", "280", "1",
  "0", "IMAGEDEF", "5", "32", "100", "AcDbRasterImageDef",
  "1", "details\\north-east.PNG", "10", "1024.0", "20", "256.0", "280", "1",
  "0", "IMAGEDEF", "5", "33", "100", "AcDbRasterImageDef",
  "1", "survey\\aerial.TIF", "10", "800.0", "20", "600.0", "280", "1",
];

/** The oracle's first placement: 640 × 480 at 0.1 units per pixel, turned 30°. */
const TURNED = `
0
IMAGE
5
32
100
AcDbEntity
8
0
100
AcDbRasterImage
10
10.0
20
20.0
11
0.08660254037844388
21
0.049999999999999996
12
-0.04999999999999998
22
0.08660254037844388
13
640.0
23
480.0
340
31
70
3
280
0
281
50
282
50
283
0
71
1
91
2
14
-0.5
24
-0.5
14
639.5
24
479.5
`;

const images = (body: string): ImageEntity[] =>
  importDxf(dxf(body), nextId).entities.filter((e): e is ImageEntity => e.type === "image");

describe("⚠⚠ codes 11 and 12 are PER PIXEL, which WIPEOUT above is not a precedent for", () => {
  it("⚠⚠ a 640-pixel image at 0.1 units/pixel is 64 units wide, NOT 0.1", () => {
    const [e] = images(TURNED);
    expect(e, "no image was read at all").toBeDefined();
    // ⚠ The whole finding in one number. |11| is exactly 0.1 and the image is
    // 640 pixels; the wipeout reading gives 0.1 and this gives 64.
    expect(Math.hypot(e.u.x, e.u.y)).toBeCloseTo(64, 9);
    expect(Math.hypot(e.v.x, e.v.y)).toBeCloseTo(48, 9);
  });

  it("⚠ and the pair still carries the 30° turn, rather than being decomposed", () => {
    const [e] = images(TURNED);
    expect(Math.atan2(e.u.y, e.u.x)).toBeCloseTo(Math.PI / 6, 9);
    // ⚠⚠ u and v stay PERPENDICULAR here, but nothing asserts they must be:
    // the entity holds two vectors precisely so shear and reflection survive.
    expect(e.u.x * e.v.x + e.u.y * e.v.y).toBeCloseTo(0, 9);
  });

  it("⚠ `at` is code 10 and is left where the file put it", () => {
    const [e] = images(TURNED);
    expect(e.at).toEqual({ x: 10, y: 20 });
  });

  it("⚠⚠ a NEGATIVE v survives as a reflection rather than becoming a rotation", () => {
    /**
     * ⚠ The oracle's flipped placement: `12 = (0, −0.078125)` on a 256-pixel
     * height, so the left edge points DOWN. Decomposing to angle-plus-scale —
     * which is what `underlay` holds — would give back an unflipped image with
     * nothing to say so. This is the case `image.ts` chose two vectors for.
     */
    const [e] = images(`
0
IMAGE
100
AcDbEntity
8
0
100
AcDbRasterImage
10
200.0
20
0.0
11
0.048828125
21
0.0
12
0.0
22
-0.078125
13
1024.0
23
256.0
340
32
70
3
280
0
`);
    expect(e.u).toEqual({ x: 50, y: 0 });
    expect(e.v.y).toBeCloseTo(-20, 9);
    // A reflection has NEGATIVE signed area; a rotation never does.
    expect(e.u.x * e.v.y - e.u.y * e.v.x).toBeLessThan(0);
  });
});

describe("⚠⚠ the clip is in PIXELS, and the WIPEOUT comment above says fractions", () => {
  /**
   * ⚠ That comment calls `14`/`24` *"fractions of the image, −0.5 … +0.5"*. It
   * is describing a 1 × 1 special case as if it were the rule — the oracle's
   * rectangle runs `−0.5 … 639.5` on a 640-wide image. **§9.10 exactly: prose
   * beside a verified number inherits none of its protection.**
   */
  it("⚠⚠ the FULL-EXTENT rectangle is not imported as a clip at all", () => {
    // ⚠ `280 = 0` and a boundary spanning the whole image: three of the oracle's
    // four placements look like this. A clip object here would mean nothing and
    // would appear on nearly every image in every drawing.
    const [e] = images(TURNED);
    expect(e.clip).toBeUndefined();
  });

  it("⚠⚠ a real polygon lands in 0…1 space with Y flipped", () => {
    const [e] = images(`
0
IMAGE
100
AcDbEntity
8
0
100
AcDbRasterImage
10
0.0
20
0.0
11
0.1
21
0.0
12
0.0
22
0.1
13
640.0
23
480.0
340
31
70
7
280
1
71
2
91
6
14
0.0
24
0.0
14
0.0
24
400.0
14
500.0
24
400.0
14
500.0
24
200.0
14
250.0
24
0.0
14
0.0
24
0.0
`);
    expect(e.clip, "a clipped image came back with no boundary").toBeDefined();
    const loop = e.clip!.loop;
    // ⚠ SIX pairs in the file, five points here: DXF closes a polygon by
    // repeating the first, and a repeated point is a zero-length edge for every
    // consumer downstream.
    expect(loop).toHaveLength(5);
    // s = (x + 0.5)/640, t = 1 − (y + 0.5)/480 — image-space Y runs DOWN while
    // `v` runs up from `at`.
    expect(loop[0].x).toBeCloseTo(0.5 / 640, 12);
    expect(loop[0].y).toBeCloseTo(1 - 0.5 / 480, 12);
    expect(loop[2].x).toBeCloseTo(500.5 / 640, 12);
    expect(loop[2].y).toBeCloseTo(1 - 400.5 / 480, 12);
    expect(e.clip!.enabled).toBe(true);
  });

  it("⚠⚠ the general formula REDUCES to the ezdxf-verified wipeout one at 1 × 1", () => {
    /**
     * ⚠ The check that makes this a reading rather than a guess. `WIPEOUT`'s
     * `(x + 0.5)` and `(0.5 − y)` were derived against ezdxf and agree to twelve
     * decimals on two real records. Put W = H = 1 into
     * `s = (x + 0.5)/W`, `t = 1 − (y + 0.5)/H` and it is that formula exactly.
     */
    const W = 1, H = 1;
    for (const [x, y] of [[-0.5, -0.5], [0.5, 0.5], [0.25, -0.25], [0, 0]]) {
      expect((x + 0.5) / W).toBeCloseTo(x + 0.5, 12);
      expect(1 - (y + 0.5) / H).toBeCloseTo(0.5 - y, 12);
    }
  });
});

describe("⚠⚠ one file, one definition — the count a drafter acts on", () => {
  const TWICE = `${TURNED}
0
IMAGE
100
AcDbEntity
8
0
100
AcDbRasterImage
10
100.0
20
20.0
11
0.05
21
0.0
12
0.0
22
0.05
13
640.0
23
480.0
340
31
70
3
280
0
`;

  it("⚠⚠ TWO placements of one file are TWO entities and ONE definition", () => {
    const r = importDxf(dxf(TWICE), nextId);
    expect(r.entities.filter((e) => e.type === "image")).toHaveLength(2);
    expect(r.imageDefs).toHaveLength(1);
    expect(r.imageDefs[0].path).toBe("plan.png");
  });

  it("⚠ both placements name the SAME definition id", () => {
    const es = images(TWICE);
    expect(es[0].definitionId).toBe(es[1].definitionId);
  });

  it("⚠⚠ the ids are MINTED, not the DXF's handles — this is a MERGE", () => {
    // ⚠ A drawing that already holds a definition `31` would otherwise have this
    // import's placements repointed at ITS picture: every image draws, nothing
    // fails, and the wrong photograph is on the sheet.
    const r = importDxf(dxf(TURNED), nextId);
    expect(r.imageDefs[0].id).not.toBe("31");
  });

  it("⚠⚠ a definition NOTHING places is not imported", () => {
    // ⚠ A DXF keeps an IMAGEDEF alive while anything references it, and files
    // carry definitions whose last placement was deleted. Importing one would
    // report an unreadable TIFF that is not in the drawing.
    const r = importDxf(dxf(TURNED), nextId);
    expect(r.imageDefs.map((d) => d.path)).toEqual(["plan.png"]);
  });

  it("⚠ `loaded` is false on arrival — a fact about a machine, not a drawing", () => {
    expect(importDxf(dxf(TURNED), nextId).imageDefs[0].loaded).toBe(false);
  });
});

describe("⚠⚠ the format report — measured formats, and it counts FILES", () => {
  const TIF = (handle: string, at: string) => `
0
IMAGE
100
AcDbEntity
8
0
100
AcDbRasterImage
10
${at}
20
0.0
11
0.05
21
0.0
12
0.0
22
0.05
13
800.0
23
600.0
340
${handle}
70
3
280
0
`;

  it("⚠⚠ a .TIF is reported — it imports perfectly and can never draw", () => {
    const r = importDxf(dxf(TIF("33", "0.0")), nextId);
    // ⚠ The geometry is RIGHT. That is the whole point of the report: nothing
    // failed, so nothing else would ever mention it.
    expect(r.entities.filter((e) => e.type === "image")).toHaveLength(1);
    expect(r.imageFormatUnsupported).toEqual(["aerial.TIF"]);
  });

  it("⚠⚠ TEN placements of one .tif are ONE name and ONE repair", () => {
    /**
     * ⚠ The case a natural implementation gets wrong and no structural check can
     * see: appending per ENTITY gives ten, and is right on every fixture where
     * each image is placed once — which is most fixtures and few real drawings.
     */
    const many = Array.from({ length: 10 }, (_, i) => TIF("33", `${i * 10}.0`)).join("\n");
    const r = importDxf(dxf(many), nextId);
    expect(r.entities.filter((e) => e.type === "image")).toHaveLength(10);
    expect(r.imageFormatUnsupported).toEqual(["aerial.TIF"]);
  });

  it("⚠ a PNG is not reported, and neither is a capitalised one on a Windows path", () => {
    // ⚠ `details\\north-east.PNG` — backslash separator and an upper-case
    // extension in one string, measured in the oracle rather than imagined.
    const r = importDxf(dxf(TIF("32", "0.0")), nextId);
    expect(r.imageFormatUnsupported).toEqual([]);
  });

  it("⚠⚠ the name is the FILE's, not the Windows path", () => {
    const r = importDxf(dxf(TIF("33", "0.0")), nextId);
    // Splitting on "/" alone would put the whole path into a drafter's sentence.
    expect(r.imageFormatUnsupported[0]).not.toContain("\\");
  });
});

describe("⚠ records that are broken rather than unsupported", () => {
  it("⚠⚠ a placement whose definition is missing is skipped, not half-imported", () => {
    // ⚠ `definitionId` is not optional, and an image naming no file could only
    // ever draw a frame nobody could repair.
    const r = importDxf(dxf(TURNED.replace("\n340\n31\n", "\n340\nBEEF\n")), nextId);
    expect(r.entities.filter((e) => e.type === "image")).toHaveLength(0);
    expect(r.skipped).toBeGreaterThan(0);
  });

  it("⚠ zero pixels means the per-pixel vectors have no scale", () => {
    const r = importDxf(dxf(TURNED.replace("\n13\n640.0\n", "\n13\n0.0\n")), nextId);
    expect(r.entities.filter((e) => e.type === "image")).toHaveLength(0);
  });
});
