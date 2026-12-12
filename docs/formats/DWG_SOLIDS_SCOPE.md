# DWG 3D solids — phase 1: measured, scoped, first slice

**Written 2026-09-24**, from a request the same day: teach Draft to read DWG
solids. The witness is the author's own library model, uploaded as `Library_sketch_01.dwg`
(AC1032) and — by a ruling the same day that it be committed — committed as
`fixtures/dwg/library-sketch-solids-AC1032.dwg` (provenance and census in
`fixtures/dwg/PROVENANCE.md`). Every number below is MEASURED on that file
unless it says INFERRED. Re-measure before building on any of it.

**Rulings, 2026-09-24:** DWG solids ship in **0.6.4**; shaded solids are
coloured **by layer colour**, as the shaded view of the format owner's own CAD
program — called *the reference application* below — does by default (§4a).

---

## 1. Where the ACIS data lives — MEASURED

**Not in the solid.** The format's published specification describes a
REGION/3DSOLID/BODY record that carries its ACIS model inline (an "ACIS empty"
bit, a version, then SAT blocks or SAB bytes). None of the library model's 749 do. Their own
data opens straight at the wireframe fields — measured by reading the bits after
§20.4.1's common entity data:

| field | solid `0x10de0` |
|---|---|
| wireframe present, point present | 1, 1 |
| point (3BD) | (12288.08, 19998.60, −300.00) |
| isolines, isoline present, wires, silhouettes | 4, 1, 0, 0 |

and the objects are **53–54 bytes** (385 of them) — too small to hold a model.
The models are in the R2013+ **data storage section**, keyed by the entity's
handle:

| section | bytes |
|---|---|
| `AcDb:AcDbObjects` (the whole drawing) | 962,250 |
| `AcDb:AcDsPrototype_1b` | **5,524,992** |

That section's layout is in `src/io/convert/dwgAcDs.ts` with every offset. In
short: a `jard` header, a segment index, a `datidx` index of **750 records**
(749 ACIS models + the thumbnail PNG), `_data_` segments holding `{handle,
offset}` entries and length-prefixed items, and two `blob01` segments for the
two 427,149-byte surfaces too large for a data segment. **Every one of the 749
is SAB** — `ASM BinaryFile4`, the reference application's ACIS derivative.

### One solid, read out — handle `0x10de0`

| | |
|---|---|
| magic | `ASM BinaryFile4` |
| header ints (version, records, entities, flags) | 22300, 0, 2, 4 |
| product / writer / date | `Autodesk AutoCAD` / `ASM 232.0.1.65535 OSX` / `Thu Sep 24 05:05:32 2026` |
| mm per unit, resabs, resnor | 25.4, 1e-6, 1e-10 |
| size | 93,064 bytes, 1,529 records |
| topology | 1 body, 1 lump, 1 shell, **68 faces, 72 loops** (4 holes), 358 coedges, 179 edges, 115 vertices |
| geometry | 59 `plane-surface`, 171 `straight-curve`, 115 `point` |

⚠ **The 25.4 "mm per unit" is not the drawing's unit.** The geometry is in the
drawing's own numbers — the drawing's `INSUNITS` is 1 (inches), and the solids'
coordinates match the 2D linework's with no scale (§4). The slice passes the
numbers through unscaled, as the DWG importer does every other entity.

## 2. The census — MEASURED

### The library model: 731 `3DSOLID` + 18 `EXTRUDEDSURFACE`

| record | count | in how many of 749 models |
|---|---:|---:|
| `coedge` | 19,462 | 705 |
| `edge` | 10,349 | 705 |
| `straight-curve` | 9,713 | 405 |
| `vertex` / `point` | 7,119 / 7,119 | 705 |
| `loop` | 5,232 | 705 |
| `face` | 4,969 | 749 |
| `plane-surface` | 4,602 | 704 |
| `body` / `lump` / `shell` | 749 each | 749 |
| `ellipse-curve` | 628 (**all ratio 1 — circles**) | 303 |
| `cone-surface` | 314 (**all sine 0, cosine 1, ratio 1 — cylinders**) | 303 |
| `transform` | 271 (153 rotating) | 271 |
| `sphere-surface` | 44 (all positive radius, all whole — no loop) | 44 |
| `spline-surface`, `torus-surface`, `intcurve-curve`, `pcurve` | **0** | 0 |

Attributes (not geometry): `persubent-acadSolidHistory-attrib` 5,825,
`ptlist-eye-attrib` 887, `ref_vt-eye-attrib` 769,
`int64_attrib-name_attrib-gen-attrib` 600, `fmesh-eye-attrib` 463,
`eye_refinement` 102, `vertex_template` 102.

