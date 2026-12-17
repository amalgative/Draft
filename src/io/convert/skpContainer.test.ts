import { describe, expect, test } from "vitest";
import { isSkpFailure, readSkp } from "./skp";
import { buildCfb, utf16le, utf16leBom } from "./__fixtures__/cfb";

/**
 * `readSkp`'s CONTAINER half, tested against the one thing here that is
 * documented rather than guessed.
 *
 * ⚠⚠ **`skp.test.ts` is the NATIVE half and this is deliberately not it.** The
 * native header layout cannot be tested honestly, because no `.skp` has ever been
 * read on this machine and every fixture for it is Draft's own imagination of the
 * format — which is exactly how `4022250974.1144201745` got shipped. MS-CFB is
 * different: Microsoft publishes it, `cfb.ts` is written from that publication and
 * `__fixtures__/cfb.ts` is an independent writer built from the same document. So
 * container-level behaviour IS knowable today, and this file is the part of the
 * SKP reader that can be held to a standard.
 *
 * ⛔ What it finds is that the container branch identifies NOTHING. `readSkp` calls
 * `readCfb` first and, on success, reports "an SKP model from before 2013"
 * without ever looking for a single SKP byte. Every test in the first block below
 * asserts that wrong answer on purpose, in the same style as `skp.test.ts`'s
 * length-prefix pin: when the branch learns to tell an SKP container from any
 * other one, these go red, and the red is the notification.
 */

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/**
 * A native `.skp` head, for the teeth only.
 *
 * ⚠ Filled with 0x41 rather than zeros, for the reason `skp.test.ts` documents at
 * length: a zero-filled buffer is the one buffer in which a scan for zero bytes
 * cannot fail.
 */
function nativeSkp(): Uint8Array {
  const sig = utf16leBom("SketchUp Model");
  const bytes = new Uint8Array(256).fill(0x41);
  bytes.set(sig, 0);
  bytes[sig.length] = 0;
  bytes[sig.length + 1] = 0;
  new DataView(bytes.buffer).setUint32(sig.length + 2, 30, true);
  new DataView(bytes.buffer).setUint32(sig.length + 6, 2, true);
  return bytes;
}

describe("⛔ the CFB branch identifies the CONTAINER, and nothing about SKP", () => {
  /**
   * ⛔⛔⛔ **PINNED AS KNOWN-WRONG. ANY compound file is reported as an SKP
   * model, and dated.**
   *
   * `readSkp` opens with `readCfb(bytes)` and, if that parses, returns
   * `container: "cfb"` plus the note "this is how releases before 2013 stored
   * them". **No SKP signature is checked on this path at all** — not at the
   * head, not in a stream, not anywhere. The streams here are an RVT file's;
   * nothing in this buffer has ever been near the SKP authoring application.
   *
   * ⚠ The module's own comment says the opposite — "a CFB-wrapped model also
   * carries the signature — inside a stream — and testing for the container is
   * what tells the two apart". Testing for the container tells the two apart only
   * in the sense that a native SKP is not a CFB. It says nothing whatever about
   * whether a CFB is a SKP, and the code never asks.
   *
   * ⛔ This is REACHABLE: `sniff()` routes a CFB to `"skp"` purely on the `.skp`
   * extension, so a file a drafter renamed — or any of the several formats that
   * share this container — arrives here and is confidently misidentified and
   * misdated in one sentence.
   *
   * ⚠ Delete this test when the branch gains real evidence. Do not relax it.
   */
  test("⛔⛔ KNOWN-WRONG — an RVT-shaped container is reported as a pre-2013 SKP model", () => {
    const notSkp = buildCfb([
      { name: "BasicFileInfo", data: utf16leBom("Revit Build: 20230329_1300(x64)") },
      { name: "PartAtom", data: ascii("<entry/>") },
    ]);

    const got = readSkp(notSkp);
    if (isSkpFailure(got)) throw new Error("the container parsed, so readSkp did not refuse");

    expect(got.container, "nothing here came from an SKP file").toBe("cfb");
    expect(
      got.notes.join(" "),
      "if this no longer claims an SKP release, the branch learned to check — delete this test",
    ).toMatch(/before 2013/);
  });

  /**
   * ⛔ The same defect with the evidence set to zero: a compound file holding no
   * streams whatsoever. There is not one byte in this buffer that came from any
   * application, and it is still reported as a dated SKP model.
   */
  test("⛔⛔ KNOWN-WRONG — a container with NO streams is still a pre-2013 SKP model", () => {
    const got = readSkp(buildCfb([]));
    if (isSkpFailure(got)) throw new Error("an empty container is still a valid container");

    expect(got.container).toBe("cfb");
    expect(got.entries, "there is nothing in it").toHaveLength(0);
    expect(got.notes.join(" ")).toMatch(/before 2013/);
  });

  /**
   * ⚠⚠ **THE SHARPEST FORM OF IT: the two are INDISTINGUISHABLE.** One container
   * carries the UTF-16LE signature the module calls reliable, in a stream named for
   * it. The other carries a spreadsheet's. The reports are byte-for-byte the same
   * apart from the stream inventory, which is just the container's own table of
   * contents echoed back.
   *
   * ⛔ So the note is not a weak claim about the evidence — it is a claim made in
   * the complete absence of evidence, and the presence of the evidence changes
   * nothing about it.
   */
  test("⛔⛔ KNOWN-WRONG — carrying the signature and not carrying it produce the same report", () => {
    const withSignature = readSkp(
      buildCfb([{ name: "SketchUp Model", data: utf16le("SketchUp Model") }]),
    );
    const without = readSkp(buildCfb([{ name: "Workbook", data: ascii("not a model") }]));
    if (isSkpFailure(withSignature) || isSkpFailure(without)) throw new Error("both parse");

    expect(withSignature.container).toBe(without.container);
    expect(withSignature.version).toEqual(without.version);
    expect(withSignature.product).toEqual(without.product);
    expect(
      withSignature.notes,
      "if these now differ the branch reads its input — delete this test",
    ).toEqual(without.notes);
  });

  /**
   * ⚠⚠ **THE TEETH.** Without this, every test above passes against a reader that
   * has simply stopped distinguishing anything and answers `"cfb"` for all input —
   * a different defect wearing the same green.
   */
  test("⚠⚠ TEETH — a native header is still reported as native, not as a container", () => {
    const got = readSkp(nativeSkp());
    if (isSkpFailure(got)) throw new Error("the native fixture must still parse");

    expect(got.container, "the reader now answers cfb for everything").toBe("native");
    expect(got.version).toEqual({ major: 30, minor: 2 });
    expect(got.notes.join(" ")).not.toMatch(/before 2013/);
  });
});

