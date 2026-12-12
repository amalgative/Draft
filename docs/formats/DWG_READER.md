# The DWG reader

**What it is:** a native reader for the DWG format, and an importer that
turns part of one into Draft entities. The drawings it is measured against were
written by the format owner's own application, called *the reference
application* below.

**What it is not:** complete. Every gap below is named, and most carry the
measurement that would close them.

---

## 1. The three rules that make the numbers mean anything

Everything in this reader was verified against `basement.dwg` and its DXF twin
`basement_v1.dxf` — the same drawing, exported. Three rules govern how, and they
are the reason any figure here is evidence rather than a claim.

### 1.1 Compare against the FILE, never against Draft's own importer

The expectation always comes from a plain text scan of the DXF, never from
`importDxf`. **Draft's DXF reader is an implementation with its own defects**,
and if the two disagree the DXF path is not automatically right.

This paid three times, and once it produced a number rather than a reassurance:
the spline control-point totals came out 61,024 against 61,152, short by exactly
128 — and all 128 belonged to the sixteen fit-point splines whose control net
the reference application *derives at export*. Compared against `importDxf`,
that would have been Draft's reader against Draft's reader, and the disagreement
would have been argued instead of attributed.

#### ⚠⚠ THE QUESTION TO ASK, because the principle above gets agreed with and not applied

> **Does anything in this check read the drawing independently of my code?**

⚠ Ask it out loud of every oracle, because **the failure does not look the same
twice.** In one evening it appeared as:

- **Three checks on one file** — class numbers consecutive, item ids in range,
  names printable. All three are the reader agreeing with itself. The fourth,
  which compared resolved class numbers against object-map counts and a DXF
  record count, is the only one that was evidence. *I said so at the time.*
- **One check on two files** — `_ARCHTICK`, the same office-library block in two
  drawings, reading `32.502, 1` in both. **The twin says `0, 0`.** Both files
  were read by the same wrong reader, so of course they agreed. *I did not
  recognise it, an hour after saying the first one out loud.*

⚠⚠ **A consistency check and an oracle feel identical from the inside.** The
question separates them and the principle does not.

#### ⚠⚠ AND A SECOND CLAUSE, because both of those pass a naive reading of the first

> **Is it a BETTER reading than mine, or merely a different one?**

**Independent is not the same as correct.** A second implementation is an oracle
only if it is a better one, and a hand copy of a shipped helper is by
construction not. Another session hit this the same evening from the opposite
side: they reimplemented an exported text helper by hand to check a counter, got
a cruder version, and reported the difference as a defect in Draft. **1 against
3. Re-run against the shipped helper: 1 and 1.**

| | independent? | an oracle? |
|---|---|---|
| two FILES agreeing, read by the same reader | looks it | **no** |
| one file read TWO WAYS, the second a cruder copy | looks it | **no** |
| the DXF twin, written by the reference application | yes | **yes** |

⚠⚠ **ASK WHICH DIMENSION NEEDS TO BE INDEPENDENT, AND HOLD THE OTHERS FIXED BY
IMPORTING THEM.** They needed a different TRAVERSAL over the same TEXT RULE;
they varied both, and the cruder rule swamped the comparison they wanted.

⚠ **Practical form: before reimplementing anything, grep for an export. If it
already ships, import it and vary something else.**

### 1.2 Match per entity, by handle — never as a set

Two files can agree on 2,290 endpoints as an unordered collection and attach
every one to the wrong entity, the wrong layer, or the wrong block. Every
geometry comparison here is keyed on the object's own handle.

The same argument applies one level down: a polyline's vertices and a spline's
control points are compared **in order**, because each is a chain whose later
members are stored as deltas from earlier ones.

### 1.3 The completeness oracle — where the read must END

An object's data stream runs to exactly one bit before its handle stream, and
that last bit is §20.1's string-stream-present flag. **A reader that has consumed
every field of an entity finishes exactly there.** `dwgDataStreamEnd` exposes the
position and every geometry reader returns where it stopped.

This is what a value comparison cannot do. Every VERTEX in this drawing has
bulge 0, so comparing bulges against the twin shows only that both sides read
zero; landing on the last bit shows the bulge was read from the *right place*.

It has found real defects in three of the last four types it met:

| Type | Value comparison said | The oracle said |
|---|---|---|
| DIMENSION | all 84 fields agree | **18 bits unread** |
| LEADER | both agree | **20 bits over-read** |
| VIEWPORT | all agree | **18 bits unread** |

The DIMENSION and VIEWPORT tails are the *same* 18 bits, `100000001000000000`,
byte for byte. Two unrelated prescriptions carrying an identical undocumented
tail makes it a property of the format rather than of either record. It is
pinned in both test files so a change in one sends the reader to the other.

> **When an oracle agrees, ask which fields it CANNOT disagree about.** The
> DIMENSION tail was found beside a computed list of the DXF fields held constant
> across all 84 records — groups 72, 41, 51, 52, 53 and 54 absent from every one,
> and 71 equal to 5 in every one. Found afterwards, 18 unexplained bits are a
> crisis; found beside that list, they are a bounded question with six candidates.

### ⚠⚠ The tail DECOMPOSED, 2026-09-09 — and the attribution is BLOCKED, not open

**Only two of the 18 bits are set, at index 0 and index 8.** As MSB-first bytes
that is `0x80 0x80` plus two zero bits; in DWG's own primitives it reads as
**`B=1, RC=1, RC=0, B=0`** — a flag, two bytes, a flag. It had been carried as an
opaque bit count since the day it was found, and the shape costs one decode.

⛔⛔ **This does NOT name the fields, and no amount of work on this corpus will.**
The pin says it: *identical in all 84 records*. **A constant cannot be matched to
a varying field**, so every candidate proposed for these bits — any of the six
above — will be confirmed by this drawing. It is the same trap that made twelve
different bits of a LAYER's `Values` score 100% for `on` and `plotting`.

⚠⚠ **TWO OPEN ITEMS ARE NOW BLOCKED ON THE SAME MISSING FILE, not on two
mysteries.** Both need a drawing whose records *differ* in the field being
attributed, with its DXF twin:

| Blocked | Needs a drawing with |
|---|---|
| ~~LAYER `plotting`~~ | ⛔ **SOLVED the same day — it is bit 5.** See below. |
| LAYER `on` | a switched-off layer. Genuinely absent: 0 of 96 and 0 of 553. |
| DIMENSION / VIEWPORT's 18-bit tail | dimensions differing in text height, arrow size or text gap |

⛔⛔ **AND THE `plotting` ROW WAS WRONG WITHIN THE HOUR, WHICH IS THE LESSON.**
I wrote the table above and the answer came back that every .dwg file provided
was written by the reference application itself. They are, and they always had
the case in them — **`basement_v1.dxf` has three non-plotting layers and
`6200-004 GUEST ROOM.dxf` has fourteen**: `DEFPOINTS`, `-NPLT`, `-XLINES` and
their xref-qualified forms.

**What was missing was a FIELD IN THE EXTRACT, not a file.**
`tools/dwgObjectFixture.mjs` captured DXF groups 70 and 62 and not **290**,
which a DXF writes only when a layer does NOT plot — so absent read as true and
every layer looked plottable. Every instrument downstream then agreed, honestly,
that the corpus could not distinguish.

> ⚠⚠ **Before concluding a corpus cannot answer a question, check that the
> extract asked it.** *"A fixture that cannot distinguish will confirm whichever
> bit you propose"* is sound, and it was being applied to a fixture that could
> distinguish and was never asked. The rule is right; the premise under it is
> the thing to test.

⚠ For `on` the original statement holds word for word — ZERO off layers in
either twin — so that row is a real absence and stays.

---

## 2. What the reader reads

The container, in order: system header → §4.4 page map → §4.5 section map →
§4.7 decompression → assembled sections → §23 object map → §20 objects.

**All twenty record types** in `basement_v1.dxf` are read.

Three streams live inside every object and all three are read:

- the **data stream**, forwards from the start;
- the **string stream**, located backwards from the handle stream (§20.1) —
  every unicode string in an R2007+ object lives at the far end of the object,
  not where its field appears;
- the **handle stream**, whose contents are almost entirely conditional on flags
  that only the data stream carries.

---

## 3. What the importer produces

### ⚠⚠ How a drafter reaches it, which until 2026-09-06 was NOT AT ALL

`IMPORT_FORMATS`'s DWG row reads every DWG with this reader. ⚠ Until 2026-10-19
it tried `convertToDxf` first — an external converter or Bridge process producing
DXF text — and fell back to this reader when **no converter was installed**, which
was the case where the import used to fail outright. The converter route was
removed by ruling: Draft never runs an outside program to open a file. `mergeDwg` then merges the result: layers, then blocks, then
entities, all through history.

⚠ **SECOND, not first, deliberately.** An installed converter is more complete
than this reader, so preferring the native path would quietly hand a drafter
fewer entities than they get today. Running it only where the alternative is
nothing can take nothing away from anybody. See §9.6.

### What that gets, against the same drawing's DXF twin

| | model | in blocks | sheets | total |
|---|---|---|---|---|
| `basement.dwg` | 365 | 5,872 | 8 | 6,245 |
| `basement_v1.dxf` | 367 | 5,872 | 8 | 6,247 |
| `Amalagtive_template.dwt` | 28 | 3,717 | 8 | 3,753 |
| `Amalagtive_template.dxf` | 30 | 3,717 | 8 | 3,755 |
| `6200-004 GUEST ROOM.dwg` (AC1024) | 477 | 13,724 | 1 | 14,202 |
| `6200-004 GUEST ROOM.dxf` | 602 | 13,726 | 1 | 14,329 |

⚠⚠ **On both AC1032 drawings the blocks and the sheets now match EXACTLY** —
5,872 and 3,717, 8 and 8 — **and the whole remaining difference is TWO
entities.**

### ⚠ The two, settled rather than assumed

They were published as an unexplained difference and then chased, because *a
discrepancy of two is exactly the size that invites a story*:

```
model by type   DWG  ... dimension=67 ...     DXF  ... dimension=69 ...
dimension kinds DWG  leader=2 linear=65       DXF  leader=4 linear=65
```

**Every other type is equal. `linear` is 65 against 65.** The two are **the two
MULTILEADERs** — 2 plain §20.4.47 LEADERs are read, and the drawing's other two
leaders are class-514 records the reader does not decode. Identical in the
template: `leader=2` against `leader=4`.

⚠ So the residual on the AC1032 drawings is **entirely the parked MULTILEADER
work**, not a new unknown — and closing that closes the last entity-count gap in
both of them.

### ⚠ The remaining gap, DECOMPOSED — because 125 and 83 hid three things

**Neither aggregate was spread evenly. Every one is a named type:**

| gap | cause | status |
|---|---|---|
| model −125 (AC1024), −2 (AC1032) | **MULTILEADER**, 116 of them in the R2010 file | ⚠ class list now READS it as 514; the record format is next |
| blocks −83 (AC1024) | **§20.4.4's attribute type byte read on R2010** | **FIXED** — see below |
| blocks −2 (AC1024) | 2 HATCHes | open, unmeasured |

⚠⚠ **The model shortfall is 100% leaders in BOTH files.** Linear dimensions are
34 against 34 and 65 against 65 — exact. `readDwgLeader` handles §20.4.47's
LEADER, of which these drawings have two; the other 116 are MULTILEADERs, which
Draft's DXF importer already maps onto the same `leader` dimension. **So the
mapping exists and the READ is what is missing**, and the read needs the class
list.

### ⚠⚠ The 83 was 272 attribute values, and no count showed it

§20.4.4 gates ATTRIB's `Attribute type` byte on **R2018+**; the reader took it
unconditionally, so on `AC1024` it consumed the first byte of the next field and
returned null for **every ATTRIB and ATTDEF in the drawing**.

⚠ **81 ATTDEFs showed up as `unreadable`, which nothing echoed. The other 272
were attribute VALUES on 52 block references** — every title block field, every
drawing number, every room tag — and **a block reference with no attributes is
still a block reference**, so the entity totals matched, the import reported
success, and the drawing arrived unlabelled. It is now 272 of 272 against the
twin.

⚠⚠ **Third instance of one mistake.** The defective line carried a comment
justifying itself — *"only ever handed R2010+ files"* — which was TRUE, and about
a different question.

|  | AC1024 (R2010) | AC1027 (R2013) | AC1032 (R2018) |
|---|---|---|---|
| `dwgIsR2010Plus` | yes | yes | yes |
| `dwgIsR2013Plus` | **no** | yes | yes |
| `dwgIsR2018Plus` | **no** | **no** | yes |

⚠ **Every drawing to hand is AC1032 or AC1024**, so in practice these read as
"all three true" or "only the first true" — **a predicate picked at random is
right on two thirds of the corpus.** That is what makes the mistake survivable
long enough to ship, and why the three now sit beside each other in `dwg.ts`
with this table.

⚠⚠ **Neither version defect failed loudly. Both produced a complete, plausible
drawing**, and the second survived the repair of the first. **When a field is
version-gated, read WHICH version off the specification line — never off what
the reader happens to be handed.**

⚠ **The sheet column is the honest one.** Every missing sheet entity is missing
for the same reason: §9's layouts need LAYOUT objects, which are class-list
types the reader does not resolve. The geometry IS read — it lands in the
`*Paper_Space` block definitions and is drawn nowhere.

⚠ **One reader is deliberately PARTIAL and was not declared until now.**
`readDwgMText` stops after the extents fields, which is everything before the
text; §20.4.46 continues with linespacing, background flags and the R2018
annotative block. **It is the only entity reader that does not consume its
record**, so it is the only one the completeness oracle cannot check — 0 of 356,
0 of 268 and 0 of 274 across the three drawings, by design rather than by
defect.

From `basement.dwg` — 6,497 records — **6,235 Draft entities**:

```
line 2290   spline 1769   polyline 655   text 461   arc 438   point 252
blockref 224   dimension 84   circle 24   xline 9   ellipse 8
```

Every count matches the DXF's own record census, and the geometry matches per
entity: 15,615 polyline vertices, 61,024 spline control points, 104 model-space
lines and 2,186 inside blocks, and every one of the 30 named block definitions
the DXF lists, matched by line count. **The DWG has 32** — see §5.

### Not imported, named rather than counted

| | Records | Why |
|---|---|---|
| DICTIONARY | 1,985 | Drawing structure. Draft has no entity for one, and nothing yet needs to resolve a named object. |
| BLOCK / BLOCK HEADER / ENDBLK | 381 | Consumed as block definitions — correctly not entities. |
| LAYER | 108 | Consumed as layers. |
| SEQEND | 45 | Not an entity: it closes one. |
| VIEWPORT | 4 | Read completely. Belongs to a LAYOUT; this importer carries model space and definitions only. |
| INSERT (paper space) | 6 | Same reason. |
| ~~LEADER~~ | ~~2~~ | ⚠ **WRONG — and it imports now.** `DimType` has included `"leader"` all along, the ninth of eleven members, with the renderer, grips, plotting, the DXF export and `dxfImport.ts` all handling it. I read the declaration through a **40-line window** on a 65-line type and reported the first eight members as the list. See §9.4. |

---

## 4. Branches that have never met a file

⚠⚠ **This list was written from one drawing. Running the second changed two of
its seven entries** — one was wrong and cost every coordinate in that file, and
one now fires. **One witness per version is a sample, not verification**, and
after the fix `AC1024` has exactly one witness, which is the position `AC1032`
was in when the DS bit was being read under the wrong name.

