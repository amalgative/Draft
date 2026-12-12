import { describe, expect, test } from "vitest";
import { readDwgInto } from "./readDwg";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import type { ConvertHost } from "../../io/convert/convert";
import fixture from "../../../fixtures/dxf-binary-ezdxf.json";

/**
 * **The DWG reader, driven through every outcome a drafter can land in.**
 *
 * ⛔⛔ **The defect that produced this file was found by opening a DWG in the
 * shipped app**, not by reading code: `FileChooser` appends "All files" to every
 * chooser, OPEN routed only `.dxf`, and a `.dwg` fell through to `amdrRead` and
 * printed **`file is not a database`** — SQLite's words inside a translated
 * frame. Nothing in the suite could see it, because nothing connected *what the
 * chooser can return* to *what OPEN routes*.
 *
 * ⚠⚠ **These tests exist because `host` is a PARAMETER.** `convertToDxf` takes
 * its `ConvertHost` (its reads) rather than reaching for the real files, so every
 * branch below is reachable in node with a six-byte synthetic DWG and no
 * corpus. The ONE outcome that is not reachable here is a native read
 * SUCCEEDING — that needs a real R2004+ file, which lives only on the development
 * machine, so it would `skipIf` to green everywhere else. **It is proved by
 * driving instead, and that is stated rather than papered over.**
 */

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/** A DWG by its signature alone — which is all `sniff` and the header need. */
const dwgBytes = (signature: string) => {
  const out = new Uint8Array(256);
  out.set(ascii(signature));
  return out;
};

const DXF_TEXT =
  ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "5", "0", "ENDSEC", "0", "EOF"].join(
    "\r\n",
  ) + "\r\n";

interface HostOptions {
  bytes?: Uint8Array;
  text?: string;
  readBytesThrows?: boolean;
}

function fakeHost(opts: HostOptions): ConvertHost {
  return {
    async readBytes() {
      if (opts.readBytesThrows) throw new Error("no such file");
      return opts.bytes ?? new Uint8Array(0);
    },
    async readText() {
      return opts.text ?? "";
    },
  };
}

/** A merge target plus the lines it was told, in order. */
function target() {
  const drawing = new Drawing("d1", "D");
  const said: { text: string; kind: string }[] = [];
  return {
    drawing,
    said,
    ctx: {
      drawing,
      history: historyFor(drawing),
      echo: (text: string, kind = "info") => said.push({ text, kind }),
      nextId: () => drawing.nextId(),
    },
  };
}

const joined = (said: { text: string }[]) => said.map((s) => s.text).join("\n");

describe("⛔ a DWG older than R2000 is REFUSED, and told why", () => {
  /**
   * ⚠⚠ The refusal this file exists for. Draft's own reader has no R13/R14
   * path — so the answer cannot change for that file, however many converters
   * the drafter installs. Before this, they were told only "no converter was
   * found, install one of these", which sends them to fix a machine that was
   * never wrong.
   *
   * ⚠ AC1015 (R2000) left this list on 2026-09-24: its R13–R15 container is
   * read (`openDwgR2000Sections`) and a 2000 save of the library model matches
   * its 2018 twin.
   */
  test.each([
    ["AC1014", "Release 14"],
    ["AC1012", "Release 13"],
  ])("%s is refused by GENERATION, naming its release", async (signature) => {
    const { ctx, said } = target();
    const ok = await readDwgInto(ctx, "/x/old.dwg", fakeHost({ bytes: dwgBytes(signature) }));

    expect(ok).toBe(false);
    // The format owner's own designation, substituted rather than translated.
    expect(joined(said)).toMatch(/is a DWG in the/);
    expect(joined(said)).not.toMatch(/may be damaged/);
  });

  /**
   * ⚠ The report TRAVELS WITH the refusal — the file's own description, as
   * errors. (It named converters and their install routes until those were
   * removed on 2026-09-18; the refusal's re-save is now the actionable half.)
   */
  test("⚠ and the file's description travels with it, as errors", async () => {
    const { ctx, said } = target();
    await readDwgInto(ctx, "/x/old.dwg", fakeHost({ bytes: dwgBytes("AC1014") }));
    expect(said.length).toBeGreaterThan(1);
    expect(said.every((s) => s.kind === "error")).toBe(true);
  });
});

