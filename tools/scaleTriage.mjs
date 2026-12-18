/**
 * Which distance comparisons stop being expressible as a drawing grows?
 *
 * ⚠⚠ A flat tolerance `t` compares two points that can never be closer than one
 * ulp of their own coordinates. Above `t / 2^-52` the ulp is WIDER than the
 * tolerance, so "are these the same point" can never answer yes, and a corner
 * reads as a crossing. REGION refused clean boundaries on drawings 1e7 across
 * for exactly this reason (fixed 2026-09-05).
 *
 * ⚠ IN BAND decides what to MEASURE, never what is wrong. `curveIntersect`'s
 * root dedup is in band at 1e-9 and was measured clean with a positive control.
 * The onset says where a tolerance stops being expressible, not that anything
 * fails there.
 *
 * ⚠⚠ This replaced a hand grep that required a LITERAL epsilon on the right of
 * the comparison. It reported 15 sites; there are 64. Everything behind a named
 * tolerance -- `tol`, `JOIN_TOLERANCE`, a bare `tolerance` parameter -- was
 * invisible to it. The geometry-kernel session's equivalent tool had the same
 * blindness and was short by eleven, which is how this one came to be checked.
 *
 * ⚠⚠ Restoring that blindness as a mutation, the report still reads
 * `0 UNRESOLVED` while missing 28 of the 64 comparisons. A scanner that cannot
 * SEE a site does not report it as unresolved -- it reports nothing, and every
 * check written about the buckets passes. That is why the gate plants sites
 * through `scanSource` and carries a vacuity floor naming real files, and why
 * six tests die under that mutation.
 *
 *   node tools/scaleTriage.mjs           report
 *   node tools/scaleTriage.mjs --json    machine-readable
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ULP = 2.220446049250313e-16;

/** Strip comments, preserving line count so reported line numbers stay true. */
export function stripComments(src) {
  let out = "", i = 0, mode = null, q = "";
  while (i < src.length) {
    const c = src[i], nx = src[i + 1] ?? "";
    if (mode === null) {
      if (c === "/" && nx === "/") { mode = "line"; out += "  "; i += 2; continue; }
      if (c === "/" && nx === "*") { mode = "block"; out += "  "; i += 2; continue; }
      if (c === '"' || c === "'" || c === "`") { mode = "str"; q = c; out += c; i++; continue; }
      out += c; i++; continue;
    }
    if (mode === "line") { if (c === "\n") { mode = null; out += "\n"; } else out += " "; i++; continue; }
    if (mode === "block") { if (c === "*" && nx === "/") { mode = null; out += "  "; i += 2; continue; } out += c === "\n" ? "\n" : " "; i++; continue; }
    if (c === "\\") { out += "  "; i += 2; continue; }
    if (c === q) mode = null;
    out += c; i++;
  }
  return out;
}

const files = (d, acc = []) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) files(p, acc);
    else if (p.endsWith(".ts") && !p.includes(".test.")) acc.push(p);
  }
  return acc;
};

const CMP = /(dist|distSq)\s*\([^;]{0,120}?\)\s*(<=|<|>=|>)\s*([A-Za-z_$][\w$.]*|[0-9][\w.+\-e]*)/g;
const NUM = /^[0-9][\w.+\-e]*$/;

/** Resolve a right-hand side to a number, or null when it is not a flat tolerance. */
function resolve(rhs, src, lines, at) {
  if (NUM.test(rhs)) return Number(rhs);
  if (rhs === "EPS") return 1e-9;
  const bare = rhs.split(".").pop();
  for (const re of [
    new RegExp(`\\b(?:const|let)\\s+${bare}\\s*(?::[^=]+)?=\\s*([0-9][\\w.+\\-e]*)`),
    new RegExp(`\\b${bare}\\s*(?::\\s*number\\s*)?=\\s*([0-9][\\w.+\\-e]*)`),
    new RegExp(`\\b(?:const|let)\\s+${bare}\\s*(?::[^=]+)?=\\s*EPS\\b`),
  ]) {
    const m = src.match(re);
    if (m) return m[1] === undefined ? 1e-9 : Number(m[1]);
  }
  /**
   * ⚠⚠ The ENCLOSING signature only. Matching the name anywhere in the file
   * resolved `spline.ts:348`'s `tol` -- the flattening tolerance, 0.01 -- to the
   * `tol = EPS` belonging to `pointOnSpline` further down, and put a site four
   * orders out of band into the in-band list. One identifier, two meanings, and
   * a file-wide search cannot tell them apart.
   */
  const PARAM = new RegExp(`[(,]\\s*${bare}\\s*(?::\\s*[A-Za-z<>\\[\\]]+\\s*)?(=\\s*(EPS|[0-9][\\w.+\\-e]*))?\\s*[,)]`);
  for (let k = at; k >= 0 && k > at - 40; k--) {
    const m = lines[k].match(PARAM);
    if (!m) continue;
    if (!m[2]) return null; // a parameter with no default -- the value is the caller's
    return m[2] === "EPS" ? 1e-9 : Number(m[2]);
  }
  return null;
}

