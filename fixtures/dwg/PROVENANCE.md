# DWG fixtures committed whole — where they came from

The other DWG fixtures are JSON extracts: object bytes cut out of the real
drawings at `~/Dev/Test files/CAD/` by a generator in `tools/`, because those
drawings are large, live outside the repository and are not Draft's to publish.
**Since 2026-10-10 the extracts are not in the repository either** — see *The
private root* below. **The files here are the exception, committed whole**, and
each needs the three facts below to be one.

## ⚠⚠ The private root — where the real-drawing data lives, and what a test does without it

Draft 0.6.6 is published as open source (ruled 2026-10-10: move the data out, and
let its tests skip). The drawings the extracts were cut from are real jobs, and the
extracts carried their people: a client's name, a site address, another firm's
title block, a contact's phone and email — some of it only inside base64, where
a text search cannot see it. So:

| | |
|---|---|
| **the root** | `$AMDR_PRIVATE_FIXTURES`, or `$HOME/Dev/Test files` when that is unset — the folder the corpus tests already read (`src/testing/privateRoot.ts`) |
| `CAD/`, `Mesh/`, `PDF/` | the original files, as before |
| `draft-fixtures/` | the 38 extracts that were `fixtures/dwg-*-real.json`, `fixtures/dwg-small-sections.json`, `fixtures/dxf-*-real.dxf` and their `.expected.json`, under the same names and byte-identical |
| `draft-fixtures/private-names.json` | the real spellings behind the invented ones the source uses (`realName`), and the strings `src/realDrawingsOut.test.ts` forbids in the tree |
| `library/` | the library model's full-size saves, and — since 2026-10-18 — `library-sketch-AC1021.dwg`, the 2007 save that was committed here, byte-identical (see *The 2007 save, moved to the private root* below) |

- **With the root present** — the development machine, where the gate runs — every test
  that read an extract runs exactly as before.
- **Without it** a suite that needs a missing file declares ONE skipped test whose
  NAME is the reason (`SKIPPED: private fixtures absent under <root> … set
  AMDR_PRIVATE_FIXTURES`), and its body never runs — `describePrivate` /
  `itPrivate` in `src/testing/privateFixtures.ts`. Nothing fails.
  `tools/testCensus.mjs` excuses the lower declared count only in a file whose
  run shows that placeholder.
- **To see what a public clone sees**, point the variable at an empty directory:
  `AMDR_PRIVATE_FIXTURES=$(mktemp -d) npx vitest run`.
- **The source names no real job, client or contact.** It writes invented
  stand-ins — the job `6200-004 GUEST ROOM`, the surname `fenwick` — and a test
  that opens a corpus file or compares a value a real drawing holds passes the
  stand-in through `realName()`.
- **To regenerate an extract**, run its generator in `tools/` as before: it reads
  `CAD/` and writes `draft-fixtures/` under the root.
- **What still runs everywhere** is listed in `src/io/realDrawingsOutCoverage.test.ts`,
  with what could NOT be given a public witness.

⚠ The four `library-*` files in the table below are the author's own drawings and
stay here (a correction made 2026-10-10); so do the re-saves of Draft's sample made
in the format owner's own CAD program, called *the reference application* below.
A fifth, the 2007 save `library-sketch-AC1021.dwg`, was here until 2026-10-18 and
is now in the private root — see *The 2007 save, moved to the private root* below.

