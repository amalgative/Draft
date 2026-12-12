# The reference type-2 encoder, characterised from its output

**Measured 2026-09-19 against 21 real drawings written by the format owner's own
CAD program, called *the reference application* below.** Every claim below
carries the count that supports it and, where the data stops short, says so.

**Sources:** the format's published specification (§4.7, the same document
`dwg.ts` cites) and the drawings themselves. Nothing here was taken from another
encoder's source; it is all inferred from decoded opcode streams.

---

## The corpus, and the instrument

`~/Dev/Test files/CAD/` and its `blocks/` and `title blocks/`
subdirectories: **20 `.dwg` and 1 `.dwt`**, from an 89 KB block to a 6.8 MB
architectural drawing.

| | |
|---|---|
| Drawings | 21 |
| Type-2 streams decoded | **841** — 21 page maps, 21 section maps, 799 data pages |
| Streams that failed to decode | **0** |
| Decompressed bytes | 23,777,636 |
| Back references | **560,529** |
| Literal runs | 561,370, totalling 12,890,759 bytes (54.2% of output) |

Sections represented: `AcDb:AcDbObjects` (588 pages), `AcDb:Classes` (61),
`AcDb:Handles` (24), and `AcDb:Header`, `AcDb:AuxHeader`, `AcDb:RevHistory`,
`AcDb:ObjFreeSpace`, `AcDb:Template`, `AcDb:AcDsPrototype_1b` (21 each). Every
data page decompresses to exactly **29,696 bytes (0x7400)**.

### ⚠ How the instrument was proved before any of this was believed

The opcode recorder is a separate implementation from `decompressDwgType2`. For
**every one of the 841 streams** its output was hashed with SHA-256 and compared
against the hash of the validated decompressor's output: **841 agreements, 0
mismatches.** A recorder that drifted would have had to drift into the same
23.7 MB, which is why this is the check rather than "it looked plausible".

---

## 1. Window — the data gives a floor, not the bound

* **Largest back-reference distance observed: 29,514 bytes**
  (`basement.dwg`, `AcDb:AcDbObjects`, at output position 29,520 — a 4-byte
  match reaching back to position 6).
* A back reference **reaches output position 0** (`Amalagtive_template.dwt`
  section map: position 16, distance 16).

⛔ **This does NOT establish a 29,514-byte window.** Every stream the encoder
produces is at most 29,696 bytes long, so no stream in existence could exercise
a longer reach. What is established is:

* the encoder will reach **the whole way back to the start of its stream**, so
  the window is **at least the page size**;
* the format caps distance at **32,767** (far families encode `raw + 0x3FFF + 1`
  with `raw ≤ 16,383`), so the window is at most that.

An implementer can safely use "the whole page" and will never differ from the
reference application on any page it can produce. Whether its own constant is
0x7400, 32767, or 32768 is **not determined by this corpus**.

⚠ Note the likely reason the two numbers sit where they do: a 29,696-byte page
is entirely addressable inside a 32,767 maximum distance. The page size looks
chosen to fit the distance field, not the other way round.

---

## 2. Match lengths

| | |
|---|---|
| Minimum | **3** (26,539 matches) |
| Maximum | **29,691** (`6200-004 GUEST ROOM.dwg`, `AcDb:Template`, at position 5, distance 1 — a byte-run fill of almost the whole page) |
| Lengths 3–9 | 450,123 — **80.3%** |
| Lengths 3–14 | 499,066 — **89.0%** |
| Mode | **4** (139,024, 24.8%), then 8 (71,797), 5 (60,984), 6 (60,163), 9 (53,200) |

⚠ **3 is not an encoder choice, it is the format's floor.** The two-byte form
spells `len = ((op & 0xF0) >> 4) - 1` with `op ≥ 0x40`, so its shortest length is
3; the three-byte near form starts at `0x21 → 3`. **A length of 2 cannot be
written at all.** The encoder-level question — does it decline length-3 matches
it could take — is answered in §5, and the answer is yes, conditionally.

---

## 3. ⚠⚠ A back reference NEVER points into the body of an earlier match

**0 of 560,529.** Every back reference points either at a literal byte or at the
first byte of an earlier match — never at a position the encoder covered by
copying rather than by standing on it.

