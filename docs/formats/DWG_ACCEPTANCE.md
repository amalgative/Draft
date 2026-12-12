# Opening a Draft-written DWG in the reference application

⛔⛔ **THIS IS THE ONLY ORACLE THAT SETTLES WHETHER THE DWG WRITER WORKS, AND IT
IS NOT IN THIS REPOSITORY.** Everything here is verified byte-for-byte against 21
real drawings; none of that could tell us that the format owner's own CAD program
— called *the reference application* below — would open the result. For months
it did not, and nothing in the suite knew.

Anyone on a machine with the reference application can run this. It needs no
context from whatever conversation produced the file.

---

## 1. Get the file

    git pull
    samples/draft-written-AC1032.dwg

⚠ **Check it is current.** The suite regenerates this file and compares it byte
for byte against what the writer produces now — but only on a machine that runs
the suite. On the reference-application machine, confirm the commit:

    git log -1 --format='%h %s' -- samples/draft-written-AC1032.dwg

▶ If somebody sent you a file directly rather than through git, **ask which
commit wrote it.** A DWG from a two-day-old tree looks exactly like a current
one, and a result reported against the wrong one is worse than no result.

## 2. Open it

Expect **one** dialog — *the third-party DWG notice* below — saying that the file
was saved by an application not developed or licensed by the format owner.
⚠ **That is not a defect.** The reference application shows it for every file
from a third-party writer. Reaching it means the file was accepted
as a valid DWG. Choose *Continue opening DWG file*.

## 3. What should be there

Four layers, twenty entities, two blocks. `ZOOM` → `E` (extents) first.

| entity | layer | where | colour |
|---|---|---|---|
| line | `0` | (0,0) to (100,50) | white |
| line | `WALLS` | (10,20) to (30,40) | **red** |
| circle | `WALLS` | centre (5,6), radius 7 | **red** |
| arc | `0` | centre (1,2), radius 3, 0.5 to 2 radians | white |
| polyline | `WALLS` | (0,0), (1,0), (1,1) — open, small | **red** |
| point | `FROZEN-LAYER` | (-4,-5) | **green**, see below |
| TEXT `DRAFT TEXT` | `0` | starts at (20,10), height 2.5, rotated 30° | white |
| TEXT `CENTRED` | `WALLS` | centred on (50,5), height 2, style `NOTES` | **red** |
| MTEXT `FIRST LINE` / `SECOND LINE` | `0` | top-left at (60,40), height 3 | white |
| block `MARK` | `0` | a 2 × 2 square with a diagonal, a circle and an `M`, centred on (80,10) | **red** — its contents are on `WALLS` |
| block `MARK` | `WALLS` | the same at scale 2, turned 45° — a diamond centred on (90,30) | **red** |
| ellipse | `0` | centre (20,40), closed, its long axis tilted up to the right | white |
| elliptical arc | `WALLS` | centre (40,40), the LEFT half of an upright ellipse, (40,45) round to (40,35) | **red** |
| spline | `0` | a wave through (45,15), (50,22), (57,18), (63,25) | white |
| hatch `ANSI31` | `0` | a 12 × 10 rectangle from (30,2), diagonal lines, a 4 × 4 square left EMPTY in its middle | white |
| hatch `SOLID` | `WALLS` | a filled triangle (5,30), (15,30), (10,38) | **red** |
| block `ROOM` | `0` | an 8 × 4 rectangle centred on (70,22), `101` in its middle, `OFFICE` lower left, `L1` upper left | rectangle **red**, `101` white |
| block `ROOM` | `WALLS` | the same turned 90° at scale 1.5, centred on (52,44): `102`, `ROOM`, `L1` | **red** — ⚠ `102`'s colour is a check, see `samples/README.md` |
| linear dimension | `0` | horizontal, measuring the red line: `20.0000` above a line at y = 45 | white |
| linear dimension | `WALLS` | vertical, the same line: `20.0000 TYP` reading upward, left of a line at x = 35 | **red** |

