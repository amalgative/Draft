# SKP reader audit

**`src/io/convert/skp.ts`, audited 2026-09-18.** Scope: every claim the module makes,
what can honestly be verified without a `.skp`, the licensing position, and the
corpus that would settle the rest. SKP is the native format of a 3D modelling
program, called *the SKP authoring application* below.

> ⛔⛔ **THERE IS NOT ONE `.skp` ON THIS MACHINE, AND NOTHING BELOW IS VERIFIED
> AGAINST A REAL FILE.** Every fixture the module is tested with is Draft's own
> imagination of the format. That is not a caveat on this document; it is the
> document's subject. `docs/formats/FORMATS.md` §3d already says it: *"You cannot reverse
> engineer a format from files you do not have."*

> ⚠ Where this document cites an external description of the format, it is citing
> **one project, one author** — `iamahsanmehmood/openskp`. Two statements from the
> same repository are one instrument, not two, and they are used here to say *"the
> reader's assumption is contradicted"*, never *"the truth is X"*.

---

## 1. The claim table

| # | Claim | What the code does | Justification | Verdict | If wrong |
|---|---|---|---|---|---|
| 1 | A `.skp` head carries the UTF-16LE text `SketchUp Model` | `indexOfBytes` over the first 64 bytes; no match ⇒ refuse | **none in this repo.** Cites nobody. Contradicted for 2021+ (§3) | ⛔ **unsupported** | refusal |
| 2 | The signature is near the head, so 64 bytes is enough to look | `SIGNATURE_SEARCH_LIMIT = 64` | follows from #1; bounding the scan is right regardless | inferred (on #1) | refusal |
| 3 | A file that parses as a compound file is an SKP model | `readCfb` first; on success returns `container: "cfb"` | **none. No SKP-specific byte is checked on this path at all** | ⛔ **unsupported** | ⛔ **ANSWER** |
| 4 | …and is therefore from **before 2013** | note `convert.skp.cfbWrapped` | **none.** The one external account puts the container change at 2021 | ⛔ **unsupported** | ⛔ **ANSWER** |
| 5 | The version integers follow a UTF-16 NUL terminator | scans ≤128 bytes for a `00 00` pair | an assumption, already labelled one in the module since `af402c31` | inferred | ⛔ **ANSWER** |
| 6 | 128 bytes is "far too short to land on unrelated zero bytes" | `HEADER_SCAN_LIMIT` rationale | **refuted by the module's own pinned test** — `0E 00 00 00` terminates two bytes in | ⛔ **unsupported** → withdrawn | ⛔ **ANSWER** |
| 7 | The 8 bytes after a terminator are `{major, minor}` | `r.u32(cursor)`, `r.u32(cursor+4)` | none. No corpus | ⛔ **unsupported** | ⛔ **ANSWER** |
| 8 | No terminator in the window ⇒ report **no** version | `unrecognisedHeader` note, `version = null` | correct by construction: a stated absence | ✅ justified | refusal |
| 9 | `u32` returning null ⇒ the file is **truncated** | `truncatedHeader` note | sound — the buffer genuinely ends early | ✅ justified | refusal |
| 10 | No product name can be vouched for | `PRODUCTS = {}` | an empty table makes no claim. **The best thing in the module** | ✅ justified | — |
| 11 | The raw pair is stated when unmapped | `unknownVersion` note | reports data, asserts nothing | ✅ justified | — |
| 12 | The stream inventory is the container's real directory | `cfb.entries` | MS-CFB is **published**; `cfb.ts` is written from it and `__fixtures__/cfb.ts` is an independent writer | ✅ justified | — |
| 13 | A compound file that fails to parse is "not an SKP model" | falls through, reports the signature miss | the CFB failure reason is **discarded** | ⛔ **unsupported** | refusal, wrong reason |
| 14 | `.skp` geometry needs the SKP authoring application's own SDK, "and that is still true" | module header prose | **Draft's internal specification retracted this on 2026-09-06.** The quoted §13.2 sentence no longer exists anywhere in the repo | ⛔ **unsupported** → withdrawn | misdirection |