Per body, by the surface and curve kinds it uses:

| bodies | surfaces | curves |
|---:|---|---|
| 402 (385 solids + 17 surfaces) | plane | straight |
| 300 | cylinder + plane | circle |
| 44 | sphere | — |
| 2 | cylinder + plane | circle + straight |
| 1 (a surface) | cylinder | circle + straight |

Face sense: 3,397 forward single-sided, 972 reversed single-sided, 600 forward
**double-sided** — exactly the 18 surfaces' faces. **The whole building is
analytic: no spline surface and no intersection curve anywhere.**

### The corpus: zero solids

The 20 drawings under `Test files/CAD/` plus the four reference-application
re-saves in `fixtures/dwg/`: **no REGION, 3DSOLID, BODY or surface object in any
of them.** The data storage section reader parsed all 23 of those that have one
(1–3 records each, none an ACIS model — thumbnails and the like) without a
refusal; `6200-004 GUEST ROOM.dwg` (AC1024) has none. `Amalagtive_template.dwt`
— the 21st drawing, which a `.dwg` walk misses — has a 3-record section and no
model either.

## 3. The mapping to Draft's 3D pipeline — the reuse verdict

**Reuse is total for what the file holds.** An ACIS body and a STEP
`MANIFOLD_SOLID_BREP` are the same structure — faces on surfaces, bounded by
loops of oriented edges on curves between vertices. `acisBrep.ts` writes the
ACIS model as STEP AP214 text, record for record, and hands it to the STEP
door's own `readStepBodies` (kernel `importStep`) and `stepEntitiesFor`, so a
DWG solid is **the same `SolidEntity` / `ImportedParams` with exact `faces`**, and
a DWG sheet the same `SurfaceEntity`, that a STEP file produces. No second
mesher.

| ACIS | STEP | status |
|---|---|---|
| body → lump → shell | `MANIFOLD_SOLID_BREP(CLOSED_SHELL)` / `SHELL_BASED_SURFACE_MODEL(OPEN_SHELL)` | ✅ |
| face + sense, sided | `ADVANCED_FACE` same_sense; double-sided → open shell | ✅ |
| loop | `FACE_BOUND` (the kernel picks the outer by area) | ✅ |
| coedge / edge / vertex | `ORIENTED_EDGE` / `EDGE_CURVE` / `VERTEX_POINT` | ✅ |
| `plane-surface` | `PLANE` | ✅ |
| `cone-surface`, sine 0, circular | `CYLINDRICAL_SURFACE` | ✅ |
| `cone-surface`, sine 0, **cosine < 0** (normal toward the axis) | `CYLINDRICAL_SURFACE`, face sense turned | ✅ 2026-10-02, **witnessed** (§4d) |
| `cone-surface`, sine ≠ 0, circular | `CONICAL_SURFACE`, opening the way the face's vertices fit | ✅ 2026-10-02, ⚠ **unwitnessed**, checked (§4d); a pointed cone ⛔ |
| `torus-surface`, ring (minor < major) | `TOROIDAL_SURFACE`; whole → `VERTEX_LOOP` | ✅ 2026-10-02, ⚠ **unwitnessed**, checked (§4d) |
| `ellipse-curve`, ratio < 1 | `ELLIPSE` | ✅ 2026-10-02, ⚠ **unwitnessed**, checked (§4d) |
| `sphere-surface`, whole | `SPHERICAL_SURFACE` + `VERTEX_LOOP` | ✅ |
| `straight-curve` / `ellipse-curve` ratio 1 | `LINE` / `CIRCLE` | ✅ |
| `transform` (rotate, no reflect/shear) | applied to every point and direction | ✅ |
| `cone-surface`, ratio ≠ 1 | STEP has no elliptic cylinder — needs a rational NURBS | ⛔ refused |
| `spline-surface` (`exactsur`, procedural) | `B_SPLINE_SURFACE_WITH_KNOTS` (kernel reads it) | ⛔ refused |
| `intcurve-curve` | `B_SPLINE_CURVE_WITH_KNOTS` | ⛔ refused |
| subshell, void, reflecting transform | — | ⛔ refused |
| pcurves | not needed: the kernel inverts 3D edges onto surfaces | — |

**What is missing is on the ACIS side, never the kernel's**: the kernel already
reads cones, tori, B-spline surfaces and curves. Each ⛔ row needs its ACIS field
layout confirmed against a real file that contains one.

## 4. The first slice — built, and measured on the library model