/**
 * Names this cannot follow mechanically, each judged once and recorded WITH the
 * reason. ⚠⚠ The point is that a judgement is visible and arguable; a name that
 * merely failed to resolve must never be counted as answered.
 */
/**
 * ⚠⚠ KNOWN HOLE, recorded rather than fixed: nothing checks that an
 * adjudication is still TRUE. Each entry below removes a site from the
 * unresolved bucket by hand, and if `WELD_FLOOR` moves from 1e-7 to 1e-10 the
 * table still says "far" and the gate still passes. A filter added to remove
 * false positives is itself a way to go blind -- the geometry-kernel session's
 * signature filter went blind to a bare `<` one minute after being written.
 *
 * The fix is for each adjudication to assert its own premise. Not done.
 */
const ADJUDICATED = {
  "this.effective": ["relative", "sketchTrail's sampling increment -- it DOUBLES adaptively (line 111), so it is a stride, not a same-point test"],
  weld: ["far", "Math.max(gap, WELD_FLOOR) with WELD_FLOOR = 1e-7 and gap defaulting to 0; onset 4.5e8"],
  tol_hitTest: ["relative", "the pick APERTURE, derived from pixels and zoom by the caller, so it grows as the drawing is zoomed out"],
  tol_flatEnough: ["far", "flattenSpline's `tolerance = 0.01`, threaded through emit() into flatEnough(); onset 4.5e13"],
  /**
   * ⚠⚠ This is the REMEDY, not an instance of the problem. `samePointAt(reach)`
   * is `max(EPS, 4 * ULP * reach)` — a representability floor that GROWS with
   * the geometry, so it never stops being expressible and has no onset at all.
   * It is what an in-band site is supposed to become once measured and fixed.
   *
   * ⚠ Adjudicated rather than added to RELATIVE, because RELATIVE is a list of
   * shapes and this is a judgement about one named function. Widening RELATIVE
   * to make a number go away is the move this file exists to prevent.
   */
  samePointAt: ["relative", "a representability floor: max(EPS, 4 ulps of the geometry's reach), so it scales with the numbers the computation ran on and has no onset"],
  /**
   * CAM S1's chaining tolerance. Keyed to its FILE, as `tol` is above, because
   * `meet` is an ordinary word and a later `meet` elsewhere must be judged on
   * its own rather than inherit this verdict by name.
   */
  meet_profileCheck: ["relative", "toleranceFor over the selection's bounding box: max(diagonal x 1e-9, largest |coordinate| x 1e-14), so it scales with the geometry and has no onset"],
  /**
   * CAM S3's HEALING tolerance — the largest gap the laser export bridges. Keyed
   * to its file for `meet`'s reason. ⚠ Not a same-point test at all: it is a GAP
   * SIZE, and its default is `extent x HEAL_RELATIVE`. A drafter may type an
   * absolute one at the prompt; far past its onset that finds no candidates and
   * every gap is REPORTED open, which is the safe failure.
   */
  tol_profileExport: ["relative", "the healing gap size: S1's extent (the linework's bounding diagonal) x HEAL_RELATIVE by default, or the drafter's own stated number"],
  /**
   * CAM S6's kerf offset (`cam/kerf.ts`). Keyed to its FILE, as `meet` is:
   * `eps` and `joinTol` are ordinary names. Both are `scale` times a constant,
   * and `scale` is the loop's bounding diagonal plus a millionth of its largest
   * coordinate plus the offset -- so they grow with the geometry and with the
   * numbers it runs on, and have no onset.
   */
  eps_kerf: ["relative", "the kerf offset's length tolerance: scale x 1e-10, scale = the loop's bounding diagonal + 1e-6 x its reach + the offset"],
  joinTol_kerf: ["relative", "the kerf offset's tangent-meeting tolerance: scale x 1e-7 (the square root of a double's precision, for near-tangent intersections), scale as eps_kerf"],
  /**
   * The joint allowance S6 added to `selfIntersections`: the representability
   * floor `near` (samePoint of the loop's reach, the class `samePointAt` is
   * adjudicated in) where two edges meet at an angle, and 4 x sqrt(2 r near)
   * where they meet TANGENTIALLY -- the displacement a tangent line/circle
   * meeting suffers, growing with the arc's radius and with the floor.
   */
  reach_selfIntersect: ["relative", "jointReach: the representability floor `near` at an angled joint, or 4 x sqrt(2 x radius x near) at a tangent one -- both scale with the geometry"],
  /**
   * The 3DM Brep reader's two tolerances — `tess`, a chord's sag, and
   * `onSurface`, an edge's distance from the face it bounds. Keyed to its FILE,
   * as `tol` is, because both are ordinary words. They arrive as PARAMETERS from
   * `brepToleranceOf` in `threeDmImport.ts`, which derives them from the file's
   * unit and stated tolerance and floors both at `BREP_TOLERANCE_FLOOR`.
   */
  brep3dm: ["far", "brepToleranceOf floors tessellation and onSurface at BREP_TOLERANCE_FLOOR = 1e-7 in the file's units; onset 4.5e8"],
  minClearance_pocket: ["relative", "ringClearsHoles compares ring-to-island spacing against cutter clearance (toolDia * 0.55), which scales with the pocket tool geometry rather than a fixed tolerance"],
  /**
   * BIM 2D inference pick aperture (`bim/element/inference.ts`): caller-supplied world-unit tolerance derived from screen pixels and zoom, identical in kind to `tol_hitTest`.
   */
  tolerance_inference: ["relative", "the BIM inference pick aperture supplied by the caller from screen pixels and zoom, identical in kind to tol_hitTest"],
};

