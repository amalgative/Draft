import { beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync } from "node:fs";

/**
 * §14.6's PACKAGE.
 *
 * ⚠⚠ **THIS FILE EXISTS BECAUSE THE COMMAND SHIPPED WITHOUT IT.** `74e77f3e`
 * was green, verified at its own SHA, and **the test count did not move** —
 * two refusals, three echoes with plural forms and a brand-new path resolver,
 * and nothing looked at any of it. *Green over code nothing exercises* is the
 * shape this repository names constantly, and it arrived in a commit that had
 * been checked more carefully than most.
 *
 * ⚠ **The resolver is the part that mattered.** It is the only new algorithm,
 * and it is the first thing in Draft that opens a REFERENCED file from disk —
 * the importers record what a drawing refers to and nothing ever went looking.
 * **It was also predicted to report misses on real drawings from day one**,
 * which means without a test the first person to doubt it *cannot tell a real
 * miss from a resolver bug.*
 */

let picked: string | null = "/out/archive.zip";
const written: { path: string; bytes: Uint8Array }[] = [];
let onDisk: Record<string, string> = {};
/**
 * ⚠ The DESKTOP, by default — PACKAGE refuses in a browser (W1), and every case
 * below is about what it does with files on a disk. The browser refusal flips
 * this for its one case.
 */
let desktop = true;
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    hasTauri: vi.fn(() => desktop),
    pickSaveAs: vi.fn(async () => picked),
    writeFileBytes: vi.fn(async (path: string, bytes: Uint8Array) => {
      written.push({ path, bytes });
    }),
    readFileBytes: vi.fn(async (path: string) => {
      const hit = onDisk[path];
      if (hit === undefined) throw new Error(`no such file: ${path}`);
      return new TextEncoder().encode(hit);
    }),
  };
});

import { packageCommand, resolveAgainst } from "./packageCommand";
import { Drawing } from "../../engine/scene/drawing";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import type { BlockDefinition } from "../../engine/scene/block";
import type { CommandContext } from "../types";
import { corpusPath, privatePath, realName, withPrivate } from "../../testing/privateFixtures";

const CORPUS = corpusPath();

const xref = (name: string, path: string): BlockDefinition =>
  ({
    id: name,
    name,
    basePoint: { x: 0, y: 0 },
    entities: [],
    source: { path, mode: "attach", status: "loaded" },
  }) as unknown as BlockDefinition;

interface Said {
  echoes: string[];
  refusals: string[];
}
const contextFor = (drawing: Drawing, said: Said): CommandContext =>
  ({
    drawing,
    echo: (t: string) => said.echoes.push(t),
    refuse: (t: string) => said.refusals.push(t),
  }) as unknown as CommandContext;

/** A drawing that is saved and unmodified — the only state PACKAGE will act on. */
function saved(refs: string[] = []): Drawing {
  const d = new Drawing("d", "6200-004");
  for (const [i, p] of refs.entries()) d.setBlock(xref(`X${i}`, p));
  d.filePath = "/drawings/6200-004.dwg";
  d.markSaved();
  return d;
}

beforeEach(() => {
  picked = "/out/archive.zip";
  written.length = 0;
  onDisk = { "/drawings/6200-004.dwg": "AC1024 the drawing" };
  desktop = true;
  resetLanguageSource();
});