**This one has teeth.** Of the 23,777,636 output positions, **43.4% are match
interiors** (10,326,348 of them). A back reference placed without regard to this
would land on one about 43% of the time. Observing **zero** out of 560,529 is not
a coincidence of the corpus.

The mechanism this implies is the whole design: the encoder keeps a candidate
index that is **only updated at the positions it stands at** — each literal byte,
and the first byte of each match — and then jumps over the match body without
indexing it. Interior positions never enter the index, so they can never be
offered as a candidate.

▶ **For an implementer this is the single most important structural fact**, and
it is cheap: index position `n`, then advance `n += length` without indexing
`n+1 … n+length-1`.

---

## 4. It is neither greedy nor lazy, and one candidate explains why

### It is not greedy

| corpus | tokens | chose a match SHORTER than the longest available at that position |
|---|---|---|
| 42 page/section maps (exhaustive search, every distance) | 5,203 | **1,848 — 35.5%** |
| 12 data pages, one per (file, section) (exhaustive, 0 search caps hit) | 7,984 | **1,421 — 17.8%** |

Example (`6200-004 GUEST ROOM.dwg`, `AcDb:AcDbObjects`, position 1459): it took
**length 4 at distance 597** where **length 20 at distance 45** was available.

### It is not lazy either

Lazy matching would explain a passed-over match only when the *next* position
offers a longer one. It does not:

| corpus | literal positions where a match of ≥3 was available | of those, the next position offered NOTHING longer |
|---|---|---|
| 42 page/section maps | 2,466 | **2,221 — 90.1%** |
| 12 data pages | 6,210 | **5,332 — 85.9%** |

### What does explain it: one candidate, taken or refused

Replaying each real stream and maintaining a **single-slot index keyed on the
3 bytes at the current position, updated only at stand positions**, and asking
at each real decision what that index would have offered:

| corpus | tokens | index offered exactly the distance the reference application used |
|---|---|---|
| 25 data pages | 17,160 | **16,779 — 97.8%** |
| 42 page/section maps | 5,203 | 4,030 — 77.4% |

The page maps score lower because they are `{int32 page, int32 size}` tables in
which nearly every position ties with several others; the residual 381 data-page
cases and 1,173 map cases are all **older** same-3-byte stand positions than the
most recent one. ⛔ **What selects that older position is not determined.** A
depth-limited chain walk or a lossy hash with collisions would both produce it;
nothing in this corpus separates them.

### Length, once a candidate is chosen, is the FULL extension

**560,313 of 560,529 (99.96%)** matches run to the exact byte at which the
candidate stops matching. The encoder never shortens a match to make a cheaper
opcode fit. The 216 exceptions are all one shape and are §7.

---

## 5. ⚠⚠ Length 3 is used only when the two-byte form can hold it

**26,539 length-3 matches. The largest distance any of them uses is 1,024.
Zero exceptions, across 21 drawings.**

1,024 is exactly the two-byte form's reach (`dist = offset + 1`, offset 10 bits).
So a length-3 match is emitted **if and only if it costs 2 bytes**; at a greater
distance it would cost 3 bytes to replace 3 bytes, and the encoder emits literals
instead.

No such rule applies from length 4 up — length-4 matches run out to distance
29,514, and 60.3% of them exceed 1,024.

▶ This is the acceptance rule an implementer needs alongside §3. Adding it to
the model of §4 cut the simulated encoder's over-production from 74% more tokens
than the reference application to 11% more, and raised exact token agreement on
data pages from 89.8% to **91.4%**.

⛔ It is stated as a *measured universal*, not as a derived cost model. The
corpus contains no length-3 match beyond 1,024; it does not prove the reference
application computes a cost.

---

## 6. ⚠⚠ Opcode family selection — exact, 560,529 of 560,529

Given `(len, dist)`, which family the reference application uses is **completely
determined**, with **zero exceptions in the whole corpus**:

```
if (dist <= 1024 && len >= 3 && len <= 14)  ->  0x40..0xFF   two-byte form
else if (dist <= 16384)                     ->  len <= 33 ? 0x21..0x3F : 0x20
else /* dist >= 16385 */                    ->  len <=  9 ? 0x12..0x1F : 0x10
```