/**
 * The NUMBERS each adjudication argued from, re-read from source.
 *
 * ⚠⚠ An adjudication is a judgement made once and then trusted forever. If
 * `WELD_FLOOR` moves from 1e-7 to 1e-10 the verdict above still says "far", the
 * unresolved bucket is still empty, and the gate still passes -- the table would
 * be quietly wrong about a site that had become reachable.
 *
 * ⚠ This checks the PREMISE, not the reasoning: that the constant is still the
 * value the verdict was written about. A verdict that was wrong when written
 * stays wrong. The two entries with no number here -- the pick aperture and the
 * sketch stride -- rest on structure rather than a value and cannot be checked
 * this way; they are listed so their absence is visible rather than assumed.
 */
export const PREMISES = [
  { of: "weld", file: "src/engine/hatch/arrangement.ts", find: /WELD_FLOOR\s*=\s*([0-9][\w.+\-e]*)/, was: 1e-7 },
  { of: "tol_flatEnough", file: "src/engine/geometry/spline.ts", find: /flattenSpline\([^)]*tolerance\s*=\s*([0-9][\w.+\-e]*)/, was: 0.01 },
  /**
   * ⚠⚠ These two argue from the SHAPE of the code, not from a value, so there is
   * no constant to re-read. They carry the snippet the verdict was written about
   * instead, and go stale if it is no longer there. Adopted from the
   * geometry-kernel session, whose adjudications are ALL of this kind — the two
   * checks are complementary: a value can move under a verdict without the line
   * changing, and a line can change without any value moving.
   *
   * ⚠ A snippet check reports STALE on a COSMETIC edit: rewriting
   * `this.effective *= 2` as `this.effective = this.effective * 2` changes
   * nothing and trips it. That is the intended trade -- a verdict nobody
   * re-examined is worse than one re-examined needlessly -- but it means a
   * failure here is a prompt to re-read the judgement, not proof it was wrong.
   */
  {
    of: "tol_hitTest",
    file: "src/engine/scene/entity.ts",
    snippet: "export function hitTest(e: Entity, p: Point, tol: number): boolean {",
    why: "structural: the pick aperture is derived from pixels and zoom by the CALLER, so it has no default here to go stale. If one ever appears, this snippet stops matching.",
  },
  {
    of: "samePointAt",
    file: "src/engine/geometry/vec.ts",
    snippet: "Math.max(EPS, SAME_POINT_ULPS * ULP * Math.abs(reach))",
    why: "the verdict rests on this being a max() against a reach-scaled term. If it ever becomes a bare constant, the verdict is wrong and this snippet stops matching.",
  },
  /**
   * ⚠ TWO premises for one verdict, because it rests on two lines in two files:
   * that `meet` is still `toleranceFor(...)`, and that `toleranceFor` is still a
   * max() of two geometry-scaled terms. Either changing makes the verdict a guess.
   */
  {
    of: "meet_profileCheck",
    file: "src/engine/cam/profileCheck.ts",
    snippet: "? toleranceFor([",
    why: "the verdict rests on `meet` being toleranceFor over the selection's box. If it becomes a bare constant, this snippet stops matching.",
  },
  {
    of: "meet_profileCheck",
    file: "src/engine/scene/regionArea.ts",
    snippet: "return Math.max(diag * 1e-9, Number.isFinite(far) ? far * 1e-14 : 0);",
    why: "toleranceFor's own rule: both terms scale with the geometry. If either becomes absolute, this snippet stops matching.",
  },
  /**
   * ⚠ TWO premises, as `meet`'s: that the default is still the extent times the
   * relative constant, and that the extent is still S1's bounding diagonal.
   */
  {
    of: "tol_profileExport",
    file: "src/engine/cam/profileExport.ts",
    snippet: "check.extent * HEAL_RELATIVE",
    why: "the verdict rests on the default being proportional to the extent. If it becomes a bare constant, this snippet stops matching.",
  },
  {
    of: "tol_profileExport",
    file: "src/engine/cam/profileCheck.ts",
    snippet: "extent: diag,",
    why: "the extent is the linework's bounding diagonal. If it becomes anything else, this snippet stops matching.",
  },
  /**
   * ⚠ S6's three, each resting on the lines that make it proportional: the
   * constant times `scale`, and `scale` itself; and the joint allowance's max()
   * over the floor and its own `near` being the reach-scaled floor.
   */
  {
    of: "eps_kerf",
    file: "src/engine/cam/kerf.ts",
    snippet: "const eps = scale * 1e-10;",
    why: "eps is the loop's scale times a constant. If it becomes a bare constant, this snippet stops matching.",
  },
  {
    of: "eps_kerf",
    file: "src/engine/cam/kerf.ts",
    snippet: "const scale = loopScale(loop) + Math.abs(d);",
    why: "scale is the loop's own size plus the offset. If it becomes a constant, this snippet stops matching.",
  },
  {
    of: "joinTol_kerf",
    file: "src/engine/cam/kerf.ts",
    snippet: "const joinTol = scale * 1e-7;",
    why: "joinTol is the loop's scale times a constant. If it becomes a bare constant, this snippet stops matching.",
  },
  {
    of: "reach_selfIntersect",
    file: "src/engine/scene/regionSelfIntersect.ts",
    snippet: "return Math.max(near, 4 * Math.sqrt(2 * r * near));",
    why: "the tangent allowance is a max() over the floor and a radius-scaled term. If it becomes a constant, this snippet stops matching.",
  },
  {
    of: "reach_selfIntersect",
    file: "src/engine/scene/regionSelfIntersect.ts",
    snippet: "const near = samePoint(reachOf(loop));",
    why: "the floor `near` it builds on is the reach-scaled representability floor. If it becomes a constant, this snippet stops matching.",
  },
  /**
   * ⚠ TWO premises, as `meet`'s: the floor's VALUE, and that both tolerances
   * are still taken through it. Either changing makes the verdict a guess.
   */
  { of: "brep3dm", file: "src/io/threeDmImport.ts", find: /BREP_TOLERANCE_FLOOR\s*=\s*([0-9][\w.+\-e]*)/, was: 1e-7 },
  {
    of: "brep3dm",
    file: "src/io/threeDmImport.ts",
    snippet: "onSurface: Math.max(BREP_TOLERANCE_FLOOR,",
    why: "the verdict rests on onSurface (and tessellation, the line above it) being floored. If the max() goes, this snippet stops matching.",
  },
  {
    of: "brep3dm",
    file: "src/io/threeDmImport.ts",
    snippet: "const tessellation = Math.max(BREP_TOLERANCE_FLOOR,",
    why: "the same floor on the tessellation tolerance, which reaches threeDmBrep.ts as `tess`.",
  },
  {
    of: "this.effective",
    file: "src/engine/geometry/sketchTrail.ts",
    snippet: "this.effective *= 2;",
    why: "structural: a sampling stride that DOUBLES adaptively, which is what makes it a stride rather than a same-point test.",
  },
  {
    of: "minClearance_pocket",
    file: "src/engine/cam/pocketToolpath.ts",
    snippet: "if (dist(hv, ringPts[i]!) < minClearance * 0.85) return false;",
    why: "structural: minClearance is the caller-supplied cutter radius clearance (toolDia * 0.55), so it scales with the cutter rather than being a flat point-coincidence tolerance.",
  },
  {
    of: "tolerance_inference",
    file: "src/bim/element/inference.ts",
    snippet: "export function inferAt(\n  model: ElementModel,\n  raw: Point,\n  tolerance: number,\n  from: Point | null = null,\n): Inference[] {",
    why: "structural: the BIM inference tolerance is a screen-pixel pick aperture passed by the caller rather than a fixed geometric tolerance.",
  },
];

