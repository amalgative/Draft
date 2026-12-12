import { expect, it } from "vitest";
import {
  DWG_CRC_SEED,
  dwgCrc16,
  dwgObjectCrc,
  dwgObjectCrcBytes,
  dwgObjectMapSectionCrc,
  dwgObjectMapSectionCrcBytes,
} from "./dwgObjectCrc";
import { dwgSectionCrc } from "./dwgClassesWriter";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const samples = privateJson("dwg-object-crc-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-object-crc-real.json")];

/**
 * ⛔⛔⛔ **EVERY CRC HERE WAS PRODUCED BY THE REFERENCE APPLICATION.**
 *
 * This is not Draft checking its own arithmetic. `draft-fixtures/dwg-object-crc-real.json`
 * holds real objects and the whole real object map from three drawings, together
 * with the CRCs the reference application's writer put after them. A wrong
 * algorithm cannot pass;
 * there is nothing to tune.
 *
 * ⚠⚠ That matters more than usual because **nothing in Draft had ever computed a
 * DWG CRC of either kind.** The reader steps over both, so there was no prior art
 * to agree with — and no way for the reader's thirty-odd test files to have
 * caught a wrong answer.
 *
 * ⚠ The checked-in objects are a SAMPLE and the map sections are NOT. The
 * generator verifies all **38,004 objects** and all **67 sections** and refuses
 * to write the fixture otherwise; what is checked in is enough to fail loudly
 * here without carrying 13.7 MB.
 */

interface Obj {
  handle: number;
  offset: number;
  msLen: number;
  crc: number;
  bytes: string;
}
interface MapSection {
  at: number;
  size: number;
  crc: number;
}
interface File {
  name: string;
  version: string;
  sha256: string;
  objectCount: number;
  longestObject: number;
  handles: string;
  mapSections: MapSection[];
  objects: Obj[];
}

const FILES = samples as unknown as File[];

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

describePrivate("⚠ the fixture is real, and holds the samples that pin the ranges", PRIVATE, () => {
  it("⚠⚠ vacuity — three drawings, two generations, real bytes", () => {
    expect(FILES.length).toBe(3);
    for (const f of FILES) {
      expect(f.sha256, `${f.name} has no source hash`).toMatch(/^[0-9a-f]{64}$/);
      expect(f.version, `${f.name} has no version`).toMatch(/^AC10[0-9]{2}$/);
      expect(f.objects.length, `${f.name} has no objects`).toBeGreaterThan(0);
      expect(f.mapSections.length, `${f.name} has no map sections`).toBeGreaterThan(0);
      expect(bytesOf(f.handles).length, `${f.name} has no handles section`).toBeGreaterThan(0);
    }
    expect(new Set(FILES.map((f) => f.version)).size, "one generation only").toBeGreaterThan(1);
  });

  /**
   * ⛔⛔ **These four objects are the whole reason the object CRC's START byte is
   * pinned**, and a future trim of the fixture would drop them first because
   * they are the biggest things in it.
   *
   * An `MS` needs a second short only past 32,768 bytes, so in 38,004 objects
   * exactly four have one. If every object's size field were one short long, a
   * range starting after it would be the same function with a fixed prefix
   * folded into the seed, and the corpus could not tell the two apart. With
   * these four it can: that rival scores 0 of 38,004.
   */
  it("⛔⛔ the long-MS objects survive — without them the START byte is unpinned", () => {
    const longMs = FILES.flatMap((f) => f.objects.filter((o) => o.msLen > 2));
    expect(longMs.length, "the fixture no longer varies the MS field's length").toBeGreaterThan(0);
    for (const o of longMs) expect(bytesOf(o.bytes).length).toBeGreaterThan(0x7fff);
  });

  /**
   * ⚠ The whole corpus reaches past 52 KB in one object. The checked-in sample
   * stops at 8 KB, which is stated rather than hidden: a table-free CRC-16 has
   * no accumulator a long input could overflow, so length pins nothing, and 281
   * KB of base64 for the four giants is already paid above for a different
   * reason.
   */
  it("⚠ the fixture records the corpus's true longest object, which it does not carry", () => {
    expect(Math.max(...FILES.map((f) => f.longestObject))).toBeGreaterThan(50_000);
  });
});