Usage: `0x21–0x3F` 297,865 (53.1%), `0x40+` 226,998 (40.5%), `0x20` 21,764
(3.9%), `0x12–0x1F` 10,596 (1.9%), `0x10` 3,306 (0.6%).

⚠ **This rule is not the cheapest encoding, and the difference is worth
knowing.** `0x12–0x1F` can spell lengths 4–17 in three bytes, but the reference
application uses it only for **4–9** and switches to the four-byte `0x10` at
length 10 — spending an avoidable byte **1,461 times**. An implementer copying
the rule above reproduces the reference application; an implementer optimising
for size will diverge here and produce a *smaller* file. Both should decode
identically.

⚠ **Distance 16,384 is never used — 0 of 560,529** — while 16,383 appears 6
times. Both families can express it (near maxes at 16,384; far minimum is
16,384). The reference application's near family stops at 16,383 and its far
family starts at 16,385. ⛔ With only 13,902 far-family matches in the corpus
this could be chance, but the boundary is worth respecting: near for
`dist ≤ 16383`, far for `dist ≥ 16385`, and **do not emit 16,384 at all**.

### Literal counts

**Perfectly partitioned, 560,529 of 560,529:**

* counts **1, 2, 3** are always carried in the opcode's low two bits (174,230
  occurrences, and those three values only);
* counts **0 and ≥ 4** always come from a following Literal Length byte
  (386,299 occurrences; 0 appears 109,732 times, 4 or more 276,567 times).

This is forced by the format — a Literal Length cannot spell 1, 2 or 3 — but it
is worth pinning, because it means **a literal run of 1–3 bytes can only exist
attached to a preceding match**, never on its own.

---

## 7. Overlapping copies (length > distance) — 4,524, and the corpus needs them

**4,524 of 560,529 matches (0.81%)** have `length > distance`. These are real and
frequent enough that a `copyWithin`-style block copy would corrupt roughly one
match in 124.

By distance: 1 (1,108), 4 (628), 6 (575), 2 (574), 5 (346), 3 (330), 7 (220),
8 (178). By repetition factor `floor(len/dist)`: 1170 at 1×, 937 at 2×, 809 at
4×, and **383 at 20× or more** — the extreme being length 29,691 at distance 1,
one byte smeared over an entire page.

⚠ `decompressDwgType2` already copies byte by byte for this reason, and the
corpus confirms the hazard is not hypothetical.

---

## 8. The 216 truncated matches — a real pattern, an undetermined rule

216 matches (of 560,529) are **shorter than the full extension**. All 216:

* are in **data pages**, never in a page or section map;
* have a chosen length that is **a multiple of 4 — 216 of 216**;
* end **10 to 20 bytes before the end of the stream**; in about 205 of them the
  full extension would have run exactly to the last byte.

So something suppresses the last few bytes of a match near the end of a page,
and snaps the length down to a multiple of 4.

⛔ **The rule is not determined, and two candidates are refuted:**

* *"A match may not end within K bytes of the end."* No single K fits. One case
  needs `K ≤ 13`, another needs `K > 15`.
* *"The last match may never reach the end."* Refuted directly: **38 streams end
  with a match landing exactly on the final byte.**

▶ For an implementer this costs nothing — emitting the full extension produces a
*smaller* stream that decodes to the same bytes. It is recorded because it is a
place where a byte-identical reproduction of the reference application's output
will fail, and somebody chasing that should not re-derive it from scratch.

---

## 9. ⚠⚠ THE FINDING THAT IS NOT ABOUT THE MATCHER

### 9a. The reference application itself ships type-2 streams with NO back references

**52 of the 841 streams contain zero back references** — one literal run covering
the entire 29,696-byte page, and nothing else. They are in
`AcDb:AcDbObjects` in **four different drawings**: `Amalagtive_template.dwt` (20),
`basement.dwg` (18), `NO.8 FLAT HEAD #2 SQUARE DRIVE SCREW.dwg` (13),
`PEOPLE 04.dwg` (1).

Their Literal Length field is **byte-identical** to what
`compressDwgType2`'s `writeLiteralLength` produces for 29,696: `00`, then 116
`00` bytes, then `62`. Checked byte for byte, not by length.

