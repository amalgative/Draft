# samples

Files **Draft wrote**, committed so they can be opened in other CAD applications
on machines that are not this one — above all in the DWG format owner's own CAD
program, called *the reference application* below.

> ⚠ This is the opposite of `fixtures/`. Everything there is real output from
> another application, captured as INPUT to test a reader. Everything here is
> Draft's own output, and its only purpose is to be tested by something Draft
> cannot run.

## `draft-written-layouts-AC1032.dwg` — added 2026-10-02, NOT YET OPENED IN THE REFERENCE APPLICATION

236 KB, `AC1032`, inches. The sheets DWG export writes since 2026-10-02: a
96 × 48 plan in model space, and three sheets — `A-101` (36 × 24: a border,
`PLAN`, a window at `1/4" = 1'-0"` and a LOCKED one at 1:8), `A-102` (17 × 11:
a border and a window at 1:16 that is OFF; a fourth window with a triangular
boundary was refused) and `Cover` (11 × 8.5, empty). **A separate file on
purpose**: `draft-written-AC1032.dwg` has only the empty starting sheet, and
its byte check is what proves such a drawing is written exactly as before.
Written by `dwgLayoutSampleDrawing`; regenerate with

    DWG_EXPORT_LAYOUTS_SAMPLE=samples/draft-written-layouts-AC1032.dwg npx vitest run src/io/dwgExportLayouts.test.ts

and it is checked byte for byte on every run. **Its checklist is in
`docs/formats/DWG_WRITER_GAPS.md` item 13** — `AUDIT`, the tabs, each window's scale, lock
and on/off, the paper the reference application shows, and a `SAVEAS` to send
back.

## `draft-written-solids-AC1032.dwg` — added 2026-10-02, NOT YET OPENED IN THE REFERENCE APPLICATION

469 KB, `AC1032`, millimetres. Seven 3D solids as the polyface meshes DWG
export writes since 2026-10-02: a box, a raised cylinder, a sphere, an L-shaped
extrusion, a cube turned 30° about X, a tetrahedron read from a file, and a box
inside block `PEG`. A separate file, as the others. Written by
`dwgSolidSampleDrawing`; regenerate with

    DWG_EXPORT_SOLIDS_SAMPLE=samples/draft-written-solids-AC1032.dwg npx vitest run src/io/dwgPolyface.test.ts

and it is checked byte for byte on every run. **Its checklist is in
`docs/formats/DWG_WRITER_GAPS.md` item 14** — `AUDIT`, the shaded bodies, `LIST`, whether
`CONVTOSOLID` takes one, and a `SAVEAS` to send back.

## `draft-written-layer-materials-AC1032.dwg` — added 2026-10-03, NOT YET OPENED IN THE REFERENCE APPLICATION

236 KB, `AC1032`. The materials sample below plus LAYER MATERIALS (0.6.6): three
lines, on `0`, on `WALLS` (red) and on `FINISH` (blue), with `WALLS` naming
`Concrete`, `FINISH` naming `Plaster` and `0` naming `Global`. **A separate file
on purpose**: the materials sample's layers all name `Global`, as in every
reference-application drawing measured, and its unchanged bytes prove a drawing
whose layers carry no material of their own is written exactly as before. Written
by `dwgLayerMaterialSampleDrawing`; regenerate with

    DWG_EXPORT_LAYER_MATERIALS_SAMPLE=samples/draft-written-layer-materials-AC1032.dwg npx vitest run src/io/dwgExportMaterials.test.ts

and it is checked byte for byte on every run. **Its checklist is
`docs/formats/DWG_WRITER_GAPS.md` item 12, steps 7–10** — `AUDIT`, the Layer Properties
Manager's Material column, a line's ByLayer, and a `SAVEAS` to send back.

## `draft-written-materials-AC1032.dwg` — added 2026-10-02, NOT YET OPENED IN THE REFERENCE APPLICATION