describe("⚠⚠ THE RESOLVER — the only new algorithm, and the one nobody could see", () => {
  /**
   * ⚠⚠ **Separators first, because on this platform it is not cosmetic.** Draft
   * ships as Tauri on **Linux**, where a backslash is an ordinary filename
   * character — so `..\4000 masonry\M.dwg` names a single file with backslashes
   * in it and can never be opened. Every xref in the real drawings is written
   * that way.
   */
  it("⚠⚠ converts Windows separators — without this NOTHING resolves on Linux", () => {
    expect(resolveAgainst("/a/b/plan.dwg", "..\\refs\\site.dwg")).toBe("/a/refs/site.dwg");
    expect(resolveAgainst("/a/b/plan.dwg", "refs\\site.dwg")).toBe("/a/b/refs/site.dwg");
  });

  it("⚠ folds `..` and `.` rather than passing them through", () => {
    // ⚠ A literal ".." left in the path is a miss that looks like a bug.
    expect(resolveAgainst("/a/b/c/plan.dwg", "../../site.dwg")).toBe("/a/site.dwg");
    expect(resolveAgainst("/a/b/plan.dwg", "./site.dwg")).toBe("/a/b/site.dwg");
  });

  it("⚠ a `..` climbing past the root is DROPPED, not kept", () => {
    // It cannot resolve either way; keeping it makes the miss confusing.
    expect(resolveAgainst("/a/plan.dwg", "../../../site.dwg")).toBe("/site.dwg");
  });

  it("⚠⚠ an ABSOLUTE reference is not joined to the drawing's folder", () => {
    /**
     * ⚠ The real case: two of `6200-004`'s five references are `P:\fenwick\…`.
     * Joining one to the drawing's directory would invent a path that never
     * existed and report a miss for the wrong reason.
     */
    expect(resolveAgainst("/a/b/plan.dwg", "P:\\fenwick\\A200.dwg")).toBe("P:/fenwick/A200.dwg");
    expect(resolveAgainst("/a/b/plan.dwg", "/srv/shared/site.dwg")).toBe("/srv/shared/site.dwg");
  });
});

withPrivate([CORPUS]).describe(
  "⚠⚠ and against the REAL corpus, where a resolved path must actually exist",
  () => {
    /**
     * ⚠⚠ **The assertion the synthetic cases cannot make.** Every case above
     * agrees with my own arithmetic; this one agrees with the filesystem. A
     * resolver that is self-consistently wrong passes all four of them.
     */
    it("⚠⚠ a reference that CAN be found resolves to a file that is really there", () => {
      const from = realName(`${CORPUS}6200-004 GUEST ROOM.dwg`);
      expect(existsSync(from), "the corpus moved").toBe(true);
      // ⚠ Written the way the reference application writes them — backslashes and
      // a `..` hop.
      const resolved = resolveAgainst(from, "..\\CAD\\basement.dwg");
      expect(resolved).toBe(`${CORPUS}basement.dwg`);
      expect(existsSync(resolved), "resolved to a path that does not exist").toBe(true);
    });

    it("⚠ and one that legitimately cannot be found resolves CLEANLY and is simply absent", () => {
      /**
       * ⚠⚠ `basement.dwg` really does reference this and the file really is not
       * in the corpus. **The point is that the resolver produces a sane path
       * and the file is missing** — not that the resolver failed. Those two are
       * what a drafter reading the first bug report has to tell apart.
       */
      const resolved = resolveAgainst(
        `${CORPUS}basement.dwg`,
        "..\\4000 masonry\\4000-001 MASONRY.dwg",
      );
      expect(resolved).toBe(privatePath("4000 masonry/4000-001 MASONRY.dwg"));
      expect(resolved).not.toContain("\\");
      expect(resolved).not.toContain("..");
      expect(existsSync(resolved)).toBe(false);
    });
  },
);

