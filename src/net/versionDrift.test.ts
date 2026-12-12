import { describe, expect, test } from "vitest";
/**
 * ⚠⚠ **The only `node:` import in `src/`, and it needs a directive because this repo
 * has NO `@types/node`.** `tsconfig.json` is a DOM app config over `include: ["src"]`,
 * so `npm run build`'s `tsc` typechecks this file and cannot resolve `node:fs`.
 * Installing the types would be the tidy fix and is the wrong one: it puts Node's
 * globals over 4513 tests at once — `setTimeout` returning a `Timeout` rather than a
 * number is the usual first casualty — to serve one test. `vite.config.ts` already
 * reaches for the same escape hatch, in the same words, for `process`.
 *
 * ⚠ **`@ts-expect-error` rather than `@ts-ignore` deliberately**: the day somebody
 * does add `@types/node`, this line becomes an unused-directive ERROR and gets
 * removed, instead of sitting here suppressing nothing forever.
 *
 * ⚠ `node:url` and `node:path` are avoided rather than suppressed — `new URL(".",
 * import.meta.url)` is a platform global and needs no types at all.
 */
// @ts-expect-error no @types/node in this app tsconfig; see the note above
import { readFileSync, readdirSync } from "node:fs";
import type { Delta, TableRecord } from "../engine/version/versionLog";
import { TRUNK } from "../engine/version/versionLog";
import { isAuthorTag } from "../engine/scene/entity";
import { DRAFT_SCHEMA_VERSION, DRAFT_TAG_PATTERN, DRAFT_TRUNK } from "./draftWire";
import { HUB_REF, refProblem, showAtRef } from "../testing/hubAtRef";

/**
 * The DRAFT ↔ SERVER coupling, from Draft's side — §18.5's wire, guarded.
 *
 * ⚠⚠ **This is the second half of a mirrored pair.** The first lives in
 * `amalgative_servers/packages/protocol/test/vendorDrift.test.ts` as coupling
 * (10), which is where that family's other five live and where a failure names a job.
 * This copy exists because the drift starts HERE: Draft owns what a delta is, the
 * server vendors it, and every instance so far has been a field that landed in this
 * repo and reached the other one late or not at all.
 *
 * ⚠⚠ **THREE TIMES, and the third was found by a session that came to write this
 * file.** `DraftDeltaSchema` and `DraftTableRecordSchema` over there are `.strict()`,
 * and an invalid frame is answered with `bad_message` and dropped **whole** — so one
 * field this repo added and that one had not learned costs the entire push, geometry
 * batched with it included:
 *
 * | added here | rejected there | what stopped working |
 * |---|---|---|
 * | `Delta.tables` (§18.3) | 1.0.0 | renaming a layer, adding a text or dimension style |
 * | `Delta.space` (§9) | 1.1.0 | every edit made on a SHEET |
 * | `TableRecord.ref` (§9) | 1.2.0 | adding, deleting, renaming a sheet; page setup |
 *
 * ⚠⚠ **AND `DRAFT_SCHEMA_VERSION` READ THE SAME ON BOTH SIDES DURING THE THIRD.** The
 * stamp is bumped by hand, and drift is what a hand-discipline failing looks like — so
 * a guard that compared the two version literals, which is the obvious one to write,
 * **would have been green for as long as the defect existed.** That is why the field
 * sets are compared first and the stamp is checked last and labelled.
 *
 * ⚠ **Text, not imports.** The server's schemas are zod objects in another repo's
 * `node_modules`, and Vite's project root cannot reach outside this one anyway. The
 * failure this coupling actually has is a field on one side and not the other, which
 * a textual read finds; the same modest bargain the other repo's file argues for at
 * length.
 *
 * ⚠ **It SKIPS when NO server checkout is found beside this repo** (the names it
 * looks under are `PROTOCOL_CANDIDATES`, below), so a bare clone stays green — and
 * that is the known hole rather than a comfort: a skipping drift test is green in
 * precisely the case it exists to catch. The other repo answers it with a CI job
 * asserting the skip count is zero.
 *
 * ⚠⚠ **This sentence used to name ONE directory, and that was the defect.** It read
 * *"skips when `amalgative_editor_servers` is not checked out"* — so a reader who saw
 * four skips concluded the sibling was absent. It was present, under another name,
 * for an unknown length of time. See `PROTOCOL_CANDIDATES` and the guard beneath it.
 *
 * ⚠⚠ **THIS REPO NOW HAS CI, AND IT DELIBERATELY DOES NOT CLOSE THAT HOLE.**
 * `.github/workflows/gate.yml` arrived 2026-08-06 — this comment read *"this repo has
 * no CI at all"* until then, and it was true when written. It checks out ONE repo, so
 * these four tests skip there and the gate is right not to assert otherwise: the
 * sibling is private and is not available to it. **The skip is still real, and the
 * block name still says where it looked.** The comparison that matters happens in a
 * two-repo session by hand, or in the other repo's `couplings.yml` — which has never
 * passed for want of a `SIBLING_REPO_TOKEN` secret, an owner action. Stated so the
 * arrival of a green tick is not read as this hole having closed.
 */

