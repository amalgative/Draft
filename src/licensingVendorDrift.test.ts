import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync, readdirSync, existsSync } from "node:fs";
import {
  HUB_REF,
  findCheckout,
  lookalikesNear,
  mainCheckoutParent,
  showAtRef,
} from "./testing/hubAtRef";

/**
 * ⚠⚠ **The whole `src/licensing/` tree is VENDORED, and nothing checked any of
 * it.** `eulaVendor.test.ts` pins the agreement; this covers the MODULE.
 *
 * The exposure was reported by the Amalgative Sequence session, which had just
 * paid for it: a product-name sweep there rewrote its own vendored
 * `src/licensing/core/*.ts` and `licensing.css`, **nothing local could see it,
 * and two green gate runs carried a drifted vendored library.** The only
 * detector was the licence repo's `sync.mjs --check`, run before the sweep and
 * not after.
 *
 * ⚠ Draft has no `sync.mjs` of its own — it is the licence repo's tool, run from
 * there. So before this file, the answer to *"is our vendored copy still the
 * upstream one?"* could only be got by hand, in another repo.
 *
 * ## ⚠ Measured 2026-08-26: Draft is BEHIND, not edited
 *
 * Eight of the twelve module files were byte-identical. Four carried the old
 * product names in COMMENTS — Draft had not synced the Manage→Sequence and
 * Editor→Redline renames. **No local edits.** Draft did not have Sequence's
 * problem; it simply had no way of knowing that.
 *
 * ✅ Synced 2026-08-26, so `KNOWINGLY_BEHIND` is EMPTY and every one of the
 * twelve matches upstream. ⚠ The empty list is not a formality — the second
 * assertion holds it exactly equal to what really differs, so putting a file
 * back on it without cause fails just as loudly as leaving one off.
 *
 * ## ⚠⚠ The header is stripped, and forgetting that is how this gets believed
 *
 * `sync.mjs` PREPENDS a `⚠ VENDORED from … DO NOT EDIT HERE` banner. A raw diff
 * therefore differs on every file, always. The first comparison run by hand
 * reported **all twelve drifted**, which was an artifact and not a finding —
 * exactly the shape of a broken instrument returning a confident wrong reading.
 * `.ts` takes a three-line `//` banner and `.css` a one-line `/* *\/` one.
 */

/**
 * ⚠⚠ **`"../../"`, not `"../"` — and I wrote `"../"` here first, an hour after
 * making the identical mistake in `siblingRepoNames.test.ts`.**
 *
 * From `src/`, `../` is this repo's ROOT; the repos sit one level above that.
 * The wrong value resolved to nothing, `licencePresent` went false, and all four
 * tests SKIPPED — green, and checking nothing. **Twice in one session, the same
 * off-by-one, both times reported as a skip rather than a failure.** That is the
 * whole reason `mustResolve` below exists: a path this file cannot read is a
 * FAILURE when the licence repo is really there, never a quiet skip.
 *
 * ⚠⚠ **And `mustResolve` earned itself within the minute.** With the level
 * fixed, the path was STILL wrong: `${new URL(...)}` stringifies to
 * `file:///…`, and appending a name with SPACES gives a `file:` URL that
 * `readFileSync` receives as a plain string path and cannot open. The guard
 * failed and named the directory instead of skipping. `decodeURIComponent(
 * …pathname)` is what the other three drift gates use, and is why.
 */
