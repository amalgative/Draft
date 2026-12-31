import { describe, expect, it } from "vitest";
import { registry } from "./registry";

/**
 * ⚠⚠ **EVERY "do X with COMMAND" A DRAFTER READS NAMES A COMMAND THAT EXISTS.**
 *
 * This is the seventh sweep-that-became-a-gate, and it is here because the trap bit
 * TWICE in one session:
 *
 * 1. §18.5's branch-collision notice said *"rename it with VBRANCH to publish it"* —
 *    `VBRANCH` is **New Branch**, it forks rather than renames, and **this app has no
 *    branch rename at all**. Following the advice published nothing.
 * 2. `profileRefusal` said *"an open polyline. Close it with PEDIT"* — and **`PEDIT`
 *    is not a command in this app**, measured against `registry.all()` rather than
 *    against a regex over `aliases:` arrays, which misses the ones registered
 *    dynamically.
 *
 * ⚠ **No test could see either.** A notice is a string: the code is right, the string
 * is built exactly as intended, and every assertion about it passes. This is the same
 * class as the author tag that only driving the app could find — **a notice is a
 * PRODUCER and its output is an INSTRUCTION**, so this repo's standing question *has
 * anybody opened what it writes?* becomes *has anybody DONE what it says?*
 *
 * ⚠ **Instruction-shaped only, deliberately.** Matching every ALL-CAPS token would
 * flag emphasis (`the entities are SELECTED`), file formats (`DXF`, `R12`) and
 * interpolated identifiers. `with|use|run|try|press` + CAPS is what an instruction
 * looks like, and it is what both defects looked like.
 *
 * ⚠ **Comments are stripped first.** Without that, a ⚠ note quoting the wording it
 * replaced fails the gate it exists to pass — measured, on `draftTransport.ts`.
 */

const VERB_THEN_COMMAND = /\b(?:with|use|Use|run|Run|try|Try|press|Press)\s+([A-Z][A-Z0-9]{2,})\b/g;

/**
 * Words that are instruction-shaped and are NOT commands, with the reason.
 *
 * ⚠ **Each is here because it names something a drafter types that is not a command**
 * — a selection keyword, a key, or a system variable. Kept short on purpose: a long
 * one would mean the pattern is wrong rather than that the exceptions are real.
 */
const NOT_COMMANDS: Record<string, string> = {
  ALL: "a selection keyword, answered at a prompt",
  HPGAPTOL: "a hatch system variable, set by HATCH's own prompt",
  /**
   * ⚠⚠ A DATA FORMAT, and the sentence carrying it is not read by a drafter at
   * all: `assistant/localAsk.ts` builds §7.3's system prompt, which is English
   * sent to a language MODEL. **The guard is right that "Answer ONLY with JSON"
   * looks like an instruction naming a command — it is an instruction, to a
   * machine, and the thing it names is a format.**
   */
  JSON: "a data format, in a prompt addressed to a model rather than to a person",
  /**
   * ⚠⚠ Part of a STEP entity's own `description` attribute, written verbatim
   * because that is what real files carry: `stepExport.ts` emits
   * `REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and
   * UNCERTAINTY')`, which is the string the reference kernel writes and which no
   * drafter ever reads. **The guard is right that `with UNIT` is
   * instruction-shaped** — it is a field in a file format, exactly as JSON above is.
   *
   * ⚠ It excuses the token `UNIT` alone. `UNITS` is a real command and is
   * matched whole, so this does not hide an instruction naming it.
   */
  UNIT: "a word inside a STEP entity's description, read by machines rather than by a person",
};

/**
 * Every source file, read through Vite rather than `node:fs`.
 *
 * ⚠⚠ **A `node:` import would break `npm run build`** — `tsconfig.json` is a DOM app
 * config over `include: ["src"]` with no `@types/node`, so `tsc` typechecks this file
 * and cannot resolve `node:fs`. `versionDrift.test.ts` suppresses that with a
 * documented `@ts-expect-error`; this needs no suppression at all, because
 * `import.meta.glob` is Vite's own and is typed. **Measured the hard way**: the first
 * version of this file imported `node:fs`, the suite passed, and the BUILD failed —
 * which is this repo's trap list, walked into by the session that had just read it.
 */