⚠⚠ **AND ONE WITNESS FOUND A SECOND VERSION DEFECT IN THE SAME FILE**: §20.4.4's
attribute type byte, R2018+, read on R2010, nulling 353 ATTRIBs and ATTDEFs. **It
survived the first repair, the completeness oracle and every entity count**, and
was found only when the file's DXF twin arrived and the shortfall was decomposed
BY TYPE. See §3. **Two version defects in one file is not bad luck — it is what
one witness per version means.**

### ⚠ The sweep: everything unmapped, against §20.3's FIXED table

**Run after LAYOUT turned out to be readable all along** (§9.8), because three
"blocked" claims in a row had been wrong and a fourth was cheaper to look for
than to discover. Across all three drawings, every unmapped type at a fixed code:

```
0x2a 6980 DICTIONARY      0x39   68 LTYPE            0x30..0x44  3 each  control objects
0x4f 1072 XRECORD         0x50   59 ACDBPLACEHOLDER  0x49    3 MLINESTYLE
0x33  744 LAYER           0x35   25 STYLE            0x41    3 VPORT
0x31  255 BLOCK HEADER    0x45   25 DIMSTYLE
0x04  255 BLOCK           0x07   12 INSERT      ⚠⚠ DRAWS
0x05  255 ENDBLK          0x22   10 VIEWPORT    ⚠⚠ DRAWS
0x43  197 APPID           0x52    8 LAYOUT      (reads; not yet wired)
0x06  103 SEQEND
```

⚠⚠ **Only two of them draw anything, and there is no fourth surprise.** The rest
are tables, dictionaries and control objects, correctly unmapped.

- **VIEWPORT, 10 records** — a fixed code, never blocked by anything, and now
  genuinely placeable because §9's sheets read.
- **INSERT, 12 records** — ⚠ block references whose owning definition did not
  resolve, so they are dropped. **Not investigated**, and a new finding rather
  than a known one.

Written from the specification, never executed against real bytes. Each is
asserted absent in the tests, so *untested* cannot quietly become *works*.

1. **Pre-R2010 object type encoding** — all three sample drawings are R2010+.
2. ~~**The R2013 `Has DS binary data` bit** — absent from this `AC1032` file.~~
   ⚠⚠ **WRONG, AND IT COST EVERY COORDINATE IN AN R2010 DRAWING.** The bit IS
   present in R2018; what is absent is `Nolinks`, and the reader consumed the DS
   bit under that name. The two mistakes cancel for R2013+ — the same total —
   so no `AC1032` file could expose it. **`6200-004 GUEST ROOM.dwg` is `AC1024`,
   needs one bit where the reader took two, and imported 6,283 entities with
   every count correct and every coordinate wrong.** Now version-gated by
   `dwgIsR2013Plus`, with `dwgVersions.test.ts` pinning both directions.
3. **3D POLYLINE and 3D VERTEX** — §20.4.17 shares a name with the 2D form and
   almost nothing else.
4. ~~**Multi-line ATTRIB**~~ — ⚠⚠ **AND THIS ENTRY WAS ITSELF WRONG.** The 81
   ATTDEFs in `6200-004 GUEST ROOM.dwg` were not multi-line. §20.4.4's attribute
   type byte is **R2018+** and was being read on an R2010 file, so the reader
   compared a garbage value against 1 and refused every ATTRIB and ATTDEF in the
   drawing. **The branch reported itself as "multi-line, not implemented" and
   the diagnosis came from the branch's own message.** Fixed; multi-line ATTRIB
   remains genuinely unseen.
5. **Five of the seven DIMENSION records** — ordinate, both angular forms,
   radius, diameter. ⚠ **IMPORTED since 0.6.7** (`readDwgDimensionRecord`,
   mapped by `dimensionFromDefinition`, the DXF reader's mapping) and **still
   without a real record from another application**: no file here holds one.
   What stands in for it is `dwgAngularDimensionImport.test.ts` — ezdxf's
   records rebuilt field by field from §20.4.23–§20.4.29 at AC1015–AC1032 — and
   its tripwire, which fails the day a drawing with an angular one arrives.
6. **XLINE** — §20.4.43 is one line, *"Same as RAY except for type code"*, and
   this drawing has nine rays and no xline.
7. **Rational splines and dimension text overrides** — neither occurs here.

---

## 5. Declared unknowns, with the measurement that would retire them

### ⚠⚠ MULTILEADER — there is NO FOURTH DRAWING, and none is needed. Measured 2026-09-07

## ⛔ PARKED 2026-09-07 — READ THIS BEFORE RE-DERIVING ANYTHING BELOW

**The record READS from §20.4.48's first field onward — 34 of 34 against the DXF
twin, closing exactly on the string-stream boundary.** What is unsolved is the
**prefix**: 5,658 bits (varying, 10 distinct lengths across 115 records) between
the common entity data and that first field, which a reader must skip to *find*
where the record starts.

⚠⚠ **THREE FRAMES ARE ELIMINATED BY MEASUREMENT. Do not re-derive them:**

| eliminated | by |
|---|---|
| a fixed-size prefix — "skip N" | the GCD of the length differences is **2 bits** |
| a run of fixed-size records with a count at its head | `N` is **fractional for 10 of 11** lengths |
| §29's `[flag][RL][payload padded to 4]` | **no self-consistent offset exists** in the first 400 bits, on any of four records, in either version |

⚠ **What is established and should be built on:** the graphics flag is set on
every MULTILEADER **and on no other drawable entity** (2/6,313 · 115/14,590 ·
2/3,873); the region's length tracks what the leader DRAWS (`r = 0.850` against
leader lines) and not what it says (`r = 0.101` against label length); and the
`entmode`/`reactors`/`xdicMissing` flags are currently parsed out of that region's
bytes, which is why 28 of 115 layers fail to resolve — **one bug sampled, not a
record variant.**

⚠⚠ **It is stuck for want of a SPECIMEN, not for want of effort.** All four
records come from one lineage in two files; the 115 vary only in ways that turned
out to be this bug. **A real export from the reference application containing a
multileader would give the reader a witness it does not have** — the same ask
the image entity has been blocked on since it was built, since the corpus
contains no raster image at all.


⚠⚠ **CORRECTION TO THIS ENTRY, SAME DAY: the two AC1032 files are ONE LINEAGE,
not two specimens.** Both carry MULTILEADERs at the *same handles* — `0x1459`
and `0x163c` — at the *same sizes*, 1034 and 1036 bytes. The basement was made
from the template. **Cross-file agreement between them is the `_ARCHTICK` trap
exactly**, and reading it as corroboration would have been the same mistake in a
new place.

**But the diff is worth more than a second drawing would be, because there are
THREE populations and they separate cleanly:**

| comparison | differing bytes | what it isolates |
|---|---|---|
| same record, two drawings | **6 of 1042** — at 305, 306, 309, 310, 1038, 1039 | drawing-scoped REFERENCES, plus the CRC |
| two records, one drawing | **214 of 1042** | the record's own DATA |
| everything else | **~822 bytes identical** | STRUCTURE and defaults |

⚠⚠ **The six are the finding.** `1038`/`1039` are the last two bytes of the span —
the CRC, which must move if anything else did. That leaves **`305`–`306` and
`309`–`310`: two two-byte values, four bytes apart**, the only things in a
1042-byte record that vary with the DRAWING rather than with the leader. Two
handles, almost certainly — the style and the owner — and their positions are now
known without decoding a field.

⚠ Blocked in 64-byte cells, the two records within one drawing differ like this:

```
-++-..#+++.+++-#+          . same   - few   + some   # many
```

**Cells 6 and 15 are the dense ones**, and the run of `.` at 4–5 is 128 bytes
identical between two visibly different leaders — structure, not content.

### ⛔ AND THE TWIN CANNOT DECODE THOSE SIX BYTES — checked before relying on it

I announced the next step as *"decode `305`–`310` as handles against the DXF
twin, a prediction the twin can refute."* **It cannot.** Both twins state
identical values for both records:

```
handle 1459   owner 1F   style 26A    layer A-ANNO-NOTE-DARK
handle 163C   owner 1F   style 1689   layer A-ANNO-NOTE-DARK
```

⚠ And the layer's own handle is `13E0` **in both files**, so the obvious
hypothesis — *"DXF renders the layer as a NAME, so a differing layer handle would
be invisible there"* — is refuted rather than merely unsupported.

⚠⚠ **So six bytes differ between two DWG files whose DXF twins agree in every
field DXF has.** The localisation is exact and reproducible; the identity is
unknown, and **the twin is not the instrument that will settle it.** Saying which
oracle can refute a claim is part of making the claim.

### ⚠⚠ THE REFUTABLE PREDICTION IS IN THE 214, NOT THE 6

The two records in one drawing carry **different styles — `26A` against `1689`** —
and the twin states both. So somewhere in those 214 differing bytes is a handle
reference that must resolve to those two values. **That is a prediction the twin
CAN refute**, and it is the one to take.

⚠ The 6-byte diff keeps its value as a *negative* result: whatever those bytes
are, they are **not** anything DXF carries — which rules out the style, the
owner, the layer and every other named reference in one measurement.

### ⚠⚠ THE HANDLE STREAM READS, AND THE TWIN CONFIRMS IT PER RECORD

The handle stream is **174 bits in both records**, ending 2 bytes before the
object's end — which independently confirms `1038`/`1039` as the CRC. Decoded as
§2.13 references:

```
0x1459    …  0x13E0   0x0  0x0   0x26A    0x1A4    0x15  0x0
0x163C    …  0x13E0   0x0  0x0   0x1689   0x1691   0x15  0x0
```

| | |
|---|---|
| `0x13E0` | the LAYER — and `A-ANNO-NOTE-DARK` is handle `13E0` in the twin ✅ |
| `0x26A` / `0x1689` | the MLEADERSTYLE — **and the twin states exactly those two, one per record** ✅ |
| `0x1A4` / `0x1691` | both are `MLEADERSTYLE` records named *Standard* in the twin |

⚠⚠ **This is the refutable prediction, made and survived.** The two records carry
DIFFERENT styles, the twin says which is which, and the handle stream produces
`26A` for `0x1459` and `1689` for `0x163C` — **the right values in the right
order, from a file that states them nowhere.** Cross-checking a DWG field against
a DXF twin is the one oracle §1.1 accepts, and it holds here.

⛔ **What does NOT yet read: the FIRST reference, and the owner.** The twin gives
owner `330 = 1F` and no `0x1F` appears. The raw stream begins

```
0x1459   94 03 32 14 5e | 52 13 e0 | 50 | 50 | 52 02 6a | …
0x163C   b4 03 32 16 3d | 52 13 e0 | 50 | 50 | 52 16 89 | …
```

⚠ `0x94` and `0xb4` are codes `9` and `b`, **neither of which is a valid handle
code** — the valid set is 2, 3, 4, 5, 6, 8, A, C. The bytes after them are
`03 32` in both records (constant) and then a value that tracks the object's own
handle: `0x145E` is `own + 5`, `0x163D` is `own + 1`.

⚠⚠ **Searched −8 … +24 bits around the computed start for an alignment that
parses as all-valid references: NONE exists.** So this is *not* an off-by-a-few-
bits error, which was the obvious explanation and is now excluded rather than
merely doubted.

### ⚠⚠ RESOLVED — and the answer is READ WHERE VERIFIABLE, REFUSE WHERE NOT

**The machinery already existed and I hand-rolled a worse one.**
`readDwgEntityHandles` has always taken §20.4.2's whole conditional prologue —
entmode, reactors, xdictionary, colour book, layer, linetype, material, plotstyle
and the visual styles — every condition read from the DATA stream by
`readDwgCommonEntity`. The probe that produced the "unparseable leading run"
never called either. **The run was not mysterious; it was unread.**

Pointed at the MULTILEADERs, with the layer checked against the drawing's actual
`LAYER` objects:

| | records | layer resolves to a real LAYER |
|---|---|---|
| `basement.dwg` (AC1032) | 2 | **2 / 2** ✅ |
| `6200-004 GUEST ROOM.dwg` (AC1024) | 115 | **87 / 115** ⛔ |

⚠ On `basement` the layer comes back `0x13E0` — **the twin's value** — and the
style follows immediately: `0x26A` and `0x1689`, one per record, as the twin
states. The prologue is fully accounted for there.

⛔ **On 28 of 115 records it is not.** They yield a "layer" that is not a `LAYER`
object at all — typically `own + 5` — so the object-specific handles after it are
being read from a position that cannot be justified.

⚠⚠ **A GENERAL BUG WAS SUSPECTED AND IS REFUTED.** `xdicMissing` differing
between the two files looked like a version-conditional defect that would corrupt
every entity's layer in AC1024. Measured instead of assumed: **ordinary entities
resolve their layer 3661/3661 and 6630/6630 — 100% in both files.** The prologue
is right everywhere except these 28 records, and jumping from one surprising flag
to "every entity is affected" would have been an alarm with no measurement under
it.

⚠ Not yet explained: `xdicMissing` is true on 67 of the 115 and the failures
number 28, so the flag alone does not predict them.

### ⚠⚠ AND THE TEXT ALREADY READS — `readDwgStringStream`, on both versions

**A multileader's label comes out of the string stream today**, with no new
decoding at all, and the twin's group `304` confirms every one sampled:

| record | twin's `304` | read from the DWG |
|---|---|---|
| `basement` `0x1459` | `AMALGATIVE SMART MULTILEADER` | ✅ identical |
| `basement` `0x163C` | `AMALGATIVE·​·SMART MULTILEADER` **(two spaces)** | ✅ identical, **both spaces** |
| `8800` `0x1459` | `CZ SMART MULTILEADER` | ✅ identical |
| `8800` `0x57254` | `ALIGN` | ✅ identical |

⚠⚠ **The double space is the detail that makes this a reading rather than a
coincidence.** A wrong offset or a wrong encoding does not produce the exact
string *including its typo*, on four records, across two DWG versions.

⚠ **115 of 115 records in the AC1024 file have a string stream**, and 2 of 2 in
the AC1032 one — so this is not a lucky subset. Only the FIRST string was
verified; the bytes after it in this probe were read with a naive loop and are
noise, not evidence.

**So the record now stands at:** prologue ✅ (layer and style, per record,
twin-confirmed) · text ✅ (twin-confirmed) · **geometry ⛔ still parked**, located
by §9.11 but not decoded.

### ⚠⚠ THE GEOMETRY ROUTE IS NO LONGER SPECULATIVE — and it has a VERIFIED ANCHOR

§20.4.48 says the content and the leaders live in a `MLeaderAnnotContext`
(§20.4.86) **embedded inline in the entity's own stream**, after an R2010+ `BS`
version. §20.4.86's text-content block runs:

```
B    290   Has text contents
 TV  304   Text label          ← ALREADY READ, and twin-confirmed
 3BD 11    Normal vector
 H   340   Text style handle
 3BD 12    Location            ← WHERE THE TEXT GOES
 3BD 13    Direction
 BD  42    Rotation
```

⚠⚠ **The text label is the field this reader has already decoded**, and the DXF
twin's group `304` matched it character for character *including a double space*.
So the position is not being sought — **it is four fields after a point in the
prescription that is independently confirmed.** That is the difference between a
seek and a reading, and §9.11's objection does not apply to it.

⚠ **What is still missing is the PATH to that anchor in the DATA stream**, not the
anchor: §20.4.71's common context data, then the leader-roots loop, neither
implemented. `TV` lives in the string stream while the surrounding fields advance
the data stream, so reading the label proves the sequence is right and does NOT
by itself give a data-stream offset.

