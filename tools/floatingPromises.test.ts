import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync } from "node:fs";

/**
 * ⚠⚠ **A `void`ed PROMISE WITH NO `.catch` LOSES ITS ERROR SILENTLY.**
 *
 * `void p` says *"I am deliberately not awaiting this"*. It says nothing about
 * where a rejection goes, and those were treated as one question across this
 * codebase: 46 sites, 25 files, and only 5 with a handler.
 *
 * ⚠ **The defect this was written after was not a missing catch — it was a
 * `try/catch` that read as protection.** `fileCommands.ts`'s reference reload
 * sat lexically inside a `try`, so a reader saw a guarded block; the promise
 * settled after the synchronous `return true`, putting it outside the handler
 * **in time rather than in space**. And both `XrefsPanel` reloads cleared their
 * spinner in a `.finally` while the `.then` was skipped, so a failed reload
 * reached the drafter as nothing at all — indistinguishable from a reload that
 * found nothing to change. The UI recovered and the news did not.
 *
 * ## ⚠⚠ WHAT THIS GUARD CANNOT DO, AND THE TWO CONDITIONS FOR RE-ASKING
 *
 * **It counts annotations. It cannot read them.** `// void-safe:` is a CLAIM by
 * whoever wrote it, and nothing here checks that the named function actually
 * catches. An annotation on a function that throws downgrades a real defect to
 * a silent one **and looks like diligence** — which is strictly worse than the
 * bare `void` it replaced.
 *
 * The annotation earns its place for two smaller reasons: it forces the author
 * to NAME a guarantor, which is the reading that acquits a site rather than a
 * feeling about it, and it gives the next person somewhere specific to look.
 *
 * ⚠ **A stated limit nobody re-reads is not a limit**, so this one names its
 * trigger rather than hoping:
 *
 * 1. **RE-ASK WHEN A NAMED GUARANTOR IS EDITED.** This is the trigger to rely
 *    on, because it is a condition a person meets while working — you are in the
 *    function, and the annotation says something about it that may have just
 *    stopped being true.
 * 2. Re-ask if an unhandled rejection ever reaches a drafter from an annotated
 *    site. ⚠ **Do NOT rely on this one.** In a WebView an unhandled rejection is
 *    precisely the thing that reaches nobody; it is listed because it proves an
 *    annotation was wrong, not because anyone will observe it.
 *
 * ## Why two counters
 *
 * ⚠⚠ **An unverifiable claim must not be able to move a number that looks like
 * progress.** With one counter, annotating is the cheapest way to make it fall,
 * and the cheap path is the one taken under time pressure — which is how
 * `validateInventory` was defeated: not a wrong guard, a guard with a cheap path
 * available. Two ratchets remove the path rather than warning about it. Neither
 * may rise; neither may be lowered by asserting.
 *
 * ## What the guard CAN check, for free
 *
 * ⚠ The named guarantor must EXIST — be defined in the file or imported into it.
 * That does not verify the claim and cannot. It catches the likeliest way an
 * annotation rots, which is the guarantor being renamed or moved out from under
 * it, and it makes the naming load-bearing: a bare `// void-safe` has no symbol
 * to resolve and therefore cannot pass.
 */

