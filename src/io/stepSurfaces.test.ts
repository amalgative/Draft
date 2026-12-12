import type { Entity } from "../engine/scene/entity";
import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { readStepFaces, stepEntitiesFor } from "./stepSurfaces";
import { readStepBodies } from "./stepImport";

/**
 * ⚠⚠ **DRAFT HAS THROWN AWAY EVERY EXACT SURFACE IT HAS EVER IMPORTED.**
 *
 * `importStep` returns a triangle mesh and a report. The kernel reads the B-rep
 * to build that mesh and drops it at the boundary, so
 * `step.lost.exactSurfaces` — *"curved faces are approximated by triangles, not
 * held as exact surfaces"* — has been true of every STEP import Draft has done.
 *
 * ⚠ **It was never a kernel limitation.** The per-face doors are all exported;
 * only the aggregated result discards them. **Two sessions each believed the
 * other's work was the prerequisite**, which is the hardest kind of blocker to
 * test because neither party has a reason to check it.
 *
 * ## ⚠ What this file cannot tell you
 *
 * **No surface in the kernel is oracle-checked against geomdl** — its
 * figures of 1.4e-14 against the reference kernel are CURVE results and do not
 * transfer. So the cylinder assertion below is deliberately geometric: it checks
 * the points against the FILE'S OWN declared radius, and calls nothing of the
 * kernel's to do the checking.
 */

// ⚠ RELATIVE. `ownFolderName.test.ts` fails any file that names this repo's own
// directory — a checkout under a different name would break every absolute path
// in it, and the gate exists because that is invisible until somebody renames.
const CORPUS = "fixtures/step/";
const read = (f: string): string => readFileSync(CORPUS + f, "utf8") as string;

/**
 * A fixture through the import's own two steps: read the bodies once, then
 * build the entities FROM that read — `stepEntitiesFor` no longer reads the file
 * for itself. `null` where the read refuses, as the function used to answer.
 */
const entitiesOf = (f: string, nextId: () => string, unit: "inches" | "millimeters") => {
  const text = read(f);
  const bodies = readStepBodies(text, f);
  return bodies.ok ? stepEntitiesFor(bodies.value, text, f, nextId, "0", unit) : null;
};