**Tally: 5 justified, 2 inferred, 7 unsupported.** Four of the seven cause a
confident wrong **answer** rather than a refusal.

### What changed in `skp.ts`

Comment-only. **No behaviour was altered and no new claim was added.** Claims 1, 3,
4, 6 and 14 were withdrawn in place, each pointing at what refutes it. The
untranslated refusal literal (§5) was annotated.

---

## 2. ⛔ Where the reader answers confidently instead of refusing

**(a) Any compound file named `.skp` is identified and dated, on no evidence.**
`readSkp` calls `readCfb` first and, on success, returns `container: "cfb"` with
*"This is a CFB-wrapped SKP model, which is how releases before 2013 stored them."*
Nothing checks for an SKP signature — not at the head, not in a stream.
**Reachable:** `sniff()` routes a compound file to `"skp"` on the strength of the
`.skp` **extension alone**, so a renamed `.rvt`, `.doc`, `.xls`, `.msi` or DGN v8
lands here. The identification is the filename's, and `readSkp` cannot see the
filename — `readRvt(bytes, path)` takes one and `readSkp(bytes)` does not.

> Pinned in `skpContainer.test.ts` three ways: an RVT-shaped container, a container
> with **no streams at all**, and — sharpest — a proof that a container *carrying*
> the signature and one *not* carrying it produce **identical** reports.

**(b) The date on top of it.** Even for a genuine SKP container, "before 2013"
is asserted by nobody. `openskp`'s `docs/BINARY_FORMAT.md` says files from **2013
through 2020** use an MFC `CArchive` container and only 2021+ moved to something
else. If that is right, a drafter with an SKP model from the 2019 release is told
it predates 2013 by six years.

**(c) A length-prefixed header still yields a fabricated version.** Already pinned
known-wrong in `skp.test.ts`, and this audit supplies the **mechanism**: `openskp`
names the 2013–2020 container as MFC `CArchive`, and MFC serialises strings
**length-prefixed, not NUL-terminated**. A small little-endian length carries `00 00`
in its own middle bytes. So the pinned test is not a hypothetical shape — it is
plausibly a description of the real 2013–2020 layout.

**(d) Predicted, not demonstrable here: a 2021+ file hits the same fault inside a
ZIP header.** `BINARY_FORMAT.md` gives a hex dump whose first bytes are
`FF FE FF 0E 00 00 00 00 00 00 …` — six consecutive zero bytes at offset `0x04` —
followed by a UTF-16LE brace version and `PK\x03\x04`. A ZIP local file header's
general-purpose bit flag is routinely `00 00`. **If** the signature were ever found
in such a file, the scan would anchor inside ZIP bookkeeping and report a "version"
built from a compression method and a DOS timestamp.

### ▶ And the likelier modern outcome is a *refusal*, in the wrong words

On that same description, an SKP file from the 2021 release or later has **no
`SketchUp Model` text in its first 64 bytes at all**. Then:

- `sniff()` finds no DWG, no CFB magic, no SKP signature, no `PK` at offset 0 →
  returns **`"unknown"`**;
- because `found.format === "unknown"`, **`extensionSaid` is not set**, so the
  name-vs-bytes disagreement report — the whole mechanism for this case — **does not
  fire**;
- `describe()` never reaches the `skp` branch, so `readSkp` is never called.

**A drafter opening a current SKP file would be told it is an unrecognised file,
with no mention of SKP.** This is a prediction from one source. One file
settles it in under a minute.

---

## 3. What is knowable today, and what was verified

**Verified (new, in `skpContainer.test.ts`, 10 tests):** the container branch
identifies nothing (3 pinned known-wrong); the teeth that a native header is still
native; that a malformed container loses its reason three ways — illegal sector
size, truncation, magic bytes alone — each reported as *"no SKP header signature"*;
and that the stream inventory is real, with an empty stream distinguished from a
missing one.