describePrivate("⛔⛔⛔ the per-object CRC the reference application wrote, recomputed", PRIVATE, () => {
  for (const file of FILES) {
    it(`⛔⛔ ${file.name}: every sampled object`, () => {
      expect(file.objects.length).toBeGreaterThan(0);
      for (const o of file.objects) {
        const bytes = bytesOf(o.bytes);
        expect(
          dwgObjectCrc(bytes),
          `object 0x${o.handle.toString(16)} at ${o.offset}`,
        ).toBe(o.crc);
      }
    });
  }
});

/**
 * ⚠⚠ The map is NOT read out of a recorded list of ranges — the section walk is
 * redone here from the real `AcDb:Handles` bytes, and it has to land exactly on
 * the terminator. A fixture whose `at`/`size` rows had drifted would still make
 * the CRCs pass; landing on the terminator is what says the walk is the same
 * walk the reference application's writer laid down.
 */
describePrivate("⛔⛔⛔ the object-map section CRC the reference application wrote, recomputed", PRIVATE, () => {
  for (const file of FILES) {
    it(`⛔⛔ ${file.name}: every section, walked from the real bytes`, () => {
      const h = bytesOf(file.handles);
      let at = 0;
      let seen = 0;
      for (;;) {
        // ⚠ BIG-endian, unlike every other number in the container.
        const size = (h[at]! << 8) | h[at + 1]!;
        const stored = (h[at + size]! << 8) | h[at + size + 1]!;
        expect(
          dwgObjectMapSectionCrc(h.subarray(at, at + size)),
          `${file.name}: section at ${at}, size ${size}`,
        ).toBe(stored);
        expect(stored, "the fixture's recorded CRC").toBe(file.mapSections[seen]!.crc);
        expect(at, "the fixture's recorded offset").toBe(file.mapSections[seen]!.at);
        seen++;
        if (size === 2) break;
        at += size + 2;
      }
      expect(seen, "the walk found a different number of sections").toBe(file.mapSections.length);
      expect(at + 4, "the walk did not land on the end of the section").toBe(h.length);
    });
  }

  it("⚠ the two-byte terminator is checksummed like any other section", () => {
    for (const f of FILES) {
      const last = f.mapSections[f.mapSections.length - 1]!;
      expect(last.size, `${f.name}'s last section is not the terminator`).toBe(2);
      const h = bytesOf(f.handles);
      expect(dwgObjectMapSectionCrc(h.subarray(last.at, last.at + 2))).toBe(last.crc);
    }
  });
});

/**
 * ⛔⛔ **THE BYTE ORDERS DISAGREE, and that is the rule a writer breaks
 * silently.** Same function, same seed, opposite storage: the object's CRC goes
 * out low byte first and the map section's high byte first. Either one written
 * the other way is a plausible pair of bytes and a rejected file.
 *
 * ⚠ Measured, not assumed. The specification states the map's order and states
 * no order for the object at all.
 */
describePrivate("⛔ the object and the map store the SAME CRC in OPPOSITE orders", PRIVATE, () => {
  const file = FILES[0]!;
  const obj = bytesOf(file.objects[0]!.bytes);
  const h = bytesOf(file.handles);
  const first = file.mapSections[0]!;
  const section = h.subarray(first.at, first.at + first.size);

  it("⛔⛔ the object's two bytes are little-endian", () => {
    const crc = dwgObjectCrc(obj);
    expect([...dwgObjectCrcBytes(obj)]).toEqual([crc & 0xff, (crc >>> 8) & 0xff]);
  });

  it("⛔⛔ the map section's two bytes are big-endian", () => {
    const crc = dwgObjectMapSectionCrc(section);
    expect([...dwgObjectMapSectionCrcBytes(section)]).toEqual([(crc >>> 8) & 0xff, crc & 0xff]);
  });

  /**
   * ⚠ A same-length check would pass with both orders identical. This asserts
   * the two helpers actually disagree on some real input — and picks the input
   * by searching rather than by hoping the first object's CRC is not a
   * palindrome, because 138 of 38,004 of them are.
   */
  it("⚠⚠ on real bytes the two orders genuinely differ", () => {
    const asymmetric = FILES.flatMap((f) => f.objects).find((o) => {
      const b = bytesOf(o.bytes);
      return (o.crc & 0xff) !== ((o.crc >>> 8) & 0xff) && b.length > 0;
    });
    expect(asymmetric, "every sampled CRC is a palindrome — the test proves nothing").toBeDefined();
    const b = bytesOf(asymmetric!.bytes);
    expect([...dwgObjectCrcBytes(b)]).not.toEqual([...dwgObjectMapSectionCrcBytes(b)]);
  });
});