⛔ **So the §13.2 answer is still NO today** — nothing is decoded, and a located
position is not a read one. But the route is now a prescription with a confirmed
foothold rather than a search, and the completeness oracle can validate it: a
reader that lands exactly on `dwgDataStreamEnd` has proven its provenance, which
is the instrument that settled `readDwgLeader`'s three unnamed `Unknown` fields.

⚠ **If the oracle does not close, the answer stays no.** Falling back on the seek
would be the exact defect §9.11 was written to prevent, and it would be committed
by someone who had read §9.11.

### ⚠⚠ THE GEOMETRY READS. FIFTEEN FIELDS, TWO RECORDS, ALL AGAINST THE TWIN

| field | `0x1459` | twin | `0x163C` | twin |
|---|---|---|---|---|
| connection point | `−886, 56.427992, 0` | ✅ | `−888, 154.251521, 0` | ✅ |
| direction | `1, 0, 0` | ✅ | `1, 0, 0` | ✅ |
| leader index / landing | `0` / `12` | ✅ | `0` / `6` | ✅ |
| leader line point | `−900, 46, 0` | ✅ | `−900, 144.63286, 0` | ✅ |
| leader type | `1` | ✅ | `1` | ✅ |
| attachment direction | `0` | ✅ | `0` | ✅ |
| overall scale | `48` | ✅ | `48` | ✅ |
| content base point | `−874, 56.427992, 0` | ✅ | `−882, 154.251521, 0` | ✅ |
| text height | `4.5` | ✅ | `3` | ✅ |
| normal | `0, 0, 1` | ✅ | `0, 0, 1` | ✅ |
| **text LOCATION** | **`−871, 58.737323, 0`** | ✅ | **`−880.5, 155.791075, 0`** | ✅ |

⚠⚠ **The values DIFFER between the two records and match the twin in both.** A
wrong field order does not produce fifteen right answers twice with different
numbers.

### ⚠ TWO THINGS THAT MADE IT WORK, BOTH OF THEM CORRECTIONS TO MY OWN METHOD

**1. My search criterion was selecting for the copy §9.11 warns about.** It
required the X and Y doubles to be ADJACENT — which is true only inside the
rendered-graphics blob. In the real §20.4.86 run each component is its own `BD`
with a 2-bit code, so Y sits 2 bits further on. Searching on X alone surfaced
bit 5811 immediately, and §9.11 had recorded 5818 for the analogous record.

⚠⚠ **And the copies are DISTINGUISHABLE, which §9.11 did not know.** Reading
forward from each candidate, the two graphics copies fail at `break count` and
`landing distance` while the real run continues correctly for fifteen fields.
**A seek that is validated by reading the prescription forward is not the defect
§9.11 describes** — that defect was a seek trusted *without* forward validation.

**2. The specification says it in its LAYOUT, not its prose.** The leader line's
`segment index` and `pair count` are INDENTED UNDER *"Begin repeat break
start/end point pairs"* — they are nested, not siblings. Reading them
unconditionally consumed two `BL`s that are not present when the count is zero,
and every field afterwards decoded as noise. **The text reads identically either
way; only the indentation carries the answer.**

⛔ **What is still missing: the structural PATH from the object start to that
field run.** Bit 5811 is reached by seeking, and it is 5811 in both records only
because they share a structure. **A reader cannot ship on a seek**, so the
remaining work is the run-up — and it is now much easier, because the destination
is known exactly and can be worked back from.

### ⚠⚠ THE RUN-UP IS NOW ONE UNKNOWN SPAN WIDE, WITH BOTH ENDS PINNED

Worked backwards from the verified connection point, each link checked by landing
on the next known one:

```
 131        readDwgCommonEntity ends here
 …          5,658 bits — UNEXPLAINED, and it VARIES
5789..5798  BS = 2      §20.4.48's version 270 ✅
5799..5808  BL = 1      leader roots ✅
5809, 5810  B, B        content-valid, unknown
5811        the connection point, and everything after it reads (§7b above)
```

⛔ **TWO CORRECTIONS TO THE FIRST VERSION OF THIS ENTRY, BOTH THE SAME MISTAKE.**
It put the version BS at 5787 with *"exactly two bits"* before the roots count,
and the gap at *"exactly 707 bytes — a whole number, and bit-packed fields would
not land so cleanly."* **Both were hand-counted off a printed bit dump.** Asked
of the reader instead: the BS is at **5789**, there are **ZERO** bits between it
and the `BL`, and the gap is **5,658 bits = 707.25 bytes — not whole at all.**

⚠⚠ **The whole-number observation was reported as a clue and was an artefact of
the wrong offset.** Same root cause as the hand-rolled common-entity probe two
paragraphs down: *doing by hand what a function in scope already does.*

⚠ What survives: the embedded context does not repeat §20.4.89's `BS 70` version.
It is stronger than first stated — not two bits, none.

### ⚠⚠ THE GAP IS CONTENT, NOT A FIXED PREFIX — measured across all 119 records

| | |
|---|---|
| `basement.dwg` (2) | 5,658 bits, identical |
| `Amalagtive_template.dwt` (2) | 5,658 bits, identical |
| `6200-004` (115) | **10 distinct values, 5,250 … 7,482** |

**So "skip N" is dead.** And what it does NOT track is as useful as what it does:

- ⛔ **not the data-stream size** — checked directly, false
- ⛔ **not the label's length** — a 16-character label appears under three
  different gaps
- ⚠⚠ **the single record with TWO leader roots has the LARGEST gap of all 115**

### ⚠⚠ AND IT IS A LADDER, NOT A SCALE — correlated against the twin

Joined to `6200-004 GUEST ROOM.dxf` **on the handle**, all 115 records:

| quantity from the twin | correlation with the gap |
|---|---|
| **leader LINES drawn** | **r = 0.850** |
| vertices | r = 0.850 |
| leader roots | r = 0.441 |
| ⛔ label length | **r = 0.101** |

**So it tracks what the leader DRAWS and not what it SAYS** — which was the
prediction, and the label correlate is now dead twice over.

⚠ But no single quantity predicts it. Within the 108 one-line records the gaps
form a **ladder**:

```
5250   5298   5346   5434   5466        …then two loners at 6848 and 7018
    +48    +48    +88    +32
```

⚠⚠ **A step of +48 bits is exactly 6 bytes**, and it recurs. Label lengths
**overlap across steps** — 16 characters appears at both 5250 and 5298 — so the
step is not the text. And two one-line records sit up in the high band, so the
line count does not decide it alone either.

**Consistent with a rendered-graphics region built from a small number of
fixed-size primitives**, which is what a 6-byte quantum suggests — and
inconsistent with any single field this corpus can name.

⚠ It clusters, too: 106 records in a 5,250–5,466 band and 9 in a 6,720–7,482 one.
**Content that scales with what the leader DRAWS**, which is consistent with
§9.11's rendered copy living in exactly this region — and the graphics-present
flag still reads 0, so whatever frames it is not §20.2's blob.

⛔ **What the gap is NOT: §20.2's graphics blob.** The graphic-present flag reads
**0** through the working reader, so nothing was skipped and nothing should have
been. 707 whole bytes with a flag saying there is no graphic.

⚠⚠ **And I established that badly, twice over.** I hand-rolled the common-entity
read to instrument the flag and got `objSize` negative and the self-handle's code
`1` where it must be `0` — **nonsense from my own copy of a function that works**.
`readDwgCommonEntity` reads 3,661 entities correctly in this drawing. **Fourth
time in one day that I have reimplemented something already present and then
reasoned about the artefact.** The conclusion above is taken from the working
reader's end position, not from that probe.

### ⚠⚠ THE COMPLETENESS CHECK: THE FIELD ORDER IS ESSENTIALLY RIGHT

§20.4.86's whole content block and §20.4.48's tail, read from bit 5789 and
measured against where the record actually ends:

| | `basement` AC1032 | `6200-004` AC1024 |
|---|---|---|
| against `dwgDataStreamEnd` | −548, −564 | −419, −419 |
| ⚠⚠ against the STRING-STREAM boundary | **−74, −74** | **−73, −73** |

⚠⚠ **`dwgDataStreamEnd` is the end of the DATA *and STRING* streams together** —
the strings sit inside that span, before the handles. So a data-stream reader
must close on where the STRING stream BEGINS, and comparing against the other
boundary is how a nearly-correct field order looks like a 419-bit shortfall.

⚠ **A CONSTANT residual is the finding.** A wrong field order drifts: it would
give four different numbers on four records of three different sizes. **−73 on
both AC1024 records and −74 on both AC1032 ones** is what a correct reading with
a small fixed omission looks like.

⚠⚠ **And the one-bit difference is version-shaped.** §20.4.48 ends with
`R2013+  B 295  Leader extended to text` — **exactly one bit, present in the
AC1032 file and absent in the AC1024 one**, which is the difference measured.
Predicted by the prescription and confirmed by the residual, in that order.

⛔ **So ~73 bits of the tail are still unread**, and they are unidentified. What
this settles is the question the check was for: **a reader starting at 5789
consumes the record to within 73 bits**, so the region before it is skippable in
principle and the frame is findable. **It does not license shipping a reader** —
73 unexplained bits at the end is 73 bits of fields whose absence has not been
explained, and the `-R2007` arrowhead and block-label section reads as present
(`+911`) or absent (`−74`) with neither closing, so that branch is unresolved too.

### ⚠⚠ THE RECORD CLOSES **EXACTLY** — AND THE VALUES ARE STILL WRONG

Both branches settled, and the consumption is exact in all four records:

```
6200-004  AC1024   …BD 45 scale factor ends at 7429   string boundary 7429   ✅ 0
basement  AC1032   …BD 45 scale factor ends at 7654   string boundary 7655   1 short
                     + §20.4.48's `R2013+  B 295`  =  exactly one bit         ✅ 0
```

⚠ **The `-R2007` branch is resolved from the specification's own notation, not
from which number fit.** The leading-dash form occurs **twice in the whole
document**, and the other one documents itself: *"`-R2004` … After R2004 the
format became part of the value object."* So it means **R2007 and earlier**, both
files are R2010+, and the arrowhead/block-label run is absent. **Settled before
the residual was consulted.**

⚠⚠ **And the trailing `BS 271 / 273 / 272` must NOT be read**, or the reader
overshoots by 21 and 38 bits. The likeliest reading is that they are the same
three fields §20.4.86 already supplies at the end of its content block, listed
again in §20.4.48 — but that is an inference, not a measurement.

### ⛔ AND THE RECORD STILL DOES NOT READ, WHICH IS THE POINT

```
BS 178  IPE align     = 4240                  ⛔ implausible
BD 45   Scale factor  = 1.3112837523929514e-264   ⛔ implausible
```

⚠⚠ **The LENGTH is exact and the VALUES are nonsense.** So the field identities in
the tail are wrong while their total width happens to be right — **the §9.11 trap
inverted.** That paragraph warns about correct values with wrong provenance; this
is correct *extent* with wrong *contents*, and it is the more seductive of the
two because the completeness oracle **passes**.

⚠ **A reader shipped on this would consume every record perfectly and populate
half its fields with rubbish.** The oracle was the right instrument and it has
just demonstrated its own limit: *it verifies consumption, not correctness* —
which is what this document has said about it since it was written, now with a
worked example.

⚠ What is established: the field ORDER is right in its widths through
§20.4.86's content block, and both version branches are settled. What is not:
which fields the last ~95 bits actually are.

### ⚠⚠ THE TAIL NOW READS — CORRECT EXTENT **AND** CORRECT CONTENTS

Anchored on two consecutive `BD`s carrying the twin's own landing distance and
arrow size (`0.25 / 0.125` on `0x1459`, `0.125 / 0.09375` on `0x163C`), §20.4.48's
tail comes out exactly, on **both** records:

```
172=2  173=1  95=1  174=1  175=0  292=0  scale=(1,1,1)  rot=0  176=0  293=1
⚠⚠ 2 BITS, unidentified
294=0  178=0  179=1  45=48.0  271=0  272=9  273=9  295=1     ← all eight, twin-verified
ends at 7655 = the string-stream boundary                     ← delta 0
```

⚠ **The search asked for the twin's VALUES and let the boundary close as a
consequence** — the inversion that was needed after the completeness oracle
passed on a reading whose contents were rubbish. **A skip chosen to make the
length work would have found several candidates; requiring eight stated values
found one.**

⚠⚠ **The 2 bits sit exactly where §20.4.48's `-R2007` run begins**, and 2 bits is
the width of a `BL` whose code says *"value 0"*. **Consistent with a single empty
count and NOT established** — the twin says nothing about it, and the run's two
counts would be four bits, not two.

⛔ **`271`, `272`, `273` and `295` ARE present**, which refutes the previous
entry's *"the trailing `BS 271/273/272` must not be read"*. That conclusion came
from a wrong alignment; with the right one they read as `0, 9, 9` and the `R2013+`
bit as `1`, exactly as the twin states.

### ⚠⚠ AND IT IS TWO ISLANDS, NOT A READER

**What is verified is two separated runs:**

```
5811 …      fifteen fields, twin-verified   connection point → text Location
   ⚠ ~1,400 bits between them, NOT verified field by field
7277 …      the tail, twin-verified          landing distance → 295, delta 0
```

⚠ The tail was reached by **anchoring on a value**, not by reading forward from
the content block. **So the span between the two islands is consumed by a field
order that produces the right total width and has never been checked against a
stated value.** The completeness close covers the widths; it says nothing about
what is in there — which is the lesson from the entry above, still applying.

⚠ Verified on `basement.dwg`'s two records only. **The AC1024 file is untested at
this alignment**, and it is the version whose `295` bit is absent.

### ⚠⚠ THE ISTHMUS IS CLOSED — THE RECORD READS FROM 5811 TO THE BOUNDARY

**34 of 34 fields against the twin**, continuously from the connection point to
the landing distance, joining the two islands:

```
13 direction · 42 rotation · 43 width · 44 height · 45 lineSpacingFactor
170 lineSpacingStyle · 90 textColor · 171 alignment · 172 flow · 91 bgColor
141 bgScale · 92 bgTransparency · 291 bgFill · 292 bgMask · 173 columnType
293 autoHeight · 142 columnWidth · 143 columnGutter · 294 columnFlowRev
295 wordBreak · 296 hasContentsBlock · 110 basePoint · 111 baseDirection
112 baseVertical · 297 normalReversed · 273/272 ctx attachments
90 overrideFlags=345760 · 170 leaderType · 91 leaderColor=−1023410168
171 lineWeight=−1 · 290 landing · 291 dogleg · 41 landingDistance=0.25
```

⚠ The runs overlap — the reader passes 7277 and ends the landing distance at
7343 — **so the chain is continuous and the tail's own verification carries on
from inside it.** Together with the tail's eight fields closing on the
string-stream boundary at delta 0, **the record reads end to end from bit 5811.**

⚠⚠ **The one field that broke it was `BL Column sizes count`, which the probe
omitted.** It failed at exactly `295 Word break`, one field later — **a missing
field announces itself at its successor, not at itself**, which is worth knowing
for the next one of these.

⚠ And `110 basePoint` reported ❌ on the first pass **because the probe rounded to
nine decimals**, not because the value was wrong. **A formatting choice in a
comparison harness reads exactly like a defect in the thing compared.**

### ⛔ WHAT IS STILL NOT ESTABLISHED

