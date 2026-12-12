import { describe, expect, test } from "vitest";
import { describeRvt, isRvtFailure, readRvt, type RvtInfo } from "./rvt";
import { buildCfb, utf16leBom } from "./__fixtures__/cfb";

/**
 * The half of the RVT reader that can be tested HONESTLY, and only that half.
 *
 * ⛔⛔ **THERE IS NO `.rvt` OR `.rfa` ON THIS MACHINE AND NONE HAS EVER BEEN
 * COMPARED AGAINST.** `rvt.test.ts` beside this file builds a container holding
 * a `BasicFileInfo` body in the shape `rvt.ts` expects and then checks that
 * `rvt.ts` reads that shape. That is a closed loop: it proves the module is
 * self-consistent and it cannot fail for any reason a real file could cause.
 * `skp.ts` passed exactly that kind of suite for weeks while reporting version
 * `4022250974.1144201745` over ordinary bytes.
 *
 * ⚠⚠ **So NOTHING in this file asserts a fact about RVT.** Every case here is
 * a fact about MS-CFB — a published, stable Microsoft specification that
 * `cfb.ts` is written from — or about what `rvt.ts` does when the container
 * misbehaves. Where a fixture has to name a stream, the name is the name
 * `rvt.ts` itself looks for, and what is being tested is never "that name is
 * correct" but "given an entry of that name, is the CONCLUSION drawn from it
 * supported by the entry?" Those are different questions and only the second is
 * answerable without a corpus.
 *
 * The full per-field audit, including the fields no test here can reach, is
 * `docs/formats/RVT_READER_AUDIT.md`.
 */

/** The field block, in the shape `rvt.ts` expects. ⚠ ASSUMED — see above. */
const ASSUMED_FIELDS = [
  "Worksharing: Central",
  "Format: 2024",
  "Build: 20230413_1200(x64)",
  "Last Save Path: C:\\Projects\\Tower\\Tower.rvt",
  "Locale when saved: ENU",
].join("\r\n");

const ok = (v: RvtInfo | { error: string }): RvtInfo => {
  if (isRvtFailure(v)) throw new Error(`expected a reading, got a refusal: ${v.error}`);
  return v;
};

const refusal = (v: RvtInfo | { error: string }): string => {
  if (!isRvtFailure(v)) throw new Error("expected a refusal, got a reading");
  return v.error;
};

describe("a container that is not a readable CFB is refused, with the reason", () => {
  /**
   * These are MS-CFB facts, so they are the ones worth pinning: the header field
   * at 0x1e is a byte-count EXPONENT whose only legal values are 9 and 12, and
   * the one at 0x20 must be 6. A reader that trusted an arbitrary exponent would
   * turn one corrupt byte into a multi-gigabyte allocation.
   */
  const healthy = () => buildCfb([{ name: "BasicFileInfo", data: utf16leBom(ASSUMED_FIELDS) }]);

  const withHeaderU16 = (at: number, value: number): Uint8Array => {
    const bytes = new Uint8Array(healthy());
    new DataView(bytes.buffer).setUint16(at, value, true);
    return bytes;
  };
  const withHeaderU32 = (at: number, value: number): Uint8Array => {
    const bytes = new Uint8Array(healthy());
    new DataView(bytes.buffer).setUint32(at, value, true);
    return bytes;
  };

  test("an illegal sector-size exponent is refused rather than allocated", () => {
    expect(refusal(readRvt(withHeaderU16(0x1e, 11), "x.rvt"))).toMatch(/sector size \(shift 11\)/);
  });

  test("an illegal mini-sector exponent is refused", () => {
    // MS-CFB fixes this one at 6. Anything else means the header is not a header.
    expect(refusal(readRvt(withHeaderU16(0x20, 7), "x.rvt"))).toMatch(/mini sector size/);
  });

  test("a file that stops inside the header is refused as truncated", () => {
    // The CFB header is 512 bytes and the last field this reader needs sits at
    // 0x4c + 108*4. Half a header cannot answer any question asked of it.
    expect(refusal(readRvt(healthy().subarray(0, 60), "x.rvt"))).toMatch(/header is truncated/);
  });

  test("a header whose directory pointer leads nowhere is refused", () => {
    expect(refusal(readRvt(withHeaderU32(0x30, 0xffff_fffe), "x.rvt"))).toMatch(/no directory/);
  });

  test("the refusal carries the container's own reason, not a shrug", () => {
    // The composition matters: `convert.rvt.notContainer` wraps a `cfb.ts`
    // fragment, so a drafter gets WHICH part of the container was wrong.
    const why = refusal(readRvt(withHeaderU16(0x1e, 11), "x.rvt"));
    expect(why).toMatch(/not a readable BIM container/);
    expect(why.length).toBeGreaterThan("not a readable BIM container: ".length + 5);
  });
});

