#!/usr/bin/env node
/**
 * Read Draft's own DXF output with an INDEPENDENT implementation.
 *
 * ⚠⚠ **The point is that it is not ours.** `spec.md` §13.2 says an AC1015 file
 * missing its handles, owners or subclass markers loads in a tolerant reader and
 * is rejected by a strict one — so the failure arrives at the recipient, about a
 * drawing they did not make. **Draft's own importer is tolerant BY DESIGN**,
 * which makes round-tripping through it a proof that Draft can read what Draft
 * wrote and nothing more. `ezdxf` is a separate implementation by other people,
 * and its `audit()` checks exactly the structure Draft's reader forgives.
 *
 * ⚠ **The samples are written by the SUITE**, not by this script:
 * `dxfR2000.test.ts` leaves both versions in `/tmp/amdr-dxf-samples`. That is
 * not laziness — `Drawing` pulls in the solids kernel's WASM, which vitest loads
 * and bare node does not, and the alternative was an oracle that could not build
 * a drawing at all.
 *
 * ## ⚠⚠ What it does NOT catch, measured rather than assumed
 *
 * Two mutants were planted separately. Renaming the `BLOCK_RECORD` table — so
 * every entity's owner pointer resolves to nothing — **failed loudly**, which is
 * the class this oracle exists for.
 *
 * **Deleting the handle and owner from every entity PASSED.** `ezdxf` assigns
 * handles on read when they are missing, so it is tolerant in exactly the place
 * a real CAD program is not. That is a hole in the verification, not in the
 * writer, and it is covered instead by a positional assertion in
 * `dxfR2000.test.ts` — which itself only started catching it after the same
 * mutant walked through the first version of that assertion.
 *
 * ⚠ **So this is one of two instruments, not the whole proof.** It owns
 * "does the structure resolve"; the suite owns "is each group where it belongs".
 *
 * ## ⛔⛔ TWO MORE MUTANTS WALKED THROUGH, measured 2026-09-19
 *
 * Taken when this oracle was wired into `npm run gate`, because a check about
 * to become load-bearing is a check whose limits have to be current rather than
 * remembered. **Both passed the ENTIRE suite — 12,288 tests — and both passed
 * here, errors 0, fixes 0:**
 *
 * 1. **`w.push(390, "F")` deleted from every LAYER record.** `dxf.ts` says two
 *    lines above that write that a LAYER without its plot-style handle is *"the
 *    single commonest reason a hand-written AC1015 file is rejected"*. `ezdxf`
 *    did not care. **Our own source names a rejection cause that our
 *    independent reader cannot see.**
 * 2. **Every entity's group 8 naming a layer the LAYER table never defines.**
 *    40 entities pointing at `<id>_MUTANT`; `ezdxf` creates layers on demand and
 *    reported nothing — not even a FIX.
 *
 * ⚠⚠ **This is the DWG inference wearing a different hat.** "Our reader accepts
 * it" cost months; *"a second reader accepts it"* is a better fact and still not
 * the one that matters. `ezdxf` is tolerant where the reference application is
 * strict, and every
 * green line this tool prints means only that `ezdxf` coped.
 *
 * ⚠ The mutant that DID die, and the reason the gate step is worth having:
 * renaming the `BLOCK_RECORD` table to `BLOCK_RECORD_MUT` left all 12,288 tests
 * green and made this exit 1 with `KeyError: 'BLOCK_RECORD_MUT'`. **Only the
 * independent reader saw it.**
 *
 * ⚠ **Deliberately NOT part of `npm test`**: it needs Python and `ezdxf`, and a
 * suite that fails on a machine without them is one somebody disables — which is
 * how a check that matters becomes a check nobody runs.
 *
 *     npm test && npm run dxf:oracle
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ⚠ The gate points this at a directory inside its own run (`tools/gate.mjs`).
const SAMPLE_DIR = process.env.AMDR_DXF_SAMPLES || "/tmp/amdr-dxf-samples";
/**
 * ⚠ The CAM laser export's two files (`profileExport.test.ts`) are audited like
 * the others AND read a second time below for what a cut file must say — which
 * way each outline runs. Their writer is `exportDxf`, so the audit is the same
 * question; the direction check is the one only a cut file asks.
 */
