# Audit — the `.rvt` / `.rfa` reader

`src/io/convert/rvt.ts`, with `src/io/convert/cfb.ts` underneath it.
Audited 2026-09-18 against `main`.

## The one fact that governs everything below

**There is no `.rvt` or `.rfa` file on this machine, and there is no evidence that
this repository has ever compared this reader to one.** Every statement in this
module about what RVT's own authoring program (called *the RVT authoring
application* below) writes is therefore an *inference*, and the existing
comments did not say so — they said, for instance, that the application
writes it as plain UTF-16 text and that "reading it is not reverse engineering",
which read as established fact. That wording has been corrected in the source; the
behaviour it described was not changed, because changing it would be guessing in a
different direction.

The comparison worth keeping in view is `skp.ts`: it reported an SKP model's
version as `4022250974.1144201745` over ordinary non-zero content, with no note
and no refusal, and passed its suite for weeks. Its suite wrote into a zeroed
buffer the exact bytes its reader scanned for. `rvt.test.ts` has the same shape —
it builds a `BasicFileInfo` body in the layout `rvt.ts` expects and then checks
that `rvt.ts` reads that layout. **It cannot fail for any reason a real file could
cause.** It is not wrong, it is just not evidence.

### What was consulted

- The repository itself: `rvt.ts`, `cfb.ts`, `reader.ts`, `sniff.ts`,
  `convert.ts`, `__fixtures__/cfb.ts`, `i18n/catalog.ts`, `i18n/locales.ts`.
- MS-CFB (the Microsoft Open Specification for Compound File Binary) — from
  working knowledge of the published document, used to check `cfb.ts`'s header
  offsets, its sector-shift validation and its directory-entry layout. Where a
  finding below turns on a *specific* MUST in that document it is flagged as
  needing confirmation against the published text.
- **No RVT implementation of any kind was read**, GPL-licensed or otherwise,
  and no code was copied from anywhere. Nothing below is derived from another
  project's source.
- No vendor specification for `BasicFileInfo` exists as far as this audit could
  establish, and none was consulted.

---

## Per-field verdict

| Field | Verdict | Fails how? |
| --- | --- | --- |
| `kind` | **inferred** (`PartAtom`), justified (extension) | wrong answer — a model classed as a family |
| `format` | **unsupported** | was: confident wrong answer. Now: refuses on a short read; still silent on a key re-spelling |
| `build` | **unsupported** | silent absence |
| `worksharing` | **unsupported** | ⛔ **wrong answer by omission — the worst one here** |
| `lastSavePath` | **unsupported** | silent absence, or a silently truncated path (now fixed) |
| `locale` | **unsupported** | silent absence |
| `hasPreview` | **inferred**, over-claimed | was: confident wrong answer. Now: a hedged claim about the directory |
| `entries` | **justified** (MS-CFB) | declared sizes outlive the bytes |
| `notes` | **justified** | was silent on a truncated version block (now fixed) |

"Unsupported" here does not mean *wrong*. It means nothing in this repository,
and nothing published by the vendor, distinguishes it from wrong.

---

## 1. `kind`

**What the code does.** `kindOf(hasPartAtom, path)`. The extension decides first
for `.rte` / `.rft` → `template`. Otherwise a directory entry whose lower-cased
path equals `partatom` or ends in `/partatom` makes it `family` — trusted over
the extension. Failing that the extension gives `model` for `.rvt`, `family` for
`.rfa`, and `unknown` with no extension.

**What justifies it.** The extension half is justified: `sniff.ts` maps the four
extensions and the mapping is a naming convention, not a format claim. The
`PartAtom` half is an inference with no source. The *comment* justifying the
template rule — that a template is byte-identical to its non-template counterpart
— is itself an unsourced claim about the RVT authoring application.

**What breaks it.** Two ways, both producing a confident wrong answer:

1. If a `.rvt` can carry a `PartAtom` entry anywhere in its tree (a model with
   loaded families is the obvious candidate), every such model is reported as a
   **family**, and the extension — which was right — is overruled by design. The
   match is by suffix at *any depth*, so it does not even have to be at the root.
2. If `.rfa` files do **not** all carry `PartAtom`, nothing is lost: the
   extension catches it. So the asymmetry is real — the false *family* is the
   dangerous direction and the false *model* is not.

**What settles it.** One `.rvt` saved from a project containing at least one
loaded family, plus one `.rfa`. Look at: the full directory listing of both
(`readRvt(...).entries` prints it), and specifically whether any entry named
`PartAtom` appears in the `.rvt` at any depth.

---

## 2. `format`