`importDwg` now reads every ACIS-bearing object (REGION 37, 3DSOLID 38, BODY 39,
and the `*SURFACE` classes by name) through `dwgSolids.ts`. Anything not read is
refused **by reason** and echoed — `surfaces`, `curves`, `structure`,
`notStored`, `mesh` — e.g. *"3 3D solids and surfaces were not imported: their
surfaces are of a kind Draft does not read yet."*, and in French *"3 solides et
surfaces 3D n'ont pas été importés : leurs surfaces sont d'un type que Draft ne
lit pas encore."* `readDwgInto` loads the manifold kernel first when the drawing
holds a model, so every solid gets its plan outline.

| measured, `importDwg`, 2026-09-24 | |
|---|---|
| placed | **749 of 749** (731 solids, 18 surfaces); **0 refused** |
| in model space / in block definitions | 567 solids + 18 surfaces / 164 solids |
| inside out (signed volume ≤ 0) | **0 of 567** — and **567 of 567** with the face-sense logical read the other way |
| with exact faces / with a plan outline | 567 / 567 |
| triangles | **219,706** (planar bodies 5,422; cylinders 37,776; spheres 171,864) |
| import time | ~10 s (whole drawing, this machine) |
| solids' extents | x −10,328.85 … 34,905.01, y 6,047.84 … 32,482.87, z −600 … 744 |
| **the reference application's own `EXTMIN`/`EXTMAX`** | **identical to every printed digit** |
| the 2D linework's extents | x −2.4 … 12,069.9, y 18,483 … 29,686 — inside the solids' |
| solids whose plan box meets the linework's box | 567 of 567 model-space solids |

⚠⚠ **The placement oracle is the reference application's, not ours**: the
header's EXTMIN/EXTMAX are the extents it computed over model space, solids
included, and the imported solids' box is that box. The 2D linework (the
building's plan, 2,131 objects) sits inside it; the solids spread further because
the site — 282 vegetation bodies, parking, neighbouring houses — is modelled in 3D
only.

### Three facts the slice rests on, each measured with a control

1. **A face's or coedge's `TRUE` sense is `reversed`.** Read that way, 0 of 567
   solids are inside out; read the other way, 567 of 567 are.
2. **The transform is row-vector, `p·R·s + t`.** Of 153 rotating transforms, the
   row reading puts every body between z = −32 and 452; the column reading
   between −54,243 and 16,180.
3. **The 0x0a tag is TRUE** — `rotate` on exactly the 153 transforms whose
   matrix is not the identity.

### Tessellation

The STEP door's 0.05 mm is a machinist's figure; on this model it gave
2,281,178 triangles in 47 s. The slice takes a chord of **0.5% of the body's
largest radius** (about 31 facets around any circle), floored at the STEP
figure. At 0.2% it was 500,932 triangles and 17.5 s. ⚠ A tuning, not a finding.

### Tests

`src/io/dwgSolids.test.ts` (synthetic SAB models built by
`src/io/__fixtures__/acisSab.ts`: a box with three of six planes stored
inward-and-reversed, the same box forward, edges stored against their lines, a
column, a whole sphere, a rotated box whose row and column readings land on
opposite sides of an axis, an open box, a sheet, and every refusal),
`src/io/convert/dwgAcDs.test.ts` (the section layout, the stale record, the
blob route, the refusals), `src/commands/file/mergeImport.test.ts` (the echo on
both branches), and two WITNESS blocks on the committed fixture, which **always run**:
`dwgSolids.test.ts` places one model of each of the seven kinds the file holds
straight from its data storage section (**~0.3 s**), and
`src/commands/file/readDwgSolids.test.ts` imports the whole drawing once through
`readDwgInto` — 731 solids, 18 surfaces, none inside out, every one with a plan,
on the reference application's own extents (**3.9 s alone**, ~10 s under a full
suite's load). It is a file of its own because the kernel is a singleton and any
earlier load would mask a door that forgot to load it.

### Mutation testing

26 mutants over the slice, run against `dwgSolids.test.ts`, `dwgAcDs.test.ts`,
`mergeImport.test.ts` and `readDwgSolids.test.ts`, each reverted from memory in a
`finally`. **25 killed, 1 survived.** The first run had three survivors and four
killed ONLY by the witness; fixtures were added until the synthetic tests
kill them too:

| mutant | first run | now |
|---|---|---|
| face sense read backwards | killed (box) | killed |
| coedge orientation flipped | killed by the WITNESS only | killed by the half cylinder |
| edge sense flipped | killed by the WITNESS only | killed by the half cylinder |
| transform read as column | killed (rotated box) | killed |
| finite interval end not skipped | killed | killed |
| closed ignores free edges | killed (open box) | killed |
| closed ignores double-sided | **SURVIVED** | killed (closed double-sided box) |
| true cone accepted / reflection accepted | killed | killed |
| SAB TRUE/FALSE tags swapped, header peeled short, end marker not required | killed | killed |
| AcDs blob page, entry read one early, signature unchecked | killed | killed |
| refusal kinds swapped, chord 10× coarser, cylinder axis swapped, sphere radius wrong | killed | killed |
| refusal not echoed (either branch) | killed | killed |
| `facesRefused` not checked | **SURVIVED** | **SURVIVED — redundant**: the kernel already withholds a body whose face it refused (the displaced-plane case); kept for a future kernel pin, and said so at the line |
| import gate refuses solids / model looked up by wrong handle / `dwgHoldsAcisModels` false / kernel not loaded | killed by the WITNESS only | **still witness-only**: they are `importDwg` and `readDwgInto` wiring, and no DWG containing a solid can be written here — Draft's DWG writer has no 3DSOLID. They are guarded where the library file exists and nowhere else. **Since the fixture was committed they are guarded on every machine** by the full import in `readDwgSolids.test.ts`. |

⚠ The coedge and edge findings are the lesson: **a box and a full column are
oriented by the kernel whichever way their loops run**, so no fixture of those
shapes can see a sense read backwards. Measured on the library model, a flipped
coedge sense lost exactly the 2 bodies with circular ARCS — a half circle run
the other way is the other half.

**Second round, after the fixture and the colour work (2026-09-24):** the four
witness-only mutants are killed by the always-running full import in
`readDwgSolids.test.ts`; four colour mutants (faces or edges ignoring part
colours, `View3D.tsx` not passing them, the ByBlock chain dropped) are killed by
`partColours.test.ts`. **One survives**: not giving the second and later bodies
of a MULTI-LUMP solid their colour — no drawing here has a multi-lump solid, and
Draft cannot write a DWG that does (§7).

## 4a. Colour — by layer, measured by pixel (S3, done)

**The ruling: shaded solids take their layer's colour**, as the reference
application's shaded view does by default. `importDwg` already gave every solid
its entity colour through `commonInk` (a literal colour, ByLayer, or ByBlock), and
the 3D pane already shaded a loose solid through `resolveAppearance` — so a
model-space solid was right before any change. **Every one of the library model's 585
model-space bodies is ByLayer**, and shades its layer's colour.

⛔ **Inside a block it was wrong, for every block and not only DWG solids.**
`buildFaces` and `buildWireframe` painted every part of a reference the
REFERENCE's colour, while the 2D pane and the plot resolve each part through its
own layer and take ByBlock from the reference (§7.4). The library model's 18 references sit
on layer 0, whose colour is ByBackground, so their **1,536 solid parts** all
shaded the pane's default `#d8dce3`. `render3d/partColours.ts` now hands each
part its own colour to both builders, with `entityRenderer.ts`'s rule.

Measured by pixel in a WebGL render of those 18 references' faces (a detached
three.js canvas in the preview, the pane's own `buildFaces` and sRGB→linear
conversion, `MeshBasicMaterial` so a pixel IS its vertex colour; 400×400):

| | covered pixels | colours |
|---|---:|---|
| before | 7,014 | `#d8dce3` 7,014 |
| after | 7,014 | `#999999` (steel) 5,898 · `#00ffff` (channel glass) 1,066 · `#ffff00` 22 · `#a52900` 18 · `#00a500` 7 · `#ff7f00` 3 |

and under the pane's own lighting (`MeshLambertMaterial`, ambient 0.85 +
headlight 1.9): 7,014 neutral before; 5,898 neutral, 1,066 cyan and 50 other
after. The 567 model-space solids render the same before and after, in their
layers' colours — 96% of their pixels are the `#d8dce3` of the four solids on
layer 0, which is colour 7 in the file (white on a dark background).

⚠ Not measured in the running app: the preview serves the main checkout, so
the branch's `View3D.tsx` wiring is held by a source sweep in
`partColours.test.ts` instead. ⚠ Parts on an OFF or FROZEN layer are still
drawn in the 3D pane (the 2D pane skips them) — a separate, older gap.

## 4b. DXF — the same solids through the other door (2026-09-24)

Requested the same day, for 0.6.4. A DXF holds the same
ACIS model in one of two places, and `dxfImport.ts` now reads both and hands
the model to THIS slice's path (`acisModelEntities` in `dwgSolids.ts`), so a
DXF solid is the same `SolidEntity` / `SurfaceEntity`, meshed at the same chord
and refused for the same reasons in the same sentences as a DWG one.