> **Mutation, both directions.** Forcing the CFB branch off killed 6 of 10; forcing
> it always on killed the other 4. Every test dies to one mutant or the other —
> none is decoration. (A gate permanently shut passes every "it refuses" test, which
> is why both directions were run.)

**Not knowable without a file:** the native header layout; where the version lives;
what any version pair means; whether the compound container is pre-2013, pre-2021,
or something else; whether `SketchUp Model` appears in any modern release.

---

## 4. Licensing — mostly already ruled, with two live items

### 4.1 Already settled — do not re-litigate

- **`iamahsanmehmood/openskp` is MIT**, verified at source level on 2026-09-06 and
  **re-verified today**: `license: MIT`, dependencies `earcut` (ISC), `fflate` (MIT),
  `flatbuffers` (Apache-2.0). **No GPL.** It links directly; no bridge needed.
- **`hew3d/openskp` is GPL-3.0.** It was ruled 2026-09-06 that Draft takes nothing
  from it, **not even its `.skp` corpus**. Unchanged.
- **`.skp` does not need the SKP authoring application's SDK.** §13.2 corrected
  2026-09-06.

### 4.2 ⚠ The name trap has widened — five repos now, one of them GPL

| repo | licence | fork of |
|---|---|---|
| `iamahsanmehmood/openskp` | MIT | — (original, 50★, pushed today) |
| `japajoe/openskp` | MIT | `iamahsanmehmood/openskp` |
| `Hitosuri/openskp` | MIT | `iamahsanmehmood/openskp` |
| `gsuiaoll/openskp` | MIT | `iamahsanmehmood/openskp` |
| **`hew3d/openskp`** | **GPL-3.0** | — (a different author entirely) |

The three new ones are MIT forks with byte-identical repo descriptions. The existing
rule — *always name by owner* — now needs **"and check `fork` / `parent`"**: four
repos share one lineage and the fifth is the hazard.

### 4.3 ⚠⚠ LIVE ITEM 1 — the SDK discrepancy is still unresolved, and has moved

Draft's internal specification records that `research/METHODOLOGY.md` says no decompilation or
disassembly of the SKP authoring application's software was performed, and that
the SDK *"is not mentioned once"*, while the README said the work was validated
against the real SDK.

**Today's README narrows it but does not close it.** It now says *"No SDK. No
license. Just code."* and that there is no SDK, no native dependency and no
licence required — and, of the **writer** specifically, that every writer feature
is validated against the real SDK.

▶ **That is materially better for Draft than the old ambiguity**, because Draft
wants the **reader** and `docs/formats/FORMATS.md` §3b already rules *"Export: do not."* The SDK
touch, on the current wording, is confined to the half Draft is not taking. **It is
still the author's own statement about their own process, and it is a legal read,
not a technical one.** Recorded as narrowed, not resolved.

### 4.4 The authoring application's SDK terms, for completeness

Trimble's SDK is **free of charge**, which is not the same as compatible with a
proprietary product. Its EULA requires a **separate distribution licence** to
redistribute the software or a derivative — shipping the SDK's native library
inside a commercial application is not covered by the standard agreement and has
to be negotiated with Trimble.

▶ **Recommendation:** do not pursue the SDK. **Cost of that: nothing.** The MIT
reader removes the only reason to want it, and taking it would add a negotiation, a
per-platform native binary and a notice obligation to a problem that no longer has
one. This is a confirmation of the 2026-09-06 position, not a new decision.

### 4.5 ⚠⚠ LIVE ITEM 2 — **the fixture corpus now exists, under MIT**

> ⛔ **Draft's internal specification says *"`openskp`'s own repository ships no fixtures — checked"*
> (2026-09-06). That is 12 days stale and it is now false.** The repository ships
> **53 `.skp` files** today. A measured absence is load-bearing on nobody looking
> again, and this one decayed in under a fortnight.