**What the code does.** `fields.get("format")` — the raw text after the first
colon on the first line of the decoded `BasicFileInfo` stream whose key
lower-cases to exactly `format`. The stream is located by name (`basicfileinfo`,
case-insensitive, at the root or as a path suffix), decoded by `decodeUtf16`
(strip a BOM at offset 0 only, then read little-endian 16-bit code units to the
end), and split on `[\r\n\0]+`. No validation that the value is a year, a number,
or anything at all.

**What justifies it.** The stream lookup is MS-CFB and is justified. Everything
after that — the stream's name, that its contents are UTF-16 text, that the text
starts at byte 0, that the key is spelled `Format`, that the value is a release
year — is inference with no cited source.

**What breaks it.**

- *A different key spelling* → `format` is `null`, `describeRvt` says "version
  not stated in the file". Honest.
- *A non-zero-length binary prefix before the text* → if its length is even, the
  text still decodes and the fields still come out; if it is odd, every character
  shifts by one byte and the whole stream becomes mojibake → no fields → the
  "held no recognisable fields" note. Both honest, by luck rather than design.
- *A stray colon in leading binary* → an extra junk key in the map. Measured: it
  does not disturb the five fields this module reads unless the junk happens to
  spell one of their names. Documented in the source rather than filtered.
- *Two `Format:` lines* → **first wins, and the justification for that was a bare
  assertion.** This is the rule that decides which release gets reported for a
  file saved by one version and re-saved by another. It is unsourced in both
  directions, so it was left alone and flagged in the source.
- ⛔ *A truncated file* → **this was a confident wrong answer and it is now
  fixed.** See §10.

**What settles it.** One `.rvt` from any release. Hex-dump the `BasicFileInfo`
stream from byte 0: is there a prefix before the text, how long is it, is the
text UTF-16LE, and what are the key spellings verbatim?

---

## 3. `build`

**What the code does.** `fields.get("build")`.
**What justifies it.** Nothing beyond §2. The example value in the old doc
comment, `20230413_1200(x64)`, has no source in this repository.
**What breaks it.** A key spelled anything other than `build` (`Build No.`,
`Build number`, …) → `null` → `describeRvt` omits the "Build …" line entirely.
That is a silent absence, which is the benign failure: nothing wrong is asserted.
**What settles it.** The same single file as §2 — read the key names verbatim.

---

## 4. `worksharing` ⛔ the one to worry about

**What the code does.** `fields.get("worksharing")`. `describeRvt` prints a
"Worksharing: {state}" line **only** when the value is non-null *and* does not
match `/^not enabled$/i`.

**What justifies it.** Nothing. The key spelling, the value vocabulary
("Not enabled", "Central"), and the case-insensitive English literal `not
enabled` are all assumptions. The literal is the sharpest one: it is an **English
string compared against a field in a file whose `Locale when saved` this same
module reads**. If a French-locale copy of the RVT authoring application writes
a localised state, the regex misses and the line is printed — which happens to
be the safe direction, but by accident.

**What breaks it, and why it is the worst case here.** The output is a
*suppression*: when `worksharing` is `null`, `describeRvt` prints nothing, and
printing nothing is exactly what it prints for a file that genuinely is not
workshared. **A wrong key spelling makes every central model look like a
standalone one, and the drafter has no way to tell.** Every other unsupported
field fails to a visible gap; this one fails to a plausible, wrong, *silent*
positive statement.

This is not fixable without a file. The honest interim options, for a decision:

- (a) leave it, and accept that "no worksharing line" means "unknown or off";
- (b) print an explicit line when the key is absent — "worksharing state not
  stated in this file" — which needs a new catalogue key and so was out of scope
  for this session (see §11).

Option (b) is the one that matches how the rest of this module behaves, and I
would take it.

**What settles it.** Two files: one workshared central model and one plain model
from the *same* release. Diff their decoded `BasicFileInfo` text. The key name
and both state values fall straight out.

---

## 5. `lastSavePath`

**What the code does.** `fields.get("last save path")`. Split on the **first**
colon, which is deliberate and correct for a value like `C:\Projects\…`.
**What justifies it.** The colon handling is justified by the value's shape and
is covered by a test. The key spelling is not justified.
**What breaks it.** A re-spelling → `null`, and nothing downstream reads this
field at all today (see §9), so nothing is asserted. Previously a *truncated*
file could report a silently shortened path; that is now refused (§10).
**What settles it.** The same file as §2.

---

## 6. `locale`

**What the code does.** `fields.get("locale when saved")`.
**What justifies it.** Nothing. The key spelling is the longest and most specific
of the five and therefore the most likely to be wrong.
**What breaks it.** Silent absence. No consumer reads it (§9).
**What settles it.** The same file as §2 — and ideally one saved from a non-ENU
copy of the RVT authoring application, because that is the file that says whether
the *values* in this stream are localised, which is what §4 actually turns on.

---

## 7. `hasPreview` — fixed