/**
 * The workspace root — three levels up from `src/net/`, without `node:path`.
 *
 * ⚠⚠ **THE `%20` HOLE THIS FILE WAS SAID TO HAVE IS NOT REAL, measured
 * 2026-08-12.** `plotDrift.test.ts` carried a long note — repeated in three
 * handoffs — saying this built its path from `.pathname` without decoding, that
 * the space in `~/Dev/Amalgative Draft` arrived as `%20`, and that the read
 * would therefore fail and the block skip while reporting green. Every step of
 * that is plausible and the conclusion is wrong. Measured:
 *
 *   import.meta.url   file:///var/home/me/Dev/Amalgative%20Draft/src/net/…
 *   ../../../         file:///var/home/me/Dev/
 *   .pathname         /var/home/me/Dev/
 *
 * The resolution lands ABOVE the directory with the space, so no `%20` ever
 * reaches the path; the sibling's own name is appended as a literal string and
 * has no space in it. `decodeURIComponent` over there is harmless and does
 * nothing.
 *
 * ⚠ **The URL object is kept anyway, because it is robust to that ceasing to be
 * true.** One more directory level, or a workspace root that does contain a
 * space, and `.pathname` breaks exactly as the note described. `readFileSync`
 * takes a `file:` URL and decodes it, which is one less thing to remember.
 */
const sibling = (rel: string) => new URL(`../../../${rel}`, import.meta.url);

/**
 * ⚠ This repo's own folder name, DERIVED rather than written down.
 *
 * The path-builder proof below reads our own `package.json` through the sibling
 * helper — a file that is always there — and it used to name the folder
 * literally, which would have broken on a rename of THIS checkout with no
 * sibling guard able to see it. `ownFolderName.test.ts` is what found it.
 */