/**
 * ⛔ A container that fails to parse loses the REASON it failed, and the reason
 * `readSkp` substitutes is about a different question.
 *
 * `readCfb` returns a specific, translated sentence for each way a compound file
 * can be broken — an illegal sector size, no allocation table, no root entry.
 * `readSkp` discards every one of them, falls through to the native signature
 * search, and reports **"no SKP header signature in the first bytes"**.
 *
 * ⚠⚠ That is the wrong sentence twice over. A damaged pre-2013 model is told it is
 * not an SKP file at all, which sends the drafter looking for the wrong file
 * rather than at the damage in this one. And a refusal's reason is not the
 * consumer's reason: `readCfb` refused because the container is malformed, and
 * `readSkp` reports the absence of something it only looked for afterwards.
 *
 * ⚠ These are pinned as the CURRENT behaviour rather than asserted as correct. The
 * fix needs a user-facing string, which is a catalogue change and needs a decision.
 */
describe("⛔ a damaged container is refused for the wrong reason", () => {
  test("an illegal sector size is reported as 'not an SKP model'", () => {
    const damaged = buildCfb([{ name: "SketchUp", data: ascii("x") }]);
    // 9 and 12 are the only legal sector shifts; `cfb.ts` validates this rather
    // than trusting it, and returns a sentence naming the value it was given.
    new DataView(damaged.buffer).setUint16(0x1e, 10, true);

    const got = readSkp(damaged);
    expect(isSkpFailure(got), "an illegal sector shift must not parse as a container").toBe(true);
    if (!isSkpFailure(got)) return;
    expect(got.error).toMatch(/no SKP header signature/);
    expect(got.error, "the container's own reason is discarded").not.toMatch(/sector/i);
  });

  test("a truncated container is reported as 'not an SKP model', not as truncated", () => {
    const whole = buildCfb([{ name: "SketchUp", data: ascii("x") }]);
    // Cut to the header plus one sector: the directory sector is gone, so there is
    // no root entry to read and the container cannot be walked.
    const clipped = whole.slice(0, 1024);

    const got = readSkp(clipped);
    expect(isSkpFailure(got)).toBe(true);
    if (!isSkpFailure(got)) return;
    expect(got.error).toMatch(/no SKP header signature/);
    expect(
      got.error,
      "a drafter holding a damaged file is told it is the wrong file",
    ).not.toMatch(/truncat/i);
  });

  test("the magic bytes alone are not a container, and not a model either", () => {
    // The eight-byte signature with nothing behind it. This is what the head of a
    // download that stopped looks like.
    const got = readSkp(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    expect(isSkpFailure(got)).toBe(true);
    if (isSkpFailure(got)) expect(got.error).toMatch(/no SKP header signature/);
  });
});

/**
 * ✅ The one part of this module that IS load-bearing and IS justified: when a
 * compound file parses, the stream inventory `readSkp` hands back is the
 * container's real table of contents.
 *
 * This is worth having even though the identification around it is not. "This file
 * holds streams named X, Y and Z, and Draft cannot read their contents" is a fact,
 * it comes from a published specification, and it is the sentence that makes a
 * refusal specific rather than a shrug.
 */
describe("✅ the stream inventory is real", () => {
  test("names, paths and sizes come back from the directory", () => {
    const got = readSkp(
      buildCfb([
        { name: "CDocumentSummaryInformation", data: ascii("a".repeat(40)) },
        { name: "SketchUp", data: ascii("b".repeat(5000)) },
      ]),
    );
    if (isSkpFailure(got)) throw new Error("this container is well-formed");

    // Sorted by path, so the assertion does not depend on the writer's order.
    expect(got.entries.map((e) => e.path)).toEqual(["CDocumentSummaryInformation", "SketchUp"]);
    expect(got.entries.map((e) => e.size), "the inventory is not a list of zeros").toEqual([
      40, 5000,
    ]);
    expect(got.entries.every((e) => e.type === "stream")).toBe(true);
  });

  /**
   * ⚠ A stream that EXISTS and is EMPTY is not the same as a stream that is
   * missing, and the inventory keeps them apart. `cfb.ts` carries the same
   * distinction one level down — its `readMini` checks the size before it checks
   * whether a mini stream exists at all, because a container whose only small
   * stream is empty has no mini stream, and guarding the other way round would turn
   * "this stream is empty" into "this stream is missing".
   */
  test("a stream that is present but empty is listed, at size zero", () => {
    const got = readSkp(
      buildCfb([
        { name: "SketchUp", data: new Uint8Array(0) },
        { name: "Thumbnail", data: ascii("png") },
      ]),
    );
    if (isSkpFailure(got)) throw new Error("an empty stream is legal");

    const empty = got.entries.find((e) => e.name === "SketchUp");
    expect(empty, "an empty stream must still appear in the inventory").toBeDefined();
    expect(empty?.size).toBe(0);
    expect(empty?.type).toBe("stream");
    expect(got.entries).toHaveLength(2);
  });

  /**
   * ⚠ And the version is NOT invented for a container. Nothing in this build knows
   * where a pre-2013 model records its version — or whether it records one in a
   * stream at all — so the honest answer is the absent one, and it is asserted
   * rather than left to a comment.
   */
  test("no version and no product are claimed for a container", () => {
    const got = readSkp(buildCfb([{ name: "SketchUp", data: ascii("x") }]));
    if (isSkpFailure(got)) throw new Error("this container is well-formed");

    expect(got.version).toBeNull();
    expect(got.product).toBeNull();
  });

  test("identifies SKP 2021+ FF FE FF 0E + ZIP container with honest entry count", () => {
    // Minimal header: FF FE FF 0E + "{21.0}" UTF-16LE + valid ZIP LFH + CD + EOCD
    const prefix = new Uint8Array([0xff, 0xfe, 0xff, 0x0e]);
    const verText = "{21.0}";
    const verBytes = new Uint8Array(verText.length * 2);
    for (let i = 0; i < verText.length; i++) verBytes[i * 2] = verText.charCodeAt(i);
    const name = ascii("documentProperties.xml");
    const lfh = new Uint8Array(30 + name.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(26, name.length, true);
    lfh.set(name, 30);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint32(16, 0xffffffff, true); // forces LFH fallback cleanly
    const buf = new Uint8Array(prefix.length + verBytes.length + lfh.length + eocd.length);
    buf.set(prefix, 0);
    buf.set(verBytes, prefix.length);
    buf.set(lfh, prefix.length + verBytes.length);
    buf.set(eocd, prefix.length + verBytes.length + lfh.length);

    const got = readSkp(buf);
    if (isSkpFailure(got)) throw new Error("expected zip container info");
    expect(got.container).toBe("zip");
    expect(got.zipHeaderVersion).toBe("21.0");
    expect(got.entries.map((e) => e.path)).toEqual(["documentProperties.xml"]);
    expect(got.version).toBeNull();
  });
});