236 KB, `AC1032`. Two lines, on `0` and on `WALLS`, and the materials DWG export
writes since 2026-10-02 (MAT-6): the reference application's `ByLayer`, `ByBlock`
and `Global` (with `Global`'s four scaled maps and their `*TILE` records),
`Concrete` — every field the body carries off its default, two scaled maps — and
`Plaster`, at the defaults. **A separate file on purpose**:
`draft-written-AC1032.dwg` has no materials, and its byte check is what proves a
drawing without them is written exactly as before. Written by
`dwgMaterialSampleDrawing`; regenerate with

    DWG_EXPORT_MATERIALS_SAMPLE=samples/draft-written-materials-AC1032.dwg npx vitest run src/io/dwgExportMaterials.test.ts

and it is checked byte for byte on every run. **Its checklist is in
`docs/formats/DWG_WRITER_GAPS.md` item 12** — `AUDIT`, the Materials Browser, the editor's
values for `Concrete`, and a `SAVEAS` to send back.

## `draft-written-dimensions-AC1032.dwg` — added 2026-10-02, NOT YET OPENED IN THE REFERENCE APPLICATION

236 KB, `AC1032`. The five dimension kinds DWG export writes since 2026-10-02 —
aligned, angular, radius, diameter and three ordinates — and the lines, circles
and plate they measure, nothing else. **A separate file on purpose**: adding
them to `draft-written-AC1032.dwg` would renumber the handles four
reference-application re-save tests compare. Written by
`dwgDimensionSampleDrawing`; regenerate with

    DWG_EXPORT_DIMENSIONS_SAMPLE=samples/draft-written-dimensions-AC1032.dwg npx vitest run src/io/dwgExportDimensionKinds.test.ts

and it is checked byte for byte on every run, as the file below is. **Its
checklist is in `docs/formats/DWG_WRITER_GAPS.md` item 11** — `AUDIT`, a `LIST` table, one
grip per kind, and a `SAVEAS` to send back.

## `draft-written-AC1032.dwg`

236 KB, header `AC1032` (the 2018 format). Written by `exportDwg`, regenerate
with:

    DWG_EXPORT_SAMPLE=samples/draft-written-AC1032.dwg npx vitest run src/io/dwgExport.test.ts

**It is checked byte for byte on every run.** `dwgExport.test.ts` compares this
file against what the writer produces now and fails if they differ — a committed
generated file otherwise becomes a picture of a program that no longer exists,
and there is no way to tell that by looking at it. If that check fails, the file
is stale rather than wrong: regenerate it, and say in the commit what changed,
because whoever last opened it elsewhere was testing an older writer.

⚠ **Regenerated 2026-10-03 (the ruling on Q9), md5 `e38baebb…`**: the two `*D`
blocks' BLOCK entities are named `*D2` and `*D3`, every part of both pictures
carries transparency ByBlock, and the closed filled arrowheads are ByLayer
weight — what the reference application wrote back in its re-save. Nothing else
changed (20 records, measured object by object).
`draft-written-dimensions-AC1032.dwg` changed the same way. The AUDIT steps are in
`docs/formats/DWG_WRITER_GAPS.md` item 10.

### What is in it

Four layers — `0`; `WALLS`, red and locked; `FROZEN-LAYER`, green, frozen and
not plottable; and `DEFPOINTS`, not plottable, which the dimensions' definition
points sit on.

| entity | layer | |
|---|---|---|
| line | `0` | (0, 0) to (100, 50) |
| line | `WALLS` | (10, 20) to (30, 40) |
| circle | `WALLS` | centre (5, 6), radius 7 |
| arc | `0` | centre (1, 2), radius 3, 0.5 to 2 radians |
| point | `FROZEN-LAYER` | (-4, -5) |
| polyline | `WALLS` | (0, 0), (1, 0), (1, 1), open |
| TEXT `DRAFT TEXT` | `0` | baseline starts at (20, 10), height 2.5, rotated 30°, style `Standard` |
| TEXT `CENTRED` | `WALLS` | baseline centred on (50, 5), height 2, style `NOTES` |
| MTEXT `FIRST LINE` / `SECOND LINE` | `0` | top-left corner at (60, 40), height 3, style `Standard` |
| block reference `MARK` | `0` | at (80, 10), rotation 0, scale 1 |
| block reference `MARK` | `WALLS` | at (90, 30), rotation **45°**, scale **2** |
| ellipse | `0` | centre (20, 40), major axis the vector **(6, 2)**, ratio 0.5, closed |
| elliptical arc | `WALLS` | centre (40, 40), major axis **(0, 5)**, ratio 0.4, parameters 0 to π |
| spline | `0` | drawn through (45, 15), (50, 22), (57, 18), (63, 25), open |
| hatch `ANSI31` | `0` | rectangle (30, 2)–(42, 12) with an island (34, 5)–(38, 9), pattern origin (30, 2) |
| hatch `SOLID` | `WALLS` | triangle (5, 30), (15, 30), (10, 38) |
| block reference `ROOM` | `0` | at (70, 22), rotation 0, scale 1 — values `NUMBER` 101, `NAME` OFFICE, `AREA` 120 SF |
| block reference `ROOM` | `WALLS` | at (52, 44), rotation **90°**, scale **1.5** — values `NUMBER` 102, `NAME` ROOM (its default), `AREA` 64 SF |
| linear dimension | `0` | horizontal, (10, 20) to (30, 40), its line at y = 45 — `20.0000` |
| linear dimension | `WALLS` | vertical, the same two points, its line at x = 35 — override `<> TYP` |

Two text styles: `Standard` — Helvetica Neue, regular, width factor 1 — and
`NOTES` — Arial, **bold**, width factor **0.8**. Neither has a fixed height.

One block, `MARK`, base point **(1, 1)** — the centre of what it holds, all of
it on `WALLS` (red): a closed square from (0, 0) to (2, 2), its diagonal from
(0, 0) to (2, 2), a circle of radius 0.5 at (1, 1), and a TEXT `M`, height 0.4,
at (0.2, 1.4) in `Standard`.

A second block, `ROOM`, base point (0, 0), added 2026-09-23 with the attribute
writer: an 8 × 4 rectangle on `WALLS` and four attribute placeholders — see the
attribute checklist below for each one's alignment and mode. The save's loss
report is unchanged by it: every part of it travels.

Two linear dimensions, added 2026-09-23 with the DIMSTYLE and DIMENSION
writers, in Draft's `Standard` dimension style — see the dimension checklist
below. The save's loss report is unchanged by them: every part of them
travels.

The point sits on the frozen layer deliberately, so it appears only after the
layer is thawed.

Two ellipses, a spline and two hatches, added 2026-09-23. The spline is drawn
THROUGH its four points in Draft and written as the curve Draft draws, in control
points — ten of them, the four fit points among them (see `dwgSplineOf`). The
`ANSI31` hatch's pattern origin is its rectangle's lower-left corner, so one of
its lines runs exactly into that corner. Neither hatch is associative. The save's
loss report for this drawing has one line, the spline's.

### ⛔⛔ The block checklist — added 2026-09-23, PASSED in the reference application (2027 release) the same day

⚠ Every step below passed on the `5a67f152` sample — `AUDIT` 0, one block, both
`LIST`s as written, and each insertion grip at the centre of its symbol. See
`docs/formats/DWG_ACCEPTANCE.md`'s BLOCKS result. It is kept as the procedure for the next
change to the block writer.

⚠ **Four objects have changed since that run**: the spaces' BLOCK and ENDBLK
(handles 32, 33, 36, 37) now say they belong to model and paper space the way
the reference application says it — entmode 2 and 1, no owner — rather than
naming their BLOCK_HEADER. Its own `SAVEAS` of the passed file wrote them exactly
this way; they are now byte-identical to that re-save, and every other object is
unchanged. Re-running `AUDIT` on the new file should still say 0.

This was the first DWG in which Draft wrote a block. **Nine objects are new** — the two references (handles 52, 53), `MARK`'s
header, its BLOCK, its four contents and its ENDBLK — and
**two changed**: the block table's control object (handle 1), which now counts
`MARK`, and `*Model_Space`'s header (31), which now owns the two references.
**The other 38 objects are byte-identical to the previous sample**, so anything
new that goes wrong is one of those eleven. Unlock `WALLS` to inspect the second
reference — and **close without saving** afterwards.

⚠ `MARK`'s seven records were at handles 54–60 in the `5a67f152` sample the
reference application passed, and are at **59–65** since the curves and hatches
below were added: five model-space objects now come before the definition, which
is written after model space. Only their numbers moved —
`dwgRefappResaveBlocks.test.ts` compares each record with the reference
application's re-save by IDENTITY, and every one that was byte-identical has the
same fields and, its handle numbers mapped, the same references.

1. **`AUDIT`, answering `N` to "fix", before touching anything.** Expect
   **`Total errors found 0`** — the linetype errors were fixed in `4f9d285e`, so
   any error now is new. Quote it whole; one naming a BLOCK, a BLOCK_HEADER
   (*"AcDbBlockTableRecord"*), an INSERT (*"AcDbBlockReference"*) or an owner is
   this writer's.
2. **The block list.** Type `-BLOCK`, then `?`, then Enter to list `*`. Expect
   **exactly one** user block, `MARK`, and no others.
3. **The unrotated reference** — on layer `0` at (80, 10), drawn in **red** (its
   contents are on `WALLS`): a 2 × 2 square from (79, 9) to (81, 11) with a
   diagonal from its lower-left to its upper-right corner, a small circle in the
   middle, and a small `M` near the upper-left. `LIST` it: *BLOCK REFERENCE*,
   *Layer* `0`, *Block Name* `MARK`, *at point* X=80 Y=10 Z=0, *X, Y and Z scale
   factor* 1, *rotation angle* 0.
4. **The rotated reference** — at (90, 30), twice the size and turned 45°: the
   square becomes a **diamond** with its corners at (90, 27.17), (92.83, 30),
   (90, 32.83) and (87.17, 30); the diagonal is now **vertical** through
   (90, 30); the circle has radius 1, centred on (90, 30); the `M` is tilted.
   Unlock `WALLS`, then `LIST` it: *Layer* `WALLS`, *Block Name* `MARK`, *at
   point* X=90 Y=30, *X, Y and Z scale factor* **2**, *rotation angle* **45**.
5. **Where each sits, which is the base point's test.** Both references are
   centred on their insertion points. If both are shifted by the same (1, 1) —
   the square's corner, not its centre, on the insertion point — the base point
   was not read.

| if you see | it means |
|---|---|
| the file now refuses to open, where the text sample opened | one of the eleven new or changed objects broke it — `AUDIT` cannot run, so report exactly what the reference application said on opening |
| everything present but the two symbols | the reference application read the file and discarded the INSERTs or the definition — `AUDIT` should name them |
| the symbols present, and `-BLOCK ?` lists nothing | the definition is there but the block table's control object does not count it |
| a symbol in the wrong place, size or angle | the INSERT's point, scale or rotation — say which reference and what LIST shows |
| a symbol drawn with the square but no circle, line or `M` | the definition's owned list lost an object |
| the symbol at the drawing's origin as well as at (80, 10) | the contents were read as model space; their owner handle was not honoured |
| an `AUDIT` error about a *"reference"* or *"insert list"* | §20.4.52's list of INSERTs in the definition disagrees with the INSERTs — the first cross-reference this writer ever produced between a table and entities |

**Not exercised by this file**, so not yet known: a block inside a block, a
non-uniform or mirrored scale, a block with layer-0 contents, an anonymous
block, and a component — each is written, and checked only by Draft's own
reader. External references and clipping boundaries are not written at all;
the save names them. Attributes are written since 2026-09-23 — see their own
checklist below.

### ⛔⛔ The curve and hatch checklist — added 2026-09-23, PASSED in the reference application (2027 release) the same day

⚠ Every step below passed on the `db593b29` sample — `AUDIT` 0, each `LIST` as
written, and the two AREAS 104 and 40. See `docs/formats/DWG_ACCEPTANCE.md`'s CURVES AND
HATCHES result. It is kept as the procedure for the next change to these
writers.

⚠ **Two objects have changed since that run**: the two HATCHes (handles 57, 58).
The reference application's re-save showed their second gradient colour was a
Draft slip — `0xC3000000`, ByBlock, where every real hatch has yellow,
`0xC2FFFF00` — and it now carries the corpus's value. It is a colour of a
gradient these hatches do not have, so nothing drawn changes. Every other object
is byte-identical to the passed file; re-running `AUDIT` should still say 0.

⚠ **And the ANSI31 hatch (57) once more, later the same day**: its island's
boundary path is now flagged OUTERMOST rather than EXTERNAL — see the island
flag checklist below.

This is the first DWG in which Draft wrote an ELLIPSE, a SPLINE or a HATCH.
Nothing outside Draft has read one. **Five objects are new**, at handles **54–58**
(ellipse, elliptical arc, spline, pattern hatch, solid hatch). **Changed**: the
block table's control object (1) and `*Model_Space`'s header (31), which list
the moved `MARK` and the five new objects; the two INSERTs (52, 53), which name
`MARK`'s header at its new handle; and `MARK`'s seven records, renumbered to
59–65. **The other 38 objects are byte-identical to the block sample** — every
table, style, layer and text, and the spaces' BLOCK and ENDBLK in the reference
application's own form. Everything except these five has PASSED in the reference
application: the texts, and `MARK` and its references, whose records only
changed number. Unlock `WALLS` for the arc and the solid hatch, and **close
without saving** afterwards.

1. **`AUDIT`, answering `N` to "fix", before touching anything.** Expect
   **`Total errors found 0`**. An error naming an ELLIPSE, a SPLINE or a HATCH
   (*"AcDbEllipse"*, *"AcDbSpline"*, *"AcDbHatch"*) is this writer's.
2. **The closed ellipse** — on layer `0`, around (20, 40), its long axis
   tilted up to the right. `LIST`: *Center* X=20 Y=40; *Major Axis* X=6 Y=2;
   *Minor Axis* X=-1 Y=3; *Radius Ratio* 0.5. ⚠ **A closed ellipse is the one
   spelling here no real file shows** — all 8 of the real drawings' ellipses are arcs —
   so if it appears as an ARC, or not at all, the 0-to-2π sweep is the cause.
3. **The elliptical arc** — red, on `WALLS`: the LEFT half of an upright
   ellipse, from its top (40, 45) round through (38, 40) to its bottom (40, 35).
   `LIST`: *Center* X=40 Y=40; *Major Axis* X=0 Y=5; *Minor Axis* X=-2 Y=0;
   *Radius Ratio* 0.4; *Start angle* 0, *End angle* 180. If the RIGHT half is
   drawn, the sweep ran clockwise.
4. **The spline** — on layer `0`, a wave from (45, 15) up through (50, 22), down
   through (57, 18) and up to (63, 25), passing THROUGH all four. `LIST`:
   *Degree* 3, *Non-Rational*, *Non-Periodic*, **10 control points** — (45, 15),
   (46.4667, 18.5556), (47.9333, 22.1111), (50, 22), (52.0667, 21.8889),
   (54.7333, 18.1111), (57, 18), (59.2667, 17.8889), (61.1333, 21.4444),
   (63, 25) — and **0 fit points**; its knots, where shown, 0 0 0 0 1 1 1 2 2 2
   3 3 3 3. ⚠ If the curve misses any of the four points, the knots were read
   differently from how they were written.
5. **The pattern hatch** — on layer `0`: the rectangle (30, 2)–(42, 12) filled
   with 45° lines 3.175 apart, **a 4 × 4 square (34, 5)–(38, 9) left empty**,
   and one of the lines running exactly into the corner (30, 2). `LIST`:
   *Pattern* ANSI31, *angle* 0, *scale* 1, *Associative* No, *Area* **104**
   (= 120 − 16; an area of 120 means the island was ignored).
6. **The solid hatch** — a red filled triangle (5, 30), (15, 30), (10, 38) on
   `WALLS`. `LIST`: *Pattern* SOLID, *Area* **40**.

| if you see | it means |
|---|---|
| the file now refuses to open, where the block sample opened | one of the five new records broke it — the HATCH is the first suspect: its record FRAMING and its string stream come from this writer, never from the reference application |
| the rectangle filled right across, the island hatched too | the island's path was read, and its island style was not — or the second path was dropped |
| the lines at the right angle but shifted, none meeting (30, 2) | the definition line's base point is not read as the hatch origin — say where the nearest line meets the bottom edge |
| a hatch drawn with no lines, or as a solid | the pattern block was not read — say what `LIST` names as the pattern |
| a spline that looks right and misses its four points | the knots or the control points were read in a different order |

**Not exercised by this file**, so not yet known: a RATIONAL spline — its
weights go out as `BD`, the reading §20.4.40's `D` letter most resembles, and
0 of 11,879 real splines carry one — a closed spline, a pattern with dashes, a
pattern the drawing defines itself (written *custom*), and a hatch at an angle
or scale. Each is written and checked only by Draft's own reader.

### ⛔⛔ The attribute checklist — added 2026-09-23, OPENED in the reference application (2027 release) 2026-09-24, steps NOT REPORTED

⚠ The file below was opened in the reference application (its 2027 release) on
2026-09-24 for the dimension checklist — `AUDIT` 0 — and one of its screenshots
shows `ROOM-1` with `101` (and `OFFICE` small beneath it) and `ROOM-2`, turned,
with `102`, `ROOM` and `L1`. That is consistent with steps 3 and 5 but **is not
them**: no `LIST`, `ATTEDIT`, `ATTDISP` or `BATTMAN` was reported, nor the
colour of `102`. What IS measured is the encoding half: the reference
application's re-save holds every ATTRIB, ATTDEF, SEQEND, both references and
`ROOM`'s definition **byte-identical**, the values `101`/`OFFICE`/`120 SF` and
`102`/`ROOM`/`64 SF` among them (`dwgRefappResaveDimensions.test.ts`). The steps
below still stand.

This is the first DWG in which Draft wrote an ATTDEF, an ATTRIB or a SEQEND.
Nothing outside Draft has read one. **Nineteen objects are new**: the two `ROOM`
references (handles **59** and **64**), each followed by its three ATTRIBs
(60–62, 65–67) and its SEQEND (63, 68); and `ROOM`'s definition at **76–83** —
its header, BLOCK, rectangle, four ATTDEFs (79–82) and ENDBLK. **Changed**: the
block table's control object (1) and `*Model_Space`'s header (31), which list
the new objects; `MARK`'s two INSERTs (52, 53), which name its header at its new
handle; and `MARK`'s seven records, renumbered from 59–65 to **69–75**. **The
other 43 objects are byte-identical to the previous sample**, and all but the
two hatches (whose gradient colour was corrected above, and the ANSI31's island
flag below) to the file the reference application passed. Unlock `WALLS` for the
turned reference, and **close without saving** afterwards.

`ROOM`, base point (0, 0): an 8 × 4 rectangle from (−4, −2) to (4, 2) on
`WALLS`, and four placeholders:

| tag | default | at | alignment | height | layer | style | mode |
|---|---|---|---|---|---|---|---|
| `NUMBER` | `000` | (0, 0.3) | Middle center | 1.2 | `0` | Standard | — |
| `NAME` | `ROOM` | (−3.5, −1.5) | Left | 0.6 | `WALLS` | NOTES | — |
| `AREA` | `0 SF` | (3.5, −1.8) | Bottom right | 0.5 | `WALLS` | Standard | **Invisible** |
| `LEVEL` | `L1` | (−3.5, 1.7) | Top left | 0.4 | `WALLS` | Standard | **Constant** |

1. **`AUDIT`, answering `N` to "fix", before touching anything.** Expect
   **`Total errors found 0`**. An error naming an attribute
   (*"AcDbAttribute"*, *"AcDbAttributeDefinition"*), a SEQEND
   (*"AcDbSequenceEnd"*) or a block reference is this writer's. ⚠ Every real
   attribute carries an extension dictionary and Draft's carry none — if AUDIT
   mentions a dictionary or annotation scale on an attribute, that is why.
2. **The block list.** `-BLOCK`, `?`, Enter. Expect **two** user blocks,
   `MARK` and `ROOM`.
3. **`ROOM-1`** — on layer `0` at (70, 22): a red rectangle (66, 20)–(74, 24);
   `101` centred on (70, 22.3), **white** (its placeholder is on layer `0` and so
   is the reference); `OFFICE` at its lower left, bold and narrow; a small `L1`
   at its upper left. **No `120 SF`** — it is invisible. `LIST` it: *BLOCK
   REFERENCE*, *Layer* `0`, *Block Name* `ROOM`, *at point* X=70 Y=22, scale 1,
   rotation 0 — and then **three ATTRIBUTE entries**: `NUMBER` value `101`
   (Middle center, point X=70 Y=22.3, height 1.2); `NAME` value `OFFICE` (start
   point X=66.5 Y=20.5, height 0.6, style NOTES); `AREA` value `120 SF`
   (Bottom right, point X=73.5 Y=20.2, **Invisible**). **No `LEVEL` entry.**
4. **`ATTEDIT`, pick `ROOM-1`.** Expect **three** prompts — NUMBER `101`, NAME
   `OFFICE`, AREA `120 SF` — each prompt reading as its own tag. `LEVEL` is not
   offered (constant). Cancel.
5. **`ROOM-2`** — on `WALLS` at (52, 44), turned 90° at scale 1.5: the rectangle
   stands upright, (49, 38)–(55, 50); `102` reads upward, centred on
   (51.55, 44), 1.8 high; `ROOM` (the default, accepted) reads upward near
   (54.25, 38.75), its lower right; `L1` at its lower left, anchored on
   (49.45, 38.75). `LIST`: scale 1.5, rotation 90;
   `NUMBER` value `102`, height 1.8, rotation 90; `NAME` value `ROOM`; `AREA`
   value `64 SF`. ⚠⚠ **Look at the colour of `102`**: its placeholder is on
   layer `0` and the reference on `WALLS`, so Draft draws it **red**, taking the
   reference's layer as block contents on `0` do. The DWG stores it on layer
   `0`, as 125 of the reference application's own such attributes are. **Red**
   means the reference application applies the same rule to attributes;
   **white** means it does not, and Draft and the reference application draw
   this value differently — report which.
6. **`ATTDISP` → `ON`.** `120 SF` appears at the lower right of `ROOM-1`,
   right-aligned on (73.5, 20.2), and `64 SF` on `ROOM-2`. Then `ATTDISP` →
   `N` to put it back. If they were visible before this step, the invisible
   flag (§20.4.4 group 70, bit 1 — set by **no** real file Draft has measured)
   was not read.
7. **`BATTMAN`, block `ROOM`.** Four attributes in the order NUMBER, NAME,
   AREA, LEVEL; **AREA** marked Invisible, **LEVEL** Constant, none Verify or
   Preset; the prompt of each is its tag; the defaults `000`, `ROOM`, `0 SF`,
   `L1`. Close without syncing.
8. **Where the centred value sits — the estimate's test.** `101` should straddle
   x = 70 evenly. Its insertion point is an ESTIMATE, as `CENTRED`'s is (see the
   text checklist's step 4): if it is off to one side, `REGEN` and say whether
   it jumps to centre.

| if you see | it means |
|---|---|
| the file now refuses to open, where the curve sample opened | one of the new records broke it — the ATTRIB/SEQEND chain is the first suspect: an INSERT's owned list, its attribute flag and a SEQEND are this writer's first |
| the rectangles present, no values at all | the ATTRIBs were read and discarded, or never reached — `AUDIT` should name them |
| `ATTEDIT` says the block has no editable attributes | the INSERT's attribute flag or owned list was not honoured |
| values reading `NUMBER`, `NAME` — the tags | the value and tag strings were read in the other order |
| `000` or `ROOM` drawn over `101` or `OFFICE` | the reference application drew the ATTDEFs in the references as well as the ATTRIBs |
| `L1` missing from both references | a CONSTANT ATTDEF is not drawn in its references after all — Draft's inference, and the constant rule needs an ATTRIB |
| `120 SF` visible before `ATTDISP ON` | the invisible flag was ignored |
| a value in the wrong place on `ROOM-2` only | the ATTRIB was not carried through the rotation or the scale — say which value and where |

**Not exercised by this file**, so not yet known: an attribute in a block
nested in another, one in model space (its own ATTDEF, as the reference
application's block drawings keep theirs), under a non-uniform or mirrored scale,
and the VERIFY and PRESET modes. Each is written and checked only by Draft's own
reader.

### ⛔⛔ The hatch island-flag checklist — added 2026-09-23, OPENED in the reference application (2027 release) 2026-09-24, steps NOT REPORTED

⚠ Opened with the dimension checklist on 2026-09-24 — `AUDIT` 0, so a flag of
16 without the EXTERNAL bit is not refused — but `AREA` and the island style
steps were not reported. The reference application's re-save writes the hatch
back **byte-identical**, the island's flag **16** kept
(`dwgRefappResaveDimensions.test.ts`). Whether it DRAWS Outer and Ignore by it
(step 4) is still open.

**One object changed, and one field in it**: the `ANSI31` hatch (handle 57).
Its island — the 4 × 4 square (34, 5)–(38, 9) — was written with the boundary
path flag EXTERNAL (1), like its rectangle, and is now **OUTERMOST (16)**. The
rectangle stays EXTERNAL. The record is the same length; **every other object
was byte-identical to the sample before it** (⚠ the dimension checklist below
then added and renumbered objects; the hatch keeps handle 57), the `SOLID` triangle
included (one path, still EXTERNAL).

Why: §20.4.75's style (Normal / Outer / Ignore) is applied by these flags — a
reader draws *Ignore* from the EXTERNAL paths alone and *Outer* from the
EXTERNAL and OUTERMOST ones. With every path EXTERNAL, *Outer* and *Ignore*
hatches come out as *Normal*. The new flags are the ones the reference
application's own drawings use: over all 185 hatches in the 21 real DWGs, every
EXTERNAL path is an outer boundary and every island directly inside one is flagged
16 and nothing else (39 of them). This sample's hatch is *Normal*, so **nothing
drawn should change**; steps 3 and 4 are the ones the old flags could have got
wrong. Unlock nothing; **close without saving** afterwards.

1. **`AUDIT`, answering `N` to "fix".** Expect **`Total errors found 0`**. An
   error naming a HATCH (*"AcDbHatch"*) is this change's.
2. **`AREA`, Object, the `ANSI31` hatch**, as the curve run did. Expect
   **104** — the rectangle's 120 less the island's 16 — as before. 120 means
   the island was lost.
3. **Its island detection style.** Select the hatch and look in the
   **Properties** palette (the *Pattern* group's *Island detection style*, or
   the **Hatch Editor** ribbon tab's *Options* panel, *Island Detection*).
   Expect **Normal**. Anything else means the style and the flags were read
   together differently from how they were written — say what it shows.
4. **The flags at work — change the style, then undo.** With the hatch still
   selected, set island detection to **Ignore**: expect the island to fill with
   45° lines and `AREA` to say **120**. Set it to **Outer**: the island
   empty again, `AREA` **104**. Then `U` back to Normal, or close without
   saving. ⚠ Under *Ignore*, an island that stays EMPTY (Area 104) is what the
   OLD flags would draw — the reference application taking the island for a second
   outer boundary — so report it word for word.

| if you see | it means |
|---|---|
| `AUDIT` names the hatch, where the curve sample passed | a path flag of 16 without the EXTERNAL bit is refused on a hatch — the corpus has 39 such paths, so say exactly what it printed |
| 120 at step 2 | the island's path was dropped |
| Ignore leaves the island empty | the reference application applies the style from something other than these flags, or does not re-read them — either way, quote the area |
| Outer or Ignore changes the rectangle itself | the outer boundary's flag was misread |

**Not exercised by this file**: an island inside an island (flagged neither
EXTERNAL nor OUTERMOST, as the DXF writer does — no real DWG path is that deep),
and a hatch listing its islands before its boundary. Both are written and
checked by Draft's own reader, and against ezdxf through the DXF writer's same
flags (`hatchFidelity.test.ts`).

### ⛔⛔ The dimension checklist — added 2026-09-23, PASSED in the reference application (2027 release) 2026-09-24

⚠ Every reported step passed — `AUDIT` 0 before and after, one style
`Standard` with no overrides, `DEFPOINTS` listed, both `LIST`s as written
(handles `45` and `46` in hex), the stretch to **30.0000** with the same
arrowheads and text, `REGENALL` fine. See `docs/formats/DWG_ACCEPTANCE.md`'s DIMENSIONS
result. His save, made after the stretch, is
`fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg`. It is kept
as the procedure for the next change to the dimension writer. Two things the
bytes say that the screenshots could not: **step 6's Home would move the text
0.019 up**, invisibly — inferred from where the reference application put the
stretched one's: it centres the text on its font's height (2.5385 for 2.5),
Draft on the nominal 2.5 — and **the reference application's closed filled
arrowhead is half as wide as Draft's** (0.5 against 1.0 at size 1.5), so after
step 7 the two dimensions' arrowheads differ. ⚠ Since 2026-09-24 Draft draws
the reference application's: the sample written after that differs from the one
the reference application opened in six records, the two dimension lines and
four arrowhead SOLIDs (93–95, 105–107).

This is the first DWG in which Draft wrote a DIMENSION, a DIMSTYLE or a `*D`
block. Nothing outside Draft has read one. **New**: the two DIMENSIONs (handles
**69** and **70**), the `Standard` DIMSTYLE (**86**), the `DEFPOINTS` layer
(**87**), and the two `*D` blocks — **88–99** and **100–111**, each a header,
BLOCK, ENDBLK, three LINEs, two SOLIDs (the arrowheads), an MTEXT and three
POINTs. **Changed**: the block table's control (1), which lists the two `*D`
headers; the layer table's control (2), which lists `DEFPOINTS`; the DIMSTYLE
table's control (10), which lists `Standard` where it listed nothing;
`*Model_Space`'s header (31); `MARK`'s two INSERTs (52, 53) and `ROOM`'s two
(59, 64), which name their headers at their new handles; and `MARK` and
`ROOM`, renumbered to **71–77** and **78–85**. The header's `DIMSTYLE` now
names 86 and its `DIM*` variables are `Standard`'s below. **Close without
saving** afterwards.

Both dimensions measure the red `WALLS` line from (10, 20) to (30, 40), in the
`Standard` style Draft writes:

| variable | value | where the dialog shows it |
|---|---|---|
| `DIMEXE`, `DIMEXO` | 0.5, 0.3 | Lines: *Extend beyond dim lines*, *Offset from origin* |
| `DIMDLI` | 8 | Lines: *Baseline spacing* |
| `DIMBLK`, `DIMASZ` | closed filled, 1.5 | Symbols and Arrows |
| `DIMCEN` | 1 | Symbols and Arrows: *Center marks*, Mark |
| `DIMTXSTY`, `DIMTXT` | `Standard`, 2.5 | Text: *Text style*, *Text height* |
| `DIMTAD`, `DIMJUST`, `DIMGAP` | Above, Centered, 0.6 | Text placement: *Vertical*, *Horizontal*, *Offset from dim line* |
| `DIMTIH`, `DIMTOH` | off | Text alignment: *Aligned with dimension line* |
| `DIMATFIT`, `DIMTOFL` | 0, on | Fit: *Both text and arrows*; *Draw dim line between ext lines* |
| `DIMSCALE` | 1 | Fit: *Use overall scale of* 1 |
| `DIMLUNIT`, `DIMDEC`, `DIMZIN` | Decimal, 0.0000, none | Primary Units |
| `DIMLFAC` | 1 | Primary Units: *Scale factor* |
| `DIMCLRD`, `DIMCLRE`, `DIMCLRT`, `DIMLWD`, `DIMLWE` | ByBlock | Lines and Text |

1. **`AUDIT`, answering `N` to "fix", before touching anything.** Expect
   **`Total errors found 0`**. An error naming a dimension
   (*"AcDbRotatedDimension"*), a dimension style (*"AcDbDimStyleTableRecord"*)
   or a block table record `*D` is this writer's. ⚠ Every real dimension
   carries an extension dictionary and `AcadAnnotative` xdata and Draft's carry
   neither — if AUDIT names a dictionary, annotation scale or xdata on a
   dimension, that is why.
2. **`DIMSTYLE`.** Expect **one** style, `Standard`, current, and **no
   `<style overrides>`** under it — the header's `DIM*` variables are the
   record's. `Modify…` and compare every tab with the table above.
3. **The layer list.** `DEFPOINTS` is new, with the no-plot icon.
4. **`LIST` the horizontal dimension** (above the red line): *ROTATED
   DIMENSION* on layer `0`, style `Standard`, *measurement* **20.0000**, default
   text; the *definition point* X=30 Y=45; *extension line 1 origin* X=10 Y=20
   and *2* X=30 Y=40; the *dimension line angle* 0; the *text position* **X=20
   Y=46.85**. It draws: two extension lines from 0.3 off each origin to 0.5
   past y = 45, the line from (10, 45) to (30, 45), a closed filled
   arrowhead 1.5 long at each end pointing out to its extension line, and
   `20.0000` 2.5 high, centred on x = 20, sitting 0.6 above the line.
5. **`LIST` the vertical dimension** (right of the line, on `WALLS`, red):
   rotation 90, *measurement* **20.0000**, *text* `<> TYP` — drawn
   **`20.0000 TYP`**, reading upward, to the LEFT of the line at x = 35; the
   *definition point* X=35 Y=40; the *text position* **X=33.15 Y=30**.
6. **`DIMEDIT` → `Home`, pick the horizontal dimension.** The reference
   application re-places the text by the style. Draft already placed it where
   its own rules say; the text should **not move**. If it jumps, say where to —
   that is where the reference application's placement rules and Draft's part. `U`
   to undo. Then `Home` on the vertical one: `20.0000 TYP` should stay, override
   and all. `U`.
7. **Stretch a dimension — the test that the STYLE drives a redraw.** Pick the
   horizontal dimension, drag its right extension-line grip from (30, 40) to
   (40, 40). Expect **30.0000**, the line from (10, 45) to (40, 45), and the
   same closed filled arrowheads, extension gaps and text height — the reference
   application has now redrawn the picture itself, from `Standard`. `U`.
8. **`REGENALL`.** Nothing moves or changes colour.
9. **`AUDIT` again, `N`.** Still 0.

| if you see | it means |
|---|---|
| the file now refuses to open, where the attribute sample opened | one of the new records broke it — the DIMSTYLE (its field list is §20.4.68's with a measured correction) or a `*D` header first |
| the dimensions are missing, but the DEFPOINTS layer is there | the DIMENSION records were read and discarded — `AUDIT` should name them |
| `<style overrides>` under `Standard` | the header's `DIM*` variables and the record disagree — say which tab differs |
| a dimension's values right but the dialog's `Standard` wrong | the record's field ORDER is off — §20.4.68 and the corpus disagree about it, and the corpus won |
| the text jumps at step 6 | the reference application's default placement is not Draft's; name the direction and distance |
| step 7 draws ticks, dots or no arrowheads | `DIMBLK` was not read as null = closed filled |
| step 7 draws text 0.18 high, or arrows 0.18 long | the stretch redrew from the reference application's defaults, not the record |
| `20.0000 TYP` reads `<> TYP` | the user text's `<>` was not substituted |
| the text sits on or below the line | the text midpoint or the attachment was read differently from the corpus's 124 |

**Not exercised by this file**, so not yet known: a text pushed outside its
extension lines (attachment 4 or 6 — every real one is 5), a style with a
colour or a lineweight of its own, a dimension inside a block, architectural
units (`DIMZIN` 1, `DIMFRAC` 2), and every kind but linear — five of which are
written since 2026-10-02 and have their own file, `draft-written-dimensions-AC1032.dwg` above.

### ⛔⛔ What changed after the reference application's first AUDIT — re-run it, expect `0 found`

The `70cc1293` sample opened with every text right, and `AUDIT` found two
errors, both in the linetype table:

    AcDbLinetypeTableRecord: "ByBlock"   Special Name Incorrect
    AcDbLinetypeTableRecord: "ByLayer"   Special Name Incorrect

**The two linetype records were not the fault** — the reference application's own
`SAVEAS` of that file wrote them back byte for byte. What was wrong is the
linetype table's control object, whose last two entries tell the reference
application which record IS `ByBlock` and which IS `ByLayer`. The published DWG
specification says the list ends *"BYLAYER and BYBLOCK"*, and Draft followed it;
**all 21 of the real drawings end it `ByBlock, ByLayer`**, the other way
round. So the reference application took the record named `ByLayer` to be the
ByBlock linetype, and the reverse, and objected to both names. Its save even
rewrote the file header to match that misreading.

**One object changed in this file** — the linetype control (handle 5), its last
two entries swapped. Every other object is byte-identical to the `70cc1293`
sample, including all three texts and both styles.

To check it: open the new file, and before touching anything run `AUDIT`,
answering `N`. **Expect `Total errors found 0`.** Anything else, quote it.

⚠ Also worth one look, because the old order made it wrong in a way nothing
else would show: `CELTYPE` at the command line should say `BYLAYER`. In the old
file the reference application would have taken its record for the ByBlock
linetype (inferred, not observed).

### ⛔⛔ The text checklist — added 2026-09-23, PASSED in the reference application (2027 release) the same day

⚠ Every value below was confirmed on the `70cc1293` sample — see
`docs/formats/DWG_ACCEPTANCE.md`'s 2026-09-23 result. It is kept as the procedure for the
next change to the text writer.

This is the first DWG in which Draft wrote text. Nothing outside Draft has read
it. Run `docs/formats/DWG_ACCEPTANCE.md` as usual, then this. Unlock `WALLS` to inspect
`CENTRED` (it is locked, so Select All and a click both skip it) — and **close
without saving** afterwards.

1. **Before touching anything, press F2.** Quote every line mentioning a text,
   a style or a font — *"Substituting…"*, *"Can't find font…"*. A substitution
   message for Helvetica Neue or Arial means the typeface travelled and the
   machine lacks it; any other text message is a finding.
2. **`AUDIT`, answering `N` to "fix".** Quote its summary. Errors that name TEXT,
   MTEXT or STYLE are the writer's. ⚠ No earlier sample's `AUDIT` was recorded,
   so any other error may be old — say so rather than attributing it.
3. **`DRAFT TEXT`** — one line of text, on layer `0`, reading up and to the right
   at 30°. `LIST` it: *start point* X=20 Y=10, *height* 2.5, *rotation* 30,
   *style* Standard, left justified.
4. **`CENTRED`** — red, on `WALLS`, **bold** and visibly **narrower** than
   `DRAFT TEXT` (width factor 0.8). `LIST`: *justify* Center, *alignment point*
   X=50 Y=5, height 2, style NOTES. ⚠⚠ **Look at where it sits before anything
   is regenerated**: it should straddle x = 50 evenly. Its insertion point is an
   ESTIMATE Draft makes without font metrics (see `emitText`), so if it is off
   to one side, note by how much, then `REGEN` — or `MOVE` it by 0,0 — and say
   whether it jumps to centre. Off-and-jumps means the reference application drew
   from the estimate until told to recompute; off-and-stays means the alignment
   point itself is wrong.
5. **The MTEXT** — **two** lines, `FIRST LINE` above `SECOND LINE`, the top-left
   of the block at (60, 40). Properties: *attachment* Top left, *text height* 3,
   *line space factor* 0.84, *line space distance* **4.2** (Draft's 1.4 × the
   height). ⚠ If it shows as one line with a literal `\P` in it, the markup
   was not read; if the lines are visibly further apart than in Draft, the
   0.84 factor is wrong.
6. **`STYLE`** — two styles. `Standard` naming the font **Helvetica Neue**,
   `NOTES` naming **Arial** with font style **Bold**, width factor 0.8. If the
   font name is empty or reads `txt`, the typeface in the style's xdata was not
   honoured.

| if you see | it means |
|---|---|
| the file now refuses to open, where the six-entity one opened | one of the new records — TEXT, MTEXT or the second STYLE — broke the file. ⚠ TEXT's record FRAMING has never been checked against the reference application's bytes (there is no TEXT in the corpus); it is the first suspect |
| lines and circles present, texts absent | the reference application read the file and discarded the text records — `AUDIT` should name them |
| texts present, in the wrong place | the insertion or alignment point — say which text and where |
| texts the wrong size | the height — say which and what size |
| texts in a shape font rather than Helvetica / Arial | the style's xdata was ignored |

**Not exercised by this file**, so not yet known: a style with a fixed height,
italic, an oblique angle, text with inline formatting, and a wrapped MTEXT.

### Known gaps, which are not defects

**No layouts.** Paper space exists — its block header, block and end-block are
written, because every drawing has them — but nothing is in it.

**A layer's lineweight is still not UNDERSTOOD, though it is now written.**
(⛔ 2026-09-24: it is understood now — "bits 6 and 7" plus the reader's "seven
unnamed bits" are `Values`' lineweight window reading 31, `BYLWDEFAULT`, once
`Values` is read at its true position. The bytes are unchanged.)
Every entity in this file is `ByLayer` (§20.4.1 index 29), which is what a
drawing with no per-entity widths should say. §20.4.54's layer `Values` used to
go out without bits 6 and 7, which **every one of 848 real layers from the
reference application sets** — so each layer Draft wrote was unlike each layer it
writes, in a field it reads and Draft cannot see. Those bits are now written.

⚠ **That is reproduction, not comprehension.** Read as the lineweight window
(bits 6..10) the pattern is the value `3`, and `readDwgLayer` refutes reading
that as `BYLWDEFAULT` — **no five-bit window of any of those 848 layers reads
31**, which is what `BYLWDEFAULT` is. What is claimed is only that a layer whose
DXF twin says `370 -3` carries this pattern, 848 times out of 848, and every
layer Draft writes is a default-lineweight layer. *Which five bits actually hold
a layer's lineweight is still open, and one drawing with real per-layer
lineweights plus its DXF twin would settle it.*

**The compression is literal-only.** A legal type-2 stream that emits no back
references, chosen because a wrong offset produces a file that decodes to
*plausible* bytes rather than to an error. The file is therefore larger than one
another application would write, with identical content. This is the construct
most likely to be rejected, because it is verified against the published
specification rather than against a real drawing.