/** Adjudications whose premise no longer reads as it did. Empty is the good case. */
export function stalePremises(read = (f) => readFileSync(f, "utf8")) {
  const bad = [];
  for (const p of PREMISES) {
    const src = read(p.file);
    if (p.snippet) {
      if (!src.includes(p.snippet)) bad.push({ ...p, found: "SNIPPET GONE -- the code the verdict was written about has changed" });
      continue;
    }
    const m = src.match(p.find);
    if (!m) bad.push({ ...p, found: "PATTERN NOT FOUND -- the constant moved or was renamed" });
    else if (Number(m[1]) !== p.was) bad.push({ ...p, found: Number(m[1]) });
  }
  return bad;
}

/**
 * Adjudications resting on nothing an instrument can re-check.
 *
 * ⚠⚠ Gated to ZERO, and the gate is the point: an unverifiable judgement is
 * exactly the kind that decays into "handled". This started at two and they were
 * closed by carrying a snippet. ⚠ Neither check tests whether a verdict was
 * RIGHT when written -- every entry is still a claim with a witness.
 */
export const unverifiable = () => PREMISES.filter((p) => !p.file || (!p.find && !p.snippet));

/**
 * Scan ONE source. Exported so the gate can plant a site and run it through the
 * real scanner.
 *
 * ⚠⚠ The first version of that gate planted a fabricated ROW into `classify`,
 * which tests the bucketing and not the reading. The blindness that made this
 * tool necessary -- a pattern that could not see a tolerance behind a name --
 * lives HERE, and a planted row sails straight past it.
 */