/**
 * ⚠ May only go DOWN. A change that raises either fails by name.
 *
 * ⚠⚠ **43/0 became 30/13 on 2026-09-05, and the thirteen are ONE claim.** They
 * are every `void session.run(def)` — the command line, canvas gestures, the
 * activity bar, the panel toolbar, the graph rail, the start screen and six
 * panels. Not thirteen judgements: one guarantee, pointed at thirteen times.
 *
 * ⚠⚠ **And the annotated counter is only allowed to carry them because that
 * guarantee is GATED.** `session.run` was made non-rejecting at the door, and
 * `src/commands/sessionRunNeverRejects.test.ts` throws from the command, from
 * `onEcho`, from the history group and from the history mark, requiring it to
 * resolve in every case. Removing the door guard fails three of those by name.
 *
 * **That is the distinction this counter turns on.** Two counters guard against
 * annotating something UNVERIFIED; they were never meant to forbid annotating
 * something TESTED. Without that test file these thirteen would have to stay
 * bare, because the number would then be thirteen unbacked claims rather than
 * thirteen pointers — and the header above is explicit that this guard counts
 * annotations and cannot read them.
 *
 * ⚠ So the re-ask condition for these thirteen is concrete: **if
 * `sessionRunNeverRejects.test.ts` is deleted or weakened, they lose their
 * backing** — and that is a condition met by someone editing that file.
 *
 * ⚠⚠ **THE COUNT ROSE 30 → 73 WHEN THE WALKER WIDENED, and that was the
 * instrument rather than the code.** 30 was the line-initial subset; 73 is every
 * voided call. Nothing regressed on the day it changed, and a reader comparing
 * the two numbers across that commit is comparing two different questions.
 *
 * ⚠ 13 is unchanged across the widening, which was checked rather than assumed:
 * the wider pattern finds no additional annotated site.
 *
 * ## ⚠⚠ 13 → 14: A SECOND GUARANTOR, AND A SECOND BACKING FILE
 *
 * The fourteenth is `imageHost.ts`'s `void load(def)`, and it is NOT backed by
 * `sessionRunNeverRejects.test.ts` — it has its own file,
 * `imageHostNeverRejects.test.ts`, which is why the paragraph above says
 * *"these thirteen"* and this one had to be written rather than the number
 * quietly moved.
 *
 * ⚠ **Its re-ask condition is therefore its own**: if
 * `imageHostNeverRejects.test.ts` is deleted or weakened, THAT site loses its
 * backing while the other thirteen keep theirs. Two backings, two triggers.
 *
 * ⚠⚠ **And the alternative was rejected on this guard's own reasoning.** `load`
 * catches its whole body, so a trailing `.catch(() => {})` would satisfy the
 * OTHER counter — `handled` is a regex for `.catch(` — with a handler that can
 * essentially never fire. That is the header's *"looks like diligence"* defect
 * arriving from the other side: a counter satisfied by a gesture instead of by a
 * reading. **An annotation naming a test is the honest form, and it is the one
 * this file was built to accept.**
 */
/*
 * ⚠ 73 → 76 on 2026-10-13, then 76 → 64 on 2026-10-18: the vendored licence
 * module at amalgative-support b119fda brought three unannotated `void host.…`
 * calls, and the hub's c1980ed gave every host action a `.catch`, which took 12
 * off (measured by setting this to 0 and counting the list). The vendored
 * LicenseGate's two `void host.save(…)` still float; that is upstream's to settle.
 */
const UNCAUGHT = 64;
/**
 * ⚠ 14 → 15 on 2026-09-08: `ui/SettingsNotices.tsx` claims `settingsNoticeLine`.
 *
 * Raised deliberately rather than dodged. The alternative was a `.catch(() => {})`
 * on a function that cannot reject — which would have left BOTH numbers where
 * they were and satisfied the other counter with exactly the gesture the header
 * above rejects. **The claim is backed**: `settingsNotices.test.ts` asserts
 * `settingsNoticeLine` is TOTAL over all four notice kinds and that none of
 * them rejects, which is the "annotation naming a test" form this file says it
 * was built to accept.
 *
 * ⚠ The site exists because §11.1's settings notices had to move OUT of
 * `DrawingView` — they were silent on the start screen, in 3D and graph mode,
 * and on startup, all measured in the shipped app.
 *
 * ⚠⚠ **15 → 16 on 2026-09-10, and the BARE count went DOWN by one in the same
 * change.** `ActivityBar` ran commands in two places — the panel buttons bare,
 * `openLibrary` annotated — and the node graph's right-click door would have
 * been a third. They are now one `runCommand` helper, so there is one `void`
 * where there were two and one annotation instead of one annotation plus one
 * bare site.
 *
 * **The claim is backed by the test `openLibrary` already names**:
 * `sessionRunNeverRejects.test.ts`. ⛔ The dodge available here was to write the
 * guarantor in PROSE rather than in a `// void-safe:` token — which would have
 * left this number at 15 while the claim was made anyway, and this counter
 * exists to count claims.
 */
/**
 * ⚠ **16 → 17 on 2026-09-15: `MenuBar.tsx`'s `syncNativeMenu`**, the macOS menu
 * bar push.
 *
 * The claim is that the function resolves on EVERY path, and it is structural
 * rather than prose: both of its failure modes — subscribing to the menu event,
 * and `set_app_menu` itself — are inside `try`/`catch` in `nativeMenu.ts`,
 * because its whole contract is the fallback. A native menu that fails to build
 * must leave the in-window bar rendering rather than surface anything; there is
 * nothing for a caller to handle, which is exactly when an annotation is the
 * honest form.
 *
 * ⛔ The dodge available here was a `.catch(() => {})` on the call, which would
 * have moved the site into the HANDLED set and left both counters flat. It would
 * also have been dead code — the function cannot reject — and a counter that a
 * dead catch can move is not counting anything.
 */
