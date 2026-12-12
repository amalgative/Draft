# What a DWG writer must supply that the reader does not know

**Snapshot:** `HEAD bade6187`, 2026-09-18 15:31 local. The tree moved three times
while this was being written — `dwgChecksum.ts`, `dwgClassesWriter.ts` and
`dwgEntityWriter.ts` all appeared mid-survey — so every count below is dated, and
Class 1 in particular is a moving target that concurrent writer work is closing.

**Target generation:** AC1032 (R2018).

**Sources.** Everything here comes from the reader's own source, from the three
drawings on this machine, and from the format's published specification. The
drawings were written by the format owner's own application, called *the
reference application* below; it is also the program a written file must open
in.

---

## 0. Headline

| Class | Count | What it is |
|---|---:|---|
| **1. Declared, never consumed** | **72** fields with no reader anywhere, **+53** read only by tests | `dwg.ts` interfaces, 271 fields total |
| **2. Decoded, never declared** | **179** discarded bit reads, plus unread byte ranges in **6** container decoders | values the reader computes and drops without a field |
| **3. Tolerated absences and defaults** | **0** optional fields, **8** nullable, **25** flag-gated substitutions, **13** `??` fallbacks in the importer | every place the reader defaults, the writer must choose |
| **4. Structural facts never needed** | **8** groups (§4.1–4.8) | padding, CRCs, sentinels, ordering, size agreements |
| **5. Whole sections never parsed** | **11 of 14** | `AcDb:Header` among them |

**Two findings in Class 2 are of the same shape as the page checksum, and one of
them is derived here:**

- ⚠⚠ **The 108-byte R2004 system header ends in a CRC-32 that Draft has never
  read.** Standard CRC-32 (IEEE, reflected, init `0xFFFFFFFF`, final XOR
  `0xFFFFFFFF`) over the whole 108 bytes **with the CRC field itself zeroed** —
  **3 of 3 files**, exact. Four competing hypotheses scored 0 on all three.
- ⚠⚠ **The system header is written TWICE, byte-for-byte identical**, at `0x80`
  and again at `secondHeaderAddress`, and the file ends exactly 108 bytes after
  that address — **3 of 3**. `secondHeaderAddress` is parsed and read by one test
  and nothing else; the copy it points at is never looked at.

---

## How each class was verified

This section is about *verification*, not derivation. Three of the four classes
were produced by an instrument, and an instrument that has not been proved
against a known answer is a source of false orphans.

### Class 1 — the instrument was wrong, and a hand check found it

The first scan matched property **names** across the tree. That is the tool that
manufactures false orphans in both directions, and it did:

- **Under-reporting:** `styleSheet`, `hasAttributes`, `thickness`, `extrusion`,
  `elevation`, `flags`, `size`, `type` and `id` are declared on more than one
  interface, and on unrelated types all over Draft. A bare grep credits
  `DwgViewport.styleSheet` with a read that actually belongs to
  `DwgLayout.styleSheet`. **41 fields were wrongly credited this way.**
- **Over-reporting:** the name scan also counts names that appear only in prose.
  `dwgLayer.test.ts:221` is an `it("⚠⚠ xrefIndex WORKS …")` title. A grep reads
  that as a use of `DwgLayer.xrefIndex`. It is not.

So the scan was rebuilt on the TypeScript **type checker**: every property access,
element access and destructuring binding is resolved to its declaring symbol and
matched against the `PropertySignature` by file and position. Comments and strings
cannot participate, which removes the comment-density hazard entirely rather than
mitigating it.

**That version was still wrong, and a hand check is what found it.** Reading
`dwgImport.ts:1760` I saw `const { name, basePoint } = read.header;` — a live
read of `DwgBlockHeader.basePoint`, which the scan was reporting as an orphan.
`checker.getSymbolAtLocation` on a binding element's name returns the *variable*
symbol, not the property. Resolving the property off the binding pattern's type
instead removed **2 false orphans** (`DwgBlockHeader.basePoint`, `DwgLayer.name`
— the latter turned out to be a real orphan anyway, for a different reason; see
below).

**Hand-verified entries** — opened the file and read the code:

| Entry | What the hand check showed |
|---|---|
| `DwgPageHeader.checksum` | orphan confirmed (the known control) |
| `DwgBlockHeader.basePoint` | **false orphan** — fixed the instrument |
| `DwgLayer.name` | orphan confirmed, and *interestingly*: `dwgImport.ts:1688` takes the layer name from `strings.tu()` on the string stream and never looks at the parsed record's `name`. Two independent decodes of the same string, one discarded. |
| `DwgViewport.styleSheet` | orphan confirmed; the `styleSheet` read at `dwgLayout.test.ts:123` is `DwgLayout`'s |
| `DwgBlockHeader.hasAttributes` | orphan confirmed; the read at `dwgBlocks.test.ts:122` is `DwgInsert`'s |
| `DwgMText.rectHeight` | orphan confirmed; the only occurrence, `dwgMTextMarkup.test.ts:91`, is `rectHeight: 0` in a hand-built fixture — a write, not a read |
| `DwgCommonEntity.ltypeScale` | orphan at the time of the first scan; `dwgEntityWriter.ts:138` declares its **own** `ltypeScale` and the two do not connect |
| `DwgSystemHeader.gapAmount`, `DwgDataPageHeader.sectionNumber`, `DwgObjectPreamble.dataAt` | orphans confirmed — two occurrences each in the whole tree, the declaration and the assignment |

**Where this differs from the 38.** I re-derived rather than inherited, and I get
72 + 53. The gap is three things: (a) name-collision credit that the symbol
resolver withdraws — 41 fields; (b) the tree has moved, and `DwgClass.proxyFlags`
and `DwgClass.wasAZombie` left the orphan list during this survey because
`dwgClassesWriter.ts` started reading them; (c) I count "read only by a test"
separately, because a test that asserts a value is evidence the value is right but
not evidence that anything needs it.

### Class 2 — read the decoders, not the interfaces

⚠⚠ **This is the class a field sweep is structurally unable to see**, and it is
where most of the writer's work turned out to be.

Two instruments, both over the AST so that comments cannot be mistaken for code:

1. **Discarded reads.** Every `ExpressionStatement` in `dwg.ts` whose expression
   is a bare call on a bit reader — `bits.bd();`, `handles.handle();` — is a value
   pulled off the stream purely to advance the cursor. **179 of them.** These are
   not visible to any field sweep because they never become a field. The reader's
   `tsconfig.json` sets `noUnusedLocals`, so the *only* way to discard a decoded
   value in this codebase is this shape or a dropped array element — which bounds
   the search rather than leaving it open.
2. **Dropped byte ranges.** For each container decoder I listed the offsets it
   actually touches and subtracted them from the block it decrypts or
   decompresses. This is what catches `words[5..7]` and the system header's CRC.

**Verified by probing the three files**, not by reading the code twice: a probe
(scratchpad, `node --import tsx`, importing the shipped reader) dumped every
unread range from all three drawings. That is what turned "0x68 is never read"
into "0x68 is a CRC-32 and here is the formula", and what turned "the second
header address is never used" into "the header is written twice, byte-identical,
3 of 3".

### Class 3 — enumerated, then read

`??` and `||` nodes taken off the AST; optional (`?`) and `| null` members read
off the interface declarations. **The optional-field count is zero, and that is a
real finding, not a scan failure** — `dwg.ts` declares no optional interface
member at all. The substitutions are all in the reader bodies, as flag-gated
ternaries.

### Class 4 — measured against the files

Every item in Class 4 is a number I measured across all three drawings, not a rule
I read. Where a claim rests on one file or on a pattern I could not cross-check,
it says so.

---

## Class 1 — declared but never consumed

72 fields on `dwg.ts` interfaces that **nothing** reads — not production, not a
test. For a writer each one is the same question: *the reader stores this, so
something in the file carries it; what value do I put there?*

| Interface | Fields (file is `src/io/convert/dwg.ts`) |
|---|---|
| `DwgSectionRecord` | `id` :53 |
| `DwgSystemHeader` | `lastPageId` :341, `gapAmount` :343, `gapArraySize` :351 |
| `DwgPageHeader` | `checksum` :426 |
| `DwgPageEntry` | `size` :621 |
| `DwgSection` | `encrypted` :707 |
| `DwgSectionPage` | `size` :716 |
| `DwgDataPageHeader` | `type` :786, `sectionNumber` :787 |
| `DwgObjectPreamble` | `dataAt` :997 |
| `DwgArc` | `thickness` :1543, `extrusion` :1544 |
| `DwgLwPolyline` | `widths` :1576, `thickness` :1579, `extrusion` :1580 |
| `DwgSpline` | `periodic` :1651 — ⚠ since 2026-09-23 the WRITER writes it false on every spline, as all 11,879 real ones are; Draft's `SplineNurbs` has no periodic field — see §4.8 item 8 |
| `DwgMText` | `extrusion` :1913, `rectHeight` :1916 |
| `DwgInsert` | `extrusion` :2060 |
| `DwgText` | `alignment` :2140, `elevation` :2141, `oblique` :2144, `widthFactor` :2145, `thickness` :2146, `extrusion` :2147, `generation` :2148 |
| `DwgLayout` | `pageSetupName` :2274, `printerConfig` :2276, `flags` :2291 |
| `DwgVertex` | `tangent` :2584 |
| `DwgPolyline` | `thickness` :2634, `extrusion` :2636 |
| `DwgDimensionCommon` | `extrusion` :2736, `elevation` :2739, `flags` :2741, `textRotation` :2744, `horizontalDirection` :2745, `insertScale` :2746, `insertRotation` :2747, `linespacingStyle` :2749, `linespacingFactor` :2750, `insertionPoint` :2754 |
| `DwgDimension` | `extensionRotation` :2764 |
| `DwgSimpleEntity` | `elevation` :2905 |
| `DwgViewport` | `viewTarget` :2994, `viewDirection` :2995, `twistAngle` :2996, `lensLength` :2998, `circleZoom` :3000, `statusFlags` :3057, `renderMode` :3058, `styleSheet` :3059 |
| `DwgLeader` | `origin` :3166, `extrusion` :3167, `xDirection` :3168 |
| `DwgSpatialFilter` | `clipBoundTransform` :3253 |
| `DwgImage` | `displayProps` :3425, `brightness` :3431, `contrast` :3432, `fade` :3433, `clipInside` :3435 |
| `DwgBlockHeader` | `anonymous` :3840, `hasAttributes` :3841, `isXref` :3842, `xrefOverlaid` :3843, `flagsAt` :3862 — ⚠ since 2026-09-23 the WRITER sources `anonymous` (an imported `*U…` name) and sets `hasAttributes` exactly when the header owns an ATTDEF (37 of 37 real headers set, 290 of 290 clear); `isXref` is refused, so xrefs are not written — see §4.8 items 5–7 |
| `DwgHatchPath` | `flag` :4052 — ⚠ since 2026-09-23 the WRITER writes 1 on every path |
| `DwgHatch` | `associative` :4065, `gradient` :4066, `elevation` :4067, `patternType` :4070 — ⚠ since 2026-09-23 the WRITER writes non-associative, no gradient, elevation 0, and pattern type 1 or 2 by where the pattern is defined — see §4.8 item 8 |

### What a writer has to decide

The list separates into three writer problems, and they are not equally hard.

**(a) Geometry defaults that are almost always constant — cheap, and knowable.**
`thickness`, `extrusion`, `elevation` appear on seven interfaces. Every one is a
DXF group with a documented default (`thickness` 0, `extrusion` `[0,0,1]`,
`elevation` 0), and **they are omitted from the stream entirely when the entity's
flag bit says so** — see Class 3. The writer's decision is not *what value* but
*whether to set the flag and omit, or clear it and write*. The reference
application's own choice is measurable per entity in the three files.

⚠⚠ **2026-09-23: the DEFAULT half is measurable and the other half is not.**
`exportDwg` writes all three as defaults on every record, and until today it did
so with nothing said when a drafter's object had a real thickness, elevation or
tilted plane. It now REPORTS them — `entityThickness`, `entityPlane` — rather
than writing them, because every entity in the corpus is flat (`extrusion`
exactly `(0,0,1)` on 13,279, `elevation` 0 on 3,717), so no real file's spelling
of a non-default value exists to copy, and `importDwg` reads none of the three
back. **The witness that would close it is one real drawing with a thickened or
tilted entity**; `dwgEntityPlaneWitness.test.ts` is already the tripwire for it.

⚠ **The same day, two common-data fields went from constant to carried:**
§20.4.1's invisibility `BS` now carries `Entity.hidden` (1 — the raw value on
2,289 real `basement.dwg` entities that `writeDwgCommon` already re-encodes bit
for bit), and §2.11's `ENC` carries an object's own transparency behind flag
`0x2000` (the `0x2000` + `BL` shape re-encoded bit for bit on 1,008 real ByBlock
entities; ⚠ **a VALUE word — `0x020000xx` — occurs on none of them**, so a
literal transparency is the spec's form and DXF's group-440 word, not a
measured DWG one).

**(b) Values with no default at all — the writer must have a source.**
`DwgText.alignment`, `oblique`, `widthFactor`, `generation` (⚠ sourced since
2026-09-23 by `exportDwg`'s TEXT: the anchor, the style's two, and 0); the whole of
`DwgDimensionCommon`'s ten; `DwgViewport`'s eight; `DwgImage`'s
brightness/contrast/fade; `DwgLayout.pageSetupName` and `printerConfig`. Draft's
own entity model does not carry most of these, so the writer either invents
plausible values or refuses the type. **Knowable from the three files: yes, as
*a* set of values the reference application accepts — `basement.dwg` alone
carries 84 dimension fields and 5 viewports. Not knowable: which of them it
*validates* against each other.**

