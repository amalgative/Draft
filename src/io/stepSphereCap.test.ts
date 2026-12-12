import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { readStepBodies } from "./stepImport";
import { loadKernel } from "../engine/scene/boolean";

/**
 * ⚠⚠ **This file replaces a PIN that did its job.** Until the kernel pin moved
 * to `cc66421` it asserted the BROKEN geometry — 316 vertices of each ball cap
 * buried inside its own stem — so that it would stay green until the exact
 * commit that fixed it and then go red once, loudly. It went red on the bump,
 * exactly as designed, and its own instructions said to delete it and write this.
 *
 * ## What was wrong, kept because the shape is the reusable part
 *
 * The kernel meshed a spherical face as the **wrong region of the right sphere**.
 * `fixtures/step/nist-ftc-06-inch.stp` has two ball-on-stem features, faces
 * `#304` and `#353`: a sphere of R = 0.625 whose rim is a circle of r = 0.47917,
 * so the rim sits at `y = 2.5 - sqrt(0.625² - 0.47917²) = 2.09872`, **below** the
 * equator. The face must leave that rim and keep RISING — through the equator, on
 * to the far pole at y = 3.125 — a 130° undercut. It turned back down to the near
 * pole at y = 1.875 instead, landing inside the 0.450-radius stem it sits on.
 *
 * ⚠⚠⚠ **NOTHING IN EITHER REPOSITORY WOULD HAVE NOTICED, and that is why this
 * file exists rather than a tolerance somewhere.** Both of the kernel's guards
 * scored the wrong answer BETTER than the right one:
 *
 * - `worstDeviation` measures distance from the triangles to the **surface**, and
 *   a wrong region of the right surface lies exactly on it — the buried cap
 *   passed at 1.7986e-3 while the correct region refused at 6.12e-1.
 * - The topology oracles are blind **by construction**: a wrong cap still closes
 *   its rim, so watertightness, genus and Euler all passed, and "positive volume"
 *   passed on a shell that self-intersects.
 *
 * ## ⚠⚠⚠ IF THIS FILE IS RED, READ THIS BEFORE THE GEOMETRY
 *
 * Two causes produce identical symptoms here and want opposite responses, so
 * separate them before diagnosing anything. **Grep the INSTALLED package for a
 * symbol the fix introduced** — `spherePoleV` in `src/step/face.ts`, `halfway` in
 * `src/step/refineFace.ts`. Neither exists at `01e45bb2`, measured 0 occurrences
 * before the bump and present after, so the appearance is attributable to the
 * install rather than to a grep that always matched:
 *
 *     grep -rl 'spherePoleV' node_modules/@amalgative/geometry-kernel/src/step
 *
 *     expect EXACTLY ONE file: src/step/face.ts
 *
 * ⚠⚠ **Run it with that scope and that flag, because the same true fact gives
 * three different numbers.** On one commit, measured: **1** file with `-rl`
 * scoped to `src/step`; **2** with `-rl` over the whole package, the extra being
 * `docs/what-remains.md`, which names the symbol in prose (internal: the public
 * kernel, github.com/amalgative/GeoK, installs only `src`, `i18n` and its README,
 * LICENSE and NOTICE by its staged package.json, so after the 0.6.6 switch the
 * unscoped count should be 1 as well, 2026-10-18); **3** with `-c` on
 * `face.ts`, which counts OCCURRENCES rather than files. Three sessions reported
 * 1, 2 and 3 and it read as a disagreement about whether the install had landed.
 * ⚠ Prefer the scoped form: a prose mention is not the code, and `-c` on a single
 * file cannot tell you the file is missing.
 *
 * ⛔⛔ **And do NOT read `npm install`'s exit code as evidence: it can return 0,
 * print "up to date", and do nothing — because npm never looks at what is
 * installed.** It compares `node_modules/.package-lock.json`, a hidden lock it
 * writes recording what it actually installed, against `package-lock.json`. That
 * is the whole check. **Measured directly: with both locks agreeing, an installed
 * source file was DELETED and `npm install` reported `up to date` and did not
 * restore it.**
 *
 * ⚠⚠ So the no-op needs the two locks to agree **while the files differ**. Two
 * doors get you there, and **the worktree recipe in `docs/internal/NEXT_SESSION.md` is NOT one
 * of them** — that was my claim and Draft's PM measured it false:
 *
 *     cp -a of ONE package directory into an existing tree   -> DOOR. The hidden
 *         lock is not updated, so npm's record describes files that are gone.
 *     cp -a of the WHOLE node_modules, consistent source     -> SAFE. The hidden
 *         lock lives INSIDE node_modules, so both halves of the pair travel
 *         together; a copy of a consistent pair is a consistent pair, and npm
 *         skipping is the CORRECT answer. Measured: files still right afterwards.
 *     cp -a of the whole tree ACROSS a dependency change     -> DOOR.
 *
 * ⛔ So do not "fix" the recipe back to `ln -s`: a symlinked `node_modules` fails
 * `propertiesBarCollapse.test.tsx` with a vite path error **that reads as the
 * commit under verification**. See `542c9d93`.
 *
 * ⚠ **A git revert of the lockfile is not a door either**: it moves the real lock
 * away from the hidden one, they disagree, and npm reinstalls. Observed both ways
 * round in one afternoon — a revert of `package.json` + the lock in the shared
 * checkout took correctly, markers going 3 → 0 with the old rule's source line
 * returning.
 *
 * ⚠ Recorded because the first explanation of this was wrong in a way that
 * predicted the opposite: that the package's static `0.0.1` version and missing
 * `gitHead` left npm "nothing to compare", making a no-op the likely outcome of
 * any revert. Two sessions got OPPOSITE results in what looked like the same
 * state, and chasing that disagreement rather than dropping it is what found the
 * hidden lock. **A mechanism that only predicts your own result is not a
 * mechanism.** After any hand-copy of `node_modules`, force it:
 *
 *     rm -rf node_modules/@amalgative/geometry-kernel && npm install
 *
 *     absent   -> the pin or the install went BACKWARDS. Nothing is wrong with
 *                 the geometry or with this file; check node_modules and
 *                 package.json, not the code. 4 of the 7 tests below fail on the
 *                 old kernel, which is exactly this.
 *     present  -> a REAL regression: the kernel carries the fix and the caps are
 *                 wrong anyway. Tell the kernel session.
 *
 * ⛔⛔ **DO NOT USE `worstSurfaceDeviation` for that check — it is WRONG, and it
 * is recorded rather than deleted because it is plausible enough to be
 * re-derived.** The reasoning goes: the wrong shape gives `0.04998404` against a
 * 0.05 budget, so the caps' contribution must change when the caps do. Measured
 * against the real fix it **does not move** — `0.04998404110303669` before and
 * `0.04998404110303669` after, on an install whose geometry was demonstrably
 * corrected, 316 buried vertices to 0 and 3,360 vertices gained. It is the worst
 * across **all 144 faces** and these two were never the worst, so it yields a
 * **false "not installed" on a correct install** — the exact inversion of the
 * ambiguity it was meant to resolve.
 *
 * ⚠ *A quantity that changed is not the quantity you are reading, unless you
 * checked that yours was the maximum.* Draft's PM's wording, and their
 * measurement — the deviation check was **my** suggestion and their worktree
 * falsified it. The decision table above is theirs too, inverted here for the
 * world after the bump: it was written to tell a still-green PIN from a failed
 * install, and it now tells a red CORRECTNESS test from a reverted one.
 *
 * ⚠ Draft's report says `facesMeshed: 144, facesRefused: 0,
 * metRequestedTolerance: true` and every one of those was true while the shape
 * was wrong. By ruling, the report gains no caveat, since a blanket "this
 * may be wrong" trains drafters to ignore it — so **this file is the whole of
 * Draft's knowledge that these two faces are right.** Nothing else pins this
 * fixture's geometry: `stepImport.test.ts` asserts a footprint and counts on the
 * BOX, and `stepImportReporting.test.ts` asserts report WORDING.
 *
 * ## So what this file now asserts
 *
 * The geometry that must hold, stated as **SPANS rather than coincidences**.
 * ⚠⚠ The superseded pin learned this the hard way: it tested whether a vertex
 * landed within 1e-3 of exactly y = 2.5, and after the fix the cap *crosses* the
 * equator while **no vertex happens to land on that latitude** — so that
 * assertion stayed green through the repair and the far-pole check carried the
 * red alone. *"Is there a vertex at exactly latitude L"* is a tessellation
 * coincidence; *"are there vertices on both sides of L"* is a property of the
 * shape. Draft's PM found that in their own test and said so.
 */
