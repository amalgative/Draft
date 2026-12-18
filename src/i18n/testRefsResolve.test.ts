import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error a tools/ script, not app source; see updateProof.test.ts
import { patternMatches } from "../../tools/publicSnapshot.mjs";

/**
 * ⚠⚠⚠ **A COMMENT THAT NAMES A TEST IS MAKING A CLAIM ABOUT COVERAGE.**
 *
 * *"`plotStamp.test.ts` holds that as its own assertion rather than as a hope"*
 * is the shape. It tells a reader the rule is enforced and where to look, and it
 * is the kind of sentence that stops the next person writing the test — so when
 * the named file does not exist, the prose has actively removed coverage.
 *
 * ⚠ This is **Redline's `TEST_REF` sweep, adopted**; the idea is theirs. Draft
 * had no instrument for this class at all, which is exactly why `plotHost.ts`'s
 * bad PATH was caught on 2026-08-28 and `plotStamp.ts`'s bad TEST NAME was not —
 * the second was found by a person reading, in another repository.
 *
 * ## ⚠⚠ What its first run against the real tree found — TWELVE, and none was a typo
 *
 * | reference | reality |
 * |---|---|
 * | *commandTitles.test.ts* | the file is `commandTitle.test.ts`, singular |
 * | *presetLabel.test.ts* | never existed; the property is in `labelTables.test.ts` |
 * | *dxfWipeout.test.ts* ×2 | renamed `dxfWipeoutOracle.test.ts`, including in its OWN header |
 * | *chooserAcceptDrift.test.ts* | the gate is `chooserDrift.test.ts` |
 * | *documentTabMenu.test.ts*, *panelLevelMenu.test.ts*, *statusWidgetMenu.test.ts* | all three CONSOLIDATED into `menuTables.test.ts`, which imports all three tables |
 * | *i18nRatchet.test.ts* | **never existed at all** — the ratchet landed as the census plus `settingsKeyRatchet.test.ts` |
 * | *licenseTextIsComplete.test.ts* | mine, from the same day, in the VENDORED module — propagated to three applications before this guard existed |
 *
 * ⚠⚠ **The dead names above are in ITALICS, not backticks — and this guard
 * taught me that on its own first run, by failing on its own docblock.** A name
 * mentioned as HISTORY is not a reference to resolve; backticking it makes a
 * claim that the file exists. The distinction is the guard's whole subject and
 * it caught the file explaining it.
 *
 * **Every one was a real file under another name, or a claim about a test nobody
 * wrote.** Not one was a spelling mistake, which is what makes the class worth a
 * guard: a wrong name reads exactly like a right one.
 *
 * ## ⚠ What it deliberately does NOT check
 *
 * **Backticked PATHS.** Measured on the same day: 411 distinct, 86 unresolved —
 * and the bulk are `spec.md`, `plan.md`, `updates.md`, `settings.json`,
 * `tsconfig.json`, which live outside `src/` or in another repository. At that
 * ratio the exemption list would BE the guard, which is this repository's own
 * standing reason not to write one. Test names are 138 distinct with 4
 * unresolved, all four accounted for below.
 */

const ROOT = new URL("../../", import.meta.url);

/**
 * ⚠ `src/` AND `tools/`. The first version walked only `src/` and reported
 * `tools/surface.census.test.ts` as missing — a real file, in the other place
 * this repository keeps tests.
 */
const ROOTS = ["src", "tools"] as const;

/**
 * ⛔ References that name ANOTHER REPOSITORY, and must not be resolved here.
 *
 * ⚠ Each names its repo in the path, which is what makes it legible as a
 * cross-repo reference rather than a broken local one — the same distinction
 * Redline drew: *a guard named in the PRESENT TENSE as a live constraint on
 * this tree is the false shape; naming the repo and the absence together is the
 * right one.*
 */
const ELSEWHERE = new Set([
  // The vendored licence module (DO NOT EDIT HERE) cites the hub's own tests by
  // their amalgative-support paths since the 2026-10-18 sync to c1980ed. The
  // bare gate test name it cited at b119fda is gone.
  "licence/src/core/gate.test.ts",
  "licence/src/core/open.test.ts",
  "licence/src/ui/hostActions.test.ts",
  // `ipc/ipcSeam.test.ts` pins Draft's IPC seam against Manage's copy.
  "amalgative_manage/src/ipc/ipcSeam.test.ts",
  // `net/versionDrift.test.ts` compares the protocol against the servers repo.
  "amalgative_servers/packages/protocol/test/vendorDrift.test.ts",
  // The VENDORED `licensing/ui/focusTrap.ts` cites its hub test, amalgative-support's licence/
  // subtree, by path since 20b5e5f (it was a bare leaf name in 4ed65af, reported upstream 2026-10-07).
  "licence/src/ui/focusTrap.test.ts",
  // ⚠ The ONE bare name here, and not by choice: the same vendored comment now goes on to say that "a
  // bare" leaf name "names nothing" in an application's copy — and in saying so, names it. A vendored
  // file cannot be edited here; delete this if upstream rewords that sentence.
  "focusTrap.test.ts",
  /* ⚠ A kernel test file was exempted here for io/stepSphereCap.test.ts's
     citation of it. Removed 2026-09-16 when the kernel pin moved: that file was
     a PIN on the cap defect, it went red on the bump as designed, and its
     replacement asserts the corrected geometry without naming another
     repository's tests. ⚠⚠ The exemption outliving the citation is the same
     dangling-reference shape it existed to make legible — which is why this list
     is gated on being no larger than the problem.
     ⚠⚠⚠ Deliberately NOT written with the path in backticks, and not naming the
     file at all: the first version of this note DID, and the scanner below
     resolved it as a live reference and failed. **A comment explaining that a
     reference was removed can BE that reference.** */
  // Historical Build cross-repo doc comment inside ported src/bim/io/scheduleStatus.ts
  // referencing Manage (now renamed Sequence).
  "amalgative_manage/src/model/scheduleStatus.drift.test.ts",
]);