| DXF | where the model is | reader |
|---|---|---|
| R2000–R2010 (AC1015–AC1024) | the record's own `AcDbModelerGeometry` group 1 lines, **SAT text**, each printable character stored as `159 − c` | `acisSat.ts` — `decodeSatCipher`, `readSat` |
| R2013+ (AC1027, AC1032) | the `ACDSDATA` section: an `ACDSRECORD` per model, `AcDbDs::ID` → 320 the owner's handle, `ASM_Data` → 94 the byte count and 310 the bytes as hex — **SAB** | `readAcdsData` in `dxfImport.ts`, then `readSab` |

### What was measured on the library DXFs — facts no document gave

| | |
|---|---|
| SAT version in the R2010 DXF | **21500**, `asmheader` first, 839 models |
| end marker | **none** — the reference application stops after the last record; the header's record count is the check |
| a long SAT line | **a group 3 holding the FIRST 255 characters, then the group 1 holding the rest** — 370 of them. ezdxf 1.4.4 reads it the other way round (3 appended to the 1 before), which breaks the line inside a number: read that way, 2 of 839 models were damaged |
| `A` | encodes to `^`, which a DXF escapes as `^ ` |
| layout at 21500 vs SAB 22300 | the same, except a `coedge` carries no int before its pcurve |
| layout at 400 (the R2000 DWG's inline SAT) | no entity id, no pattern pointer, no edge parameters, no `@` before a string, no int in a `vertex` — `readSat` inserts them by SHAPE so fields sit at SAB's indices |

### Measured — every DXF against the reference application's own DWG of the same model

`src/commands/file/dxfSolidsLibrary.test.ts`, against `importDwg` of
`2007_Library_final_model.dwg` (AC1032), bodies compared as a sorted multiset of
(kind, triangles, bounding box to 1e-6):

| file | placed | refused | body for body | 2D census (model space) | time |
|---|---|---|---|---|---|
| DWG (reference) | 837 (817 solids, 20 surfaces; 728 model space, 109 in blocks) | 2 `surfaces` | — | 7,386 lines, 1,437 arcs, 994 circles, 452 polylines, 200 references, 72 hatches, 3 ellipses, 1 spline | — |
| `2010_…dxf` (AC1024, SAT) | 837 | 2 `surfaces` | ✅ identical | ✅ identical | ~7–16 s |
| `2013_…dxf` (AC1027, SAB) | 837 | 2 `surfaces` | ✅ identical | ✅ identical | ~6–11 s |
| `2018_…dxf` (AC1032, SAB) | 837 | 2 `surfaces` | ✅ identical | ✅ identical | ~6–11 s |

⚠ **The two refused are the same two on every door**: 3DSOLIDs `30C98` and
`30CA4`, each with a TRUE cone (`cone-surface`, sine ≠ 0), which `acisBrep.ts`
refuses by name (§3, S4). None is inside out.

**Committed proof** (always runs): `fixtures/sat/` — one solid in SAT 21500,
SAT 400 and SAB, stating the same STEP character for character
(`acisSat.test.ts`); `fixtures/dxf-3d/` — six real records written by ezdxf as
an R2010 SAT file and an R2018 SAB file, giving the same bodies
(`dxfSolidsSubset.test.ts`), plus the reference application's group-3 layout held
with 312BC's own model. Mutation-tested: the SAT reader 19 of 19 killed; the DXF
container layer and the merge echo 12 of 12 (one survivor on the first run — a
solid's own colour — got its test).

### DXF meshes (the same day, the first slice)

`3DFACE`, polyface and polygon `POLYLINE`s and `MESH` are read by `dxfMesh.ts`
as the mesh body STL/OBJ/3DM meshes become — not through ACIS. See docs/formats/FORMATS.md.

## 4c. S2 — one parse, one mesh (2026-10-02)

**Before:** every ACIS model was written as STEP text and read twice —
`readStepBodies` (the kernel's `importStep`: parse, `meshFace` per face, and
edge, curve and defect scans Draft never reads) for the body, then
`stepEntitiesFor` → `readStepFaces` (parse again, `meshFace` per face again,
`readFaceRings`) for the exact faces. **After:** `readStepOnce` parses once,
calls `meshFace` and `readFaceRings` once per face, and builds each body by
concatenating its faces' meshes in shell order — what the kernel's
`importSolid` does — under three conditions that make it the same computation
(millimetres, nothing placed, the kernel's representation floor applied; see
its header). Any other text falls back to the two reads.

### Measured — the phases of the OLD path, 839 models of `library-final-model-AC1032.dwg`

Node 22, vitest, load average ~70 on 16 cores, so read the ratios, not the
seconds:

| phase | ms |
|---|---:|
| `readSab` / `acisToStep` | 408 / 886 |
| `readStepBodies` (whole) | 25,652 |
| — of which `parseStepFile` / `importStepFile` | 1,433 / 16,419 |
| — the remainder: the plan (`planOfBody`, manifold) and copying | ~7,800 (inferred) |
| `readStepFaces` (whole) | 14,720 |
| — of which `meshFace` / `readFaceRings` | 10,463 / 1,559 |

### Measured — old against new, the same process, interleaved

Method: `acisModelEntities` (new) against the old path kept callable in a
scratch harness, on every one of the 839 models, alternating which runs first
model by model so machine load falls on both; three rounds; `performance.now`.

| engine | round 1 | round 2 | round 3 |
|---|---|---|---|
| **WebKitGTK 605.1.15** (WebKit2 4.1 under Xvfb, the engine Draft ships on Linux; esbuild bundle, served over HTTP) | 11,650 → 6,647 ms (1.75×) | 6,708 → 3,978 ms (1.69×) | 12,577 → 7,868 ms (1.60×) |
| Node 22 (V8) | 16,637 → 8,921 ms (1.86×) | 15,417 → 8,877 ms (1.74×) | 24,210 → 13,910 ms (1.74×) |

So the solid half of an import takes **~40% less time** in the shipping engine
(1.60–1.75×). Whole `importDwg` of the 2018 save, new path, WebKitGTK: 15.5 s
under that load.

### Measured — nothing moved

Every solid and surface of all six saves of the library model (2018, 2004,
2000 DWG; 2010, 2013, 2018 DXF), imported through `importDwg` / `importDxf`
before and after, compared body by body in import order: face count, vertex
count, triangle count, bounding box, and a SHA-256 over every vertex double,
triangle index, face surface, ring, deviation and plan — **837 of 837 identical
on every door**. `dwgSolidsOneRead.test.ts` holds it on every machine: all 839
models of the committed 2018 save, old path against new, strict deep equality;
and the kernel is COUNTED — one parse, one `meshFace` per face, no `importStep`.
Mutation: 8 mutants, 8 killed (two only after a field-by-field report check
against `importStep` was added).

⚠ Found on the way, the kernel's, not Draft's: at a tessellation of 1e-9 the
kernel THROWS (`Math.max(...steps)` overflows the stack in `asWrappingRing`)
instead of refusing. Draft's floor (0.05 mm) keeps every import far from it.

## 4d. Curved solids — cones, tori, ellipses (2026-10-02)

### The two "true cones" were not cones — MEASURED

The two models every door refused (§4b), 3DSOLIDs `30C98` and `30CA4`, hold
`cone-surface` records with **sine 0 and cosine −1**: cylinders, not cones.
Each is a curved wall between two coaxial cylinders — `30C98`: radius 84,
cosine +1, and radius 60, cosine −1, both faces `forward`. The material lies
between them, so the inner face's outward normal points AT the axis: **a
negative cosine is a surface whose normal points toward its axis.** STEP's
elementary surfaces always point away from theirs, so `acisBrep.ts` writes a
`CYLINDRICAL_SURFACE` and turns the face's sense. Measured with a control:

| `30C98` / `30CA4` | consistently oriented (`closesOutward`) | signed volume |
|---|---|---|
| cosine's sign read | ✅ / ✅ | 768,399 / 151,164 |
| cosine's sign ignored | ⛔ a directed edge twice / ⛔ | 1,286,709 / 21,213,633 |

and over the whole model, **819 of 819 closed bodies** are consistently
oriented with it. Now placed on every door: **839 of 839** in the 2018, 2004
and 2000 DWG and the 2010, 2013 and 2018 DXF; the other 837 bodies byte-for-byte
as before (a SHA-256 over every vertex, triangle, surface, ring and plan, body
by body).

⚠ **Not yet identical across versions, and not because of solids:** the 2004
and 2000 saves place the same 839 bodies, but 195 of them facet differently,
because their header section is not read (`dwgHeaderSection.ts` is R2010+), so
`INSUNITS` is unknown and the mesher's floor is the millimetre one. The DXFs,
which state `INSUNITS`, match the 2018 DWG in faces, vertices, triangles and
box (to 1e-6) for all 839. `dwgR2004Import` and `dwgR2000Import` hold the
older saves to the 2018 one by layer and box to ±0.1.

### What no file here witnesses — read, and CHECKED rather than trusted

| kind | written as | the check that makes a wrong reading refuse |
|---|---|---|
| true cone (sine ≠ 0) | `CONICAL_SURFACE` | the base circle and half-angle allow two cones (opening along the normal or against it); the face's vertices must fit exactly one. **The sign convention is never used.** A pointed cone — every vertex on its base — fits both and is refused |
| torus (minor < major) | `TOROIDAL_SURFACE`; a loopless whole torus as a `VERTEX_LOOP` | the field order (centre, axis, major, minor, `u`) is NOT in the SAT document: fields are read by type, so another layout refuses; radii the wrong way round make a tube wider than its ring, refused; every vertex must be on the tube |
| ellipse (ratio < 1) | `ELLIPSE` | both ends of every edge on it must be on it |
| any of these, or a negative cosine | — | the meshed body must be consistently oriented with a positive volume (`closesOutward` in `dwgSolids.ts`), which catches a NORMAL read the wrong way — a negative minor radius is read as the negative cosine is |

"On" is within ten of the model's own `resabs`, which is in the model's units.

**Meshed at the drawing's tolerance**, as every other solid (0.5% of the
body's largest radius, floored at 0.05 mm) — a torus also by its TUBE, and
never finer than a chord that caps one torus at `TORUS_TRIANGLES` (100,000).
⚠ MEASURED: the kernel meshes a whole torus on a square grid sized by the RING
and twice as fine each way as π/√(2c/ρ): a ring of 10,000 with a tube of 1 gave
**2,000,000 triangles in 70 s** before the cap; three proportions are held
under it.

**Proof** (`dwgSolidsCurved.test.ts`, synthetic fixtures from
`__fixtures__/acisSab.ts`): a frustum stated four ways (from either end, either
sign of sine) gives the same solid, within 2% of πh(r0² + r0·r1 + r1²)/3; a
torus within 2% of 2π²Rr², stated with a positive or a negative minor radius; a
tube within 2% of π(R² − r²)h; a column cut at a slant within 2% of πr²h. And
**by refinement, not a threshold**: as the chord halves (0.4 → 0.05 on the
cone, 0.2 → 0.025 on the torus), the worst distance of every vertex and
triangle centroid from the analytic surface — computed from the fixture's
dimensions — falls every time and stays inside each chord.

**Mutation:** 13 mutants over `acisBrep.ts` and `dwgSolids.ts`, run against
`dwgSolidsCurved.test.ts` (and `dxfSolidsSubset` / `dwgSolids` where named):
**13 killed** — the torus vertex check only after a fixture with a rim OFF the
tube was added (every torus fixture before it was whole, with no vertex to
check).

### Still refused, and why

| | why |
|---|---|
| `spline-surface` (`exactsur` and procedural), `intcurve-curve` | no witness, and the SAT document shows a B-spline's subtype header (`nubs 3 3 open open none none 3 2`) but leaves its knot and control-point data out. The kernel reads `B_SPLINE_SURFACE_WITH_KNOTS`; the ACIS side is the gap |
| pointed cone | its vertices cannot say which way it opens; an apex stored as a degenerate edge (no curve) has never been seen |
| elliptic cone or cylinder | STEP has no elementary surface for it |
| self-intersecting (spindle) torus | not read |

## 5. Sources, and their terms

| source | used for | terms |
|---|---|---|
| **the format's published specification** (public download) | the DWG container, §20.4.1 common entity data, the 3DSOLID record, the data storage section's vocabulary | published for free download; the same source every other DWG reader here uses |
| **Spatial Corp., *SAT Format D 7.0*, Chapter 2 "SAT Save File Format"** (2001; copy at `paulbourke.net/dataformats/sat/sat.pdf`) | SAT/SAB structure: header fields, entity records, pointer = tag 12, subtype = tags 15/16, terminator = tag 17, the field order of body/lump/shell/face/loop/coedge/edge/vertex/point/transform/plane/cone/ellipse, the version constants | openly distributed documentation of a save format its first page calls *"an open format"*, published so that applications not built on ACIS can read it. © Spatial Corp.; read, not copied into the code beyond field names. |
| **ezdxf 1.4.4** (MIT) | READ as a cross-check of the DXF container layer (`sections/acdsdata.py`, `entities/acis.py`, `tools/crypt.py`) and of the SAT version features (`acis/const.py`); RUN to write fixtures and as an independent decoder. Nothing copied | MIT |
| **The library model saved as DXF R2010/R2013/R2018 and DWG R2000/R2004** (the private root's `library/`) | the SAT versions, the group 3 rule, the missing end marker, the ACDSDATA layout; the acceptance above | the author's own files; allowed as fixtures (relayed 2026-09-24) — a subset is committed |
| **The author's `Library_sketch_01.dwg`** | every other SAB tag width, the extra pointer after the entity id, the TRUE/FALSE sense words, the transform convention, the AcDs offsets | the author's own drawing, committed as a fixture by the ruling of 2026-09-24 |

**No proprietary SDK, no non-public specification, no new dependency.** No ACIS
or ASM toolkit was used or read.

## 6. The remaining slices — honest sizes

| slice | what | size | blocked on |
|---|---|---|---|
| S2 | ✅ **DONE 2026-10-02 — one parse and one mesh per model** (`readStepOnce` in `stepSurfaces.ts`, §4c). Still one STEP text and one parse PER MODEL, not per drawing: the parse is ~5% of the solid time, the kernel's `meshFace` and the plan projection (`planOfBody`) are the rest | — | — |
| S3 | ~~Colour by layer~~ — **done**, §4a. DWG `MATERIAL` objects (3 in the file) stay out of scope | — / M | — |
| S4 | ✅ **True cones, tori, elliptic edges — DONE 2026-10-02, unwitnessed but checked** (§4d). ⛔ Still refused: pointed cones (the face cannot say which way it opens), elliptic cones and cylinders, self-intersecting tori | — | a DWG containing one, to turn "checked" into "witnessed" |
| S5 | **`spline-surface` `exactsur`** (stored B-spline) and **`intcurve-curve`** with a stored `bs3_curve` → `B_SPLINE_*` | M–L | a witness file; the knot/control-net layout |
| S6 | **Procedural spline surfaces** (sweep, loft, offset, blend) — ACIS may store only a summary, not the approximation (`APPROX_SUMMARY_VERSION` in the source document) | L–XL, possibly not reachable from open documentation | a witness; may need an evaluator per surface kind |
| S7 | ✅ **DONE 2026-09-24 — pre-R2013 drawings**, the model INSIDE the 3DSOLID record (`readDwgInlineAcis` in `convert/dwg.ts`, `docs/formats/DWG_R2007.md`): the library's R2007 DWG (SAB 21200, 749 of 749), R2004 (SAB 20800, 837 of 839 — `readSab` now inserts the vertex int 20800 omits) and R2000 (SAT 400 via `acisSat.ts`, 837 of 839), each against the same model saved as 2018 | — | — |
| S8 | **REGION and BODY** objects — same code path, never met | S | a witness |
| S9 | Voids, subshells, multiple shells per lump | S–M | a witness |
| S10 | **Writing solids back to DWG** — ⚠ **as POLYFACE MESHES since 2026-10-02** (`dwgPolyface.ts`, `docs/formats/DWG_WRITER_GAPS.md` item 14): the faces Draft draws, the solidity reported lost. A real 3DSOLID — SAB in the data storage section — is still not written: nothing here can prove the reference application's modeller accepts a body Draft writes | L | the whole ACIS writer, AND an oracle for it (the reference application's re-save of one) |

## 7. Risks

- **Every refused kind is refused for want of a witness, not of a kernel.** A
  drawing with a spline-surfaced roof will say *"N 3D solids … were not
  imported"* until S5 lands. That is the honest state, and it is said.
- **The AcDs layout was measured on one AC1032 file** (and parsed without refusal
  on 23 more whose sections hold no model). An AC1027 drawing with solids has
  never been read.
- **Import time** is ~10 s for this model, all in the kernel. A larger model
  scales with its curved faces.
- **Three measured facts (§4) have one witness each** — one drawing. The
  committed fixture holds them on every machine; a second drawing from another
  version of the reference application would be the first independent check.
- **`file` on a DWG solid is empty.** `importDwg` has no path; the STEP door's
  entities carry one. Cosmetic, recorded.
- **A solid of several lumps** becomes several bodies, each given the object's
  colour and hidden flag. No drawing here has one, so that path is untested.

## 8. Not done in phase 1

- Nothing reads the ACSH history objects (`ACSH_EXTRUSION_CLASS` 639,
  `ACSH_BOX_CLASS` 56, `ACSH_SPHERE_CLASS` 44, `ACSH_BOOLEAN_CLASS` 8,
  `ACSH_HISTORY_CLASS` / `ACAD_EVALUATION_GRAPH` 731 each). The B-rep is the
  shape; the history is how it was made, and only parametric editing needs it.
  They still appear in the unmapped census.