describe("⛔ THE TWO REFUSALS — and nothing is written when they fire", () => {
  /**
   * ⚠ W1: in a browser there is no drawing FILE to archive, and it is said as
   * that — not as the converter's "needs the desktop" it used to throw. A saved,
   * clean drawing, so neither of the other two refusals can be what fired.
   */
  it("⛔ in a BROWSER it is refused by what is missing, before asking to save", async () => {
    desktop = false;
    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(saved(), said));
    expect(said.refusals).toHaveLength(1);
    expect(said.refusals[0]).toContain("browser");
    expect(said.refusals[0]).not.toContain("Converting");
    expect(written).toHaveLength(0);
  });

  it("⛔ a drawing that has NEVER been saved is refused", async () => {
    const d = new Drawing("d", "Untitled");
    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(d, said));
    expect(said.refusals).toHaveLength(1);
    expect(said.refusals[0]).toContain("never been written");
    // ⚠⚠ The half that matters: no picker, no file. A refusal that still wrote
    // something would be the worst of both.
    expect(written).toHaveLength(0);
  });

  it("⛔⛔ a drawing with UNSAVED CHANGES is refused — the stale-version case", async () => {
    /**
     * ⚠⚠ The one the recipient cannot see. A missing xref is named in the
     * manifest, in the archive, in their hands. **A stale drawing is invisible**:
     * the archive is complete, the manifest is correct, and it is simply not
     * the drawing the sender was looking at.
     */
    const d = saved();
    // ⚠ A REAL edit after the save, not a poked flag: `modified` means "the
    // bytes a save would write have changed", and a test that set the field
    // directly would pass over a definition that had drifted from it.
    expect(d.modified, "the fixture must start clean or this proves nothing").toBe(false);
    d.setBlock(xref("LATE", "refs/added-after-saving.dwg"));
    expect(d.modified, "setBlock did not mark the drawing modified").toBe(true);

    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(d, said));
    expect(said.refusals[0]).toContain("Save the drawing first");
    expect(written).toHaveLength(0);
  });
});

describe("⚠⚠ THE ECHOES — and the problem leads", () => {
  it("⚠ a clean package says what it wrote and where", async () => {
    const d = saved(["refs/site.dwg"]);
    onDisk["/drawings/refs/site.dwg"] = "the site plan";
    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(d, said));
    expect(said.refusals).toEqual([]);
    expect(written).toHaveLength(1);
    // ⚠⚠ Counts ARCHIVE ENTRIES, not dependencies — drawing + manifest + 1 ref.
    expect(said.echoes.some((e) => e.includes("3") && e.includes("/out/archive.zip"))).toBe(true);
    // ⚠ It really is a zip: the local-file-header signature, byte for byte.
    expect([...written[0].bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("⛔⛔ a missing reference does NOT fail the archive — it is written, and named", async () => {
    const d = saved(["refs/gone.dwg"]);
    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(d, said));
    // ⚠⚠ The whole design in one assertion: refused nothing, wrote the zip.
    expect(said.refusals).toEqual([]);
    expect(written).toHaveLength(1);
    expect(said.echoes[0], "the PROBLEM must lead — a footnote gets sent").toContain(
      "could not be found",
    );
  });

  it("⚠⚠ an ABSOLUTE reference is reported as packaged-and-still-broken", async () => {
    const d = saved(["P:\\fenwick\\A200.dwg"]);
    onDisk["P:/fenwick/A200.dwg"] = "A200 bytes";
    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(d, said));
    // ⚠ Kept apart from `missing` because the REPAIRS differ: this file IS here.
    expect(said.echoes[0]).toContain("will not resolve");
    expect(said.echoes[0]).not.toContain("could not be found");
  });
});

describe("⚠⚠ THE PLURAL BOUNDARY — one versus two, in BOTH languages", () => {
  /**
   * ⚠⚠ **Exactly one is the case that always looks right in English and is a
   * real fork in the catalogue.** `{count} reference could not be found` reads
   * fine at 1 and wrong at 2, and a suite that only ever tests 2 never sees it.
   */
  const missingEchoFor = async (n: number): Promise<string> => {
    const d = saved(Array.from({ length: n }, (_, i) => `refs/gone${i}.dwg`));
    const said: Said = { echoes: [], refusals: [] };
    await packageCommand.run(contextFor(d, said));
    return said.echoes[0];
  };

  it("⚠ English: one reference is singular, two are plural", async () => {
    expect(await missingEchoFor(1)).toContain("reference could not be found");
    expect(await missingEchoFor(2)).toContain("references could not be found");
  });

  it("⚠⚠ French: the same fork, and it is a DIFFERENT verb, not just an `s`", async () => {
    setLanguageSource(() => "fr-FR");
    try {
      const one = await missingEchoFor(1);
      const two = await missingEchoFor(2);
      expect(one).toContain("est introuvable");
      expect(two).toContain("sont introuvables");
      // ⚠ The control: a French run must not be silently falling back to English.
      expect(one).not.toContain("could not be found");
    } finally {
      resetLanguageSource();
    }
  });
});
