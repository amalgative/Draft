/**
 * §4.7's type-2 compression, in the WRITING direction.
 *
 * ⚠⚠ **THIS IS THE GATE ON WRITING ANY R2004+ DWG AT ALL.** `dwg.ts` puts it
 * plainly on the reading side — *"There is no uncompressed route into an R2004+
 * file"* — and the same is true coming out. The chosen target is AC1032, so every
 * section of every file Draft writes passes through here before a byte of
 * geometry means anything.
 *
 * ## ⛔⛔ LITERAL-ONLY, DELIBERATELY, AND THE REASON IS THE FAILURE MODE
 *
 * §4.7's stream is LZ77: literal runs interleaved with `(offset, length)` back
 * references. **This emits no back references at all** — one literal run, then
 * the terminator. That is a legal type-2 stream, and it is the only shape whose
 * correctness needs no argument: there is no offset arithmetic to get wrong, so
 * there is no way for it to produce a file that decodes to *plausible* bytes.
 *
 * ▶ The cost is size and nothing else. The cost of getting a matcher wrong is a
 * drawing that opens and is subtly not the drawing — §4.7's own note that *"the
 * length may exceed the offset"* is exactly the kind of rule whose violation
 * reads as working software on every input where it does not matter.
 *
 * ⚠ So a matcher belongs here eventually. **It does not belong here yet, and
 * the reason recorded here until 2026-09-19 was CIRCULAR:** it said a matcher
 * belongs after there is a file the reference application opens, because then
 * it can be measured against one.
 *
 * ⛔⛔ **There could never be a file the reference application opened until this
 * file was fixed.**
 * The deferral was conditioned on an outcome the deferral itself prevented.
 * Every other construct in this container was measured against the reference
 * application's own bytes; this one was deferred until it could be, and the
 * deferral is why it
 * could not be. **A deferral whose precondition is blocked by the deferral is a
 * different error from a deferral that is simply wrong**, and nobody spots it
 * from inside — it took a session with no stake in the answer.
 *
 * ⚠ What could have settled it needed no file and no decoder: `fixtures/`
 * already held six plaintext/compressed pairs, and **a literal-only stream is
 * always LONGER than its input (1.004–1.007×) where the reference application's
 * are 0.50–0.90×.**
 * That is arithmetic on committed data. "Nothing here proves the reference
 * application accepts it" was true of the file and false of this construct, and
 * it was allowed to govern both.
 *
 * ## ⚠⚠ WHAT THE TESTS CAN AND CANNOT SETTLE
 *
 * `decompressDwgType2` is a validated instrument: it decodes the page maps and
 * object sections of three real drawings, and its output is cross-checked
 * against fields from elsewhere in those files — the row count against
 * `pageAmount`, the page sizes against `lastPageEndAddress`. So compressing real
 * bytes and decompressing them back is a genuine test rather than this file
 * marking its own work.
 *
 * ⛔ **It still cannot prove the reference application accepts the stream.** A
 * legal encoding no real file uses is exactly the hole the bit writer has,
 * arriving again: Draft's decompressor may be more forgiving than the reference
 * application's.
 * That is settled by opening a written file in the reference application and by
 * nothing available here.
 */

/**
 * §4.7's Literal Length, written.
 *
 * ⛔⛔ **A RUN OF 1, 2 OR 3 BYTES CANNOT BE SPELLED, and that is the format
 * rather than this function.** The short form is `first + 3` for `first` in
 * 1–15, so it reaches 4 to 18 and no lower; the long form starts at 18. A zero
 * run is fine — it is the absence of a length byte — but one, two and three are
 * simply not expressible as an opening literal length.
 *
 * ⚠ Refused rather than padded. Padding would change the section's contents, and
 * a section three bytes long is not a thing Draft writes; a throw here is a
 * defect report, whereas a quietly lengthened section is a corrupt file.
 */