const ownRepoDir = decodeURIComponent(
  new URL("../../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
);

/**
 * Where the server's vendored protocol copy lives, tried in order.
 *
 * ## ⚠⚠ A THIRD skip-cause, and this file had already anticipated the other two
 *
 * The note on the path-builder test below says a skip must mean *"the sibling is
 * absent"* and never *"the path is broken"*, and it proves the path ARITHMETIC
 * against a file that is always there. Both of those were the right worries.
 * **The one that actually happened is neither: the arithmetic was right, the
 * sibling was PRESENT, and the DIRECTORY NAME was wrong.**
 *
 * This constant was a single string, `amalgative_editor_servers/…`. The checkout
 * on the machine this is developed on is `~/Dev/Amalgative Server` — a different
 * name, with a space in it — so the read failed, the block skipped, and the skip
 * line said *"no checkout"*, which was FALSE. Found 2026-08-26 while chasing a
 * GitHub rename; the four tests then ran and PASSED, so nothing had drifted —
 * but nothing had been comparing either, for as long as the names disagreed.
 *
 * ⚠⚠ **A hardcoded sibling directory name is a single point of silent failure,
 * because the failure mode is a SKIP.** A rename, a re-clone under a different
 * name, or a checkout somebody keeps in a differently-spelled folder all read as
 * "not available" and all report green.
 *
 * So: a LIST, and the skip message below names **every path tried** rather than
 * one. A future rename costs a line here and cannot silently blind the gate.
 *
 * ⚠ The GitHub repo is `amalgative_servers` as of 2026-08-26 (renamed from
 * `amalgative_editor_servers`; it is private, and its owner's account is no longer
 * named here, 2026-10-18, so this public file does not carry a private address —
 * nothing below reads it). The old name is kept because a rename does
 * not touch anyone's existing checkout, and `Amalgative Server` is kept because
 * that is what the directory is actually called here. **None of the three is
 * authoritative — that is the point of there being three.**
 */
const PROTOCOL_CANDIDATES = [
  "amalgative_servers/packages/protocol/src/draft.ts",
  "Amalgative Server/packages/protocol/src/draft.ts",
  "amalgative_editor_servers/packages/protocol/src/draft.ts",
] as const;

function readSibling(rel: string): string | null {
  try {
    return readFileSync(sibling(rel), "utf8") as string;
  } catch {
    return null;
  }
}

/**
 * ⚠⚠ **A skip must mean "the sibling is absent", never "the path is broken".**
 *
 * Those two are otherwise indistinguishable: both surface as a failed read and
 * then as a green skip. That is why a phantom `%20` bug could be believed for
 * three handoffs and why a real one would have been invisible for just as long —
 * **nothing here could tell them apart, so neither could a reader.**
 *
 * So the path builder is proved against a file that is ALWAYS there: this repo's
 * own `package.json`, reached the same way. If that cannot be read, the path
 * arithmetic is wrong and this fails LOUDLY instead of skipping.
 *
 * ⚠ It deliberately does not assert the SIBLING exists — that is the known hole,
 * it is real, and it is the other repo's CI to close.
 */
test("⚠ the sibling path builder actually resolves", () => {
  expect(
    readSibling(`${ownRepoDir}/package.json`),
    "the workspace path does not resolve — a skip below would mean a broken path, not an absent sibling",
  ).not.toBeNull();
});

/** The checkout directory a candidate names, as a path — `Amalgative Server` has a space. */
const candidateRoot = (rel: string): string =>
  decodeURIComponent(sibling(rel.slice(0, rel.indexOf("/"))).pathname);

/**
 * ⛔⛔ **The server's copy at its `origin/main`, not its CHECKOUT (2026-10-18).**
 * Until then this read the server's working tree — measured that day, the checkout
 * here was 40 commits BEHIND its own `origin/main`, so the gate was comparing against
 * a server nobody runs. What the server has PUSHED is what deploys. The gate fetches
 * the ref first, on the host, and refuses when it cannot (`tools/siblingFetch.mjs`);
 * `testing/hubAtRef.ts` has the history of the same defect on the hub.
 */
function readServerAtRef(rel: string): string | null {
  return showAtRef(candidateRoot(rel), HUB_REF, rel.slice(rel.indexOf("/") + 1));
}

/** ⚠ A server checkout that IS there must answer for its ref — or the skip below would lie. */
test("⚠⚠ every server checkout that is present can answer for its origin/main", () => {
  const problems = PROTOCOL_CANDIDATES.map((rel) => refProblem(candidateRoot(rel), HUB_REF)).filter(
    (p): p is string => p !== null,
  );
  expect(problems).toEqual([]);
});

/** The first candidate that resolves, and which one it was — for the skip line. */
const found = PROTOCOL_CANDIDATES.map((rel) => ({ rel, text: readServerAtRef(rel) })).find(
  (c) => c.text !== null,
);
const server = found?.text ?? null;

/**
 * Every field of `Delta`, as a compile-checked list.
 *
 * ⚠⚠ **`Record<keyof Delta, true>` is the half of this gate that cannot be skipped.**
 * The assertions below need the server checked out; this does not — adding a field to
 * `Delta` and not adding it here fails `tsc`, which is one of this repo's three gates
 * and runs in a bare clone. So the reminder to go and change the other repo arrives
 * at BUILD time, in the file that explains why, rather than only when somebody happens
 * to have both checkouts.
 *
 * ⚠ It is not a duplicate of the interface. It is the point at which adding a field
 * becomes a decision about the wire.
 */
const DELTA_FIELDS: Record<keyof Delta, true> = {
  label: true,
  time: true,
  author: true,
  before: true,
  after: true,
  tables: true,
  space: true,
};

/** The same, for §18.3's table rows — where `ref` was the field that got lost. */
const TABLE_RECORD_FIELDS: Record<keyof TableRecord, true> = {
  kind: true,
  name: true,
  value: true,
  ref: true,
};

/** Source with block comments and whole-line `//` comments removed. */
const decommented = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

/**
 * The TOP-LEVEL keys of a named `z.object({…})` in the server's source.
 *
 * ⚠⚠ **Depth-tracked, and this was FALSIFIED rather than reasoned about.**
 * `DraftDeltaSchema` nests a whole `z.object({ before, after })` inside its `tables`
 * field, so a scan that stops at the first `}` ends at THAT brace and never sees what
 * follows. Measured on the real file: tracked returns
 * `label time author before after tables space`; flat returns
 * `label time author before after tables after` — **`space` is simply gone.**
 *
 * ⚠ From this side the damage is the other way round from the server's copy of the
 * same trap: this test asserts every Draft field is present over there, so a
 * truncated read reports `space` missing and **fails on correct code**. Both
 * directions are one bug in the parse, and neither is visible in the output.
 */
function zodObjectKeys(src: string, constName: string): string[] | null {
  const bare = decommented(src);
  const at = bare.indexOf(`${constName} = z`);
  if (at < 0) return null;
  const open = bare.indexOf(".object({", at);
  if (open < 0) return null;
  let depth = 0;
  let flat = "";
  for (let i = open + ".object({".length; i < bare.length; i++) {
    const c = bare[i]!;
    if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0) flat += c;
  }
  return [...flat.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g)].map((m) => m[1]!);
}

