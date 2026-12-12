import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `testing/privateRoot.ts`.
import { readFileSync, readdirSync, statSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { execFileSync } from "node:child_process";
import { extractPath, itPrivate } from "./testing/privateFixtures";
import { EXTRACTS_DIR, privateNames } from "./testing/privateRoot";
import { forbiddenNeedles, isRealExtractName, needlesIn } from "./testing/publicGuards";

/**
 * ⛔⛔ **THE REAL DRAWINGS STAY OUT.** Draft 0.6.6 is published as open source, and on
 * 2026-10-10 the extracts cut out of real jobs' drawings left `fixtures/` for the
 * private root (`testing/privateRoot.ts`), and the job's file name, the client's
 * surname and a contact's phone and email left the source for invented stand-ins.
 * This file is what keeps them out.
 *
 * ## Two halves, and why only one needs the private root
 *
 * - **The file NAMES run everywhere.** Every extract was named for what it was —
 *   `dwg-<kind>-real.json`, `dxf-<kind>-real.dxf` — so a copy put back under
 *   `fixtures/` is recognisable by its path alone, with nothing private to compare.
 * - **The STRINGS need the root.** A guard listing a client's surname would publish
 *   it, which is the leak it exists to stop, and a hash of a seven-letter surname or a
 *   five-digit ZIP is a dictionary lookup away from the name. So the forbidden strings
 *   live in the root's `draft-fixtures/private-names.json` — every real spelling
 *   `realName` maps to, and a `forbidden` list beside them — and that half SKIPS
 *   where the root is absent. It runs where the gate runs.
 *
 * ⚠ The string half decodes base64 too. Four of the moved extracts held their real
 * drawing data only inside base64, where a text search reads nothing; a scanner that
 * did not decode would have passed them.
 *
 * ⚠ What it cannot see, stated: text inside COMPRESSED bytes — a DWG's R2004+ data
 * pages, a PNG — and a real name re-typed with a different spelling. It is a tripwire
 * for the known strings, not a proof that nothing personal is in the tree.
 */

const ROOT = decodeURIComponent(new URL("../", import.meta.url).pathname).replace(/\/$/, "");

/** Every tracked path, or — in a copy without `.git` — every file on disk. */
function trackedFiles(): string[] {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) as string;
    const files = out.split("\0").filter(Boolean);
    if (files.length) return files;
  } catch {
    /* not a git checkout: walk the disk instead */
  }
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(`${ROOT}/${rel}`) as string[]) {
      if (name === "node_modules" || name === ".git" || name === "dist" || name === "target") continue;
      const path = rel ? `${rel}/${name}` : name;
      if (statSync(`${ROOT}/${path}`).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk("");
  return out;
}

/* `isRealExtractName`, `needlesIn` and `forbiddenNeedles` live in `testing/publicGuards.ts` since 2026-10-18,
 * so that `tools/publicSnapshot.mjs` runs the same detectors over the tree it publishes. */

describe("⛔⛔ no real-drawing extract is back under fixtures/", () => {
  it("⚠ the name test recognises every extract that was moved out, and nothing that stays", () => {
    // ⚠ The control: a detector that has gone blind passes the real check below.
    for (const moved of [
      "fixtures/dwg-lines-real.json",
      "fixtures/dwg-mtext-spline-real.json",
      "fixtures/dwg-small-sections.json",
      "fixtures/dxf-hatch-real.dxf",
      "fixtures/dxf-hatch-real.expected.json",
      "fixtures/sub/dwg-anything-real.json",
    ]) {
      expect(isRealExtractName(moved), moved).toBe(true);
    }
    for (const stays of [
      "fixtures/dwg/refapp-resaved-blocks-AC1032.dwg",
      "fixtures/dxf-binary-ezdxf.json",
      "fixtures/ezdxf-meshes.dxf",
      "fixtures/dxf-materials/refapp-materials-R2018.dxf",
      "samples/dwg-lines-real.json",
    ]) {
      expect(isRealExtractName(stays), stays).toBe(false);
    }
  });

  it("⛔⛔ no tracked file under fixtures/ is named like a real-drawing extract", () => {
    const files = trackedFiles();
    // ⚠ Vacuity: a listing that came back empty would agree with anything.
    expect(files.filter((f) => f.startsWith("fixtures/")).length).toBeGreaterThan(20);
    expect(
      files.filter(isRealExtractName),
      "a real drawing's extract is back in the repository. It belongs under the private root's " +
        `${EXTRACTS_DIR}/ (src/testing/privateRoot.ts) — read it with privateJson and describePrivate`,
    ).toEqual([]);
  });
});

describe("⛔⛔ no real name, address or contact detail is in the tree", () => {
  it("⚠ the scanner finds a needle as text, as UTF-16 and inside base64 — the control", () => {
    const needles = ["quillfeather", "41 nowhere lane"];
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(needlesIn(enc("a note naming QuillFeather"), needles)).toEqual(["quillfeather"]);
    const wide = new Uint8Array([..."41 Nowhere Lane"].flatMap((c) => [c.charCodeAt(0), 0]));
    expect(needlesIn(wide, needles)).toEqual(["41 nowhere lane"]);
    expect(needlesIn(enc(`{"blob":"${btoa("xx QUILLFEATHER residence, 41 nowhere lane xx")}"}`), needles).sort()).toEqual(
      ["41 nowhere lane", "quillfeather"],
    );
    expect(needlesIn(enc("nothing to see"), needles)).toEqual([]);
  });

  itPrivate(
    "⛔⛔ not one tracked file holds a string the private record forbids",
    [extractPath("private-names.json")],
    () => {
      const needles = forbiddenNeedles(privateNames());
      // ⚠ Vacuity: a record that lost its entries would pass every file.
      expect(needles.length, "private-names.json lists nothing to look for").toBeGreaterThan(5);
      const hits: string[] = [];
      for (const f of trackedFiles()) {
        let bytes: Uint8Array;
        try {
          bytes = readFileSync(`${ROOT}/${f}`) as Uint8Array;
        } catch {
          continue; // deleted in the working tree but still in the index
        }
        // ⚠ The needle is NOT printed: this message lands in logs that may be shared.
        const n = needlesIn(bytes, needles).length;
        if (n) hits.push(`${f}: ${n} forbidden string(s)`);
      }
      expect(hits, "these files hold real names or contact details — replace them with invented ones").toEqual([]);
    },
    120_000,
  );
});