const PROFILE_FILES = ["profile-R2000.dxf", "profile-R12.dxf"].map((f) => join(SAMPLE_DIR, f));
const PROFILE_EXPECT = join(SAMPLE_DIR, "profile-expect.json");
/**
 * ⚠⚠ CAM S6's KERF sheet (`profileExport.test.ts`), measured below against sizes
 * worked out BY HAND in the test — not against what Draft computed, which a kerf
 * applied the wrong way round would agree with.
 */
const KERF_FILES = ["profile-kerf-R2000.dxf", "profile-kerf-R12.dxf"].map((f) => join(SAMPLE_DIR, f));
const KERF_EXPECT = join(SAMPLE_DIR, "profile-kerf-expect.json");
/**
 * ⚠ The hatch-fidelity samples (`hatchFidelity.test.ts`): a hatch with a moved
 * pattern origin, and three solid fills listed islands-first in each island
 * mode. That test already reads their CONTENT with ezdxf — where the lines sit,
 * which paths the style uses; they are here so the file STRUCTURE carrying
 * those groups is audited too.
 */
const HATCH_FILES = ["hatch-origin-R2000.dxf", "hatch-islands-R2000.dxf"].map((f) => join(SAMPLE_DIR, f));
const FILES = [
  ...["R2000.dxf", "R12.dxf"].map((f) => join(SAMPLE_DIR, f)),
  ...PROFILE_FILES,
  ...KERF_FILES,
  ...HATCH_FILES,
];

const missing = [...FILES, PROFILE_EXPECT, KERF_EXPECT].filter((f) => !existsSync(f));
if (missing.length) {
  // ⚠ The identity check, and it comes FIRST. An oracle that audits nothing
  // reports no errors, which is indistinguishable from an oracle that audited a
  // perfect file. Saying so is the difference.
  console.log(
    "NO SAMPLES to audit — run `npm test` first (dxfR2000.test.ts, profileExport.test.ts and hatchFidelity.test.ts write them).",
  );
  for (const f of missing) console.log(`  missing ${f}`);
  process.exit(2);
}

const PY = `
import sys, json
try:
    import ezdxf
except ImportError:
    print(json.dumps({"skipped": "ezdxf is not installed - pip install ezdxf"})); sys.exit(0)
def describe(x):
    return f"{getattr(x, 'code', '?')} {getattr(x, 'message', None) or x!r}"

out = []
for path in sys.argv[1:]:
    try:
        doc = ezdxf.readfile(path)
    except Exception as e:
        out.append({"file": path, "read_error": f"{type(e).__name__}: {e}"}); continue
    aud = doc.audit()
    kinds = {}
    for e in doc.modelspace():
        kinds[e.dxftype()] = kinds.get(e.dxftype(), 0) + 1
    out.append({
        "file": path, "version": doc.dxfversion,
        # ⚠ ezdxf's ErrorEntry has no __str__, so str() gives "<object at 0x...>"
        # -- a report nobody can act on. The message and code are the content.
        "errors": [describe(x) for x in aud.errors], "fixes": [describe(x) for x in aud.fixes],
        "entities": kinds, "blocks": [b.name for b in doc.blocks],
    })
print(json.dumps(out, indent=1))
`;

const script = join(mkdtempSync(join(tmpdir(), "dxf-oracle-")), "oracle.py");
writeFileSync(script, PY);

let raw;
try {
  raw = execFileSync("python3", [script, ...FILES], { encoding: "utf8" });
} catch (err) {
  console.error("could not run python3 —", err.message);
  process.exit(2);
}
const report = JSON.parse(raw);
if (report.skipped) {
  console.log(`SKIPPED: ${report.skipped}`);
  process.exit(0);
}