| | |
|---|---|
| the 2-bit field between `293` and `294` | width known, identity unknown |
| **the run-up: 5,658 varying bits before 5789** | ⛔ still unframed — a reader cannot FIND 5811 |
| AC1024 | ⛔ untested at this alignment, and it is the version whose `295` bit is absent |
| the 115-record variety | ⛔ every field above was read where `basement` has it, and `basement` is two records of one lineage |

⚠⚠ **So the record reads and the reader does not exist.** Everything above starts
from an offset obtained by searching. **The remaining work is entirely the
prefix**, and it is the same work it was before — but the thing it leads to is
now known to be correct rather than hoped to be.

### ⛔ THE 6-BYTE QUANTUM IS DEAD, AND SO IS "FIND THE COUNT AND SKIP N"

**§20.4.48's version IS its first field.** Verbatim:

```
…               Common entity data.
R2010+  BS 270  Version (expected to be 2).
```

**Nothing is prescribed between them.** ⚠⚠ So the 5,658 bits are *not* unread
prescription — unlike the isthmus, which was un-checked rather than
un-checkable. **They sit exactly where the specification says nothing sits.**

⚠ And the count fit fails outright. Across all 11 observed lengths:

| | |
|---|---|
| GCD of the differences | **2 bits** |
| differences divisible by 48 | **2 of 10** |
| divisible by 8 | 8 of 10 — **not even uniformly byte-aligned** |
| `N` in `length = header + N × 48` | **fractional for 10 of 11** |

⚠⚠ **So the region is not a run of fixed-size records**, and no count at its head
can describe it. **The "+48, +48" I reported as a 6-byte quantum was the first two
steps of a ladder that does not continue** — I generalised structure from two
samples, which is the hand-counted-707 mistake in a new place, and it survived
longer because it was arithmetic on measured numbers rather than on a bit dump.

⚠ **What survives is the correlation, not the quantum.** The span still tracks
leader lines at r = 0.850 and the label at 0.101; what dies is *"built from a
small number of fixed-size primitives"*, which was my gloss on the steps.

### ⚠ THE LEADING HYPOTHESIS IS NOW PROXY ENTITY GRAPHICS

§20.2's graphics row points at *"the section on **Proxy Entity Graphics**"*, and
`MULTILEADER` is a CLASS entity — the case proxy graphics exist for, so that a
reader which does not know the class can still draw it. **A display list explains
everything measured**: it scales with what is drawn, it has no fixed record size,
and it is not framed by §20.4.48 because it is not part of it.

### ⛔⛔ CORRECTION: THE GRAPHICS FLAG READS **1**, NOT 0 — AND IT IS THE ANSWER

I recorded twice, and reported to the PM twice, that the graphic-present flag
reads **0** — *"707 whole bytes with a flag saying there is no graphic"*. **It
reads 1.** On **every MULTILEADER in all three drawings: 2/2, 115/115, 2/2.**

⚠⚠ **That number came out of the hand-rolled common-entity probe I had already
identified as broken** — the one returning a negative `objSize` and a self-handle
code of `1` where §20.4.1 requires `0`. **I condemned the probe in the same
paragraph that kept its output**, and then built a hypothesis on top of it and
called the leftover a contradiction.

⚠ It was measured properly by adding `hasGraphics` to `DwgCommonEntity` — because
**wanting a value a function does not return is a reason to change the function,
not to write a second one**, which is the lesson the broken probe cost and which
I then failed to apply for three hours.

### ⚠⚠ AND THE PICTURE NOW CLOSES

```
the flag is SET on every MULTILEADER
readDwgCommonEntity still ends at bit 131 — it consumed essentially nothing
5,658 bits of graphics sit between there and §20.4.48's first field
```

**So the length is misread, not the flag.** §20.4.1's graphics row points at
*"the section on **Proxy Entity Graphics**"* for the format, and the reader treats
it as a plain `BLL` length followed by that many bytes. **For a class entity it is
not.**

### ⛔ AND THE BLAST RADIUS IS **MULTILEADER, AND NOTHING ELSE**

Restricted to types Draft actually builds geometry from:

| | drawable entities | carrying graphics |
|---|---|---|
| `basement.dwg` | 6,313 | **2** — both MULTILEADER |
| `6200-004` | 14,590 | **115** — all MULTILEADER |
| `Amalagtive_template.dwt` | 3,873 | **2** — both MULTILEADER |

**No LINE, ARC, MTEXT, INSERT, HATCH or anything else carries a graphics blob in
any of the three drawings.** The entity readers continue from that cursor, so if
one did its coordinates would be garbage — **and none does.**

⛔ **The "1,058 / 1,874 / 809 objects, a fifth of every drawing" figure was
WRONG**, and wrong the same way as the rest of today's retractions: I ran
`readDwgCommonEntity` — an ENTITY reader — over **every object**, including
dictionaries, layers, block headers and appids. **In a DICTIONARY that bit is
some other field entirely.** The instrument was run outside its domain and its
output reported.

⚠ What survives: the layer, linetype and style come from the HANDLE stream, which
`readDwgEntityHandles` locates **backwards from the object's end**, so it is
unaffected by a data-stream cursor left short. That is why a MULTILEADER's layer
and style read correctly while its data stream is mis-positioned — **but it is
2, 115 and 2 records, not a fifth of anything.**

⚠ **So the run-up is not undocumented and not a fitted model: it is a documented
region this reader mis-measures.** The frame is §20.2's, exactly where the PM
predicted it would be, and reading it correctly retires the whole prefix problem.



### ✅ SOLVED 2026-09-07 — IT WAS `BLL`'s LENGTH PREFIX, AND THE SPEC IS WRONG

**§2.4 sizes the graphic image with *"the first 1-3 bits"*, and §2.1 defines that
as *keep reading bits until a zero bit is encountered or until the 3rd bit is
read*.** `threeB()` implemented exactly that. **It was right about the document
and wrong about the bytes.**

`6200-004 GUEST ROOM.dwg`'s two WIPEOUT entities have the prefix `001`:

| reading | length | where the record starts |
|---|---|---|
| §2.1, early break — first bit is `0`, stop | **0 bytes** | ⛔ nowhere: a graphics image the flag says is PRESENT occupies nothing, and **1,876 bits of the object have no owner** |
| three plain bits — `001` = 1, then one byte `0xEC` | **236 bytes** | ✅ bit 1968, then 38 bits of trailing common fields, landing **exactly** on the insertion point |

⚠⚠ **Decided by the free oracle rather than by preference.** With the second
reading the two masks match `dxfImport`'s — a reader sharing no code with this
one, itself verified against ezdxf — **as a set, to six decimals**
(`dwgWipeoutOracle.test.ts`). With the first, no entity exists at all.

**⛔ AND THIS RETIRES THE `RL` MYSTERY BELOW.** §29 does say `RL`, and changing
the reader to `RL` hung it. **The reason is now measured and it was never a loop
bug:** an `RL` at that position reads **8,428,861** — which is simply the
graphics blob's first four bytes read as a number.

### ⚠ THE ROUTE, because scanning offsets did not find it

**Take the expected values from the DXF FIRST, then search the DWG bits for those
exact doubles.** `insert.x` sits at bit 2008 in both objects, `y` 66 bits later
(a `BD` prefix plus a double), `z` a two-bit zero, then `u`. **The field order
had been right from the spec the whole time; only the start was wrong** — and a
scan over plausible offsets never showed that, because it was testing the wrong
end of the problem.

### ⚠⚠ WHAT THIS MEANS FOR MULTILEADER — MEASURED THE SAME DAY, AND IT IS THE SAME DEFECT

**MULTILEADER's parked prefix has the identical symptom** recorded above: the
flag is SET, `readDwgCommonEntity` consumes essentially nothing, and thousands of
bits of graphics sit between there and §20.4.48's first field. **It is very
likely the same defect and now fixed.**

### ✅✅ CONFIRMED AGAINST THE DXF — THE PREFIX IS SOLVED, AND THE RECORD IS VARIABLE-LENGTH

**The free oracle answers this one twice over.**

⚠⚠ **First, on the graphics length itself.** A DXF `MULTILEADER` carries its
proxy graphics size in **group 160**, so the DWG's `BLL` can be checked against a
number the DXF states outright:

```
DXF group 160    19x676  21x680  47x684  14x692  5x696  2x876  5x880  1x892 …
DWG BLL (fixed)  19x664  21x668  47x672  14x680  5x684  2x852  4x856  1x868 …
```

**The COUNTS match exactly — 19, 21, 47, 14, 5 — across 116 records.** The sizes
differ by 12, 24 or 36, always a multiple of 12; ⚠ that is a container
difference, since a DXF re-serialises proxy graphics on export, and **it is not
evidence the length is wrong.** *A wrong length would not produce a distribution
that lines up record for record.*

⚠⚠ **Second, and decisively, on the DATA.** Taking each record's `40` (content
scale) from the DXF and reading a raw double at a fixed offset past the end of
the common entity data:

```
scale at common+486     MATCH 24     MISMATCH 82     dump too short 10
```

⛔ **Do not read that as a 21% success rate.** A misaligned stream gives garbage
for *all* of them — the mismatches read as `1.66e+79`. **Twenty-four records
yielding the EXACT double the DXF states, at one offset, cannot happen by
chance.** The 24 are the records that share a shape: the same label text, the
same leader geometry.

⚠ **So the 82 are the finding, not the failure: §20.4.86's context data is
VARIABLE-LENGTH before that field** — a text string and a leader with a variable
point count come first. **The record has to be PARSED, not indexed**, which is
what a normal reader does and what the prefix problem was preventing.

⚠⚠ **A trap worth recording: two records agreeing is not a layout.** `1459` and
`163C` matched at `+486`, `+752`, `+818`, `+915` and `+981`, and it was tempting
to call that the field order. **They are simply two records with identical
content.** Checking the whole population is what showed it, and the population
check cost one command.

⚠ Also worth knowing: searching for a DXF value in a MULTILEADER finds it
**inside the graphics blob too** — the proxy graphics carries a rendering of the
same numbers, so hits at NEGATIVE offsets from the end of the common data are
real and meaningless. **Only offsets past the common end are the record.**

### ✅ MEASURED — 115 OF 115, WITH SANE LENGTHS

Routing `MULTILEADER` through `readDwgCommonEntity` temporarily, on `6200-004`:

```
  2 x 236 bytes    <- the wipeouts
 19 x 664     21 x 668     47 x 672     14 x 680      5 x 684
  2 x 852      4 x 856      1 x 868      1 x 880   ... = 115 MULTILEADERs
```

⚠⚠ **Before the fix every one of these read ZERO.** The count matches the 115
in the table below exactly, and the lengths cluster where the arithmetic said
they must: the documented gap is 5,658 bits ≈ **707 bytes**.

⚠ **What this does NOT yet prove.** A plausible length is not the same claim as
*"§20.4.48's first field is now where it should be"* — that needs a value from
the DXF found at the expected bit, which is the method that cracked WIPEOUT and
has not been run here. **The eliminations below stand; the prefix is no longer
unexplained, but the record is not yet read.** ⛔ Reporting "MULTILEADER is
fixed" off this measurement would be the same over-claim as the `1,058 objects`
retraction — *a number that moved in the right direction is not the same as a
record that parses.*

### ⚠ THE PROBE THAT MISLEADS, kept because it cost time

⛔ **It is NOT yet measured, and the reason is worth stating**, because the
obvious probe misleads: instrumenting the graphics length during `importDwg` over
`6200-004` reports **two** entities carrying graphics, both 236 bytes — the
wipeouts. That does **not** contradict the 115 below. **MULTILEADER is a class
type and is not in `MAPPED`, so it is counted unmapped and `continue`s *before*
`readDwgCommonEntity` is ever called.** The 115 never reach the code that was
fixed, so nothing about them has been retested. ⚠ **A count taken from a dispatch
that skips the thing you are counting is a measurement of the dispatch.**

### ⛔⛔ AND A COVERAGE GAP FOUND WHILE FIXING IT: `importDwg` HAD NEVER RUN ON A REAL FILE

**Every DWG test in this suite works at the READER level on extracted, base64
fixtures.** `readDwgLine`, `readDwgSpline`, `readDwgHatch` and the rest are held
to real bytes — **but `importDwg`, the whole-file path, was called by no test
at all** until `dwgImageWitness.test.ts` on 2026-09-07.

⚠⚠ **That is the gap that is invisible precisely because 683 files pass.** The
pieces were each proven; the thing that assembles them was not, and no failing
test could have said so. It is also why the wipeouts' misalignment survived: the
fixtures were extracted by a path that never exercised the graphics skip.

⚠ Two tests now run it over all three real drawings — one for what the corpus
does not contain, one for what it does. **They cost about five seconds and both
needed an explicit 60s timeout**, not because they are slow but because beside
686 other files they lose a race with the 5s default. *A test that passes alone
is not what the gate asserts.*

### ⚠⚠ §29 EXISTS, AND NEITHER LENGTH READING WORKS

⚠ **Superseded by the section above, kept because the eliminations are still
sound and the wrong conclusion is the useful part.**

The cross-reference resolves: **§29 PROXY ENTITY GRAPHICS**, page 270. It says

> *"If that bit is 1, then following it … is an **RL** which indicates the number
> of **bytes** of proxy entity graphic data to follow."*

⚠ `readDwgCommonEntity` reads `r2010Plus ? bits.bll() : bits.rl()`. **§29 says `RL`
on every version**, so the R2010+ branch looked like the defect.

⛔ **It is not that simple. Changing it to `RL` produced a length so large the
byte loop ran to the guard and the reader HUNG** — a ten-minute timeout on three
files. **Reverted within the minute**, and the file is byte-identical to HEAD
again: a hanging reader in a shared tree is worse than a wrong one, and three
other sessions run this gate.

⚠ Nor does the arithmetic support it: the gap to §20.4.48's version is 5,658
bits, so an `RL` plus a payload would need **703.25 bytes** — not whole, and §29
says graphics data is **padded to 4-byte boundaries**.

⚠⚠ **So the flag is set, and NEITHER reading of the length that follows it is
right.** Which means the position of the flag itself, or what sits between it and
the length, is not what the reader assumes — and that is now the question rather
than which integer type to use.

### ⚠ AND THE CONSEQUENCE IS WORSE THAN "THE PREFIX IS UNREAD"

Position 131 is where the reader ends **after** `entmode`, `reactors` and
`xdicMissing`. With the graphics length read as ~0, **those flags were parsed out
of graphics BYTES.** They are garbage for every MULTILEADER.

⚠⚠ **And that explains the 87 / 115.** `readDwgEntityHandles` uses exactly those
flags to skip the handle stream's conditional prologue — so the layer resolves
when the garbage happens to be right and fails when it does not. **The 28
failures were never a MULTILEADER variant; they are this bug, sampled.**

### ⛔ AND §29's OWN FRAME DOES NOT DESCRIBE THIS REGION EITHER

Searched every candidate flag bit in the first 400 for a position where §29's
structure is **self-consistent** — the flag set, an `RL` after it, and `RL` bytes
of payload (padded to 4 bytes, as §29 requires) running out **exactly** at
§20.4.48's first field:

```
basement 0x1459   context at 5789   ⛔ no candidate
basement 0x163C   context at 5789   ⛔ no candidate
6200-004 0x1459   context at 5564   ⛔ no candidate
6200-004 0x163C   context at 5564   ⛔ no candidate
```

⚠ The window is generous: `readDwgCommonEntity` ends at 131, so the flag is
necessarily before that, and 400 covers it several times over.