Among them: `blank_v17.skp` (5.8 KB), `single_material_v17.skp`,
`capilla_quiroz_v17.skp` (218 KB), `gondola_v20.skp` (773 KB),
`legacy_annotations.skp`, `Untitled.skp` (416 KB), `SU_File.skp`, and a
`create_reference/` set of ten ~6 KB files (`arc`, `circle`, `polyline`,
`single_face`, `holes`, `attributes`, …).

**This changes the shape of the corpus question.** The 2026-09-06 ruling — that a
licence position is not worth spending on test fixtures, and files come from the
owner instead — rested on two legs: A11 forbids checking against a **GPL**
implementation, and the licence of the `.skp` files themselves is **arguable**. For
an MIT repository the first leg is gone entirely.

⚠⚠ **The second leg stands, and it is the one that has burned this project three
times: a licence can be correct about the wrapper and silent about what it
contains.** An MIT `LICENSE` at a repo root does not establish that the author had
the right to license a model they did not author. `capilla_quiroz_v17.skp` and
`gondola_v20.skp` read like third-party models; the ~6 KB `create_reference/` files
read like the author's own trivial scaffolds.

▶ **Recommendation, with its cost, for the owner:**

1. **Preferred — the owner saves the files personally** (§5). *Cost: a few minutes with an
   install of the SKP authoring application, or a free-tier account. No licence
   question at all, and it is the only route that reaches **pre-2013**, which
   nobody ships.*
2. **Acceptable — take only the obviously-authored MIT scaffolds** (`blank_v17`,
   `single_face`, `arc`, `circle`, `polyline`). *Cost: an hour, plus recording the
   provenance beside them. Settles the 2013–2020 header; settles **nothing** about
   2021+ or pre-2013, because no file in the set is from either era.*
3. **Refuse — status quo.** *Cost: `skp.ts` keeps four unsupported claims and one
   pinned known-wrong defect indefinitely, and `.skp` geometry stays blocked on a
   file rather than on anything technical.*

⛔ **No `.skp` was downloaded in the course of this audit.** Obtaining files is
the owner's decision and this document exists to inform it.

---

## 5. The corpus specification

**Floor: three files, one per container era. Good answer: six.** Trivial models —
a single box — are ideal: small, and the geometry is irrelevant to every question
below.

| # | File | Release | What it settles | Priority |
|---|---|---|---|---|
| 1 | one model saved by **the SKP authoring application, 2021 release or later** (2024/2025 ideal) | 2021+ | ⛔ **the single highest-value file.** Confirms or refutes the whole `FF FE FF 0E` + brace-version + ZIP description; and therefore whether `SKP_SIGNATURE` finds anything in a modern file at all. If it does not: `sniff()` returns `"unknown"`, the disagreement report never fires, and **Draft does not recognise current SKP files** — a shipping defect nothing in the suite can see | **1** |
| 2 | one model from **its 2017, 2019 or 2020 release** | 2013–2020 | whether the container is CFB or a raw MFC `CArchive`; whether `SketchUp Model` is present and at what offset; **whether the header is length-prefixed** — which is exactly what `skp.test.ts`'s known-wrong pin predicts. Supplies the **first true `PRODUCTS` row**, and is the file that lets that pin be **deleted** rather than relaxed | **1** |
| 3 | one model from **its version 8 or earlier** | pre-2013 | whether the compound-file branch has any real subject at all. If pre-2013 is **not** CFB, the branch is dead for genuine files and fires **only** on misidentified ones — which turns finding (a) from a risk into the branch's entire behaviour. Also settles whether "before 2013" is the right words for the note | **1** |
| 4 | a **second** model from a different release in the same era as #2 (e.g. 2015 *and* 2020) | 2013–2020 | one file cannot tell a constant from a coincidence. Two releases show whether the layout is stable across an era and whether the version pair moves the way a version should — **census the parameters, not the cases** | 2 |
| 5 | a **second** 2021+ model from a different minor build | 2021+ | same reason as #4, for the era Draft is most likely to be handed | 2 |
| 6 | any real file from #1–#3, **truncated by hand** to ~40 bytes and to ~2 KB | any | whether the `truncatedHeader` / `unrecognisedHeader` split matches how a real file actually fails. Both notes are currently exercised only against synthetic buffers | 3 |