/**
 * ⛔⛔⛔ **THE RIVALS. A single candidate matching is a curve fit, not a
 * measurement.**
 *
 * Each of these is a hypothesis that was live before the corpus was consulted.
 * The scores below are what they got over the *checked-in sample*; over the full
 * 38,004 objects and 67 sections they scored 0, 0, 138, 0, 4, 1, 2 and 133
 * respectively — see this module's header. Here they are simply required to be
 * far from perfect, because a sample cannot reproduce a chance rate.
 */
describePrivate("⛔⛔ the competing hypotheses, scored", PRIVATE, () => {
  const objects = FILES.flatMap((f) => f.objects.map((o) => ({ b: bytesOf(o.bytes), crc: o.crc })));
  const sections = FILES.flatMap((f) => {
    const h = bytesOf(f.handles);
    return f.mapSections.map((s) => ({ b: h.subarray(s.at, s.at + s.size), crc: s.crc }));
  });

  /** The share of samples a candidate reproduces, as a count. */
  const scoreObjects = (fn: (b: Uint8Array) => number): number =>
    objects.filter((o) => fn(o.b) === o.crc).length;
  const scoreSections = (fn: (b: Uint8Array) => number): number =>
    sections.filter((s) => fn(s.b) === s.crc).length;

  it("⛔⛔ the winner is perfect on both", () => {
    expect(scoreObjects((b) => dwgObjectCrc(b))).toBe(objects.length);
    expect(scoreSections((b) => dwgObjectMapSectionCrc(b))).toBe(sections.length);
    expect(objects.length).toBeGreaterThan(200);
    expect(sections.length).toBe(67);
  });

  const RIVALS: [string, (b: Uint8Array) => number][] = [
    ["seed 0x0000", (b) => dwgCrc16(0x0000, b)],
    ["seed 0xFFFF", (b) => dwgCrc16(0xffff, b)],
    ["the other byte order", (b) => ((dwgCrc16(DWG_CRC_SEED, b) >>> 8) | (dwgCrc16(DWG_CRC_SEED, b) << 8)) & 0xffff],
    ["skipping the first two bytes", (b) => dwgCrc16(DWG_CRC_SEED, b, 2)],
    ["skipping the first byte", (b) => dwgCrc16(DWG_CRC_SEED, b, 1)],
    ["stopping two bytes early", (b) => dwgCrc16(DWG_CRC_SEED, b, 0, Math.max(0, b.length - 2))],
    ["output reflected", (b) => reverse16(dwgCrc16(DWG_CRC_SEED, b))],
    ["the unreflected 0x8005 spelling", (b) => forward16(0x8005, DWG_CRC_SEED, b)],
    ["CRC-16/CCITT, forward 0x1021", (b) => forward16(0x1021, DWG_CRC_SEED, b)],
  ];

  for (const [name, fn] of RIVALS) {
    it(`⛔ ${name} does not explain the objects`, () => {
      // A tenth of the sample is already far beyond any chance rate for a
      // 16-bit value, and it leaves room for the palindrome fixed points.
      expect(scoreObjects(fn)).toBeLessThan(objects.length / 10);
    });
    it(`⛔ ${name} does not explain the map sections`, () => {
      expect(scoreSections(fn)).toBeLessThan(sections.length / 10);
    });
  }
});

/**
 * ⚠⚠ **THE RANGE IS PINNED BY SIX SECTIONS, AND THIS TEST EXISTS TO SAY SO.**
 *
 * `dwgClassesWriter.ts` records that two seed/range pairs can both fit, being
 * the same function with a fixed prefix folded into the seed. Here that rival is
 * *nearly* right: starting one byte into the section and folding the size's high
 * byte into the seed reproduces **61 of the 67** sections, because every
 * full-length section's size begins `0x07`. The six exceptions — three two-byte
 * terminators and three short final sections — are the entire evidence.
 *
 * ⛔ **A fixture holding only full-length sections would have scored that wrong
 * range at 100%.** That is why the fixture carries every section and samples
 * none, and why this test asserts the exceptions still exist.
 */