/**
 * ⚠⚠ **The skip carries the path it looked for, in the block NAME.**
 *
 * The first draft of this file had an extra test that always passed and announced
 * which of the two worlds the run was in. It could not fail, which makes it a comment
 * wearing a test's clothes — this repo deletes those rather than keeps them. What
 * replaced it costs nothing and says more: a bare clone reports `4 skipped` against a
 * line naming the checkout it wanted, and a run with the server beside it reports
 * `0 skipped`. **Those two outputs differ**, which is the whole complaint the other
 * repo's drift file makes about its own skips.
 */
/**
 * ⚠⚠ **A skip is only allowed to mean "no server checkout at all".**
 *
 * This is the guard for the third skip-cause described on `PROTOCOL_CANDIDATES`,
 * and it exists because that cause produced a green suite for an unknown length
 * of time. If NO candidate resolved but a directory that looks like a server
 * checkout is sitting in the workspace anyway, the list is stale — and that must
 * FAIL here rather than skip four tests quietly.
 *
 * ⚠ It is not a comment wearing a test's clothes. It fails today if you rename
 * `~/Dev/Amalgative Server` to anything else this file does not list, and it is
 * the ONLY thing in the repo that would notice.
 *
 * ⚠ In CI it passes by finding nothing, which is correct: `gate.yml` checks out
 * one repo, so there is no server directory to mismatch. **The known hole — a
 * bare clone comparing nothing — is untouched and still the other repo's to
 * close.** This closes a different one: a checkout that is RIGHT THERE and
 * unread.
 */
test("⚠⚠ a skip means the sibling is ABSENT, not present under an unlisted name", () => {
  if (server !== null) return;
  let looksLikeAServer: string[] = [];
  try {
    looksLikeAServer = (
      readdirSync(new URL("../../../", import.meta.url), { withFileTypes: true }) as {
        name: string;
        isDirectory(): boolean;
      }[]
    )
      .filter((e) => e.isDirectory() && /server/i.test(e.name))
      .map((e) => e.name);
  } catch {
    // No workspace root to scan is not this test's business; the path-builder
    // test above owns that and fails loudly for it.
    return;
  }
  expect(
    looksLikeAServer,
    "no candidate in PROTOCOL_CANDIDATES resolved, yet these directories are sitting " +
      "beside this repo. The list is STALE — the sibling is present and unread, and the " +
      "four drift tests below would have skipped while reporting 'no checkout'. Add the " +
      "name to PROTOCOL_CANDIDATES.",
  ).toEqual([]);
});

const describeIf = server === null ? describe.skip : describe;
const BLOCK =
  server === null
    ? `the server's vendored copy of §18.5's schema — NOT COMPARED, tried ${PROTOCOL_CANDIDATES.map((r) => sibling(r).pathname).join(" and ")}, each at its ${HUB_REF}`
    : "the server's vendored copy of §18.5's schema";