function writeLiteralLength(out: number[], count: number): void {
  if (count === 0) return;
  if (count < 4) {
    // ⚠ The section number stays in the comment above and out of the MESSAGE.
    // `noSpecRefsInUi.test.ts` sweeps every string literal in `src/` for one, on
    // the ruling that a reader cannot open the section it names — and that is
    // MORE true of the format specification than of `spec.md`. Claiming the rule
    // meant a different document would be exempting myself from a guard by
    // arguing about its subject.
    throw new Error(
      `a literal run of ${count} bytes cannot be encoded; the shortest DWG literal run is 4`,
    );
  }
  if (count <= 18) {
    // ⚠ The high nibble must stay clear: §4.7 says any bit set there means "the
    // literal length is 0 and this byte is the next opcode". `count - 3` is
    // 1–15 here, so it cannot collide.
    out.push(count - 3);
    return;
  }
  /*
   * The long form: a 0x00 opens it, the running total starts at 0x0F, each
   * further 0x00 adds 0xFF, and the first non-zero byte adds itself and ends it.
   * Three is added to the total. So for a run of `count`:
   *
   *     count - 3 - 0x0F = 0xFF * zeros + final,   1 <= final <= 0xFF
   */
  const remainder = count - 18;
  const zeros = Math.floor((remainder - 1) / 0xff);
  const final = remainder - 0xff * zeros;
  out.push(0x00);
  for (let k = 0; k < zeros; k++) out.push(0x00);
  out.push(final);
}

/**
 * §4.7's opcode that terminates the input stream, **and the two bytes after it.**
 *
 * ⛔⛔ **THIS WAS `[0x11]` UNTIL 2026-09-19 AND IT IS WHY THE REFERENCE
 * APPLICATION REFUSED EVERY FILE DRAFT HAD EVER WRITTEN.** Measured: **27 of
 * 27** genuinely-compressed data-page streams in
 * `draft-fixtures/dwg-container-real.json` end `11 00 00`, with the zeros INSIDE the
 * declared `compressedSize`. Draft's ended `11`.
 *
 * ⚠ It is not padding to an alignment — `compressedSize mod 4` is spread across
 * all four residues in the corpus, so the two bytes are part of the stream.
 *
 * ⛔ Proven by a single-variable experiment: `basement.dwg` with its page map
 * re-encoded by this function was **refused**; the same file with `00 00`
 * appended to that one stream **opened**. Every other byte in 2.2 MB was
 * the reference application's own.
 *
 * ⚠⚠ **A measurement, so it rots.** The 27-of-27 figure is from the committed
 * fixture on 2026-09-19; `dwgCompressTerminator.test.ts` re-derives it rather
 * than trusting this comment.
 */
const TERMINATOR = [0x11, 0x00, 0x00] as const;

/**
 * Compress `src` into a type-2 stream `decompressDwgType2` decodes to `src`.
 *
 * ⚠ The returned stream is longer than the input by the length header and the
 * terminator — this compressor does not compress, it encodes. See the note at
 * the head of the file for why that is the deliberate first step.
 */
export function compressDwgType2(src: Uint8Array): Uint8Array {
  const header: number[] = [];
  writeLiteralLength(header, src.length);
  const out = new Uint8Array(header.length + src.length + TERMINATOR.length);
  for (let i = 0; i < header.length; i++) out[i] = header[i]!;
  out.set(src, header.length);
  /*
   * ⛔⛔ **NOT optional, and the note here said it was.** It read: *"strictly
   * optional — the decoder's loop stops without ever reading this"*, which is
   * true of OUR decoder and was the whole mistake. It then gave the right reason
   * to write it anyway — *"because real files carry it and because a decoder
   * that checks only the first condition, which the reference application's
   * may, would otherwise
   * run off the end"* — and wrote one byte of the three.
   *
   * ⚠ **The reasoning reached the right conclusion about the wrong number.**
   */
  const tailAt = header.length + src.length;
  for (let i = 0; i < TERMINATOR.length; i++) out[tailAt + i] = TERMINATOR[i]!;
  return out;
}