describePrivate("⚠⚠ the folded-seed rival, and the six samples that refute it", PRIVATE, () => {
  it("⛔⛔ the corpus still contains sections the folded seed cannot reach", () => {
    const highBytes = new Set<number>();
    for (const f of FILES) {
      const h = bytesOf(f.handles);
      for (const s of f.mapSections) highBytes.add(h[s.at]!);
    }
    expect(
      highBytes.size,
      "every section now starts with the same size high byte — the range is no longer pinned",
    ).toBeGreaterThan(1);
  });

  /**
   * ⚠⚠ **The rival is ONE FIXED seed, and the first draft of this test got that
   * wrong.** Re-folding the section's own first byte into the seed for each
   * section reproduces all 67 — of course it does; that is the same arithmetic
   * written down twice, and it measures nothing. A rival hypothesis is a single
   * constant a writer would hard-code. `0x5240` is `crc16(0xC0C1, [0x07])`, the
   * value every full-length section's high size byte folds to.
   */
  const FOLDED_SEED = 0x5240;

  it("⛔ one fixed folded seed is wrong on those six sections and right on the rest", () => {
    expect(dwgCrc16(DWG_CRC_SEED, Uint8Array.of(0x07)), "the folded constant").toBe(FOLDED_SEED);
    let agrees = 0;
    let differs = 0;
    for (const f of FILES) {
      const h = bytesOf(f.handles);
      for (const s of f.mapSections) {
        const got = dwgCrc16(FOLDED_SEED, h, s.at + 1, s.at + s.size);
        if (got === s.crc) agrees++;
        else differs++;
      }
    }
    // Nailed to the measured split rather than to "some disagree": if a future
    // corpus change moves it, the claim in the header has to move too.
    expect(agrees, "the folded-seed rival's score").toBe(61);
    expect(differs, "the sections that refute it").toBe(6);
  });
});

/**
 * ⛔⛔ **THIS BLOCK NO LONGER MEASURES TWO IMPLEMENTATIONS AGREEING, AND MUST
 * NOT BE READ AS IF IT DID.**
 *
 * It once did. `dwgClassesWriter.ts` carried its own copy of this arithmetic,
 * brute-forced separately over the class section's four candidate ranges, and
 * these tests were the drift detector between the two. **`fabbb596`
 * (2026-09-18) collapsed that copy into `dwgCrc16`**, so `dwgSectionCrc(b, s)`
 * and `dwgCrc16(s, b)` are now the SAME CALL — and an assertion that they agree
 * is a tautology that would hold with the arithmetic arbitrarily wrong.
 *
 * ⚠⚠ **What is left worth checking is the wrapper's argument passing**, which
 * that tautology hides. `dwgSectionCrc` stays an exported entry point with its
 * own `seed = 0xc0c1` default and a whole-array range, and a delegation that
 * dropped the caller's seed, hardcoded the default, or passed a clipped range
 * would satisfy every "they agree" assertion the old block made. So each test
 * below is written to fail under exactly one of those three mistakes.
 *
 * ▶ The provenance of each derivation stays where it was measured — the brute
 * force in `dwgClassesWriter.ts`, the 38,004 objects and 67 sections in this
 * file's header. Neither is restated here, and neither is what these tests are.
 */