describeIf(BLOCK, () => {
  test("⚠⚠ knows every field a `Delta` can carry — it is `.strict()`", () => {
    const keys = zodObjectKeys(server!, "DraftDeltaSchema");
    expect(keys, "could not find `DraftDeltaSchema` — the parse has gone blind").not.toBeNull();
    // ⚠ The vacuity guard. Everything below is a subset assertion, which an empty
    // list satisfies perfectly.
    expect(keys, "parsed no fields at all from `DraftDeltaSchema`").toContain("label");
    for (const field of Object.keys(DELTA_FIELDS)) {
      expect(
        keys,
        `the server's \`DraftDeltaSchema\` does not know \`${field}\`. It is \`.strict()\`, so ` +
          "every push carrying that field is answered with `bad_message` and dropped WHOLE — " +
          "the rest of the batch included. Add it there and bump DRAFT_SCHEMA_VERSION in both.",
      ).toContain(field);
    }
  });

  test("⚠⚠ knows every field a `TableRecord` can carry — `ref` is the one it did not", () => {
    const keys = zodObjectKeys(server!, "DraftTableRecordSchema");
    expect(keys, "could not find `DraftTableRecordSchema`").not.toBeNull();
    expect(keys, "parsed no fields at all from `DraftTableRecordSchema`").toContain("kind");
    for (const field of Object.keys(TABLE_RECORD_FIELDS)) {
      expect(
        keys,
        `the server's \`DraftTableRecordSchema\` does not know \`${field}\` — every table row ` +
          "carrying it, and the whole push it rides in, is discarded",
      ).toContain(field);
    }
  });

  test("⚠⚠ mints author tags this drawing can actually parse", () => {
    /**
     * ⚠⚠ **Three copies of one alphabet, and the server is the one that MINTS.**
     * `isAuthorTag` is the grammar this repo parses ids with, `DRAFT_TAG_PATTERN` is
     * what `DraftTransport` checks a granted tag against, and `draftTagAt` over there
     * hands them out. A server whose alphabet is wider mints tags this client throws
     * away — and a tag containing a `-` makes `parseHandle` read half of itself as the
     * sequence, which is an id that looks valid and collides.
     */
    expect(server).toContain(`DRAFT_TAG_PATTERN = ${DRAFT_TAG_PATTERN.toString()}`);
    /**
     * ⚠ And the two LOCAL copies agree — `entity.ts` is the parser, `draftWire.ts` is
     * the guard — which is the half a reader can check without the other repo.
     *
     * ⚠⚠ **This started as `isAuthorTag("k7-2A")` and was VACUOUS.** Widening
     * `isAuthorTag` to `/^[a-z0-9-]{2,8}$/` — the exact mutation that matters, because
     * a `-` makes `parseHandle` read half a tag as the sequence — left the test green,
     * since `k7-2A` has an uppercase `A` and both sides still refused it for the wrong
     * reason. Every probe now differs from its neighbours in ONE character class.
     */
    for (const tag of ["k7", "k7-2", "K7", "k", "k7aaaaaaa", "01"]) {
      expect(isAuthorTag(tag), `the two local copies disagree about "${tag}"`).toBe(
        DRAFT_TAG_PATTERN.test(tag),
      );
    }
    // ⚠ The vacuity guard on the loop above: a probe set that is all-accept or
    // all-reject would agree with any two patterns at all.
    expect(["k7", "01"].every(isAuthorTag)).toBe(true);
    expect(["k7-2", "K7", "k"].some(isAuthorTag)).toBe(false);
  });

  test("⚠ agrees about the trunk, and about the version stamp — the weakest check", () => {
    expect(server).toContain(`DRAFT_TRUNK = "${DRAFT_TRUNK}"`);
    // The trunk is one name in three places; `versionLog.ts` is the drawing's own.
    expect(TRUNK).toBe(DRAFT_TRUNK);
    /**
     * ⚠⚠ **Last, and labelled, because it is the check that failed to fire.** Both
     * repos said `1.2.0` for a whole session while `TableRecord.ref` was being rejected
     * — the field moved and the stamp did not. This catches a bump made on one side
     * only, which is worth catching and is not the gate. The two field-set tests above
     * are the gate.
     */
    expect(server).toContain(`DRAFT_SCHEMA_VERSION = "${DRAFT_SCHEMA_VERSION}"`);
  });
});