⚠⚠ **Added 2026-09-23 — the first text Draft has ever put in a DWG, and no copy
of the reference application has opened it yet.** The three texts have their own
checklist in `samples/README.md` (what each should look like, and what each kind
of wrong would mean). Run it as well as this one.

⚠⚠ **Added 2026-09-23 as well — the first BLOCK Draft has ever put in a DWG.**
Its checklist is also in `samples/README.md`; ✅ it PASSED in the reference
application (its 2027 release) the same day — see the BLOCKS result below.

⚠⚠ **And the first ELLIPSE, SPLINE and HATCH, added later the same day.**
Adding them moved `MARK`'s seven records from handles 54–60 to 59–65; nothing
else about the block changed, and `dwgRefappResaveBlocks.test.ts` holds each
moved record to the reference application's re-save field for field. Their
checklist is in `samples/README.md` too; ✅ it PASSED in the reference
application (its 2027 release) the same day — see the CURVES AND HATCHES result
below.

⚠⚠ **And the first ATTRIBUTES, added later still — the only objects in this file
no copy of the reference application has opened yet.** A second block, `ROOM`,
with four attribute definitions — one centred, one invisible, one constant — and
two references carrying their own values as ATTRIBs, each closed by a SEQEND.
They come after the curves, so `MARK`'s seven records move again, 59–65 to
69–75; `dwgRefappResaveBlocks.test.ts` holds each moved record to the reference
application's re-save field for field, and `dwgExport.test.ts` holds the 43
objects before them byte-identical to the previous sample. Their checklist is in
`samples/README.md`: `LIST`, `ATTEDIT`, `ATTDISP` and `BATTMAN`, each with the
values to expect, and one open question — whether the reference application
draws a layer-0 attribute of a reference on another layer in that reference's
colour, as Draft does.

⚠⚠ **And the first DIMENSIONS and DIMENSION STYLE, added after the attributes —
no copy of the reference application has opened them either.** Two linear
dimensions of the red line, the `Standard` dimension style Draft writes, a
`DEFPOINTS` layer and each dimension's `*D` block. They come after the room tag,
so `MARK` moves again to 71–77 and `ROOM` to 78–85;
`dwgRefappResaveBlocks.test.ts` maps them, and all three re-save tests still
pass. Their checklist is in `samples/README.md`: `AUDIT`, the `DIMSTYLE` dialog
against a table of every value, `LIST` for both, `DIMEDIT` *Home* and a grip
stretch — the step that makes the reference application redraw a dimension from
the style.

**Layer flags to confirm** in the Layer Properties Manager:

- `WALLS` — **locked**
- `FROZEN-LAYER` — **frozen**, and **not plottable** (a struck-through plotter icon)
- `0` — ordinary
- `DEFPOINTS` — **not plottable**, and ACI 170

⚠ **The point is invisible until you thaw `FROZEN-LAYER`**, and then it is a
SINGLE PIXEL, because the reference application's default `PDMODE` is 0. To see
it properly:

    PDMODE  →  34       then  REGEN

▶ A useful cross-check that needs no thawing: with the layer frozen, `ZOOM E`
bounds start near (-2,-1) — the circle's reach — not (-4,-5). The reference
application excludes frozen layers from extents, so the bounds themselves prove
the flag took effect.

## 4. Collect EVERY message, not the first

⛔ **Press F2** for the text window and read the whole history from the top.
⚠ Some problems arrive as a **modal dialog at load and never reach the command
line at all** — the plot style fault of 2026-09-19 was one. So report both: what
the F2 history contains, and any dialog that appeared before it.

**Expected on a clean file:** `Regenerating model`, the line saying the menu
utilities loaded, the third-party DWG notice, and nothing else.

## 5. What to report back

Say which of these happened, and quote any message **verbatim**:

| outcome | what it means |
|---|---|
| **Refused** — *"Drawing file is not valid"* | rejected before any object is read. The container, the compression or the header. ⚠ Quote the message exactly; the reference application has more than one refusal and they point at different things. |
| **Opens with warnings** | the file is structurally sound and something inside it is wrong. **The warning text is the diagnosis** — it has twice named the defect directly. |
| **Opens clean, geometry correct** | the writer is working for this drawing. ⚠ Not for every drawing: this sample exercises five entity types, three texts and three layer flags, and nothing else. |
| **Opens, geometry wrong** | the container is fine and an entity or table writer is not. Say which entity, and what it looks like instead. |
| **Recovery prompt, or a crash** | a structurally plausible file with one section decoding to nonsense. |

⚠⚠ **A screenshot is worth more than a description, and a screenshot of a
ZOOMED-OUT view is worth more than a close one.** A view zoomed near the origin
made a 7-unit circle look enormous on 2026-09-19 and produced a false "the curves
look wrong" report from someone reading it.

---

## Why this file and not a bigger one

▶ It is the **smallest drawing that exercises everything the writer claims**: one
of every supported entity, a locked layer, a frozen non-plotting layer, and
per-layer colour. A failure in it is diagnosable; a failure in a real drawing is
a search.

⚠ **The writer supports line, circle, arc, point, polyline and — since
2026-09-23 — text, blocks, ellipses, splines, hatches, attributes and linear
dimensions; since 2026-10-02 (0.6.6) aligned, angular, radius, diameter and
ordinate dimensions (`86e5311f`) and materials (`898510f9`); and nothing else.**
`hasDwgContent` refuses anything further, and `DWGOUT` warns on every export. A
real drawing will lose things — that is expected and reported, not a defect to
chase here.

## What is known to be absent, so it is not re-reported

- **No layouts.** Paper space exists — its block header, block and end-block are
  written because every drawing has them — but nothing is in it.
- **An empty class list.** Real drawings carry 262 or more. The reference
  application has been observed not to complain.
- **No `LAYOUT` objects**, where 21 of 21 real drawings have one. Also not
  complained about.
- **No extension dictionary on an attribute**, where every one of 870 real
  ATTRIBs and ATTDEFs has one (annotation-scale context). ✅ Observed
  2026-09-24: `AUDIT` 0, and the reference application's re-save wrote every
  attribute back byte-identical, adding none.
- **No extension dictionary and no `AcadAnnotative` xdata on a dimension**,
  where all 124 real DIMENSIONs carry both. ✅ Observed 2026-09-24: `AUDIT` 0,
  and the re-save added neither — the vertical dimension came back
  byte-identical.
- **Closed filled arrowheads drawn as SOLIDs** in a dimension's `*D` block,
  where every real one in the corpus is an INSERT of an arrow block — because
  every real style there uses architectural ticks. ✅ Witnessed 2026-09-24: when
  the reference application redrew a stretched dimension from Draft's
  `Standard`, it drew its closed filled arrowheads as SOLIDs too — **half as
  wide as Draft's**, see the DIMENSIONS result. ✅ Since 2026-09-24 Draft draws
  them the reference application's width, base corners first, the dimension line
  stopping at their bases (`src/engine/dimension/arrowhead.ts`); the SOLIDs'
  ByLayer weight is not copied (`docs/formats/DWG_WRITER_GAPS.md` item 10).
- **Literal-only compression.** Every section is larger than its input, where
  the reference application's are up to 2.1x smaller. ⚠ Legal, and **the
  reference application emits literal-only streams itself in 52 of 841
  sampled** — so the size is not a fault, only a cost.

## ✅ RESULT — 2026-09-24, DIMENSIONS, the reference application's 2027 release, sample from `8fe62569`

The first sample with a DIMENSION, a DIMSTYLE or a `*D` block in it (md5
`6d04ed25…`, the file still committed at `a6d5f8be`). The dimension checklist was
run by hand; read from its screenshots:

| check | the reference application said |
|---|---|
| open | the third-party DWG notice — expected of any writer but the format owner's |
| `AUDIT`, `N`, step 1 and step 9 | *"Total errors found 0 fixed 0"*, both times |
| `DIMSTYLE` | one style, `Standard`, current; only `Standard` listed — **no override** |
| layer list | `DEFPOINTS` present (blue) |
| `LIST`, handle `45` (hex — 69) | DIMENSION, layer `0`, model space, not associative, **horizontal**; extension origins (10, 20, 0) and (30, 40, 0); dimension line defining point (30, 45, 0); user-specified text position (20, 46.85, 0); default text; style `Standard`; not annotative. Drawn **20.0000** with closed filled arrows |
| `LIST`, handle `46` (hex — 70) | layer `WALLS`, not associative, **vertical**; origins (10, 20) and (30, 40); defining point (35, 40); text position (33.15, 30); text modifier **`<> TYP`**; style `Standard`. Drawn **20.0000 TYP**, reading upward, left of the line |
| `DIMEDIT` Home | ran; no movement reported |
| STRETCH, right extension grip +10 | **30.0000**, the dimension line extended, the same arrowheads and text |
| `REGENALL` | fine |

⚠ Not reported step by step, so NOT passed: the **attribute** checklist and
the **hatch island-flag** checklist. The third screenshot shows `ROOM-1` with
`101` (and `OFFICE` small beneath) and `ROOM-2`, turned, with `102`, `ROOM`
and `L1` — consistent with them, and recorded as that.

**The save from that run is committed** as
`fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg`, compared in
`src/io/dwgRefappResaveDimensions.test.ts`. ⚠ **It was saved AFTER the
stretch** — the horizontal dimension in it measures 30 — so that dimension and
its `*D` block are the reference application's own work. All 100 of Draft's
objects are accounted for: 62 byte-identical, 9 replaced by the reference
application's redraw, 29 differing and each named:

- **the vertical DIMENSION is byte-identical, CRC included**, and so are the
  DIMSTYLE CONTROL, the vertical's `*D` header, its three LINEs and two SOLIDs,
  every ATTRIB, ATTDEF and SEQEND, both `ROOM` references and `ROOM`'s
  definition, and **both hatches — the island's flag 16 written back as 16**;
- **the `Standard` DIMSTYLE: every one of its 67 variables and five strings
  identical**, and the header's `DIMSTYLE` and all 69 `DIM*` variables too —
  the bytes behind *"no override"*. Only the owner reference is respelled,
  relative to absolute, naming the same control;
- **`DEFPOINTS`** gained the MATERIAL reference the reference application gives
  every layer;