⚠⚠ **This is the strong form of the question — the file's own declared byte count
required to equal the measured distance** — and it is the move that cracked the
tail. **It returns nothing.** So `[flag][RL][padded payload]` is not the shape of
what sits there, at any offset.

**Three readings now eliminated by measurement rather than by argument:**

| | |
|---|---|
| a fixed-size prefix, "skip N" | GCD of the differences is 2 bits |
| a run of fixed-size records with a count | `N` fractional for 10 of 11 |
| §29's `[flag][RL][padded payload]` | no self-consistent offset exists |

⚠ What still holds: the flag **is** set on every MULTILEADER and on no other
drawable entity; the region tracks what the leader draws at `r = 0.850`; and
everything from §20.4.48's first field onward reads exactly. **The region is real,
bounded and correlated, and its frame is none of the three things it most looked
like.**

### ⚠ THE REFUSAL IS PER RECORD, BECAUSE THE FAILURE IS DETECTABLE

**`layerHandles.has(layer)` is a cheap, decisive self-check the reader can make.**
So the rule is not "refuse MULTILEADER" but:

```
layer resolves to a LAYER   -> the prologue was right; read the references
layer does not resolve      -> ⛔ refuse THIS record and report it
```

**Reading six references from a position that is wrong on a quarter of the corpus
would silently mis-assign a style.** A refused MULTILEADER is a leader a drafter
can see did not import; a guessed one is a leader that imported wrong, and only
the first is visible.

⚠ The six confirmed references are the ones AFTER that leading run. Recorded as a
known gap rather than rounded up to "the handle stream reads".

⚠ So the route is neither of the two that were parked. **It is a three-way byte
census over specimens already in hand**, and it says where to look before a
single field is decoded.


The parked record-format work was being done on the **worst of the three
specimens available**, which nothing had noticed because nobody had counted them.

| file | version | MULTILEADER records | DXF twin |
|---|---|---|---|
| `basement.dwg` | **AC1032** | **2** | ✅ `basement_v1.dxf` |
| `Amalagtive_template.dwt` | **AC1032** | **2** | ✅ `Amalagtive_template.dxf` |
| `6200-004 GUEST ROOM.dwg` | AC1024 | 116 | ✅ |

⚠ The work was parked at bit 5588 of `0x1459` **in the AC1024 file**, where 116
records overlap and every candidate span has 115 neighbours that look like it.

⚠⚠ **The right pair is the two AC1032 files, and the reason is that they are the
SAME VERSION.** Comparing the 2-record AC1032 drawing against the 116-record
AC1024 one conflates *what varies between records* with *what varies between
versions* — and this reader already has three predicates that read alike
(`dwgIsR2010Plus`, `dwgIsR2013Plus`, `dwgIsR2018Plus`) precisely because that
distinction is where its bugs live. **Four records, two files, one version, and a
DXF twin stating what every one of them should decode to.**

⚠ Both AC1032 files assign `MULTILEADER` to class **514**, same as the AC1024
one — confirmed by reading their class lists, not assumed from the one.

⚠⚠ **The general lesson, which is the third instance of it today: a second
specimen beats a better reading of the first, and COUNTING the specimens beats
assuming the biggest one is the best.** 116 records is the largest sample and the
hardest to isolate a single record in.


### ⚠⚠ THE WHOLE IMAGE HAS NO WITNESS IN A REAL DRAWING, measured 2026-09-07

**The corpus contains no raster images at all.** Every DXF and DWG in
`Test files/CAD`, scanned for `IMAGE`, `IMAGEDEF` and `AcDbRasterImage`:

| | |
|---|---|
| `IMAGE` records | **0**, across 12 DXFs and every DWG |
| `WIPEOUT` records | present — 12 / 8 / 8 |

So the entity, the definition table, the painter, the DXF read and the DXF write
are **all built against ezdxf-authored oracles and nothing else.** ⚠ ezdxf is an
independent IMPLEMENTATION and not an independent AUTHORITY: it can be wrong in
the same direction as a specification reading, and there is no real export
from the reference application to cross it against. **The wipeout work had two
real records to check against; this has zero.**

⚠⚠ **What retires it: one real drawing containing a placed image.** Not a
synthetic one — the questions that need it are the ones a writer only answers by
accident, which is where `_ARCHTICK` agreeing across two files and being wrong in
both came from.

### ⚠ §20.4.80's CLIP MODE (`290`) — unkeyed, and the reason is NO DATA

An inverted clip is dropped and the whole picture shown; `XClip` has no mode, and
reading an inverted boundary as an ordinary one shows **exactly the complement of
what the drawing says**. It is not counted and not reported.

⚠⚠ **The query that was meant to settle it returned nothing to settle it with.**
Scanning for `290` on `AcDbRasterImage` found 0 present and 0 set — **out of 0
image records.** That is not evidence that `290` is rare; it is the absence of
any evidence at all, and the two decay differently. **A count of zero from an
empty population is an instrument answering a nearby question with a confident
negative.**

⚠ Retired by the same thing as the entry above: one real drawing with an image
in it. ezdxf emits no `290`, so it cannot answer this either.


### ⚠⚠ RETIRED — §5.8's class list, read on 2026-09-06

**It reads.** 287 classes in each AC1032 drawing and 283 in the AC1024 one, class
numbers consecutive from 500, every name printable, `LAYOUT` at 502 and
`MULTILEADER` at 514. See `readDwgClasses` and §3.

⚠ **What blocked it was one sentence of PROSE, not the field table.** §5.8 opens
*"It contains a new string stream for unicode string"*, and its table then marks
the three names `TU` without saying where `TU` lives. Read inline they consume
about 100 bits against a budget of 78, which is the desynchronisation that was
recorded here as "the record's field list is not established". **The field list
was right all along.**

⚠ **And the header is not what §5.8 prints**: it lists two `RL`s before the max
class number, and all three drawings carry three, the middle one zero. Reading
two returns a maximum class number of 2,670,838 — **wrong enough to be obviously
wrong, which is the only reason it cost minutes.** The morning's version defect
returned plausible coordinates and cost a day.

⚠ **The string stream begins exactly where the data stream ends.** §20.1's
backwards mechanism does not apply to this section; it was tried first and
located a stream decoding to CJK and lone surrogates.

⚠ This was also once described here as HATCH's blocker. **It never was** — §9.1.

**§20.4.52's owned-entity list.** The walk lands correctly as far as the base
point — ~~all 127 base points are sane~~ **91 of 127 were, see §9.7** — and then
`Insert Count` runs away,
consuming 39, 55, 151 and in one case a thousand bytes. The owned count before it
reads 0 for almost every block in a drawing with 2,186 entities inside blocks.
**The reader stops at the base point**, and ownership is taken from the other end:
§20.4.1's entmode 0 means the entity carries its owner, and all 2,186 resolve
that way. If the insert-count encoding is ever understood, the two routes should
agree — and that disagreement is the test to write.

**The "undocumented tails"** at the end of three record types **are §20.1's
STRING STREAM** — the record's string data plus its 16-bit size field — and the
field that reports them is named `stringStreamBits` as of 2026-09-19. Measured
exact on **313 of 313** objects: 124 DIMENSIONs, 185 HATCHes and 4 VIEWPORTs,
across 21 drawings and three format versions.

⚠⚠ It read as a mystery because the first record seen was a *constant*: one
drawing's 84 dimensions all have empty user text, so all 84 tails are `BS 0`
plus the size field — a flat `18`, `100000001000000000`, which any explanation
fits. **The records that settled it are the ones whose strings vary**: `"EQ"`
gives 58, a 24-character note 410, and a HATCH's two names give 212, 228 or 468.
`dataEnd + stringStreamBits` is still asserted to be the whole data stream,
because that is a completeness check and remains one.

**Two external references the DXF does not carry.** The DWG names 12 layers the
DXF's table lacks and holds **32** named block definitions where the DXF lists
**30** — and measured, those are the *same two references*:

```
HMI_Eames_Lounge_Chair_Classic_2D    6 layers + 1 block definition   absent from the DXF
HMI_Eames_Ottoman_2D                 6 layers + 1 block definition   absent from the DXF
HMI_Eames_Lounge_Chair_Tall_2D       6 layers + 1 block definition   present in both
```

⚠ So the omission is **per REFERENCE, not per layer** — three xrefs, one exported
whole and two dropped whole, layers and definitions together. That is sharper
than the earlier reading here, which said only that being xref-dependent was not
sufficient to be dropped.

⚠⚠ **The three flags were read, and they do not settle it.** §20.4.54's `Xdep`,
§20.4.52's `Blkisxref` and its `Loaded Bit`:

```
Xdep         clear on ALL 108 layers, the 18 xref-named ones included
xrefIndex    -1 on the 90 ordinary layers, 255 on all 18 xref ones
Blkisxref    false on all three references   ⛔ MISREAD — see §7f
Loaded Bit   identical on all three          ✅ still true when re-measured
```

⛔ **The `Blkisxref` row was the two-spare-bits defect, corrected 2026-09-19.**
Re-measured through the fixed reader: `isXref` is **true** on all three, each
with its own `./HMI_Eames_….dwg` path. ⚠ The `Loaded Bit` row SURVIVES — all
three really are loaded — and it is marked rather than deleted **because the
first draft of this correction said it had changed too, on no measurement at
all.** Two rows produced by one broken reader are not two broken rows.

⚠⚠ **AND "identical on all three" IS WHY THIS ROW SETTLED NOTHING.** All three
of `basement`'s references are attaches and all three read loaded, so the row
has **no contrast in it** — the bit's meaning was read off a measurement that
could not have come out any other way. `6200-004` is where it varies, and what
it varies WITH is the layer census in §7f: every reference that reads NOT loaded
still contributed 78 to 93 dependent layers, so the bit says **unloaded**, not
unresolved. *A row that agrees with itself three times is one observation.*

⚠ The conclusion of this sub-section — that the omission is per REFERENCE —
never depended on either row and stands.

⚠ **`xrefIndex` works and validates the read** — it separates the 18 from the 90
exactly as §20.4.54 describes. **But 255 is a sentinel, not an index**: all three
references store the same value, so it says *from an xref* and not *from which
one*, which is the distinction the missing twelve would need.

⚠⚠ **And the DXF's own flag distinguishes them in the direction nobody would
guess**: it sets group 70's bit 16 on **six** layers — exactly the six belonging
to the reference it KEPT. So the marking is the DXF writer's, not the DWG's.

**This is a bounded stop rather than a partial answer.** Whatever decided that
two of three references were dropped is not in these flags, and knowing that is
worth more than a fourth guess.

> ⛔ **Corrected 2026-09-24:** there are no such seven bits and no `Xdep` bit.
> `Values` is one whole `BS` directly after `xrefindex+1`; read one bit late, its
> high byte looked like a separate field. Every corpus layer is `0x03E0 | flags`
> (lineweight `BYLWDEFAULT`), where both readings put the colour in the same
> place. The real `2007_libaray_plans_sections_hero.dwg` has layers with their own
> lineweights, where they do not — layers `1` and `2` came in white. See
> `readDwgLayer`.

**Seven bits §20.4.54 does not list**, between `Values` and `Color`, constant
`0000011` on all 108 layers. The field cannot be named from the specification —
but it is consumed, and **layer colours now read correctly on all 96 the twin
shares.**

⚠⚠ The alignment was established **without the DXF**: after those seven bits the
`CMC` reads its index as `0` (exactly §2.11's *"(always 0)"*), its RGB long as
`0xC30000xx` with `0xC3` the ACI marker, and its colour byte as `0`. Three
internal facts. The twin then confirms the `xx` on 96 of 96 — a confirmation, not
the derivation.

⚠ **The first attempt at this was a FIT and is recorded as one.** Reading the
`CMC` seven bits early gives `128 × colour − 100`, which was derived from two
data points and held on 73 of 96; the other 23 were each off by exactly one
colour unit, which is what a shift produces and a relationship does not. **Two
points fit any line.**

---

## 6. Where the two formats hold different things

Not defects. A DWG and its exported DXF genuinely store different things, and
each of these looked like a reader error first.

1. **Fit-point splines.** The DWG stores only fit points; the reference
   application derives a control net at export. Exactly 128 control points
   across the sixteen.
2. **MTEXT caret notation.** The DWG holds a real tab; the DXF writes `^I`,
   because it cannot store a literal control character.
3. **Anonymous block names.** The DWG calls all eight of them `*U`; the
   numbering in `*U18` is the DXF exporter's invention. The importer invents its
   own ids *deliberately differently* — `*U#<handle>` — because a name resembling
   the exporter's would invite a comparison that cannot hold.
4. **MTEXT paragraph codes.** Ten notes carry a `\pxqd;` the DXF drops, and one
   has `\pxqd;` where the DXF has `\pi4.00796;`.
5. **Record counts against entity counts.** 6,497 records and 6,239 entities from
   Draft's DXF importer are both correct: SEQEND, VERTEX and ATTRIB are folded
   into their owners, and paper space is not imported. **Say which layer a count
   is at, or somebody compares the wrong two.**

---

## 7. One loss that is Draft's model, not the reader's

A DWG lets one INSERT carry several attributes with the **same tag** — a title
block's revision rows are exactly that. This drawing's title blocks hold 23
attributes under 13 distinct tags.

`BlockRefEntityFields.attributes` is a `Record<string, string>`. All 119
attributes are read correctly and **21 have nowhere to go**. The first occurrence
in the file's own order is kept and the rest are counted in
`attributesCollapsed`.

What §13.2 should say is not "21 attributes collapsed", which means nothing to a
drafter, but: **a title block keeps its first revision row and loses the rest.**

---

## 7d. ⛔ THE IMAGE FEATURE READS FROM DXF ONLY — the DWG door was never wired

```
                 dwgImport.ts   dxfImport.ts
IMAGEDEF               0              4
"image"                0              2
imageDefs              0              5
SORTENTSTABLE          7             --      ⚠ the control: the zeros are real
```

**And a second gap under it:** `mergeDxf` registers the definitions —
`for (const def of result.imageDefs) ctx.drawing.setImageDef(def)` — and
**`mergeDwg` does not.** It installs layers and blocks and stops. So even a DWG
reader that produced definitions would have nowhere to put them.

### ⚠⚠ THE DEFECT IN HOW IT WAS REPORTED IS THE PART WORTH KEEPING

Every itemised report of this work said **"DXF read"** and **"DXF write"**. The
summary line said **"the image is complete."**

⚠⚠ **The list was true and the headline was not**, and the headline is what gets
remembered, relayed and written into a register. *A qualifier carried in every
detail and dropped in the summary is worse than one never stated*, because the
detail makes the summary look checked.

⚠ It went unnoticed because **no witness exists on either side**: the three real
drawings contain no raster image at all (§5), so nothing in the corpus asks
either door the question. **The same missing specimen that parks the multileader
prefix hid a whole missing door.**

### ⚠ AND IT IS WHY THE DICTIONARY READER OUTRANKS THE XCLIP WALK

A DWG finds its image definitions through **`ACAD_IMAGE_DICT`** — the same
mechanism as `ACAD_FILTER`/`SPATIAL`, the layout dictionary and the plot-settings
dictionary. **`grep -c DICTIONARY src/io/convert/dwg.ts` is 0** against 6,980
dictionary objects. **One capability, four losses**, and it is the only route by
which a DWG's images could be found at all.

---

## 7e. THE THREE-COLUMN SWEEP — what the file declares against what each door reads

### ⛔⛔ READ THIS BEFORE ANY ROW BELOW

**A new comparison instrument's first findings are presumed to be ITS OWN until
each is shown otherwise.** A comparison that finds a difference has two
explanations — *the subjects differ*, or *the comparison does* — and the second is
far more likely while the comparison is new.

⚠⚠ **Three of this sweep's first five findings were its own**: `solid` (a
DXF-to-Draft mapping error), `layers` (the export omits xref-dependent entries),
`blocks` (Draft renames anonymous blocks by handle). **Its failure mode is not
missing defects — it is MANUFACTURING them.**