const FIXTURE = "fixtures/step/nist-ftc-06-inch.stp";

/** The two ball-on-stem features, in the file's own units (inches). */
const BALLS = [
  { face: "#304", surface: "#111", centre: { x: 4.5, y: 2.5, z: -4.25 } },
  { face: "#353", surface: "#113", centre: { x: -4.5, y: 2.5, z: -4.25 } },
] as const;

const SPHERE_R = 0.625;
const RIM_Y = 2.09872;
const EQUATOR_Y = 2.5;
const FAR_POLE_Y = 3.125;
/** The stem each cap sits on: a cylinder of this radius over this Y span. */
const STEM_R = 0.45;
const STEM_Y = { from: 1.375, to: 2.01847 };

beforeAll(async () => {
  // The plan is projected by manifold, which is wasm and asynchronous.
  await loadKernel();
});

function meshPoints(): { x: number; y: number; z: number }[] {
  const r = readStepBodies(readFileSync(FIXTURE, "utf8"), FIXTURE);
  if (!r.ok) throw new Error(`fixture refused: ${JSON.stringify(r.refusal)}`);
  const solid = r.value.solids[0] as unknown as { mesh: { verts: readonly number[] } };
  const v = solid.mesh.verts;
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i + 2 < v.length; i += 3) out.push({ x: v[i], y: v[i + 1], z: v[i + 2] });
  return out;
}