describePrivate("⚠ dwgSectionCrc delegates to dwgCrc16 faithfully", PRIVATE, () => {
  it("⚠⚠ its default seed is the one the specification states", () => {
    expect(DWG_CRC_SEED).toBe(0xc0c1);
    for (const f of FILES) {
      for (const o of f.objects) {
        const b = bytesOf(o.bytes);
        // ⚠ NO seed argument — this is the whole point of the test. Passing
        // DWG_CRC_SEED explicitly, as the old block did, tests nothing about
        // the default and would survive the default being changed to 0.
        expect(dwgSectionCrc(b), `object 0x${o.handle.toString(16)}`).toBe(dwgObjectCrc(b));
      }
    }
  });

  it("⚠ it passes a caller's seed through rather than ignoring it", () => {
    // ⚠ 0x0000 is the rival this file's header scores 0 / 38,004, so a wrapper
    // that discarded this argument and used 0xC0C1 would disagree on EVERY
    // object rather than on a lucky few. A CRC-16 is affine in its seed, so
    // two distinct seeds cannot collide on the same bytes.
    for (const f of FILES) {
      for (const o of f.objects) {
        const b = bytesOf(o.bytes);
        expect(dwgSectionCrc(b, 0x0000), `object 0x${o.handle.toString(16)}`).toBe(
          dwgCrc16(0x0000, b),
        );
        expect(dwgSectionCrc(b, 0x0000)).not.toBe(dwgObjectCrc(b));
      }
    }
  });

  it("⚠ it checksums the WHOLE array, not a subrange", () => {
    for (const f of FILES) {
      const h = bytesOf(f.handles);
      for (const s of f.mapSections) {
        const b = h.slice(s.at, s.at + s.size);
        // ⛔ Against the CRC **THE REFERENCE APPLICATION WROTE**, not against
        // another Draft call.
        // The first draft of this line compared `dwgSectionCrc(b, DWG_CRC_SEED)`
        // with `dwgObjectMapSectionCrc(b)` — same seed, same range, and since
        // the collapse the same function, so it asserted nothing. That is the
        // very defect this block exists to repair, reintroduced inside the
        // repair. What caught it was `tools/vacuous-agreement.mjs`, which asks
        // of both sides "do these bottom out in the same function on the same
        // inputs?" — not a test run, because the test run passed.
        expect(dwgSectionCrc(b), `${f.name} section at ${s.at}`).toBe(s.crc);
        // ⚠ A wrapper that clipped either end would still match dwgCrc16 over
        // the clip. These pin that it does not — the map sections are the
        // shortest bytes in the fixture (the terminator is two bytes), so a
        // one-byte clip is the smallest error there is room to make.
        expect(dwgSectionCrc(b)).not.toBe(dwgCrc16(DWG_CRC_SEED, b, 1));
        expect(dwgSectionCrc(b)).not.toBe(dwgCrc16(DWG_CRC_SEED, b, 0, b.length - 1));
      }
    }
  });
});

/**
 * ⚠ What the corpus CANNOT pin, written down so it is not later read as
 * verified.
 */
describePrivate("⚠ the limits of what these files can settle", PRIVATE, () => {
  /**
   * ⛔ **Nothing here distinguishes a final XOR of zero from no final XOR**,
   * because a constant final XOR is exactly a different seed. The seed reported
   * is the one that needs no such constant, and the reason to prefer it is that
   * the specification names it — not that the files do.
   */
  it("⛔ a final XOR is indistinguishable from a different seed", () => {
    const b = bytesOf(FILES[0]!.objects[0]!.bytes);
    const target = dwgObjectCrc(b);
    // The seed is a bijection onto the result, so for ANY constant X there is a
    // seed that lands on the target after XORing with X. Brute-forced rather
    // than argued, on real bytes.
    const reached = new Map<number, number>();
    for (let seed = 0; seed <= 0xffff; seed++) reached.set(dwgCrc16(seed, b), seed);
    expect(reached.size, "the seed does not injectively determine the result").toBe(0x10000);
    for (const x of [0x0000, 0x0001, 0xffff, 0x1d0f]) {
      const seed = reached.get((target ^ x) & 0xffff);
      expect(seed, `no seed reaches the target under a final XOR of 0x${x.toString(16)}`).toBeDefined();
      expect((dwgCrc16(seed!, b) ^ x) & 0xffff).toBe(target);
    }
  });

  /**
   * ⚠ The empty range is not a case any real object or section exercises — the
   * shortest object is 9 bytes and the shortest section is 2 — so its value is a
   * convention this file chooses, not a fact the drawings report.
   */
  it("⚠ the empty range returns the seed, which no drawing witnesses", () => {
    expect(dwgCrc16(DWG_CRC_SEED, new Uint8Array(0))).toBe(DWG_CRC_SEED);
    const shortest = Math.min(...FILES.flatMap((f) => f.objects.map((o) => bytesOf(o.bytes).length)));
    expect(shortest, "an empty object would make the line above load-bearing").toBeGreaterThan(0);
  });
});

/** Bit-reverse a 16-bit value — a rival's output reflection, not the winner's. */
function reverse16(x: number): number {
  let r = 0;
  for (let i = 0; i < 16; i++) r = (r << 1) | ((x >>> i) & 1);
  return r & 0xffff;
}

/** The unreflected, MSB-first spelling of a CRC-16 — a rival, not the winner. */
function forward16(poly: number, seed: number, bytes: Uint8Array): number {
  let crc = seed & 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= (bytes[i]! << 8) & 0xffff;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ poly) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc & 0xffff;
}