⚠ **What survived is the `⚠ NO WITNESS` rows and `hatch`**, and both of those it
found honestly. **A table saying "three of my first five findings were mine" is
trusted correctly; one presenting five findings is not.**

**Two importers cannot interpret their own agreement.** `0` and `0` is what a
missing feature looks like *and* what an empty drawing looks like. **The third
column is the file's own record census, counted from the DXF text by neither
importer**, and it is what makes the rows distinguishable:

| | |
|---|---|
| `N · N · N` | ✅ both handle it |
| `N · 0 · 0` | ⛔⛔ **both broken** — the shape that reads as agreement |
| `0 · 0 · 0` | ⚠ **no witness.** Proves nothing, and must say so |
| `N · 0 · N` | ⛔ one door worse |

### ⚠ Confirmed disagreements, `basement.dwg` and `6200-004`

```
                  file     DWG     DXF
blocks             125     124     123     ⛔ three different numbers
blocks (8800)       98      96      97     ⛔ and they differ the other way
layers              96     108      96     ⛔ the DWG invents twelve
layers (8800)      553     558     553     ⛔ five
hatch (8800)       138     136     138     ⛔ the DWG loses two
xclip (8800)        36      36       0     ⚠ known — §7c, the DXF door
```

⚠ And the rows that prove nothing, stated rather than counted as passes:
`imageDefs 0 · 0 · 0` on all three drawings, `xclip 0 · 0 · 0` on two of them.
**Those are §7d's missing door and §5's missing specimen**, and a two-column
sweep would have reported both as agreement.

### ⚠⚠ TWO OF THE FOUR DISAGREEMENTS WERE THE COLUMNS ASKING DIFFERENT QUESTIONS

**Checked the definitions before investigating either, having just been caught by
one.** Both dissolved.

**`layers 96 · 108 · 96` — the TWIN IS NOT A TWIN.** The DWG's twelve extras are
all **xref-qualified**: `HMI_Eames_Lounge_Chair_Classic_2D|SEAT`, and the five in
`6200-004` are the `@ N` form — `-XTBLK @ 16`, `A-ANNO-NOTE-DARK @ 4`.
**The DXF export omits xref-dependent layers**; the DWG keeps them because
the reference is loaded. `in DXF only: 0` on both files — **the DWG is a strict
superset and reading more is correct.**

### ⚠⚠ A CAVEAT ON THE ORACLE — STATED AS A MECHANISM, WITH A BLAST RADIUS

**Not "the twin is unreliable on tables", which withdraws confidence from every
check without saying which to redo.** The mechanism:

> ~~**The DXF export omits XREF-DEPENDENT table entries.**~~ ⛔ **REFUTED —
> see below. The mechanism is narrower and there are TWO of them.**

⚠ **That is checkable per case rather than a mood.** For any twin-based
verification the question is one thing: *could this fact involve an xref?*
**Geometry cannot.** A layer name can. A style handle might.

⚠⚠ **And the re-examination is bounded, so it was done rather than implied.** The
twin-based checks that touched a TABLE are the MULTILEADER handles:

```
0x13E0  LAYER         'A-ANNO-NOTE-DARK'   ordinary — no `|`, no `@`   ✅
0x1A4   MLEADERSTYLE  'Standard'           ordinary                    ✅
0x1691  MLEADERSTYLE  'Standard'           ordinary                    ✅
0x26A · 0x1689        the twin STATES both as `340` on the records      ✅
```

**None is xref-dependent, so §7's MULTILEADER verification stands.** ⚠ The last
pair is sound for a different reason worth stating: the check was *the DWG's
handle equals the handle the twin states*, and the caveat is about entries the
DXF **omits** — an entry the DXF names cannot be one it left out.

**`blocks 125 · 124 · 123` — a RENAMING, not a loss.** 95 of the file's 125 blocks
are anonymous (`*D100`, `*D102`, …), and `dwgImport` renames them `*D#<handle>`
for its own stated reason: *"the one thing that is unique and stable"*. So 95 are
"in file only" and 94 "in DWG only" — **the same blocks under two names.** The
residual is **1 and 2**, not 125-versus-124-versus-123.

⚠ **Three different numbers usually means three different questions rather than
two defects** — and here it meant one naming convention and one export omission.

### ⛔ RESOLVED: `hatch 138 · 136 · 138` IS **WIPEOUT**, AND THE DWG HAS NO CASE FOR IT

```
the file declares   SOLID 1  ·  HATCH 135  ·  WIPEOUT 2   = 138
DXF builds          138        ✅
DWG builds          136        ⛔ short by exactly the two WIPEOUTs

grep -c WIPEOUT  dwgImport.ts  0        dxfImport.ts  9
unmapped:        WIPEOUT (class 558) × 2
```

**Fourth one-door-worse finding**, after `SORTENTSTABLE`, `IMAGEDEF` and
`SPATIAL_FILTER`. ⚠⚠ **And it was visible in `unmapped` the whole time** — the
morning census listed `WIPEOUT 2` at rank 281 of 280 type names. **Nobody
connected a bucket entry to a count**, which is exactly what the third column
does and why the row survived the sweep's three false findings.

⚠ **A wipeout is a MASK**: it hides what is beneath it. So the two that go missing
do not leave a gap — **they leave detail showing that the drawing hid**, which is
the wrong-not-absent category again, and it is why this row was worth the sweep.

⚠⚠ **It should be cheap.** §7.6a established this morning that a DXF `WIPEOUT`
*is* an `IMAGE` — same subclass, same codes, `13`/`23` always `1 × 1` — and
`dxfImport`'s case already exists to copy the semantics from. **The DWG side is
§20.4.80's structure under a class code, which is the shape `SPATIAL_FILTER` and
`SORTENTSTABLE` both took.**

### ⛔⛔ THE SWEEP'S FIRST RUN PRODUCED A FALSE "BOTH BROKEN"

It reported `solid  2 · 0 · 0`. **A DXF `SOLID` becomes a HATCH in Draft** —
`makeHatchFields` with pattern `"SOLID"` — and Draft's own `solid` is a 3D
boolean result, an unrelated thing. **The defect was in the table's DXF-to-Draft
map, not in either importer**, and correcting it also fixed `hatch 19 · 21 · 21`
to `21 · 21 · 21`: the two SOLIDs were there all along.

⚠⚠ **So the sweep's verdict column is only as good as that map** — which is the
trap the sweep exists to catch, arriving in the sweep on its first run. Rows
whose mapping is not one-for-one (`text`, `dimension`, `viewport`, `point`,
`hidden`) are **marked rather than judged**: *a wrong verdict in an
authoritative-looking table is worse than an absent one.*

---

## 7f. ⛔ AN XREF ARRIVES AS AN ORDINARY BLOCK — its identity and path are dropped

```
grep -c "source:"  dwgImport.ts  0      dxfImport.ts  0
```

**Neither importer populates `BlockDefinition.source`**, so a reference imported
from either format is **indistinguishable from a block the drafter drew.** The
DXF states both facts plainly on the `BLOCK` record — `70 = 12` (xref + overlay)
and group `1` carrying the path — and **neither is read.**

⚠⚠ **Both doors, not one.** Unlike §7b, §7c and §7d there is no asymmetry to
point at: `XrefSource` is populated only by Draft's own ATTACH command, so the
type is exercised entirely by drawings authored in Draft.

### ⚠⚠ HALF FIXED: the DXF door carries both facts; the DWG door carries a CONTRADICTION

**DXF — done and verified.** Group `70` bit 4 and bit 8, plus the path from group
`1`:

```
basement_v1.dxf   1 reference   attach  HMI_Eames_Lounge_Chair_Tall_2D
6200-004.dxf      5 references  4 overlay, 1 attach
```

⚠ **The overlay/attach split is real, not hypothetical** — four of the five are
overlays, and an overlay does not nest when the host is itself referenced. A
drafter who overlaid a survey base precisely so it would NOT reach a consultant
gets it reaching them, **and their own drawing looks right either way.**

⛔ **DWG — NOT carried, because the record contradicts itself.**
`readDwgBlockHeader` reads §20.4.52's flag run exactly as the specification lists
it, and on `6200-004`:

| | |
|---|---|
| `Xref pname` | **reads perfectly** — all five paths match the DXF twin character for character |
| `isXref` | **`false` on all five** |
| `isXref` | **`true`** on a `*U` anonymous block **with no path at all** |

⚠⚠ **A block carrying an xref pathname and reporting `isXref = false` is
self-contradictory**, so one of the two is misread and the path is the one
corroborated by an independent file. **The flags are not trustworthy and the
overlay bit is among them.**

⚠ **So this door carries NOTHING rather than a guess.** Marking all five `attach`
would be wrong for four; marking all `overlay` would be wrong for one. **Neither
is a reading, and the harm is asymmetric** — the wrong answer sends a drawing
somewhere the drafter kept it from. *(⛔ superseded — the table above and the
section below are the live reading; this paragraph is the wrong conclusion. In
practice `dwgImport.ts` DID carry a guess: it wrote `overlay` on all of them
with `modeDefaulted: true`, which was wrong for the one attach here and for a
second one in `basement`.)*

### ✅ RESOLVED 2026-09-19 — IT WAS TWO SPARE BITS, AND THE SEARCH BELOW HAD THE ANSWER

⛔ **Everything from here to the end of this sub-section is kept as a record of
a wrong conclusion, not as a live one.** `readDwgBlockHeader` consumed two bits
a BLOCK_HEADER does not carry: §20.4.52's `64-flag`, which is §20.1's
XDictionary-missing flag under another name and had already been spent in the
prologue, and `Xdep`, which a LAYER carries and this record does not. With them
gone:

| | |
|---|---|
| `Blkisxref` set | on exactly **8** of the corpus's 239 block headers |
| non-empty `Xref pname` | on exactly the **same 8** — they disagree on none |
| `xrefOverlaid` vs the DXF | agrees on **6 of 6** references, **by name** |
| base points | **231 of 231** non-xref headers read the origin, which is what `importDxf` reads from the reference application's own DXF exports of the same three drawings |

⛔⛔ **AND THE IMPORTER NOW USES IT — 2026-09-19, LATER THE SAME DAY.** Reading
the bit and USING it were two changes, and for part of that day only the first
had happened: `dwgImport.ts` went on writing `mode: "overlay"` with
`modeDefaulted: true` on every reference while `xrefOverlaid` sat correct beside
it. Measured then, through the shipping importer rather than the block-header
reader: **all 8 references read `overlay`, and 2 of the 6 the DXF twins can
speak for were really attaches** — `X-A200-PLAN-FENWICK` and
`HMI_Eames_Lounge_Chair_Tall_2D`, both LOADED. ⚠ An attach shown as an overlay
HIDES the references it nests, so the drawing looks simpler than it is. That is
the quiet direction, which is why the default pointed there; it is not a guess
in either direction now, and `xrefModeAssumed` is 0 on both doors.

⚠ Pinned in `src/io/convert/dwgBlockHeaderAlignment.test.ts`, which drives the
shipping reader, and — for the WIRING, which that file cannot see — in
`src/io/dwgImport.test.ts`. **Nothing did before.** `dwgTableObjects.test.ts` decodes these
same 231 objects correctly and re-encodes them byte for byte, and recorded the
disagreement in a comment — but it uses its own decoder and says so, so it
stayed green for as long as the reader was wrong.

⚠⚠ **The search below reached the right answer and threw it out on a bad
metric.** It scored candidates on base-point DISTINCTNESS and rejected the
collapse to the origin as *"the vacuity trap"*. **The base points really are all
the origin** — 253 of 253 BLOCKs across the three DXF twins — so distinctness was
measuring the correct answer as a failure. *A metric is only a metric if the
right answer scores well on it, and nothing here had established that.*

⚠ **The seventh constraint was itself a misreading**, and §9.7 of this same
document already says so in almost these words: `_ARCHTICK`'s `32.502, 1` agreed
in two files because both were read by the same misaligned reader, and *"the
twin says `0, 0`"*. **The refutation and the argument that depends on it are
both in this file.** Which of them was written first is not recorded here, and
that is the point: *a retraction does not find the places that already cited the
claim.*

### ⛔⛔ AND `status` WAS A SECOND FIELD, SETTLED SEPARATELY — 2026-09-20

⚠⚠ **`mode` and `status` were never the same question, and only `mode` got
asked.** The correction above left `dwgImport.ts` writing
`status: loaded ? "loaded" : "unresolved"` — a line that rode in with the first
version of that importer and was re-read by nobody, **because the day's work was
named after the overlay bit.**

**The bit is read correctly. The WORD it was mapped onto is wrong**, and the
LAYER TABLE is what shows it:

| reference | `Loaded Bit` | xref-dependent layers it contributed |
|---|---|---|
| `X-A200-PLAN-FENWICK` | loaded | **135** |
| `X-4000-001 MASONRY` | **NOT** | **93** |
| `X-3000-002 SLABS4` | **NOT** | **85** |
| `X-3500-001 RE` | **NOT** | **83** |
| `X-DETAIL-PLAN-FENWICK` | **NOT** | **78** |
| `basement`'s three | loaded | 6 each |

⚠⚠ **A reference contributing 78 dependent layers WAS FOUND AND READ.** All 8
contributed some, so all 8 RESOLVED at save time — and resolved-but-not-loaded
is exactly an **UNLOADED** reference: symbol tables kept, geometry not drawn, *a
state the drafter chose.* ▶ Counted through both doors independently:
`importDwg` and `importDxf` split the same **474** dependent layers
85/83/93/135/78 across the same five names. **Two files, one answer.**

⛔ **`XrefStatus` has no word for that.** Its two values report on **Draft's own
read attempt** — `unresolved` is what `loadXref` writes when it could not open
the file, and `problem` carries the error for the panel to show. So the old
mapping **announced a failure that provably did not happen, on 4 of the corpus's
8 references, with `problem` empty** — the exact rendering of a read error whose
reason was lost.

⚠ **The sharpest form of it is the twin comparison.** `6200-004` exports through
both doors, and the SAME FIVE REFERENCES BY NAME came back `loaded` from the DXF
and 4-of-5 `unresolved` from the DWG. *One drawing, two readers, two answers.*

▶ **The door now writes `loaded`, matching `dxfImport`.** Neither importer opens
the referenced file, and **all 8 definitions arrive with ZERO entities from both
doors** — so an importer has no read attempt to report, and the sibling door's
value is the one that says nothing rather than something false.

⚠⚠ **THE UNLOADED FACT IS SET ASIDE, NOT DISPROVED.** It is real and measured.
Carrying it needs a THIRD `XrefStatus` value, which reaches the Xrefs panel, the
catalog in every language, and `amdr.ts`'s **persisted** schema — larger than
this field and not done here. `dwgBlockHeaderAlignment.test.ts` pins the bit's
4/4 split by name **so the measurement fails when it stops being true rather
than sitting in this paragraph**, and whoever adds that value wants the table
above.