⛔ **So "a type-2 stream containing no back references" is a shape the reference
application's own files carry.** Whatever it refused, a literal-only stream is
not by itself refused *on read* — these drawings are real working files.

⚠ This does **not** refute the experiment that concluded otherwise. That
experiment varied one thing and observed a change; this observation says the
resulting rule cannot be the whole story. See 9b for a difference that experiment
would not have varied.

### 9b. Every reference-application stream ends `11 00 00`. Draft's ends `11`.

Across **841 of 841** streams, the decoder consumes output up to
`decompressedSize` and then **exactly three bytes remain unread: `11 00 00`** —
the terminator followed by two zero bytes. Not two, not four; three, every time.

* The three bytes are **inside the declared `compressedSize`**, not page padding
  after it.
* They are **not alignment**: `compressedSize mod 4` is spread across all four
  residues (233 / 286 / 155 / 167), so a fixed 3-byte tail cannot be padding to a
  boundary.
* In all 841 streams the terminator is **never reached by the decoder** — the
  loop ends on `n === decompressedSize` — so its presence is structural framing,
  not a control-flow necessity.

`compressDwgType2` pushes `TERMINATOR` and returns. **Draft's stream is two bytes
shorter than every reference-application stream in the corpus**, and this
difference has nothing to do with back references.

▶ **The cheap experiment nobody has run: append `00 00` after the terminator and
open the file.** It is a two-byte change, it is independent of the matcher, and
it is the only structural difference between Draft's literal-only stream and
the reference application's literal-only streams that this corpus can see.

⛔ Stated as a measured difference and a proposed experiment. **It is not a
diagnosis**, and if it is written up as one before somebody opens a file in
the reference application, that is the same mistake this work is recovering from.

---

## 10. What the data does NOT determine

1. **The window size.** Floor of 29,514 and the whole-page reach; ceiling of
   32,767 from the format. No stream is long enough to separate them.
2. **Why an older candidate is sometimes chosen** (381 of 17,160 data-page
   tokens, 1,173 of 5,203 map tokens). Depth-limited chain walk and lossy hash
   both fit.
3. **The truncation rule of §8.** The mod-4 pattern is certain; the trigger is
   not.
4. **Whether distance 16,384 is forbidden or merely unseen.**
5. **Whether length 3 beyond distance 1,024 is forbidden or merely never
   profitable.** 26,539 observations, zero exceptions, no mechanism proved.
6. **Whether the `11 00 00` tail is required by the reference application.**
   Measured as universal in its output; its necessity is settled by opening a
   file and by nothing here.

---

## 11. An encoder, as far as it is determined

Reproduces **91.4%** of the reference application's tokens exactly on data pages
(12,092 of 13,224 across 20 pages), emitting 11% more tokens than it does. The
residual is items 2 and 3 above.

```
index = {}                       # 3 bytes -> one position
n = 0
while n + 3 <= len(src):
    k = src[n:n+3]
    p = index.get(k)             # look up BEFORE inserting
    index[k] = n                 # stand positions only
    L = 0
    if p is not None:
        d = n - p
        L = full extension of the match at distance d   # never truncated
        if L < 3 or (L == 3 and d > 1024):
            L = 0                # §5: length 3 must fit the two-byte form
    if L >= 3:
        emit match(L, d)         # family per §6, byte for byte
        n += L                   # ⚠ §3: do NOT index n+1 .. n+L-1
    else:
        emit literal src[n]
        n += 1
# then: terminator 0x11, followed by 00 00  (§9b)
```

⚠ The copy at decode time must be **byte by byte** — §7 puts 4,524 overlapping
matches in this corpus.

---

## Reproducing this

Probes live in the session scratchpad, not in the tree — nothing under `src/`
reaches them. The extraction used `readDwgSystemHeader`, `readDwgPageMap`,
`readDwgSectionMap` and `readDwgDataPageHeader` from `src/io/convert/dwg.ts`
through a temporary `*.test.ts` at the worktree root, which was deleted; the
analysis is plain Node over the dumped payloads, and every pass re-checks its
own decode against the validated decompressor's SHA-256 before counting
anything.
