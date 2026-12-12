import { describe, expect, test } from "vitest";
import { runUnless } from "./testing/privateFixtures";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { SIBLING_NAMES, resolveSibling } from "./testing/siblingRepos";

/**
 * ⚠ Same reason as the import above: this app's tsconfig has no `@types/node`,
 * so `process` is undeclared and `tsc` rejects it. Declared narrowly here rather
 * than pulling the whole node typings in for one environment variable.
 *
 * ⚠⚠ **`npx vitest run` passed this file while `npm test` failed it**, because
 * vitest transpiles without typechecking and `tsc` is the first half of the test
 * script. A targeted green run is not a green build, and this was committed on
 * the strength of one before the full script was consulted.
 */
declare const process: { env: Record<string, string | undefined> };

/**
 * ⚠⚠ **Every cross-repo gate in this repo names its sibling by DIRECTORY NAME,
 * and a wrong name makes the gate SKIP — which reads as green.**
 *
 * This is the generalisation of a defect found on 2026-08-26.
 * `net/versionDrift.test.ts` looked for `amalgative_editor_servers` while the
 * checkout was `~/Dev/Amalgative Server`. It skipped four tests and reported
 * *"no checkout"*, which was false — the sibling was present and unread, for an
 * unknown length of time. Nothing had drifted, but nothing had been comparing.
 *
 * ⚠⚠ **Fixing that one file would have been HALF a fix.** Three more gates have
 * the identical shape and were found by asking the general question:
 *
 * | gate | sibling it names |
 * |---|---|
 * | `ui/common/chooserDrift.test.ts` | `Amalgative Editor` |
 * | `ui/common/plotDrift.test.ts` | `Amalgative Editor` |
 * | `ipc/printDrift.test.ts` | `Amalgative Editor` |
 * | `net/versionDrift.test.ts` | a LIST, since the fix |
 *
 * All three are live and comparing TODAY. They break the moment
 * `~/Dev/Amalgative Editor` is renamed — and **a rename is scheduled**: the
 * Editor is likely to become *Redline*. When it lands, three byte-identity
 * gates over a PORTABLE library go quietly to skip and drift stops being
 * detected. That is the exact failure this file exists to make loud.
 *
 * ## ⚠ What it does, and why it is not vacuous
 *
 * It reads the gate files, extracts the sibling directory names they build
 * paths from, and asserts each one EXISTS — but only when the workspace looks
 * like a multi-repo checkout at all.
 *
 * ⚠ **A bare clone must still pass.** `gate.yml` checks out one repo, so there
 * are no siblings and nothing to mismatch; that is the known hole and it is not
 * this file's to close. This closes the other one: a sibling that is RIGHT
 * THERE under a different name.
 *
 * ⚠ It fails today if you rename any sibling checkout, and it is the only thing
 * in the repo that would notice.
 */

/**
 * The directory the REPOS sit in — `~/Dev/`, not this repo's root.
 *
 * ⚠⚠ **This was `"../"` in the first version and the whole test passed
 * VACUOUSLY.** `../` from `src/` is this repo's root, whose directories are
 * `src`, `node_modules`, `.github` — none matching /amalgative/i — so the
 * bare-clone early-return fired on a full workspace and nothing was ever
 * checked. Caught by probing the extractor rather than by trusting green, which
 * is the only way a vacuous pass is ever caught. Hence the vacuity test below.
 */
const workspace = new URL("../../", import.meta.url);

/** The gates that resolve a sibling repo by name. */
const GATES = [
  "ui/common/chooserDrift.test.ts",
  "ui/common/plotDrift.test.ts",
  "ui/common/portableDrift.test.ts",
  "ipc/printDrift.test.ts",
  "net/versionDrift.test.ts",
  "licensingVendorDrift.test.ts",
] as const;

const read = (rel: string): string | null => {
  try {
    return readFileSync(new URL(rel, new URL("./", import.meta.url)), "utf8") as string;
  } catch {
    return null;
  }
};