⛔ **The 4/4 split anti-correlates with `xrefOverlaid` 8 for 8, and that is NOT
a fact about the format.** Only `6200-004` supplies any contrast — four overlays
unloaded, one attach loaded — so it is one office's habit of unloading its
overlays, read through a corpus too small to tell a habit from a rule. *A file
that loads an overlay is news, not a refutation.*

⚠ Pinned in `dwgBlockHeaderAlignment.test.ts` for the BIT and in
`dwgImport.test.ts` for the DOOR, the second against the DXF twin by name.
**Restoring the old mapping fails exactly those two and nothing else.**

### ⛔⛔ THE FLAG ALIGNMENT WAS SEARCHED AGAINST SEVEN CONSTRAINTS. NOTHING CLOSES. *(superseded — see above)*

The twin states the answer for every reference — **five modes, plus a `*U`
anonymous block that must NOT read as an xref** — so the search space is a
handful of bits against six stated values. **A candidate emerged at once:**

> `shift +0, xrefindex ABSENT` — **all five modes correct AND `*U` clean.**

⛔ **And it was WRONG, caught by a seventh constraint I had not included.**
Removing `xrefindex+1` raises base-point sanity from **121/127 to 127/127** — and:

| | with the "fix" | as it stands |
|---|---|---|
| base points **sane** | 127/127 | 121/127 |
| base points **DISTINCT** | **4** | **28** |
| **non-zero** | **3** | **124** |
| `_ARCHTICK` | `0, 0, 0` | `32.502, 1, …` ✅ matches §9.7's cross-file identity |

⚠⚠ **"100% sane" was the vacuity trap**: a reading that collapses every base
point to `0,0,0` passes a sanity check by producing nothing. **The metric that
mattered was DISTINCTNESS, and it fell from 28 to 4.**

⚠ Re-run with `_ARCHTICK` as a seventh constraint: **every alignment that fixes
the flags breaks the base point.** No member of this family — shift −4…+8, with
or without `xrefindex` — satisfies all seven. **So it is not a simple shift and
not a missing field.**

⚠⚠ **What survives is the contradiction itself, sharpened**: the pathname reads
character for character against an independent file while `Blkisxref` reads false
beside it. **One of the two is not what the specification says it is**, and the
path is the one an independent file corroborates.

### ⛔⛔ THE "OMITS XREF-DEPENDENT ENTRIES" RULE IS REFUTED — MEASURED

Predicted: the twin should carry **no** xref-qualified `LTYPE`, `STYLE` or
`LAYER`. Measured:

```
                       DWG                 DXF twin
basement    LAYER      18 xref-qualified    6 xref-qualified
            LTYPE       0                   0
            STYLE       1                   0
6200-004    LAYER     479                 474
            LTYPE      37                  37   ⚠ all of them
            STYLE       2                   1
```

**The DXF carries 474 xref-qualified layers and every one of the 37 linetypes.**
The rule is wrong.

### ⚠⚠ WHAT IS ACTUALLY HAPPENING — TWO SEPARATE MECHANISMS

**1. A dropped REFERENCE takes its table entries with it.** `basement.dwg` has
**three** references; its twin has **one**. The 12 layers missing from the twin
are exactly the two dropped references' — `…Classic_2D|…` and `…Ottoman_2D|…`
— while the one reference the DXF kept has all six of **its** layers. **The
entries are not omitted for being xref-dependent; they are absent because their
reference is.**

⚠⚠ **AND THE "UNLOADED AT EXPORT" EXPLANATION IS REFUTED TOO.** It predicted the
two would appear as **ordinary blocks** — a reference the exporter could not
resolve, written as something less than a reference. Measured: `basement_v1.dxf`
holds **one** `HMI_Eames` block record of any kind, `Tall_2D` with `70 = 36`.
**The other two leave no trace whatsoever** — not a reference, not a block, not
a layer.

⛔ **And the `loaded` bit cannot arbitrate**, because it sits in the **same flag
run** whose `Blkisxref` contradicts the pathname beside it. **The one field that
would answer the question is the one already known to be unreliable.**

### ⚠⚠ AND THE EVIDENCE THAT SETTLES IT IS OUTSIDE BOTH FILES — THE DATES

```
2017-04-25 18:32   6200-004 GUEST ROOM.dwg
2025-07-05 13:06   Amalagtive_template.dwt
2025-07-17 15:12   basement.dwg
2025-08-09 12:29   basement_v1.dxf          ⚠ 23 days after its DWG
2026-08-13 08:04   6200-004 GUEST ROOM.dxf  ⚠⚠ NINE YEARS after its DWG
2026-08-13 08:07   Amalagtive_template.dxf  ⚠ 13 months after its DWT
```

**Every DXF postdates its DWG**, two of them enormously, **and the two 2026 files
are 2 minutes 57 seconds apart** — one export sitting, one machine, one
afternoon.

⚠ Measured rather than taken: the 2017 timestamp surviving proves mtimes were
preserved when this corpus was copied, so **they are evidence about the files and
not about the copy.**

⚠⚠ **So the twin is not a snapshot of the same moment and never was.** It is
the reference application **opening a DWG and saving as DXF, years later, on a
machine that may not have had the referenced files.**

⚠ **HYPOTHESIS, labelled as one because two before it were refuted on this same
question:** an unresolvable reference in a live editing session contributes
nothing to an export — **absent rather than written as an ordinary block, which
is exactly what was measured.** It is consistent with everything here and
confirmable by nobody: the machine and the moment are gone.

### ⚠⚠ WHAT THIS DOES AND DOES NOT REACH

**Geometry is untouched.** 2,290 lines against 2,290; the MULTILEADER's label
including its double space; SPATIAL_FILTER's boundaries to twelve decimals; every
SORTENTSTABLE pair. **A nine-year gap did not move a coordinate**, which is the
strongest evidence the drawings are otherwise identical.

⛔ **What it reaches is references and everything downstream of them** — which is
where the caveat already sat. **The location was right and the reason was wrong:
not "the export omits", but "the export records a session that could not see
them".**

⚠ So the earlier statement was a limit *"cannot be determined from these two
files"* — and it was correct as far as it went. **The determining evidence was
never in either file.**

⚠ So the honest statement is a LIMIT rather than a mechanism: the twin holds one
reference where the DWG holds three, the two absent ones leave nothing behind,
**and the geometry still matches exactly — 2,290 lines against 2,290.** Whether
they were detached between saves or dropped by the export **cannot be determined
from these two files**, and `basement_v1.dxf`'s own `_v1` is a reason to suspect
the first.

**2. The `@ N` form is never exported at all.** `6200-004`'s five DWG-only layers
are `-XTBLK @ 16`, `A-ANNO-NOTE-DARK @ 4`, `TBLK-TEXT-252 @ 4` — **a different
naming form from the pipe**, and unlike the pipe form **none appears in the twin
under any reference.**

⚠⚠ **So the caveat is narrower and better founded than the version it replaces:**

> **The twin omits a reference the DWG carries, and the omission takes that
> reference's dependent table entries with it. Separately, layer names in the
> `NAME @ N` form never appear in the export.**

⚠ **The refuted version would have aged badly**: it said the twin is unreliable
wherever a reference is involved, which is false for 474 of 479 layers. **A
prediction that failed narrowed the caveat instead of widening it**, which is
the outcome worth having and not the one that was expected.

### ⚠ What it costs, in order of how much a drafter would care

| | |
|---|---|
| ETRANSMIT | **cannot list an imported drawing's references at all** — the report half finds zero xrefs on any DWG or DXF |
| the xref panel | shows nothing for an imported drawing; RELOAD and DETACH have nothing to act on |
| §7c's clip | now read and attached — **to a block Draft does not know is a reference** |

⚠⚠ **The last row is the sharp one.** The clip work landed an hour before this
was found, and it is correct: the boundary is right and it travels with the
reference. **But the thing it is attached to has lost the fact that it IS a
reference**, which is a smaller version of the same defect one level up.

⚠ Discovered while pricing ETRANSMIT rather than while building it — **the report
half is written and tested and finds nothing on a real file**, which is what
pricing is for. `dependencies.ts` is correct for Draft-authored drawings and is
blocked on this for imported ones.

---

## 7c. XREF CLIPPING is dropped by BOTH importers, and only the EXPORT says so

**36 of `6200-004 GUEST ROOM.dxf`'s 309 block references are clipped — 12%** —
and every one of them currently arrives showing **the whole reference where the
drawing showed part of it.**

| | |
|---|---|
| Draft can create one | ✅ `XCLIP`, and `BlockRefEntityFields.clip?: XClip` |
| DWG import reads it | ⛔ **no** — 36 `SPATIAL_FILTER` records dropped |
| DXF import reads it | ⛔ **no** — the `INSERT` case has no clip handling at all |
| DXF export writes it | ⛔ no — **but it REPORTS it**, `dxfExport.degraded.xclip` |

⚠⚠ **So the outward direction tells the truth and the inward one does not.** A
drafter sending a file out is told the clip was dropped; a drafter opening one
**sees more of the reference than the drawing contained, and nothing says so.**
An absent thing is recoverable because it is noticed — **a reference showing too
much looks entirely normal.**

### ⛔ THE BOUNDARY IS IN NEITHER SPACE — the matrix is not optional

Settled **structurally**, which is stronger than arithmetic because it cannot be
one implementation agreeing with another:

| | |
|---|---|
| ⛔ **not definition space** | `PEMKO 369DP`'s own geometry spans `x −0.3…0.0, y −0.2…0.2`. Its clip boundary is `744.01…744.26, −189.70…−189.30` — **nowhere near it.** Same for `plan`, whose boundary sits outside its own extent |
| ⛔ **not world space** | **nine** placements of `PEMKO 369DP`, at nine different insertion points, share **one** boundary. World coordinates would clip eight of them to regions their geometry does not occupy |

⚠⚠ **So it is a third space, and §20.4.94's *"inverse block transformation
matrix"* is what defines it.** A record does not carry an inverse transform
unless something needs converting — and this reader currently skips both 4×3
matrices, which makes the boundary it returns unusable as it stands.

⚠ **Blocks whose placements carry DIFFERENT boundaries are not evidence
against this** — `plan` has four, and `block.ts` says outright that *"two
references to one site plan can show two different parts of it."* **The nine that
AGREE are what carries the argument**; the ones that differ are a drafter
clipping each placement separately, which is the feature working.

### ⚠ THE CHAIN, so nobody re-derives it

```
INSERT  ──►  its extension dictionary
              └ "ACAD_FILTER" ──►  dictionary
                                     └ "SPATIAL" ──►  SPATIAL_FILTER
```

Traced in `6200-004`: `INSERT 0x5C526` → xdict `0x5C527` → `0x5C528` → filter
`0x5C529`, and the same shape on all 36.

⚠⚠ **`readDwgClasses` aside, this reader has NO dictionary support** —
`grep -c DICTIONARY src/io/convert/dwg.ts` is **0**, against 6,980 DICTIONARY
objects in the corpus. **Three hops through a type that has never been read is
the cost here**, and it is why this is not the `SORTENTSTABLE` shape: there is no
DXF-side implementation to copy, because the DXF path drops it too.

⚠ **The handles are sequential — `5C526, 5C527, 5C528, 5C529`.** Tempting, and
exactly the coincidence this document has been burned by twice. **The chain is
followed by name, or it is not followed.**

### ⚠ The record itself is simple once reached

`70` = boundary point count, `10`/`20` pairs, `210/220/230` normal, `11/21/31`
origin, `71` clip active, `72`/`73` front and back clip, then twelve `40`s
carrying the inverse transform. **A 2-point boundary is a rectangle stated as
opposite corners** — the same convention §20.4.80's image clip uses.

---

## 7b. DRAW ORDER was lost on DWG and kept on DXF — the same drawing, two answers

⚠⚠ **`dxfImport` has called `applySortTable` all along and the DWG path had no
equivalent.** So a drawing imported through one door came out stacked correctly
and through the other did not — **and a hatch drawn over its own boundary looks
like Draft's fault**, not like a door the drafter chose without knowing.

§20.4.93's SORTENTSTABLE, now read. **78 objects across the three drawings**, and
the census is what found them: they had been sitting in `unmapped` since the DWG
reader was written, one row among 280.

### ⚠ The two halves are in different streams, and the specification shouts

§20.4.93 says the sort handles are *"CODE 0, i.e. part of the main bit stream,
**not of the handle bit stream!**"* — its own exclamation mark. The ENTITY handles
are in the handle stream, and the two lists pair by INDEX.

⚠⚠ **A reader taking both from one stream would produce pairs that are
individually valid handles and collectively nonsense** — every entity given
another entity's depth, drawing a plausible picture in the wrong order.

### ⚠ Verified at the TABLE, which is the right level

`basement.dwg` against `basement_v1.dxf`:

```
DXF   330=1F   331=142F 5=26C76   331=1452 5=26C77   331=1459 5=26C78   …
DWG   owner 0x1F, 102 entries
      0x142F -> 0x26C76    0x1452 -> 0x26C77    0x1459 -> 0x26C78    …
```

**Owner and every pair identical.** ⚠ The comparison is made at the table and not
at the resulting order **because the ordering function is shared** — `dwgImport`
calls `dxfImport`'s own `applySortTable` rather than reimplementing it, so the
two paths cannot drift into ordering one drawing two ways. **Comparing outputs
would have been comparing one function with itself.**

⚠ And it is why the entity sets differing (365 against 367, and dimensions 36
against 161 in the R2010 file) does not undermine the check: the tables are the
same, so anything downstream is the shared code's doing.

### ⚠⚠ The first attempt read correctly and did nothing

The dispatch went into the not-an-entity branch — reasonable, since a
SORTENTSTABLE builds no entity. **But `if (!MAPPED.has(type))` sits above it and
`continue`s first**, so the code never ran, `unmapped` still listed
SORTENTSTABLE, and **zero orders were applied.** Only counting the applied orders
showed it. **Third defect of that exact shape in one day** — the others being a
filter entry that could never match and a test asserting the wrong operation.

---

## 7a. A second loss that is neither Draft's model nor the reader's — the PLATFORM's

⚠⚠ **An `IMAGE` naming a `.tif` will import perfectly and never draw.**

Draft ships as Tauri, so the runtime is WebKitGTK — package
`webkit2gtk4.1-2.52.5`, the version the app actually links. The raster painter
decodes through `createImageBitmap`, and what that decodes was **measured in that
engine** rather than read about: an offscreen `WebKit2.WebView` on the system
`WebKit2-4.1` typelib, one real file per format.

| | |
|---|---|
| `createImageBitmap` | ✅ present — UA `AppleWebKit/605.1.15 Version/60.5` |
| PNG · JPEG · GIF · BMP · WebP | ✅ decode |
| ⛔ **TIFF** · TGA · PCX · ICO | ❌ *"Cannot decode the data"* |

**TIFF is the container failing and not a codec** — uncompressed, LZW, Deflate
and 1-bit Group 4 all fail in the run where PNG succeeds. And `.tif` is the
classic CAD raster reference: scanned drawings and aerials are what an
`IMAGEDEF` most often names.

⚠ **The defect's shape is the one §9 keeps finding: it is an ABSENCE.** The DWG
reads. The `IMAGEDEF` is found, its path resolves, the placement is placed at the
right size and angle, the frame draws where the picture belongs. Nothing fails,
nothing is counted, and no gate can see it — the picture simply never arrives,
and the placeholder that means *"still decoding"* elsewhere means *"never"* here.