const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Every literal a drafter could read, with comments removed. */
function proseLiterals(src: string): string[] {
  const noComments = src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
  const out: string[] = [];
  for (const m of noComments.matchAll(/`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"/g)) {
    // Prose, not an identifier or a key: it has a lowercase word followed by a space.
    if (/[a-z]{3,}\s/.test(m[0])) out.push(m[0]);
  }
  return out;
}

/** Non-test sources only — a test quoting old wording is not an instruction. */
const sourceFiles = (): [string, string][] =>
  Object.entries(SOURCES).filter(([p]) => !p.includes(".test."));

describe("⚠⚠ an instruction a drafter reads names a command that EXISTS", () => {
  /** ids, aliases and titles — everything `registry.search` will answer to. */
  const known = new Set<string>();
  for (const c of registry.all()) {
    known.add(c.id.toUpperCase());
    known.add((c.title ?? "").toUpperCase().replace(/\s+/g, ""));
    for (const a of c.aliases ?? []) known.add(a.toUpperCase());
  }

  const offenders: string[] = [];
  for (const [file, text] of sourceFiles()) {
    for (const lit of proseLiterals(text)) {
      for (const m of lit.matchAll(VERB_THEN_COMMAND)) {
        const tok = m[1]!;
        if (known.has(tok) || tok in NOT_COMMANDS) continue;
        offenders.push(`${file}: "…${m[0]}…"`);
      }
    }
  }

  it("names no command the registry does not have", () => {
    expect(offenders, "an instruction naming a command this app does not have").toEqual([]);
  });

  /**
   * ⚠ **The vacuity guard, and it has teeth.** A regex that stopped matching — a
   * re-wrap, a changed verb, a scan that silently reads nothing — would make the test
   * above pass by finding nothing at all, which is the failure mode every sweep in
   * this repo has had at least once.
   */
  it("⚠ the sweep is actually reading something", () => {
    const files = sourceFiles();
    expect(files.length, "no source files scanned").toBeGreaterThan(200);
    const instructions = files.flatMap(([, text]) =>
      proseLiterals(text).flatMap((l) => [...l.matchAll(VERB_THEN_COMMAND)]),
    );
    expect(instructions.length, "the pattern matched nothing anywhere").toBeGreaterThan(15);
    /**
     * ⚠ Exact rather than `> 0`, and it earns that by being annoying: this repo
     * has had the count move 228 → 230 with nothing noticing. Adding a command
     * has to be admitted here.
     *
     * 230 → 231 on 2026-08-11: `WORKFOLDER` (`settings.workfolder`), §13's
     * working folder — the one a file chooser starts in, which outlasts a
     * session.
     * 231 → 233, same day: `SAVETEMPLATE` and `TEMPLATE` (`file.saveTemplate`,
     * `file.template`) — §13's `.amdt`, a drawing to start FROM.
     * 234 → 235: `NEW` (`file.new`), §13's New Drawing window.
     * +1 again: `VOPEN` (`file.openVersion`), §18's open-at-a-version.
     * ⚠ The running totals above are this BRANCH's; a branch carrying
     * `ZOOMSPEED` as well is one higher throughout. What matters is that each
     * addition is named, not that the arithmetic reads continuously.
     * ⚠ On a branch that ALSO carries `ZOOMSPEED` the total is one higher again;
     * this pin is per-branch until the lot lands on `main`, which is exactly the
     * kind of drift it exists to make loud rather than silent.
     * 236 → 237: `TEMPLATEFOLDER` (`settings.templatesFolder`) — where §13's
     * templates live, beside `WORKFOLDER` and separate from it because a
     * template outlives the project a working folder points at.
     * 237 → 238: `WSRESET` (`settings.wsreset`) — §11.7's RECOVERY path. A
     * persisted layout that cannot be applied made every docking command fail
     * on every launch with no way out from inside the app; this is the way out.
     * 238 → 241: §6.11's DRAW ORDER, three of them —
     * `modify.draworder` with the conventional four options, plus `modify.bringtofront`
     * and `modify.sendtoback` for the two that need no reference object. Three
     * rather than one because those two are what a drafter actually reaches for
     * and making them ask "above what?" would be a prompt with one answer.
     * ⚠ The commands are the SMALLER half of that feature: the order they write
     * is what the screen, the plot, the picker and `serialize` had each been
     * answering differently — see `drawOrderAgrees.test.ts`.
     */
    expect(
      registry.all().length,
      "the registered command count moved — if you added one, say so here",
      // 2026-12-14, Track 2: 372 -> 376. SURFREBUILD (`draw3d.surfrebuild`, `srebuild`),
      // SURFEXTRACTISO (`draw3d.surfextractiso`, `sextractiso`), SURFUNTRIM (`draw3d.surfuntrim`, `suntrim`),
      // and SURFBLEND (`draw3d.surfblend`, `sblend`).
      // 2026-12-14, Track 1: 371 -> 372. AUTOCONSTRAIN (`modify.autoconstrain`, `aconstrain`).
      // 2026-12-14, Option 3: 360 -> 371. 11 1-click 2D constraint ribbon buttons
      // (`modify.gccoincident`..`modify.dcangle`) in Modify -> Constraints.
      // 2026-12-14, Option 2: 357 -> 360. NURBS surface editing & network:
      // SURFSPLIT (`ssplit`), SURFNETWORK (`snetwork`/`gordon`), SURFCVEDIT (`scvedit`).
      // 2026-12-14, Phase 4: 355 -> 357. NURBS B-rep intersection and trimming:
      // SURFINTERSECT (`sintersect`), SURFTRIM (`strim`).
      // 2026-12-13, Phase 3: 347 -> 355. NURBS surface modeling commands:
      // SURFEXTRUDE, SURFREVOLVE, SURFLOFT, SURFSWEEP, SURFPATCH, SURFOFFSET,
      // THICKEN, SURFSCULPT.
      // 2026-12-13, Phase 2: 345 -> 347. GEOCONSTRAINT (`modify.geoconstraint`,
      // aliases `geoconstraint`, `gc`, `constraint`) and DIMCONSTRAINT
      // (`modify.dimconstraint`, aliases `dimconstraint`, `dc`).
      // 2026-10-31, on `fix/125-theme-and-statusbar`: 344 -> 345. THEME, the
      // drafter's theme (Dark / Light / OLED / System).
      // 2026-10-31, on `fix/111-bar-menu-drag`: 343 -> 344. PROPBARSIZE
      // (`settings.propbarsize`, alias `pbsize`), the properties bar's Small /
      // Medium / Large, mirroring RIBBONICONS.
      // 2026-10-13, on `feat/066-help-github`: 342 -> 343. Help ▸ Open an Issue
      // on GitHub… (`help.github`, alias `github`), the module's pre-filled public
      // issue, beside Report an Issue… and only for a build with a public
      // repository. No shorthand: `github` is the word itself.
      // 2026-10-07, on `feat/066-quick-bar-followups`: 341 -> 342. CPLOTSTYLE
      // (`style.cplotstyle`, alias `cplotstyle`), the typed door to the current
      // plot style the quick bar sets (spec.md §11.6c). No shorthand.
      // 2026-10-06, on `feat/066-publish`: 340 -> 341. PUBLISH (`layout.publish`,
      // alias `publish`), the batch window across drawings. The alias LEFT PLOT,
      // which kept `plot` and `print`; no shorthand either side.
      // 2026-10-06: 339 -> 340. Paper space's Sheet panel (`panel.sheet`,
      // generated from the new `ACTIVITY_PANELS` entry, aliased `sheetpanel`).
      // No shorthand. MVIEW gained its Fit/2/3/4 presets as KEYWORDS, not ids.
      // 2026-10-03, at the MERGE of `main` into `feat/066-solid-chamfer`: 338 -> 339.
      // Both branches wrote 337 -> 338 and the identical lines merged silently;
      // re-derived from `registry.all().length` after the merge.
      // 2026-10-03: 337 -> 338. IMPORT INTO DRAWING (`file.importInto`, alias
      // `importinto`): the merge IMPORT did with a drawing open, moved to its
      // own command when IMPORT began always opening a new tab. No shorthand.
      // 2026-10-02: 336 -> 337. §8's PARAM (`system.param`, alias `param`),
      // Add and Remove of a system's parameters. No shorthand.
      // 2026-10-02: 332 -> 336. *System Definition Spec* §3.3 and §6: FLEX
      // (`system.flex`), NAMEDCONFIG (`system.namedConfig`), FLEXTEST
      // (`system.flexTest`) and `panel.parameters` (generated from the new
      // Parameters panel, aliased `parameterspanel`). No shorthand.
      // 2026-10-02: 330 -> 332, at the MERGE of the `.amsys` document kind
      // (spec §2): `file.newSystem` (NEWSYSTEM) and `file.systemProps` (SYSPROPS,
      // aliased `sysprops` and `systemprops`). Its branch measured 328 -> 330
      // from the same base as materials, so the merged tree is 332.
      // 2026-10-02: 328 -> 330, at the MERGE onto 0.6.6. `docs/internal/MATERIALS_SCOPE.md`
      // §9: `panel.materials` (generated from the new Materials panel, aliased
      // `materialspanel` and `materials`) and `material.assign` (MATERIALASSIGN).
      // The branch measured 327 -> 329 on 2026-09-24; GRIPCOLOR landed on main
      // meanwhile (327 -> 328), so the merged tree is 330.
      // 2026-09-10: 314 -> 315. `panel.nodegraph` — §17.7's graph gained a DOCK
      // beside its floating window (requested), so it left `WINDOW_NOT_PANEL` and
      // `panelCommands` generates a command for it like every other panel. ⚠ The
      // PANEL counts did not move: `nodegraph` was already in `ACTIVITY_PANELS`
      // at stage `shipped`, and docking changes how its door works, not what it
      // is.
      // 2026-09-07: 313 -> 314. `annotate.field` — the half of §8.2 that had no
      // command at all. ⚠ Until it existed, the ONLY way a field could get into
      // a Draft drawing was to import somebody else's DXF: the model, the
      // evaluator, the triggers and UPDATEFIELD all shipped first, so fields
      // could be maintained and not authored.
      // 2026-09-07: 312 -> 313. `modify.updatefield` — the explicit half of
      // §8.2's field trigger. ⚠ It exists BECAUSE the date is excluded from the
      // automatic pass: without an explicit verb a date field could never be
      // brought up to date at all. Beside EDIT TEXT, and undoable.
      // 2026-09-07: 311 -> 312. `help.reference` — the command reference,
      // GENERATED from the registry. ⚠ It is grouped by `helpGroups.ts`, whose
      // guard asserts every command reaches exactly one group: without that, the
      // reference would have claimed "311 commands in 5 categories" while 73 of
      // them — all the settings, the import/export formats — were in none.
      // 2026-09-07: 310 -> 311. §14.6's `file.package` — the drawing and the
      // files it depends on, in one archive. ⚠ It comes off the absent list as
      // ETRANSMIT, which stays as an ALIAS: this is the REVERSE of the SPELL
      // case, where the conventional name promised a dialog Draft does not have. Here
      // Draft does what ETRANSMIT does and only the name differs, so the reflex
      // of twenty years reaches the right command instead of a surprise.
      // 2026-08-18: 241 -> 248. The Help menu's six commands — help.eula,
      // help.about, help.acknowledgements, help.report, help.feature,
      // help.support, help.docs. Draft had no Help menu before the licence gate.
      // 2026-08-18: 248 -> 247. `panel.nodegraph` is no longer registered —
      // it is `stage: "planned"`, and a panel hidden on this channel must not
      // leave a typeable command behind. It returns in a dev build.
      // 2026-08-19: 247 -> 249. `updates.md` §5.1's two — `help.updates`
      // (Check for Updates…, which answers either way) and `settings.autoupdate`
      // (the silent check's switch). ⚠ The switch is a command rather than a
      // `DRAFTING_TOGGLES` row on purpose: that table is §2.3's drafting MODES
      // and `toggleCommands.test.ts` requires a status-bar indicator for every
      // row in it. A preference about network polling is not a mode and must not
      // hold permanent chrome.
      // 2026-08-19: 249 -> 251. §7.4a's block editor — `block.edit` (BEDIT)
      // opens a definition in its own tab and `block.close` (BCLOSE) writes it
      // back. ⚠ BEDIT is also the REDEFINITION surface `BLOCK` has been
      // refusing since it shipped: its validator turns away a name already in
      // use with "redefining an existing block is not supported yet", and its
      // own comment says the operation is legitimate but the surface is not
      // built. It is now.
      // 2026-08-19: 251 -> 252. `file.close` (CLOSE). ⚠ It exists because the
      // tab's ✕ now REFUSES to close a drawing with unsaved changes, and a
      // refusal with no way out is the trap `commitBlockEdit` names in its own
      // comment. CLOSE asks first and then discards — the deliberate gesture
      // the ✕ is not. Found by use: the ✕ used to destroy a dirty, never-saved
      // drawing without asking anything.
      // 2026-08-19: 252 -> 253. `file.quit` (QUIT/EXIT). ⚠ Same shape one level
      // up: closing the WINDOW is now refused while any drawing has unsaved
      // work, and a refused window with no way out would leave a drafter unable
      // to shut the program down at all. Nothing had intercepted that gesture —
      // no `beforeunload`, no `onCloseRequested` — so every open drawing went
      // at once, silently.
      // 2026-08-19: 253 -> 252. `settings.rightclick` (RIGHTCLICK) REMOVED.
      // ⚠ The ruling: right-click is answered per SURFACE, not by one global
      // mode. The canvas defaulted to Enter, so it replied with nothing a
      // drafter could SEE while every panel beside it opened a real menu —
      // "right click should be panel specific. currently there is nothing."
      // The canvas builds its own menu now, and Enter survives as that menu's
      // FIRST item while a command runs, which was the condition on removing
      // the mode at all.
      // ⚠ 2026-08-20: +4 for the document TAB menu — `file.closeOthers`,
      // `file.closeAll`, `file.copyPath` and `file.reveal`. The right-click
      // ruling finished on the tabs and the status bar.
      // ⚠ 2026-08-20: 256 -> 257. `settings.snapcolor` (SNAPCOLOR) ADDED, on
      // request — the snap marker's colour had no setting at all, so a
      // drafter working over amber-heavy geometry could not move it off the one
      // colour the theme picked. Every settings row must name a command (§11.1),
      // which is what makes the new swatch a VIEW rather than a second form.
      // ⚠ 2026-08-20: 257 -> 258. `settings.language` (LANGUAGE) ADDED — a
      // language toggle was requested, and §11.1 requires the surface to have a
      // command. ⚠⚠ It changes what the app SAYS, never what a drafter TYPES:
      // command names and aliases are English in every language, because they
      // are the API that scripts and keybinds depend on.
      // ⚠ 2026-08-30: 258 -> 261. §6.12's ID and MASSPROP and §5.12's BOUNDARY,
      // the first three commands taken off `COMMAND_REGISTER.html`'s list of
      // what a working drafter coming from other CAD programs would miss. All
      // three are wrappers over machinery that already shipped and none adds an
      // entity type: BOUNDARY
      // asks §7.6's `regionAt` — the same search HATCH and PRESSPULL ask, so
      // there is no second opinion about what a room is; MASSPROP integrates
      // `solidFacesOf`; ID is `getPoint` read in the current UCS. ⚠ MASSPROP
      // reports VOLUME and never mass, because Draft has no density anywhere
      // and a mass equal to the volume invites a drafter to believe a material
      // was accounted for (spec.md §6.12).
      // ⚠ 2026-08-30: 261 -> 263. §6.15's COPYCLIP and PASTECLIP. Draft has had
      // multi-drawing tabs since §9's spaces and no way to move geometry between
      // them; no planning document recorded the gap, which is why it survived.
      // ⚠⚠ PASTECLIP re-mints every incoming id ALWAYS — copy-and-paste inside
      // ONE drawing is the commonest use, and there the ids are the ones already
      // present. On a name collision the TARGET's definition wins and the
      // adoption is REPORTED, which is the one thing about the conventional paste
      // worth changing (by ruling, spec.md §6.15).
      // ⚠ 2026-08-30: 263 -> 264. §3.6's SELECT. Every typed selection option
      // has been reachable since §3.4 and only from INSIDE a command already
      // asking for a set — so §4.1's noun-verb, the paradigm the spec lists
      // first, had no typed route at all and nothing driving the app could
      // exercise it. Recorded in the C.0 audit and open until now.
      // ⚠ 2026-08-30: 264 -> 266. §8.13's CENTERMARK and CENTERLINE, the last
      // pair the register verdicts as a GAP rather than "worth having". Both are
      // a KIND OF DIMENSION rather than an entity type, which is §8.11's leader
      // decision taken again — so the style, associativity, the renderer, the
      // plot, the DXF export, properties and grips needed nothing.
      // ⚠ 2026-08-31, later: 267 -> 268. §16.5's 3DWINDOW, which exists because
      // `3D` was moved to the pane's 2D/3D mode and the floating corner window
      // would otherwise have been reachable only from a menu — §11.1's first
      // rule is that every executable action has a command id.
      // ⚠ 2026-08-31: 268 -> 267. §7.5a's LIBRARY came in (+1) and §11.8's
      // TOOLPALETTE was retired (-1) — the tool palette panel was replaced with
      // the block-library manager, so the command went with its only surface.
      // ⚠ 2026-09-04: 296 -> 297. REGION, §5.14's closed AREA — requested
      //   over recording it as refused. The command is the creation DOOR and
      //   needs no boolean engine; UNION/SUBTRACT/INTERSECT are the other half
      //   and are with the geometry-kernel session, since Draft has no 2D area
      //   boolean of any kind.
      // ⚠ 2026-09-03: 295 -> 296. DIMJOGGED, §8.15's jogged radius — for a curve
      //   whose centre is off the sheet. Requested directly. ⚠ The
      //   register listed it as absent, a session read that and started building,
      //   was told it was ruled out the day before, and then that was reversed — so
      //   this row exists and the register's own gap table was right by accident.
      // ⚠ 2026-09-03: 294 -> 295. DIMARC, §8.14's arc length — how far it is
      //   ALONG a curved wall rather than across it. Off the register's absent
      //   list, and small because the picture was already written: it draws
      //   exactly like an angular dimension and measures like a linear one.
      // ⚠ 2026-09-02: 293 -> 294. SKETCHMAX, §5.15's vertex budget, which was
      //   a bare constant with a comment arguing it should never be a setting.
      //   It was asked whether it was adjustable, and the argument did not survive
      //   the question: the cap never REFUSES, so raising it risks nothing.
      // ⚠ 2026-09-02: 291 -> 293 for the gap list's batch 3 — MASK (§7.6a,
      //   aliased WIPEOUT) and SKETCH (§5.15). SETVAR was the third name on
      //   that batch and is NOT here: it was refused, and the register's own
      //   Skip row had said so since it opened — §0.1 strikes the interface.
      // ⚠ 2026-09-02: 288 -> 291 for the gap list's batch 2 — CUTCLIP,
      //   PASTEBLOCK and REVCLOUD, all three over machinery that already ships.
      // ⚠ 2026-09-02: 284 -> 288 for §7.1's layer VISIBILITY batch — LAYOFF,
      //   LAYON, LAYISO and LAYFRZ, the first four off the register's list of
      //   commands a drafter would reach for and Draft did not have.
      // ⚠ 2026-09-02: 283 -> 284 for NODEPICK, §17's way IN — the first node that
      //   READS the drawing instead of making geometry out of numbers.
      // ⚠ 2026-09-01: 270 -> 274 -> 283. §17.7's five gestures replaced the ONE
      // keyword command added hours earlier — NODEADD, NODECONNECT, NODESET,
      // NODEDELETE and NODELIST. A keyword is not an id, and §17.7 wants each
      // gesture separately typeable and reachable through the registry.
      // ⚠ 2026-09-06: 304 -> 305. AIKEY (`settings.aikey`, alias `apikey`),
      // §7.3's key entry — the command that finally gave `secrets_load` and
      // `secrets_save` a caller, years after they were written.
      // ⚠ 2026-09-07: 309 -> 310. §358's SPELLCHECK, which switches the WEBVIEW's
      // own checker on — Draft ships no dictionary and runs no checker of its own.
      // ⚠⚠ It is NOT a `DRAFTING_TOGGLES` row: that table is the status bar's and
      // every entry is a drafting MODE. `SPELL` is deliberately NOT an alias —
      // by ruling — because the reflex behind it is "check my drawing NOW" and
      // a toggle can do the opposite, silently.
      // ⚠ 2026-09-17: 317 -> 318. §11.6's PROPBARDOCK (`settings.propbardock`,
      // aliases `propbardock` and `pbdock`), which edge the properties bar sits
      // on. The LAST genuinely-open item on SCOPE_1_0 §3.
      // ⚠⚠ §11.6 called docking "a dockview arrangement" and it is NOT one — the
      // bar renders in one of four SLOTS in the shell exactly as the ribbon does.
      // The note named the wrong mechanism, which is what made it look larger.
      // ⚠ Showing the bar when it was hidden is RIBBONDOCK's rule, reused:
      // docking a surface a drafter cannot see is a setting with no visible
      // effect. A mutation removing it kills one test here.
      // ⚠ 2026-09-17: 316 -> 317. §5.9's HPXLINE (`annotate.hpxline`), whether
      // construction lines bound a hatch. It sits beside HPGAPTOL because they
      // are two knobs on the same pick-point search, and it is a command for the
      // same reason: the setting would otherwise be unreachable.
      // ⚠⚠ It defaults OFF, which is NOT the more correct answer — §7.6 says
      // everything visible contributes and other CAD programs treat an xline as a
      // boundary.
      // OFF by ruling, on the ground that drafters use construction lines as
      // scaffolding and this changes what EXISTING drawings do.
      // ⚠ 2026-10-03: 337 -> 338. §16.13's CHAMFER on a solid (`draw3d.chamfer`),
      // aliased `chamfersolid` and `chamfer3d`. ⚠ NOT aliased `chamfer` — the 2D
      // corner command owns that name, as FILLET's pair already does.
      // ⚠ 2026-10-02: 328 -> 330. The `.amsys` document kind's NEWSYSTEM
      // (`file.newSystem`) and SYSPROPS (`file.systemProps`), aliases `newsystem`,
      // `sysprops` and `systemprops`, no shorthand.
      // ⚠ 2026-09-29: 327 -> 328. §6.11's GRIPCOLOR (`settings.gripcolor`,
      // aliases `gripcolor`/`gripcolour`, no shorthand) — the grip, hot-grip and
      // hover-ring colours, split off the accent and danger at the owner's ask.
      // ⚠ 2026-09-23: 326 -> 327. CAM's PROFILESVG (`cam.profilesvg`, alias
      // `profilesvg` and no shorthand) — PROFILEOUT's cut written as SVG for
      // laser software, at real size with true arcs. Also EXPORT's
      // "Laser profiles (SVG)" row.
      // ⚠ 2026-09-23: 324 -> 326. §13.3's crash recovery: AUTOSAVE
      // (`settings.autosave`, the recovery-copy switch) and SAVETIME
      // (`settings.savetime`, its interval in minutes — the conventional name). Both
      // are settings rows too, and neither has a shorthand.
      // ⚠ 2026-09-23: 323 -> 324. CAM slices S2 and S3's PROFILEOUT
      // (`cam.profileout`, alias `profileout` and no shorthand) — a laser cut
      // file from a selection, gaps healed within a stated tolerance and every
      // bridge reported. Also reachable as EXPORT's "Laser profiles" row.
      // ⚠ 2026-09-23: 322 -> 323. §17.6's COMPPARAM (`block.compparam`), which
      // names a component's parameters, shows or hides them, and gives a number
      // a range — `.amsys` §3.1's `name`, `visible` and `range`, first slice.
      // ⚠ 2026-09-23: 321 -> 322. CAM slice S1's PROFILECHECK
      // (`cam.profilecheck`, alias `profilecheck` and no shorthand), the first
      // command in the `cam.` namespace — an inquiry that says whether a
      // selection will cut, and what it did not examine.
      // ⚠ 2026-09-19: 320 -> 321. §13.2's STEPOUT (`file.stepout`, aliases
      // `stepout`, `stpout` and `stepexport`), which writes ISO 10303-21 text.
      // Draft could already READ a STEP file; this is the other direction, and
      // the two halves share no code at all.
      // ⛔⛔ It writes a WIREFRAME — curves and points in a GEOMETRIC_CURVE_SET —
      // and NO solids. A MANIFOLD_SOLID_BREP with an inconsistent face sense
      // opens: it draws, it measures, and its volume is wrong, with nobody
      // downstream able to catch it. The export says so on every run.
      // ⚠ 2026-09-18: 318 -> 319. §13.2's 3DMOUT (`file.threedmout`, aliases
      // `3dmout` and `3dm`), which writes a `.3dm` model. Draft could already
      // READ one; this is the other direction.
      // ⚠ The id is `threedmout` rather than `3dmout` because it is also a
      // catalogue key (`cmd.file.threedmout.title`). The ALIASES carry the
      // format's real name, which is what a drafter types.
      // ⚠⚠ The writer is narrow and EXACT rather than broad: curves, points and
      // layers go out as themselves, solids as meshes, and everything Draft
      // cannot map is named in the loss report under Draft's own type name.
      // ⚠ 2026-09-11: 315 -> 316. §11.6's HATCHIMPORT (`annotate.hatchimport`,
      // alias `hpi` — `hi` is `view.hide` and `he`/`hedit` are HATCHEDIT's).
      // The name was chosen over PATIMPORT and PATTERNIMPORT: it names the noun a
      // drafter is thinking about and sorts beside HATCH and HATCHEDIT, so
      // somebody who knows the hatch commands finds it without being told.
      // ⚠⚠ It prompts for the file's UNITS because nothing inside a `.pat` says
      // which — acad.pat is inches and acadiso.pat millimetres, and the reference
      // application decides from the filename. Guessing is how the shipped
      // library came to be 25.4x wrong on an inch drawing.
      // ⚠ 2026-09-07: 308 -> 309. §6.10's QDIM, the tenth dimension command
      // and the last name on the absent list's dimension row.
      // ⚠ 2026-09-07: 307 -> 308. §7.3's assistant PANEL, whose command
      // `panelCommands` generates from the §11.4 inventory — a panel is a
      // command here, so adding one to the table adds one to this count.
      // ⚠ 2026-09-06: 306 -> 307. ASSISTANT (`settings.assistant`, alias `AI`),
      // §7.3's report of what the assistant can and cannot do today.
      // ⚠ 2026-09-06: 303 -> 304. AIACCESS (`settings.aiaccess`), consent for a
      //   bridge client to read a drawing, and the record of what it read.
      // ⚠ 2026-09-06: 302 -> 303. PLUGINS (`settings.plugins`), the folder Draft
      //   loads plugins from — Phase 6's plugin slice, discovery only.
      // ⚠ 2026-09-06: 298 -> 299. MCPBRIDGE (`settings.mcpbridge`), the switch
      //   that lets an AI client drive Draft (`plan.md` Phase 6).
      // ⚠ 2026-09-04: 297 -> 298. §16.13's FILLET on a solid (`draw3d.fillet`),
      // aliased `filletsolid` and `fillet3d`. ⚠ NOT aliased `fillet` — the 2D
      // corner command owns that name and both are correctly called FILLET.
      // It refuses more of Draft's solid kinds than it rounds: five of twelve.
      // ⚠ 2026-09-01: 268 -> 269. §16.3's DYNUCS (`UCSDETECT`), the toggle for
      // Dynamic UCS on F6. It is a SETTING command like ORTHO and OSNAP rather
      // than an action, and it exists as a command for §11.1's first rule: the
      // F-key routes through the registry so the key, the status bar chip and
      // the typed name are one path.
      // Previously 2026-08-30: 266 -> 267,
      // §13.2's DXFVERSION, which is how R12 comes
      // back now that export writes R2000 by default. A setting rather than a
      // prompt on every save: which release a drafter needs is a property of who
      // they exchange files WITH, not of the drawing in front of them.
      // ⚠ 2026-12-15: 376 -> 398 across 0.7.0 Milestones 1A–4 (`PLYOUT`,
      // `GLBOUT`, `PDFIMPORT`, `IFCBROWSER`, `SATOUT`, `SHELL`, `DRAFTFACE`,
      // `SURFLOFTGUIDE`, `SUBDBOX`, `SUBDEDIT`, `SUBDTONURBS`, `FEATURETREE`,
      // `VIEWBASE`, `SECTIONVIEW`, `DETAILVIEW`, `BOMSCHEDULE`, `TABLECSV`,
      // `MLEADERSTYLE`, `SHEETSET`, `IGESOUT`, `3MFOUT`, `LIGHTING`).
      // ⚠ 2026-12-17: 412 -> 414 (GRIPSIZE, SNAPSIZE) -> 415 (panel.collab) -> 417 (RENDER, REFPLANE) -> 421 (GRIPSTYLE, GRIPWIDTH, PAPERSIZE, MATERIALSFOLDER) -> 425 (PUBLISHREDLINE, PULLREDLINE, IMPORTMARKUPS, SEQSYNC) -> 427 (CONSTRAINTBAR, TABLEUPDATE) -> 428 (VIEWUPDATE) -> 432 (GCODEOUT, LANGPACK, UNITSYSTEM, SETUP) -> 434 (POCKETOUT, CAMPREVIEW) -> 437 (DRILLOUT, CAMPOST, CAMTOOL) -> 438 (WORKMODE) -> 439 (NEWBIM) -> 470 (31 BIM workspace commands) -> 476 (6 Phase 4 BIM interop/view/clash/DWG commands) -> 483 (7 Phase 5 Spec Builder, Keynote & Project Manual commands) -> 486 (3 workspace-scoped panel commands: panel.bim, panel.cam, panel.render) -> 488 (BIMDIM, TAGALL) -> 492 (4 Phase D plug-in workspace panel commands: panel.coordination, panel.millwork, panel.site, panel.mep) -> 499 (7 Track 1 BIM 2.0 commands: ATTACHROOF, DETACHROOF, ROOFTRIM, COMPONENT, BIMCALLOUT, BIMLEGEND, DESIGNOPTION) -> 500 (panel.specs).
      // ⚠ 2026-12-22: 500 -> 506 (6 BIM modify commands: BIMTRIM, BIMSPLIT, BIMALIGN, BIMMATCH, BIMOFFSET, BIMMIRROR).
      // ⚠ 2026-12-25: 506 -> 508 (PERFMODE, WALKTHROUGH).
      // ⚠ 2026-12-29: 508 -> 509 (USDOUT).
      // ⚠ 2026-12-29: 509 -> 511 (RTBENCH, SHORTCUTS).
      // ⚠ 2026-12-30: 511 -> 514 (SHADERGRAPH, COMPGRAPHTEXT, GRAPHBAKEBIM).
      // ⚠ 2026-12-30: 514 -> 515 (PARAMETERIZE).
      // ⚠ 2026-12-30: 515 -> 516 (AUTOCD).
      // ⚠ 2026-12-30: 516 -> 518 (SECTIONBOX, BIMTRACE).
      // ⚠ 2026-12-30: 518 -> 522 (MODELDIFF, WEBEXPORT, FLOORPLAN, CODECHECK).
      // ⚠ 2026-12-30: 522 -> 528 (SITEIMPORT, ENERGYAUDIT, MEPROUTE, ACOUSTICCHECK, DATALINK, MODELQA).
      // ⚠ 2026-12-30: 528 -> 534 (SCANTOBIM, BIMFRAME, IDSCHECK, SOLARPV, IESLIGHT, SCATTER3D).
      // ⚠ 2026-12-30: 534 -> 540 (BIMREBAR, SPRINKLER, SIGHTLINE, ACOUSTICRAY, STEELCONN, DIGITALTWIN).
      // ⚠ 2026-12-30: 540 -> 543 (AURALIZE, CRANEREACH, CLASHSOLVE).
      // ⚠ 2026-12-31: 543 -> 549 (GROUNDSTYLE, PROBE3D, SCENEAUDIT, ROOFGEN, TOPOSITE, AUTOSECTION).
      // ⚠ 2026-12-31: 552 -> 556 (SKYLIGHT, ROOMFITOUT, BALCONY, AUTODETAIL).
    ).toBe(556);
  });
});