/**
 * ⚠ **17 → 20 on 2026-09-23: §13.3's crash recovery.** Two in
 * `recovery/autosaveRuntime.ts` — the scheduler's `sync` and `tick`, fired from
 * subscriptions and a timer, each written once as a named door rather than at
 * the four places that use them — and one in `ui/RecoveryOffer.tsx`, the
 * dialog's Restore/Discard.
 *
 * **Both claims are backed by tests**: `autosave.test.ts` drives `tick`,
 * `sync` and `writeNow` with a store AND a serializer that throw and requires
 * each to resolve; `recoveryLifecycle.test.ts` requires `performRecoveryChoice`
 * to resolve when the store's read and discard both throw.
 *
 * ⛔ The dodge available was a `.catch(() => {})` at each call: dead code on a
 * function that cannot reject, and it would have left this number flat.
 *
 * ⚠ **20 → 21 the same day, at the merge with W2**: the browser's
 * copy-when-hidden trigger (`autosaveRuntime.ts`'s `onVisibility`, calling
 * `Autosaver.flush`). W2 had it as `void persist().catch(say)` in `App.tsx`;
 * in the one scheduler the catch lives INSIDE `flush`, which the same
 * never-rejects test in `autosave.test.ts` holds.
 *
 * ⚠ **21 → 22 on 2026-10-30** (`fix/099-dim-grips-highlight`): `hotGripInput.ts`'s
 * `answerHotGrip`, which runs the one-shot command a line typed at a hot grip
 * answers. The same guarantor as `submitLine.ts`'s own `session.run` beside it —
 * `CommandSession.run` catches everything, held by `sessionRunNeverRejects.test.ts`
 * — and a `.catch` there would be the dead code the note above refuses.
 */
/*
 * ⚠ 22 → 23 on 2026-10-31 (`feat/117-assistant-prefix`): `submitLine.ts`'s
 * `void askTheAssistant(…)`, the backtick line that asks the Assistant. It
 * RETURNS `session.run`'s promise and does only synchronous work before it, so
 * the guarantor is the one beside it — `sessionRunNeverRejects.test.ts`. The
 * panel's own call to the same function keeps its `.catch`, unchanged from the
 * `session.run(...).catch` it replaced.
 */
const ANNOTATED = 23;

interface Site {
  path: string;
  line: number;
  statement: string;
  annotation: string | null;
}

function walk(dir: URL): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }) as {
    name: string;
    isDirectory(): boolean;
  }[]) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const next = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
    if (entry.isDirectory()) out.push(...walk(next));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push({ path: next.pathname.replace(/.*\/src\//, "src/"), text: readFileSync(next, "utf8") });
    }
  }
  return out;
}

/**
 * ⚠⚠ **A STATEMENT WALKER, because a line-based grep is wrong in BOTH
 * directions and looks plausible either way.**
 *
 * Under-counts: `XrefsPanel`'s chain spans four lines, so a single-line search
 * for `void … .catch` never sees its `.finally` and never sees its absence of a
 * catch. Over-counts: `void a;` and `void _at;` are how this codebase suppresses
 * an unused variable — not promises at all, and 13 of them turned a first
 * measurement of 64 into 51.
 *
 * So the void'd expression must be a CALL, and the statement runs to its
 * terminating `;`.
 *
 * ## ⚠⚠ WIDENED 2026-09-05: A VOIDED CALL ANYWHERE ON THE LINE
 *
 * It used to match only a call that STARTED its line, and that made the number
 * beneath it a subset reading as a population. 45 sites are embedded —
 * `onClick={() => void host.openExternal(url)}` in the licensing dialogs,
 * `if (def) void session.run(def)` in `DrawingView.tsx`, `if (this.lastCommand
 * && !this.running) void this.run(...)` in `session.ts` — and none was visible.
 *
 * ⚠ **The counters therefore ROSE, 30 → 73, and that is the instrument
 * changing rather than the code.** Nothing regressed on the day this widened.
 * A reader meeting 73 after 30 must not read it as work undone.
 *
 * ## ⚠ Three things the widening forced, each of which was a defect first
 *
 * **Comments are stripped before sites are found.** Without it this guard reads
 * its own header as offences — `session.ts` and `driver.ts` both quote
 * `void session.run(def)` in prose. `noModuleScopeT.test.ts` has the same helper
 * and its note says *"Five instruments in this repo have been fooled by comments
 * in one day."*
 *
 * ⚠⚠ **But annotations are read from the RAW lines**, because `// void-safe:` is
 * itself a comment: stripping first and then looking for annotations would erase
 * every one of them and report thirteen backed sites as bare.
 *
 * ⚠⚠ **And a statement runs to its `;`, NOT to bracket depth zero.** Depth
 * returns to zero at the call's closing paren, before a chained
 * `.then(...).catch(...)` on the following lines. The first widened pass did
 * that and reported **4** sites with a catch where the narrow walker reported
 * **8** — and a widened pattern cannot find FEWER. That impossibility was the
 * tell; adjusting the constant to match would have produced a ratchet that
 * undercounted catches, overstating the problem in the direction that looks
 * like diligence.
 */
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p: string) => p + " ".repeat(m.length - p.length));