- **the horizontal DIMENSION** differs in the stretch's five fields and no
  others: second point and 10-point to x = 40, measurement 30, `Flags 1` bit 0
  set (the text now at the reference application's default place) and that
  place, (25, 46.8693) — 0.019 above where Draft centres it, because the
  reference application centres the text on its font's height, 2.5385, not the
  nominal 2.5;
- ⚠ **two Draft departures from the corpus that the reference application
  corrected, not refused**: the `*D` BLOCK entities were renamed `*D` → `*D2`,
  `*D3` (the corpus numbers all 120 of its own; only the header is bare), and
  the POINTs it rewrote gained transparency ByBlock (1,191 of 1,191 corpus `*D`
  contents carry it; Draft writes none) — open in `docs/formats/DWG_WRITER_GAPS.md` item 10;
- ⛔ **The reference application's redraw of a closed filled dimension, the
  first witness of one**: the same nine entities in the same order as Draft's —
  three LINEs, two SOLIDs, an MTEXT, three POINTs — so the layout is the
  reference application's; but its **arrowheads are 0.5 wide where Draft's are
  1.0** (half-width `DIMASZ`/6 against Draft's `DIMASZ`/3, which is how Draft
  draws them on screen and on paper too), its **dimension line stops at the
  arrowheads' bases**, and its SOLIDs are ByLayer weight where Draft's are
  ByBlock. Recorded, not changed.

## ✅ RESULT — 2026-09-23, CURVES AND HATCHES, the reference application's 2027 release on macOS, sample from `db593b29`

The first sample with an ELLIPSE, a SPLINE or a HATCH in it. Run by hand:

| check | the reference application said |
|---|---|
| `AUDIT` | *"Total errors found 0 fixed 0"* |
| `LIST`, handle `36` (hex — 54) | ELLIPSE, layer `0`, centre (20, 40), major axis (6, 2), minor axis (−1, 3), radius ratio 0.5, area 62.8319, circumference 30.6376 |
| `LIST`, handle `37` (hex — 55) | ELLIPSE, layer `WALLS`, centre (40, 40), major axis (0, 5), minor axis (−2, 0), start point (40, 45), end point (40, 35), start angle 0, end angle 180, radius ratio 0.4, length 11.5066 |
| `LIST`, handle `38` (hex — 56) | SPLINE, layer `0`, order 4, planar, non-rational, non-periodic, parametric range 0 to 3, 10 control points (45, 15) … (63, 25), length 26.7943 |
| `AREA`, the `ANSI31` hatch | 104.0000, perimeter 60 — the 120 of the rectangle less the 16 of its island |
| `AREA`, the `SOLID` hatch | 40.0000, perimeter 28.868 |

⚠ The area 62.8319 is π × 6.3246 × 3.1623 — the ellipse's own semi-axes, √40
and √10 — so the tilted axis was read as a vector, not a length.

**The `SAVEAS` from that run is committed** as `fixtures/dwg/refapp-resaved-curves-AC1032.dwg`,
compared in `src/io/dwgRefappResaveCurves.test.ts`:

- **both ELLIPSEs and the SPLINE are byte-identical, CRC included** — the
  closed ellipse's 0-to-2π sweep, which no real file had, among them;
- **both HATCHes are identical in every field but one**, the second colour of
  §20.4.75's non-gradient block. ⛔ **That one was a Draft defect, and is
  fixed**: the corpus writes blue and yellow (`0xC20000FF`, `0xC2FFFF00`, 168 of
  185), and a hand conversion of the second from its signed decode had written
  `0xC3000000`, an ACI marker meaning ByBlock. The reference application
  rewrote it to `0xC2000000`. Paths, island style, pattern block, the definition
  line through the origin (30, 2), the seed, both strings and the handle stream
  were all the reference application's own spelling.

## ✅ RESULT — 2026-09-23, BLOCKS, the reference application's 2027 release on macOS, sample from `5a67f152`

The first sample with a block in it — `MARK` and two references. Run by hand:

| check | the reference application said |
|---|---|
| `AUDIT` | *"Total errors found 0 fixed 0"*, one block audited |
| `-BLOCK ?` | one user block, `MARK`; 0 external, 0 dependent, 0 unnamed |
| `LIST`, handle `35` (hex — 53) | layer `WALLS`, block `MARK`, at (90, 30, 0), X/Y/Z scale 2, rotation 45 |
| `LIST`, handle `34` (hex — 52) | layer `0`, block `MARK`, at (80, 10, 0), scale 1, rotation 0 |
| both | *"Scale uniformly: No"*, *"Allow exploding: Yes"* |
| step 5 — centred? | ✅ **by eye**: with both selected, each insertion grip sits at the centre of its geometry, the diamond's and the square's — *"insert point is on center"* |

⚠ `LIST` prints handles in HEX: `35` and `34` are Draft's 53 and 52.

⚠⚠ **Step 5 has TWO measurements, and they are different ones.** The hand check is the
visual half — the grip at the centre. The other is arithmetic on the reference
application's own re-save: `MARK`'s base point reads (1, 1, 0), its square and
circle are centred on it, and §20.4.9's transform of each reference lands their
centres on the insertion point to 1e-12 —
`src/io/dwgRefappResaveBlocks.test.ts`. Neither reads the other.

**The `SAVEAS` from that run is committed** as `fixtures/dwg/refapp-resaved-blocks-AC1032.dwg`.
Every record the block writer produces came back **byte-identical, CRC
included** — the BLOCK CONTROL, `MARK`'s BLOCK_HEADER, BLOCK, four contents and
ENDBLK, and both INSERTs. Two differences, both about the SPACES:

- **the spaces' BLOCK and ENDBLK** were rewritten from Draft's entmode 0 plus an
  owner to entmode 2 (model) and 1 (paper) with no owner — the corpus's form, 21
  of 21. Accepted, so not an error; **fixed anyway**, since it is the reference
  application's own spelling, and the four are now identical to the re-save;
- **the spaces' BLOCK_HEADERs** gained a LAYOUT reference, to LAYOUTs the
  reference application created. Draft writes none (`omitted: "layouts"`):
  normalisation, pinned.

## ✅ RESULT — 2026-09-23, TEXT and MTEXT, the reference application's 2027 release on macOS, sample from `70cc1293`

The screenshots of LIST, STYLE and AUDIT, read value by value:

| | expected | the reference application reported |
|---|---|---|
| `DRAFT TEXT` | TEXT, layer 0, style Standard, (20,10), h 2.5, 30°, width 1 | ✅ all, typeface **Helvetica Neue** |
| `CENTRED` | TEXT, layer WALLS, style NOTES, centre (50,5), h 2, width 0.8 | ✅ all — the reference application reports **"center point X=50 Y=5"**, so the alignment point is honoured and Draft's estimated insertion point is not what it trusts |
| MTEXT | layer 0, (60,40), h 3, TopLeft, 0.84 × = 4.2, two lines | ✅ all; contents `FIRST LINE\PSECOND LINE` — the paragraph break was READ, not shown literally |
| STYLE NOTES | Arial Bold, width 0.8 | ✅ |
| STYLE Standard | Helvetica Neue Regular, width 1.0 | ✅ |
| Open | one third-party DWG notice | ✅ nothing else |

⛔ **AUDIT: "Total errors found 2 fixed 0"** — the first AUDIT ever recorded
against a Draft DWG, and it is NOT about text:

    AcDbLinetypeTableRecord: "ByBlock"   Special Name Incorrect
    AcDbLinetypeTableRecord: "ByLayer"   Special Name Incorrect
    AcDbLinetypeTable(5)                 was not repaired.

Draft writes those two records as `[FIXED.ltypeByBlock, "ByBlock", ""]` and
`[FIXED.ltypeByLayer, "ByLayer", ""]` (`src/io/dwgExport.ts:1687-1688`), and has
in every DWG it has written — so this very likely predates text. **Unresolved:
compare against the same two records in the 21 real drawings.** The reference
application opens the file regardless; a stricter consumer might not.

✅ **RESOLVED the same day — and the two records were NOT the fault.** The
`SAVEAS` of this file (`fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg`)
re-encoded both byte for byte, CRC included, and they already matched the
corpus's own. The fault was the **LTYPE CONTROL's trailing pair**: §20.4.57 says
the list ends *"BYLAYER and BYBLOCK"*, Draft wrote that, and **21 of 21 real
drawings end it `ByBlock, ByLayer`**. The reference application takes the order
as the identity, so it read the record named `ByLayer` as its BYBLOCK linetype
and the reverse — and its save wrote that misreading into §9's header
(`LTYPE_BYLAYER` → the record named `ByBlock`), where the fixture pins it. Fixed
by swapping the pair; the regenerated sample differs from `70cc1293`'s in that
one object. **Re-run AUDIT: expect `0 found`.**

⚠ **The same re-save also answers the lock question below, partly**: the
reference application wrote `WALLS` back with `values` 240, locked — so its own
save preserved the lock Draft set. That is evidence the bit was READ as locked,
unless the layer was re-locked by hand before saving, which only the person who saved it can say.

▶ **The TEXT bytes are now compared.** Both TEXT records came back byte-identical,
so the framing that had no corpus witness is the reference application's. The
MTEXT differs only in its four extents doubles and the STYLEs only in the font
file the reference application filled in; `src/io/dwgRefappResave.test.ts` pins
each of those.

⚠ The Layers panel in the same screenshots shows `WALLS` with a closed padlock
where `0` and `FROZEN-LAYER` show open ones — read off a screenshot, not
measured; see the UNRESOLVED section below.

⚠ The log ends in `_saveas`. A copy of this file saved by the reference
application would be the oracle for the TEXT record's BYTES, which nothing has
yet compared. *(It arrived, and it is — see the RESOLVED note above.)*

## ✅ RESULT — 2026-09-20, the reference application's 2027 release on macOS, commit `514667be`

**It opens, and everything checked was right.** One dialog (the third-party DWG
notice), then a live drawing. Verified by hand, in this order:

| checked | result |
|---|---|
| opens | ✅ no error, no repair dialog |
| geometry | ✅ all 6 entities, `ZOOM EXTENTS` framing `(-4,-5)`..`(100,50)` |
| layer colour | ✅ `WALLS` red, `FROZEN-LAYER` green, `0` white |
| **freeze** | ✅ `FROZEN-LAYER` arrived FROZEN — snowflake in the layer list, and `All (5)` excludes its point |
| **lock** | ⚠ **UNRESOLVED — see below** |
| lineweight | ✅ `ByLayer` — no 0.00 mm override |
| plot style | ✅ `ByColor`, table `None` — no dictionary error |
| units | ✅ decimal, 4 places; `0.2000` exact, not `3/16"` |

⚠⚠ **`SELECT ALL` IS THE CHEAPEST CHECK HERE AND THE EASIEST TO MISREAD.**
The reference application's Select All skips objects on **frozen AND locked**
layers, so on this file it should report **`All (4)`** — the line, the arc and
the two texts on layer `0`. It reports `All (9)` only once both flags have been
cleared. ⚠ *Those are the 2026-09-23 figures. The file of the result above held
six entities, and there the numbers were `All (2)` and `All (6)`.*

⛔ **Read that number against the CURRENT state of the drawing, not the state it
opened in.** A count taken after thawing a layer says nothing about whether the
layer arrived frozen, and a reviewer who forgets the lock predicts 5 instead of
2. Both mistakes were made against this exact file on 2026-09-20. *If you have
toggled anything, close without saving and reopen before counting.*

## ✅ RESOLVED 2026-10-02 — `WALLS` arrives LOCKED (was: UNRESOLVED)

**Settled from files already committed, without re-opening anything.** Four of
the hand-made re-saves of this sample in the reference application (its 2027 release)
are in `fixtures/dwg/`, and a re-save is the reference application re-encoding
what it READ. `WALLS` is **locked** in three of them (`curves`, `draft-sample`,
`draft-sample-dimensions`) and **unlocked** in one, `blocks` — the session in
which the tester looked at the grips of `MARK-2`, which sits on `WALLS` and whose grips
a locked layer would hide. So the reference application read the bit Draft wrote
and wrote it back; the unlock below was the tester's, in that session. Pinned in
`src/io/dwgLayerLockResave.test.ts` (a reader that ignores the bit
fails four of its five tests). The record below is kept as it was written.

### The question as it stood

**Two observations of the same file disagree**, and both are first-hand:

| when | observed | implies |
|---|---|---|
| earlier open | *WALLS was locked, and was unlocked by hand* | lock survived |
| later open, nothing touched but `ZOOM EXTENTS` | **`All (5)`** | lock did NOT survive |

`All (5)` is 6 entities minus the one on the frozen layer. **If `WALLS` were
locked, its three objects would also be unselectable and the count would be
`All (2)`** — and both the red line and the circle show selected.

⚠ **The likeliest explanation is a SAVE, not a defect.** The title bar carried
`*` in the earlier session; saving after unlocking bakes the unlock into the
file on disk, and every later "fresh open" then opens an unlocked drawing that
looks exactly like a writer that never set the bit.

⛔ **Draft's side is not in doubt and has been measured**: the committed sample
carries `WALLS = 0xF0` — `locked` is bit 4, `0x10`, and it is set — and
`dwgLayerFlagSweep.test.ts` validates that bit position against the DXF twins,
12 locked layers of 12 in `6200-004 GUEST ROOM` and 1 of 1 in `basement`. *So
the bit is present and the position is twin-checked.*

## ⛔⛔ DRAFT'S RECORD IS IDENTICAL TO A REAL LOCKED LAYER'S — measured 2026-09-20

Every decoded field of Draft's `WALLS`, against `-XREF` from
`6200-004 GUEST ROOM.dwg`, one of its 12 genuinely locked layers:

| field | Draft | real locked |
|---|---|---|
| `values` | **240** | **240** |
| `locked` | true | true |
| `frozen` / `plotting` / `on` | false / true / true | false / true / true |
| `lineweight` | 3 | 3 |
| `xdep` / `xrefIndex` | false / −1 | false / −1 |
| `color` | 1 | 170 |

**Only the colour differs, and a layer's colour is not its lock.**

⚠⚠ **And there is no second place lock could live.** Sweeping all 558 layers of
that drawing, the only field that separates the 12 locked from the 546 unlocked
is the lock bit itself. A locked layer is not marked anywhere else in the
record.

⚠⚠ **AND THE BOUND ON THAT, BECAUSE THE FIRST VERSION OF THIS CLAIM WAS
UNOBSERVED RATHER THAN EXONERATED.** `readDwgLayer` decodes 11 fields; the
record carries 6 more that it does not return — `unknown7`, and the
`xrefBlock`, `plotStyle`, `material`, `linetype` and `unknownRef` handles. A
comparison over the decoded 11 says nothing about those, and one of them is
named for unknown bits.

> ⛔ **Corrected 2026-09-24:** `unknown7` was `Values`' high byte and is gone
> from the writer's model — `Values` is one `BS` with no `Xdep` before it. The
> bytes written are unchanged. See `DwgWriteLayer.values`.

▶ **`unknown7` is `0b0000011` on 848 of 848 layers**, across all 21 drawings and
all three format versions — *the same on the 12 locked and the 546 unlocked*.
An invariant cannot encode a difference, so it is ruled out by measurement
rather than by plausibility. The remaining five are handle pointers, not flags.

⚠ **That is a measured ABSENCE and it decays.** It is load-bearing on nobody
adding a drawing where `unknown7` varies. **What falsifies it: one layer, in any
corpus file, carrying a different value there** — at which point it becomes a
candidate again and this paragraph is the thing to re-run, not to inherit.

▶ So **a lock failure cannot originate in this record**, and the remaining
candidates are the measurement or something outside the LAYER object entirely.

▶ **To settle it, the file must be known-clean**: close without saving, restore
the sample (`git checkout -- samples/draft-written-AC1032.dwg`, or download it
again), open it, and **before clicking anything** run Select All. **Expect
`All (4)`** on the current sample (`All (2)` on the six-entity one this section
was written against). Anything else, and the lock genuinely did not survive.

⚠⚠ **This is why the procedure now says to reopen before counting.** A drawing
is a mutable instrument: the state it is in when you measure is not necessarily
the state it arrived in, and a saved edit makes the two indistinguishable
forever after.

▶ **The only witness for "it arrived frozen" is the person who opened it.**
Nothing in the file, and nothing in a screenshot taken afterwards, can testify to
it — a point on a frozen layer and a point rendering as one dark pixel look
identical.

## The two defects this procedure has already caught

Both were invisible to 12,000+ passing tests, and both were found by one person
opening one file.

1. **A two-byte terminator.** Every type-2 stream the reference application
   writes ends `11 00 00`; Draft's ended `11`. **Every DWG Draft ever wrote was
   refused.** It survived because Draft's own decoder stops at `11` and never
   looks further, so the missing bytes were documented as *"strictly optional"*
   — true of us.
2. **A plot style mode declaration.** The header said *named plot styles* while
   the stylesheet string had been emptied for privacy, so the file promised a
   table it did not carry. Two correct decisions, jointly inconsistent.

⛔ **Neither was findable from inside.** That is what this document is for.