| file | sha256 | bytes | origin |
|---|---|---|---|
| `refapp-resaved-draft-sample-AC1032.dwg` | `322d9e950fcde701a3647236769623aa0494d5ee97dc0e705707f22fd019156e` | 104,894 | **The reference application (2027 release) on macOS, 2026-09-23, by the author.** The input was `samples/draft-written-AC1032.dwg` as written at `70cc1293` (sha256 `d45d0853…`, 240,985 bytes). The author opened it, ran `AUDIT` answering **N** — so nothing was repaired — and wrote it back with `SAVEAS` as AC1032. **Anonymised on 2026-10-18** (see *The AC1032 saves, anonymised* below; it was `ec46b71cdbf94c276e53ea75bc27bdd9b4ae94a497b2ae5388500658a7a4a486` as received). |
| `refapp-resaved-blocks-AC1032.dwg` | `99c1598fef96eac4ffa238857e4523eb51065cc95b5e4f28e452aae4e795a082` | 20,112 | **The reference application (2027 release) on macOS, 2026-09-23, by the author** — the first re-save of a sample with a BLOCK in it. The input was `samples/draft-written-AC1032.dwg` as written at `5a67f152` (merged as `9ce566a7`; sha256 `f2e6fa5a…`, 240,985 bytes). The author ran `AUDIT` — *"Total errors found 0 fixed 0"*, one block audited — `-BLOCK ?` (one user block, `MARK`), `LIST` on both references, looked at their grips, and wrote it back with `SAVEAS` as AC1032. Compared in `src/io/dwgRefappResaveBlocks.test.ts`. **Anonymised on 2026-10-18** (see *The AC1032 saves, anonymised* below; it was `8beaa7ade11db5f3b19f1d9ace721e5b6c1da76d9a48c3cd91ee38094a059b04` as received). |
| `refapp-resaved-curves-AC1032.dwg` | `2bf228d0303060bf6e02a2796f3c93cd864f3c566b3983a61ad2b57f180ff603` | 19,307 | **The reference application (2027 release) on macOS, 2026-09-23, by the author** — the first re-save of a sample with an ELLIPSE, a SPLINE or a HATCH in it. The input was `samples/draft-written-AC1032.dwg` as merged at `db593b29` (sha256 `3995948433fe…`, 240,985 bytes). The author ran `AUDIT` — *"Total errors found 0 fixed 0"* — `LIST` on both ellipses and the spline, `AREA` on both hatches, and wrote it back with `SAVEAS` as AC1032. Handed over by the PM session in its scratchpad; the sha256 was checked on arrival against the prefix the PM reported. Compared in `src/io/dwgRefappResaveCurves.test.ts`. **Anonymised on 2026-10-18** (see *The AC1032 saves, anonymised* below; it was `ba0e5f4f141fd7bded6acc12d00e7e0400ade18ccddd55cf0b60a7187b14836d` as received). |
| `refapp-resaved-draft-sample-dimensions-AC1032.dwg` | `6c78d48faaa9cecfce1091f9448cda288cd1ec9215e11257bab76dd968a94192` | 109,799 | **The reference application (2027 release), 2026-09-24, by the author** — the first re-save of a sample with a DIMENSION, a DIMSTYLE, an attribute or a flag-16 hatch island in it. The input was `samples/draft-written-AC1032.dwg` as committed at `8fe62569` (md5 `6d04ed25a44f9463e458dd2914fbdcdb`, sha256 `cc0b30aef8dd…`, 240,985 bytes — unchanged at `a6d5f8be`). The author ran the dimension checklist — `AUDIT` answering **N**, *"Total errors found 0 fixed 0"*, before and after; `DIMSTYLE`; the layer list; `LIST` on both dimensions; `DIMEDIT` Home; the grip STRETCH; `REGENALL` — and wrote it back as AC1032. ⚠ **Saved AFTER the stretch, which was not undone** — measured, not reported: the horizontal dimension (handle 69) reads second point (40, 40), 10-point (40, 45), measurement **30**, and the reference application redrew its `*D` block (Draft's 91–99 replaced by 220–228). The vertical one is byte-identical. Handed over as `3b8e5079-draft-written-AC1032.dwg` in the session's uploads. Compared in `src/io/dwgRefappResaveDimensions.test.ts`. **Anonymised on 2026-10-18** (see *The AC1032 saves, anonymised* below; it was `387c42c117d5ca229c3e4c7de3f1b24fc0ed5bfae05461896d27ca560309a02c` as received). |
| `library-sketch-solids-AC1032.dwg` | `978a9add8d2740c364018f8f2d0b8f97e96ce86932fe8e6a11af87e7f5301fa7` | 1,685,996 | **The author's own model — a library building on its site — contributed on 2026-09-24 as a test fixture** (the approval to commit it was relayed by the PM the same day). Uploaded as `Library_sketch_01.dwg`; written by the reference application (its ACIS models say `Autodesk AutoCAD`, `ASM 232.0.1.65535 OSX`), AC1032, `INSUNITS` 1. **Not made from Draft's sample** — unlike every other file here it is the author's own drawing, committed with the author's consent. See the section below. **Anonymised on 2026-10-18** (see *The AC1032 saves, anonymised* below; it was `dbfbe8c9aa64fee292791a235140d1149ebfc9591c8080508e508ad0ccefed75` as received). |
| `library-final-model-AC1015.dwg` | `6029c20906c0993abd50e662da25ce16f842980bd2d42c62e9c834f465a8dc56` | 7,217,869 | **The same final model saved by the reference application as AC1015 (2000)** — sent by the author on 2026-09-24 as `2000_Library_final_model.dwg` in the same oracle set, committed under the same consent. **Anonymised on 2026-10-18** (see *The 2000 and 2004 library saves, anonymised* below; it was `4fe43ba62a9ba34f5c1c3bc59c0e819f2af0fb2feefc13b90b650690193d7274` as received). The largest fixture here (R2000 is uncompressed); tested by ONE import in `src/io/dwgR2000Import.test.ts` against the AC1032 row below. |
| `library-final-model-AC1018.dwg` | `d3e3261ea998188c0cb0fb8bfb17927adcb33c40707a5c49869161601e091a5d` | 2,963,047 | **The author's library "final model", saved by the reference application as AC1018 (2004)** — sent on 2026-09-24 as `2004_Library_final_model.dwg` with the same model in 2000 and 2018, as the oracle set for the pre-2010 readers; committed under the same consent as the rows above (relayed by the PM: the author has allowed the library as a fixture). **Anonymised on 2026-10-18** (see *The 2000 and 2004 library saves, anonymised* below; it was `c5b1a6f049382b1a92964603bff04515332c3f175392a79827e44f8e38cb772b` as received, which is the copy kept with the private sources under `library/` in the private root — so the two are no longer byte-identical). **Its twin is the AC1032 row below** — `src/io/dwgR2004Import.test.ts`. |
| `library-final-model-AC1032.dwg` | `01759fdb4ac4f9463619ec130c72b7223050937f01873274189d124c1713fc36` | 1,752,304 | **The same final model saved as AC1032 (2018)** — uploaded as `2007_Library_final_model.dwg`; the "2007" is the author's project folder, not the format. The reference the 2004 (and, to come, 2000) saves are compared against. Not the same drawing as `library-sketch-*`: 10,545 2D entities and 839 ACIS models against the sketch's 2,329 and 749. **Anonymised on 2026-10-18** (see *The AC1032 saves, anonymised* below; it was `20b8826fdba30b520675df178d9d9d517eec21795e31d39ca359d4df97ba123e` as received). |

## The 2000 and 2004 library saves, anonymised (2026-10-18)

The owner ruled on 2026-10-18 that these two be re-saved anonymised. Both held the
name of the computer account that saved them, and the 2000 save a
`/Users/<name>/Downloads/…` path as well. Rather than a new save from the reference
application, the identifying bytes were **replaced in place, the same length**, by
the neutral account name `user` (lower case, as the original was), and every
checksum covering a changed byte was recomputed with Draft's own code. Nothing
else in either file moved: same length, same page addresses, same object offsets.

| | `library-final-model-AC1015.dwg` (R2000) | `library-final-model-AC1018.dwg` (R2004) |
|---|---|---|
| the account name in a `/Users/<name>/Downloads/…` path, in one XRECORD (handle `0x31847`) | 1, 8-bit, byte-aligned | 1, 8-bit, **one bit off a byte boundary**, inside the compressed `AcDb:AcDbObjects` |
| the account name in the `DWGPROPS COOKIE` XRECORD (handle `0x31f1c`) | 1, 8-bit | — |
| the account name as `AcDb:SummaryInfo`'s last-saved-by | — (R2000 has no such section) | 1, 8-bit, uncompressed section |
| the account name in `AcDb:AppInfoHistory`'s summary property set (property 8, the last author) | — | 1, UTF-16LE, uncompressed section |
| bytes changed in the file | 12 | 34 |

**How the checksums were redone.**

- **Object CRCs** — each XRECORD that changed got its two CRC bytes recomputed
  with `dwgObjectCrcBytes` (`src/io/convert/dwgObjectCrc.ts`). Afterwards **16,105
  of 16,105** objects in the 2000 file and **16,097 of 16,097** in the 2004 file
  carry a valid CRC.
- **The compressed page (2004).** Draft's compressor writes literal-only streams,
  so recompressing the page would have changed its length and moved every page
  after it. Instead the page's type-2 stream was decoded with a trace of which
  input LITERAL byte each output byte came from, and the six output bytes that had
  to change (five for the shifted name, one for the CRC) were changed at their
  literals. No back-reference in the page copies from those literals, which was
  checked rather than assumed: the edited stream, decompressed with
  `decompressDwgType2`, equals the intended section bytes exactly. The stream's
  length did not change.
- **Data page checksums (2004)** — the three pages that changed (SummaryInfo,
  AppInfoHistory, and the objects page) got both of their header checksums
  recomputed with `dwgDataPageChecksums` (`src/io/convert/dwgChecksum.ts`), and the
  header re-masked with `dwgDataPageMask`. The instrument was proved first: the
  stored checksums of all **246 of 246** data pages reproduce on the original
  file, and all 246 are valid afterwards.
- **What needed nothing.** The R2000 file header, header-variables section, class
  section and object map are untouched, and their CRCs cover none of the changed
  bytes; in the 2004 file the system header, page map and section map are
  untouched. `AcDb:AppInfoHistory`'s sixteen-byte value before each entry is NOT a
  hash of its text — it is the same in saves whose text differs, and for this entry
  it is the property set's own `fmt_id` GUID — so it stays as it was.

**What proves the files are still valid.** Draft imports each one with the
same result as before, field for field — the whole import result serialised and
compared, 11,275 entities, 13 blocks, 61 layers, 2 layouts, 839 solids placed, nothing
unreadable — and every test that reads them (`src/io/dwgR2000Import.test.ts`,
`src/io/dwgR2004Import.test.ts`) passes unchanged. ⚠ No test pinned either file's
SHA-256, so none was re-pinned. ⚠ It is NOT proven that the reference application
still opens them: nothing here can run it. Everything it is known to check — the
object CRCs and the page checksums — was recomputed and verified.

⚠ **The AC1021 save could not be cleaned this way** — see the end of the next
section — and is no longer here: it moved to the private root (*The 2007 save,
moved to the private root*, below).

## The AC1032 saves, anonymised (2026-10-18)

The owner ruled on 2026-10-18 that the remaining saves be patched the same way as
the 2000 and 2004 ones. Each AC1032 file held the saving account's name three times,
all as UTF-16LE text, and each occurrence was replaced in place by `user` (same
length, same bit offset, the original's case):

| where | what | how it sat |
|---|---|---|
| `AcDb:SummaryInfo` | the last-saved-by string | byte-aligned, in an uncompressed section |
| `AcDb:AppInfoHistory` | the summary property set's last-author property | byte-aligned, in an uncompressed section |
| `AcDb:AcDbObjects` | a `/Users/<name>/…` path in one XRECORD (type 79) | **two bits off a byte boundary**, inside the compressed (type-2) objects section |

| file | XRECORD handle | bytes changed in the file | data page checksums valid after | object CRCs valid after | SHA-256 re-pinned in | new SHA-256 |
|---|---|---|---|---|---|---|
| `refapp-resaved-blocks-AC1032.dwg` | `0x97` | 37 | 14 / 14 | 142 / 142 | `src/io/dwgRefappResaveBlocks.test.ts` | `99c1598fef96eac4ffa238857e4523eb51065cc95b5e4f28e452aae4e795a082` |
| `refapp-resaved-curves-AC1032.dwg` | `0x9c` | 39 | 14 / 14 | 147 / 147 | `src/io/dwgRefappResaveCurves.test.ts` | `2bf228d0303060bf6e02a2796f3c93cd864f3c566b3983a61ad2b57f180ff603` |
| `refapp-resaved-draft-sample-AC1032.dwg` | `0x98` | 39 | 17 / 17 | 134 / 134 | `src/io/dwgRefappResave.test.ts` | `322d9e950fcde701a3647236769623aa0494d5ee97dc0e705707f22fd019156e` |
| `refapp-resaved-draft-sample-dimensions-AC1032.dwg` | `0xe5` | 37 | 17 / 17 | 193 / 193 | `src/io/dwgRefappResaveDimensions.test.ts` | `6c78d48faaa9cecfce1091f9448cda288cd1ec9215e11257bab76dd968a94192` |
| `library-final-model-AC1032.dwg` | `0x31847` | 10,615 ⚠ (page re-encoded, below) | 238 / 238 | 14,380 / 14,380 | none | `01759fdb4ac4f9463619ec130c72b7223050937f01873274189d124c1713fc36` |
| `library-sketch-solids-AC1032.dwg` | `0x12036` | 39 | 232 / 232 | 5,550 / 5,550 | none | `978a9add8d2740c364018f8f2d0b8f97e96ce86932fe8e6a11af87e7f5301fa7` |

**How the occurrences were found.** Every section was assembled (decompressed) with
Draft's own reader and scanned, with the raw file, for the name as 8-bit and as
UTF-16LE text at all eight bit offsets; nothing is printed or written but counts and
offsets. Afterwards the same scan finds **0** in every assembled section and in the
raw file.

**How the checksums were redone.**

- **Object CRCs** — R2010+ sizes an object differently from R2000/R2004: the MS size
  is followed by a UMC handle-stream size, the declared size counts from AFTER that
  UMC, and the CRC covers MS + UMC + data (`src/io/convert/dwgObjectCrc.ts`). The
  script that did the 2000/2004 files was adapted to skip the UMC, and the
  instrument was proved first: every object CRC in every file reproduces on the
  ORIGINAL. The one XRECORD that changed got its CRC recomputed with
  `dwgObjectCrcBytes`.
- **The compressed objects page.** As in the 2004 file, the page's type-2 stream was
  decoded with a trace of which input literal each output byte came from, the ten
  changed output bytes (eight for the shifted UTF-16 name, two for the CRC) were
  changed at their literals, and the edited stream was decompressed with
  `decompressDwgType2` and compared with the intended section bytes: exact, same
  stream length.
- **Data page checksums** — the three pages that changed (SummaryInfo,
  AppInfoHistory, the objects page) got both header checksums recomputed with
  `dwgDataPageChecksums` and the header re-masked with `dwgDataPageMask`. Every
  data page's stored checksums reproduce on the ORIGINAL first.
- **What needed nothing.** The system header, page map and section map are
  untouched; the page map and section map record each page's ON-DISK size, which no
  edit changed. `AcDb:AppInfoHistory`'s sixteen-byte value is not a hash of its text
  (the finding above), so it stays.

**Which proofs show the files are still valid.** Draft imports each one with the
same result as before, field for field: the whole import result was serialised and
compared, original against anonymised. Every test that reads them passes unchanged
(the four `dwgRefappResave*` suites, `dwgSolids`, `readDwgSolids`, the
`dwgR2007` twin comparison, the census and the whole suite). Where a test pins the
file's SHA-256 — the four re-save suites — it is re-pinned with a dated note; no
test pins either library file's. ⚠ It is NOT proven that the reference
application still opens them: nothing here can run it. Everything it is known to
check — object CRCs and page checksums — was recomputed and verified.

⚠ **`library-final-model-AC1032.dwg` needed more than a literal edit.** In its
objects page a LATER back-reference copied one of the edited literals, so editing
that literal in place would have decoded 92 bytes wrong. That was detected rather
than assumed: the edited stream is always re-decompressed and compared. The page's
type-2 stream was therefore re-encoded. Every token is as the reference application
wrote it, except the one copy that would have carried the changed byte: it was
split into copy, literal (the original byte) and copy.

- **The encoder was proved before it was trusted.** It parses and re-encodes every
  compressed page of the six AC1032 files and the 2004 save **byte for byte**
  (234 + 228 + 10 + 10 + 13 + 13 + 242 = 750 of 750). It needed one measured rule:
  for a far copy, the reference application writes `0x12`–`0x17` for lengths 4–9,
  and `0x10` plus a long length from 10 up.
- **The new stream is one byte longer** (14,637 → 14,638). It still fits the page's
  on-disk size of 14,688 bytes, with padding of 18 bytes rather than 19, both being
  the §4.3 magic sequence; the original padding was checked to be that sequence.
  The page header's compressed-size field was rewritten with it. Nothing outside
  the page moved. Every byte after the split, within that page, shifts by one,
  hence 10,615 bytes changed.

⚠ **`library-sketch-AC1021.dwg` was NOT anonymised: it carries the account
name four times, as UTF-16LE.** It was left untouched because it cannot be made
fully valid here, and then moved out of the repository (next section).
Measured 2026-10-18:

- **Where the name is.** Once in `AcDb:SummaryInfo`, once in `AcDb:AppInfoHistory`
  and twice in `AcDb:FileDepList` (two dependency paths). All three are
  *encoding 1* sections, stored plain and uncompressed, each a single page; none of
  the four is in `AcDb:AcDbObjects`. Changing the bytes is easy.
- **Reed-Solomon is not what stops it.** Encoding-1 pages carry NO parity
  (`assembleDwgR2007Section`), so no RS block covers any of the changed bytes.
- **What stops it is the section map.** Every one of its 131 page rows carries a
  32-bit `checksum` and a 64-bit `crc`, all non-zero, including the rows for the
  three pages that would change. ⚠ What exactly they cover is NOT established,
  because neither could be reproduced, so it cannot be shown that the edit leaves
  them valid. Draft never computes or checks either (`dwgR2007.ts`: §5.11 and §5.12
  are "not implemented, deliberately"). Tried against all 131 rows: Adler-32
  seeded 0 and 1, and the free seed each row would need (no two rows agree);
  ECMA-182 CRC-64, forward and reflected, with init and final XOR each 0 or ~0.
  Each was tried over seven ranges — the stored bytes, the stored bytes padded to
  8, the whole page, the RS-decoded data with and without padding, the RS-encoded
  blocks, and the decompressed page. **0 matches.**
- **And the chain does not end there.** New row values would change the section
  map, a system page that is R21-compressed, repeated three times (its correction
  factor) and RS(255,239)-encoded, and that has a second copy. Per §5.2 the file
  header holds the section map's CRCs and its own §5.11/§5.12 CRC, and the header
  is itself compressed and RS-encoded. Draft can read these structures and can
  write none of them, and it reads none of those CRC fields.

Editing the four strings and leaving the section map's values stale would give
a file that Draft reads identically, and that a reader which checks those values
would call damaged. That is half-valid, so the file was not edited. It sat on
`BINARY_PENDING` (`src/testing/publicGuards.ts`) with a ceiling of 4 until it
moved; the list is empty now.

## The 2007 save, moved to the private root (2026-10-18)

The owner ruled the same day: **move it private instead.** It left the repository
for the private root the way the real-drawing extracts did on 2026-10-10, and the
tests that read it now find it there.

| | |
|---|---|
| **was** | `fixtures/dwg/library-sketch-AC1021.dwg` |
| **is** | `library/library-sketch-AC1021.dwg` under the private root (`$AMDR_PRIVATE_FIXTURES`, or `$HOME/Dev/Test files`) |
| sha256 | `810308bd5db9515c8a65a7b99ce75ada089cd8dfe463cf2e6d11e86cf3250fbd` — unchanged; the private copy was checked byte-identical by SHA-256 before the repository's was removed |
| bytes | 1,652,032 |
| origin | **The same model of the author's as `library-sketch-solids-AC1032.dwg`, saved by the reference application as AC1021 (2007)** — uploaded on 2026-09-24 as `Library_sketch.dwg`, the file whose "may be damaged" message started the R2007 work, and committed under the same consent as the library rows above. Its twin is `library-sketch-solids-AC1032.dwg`, which stays here. See `docs/formats/DWG_R2007.md`. |
| **why it moved** | It names the computer account that saved it, by category: the last-saved-by string in the summary, the last author in the app-info history, and two user-profile paths (`C:\Users\<login>\…`) in the file-dependency list — four occurrences, measured above. It cannot be patched to a fully valid file (above), and there is no neutral re-save of it. |

**What reads it, and what each does without it.** Five test files, each through
`privatePath("library/library-sketch-AC1021.dwg")` and `describePrivate` /
`itPrivate` (`src/testing/privateFixtures.ts`), so without the root each skips with
the standard reason and nothing fails: `src/io/convert/dwgR2007.test.ts`,
`src/io/dwgR2007Import.test.ts`, `src/commands/file/readDwgR2007.test.ts`,
`src/io/dwgMaterials.test.ts` and `src/io/dwgExportMaterials.test.ts`. Where the root
is present every one of those tests runs as before.

⚠⚠ **The public suite's gap, stated.** It was the repository's ONLY AC1021 file:
every other DWG here, and every DWG in `samples/`, is AC1015, AC1018 or AC1032. So a
public clone has **no witness** for:

- the R2007 container on a real file — the file header, the page map and section
  map system pages, Reed-Solomon checking and correction on real codewords, the
  encoding-1 (plain) and encoding-4 (RS-interleaved, R21-compressed) data pages,
  and R21 decompression of a real page;
- the R2007 object format on a real file — its class section, string streams,
  header section, LAYER and MATERIAL objects, and `readDwgMaterial`'s pre-R2007
  refusal (that file's object read as R2004 was the gate's only witness);
- a 2007 solid's model stored INSIDE its object (SAB version 2), read from a real
  file, and OPEN's `dwgHoldsAcisModels` answering yes for one;
- the whole 2007 import against its 2018 twin.

What still runs publicly: the R21 decompressor on hand-built streams,
`dwgFormatOf("AC1021")`'s table, inline-ACIS reading on hand-built bit streams, and
`src/commands/file/readDwg.test.ts`'s fake AC1021 header tried and called
unreadable rather than too old.

## Why it is safe to commit

Each is the author's re-save made from Draft's own sample: the drawing is Draft's test
drawing, the bytes are the reference application's re-encoding of it, and nothing
in it came from a third party's drawing. No licence question arises.

⚠ **Except `library-sketch-solids-AC1032.dwg`**, which is not made from
Draft's sample: it is the author's own drawing, and it is committed because the author
agreed on 2026-09-24. Its safety rests on that authorship and that ruling, not on the
argument above.

## What it is FOR

It is the only oracle for the DWG WRITER that is not Draft. Every handle Draft
wrote survives the save, so a record can be put beside the reference
application's re-encoding of it — `src/io/dwgRefappResave.test.ts` does exactly
that. What it settled on the day it arrived:

- **both TEXT records are byte-identical, CRC included** — the TEXT framing had
  no other witness, because there is no TEXT in the 21-drawing corpus;
- the MTEXT is identical in every bit but its four extents doubles;
- the two STYLEs differ only in the font file name the reference application
  filled in;
- the three LTYPE records are identical, and **the LTYPE CONTROL's trailing
  order was the cause of AUDIT's two "Special Name Incorrect" errors** — the
  reference application's save wrote its misreading into §9's header, which is how
  it is visible here.

## ⚠ What it is NOT

- **Not always untouched.** The dimensions re-save holds an EDIT — step 7's
  stretch, saved — so its horizontal dimension and that dimension's `*D` block
  are the reference application's work, not a re-encoding of Draft's. The test
  compares them as that: the stretch's five fields pinned both ways, the redrawn
  picture as the reference application's own witness of a closed filled `*D`
  block.
- **Not a sample of the reference application's own drawings.** It re-encodes
  what it READ. A value it read wrongly and wrote back the same way looks
  identical here — the linetype order did exactly that.
- **Not current.** It was made from the `70cc1293` sample. The sample has since
  changed in the LTYPE CONTROL (the fix this file diagnosed) and will change
  again; the fixture stays as it was, and the tests compare it only against
  records that did not change. A test that starts failing because the sample
  moved should be read as "re-save a new one", not "loosen the check".
- **Not a guide to size.** The first two re-saves are 104,894 and 20,112 bytes, with
  the same fifteen sections and 134 against 142 objects (the curves one is
  19,307, the dimensions one 109,799). Why one is five times
  the other is not established; nothing here depends on it, and **the layout of
  one is not assumed of the other** — each test finds its records by handle and
  checks their types first.
- **Not independent of Draft's reader for its container.** The tests walk it
  with `dwg.ts`'s container, page map and object map, which are checked against
  21 real drawings elsewhere. The records themselves are compared as raw bits.

## `library-sketch-solids-AC1032.dwg` — the only DWG here with 3D solids

**Why it is here.** It is the one witness for `docs/formats/DWG_SOLIDS_SCOPE.md`: no other
drawing on this machine — the 21-drawing corpus, the four re-saves above —
holds a single REGION, 3DSOLID, BODY or surface object. The author first shared it to
ask for Draft to read DWG solids, then ruled that it be committed.

**Census, measured 2026-09-24** (full tables in `docs/formats/DWG_SOLIDS_SCOPE.md` §2):

| | |
|---|---|
| ACIS-bearing objects | **731 `3DSOLID` + 18 `EXTRUDEDSURFACE`** (class 525) = 749 |
| where their models are | `AcDb:AcDsPrototype_1b`, 5,524,992 bytes: 750 records — 749 SAB models (`ASM BinaryFile4`, version 22300) and one thumbnail PNG; two models are 427,149 bytes and come through `blob01` pages |
| topology | 4,969 faces, 5,232 loops, 19,462 coedges, 10,349 edges, 7,119 vertices |
| surfaces | 4,602 plane, 314 cone (every one sine 0 — a cylinder), 44 sphere (all whole); **no spline or torus** |
| curves | 9,713 straight, 628 ellipse (every one ratio 1 — a circle); **no intcurve** |
| transforms | 271, of which 153 rotate |
| history objects (not read) | `ACSH_EXTRUSION_CLASS` 639, `ACSH_BOX_CLASS` 56, `ACSH_SPHERE_CLASS` 44, `ACSH_BOOLEAN_CLASS` 8, `ACSH_HISTORY_CLASS` and `ACAD_EVALUATION_GRAPH` 731 each |
| 2D objects imported before solids were read | 2,131 |
| header extents | `EXTMIN` (−10,328.85, 6,047.84, −600), `EXTMAX` (34,905.01, 32,482.87, 744) — equal to the imported solids' own extents |

**What tests it.** `src/io/dwgSolids.test.ts` places one model of each kind
straight from the data storage section (cheap, ~0.3 s);
`src/commands/file/readDwgSolids.test.ts` imports the whole drawing once through
`readDwgInto` (~4 s alone). Both always run.

⚠ **Not a sample of every DWG solid.** Everything in it is analytic; a drawing
with a spline-surfaced roof would be refused by name, and this file cannot show
how the reference application stores one.