const onSphere = (
  pts: readonly { x: number; y: number; z: number }[],
  c: { x: number; y: number; z: number },
) => pts.filter((p) => Math.abs(Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - SPHERE_R) < 1e-3);

/**
 * ⛔⛔ **THE VACUITY GUARD, AND IT RUNS FIRST ON PURPOSE.** Kept verbatim from
 * the pin this file replaces, because the reasoning survives the repair: every
 * assertion below counts vertices matching a predicate, and on an empty mesh the
 * *containment* checks all pass. An import that silently returned nothing would
 * read as success. So the selection is proved to select before anything is
 * counted.
 */
describe("⛔⛔ the instrument selects real geometry before anything is counted", () => {
  it("⛔ the fixture imports and the mesh is not empty", () => {
    const pts = meshPoints();
    expect(
      pts.length,
      `${FIXTURE} imported an EMPTY mesh. Several assertions in this file count ` +
        "vertices and therefore pass vacuously — fix the import before reading " +
        "anything else here as a result about sphere caps.",
    ).toBeGreaterThan(5000);
  });

  it("⛔ and both ball spheres actually have vertices on them", () => {
    const pts = meshPoints();
    for (const b of BALLS) {
      expect(
        onSphere(pts, b.centre).length,
        `no vertices lie on face ${b.face}'s sphere (${b.surface}, R=${SPHERE_R} at ` +
          `${JSON.stringify(b.centre)}). Either the feature moved in the fixture or ` +
          "this filter no longer finds it — in both cases the counts below mean nothing.",
      ).toBeGreaterThan(100);
    }
  });
});