describe("⛔ a DWG Draft's reader COVERS but could not read is a different sentence", () => {
  /**
   * ⚠⚠ Two keys rather than one, and this is the half that proves the split has
   * teeth: same absent converter, same null from `importDwg`, and the drafter
   * must be told something else — because this generation IS covered, so the
   * file is the suspect rather than their machine.
   */
  test.each(["AC1032", "AC1024"])("%s that will not parse says damaged-or-uncovered", async (signature) => {
    const { ctx, said } = target();
    const ok = await readDwgInto(ctx, "/x/broken.dwg", fakeHost({ bytes: dwgBytes(signature) }));

    expect(ok).toBe(false);
    expect(joined(said)).toMatch(/may be damaged/);
    expect(joined(said)).not.toMatch(/is a DWG in the/);
  });

  /**
   * ⛔ The Bridge is the only converter left, Draft names no download for it,
   * and when it is absent nothing is reported (`convert.ts`, decided 2026-09-18).
   * So a sentence recommending "a converter" sent the drafter looking for a
   * thing Draft does not offer.
   */
  test("⛔ and it does not recommend a converter Draft does not offer", async () => {
    const { ctx, said } = target();
    await readDwgInto(ctx, "/x/broken.dwg", fakeHost({ bytes: dwgBytes("AC1032") }));
    expect(joined(said)).not.toMatch(/converter/i);
  });
});

describe("⛔⛔ a DWG older than Draft's verified floor is NAMED, never called damaged", () => {
  /**
   * ⛔⛔ **A real drawing, 2026-09-24**: an `AC1021` file was classed
   * `r2007+`, tried with the R2004 container, failed, and told *"The file may
   * be damaged"*. It was not damaged — R2007 packs its file header and sections
   * in a scheme of its own. For a day it was refused up front by name; **since
   * the R2007 container reader landed it is TRIED** (`dwgR2007.ts`), and that
   * drawing imports to match its 2018 twin (`readDwgR2007.test.ts`).
   *
   * ⚠ So a 2007 file that STILL fails is now a generation Draft reads that
   * could not be read, which is `dwgUnreadable`'s sentence — the one that says
   * "may be damaged" honestly, as one possibility of two. Header-only bytes:
   * the signature routes, and nothing after it is a container.
   */
  test("AC1021 (2007–2009) is TRIED now, and one that does not open is unreadable, not too old", async () => {
    const { ctx, said } = target();
    const ok = await readDwgInto(ctx, "/x/library.dwg", fakeHost({ bytes: dwgBytes("AC1021") }));

    expect(ok).toBe(false);
    const text = joined(said);
    expect(text).toContain("Could not read /x/library.dwg as a DWG");
    expect(text).not.toMatch(/2007\u20132009 format/);
    expect(text).not.toMatch(/converter/i);
  });

  /**
   * ⚠⚠ AC1018 is VERIFIED since the same day — a 2004 save of the library
   * model matches its 2018 twin (`dwgR2004Import.test.ts`) — so a 2004 file
   * that fails is, like a 2007 one, a generation Draft reads that could not be
   * read: `dwgUnreadable`, not a release-named refusal.
   */
  test("AC1018 (2004–2006) that does not open is unreadable, not too old", async () => {
    const { ctx, said } = target();
    const ok = await readDwgInto(ctx, "/x/old.dwg", fakeHost({ bytes: dwgBytes("AC1018") }));

    expect(ok).toBe(false);
    const text = joined(said);
    expect(text).toContain("Could not read /x/old.dwg as a DWG");
    expect(text).not.toMatch(/2004\u20132006 format/);
  });

  /** ⚠ AC1015 is VERIFIED since the same day (a 2000 save), so it is tried too. */
  test("AC1015 (2000–2002) is TRIED now, and one that does not open is unreadable", async () => {
    const { ctx, said } = target();
    const ok = await readDwgInto(ctx, "/x/old.dwg", fakeHost({ bytes: dwgBytes("AC1015") }));
    expect(ok).toBe(false);
    expect(joined(said)).toContain("Could not read /x/old.dwg as a DWG");
  });

  /** ⚠ The floor it states is the one Draft has VERIFIED: 2000, no longer 2004, 2007 or 2010. */
  test("⚠ the stated floor is 2000, for the releases it refuses", async () => {
    for (const [signature, release] of [["AC1014", "Release 14"], ["AC1012", "Release 13"]] as const) {
      const { ctx, said } = target();
      await readDwgInto(ctx, "/x/old.dwg", fakeHost({ bytes: dwgBytes(signature) }));
      expect(joined(said), signature).toContain(`/x/old.dwg is a DWG in the ${release} format`);
      expect(joined(said), signature).toMatch(/Draft reads DWG from the 2000 format onward/);
      expect(joined(said), signature).toMatch(/2000 or newer DWG, or as a DXF/);
      expect(joined(said), signature).not.toMatch(/2004 format onward|2007 format onward|may be damaged/);
    }
  });
});

