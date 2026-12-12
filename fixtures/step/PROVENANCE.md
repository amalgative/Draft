# STEP fixtures — where they came from

Draft's STEP tests must not read a sibling repository's test data: a fixture
that can move or change under you is not a fixture. These are copies, and this
file is what makes them traceable.

⚠ *2026-10-18:* the kernel goes public at 0.6.6 as github.com/amalgative/GeoK, ONE
fresh commit without history. The kernel commits named below (`071a255…`, `fe34a65`,
`bbfe6bf` and the rest) are of its private history and do not exist there, and its
internal notes are not published with it. Its `test/step/fixtures/` is published,
but not byte for byte: measured on its staged public commit, `a.step` and `e.step`
there have the producer fields of the STEP header emptied and the `PRODUCT` name
replaced, so they differ from the copies here in those lines and in no geometry.

| file | origin |
|---|---|
| `nist-ftc-11-mm.stp` | NIST, `NIST-PMI-STEP-Files/AP203 geometry only/nist_ftc_11_asme1_rb.stp`. Downloaded 2026-09-06 from <https://www.nist.gov/system/files/documents/noindex/2024/06/19/NIST-PMI-STEP-Files.zip> (13,976,599 bytes, sha256 `8fa78429e6d8d9b0d7681d223b6aa9ec98c3772185c55b1a0e3679b21c181911`). AP203, **millimetres**, 6 faces. |
| `nist-ftc-06-inch.stp` | Same archive, `AP203 geometry only/nist_ftc_06_asme1_rd.stp`. AP203, **INCHES** (`CONVERSION_BASED_UNIT('INCH')`, 25.4 mm), 144 faces. ⚠ It also carries a `GEOMETRIC_CURVE_SET` (#95, 107 curves) outside its B-rep, which the kernel does not import; since kernel `73ec76e` it says so, as `step.lost.looseGeometry` — the only fixture here that does. At the same pin it meshes to 19,888 triangles at 0.05 mm (23,940 at `db442e8`); **19,872 at `6f75b29`** (168,948 at 0.005 mm, from 168,956), measured through Draft's STEP import at both pins, verdicts unchanged. |
| `box-refkernel-inch.step` | **Derived from `box-refkernel.step` in this repository.** Its `LENGTH_UNIT` entity `#346` is replaced by `CONVERSION_BASED_UNIT('INCH')` of 25.4 mm, with three new entities at ids 900-902; the highest id in the original is 350. **Nothing else differs** — every `CARTESIAN_POINT`, face and edge is byte-identical. |
| `partial-body-offset-surface.step` | **Derived from `box-refkernel.step` in this repository**, constructed by the geometry kernel session 2026-09-23. The entire diff is one line made two: `#32 = PLANE('',#33);` becomes `#32 = OFFSET_SURFACE('',#351,0.,.F.);` plus `#351 = PLANE('',#33);` — the same plane, at offset 0, in a surface type the kernel does not read. **5 faces mesh, 1 refuses `stepUnsupportedSurface`, and the body is WITHHELD** — measured identical at kernel `bbfe6bf` and `4f4a600`. It exists because `nist-ftc-11-mm.stp` was the only real file that withheld a partly built body, and the kernel's closed-circle fix makes it build 6 of 6. ⚠ **It stops being a witness the day the kernel reads `OFFSET_SURFACE`**; the kernel session has undertaken to name this file in any such change. |
| `sphere-corner-r015.step`, `sphere-corner-r10.step`, `sphere-corner-r015-withheld.step` | **Written by hand on 2026-09-23 on the scaffold of `sheet-open-shell.step`** (its header, product records and unit context, byte for byte); only the shell is new. One `OPEN_SHELL` holding one `ADVANCED_FACE` on a `SPHERICAL_SURFACE` — the octant `x, y, z ≥ 0` of a sphere at the origin, bounded by the equator and two meridians, three `CIRCLE` edges. **`r015` and `r10` differ ONLY in the radius** (0.15 and 10; seven lines, all the same number). `-withheld` is `r015` plus a second face, the quarter disc under it, on `OFFSET_SURFACE` of a plane at 0 — the `partial-body-offset-surface.step` technique. Measured at kernel 0.0.2 and tessellation 0.05 mm: **`r015` is delivered 0.0634 mm off** (`metRequestedTolerance` false — one triangle, every edge on the boundary, `facesBoundaryLimited` 1), **`r10` meets it** (374 triangles, 0.0494), and **`-withheld` is withheld** (1 face refused, 0 triangles, the kernel still reporting 0.0634); the same file with a plain `PLANE` meshes both faces. ⛔ **Re-measured at kernel `73ec76e` (Draft's pin since 2026-09-23), through the kernel at both pins:** the kernel's `5e63af9` fixed the one-triangle defect, so **`r015` now MEETS 0.05** (3 triangles, 0.0439 = 0.15 × (1 − 1/√2), `true`), `-withheld` is still withheld but the kernel now reports it `true` at 0.0439, and `r10` meets with 180 triangles (0.0499) — **174 at `6f75b29`** (1,659 at 0.005 mm, from 1,663), still meeting, measured through Draft's import at both pins. **The warning's real-file witness is `sphere-corner-r100000.step`**, below; and Draft's rule that a WITHHELD body over tolerance is not listed lost its real-file witness at this pin — `-withheld` no longer misses — until `sphere-corner-r100000-withheld.step`, below, replaced it on 2026-09-24. They exist because no fixture here missed its tolerance, and STEP import said nothing when a body did. ⚠ Hand-written geometry is what this file warns against below — acceptable here because what they witness is the KERNEL's report on them, which is measured, not the shape of a real part. Four FreeCAD surface-mount parts on this machine (`0805/1206/1812/2512_SMD.stp`, radius-0.15 spheres) miss by the same figure to fourteen digits; they are CC-BY-SA and 0.5 MB each, so they are not copied here. |
| `sphere-corner-r100000.step` | **`sphere-corner-r10.step` with its seven radius literals changed, `10.` → `100000.`** (verified by diff; nothing else differs), built by the geometry kernel session on 2026-09-23. It misses its tolerance for an HONEST reason: meeting it needs **1,574,218 triangles** (measured by the kernel session and recorded in its internal hand-off notes at `fe34a65`, which are not in its public repository; first estimated as ~900,000) and the kernel's default budget is 100,000, so refinement stops at the cap. Measured through Draft at kernel 0.0.2 (`db442e8`): placed as a surface, 1 face, 0 refused, `metRequestedTolerance` false, ≥ 99,000 triangles; the kernel measured it identical at `8991df3` and at `5e63af9`. Identical again at `73ec76e`, measured through the kernel at both pins: 100,000 triangles, 89.0 off, `false`. At `6f75b29` (measured through Draft's import at both pins): 100,000 triangles, `false`, 89.0 off (89.0167 → 89.0181 — the kernel's `ab62289` measures a triangle to the NEAREST surface point). **It exists because `sphere-corner-r015.step` misses through a kernel DEFECT that `5e63af9` fixes** (r015 then meets, 3 triangles, 0.0439) — the accuracy warning would otherwise lose its witness at that pin move. ⚠ **Its dependency is the BUDGET**: a `DEFAULT_TRIANGLE_BUDGET` past about 1.6M, or Draft passing a larger `triangleBudget`, could make it meet. The kernel session records the file beside that constant. ⚠ **And a second, found by the kernel session writing that note:** `MAX_FACE_TRIANGLES` (1,000,000) refuses a face on its PREDICTED size before the budget applies. Were that limit or the prediction to change, this face would REFUSE (`stepMeshTooLarge`) instead of missing — the test's `facesRefused` 0 assertion is what would say so. The exact count and the 89.0 deviation are incidental and NOT pinned. |
| `sphere-corner-r100000-withheld.step` | **`sphere-corner-r015-withheld.step` with its ten radius literals changed, `0.15` → `100000.`** (verified by diff: substituting back gives the original byte for byte; nothing else differs), built by the geometry kernel session on 2026-09-24 (its `kernel-wip-patches/`; sha256 `539dd28e…e292b303`). It is the witness of Draft's rule that **a WITHHELD body is not listed as placed less accurately, even when it misses** — the rule `-withheld` stopped exercising at the pin move to `73ec76e`, when its sphere face began to meet. The sphere face is budget-bound as in `sphere-corner-r100000.step`, so it MISSES; the `OFFSET_SURFACE` face is refused, so the body is withheld. Measured by the kernel session at `73ec76e`, and **re-measured through Draft's STEP import on 2026-09-24**, at tessellation 0.05 mm: `metRequestedTolerance` false, `worstSurfaceDeviation` 89.0 (89.0167) at the report level and on the solid, 1 face meshed, 1 refused (`stepUnsupportedSurface`, `OFFSET_SURFACE` #90), 0 triangles delivered, nothing placed, `bodiesOverTolerance` EMPTY, and the import says *"A body was left out…"*; `lost` = parametricHistory, exactSurfaces, openShellHasNoVolume, refusedFaces, incompleteBodyWithheld. About 4 s an import, budget-bound. ⚠ **Pinned at 0.05 mm ONLY**: at 0.005 the kernel refuses the sphere face too (`polygonTooManyVertices`, 7452 > 4000) and reads `true` with nothing meshed (measured through the kernel, same day) — no longer a missed body. ⚠ **Two kernel dependencies**: the triangle budget must still bind on this octant (`DEFAULT_TRIANGLE_BUDGET`, `MAX_FACE_TRIANGLES` — the same two as `sphere-corner-r100000.step`), and `OFFSET_SURFACE` must stay refused (kernel `de00260`); were either to change, the body would be placed or not miss, and the test's `false` / `facesRefused` 1 assertions say which. ⚠ **The 89.0 is the value measured at `73ec76e`, not an assertion** (89.0181 at `6f75b29`, still withheld, 0 triangles, `bodiesOverTolerance` empty): the kernel's pending pole fix (P4) touches this octant's pole corner and may move it. `stepToleranceReporting.test.ts` pins only the stable part — missed, withheld, not listed, said withheld. |
| `box-refkernel.step` | `test/step/fixtures/a.step` in Amalgative-geometry-kernel, at commit `071a25574208a2e4aef6a6b01bd980dffc8937b9`. Written by the STEP processor of **version 7.4 of an independent, industry-standard open-source B-rep kernel** (called *the reference kernel* below), AP214. A **30 x 20 x 10 mm box** at the origin: 6 `ADVANCED_FACE`, meshing to 24 positions and 12 triangles, `CLOSED_SHELL`. |
| `bspline-refkernel.step` | `test/step/fixtures/e.step` in Amalgative-geometry-kernel, at commit `071a25574208a2e4aef6a6b01bd980dffc8937b9` — the same commit `box-refkernel.step` came from. **Four `B_SPLINE_SURFACE_WITH_KNOTS` faces**, which is why it is here: every other fixture in this directory is analytic, so Draft had NO coverage of the B-spline path at all until 2026-09-18. ⚠ **The pin move to `6f75b29` (kernel `ab62289`, a B-spline triangle measured to the nearest surface point rather than over-read) took it from 1,352 to 188 triangles at 0.05 mm and from 18,422 to 516 at 0.005 mm**, still meeting both (worst 0.04972 → 0.05000 and 0.004999 → 0.005000 — now the true distance), `lost` and refusals unchanged; measured through Draft's STEP import at both pins. |

## ⚠⚠ Three DIFFERENT dimensions, and that is the point of it

It is called `box`, not `cube`, because it is 30 x 20 x 10 — and the difference
matters more than the name. **A cube cannot distinguish an axis swap**: read `y`
where `z` is meant and every assertion still passes. This box's three spans are
distinct, so a transposition anywhere in the flat-array round trip changes a
number a test can see.

⚠ This file's first version of this note called it "a 20mm cube". Nothing had
measured it; the figure was invented to sound concrete, and the first test to
check the footprint's extent returned 30. **An illustrative number becomes a fact
the moment it is written down** — so the spans above are measured, and the check
that measures them is `stepImport.test.ts`.

## ⚠ Why a reference-kernel file and not a hand-written one

`Dev/Test files/STEP/` holds hand-written fixtures, and their README says why
they stop where they do: *"Hand-writing a valid solid B-rep is ~100 entities and
I would be guessing at some of them; a fixture that is wrong in a way nobody
notices is worse than no fixture."* They exercise the parser and the units. For
**geometry** the writer has to be independent and industry-standard, which is
the property the reference kernel has and a file we wrote ourselves does not.

## ⚠⚠ What this fixture is FOR, which is not "a box imports"

A box is the case that catches the mesh trap. The kernel meshes STEP faces
separately, so this file's 8 corners arrive as **24 positions** — three indices
at each corner — and no edge is shared by exactly two triangles. Handing that
straight to `meshBoolean` refuses `meshNotClosed`.

A **torus** does not catch it: its tessellation is already index-manifold and
passes without welding. So the trivial fixture is the discriminating one here,
which is the opposite of the usual instinct. Anyone replacing this file with
something more interesting should keep a box.

## ⚠⚠ The NIST files, and why two files that import NOTHING earn their place

NIST's MBE PMI models are the reference corpus for STEP conformance testing —
exported from commercial CAD, and what a supplier's part actually looks like.
They are US Government work; NIST's terms say *"The test cases, CAD models, and
STEP files can be used without any restrictions"*, asking only for
acknowledgement and no use of their logo. Downloaded with the owner's authorisation
on 2026-09-06.

**Every one of the 33 files in that archive refuses EVERY face**, with a single
reason — `geometry.refuse.stepNoParameterCurve`. Each yields a body with zero
triangles, an empty plan, and nothing on screen. The kernel's own fixtures all
carry parameter curves because the reference kernel writes them; these do not,
and pcurves are optional in AP203.

⚠ So these two are here to pin the case that would otherwise have shipped: a
drafter told *"1 body imported"*, looking at a blank canvas. `readStepBodies`
now drops a body with no triangles and counts it in
`report.bodiesWithoutGeometry`, and these fixtures are what holds that.

⚠⚠ `nist-ftc-06-inch.stp` is here for a second reason: **it is the only
non-millimetre file in this repository.** Everything else — including all 15 of
the kernel's fixtures — is metric, which is exactly the population that cannot
see a unit-frame defect. The kernel's `report.tolerance` was found on 2026-09-06
to be 25.4x out on inch files, invisible to 1,300 metric tests. Do not replace
this file with a metric one on the grounds that it imports no geometry either.

## ⚠⚠ Why a DERIVED inch file as well as a real one

`nist-ftc-06-inch.stp` is a genuine third-party inch file and it is the better
evidence that Draft handles real non-metric input. But it is a *different file*
from everything else here — different geometry, different exporter, different
face count — so a difference in what Draft does with it cannot be attributed to
its units rather than to any of the rest.

`box-refkernel-inch.step` can. It is one entity different from a file already in this
directory, so:

> **A pair differing in ONE thing is the only kind that can attribute a
> difference to that thing.**

⚠ It is also the only inch file here whose faces MESH — every NIST file refuses
all of its faces, so none of them can test geometry under a unit conversion.

⚠⚠ The technique is the geometry-kernel session's, adopted the same day: their
`a-inch.step` is their `a.step` with one entity changed. Keep both kinds. The
real file proves the format is handled; the derived pair proves *what* changed.

## ⚠⚠ DERIVED, NOT EXPORTED — `sheet-open-shell.step`, `two-sheets.step`

**Neither came out of a CAD system.** Both are `box-refkernel.step` with its shell
records rewritten by hand, and they are here because **no real file in this
corpus exercises the case they cover.**

```
sheet-open-shell.step   MANIFOLD_SOLID_BREP -> SHELL_BASED_SURFACE_MODEL
                        CLOSED_SHELL        -> OPEN_SHELL
                        ADVANCED_BREP_SHAPE_REPRESENTATION
                                            -> MANIFOLD_SURFACE_SHAPE_REPRESENTATION
                        ⚠ a SHEET BODY: it has no inside, so it must import as a
                        SURFACE rather than a solid. All four supplier fixtures
                        are closed single bodies and none can test this.

two-sheets.step         the same six faces split across TWO open shells,
                        #16 taking three and #9016 the other three
                        ⚠⚠ the only fixture with more than one body. Matching
                        faces to bodies BY ORDER passed all ten tests without
                        it; with it, the second body arrives holding the first
                        body's faces and the test says so.
```

⚠ **The geometry is unchanged** — same vertices, same faces, same placements. Only
the records that say *what the faces add up to* differ, which is exactly the
question both fixtures exist to ask.

⚠ **Do not treat their `closed` flags as evidence about real exporters.** They are
evidence about Draft's reading of a legitimate STEP spelling that the reference
kernel did not happen to emit here.