describe("⛔⛔ a truncated container must not report a version from half a stream", () => {
  /**
   * ⛔⛔ **THE DEFECT THIS FILE WAS WRITTEN FOR.** A container truncated inside
   * `BasicFileInfo` used to be parsed anyway, and the parse succeeded on the
   * bytes that survived: `format` came back `"2"` — the first character of
   * `2024`, cut where the file ends — with no note attached, and
   * `describeRvt` then told the drafter "format code 2 — not one this build
   * has a name for". That is a sentence about an unknown RELEASE offered for a
   * file that is simply broken.
   *
   * ⚠ This is CFB-level and needs no knowledge of RVT whatsoever: the
   * directory declares a stream length, the file does not contain that many
   * bytes, and the question is only whether the reader notices. It did not.
   */
  const truncatedMidStream = () => {
    // `Padding` pushes `BasicFileInfo` further into the mini stream so that
    // cutting the file's tail cuts the FIELD BLOCK rather than some later
    // stream. Both live in the mini stream because both are under the 4096-byte
    // cutoff MS-CFB fixes; that is the fixture's only structural assumption and
    // it is an assumption about CFB, not about RVT.
    const whole = buildCfb([
      { name: "Padding", data: new Uint8Array(3000).fill(7) },
      { name: "BasicFileInfo", data: utf16leBom(ASSUMED_FIELDS) },
    ]);
    // 5632 bytes whole; 5120 lands part-way through the field block.
    return whole.subarray(0, 5120);
  };

  test("the container still opens — truncation is not a refusal", () => {
    // Deliberate: the streams are still worth listing. "I opened it and its
    // version block stops short" is a better answer than "I could not open it".
    const got = ok(readRvt(truncatedMidStream(), "Tower.rvt"));
    expect(got.entries.map((e) => e.path)).toContain("BasicFileInfo");
  });

  test("⛔ no field is reported from the surviving bytes", () => {
    const got = ok(readRvt(truncatedMidStream(), "Tower.rvt"));
    expect(got.format).toBeNull();
    expect(got.build).toBeNull();
    // ⚠ `worksharing` is the one that used to survive the cut INTACT, because it
    // is the first line of the block. A correct value read out of a stream the
    // reader could not finish is still a value it has no business trusting.
    expect(got.worksharing).toBeNull();
    expect(got.lastSavePath).toBeNull();
    expect(got.locale).toBeNull();
  });

  test("⛔ and the short read is stated, not passed over in silence", () => {
    // ⚠ Matched on the SHORT-READ sentence specifically, not merely on
    // "BasicFileInfo". The fixture's cut is a byte offset, and if a change to
    // `buildCfb` ever moved the field block out of range entirely this would
    // pass on the "held no recognisable fields" note instead — green for a
    // reason that has nothing to do with the guard being tested.
    const got = ok(readRvt(truncatedMidStream(), "Tower.rvt"));
    expect(got.notes.join(" ")).toMatch(/could not be read/);
    expect(describeRvt(got).join(" ")).toMatch(/could not be read/);
  });

  test("⛔ the drafter is never offered a format code from a truncated file", () => {
    // The exact wrong sentence, pinned: "format code 2".
    const got = ok(readRvt(truncatedMidStream(), "Tower.rvt"));
    expect(describeRvt(got).join(" ")).not.toMatch(/format code/);
  });

  test("and the guard cannot fire on a container that is whole", () => {
    // The other half of the mutation: a check that refused everything would pass
    // every assertion above. `cfb.read` returns exactly the declared byte count
    // when every sector is present, so the comparison is exact by construction.
    const whole = buildCfb([
      { name: "Padding", data: new Uint8Array(3000).fill(7) },
      { name: "BasicFileInfo", data: utf16leBom(ASSUMED_FIELDS) },
    ]);
    const got = ok(readRvt(whole, "Tower.rvt"));
    expect(got.format).toBe("2024");
    expect(got.notes).toEqual([]);
  });

  test("a stream too big for the mini allocation table is guarded the same way", () => {
    // Over the 4096-byte cutoff a stream gets its own sector chain, which is a
    // different code path in `cfb.ts` — so it is a different truncation.
    const big = utf16leBom(`${ASSUMED_FIELDS}\r\n${"Filler Line: x\r\n".repeat(300)}`);
    const whole = buildCfb([{ name: "BasicFileInfo", data: big }]);
    expect(ok(readRvt(whole, "x.rvt")).format).toBe("2024");

    const cut = ok(readRvt(whole.subarray(0, whole.length - 2048), "x.rvt"));
    expect(cut.format).toBeNull();
    expect(cut.notes.join(" ")).toMatch(/could not be read/);
  });
});