/** ezdxf's own binary DXF (R2010), the witness `dxfBinary.test.ts` reads. */
const BINARY_DXF = (() => {
  const bin = atob(fixture.r2010.base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
})();

describe("⚠ a file at this door that is not a DWG", () => {
  /**
   * ⛔⛔ **A binary DXF is read by Draft ITSELF at this door** — a `.dwg` holding
   * one, or one IMPORT found by its contents. Until 2026-10-19 this door gave it
   * to the external converter and, with none installed, REFUSED it. The
   * converter is gone by ruling, and `mergeDxfBytes` has read binary DXF since
   * 2026-09-19.
   */
  test("⛔ a binary DXF lands through Draft's own binary reader", async () => {
    const { ctx, drawing, said } = target();
    const ok = await readDwgInto(ctx, "/x/binary.dwg", fakeHost({ bytes: BINARY_DXF }));

    expect(ok).toBe(true);
    expect(drawing.totalCount).toBeGreaterThan(0);
    expect(said.filter((s) => s.kind === "error"), joined(said)).toEqual([]);
  });

  /**
   * ⚠ A `.dwg` that is really a DXF. `sniff` has already decided, so the source
   * label is the FILE's format and not the extension's — the history entry and
   * the messages say what was actually read.
   */
  test("⚠ a .dwg that is really a DXF is read as one", async () => {
    const { ctx, drawing } = target();
    const ok = await readDwgInto(ctx, "/x/mislabelled.dwg", fakeHost({ bytes: ascii(DXF_TEXT), text: DXF_TEXT }));

    expect(ok).toBe(true);
    expect(drawing.totalCount).toBeGreaterThan(0);
  });

  /** ⚠ Bytes that cannot be read at all name the file, through the catalogue. */
  test("unreadable bytes report the path", async () => {
    const { ctx, said } = target();
    const ok = await readDwgInto(
      ctx,
      "/x/gone.dwg",
      fakeHost({ bytes: dwgBytes("AC1032"), readBytesThrows: true }),
    );
    expect(ok).toBe(false);
    expect(joined(said)).toContain("/x/gone.dwg");
  });
});

describe('⚠⚠ `summary: false` is what lets OPEN say "Opened" rather than "Imported"', () => {
  /**
   * The ruling of 2026-09-08: every OPEN door reports the same way. The merges
   * end on *"Imported 22 entities, 3 layers."*, which is right for `DWGIN` and
   * wrong for `OPEN` — the drafter opened a drawing, they did not import one.
   *
   * ⚠ Both directions, because a flag that is ignored passes the test that only
   * checks the suppressing case.
   */
  // ⚠ A `.dwg` that is really a DXF: a read that SUCCEEDS without a real DWG.
  // It reached a fake converter until 2026-10-19; the summary is the merge's,
  // whichever reader fed it.
  const host = () => fakeHost({ bytes: ascii(DXF_TEXT), text: DXF_TEXT });

  test("the summary is said by default — DWGIN's behaviour is unchanged", async () => {
    const { ctx, said } = target();
    await readDwgInto(ctx, "/x/plan.dwg", host());
    expect(joined(said)).toMatch(/Imported/);
  });

  test("⚠ and suppressed when the door asks, so it can say its own line", async () => {
    const { ctx, said } = target();
    await readDwgInto(ctx, "/x/plan.dwg", host(), { summary: false });
    expect(joined(said)).not.toMatch(/Imported/);
  });

  /**
   * ⚠⚠ Suppressing the SUMMARY must not suppress the LOSS reports. The count of
   * what arrived is the door's to phrase; what was dropped is not, and a flag
   * that quietly took both with it would make OPEN the lossy-silent path §13.2
   * exists to prevent.
   */
  test("⛔ it suppresses the COUNT, never a loss report", async () => {
    const { ctx, said } = target();
    await readDwgInto(ctx, "/x/old.dwg", fakeHost({ bytes: dwgBytes("AC1014") }), { summary: false });
    expect(joined(said)).toMatch(/is a DWG in the/);
  });
});