describe("⚠⚠ the exact surfaces a STEP file states", () => {
  it("reads every face of a real supplier part, with its surface", () => {
    const r = readStepFaces(read("nist-ftc-06-inch.stp"));
    expect(r.ok, "the NIST part refused").toBe(true);
    if (!r.ok) return;
    // ⚠ Vacuity: a run over zero faces would satisfy every assertion below.
    expect(r.value.report.facesInFile, "the fixture stopped producing faces").toBe(144);
    expect(r.value.report.facesRefused).toBe(0);
    expect(r.value.faces).toHaveLength(144);
    for (const f of r.value.faces) {
      expect(f.surface, `face ${f.faceId} has no surface`).toBeDefined();
      expect(f.mesh.tris.length, `face ${f.faceId} has no triangles`).toBeGreaterThan(0);
    }
  });

  it("⚠⚠ carries the TRIMMING RINGS, including the inner ones", () => {
    /**
     * ⚠ **The field a refactor drops.** 144 faces carry **221 rings**, so 77 are
     * holes — and a triangulation does not say which of its boundary edges is a
     * hole. A shape assuming one ring per face loses every hole in the part.
     *
     * ⚠⚠ **`meshFace` used to return an `edges` field that read exactly like
     * this and was always empty** — measured 0 populated of 150 faces, and
     * deleted by the kernel at `164967b` once reported. **This asserts the rings
     * are POPULATED**, which is the assertion that would have failed had the
     * plausible field been wired instead of the real one.
     */
    const r = readStepFaces(read("nist-ftc-06-inch.stp"));
    if (!r.ok) throw new Error("refused");
    const rings = r.value.faces.reduce((n, f) => n + f.rings.length, 0);
    const points = r.value.faces.reduce((n, f) => n + f.rings.reduce((m, g) => m + g.length, 0), 0);
    expect(rings, "faces came back with no boundary at all").toBe(221);
    expect(rings, "one ring per face means the holes were lost").toBeGreaterThan(144);
    expect(points).toBeGreaterThan(5000);
    expect(r.value.report.ringsWithoutBoundary).toBe(0);
  });

  it("⚠⚠ a cylinder's points lie on the cylinder the FILE declared", () => {
    /**
     * ⚠ **The only external oracle available**, and it reads none of the
     * kernel's code: every point of a cylindrical face must sit at exactly the
     * declared radius from the declared axis. The file supplies both.
     *
     * ⚠⚠ Note this checks the MESH, not the surface descriptor — so it is a
     * statement about what a drafter would see, not about what was parsed.
     */
    const r = readStepFaces(read("nist-ftc-06-inch.stp"));
    if (!r.ok) throw new Error("refused");
    type Cyl = {
      kind: string;
      radius: number;
      placement: { origin: { x: number; y: number; z: number }; z: { x: number; y: number; z: number } };
    };
    const cylinders = r.value.faces.filter((f) => (f.surface as Cyl).kind === "cylinder");
    expect(cylinders.length, "no cylindrical face was read").toBe(58);

    let worst = 0;
    let sampled = 0;
    for (const face of cylinders) {
      const s = face.surface as Cyl;
      const { origin, z } = s.placement;
      for (let i = 0; i + 2 < face.mesh.verts.length; i += 3) {
        const d = {
          x: face.mesh.verts[i] - origin.x,
          y: face.mesh.verts[i + 1] - origin.y,
          z: face.mesh.verts[i + 2] - origin.z,
        };
        const along = d.x * z.x + d.y * z.y + d.z * z.z;
        const rx = d.x - along * z.x;
        const ry = d.y - along * z.y;
        const rz = d.z - along * z.z;
        worst = Math.max(worst, Math.abs(Math.hypot(rx, ry, rz) - s.radius));
        sampled++;
      }
    }
    // ⚠ Assert the SAMPLE COUNT too: a check over zero points passes silently,
    // and "no cylinders had vertices" looks identical to "every one was exact".
    expect(sampled, "no cylinder vertices were examined").toBeGreaterThan(1000);
    // ⚠⚠ The mesh is a chord approximation, so this is bounded by the
    // TESSELLATION tolerance rather than by machine epsilon. The surface
    // DESCRIPTOR evaluates to 2.2e-16; the triangles standing in for it do not,
    // and conflating the two would be claiming an accuracy nobody has.
    expect(worst, `worst radial error ${worst}`).toBeLessThan(0.05);
  });

  it("⚠ reports faces drawn further from the model than asked", () => {
    // ⚠⚠ `meshFace` REFUSES a face it could still refine — "never a best-effort
    // answer presented as exact" — so anything over tolerance here is
    // boundary-limited by construction, a fact about the file rather than the
    // request. Pinned so that stops being silently true if the kernel changes.
    const r = readStepFaces(read("nist-ftc-06-inch.stp"));
    if (!r.ok) throw new Error("refused");
    for (const f of r.value.faces) {
      if (f.worstDeviation > 0.05) {
        expect(f.boundaryLimited, `face ${f.faceId} is over tolerance and NOT boundary-limited`).toBe(true);
      }
    }
    expect(r.value.report.facesOverTolerance).toBe(
      r.value.faces.filter((f) => f.worstDeviation > 0.05).length,
    );
  });

  it("⚠⚠ withholds EVERY face if any one refuses — a shell with holes is not a solid", () => {
    /**
     * ⚠ **Per-face there is no protection.** `importStep` withholds an
     * incomplete BODY; assembling faces yourself can build one with holes and be
     * told nothing. **A shell with a hole has no inside**, so a partial answer
     * is the silently-wrong-subset shape §13.2 exists to prevent.
     *
     * ⚠ Driven by truncating the file, which makes real faces refuse rather than
     * by mocking the kernel — the refusal path is the kernel's own.
     */
    const whole = read("nist-ftc-06-inch.stp");
    // ⚠⚠ The NIST part, because it HAS cylinders — my first version broke
    // `CYLINDRICAL_SURFACE` in `box-refkernel.step`, which is six planes, so the
    // replace was a no-op, nothing refused, and the assertion never ran. **A
    // test that passes because its fixture cannot reach the branch reads exactly
    // like a test that passes.**
    const cut = whole.replace(/CYLINDRICAL_SURFACE/g, "CYLINDRICAL_SURFXCE");
    const r = readStepFaces(cut);
    expect(r.ok, "the damaged file refused outright — use damage the parser survives").toBe(true);
    if (!r.ok) return;
    // ⚠ Non-vacuity FIRST: the branch under test only exists when something
    // refused, so prove something did before asserting what follows from it.
    expect(r.value.report.facesRefused, "nothing refused, so this proves nothing").toBeGreaterThan(0);
    expect(r.value.faces, "faces were returned despite a refusal").toHaveLength(0);
    // ⚠ And the count of what WAS in the file survives the withholding, or a
    // report could not say how much was lost.
    expect(r.value.report.facesInFile).toBe(144);
  });

  it("the small box reads too, and its six planes are six faces", () => {
    const r = readStepFaces(read("box-refkernel.step"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.faces).toHaveLength(6);
    expect(r.value.faces.every((f) => (f.surface as { kind: string }).kind === "plane")).toBe(true);
    // 6 faces, one ring each — a box has no holes, which is the control on the
    // 221-ring assertion above.
    expect(r.value.faces.reduce((n, f) => n + f.rings.length, 0)).toBe(6);
  });
});

describe("⛔⛔ INTO THE DRAWING'S UNITS — and `factor !== 1` is the DEFAULT case", () => {
  /**
   * ⚠⚠ `DEFAULT_UNITS.baseUnit` is **inches** and most STEP files are
   * millimetres, so on a stock install almost every import converts. A 10 mm
   * part used to arrive as **10** in a drawing measured in inches.
   */
  const solidsIn = (file: string, unit: "inches" | "millimeters") => {
    let n = 0;
    const r = entitiesOf(file, () => `s${++n}`, unit);
    expect(r, `${file} did not import`).not.toBeNull();
    return r!.entities;
  };
  const spanOf = (e: Entity): number => {
    const verts = (e as unknown as { primitive: { mesh: { verts: number[] } } }).primitive.mesh.verts;
    let lo = Infinity, hi = -Infinity;
    for (const v of verts) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return hi - lo;
  };

  it("⚠⚠ a MILLIMETRE file in an INCH drawing arrives in INCHES", () => {
    // ⚠ The box spans 30 of the file's millimetres. In inches that is 30/25.4.
    const [solid] = solidsIn("box-refkernel.step", "inches");
    expect(spanOf(solid)).toBeCloseTo(30 / 25.4, 6);
  });

  it("⚠ and the same file in a MILLIMETRE drawing is untouched — the identity control", () => {
    /**
     * ⚠⚠ Without this, a conversion that scaled by the wrong factor — or that
     * scaled always — passes the case above just as well. **A unit conversion
     * has to be the identity where the units already agree.**
     */
    const [solid] = solidsIn("box-refkernel.step", "millimeters");
    expect(spanOf(solid)).toBeCloseTo(30, 6);
  });

  it("⚠⚠ an INCH file in an INCH drawing is ALSO the identity — 25.4 cancels", () => {
    // ⚠ Two conversions that must compose to nothing: file→mm→drawing. Getting
    // one of them backwards gives 645.16 or 0.00155 and passes no test but this.
    const [solid] = solidsIn("box-refkernel-inch.step", "inches");
    expect(spanOf(solid)).toBeCloseTo(30, 6);
  });

  it("⛔⛔ the DESCRIPTOR travels: a cylinder's points still lie on its declared radius", () => {
    /**
     * ⚠⚠ **The invariant at BOTH ends, which is the whole point.** Scaling the
     * mesh and leaving `surface` in the old frame is a mistake this file has
     * already refused once, at a worst radial error of 226 — and *agreement
     * alone passes when both move together*, so the radius is checked against
     * the number it should BE in the new frame, not merely against the mesh.
     */
    type Cyl = {
      kind: string;
      radius: number;
      placement: { origin: { x: number; y: number; z: number }; z: { x: number; y: number; z: number } };
    };
    const inMm = solidsIn("nist-ftc-06-inch.stp", "millimeters");
    const facesOf = (e: Entity) =>
      ((e as unknown as { primitive?: { faces?: { surface: unknown; mesh: { verts: number[] } }[] } })
        .primitive?.faces ?? []);
    const cylinders = inMm
      .flatMap(facesOf)
      .filter((f) => (f.surface as Cyl).kind === "cylinder");
    expect(cylinders.length, "no cylindrical face survived the import").toBeGreaterThan(0);

    let worst = 0;
    for (const face of cylinders) {
      const c = face.surface as Cyl;
      const { origin, z } = c.placement;
      for (let i = 0; i + 2 < face.mesh.verts.length; i += 3) {
        const d = {
          x: face.mesh.verts[i] - origin.x,
          y: face.mesh.verts[i + 1] - origin.y,
          z: face.mesh.verts[i + 2] - origin.z,
        };
        const along = d.x * z.x + d.y * z.y + d.z * z.z;
        const radial = Math.hypot(
          d.x - along * z.x,
          d.y - along * z.y,
          d.z - along * z.z,
        );
        worst = Math.max(worst, Math.abs(radial - c.radius));
      }
    }
    // ⚠ In millimetres now, so the tolerance is a millimetre tolerance.
    expect(worst, `worst radial error ${worst}`).toBeLessThan(0.05 * 25.4);
  });

  it("⚠⚠ and the declared RADIUS is the expected NUMBER, not merely consistent", () => {
    /**
     * ⛔ The half that agreement cannot give. An inch file read into a
     * millimetre drawing must have its radii multiplied by 25.4 — so the same
     * face, read both ways, must differ by exactly that.
     */
    const radii = (unit: "inches" | "millimeters") =>
      solidsIn("nist-ftc-06-inch.stp", unit)
        .flatMap((e) =>
          ((e as unknown as { primitive?: { faces?: { surface: unknown }[] } }).primitive?.faces ?? []),
        )
        .map((f) => (f.surface as { kind: string; radius?: number }))
        .filter((s) => s.kind === "cylinder")
        .map((s) => s.radius as number);
    const asInches = radii("inches");
    const asMm = radii("millimeters");
    expect(asInches.length).toBe(asMm.length);
    expect(asInches.length).toBeGreaterThan(0);
    for (let i = 0; i < asInches.length; i++) expect(asMm[i]).toBeCloseTo(asInches[i] * 25.4, 6);
  });
});

describe("⛔⛔ ONE ENTITY, ONE UNIT — the mesh and the exact faces must agree", () => {
  /**
   * ⚠⚠ **They did not, and it was invisible on every millimetre fixture.**
   * `readStepBodies` goes through the kernel, which converts with `toMm`;
   * `readStepFaces` parses the STEP text directly and never converted. On
   * `box-refkernel-inch.step` the solid's mesh spanned **762** and its own exact
   * faces spanned **30** — twenty-five point four apart, inside one entity.
   *
   * ⚠ Two independent readers of one file, each correct alone, disagreeing
   * about what a number means. **It reached output**: `engine/export/dxf.ts`
   * writes `face.mesh`, so a DXF export of an imported inch part carried face
   * geometry 25.4× smaller than the solid drawn beside it.
   */
  const extentOf = (nums: ArrayLike<number>): number => {
    let hi = -Infinity;
    for (let i = 0; i < nums.length; i++) if (nums[i] > hi) hi = nums[i];
    return hi;
  };
  const spans = (file: string): { mesh: number; rings: number } => {
    const text = readFileSync(CORPUS + file, "utf8") as string;
    const bodies = readStepBodies(text, file);
    const faces = readStepFaces(text);
    expect(bodies.ok && faces.ok, `${file} did not read`).toBe(true);
    if (!bodies.ok || !faces.ok) throw new Error("unreachable");
    let mesh = -Infinity;
    for (const b of bodies.value.solids)
      mesh = Math.max(mesh, extentOf((b.mesh as unknown as { verts: number[] }).verts));
    let rings = -Infinity;
    for (const b of faces.value.bodies)
      for (const f of b.faces)
        for (const ring of f.rings) for (const p of ring) rings = Math.max(rings, p.x, p.y, p.z);
    return { mesh, rings };
  };

  it("⛔⛔ an INCH file: the exact faces are in the same frame as the mesh", () => {
    /**
     * ⚠⚠ The case that was broken: the mesh read **762** and the faces **30**.
     * Both are now **30** — the FILE's own units, which is the frame the rest
     * of this path already works in and the one the exact surfaces cannot
     * leave, since a face's `surface` is opaque and must not be re-derived.
     */
    const { mesh, rings } = spans("box-refkernel-inch.step");
    expect(rings).toBeCloseTo(mesh, 6);
    // ⚠ The DIRECTION, pinned: 30 is the file's own number, 762 would be
    // millimetres. Asserting only that they agree passes if BOTH move.
    expect(mesh).toBeCloseTo(30, 6);
  });

  it("⚠ a MILLIMETRE file is unchanged — the control that says the fix is a no-op where it should be", () => {
    /**
     * ⚠⚠ Without this, multiplying by the WRONG factor — or by nothing —
     * passes the inch case as easily as the right one. A conversion has to be
     * the identity where the units already match.
     */
    const { mesh, rings } = spans("box-refkernel.step");
    expect(mesh).toBeCloseTo(30, 6);
    expect(rings).toBeCloseTo(mesh, 6);
  });

  it("⚠ and a second inch file, so the fix is not fitted to one fixture", () => {
    const { mesh, rings } = spans("nist-ftc-06-inch.stp");
    expect(rings).toBeCloseTo(mesh, 6);
    // ⚠ Non-zero and the file's own magnitude — two matching zeroes would
    // satisfy the line above on their own.
    expect(mesh).toBeGreaterThan(1);
    expect(mesh).toBeLessThan(100);
  });
});

describe("⚠⚠ the door: a STEP file becomes ENTITIES, and the right kind", () => {
  const build = (f: string) => {
    let n = 0;
    // ⚠ Millimetres, so these existing cases keep their frame and the unit
    // conversion is the identity — the new behaviour has its own tests below.
    return entitiesOf(f, () => `e${++n}`, "millimeters");
  };

  it("a CLOSED shell becomes a solid that carries its exact faces", () => {
    const r = build("nist-ftc-06-inch.stp");
    expect(r, "the import produced nothing").not.toBeNull();
    if (!r) return;
    expect(r.entities).toHaveLength(1);
    expect(r.entities[0].type).toBe("solid");
    expect(r.surfaces).toBe(0);
    // ⚠⚠ The point of the whole day: the solid keeps the surfaces its faces were
    // read from. 144 of them, not a subset and not none.
    expect(r.exactFaces).toBe(144);
    const prim = (r.entities[0] as unknown as { primitive: { faces?: unknown[] } }).primitive;
    expect(prim.faces, "the solid did not carry its faces").toHaveLength(144);
  });

  it("⚠⚠ an OPEN shell becomes a SURFACE, not a solid with no inside", () => {
    /**
     * ⚠ **The case no real file here produces.** All four supplier fixtures are
     * closed single bodies, so this one is built deliberately by turning
     * `box-refkernel.step`'s `MANIFOLD_SOLID_BREP`/`CLOSED_SHELL` into a
     * `SHELL_BASED_SURFACE_MODEL`/`OPEN_SHELL` — a legitimate STEP spelling that
     * nothing in the corpus happens to use.
     *
     * ⚠⚠ Two independent readings agree it is open: this file's regex over the
     * RECORD TYPE, and the kernel's own `closed: false` plus
     * `step.lost.openShellHasNoVolume`. **Neither can see the other's answer.**
     */
    const r = build("sheet-open-shell.step");
    expect(r).not.toBeNull();
    if (!r) return;
    expect(r.entities).toHaveLength(1);
    expect(r.entities[0].type, "a sheet body became a solid").toBe("surface");
    expect(r.surfaces).toBe(1);
    const faces = (r.entities[0] as unknown as { faces: unknown[] }).faces;
    expect(faces, "the surface arrived with no faces").toHaveLength(6);
  });

  it("⚠ the same geometry, closed, is a SOLID — so the flag is what decides", () => {
    // The control on the test above: `box-refkernel.step` and `sheet-open-shell.step`
    // are the SAME six faces. Only the shell record differs, and it is the only
    // thing that may decide which entity kind comes out.
    const closed = build("box-refkernel.step");
    const open = build("sheet-open-shell.step");
    expect(closed?.entities[0].type).toBe("solid");
    expect(open?.entities[0].type).toBe("surface");
    expect(closed?.exactFaces).toBe(open?.exactFaces);
  });

  it("⚠⚠ TWO bodies each get their OWN faces — the case one body cannot test", () => {
    /**
     * ⚠⚠ **Every supplier fixture here is a single body, and with one body
     * "take the first body's faces" is indistinguishable from "match by id".**
     * Measured: mutating the match to `[...byBody.values()][0]` passed all ten
     * tests in this file. **A fixture that cannot distinguish is not coverage.**
     *
     * ⚠ So `two-sheets.step` is built deliberately — `box-refkernel.step`'s six faces
     * split across two `OPEN_SHELL`s, `#16` taking three and `#9016` the other
     * three. Order-matching gives the second body the FIRST one's faces, and
     * this notices.
     */
    const r = build("two-sheets.step");
    expect(r).not.toBeNull();
    if (!r) return;
    expect(r.entities).toHaveLength(2);
    expect(r.surfaces).toBe(2);
    const faceIds = r.entities.map((e) =>
      ((e as unknown as { faces: { faceId: number }[] }).faces ?? []).map((x) => x.faceId).sort((a, b) => a - b),
    );
    expect(faceIds[0], "the first body has the wrong faces").toEqual([17, 137, 237]);
    // ⚠ THE ASSERTION THE MUTANT FAILS: order-matching hands these three to the
    // first body too, so the second arrives with a set that is not its own.
    expect(faceIds[1], "the second body got the first body's faces").toEqual([284, 331, 338]);
  });

  it("⚠ faces are matched to a body by ID, not by order", () => {
    // ⚠⚠ Every fixture here is a single body, so "all the faces belong to the
    // only body" passes every test in this file and is wrong on the first
    // assembly a supplier sends. The mapping walks BREP -> SHELL -> faces.
    const r = readStepFaces(read("nist-ftc-06-inch.stp"));
    if (!r.ok) throw new Error("refused");
    expect(r.value.bodies).toHaveLength(1);
    expect(r.value.bodies[0].faces).toHaveLength(144);
    expect(r.value.bodies[0].closed).toBe(true);
    // The body's id is a real entity id from the file, not an index.
    expect(r.value.bodies[0].id).toBeGreaterThan(0);
  });
});