**(c) Container fields that must agree with something else — not free choices.**
`DwgPageEntry.size`, `DwgSectionPage.size`, `DwgDataPageHeader.sectionNumber` and
`type`, `DwgSystemHeader.lastPageId`/`gapAmount`/`gapArraySize`,
`DwgSection.encrypted`. These are cross-references, and getting one wrong is the
failure mode with no symptom. See Class 4.

### The 53 read only by tests

Not listed in full here; they are in the same interfaces. The distinction matters
for one reason: **a test that asserts a parsed value proves the reader's decode,
and proves nothing about what a writer should emit.** `DwgLayout` has seven of
them (`paperSize`, `paperWidth`, `paperHeight`, `tabOrder`, `paperUnits`,
`plotRotation`, `styleSheet`); `DwgLeader` six; `DwgLayer` five (including `name`,
`values` and `xrefIndex`); `DwgSystemHeader` six, including `secondHeaderAddress`,
which Class 4 shows is load-bearing in a way no test knows about.

---

## Class 2 — decoded but never declared

### 2.1 The system header's CRC-32 — ⚠⚠ derived here, 3/3

`readDwgSystemHeader` at `src/io/convert/dwg.ts:360` decrypts **108 bytes**
(`SYSTEM_HEADER_LENGTH = 0x6c`) and returns eleven fields. The offsets it never
touches, with what all three files hold:

| Offset | basement | GUEST ROOM | template | the specification | Read? |
|---|---|---|---|---|---|
| `0x0C` | 0 | 0 | 0 | `0x00` | no |
| `0x10` | 108 | 108 | 108 | `0x6c` — the header's own length | no |
| `0x14` | 4 | 4 | 4 | `0x04` | no |
| `0x18` | 0 | 0 | 0 | root tree node gap | no |
| `0x1C` | 0 | 0 | 0 | lowermost left tree node gap | no |
| `0x20` | 0 | 0 | 0 | lowermost right tree node gap | no |
| `0x24` | 1 | 1 | 1 | unknown (1) | no |
| `0x44` | 32 | 32 | 32 | `0x20` | no |
| `0x48` | 128 | 128 | 128 | `0x80` | no |
| `0x4C` | 64 | 64 | 64 | `0x40` | no |
| `0x58` | 0 | 0 | 0 | high half of the `0x54` u64 | consumed by `u64`, never separable |
| **`0x68`** | `0x497ab5ad` | `0x716ca9cd` | `0x0cc406e5` | **CRC-32** | **no** |

**The answer for `0x68`, measured:**

```
crc32(header, init 0xFFFFFFFF, poly 0xEDB88320 reflected, final XOR 0xFFFFFFFF)
  over all 108 decrypted bytes, with the four bytes at 0x68 set to zero
```

**3 of 3 exact.** Four competing hypotheses — CRC over `0..0x68` only, unseeded,
unseeded with no final XOR, and unseeded over the zeroed header — scored **0 on
every file**, which is what makes this a measurement rather than a fit.

⚠⚠ **The implementation is already in the tree, and was not written for this.**
`src/io/zipStore.ts:66` exports exactly this CRC-32 for ZIP local headers, and its
test pins the standard check value `crc32("123456789") === 0xCBF43926`. Re-run
against the three drawings through **that** function rather than my own:
`0x497AB5AD`, `0x716CA9CD`, `0x0CC406E5` — **3 of 3, the stored values.** That is
the confirmation that matters: the formula and the pinned-and-tested
implementation are not the same code.

⚠ It is then **obfuscated with the same LCG keystream as the rest of the header**,
so a writer computes the CRC on the plaintext and XORs afterwards.

**What a writer must decide:** nothing. Every unread field above is a constant or
a zero in all three files, and the CRC is now derived. **The gap-tree fields at
`0x18`–`0x20` are zero only because none of the three files contains a gap**
(`negatives = 0` in all three page maps), so their non-zero form is **not knowable
from these files**. A writer that never emits a gap never needs them.

### 2.2 The data-page header's three dropped words

`readDwgDataPageHeader` at `dwg.ts:820` decrypts **eight** 32-bit words and
returns **five**. Words 5, 6 and 7 appear in no interface — the class no field
sweep can see, and the one already established:

- **word 5** — zero in **512/512** data pages measured. High half of a 64-bit
  `startOffset`; the reader truncates to 32 bits. Correct for any file under 4 GB.
  My own probe re-measured it independently: **0 in all 512.**
- **word 6** — header checksum, `adler(dataChecksum, header with word 6 zeroed)`.
- **word 7** — data checksum, `adler(0, payload)`.

⚠⚠ The two are **chained** — word 7 seeds word 6. Both orders produce plausible
32-bit values; only one is accepted. Already derived and implemented in
`src/io/convert/dwgChecksum.ts`; **`DwgPageHeader.checksum` is still read by
nothing**, because `dwgChecksum.ts` recomputes rather than consuming the field.

### 2.3 The file header's unread 100 bytes

`readDwgHeader` (`dwg.ts:178`) reads bytes `0x00–0x05`, `0x0B`, `0x0D–0x10`,
`0x13–0x14`, `0x18–0x1B`. For an R2004+ file **everything from `0x1C` to `0x7F`
is untouched**, and it is not empty:

| Offset | basement | GUEST ROOM | template | Read? |
|---|---|---|---|---|
| `0x0C` | 3 | 3 | 3 | no |
| `0x11`, `0x12` | `0x21`, `0x00` | `0x1F`, `0x69` | `0x21`, `0x00` | no |
| `0x15`–`0x17` | `00 00 00` | `00 1F 69` | `00 00 00` | no (R2004+) |
| `0x20` | `0x120` | `0x120` | `0x120` | no |
| `0x24` | 0 | 0 | 0 | no |
| `0x28` | `0x80` | `0x80` | `0x80` | no |
| `0x2C` | `0x0DE0` | `0x7DE0` | `0x09E0` | no |
| `0x30` | `0x1100` | `0x8100` | `0x0D00` | no |
| `0x34` | `0x203` | `0x2` | `0x202` | no |
| `0x38`, `0x3C`, `0x40` | `0x1AB`, `0x179`, `0x179` | 0, 0, 0 | `0x1AB`, `0x179`, `0x179` | no |
| `0x44`–`0x7F` | all zero | all zero | all zero | no |

**What a writer must decide:** `0x20`/`0x28` are constants across all three. `0x2C`
and `0x30` **vary with the file and are addresses** — they must point at something
the writer produced. `0x34`–`0x40` are zero in the AC1024 file and non-zero in
both AC1032 files, so they are version-gated. **Knowable from these files: the
constants yes, the addresses' *meaning* no** — I can see the values but not what
they point at, and guessing an address field is the failure mode with no symptom.
The specification's file-header table names them; that is where the answer is.

### 2.4 The section map's dropped fields

`readDwgSectionMap` (`dwg.ts:738`) decompresses the map and reads `count` from
offset 0 of a **20-byte** header, then five fields of each **96-byte**
description.

**Section Info header, bytes 4–19 — never read, identical in all three files:**

```
0e 00 00 00  02 00 00 00  00 74 00 00  00 00 00 00  0e 00 00 00
 ^count=14    ^0x04=2      ^0x08=0x7400 ^0x0C=0      ^0x10=14
```

`0x10` repeats the description count; `0x08` is `0x7400`, the same 29,696 that
appears as `maxPageSize` on every compressed section.

**Per description — two unread 32-bit fields:**

- `+0x10` — **1** in every description of all three files.
- `+0x18` — ⚠ **the Section Id, and it is not constant.** In all three files the
  ids run **13 down to 1 in order of appearance**, with the nameless first
  description taking **0**. A writer must assign these, and the reader has never
  looked at one.

| basement | id | | GUEST ROOM | id |
|---|---:|---|---|---:|
| *(nameless, 0 pages)* | 0 | | *(nameless, 0 pages)* | 0 |
| `AcDb:AcDsPrototype_1b` | 13 | | `AcDb:FileDepList` | 13 |
| `AcDb:AppInfoHistory` | 12 | | `AcDb:AppInfoHistory` | 12 |
| `AcDb:AppInfo` | 11 | | `AcDb:AppInfo` | 11 |
| `AcDb:Preview` | 10 | | `AcDb:Preview` | 10 |
| `AcDb:SummaryInfo` | 9 | | `AcDb:SummaryInfo` | 9 |
| `AcDb:RevHistory` | 8 | | `AcDb:RevHistory` | 8 |
| `AcDb:AcDbObjects` | 7 | | `AcDb:AcDbObjects` | 7 |
| `AcDb:ObjFreeSpace` | 6 | | `AcDb:ObjFreeSpace` | 6 |
| `AcDb:Template` | 5 | | `AcDb:Template` | 5 |
| `AcDb:Handles` | 4 | | `AcDb:Handles` | 4 |
| `AcDb:Classes` | 3 | | `AcDb:Classes` | 3 |
| `AcDb:AuxHeader` | 2 | | `AcDb:AuxHeader` | 2 |
| `AcDb:Header` | 1 | | `AcDb:Header` | 1 |

⚠ **The nameless, zero-page, zero-size first description is itself a structural
fact** — 14 descriptions where only 13 are sections. Nothing in the reader
mentions it, and a writer that emits 13 produces a map other readers count
differently.

### 2.5 The page map's gap rows

`readDwgPageMap` (`dwg.ts:649`) skips 16 bytes after a negative page number —
§4.4's Parent / Left / Right / `0x00`. **Decoded over, never returned.**

⚠ **Not knowable from these files: zero gaps in all three.** A writer that emits a
gap has no sample to check against, and a writer that never emits one never needs
the fields. That is an argument for the writer producing gapless files.

### 2.6 The classes section's header and trailer

`readDwgClasses` (`dwg.ts:1068`) discards, in order: three `RL`s (data size in
bytes, a value zero in all three files that §5.8 does not list, and total size in
bits), and a `B`. It checks the **opening** 16-byte sentinel and then never looks
at the end of the section again.

**Measured — the trailer that nothing reads:**

```
… class data … | 2-byte CRC | 16-byte end sentinel | 8 zero bytes
```

- **End sentinel = the opening sentinel with every byte inverted.** `8d a1 c4 b8
  c4 a9 f8 c5 c0 dc f4 5f e7 cf b6 8a` → `72 5e 3b 47 3b 56 07 3a 3f 23 0b a0 18
  30 49 75`. Verified byte by byte, identical in all three files.
- **CRC is 2 bytes.** basement `e6 ae`, template `bc 1a`, GUEST ROOM `6d 3b`. The
  basement and template files agree on the **six** bytes preceding and differ only
  in the final two — a 2-byte CRC explains that; a 4-byte one would require a
  1-in-65,536 coincidence. ⚠ Supported by one comparison pair; stated as measured,
  not as certain.
- **8 zero bytes follow the end sentinel, inside the section's declared size.**

`AcDb:Header` carries the same shape: opening sentinel `cf 7b 1f 23 fd de 38 a9 5f
7c 68 b8 4e 6d 33 5f`, closing sentinel its exact inverse, identical in all three.

### 2.7 The object map's per-section CRC — ⚠ NOT derived

`readDwgObjectMap` (`dwg.ts:945`) steps `at = end + 2; // the section, then its
CRC`. The two bytes are never read and never verified. **No DWG code anywhere in
the tree computes a CRC of any kind.**

⚠ Draft *does* ship a CRC-32 — `src/io/zipStore.ts:66`, for ZIP local headers. It
is the wrong width for this field, but it is what 2.1 was cross-checked against,
and a note to self: **the next instrument may already be installed.**

I tried to derive it as the page checksum was derived, and **failed**:

> 576 combinations — 3 byte ranges × 6 polynomials (`0x8005`, `0x1021`, `0xA001`,
> `0x8408`, `0xC002`, `0x3D65`) × 4 seeds × reflect-in × reflect-out × final-XOR,
> read big-endian and little-endian — against basement's 18 object-map sections.
> **0 hits.** A narrower 9-variant sweep of the named CRC-16s over all three files:
> **0 of 67 sections.**

⚠ **This is a negative I am not fully entitled to.** I varied the *algorithm* and
held the *byte range* nearly fixed; the range is the other unknown, and the
compression work already showed that when a sweep fails on this format it is
usually because the missing part is a special case rather than a parameter. **The
answer is in the specification's own definition of the CRC, and that is where it
should be taken from rather than fitted.** Flagged as open, not as unknowable.

### 2.8 The 179 discarded bit reads

Every one of these is a field the reader consumes to advance the cursor and drops.
For a writer **each is a value that must be produced in exactly this position** —
they are not optional, and the reader's own comment on the line is usually the only
record of what it is.

Grouped by the function that drops them (`src/io/convert/dwg.ts`):