const walk = (dir: URL, base: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir, { withFileTypes: true }) as {
    name: string;
    isDirectory(): boolean;
  }[]) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "dist") continue;
    const rel = `${base}/${e.name}`;
    if (e.isDirectory()) walk(new URL(`${e.name}/`, dir), rel, out);
    else out.push(rel);
  }
  return out;
};

/**
 * ⚠ **The public snapshot leaves some tests out WITH the internal documents they guard**
 * (`tools/publicSnapshot.json`, decided 2026-10-18) — the command register's test goes
 * with the register. A comment here that names such a test is a true claim about THIS
 * repository and names nothing in the snapshot, so a reference resolves there if the
 * manifest drops that exact file **and the file is absent**. Where the file exists — in
 * this repository — it must resolve the ordinary way, so nothing is excused here.
 */
const SNAPSHOT_MANIFEST = new URL("tools/publicSnapshot.json", ROOT);
const snapshotDrops = (): string[] =>
  existsSync(SNAPSHOT_MANIFEST)
    ? (JSON.parse(readFileSync(SNAPSHOT_MANIFEST, "utf8") as string) as { excluded: { path: string }[] }).excluded.map((e) => e.path)
    : [];
const droppedBySnapshot = (ref: string, drops: readonly string[]): boolean =>
  /\.test\.tsx?$/.test(ref) && !existsSync(new URL(ref, ROOT)) && drops.some((d) => patternMatches(d, ref) as boolean);

const allFiles = (): string[] => ROOTS.flatMap((r) => walk(new URL(`${r}/`, ROOT), r));

/** ⚠ Only `.ts`/`.tsx` carry the comments; the walk above lists everything. */
const sources = (): string[] => allFiles().filter((f) => /\.tsx?$/.test(f));

const REF = /`([A-Za-z0-9_./-]+\.test\.tsx?)`/g;

interface Ref {
  readonly file: string;
  readonly line: number;
  readonly ref: string;
}

const references = (): Ref[] => {
  const out: Ref[] = [];
  for (const f of sources()) {
    (readFileSync(new URL(f, ROOT), "utf8") as string).split("\n").forEach((line, i) => {
      for (const m of line.matchAll(REF)) out.push({ file: f, line: i + 1, ref: m[1]! });
    });
  }
  return out;
};

/**
 * ⚠⚠ **A SUFFIX match, because a reference is relative to where the reader is
 * standing.** `geometry/along.test.ts` written inside `engine/` means
 * `src/engine/geometry/along.test.ts`. Resolving from the repo root instead
 * reported SEVEN files as missing that were all present — a false-positive rate
 * that would have got this guard deleted rather than believed.
 */
const resolves = (ref: string, files: readonly string[]): boolean =>
  files.some((f) => f === ref || f.endsWith(`/${ref}`));

describe("⚠⚠ a comment that names a test names one that exists", () => {
  it("⚠ the sweep really finds references — not a vacuous pass", () => {
    const refs = references();
    expect(refs.length, "found no backticked test names at all — the pattern has gone blind")
      .toBeGreaterThan(100);
    expect(
      new Set(refs.map((r) => r.file)).size,
      "every reference came from one file — the walk is wrong",
    ).toBeGreaterThan(20);
  });

  it("⚠ and the resolver really resolves — a suffix, not a root-relative path", () => {
    const files = allFiles();
    // ⚠ A file that certainly exists, named the way a comment would name it.
    expect(resolves("i18n/i18n.test.ts", files), "a real path must resolve").toBe(true);
    expect(resolves("i18n.test.ts", files), "a bare filename must resolve").toBe(true);
    expect(resolves("noSuchThing.test.ts", files), "an invented name must NOT").toBe(false);
  });

  it("⚠ a reference is excused only for a file the snapshot drops AND that is absent", () => {
    expect(droppedBySnapshot("tools/noSuchGuard.test.ts", ["tools/noSuchGuard.test.ts"]), "dropped and absent").toBe(true);
    expect(droppedBySnapshot("tools/noSuchGuard.test.ts", ["STATUS.md"]), "absent but not dropped").toBe(false);
    expect(droppedBySnapshot("src/i18n/testRefsResolve.test.ts", ["src/i18n/testRefsResolve.test.ts"]), "dropped but PRESENT").toBe(false);
  });

  it("⚠⚠ every backticked test name resolves — a NEW one fails here", () => {
    const files = allFiles();
    const drops = snapshotDrops();
    const bad = references()
      .filter((r) => !ELSEWHERE.has(r.ref))
      .filter((r) => !droppedBySnapshot(r.ref, drops))
      .filter((r) => !resolves(r.ref, files))
      .map((r) => `${r.file}:${r.line} names \`${r.ref}\``);
    expect(
      [...new Set(bad)],
      "these comments claim a test holds something, and the file is not there. ⚠ A wrong name " +
        "reads exactly like a right one, and the sentence stops the next person writing the " +
        "test — so the prose has removed coverage. Fix the name, or if it names ANOTHER REPO " +
        "add it to ELSEWHERE with the repo in its path",
    ).toEqual([]);
  });

  it("⛔ and every ELSEWHERE entry is still referenced — a stale exemption is a hole", () => {
    const cited = new Set(references().map((r) => r.ref));
    expect(
      [...ELSEWHERE].filter((e) => !cited.has(e)),
      "nothing names these any more — delete them, so the list stays the size of the problem",
    ).toEqual([]);
  });
});