function sites(path: string, text: string): Site[] {
  const raw = text.split("\n");
  const lines = stripComments(text).split("\n");
  const out: Site[] = [];
  for (let i = 0; i < lines.length; i++) {
    const finder = /\bvoid\s+[A-Za-z_$][\w.$]*\s*\(/g;
    for (let m = finder.exec(lines[i]!); m; m = finder.exec(lines[i]!)) {
      let statement = lines[i]!.slice(m.index);
      let depth = 0;
      const tally = (t: string) => {
        for (const ch of t) {
          if ("([{".includes(ch)) depth++;
          else if (")]}".includes(ch)) depth--;
        }
      };
      tally(statement);
      for (let j = i + 1; j < lines.length && j < i + 40; j++) {
        if (depth <= 0 && /;\s*$/.test(lines[j - 1]!)) break;
        statement += `\n${lines[j]!}`;
        tally(lines[j]!);
      }
      // ⚠ RAW, not stripped: the annotation is a comment.
      const near = `${raw[i - 1] ?? ""}\n${raw[i]!}`;
      const found = /\/\/\s*void-safe:\s*([A-Za-z_$][\w.$]*)/.exec(near);
      out.push({ path, line: i + 1, statement, annotation: found ? found[1]! : null });
    }
  }
  return out;
}

const files = walk(new URL("../src/", import.meta.url));
const all = files.flatMap((f) => sites(f.path, f.text));
const handled = (s: Site) => /\.catch\s*\(/.test(s.statement);
const uncaught = all.filter((s) => !handled(s) && !s.annotation);
const annotated = all.filter((s) => !handled(s) && s.annotation);

describe("⚠⚠ a voided promise carries its own errors", () => {
  it(`no more than ${UNCAUGHT} sites float without a catch or an annotation`, () => {
    const listed = uncaught.map((s) => `${s.path}:${s.line}`).sort();
    expect(
      listed.length,
      `these float with no handler and no claim:\n  ${listed.join("\n  ")}`,
    ).toBeLessThanOrEqual(UNCAUGHT);
  });

  it(`no more than ${ANNOTATED} sites rely on a \`void-safe\` claim`, () => {
    /**
     * ⚠ This ratchet exists so the OTHER one cannot be lowered by asserting.
     * Raising it is a deliberate act: you are adding a claim the suite cannot
     * check, and the number is where that shows up.
     */
    const listed = annotated.map((s) => `${s.path}:${s.line} claims ${s.annotation}`).sort();
    expect(
      listed.length,
      `these are unverified claims, not checks:\n  ${listed.join("\n  ")}`,
    ).toBeLessThanOrEqual(ANNOTATED);
  });

  it("⚠ every `void-safe` names a guarantor that exists in its file", () => {
    /**
     * The one thing checkable for free. It does NOT verify that the named
     * function catches — nothing can — but a name that no longer resolves is
     * the likeliest way this rots, and it is exactly the case where the
     * annotation is most likely to have stopped being true.
     */
    const dangling: string[] = [];
    for (const s of annotated) {
      const text = files.find((f) => f.path === s.path)?.text ?? "";
      const named = s.annotation!;
      const root = named.split(".")[0]!;
      const defined = new RegExp(`\\b(function|const|let|class)\\s+${root}\\b`).test(text);
      const imported = new RegExp(`\\b${root}\\b[^\\n]*\\bfrom\\s+["']`).test(text)
        || new RegExp(`import[^;]*\\b${root}\\b`).test(text);
      if (!defined && !imported) dangling.push(`${s.path}:${s.line} names ${named}`);
    }
    expect(dangling, "a void-safe annotation names something not in scope").toEqual([]);
  });

  it("⚠ the counts above are the real population, not a grep's guess", () => {
    // A sanity floor. If the walker ever matches nothing, both ratchets pass
    // vacuously and the guard reports success for having stopped working —
    // which is the `i18n/`-skipping failure that made the orphan sweep unable
    // to fail for twelve keys.
    expect(all.length).toBeGreaterThan(40);
  });
});