**What the code did.** `entries.some(name.startsWith("revitpreview"))` on the
last path segment, lower-cased. Nothing else.

**What justifies it.** The prefix string is an assumption. The prefix *match*
(rather than an exact name) is a reasonable hedge for a version-suffixed name.

**What broke it.** The field is documented as "the container holds a preview
image stream", and a bare name match cannot support that sentence. Two container
shapes made it false while the code said `true`:

- a **storage** named `RevitPreview4.0` — a folder, not a stream;
- a preview **stream declaring zero bytes** — an entry with no image behind it.

Both are ordinary MS-CFB shapes and both are buildable with `buildCfb`, so this
was demonstrable without a corpus. **Fixed**: the match now also requires
`type === "stream"` and a declared size above zero, and the doc comment now says
what the field actually is — a claim about the *directory entry*, not about the
bytes and not about the image. Tests: `rvtContainer.test.ts`, "hasPreview is a
claim about a directory entry".

**What is still unsupported.** The prefix itself. A real file settles it in one
look at the entry list.

---

## 8. `entries`

**What the code does.** Straight through from `readCfb`: a flatten of the
red-black directory tree reachable from the root entry's child, with a visited
set and an explicit stack.

**What justifies it.** MS-CFB, fully. The 128-byte directory entry, the type byte
at `0x42`, the sibling and child pointers at `0x44`/`0x48`/`0x4c`, the start
sector at `0x74` and the 64-bit size at `0x78` are all as published, and the
cycle guards are the right response to a file written by a program we cannot
inspect. This is the one field in the whole module with a real warrant.

**What breaks it.** Two things, both documented rather than fixed:

- The list is what the *tree reaches*. An entry orphaned by a broken pointer is
  silently absent, with no note. (An entirely broken tree does refuse: "the
  container's root entry is missing".)
- `size` is the **declared** length. A 4 KB truncated file happily reports a
  20,000-byte `Contents` stream. Nothing downstream reads these sizes today, so
  this is pinned as a known trap rather than changed — the honest fix is a
  separate "bytes actually present" number, not a silent rewrite of the declared
  one. Test: "⚠ what `entries` reports is the DIRECTORY, not the bytes".

**What settles it.** Nothing needs settling — but a real file would confirm
whether the RVT authoring application nests its streams inside storages, which is
what the suffix matches in §1, §2 and §7 are hedging against. Note a consequence
of nesting: entries are sorted by path, and `lower.find` takes the first match, so
a `BasicFileInfo` inside an alphabetically earlier storage would outrank one at
the root.

---

## 9. `notes`, and who reads any of this

`notes` carries the three existing catalogue sentences: no `BasicFileInfo`
stream, present-but-unreadable, and present-but-no-fields. `describeRvt`
appends them to its report. They are honest and they are the module's best
feature — three different containers get three different sentences, none of which
is a version.

Worth recording plainly: **`describeRvt` reads only `kind`, `format`, `build`,
`worksharing` and `notes`.** `lastSavePath`, `locale`, `hasPreview` and `entries`
are produced by `readRvt` and consumed by nothing outside the tests. That is
not a defect, but it does mean four of the nine fields have never been seen by a
drafter and their failure modes have never been exercised anywhere real.

---

## 10. ⛔ The defect that was found and fixed

**A container truncated inside `BasicFileInfo` reported a version from the bytes
that survived, with no note.**

Measured, before the fix, on a `buildCfb` container truncated from 5,632 bytes to
5,120:

```
format:       "2"                 ← the first character of "2024"
worksharing:  "Central"           ← intact, because it is the first line
lastSavePath: null
notes:        []
describeRvt → "BIM model, format code 2 — not one this build has a name for."
```

That last sentence is the whole defect class in one line: it is a statement about
an unrecognised *release*, offered for a file that is simply broken. `entries`
kept reporting the declared sizes, so nothing else hinted either.

This is CFB-level and needs no knowledge of RVT at all — the directory declares
a length, the file does not contain that many bytes, and the only question is
whether the reader notices. It did not.

**Fix.** `readRvt` now compares the bytes `cfb.read` returned against the
length the directory declared, and on a short read pushes the existing
"BasicFileInfo is present but its bytes could not be read" note *instead of*
parsing. The comparison cannot fire on a healthy container: `cfb.read` returns
precisely the declared count through both the mini and the major allocation
table, which is asserted directly.

**Teeth, verified by mutation.** Disabling the guard turns 4 tests red, including
one that pins the exact string `format code 2`. Making the guard fire
unconditionally turns 5 *different* tests red — the gate was mutated in both
directions, so it cannot be a gate that is permanently shut.

---

## 11. What was deliberately **not** done

- **No new catalogue keys.** The truncation note reuses the existing "could not
  be read" sentence, which is true of the missing bytes but understates the
  diagnosis. A precise sentence ("BasicFileInfo stops short; the file is
  truncated") needs `catalog.ts` **and** `locales.ts`, both shared files this
  session was scoped out of. Same for the §4 option (b) worksharing line.
- **No change to `cfb.ts`** — out of scope. One finding for its owner, to be
  confirmed against the published text before acting: `cfb.ts` reads the mini
  stream cutoff from header offset `0x38` and comments that "the format allows a
  writer to set it". **My reading of MS-CFB is that this field MUST be
  `0x00001000`.** If that is right, the comment is wrong, and a corrupt byte
  there silently routes every stream in the file through the wrong allocation
  table. Low severity, easy check.
- **No change to `__fixtures__/cfb.ts`** — nested storages would make the §1 and
  §2 depth hazards testable, but the builder is shared with other suites and
  other sessions are live in this directory.
- **No test of any `BasicFileInfo` layout claim.** Writing a fixture in the
  layout the reader expects and asserting the reader reads it is the SKP trap.
  The existing `rvt.test.ts` does that; nothing was added to it and nothing in
  the new file repeats it. Where a new fixture has to name a stream, the test
  says so in its own comment and asserts a *conclusion* — "does an entry of this
  name support the claim drawn from it?" — never that the name is right.
- **No change to first-wins, to the `KNOWN_FORMATS` year set, or to the
  `/^not enabled$/i` English literal.** All three are unsourced; changing an
  unsourced rule to a different unsourced rule is not an improvement.

## 12. What was added

`src/io/convert/rvtContainer.test.ts`, 23 tests, all MS-CFB-level:

- illegal sector and mini-sector exponents, a header that stops early, a
  directory pointer leading nowhere — each refused, each carrying the
  container's own reason rather than a generic shrug;
- the truncation guard of §10, in both the mini-stream and the major-stream
  code paths, plus the negative case that keeps the guard from being shut;
- a present-but-empty stream, a present-but-not-text stream, an absent stream
  and an empty container — four containers, four different answers, none of
  them a version;
- `hasPreview` over a zero-length entry, an absent entry and two near-miss
  names;
- name matching anchored on the path separator (`OldBasicFileInfo` and
  `NotAPartAtom` are different streams) and case-insensitive;
- `entries` declaring sizes for bytes that are gone, pinned as known.

`npx tsc --noEmit` is clean. `npx vitest run src/io/convert/` shows 8 failures,
all in `dwgStringStream.test.ts`, which belongs to another live session and which
this work does not touch.

---

## What a corpus must contain

Nothing above the container line can be settled without files. Ordered by what
each one buys:

| # | File | Settles |
| --- | --- | --- |
| 1 | **Any one `.rvt`, any release** | Everything in §2: whether `BasicFileInfo` exists under that name, whether it is at the root or inside a storage, whether there is a binary prefix and how long it is, whether the text is UTF-16LE, and the **verbatim key spellings** for all five fields. This single file converts five "unsupported" rows to "justified" or exposes them as wrong. Get this one first. |
| 2 | **A workshared *central* model** + **a plain model, same release** | §4, the highest-stakes field. The `Worksharing` key name and both state values, and therefore whether the English literal `not enabled` is doing what it thinks. |
| 3 | **A `.rfa`** | §1: whether families carry `PartAtom`, and under what exact name. |
| 4 | **A `.rvt` containing loaded families** | §1, the dangerous direction: whether a *model* also carries a `PartAtom` entry, which would make every such model report as a family. |
| 5 | **Three `.rvt` from widely separated releases** — say 2015, 2020, 2025 | Whether the key spellings, the stream name, the encoding and the preview stream's name are stable across releases, or whether this module needs a per-release table. Also whether `Format:` really is the release year, which the `KNOWN_FORMATS` set assumes. |
| 6 | **One `.rvt` re-saved by a later release** | §2's first-wins rule — the only thing that can settle which of two `Format:` lines is current. Save in the older release, open and save in the newer, keep both. |
| 7 | **One `.rvt` saved from a non-English copy of the RVT authoring application** | §4 and §6: whether the *values* in this stream are localised. If they are, the `not enabled` comparison is wrong for most of the world. |
| 8 | **One `.rte` and one `.rft`** | Whether a template really is structurally identical to its non-template counterpart, which `kindOf`'s comment asserts and nothing checks. |
| 9 | *(nice to have)* **One deliberately corrupted `.rvt`** — a real file truncated at 50% | Confirms §10 against a real container rather than a fixture-built one. |

Files 1–4 are the ones that change what this module reports. Files 5–9 are
hardening.

None of these need to be interesting drawings. An empty project saved once is
worth more here than a real one, because the point is the `BasicFileInfo` bytes
and not the geometry — which this module does not read and is not going to.