### What each file must be accompanied by

The **exact release string from the authoring application's own About box** —
edition and full build number, e.g. `2021.1.331`. Without it the file settles the
layout but **not** a `PRODUCTS` row, and `PRODUCTS` is the table that exists
specifically to refuse guesses.

### Once the files exist, in order

1. Hex-dump the first 256 bytes of each. That alone decides claims 1, 3, 4 and 7.
2. Delete or rewrite `skp.test.ts`'s known-wrong pin — **delete, do not relax**, as
   the test itself instructs.
3. Delete `skpContainer.test.ts`'s three CFB known-wrong pins **only** once the
   branch checks real evidence, not once the date is corrected.
4. Add one `PRODUCTS` row per file, each traceable to an About-box string.

---

## 6. Loose ends found on the way

- ⚠ **An untranslated drafter-facing string.** `skp.ts`'s
  `{ error: "no SKP header signature in the first bytes" }` is **the only unkeyed
  `error:` literal in `src/io/convert/`** — every sibling goes through `t(…)`. It
  reaches the import report via `convert.ts`, so a French build prints this line in
  English. The 2026-08-26 sweep that keyed the directory (`74f3da1c`) did not reach
  it. **It is also the fallthrough for every malformed compound file** (§2), so it
  is not a rare path. *Fix: one key in `catalog.ts` + the `FR_FR` block. Not done
  here — out of this task's scope.*
- ⚠ **`.skb` maps to nothing.** The SKP authoring application's backup extension
  is absent from `sniff.ts`'s `BY_EXTENSION`, so a `.skb` claims no format and
  **the name-vs-bytes disagreement report cannot fire for it** — precisely the
  `.dwt` gap closed on 2026-09-08. *Not fixed here: `sniff.ts` is shared and out
  of scope.*
- ⚠ **Draft's internal specification and `docs/formats/FORMATS.md` need the §4.5 correction.** "Ships no fixtures —
  checked" is now false, and the sentence is load-bearing on the corpus decision.

---

## 7. ⛔ What I could not establish

- **Anything at all about the real byte layout of a `.skp`.** No file was read. Every
  statement in §2(b)–(d) and §3 about real files is a **prediction from one
  third-party document**, and it is recorded that way on purpose.
- **Whether `SketchUp Model` is in any release's header.** I could not find the
  origin of this claim — not in Draft's internal specification, not in `docs/formats/FORMATS.md`, not in the commit
  that introduced the constant, and not in any external source that did not trace
  back to a search-engine summary. **It may well be right for the 2013–2020 era. It
  is unsourced here.**
- **Which era the compound container actually belongs to.** `skp.ts` says pre-2013;
  `openskp` says pre-2021; the two cannot both be the whole answer and I have no
  instrument to choose between them.
- **Whether `openskp`'s shipped `.skp` fixtures are the author's to license.** That
  is a legal read on provenance, not a technical one.
- **Whether the audited claims hold in a build**, as opposed to in the reader. This
  audit did not drive the app; it read code and ran tests.

> **The short version: three of the seven unsupported claims cost a refusal, four
> cost a confident wrong answer, and not one of the seven can be closed from this
> machine. `.skp` is blocked on a file. Everything else is downstream of that.**

---

### Provenance

`skp.ts` @ `6352ca22` + this audit's comment withdrawals · `skp.test.ts` unmodified ·
`skpContainer.test.ts` new, 10 tests, mutated both directions ·
`npx tsc --noEmit` clean · `npx vitest run src/io/convert/` 659 passed ·
external claims from `iamahsanmehmood/openskp` (MIT) `docs/BINARY_FORMAT.md`,
`README`, and its dev.to write-up, read 2026-09-18 · repo licences and file lists
read via the GitHub API the same day · **no GPL implementation was read, and no code
was copied from any source.**