describe("⚠⚠ both ball caps are the 130° region the file asks for", () => {
  /**
   * ⚠⚠⚠ **The assertion that would have caught the original defect on day one**,
   * and the one no tolerance can express: not *how far from the surface* but
   * *WHICH PART of it* — by checking the face against a neighbour it must not
   * occupy.
   *
   * ⚠⚠ **316 vertices used to be in here, and that count is the striking part
   * because TWO INDEPENDENT FILTERS reached it exactly** — Draft's on-sphere
   * selection here and the kernel's own `meshFace(304)` positions. ⚠ The
   * DENOMINATORS differ and are not comparable: **316 of 456** on-sphere by this
   * file's filter, **316 of 421** in the kernel's face mesh, because the two
   * select the sphere's surface differently. An earlier version of this comment
   * wrote "316 of 421" *here*, pairing Draft's numerator with the kernel's
   * denominator — which reads as one measurement and is two. Draft's PM caught
   * it. **A count answers a question, and the question is which instrument
   * selected the population.**
   */
  it("⚠⚠⚠ no cap vertex lies inside the stem it sits on", () => {
    const pts = meshPoints();
    for (const b of BALLS) {
      const on = onSphere(pts, b.centre);
      const buried = on.filter(
        (p) =>
          p.y > STEM_Y.from &&
          p.y < STEM_Y.to &&
          Math.hypot(p.x - b.centre.x, p.z - b.centre.z) < STEM_R - 1e-9,
      );
      expect(
        buried.length,
        `face ${b.face} has ${buried.length} vertices inside its own ${STEM_R}-radius ` +
          `stem. The cap is being meshed as the NEAR-pole 50° dome again instead of ` +
          `the far-pole 130° region — see this file's header. This was 316 before ` +
          `kernel cc66421.`,
      ).toBe(0);
    }
  });

  /**
   * ⚠⚠ **A SPAN, not a latitude.** Vertices on both sides of the equator is a
   * property of the region; a vertex AT the equator is a tessellation accident.
   */
  it("⚠⚠ each cap spans the equator — vertices above and below it", () => {
    const pts = meshPoints();
    for (const b of BALLS) {
      const on = onSphere(pts, b.centre);
      const below = on.filter((p) => p.y < EQUATOR_Y - 1e-6);
      const above = on.filter((p) => p.y > EQUATOR_Y + 1e-6);
      expect(below.length, `face ${b.face} has no vertex below the equator`).toBeGreaterThan(0);
      expect(above.length, `face ${b.face} has no vertex above the equator`).toBeGreaterThan(0);
    }
  });

  it("⚠⚠ each cap runs from its rim to its FAR pole", () => {
    const pts = meshPoints();
    for (const b of BALLS) {
      const ys = onSphere(pts, b.centre).map((p) => p.y);
      expect(Math.max(...ys), `face ${b.face} does not reach the far pole`).toBeCloseTo(
        FAR_POLE_Y,
        3,
      );
      expect(Math.min(...ys), `face ${b.face} does not start at its rim`).toBeCloseTo(RIM_Y, 3);
      // ⚠ And the near pole is NOT in this face — that was the whole defect.
      expect(Math.min(...ys)).toBeGreaterThan(2.0);
    }
  });

  /**
   * ⚠ A consequence of spanning the equator rather than an independent fact:
   * a cap reaching within 0.1 of the equator is at least 0.617 from the axis, so
   * a maximum radius below 0.60 means the region is the narrow one again. Stated
   * with margin so it is not a coincidence test in disguise.
   */
  it("⚠ each cap widens past the rim's own radius, toward the sphere's full radius", () => {
    const pts = meshPoints();
    for (const b of BALLS) {
      const reach = Math.max(
        ...onSphere(pts, b.centre).map((p) => Math.hypot(p.x - b.centre.x, p.z - b.centre.z)),
      );
      expect(reach, `face ${b.face} never widens past its rim`).toBeGreaterThan(0.6);
      expect(reach).toBeLessThanOrEqual(SPHERE_R + 1e-6);
    }
  });

  /** ⚠ Both features are the same shape mirrored, so a difference is a defect. */
  it("⚠ the two caps are mirror images and cost the same", () => {
    const pts = meshPoints();
    const [a, b] = BALLS.map((ball) => onSphere(pts, ball.centre));
    expect(a.length).toBe(b.length);
  });
});