/** ⚠ This repo's own directory name, read rather than written down. */
const repoDir = decodeURIComponent(
  new URL("../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
);

/**
 * ⚠ A real checkout, not a husk left behind by a rename. See the note below.
 *
 * ⚠⚠ **`src/` AT THE TOP was too narrow, and a real sibling failed it on
 * 2026-08-28.** `licensingVendorDrift` reads
 * `${workspace}amalgative-support/licence/src/…`, because the licensing module
 * became a SUBTREE of that repository rather than a repository of its own — so
 * the sibling is a genuine checkout whose `src/` is one level down.
 *
 * **`.git` is the honest test of "this is a checkout"**, and `src/` is kept
 * beside it for a worktree or an export that has no `.git` of its own. A husk
 * left by a rename has neither.
 */
const hasContent = (name: string): boolean => {
  try {
    const entries = readdirSync(new URL(`${encodeURIComponent(name)}/`, workspace), {
      withFileTypes: true,
    }) as { name: string; isDirectory(): boolean }[];
    return entries.some((e) => e.name === ".git" || (e.isDirectory() && e.name === "src"));
  } catch {
    return false;
  }
};

const dirsInWorkspace = (): string[] => {
  try {
    return (
      readdirSync(workspace, { withFileTypes: true }) as {
        name: string;
        isDirectory(): boolean;
      }[]
    )
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
};

/**
 * Sibling names a gate builds a path from — the SINGLE-NAME shape only.
 *
 * ⚠⚠ **A candidate LIST is deliberately not matched here.** `versionDrift`
 * names three directories of which only one need exist, so "every name resolves"
 * is the wrong assertion for it — and it already carries its own stale-list
 * guard, written when that defect was found. Requiring all three would fail
 * permanently and teach everyone to ignore this file.
 */
/**
 * ⚠⚠ **Comments are blanked FIRST, and that is a real fix, not tidiness.** Measured
 * 2026-09-19: this reported `ipc/printDrift.test.ts → "Amalgative Draft"` as a missing
 * sibling. There is no such path in that file — the only occurrence is a JSDoc line
 * *describing the old shape*, inside backticks. The guard was reading prose as code, which
 * is `CLAUDE.md`'s *"a guard can be defeated by prose"* in its over-reporting direction:
 * it does not hide a defect, it invents one, and an invented defect next to three real
 * ones is how the real ones get dismissed together.
 * ⚠ Offsets are not preserved because nothing here needs them — only the names.
 */
const withoutComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

const siblingsNamedIn = (src: string): string[] => {
  const out = new Set<string>();
  for (const m of withoutComments(src).matchAll(/\$\{workspace\}([^/`$]+)\//g)) out.add(m[1]);
  return [...out];
};

describe("⚠⚠ a cross-repo gate names a sibling that EXISTS, or it is silently skipping", () => {
  test("the gate list is not stale — every file is really there", () => {
    for (const g of GATES) {
      expect(read(g), `${g} is not where this file thinks it is`).not.toBeNull();
    }
  });

  /**
   * ⚠⚠ **The vacuity guard, and it is here because this file HAD a vacuous
   * pass.** Everything below is "no missing names", which an empty extraction
   * satisfies perfectly. If a gate is rewritten so its sibling path no longer
   * matches the pattern, this fails and says so — rather than the file quietly
   * checking nothing for ever.
   */
  /**
   * ⚠⚠ **Rename-proof on purpose.** This asserted `toContain("Amalgative
   * Editor")`, which meant a sibling rename produced TWO failures — the real
   * one below, and this one, needing a second edit for no reason. A vacuity
   * control that hardcodes the very thing being renamed is a maintenance trap
   * dressed as a guard.
   *
   * ⚠ It is still not vacuous: it fails if the pattern stops matching, and the
   * distinct-count catches a pattern that collapses every gate to one name.
   */
  /**
   * ⚠⚠ **THE CONTROL HAD TO INVERT ON 2026-09-19, and the reason is the whole point of
   * this file.** It used to assert the extractor finds MORE THAN TWO names — a sound
   * vacuity guard while every gate hardcoded its sibling. Now none of them do: they all
   * resolve through `testing/siblingRepos.ts`, so a correct repo extracts ZERO names and
   * the old control would fail permanently on correct code.
   *
   * ⚠⚠⚠ **"Assert that nothing matches" is vacuous in the OTHER direction** — a regex
   * that has gone blind also matches nothing, and passes. So the pattern is proved against
   * a SYNTHETIC string that must match. The subject is the pattern itself, which is the
   * only way to catch a detector that has stopped detecting.
   */
  test("⚠⚠ the extractor still WORKS — proved on a synthetic hardcoded name", () => {
    const planted = siblingsNamedIn('const X = `${workspace}Amalgative Zzz/src/a.ts`;');
    expect(planted, "the hardcoded-name pattern no longer matches one — it has gone blind")
      .toEqual(["Amalgative Zzz"]);
    /* ⚠ And it must NOT match the same text in a comment, which is the 2026-09-19 fix. */
    expect(
      siblingsNamedIn('/* reads `${workspace}Amalgative Zzz/...` */ const X = 1;'),
      "a name mentioned only in PROSE was read as a real path",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **The invariant that replaced "every name exists": NO GATE NAMES ONE AT ALL.**
   * A hardcoded spelling is correct on one host and blind on the other, so the fix is not
   * to keep the names right — it is to stop having them here.
   */
  test("⚠⚠ no gate hardcodes a sibling spelling — they must use SIBLING_NAMES", () => {
    const offenders: string[] = [];
    for (const g of GATES) {
      const src = read(g);
      if (src === null) continue;
      for (const name of siblingsNamedIn(src)) {
        if (name === repoDir) continue; /* a path into THIS repo is not a sibling */
        offenders.push(`${g} → "${name}"`);
      }
    }
    expect(
      offenders,
      "these gates build a sibling path from a LITERAL directory name. That name is right " +
        "on one host and blind on the other — the Linux checkout is `Amalgative Redline` " +
        "and this Mac's is `amalgative_redline`, and a gate that cannot find its sibling " +
        "SKIPS, which reads as green. Use `resolveSibling` / `siblingPathOrCanonical` from " +
        "`testing/siblingRepos.ts`, and add the spelling to SIBLING_NAMES if it is new.",
    ).toEqual([]);
  });

  /**
   * ⚠ And the shared list must actually RESOLVE — otherwise every gate routes through a
   * tidy helper that returns null, which is the original defect with better manners.
   */
  test("⚠⚠ every sibling in SIBLING_NAMES resolves, when the workspace has siblings at all", () => {
    const siblings = dirsInWorkspace().filter((d) => /amalgative/i.test(d) && d !== repoDir);
    if (!siblings.length) return; /* bare clone — nothing to mismatch */
    const ws = decodeURIComponent(workspace.pathname);
    const unresolved = (Object.keys(SIBLING_NAMES) as (keyof typeof SIBLING_NAMES)[]).filter(
      (k) => resolveSibling(ws, k) === null,
    );
    expect(
      unresolved,
      `no spelling in SIBLING_NAMES resolved for: ${unresolved.join(", ")} — while these ` +
        `Amalgative checkouts ARE present (${siblings.join(", ")}). Every gate for that ` +
        "sibling is silently skipping. Add the spelling this host uses.",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **Proves the path ARITHMETIC without needing any sibling** — the same
   * bargain `net/versionDrift.test.ts` strikes, and for the same reason: the
   * early-return below cannot tell "bare clone" from "`workspace` points at the
   * wrong level", and those two must not look alike. **They looked alike once
   * already, and this file passed while checking nothing.**
   *
   * ⚠ This repo's own directory is ALWAYS beside itself, whatever it is called
   * and wherever it is checked out, so this holds in CI too. The name is read
   * from `import.meta.url` rather than written down, so renaming this checkout
   * cannot break it.
   */
  test("⚠⚠ `workspace` resolves to the directory this repo sits IN", () => {
    const self = decodeURIComponent(
      new URL("../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
    );
    expect(self, "could not derive this repo's own directory name").not.toBe("");
    expect(
      dirsInWorkspace(),
      `\`workspace\` does not contain this repo ("${self}"), so it is pointing at the ` +
        "wrong level and the check below early-returns on every machine — testing NOTHING.",
    ).toContain(self);
  });

  /**
   * ⚠ **Retired 2026-09-19, deliberately and not deleted silently.** This held "every
   * sibling a gate NAMES is a real directory". Gates no longer name one — the two tests
   * above replaced it with the stronger pair: no gate may hardcode a spelling, and the
   * shared list must resolve. `hasContent` is kept because the husk problem it was written
   * for is real and the next reader should not have to rediscover it.
   */
});

/**
 * ⚠⚠ **The lever a CROSS-REPO RUNNER pulls to say "I built the layout".**
 *
 * Every gate above skips when its sibling is absent, and that is right: on a
 * bare clone there is nothing to compare and a skip is the honest answer. But it
 * makes the two situations indistinguishable from outside — *"the sibling isn't
 * here"* and *"the sibling was supposed to be here and something went wrong"*
 * produce the same green run.
 *
 * That matters now that an orchestrator clones both repos into a constructed
 * sibling layout and runs each gate. **If the clone silently fails or lands
 * under the wrong name, every drift gate skips and the cross-repo run passes
 * having degraded to two independent solo runs** — which is the single most
 * likely way that system goes quietly green and wrong.
 *
 * So a caller that DID construct the layout sets `SIBLINGS_EXPECTED=1`, and a
 * missing sibling becomes a failure instead of a quiet coverage drop. Unset, as
 * at a desk or on a bare clone, this is inert.
 *
 * The geometry-kernel session proposed the same variable in the other direction
 * after finding 34 of its own tests passing while checking nothing — the
 * symmetric defect, and the reason both halves need the lever rather than one.
 */
/**
 * ⚠⚠ **Files that SKIP when a sibling is absent — enumerated from disk, not
 * listed by hand.** `GATES` above is a hand-written list and it was short by
 * three: `updaterVendorDrift` was never in it, and `licensingVendorDrift` builds
 * its path from a VARIABLE read out of a vendor banner, so the source-text scan
 * that `siblingsNamedIn` performs cannot see the name at all.
 *
 * The cost was measured, not imagined. With `SIBLINGS_EXPECTED=1` set and a
 * layout holding only Draft and Redline, the suite went **green with 21 tests
 * skipped** — 10 in `updaterVendorDrift`, 7 in `licensingVendorDrift`, 4 in
 * `versionDrift`. The lever built to catch exactly that did not fire, because a
 * detector that looks for literal names is blind to every gate that computes
 * one.
 *
 * Reported by the geometry-kernel session's cross-repo runner, which saw 21
 * where this machine sees 1 and declined to explain the difference away.
 */
const skipShapedFiles = (): string[] => {
  const out: string[] = [];
  const walk = (rel: string) => {
    let entries: { name: string; isDirectory(): boolean }[];
    try {
      entries = readdirSync(new URL(rel, new URL("./", import.meta.url)), {
        withFileTypes: true,
      }) as { name: string; isDirectory(): boolean }[];
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) walk(`${rel}${e.name}/`);
      else if (e.name.endsWith(".test.ts")) {
        const src = read(`${rel}${e.name}`);
        // The shape: a describe that becomes `describe.skip` when a sibling is
        // absent. Both spellings in this repo route through `describeIf`.
        // ⚠⚠ **Not this file.** It CONTAINS the pattern it searches for — the
        // regex literal on this very line matches — so an unguarded sweep
        // reports the detector as one of its own subjects. A scanner that reads
        // source it is itself written in has to say so; this one names itself
        // rather than using a cleverer pattern that would only push the same
        // problem one edit away.
        if (`${rel}${e.name}` === "./siblingRepoNames.test.ts") continue;
        // ⚠ And the helpers' suite form, `withPrivate([…]).describe(` / `runUnless(…).describe(`
        // (`testing/privateFixtures.ts`): fix/088 moved 32 `describe.skipIf` gates onto them, and
        // without this the 32 left the sweep — measured: 45 files matched before, 13 after — and
        // their UNCOVERED rows went quietly dead. With it, the same 45.
        if (src && /describeIf|describe\.skip|\)\.describe\(/.test(src)) out.push(`${rel}${e.name}`);
      }
    }
  };
  walk("./");
  return out.sort();
};

/**
 * The workspace directory each skip-shaped gate needs, where the name cannot be
 * read out of the source as a literal.
 *
 * ⚠ `updaterVendorDrift` and `licensingVendorDrift` resolve theirs from a
 * `VENDORED from …` banner in the vendored file itself — data, not a literal —
 * which is why a text scan misses them and why this reads the banner the same
 * way the gate does rather than writing the answer down.
 */
const bannerHub = (vendored: string): string | null => {
  const src = read(vendored);
  if (src === null) return null;
  const hub = /VENDORED from (.+?)\/src\//.exec(src.split("\n")[0] ?? "")?.[1];
  return hub ? (hub.split("/")[0] ?? null) : null;
};

/** Gates whose sibling is computed, with how to compute it. */
const COMPUTED_GATES: readonly { file: string; needs: () => string | null }[] = [
  { file: "./updaterVendorDrift.test.ts", needs: () => bannerHub("./updater/core/host.ts") },
  { file: "./licensingVendorDrift.test.ts", needs: () => bannerHub("./licensing/core/types.ts") },
];

/** CHAMFERSOLID's round-edge blocks (feat/097): gated on the installed KERNEL, never a sibling. */
const ROUND_EDGE_KERNEL =
  "skips on what the INSTALLED geometry kernel can do, not on a missing sibling repository (`testing/roundEdgeKernel.ts`): " +
  "the round-edge chamfer blocks run where the kernel bevels a cylinder's rim (the public kernel ea9a1c7), and the blocks pinning the " +
  "refusal of the kernel pinned before it (83a6704) run where it does not — so exactly one half skips on any machine, and both names say why. " +
  "⚠ After the switch to the public kernel the old-kernel half skips everywhere and goes";

/**
 * ⚠⚠ Gates this lever knowingly does NOT cover, each with its reason. An
 * exclusion list with reasons is checkable; a short list with none is the defect
 * that produced the 21.
 */
const UNCOVERED: readonly { file: string; why: string }[] = [
  {
    file: "./commands/alias15.test.ts",
    why: "skips when spec.md / plan.md are absent, which is the PUBLIC copy (they are internal since 2026-10-27, tools/publicSnapshot.json), not on a missing sibling repository; in this repository they are always present and the test always runs",
  },
  {
    file: "./docsAgree.test.ts",
    why: "skips when spec.md / plan.md are absent, which is the PUBLIC copy (they are internal since 2026-10-27, tools/publicSnapshot.json), not on a missing sibling repository; in this repository they are always present and the test always runs",
  },
  {
    file: "./engine/hatch/patternSpecCount.test.ts",
    why: "skips when spec.md / plan.md are absent, which is the PUBLIC copy (they are internal since 2026-10-27, tools/publicSnapshot.json), not on a missing sibling repository; in this repository they are always present and the test always runs",
  },
  {
    file: "./engine/snap/snapSpecCoverage.test.ts",
    why: "skips when spec.md / plan.md are absent, which is the PUBLIC copy (they are internal since 2026-10-27, tools/publicSnapshot.json), not on a missing sibling repository; in this repository they are always present and the test always runs",
  },
  {
    file: "./commands/file/dxfSolidsLibrary.test.ts",
    why:
      "skips on the library model saved as DXF R2010/R2013/R2018 — 10 to 15 MB each, under the private root's `library/` and outside the repository — not on a missing sibling repository; the AC1032 DWG it compares against is the committed `fixtures/dwg/library-final-model-AC1032.dwg`. " +
      "⚠ The always-running half is `io/dxfSolidsSubset.test.ts` over six real records cut from the same files (`fixtures/dxf-3d/`) and `io/acisSat.test.ts` over one solid in three encodings (`fixtures/sat/`). " +
      "What skips is the whole-model acceptance — 839 of 839 bodies identical to the DWG door's, body for body, in all three DXFs — which needs the whole model",
  },
  {
    file: "./io/convert/dwgBlockHeaderAlignment.test.ts",
    why:
      "skips on the missing PRIVATE ROOT (`testing/privateRoot.ts`) — the corpus's three DXF twins and `draft-fixtures/dwg-tables-real.json` — not on a missing sibling repository. " +
      "⚠⚠ Until 2026-10-10 only the CROSS-DOOR half was gated and the twelve assertions that matter most ran off a committed extract on every machine; " +
      "that extract is a real drawing's data and left the repository for the open-source release, so BOTH halves now skip without the root, each with the reason as its test name. " +
      "What still runs everywhere is the BLOCK_HEADER witness the reference application wrote, over `fixtures/dwg/` in `io/realDrawingsOutCoverage.test.ts`",
  },
  {
    file: "./net/versionDrift.test.ts",
    why: "names three candidate directories of which only one need exist, so 'every name resolves' is the wrong assertion; it carries its own stale-list guard",
  },
  {
    file: "./engine/export/plotFontEmbed.test.ts",
    why: "skips on a missing FONT, not a missing sibling repository",
  },
  {
    file: "./engine/export/plotFontNoteUsed.test.ts",
    why: "skips on a missing FONT, not a missing sibling repository — `plotFontEmbed.test.ts`'s font search, for the same stub loader",
  },
  {
    file: "./ui/livePlotExact.test.ts",
    why:
      "skips on a missing POPPLER (`pdftoppm`) or Node canvas for pdf.js, not on a missing sibling repository — and its block NAME says which. " +
      "⚠ Only the comparison against poppler skips: the same-bytes test (the preview, PDF… and Print compose one file) is outside the gated block and always runs",
  },
  {
    file: "./engine/export/plotTextExtents.test.ts",
    why:
      "skips on a missing POPPLER (`pdftotext`, `pdftoppm`), not on a missing sibling repository — its two gated block names say \"measured in the PDF\". " +
      "⚠ Only the PDF half skips: the extents themselves (overflow, rotation, justification, style, blocks, dimensions, hatches, lineweight, picking) are asserted headlessly in the same file and always run",
  },
  {
    file: "./engine/scene/chamfer.test.ts",
    why: ROUND_EDGE_KERNEL,
  },
  {
    file: "./commands/draw3d/chamferCommand.test.ts",
    why: ROUND_EDGE_KERNEL,
  },
  {
    file: "./commands/draw3d/chamferFollowsSource.test.ts",
    why: ROUND_EDGE_KERNEL,
  },
  {
    file: "./commands/draw/tableRowFit.test.ts",
    why:
      "skips on a missing POPPLER (`pdftotext`), not on a missing sibling repository — its gated block's name says \"measured in the PDF\". " +
      "⚠ Only the PDF half skips: which tables measure their glyphs, the row heights themselves, the file round trip and every edit are asserted headlessly in the same file and always run",
  },
  {
    file: "./io/ifcCorpus.test.ts",
    why:
      "skips on a missing FLATPAK — FreeCAD's install tree, which holds the only 19 .ifc and 6 .igs/.iges files on this machine — not on a missing sibling repository. " +
      "⚠⚠ The IFC importer's own coverage does NOT skip with it: `ifcImport.test.ts` runs against generated fixtures and is where every geometry, placement, unit and loss assertion lives, because NOT ONE of the 19 real files contains any geometry at all. " +
      "⚠ What drops out of a run without the flatpak is evidence rather than coverage: that the kernel's part-21 reader reads IFC unmodified, that its refusals land on ifcopenshell's own malformed fixtures, and the pin on the one well-formed file it wrongly refuses. " +
      "⚠ It is also the only place the 'no real IFC file here has geometry' claim is RE-MEASURED rather than remembered — so on a machine without the flatpak that claim goes unchecked, which is stated rather than hidden",
  },
  {
    file: "./io/transparencyChain.test.ts",
    why:
      "skips on the same missing DRAWING CORPUS as `dxfXdataLosses.test.ts`, and carries the same seal — a corpus that EXISTS without `basement_v1.dxf` or `basement.dwg` fails rather than skips. " +
      "⚠ Unlike that file it DOES have a synthetic half, and that half is unskipped: the reader, the resolver, both writers and the native round trip all run on hand-built fixtures in every environment. " +
      "What needs the corpus is the three counts — 836 ByBlock objects, one transparent layer of 96, 332 DWG lines — and those are measurements of the real drawings that a fixture cannot supply",
  },
  {
    file: "./io/dxfXdataLosses.test.ts",
    why:
      "skips on the same missing DRAWING CORPUS as `dxfInsertScale.test.ts`, and carries the same seal — a corpus that EXISTS without `basement_v1.dxf` fails rather than skips. " +
      "⚠⚠ Unlike that file it has NO synthetic half, and that is stated rather than hidden: both counters are about xdata and object records that a hand-built fixture would have to invent, " +
      "and a fixture asserting 10 against a fixture that contains 10 tests nothing. The numbers are FROM the real drawing, and the corpus is the only place they can be checked",
  },
  {
    file: "./io/dxfInsertScale.test.ts",
    why:
      "skips on a missing DRAWING CORPUS — the real DXFs at ~/Dev/Test files/CAD, megabytes and not in the repo — not on a missing sibling repository. " +
      "⚠ The corpus block is evidence rather than coverage: the six synthetic cases in the same file exercise every branch of `unevenInsert` and do NOT skip, so nothing about the logic drops out of a run where the corpus is absent",
  },
    {
      file: "./io/amdrRoundTrip.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository. " +
        "⚠ The corpus block is evidence rather than coverage: the synthetic cases in the same file round-trip a drawing carrying `hidden` in model space, a sheet and a block, and they do NOT skip. " +
        "⚠⚠ And the skip is made to prove the absence — a test that NEVER skips fails if the corpus DIRECTORY is present while `basement_v1.dxf` is not, so a rename cannot retire the block silently",
    },
    {
      file: "./commands/file/packageCommand.test.ts",
      why:
        "ONE block skips on the missing DRAWING CORPUS; the rest of the file does not skip at all. " +
        "⚠⚠ Unlike its neighbours the corpus half here is not evidence about the real drawings — it is the only assertion that checks the resolver against a FILESYSTEM rather than against my own arithmetic. " +
        "The four synthetic cases above it agree with the arithmetic and a self-consistently wrong resolver passes every one of them; the corpus case resolves a real Windows-style reference and asserts the file is really there. " +
        "⚠ So on a machine without the corpus the resolver still has coverage and loses its only outside witness, which is stated rather than hidden",
    },
    {
      file: "./io/dwgMLeaderOracle.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, with the same seal as `dwgWipeoutOracle` — a corpus holding ONE of the pair fails rather than skips, because an oracle needs two witnesses. " +
        "⚠⚠ It has no synthetic half by definition: it asserts that the DWG importer and the DXF importer, sharing no code, produce the SAME 125 leaders at the SAME arrow points from one drawing. A fixture would have to be written by one of them, and then it is a copy rather than an oracle. " +
        "⚠ §20.4.48's layout was settled against this corpus too — two candidate readings fit the first record and one of them fails seven of the 116",
    },
    {
      file: "./io/dwgLayerInk.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, with the same pair seal: half of `basement` present is a rename rather than an absence. " +
        "⚠⚠ It has no synthetic half by DEFINITION — it asserts that the DWG importer and the DXF importer, which share no layer code, give the SAME COLOUR to the same named layer of one drawing. A fixture would have to be written by one of them and would then be a copy rather than an oracle. " +
        "⚠⚠ It also drives BOTH corpus DWGs on purpose: `basement.dwg` is AC1032 and `6200-004 GUEST ROOM.dwg` is AC1024, and each now gets its own file's colours. " +
        "⛔⛔ This entry read '…is AC1024, DOES NOT PARSE, and must fall back to the defaults rather than paint a misread record' until 2026-09-18 — a description of the AC1024 LAYER gap that CLOSED when `r2013Plus` was threaded into `readDwgLayer`, while the file it describes had already been rewritten to assert 553 colours against the twin under a heading saying the gap is closed. " +
        "⚠⚠ THIRD copy of that retracted claim found in one sweep, after `dwgImport.ts`'s guard comment and this list's own neighbours: a correction lands in the code and the prose that CITES it keeps asserting the defect, in as many places as happened to mention it. " +
        "⚠ Without the second half the first would read as 'DWG layers work' — which is what the version gap looked like from inside `dwgLayer.test.ts`, whose fixture is AC1032 alone",
    },
    {
      file: "./io/dwgCorpusGenerations.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, and it is the ONLY test that walks the corpus DIRECTORY rather than naming the files it expects — which is the whole reason it exists. " +
        "⚠⚠ It has no synthetic half by DEFINITION: its subject is which DWG GENERATIONS are in the corpus on disk, and a fixture answering that would be a list of the generations somebody already thought of. " +
        "⛔⛔ It carries the pre-R2010 TRIPWIRE, re-asked of the directory. `dwgVersions.test.ts` has one titled 'every corpus drawing is R2010+' that reads TWO extracted JSON fixtures — so an AC1018 drawing landing in the corpus fires nothing, which was demonstrated in a scratch directory rather than argued: the directory-walking form failed and the fixture-reading form passed. " +
        "⚠⚠ The absence it guards is therefore a REAL one on a machine without the corpus, and that is the honest cost: a gate against pre-R2010 files can only run where the files would land. Nothing else in the suite is lost — every generation case it drives is evidence, and the reader's own version PREDICATES are asserted unconditionally in `dwgVersions.test.ts`. " +
        "⚠ It is also the first and only test anywhere to pass a real AC1027 (R2013) file to `importDwg` — 18 of the 21 corpus drawings, and the generation `dwgIsR2013Plus` is named for, previously covered only as a signature STRING",
    },
    {
      file: "./engine/scene/linetypeCorpus.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, and it is the only place Draft's SHIPPED dash patterns are checked against anything outside Draft. " +
        "⚠⚠ It has no synthetic half by DEFINITION — the question is whether the numbers this project ships are the numbers the reference application wrote into an LTYPE table, and a fixture would be Draft checking its own arithmetic. " +
        "⚠⚠ It earned itself immediately: the obvious rule — a `2` variant is the base halved — holds for Hidden2 and Phantom2 and is WRONG for Center2, which both corpus files independently define as 0.75 where halving gives 0.625. Derived instead of measured, Center2 would have shipped wrong and looked right. " +
        "⚠ Its pure half — the xref-qualifier fallback, and that an exact name always wins — runs unconditionally and is not gated",
    },
    {
      file: "./io/dwgMLeaderText.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, and the oracle is the same cross-format one: the two importers reach a multileader's note by different routes entirely — this one through the object's STRING STREAM, the DXF path through a 340 reference to an MTEXT — so agreement is a result rather than Draft agreeing with itself. " +
        "⚠⚠ It has no synthetic half by DEFINITION: the question is which string in a real MULTILEADER's stream is the note, and a fixture would be written from the answer. " +
        "⚠⚠ Its most valuable case counts what is MISSING — 116 records make 127 leader lines and exactly 11 must stay empty, which is what caught a comment claiming every line carries the note. A test that only counted the notes PRESENT passed while one annotation's words were drawn twice",
    },
    {
      file: "./io/dwgSplineTwin.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, and its oracle is the same cross-format one: the two importers share no spline code, so agreement on the SAME drawing is a result rather than Draft agreeing with itself. " +
        "⚠⚠ It has no synthetic half by DEFINITION — the question is whether a DWG's control points and knots describe the curve its own DXF export describes, and a fixture would have to be written from one of the two. " +
        "⚠⚠ It asserts the CURVE and deliberately NOT the sampling: `points` is an adaptive polyline and the DXF's controls are a text round-trip differing at ~1e-16, so an equality test on samples would fail forever for no defect. That non-requirement is pinned as its own case, with a non-vacuity check, so nobody 'fixes' it into a requirement. " +
        "⚠ It also carries a NAMED residual — 12 of 1,753 splines disagree on lineweight — held to a floor rather than rounded to zero",
    },
    {
      file: "./io/dwgEntityInk.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, and its oracle is the same cross-format one `dwgLayerInk` uses: the DWG importer and the DXF importer share no entity-ink code, so agreement on the SAME drawing is a result rather than Draft agreeing with itself. " +
        "⚠⚠ It has no synthetic half by DEFINITION — the question it asks is whether §20.4.1's lineweight ENUM maps to the millimetres DXF group 370 states, and a fixture would have to be written from one of the two tables it is comparing. " +
        "⚠ Its pure half — the enum's sentinels and out-of-range bytes, and ByLayer/ByBlock returning null — runs unconditionally and is NOT gated; only the twin comparison is. " +
        "⚠⚠ The counting case and the line-for-line case are both needed: the count says a reader producing ZERO overrides is not reading them (it produced 0 of 3,016), and the pairing says the widths are the RIGHT ones, which a wrong enum table would fail while producing the right count",
    },
    {
      file: "./io/dwgWipeoutOracle.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries a seal of its own shape: a corpus holding ONE of the pair fails rather than skips, because an oracle needs two witnesses and half a pair present is a rename. " +
        "⚠⚠ It has no synthetic half by DEFINITION — it asserts that the DWG importer and the DXF importer, which share no code, produce the same two masks from the same drawing. A fixture would have to be written by one of them, and then it is not an oracle, it is a copy. " +
        "⚠ Its evidence is the corpus's `6200-004 GUEST ROOM` in both formats, which is also the file that made this reader possible without asking the owner for anything",
    },
    {
      file: "./io/dwgImageWitness.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal — a corpus DIRECTORY present with no DXF in it fails rather than skips. " +
        "⚠⚠ It has NO synthetic half AND THAT IS NOT AN OVERSIGHT: the file's whole subject is what the real corpus does NOT contain, and a synthetic drawing asserting that a fixture we wrote holds no image would be the emptiest test in the repository. " +
        "⚠ It is a TRIPWIRE rather than coverage — it pins the absence of any IMAGE, IMAGEDEF or ACAD_IMAGE_DICT and fails the day a specimen arrives, saying which four things have never been verified against a real file. " +
        "⚠⚠ So the skip is honest in the one direction that matters: where there is no corpus there is no arrival to detect, and the seal above still catches a corpus that was renamed out from under it",
    },
    {
      file: "./io/dwgEntityPlaneWitness.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal — each DWG is paired with its DXF twin and half a pair present fails rather than skips. " +
        "⚠⚠ It has NO synthetic half AND THAT IS NOT AN OVERSIGHT: its whole subject is what the corpus does NOT contain — a drawing on a rotated UCS — and a synthetic fixture asserting that a drawing we wrote is flat would be the emptiest test here. " +
        "⚠ It is a TRIPWIRE rather than coverage: `dwgImport` parses §16.1's `extrusion` and `elevation` on ten record types and carries neither, while `dxfImport` carries both, so a rotated drawing imports correctly from DXF and FLAT from its DWG twin. The fields are measured to parse — (0,0,1) on 13,279 entities, elevation 0 on 3,717 — and the gap is unwired only because nothing in the corpus can witness it. " +
        "⚠⚠ The load-bearing assertion is on the DXF side, because the DWG side cannot produce a plane at all and its zero is a fact about the code rather than about the files",
    },
    {
      file: "./io/viewportLockWitness.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal — each DWG is paired with its DXF twin and half a pair present fails rather than skips. " +
        "⚠⚠ The synthetic half does NOT skip and it is what makes the corpus half mean anything: it proves `dxfImport` CAN produce a locked viewport from group 90's 0x4000 bit, with a control proving it does not simply hardcode one. " +
        "⚠ The corpus half is a TRIPWIRE rather than coverage — §9's viewport lock is read by `dxfImport` and discarded by `dwgImport`, so a locked viewport imports locked from a DXF and unlocked from its DWG twin, and no drawing in the corpus locks one (measured: single-valued across 1,471 layers and 48,662 entities). " +
        "⛔ The load-bearing assertion is on the DXF side because that is the side that CAN produce one; the DWG side is asserted separately and labelled a fact about the code, since it cannot fail until somebody wires the field",
    },
    {
      file: "./io/viewportFrozenLayers.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal — each DWG is paired with its DXF twin and half a pair present fails rather than skips. " +
        "⚠⚠ The synthetic half does NOT skip and it is the LOAD-BEARING half: the corpus cannot tell DISTINCT LAYERS from (viewport, layer) PAIRS, because each of 8800's six frozen layers is frozen in exactly one viewport, so both rules give 6 there. " +
        "The hand-written two-viewport cases are the only place the two rules disagree — one layer frozen in two viewports must count ONE — and they run whether or not the real drawings are present. " +
        "⚠ The corpus half is evidence rather than coverage, and it exists to pin that the two formats report 6 and 1 for the same drawing: five of the DWG's six frozen layers carry '@' and are absent from the DXF twin's layer table, which is the third place these two files legitimately differ",
    },
    {
      file: "./io/linetypeRefused.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal — each DWG is paired with its DXF twin and half a pair present fails rather than skips. " +
        "⚠ The corpus block is evidence rather than coverage: the synthetic cases in the same file cover every branch of `undefinedLinetypesUsed` — inheritance, a known name, an xref-qualified name, an unknown one counted once — and render both catalogue sentences through `tPlural`, and they do NOT skip. " +
        "⚠⚠ Two of the three drawings report ZERO on both counters, which is why the corpus block carries an explicit case asserting that some drawing exercises each branch: a counter wired to a constant 0 would otherwise pass two thirds of this file",
    },
    {
      file: "./io/dwgMTextMarkup.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal — a corpus DIRECTORY present with a DWG whose DXF twin is gone fails rather than skips, for all three pairs. " +
        "⚠ The corpus block is the WIRING and it is evidence rather than coverage: the synthetic cases in the same file reduce the real `NOT FOR CONSTRUCTION` stamp, turn a font code into a §8.2 run, and leave plain text without runs, and they do NOT skip. " +
        "⚠⚠ The two halves are deliberately different questions — a test calling `dwgTextEntity` directly passes with the importer's call to it DELETED, which is why the corpus half goes through `importDwg` and counts texts in blocks and layouts rather than model space",
    },
    {
      file: "./io/dxfHatchPattern.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal. " +
        "⚠ The corpus block is the ORACLE and the rest is coverage: every branch of the conversion — world-axis offsets, the 90° family whose spacing lives in group 45, the baked-in pattern angle, the non-positive scale guard and the shared validator — is driven from LITERALS above it and does NOT skip. " +
        "⛔ What skips is the part that checks the mapping against Draft's shipped library using a real drawing, which is evidence this repository did not compute and cannot synthesise — `-48` shipped a detector whose positive control proved the matcher while the instrument read an empty file, so the real-input half is kept and marked rather than replaced by a fixture",
    },
    {
      file: "./io/dxfImportPatterns.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal. " +
        "⚠ TWO corpus blocks now — one reading the corpus's DXF and one running BOTH importers on basement.dwg against basement_v1.dxf, which is the only place that asks whether each importer POPULATES the field rather than whether the shared converter is right. ⚠ The synthetic block beside them is the coverage: a hand-built DXF drives the whole wiring — the reader reaching the collector, a hatch with no definition block carrying none, a SOLID fill carrying none, one pattern placed twice collapsing to one row and two different ones both arriving — and does NOT skip. " +
        "⛔ The split matters here more than usual because this file tests WIRING rather than conversion: `dxfHatchPattern.test.ts` proves the numbers, and what nothing proved is that `importDxf` CALLS it and puts the answer on its result. A converter with no caller passes every test it has, so the half that must never skip is the half that would go quiet if the call were deleted",
    },
    {
      file: "./io/hatchPatternLoss.test.ts",
      why:
        "skips on the same missing DRAWING CORPUS, not on a missing sibling repository, and carries the same never-skipping seal. " +
        "⚠ The corpus block is evidence rather than coverage: the synthetic cases in the same file cover every branch of the walk — unknown vs known, SOLID, block contents, sheets — and do NOT skip",
    },
    {
      file: "./commands/file/recentFiles.test.ts",
      why:
        "ONE block skips on a missing `~/.config/com.amalgative.draft/recent.json` — a file a real build wrote on this machine, not a sibling repository — and it is evidence rather than coverage: the pure `recentAfterOpening` cases beside it drive the symlink pair, the two-different-files direction, the null-resolution fallback and the case-folding property from literals, and NONE of them skip. " +
        "⛔ The real file is where the defect was found: `/home` is a symlink to `var/home` on Fedora atomic, so two of its ten entries were one inode, and the dedupe compared strings. " +
        "⚠⚠ It carries its own vacuity guard rather than a pair seal — most of that list is scratch paths from sessions long gone, so the case asserts more than one entry still RESOLVES before concluding anything from it",
    },
    {
      file: "./io/meshRealFiles.test.ts",
      why:
        "skips on a missing MESH CORPUS — ~/Dev/Test files/Mesh, copied off this machine 2026-09-19 from the FreeCAD, Inkscape and SteamVR installs — not on a missing sibling repository, and it carries the seal: a directory holding SOME of the eleven fails rather than skips. " +
        "⛔⛔ The brief for that reader stated there was NOT ONE `.stl` or `.obj` on this machine, and that a round trip through Draft's own writer was therefore the only oracle available. The check behind it was `find / -xdev`, and `/var` is a different device from `/` here — so the sweep stopped at the mount and never reached `/var/home`. There are eleven STL meshes and 336 Wavefront OBJ files. " +
        "⚠⚠ Unlike its neighbours this block is not purely evidence beside synthetic coverage. `meshImport.test.ts` drives every branch from hand-written bytes and does NOT skip — but THREE of the reader's decisions were settled by files here and by nothing else: that a binary STL's 80-byte header can hold a filename rather than the word `solid`, that the reference kernel writes `solid` with no name at all, and that a file claiming more triangles than it holds must be REFUSED rather than partly read — which a Microsoft Certificate Trust List named `.stl` settled by being read as 3,191 imaginary triangles. " +
        "⚠ And it is a FLOOR: four STL writers and three OBJ writers, none of them a mechanical CAD program (Fusion or the like), Blender, Meshlab, Cura or a scanner, and not one negative `f` index among them",
    },
    {
      file: "./io/svgRealFiles.test.ts",
      why:
        "skips on a missing SPECIMEN SET — the Inkscape 1.4.4 exports at ~/Dev/Test files/SVG, made 2026-09-10 on the owner's instruction — not on a missing sibling repository, and it carries the seal: a directory holding SOME of the four fails rather than skips. " +
        "⛔ SVG was the LAST reader in src/io that had never read a file this product did not author — `svgImport.test.ts` has zero readFileSync and every fixture is a hand-written string — and the first real file found a defect: an even-odd `<clipPath>` had its hole filled in silently. " +
        "⚠⚠ The FIX is covered without the specimens: `svgClip.test.ts` drives the same even-odd frame from a string and does NOT skip, so the guard survives on a machine with no corpus; this block is the evidence that a real exporter writes markup that reaches it. " +
        "⚠ And it is a FLOOR rather than a corpus — two files from one application, so it says nothing about the AI authoring application, Affinity or a plotter's SVG",
    },
    {
      file: "./io/pdfRealFiles.test.ts",
      why:
        "ONE block skips on a missing PDF CORPUS — ~/Dev/Test files/PDF, tens of megabytes and not in the repo — not on a missing sibling repository, and it carries the seal: a directory holding SOME of the four fails rather than skips. " +
        "⛔ The corpus block is evidence rather than coverage, and deliberately so: the `[null]` payload that lost three real documents from a PDF markup application is driven through an INJECTED `PdfjsLike` in the same file, which does NOT skip, so the guard survives on a machine with no PDFs. " +
        "⚠⚠ It sits beside `pdfImport.test.ts`, which is a genuine pdf-lib/pdf.js oracle and was the WRONG INSTRUMENT for this class: an oracle proves two implementations agree about documents it can construct, and pdf-lib never emits a null run because nothing writes one on purpose",
    },
    {
      file: "./io/dxfBinary.test.ts",
      why:
        "skips on a missing DXF CORPUS \u2014 the real ASCII drawings at ~/Dev/Test files/CAD \u2014 not " +
        "on a missing sibling repository. \u26a0\u26a0 What is lost when it skips is the half that can " +
        "catch a WRONG GROUP-CODE BOUNDARY. The round-trip tests re-encode Draft's own reading, so the " +
        "encoder asks `valueKind` the same question the reader does and a shared mistake round-trips " +
        "perfectly; only the ezdxf-written fixture and the real files can see it. " +
        "\u26a0 Two boundaries are the ones that bite: 280\u2013289 are TWO bytes despite holding " +
        "byte-sized values, and 1071 is 32 bits where its neighbours are 16 \u2014 a stored 70000 reads " +
        "back as 4464, plausible and wrong. On a machine without the corpus those are pinned by hand and " +
        "witnessed by nothing the reference application or ezdxf wrote.",
    },
    {
      file: "./io/aiImport.test.ts",
      why:
        "skips on a missing .ai CORPUS \u2014 the two AI files at " +
        "the private fixtures root's AI/ folder \u2014 not on a missing sibling " +
        "repository, and it carries the same seal as its neighbours: a directory holding ONE of the two " +
        "fails rather than skips, because a partial copy is a rename. " +
        "\u26a0\u26a0 What is lost when it skips is the only measurement anybody has made of what an " +
        "`.ai` actually IS: that both files are PDF under the extension, that poppler and Draft agree on " +
        "six body paths each, and that 86% of the file is the AI authoring application's private artwork Draft does not read. " +
        "\u26a0 Two files by one author in one project is a thin corpus and the suite says so; a machine " +
        "without them has no witness at all that the PDF route is the right one.",
    },
    {
      file: "./io/threeDmRoundTrip.test.ts",
      why:
        "skips on the same missing SAMPLE SET as `threeDmRealModels.test.ts` below \u2014 the six openNURBS models at ~/Dev/Test files/CAD/mcneel-samples. " +
        "\u26a0\u26a0 What is lost when it skips is NOT the same thing, and that is why it needs its own row: this file is the only place Draft's 3DM OUTPUT is read by an implementation other than Draft. " +
        "It writes an archive and hands it to the 3DM library, McNeel's own, which is the strongest check available on any format Draft writes. " +
        "\u26d4\u26d4 It is also the file that caught `PolyCurve.appendLine` being called with two point arrays and THROWING \u2014 the entire 3DM export died, writing nothing, for any drawing with a polyline mixing bulged and straight spans. " +
        "Draft's hand-written ambient declaration for the `rhino3dm` package named the wrong arity, so `tsc` defended a signature that was simply wrong and reported nothing. " +
        "\u26a0 On a machine without the sample set, no test anywhere asks whether Draft's 3DM files can be read by anything but Draft, and that is stated rather than hidden",
    },
    {
      file: "./io/threeDmRealModels.test.ts",
      why:
        "skips on a missing SAMPLE SET — the six openNURBS models at ~/Dev/Test files/CAD/mcneel-samples, downloaded 2026-09-06 with the owner's authorisation — not on a missing sibling repository, and it carries the same seal: a directory holding SOME of the six fails rather than skips, because a partial copy is a rename. " +
        "⛔⛔ Unlike its neighbours this block is NOT evidence beside synthetic coverage — it is the only place A2-A6 can be checked at all. `threeDmImport.test.ts`'s fixtures are written by the 3DM library from values the test chose, and every one chose w = 1, where A3's defect is arithmetically invisible; that is exactly how a wrong assumption survived to ship. " +
        "⚠⚠ So on a machine without the sample set, the weight division still has NO outside witness, and that is stated rather than hidden",
    },
    {
      file: "./io/threeDmMaterials.test.ts",
      why:
        "only its SECOND block skips, on `v6_rhino_logo.3dm` from the same McNeel sample set as `threeDmRealModels.test.ts` above; the material round-trip guard itself runs everywhere, on a synthetic archive built to make every field differ from its default. " +
        "⚠⚠ What is lost when it skips is the only material the 3DM authoring application wrote rather than a test: six materials, two distinct, each named by one of the model's six Breps, and the check that every one of those objects carries ITS OWN material through .amdr and back out to 3DM, matched by material id rather than by name (five share the name White). " +
        "⚠ Until 2026-09-23 the reader refused every Brep and no corpus object could carry a material at all; the synthetic half now carries one on a Brep too, so a machine without the sample set still has the object half — on a Brep the 3DM library built, not one the 3DM authoring application did",
    },
    {
      file: "./io/threeDmToDxfMaterials.test.ts",
      why:
        "only its LAST block skips, on `v6_rhino_logo.3dm` from the same McNeel sample set as `threeDmMaterials.test.ts` above; the 3DM → DXF material guard itself runs everywhere, on a synthetic archive whose material differs from every default, against the SOURCE read raw by the 3DM library (`docs/internal/MATERIALS_SCOPE.md` §8.5). " +
        "⚠⚠ What is lost when it skips is the one case a synthetic archive was not built to hold: five materials the 3DM authoring application itself named `White`, leaving through a format that tells materials apart by NAME — the check that each gets a distinct name, that the renaming is REPORTED, and that each of the six solids still names its own material on the far side. " +
        "⚠ Found unlisted at the 0.6.6 merge of the materials branches (2026-10-02): the file was written on a WIP branch this control never ran on",
    },
    {
      file: "./io/threeDmBrepCorpus.test.ts",
      why:
        "skips on the same missing SAMPLE SET as `threeDmRealModels.test.ts` above — the six openNURBS models at ~/Dev/Test files/CAD/mcneel-samples. " +
        "⚠⚠ What is lost when it skips is every Brep the 3DM authoring application ITSELF wrote: the logo's periodic, pole-bearing, trimmed faces that only the file's stored meshes can draw, the twisted box whose faces the file points INWARD (the only witness that the reader turns a closed body outward), and the trimmed plane whose face is the triangle and not the surface under it. " +
        "⚠ `threeDmBrep.test.ts` beside it runs everywhere, on Breps the 3DM library builds in memory — a box, a capped cylinder, an extrusion with a bore, a sphere refused at its poles, a cube with a stored mesh a known distance off its faces — so the routes are covered on any machine; what is not covered without the corpus is whether the 3DM authoring application's own files take them",
    },
    {
      file: "./io/threeDmUnits.test.ts",
      why:
        "only its LAST block skips, on the same McNeel sample set as `threeDmRealModels.test.ts` above; the unit conversion itself (A7) runs everywhere, on archives the 3DM library writes in millimetres, inches, yards, no unit and custom units, into drawings of every kind, with the export's declared unit and a millimetre model's round trip through an inch drawing. " +
        "⚠⚠ What is lost when it skips is the only evidence that the 3DM authoring application ITSELF writes the unit where the binding reads it: `v7_my_curves.3dm` is the one model in inches, and without it every inch file this suite sees was written by the same library that reads it. " +
        "⚠ And the STORED-mesh deviation (`fileMeshDeviation`) is checked to convert only there, on the logo; the synthetic half holds the kernel-meshed deviation and the surface tolerance, through `scaleBrepRead`",
    },
];

describe("⚠⚠ SIBLINGS_EXPECTED — a skip is only honest when nobody promised otherwise", () => {
  const expected = process.env.SIBLINGS_EXPECTED === "1";

  /**
   * ⚠⚠ **The control that would have caught the 21.** Every file on disk with
   * the skip-on-absent shape must be either scanned, computed, or explicitly
   * excluded with a reason. A new drift gate cannot be added without this
   * failing, which is the only thing that stops the covered list going quietly
   * stale the way the last one did.
   */
  test("every skip-shaped gate is covered, computed, or excluded WITH A REASON", () => {
    const onDisk = skipShapedFiles();
    const known = new Set<string>([
      ...GATES.map((g) => `./${g}`),
      ...COMPUTED_GATES.map((g) => g.file),
      ...UNCOVERED.map((u) => u.file),
    ]);
    const unaccounted = onDisk.filter((f) => !known.has(f));
    expect(
      unaccounted,
      "these test files skip when something is absent and no part of this lever " +
        "knows about them, so they can drop out of a run that reports green. Add " +
        "each to GATES, to COMPUTED_GATES, or to UNCOVERED with the reason.",
    ).toEqual([]);
    // ⚠ And the scan must actually find things — an empty sweep would pass the
    // assertion above while checking nothing, which is this file's own subject.
    expect(onDisk.length).toBeGreaterThanOrEqual(6);
  });

  runUnless(!expected && "SIBLINGS_EXPECTED is not 1, so no caller promised the sibling layout").it("every sibling every gate names is actually present", () => {
    const present = dirsInWorkspace();
    const missing: string[] = [];
    for (const g of GATES) {
      const src = read(g);
      if (src === null) continue;
      for (const name of siblingsNamedIn(src)) {
        if (name === repoDir) continue;
        if (!present.includes(name) || !hasContent(name)) missing.push(`${g} → "${name}"`);
      }
    }
    // ⚠ The computed ones, which the text scan above structurally cannot see.
    for (const g of COMPUTED_GATES) {
      const name = g.needs();
      // ⚠⚠ **A resolver that returns nothing is a FAILURE, not a skip.** The
      // first version of this wrote `if (name === null) continue`, and the
      // licensing entry pointed at a path that does not exist — so it resolved
      // to null and slid past, inert, inside the very fix built to stop gates
      // sliding past inert. The abstention trap reproduced in its own remedy,
      // within the hour.
      if (name === null) {
        missing.push(`${g.file} → its vendor banner could not be read; the resolver is broken`);
        continue;
      }
      if (!present.includes(name) || !hasContent(name)) missing.push(`${g.file} → "${name}"`);
    }
    expect(
      missing,
      "SIBLINGS_EXPECTED=1 says a caller BUILT the sibling layout, so these gates " +
        "skipping is a failure of that setup rather than an honest bare clone. " +
        `The workspace holds: ${present.join(", ") || "(nothing)"}.`,
    ).toEqual([]);
  });

  /**
   * ⚠ The control. Without this, the block above is a test that does not run,
   * and a lever nobody has ever pulled is indistinguishable from a broken one —
   * which is the whole failure this file exists to catch, reappearing inside the
   * fix for it.
   */
  test("the lever is wired: unset means inert, and the check itself is reachable", () => {
    expect(typeof expected).toBe("boolean");
    // Reading it the same way the block above does, so a rename of the variable
    // cannot leave that `runIf` permanently false while this still passes.
    const asSeen = process.env.SIBLINGS_EXPECTED === "1";
    expect(asSeen).toBe(expected);
  });
});