export function scanSource(raw, file = "planted.ts") {
  const src = stripComments(raw);
  const lines = src.split("\n");
  const rows = [];
  lines.forEach((line, k) => {
    for (const m of line.matchAll(CMP)) {
      const value = resolve(m[3], src, lines, k);
      rows.push({ file, line: k + 1, rhs: m[3], value, onset: value && value > 0 ? value / ULP : null });
    }
  });
  return rows;
}

export function triage(root = "src") {
  return files(root).flatMap((f) => scanSource(readFileSync(f, "utf8"), f));
}

/**
 * ⚠⚠ UNRESOLVED IS ITS OWN BUCKET, and it did not start that way. The first
 * version folded every name it could not resolve in with the genuinely
 * scale-free ones, so seven `tol` sites, a `weld` and a `this.effective` read as
 * answered when nothing had looked at them. A bucket labelled "out of scope" is
 * where an unexamined site hides, and the count above it reads as coverage.
 */
const RELATIVE = new Set(["dist", "radius", "e.radius", "arc.radius", "seg.arc.radius", "near"]);
export const classify = (rows) => {
  const judged = (r) =>
    ADJUDICATED[r.rhs] ??
    (r.rhs === "tol" && r.file.endsWith("scene/entity.ts") ? ADJUDICATED.tol_hitTest : null) ??
    (r.rhs === "tol" && r.file.endsWith("geometry/spline.ts") && r.line === 348 ? ADJUDICATED.tol_flatEnough : null) ??
    (r.rhs === "meet" && r.file.endsWith("engine/cam/profileCheck.ts") ? ADJUDICATED.meet_profileCheck : null) ??
    (r.rhs === "tol" && r.file.endsWith("engine/cam/profileExport.ts") ? ADJUDICATED.tol_profileExport : null) ??
    (r.rhs === "eps" && r.file.endsWith("engine/cam/kerf.ts") ? ADJUDICATED.eps_kerf : null) ??
    (r.rhs === "joinTol" && r.file.endsWith("engine/cam/kerf.ts") ? ADJUDICATED.joinTol_kerf : null) ??
    (r.rhs === "sp.reach" && r.file.endsWith("scene/regionSelfIntersect.ts") ? ADJUDICATED.reach_selfIntersect : null) ??
    ((r.rhs === "tess" || r.rhs === "onSurface") && r.file.endsWith("io/threeDmBrep.ts") ? ADJUDICATED.brep3dm : null) ??
    (r.rhs === "minClearance" && r.file.endsWith("engine/cam/pocketToolpath.ts") ? ADJUDICATED.minClearance_pocket : null) ??
    (r.rhs === "tolerance" && r.file.endsWith("bim/element/inference.ts") ? ADJUDICATED.tolerance_inference : null);
  return {
    band: rows.filter((r) => r.onset !== null && r.onset < 1e8),
    far: rows.filter((r) => (r.onset !== null && r.onset >= 1e8) || judged(r)?.[0] === "far"),
    scaleFree: rows.filter(
      (r) => r.value === 0 || (r.onset === null && (RELATIVE.has(r.rhs) || judged(r)?.[0] === "relative")),
    ),
    unresolved: rows.filter((r) => r.onset === null && r.value !== 0 && !RELATIVE.has(r.rhs) && !judged(r)),
  };
};