const workspace = decodeURIComponent(new URL("../../", import.meta.url).pathname);
/** ⚠ Read from `import.meta.url`, never written down — this checkout may be renamed. */
const repoDir = decodeURIComponent(
  new URL("../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
);
/**
 * ⚠⚠⚠ **THE HUB IS READ OUT OF OUR OWN BANNER, NEVER WRITTEN DOWN HERE.**
 *
 * `sync.mjs` stamps every vendored file with the path it came from, so the files
 * in this repository already name their origin. Asking them is strictly better
 * than a constant: a constant is a CLAIM about where the source lives, and this
 * workspace has renamed three repositories in a week.
 *
 * ⚠⚠ **A hardcoded name here was pointed at a DEAD REPOSITORY within hours.**
 * The module moved into `amalgative-support` as the `licence/` subtree on
 * 2026-08-28 — it had been a standalone repo with **no git remote at all** — and
 * repointing the constant was not the fix, because it leaves the next move to be
 * found the same way. **This is Redline's design, adopted; the credit is
 * theirs.** `chooserDrift.test.ts` had already written the hazard down.
 */
const bannerSource = (): string => {
  // ⚠ Its own read, not the `read` helper below: this runs at module scope and
  // that helper is declared further down. A temporal dead zone here fails as
  // "Cannot access 'read' before initialization", which reads like a broken
  // import rather than an ordering mistake.
  let first = "";
  try {
    first = (
      readFileSync(
        new URL("./licensing/core/types.ts", new URL("./", import.meta.url)),
        "utf8",
      ) as string
    ).split("\n")[0]!;
  } catch {
    return "";
  }
  const m = /VENDORED from (.+?)\/src\/core\/types\.ts/.exec(first);
  return m?.[1] ?? "";
};

const HUB = bannerSource();

/**
 * ⚠⚠ **Where the HUB sits, which in a git WORKTREE is not `workspace`** (2026-10-07).
 *
 * A worktree lives at `<Draft>/.claude/worktrees/<name>/`, so `"../../"` from `src/` is
 * `.claude/worktrees/` and the hub is not beside it. Every comparison below then SKIPPED — green,
 * comparing nothing — in exactly the checkouts where a sync is done and checked. Found syncing
 * `amalgative-support` 4ed65af into a worktree: three vendored files had changed and not one content
 * comparison here ran.
 *
 * ⚠ 2026-10-18: the discovery and the ref read moved to `testing/hubAtRef.ts`, shared with
 * `updaterVendorDrift.test.ts`, which had NEITHER — it read the hub's working tree and skipped in
 * every worktree. The hub is now found by walking up every ancestor to a `.git` checkout; the
 * `--git-common-dir` answer is kept below as an independent second instrument.
 */
const SRC = new URL("./", import.meta.url);

/** ⚠ Held EXACTLY equal to what really differs — the inverted-inventory contract. */
const KNOWINGLY_BEHIND: readonly string[] = [];

/**
 * ⚠⚠ **`sync.mjs` copies FOURTEEN files; the first version of this gate covered
 * TWELVE.** The others are `src/licensing/eula.ts`, pinned by hash in
 * `eulaVendor.test.ts`, and **`src-tauri/src/licensing.rs`, covered by
 * NOTHING** — the Rust half of consent storage, living outside `src/licensing/`
 * entirely. The commit that added this file called the module gated. It was 13
 * of 14.
 *
 * ⚠ Found by listing every file carrying a VENDORED banner and reconciling
 * against `sync.mjs`'s own count, rather than by re-reading this list. **A
 * gate's file list is a CLAIM; the tool it mirrors is what checks it.**
 */
const RUST = "src-tauri/src/licensing.rs";

const VENDORED = [
  "core/acceptance.ts",
  "core/gate.ts",
  "core/host.ts",
  "core/stage.ts",
  "core/state.ts",
  /**
   * ⛔⛔ **`core/text.ts` was the FOURTEENTH, and it was on no list.** It carries
   * the VENDORED banner, `sync.mjs` copies it, and this gate did not name it —
   * so an edit to it here was invisible to every check in the repository.
   * Measured 2026-09-14 by the method the header above prescribes and then did
   * not finish applying: list every file carrying a banner and reconcile.
   * Fourteen under `src/licensing/`, twelve here, `eula.ts` pinned in
   * `eulaVendor.test.ts` — one left over.
   *
   * ⚠ Found by editing it. A sweep adding a label to the licence text hit
   * `types.ts`, `HelpDialogs.tsx` and `LicensePanel.tsx`, which this gate caught
   * at once, **and `text.ts`, which it did not.** The reverted edit is the only
   * reason anyone looked.
   */
  "core/text.ts",
  "core/types.ts",
  "ui/EulaView.tsx",
  // The licence screen's and the Help dialogs' focus trap, new upstream in 4ed65af (2026-10-07).
  "ui/focusTrap.ts",
  "ui/HelpDialogs.tsx",
  "ui/LicenseGate.tsx",
  "ui/LicensePanel.tsx",
  "ui/licensing.css",
  "ui/markdown.ts",
] as const;

const read = (url: URL | string): string | null => {
  try {
    return readFileSync(url as never, "utf8") as string;
  } catch {
    return null;
  }
};

/**
 * The banner `sync.mjs` prepends, in its real shapes.
 *
 * ⚠⚠ **The first version consumed "up to two more `//` lines", and that ATE
 * REAL CONTENT.** `licensing.rs` gets a ONE-line banner and the line beneath it
 * is `//! Consent storage …` — a Rust doc comment, which begins `//`. It was
 * stripped, the comparison failed, and the failure read as genuine drift. **A
 * strip that guesses how much to remove eventually removes something that
 * matters, and it fails as a false POSITIVE — the kind people learn to ignore.**
 * The follow-up lines are matched EXACTLY as `sync.mjs` writes them.
 */
/**
 * ⚠⚠ **The banner MOVED on 2026-08-28 and this guard caught it**, which is what
 * it is for. `amalgative-licence` was a standalone repository with **no git
 * remote at all**, while three applications carried copies telling people to go
 * and fix things there. It is a SUBTREE of `amalgative-support` now, so both the
 * source path and the command changed — and a banner naming a repository that is
 * not the source is worse than no banner.
 */
const BANNER_TAIL =
  '// Fix it there and re-run: node licence/tools/sync.mjs "<this app>"\n' +
  '// Drift is caught by: node licence/tools/sync.mjs "<this app>" --check\n';

const stripBanner = (src: string): string => {
  let out = src
    .replace(/^\/\/ ⚠ VENDORED from [^\n]*\n/, "")
    .replace(/^\/\* ⚠ VENDORED from [^\n]*\*\/\n/, "");
  if (out.startsWith(BANNER_TAIL)) out = out.slice(BANNER_TAIL.length);
  return out;
};

const ours = (rel: string) => read(new URL(`./licensing/${rel}`, new URL("./", import.meta.url)));
/**
 * ⛔⛔ **THIS COMPARED AGAINST A WORKING TREE, so its answer depended on which
 * branch a PEER had checked out.**
 *
 * 2026-09-14: Draft synced to `amalgative-support` `cd6b07a` (origin/main) and
 * this gate failed, naming three files. They were BYTE-IDENTICAL to cd6b07a with
 * the banner stripped, and were exactly what `git diff d4234f7 cd6b07a` lists.
 * The sibling checkout was parked on a feature branch one commit behind, so the
 * gate called Draft drifted for being correctly up to date.
 *
 * ⚠⚠ That direction is the mild one. The other is why this had to change: a peer
 * sitting on a branch that happened to match a STALE Draft would have made this
 * gate go GREEN over a genuinely un-synced module. A gate whose reading is
 * somebody else's checkout state can say either thing, and neither is about Draft.
 *
 * So it reads a COMMITTED REF. `origin/main` is what "upstream" means — if
 * upstream really has moved ahead, this still fails, which is the gate working
 * rather than an artefact of whose terminal was open.
 */
const HUB_REPO = HUB.split("/")[0] ?? "";
const HUB_PATH = HUB.split("/").slice(1).join("/");
/** `null` when no ancestor holds a git checkout of the hub. */
const HUB_ROOT = findCheckout(SRC, HUB_REPO);
const REF = HUB_REF;
/** Where the module is read from — for messages only. */
const LICENCE = `${HUB_ROOT ?? `${workspace}${HUB_REPO}`} @ ${REF}:${HUB_PATH}/src/`;

const atRef = (repoRelative: string): string | null =>
  HUB_ROOT === null ? null : showAtRef(HUB_ROOT, REF, repoRelative);

const theirs = (rel: string) => atRef(`${HUB_PATH}/src/${rel}`);

/** ⚠ The Rust half sits outside `src/licensing/` on BOTH sides — different roots. */
const oursRust = () => read(`${workspace}${repoDir}/${RUST}`);
const theirsRust = () => atRef(`${HUB_PATH}/rust/licensing.rs`);

const licencePresent = theirs("core/types.ts") !== null;
const describeIf = licencePresent ? describe : describe.skip;
const BLOCK = licencePresent
  ? `the vendored licensing module against ${HUB}`
  : `the vendored licensing module — NOT COMPARED, no checkout at ${LICENCE}`;

/**
 * ⚠⚠ **A skip here must mean the licence repo is ABSENT — never that `LICENCE`
 * is wrong.** Those look identical from outside: both are a failed read, then a
 * green skip. This asks the question the other way round — is there a directory
 * that obviously IS the licence repo? — and fails if there is one we could not
 * read. Same guard, same reason, as `net/versionDrift.test.ts`.
 */
/**
 * ⛔ **A checkout that EXISTS but whose ref cannot be read must FAIL, not skip.**
 * Moving the comparison to `origin/main` created a second way to read nothing —
 * the repo is right there and the ref is missing — and from outside that is
 * indistinguishable from absence unless something asks.
 */
test("⚠⚠ a present checkout whose ref cannot be read fails rather than skipping", () => {
  if (licencePresent) return;
  expect(
    HUB_ROOT,
    `${HUB_ROOT} is a git checkout, but \`git show ${REF}:${HUB_PATH}/src/core/types.ts\` read ` +
      "nothing. The module is NOT being compared and this file is skipping while reporting green. " +
      "Fetch the repo, or fix REF.",
  ).toBeNull();
});

test("⚠⚠ a skip means the licence repo is absent, not that the path is wrong", () => {
  // ⚠ Only when no checkout was found: a found one with an unreadable ref is the test above's.
  if (licencePresent || HUB_ROOT !== null) return;
  expect(
    lookalikesNear(SRC, /licence|license|amalgative-support/i),
    `could not read ${LICENCE}, yet these licence- or hub-looking directories sit beside this ` +
      "repo or its ancestors. The hub is mis-resolved, and the whole block below is skipping " +
      "while reporting green.",
  ).toEqual([]);
});

/**
 * ⚠⚠ **And a skip from a git WORKTREE means the same.** The guard above looks beside THIS
 * checkout, which in a worktree is `.claude/worktrees/`, so it saw nothing there and passed while
 * every comparison skipped (2026-10-07). This asks git, independently of the ancestor walk, where
 * the repository's own checkout is, and fails if the hub sits beside THAT one and was not read.
 */
test("⚠⚠ a skip in a git worktree means the hub is absent beside the main checkout too", () => {
  if (licencePresent) return;
  const parent = mainCheckoutParent(SRC);
  if (parent === null) return; // not a git checkout at all (an unpacked tarball): nothing to ask
  const beside = `${parent}${HUB_REPO}`;
  expect(
    existsSync(beside),
    `${beside} exists beside this repository's main checkout, but the hub was not read — every ` +
      "comparison below is SKIPPING while reporting green.",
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
      expect(theirs(rel), `the licence repo has no ${rel}`).not.toBeNull();
      expect(stripBanner(ours(rel)!).length, `${rel} stripped to nothing`).toBeGreaterThan(200);
    }
  });

  /** ⚠ And that stripping actually removes the banner, or every file "differs" for ever. */
  test("⚠⚠ the banner strip works — otherwise everything differs and nothing means anything", () => {
    const withBanner = ours("core/types.ts")!;
    expect(withBanner, "the banner is not where this file thinks it is").toContain("VENDORED from");
    expect(stripBanner(withBanner), "the banner survived the strip").not.toContain("VENDORED from");
  });

  /**
   * ⚠⚠ **A REWORDED banner must report itself, not twelve phantom drifts.**
   *
   * `stripBanner` matches the tail EXACTLY as `sync.mjs` writes it. If that text
   * is ever reworded upstream, the tail stops matching, every `.ts` file keeps
   * two extra lines, and the comparison reports all twelve as drifted — a
   * false positive on the whole module, which is the kind of failure people
   * learn to ignore. This says which it actually is.
   *
   * ⚠ Point taken from the Sequence session, which asserts banner presence for
   * the same reason. ⚠ `sync.mjs`'s own note says the banner text is
   * deliberately NOT reworded — it would drift 12 files across three repos, 36
   * needing coordinated re-sync — so this should never fire. That is exactly why
   * it is cheap to keep.
   */
  /**
   * ⚠⚠⚠ **THE HUB WE ARE ABOUT TO ASK MUST BE THE ONE THAT WROTE OUR BANNERS.**
   *
   * Deriving the hub from our own files (above) stops this gate being pinned to
   * a name. It does NOT stop it comparing against a hub that is not the source.
   * On 2026-08-28 there were briefly TWO — the retired standalone repo and the
   * `amalgative-support` subtree — and the retired one was still writing the old
   * banner.
   *
   * ⛔⛔ **AND ITS `--check` SAID "DRIFTED", WHICH IS AN INSTRUCTION TO RUN THE
   * WRITER.** `sync.mjs` without `--check` WRITES: acting on that report would
   * have put the old banners back into three applications and silently reverted
   * the migration, **while every CONTENT comparison kept passing** — only the
   * banner line differs, so the gate would have gone green on the wrong answer.
   * That is worse than the drift this file was built to catch.
   *
   * So the two are asserted to AGREE, and the failure says do not re-sync.
   * ⚠ Redline's design, adopted; the credit is theirs.
   */
  test("⚠⚠ the hub we compare against is the one that wrote our banners", () => {
    // ⚠ At REF like the comparisons (2026-10-18): this alone still read the working tree.
    const tool = atRef(`${HUB_PATH}/tools/sync.mjs`);
    expect(tool, `${HUB}/tools/sync.mjs is not at ${REF} — the hub named by our own banners is gone`)
      .not.toBeNull();
    const writes = /VENDORED from ([^$`]+)\$\{/.exec(tool ?? "")?.[1]?.replace(/\/$/, "") ?? "";
    expect(
      writes,
      `our files say they came from "${HUB}", but that hub's sync.mjs writes ` +
        `"${writes}". ⛔ DO NOT RE-SYNC to reconcile them — sync.mjs WRITES without ` +
        "--check, and the copy whose banner disagrees is the one that is not the source. " +
        "Find which hub is live by reading a vendored file's own banner, then retire the other",
    ).toBe(HUB);
  });

  test("⚠ the banner text is still what sync.mjs writes", () => {
    expect(
      ours("core/types.ts")!,
      "the vendor banner has been reworded upstream. Update BANNER_TAIL — without it every " +
        "`.ts` file below reports as drifted and none of them are.",
    ).toContain(BANNER_TAIL);
  });

  test("⚠⚠ every vendored file matches upstream, except the ones knowingly behind", () => {
    const drifted = VENDORED.filter((rel) => stripBanner(ours(rel)!) !== theirs(rel));
    const unexpected = drifted.filter((rel) => !KNOWINGLY_BEHIND.includes(rel as never));
    expect(
      unexpected,
      "these vendored files differ from amalgative-support/licence and are NOT on the knowingly-behind " +
        "list. Either somebody edited them HERE — which the DO NOT EDIT HERE banner forbids and " +
        "which no other gate can see — or upstream moved and Draft needs a sync. A sweep over " +
        "this repo that touches src/licensing/ is the known way to cause this.",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ The other half, so the list cannot rot. A file that has been synced must
   * come OFF, or the allowlist silently grows into a blanket exemption.
   */
  test("⚠⚠ the Rust half matches too — it is outside src/licensing/ and was ungated", () => {
    const mine = oursRust();
    const up = theirsRust();
    expect(mine, `our ${RUST} is missing`).not.toBeNull();
    expect(up, "the licence repo has no rust/licensing.rs").not.toBeNull();
    expect(stripBanner(mine!).length, "stripped to nothing").toBeGreaterThan(200);
    expect(
      stripBanner(mine!),
      `${RUST} differs from amalgative-support/licence/rust/licensing.rs. It is VENDORED and says DO ` +
        "NOT EDIT HERE; a change made here is overwritten by the next sync, and until then " +
        "Draft's consent storage differs from every other product's.",
    ).toBe(up);
  });

  test("⚠ and every file on the knowingly-behind list really is behind", () => {
    const stale = KNOWINGLY_BEHIND.filter((rel) => stripBanner(ours(rel)!) === theirs(rel));
    expect(
      stale,
      "these are in sync now — delete them from KNOWINGLY_BEHIND. An allowlist nobody prunes " +
        "stops being a record of intent and becomes a hole.",
    ).toEqual([]);
  });
});

/**
 * ⛔⛔ **THE LIST IS A CLAIM — CHECK IT AGAINST THE BANNERS.**
 *
 * The header above says it already: *"A gate's file list is a CLAIM; the tool it
 * mirrors is what checks it."* It was written after reconciling by hand once, and
 * **the reconciliation was off by one**: `core/text.ts` carries the banner,
 * `sync.mjs` copies it, and it sat on no list for weeks. An edit to it here was
 * invisible to every check in this repository — which is precisely the exposure
 * the header describes Sequence paying for.
 *
 * ⚠ So the reconciliation stops being a thing someone did once. This derives the
 * set from the FILES and compares it to the hand list, so the next vendored file
 * to arrive fails here on the day it lands rather than the day it is edited.
 *
 * ⚠ `eula.ts` is excluded because it is pinned by hash in `eulaVendor.test.ts` —
 * covered, just not here. Anything else banner-carrying and unlisted is a hole.
 */
describe("⛔ the vendored list matches what actually carries a banner", () => {
  const dir = new URL("./licensing/", new URL("./", import.meta.url));

  const bannerFiles = (rel: string): string[] => {
    const out: string[] = [];
    for (const e of readdirSync(new URL(rel, dir) as never, { withFileTypes: true }) as {
      name: string;
      isDirectory: () => boolean;
    }[]) {
      const path = `${rel}${e.name}`;
      if (e.isDirectory()) out.push(...bannerFiles(`${path}/`));
      else if ((read(new URL(path, dir)) ?? "").includes("⚠ VENDORED from")) out.push(path);
    }
    return out;
  };

  test("⛔ every banner-carrying file is on the list, or pinned elsewhere", () => {
    const found = bannerFiles("").sort();
    // Vacuity: a walk that found nothing would make the comparison below pass
    // against an empty set, which is the shape this whole file exists to refuse.
    expect(found.length, "the walk found no vendored files at all").toBeGreaterThan(10);

    const PINNED_ELSEWHERE = ["eula.ts"];
    const covered = new Set<string>([...VENDORED, ...PINNED_ELSEWHERE]);
    const unlisted = found.filter((f) => !covered.has(f));
    expect(unlisted, "these carry a VENDORED banner and NOTHING checks them").toEqual([]);
  });

  test("⚠ and nothing on the list has quietly stopped being vendored", () => {
    // The other direction: a file that lost its banner upstream would sit here
    // being compared forever against something that is no longer the source.
    const found = new Set(bannerFiles(""));
    expect(VENDORED.filter((f) => !found.has(f)), "listed but carrying no banner").toEqual([]);
  });
});
