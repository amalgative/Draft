import { writeFileSync } from "node:fs";
import { Drawing } from "../src/engine/scene/drawing";
import { makeCircle, makeLine, makePolyline } from "../src/engine/scene/entity";
import { exportDxf } from "../src/engine/export/dxf";
import { lineCircle } from "../src/engine/geometry/intersect";
import { pt } from "../src/engine/geometry/vec";
import { corpusPath, runUnless } from "../src/testing/privateFixtures";

/**
 * §5.2's gate item: **a named drawing that needs trimmed surfaces.**
 *
 * The geometry-kernel's spec (internal; not in its public repository, 2026-10-18)
 * will not open T5 without one — it names a drawing
 * that needs precise geometry as the trigger, and says that until one exists
 * there is nothing to weigh the reference kernel against. This is that drawing,
 * and it is built so the need is
 * COUNTED rather than asserted.
 *
 * ⚠⚠ **A dome roof, panelised, with rooflights.** Every panel is a bounded piece
 * of a sphere. Panels away from an opening are ordinary four-sided patches. Panels
 * the openings cross are the same surface bounded by a curve that is not a
 * parametric edge — **that is the definition of a trimmed surface**, and Draft has
 * no entity that can hold one.
 *
 * ⚠ This is not a hypothetical shape. A glazed dome is panelised because glass
 * comes in panels; the rooflights are where plant, access or smoke vents go. The
 * panels near them are cut on site today because no model holds them.
 */
const R = 8000;          // dome radius, mm — an 8 m span
const RINGS = 6;         // panel rows from crown to springing
const SECTORS = 24;      // panels around
const LIGHTS: [number, number, number][] = [
  // x, y, radius — three rooflights, in plan
  [0, 0, 900],
  [3200, 1400, 700],
  [-2600, 2900, 600],
];

declare const process: { env: Record<string, string | undefined> };

/**
 * ⚠ Gated, like the other corpus writers: it writes outside the repository, so it
 * runs on request rather than on every suite. `GEN_DRAWINGS=1` to regenerate.
 */
const RUN = process.env.GEN_DRAWINGS === "1";

runUnless(!RUN && "a corpus writer, run on request: set GEN_DRAWINGS=1").it("writes the trimmed-surface case", () => {
  const d = new Drawing("t", "Trimmed surface case");
  const L = d.activeLayer;

  // Plan of the dome: the springing circle and each panel ring.
  d.add(makeCircle(d.nextId(), { x: 0, y: 0 }, R, L));
  const ringR = (i: number) => R * Math.sin(((RINGS - i) / RINGS) * (Math.PI / 2));
  for (let i = 1; i < RINGS; i++) d.add(makeCircle(d.nextId(), { x: 0, y: 0 }, ringR(i), L));
  for (let s = 0; s < SECTORS; s++) {
    const a = (2 * Math.PI * s) / SECTORS;
    d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: R * Math.cos(a), y: R * Math.sin(a) }, L));
  }
  for (const [x, y, r] of LIGHTS) d.add(makeCircle(d.nextId(), { x, y }, r, L));

  // A section through the crown, so the double curvature is visible.
  const sect: { x: number; y: number; bulge: number }[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * (i / 24);
    sect.push({ x: R * Math.cos(a), y: 12000 + R * Math.sin(a) * 0.55, bulge: 0 });
  }
  d.add(makePolyline(d.nextId(), sect, false, L));

  // ── the countable part ────────────────────────────────────────────────────
  // A panel is trimmed when its plan footprint meets an opening's circle.
  let total = 0;
  let trimmed = 0;
  let removed = 0;
  const perLight = LIGHTS.map(() => 0);
  for (let i = 0; i < RINGS; i++) {
    for (let s = 0; s < SECTORS; s++) {
      total++;
      const a0 = (2 * Math.PI * s) / SECTORS;
      const a1 = (2 * Math.PI * (s + 1)) / SECTORS;
      const r0 = ringR(i);
      const r1 = ringR(i + 1);
      const pts = [
        { x: r0 * Math.cos(a0), y: r0 * Math.sin(a0) },
        { x: r0 * Math.cos(a1), y: r0 * Math.sin(a1) },
        { x: r1 * Math.cos(a1), y: r1 * Math.sin(a1) },
        { x: r1 * Math.cos(a0), y: r1 * Math.sin(a0) },
      ];
      /**
       * ⚠ Three outcomes, not two, and the distinction is the evidence:
       *   - untouched   an ordinary four-sided patch of the sphere
       *   - REMOVED     every corner inside an opening; the panel is not built
       *   - TRIMMED     the opening's edge crosses the panel, or sits wholly
       *                 inside it. The panel is a piece of sphere bounded by a
       *                 curve that is not a parametric edge.
       *
       * Only the third needs T5. Counting removed panels as trimmed would
       * inflate the case, and this document exists to be weighed rather than
       * to win an argument.
       *
       * ⚠ Panel edges are taken as CHORDS in plan. With 24 sectors the chord
       * departs from its arc by under 1% of the panel width, which cannot move
       * a panel between categories at these opening sizes; a curved-edge test
       * would be more exact and no more informative.
       */
      let state: "none" | "removed" | "trimmed" = "none";
      for (const [cx, cy, r] of LIGHTS) {
        const c = pt(cx, cy);
        const inside = pts.map((p) => Math.hypot(p.x - cx, p.y - cy) < r);
        if (inside.every(Boolean)) { state = "removed"; break; }
        const crosses = pts.some((p, k) =>
          lineCircle(pt(p.x, p.y), pt(pts[(k + 1) % pts.length]!.x, pts[(k + 1) % pts.length]!.y), c, r, true).length > 0,
        );
        // Wholly inside the panel: the opening's edge crosses no panel edge, and
        // its centre lies within. That panel carries a hole and is trimmed too.
        const centreIn =
          !crosses &&
          pts.some((p, k) => {
            const q = pts[(k + 1) % pts.length]!;
            return (p.y > cy) !== (q.y > cy) && cx < ((q.x - p.x) * (cy - p.y)) / (q.y - p.y) + p.x;
          });
        if (crosses || centreIn) { state = "trimmed"; perLight[LIGHTS.findIndex(([a, b, c2]) => a === cx && b === cy && c2 === r)]!++; }
      }
      if (state === "removed") removed++;
      if (state === "trimmed") {
        trimmed++;
        d.add(makePolyline(d.nextId(), pts.map((p) => ({ ...p, bulge: 0 })), true, L));
      }
    }
  }

  const out = exportDxf(d, { version: "R2000" } as never);
  writeFileSync(corpusPath("gen-trimmed-surface-case.dxf"), out.text);
  writeFileSync(
    `${process.env.HOME}/.cache/trimmed.txt`,
    `dome radius ${R} mm, ${RINGS} rings x ${SECTORS} sectors\n` +
      `  panels total:   ${total}\n` +
      `  panels REMOVED: ${removed}\n` +
      `  panels TRIMMED: ${trimmed}  (${((trimmed / total) * 100).toFixed(1)}% of all panels)\n` +
      `  rooflights:     ${LIGHTS.length}\n` +
      LIGHTS.map(([x, y, r], k) => `    light at (${x}, ${y}) r=${r}: trims ${perLight[k]} panels\n`).join("") +
      `  entities written: ${[...d.all()].length}\n`,
  );
}, 120000);