describe("a stream that is present but says nothing is distinguished from one that is absent", () => {
  /**
   * Three different containers and three different answers, none of which is a
   * version. The distinction is the whole value of the notes: "there is no
   * version block", "there is one and it is empty" and "there is one and it
   * stops short" are three different things to tell a person.
   */
  test("a container with no BasicFileInfo says so", () => {
    const got = ok(readRvt(buildCfb([{ name: "Contents", data: new Uint8Array(6000) }]), "x.rvt"));
    expect(got.format).toBeNull();
    expect(got.notes.join(" ")).toMatch(/no BasicFileInfo/);
  });

  test("a BasicFileInfo declaring ZERO bytes is not a short read", () => {
    // MS-CFB gives a zero-length stream no allocation at all, so this is a real
    // container shape rather than a contrivance — and it must not trip the
    // truncation guard, because nothing about it is truncated.
    const got = ok(
      readRvt(
        buildCfb([
          { name: "BasicFileInfo", data: new Uint8Array(0) },
          { name: "Contents", data: new Uint8Array(6000) },
        ]),
        "x.rvt",
      ),
    );
    expect(got.format).toBeNull();
    expect(got.notes.join(" ")).toMatch(/no recognisable fields/);
    expect(got.notes.join(" ")).not.toMatch(/could not be read/);
  });

  test("a BasicFileInfo full of bytes that are not text invents no fields", () => {
    // ⚠ This asserts nothing about what a real stream contains. It asserts that
    // arbitrary content produces NULLS AND A NOTE rather than a plausible
    // version string — the property `skp.ts` lacked.
    const junk = new Uint8Array(512);
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 37 + 11) & 0xff;
    const got = ok(readRvt(buildCfb([{ name: "BasicFileInfo", data: junk }]), "x.rvt"));
    expect([got.format, got.build, got.worksharing, got.lastSavePath, got.locale]).toEqual([
      null, null, null, null, null,
    ]);
    expect(got.notes.join(" ")).toMatch(/no recognisable fields/);
  });

  test("an empty container is read and reported as empty", () => {
    const got = ok(readRvt(buildCfb([]), "x.rvt"));
    expect(got.entries).toEqual([]);
    expect(got.notes.join(" ")).toMatch(/no BasicFileInfo/);
  });
});