let bad = 0;
for (const r of report) {
  const name = r.file.replace(/^.*\//, "");
  if (r.read_error) {
    console.log(`FAIL ${name}: ${r.read_error}`);
    bad++;
    continue;
  }
  /**
   * ⛔⛔ **A FIX COUNTS. It did not, and that is how a real defect passed here.**
   *
   * `ezdxf` reports two things: ERRORS it could not resolve, and FIXES it made
   * to carry on. This printed the fixes and judged on the errors alone — so a
   * file `ezdxf` had to REPAIR before it could read it was reported `OK`.
   *
   * ⚠⚠ Measured 2026-09-08: Draft wrote every `ATTDEF` and `ATTRIB` without its
   * second subclass marker, so their TAG was invisible to a conforming reader.
   * `ezdxf` repaired **154** of them on a real drawing and **2** on the sample
   * here — and this oracle exited 0 both times. *The instrument saw it, printed
   * it, and called it a pass.*
   *
   * ⚠ A repaired file is not an interoperable file. Nothing guarantees the next
   * reader repairs it the same way, or at all — and the whole point of auditing
   * with somebody else's implementation is to hear what it had to do to cope.
   */
  const clean = r.errors.length === 0 && r.fixes.length === 0;
  if (!clean) bad++;
  console.log(`${clean ? "OK  " : "FAIL"} ${name}  ${r.version}  audit errors ${r.errors.length}, fixes ${r.fixes.length}`);
  console.log(`       entities ${JSON.stringify(r.entities)}`);
  console.log(`       blocks   ${JSON.stringify(r.blocks)}`);
  for (const e of r.errors) console.log(`       ERR ${e}`);
  // ⚠ Named, not counted: "2 fixes" says nothing a reader can act on.
  for (const f of r.fixes) console.log(`       FIX ${f}`);
}
if (report.length !== FILES.length) {
  console.log(`FAIL: ${FILES.length} files offered, the oracle reported on ${report.length}`);
  bad++;
}

/**
 * ⚠⚠ **THE CUT FILE'S DIRECTIONS, by ezdxf's parse and this script's own bulge
 * arithmetic.** CAM_SCOPE §1: parts anticlockwise, holes clockwise. Draft's own
 * round trip (`profileExport.test.ts`) reads the file with Draft's reader and
 * measures with Draft's `exactLoopArea` — the writer and the instrument would
 * share any misunderstanding of the bulge sign. Here neither is Draft's: ezdxf
 * reads the vertices and bulges, and the signed area below is written out from
 * the bulge definition (θ = 4·atan b, segment = r²/2·(θ − sin θ)).
 *
 * Checked per file: only polylines left in it (annotation stripped, blocks
 * exploded), every one closed, the unit declared on R2000 and absent on R12, and
 * — matched to the expectations by size — each outline's SIGN against its role,
 * its area, and its count of arcs still carried as bulges.
 */
const PROFILE_PY = `
import sys, json, math
import ezdxf
def signed_area(pts):
    # pts: [(x, y, bulge)], closure implicit. About the first point, for precision.
    ox, oy = pts[0][0], pts[0][1]
    total = 0.0
    n = len(pts)
    for i in range(n):
        x0, y0, b = pts[i][0] - ox, pts[i][1] - oy, pts[i][2]
        x1, y1 = pts[(i + 1) % n][0] - ox, pts[(i + 1) % n][1] - oy
        total += (x0 * y1 - x1 * y0) / 2
        if b:
            c = math.hypot(x1 - x0, y1 - y0)
            theta = 4 * math.atan(b)
            r = c / (2 * math.sin(theta / 2))
            total += r * r / 2 * (theta - math.sin(theta))
    return total
out = []
for path in sys.argv[1:]:
    doc = ezdxf.readfile(path)
    kinds, polys = {}, []
    for e in doc.modelspace():
        kinds[e.dxftype()] = kinds.get(e.dxftype(), 0) + 1
        if e.dxftype() == "LWPOLYLINE":
            pts = [(p[0], p[1], p[2]) for p in e.get_points("xyb")]
            closed = bool(e.closed)
        elif e.dxftype() == "POLYLINE":
            pts = [(v.dxf.location[0], v.dxf.location[1], v.dxf.bulge) for v in e.vertices]
            closed = bool(e.is_closed)
        else:
            continue
        polys.append({"closed": closed, "area": signed_area(pts), "arcs": sum(1 for p in pts if p[2])})
    out.append({"file": path, "insunits": doc.header.get("$INSUNITS"), "kinds": kinds, "polylines": polys})
print(json.dumps(out))
`;
const profileScript = join(mkdtempSync(join(tmpdir(), "dxf-oracle-profile-")), "profile.py");
writeFileSync(profileScript, PROFILE_PY);
const expected = JSON.parse(readFileSync(PROFILE_EXPECT, "utf8"));
let read;
try {
  read = JSON.parse(execFileSync("python3", [profileScript, ...PROFILE_FILES], { encoding: "utf8" }));
} catch (err) {
  console.log(`FAIL profile directions: ${err.message}`);
  read = [];
  bad++;
}
const bySize = (list) => [...list].sort((a, b) => Math.abs(a.area) - Math.abs(b.area));
for (const r of read) {
  const name = r.file.replace(/^.*\//, "");
  const version = name.includes("R12") ? "R12" : "R2000";
  const problems = [];
  const others = Object.keys(r.kinds).filter((k) => k !== "LWPOLYLINE" && k !== "POLYLINE");
  if (others.length) problems.push(`not stripped or exploded: ${others.join(", ")}`);
  if (r.polylines.some((p) => !p.closed)) problems.push("an outline is not closed");
  const wantUnits = expected.insunits[version];
  if ((r.insunits ?? null) !== wantUnits) problems.push(`$INSUNITS ${r.insunits} where ${wantUnits} was written`);
  const got = bySize(r.polylines);
  const want = bySize(expected.polylines);
  if (got.length !== want.length) problems.push(`${got.length} polylines read, ${want.length} written`);
  for (let i = 0; i < Math.min(got.length, want.length); i++) {
    const g = got[i];
    const w = want[i];
    const sign = w.role === "part" ? 1 : -1;
    // ⚠ Zero is its own answer: a circle whose bulges were dropped is two points
    // and encloses nothing, and "runs clockwise" would name the wrong fault.
    const how = g.area === 0 ? "encloses no area" : `runs ${g.area > 0 ? "anticlockwise" : "clockwise"}`;
    if (Math.sign(g.area) !== sign) problems.push(`a ${w.role} ${how}`);
    if (Math.abs(g.area - w.area) > 1e-9 * Math.max(1, Math.abs(w.area))) {
      problems.push(`area ${g.area} read where ${w.area} was written`);
    }
    if (g.arcs !== w.arcs) problems.push(`${g.arcs} bulges read where ${w.arcs} were written`);
  }
  if (problems.length) bad++;
  const roles = want.map((w) => w.role[0]).join("");
  console.log(
    `${problems.length ? "FAIL" : "OK  "} ${name}  directions: ${got.length} outlines (${roles}), $INSUNITS ${r.insunits}`,
  );
  for (const p of problems) console.log(`       ${p}`);
}
if (read.length !== PROFILE_FILES.length) {
  console.log(`FAIL: ${PROFILE_FILES.length} cut files offered, directions read on ${read.length}`);
  bad++;
}

/**
 * ⚠⚠ **THE KERF, MEASURED — CAM_SCOPE §4: "every S6 test asserts a measured
 * width".** ezdxf reads each polyline; this script's own arithmetic measures its
 * EXTENT (an arc's extreme points counted only where its sweep reaches them),
 * its signed area, and each arc's RADIUS; and each is compared with the size the
 * test worked out by hand — the drawn size plus or minus half the kerf. A kerf
 * applied the wrong way, at full width, or to an open path, or a corner left
 * sharp where it should be round, changes one of these numbers.
 *
 * ⚠ Tolerance: the writer's own nine decimals, in the drawing's unit.
 */
const KERF_PY = `
import sys, json, math
import ezdxf
def measure(pts, closed):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    radii = []; area = 0.0
    n = len(pts); spans = n if closed else n - 1
    ox, oy = pts[0][0], pts[0][1]
    for i in range(spans):
        x0, y0, b = pts[i]; x1, y1 = pts[(i + 1) % n][0], pts[(i + 1) % n][1]
        area += ((x0 - ox) * (y1 - oy) - (x1 - ox) * (y0 - oy)) / 2
        if not b:
            continue
        theta = 4 * math.atan(b)
        c = math.hypot(x1 - x0, y1 - y0)
        r = c / (2 * math.sin(abs(theta) / 2))
        area += r * r / 2 * (theta - math.sin(theta))
        h = c / 2 / math.tan(theta / 2)
        cx = (x0 + x1) / 2 - (y1 - y0) / c * h
        cy = (y0 + y1) / 2 + (x1 - x0) / c * h
        radii.append(r)
        a0 = math.atan2(y0 - cy, x0 - cx)
        for ang in (0, math.pi / 2, math.pi, -math.pi / 2):
            rel = ((ang - a0) if theta > 0 else (a0 - ang)) % (2 * math.pi)
            if rel <= abs(theta):
                xs.append(cx + r * math.cos(ang)); ys.append(cy + r * math.sin(ang))
    if not closed:
        area = 0.0
    return {"closed": closed, "extent": [min(xs), min(ys), max(xs), max(ys)], "area": area, "radii": sorted(radii)}
out = []
for path in sys.argv[1:]:
    doc = ezdxf.readfile(path)
    polys = []
    for e in doc.modelspace():
        if e.dxftype() == "LWPOLYLINE":
            polys.append(measure([(p[0], p[1], p[2]) for p in e.get_points("xyb")], bool(e.closed)))
        elif e.dxftype() == "POLYLINE":
            polys.append(measure([(v.dxf.location[0], v.dxf.location[1], v.dxf.bulge) for v in e.vertices], bool(e.is_closed)))
    out.append({"file": path, "polylines": polys})
print(json.dumps(out))
`;
const kerfScript = join(mkdtempSync(join(tmpdir(), "dxf-oracle-kerf-")), "kerf.py");
writeFileSync(kerfScript, KERF_PY);
const kerfExpected = JSON.parse(readFileSync(KERF_EXPECT, "utf8"));
let kerfRead;
try {
  kerfRead = JSON.parse(execFileSync("python3", [kerfScript, ...KERF_FILES], { encoding: "utf8" }));
} catch (err) {
  console.log(`FAIL kerf sizes: ${err.message}`);
  kerfRead = [];
  bad++;
}
const near = (a, b) => Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(b));
const place = (extent) => `${extent[0].toFixed(3)},${extent[1].toFixed(3)}`;
for (const r of kerfRead) {
  const name = r.file.replace(/^.*\//, "");
  const problems = [];
  if (r.polylines.length !== kerfExpected.polylines.length) {
    problems.push(`${r.polylines.length} polylines read, ${kerfExpected.polylines.length} expected`);
  }
  const byPlace = new Map(r.polylines.map((p) => [place(p.extent), p]));
  for (const w of kerfExpected.polylines) {
    const g = byPlace.get(place(w.extent));
    if (!g) {
      problems.push(`${w.name}: no outline starts at (${w.extent[0]}, ${w.extent[1]}) — the wrong size, or missing`);
      continue;
    }
    if (g.closed !== w.closed) problems.push(`${w.name}: ${g.closed ? "closed" : "open"} where ${w.closed ? "closed" : "open"} was expected`);
    if (!g.extent.every((n, i) => near(n, w.extent[i]))) {
      problems.push(`${w.name}: extent ${g.extent.join(", ")} where ${w.extent.join(", ")} was worked out`);
    }
    if (!near(g.area, w.area)) problems.push(`${w.name}: area ${g.area} where ${w.area} was worked out`);
    const wantRadii = [...w.radii].sort((a, b) => a - b);
    if (g.radii.length !== wantRadii.length || !g.radii.every((x, i) => near(x, wantRadii[i]))) {
      problems.push(`${w.name}: arc radii [${g.radii.join(", ")}] where [${wantRadii.join(", ")}] was worked out`);
    }
  }
  if (problems.length) bad++;
  const plate = byPlace.get(place(kerfExpected.polylines[0].extent));
  const size = plate ? `${(plate.extent[2] - plate.extent[0]).toFixed(6)} × ${(plate.extent[3] - plate.extent[1]).toFixed(6)}` : "?";
  console.log(`${problems.length ? "FAIL" : "OK  "} ${name}  kerf ${kerfExpected.kerf}: ${r.polylines.length} outlines measured, the plate ${size}`);
  for (const p of problems) console.log(`       ${p}`);
}
if (kerfRead.length !== KERF_FILES.length) {
  console.log(`FAIL: ${KERF_FILES.length} kerf files offered, measured ${kerfRead.length}`);
  bad++;
}
console.log(
  bad ? `\n${bad} check(s) did not pass an independent reader.` : `\nAll ${FILES.length} files pass an independent reader.`,
);
process.exit(bad ? 1 : 0);
