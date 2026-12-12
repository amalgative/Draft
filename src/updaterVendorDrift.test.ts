import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see licensingVendorDrift.test.ts
import { readFileSync, existsSync } from "node:fs";
import {
  HUB_REF,
  findCheckout,
  listAtRef,
  lookalikesNear,
  mainCheckoutParent,
  refResolves,
  showAtRef,
} from "./testing/hubAtRef";

/**
 * ⚠⚠ **`src/updater/core/` is VENDORED as of 2026-08-29, and this is its gate.**
 *
 * The module moved to `amalgative-support/updater/` so that Redline and Sequence
 * can take it (C7). Draft is now a CONSUMER of code it used to own, which means
 * it acquires the hazard `licensingVendorDrift.test.ts` was built for: a sweep
 * over this repository that touches `src/updater/` rewrites a vendored library,
 * **nothing local can see it**, and the only detector is a tool in another repo.
 * The Sequence session paid for that exact lesson — two green gate runs carried
 * a drifted vendored library.
 *
 * ⚠⚠⚠ **THIS FILE IS `licensingVendorDrift.test.ts`'S DESIGN, ADOPTED — the
 * credit is there and so is the reasoning.** Every non-obvious decision below
 * was learned the expensive way in that file: derive the hub from our own
 * banner rather than naming it; make a failed read FAIL rather than skip; guard
 * against vacuity; check that the hub we compare against is the one that wrote
 * our banners, because acting on a false "drifted" runs a tool that WRITES.
 * Re-read that file before changing this one.
 *
 * ⚠ **What this module vendors**: `core/` — three files importing nothing
 * outside themselves — and, since C7 step 3, `ui/UpdateStatusView.tsx`, the
 * half of the update panel that is not about DOCUMENTS.
 *
 * ⚠⚠ **`UpdatePanel.tsx` itself stays Draft's**, and that is the seam rather
 * than a shortfall: it owns the modal shell and the unsaved-DRAWINGS prompt,
 * which is Draft's noun. So do `updaterText.ts`, `draftUpdaterHost.ts` and
 * `reopenOnLaunch.ts`. `updater/tools/sync.mjs` records why. A gate over files
 * the tool does not copy would fail for ever.
 *
 * ## ⛔⛔ 2026-10-18: this read the hub's WORKING TREE, and said "in sync" while four files were behind
 *
 * It read `${workspace}${HUB}/src/…` with `readFileSync` and listed the module with
 * `readdirSync`. The hub's checkout is shared, and its working tree was another session's
 * branch. Draft's updater sat FOUR files behind hub `main` c1980ed — `core/host.ts`,
 * `core/reopen.ts`, `ui/facts.ts` and the Rust half — while this gate and `updater/tools/
 * sync.mjs --check` (which reads its own working tree too) both reported it in sync. Once
 * Draft was synced from c1980ed, this gate FAILED, comparing a correct copy with the stale
 * branch. `licensingVendorDrift.test.ts` had met and fixed the same defect on 2026-09-14.
 *
 * So the hub is read at a COMMITTED REF, `origin/main`, through `testing/hubAtRef.ts`, which
 * that gate now shares: file contents with `git show`, the file LIST with `git ls-tree`, the
 * Rust half and the hub's own `tools/sync.mjs` the same way. A checkout that exists but whose
 * ref cannot be read FAILS rather than skipping.
 *
 * ⚠⚠ And from a git WORKTREE this gate skipped ALL TEN tests, green: `${workspace}` is
 * `.claude/worktrees/` there and the hub is not beside it. The hub is now found by walking up.
 *
 * ## ⚠⚠ Syncing the updater: `sync.mjs` has NO `--ref`
 *
 * It copies from the checkout it sits in, so run from the shared checkout it copies whatever
 * branch a peer has out. Sync from a clean worktree of the hub's `main` instead (this is how
 * 70d790f7 was done):
 *
 *     git -C <hub> fetch origin main
 *     git -C <hub> worktree add --detach <tmp> origin/main
 *     node <tmp>/updater/tools/sync.mjs <draft>
 *     git -C <hub> worktree remove <tmp>
 */