describe("hasPreview is a claim about a directory entry, and must not exceed one", () => {
  const withPreview = (data: Uint8Array) =>
    buildCfb([
      { name: "BasicFileInfo", data: utf16leBom("Format: 2024") },
      { name: "RevitPreview4.0", data },
    ]);

  test("a non-empty preview stream is noticed", () => {
    expect(ok(readRvt(withPreview(new Uint8Array(256).fill(1)), "x.rvt")).hasPreview).toBe(true);
  });

  test("⛔ a preview entry declaring ZERO bytes is not a preview", () => {
    // Previously `true`: the check was a name match and nothing else, so an
    // entry with no image behind it satisfied "the container holds a preview
    // image stream". The name is an assumption this repo cannot check; the
    // LENGTH is a CFB fact it can.
    const got = ok(readRvt(withPreview(new Uint8Array(0)), "x.rvt"));
    expect(got.entries.some((e) => e.path === "RevitPreview4.0")).toBe(true);
    expect(got.hasPreview).toBe(false);
  });

  test("a container with no preview entry says false", () => {
    const got = ok(readRvt(buildCfb([{ name: "Contents", data: new Uint8Array(6000) }]), "x.rvt"));
    expect(got.hasPreview).toBe(false);
  });

  test("the prefix match does not run away with an unrelated name", () => {
    // `startsWith` on the last path segment: `Revit` alone must not match, and a
    // name that merely CONTAINS the prefix must not either.
    const got = ok(
      readRvt(
        buildCfb([
          { name: "Revit", data: new Uint8Array(64).fill(3) },
          { name: "MyRevitPreviewCopy", data: new Uint8Array(64).fill(3) },
        ]),
        "x.rvt",
      ),
    );
    expect(got.hasPreview).toBe(false);
  });
});

describe("stream lookup is by whole name, not by substring", () => {
  test("a name that merely ends in the same letters is not BasicFileInfo", () => {
    // The suffix match is anchored on a path separator, so `OldBasicFileInfo` is
    // a different stream. Without the anchor every reader of this module would
    // silently read the wrong entry.
    const got = ok(
      readRvt(
        buildCfb([{ name: "OldBasicFileInfo", data: utf16leBom("Format: 1999") }]),
        "x.rvt",
      ),
    );
    expect(got.format).toBeNull();
    expect(got.notes.join(" ")).toMatch(/no BasicFileInfo/);
  });

  test("the name is matched without regard to case", () => {
    const got = ok(readRvt(buildCfb([{ name: "BASICFILEINFO", data: utf16leBom("Format: 2024") }]), "x.rvt"));
    expect(got.format).toBe("2024");
  });

  test("a PartAtom entry that merely ends in the same letters is not one", () => {
    const got = ok(
      readRvt(buildCfb([{ name: "NotAPartAtom", data: new Uint8Array(8) }]), "model.rvt"),
    );
    expect(got.kind).toBe("model");
  });
});

describe("⚠ what `entries` reports is the DIRECTORY, not the bytes", () => {
  test("a truncated container still lists the sizes it originally declared", () => {
    // ⚠⚠ Pinned as KNOWN AND UNFIXED rather than as desirable. `CfbEntry.size`
    // is the directory's declared length, and after a truncation the bytes are
    // gone while the number is not — so a 4 KB file can report a 20,000-byte
    // stream. Nothing downstream reads these sizes today; if anything ever
    // does, this is the trap, and the honest fix is a separate "bytes actually
    // present" field rather than silently rewriting the declared one.
    const whole = buildCfb([
      { name: "BasicFileInfo", data: utf16leBom(ASSUMED_FIELDS) },
      { name: "Contents", data: new Uint8Array(20_000).fill(2) },
    ]);
    const got = ok(readRvt(whole.subarray(0, 4096), "x.rvt"));
    expect(got.entries.find((e) => e.path === "Contents")?.size).toBe(20_000);
  });
});
