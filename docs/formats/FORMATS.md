# Getting drawings in and out of Draft — the plan

**Written 2026-09-18, at `2144c84b`.** Every claim below names how it was checked.
**Brought up to 0.6.6 on 2026-10-07** from the readers and writers on `main`
(`69fdb4c6`): layer materials, DXF groups, the DXF dimension kinds, masks and
groups on export, surfaces in DXF, SAVE AS 3DM with only materials, and two new
files of Draft's own, `.ctb` and `.amdpub` (§1, last two rows).
**Brought up again on 2026-10-18** (`317122cc`): hatch boundary edges on DXF and
DWG import (§4, three new rows).
⚠ This document exists because the same question was asked twice in one day and
answered wrongly both times from memory. **Re-measure a row before acting on it.**

---

## 0. What changed, and why this plan is needed now

Two third-party DWG converters — one proprietary, one under a copyleft licence —
were removed on 2026-09-18, on licensing grounds. Draft had been *searching for both on
disk and executing whichever it found* — integration, not a mention.

⚠ **That was not a capability decision and it did cost capability.** The
proprietary one was the only route that declared `dxf-binary`, and it was a
fallback for DWG generations Draft's own reader could not manage then. Binary DXF
has been read natively since 2026-09-19.

⛔ **Ruled 2026-10-19: Draft never runs an outside program to open a file.** The
last external hook — for an optional program of Amalgative's own, the DWG Bridge,
which was never published — was removed with its host effects and Rust commands.
What remains is Draft's own reader and writer, at every door.

---

## 1. Where the ground actually is

Measured at `2144c84b`, not recalled. Below, *the reference application* is the
DWG format owner's own CAD program, and *the 3DM*, *SKP* and *RVT authoring
applications* are the programs whose native formats those are:

| format | → `.amdr` (read) | `.amdr` → (write) | checked with |
|---|---|---|---|
| **DXF** | ✅ built; ⚠ **meshes since 2026-09-24** — `3DFACE` (a run of faces sharing corners joined into one body, so Draft's own exported solids come back whole), polyface and polygon `POLYLINE` (closed flags honoured) and `MESH` (its level-0 cage; a smoothing level is reported), as the mesh body STL/OBJ/3DM meshes become, in their effective colour — agreed with ezdxf's own measurements (`fixtures/ezdxf-meshes.dxf`); a damaged mesh is refused whole and counted; invisible edges and joined faces are notices; per-face colours in a MESH or polyface are not read; ⚠ **3D solids and surfaces since 2026-09-24** — `3DSOLID`, `REGION`, `BODY` and the `*SURFACE` records, from SAT text (R2000–R2010, `acisSat.ts`) or the `ACDSDATA` section's SAB (R2013+), through the DWG solids path, so the same surface kinds are read and the same are refused by name; **The library model as R2010, R2013 and R2018 DXF: 837 of 839 placed, body for body identical to the reference application's DWG of it, the other 2 refused by reason (true cones) on both doors** — see `docs/formats/DWG_SOLIDS_SCOPE.md` §4b; ✅ **materials since 0.6.6** — every `MATERIAL` in OBJECTS and each object's group 347, kept (not drawn), the fields the DXF reference defines; what Draft does not read (procedural and normal maps, advanced settings) is REPORTED by name; ✅ **a layer's own material since 0.6.6** (`5aa7f621`) — the LAYER's group 347, kept as the layer's material where it used to be reported as lost (*this cell said "reported" until 2026-10-07*); ✅ **groups since 0.6.6** (`dde48461`) — the R13+ `GROUP` objects in `ACAD_GROUP` become §7.7 groups (R12 has none); an unnamed one is named `Group1`…, an object the file puts in several stays in the first and the import says how many, and merging into a drawing that already has the name (IMPORT INTO DRAWING, DXFIN) renames the incoming one (`Doors (2)`) and says so. Before this, DXF groups were not read at all; ✅ **angular, radius, diameter and ordinate dimensions since 0.6.6** (`ddd3d014`…, decided 2026-10-02: read them) — they came in as nothing and were listed; an angular drawn from two lines is still left out and listed; checked against records ezdxf 1.4.4 wrote (`dxfDimensionKindsImport.test.ts`), and not yet tried on a file the reference application wrote | ✅ built, R12 and R2000; ✅ **materials (R2000) since 0.6.6** — the table and each object's 347, every real at full precision; a 3DM material's physically based half, emission, reflection and transparent colours, Fresnel and texture placement are REPORTED by name; an R12 DXF writes none and says so; ✅ **a layer's material (group 347) since 0.6.6**; ✅ **dimension points where other programs expect them since 0.6.6** — a vertical linear went out horizontal, an angular as the wrong kind, a diameter at half size, an ordinate measuring 0; checked against ezdxf; ✅ **a surface where it is since 0.6.6** — its 3DFACEs carry its rotation, elevation and tilt (all three were lost before); ⚠ **masks are left out, and said, since 0.6.6** — they went out as a filled HATCH, covering what they should reveal; ⚠ **groups are not written, and since 0.6.6 the save says so** | `src/io/dxfImport.ts`, `src/io/dxfMesh.ts`, `src/io/acisSat.ts`, `src/engine/export/dxf.ts` |
| **DWG** | ✅ AC1024 / AC1027 / AC1032; ⚠ **3D solids and surfaces since 2026-09-24** — planes, cylinders, whole spheres and circular/straight edges, from the R2013+ data storage section, through the STEP door's mesher, shaded in their layer's colour (749 of 749 in the library model, `fixtures/dwg/library-sketch-solids-AC1032.dwg`); cones, tori, spline surfaces and intersection curves refused by name, see `docs/formats/DWG_SOLIDS_SCOPE.md`; ✅ **pre-R2013 solids since 2026-09-24**, from the model stored inside each object (`readDwgInlineAcis`): SAB in R2007 (749 of 749) and R2004 (837 of 839, SAB 20800), SAT 400 in R2000 (837 of 839), see the row below; ✅ **materials since 0.6.6** — every `MATERIAL` object (R2018 and R2007), through the DXF door's converter, so the same drawing lands the same table either way; ⚠ no object names one yet (the per-entity handle is not read); ✅ **a layer's material since 0.6.6 (2007 and later)** — *this cell said "not read" until 2026-10-07*; ⛔ groups are not read by the native DWG reader (the DXF reader's are); the reference application's re-saves of Draft's DWGs hold a second shape, also read | ✅ **AC1032, accepted by the reference application (its 2027 release) on 2026-09-20** — geometry, layer colour, freeze, lineweight, plot style and decimal units verified; ✅ layer LOCK settled 2026-10-02 from the reference application's own re-saves — 3 of 4 keep `WALLS` locked, the 4th is the session it was unlocked in (`dwgLayerLockResave.test.ts`, `docs/formats/DWG_ACCEPTANCE.md`) | `src/io/dwgExport.ts`, `src/io/convert/dwg*Writer*.ts`, `DWGOUT`; ⚠ line, circle, arc, point, polyline, and since 2026-09-23 TEXT/MTEXT with their STYLEs — **text confirmed in the reference application (2027 release) on 2026-09-23, and its TEXT bytes are the reference application's own** (`fixtures/dwg/`); and since 2026-09-23 **block definitions and INSERTs** — **passed in the reference application (2027 release) on 2026-09-23, and every block record's bytes are its own**; xrefs and clips named, not written; and since 2026-09-23 **ELLIPSE, SPLINE and HATCH** — **passed in the reference application (2027 release) on 2026-09-23**; and since 2026-09-23 **attributes** — ATTDEF, ATTRIB and SEQEND, **opened in the reference application (2027 release) on 2026-09-24 with no AUDIT errors and every record's bytes its own; the attribute checks not yet reported**; and since 2026-09-23 **linear dimensions and every dimension style** — DIMENSION, its `*D` block picture and DIMSTYLE — **passed in the reference application (2027 release) on 2026-09-24**; and since 2026-10-02 (0.6.6, `86e5311f`) **aligned, angular, radius, diameter and ordinate dimensions** — not yet opened in the reference application, see `docs/formats/DWG_WRITER_GAPS.md` item 11; ✅ **materials since 0.6.6 (MAT-6)** — `ACAD_MATERIAL`, the reference application's three and every material that can go out WHOLE, with each scaled map's `*TILE` record, every object re-encoding the reference application's bit for bit; one that cannot (a colour of its own, an image, a description…) is not written and the save says why; ⛔ an object's own material is not written (by layer, counted) — not yet opened in the reference application, see `docs/formats/DWG_WRITER_GAPS.md` item 12; ✅ **a layer's material since 0.6.6** — written when that material goes in, otherwise the layer gets `Global` and the save counts it (item 12, steps 7–10); ✅ **dimensions written the reference application's way since 0.6.6** (`89cfdf4f`) — `*D` blocks numbered by their BLOCK CONTROL position, parts ByBlock transparent, filled arrowheads ByLayer weight; ⚠ **groups are not written, and since 0.6.6 the save says how many**; ⚠ **sheets since 0.6.6** — a LAYOUT per sheet, its `*Paper_Space`, what is on it and its viewports (plan, rectangular, lock and on/off), every LAYOUT and VIEWPORT field re-encoding the reference application's own bit for bit; page setups and plot settings, clipped, 3D and layer-overridden viewports named, not written — `docs/formats/DWG_WRITER_GAPS.md` item 13; ⚠ **3D solids as POLYFACE MESHES since 0.6.6** — the shape, not the solid, reported as such; no ACIS written — item 14; neither yet opened in the reference application; a fit-point spline as its exact control points, hatches non-associative, masks not written — each named; see §2c |
| **DWG (old)** | ✅ **AC1021 (R2007) READ since 2026-09-24** — its own container (Reed-Solomon, the R21 compressor; `src/io/convert/dwgR2007.ts`) and the R2007 object format (`dwgFormat` in `dwg.ts`), with its inline SAB solids; the 2007 library model imports **identical to its 2018 twin** (`library/library-sketch-AC1021.dwg` in the PRIVATE root since 2026-10-18, so a public clone has no R2007 witness; `docs/formats/DWG_R2007.md`); ✅ **AC1018 (R2004) READ since 2026-09-24** — the R2004 container Draft always had, and the pre-R2007 object format measured on the 2004 save of the final library model: strings INLINE (§2's `T`, NUL counted), its own class record, the table records' extra bits; **every 2D entity (10,760), layer, block, hatch and sheet identical to its 2018 twin** (`fixtures/dwg/library-final-model-AC1018.dwg`); its solids are SAB 20800, whose vertex record has no int before its point — `readSab` supplies it, as `acisSat.ts` does for SAT 400 — and **837 of 839** place, the 2018 save's two cones refused alike; ✅ **AC1015 (R2000) READ since 2026-09-24** — §3's R13–R15 container (section locators, an object map of absolute file offsets; `openDwgR2000Sections`) and the R2000 object format (no XDic bit, `Nolinks` and its handles, an R15 `CMC`, LAYOUT as a class); solids as SAT 400 through `acisSat.ts`; the 2000 save matches the 2018 twin in every 2D entity, layer, block and sheet, and **837 of 839** solids placed (`fixtures/dwg/library-final-model-AC1015.dwg`); ⚠ R2007 materials are read with the 2018 save's; **2000 and 2004 saves hold the reference application's three default materials in a layout not measured, so none is read**; ⛔ R14 and R13 refused by name. A refusal gets `file.refuse.dwgTooOld`: the release, the verified **2000** floor, and a re-save — never "may be damaged" | ⛔ | `src/commands/file/readDwg.ts` (`nativeCanTry`); `dwgImport.ts` `untestedVersion`; `docs/formats/DWG_R2007.md` |
| **3DM** | ✅ **BUILT** — `src/io/threeDmImport.ts`, wired into `importFormats.ts`, settled against six real McNeel models; ✅ **Breps since 2026-09-23** (and extrusions and single surfaces, as Breps) — closed → solid, open → surface, every face keeping its exact NURBS surface, `src/io/threeDmBrep.ts`; ⚠ drawn from the file's stored meshes where every face has one (distance measured), else meshed by the geometry kernel; ⛔ refused by name and reason: a face trimmed at a pole with no stored mesh (a sphere from a file saved without meshes); ✅ converted to the drawing's units since 2026-09-23, with a receipt (A7) — see §3a; ✅ **meshes since 2026-09-23** — a `Mesh` becomes a mesh body as an STL does (`meshEntitiesFor`), so Draft reads back its own `3DMOUT`; ✅ **layers whole since 0.6.7** — colour (black as ByBackground), on/off, lock, print width as lineweight, "do not print", linetype by name, and the parent of a nested layer; a print colour of its own and a linetype Draft lacks are reported; every layer arrived white, on and unlocked before; ✅ **a layer's material since 0.6.7** (fix/076) — `renderMaterialIndex` → `Layer.material`, the material table's id for that slot; a slot the file cannot supply, and an object on the default material on a layer that has one, are reported; it was reported as lost before, every layer | ✅ **ON `main`** — `029a2fc1` (2026-09-18), `3DMOUT`; this cell said "unlanded" until 09-23; declares the drawing's unit since 09-23 (it claimed millimetres before); ⚠ a solid goes out as a mesh (double-precision vertices since 09-23 — float32 before), a surface not at all; ✅ **materials; and since 0.6.6 (`5e399d9a`) a drawing that holds ONLY materials** saves as a 3DM of just its material library and says so — it was refused with "Nothing to export"; read back by Draft and by the 3DM library; ✅ **a layer's material since 0.6.7** (fix/078) — the material table now goes out BEFORE the layers (the 3DM library resets a layer's material index naming a slot not yet in the table, which is why it was not written before), so each layer carries its `renderMaterialIndex`; only a layer naming a material the drawing does not have is written without one, and counted | ⛔ **this row said "no adapter" and was WRONG — see below** |
| **SKP** | container + identity only | ⛔ | `src/io/convert/skp.ts` on `cfb.ts` |
| **RVT / RFA** | container, version, contents | ⛔ | `src/io/convert/rvt.ts`; `BasicFileInfo` is read |
| **CTB** (colour-dependent pen table) — *0.6.6* | ✅ `PLOTSTYLE Import` — into a colour pen table in the drawing: plotted colour, screening and lineweight per ACI colour, sparse. A pen's ISO linetype index has no Draft name and is read as "the object's", counted; virtual pens, dithering, greyscale and end/join/fill styles have no counterpart and are counted; both are listed on import. A named `.stb` is refused by kind | ✅ `PLOTSTYLE Export` — the reference application's 60-byte header and zlib body; a pen set not to plot, or with a named linetype, has no `.ctb` spelling and is counted | `src/io/ctb.ts`; checked both ways against `ezdxf.addons.acadctb` (`ctb.test.ts`, fixtures in `fixtures/ctb/`). ⚠ ezdxf on 64-bit Linux writes a 72-byte header; the reader opens both. Not yet tried on a `.ctb` the reference application wrote |
| **AMDPUB** (PUBLISH list) — Draft's own, *0.6.6* | ✅ PUBLISH's Open… — `{format: "amalgative-draft-publish-list", version: 1, name, entries, settings, output}`; a drawing is found relative to the list file, a sheet by its id and then by its name, and one not found is shown in red and skipped with a reason | ✅ PUBLISH's Save / Save As… — drawings written relative to the list whenever the two share a top-level folder, absolute otherwise; "one preset for all" carries a COPY of the preset, read by the same rows a `.amdr` uses | `src/io/publishList.ts` (its header is the format's only specification) |

⚠ **"Identified" is not "read" is not "geometry".** The refusals already say this
precisely — *"The file's version and contents were read; its geometry was not."*
The containers are open. The geometry is the wall, and for SKP and RVT the wall is
**licensing, not effort**.

---

## 2. DWG and DXF ↔ `.amdr`, with Draft's own code

### 2a. Already done
DXF both ways. ⚠ Two real defects were found in it on 2026-09-18 and fixed — see §5.

### 2b. Reading older DWG — ✅ **R2000, R2004 AND R2007 READ (2026-09-24)**; R13/R14 refused

✅ **R2007 (AC1021), R2004 (AC1018) and R2000 (AC1015) are read, and each is
proved on the author's own drawing against the same model saved as 2018** — every 2D
entity, layer, block and sheet identical; solids 749/749 (2007) and 837/839
(2004 and 2000 — the 2018 save's two cones refused alike). Fixtures in `fixtures/dwg/`; findings, the spec corrections and
what each file cannot verify in `docs/formats/DWG_R2007.md`.

⛔ **R14 (AC1014) and R13 (AC1012) stay refused by name** with
`file.refuse.dwgTooOld`, which now states the verified 2000 floor. No file of
either has been read.

*The state before, kept because it is why the work was done:*

- **Ruled 2026-09-18: nothing older than 2004 is needed.** Superseded the
  same day the library arrived saved as 2000, which was a request.
- R2004 was ATTEMPTED with `fileImport.echo.untestedVersion` and never verified —
  and its object path was wrong in half a dozen places no test could see (§3 of
  `docs/formats/DWG_R2007.md`).
- R2007 was classed with R2010+, tried with the wrong container, and told *"may
  be damaged"*; then, for a day, refused up front by name.
- *"It cannot be verified from here"* — the corpus had nothing older than
  AC1024. **It was blocked on witness files from the owner**, and they came.

### 2c. Writing DWG — ✅ **BUILT, AND IT OPENS IN THE REFERENCE APPLICATION**

⛔⛔ **THIS SECTION SAID "DO NOT BUILD A NATIVE WRITER" AND THE WRITER WAS BUILT
ANYWAY. Its estimate was 3-5 months; it took days.** Corrected 2026-09-20 rather
than deleted, because the reasoning below was sound and the conclusion it
supported was wrong, and that gap is the useful part.

▶ **What shipped:** `exportDwg`, ~9,000 lines across `src/io/convert/dwg*`,
AC1032, verified byte-for-byte against 21 real drawings and **opened in the
reference application (its 2027 release) on 2026-09-19** with correct geometry,
layer colours and the frozen and locked flags honoured. `DWGOUT` is a registered
save format.

⚠ **Scope, so this row is not over-read:** line, circle, arc, point and polyline,
and **from 2026-09-23 text** — MTEXT for a top/middle/bottom anchor, TEXT for a
baseline one, and a STYLE per text style with its typeface in `ACAD` xdata.
Text read back through Draft's own reader (`readDwgText` is new with it — the
reader had no TEXT arm, because the corpus holds none), **then opened in
the reference application (2027 release) on 2026-09-23 with every value right** —
and its `SAVEAS` of it re-encoded both TEXT records byte for byte
(`src/io/dwgRefappResave.test.ts`). What a text carries that its record cannot is
counted and named — see `emitText`.
**And from 2026-09-23 blocks**: every definition as a BLOCK_HEADER, BLOCK, its
contents and ENDBLK — the contents through the same emit functions as model
space — and every reference as an INSERT with its position, per-axis scale,
rotation and layer, nested ones inside their definition; a component as its
current geometry, one definition per parameter set in use. Every field is the
spelling measured on the corpus's 120 definitions and 557 INSERTs. **Opened in
the reference application (2027 release) on 2026-09-23** — `AUDIT` 0, both
references `LIST`ed right — and its `SAVEAS` re-encoded every block record byte
for byte (`src/io/dwgRefappResaveBlocks.test.ts`). **Not written, and named:**
external references (neither written nor bound), XCLIP (written unclipped); a
name a DWG block cannot hold is cleaned and named. See the table in
`dwgExport.ts`. **And from 2026-09-23 attributes**: every placeholder as an
ATTDEF (default, tag, alignment, the four modes), in a definition or in model
space, and every reference's values as ATTRIBs — the placeholder placed by the
reference, carrying its value — closed by a SEQEND, the INSERT's owned list
naming them; a constant placeholder gets no ATTRIB. Every field is the spelling
measured on the corpus's 507 ATTRIBs, 363 ATTDEFs and 65 attributed INSERTs.
**Named:** a value of several lines keeps its first (`attributeLines`). **Opened
in the reference application (2027 release) on 2026-09-24**: `AUDIT` 0, and its
re-save wrote every attribute back byte-identical; the checklist in
`samples/README.md` was not reported step by step, so it is not passed
(`docs/formats/DWG_ACCEPTANCE.md`). The same work fixed three DWG READER defects: a justified
ATTDEF was placed at its insertion point rather than its anchor, an ATTDEF's
content was its prompt rather than its default, and a reference read before its
definition's contents collapsed repeated tags.
**And from 2026-09-23 ellipses, splines and hatches**, every field chosen by
measuring the corpus's 8 ELLIPSEs, 11,879 SPLINEs and 185 HATCHes first: an
ellipse as itself (Draft's model is the DWG's); a control-point spline as itself,
weights included; a spline drawn THROUGH points as the exact curve Draft draws —
its Bézier spans in B-spline form, the spelling 138 real splines use — and named,
because it arrives edited by control points; a hatch with its loops as line
boundary paths, islands, island style, and a pattern's lines resolved at the
hatch's angle, scale and origin, a drawing-defined pattern as *custom* so its
lines travel. **Not written, and named:** associativity (written
non-associative), a mask (the DWG's is a WIPEOUT), a solid fill's own colour, a
pattern nobody defines (written SOLID, as Draft draws it). Draft has no gradient
fill, so none is written. **Opened in the reference application (2027 release) on
2026-09-23 with AUDIT 0** — see `docs/formats/DWG_ACCEPTANCE.md`.
**And from 2026-09-23 linear dimensions and dimension styles**, every field
chosen by measuring the corpus's 94 DIMSTYLEs and 124 DIMENSIONs — all of them
linear — first: every Draft dimension style as a DIMSTYLE (its lengths, text
placement, colours, weights, prefix and suffix, and the number format Draft's
formatter prints, restated as `DIMLUNIT`/`DIMDEC`/`DIMZIN`/`DIMFRAC`), a
`Standard`-valued record for everything Draft does not decide, and the
current style in the header's `DIM*` variables; every linear dimension as a
DIMENSION with its measured points, its line, its measurement and its text
override, and an anonymous `*D` block holding the picture Draft draws — the
same list the DXF writer draws from (`dimensionPicture.ts`), so the two cannot
disagree. **A new DIMSTYLE reader** (`readDwgDimStyle`) re-encodes all 94 real
records bit for bit and agrees with the three DXF twins on all 25 of theirs.
**Not written, and named:** the kinds other than linear (`dimensionKind`) —
until 2026-10-02, when aligned, angular, radius, diameter and ordinate were
written too (`86e5311f`, for 0.6.6; not yet opened in the reference
application, the checklist is `docs/formats/DWG_WRITER_GAPS.md` item 11); associativity
(`dimensionAssociative`), a dimension's own overrides, a mask, annotative scale;
a style's arrowheads other than closed filled, differing angular and linear text
directions, sub-styles and an unlisted lineweight. The same work found the DXF
writer drawing EVERY arrowhead as a filled triangle — ticks, open arrows, dots
and `none` alike — and fixed it there. **Passed in the reference application
(2027 release) on 2026-09-24** (`docs/formats/DWG_ACCEPTANCE.md`).
`hasDwgContent` refuses anything further and every export warns. ~~No layouts.~~
*(Corrected 2026-10-07: sheets ARE written since 0.6.6 (`b6f147dd`) — a LAYOUT per
sheet with its viewports — and 3D solids as polyface meshes; see the DWG row in
§1 and `docs/formats/DWG_WRITER_GAPS.md` items 13 and 14. Neither has been opened in the
reference application yet.)*
Since 2026-09-23 each object's **hidden** flag and own **transparency** are
written, and its **thickness** and **plane** (an elevation or a tilted normal)
are named rather than written — they went out as defaults with nothing said.

⛔⛔ **AND THE PART THIS DOCUMENT GOT RIGHT IS THE PART THAT COST MONTHS.** The
paragraph below on the open feedback loop — *"bounded by a human opening
the reference application"* — was exactly true, and it was used to defer the
compressor until there was a file the reference application opens. **There could
never be such a file until the compressor was finished.** Every DWG Draft wrote
was refused over a two-byte terminator, and the deferral is why nobody looked. See
`docs/formats/DWG_TYPE2_ENCODER.md` and `docs/formats/DWG_ACCEPTANCE.md`, which is the procedure that closed
the loop.

---

**The 2026-09-18 analysis, kept because its reasoning outlived its conclusion:**

- **The generations Draft reads best are the worst ones to write.** R2004+ mandates
  compression — `convert/dwg.ts:421`: *"There is no uncompressed route into an
  R2004+ file"* — plus per-page obfuscation. Writing them means writing an LZ77
  compressor, not inverting a decompressor. R2000 has neither.
- **The open-source DWG library, ~15 years old, writes R2000 only**, and says of
  its own DXF-to-DWG tool that it is experimental and that the reference
  application may fail to import its output. **Another open-source reader
  implemented five DWG reader generations and never wrote one.** Two mature
  implementations converge on "R2000 or nothing"; one declined the job.
- **Reuse is less than it looks.** `DwgBits` is 28 decoders and zero encoders, and
  encoding is the harder direction — you must *choose* the shortest representation.
  **No CRC is ever computed** (the reader steps over them). The R2000 header is
  ~200 positional variables and the reader decodes none of them.
- **Cost 3–5 months**, and the riskiest part is not a format detail.

⚠⚠ **The feedback loop is open, and that is what makes it unbounded.** There is no
automatable DWG oracle on this machine — checked: no command-line DWG reader or
converter, no JS DWG library; `ezdxf` is DXF-only; an open-source CAD program
ships real DWG readers but its headless tools are DXF-only and its GUI needs a
window manager this box does not have. Every other estimate here is bounded by a test that can fail locally. **This
one is bounded by a human opening the reference application.**

### 2d. ⬇ SUPERSEDED 2026-09-20 — what an outside DWG library *was* for

⛔⛔ **EVERYTHING BELOW IS A DATED RECORD, NOT A PLAN. Do not act on it.** The
framing was followed to its conclusion and then overtaken twice:

- **2026-09-18** — the two third-party converters were removed on LICENSING
  grounds, and the built bundle contains neither. ⚠ **2026-10-19** — the external
  converter route itself was removed by ruling (Draft never runs an outside
  program to open a file), and `browserReadPath.test.ts` fails the suite if its
  effects or commands come back.
- **2026-09-19** — Draft writes DWG natively and **the reference application
  (its 2027 release) opened one**. See §2c, `docs/formats/DWG_ACCEPTANCE.md` and
  `docs/formats/DWG_TYPE2_ENCODER.md`.

▶ So the experiment proposed below — install the outside library in a container,
run its DXF-to-DWG tool over Draft's R2000 DXF export, have the owner open the
result — **must not be run.** Its scaffolding is banned and the question it was going to answer has been
answered a better way.

⚠ Kept because it records *why* the native writer was built rather than the
Bridge extended.

---

**The 2026-09-18 framing, as it stood:**


**The outside DWG library was only ever meant as a temporary measurement tool
until Draft has its own solution; it should not be permanent, and should be removed
as soon as Draft's works.** (Decided 2026-09-18.)

⛔ **This corrects an error in the first version of this document**, which treated
"extend the Bridge" as the dominant route on the grounds that the Bridge wrapped
that library, "which writes DWG". That reads as a solved capability and it is not.

▶ The honest split:

| | the outside library as | verdict |
|---|---|---|
| **read oracle** | verify Draft's own reader against real files | ✅ **good, and it is the thing §2b is missing** |
| **write oracle** | certify Draft's own writer | ⛔ **poor** — R2000-only and self-described experimental |
| **shipping path** | the permanent answer to DWG | ⛔ **no** — explicitly temporary |

⚠ So the scaffolding has a job and an expiry. **The cheapest decisive experiment
costs one to two days and no Draft code**: install the library in a container, run
its DXF-to-DWG tool over Draft's own R2000 DXF export, and have **the owner open the result in
the real reference application**. If it opens clean, the Bridge route is real for
as long as it is needed. If it does not, nobody reachable has a working DWG writer
and the answer is not to ship DWG export at all.

⚠⚠ **A prior question that should be answered before anyone spends:** every consumer
that opens DWG also opens DXF, and Draft already writes DXF R2000. The value of
DWG-write is procurement and perception, not capability.

---

## 3. SKP / 3DM / RVT / RFA ↔ `.amdr`

### 3a. 3DM — ✅ the READER already shipped, and this document said otherwise

⛔⛔ **The row above read "no adapter" until 2026-09-18 and it was wrong.**
`src/io/threeDmImport.ts` has shipped since 2026-09-06, is imported by
`importFormats.ts`, and its assumptions were settled against six real McNeel
models. 45 tests, green.

⚠⚠ **The evidence I cited answers a different question.** `NO_CONVERTER` and
`IDENTIFIED_ONLY` live in `convertToDxf` — a **DXF-PRODUCING router**. A format
being listed there means "this router cannot turn it into DXF", *not* "Draft cannot
read it". Draft has direct-to-scene importers for STEP, SVG, PDF and 3DM that never
touch that router, so the table is silent about all four.

⛔ **Two independent sessions were misled by that same row on the same day**, which
is what makes it worth writing down rather than quietly fixing: a table that
answers a neighbouring question reads exactly like one that answers yours. It is the
third time in one day that a capability was declared absent from evidence about
something else — and this document exists because of the first two.

▶ `rhino3dm` 8.32.2 is already a dependency and openNURBS is the reference
implementation, so **this was never a reverse-engineering problem**.

⚠ The first version of this document said a NURBS-heavy model "maps poorly to a
2D-first CAD app". **That was corrected: Draft is 2D AND 3D and supports NURBS,
which is why the kernel exists.** The content maps to something real.

⛔ **And until 2026-09-23 the reader refused every Brep** — which is most of a
real model: `v6_rhino_logo.3dm` is six Breps and nothing else, and arrived as an
empty drawing. `src/io/threeDmBrep.ts` now places them. The route was MEASURED:

```
the binding meshes a Brep        no — Mesh has no createFromBrep in 8.32.2
the file stores a mesh per face  22 of 22 logo faces; 0 of 7 in v7_my_brep and
                                 v7_my_trimmed_surface
the kernel meshes the surface    yes, but the binding exposes no 2D trim curves,
                                 so each trim is RECOVERED by inverting its 3D
                                 edge onto the surface — well posed on an open
                                 surface and across a seam, not at a pole
```

So a Brep whose every face stores a mesh is drawn with those (the logo: closed
under an exact weld, and within 0.026 mm of its exact surfaces, measured), and
any other is meshed by the kernel from its exact surface, closed by sharing each
edge's samples between its two faces. Every face keeps its exact NURBS surface
either way. Refused, by name and reason: a face trimmed at a POLE when the file
stores no mesh. Corpus after: logo 6 solids, `v7_my_brep` 1 solid,
`v7_my_trimmed_surface` 1 surface, `v7_my_surfaces` 1 surface — 0 refused.

⛔ **Units, settled 2026-09-23 (A7).** The import used to land at the FILE's own
numbers — a millimetre model in the default inch drawing arrived 25.4× too big —
and every `.3dm` Draft wrote declared millimetres whatever the drawing was in (a
new archive's default, never changed), so an inch drawing's 10-inch line opened
in the 3DM authoring application as 10 mm. Now the import converts EVERYTHING it
places into the drawing's unit — curves, points, and each body's mesh, rings and
exact surfaces together, tolerance and measured deviation included — and says so
every time ("This model was drawn in millimeters. Draft has converted it to
inches."); the export declares the drawing's unit (`None` for a unitless drawing)
and writes the numbers unconverted, STEP's rule. Not converted, and said: a file
with no unit, a file in custom units (the binding exposes no custom scale), and a
unitless drawing. Corpus: five models are `Millimeters`, `v7_my_curves.3dm` is
`Inches`. `src/io/threeDmUnits.test.ts`.

⛔ **Meshes, settled 2026-09-23 (D5 of the 0.6.4 drive test).** Every `Mesh`
was refused — and `3DMOUT` writes every solid as a `Mesh`, so **Draft could not
read back its own export**: a drawing of solids came home empty with "Not
imported: Mesh". A `Mesh` now becomes what an STL or OBJ body becomes
(`meshEntitiesFor`): an `imported` solid, `closed` DERIVED by the same exact
weld (`openEdgesOf`), on its layer, with its own material, in the drawing's
units. A quad is split a-b-c / a-c-d, the Brep reader's rule for a stored face
mesh. Vertices are read with `point3dAt` — `get()` answers in float32 even on a
double-precision mesh (measured). A face naming a missing vertex is skipped and
counted (`MeshFace`); stored normals, vertex colours and texture coordinates are
not kept, and are said. Round trip (`src/io/threeDmMesh.test.ts`): a cylinder
at x ≈ 12 346 mm returns with the same triangle count and its bounding box
within 1e-9 mm — once the export stopped writing float32 vertices, which moved
it 0.00049 mm (0.0124 mm through an inch file). Checked by hand against a mesh
file that version 8.2 of the 3DM authoring application itself ships
(`rdk_material_scene.3dm`, 7 meshes, metres, quads, normals): all 7 arrive, each
with triangles + 2 × quads, bounding boxes exact, and the derived `closed` agrees
with openNURBS's `IsClosed` on all 7. Not in the corpus, so not a committed test.

⚠ **Not yet:** a pole face without a stored mesh; and 3DM export writes a
surface not at all.

### 3b. SKP — ✅ reachable, licence-clean, and mostly already reverse-engineered
**`iamahsanmehmood/openskp` is MIT**, verified at source level rather than from its
README: real MFC `CArchive` decoding — the `0x7FFF` big-tag escape, `0xFFFF`
new-class, the `0x80000000` flag, a backreference slot map, 24 class readers, no
stubs. Dependencies are earcut (ISC), fflate (MIT), flatbuffers (Apache-2.0) — **no
GPL**, so it links directly and needs no bridge.

⛔⛔ **NAME TRAP, and it is already ruled on.** There are TWO projects called
`openskp`. **`hew3d/openskp` is GPL-3.0**, and on 2026-09-06 Draft was ruled to take
nothing from it, not even its corpus. **Always name by owner.**

⚠ The fit is exact rather than approximate: `Face.loops: CoEdge[][]` preserves outer
and inner boundaries as TOPOLOGY, which is what `SurfaceFace.rings` needs and cannot
recover from a mesh.

⚠ **Export: do not.** openskp writes legacy-format `.skp` only, and the claim that
the SKP authoring application opens those files traces solely to its author's
own marketing. No oracle.

### 3c. RVT / RFA — ⛔ not reachable, and this is settled
Two independent 2026 projects attack the `Partitions/*` wire format and **both name
it unsolved in their own READMEs**; one ran 12 probes against five hypotheses and
refuted all of them. What geometry is extracted is **mostly axis-aligned bounding
boxes, from one file, saved by one release of the RVT authoring application**.
Its owner publishes no spec. **No open `.rvt` writer exists.** A commercial SDK is
the only thing that reads real RVT geometry off disk, and it is the cheque that was
just declined.

▶ **Draft's current behaviour is already the right answer**: read the container,
name the version and contents, refuse the geometry honestly. Do not reopen this.

### 3d. ⛔⛔ The binding constraint on ALL of this is REAL FILES
**Neither `skp.ts` nor `rvt.ts` has ever read a real file.** Both test only against
synthetic containers Draft builds itself with `buildCfb` — so "the containers are
open" is verified against Draft's own imagination of them. **You cannot reverse
engineer a format from files you do not have**, and the corpus question is the owner's
to answer before anything here is built.

---

## 4. Defects found while surveying, and where they stand

| defect | status |
|---|---|
| **Every DXF layer arrived plottable** — group 290 never read, so `DEFPOINTS`/`-NPLT` printed on sheets | ✅ **fixed** `dc361bfe`. The oracle test was pinning it |
| **A polyface mesh imported as a line through its vertex cloud**; a 3D polyline lost its z — both with empty loss reports | ✅ **fixed** `5b8ad946` (refused by name); ✅ **built** 2026-09-24 — polyface and polygon meshes are read as meshes (`dxfMesh.ts`) |
| `skp.ts` reported a version it could not justify — an **unbounded** scan for a UTF-16 NUL anchored on the first incidental zero pair anywhere ahead | ⚠ **narrowed, not closed.** The scan is bounded and an unrecognised layout now reports no version; measured before the fix, it produced `4022250974.1144201745` from 436 bytes out, silently. ⛔ A small length prefix still carries `00 00` inside the window, so a wrong number is still possible — pinned as **known-wrong** in `skp.test.ts`, and only a real `.skp` can settle it. The old fixture zero-filled its buffer, so the scan loop had **never executed under test** |
| The AC1024 LAYER gap, asserted in five places | ✅ already closed; the comments outlived the fix |
| **A DXF hatch boundary's elliptical edge contributed nothing** — a boundary of an ellipse and a line was refused as an unsupported HATCH, and one with enough other edges imported with a straight chord where the curve was, filling the wrong area with nothing reported *(added 2026-10-18)* | ✅ **fixed** 2026-10-18 (`5ea37bdc`). Elliptical edges, full or partial, either direction, are read and flattened within 0.05 drawing units, as circular arc edges are (`src/io/hatchEdges.ts`, shared by both readers). Their start and end values are read as ANGLES and converted to ellipse parameters. Checked against ezdxf 1.4.4 on hand-built hatches (`dxfHatchOracle.test.ts`) |
| **The DWG reader ignored a hatch arc edge's clockwise flag** — read and never used, so every clockwise arc edge took its complemented angles at face value; on a real drawing 12 of its 19 hatches, every one with a clockwise arc edge, had the wrong area (a wall hatch of 266.70 read as 170.82). The DXF reader had learned the rule; this route had not *(added 2026-10-18)* | ✅ **fixed** 2026-10-18 (`5ea37bdc`): both readers call `hatchEdges.ts`, and each hatch is compared with the same record read from the drawing's DXF twin (`dwgImport.test.ts`, which needs the private fixtures root) |
| **A hatch boundary's spline edge** — refused on DXF, and on DWG flattened through its control points rather than along the curve, so the boundary enclosed a different area (27% too much on a circle quadrant stated as a NURBS) and the import report did not say so *(added 2026-10-18)* | ✅ **fixed** 2026-10-18 (`fix/066-hatch-spline-edge`). Both readers evaluate the curve through `src/io/hatchEdges.ts`, with the same B-spline evaluator as the SPLINE entity, within 0.05 drawing units: polynomial and rational (weighted) edges, periodic ones, and edges stated only by fit points, read the way ezdxf reads them (chord-length cubic, natural ends unless both end tangents are given). A spline edge that describes no curve (knots that disagree with the control points, a weight that is not positive, a rational edge without weights) refuses the hatch as a damaged record. An edge of a kind no format defines is still *"Not imported: HATCH"*. Checked against ezdxf 1.4.4 and an exact area on five hand-built hatches, each also shown to be far from every wrong reading (`dxfHatchOracle.test.ts`). ⚠ No real drawing to hand has one: all the hatch boundary edges in the private fixtures root, DXF and DWG, are lines, arcs or polyline paths |

⚠⚠ **None of these was found by looking at DXF** — the format Draft's drawings
actually come from. They fell out of an SKP and RVT survey. That is worth
more than any single fix: the attention had never been pointed there.