const workspace = decodeURIComponent(new URL("../../", import.meta.url).pathname);
/** ⚠ Read from `import.meta.url`, never written down — this checkout may be renamed. */
const repoDir = decodeURIComponent(
  new URL("../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
);

/**
 * ⚠⚠⚠ **THE HUB IS READ OUT OF OUR OWN BANNER, NEVER WRITTEN DOWN HERE.**
 *
 * `licensingVendorDrift.test.ts`'s argument, and it has already been paid for
 * twice: a hardcoded hub name was pointed at a DEAD repository within hours when
 * the licence module became a subtree of `amalgative-support`. A constant is a
 * CLAIM about where the source lives; the files themselves already say.
 */
const bannerSource = (): string => {
  let first = "";
  try {
    first = (
      readFileSync(new URL("./updater/core/host.ts", new URL("./", import.meta.url)), "utf8") as string
    ).split("\n")[0]!;
  } catch {
    return "";
  }
  return /VENDORED from (.+?)\/src\/core\/host\.ts/.exec(first)?.[1] ?? "";
};

const HUB = bannerSource();
const HUB_REPO = HUB.split("/")[0] ?? "";
const HUB_PATH = HUB.split("/").slice(1).join("/");
const SRC = new URL("./", import.meta.url);
/** ⚠ Found by walking up (see `testing/hubAtRef.ts`); `null` when no ancestor holds the checkout. */
const HUB_ROOT = findCheckout(SRC, HUB_REPO);
/** ⛔ The comparison is against this committed ref, never the hub's working tree. */
const REF = HUB_REF;
/** Where the module is read from — for messages only. */
const MODULE = `${HUB_ROOT ?? `${workspace}${HUB_REPO}`} @ ${REF}:${HUB_PATH}/src/`;

/** ⚠ Held EXACTLY equal to what really differs — the inverted-inventory contract. */
const KNOWINGLY_BEHIND: readonly string[] = [];

/**
 * ⚠ Exactly what `sync.mjs` copies into an app WITH i18n. `defaultText.ts` is
 * deliberately absent — see the test at the bottom, which is the one check in
 * this file that is not adopted from the licensing gate.
 */
const VENDORED = [
  "core/host.ts",
  "core/policy.ts",
  "core/reopen.ts",
  "ui/UpdateStatusView.tsx",
  "ui/UpdatesSettingsView.tsx",
  "ui/facts.ts",
] as const;

/**
 * ⚠⚠⚠ **THE RUST HALF, WHICH SITS OUTSIDE `src/updater/` ON BOTH SIDES.**
 *
 * `licensingVendorDrift.test.ts` records exactly what forgetting this costs:
 * that gate shipped covering 12 of the 14 files its tool copies and **called
 * the module gated**, with `src-tauri/src/licensing.rs` — the Rust half of
 * consent storage — covered by NOTHING. *"A gate's file list is a CLAIM; the
 * tool it mirrors is what checks it."* So this is here on the day the Rust half
 * arrived, not after somebody notices.
 */
const RUST = "src-tauri/src/updater.rs";

const read = (url: URL | string): string | null => {
  try {
    return readFileSync(url as never, "utf8") as string;
  } catch {
    return null;
  }
};

const BANNER_TAIL =
  '// Fix it there and re-run: node updater/tools/sync.mjs "<this app>"\n' +
  '// Drift is caught by: node updater/tools/sync.mjs "<this app>" --check\n';

/**
 * ⚠⚠ Matched EXACTLY as `sync.mjs` writes it, never "consume a few more `//`
 * lines". The licensing gate records what the guessing version cost: it ate a
 * Rust `//!` doc comment and reported genuine-looking drift on a correct file.
 */
const stripBanner = (src: string): string => {
  let out = src
    .replace(/^\/\/ ⚠ VENDORED from [^\n]*\n/, "")
    .replace(/^\/\* ⚠ VENDORED from [^\n]*\*\/\n/, "");
  if (out.startsWith(BANNER_TAIL)) out = out.slice(BANNER_TAIL.length);
  return out;
};

const ours = (rel: string) => read(new URL(`./updater/${rel}`, new URL("./", import.meta.url)));
/** ⚠ Different roots on each side — neither is under `src/updater/`. */
const oursRust = () => read(`${workspace}${repoDir}/${RUST}`);
/** The hub at `REF`: never its working tree, which is a peer's branch. */
const atRef = (repoRelative: string): string | null =>
  HUB_ROOT === null ? null : showAtRef(HUB_ROOT, REF, repoRelative);
const theirsRust = () => atRef(`${HUB_PATH}/rust/updater.rs`);
const theirs = (rel: string) => atRef(`${HUB_PATH}/src/${rel}`);

const modulePresent = theirs("core/host.ts") !== null;
const describeIf = modulePresent ? describe : describe.skip;
const BLOCK = modulePresent
  ? `the vendored updater module against ${HUB}`
  : `the vendored updater module — NOT COMPARED, no checkout at ${MODULE}`;

/**
 * ⛔ **A checkout that EXISTS but whose ref cannot be read must FAIL, not skip.**
 * Reading `origin/main` created a second way to read nothing — the repo is right
 * there and the ref (or the module at it) is missing — and from outside that is
 * indistinguishable from absence unless something asks.
 */
test("⚠⚠ a present checkout whose ref cannot be read fails rather than skipping", () => {
  if (modulePresent) return;
  const why =
    HUB_ROOT !== null && refResolves(HUB_ROOT, REF)
      ? "the ref resolves; the module is not at it"
      : "the ref does not resolve";
  expect(
    HUB_ROOT,
    `${HUB_ROOT} is a git checkout, but \`git show ${REF}:${HUB_PATH}/src/core/host.ts\` read ` +
      `nothing (${why}). The updater module is NOT being compared and this file is skipping ` +
      "while reporting green. Fetch the hub, or fix REF.",
  ).toBeNull();
});

/**
 * ⚠⚠ **A skip must mean the hub is ABSENT — never that it was mis-resolved.**
 * Those look identical from outside: a failed read, then a green skip. The
 * licensing gate records the same off-by-one being made twice in one session,
 * both times reported as a skip rather than a failure. So the absence is
 * proved against EVERY ancestor the walk tried, not against one guess.
 * ⚠ Only when no checkout was found: a found checkout with an unreadable ref is
 * the test above's failure, and this one's message would misname it.
 */
test("⚠⚠ a skip means the updater module is absent, not that the path is wrong", () => {
  if (modulePresent || HUB_ROOT !== null) return;
  expect(
    lookalikesNear(SRC, /amalgative-support/i),
    `no git checkout named "${HUB_REPO}" was found above this repo, yet these hub-looking ` +
      "directories sit beside its ancestors. The hub is mis-resolved (renamed, or not a " +
      "checkout), and the whole block below is skipping while reporting green.",
  ).toEqual([]);
});

/**
 * ⚠⚠ **And a skip from a git WORKTREE means the same.** Asked of git itself
 * (`--git-common-dir`), independently of the ancestor walk: a second instrument,
 * so the walk is not asked to confirm its own answer.
 */
test("⚠⚠ a skip in a git worktree means the hub is absent beside the main checkout too", () => {
  if (modulePresent) return;
  const parent = mainCheckoutParent(SRC);
  if (parent === null) return; // not a git checkout at all (an unpacked tarball): nothing to ask
  expect(
    existsSync(`${parent}${HUB_REPO}`),
    `${parent}${HUB_REPO} exists beside this repository's main checkout, but the hub was not ` +
      "read — every comparison below is SKIPPING while reporting green.",
  ).toBe(false);
});

describeIf(BLOCK, () => {
  /**
   * ⚠ The vacuity guard. Every assertion below is "these match", which two nulls
   * or two empty strings satisfy perfectly.
   */
  test("⚠ both copies are really being read", () => {
    for (const rel of VENDORED) {
      expect(ours(rel), `our vendored ${rel} is missing`).not.toBeNull();
      expect(theirs(rel), `the hub has no ${rel}`).not.toBeNull();
      expect(stripBanner(ours(rel)!).length, `${rel} stripped to nothing`).toBeGreaterThan(200);
    }
  });

  test("⚠⚠ the banner strip works — otherwise everything differs and nothing means anything", () => {
    const withBanner = ours("core/host.ts")!;
    expect(withBanner, "the banner is not where this file thinks it is").toContain("VENDORED from");
    expect(stripBanner(withBanner), "the banner survived the strip").not.toContain("VENDORED from");
  });

  /**
   * ⚠⚠⚠ **THE HUB WE ASK MUST BE THE ONE THAT WROTE OUR BANNERS.**
   *
   * ⛔ A false "drifted" is an instruction to run `sync.mjs` — which **WRITES**
   * without `--check`. Acting on a wrong one would overwrite this repo from the
   * wrong source while every content comparison kept passing. The licensing gate
   * met exactly this when two hubs briefly existed.
   */
  test("⚠⚠ the hub we compare against is the one that wrote our banners", () => {
    // ⚠ At REF like everything else: the working tree's tool is a peer's branch's tool.
    const tool = atRef(`${HUB_PATH}/tools/sync.mjs`);
    expect(
      tool,
      `${HUB}/tools/sync.mjs is not at ${REF} — the hub named by our own banners is gone`,
    ).not.toBeNull();
    const writes = /VENDORED from ([^$`]+)\$\{/.exec(tool ?? "")?.[1]?.replace(/\/$/, "") ?? "";
    expect(
      writes,
      `our files say they came from "${HUB}", but that hub's sync.mjs writes "${writes}". ` +
        "⛔ DO NOT RE-SYNC to reconcile them — sync.mjs WRITES without --check, and the copy " +
        "whose banner disagrees is the one that is not the source.",
    ).toBe(HUB);
  });

  test("⚠ the banner text is still what sync.mjs writes", () => {
    expect(
      ours("core/host.ts")!,
      "the vendor banner has been reworded upstream. Update BANNER_TAIL — without it every " +
        "file below reports as drifted and none of them are.",
    ).toContain(BANNER_TAIL);
  });

  /**
   * ⚠⚠ **The gate's file list is a CLAIM; the tool it mirrors is what checks
   * it.** The licensing gate shipped covering 12 of the 14 files `sync.mjs`
   * copies and called the module gated. This asks the tool instead of trusting
   * the list — every module source file that is not a test must be accounted
   * for here or knowingly excluded.
   */
  test("⚠⚠ VENDORED accounts for every file the tool actually copies", () => {
    // ⛔ Listed at REF with `git ls-tree`, not `readdirSync`: the directory on disk is a
    // peer's branch, and a file added or removed on `main` must show up here.
    const listed = listAtRef(HUB_ROOT!, REF, `${HUB_PATH}/src/`);
    expect(listed, `\`git ls-tree ${REF} -- ${HUB_PATH}/src/\` listed nothing`).not.toBeNull();
    const moduleFiles = listed!.filter(
      (f) => /\.(ts|tsx|css)$/.test(f) && !/\.test\.[a-z]+$/.test(f),
    );
    // ⚠ `defaultText.ts` is copied only into apps WITHOUT i18n, so it is the one
    // module file legitimately absent from Draft. Named, not silently tolerated.
    const expected = [...VENDORED, "defaultText.ts"].sort();
    expect(
      moduleFiles,
      "the hub carries module files this gate does not name. Either add them to VENDORED, or — " +
        "if sync.mjs withholds them from apps with i18n, as it does defaultText.ts — say so here.",
    ).toEqual(expected);
  });

  test("⚠⚠ every vendored file matches upstream, except the ones knowingly behind", () => {
    const drifted = VENDORED.filter((rel) => stripBanner(ours(rel)!) !== theirs(rel));
    const unexpected = drifted.filter((rel) => !KNOWINGLY_BEHIND.includes(rel as never));
    expect(
      unexpected,
      "these vendored files differ from amalgative-support/updater and are NOT on the " +
        "knowingly-behind list. Either somebody edited them HERE — which the DO NOT EDIT HERE " +
        "banner forbids and which no other gate can see — or upstream moved and Draft needs a " +
        "sync. A sweep over this repo that touches src/updater/ is the known way to cause this.",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **A ONE-line banner here, not the three-line one.** The file's own first
   * line is a `//!` module doc, which Rust requires at the top of the item, and
   * `licence`'s tool made the same choice for the same reason.
   *
   * ⚠ The licensing gate records what a stripper that GUESSES how much to
   * remove did to this exact shape: it ate the `//!` beneath the banner and
   * reported genuine-looking drift on a correct file. `stripBanner` matches only
   * what the tool writes.
   */
  test("⛔ the Rust half matches too — it lives outside src/updater/ and would be ungated", () => {
    const mine = oursRust();
    const up = theirsRust();
    expect(mine, `our ${RUST} is missing`).not.toBeNull();
    expect(up, "the hub has no rust/updater.rs").not.toBeNull();
    expect(stripBanner(mine!).length, "stripped to nothing").toBeGreaterThan(200);
    expect(
      stripBanner(mine!),
      `${RUST} differs from amalgative-support/updater/rust/updater.rs. It is VENDORED and says ` +
        "DO NOT EDIT HERE; a change made here is overwritten by the next sync, and until then " +
        "Draft answers `updates.md` U3's may-this-build-replace-itself differently from every " +
        "other product.",
    ).toBe(up);
  });

  /**
   * ⚠ And it really is the file `lib.rs` registers, not an orphan beside it. A
   * vendored file nothing calls would match upstream perfectly for ever.
   */
  test("⛔ lib.rs registers the VENDORED install_source, not a local copy", () => {
    const lib = read(`${workspace}${repoDir}/src-tauri/src/lib.rs`);
    expect(lib, "src-tauri/src/lib.rs is not where this test looks").not.toBeNull();
    expect(lib!, "lib.rs does not declare `mod updater`").toContain("mod updater;");
    expect(
      lib!,
      "lib.rs no longer registers `updater::install_source` — if it went back to " +
        "`commands::install_source` there are two answers to U3 again",
    ).toContain("updater::install_source");
    const commands = read(`${workspace}${repoDir}/src-tauri/src/commands/mod.rs`);
    expect(
      commands!,
      "commands/mod.rs defines install_source again — it MOVED to the vendored updater.rs, and " +
        "a second definition is the drift this whole module exists to prevent",
    ).not.toContain("pub fn install_source");
  });

  test("⚠ and every file on the knowingly-behind list really is behind", () => {
    const stale = KNOWINGLY_BEHIND.filter((rel) => stripBanner(ours(rel)!) === theirs(rel));
    expect(
      stale,
      "these are in sync now — delete them from KNOWINGLY_BEHIND. An allowlist nobody prunes " +
        "stops being a record of intent and becomes a hole.",
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **DRAFT MUST NOT RECEIVE THE MODULE'S ENGLISH DEFAULT — and this is the
   * one check here that is not adopted from the licensing gate, because the two
   * modules rule the opposite way.**
   *
   * `licence/src/core/text.ts` ships `DEFAULT_LICENSE_TEXT` to all three apps,
   * on the argument that two of them have no i18n. The updater deliberately does
   * NOT: `sync.mjs` withholds `defaultText.ts` from any app that has `src/i18n/`.
   * An application that CAN translate must supply `UpdaterHost.text` itself,
   * which is `ui/common`'s rule — a silent English fallback in an app with a
   * catalogue is how a half-migrated surface goes quiet.
   *
   * ⚠ It is also measured and not only principle: putting those seventeen
   * literals into Draft grew the drafter-facing census from **151 to 162**,
   * and the census cannot know Draft overrides every one of them.
   *
   * ⚠ So a `defaultText.ts` appearing here means either `sync.mjs`'s roster went
   * wrong or somebody copied it in by hand. Both are silent today without this.
   */
  test("⛔ Draft has i18n, so it must NOT carry the module's English default", () => {
    expect(
      theirs("defaultText.ts"),
      "the hub no longer ships defaultText.ts — this check is aimed at nothing",
    ).not.toBeNull();
    const here = `${workspace}${repoDir}/src/updater/defaultText.ts`;
    expect(
      existsSync(here),
      "src/updater/defaultText.ts exists in Draft. Draft has a catalogue and must supply " +
        "UpdaterHost.text itself; the module's English default is for Redline and Sequence, " +
        "which have no i18n. Seventeen English literals here also grow the census by design.",
    ).toBe(false);
  });
});