⚠⚠ **What a drafter cannot do is tell that from a file that has moved**, and the
two repairs are different — find the file, versus convert it. That is a §13.2
report that needs designing, and it is deliberately not invented in
`imageHost.ts`, which today lands all failures in one cached null.

⚠ The probe is not in the tree, per the standing rule on probe files. It is
rebuildable from the description above; the method is the point, and the method
is that the claim about a shipping runtime was **measured in the shipping
runtime**, after a first draft of the same comment had asserted it from
documentation.

---

## 8. Where things are

| | |
|---|---|
| `src/io/convert/dwgBits.ts` | §2's bit codes, tested against the specification's own worked examples |
| `src/io/convert/dwg.ts` | container, object map, and every entity reader |
| `src/io/dwgImport.ts` | DWG records → Draft entities |
| `src/commands/file/mergeImport.ts` | ⚠ `mergeDwg` — the result into a Drawing, through history |
| `src/commands/file/importFormats.ts` | ⚠⚠ the DWG row, through `readDwg.ts`: **this reader, always** (no external converter since 2026-10-19) |
| `tools/dwgObjectFixture.mjs` | rebuilds the fixtures from the real drawings |
| `fixtures/dwg-*.json` | real bytes plus the DXF's own expectations |

**⚠ The fixtures are not gated by the tests that use them.** `objectBytes`
truncated every object by a byte or two for a day, and the LINE, ARC, LWPOLYLINE
and SPLINE tests passed identically before and after the correction — those
readers walk forwards and never reach the object's end. Only the string stream
reads backwards, which is the only reason it was found. If you add a
forward-reading type, its test will not tell you whether the bytes it was given
are the right bytes.

---

## 9. What this document got wrong

Eleven claims here were false. All three were about **scope** rather than about
bytes, all three came from reasoning over the part of the problem I had been
working on rather than over the whole of it, and **none of them was catchable by
any number in this document** — the totals were large and correct either way.

They are recorded because the failure mode is the useful part, and because a
document that only records what is true gives no reason to distrust it.

### 9.1 "HATCH is blocked on the class list"

**Wrong.** §20.3 names HATCH among the types with non-fixed codes **and gives it
the fixed code `0x4E` in the same table**. This drawing uses the fixed one.
§20.4.75 is an ordinary prescription, and hatches now import — 19 of 19 names and
all 183 boundary points against the twin.

⚠⚠ **The evidence that closed it was already in this repository's own test suite,
from earlier the same day**: `dwgObjectMap.test.ts` reconciles 19 hatch records
against the DXF's 19 by the fixed code. **I read the specification's sentence
about non-fixed codes, stopped, and never returned to the table above it** — and
the claim then propagated into a decision about what work to authorise.

⚠ **2026-10-18: "hatches now import" was true of their names and stated points,
not of their shapes.** The reader read each arc edge's clockwise flag and never
used it, so on this drawing **12 of the 19 hatches** — every one with a clockwise
arc edge — enclosed the wrong area: a wall hatch ezdxf gives as 266.70 came in as
170.82. Elliptical edges took their stated angles as ellipse parameters. Both are
fixed: the DXF and DWG readers now share one module for curved edges
(`src/io/hatchEdges.ts`), and `dwgImport.test.ts` compares every hatch's area with
the same record read from the DXF twin. ✅ **Spline edges too, since 2026-10-18:**
until then a spline edge was flattened through its control points rather than
along the curve, and the import did not say so. Both readers now evaluate the
curve through the same module, and a spline edge that describes no curve refuses
the hatch and is counted (`docs/formats/FORMATS.md` §4). No drawing in the private fixtures
root has a spline edge, DWG or DXF, so the check is against hand-built records
and ezdxf, not a twin.

### 9.2 "The visible geometry is done"

**Wrong by 165 records across seven types.** CIRCLE (24), ELLIPSE (8), RAY (9),
SOLID (2), VIEWPORT (4), LEADER (2) and the old-style POLYLINE (38, with 84
VERTEX children) were **all read and none mapped** when that was said.

⚠ The claim came from the types I had been working on, not from the set the
importer actually handles. It was found by **listing every unmapped type by name
before writing the next summary**, instead of trusting the previous one — which
is now the rule: *a coverage claim is a list, not a total.*

### 9.3 "VIEWPORT is mapping-only"

**Wrong.** A viewport belongs to a LAYOUT, and this importer has no layouts.
Closing it means reading LAYOUT objects for sheet names and paper sizes — real
work in a subsystem this importer does not touch, not an afternoon's mapping.

⚠ Said while correcting 10.2, which is the interesting part: **a correction made
in a hurry acquired a new estimate that was itself unmeasured.**

### 9.4 "Draft has no leader entity"

**Wrong, and it was wrong in four reports.** §8.11's leader has been a `DimType`
since long before this reader existed, with the renderer, grip editing,
stretching, plotting, the DXF export and `dxfImport.ts`'s own `LEADER` case all
handling it — **and the type's comment is the design ruling I asked for, already
made**: *"A kind of dimension rather than an entity of its own, which is what
makes it small."*

⚠⚠ **Missed by reading `DimType` through a 40-line window.** The declaration is
65 lines because of long doc comments *between* members, so the first eight of
eleven fitted and eight became "the list". `"leader"` is the ninth.

⚠ **This one propagated further than any other in this file**: a false premise
became an open design question, a ruling, a statement to the owner, and fifteen files
of a second leader entity — all reverted, none committed. **It was caught by
tripping over the real implementation while editing the DXF exporter**, not by
any check.

### 9.11 ⚠⚠ A SEEK IS A LOCATOR AND NEVER A READER — the coordinates are in there TWICE

**Every MULTILEADER carries its own geometry twice.** Searching one for a
coordinate the DXF twin states finds it at two places, and **the first hit is the
wrong one**:

```
-900 @ 3224   46 @ 3288      a RENDERED COPY, inside a graphics blob
-900 @ 5818   46 @ 5884      the real fields, in §20.4.86's order
```

⚠ **Measured across the whole set, not once**: the connection point occurs
**twice in 109 of 115 records and three times in the other 6.** It is the
format's habit, not one file's accident.

⚠⚠ **A reader that positioned itself by searching would find the copy, read
correct coordinates in the correct order, and be wrong about where they came
from.** It would pass every test writable from this corpus, ship, and then draw a
subtly wrong leader on a file whose graphics were stale or absent — **correct
values, correct order, wrong provenance, and undiagnosable from outside.**

**So the seek was used to LOCATE the geometry and never to READ it.** The
distinction is the whole finding: *finding a value proves the value is present,
not that you know which field it is.*

⚠ The same caution retired a different lead in the same hour. A grep for a
deleted signal's name found it — **in a comment saying it had been deleted**. The
check that works is the push site, not the name appearing in the file.

### 9.10 Prose beside a pinned number inherits none of its protection

Not this reader's, but the sharpest instance of a habit this document is full of.
`COMMAND_REGISTER`'s provenance block pins a catalogue figure and a test asserts
it. **Beside the pinned figure runs a narrative chain describing how the number
got there — and it had topped out five keys earlier.** Five changes moved the
figure, the test passed every time, and **nothing could see that the story next
to it had stopped being true.**

⚠⚠ **The guard was doing exactly its job.** It pins a NUMBER. A sentence sitting
beside a pinned number looks protected and is not, and the more carefully the
number is guarded the more the prose beside it is trusted.

⚠ This document has the same exposure everywhere. §3's counts are asserted in
tests; the paragraphs explaining them are not. **When a figure here moves, the
sentence under it is not automatically still true** — §9.7's *"all 127 base
points are sane"* sat under correct numbers for days.

### 9.9 The thing that mattered was never in the table I was reading

**Two defects in one evening, in the same specification, with the same shape:**

| I was reading | What decided it |
|---|---|
| §5.8's field table, which marks three names `TU` | §5.8's **opening sentence**: *"It contains a new string stream for unicode string"* |
| §20.4.52's and §20.4.84's per-object field lists | §20.2's **entity** table, which lists the R2013+ object bit those tables omit |

⚠⚠ **A field table says what the fields are, not where they live or what else is
true of the record.** Both times the table was complete and correct and I was
asking it a question it does not answer.

⚠ **And §20.3 lists `LAYOUT` in its FIXED table and again in its non-fixed
list** — as it does `HATCH`, `GROUP`, `LWPLINE`, `OLE2FRAME` and
`ACDBPLACEHOLDER`. §9.1 records being caught by exactly this with HATCH. **I was
caught by the same two lines again with LAYOUT, in a document that already
contained the answer.** *Reading §20.3's non-fixed list without checking the
fixed table above it is now the fourth "blocked" that was not.*

### 9.7 "All 127 base points are sane" — 91 were, and sane is not right

`readDwgBlockHeader` was missing §20.1's **R2013+ `Has DS binary data` bit for
OBJECTS**. §20.4's per-object tables do not list it; §20.2's entity table does.
Every AC1032 block header was therefore read one bit out from the flags onwards.

⚠⚠ **"Sane" was the whole problem.** ***A one-bit shift produces plausible small
doubles far more often than it produces `1e+300`*** — so a check whose pass
condition is *plausible* is not a check, it is a reader's impression with a
number attached, and this one held a defect through 127 witnesses. The check was
*are these plausible numbers*, and 91 of 127 passed it — because a one-bit shift produces small
plausible doubles far more often than it produces `1e+300`. **Against the DXF
twin the same drawing scores 8 of 33 without the bit and 25 of 33 with it.**

⚠⚠ **And the oracle I reached for FIRST was also wrong.** `_ARCHTICK` is an
office-library block present in two of the real drawings, and it read `32.502, 1`
in both once each file used its own version's bit — so I took two files agreeing
as proof. **The twin says `0, 0`.** Both files were being read by the same
reader, so of course they agreed. **Agreement between two readings is a
consistency check. Only the file is an oracle** — which is §1.1, written at the
top of this document, and I had to rediscover it.

⚠ 8 and 12 base points still disagree with their twins after the fix. That is a
separate, bounded defect and it is now measured rather than assumed.

✅ **CLOSED 2026-09-19, and it was not bounded at 20 — it was 227 of 231.** The
residual was two more spare bits in the same flag run, §20.4.52's `64-flag` and
`Xdep`; see §7f above. ⚠⚠ **The count that made it look small was taken with the
plausibility check this very entry condemns**: *are these numbers sane*. Of the
231, **227 were wrong and only 23 were implausible enough to look it** — the
rest were ordinary-looking doubles. *The entry that says "sane is not right"
reported its own leftover using sane.*

### 9.8 "LAYOUT is behind the class list"

**It is not, and that was half the argument for taking §5.8.** `LAYOUT` has a
FIXED §20.3 code — `0x52`, 82 — and was readable all along. `MULTILEADER` at
514 genuinely needed the class list.

⚠ §5.8's list *does* contain a row reading `502 / AcDbLayout / LAYOUT`, and I
took that for the answer. **A drawing REGISTERS a class whether or not its
objects are NUMBERED by it.** Registration and encoding are different questions,
and looking a name up in the list does not say which one was asked.

⚠⚠ **Third "it is blocked" that was not, after §9.5's two.** The class list was
still worth taking — it is the only route to MULTILEADER's 116 records, and it
is what proved this claim wrong.

### 9.5 Twice I reported a subsystem missing, and twice it existed

**LEADER and VIEWPORT are one entry, not two.** Within an hour I scoped both as
work Draft would have to have built, and both were already built:

| I said | What was there |
|---|---|
| "Draft has no leader entity; adding one is an entity-model change" | `DimType`'s ninth member, with renderer, grips, plotting, DXF export and a `LEADER` case in `dxfImport.ts` |
| "A viewport belongs to a LAYOUT and this importer has no layouts" | `Layout`, `ViewportEntityFields`, `viewportLoop`, `STANDARD_SCALES`, 506 lines of layout commands — **and `dxfImport.ts` already imports layouts**, with the `68` trap documented from two real sheets, and `mergeImport.ts` already consuming them |

⚠⚠ **Same cause both times: describing what Draft NEEDS without reading what
Draft HAS.** Scoping outward from the format is the natural direction to think in
and it is the wrong direction to *check* in — the format tells you what the work
is, and only the codebase tells you whether it is done.

⚠ **The remedy is not diligence, and saying "read more carefully" would be the
useless version of this entry.** The difference between the two cases is
concrete: the second time, the PM said *read `layout.ts` and the layout commands
FIRST, then tell me what is missing* — and that instruction, not more care, is
what produced a correct answer. **The check is a step with a name: before
scoping any mapping, open the destination type's whole declaration and grep the
DXF importer for the same record.** Both times that step alone would have
answered it.

### 9.6 "What the importer produces" — produces it for NOBODY

⚠⚠ **`importDwg` had no caller in the application.** §3 of this document has
described what the importer produces since the day it was written, and every one
of those counts was true of a function that ran in tests and nowhere else.

⚠ **Say this precisely, because the first telling of it was too strong and
travelled.** A drafter COULD open a DWG: `IMPORT_FORMATS` has always had a DWG
row, and it converts the file through an EXTERNAL program — a third-party
converter or the Bridge — and merges the resulting DXF. **The FORMAT was
reachable; this READER was not.** What failed outright was the case with no
converter installed, where a reader that could have opened the file sat unused
in the same build.

⚠⚠ **The error in the first telling is this document's own recurring one, on its
third instance in a day**: the absence of the thing I was looking for reported as
the absence of the capability. I searched for callers of `importDwg`, found
none, and did not ask whether DWG arrived by another road — **while
`mergeImport.ts`'s header, which I had read, says "A DWG comes in as DXF".**

⚠ **This document never said the reader was reachable, and that is exactly the
problem** — it never said it was not, and everybody reading it assumed the
ordinary thing. **A number in §3 is a claim about a product unless it says
otherwise.**

⚠ The sweep that finds this is *"which exports have no non-test caller"*. It is
the same shape as `startBridge` having none, which this project recorded eight
weeks ago, and it had been run twice that same day on other things. **Nobody
pointed it at `src/io/`.**

Wired on 2026-09-06 — see §8.

### What the three have in common

⚠⚠ The first three are statements about **what is left**, derived from what I
had recently been reading rather than from an enumeration. **The fourth is
about what already EXISTS**, and it is the same failure with the subject moved:
a partial read reported as a whole one.

⚠⚠ **9.5 and 9.6 are a THIRD kind, and between them they are the expensive
one.** Neither is a claim about the format or about what is left to read: both
are claims about the SURROUNDING CODEBASE, made from inside the reader without
looking up. One invented work that existed; the other let a day of finished work
sit behind a door nobody had opened. **The reader was never the risky part.**

⚠ Its family: `default:`-presence standing in for what a function returns, a
`.test.ts` filter inside a compiler-error count, and a window shorter than the
declaration it was reading. **Two of the three were caught by a check; the one
that was not is the one that cost fifteen files.** *A count is only as good as
what was excluded before counting — and a window is an exclusion.* The
reader's *byte-level* claims have held up throughout — they are checked by the
three rules in §1, and those rules do not apply to a sentence about scope.

**There is no oracle for "what remains". There is only listing it.**

## 10. Provenance

Written from the format's published specification and from the bytes of the
real drawings. Nothing was taken from `hew3d/openskp`, whose `.skp` corpus is its
documentation's evidence base.

The specification was wrong or misleading in seven places, each settled by the
files rather than by re-reading: §23.1's running totals, §23.1's section length,
§20.2's `RL` release range, §20.4.85's `Flag BS 70` label, §20.1's string-stream
arithmetic, §20.4.1's object size origin, and §20.4.47's three R2000+ unknowns.