const rows = triage();
const { band, far, scaleFree, unresolved } = classify(rows);

const DIRECT = process.argv[1] && process.argv[1].endsWith("scaleTriage.mjs");
if (!DIRECT) {
  // imported by a test -- exports only, no report
} else if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ total: rows.length, inBand: band.length, unresolved: unresolved.length, rows }, null, 2));
} else {
  console.log(`  ${rows.length} distance comparisons in ${process.argv[2] ?? "src"}\n`);
  console.log(`  ${scaleFree.length.toString().padStart(3)}  scale-free -- compared to a radius, another distance, or zero`);
  console.log(`  ${far.length.toString().padStart(3)}  onset >= 1e8 drawing units -- not reachable`);
  console.log(`  ${band.length.toString().padStart(3)}  ONSET BELOW 1e8 -- in band, measure these`);
  console.log(`  ${unresolved.length.toString().padStart(3)}  UNRESOLVED -- the tolerance is a name this cannot follow; NOT a clean bill\n`);
  if (unresolved.length) {
    const uw = Math.max(...unresolved.map((r) => `${r.file}:${r.line}`.length));
    for (const r of unresolved) console.log(`    UNRESOLVED  ${`${r.file}:${r.line}`.padEnd(uw)}  ${r.rhs}`);
    console.log("");
  }
  const w = Math.max(...band.map((r) => `${r.file}:${r.line}`.length));
  for (const r of band.sort((a, b) => a.onset - b.onset || a.file.localeCompare(b.file)))
    console.log(`    ${`${r.file}:${r.line}`.padEnd(w)}  ${String(r.rhs).padEnd(16)} onset ${r.onset.toExponential(1)}`);
}