| Function | Dropped | The load-bearing ones |
|---|---:|---|
| `readDwgClasses` :1068 | 9 | 3 `RL` header fields + `B`; per row: objects-created count, DWG version, maintenance version, 2 unknowns |
| `readDwgObjectPreamble` :1208 | 1 | :1223 handle-stream size `MC` — **must equal the real handle stream** |
| `readDwgCommonEntity` :1403 | 7 | :1408 object size `MS`, :1409 handle-stream `MC`, :1431 proxy graphics handle, :1432/:1440 graphics byte runs, :1464 R2013+ DS-binary bit, :1473 R2007+ shadow flags |
| `readDwgLwPolyline` :1593 | 1 | :1633 vertex ids |
| `readDwgSpline` :1681 | 3 | :1733 fit tolerance, :1741 knot tolerance, :1742 control tolerance |
| `readDwgMText` :1933 | 2 | :1953/:1954 extents height and width — *undocumented, and not in DXF*, so **not derivable from the twin** |
| `readDwgEntityHandles` :2006 | 7 | :2025 owner, :2026 reactors, :2046 colour book, :2048 linetype, :2049 material, :2050 plotstyle, :2051 visual styles |
| `readDwgAttribute` :2224 | 4 | :2237 version byte, :2249 field length (§20.4.4 calls it unused), :2251 R2007+ lock position, :2252 §20.4.5 second version byte |
| `readDwgLayout` :2346 | **36** | the whole embedded PLOTSETTINGS: margins ×4, plot origin, plot type, window min/max, real-world and drawing units, scale type and factor, paper image origin, three shade-plot fields, UCS origin/x/y, insertion point, elevation, ortho view type, extmin/extmax, 5 handles, and :2452's R2004+ **viewport count** |
| `readDwgBlockControl` :2528 | 9 | preamble, NULL owner, reactors, xdic, and one handle per entry |
| `readDwgVertex` :2601 | 1 | :2622 vertex id |
| `readDwgDimension` :2786 | 4 | :2804 version byte, :2820 unknown R2007+ bit, :2821/:2822 flip-arrow bits |
| `readDwgViewport` :3071 | **20** | front/back clip Z, snap angle/base/spacing, grid spacing and major, UCS origin/x/y/elevation/ortho, the two UCS bits, shade-plot mode, default lighting on/type, brightness, contrast, ambient colour |
| `readDwgLeader` :3184 | 3 | :3193 §20.4.47's *"always seems to be 0"*, :3203 block-insertion offset, :3204 endpoint projection |
| `readDwgMLeader` :3317 | 14 | content-valid bit, an undocumented bit *conventionally written true*, directions, leader/segment/line indices, break info, :3381 a **measured bit not in §20.4.86's list**, attachment direction |
| `readDwgImage` :3475 | 1 | :3485 class version — *"writers disagree about it"* |
| `readDwgSpatialFilter` :3548 | 10 | preamble, extrusion, clip bound origin, front/back clip distances |
| `readDwgDictionary` :3668 | 7 | preamble, :3699 cloning flag (281), :3700 hard-owner flag (280) |
| `readDwgSortEntsTable` :3768 | 5 | preamble only |
| `readDwgBlockHeader` :3882 | 10 | preamble, :3932 the 64 bit of group 70, :3933 **xrefindex + 1**, :3934 Xdep, :3941 owned object count |
| `readDwgHatch` :4114 | 18 | the entire gradient record (angle, shift, single-colour, tint, RGB, ignored colour byte), extrusion, spline path periodic flag and fit points and tangents, double-hatch bit, pixel size, seed points, :4287 the **gradient name** |
| `readDwgLayer` :4388 | 7 | preamble, :4460 the 64 bit of group 70, :4483 `bits7()` — *unnamed* (⛔ 2026-09-24: `Values`' high byte; `bits7()` no longer called) |

⚠⚠ **Four of these are not "extra detail", they are the file's skeleton, and they
recur in nine functions:** `bits.ms()` (the object's own byte length), `bits.mc()`
(the handle stream's bit length), the handle-stream handles, and the
`bits.rc()` graphics byte runs. A writer that gets any of them wrong by one
produces an object every reader locates and then decodes into something else —
which is exactly the one-byte error the string-stream work already hit once.

---

## Class 3 — tolerated absences and defaults

### 3.1 There are no optional fields

**0 of 271** `dwg.ts` interface members are declared optional. Eight are nullable:
`DwgHeader.release`, `.maintenance`, `.codepage`, `.previewOffset`,
`.securityFlags`, `.sections`; `DwgCommonEntity.rgb`; `DwgLayout.paperSpaceBlock`.

Each null is a writer decision with a real fork:

- `DwgHeader.maintenance` — `0x00` in both AC1032 files, `0xCD` in the AC1024 one.
  Its own doc says *"writers disagree about it"*. **A writer must pick a byte.**
- `DwgHeader.codepage` — the reader maps `0` to null, on the stated ground that
  *"the format has no index zero"*. All three files hold **30**.
- `DwgHeader.securityFlags` — `0` in all three. Writing anything else claims
  encryption the writer cannot perform.
- `DwgCommonEntity.rgb` — null means "use the ACI index". A writer must decide,
  per entity, which of the two colour routes it takes, and `dwgEntityColour`
  (`dwg.ts:1313`) shows they are not equivalent: index 256 and 0 are
  BYLAYER/BYBLOCK sentinels, not colours.

  ⛔ **2026-09-23: the READER treated them as equivalent, and a writer must
  not.** `dwgImport` left the field absent for both — which is ByLayer — so
  every ByBlock part of an imported block drew through its own layer; it now
  sets `ByBlock` for colour 0 and lineweight 30, and gives an INSERT its own
  ink, which it never read at all. ⚠ On the WRITE side the entity's colour,
  lineweight and linetype still go out ByLayer and are counted
  (`entityColor`, `entityLineweight`, `entityLinetype`), ByBlock included — so a
  ByBlock part of a Draft-written block is ByLayer in other programs until the
  writer carries the sentinel. ⚠ The writer's `blockLayerZero` count ("the DWG
  reads a layer-0 object in a block through the reference's layer; Draft does
  not") was REMOVED the same day: Draft now applies that rule itself, so the
  file and the screen agree and there was nothing left to report.

### 3.2 The flag-gated substitutions — 25 of them

⚠⚠ **This is the sharp end of "a reader that defaults is a writer that must
choose."** In every case below the reader substitutes a value *because a flag bit
said the field is absent*. A writer has **two legal encodings of the same drawing**
and must pick one:

| Site | Gate | Substituted | The writer's fork |
|---|---|---|---|
| `dwg.ts:1603` | LWPOLYLINE flag bit 4 | constWidth `0` | set the bit and write 0.0, or clear it and omit |
| :1604 | bit 8 | elevation `0` | same |
| :1605 | bit 2 | thickness `0` | same |
| :1606 | bit 1 | extrusion `[0,0,1]` | same |
| :1609/:1610/:1611 | bits 16 / 1024 / 32 | bulge, vertex-id and width counts `0` | the count and the array must agree |
| :1949 | `r2007Plus` | MTEXT rectHeight `0` | version-gated, not a choice |
| :1962 | string stream present | text from `bits.tu()` | ⚠ **whether the object HAS a string stream is itself a writer decision** — and it changes the bit at `endbit − 1` |
| :2122 | INSERT `hasAttributes` | ownedCount `0` | flag and count must agree |
| :2168 | TEXT flags bit 0x01 | elevation `0` | |
| :2175/:2176 | bits 0x04 / 0x08 | oblique `0`, rotation `0` | |
| **:2178** | **bit 0x10** | **widthFactor `1`** | ⚠ the one default that is **not zero** |
| :2180/:2181/:2182 | bits 0x20/0x40/0x80 | generation, hAlign, vAlign `0` | |
| :2246 | `r2018Plus` | attributeType `1` | ⚠ **R2018 is the target generation, so this branch is always taken** |
| :2264 | ATTDEF vs ATTRIB | prompt `""` | |
| :2615 | short VERTEX | startWidth/endWidth/bulge/tangent `0` | |
| :2831 | LINEAR vs ALIGNED | rotation `0` | ALIGNED must not carry the field |
| :2834 / :3154 / :3405 | no string stream | userText / styleSheet / text `""` | |
| :3502 | `r2010Plus` | IMAGE clipInside `false` | |

⚠ **The flag and the value must agree, and only one direction is observable.** A
writer that sets "omitted" and also writes the value produces a file that decodes
one field early from there on. A writer that clears the flag and omits produces
the same. Neither shows up as a wrong number — both show up as a wrong drawing.

### 3.3 The importer's fallbacks

Thirteen `??` in `dwgImport.ts`, and two are writer-relevant rather than
defensive:

- `:1730` and `:2450` — `linetypeByName(lt)?.name ?? lt`. Draft knows eight
  linetypes; a drawing may name `HIDDEN2`. **On the way out, the writer needs the
  inverse, and it does not exist**: a Draft linetype name that other programs do
  not know has to be written as an LTYPE record the writer also has to synthesise.
- `:595` — `polyline.bulges[i] ?? 0`. The bulge array is allowed to be shorter
  than the vertex list on the way in. **A writer cannot do that**: the count field
  is explicit (`dwg.ts:1609`) and must match.

### 3.4 `?? 0` on out-of-range reads

`readDwgPageHeader` (:469–:473) and `readDwgSystemHeader` (:374–:375) both wrap
every field as `r.u32(at) ?? 0` — the `Reader` returns null past the end, and the
decoder substitutes zero. **This is reader tolerance with no writer counterpart,
and it is worth naming because it hides a class of corruption:** a truncated page
header reads as five zeroes and a `type` of 0, which fails the type check, which
is the only reason it is safe today.

---

## Class 4 — structural facts the reader never needed

Each measured across all three drawings. These appear as no field anywhere.

### 4.1 Pages are padded to a 32-byte boundary — **512/512**

`|size|` from the page map, minus the 32-byte data-page header, minus
`compressedSize`, takes **every value from 0 to 31** across the three files, and
**every page size is a multiple of 32** (109/109, 312/312, 97/97). The reader never
notices because it slices by `compressedSize`.

**A writer must pad every page up to the next multiple of 32.** What the padding
bytes contain is not established — I measured the lengths, not the contents.

System pages carry larger slack: the page-map and section-map pages in basement
run 51 and 2,441 bytes past their compressed payload, still on a 32-byte multiple.
**A writer may over-allocate a system page and the reference application
accepts it** — or these two are special; one file cannot tell the two apart, and
all three show the same shape, so this is *consistent with* rather than *proof
of* free over-allocation.

### 4.2 The file ends with a second copy of the system header — **3/3**

```
fileLength == secondHeaderAddress + 108      // exact, all three
bytes[0x80 .. 0x80+108] == bytes[secondHeaderAddress .. +108]   // byte-identical, all three
```

`DwgSystemHeader.secondHeaderAddress` is read by **one test** and nothing else, and
the 108 bytes it points at are never examined. **A writer must emit the header
twice and keep the two identical, including the CRC-32 at `0x68` and the LCG
obfuscation.**

### 4.3 The page table over-runs the file, by design

`sum(|size|)` over the page map equals `lastPageEndAddress` **exactly** in all
three — and that number is **past the end of the file** by 2,313 / 4,411 / 2,183
bytes. It is always the **last page** that over-runs; every other page ends exactly
where the next begins (gaps = 0, all three).

So: **the final page's declared size is padding the real files do not hold.** A
writer must declare a size it does not emit, and stop the file at the end of the
second header copy. ⚠ Draft's own `DwgSystemHeader` doc calls this *"not a
bound"* and *"reads past the end of the file"* — correct as far as it goes, and
this is what it is.

### 4.4 Objects lie exactly end to end, and every one carries a 2-byte CRC — **38,004/38,004**

Measured: for every object, `next.offset − this.offset − (header bytes + MS size)`
is **exactly 2**, in all three files, with no other value.

Stronger: a **blind forward walk** with stride `ceil((MS+MC bits)/8) + size + 2`,
using no object map at all, recovers **10,094 / 21,341 / 6,569** objects — every
one landing on a map offset, ending exactly on the section's last byte.

⚠⚠ **This refutes the reader's own headline claim.** `dwg.ts:929` says *"Objects do
not lie end to end, so they cannot be found by walking"*, and reports that a walk
"lands on a plausible size three or four times and then on nonsense". They do lie
end to end. The walk fails for two reasons the comment does not name, and both are
writer facts:

- **The section opens with 4 bytes that are not an object.** `ca 0d 00 00` —
  `0x00000DCA`, **identical in all three files** despite their sizes differing by
  3.5×, so a constant rather than a length. The first object is at offset **4** in
  all three. Never read by Draft.
- **The stride must count from after the R2010+ `MC`**, not after the `MS` — the
  same one-byte error that put the string stream 8 bits out.

**A writer must:** emit the 4-byte prologue, lay objects back to back with no
padding, append a 2-byte CRC to each, and make the object map's offsets agree to
the byte. The section's declared size is the end of the last CRC exactly.

### 4.5 The object map's own shape

- Sections open with their length as a **big-endian** 16-bit — the one big-endian
  number in an otherwise little-endian container.
- **Observed section sizes: 2,032 / 2,033 / 2,034 / 2,035**, plus one short final
  data section and the 2-byte terminator. The reader's `OBJECT_MAP_MAX_SECTION` is
  4,096 — **a tolerance, not the real files' choice.** A writer picking 4,096
  produces something Draft's reader accepts and the reference application may not.
- Handle and offset deltas **restart at zero in every section** — the reader
  documents this as a disagreement with §23.1's pseudocode, found by the file.
- **Rows are ordered by handle, not by offset** — handles are strictly ascending
  in all three files; offsets are **not** monotonic. So the offset delta is signed
  and a writer must sort by handle and accept backward jumps.
- The run ends at a section of size 2, and `at + 4 == data.length` must hold
  exactly.
- **2 CRC bytes per section, never verified** — see 2.7.

### 4.6 Three size fields per object that must agree with each other

`readDwgStringStream` (:1878) and `dwgDataStreamEnd` (:2725) between them establish
four quantities that are not independent:

```
MS  object byte length, counted from AFTER the MS and the MC
MC  handle-stream length in BITS
    endbit  = position_after_MC + MS*8 − MC
    bit at endbit−1 == 1 iff a string stream is present
    16-bit (or 32-bit, two-short) string length at endbit−17
```

⚠ The reader's own note records that §20.1 says the short sits *"128 bits"* before
the end and **the files say 17** — verified on 96 layer names. A writer must place
it at 17.

**Four numbers, one drawing, and no independent check on any of them.** The
completeness oracle (`dwgDataStreamEnd`) tells a *reader* it finished in the right
place; it tells a *writer* nothing, because the writer is the one who chose where
that place is. This is the single place where the reader's best instrument does
not transfer.

### 4.7 Sentinels

| Where | Opening | Closing | Checked by Draft? |
|---|---|---|---|
| `AcDb:Classes` | `8d a1 c4 b8 …` (`dwg.ts:1001`) | byte-inverse | **opening only** |
| `AcDb:Header` | `cf 7b 1f 23 …` | byte-inverse | **never** |
| page types | `0x41630E3B` page map, `0x4163003B` section map, `0x4163043B` data | — | yes |
| system header | `"AcFssFcAJMB"` | — | yes |

### 4.8 Ordering and cross-reference constraints

Four pairs of numbers that live in different, independently encoded places and
must agree. Draft *uses* three of them as read-side oracles, which means the writer
side has never been exercised:

1. page map row count == `pageAmount` (system header)
2. `sum(|page size|)` == `lastPageEndAddress` (system header)
3. every data page's `startOffset` == the section map's offset for that page
   (**one is encrypted, the other compressed — different code paths**)
4. the objects section's size == the last object's offset + its length + 2

⚠⚠ **2026-09-23: blocks add three more, and `exportDwg` now writes all three.**
Measured over the 21-drawing corpus's 120 non-anonymous, non-xref definitions
before the writer was wired (a scratchpad probe through `dwg.ts`'s readers):

5. **a BLOCK_HEADER's insert list == every INSERT naming it** — 120 of 120,
   the 77 with none included; every byte of §20.4.52's unary run is 1 (437 of
   437) and every insert handle a soft pointer. `readDwgBlockHeader` has never
   read this list, so no reader-side oracle would have noticed a wrong one.
6. **its owned list == every entity whose OWNER is it**, listed ascending (120 of
   120) — and the owner is spelled relatively by `dwgHandleRefTo`'s rule, which
   reproduces every BLOCK, ENDBLK and in-block INSERT owner in the corpus and
   7,726 of 10,438 other in-block owners; the 2,712 it does not are every one in
   the one AC1024 drawing, where width ties went absolute.
7. **the BLOCK CONTROL's count and list == the definitions**, soft owners (296
   of 296); their ORDER is creation order, not handle or name order.

`dwgExport.test.ts` asserts each against the sample. ⚠ The reader-side half of
5 is still unread: `readDwgBlockHeader` skips the insert list, so a DWG whose
list disagreed with its INSERTs would import without comment.

✅ **Settled 2026-09-23 by the reference application's own re-save:** the
corpus's `*Model_Space` BLOCK and ENDBLK carry entmode **2** and its active
`*Paper_Space`'s entmode **1** (21 of 21 each), with no owner handle, where
`exportDwg` wrote entmode 0 and an absolute code-5 owner. The reference
application AUDITed Draft's form without comment and its `SAVEAS` **rewrote all
four into the corpus's form**
(`fixtures/dwg/refapp-resaved-blocks-AC1032.dwg`). `exportDwg` now writes them
that way, and they are byte-identical to the re-save. ⚠ **And every block record
— items 5 to 7 above included — came back byte-identical**, so the three
cross-references now have the reference application's bytes behind them, not
only Draft's reader.

⚠⚠ **2026-09-23: ELLIPSE, SPLINE and HATCH, and `exportDwg` writes all three.**
Every field the writer CHOOSES was measured over the corpus first — all 8
ELLIPSEs, 11,879 SPLINEs and 185 HATCHes in the 21 drawings, decoded verbatim by
a scratchpad probe through `dwg.ts`'s readers. None is class-based: HATCH is
`0x4E` in every file.

8. **The choices and their agreement counts.**
   - ELLIPSE: centre and axis Z 0, a plain `3BD` extrusion (0, 0, 1), nothing
     after the layer in the handle stream — 8 of 8 each. The parameter pair is
     copied, unnormalised, as all 8 are. ⚠ A CLOSED ellipse (0 to 2π) is in no
     real file — all 8 are arcs.
   - SPLINE, control-point form: stated scenario 1, R2013+ flags 0 and knot
     parameter 15 (5,123 of 5,123 R2013+), knot and control tolerances 1e-9 and
     1e-10 (11,863 of 11,863), degree 3, clamped, not periodic, not weighted
     (11,863 each), nothing after the layer (11,879 of 11,879). A fit-point Draft
     spline goes out as its Bézier spans with integer knots tripled at each join
     — the exact form **138** real splines have, all 12 closed ones among them.
     ⚠ Every real spline also carries one `AcDbBlockRepETag` xdata block, a
     dynamic-block tag; none is written.
   - HATCH: the non-gradient block 168 of 185; elevation 0 and extrusion
     (0, 0, 1) 185 of 185; non-associative with nothing after the layer 114 of
     114; segment paths, the whole path list of 140 of 185; one seed
     163 of 185; no double hatch 167 of 167; pattern type 1 for every solid (18)
     and every library pattern, 2 for the one custom pattern.
   - HATCH path flags, **by nesting** since 2026-09-23 (`boundaryPathFlags`,
     the DXF writer's rule): EXTERNAL (1) at depth 0, OUTERMOST (16) alone at
     depth 1, neither deeper. Corpus: 184 EXTERNAL paths (flag 1, 7 or 23),
     every one at depth 0; 39 OUTERMOST, every one flag 16 exactly and at depth
     1; none deeper. Until then every path went out 1, which a reader applying
     the style by flag draws as `normal` — ezdxf, given the DWG's flags, now
     covers the region Draft draws under all three styles
     (`hatchFidelity.test.ts`, 5.). ⚠ What the reference application does with
     the flags is not yet observed: `samples/README.md`'s island-flag checklist
     asks.
   - ⚠ **Not written because the corpus says it would be invented:** a POLYLINE
     boundary path. All 36 real ones set the *derived* bit and so carry a pixel
     size (22 hatches, 0.0059–0.164) that no Draft value supplies.

   `dwgExport.test.ts` asserts each against the sample. ⚠ **The reader-side
   half of the hatch is thinner than the writer's**: `readDwgHatch` drops the
   gradient block, the seeds and the per-path handle counts. ~~`dwgImport`
   drops the pattern ORIGIN~~ — **fixed 2026-09-23**: the origin is read back
   from the first definition line's base point (`hatchFidelity.test.ts`); on
   the corpus, `6200-004` and `basement` import 138 of 138 and 21 of 21
   (pattern, origin) pairs identical to their DXF twins, whose origins ezdxf
   confirms.

⚠⚠ **2026-10-21 (fix/094): a polyline is ONE LWPOLYLINE, its arcs and its
width kept.** Until then a bulged polyline went out as LINEs and ARCs (counted
`polylineBulge`, now gone) and every polyline at constant width 0, because
nothing had measured how a real file spells the optional blocks. The twins
now say it: a bulge is flag 16 with one bulge PER VERTEX (299 of 299 bulged
LWPOLYLINEs), an open polyline's last bulge 0 (228 of 228), a constant width
flag 4 (`_ARCHTICK`, one per twin; no twin holds a wide AND bulged one).
`dwgPolylineWidth.test.ts` holds every LWPOLYLINE of the public library
drawing to this writer's re-spelling, and Draft's reader to the width and
arcs exactly. ⚠ Not yet opened in the reference application; no independent
DWG reader is available here. Checklist: open a Draft-written DWG holding a
wide polyline, a bulged one and a wide bulged one; `LIST` each (one
LWPOLYLINE, its constant width, its arcs); `AUDIT` 0.

⚠⚠ **2026-09-23: ATTDEF, ATTRIB and SEQEND, and `exportDwg` writes all three.**
Every field the writer CHOOSES was measured over the corpus first — all 507
ATTRIBs, 363 ATTDEFs, the 65 INSERTs that carry attributes, their 65 SEQENDs
and all 327 BLOCK_HEADERs in the 21 drawings, decoded by a scratchpad probe
through `dwg.ts`'s readers and a raw handle walk.

9. **The choices and their agreement counts.**
   - The TEXT body: `DataFlags` sets a bit for exactly the fields at their
     default, 870 of 870; the alignment point is stored whenever an alignment
     code is set — and then differs from the insertion point, 829 of 829 — and
     is absent on the 41 left/baseline ones. Generation, thickness, elevation 0
     and extrusion (0, 0, 1), 870 of 870.
   - The collar: version byte 0 (870), attribute type 1 on R2018 (442 of 442),
     field length 0 (870), ATTDEF's second version byte 0 (363), the lock bit
     SET (694 of 870; **an ATTRIB's equals its ATTDEF's, 507 of 507**). The mode
     flags go in §20.4.4's group 70 — ⚠ **0 of 870 real attributes set one**,
     so their VALUES are unwitnessed.
   - Handle tails `…layer, style`, code 5 (870 of 870); an ATTRIB's layer and
     style are its ATTDEF's (507 of 507 each), **layer `0` included** — 125
     ATTRIBs of a layer-0 ATTDEF stay on `0` under an INSERT on another layer.
   - Owners: an ATTRIB is owned by its INSERT and an in-block ATTDEF by its
     BLOCK_HEADER, entmode 0, spelled by `dwgHandleRefTo`'s rule (507 of 507 and
     288 of 288); a model-space ATTDEF is entmode 2 (75 of 75, the block
     drawings').
   - The INSERT: the flag and owned count set, the count equal to its block's
     ATTDEF count (65 of 65, the Nth ATTRIB naming the Nth ATTDEF's tag, 507 of
     507), then each ATTRIB and the SEQEND as code-3 absolute references (65 of
     65).
   - The SEQEND: entmode 0, owned by the INSERT by the same rule, on the
     INSERT's layer, no extension dictionary, two references (65 of 65 each).
   - The BLOCK_HEADER: *has attributes* set exactly when it owns an ATTDEF (37
     of 37, 290 of 290 — the block drawings' `*Model_Space` among the 37); **no
     header lists an ATTRIB or a SEQEND** (0 of 327).
   - An ATTRIB's alignment point is its ATTDEF's carried through the INSERT on
     477 of 477 uniformly scaled references; its height is the ATTDEF's times
     the Y scale on 507 of 507. The writer places each ATTRIB by Draft's own
     `refMatrix`/`transformEntityParts`, so it is where Draft draws it.
   - ⚠ **Not written because nothing in Draft supplies it:** the extension
     dictionary every real attribute carries (870 of 870), holding one
     `AcDbContextDataManager`. A **constant** placeholder gets no ATTRIB — its
     ATTDEF draws in every reference — which is INFERRED: no real attribute is
     constant.
   - Handles: the ATTRIBs ascending straight after their INSERT, then the
     SEQEND. The reference application's are ascending in the same order and
     never adjacent — each real ATTRIB's extension dictionary sits between them.

   ⚠⚠ **And two READER defects the round trip found**, fixed in
   `dwgImport.ts`: `dwgAttributeEntity` placed a justified ATTDEF at its
   insertion point (the left end of the baseline the reference application
   computed — 0.17 to 8.9 text heights from the anchor on the twins' 276
   justified ATTDEFs) and gave it its PROMPT as content where the DXF reader
   gives the DEFAULT; and a reference read before its definition's contents
   keyed its values by tag, collapsing a title block's repeated rows — which
   every Draft-written DWG triggers, its definitions following model space.
   `dwgImport.test.ts` holds the first two against the DXF twins;
   `dwgMTextMarkup.test.ts`'s text counts now equal the twins' in all three
   drawings (they were 40, 28 and 40 over).

⚠⚠ **2026-09-23: LINEAR DIMENSIONS AND EVERY DIMENSION STYLE, and `exportDwg`
writes all three parts — the DIMSTYLE, the `*D` block and the DIMENSION.**
Every field the writer CHOOSES was measured over the corpus first — all 94
DIMSTYLE records and all 124 DIMENSIONs in the 21 drawings, with each
dimension's `*D` block header and contents walked (1,231 contents), decoded by
a scratchpad probe through `dwg.ts`'s readers.

10. **The choices and their agreement counts.**
    - **A DIMSTYLE READER, new** — `readDwgDimStyle` and `DWG_DIMSTYLE_FIELDS`
      in `dwg.ts`, §20.4.68 (the paragraph this document called §20.4.66).
      Two readings of §20.4.68 are REFUTED by §20.1's completeness boundary:
      the `Xdep` bit it lists is absent (with it 0 of 94 records land on their
      string stream, without it 94 of 94), and the three colours are `CMC`s,
      not `BS`s. Exactly five strings, 94 of 94. `dwgDimStyle.test.ts` re-encodes
      all 94 through the new `writeDwgDimStyle` bit for bit, CRC included, and
      holds the decoded values to the three DXF twins' DIMSTYLE records on all
      25 of theirs — every group each twin writes, and `Standard`'s value for
      every group it omits; and holds `Standard` itself to the reference
      application's documented imperial defaults, which no twin states.
    - **The DIMSTYLE records**: every Draft dimension style, allocated after
      the block definitions (so no existing handle moves). Written as the
      corpus writes them: no dictionary 94 of 94, no Xdep, `xrefindex+1` 0,
      the R2013 bit clear 88 of 88, the owner by `dwgHandleRefTo`'s rule (94
      of 94), every other reference code 5, the xref block, `DIMBLK1` and
      `DIMBLK2` null 94 of 94; the three linetypes `ByLayer` (23 of 94 — the
      other 71 name none, and every layer this writer writes is
      `Continuous`). ⚠ No EED: `Standard` carries none (3 of 3).
    - **What each Draft field becomes** — `dwgDimStyleValues`'s table. What
      Draft does not decide is `Standard`'s: the corpus's three `Standard`
      records agree on every variable, 3 of 3.
    - **The DIMSTYLE CONTROL's undocumented run (header item 7)** lists every
      record in handle order — what 18 of the 21 drawings do. It was written
      empty, which no drawing does. The other three list a subset in an order
      nothing here derives.
    - **The header's `DIMSTYLE` names the current style (header item 1), and
      its `DIM*` variables are that style's**, where they were the template's
      office values (`DIMSCALE` 12, `DIMLFAC` −12).
    - **The DIMENSION**: entmode 2 in model space (103 of 124; the other 21
      are in blocks), ByLayer colour and lineweight 124 of 124; version 0,
      extrusion (0, 0, 1), elevation 0, text rotation 0, horizontal direction
      0 (123), insert scale (1, 1, 1) and rotation 0, attachment 5, line
      spacing 1 at 1, the flips and unknown bit clear, the 12-point (0, 0)
      (107), extension-line rotation 0 — 124 of 124 each; `Flags 1` 10 (bit 3
      on 124, bit 1 on 103, bit 0 — text at its default place — CLEAR, as 3
      are: Draft places the text, which is the `128` `dxf.ts` writes); the
      10-point on the dimension line AND the second extension line, 124 of
      124; the measurement the points' separation, 124 of 124; the text
      midpoint the MIDDLE of Draft's text, computed exactly from its bottom
      (`dwgDimensionTextAnchor`); user text empty or Draft's override as MTEXT
      markup (`<>` and `\P` as the corpus's own `<> ROUGH OPENING\PV.I.F.`);
      the handle tail `…layer, DIMSTYLE, *D header`, code 5, 124 of 124.
    - **The `*D` block**: header anonymous, named `*D` BARE (124 of 124 — the
      BLOCK entity is NUMBERED, see 2026-10-03 below), base (0, 0, 0), `insertUnits`
      0, explodable, no insert list (a DIMENSION is not an INSERT, 0 of 124
      list one), no dictionary, no EED; BLOCK at header + 1 and ENDBLK at
      header + 2 (107 of 124), owners spelled 8 and 12 (124 of 124); every
      header in the BLOCK CONTROL (124 of 124).
    - **The picture** — from `dimensionPicture.ts`, the list `dxf.ts` now draws
      its anonymous blocks from too, so the two writers cannot disagree. On the
      dimension's layer (LINE 487, arrowhead 248, MTEXT 124 — all of them),
      entmode 0, owned by the header (1,231 of 1,231); lines ByBlock or the
      style's ACI, weight ByBlock (30) or the style's — a SOLID arrowhead
      ByLayer (29) since 2026-10-03; every part transparency ByBlock since
      2026-10-03; the text one MTEXT at
      attachment 5 at the text midpoint opening `\A1;` (124 of 124), R2018
      block version 4 (88 of 88); three POINTs on DEFPOINTS at the 13, 14 and
      10 points (372 of 372); a DEFPOINTS layer written when the drawing has
      none — plot off, `Continuous`, ACI 170 (6 of 6 corpus drawings).
    - ⚠ **Where the writer departs from every real one, and why**:
      arrowheads are SOLIDs (closed filled — the format's default, which needs no
      block) or LINEs, where all 248 real ones are INSERTs of the style's arrow
      block (`_ARCHTICK` on 89 of 94 styles), so a closed filled `*D` block is
      unwitnessed; a left- or right-anchored text is attachment 4 or 6, exact
      and unwitnessed (all 124 are 5); a multi-line text's MTEXT line spacing
      is Draft's 0.84, where the 124 carry 1. All on the checklist.
    - ⚠ **Not written because nothing in Draft supplies it:** the extension
      dictionary (124 of 124, an `AcDbContextDataManager`) and the
      `AcadAnnotative` xdata (124 of 124, `AnnotativeData {1, 0}`) every real
      DIMENSION carries; the DIMASSOC object 63 of them are associative
      through (a class-based object behind a reactor and an `ACAD_DIMASSOC`
      dictionary entry — `dimensionAssociative`); the `ACAD` DSTYLE xdata 19
      carry their overrides in (`dimensionOverrides`). Draft's leader
      landing has no DIMSTYLE variable, and no Draft leader reaches a DWG.
    - ⚠ **The READER half is still thin**: `importDwg` reads the DIMENSION
      and not its DIMSTYLE — every dimension from a DWG arrives in Draft's
      `Standard`. `readDwgDimStyle` exists now; mapping it back through
      `dwgDimStyleValues`' table is the follow-up.

    - ⚠⚠ **2026-09-24: The reference application opened the sample — `AUDIT` 0,
      the checklist passed — and its re-save
      (`fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg`,
      `dwgRefappResaveDimensions.test.ts`) confirms the DIMSTYLE (every
      variable), the DIMENSION (the vertical byte-identical) and the `*D`
      layout. It also named what was still OPEN — none refused, each pinned as
      known-different. ✅ **Ruled 2026-10-03 (Q9): write what the reference
      application corrected.** The first two and the SOLIDs' weight are
      CLOSED:**
      - ✅ **CLOSED 2026-10-03 — the `*D` BLOCK entity's name.** *"named `*D`
        BARE, 124 of 124"* above is true of the BLOCK_HEADER only. The BLOCK
        entity is numbered — and the number is **its header's 0-based place
        in the BLOCK CONTROL's counted entries**, measured 2026-10-03 on every
        anonymous BLOCK in `basement.dwg` and `6200-004 GUEST ROOM.dwg`
        (`*D`, `*U` and a second `*Paper_Space` alike, gaps where a named
        definition holds the place: `*D2`…`*D5`, `*Paper_Space14`, `*U18`,
        `*D28`). The 2026-09-24 note said `*D1`, `*D2`… — neither file has a
        `*D1`. The reference application renamed Draft's two `*D2` and `*D3`:
        its control lists `MARK`, `ROOM`, then the two. Draft writes exactly
        that now (`dwgAnonymousBlockName`, for `*D`, an imported `*U` and a
        non-active sheet's `*Paper_Space`, from the ONE list the control is
        written from), and both BLOCKs are byte-identical to the reference
        application's.
      - ✅ **CLOSED 2026-10-03 — transparency ByBlock on every `*D`
        content** — 1,191 of 1,191 in the same 20 (LINE, POINT, MTEXT, arrow
        INSERT): §2.11's ENC flag `0x2000` with `0x01000000`. Draft wrote none
        (or the DIMENSION's own, copied onto every part); it writes ByBlock
        now, and the three POINTs the reference application rewrote in place are
        byte-identical to the reference application's.
      - ✅ **CLOSED 2026-09-24 — the closed filled arrowhead's width.**
        The reference application's own redraw, the first witness of one:
        half-width `DIMASZ / 6`, the base corners first and the tip twice.
        Draft's was `DIMASZ / 3`, tip first — twice as wide, in THREE copies
        (`dimensionRenderer.ts`, `plotGeometry.ts`, `dimensionPicture.ts`). Now
        one: `src/engine/dimension/arrowhead.ts`, which the screen, the plot and
        both writers share; Draft's SOLIDs equal the reference application's 223
        and 224 corner for corner (`dwgRefappResaveDimensions.test.ts`). ⚠
        **The ratio rests on 2 arrowheads in 1 file**: the 20 DWGs under
        `~/Dev/Test files/CAD/` hold 120 dimensions and 240 arrowheads, ALL
        `_ARCHTICK` INSERTs — no closed filled head, no `_ClosedFilled` block
        (measured 2026-09-24). The independent second witness is ezdxf 1.4.4's
        `DEFAULT_ARROW_ANGLE`, 18.924644° = `2·atan(1/6)`.
      - ✅ **CLOSED 2026-09-24 — the dimension line** runs arrowhead base to
        arrowhead base in the reference application's redraw, and now in Draft's
        (`trimDimLineUnderArrows`, every straight dimension line, closed
        filled heads only; ezdxf's `connection_point` trims the same way). The
        corpus cannot confirm it — it has no closed filled head — and it
        shows the tick case the other way: 116 of its 120 dimension lines run
        PAST both ticks by exactly `DIMDLE` at the dimension's scale (the other
        4 are short spans, 0.26–1.9 long), an extension Draft does not draw.
        ⚠ An angular dimension's ARC still runs to its tips.
      - ✅ **CLOSED 2026-10-03 — the arrowhead SOLIDs' weight.** The reference
        application's are ByLayer (29) where its LINEs keep `DIMLWD`'s ByBlock
        (30); Draft gave both 30 and writes 29 now (a dot's twelve SOLIDs too).
        ⚠ Those two SOLIDs are still the only witness: in the corpus every one
        of the 240 arrowhead INSERTs carries its dimension LINEs' weight (30
        with 30 on 84 dimensions, 29 with 29 on 36). With the two above, Draft's
        horizontal picture now equals the reference application's redraw of it
        in every common field (`dwgRefappResaveDimensions.test.ts`).
      - ⚠ **Still open — the TICK's width.** `_ARCHTICK` is (−½, −½) to
        (½, ½) of the size in all 20 corpus definitions — Draft's line — but
        an LWPOLYLINE of constant width `0.15 × size`; Draft draws a hairline
        (a sliver on paper) and writes a LINE. Open arrowheads and dots have
        no witness at all and keep Draft's `size / 3`.
      - Closed: header item 7's DIMSTYLE CONTROL is byte-identical to
        the reference application's; the missing extension dictionary and
        `AcadAnnotative` xdata were not complained of and not added.

    - ⛔ **THE AUDIT STEPS FOR 2026-10-03's THREE CHANGES — by hand, in
      the reference application, on `samples/draft-written-AC1032.dwg` (md5
      `e38baebb…`) and `samples/draft-written-dimensions-AC1032.dwg` (md5
      `280278a3…`).** Both were regenerated; only the `*D` BLOCKs and their
      contents changed (20 and 52 records, measured object by object). **Close
      without saving.**
      1. **`AUDIT`, answering `N`.** Expect **`Total errors found 0`**. An
         error naming a BLOCK, an anonymous block or a transparency is one of
         these three: quote it whole.
      2. **`EXPLODE` one dimension, `LIST` its parts, then `U`.** Report what
         each says for Transparency and Lineweight. Written: transparency
         ByBlock on every part; a closed filled arrowhead's lineweight
         ByLayer, its lines ByBlock. (If EXPLODE resolves ByBlock to the
         dimension's own values, say so; that is the reference application's
         choice, not the file's.)
      3. **`REGENALL`, then `AUDIT` again.** Still 0, and the dimensions look
         as before.
      | if you see | it means |
      |---|---|
      | `AUDIT` renames a block, or reports a duplicate block name | the `*D2`/`*D3` numbering collides with something the reference application numbers — send the file |
      | a part with a transparency other than ByBlock | the ENC word — quote the `LIST` |

    - ✅ **2026-10-21 (fix/092) — the arrowhead BLOCKS are written**, where
      every DIMSTYLE said closed filled and a dotted, open or ticked style was
      counted `dimStyleArrow` (that count is gone): `_OPEN`, `_DOT`, `_NONE`
      and `_ARCHTICK`, each only when a style, its leaders or a dimension's
      `DSTYLE` names it (`arrowBlocksUsed`, the DXF writer's rule), their
      names reserved before a drafter's (a drafter's own `_DOT` becomes
      `_DOT_2`, counted `blockRenamed`), allocated after every `*D` block so
      no other handle moves. A DIMSTYLE's `DIMBLK`/`DIMLDRBLK` and a
      dimension's `DSTYLE` 342 name their headers; a tick's `DIMBLK` stays
      null (`DIMTSZ`). The geometry is ONE table for both writers
      (`arrowBlockParts`). `_ARCHTICK` is held field by field to the
      reference application's own in two drawings — `basement.dwg` and the
      public `library-final-model-AC1032.dwg` — which disagree in two places
      (brackets' lineweight 28 vs 29, the polyline's shadow flags 2 vs 0);
      the library's, this writer's ordinary spelling, is taken
      (`dwgArrowBlocks.test.ts`). `_DOT`, `_OPEN`, `_NONE` have no witness;
      their geometry is ezdxf's, and Draft's DWG reader reads all four back
      equal to ezdxf's own. ⚠ **Not yet opened in the reference application**;
      no independent DWG reader is available here. Checklist: open a
      Draft-written DWG with a dotted, an open and a ticked style; `AUDIT`
      (expect 0, no block renamed); `DIMSTYLE` shows each style's arrowheads
      and leader arrowhead by name; `EXPLODE` nothing — the `*D` pictures are
      still SOLIDs and LINEs, which no real `*D` block holds (they INSERT the
      arrow block).

11. **The other dimension kinds — ⚠⚠ WRITTEN 2026-10-02, NOT YET OPENED IN
    THE REFERENCE APPLICATION; the plan as it stood is kept below, the result
    and the hand checklist after it.** The corpus has **no** aligned, angular,
    radius, diameter or ordinate record, so each is a first-ever spelling with
    only §20.4.2x behind it. `writeDwgDimensionBody` already writes all seven
    arms, each exercised only by hand-built round trips. **The fastest honest
    route for each is a WITNESS: someone draws one of that kind in the reference
    application, saves, and the file is measured exactly as the 124 linear ones
    were** — the checklist below asks for exactly that re-save.
    - **ALIGNED** (§20.4.25, `0x16`) — Draft's `aligned`. The LINEAR record
      minus `Dim rot`: 13 and 14 the origins, 10 the second origin projected
      onto the line through `linePoint` parallel to origin1 → origin2 (what
      `linearGeometry.ts` calls `p2`). The picture is `linearDimensionGeometry`
      unchanged. Checklist: `LIST` says aligned and the true length; stretching
      one origin re-measures.
    - **ANGULAR, 3-point** (§20.4.26, `0x17`) — Draft's `angular` (vertex and
      two origins, `dxf.ts`'s 3-point form): 10 the arc's location point
      (`linePoint`), 13 and 14 the origins, 15 the vertex; the measurement in
      RADIANS; the picture's arc as an ARC in the `*D` block (the writer
      exists). ⚠ The unit is the question: `DIMAUNIT` and `DIMADEC` are already
      written from the drawing's angle format — surveyor has no `DIMAUNIT` and
      goes out as degrees. §8.14's ARC LENGTH is NOT an angular dimension in a
      DWG — the format's `ARC_DIMENSION` is a class-based object — and stays
      refused.
    - **RADIUS** (§20.4.28, `0x19`) — Draft's `radial`: 10 the centre
      (`vertex`), 15 the point on the curve (`origin1`), the measurement the
      radius, and the leader length — ⚠⚠ which §20.4.28 letters `D`, a code in
      no legend, where §20.4.29 gives the same field as `BD`
      (`dwgEntityWriter4.ts` records the doubt). A radius witness settles it
      in one file. §8.15's JOGGED radius is the format's class-based
      `LARGE_RADIAL_DIMENSION` and stays refused.
    - **DIAMETER** (§20.4.29, `0x1A`) — Draft's `diameter`: 15 then 10, the
      reverse of RADIUS — 10 the far end of the chord through the centre
      (`2·vertex − origin1`), 15 the picked point (`origin1`).
    - **ORDINATE** (§20.4.23, `0x14`) — Draft's `ordinate`: 10 the datum
      (`origin2`), 13 the feature (`origin1`), 14 the leader's end
      (`linePoint`), and `Flags 2`'s bit 0 — the 70-group's 64, X-type — set
      for Draft's `horizontal` axis, which measures X.
    - **Leader, centre mark, centreline** are not DIMENSIONs in either
      format: a LEADER entity (§20.4.47, read by `readDwgLeader`) and plain
      lines. A separate piece of work.

    - ⚠⚠ **2026-10-02: ALIGNED, ANGULAR (3-point), RADIUS, DIAMETER AND
      ORDINATE ARE WRITTEN** (`dwgDimensionRecord`, `dwgExportDimensions.ts`),
      each as the linear one is — the DIMENSION, its `*D` block holding Draft's
      own picture, and DEFPOINTS. **No witness exists**: every DIMENSION in 46
      DWGs on this machine (the 21, the 12 uploads, every fixture) is
      `0x15`, scanned 2026-10-02; no third-party converter is installed, so
      ezdxf cannot read a DWG. What stands in for one:
      - **the field order** — §20.4.23–§20.4.29, and **ACadSharp** (MIT, read
        2026-10-02), whose DWG reader AND writer
        take every tail in the same order as `writeDwgDimensionBody`. ⚠⚠ Its
        radius `Leader len`, §20.4.28's `D`, is a `BitDouble` in both — the
        `D`-versus-`BD` doubt above, answered by an independent implementation
        rather than by a file;
      - **which point fills which slot** — ezdxf 1.4.4's builders, run:
        radius 10 the centre and 15 the point on the curve; diameter 15 the
        leader's side and 10 the far end; 3-point angular 10 on the arc, 13 and
        14 the legs, 15 the vertex; ordinate 10 the datum, 13 the feature, 14
        the leader's end, the 70-group's 64 for X. Every row of
        `dwgDimensionRecord`'s table agrees;
      - **the unit** — the angular measurement in RADIANS, as ACadSharp's.
      - **Departures from the plan above, each for a reason**: the radius's
        15-point is where the arrowhead touches (`radialRayEnds`' `near`), not
        `origin1`, which only fixes the radius — ezdxf's arrowhead is at its
        15-point; the leader length is 0, ezdxf's default; an ORDINATE's
        measurement is written UNSIGNED, as ACadSharp computes it and the
        reference application prints it, and a negative one is counted,
        `dimensionOrdinateSign`; the DEFPOINTS points are each record's own
        points in its own order. A dimension Draft draws nothing for is counted,
        `dimensionEmpty`, and not written. ~~⚠ The DXF writer files an
        ordinate's datum in 13 and its feature in 14, and an angular's and a
        diameter's 10 at the vertex — the reverse of ezdxf's; the DWG writer
        follows ezdxf, and the DXF writer's is NOT changed here.~~ ✅ **Both
        fixed 2026-10-02** on `fix/066-dxf-dimension-points`: the DXF writer now
        uses this table.
      - ⚠ **An angular's 13 and 14 go out COUNTER-CLOCKWISE since 2026-10-02**
        (by ruling), not in pick order: 13 is the leg Draft's sweep starts
        at (`angularLegsCcw`, shared with the DXF writer). ezdxf measures 13 →
        14 counter-clockwise always, so a clockwise pick in pick order read as
        its reflex, 90° as 270°. The sample's `31` was already picked
        counter-clockwise, so the sample and the checklist below are unchanged
        (regenerated, byte-identical).
      - **Still not written**: arc length and jogged radius (class-based
        records in the format), leader, centre mark and centreline —
        `dimensionKind`, its sentence now naming them. ANGULAR 2-LINE is never
        written: Draft keeps every angle as a vertex and two points.
      - **Read back**: `readDwgDimensionRecord` (`dwg.ts`, new) reads all seven
        records whole; every record lands on its string stream, and every field
        is the exact double written (`dwgExportDimensionKinds.test.ts`).
        `importDwg` maps the ALIGNED one back into an aligned dimension; it
        counts the other four as unmapped, as `dxfImport` refuses them.
      - **The sample**: `samples/draft-written-dimensions-AC1032.dwg`, a
        SEPARATE file from `draft-written-AC1032.dwg` (whose handles four
        re-save tests compare), checked byte for byte. Regenerate with
        `DWG_EXPORT_DIMENSIONS_SAMPLE=samples/draft-written-dimensions-AC1032.dwg
        npx vitest run src/io/dwgExportDimensionKinds.test.ts`.

    - ⛔⛔ **THE CHECKLIST — by hand, in the reference application, on
      `samples/draft-written-dimensions-AC1032.dwg`.** Everything is on layer
      `0`, in `Standard` (closed filled arrowheads 1.5, text 2.5 above the
      line, 0.6 gap, four places). The seven DIMENSIONs are handles `2E`–`34`
      in hex. **Close without saving** — except at step 8.

      1. **`AUDIT`, answering `N`.** Expect **`Total errors found 0`**. An
         error naming *AcDbAlignedDimension*, *AcDbRadialDimension*,
         *AcDbDiametricDimension*, *AcDb3PointAngularDimension* or
         *AcDbOrdinateDimension* — or a `*D` block — is this writer's: quote
         it whole.
      2. **Look.** A diagonal from (0, 0) to (30, 40) with **`50.0000`**
         along a line parallel to it, up and to its left. A circle at
         (60, 20) with an arrowhead touching it at (70, 20), a leader out to
         (75, 20), a short landing and **`R10.0000`**. A circle at (100, 20)
         with a line across it from (90, 20) to (110, 20), an arrowhead at
         each end and **`Ø20.0000`** over the centre. A square corner at
         (130, 0) with an arc of radius 15 between its legs and
         **`90.00°`**. Above the plate (−10, 50)–(20, 60): **`20.0000`** at the
         top of a leader up from its top-right corner, **`-10.0000`** above its
         top-left corner, and **`60.0000`** at the end of a leader out to the
         right from the top-right corner.
      3. **`LIST` each one.** Expect these types and values (the reference
         application's own wording may differ):

         | handle | type | measurement | points |
         |---|---|---|---|
         | `2E` | aligned | 50.0000 | extension line origins (0, 0) and (30, 40); definition point (22, 46) |
         | `2F` | radial | 10.0000 | centre (60, 20); chord point (70, 20); leader length 0 |
         | `30` | diameter | 20.0000 | chord point (110, 20); far chord point (90, 20) |
         | `31` | angular (3-point) | 90.00° (1.5708 rad) | vertex (130, 0); legs through (150, 0) and (130, 20); arc through (142, 9) |
         | `32` | ordinate, **X-datum** | 20.0000 | feature (20, 60); leader end (20, 70) |
         | `33` | ordinate, **Y-datum** | 60.0000 | feature (20, 60); leader end (30, 60) |
         | `34` | ordinate, X-datum | **10.0000** — no sign | feature (−10, 60); leader end (−10, 70) |

      4. **Make the reference application redraw each from its record — one grip
         each, then `U`.**
         - the aligned: drag the (30, 40) grip to (60, 80) → **100.0000**, the
           line still parallel to the diagonal;
         - the radius: drag its text grip round to above the circle → the
           leader swings to point at (60, 20) and the text still reads
           **R10.0000**;
         - the diameter: drag its text grip → the line pivots about (100, 20)
           and still reads **Ø20.0000**;
         - the angle: drag its arc grip outward → a bigger arc, still
           **90.00°**; drag it to below-left of the corner → **270.00°**;
         - the ordinate `34`: drag its leader-end grip up → the reference
           application redraws it, and **report what the text says** — `10.0000`
           (the reference application's unsigned ordinate, which the save's
           report warns of) or `-10.0000`.
      5. **`DIMEDIT` → `Home`** on each, then `U`: say which texts jump, and
         where to. Draft placed them itself; this is where the reference
         application's rules and Draft's part.
      6. **`REGENALL`.** Nothing moves.
      7. **`AUDIT` again, `N`.** Still 0.
      8. **`SAVEAS`, the 2018 DWG format, a new name — and send it.** That
         re-save is the witness this item has waited for: its seven records are
         the reference application's own spelling of every kind, measured the
         way the 124 linear ones were.

      | if you see | it means |
      |---|---|
      | the file refuses to open | one of the five records broke it — say exactly what the reference application printed on opening |
      | a dimension missing, the rest there | the reference application read that record and discarded it — `AUDIT` should name it |
      | a value right in `LIST` but a point in the wrong place | that kind's points are in the wrong slots — quote the `LIST` |
      | a radius or diameter whose `LIST` measurement is wrong, or that draws a wild leader after step 4 | the leader length or the 10/15 order — the `D` this item doubted |
      | `90.00°` reads `1.57` or `5156.62°` | the angle's unit — written in radians |
      | the X and Y ordinates swapped in `LIST` | `Flags 2`'s bit is read the other way |
      | step 4 draws ticks, dots or tiny arrowheads | the redraw ignored the style — as the linear checklist's step 7 |

      **Not exercised by this file**: an angular dimension measured from two
      lines' virtual intersection (written as the same 3-point record), a
      radius on an arc rather than a circle, text pushed outside a too-small
      span, and every style but `Standard`.

12. **MATERIALS — ⚠⚠ WRITTEN 2026-10-02 (cards MAT-6 and MAT-7), NOT YET OPENED
    IN THE REFERENCE APPLICATION.** Until now a DWG from Draft held no MATERIAL,
    no `ACAD_MATERIAL` dictionary and a null `CMATERIAL`, and the save reported
    every material as not written. `dwgExportMaterials.ts` now writes them.
    - **What is written**, only when the drawing's material table is not
      empty (an empty one writes exactly the file it always did): the
      `MATERIAL` class row; the `ACAD_MATERIAL` dictionary; `ByLayer`,
      `ByBlock` and `Global` — always, as every real drawing has them —
      and every one of the drafter's materials that can go out WHOLE; for a
      material with a scaled map, its extension dictionary and one `*TILE`
      XRECORD per scaled map; `CMATERIAL` naming `ByLayer`, `DICT_MATERIALS`
      the dictionary, and every LAYER's material handle naming its own
      material when that one is written, else `Global` (0.6.6).
    - **The oracle**: the reference application's own bytes and structure in the
      seven R2007+ fixtures — the author's three library drawings and the reference
      application's four re-saves of Draft's DWGs, 21 MATERIALs. Every object
      kind is re-encoded BIT FOR BIT from the real files' (the MATERIAL whole,
      including the reference drawings' `Global` with its xdata; the dictionary;
      the extension dictionaries; all 22 `*TILE` records; an eight-row class
      section, the first witness of §20.1's one-short trailer in
      `AcDb:Classes`), and the export is held to the relations all seven share —
      owners, reactors, reference codes, dictionary order, header variables,
      LAYER handles, and **a `*TILE` record exactly for each scaled map**, which
      holds on 21 of 21 (`dwgExportMaterials.test.ts`).
    - **Whole or not at all.** A material reaches the writer only as a
      frozen `WholeDwgMaterial`, made only when the measured body holds every
      field AND the object, read back through Draft's own DWG reader, is the
      drafter's material again. Anything else is NOT written and the save says
      so with what stopped it: a colour of its own (every material made in the
      Materials panel — the colour-override layout is unmeasured), an image
      file, a description, a reflectivity, a projection or tiling other than
      planar and tiled, a 3DM-only setting.
    - **Not written**: the ACAD xdata on the reference drawings' own `Global`
      (meaning unpinned; its re-saves drop it) and the `FBXASSET` record two
      re-saves add. **MAT-7, an object's OWN material, is not written**: all
      16,662 entities sampled across the seven fixtures inherit (material flags
      0), so nothing spells the handle, and the objects a drafter can give a
      material (solids, surfaces, regions) are not written to a DWG at all. An
      object naming one goes out by layer and is counted, `entityMaterial`.
      **Per-LAYER assignment — ✅ since 0.6.6 (decided 2026-10-03: add layer
      materials)**: a Draft layer carries a material (`Layer.material`), and
      its LAYER names that material when the material is written whole;
      otherwise — refused, or not in the table — it names `Global` and the save
      counts it (`dwgExport.degraded.layerMaterial`). A layer with none names
      `Global`, as every layer of all seven fixtures does. Draft's DWG reader
      now reads the handle back (resolved by what it points at, R2007+), and the
      test also reads it raw (`dwgExportMaterials.test.ts` section 5).
    - **The sample**: `samples/draft-written-materials-AC1032.dwg`, a SEPARATE
      file (the main sample has no materials, and its bytes prove a drawing
      without them is unchanged), checked byte for byte. Regenerate with
      `DWG_EXPORT_MATERIALS_SAMPLE=samples/draft-written-materials-AC1032.dwg
      npx vitest run src/io/dwgExportMaterials.test.ts`.

    - ⛔⛔ **THE CHECKLIST — by hand, in the reference application, on
      `samples/draft-written-materials-AC1032.dwg`.** Two lines, on `0` and on
      `WALLS` (red), and six MATERIALs, handles in hex: the dictionary `2C`,
      `ByLayer` `2D`, `ByBlock` `2E`, `Global` `2F` (its extension dictionary
      `30` and four `*TILE` records `31`–`34`), `Concrete` `35` (`36`, and
      `37`–`38`), `Plaster` `39`. **Close without saving** — except at step 6.

      1. **`AUDIT`, answering `N`.** Expect **`Total errors found 0`**. An
         error naming *AcDbMaterial*, *AcDbDictionary* or *AcDbXrecord*, or a
         handle from `2C` to `39`, is this writer's: quote it whole.
      2. **`MATBROWSEROPEN`, *Document Materials: All*.** Expect **`Global`,
         `Concrete` and `Plaster`** (the reference application hides `ByLayer`
         and `ByBlock` there) and nothing else. Say whether any shows a warning
         badge or is offered for conversion.
      3. **Double-click `Concrete`** (the Materials Editor). It was written with
         gloss **0.375**, opacity **0.875** (so 12.5% transparent), refraction
         index **1.5**, diffuse at 75%, ambient at 50% and specular at 25% of
         the object's own colour, its diffuse map at half strength and its bump
         map at a quarter, and reflection, opacity and refraction switched off.
         **Say what the editor shows for each** — the reference application's
         names and scales may differ, and which numbers moved is the finding.
         `Plaster` should show every default; `Global` the reference
         application's own.
      4. **`LAYER`**: the `Material` column, if shown, reads **`Global`** for
         both layers. **`CMATERIAL`** at the command line reads **`BYLAYER`**.
      5. **`AUDIT` again, `N`.** Still 0.
      6. **`SAVEAS`, the 2018 DWG format, a new name — and send it.** That
         re-save is the witness: its `Concrete` read back by `readDwgMaterial`
         says, field for field, whether the reference application kept what this
         writer put in each slot — the slots `dwgMaterial.ts` names from the DXF
         twin's defaults rather than from a file with non-default values.

      | if you see | it means |
      |---|---|
      | the file refuses to open, or `AUDIT` names a MATERIAL | the object or its frame — quote the message whole |
      | `Concrete` or `Plaster` missing from the browser | the reference application read the record and discarded it, or the dictionary entry is not found — `AUDIT` should say which |
      | a `Concrete` value in a different property, or at a default | that slot is not the field `dwgMaterial.ts` names — the re-save at step 6 settles which |
      | `Global` differs from a new drawing's `Global` | the TILE records or the missing xdata — say what differs |
      | step 4's `CMATERIAL` is not `BYLAYER` | the header's `CMATERIAL` handle |

      **Not exercised by this file**: a material with a colour of its own, an
      image, a description — none is written (above) — and an object with its
      own material (MAT-7).

    - ⛔⛔ **LAYER MATERIALS — the same checklist continued, on
      `samples/draft-written-layer-materials-AC1032.dwg` (0.6.6).** The same
      drawing plus a third layer: three lines, on `0`, on `WALLS` (red) and on
      `FINISH` (blue). LAYERs `0` = `10`, `WALLS` = `28`, `FINISH` = `29`;
      the dictionary `2E`, `ByLayer` `2F`, `ByBlock` `30`, `Global` `31`,
      `Concrete` `37`, `Plaster` `3B`. `WALLS` names `Concrete`, `FINISH`
      names `Plaster`, `0` names `Global`. **Close without saving** — except
      at step 10. (The first sample is unchanged by this: its layers still
      all name `Global`, and its bytes are checked.)

      7. **`AUDIT`, answering `N`.** Expect **`Total errors found 0`**. An
         error naming a LAYER (`10`, `28`, `29`) or a material (`2E`–`3B`) is
         this writer's: quote it whole.
      8. **`LAYER`** (the Layer Properties Manager), with the **Material**
         column shown (right-click a column heading if it is not). Expect
         **`0` → `Global`, `WALLS` → `Concrete`, `FINISH` → `Plaster`.** Say
         what each row reads.
      9. **Select the `WALLS` line** and open **Properties**. Its Material
         should read **`ByLayer`**. Then **`MATBROWSEROPEN`**: `Concrete` and
         `Plaster` should each show as in use (the reference application marks a
         material a layer names); say whether either is offered for purge.
      10. **`SAVEAS`, the 2018 DWG format, a new name — and send it.** Draft's
          reader on the re-save says whether the reference application kept each
          layer's material handle where this writer put it.

      | if you see | it means |
      |---|---|
      | `AUDIT` names a LAYER | the LAYER's handle stream — the material handle sits between the plot style and the linetype; quote the message |
      | a layer reads `Global` where `Concrete` or `Plaster` was expected | the reference application did not follow the handle — say which layer |
      | the column is missing from step 8 even after asking for it | not this writer's; say so and skip it |
      | the `WALLS` line's Material is not `ByLayer` | the line's own material flags, which this writer leaves at 0 (by layer) |

      **Not exercised by this file**: a layer naming a material that cannot
      be written (it names `Global`, and the save says so — tested, not
      shipped as a sample, because the sample must say nothing).

13. **SHEETS (§9 layouts) — ⚠⚠ WRITTEN 2026-10-02, NOT YET OPENED IN THE
    REFERENCE APPLICATION.** Until now a DWG from Draft held no LAYOUT, an empty
    `ACAD_LAYOUT`, an empty `*Paper_Space`, and its report said *"Sheets are not
    written yet"*. `dwgExportLayouts.ts` and `dwgLayout.ts` now write them.
    - **When.** Every sheet goes out when ANY sheet holds an object; when all
      are empty none does (`dwgSheetsToWrite`), so a drawing whose only sheet
      is the untouched `Sheet 1` every new drawing starts with is written
      byte-identical to before — the file the four re-save tests compare.
      Empty sheets that are anything else are counted (`sheetsEmpty`).
    - **What is written**: `Model`'s LAYOUT at handle 34 and the first sheet's
      at 38 (the two gaps in the fixed handles, so no other object moves); a
      LAYOUT per sheet — fixed type `0x52`, NO class row, as the reference
      application's re-saves; `ACAD_LAYOUT`'s entries in name order, soft
      owners; every sheet's BLOCK_HEADER named `*Paper_Space`, the first at 35
      (BLOCK CONTROL's paper space, its entities entmode 1), each other one
      owning its entities (entmode 0) with its BLOCK named `*Paper_Space0`,
      `*Paper_Space1`… — **the header bare and the BLOCK numbered, `*D`'s rule
      again**, as the library's `*Paper_Space0` and `basement.dwg`'s
      `*Paper_Space14`; each non-active header counted in BLOCK CONTROL, first;
      the paper's own VIEWPORT first on a sheet that has a window (the reference
      application takes a sheet's first VIEWPORT as its own view), and every
      Draft viewport as a VIEWPORT: centre, size, the model point as the view
      centre, `height / scale` as the view height, the lock bit `0x4000` and the
      off bit `0x20000`; the header's `PLIMMIN`/`PLIMMAX`/`PEXTMIN`/`PEXTMAX`
      the first sheet's.
    - **The oracle**: the reference application's own bytes. `writeDwgLayout`
      re-encodes all 22 committed LAYOUTs bit for bit — the 8 the reference
      application CREATED in its four re-saves of Draft's DWGs (CRC included),
      the library's 6 and the corpus extract's 8; `writeDwgViewport` re-encodes
      `basement.dwg`'s 4 VIEWPORTs. Every LAYOUT field Draft does not set is the
      re-saves' fresh `Layout1`'s (the four agree on every field), every
      VIEWPORT field the corpus's ten share. **Finding: §20.4.84's
      `Viewport count` is a `BL`, not an `RL`** — the reason `readDwgLayout`
      read 17,079,716; all 26 AC1032 LAYOUTs land on their string stream with
      it. And the R2013 object bit on a LAYOUT is set exactly when the data
      storage section holds a record for it (the `Model` thumbnail), so Draft
      writes 0. Round trip: `importDwg` reads every sheet, paper, object and
      viewport field back exactly (`dwgExportLayouts.test.ts`). ezdxf reads DXF
      only; no third-party converter.
    - **Not written, and said**: a viewport with a non-rectangular boundary
      (`viewportBoundary`), a 3D view (`viewportView`), per-viewport layer
      overrides (`viewportOverrides`), or no size (`viewportEmpty`) — each
      would show the recipient MORE than the drafter's sheet; a sheet's page
      setup, own plot settings and plot style table (`layoutPlotSettings`) — a
      sheet goes out with the reference application's own unset page: no
      printer, no media, and its paper as its LIMITS, which is where Draft's
      reader takes it from; a renamed sheet (`layoutRenamed`).
    - ⚠ **Departures from every real file, each on the checklist**: no
      extension dictionary on a VIEWPORT (all 10 real ones hold an
      `ASDK_XREC_ANNOTATION_SCALE_INFO` XRECORD) and no visual style (all 10
      name a VISUALSTYLE; this writer writes none); `Model`'s last active
      viewport null (the reference application's own `Model` names the `*Active`
      VPORT, which this writer has no table for); the own view's extent is the
      paper (the corpus's are the view last zoomed to); a LAYOUT's extents are
      what the sheet holds, or the paper — INFERRED. ⚠ A window at scale exactly
      1 whose view centre is its own paper centre reads back as a paper space's
      own view and is skipped — `dwgIsPaperSpaceOwnView`'s rule, shared with the
      DXF door.
    - **The sample**: `samples/draft-written-layouts-AC1032.dwg`, a SEPARATE
      file, checked byte for byte. Regenerate with
      `DWG_EXPORT_LAYOUTS_SAMPLE=samples/draft-written-layouts-AC1032.dwg
      npx vitest run src/io/dwgExportLayouts.test.ts`.

    - ⛔⛔ **THE CHECKLIST — by hand, in the reference application, on
      `samples/draft-written-layouts-AC1032.dwg`.** Inches. Model space holds a
      96 × 48 rectangle with both diagonals. Three sheets, handles in hex:
      **`A-101`** (LAYOUT `26`, 36 × 24) — a border, the text `PLAN`, a window
      `2E` at `1/4" = 1'-0"` (24 × 16 centred on (13, 12)) and a LOCKED window
      `2F` at 1:8 (8 × 6 at (30, 16)); **`A-102`** (LAYOUT `31`, 17 × 11) — a
      border and a window `36` at 1:16 that is OFF; **`Cover`** (LAYOUT `38`,
      11 × 8.5), empty. `Model`'s LAYOUT is `22`. A fourth window, with a
      triangular boundary, was refused and is not in the file. **Close without
      saving** — except at step 9.

      1. **`AUDIT`, answering `N`.** Expect **`Total errors found 0`**. An
         error naming *AcDbLayout*, *AcDbViewport*, *AcDbBlockTableRecord*,
         `*Paper_Space`, or a handle from `22` to `3A`, is this writer's: quote
         it whole.
      2. **The tabs**: `Model`, `A-101`, `A-102`, `Cover`, in that order.
         `-LAYOUT` → `?` lists the same four.
      3. **Click `A-101`.** A 36 × 24 sheet with its border and `PLAN`; the big
         window shows the whole rectangle and its diagonals, centred; the small
         one shows the plan's middle at 1:8. **Say what paper the reference
         application shows** — the sheet's 36 × 24, or a default size (the paper
         travels as the LIMITS, with no printer and no media named): that answer
         decides whether this writer must name a media size.
      4. **Select each window and check Properties**: `2E` Standard scale
         **1/4" = 1'-0"** (custom 0.0208), Display locked **No**, On **Yes**;
         `2F` scale **1:8**, Display locked **Yes**. Try to zoom inside `2F`
         (double-click into it, scroll) — the scale must not change.
      5. **Click `A-102`.** The border and window `36`, whose frame shows and
         whose inside is EMPTY — Properties: On **No**. Switch it on: the
         rectangle appears at 1:16. `U`.
      6. **Click `Cover`**: an 11 × 8.5 sheet, empty — or the reference
         application's default paper; say which.
      7. **`PAGESETUP` on `A-101`**: say what it shows for printer and paper.
         Expect *None* and no media — this writer names neither.
      8. **`AUDIT` again, `N`.** Still 0.
      9. **`SAVEAS`, the 2018 DWG format, a new name — and send it.** The
         re-save is the witness: the reference application's own re-encoding of
         a sheet, a locked and an off window, and whatever it adds (the viewport
         dictionaries, a visual style, an `*Active` VPORT) is what this writer
         can copy next.

      | if you see | it means |
      |---|---|
      | the file refuses to open, or `AUDIT` names a layout | the LAYOUT or the `*Paper_Space` frame — quote it whole |
      | a tab missing, or `Cover` missing | the dictionary entry or the layout record — `AUDIT` should say which |
      | `A-102`'s border on `A-101`, or nothing on `A-102` | the non-active sheet's entmode or owner |
      | a window showing the wrong part of the plan, or at the wrong size | the view centre or view height — say the scale Properties reports |
      | the first window behaves as the sheet itself (cannot be selected, or the sheet zooms) | the own view is not taken as such — the reference application's first-VIEWPORT rule |
      | `2F` not locked or `36` on | the status bits `0x4000` / `0x20000` |
      | the paper wrong size | the LIMITS are not where the reference application takes the paper from — the media must be named |

      **Not exercised by this file**: a block reference, a dimension or a
      hatch on a sheet (each goes through the same writer as model space's),
      and every refused viewport kind.

14. **3D SOLIDS, as POLYFACE MESHES — ⚠⚠ WRITTEN 2026-10-02, NOT YET OPENED IN
    THE REFERENCE APPLICATION.** Until now every Draft solid was left out of a
    DWG and counted.
    - **Why a mesh and not a 3DSOLID — the decision, with its evidence.** A
      DWG 3DSOLID is an ACIS model; from R2013 the model is SAB in
      `AcDb:AcDsPrototype_1b`, keyed by the entity's handle
      (`docs/formats/DWG_SOLIDS_SCOPE.md` §1). (a) Writing one needs that section's
      container AND an ACIS body the reference application's modeller (ASM 232)
      accepts. Draft READS SAB, so a written body would read back — **Draft
      agreeing with Draft**; nothing here can say whether the reference
      application accepts it: no reference application, no third-party
      converter, no ACIS kernel, and no fixture holds a body Draft wrote. A body
      the reference application rejects is a solid that vanishes or a file that
      will not open. **Not provable, so not done.** (b) A POLYFACE MESH is a
      fixed-type record every version of the reference application reads; the
      shape arrives, the solidity does not — and the save says so (`solidMesh`).
      **Done.** (A MESH — AcDbSubDMesh — is a class object with a longer record;
      nothing witnesses either, and the polyface is the one with reference bytes
      in the specification.)
    - **What is written**: per solid, the POLYLINE (`0x1D`: numverts, numfaces,
      the owned count), one VERTEX (`0x0D`, flags 192, the point) per welded
      position, one face VERTEX (`0x0E`, four 1-based indices, 0 ending a
      triangle, a negative index hiding a fan's inner seam) per face, then the
      SEQEND — ascending handles, each child entmode 0, owned by the polyline,
      on its layer; the polyline's handle stream lists every child then the
      SEQEND as code-3 hard owners. The faces are `solidFacesOf`'s at the DXF
      writer's 0.01, welded on the EXACT coordinate; a quad stays a quad. In
      model space, on a sheet or inside a block.
    - **The oracle**: **no DWG on this machine holds a polyface, a polygon
      mesh, a MESH or a 3DFACE** — 0 in 37 drawings (fixtures, the library model,
      the corpus; counted 2026-10-02). What stands in: the reference R13 bytes
      for all three records in the specification's examples (§20.4.33.1,
      §20.4.14.1, §20.4.15.1), each decoded to land exactly on its handle
      stream — 4 vertices and 3 faces, flags **192** and point (1, 2, 3),
      indices **1, 3, 2, 0** (`dwgPolyface.test.ts`); the R2004+ owned list
      measured on `basement.dwg`'s 38 2D POLYLINEs (code 3, where §20.4.33
      says soft pointers — 84 of 84 say otherwise); and the round trip:
      `importDwg` reads every polyface back (through `dxfMesh.ts`'s
      `polyfaceMesh`, the DXF door's reader) to the same triangles, double for
      double, closed bodies closed.
    - **Not written, and said**: a body with nothing to mesh (`solidEmpty`) or
      with more than 32,767 positions or faces (`solidTooLarge` — every count
      and index is a signed `BS`; refused rather than split into several
      objects). **Surfaces** (`surface`) and **regions** stay unsupported and
      named. The solid's parameters, history and exact surfaces do not travel:
      that IS `solidMesh`.
    - **The sample**: `samples/draft-written-solids-AC1032.dwg`, a SEPARATE
      file, checked byte for byte. Regenerate with
      `DWG_EXPORT_SOLIDS_SAMPLE=samples/draft-written-solids-AC1032.dwg
      npx vitest run src/io/dwgPolyface.test.ts`.

    - ⛔⛔ **THE CHECKLIST — by hand, in the reference application, on
      `samples/draft-written-solids-AC1032.dwg`.** Millimetres. Seven
      polyface meshes, handles in hex: a box 40 × 20 × 10 at the origin
      `29`; a cylinder r 10, h 30 on layer `SOLIDS`, standing at (80, 10) with
      its base at Z 5 `39`; a sphere r 12 at (130, 10) `19A`; an L-shaped
      prism 8 high at (0, 60) `18C7`; a 20 mm cube at (80, 60) turned 30°
      about X `18E3`; a tetrahedron with 16 mm legs at (130, 60) `18F3`; and
      block `PEG` (a 4 × 4 × 12 box, `1900`) inserted at (0, 110) `18FD`.
      **Close without saving** — except at step 8.

      1. **`AUDIT`, answering `N`.** Expect **`Total errors found 0`**. An
         error naming *AcDbPolyFaceMesh*, *AcDbPolyFaceMeshVertex*,
         *AcDbFaceRecord* or *AcDbSequenceEnd*, or a handle above `28`, is this
         writer's: quote it whole.
      2. **`VSCURRENT` → `Shaded`, `-VIEW` → `SWISO`.** Seven closed bodies, no
         holes, no faces missing or flipped dark; the cylinder and sphere
         faceted; the cube tilted; the L's inside corner filled.
      3. **`LIST` the box `29`**: *Polyface mesh*, **8** vertices, **6** faces.
         The tetrahedron `18F3`: 4 and 4.
      4. **`MASSPROP` is not offered for a mesh** — expected; say if it is.
         Then **`CONVTOSOLID`** (or `MESHSMOOTH` then `CONVTOSOLID`) on the box:
         say whether it becomes a 3D solid, and `MASSPROP` gives volume
         **8000**.
      5. **`-VIEW` → `TOP`, `VSCURRENT` → `2dwireframe`.** The edges you see:
         every facet edge of the cylinder and sphere is expected; an EXTRA
         diagonal across a flat face is not (it would be a fan seam that should
         be hidden — none is expected in this file).
      6. **`PEG`**: `BEDIT` or `REFEDIT` it — the 4 × 4 × 12 box is inside.
      7. **`AUDIT` again, `N`.** Still 0.
      8. **`SAVEAS`, the 2018 DWG format, a new name — and send it.** The first
         witness of a polyface in the reference application's own spelling at
         R2018.

      | if you see | it means |
      |---|---|
      | the file refuses to open, or `AUDIT` names a polyface | the POLYLINE, a VERTEX or the SEQEND — quote it whole |
      | a body missing, the rest there | the reference application read the polyline and discarded it — `AUDIT` should name it |
      | a body made of spikes or crossing faces | the face records' indices — 1-based, 0 ending a triangle |
      | dark or inside-out faces in Shaded | the winding `solidFacesOf` gives, written as is |
      | a body where it should not be, or flat | the VERTEX point or its flags (192) |
      | `PEG` empty | a polyface owned by a block header |

      **Not exercised by this file**: a body past 32,767 positions (refused),
      a fanned face (`solidFacesOf` gives none of more than four corners for
      these shapes — the fan is held by `dwgPolyface.test.ts` alone), and a
      solid on a sheet.

---

## Class 5 — sections Draft has never parsed at all

`dwgImport.ts` names exactly three: `AcDb:AcDbObjects` (:1547), `AcDb:Handles`
(:1548), `AcDb:Classes` (:1556). The three files each declare **14 descriptions**.

| Section | Parsed? | Why a writer cannot skip it |
|---|---|---|
| `AcDb:Header` | **no** | ⚠⚠ **the drawing's variables** — units, extents, current layer, dimension settings. 1,148 / 945 / 1,129 bytes. The single largest gap in this document. |
| `AcDb:AuxHeader` | **no** | 129 / 123 / 129 bytes, opens `ff 88 01` (basement) or `ff 77 01` (the other two) |
| `AcDb:ObjFreeSpace` | **no** | 89 bytes in **all three** |
| `AcDb:Template` | **no** | 6 / 6 / 44 bytes |
| `AcDb:RevHistory` | **no** | 16 bytes in **all three** |
| `AcDb:SummaryInfo` | **no** | 74 / 76 / 76 bytes, uncompressed |
| `AcDb:Preview` | **no** | the thumbnail; `DwgHeader.previewOffset` reaches it and nothing reads it |
| `AcDb:AppInfo`, `AcDb:AppInfoHistory` | **no** | uncompressed, name the producing application |
| `AcDb:FileDepList` / `AcDb:AcDsPrototype_1b` | **no** | ⚠ present in one file or the other, never both |
| *(nameless, 0 pages, id 0)* | **no** | see 2.4 |

**Knowable from the three files:** the *bytes* of every one of these, yes — they
are on disk and decompressible with the shipped reader. Their *structure*, no;
that is §5 of the specification, and none of it has been read here.

⚠ `AcDb:ObjFreeSpace` at **89 bytes in all three** and `AcDb:RevHistory` at **16 in
all three** are constants a writer can very likely copy. `AcDb:Header` is not.

---

## Open, and flagged as unconfirmed

Named separately rather than folded into the counts above.

1. **The object-map CRC-16 (2.7).** 576 parameter combinations, 0 hits. The byte
   range is a second unknown I did not vary properly. Take it from §2.14.
2. **Every object's trailing 2-byte CRC (4.4).** The *position* is proved
   38,004/38,004; the *algorithm* is presumably the same §2.14 CRC and is
   unverified.
3. **`AcDb:Classes`' 2-byte CRC (2.6).** Length inferred from one comparison pair.
4. **Page padding contents (4.1).** I measured lengths, not bytes.
5. **File-header `0x2C` and `0x30` (2.3).** Values captured; what they address is
   not established, and an address field guessed wrong fails silently.
6. **Gap rows and the gap-tree fields (2.5, 2.1).** Zero in all three files, so
   **not knowable here**. An argument for a gapless writer.
7. **Whether over-allocating a system page is legal (4.1).** All three files show
   the same shape; that is consistency, not proof.
8. **`DwgMText`'s extents height and width (2.8).** Undocumented and absent from
   DXF, so **the DXF twin cannot settle them** — the one place the project's best
   oracle does not reach.

   ⚠⚠ **2026-09-23: this stopped being hypothetical.** `exportDwg` now writes
   MTEXT, and it ESTIMATES both — `estimateTextWidth`'s over-estimate and one
   line-pitch per extra line; see `emitText` in `src/io/dwgExport.ts`. Measured
   since: on the corpus they are the ink's own size (a one-line MTEXT's extents
   height is 1.00–2.11 of its text height, median 1.028, over 995 records).
   `readDwgMText` still discards both, so **only the reference application
   opening the sample can say whether an estimate there matters.**

   ✅ **It did, 2026-09-23, and it does not reject them.** The reference
   application opened the sample and its `SAVEAS` recomputed the one MTEXT's
   extents: height 7.3987 against Draft's 7.2, width 27.3908 against 20.46 — the
   width estimate 25% SHORT on capitals in Helvetica Neue, where
   `estimateTextWidth` calls itself an over-estimate. Every other bit of the
   record came back unchanged. Pinned in `src/io/dwgRefappResave.test.ts`; not
   tuned, on one record in one font.

   ⚠ **2026-09-24, two more, from the dimension re-save:** a dimension's
   one-line MTEXT at height 2.5 has the reference application's extents height
   2.5385 against Draft's nominal 2.5, and width 19.958 against 17.05 for
   `20.0000 TYP` and 12.405 against 10.85 for `30.0000` — the width again 15%
   and 13% SHORT. The height now matters beyond the extents: the reference
   application centres a dimension's text on it, so its default text position is
   0.019 above Draft's. `dwgRefappResaveDimensions.test.ts`.

---

## What this document does not cover

- **Entity coverage.** The three files carry 293–298 distinct object type codes,
  254–257 of them ≥ 500 (class-list types). The reader implements roughly two
  dozen. That is a scope decision, not a knowledge gap, so it is not counted here.
- **`AcDb:Header`'s contents.** Named as the largest gap; not surveyed.
- ⛔⛔ **Compression on the write side — THIS ENTRY WAS THE DEFECT.** It read
  *"`dwgCompress.ts` already exists and is deliberately literal-only"*, which
  removed the compressor from this gap list entirely. **It was the gap.** Every
  DWG Draft wrote was refused by the reference application because its type-2
  streams ended `11` where every stream it writes ends `11 00 00` — proven
  2026-09-19 by a single-variable experiment on a real drawing, and fixed in two
  bytes.

  ⚠ *"Already exists"* was true and *"deliberately literal-only"* was true. **The
  entry was accurate and its effect was to stop anyone looking**, which is why it
  is corrected here rather than struck out. See `docs/formats/DWG_TYPE2_ENCODER.md` for what
  the reference application's encoder actually does, measured across 841
  streams.

---

*Survey by inspection of `src/io/convert/dwg.ts` (4,690 lines), `src/io/dwgImport.ts`,
and probes against `basement.dwg` (AC1032), `6200-004 GUEST ROOM.dwg` (AC1024) and
`Amalagtive_template.dwt` (AC1032). Probes live in the session scratchpad and touch
nothing in the repository.*
