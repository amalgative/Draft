import { describe, expect, it } from "vitest";
import { registry } from "../commands/registry";
import { menuBar } from "../ui/menu";
import { SETTINGS_TREE } from "../ui/settings/settingsSchema";
import { useSettingsStore } from "../state/settingsStore";
import { explicitResult, indicatorLabel, IDLE } from "./core/policy";
import { selfUpdates, sourceOf, type InstallSource } from "./core/host";
import { updaterText } from "./updaterText";
import { CATALOG } from "../i18n/catalog";

/**
 * `updates.md` §5's UX, as far as a suite with no DOM can reach it.
 *
 * ⚠ **There is no component-test harness in this repo** — no testing-library,
 * no jsdom — so nothing here renders anything. What it can do is two things
 * that are worth more than a shallow render anyway: check the HEADLESS data
 * (the menu is a table, the settings tree is a table), and sweep the SOURCE for
 * the one rule §5 states as an absolute. The rest of §5 was proved by driving,
 * and the session that did it said so rather than leaving the gap looking like
 * an oversight.
 */

/**
 * Every non-test source file, as text — the same arrangement `settable.test.ts`
 * uses, and for its reason: `npm run build` runs `tsc` over `src` including the
 * tests, and the app's tsconfig has no Node types.
 */
const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/**
 * ⚠⚠ **Comments stripped, and the stripping ASSERTED below.**
 *
 * This file matches on `bus.emit("updater:open")`, and the comments in `bus.ts`,
 * `UpdatePanel.tsx` and `StatusBar.tsx` all discuss that exact call — they are
 * the comments explaining why it is where it is. A sweep over raw text would
 * find those and pass while the code was anything at all. `toggleCommands.test.ts`
 * met this precise failure once already.
 */
const stripped = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const CODE: Record<string, string> = Object.fromEntries(
  Object.entries(SOURCES)
    .filter(([p]) => !p.includes(".test."))
    .map(([p, text]) => [p, stripped(text)]),
);

const find = (re: RegExp): string => {
  const key = Object.keys(CODE).find((p) => re.test(p));
  expect(key, `${re} matched no source file — this sweep needs to find it`).toBeDefined();
  return CODE[key!];
};

describe("⚠⚠ §5's absolute: nothing but a drafter's own click opens the panel", () => {
  /**
   * §5 forbids the modal in the strongest terms it uses anywhere — *"Update
   * found → a quiet indicator in the status bar. **No modal.**"*, and then
   * *"Never: auto-install without consent, restart without consent, or block the
   * app while downloading."*
   *
   * The defence is that the check path has NO ROUTE to the panel, rather than
   * that nobody has taken one. This asserts the absence of the route.
   */
  it("is emitted from exactly three places, every one of them a user action", () => {
    // ⚠ Built fresh per call rather than hoisted with the `g` flag: a shared
    // global RegExp carries `lastIndex` between `.test()` calls and would skip
    // every other file, which is a sweep that reads half the codebase and
    // reports a clean result.
    const found = Object.entries(CODE)
      .filter(([, body]) => /bus\.emit\(\s*"updater:open"/.test(body))
      .map(([p]) => p.replace(/^\.\.\//, "").replace(/^\.\//, "updater/"));

    expect(found.sort()).toEqual(
      [
        // The indicator the drafter clicked.
        "ui/StatusBar.tsx",
        // The start screen's "Update to {version}" button the drafter clicked
        // (added 2026-10-01). Its onClick is the only emit; it renders only when
        // an offer already exists, and it never opens anything on its own.
        "ui/StartScreen.tsx",
        // Help ▸ Check for Updates…, which the drafter ran, and only when it
        // found something.
        "commands/updates/updateCommands.ts",
      ].sort(),
    );
  });

  it("⚠ is NOT reachable from the store, the policy, or the timer", () => {
    // Named individually rather than left to the list above, because these
    // three are the ones that run on their own — an emit added to any of them
    // is the modal §5 forbids, arriving in the middle of somebody's drawing.
    // ⚠ `core/policy.ts` sits under this test's own directory, so Vite's glob
    // key for it is `./core/policy.ts` — a pattern anchored on `updater/`
    // matches nothing and the `find` helper fails loudly rather than passing an
    // empty string into `not.toContain`, which would have asserted nothing.
    for (const re of [/state\/updaterStore\.ts$/, /core\/policy\.ts$/]) {
      expect(find(re), `${re} can open the panel`).not.toContain('bus.emit("updater:open"');
    }
    const app = find(/ui\/App\.tsx$/);
    // App SUBSCRIBES — that is how the panel opens at all — but must never emit.
    expect(app).toContain('bus.on("updater:open"');
    expect(
      app,
      "the shell opens the panel by itself, which makes the four-hourly check a modal",
    ).not.toContain('bus.emit("updater:open"');
  });

  it("⚠ the comment stripping works, so the two assertions above are real", () => {
    // A POSITIVE CONTROL. `bus.ts` documents this event in a block comment that
    // names the emit; if stripping ever stopped, `bus.ts` would join the
    // emitter list and the test above would fail loudly rather than silently —
    // but the App assertion would go blind, so prove it here directly.
    const busRaw = Object.entries(SOURCES).find(([p]) => /ipc\/bus\.ts$/.test(p))![1];
    expect(busRaw, "bus.ts no longer documents this event").toContain("updater:open");
    expect(
      stripped(busRaw),
      "comments are not being stripped — every sweep in this file is decorative",
    ).not.toContain("the user picks the moment");
  });
});

describe("⚠ the silent check reads the drafter's switch, not a constant", () => {
  it("hands `autoUpdateCheck` to `runCheck` rather than `true`", () => {
    const app = find(/ui\/App\.tsx$/);
    expect(
      app,
      "the ticker was wired to a literal, so turning automatic checks off " +
        "changes nothing until the next restart — or ever",
    ).toMatch(/runCheck\(\s*Date\.now\(\)\s*,\s*useSettingsStore[\s\S]{0,120}autoUpdateCheck/);
  });

  it("⚠ and the setting exists, defaults ON, and is a real store field", () => {
    // §5's check is silent by design, so OFF by default would make the first
    // thing a drafter learns about the updater be that it was not running.
    expect(useSettingsStore.getState().drafting.autoUpdateCheck).toBe(true);
  });
});

describe("⚠ save and reopen across the restart", () => {
  it("⚠⚠ FLUSHES settings before handing over to the installer", () => {
    // The write is debounced 400 ms and the next thing that happens is the
    // process being replaced. Without the flush the reopen list is written into
    // a file that never reaches the disk — and it looks like the update
    // forgetting the drawings rather than like a race.
    const panel = find(/ui\/UpdatePanel\.tsx$/);
    expect(panel).toContain("flushSettings");
    expect(
      panel,
      "the reopen list is written but never forced to disk before the restart",
    ).toMatch(/setDrafting\(\{\s*reopenAfterUpdate[\s\S]{0,200}await flushSettings\(\)/);
  });

  it("⚠ every restart route goes through the remember-and-flush path", () => {
    // Including "Restart and discard" — discarding the CHANGES is not the same
    // as discarding the list of which files were open, and a drafter who threw
    // away an edit still expects their drawings back.
    const panel = find(/ui\/UpdatePanel\.tsx$/);
    const direct = [...panel.matchAll(/host\.installAndRestart\(\)/g)].length;
    const wrapped = [...panel.matchAll(/rememberAndRestart\(\(\) => host\.installAndRestart\(\)\)/g)]
      .length;
    expect(wrapped, "no restart route remembers what was open").toBeGreaterThan(0);
    expect(
      direct,
      "a restart route calls the installer directly and forgets the open drawings",
    ).toBe(wrapped);
  });

  it("⚠⚠ clears the list BEFORE opening, so a bad path cannot repeat forever", () => {
    const mod = find(/reopenOnLaunch\.ts$/);
    const clearAt = mod.indexOf("reopenAfterUpdate: []");
    // ⚠ The CALL, not the import. `mod.indexOf("openDrawingAt")` found the
    // import statement at the top of the file, so the comparison was "is the
    // clear before line 1" and failed for the wrong reason — the same
    // matched-the-import-line trap this file already met once.
    const openAt = mod.indexOf("await openDrawingAt(");
    expect(clearAt, "the list is never cleared").toBeGreaterThan(-1);
    expect(openAt).toBeGreaterThan(-1);
    expect(
      clearAt,
      "a file that no longer opens would be retried on every launch, and a " +
        "drafter cannot clear it without hand-editing settings.json",
    ).toBeLessThan(openAt);
  });

  it("saves through the SAVE command rather than a second save routine", () => {
    // Each document owns its session and its version log, and SAVE writes both.
    // A save-all that serialised them itself would get the version log wrong.
    const panel = find(/ui\/UpdatePanel\.tsx$/);
    expect(panel).toContain('registry.get("file.save")');
    expect(panel).toMatch(/session\.run\(def\)/);
  });
});

describe("§5.1's four surfaces", () => {
  it("puts Check for Updates… in the Help menu, as a command id", () => {
    const help = menuBar().find((m) => m.title === "Help");
    expect(help, "Draft lost its Help menu").toBeDefined();
    const ids = help!.items.map((i) => i.command);
    expect(ids).toContain("help.updates");
  });

  it("registers both commands, typeable by the words a drafter would try", () => {
    expect(registry.resolve("checkforupdates")?.id).toBe("help.updates");
    expect(registry.resolve("updates")?.id).toBe("help.updates");
    expect(registry.resolve("autoupdate")?.id).toBe("settings.autoupdate");
  });

  it("adds the Updates section to Settings ▸ License, with the toggle and the door", () => {
    // §5.1 names the parent: "Adds to Settings ▸ License".
    const licence = SETTINGS_TREE.find((g) => g.group === "License");
    expect(licence).toBeDefined();
    const updates = licence!.subs.find((s) => s.sub === "Updates");
    expect(updates, "§5.1's settings surface is missing").toBeDefined();
    expect(updates!.rows.map((r) => r.key)).toContain("autoUpdateCheck");
    // ⚠ The SAME command the Help menu runs. A private check button here would
    // be a second implementation of the one action, which is what §0.1 strikes.
    expect(updates!.actions?.map((a) => a.command)).toContain("CHECKFORUPDATES");
  });

  it("⚠ builds the status bar's wording from the policy, not from its own strings", () => {
    const bar = find(/ui\/StatusBar\.tsx$/);
    /**
     * ⚠⚠ **`toContain("indicatorLabel")` was the first version of this and it
     * asserted NOTHING** — the IMPORT line contains the word, so replacing the
     * call with a hand-written `state.stage === "available" ? "Update available"
     * : null` left the test green. Proved by making exactly that change and
     * watching this file pass.
     *
     * Two assertions replace it: the call is matched by SHAPE, and the wording
     * is asserted ABSENT. The second is the one that bites — §5's strings live
     * in `policy.ts` because a test moves time through them, so a copy of any of
     * them appearing in the chrome is the drift itself rather than a proxy for
     * it.
     */
    expect(bar).toMatch(/indicatorLabel\(\s*state\s*,/);
    /**
     * ⚠⚠ **AND NOW `policy.ts` MUST NOT SPELL THEM EITHER.** Until 2026-08-28
     * these sentences lived there as English literals, and this loop said they
     * "belong to `policy.ts`". They belong to the CATALOGUE; `policy.ts` takes
     * an `UpdaterText`, because `core/` has no imports and a `t()` would end
     * that. So the same absence is asserted in BOTH files — the guard got
     * stronger when the strings moved, rather than being retargeted.
     */
    const policy = find(/core\/policy\.ts$/);
    for (const wording of ["Update available", "Downloading update", "Update ready"]) {
      expect(
        bar,
        `the status bar spells "${wording}" itself — that sentence is the catalogue's`,
      ).not.toContain(`"${wording}`);
      expect(
        policy,
        `policy.ts spells "${wording}" itself — core/ takes words from the host`,
      ).not.toContain(`"${wording}`);
    }
    // The escalation is a rule a test moves time through. A `Date.now()` inside
    // the policy would be a second copy of it that nothing can exercise, so the
    // bar reads the clock and hands it in.
    expect(bar).toMatch(/prominence\(\s*Date\.now\(\)/);
  });

  it("⚠⚠ shows nothing at all when there is nothing to say", () => {
    // §5's first row — "silent check. Nothing on screen if there is nothing" —
    // asserted at the seam the status bar actually renders from. `null` is what
    // makes the button not exist.
    const text = updaterText();
    expect(indicatorLabel(IDLE, text)).toBeNull();
    expect(indicatorLabel({ ...IDLE, stage: "checking" }, text)).toBeNull();
    expect(
      indicatorLabel({ ...IDLE, stage: "error", error: "offline" }, text),
      "a failed background check put itself in the chrome of a drafting application",
    ).toBeNull();
    // And the positive control: it is capable of returning something.
    // ⚠ Asserted against the CATALOGUE, not a literal — this is Draft's real
    // binding, so a copy of the sentence here would be a second place to change
    // when the wording does.
    expect(indicatorLabel({ ...IDLE, stage: "available", version: "0.6.0" }, text)).toBe(
      CATALOG["updater.indicator.availableVersion"].replace("{version}", "0.6.0"),
    );
  });
});

/**
 * ⚠⚠⚠ **U3'S REQUIRED TEST: a non-updating install source never renders the
 * "Install and restart" affordance.**
 *
 * `updates.md` U3 names this as *"the specific way this decision goes wrong — a
 * button that cannot work."* An AppImage may replace itself; a `.deb`/`.rpm` is
 * owned by `dpkg`/`rpm`, and a build that overwrote itself would leave a managed
 * install inconsistent with its own package database.
 *
 * ⚠⚠ **A SOURCE SCAN, because this repository has no DOM test environment** —
 * no jsdom, no testing-library. The pure decision (`selfUpdates`) is tested
 * directly below; what a scan can add is that the decision is actually WIRED to
 * all three buttons. ⚠ That is weaker than rendering, and saying so is part of
 * the test: it proves the guard is present, not that React honours it.
 *
 * ⚠ The detection itself is behind `hasTauri()`, which neither vitest nor the
 * browser preview can run — the reason the decision lives in `core/` at all.
 */
describe("⚠⚠ U3: a packaged install is never offered a button that cannot work", () => {
  /**
   * ⚠⚠⚠ **RE-AIMED 2026-08-29, AND IT WAS GREEN AND VACUOUS FOR ONE COMMIT.**
   *
   * The installing buttons moved out of `UpdatePanel.tsx` into the vendored
   * `ui/UpdateStatusView.tsx` when the module was split at the document seam
   * (C7 step 3). This block still read `UpdatePanel.tsx`, found **zero** lines
   * matching `stage === "…" && (`, concluded nothing was ungated, and passed —
   * **the spec-mandated U3 guard checking a file that no longer contains the
   * thing it guards.**
   *
   * ⚠⚠ **AND ITS VACUITY GUARD DID NOT CATCH THAT EITHER**, which is the part
   * worth carrying. That guard asserted the panel still contained
   * `"updater.panel.installAndRestart"` — and it did, because the CATALOGUE KEY
   * survives in `panelText()` while the BUTTON moved. A key and the markup that
   * renders it are different things living in different files now, so a check
   * for the key says nothing about the button.
   *
   * So the vacuity guard below asserts the **button markup** — `text.` field
   * reads inside a `<button>` — rather than any string that could live anywhere.
   *
   * ⚠ This is `migrating-a-string-moves-its-guards` exactly: moving a rendered
   * string BLINDS the guards that watched it. Every test that reads a file by
   * path has to be re-read when that file is split.
   */
  const VIEW = () => find(/ui\/UpdateStatusView\.tsx$/);

  it("⚠ the view really is being read, and the BUTTONS really are in it", () => {
    const view = VIEW();
    expect(view.length, "UpdateStatusView.tsx read as nothing").toBeGreaterThan(1000);
    // ⚠ The markup, not a catalogue key — see the note above. A key survived in
    // the other file and made this check meaningless for one commit.
    for (const field of ["text.installAndRestart", "text.restartNow", "text.downloadingButton"]) {
      expect(
        view,
        `the view no longer renders ${field} — re-aim this test at wherever the buttons went`,
      ).toContain(field);
    }
    expect(
      (view.match(/<button/g) ?? []).length,
      "no buttons in the view at all — this scan has nothing to look at",
    ).toBeGreaterThan(2);
  });

  it("⛔ EVERY installing affordance is gated on `canSelfUpdate`", () => {
    // Each button's guard sits on the line that opens its `&&` block, so the
    // check is that no `stage === "…"` renders one of the three without it.
    const lines = VIEW().split("\n");
    const ungated: string[] = [];
    let sawOne = false;
    let seen = 0;
    lines.forEach((line, i) => {
      const opensAButton = /\{\s*(canSelfUpdate &&\s*)?stage === "(available|downloading|ready)" && \(/.test(
        line,
      );
      if (!opensAButton) return;
      sawOne = true;
      // What does the block it opens render?
      const block = lines.slice(i, i + 6).join("\n");
      const installing = /installAndRestart|restartNow|downloadingButton/.test(block);
      if (installing) seen++;
      if (installing && !line.includes("canSelfUpdate &&")) ungated.push(`${i + 1}: ${line.trim()}`);
    });
    /**
     * ⚠⚠⚠ **EVERY installing button must have been SEEN, not merely one of
     * them — and `sawOne` was the first version of this, which a mutant walked
     * straight through.**
     *
     * Splitting one guard across two lines (`canSelfUpdate &&\n  stage === …`)
     * stops that line matching, leaves the button unscanned, and **changes
     * nothing about behaviour** — so a formatter could do it. With `sawOne` the
     * other two blocks kept the flag true and the test passed while one button
     * went unchecked. Proved by making exactly that change and watching this
     * file stay green.
     *
     * So the count is EXACT: as many gated blocks seen as there are installing
     * buttons rendered in the file. A button the scan cannot see is a button it
     * is not guarding.
     */
    const installingButtons = (
      VIEW().match(/text\.(installAndRestart|restartNow|downloadingButton)/g) ?? []
    ).length;
    expect(installingButtons, "no installing buttons found at all — nothing to scan").toBe(3);
    expect(
      seen,
      `the scan matched ${seen} gated block(s) but the view renders ${installingButtons} ` +
        "installing buttons. One is invisible to this scan — most likely its condition was " +
        "reformatted across lines, which defeats the scan without changing behaviour. " +
        "Re-aim it; do not delete it.",
    ).toBe(installingButtons);
    expect(sawOne, "the scan matched nothing at all").toBe(true);
    expect(
      ungated,
      "these render an installing button without checking the install source — " +
        "on a .deb/.rpm that is a button that cannot work, and U3 forbids it",
    ).toEqual([]);
  });

  it("⛔ and the panel SAYS why, with a link — silence would read as a fault", () => {
    const view = VIEW();
    expect(view, "the packaged-install explanation is gone").toContain("text.packageManaged");
    expect(view, "it no longer links anywhere — U3 requires the download page").toContain(
      "downloadUrl",
    );
  });

  /**
   * ⚠ The view holds no English, so Draft must still SUPPLY every field it
   * renders. `tsc` covers the contract's shape; this covers the one thing a type
   * cannot — that the values come from the catalogue rather than being literals
   * typed into the builder.
   */
  it("⛔ Draft supplies the panel's words from the catalogue, not as literals", () => {
    const panel = find(/ui\/UpdatePanel\.tsx$/);
    for (const key of [
      "updater.panel.installAndRestart",
      "updater.panel.restartNow",
      "updater.panel.downloadingButton",
      "updater.panel.packageManaged",
    ]) {
      expect(panel, `panelText() no longer takes ${key} from the catalogue`).toContain(key);
    }
  });
});

describe("⚠ selfUpdates and sourceOf — the decision the scan above checks is wired", () => {
  /**
   * ⚠⚠ **EXHAUSTIVE OVER THE UNION, so a new member cannot slip past.** This read
   * "⛔ ONLY an AppImage may replace itself" and iterated a hand-written
   * `["package", "dev", "unknown"]`. When `windows-installer` and `macos-app`
   * joined on 2026-09-14 it stayed GREEN — because it never met them — while its
   * own heading had become false.
   *
   * ⛔ `Record<InstallSource, boolean>` forces every member to be listed, so
   * adding one upstream fails to COMPILE here until somebody decides what it does.
   */
  /**
   * ⚠⚠ **A FOURTH SITE, and it was ungated for as long as it has existed.**
   * `draftHost.checkForUpdate` is the EXPIRY SCREEN's "check for an update" — a
   * different door from the update panel's three buttons, and it went straight
   * from `hasTauri()` to download-and-install with no look at the install source.
   *
   * ⛔ So the same build REFUSED on one screen and PROCEEDED on the other. On an
   * expired `.deb`/`.rpm` it would write a new binary over one `dpkg`/`rpm` owns,
   * which is precisely what U3 forbids and what the panel's guard exists to stop.
   *
   * ⚠ It was found by Redline, reading Draft's code while landing the shared
   * updater — not by this sweep, which was looking at the buttons. **A rule about
   * "the buttons" does not reach a path that has no button.**
   *
   * ⚠ A source scan, with the same limits as the sweep above: it proves the guard
   * is present, not that it fires.
   */
  it("⛔⛔ the EXPIRY screen's update path is gated too, not just the panel's buttons", () => {
    const host = find(/licensing\/draftHost\.ts$/);
    expect(host.length, "draftHost.ts read as nothing").toBeGreaterThan(1000);
    // ⚠ The decision, not a mention: `selfUpdates(sourceOf(` is the call that
    // refuses. A file merely importing the helper would pass a laxer check.
    expect(host, "checkForUpdate does not consult the install source — U3").toContain("selfUpdates(sourceOf(");
    const check = host.slice(host.indexOf("async checkForUpdate("));
    const gateAt = check.indexOf("selfUpdates(sourceOf(");
    const installAt = check.indexOf("installAndRestart(");
    expect(gateAt, "the gate is not inside checkForUpdate").toBeGreaterThan(-1);
    // ⚠⚠ ORDER: a gate that runs AFTER the install has already happened is not a gate.
    expect(gateAt, "the source check comes after the install — it must precede it").toBeLessThan(installAt);
  });

  it("⛔ exactly these sources may replace themselves", () => {
    const EXPECTED: Record<InstallSource, boolean> = {
      appimage: true,
      "windows-installer": true,
      "macos-app": true,
      package: false,
      dev: false,
      unknown: false,
    };
    for (const [source, expected] of Object.entries(EXPECTED) as Array<[InstallSource, boolean]>) {
      expect(selfUpdates(source), `${source} self-updates: expected ${expected}`).toBe(expected);
    }
  });

  it("⛔ a host that cannot say defaults to `unknown`, which withholds the button", () => {
    // ⚠ The dangerous default would be "appimage": a host that has not
    // implemented this yet — Redline, Sequence — would offer to replace a
    // packaged install.
    expect(sourceOf({})).toBe("unknown");
    expect(selfUpdates(sourceOf({}))).toBe(false);
    expect(sourceOf({ installSource: () => "appimage" })).toBe("appimage");
  });

  it("⛔ an explicit check on a packaged install never JUST says you're up to date", () => {
    const text = updaterText();
    const answer = explicitResult(IDLE, "0.5.0 B1", text, "package");
    expect(answer, "the caveat is missing — U3 forbids a bare 'up to date'").toContain(
      text.packageManaged,
    );
    // ⚠ And it still says the state: knowing is separate from installing.
    expect(answer).toContain("0.5.0 B1");
  });

  it("⚠ and an AppImage's answer is unchanged — the caveat is not universal", () => {
    const text = updaterText();
    const answer = explicitResult(IDLE, "0.5.0 B1", text, "appimage");
    expect(answer).not.toContain(text.packageManaged);
    expect(answer).not.toContain(text.cannotSelfUpdate);
  });

  /**
   * ⚠⚠⚠ **FOUND BY DRIVING, and it was a hole in this same session's work.**
   *
   * `unknown` is non-updating, so U3's "must not silently show 'you're up to
   * date'" applies — and the first version appended nothing for it. In the
   * BROWSER that was invisible: `isSupported()` is false there, and the settings
   * read-out renders its own "outside the desktop app" sentence, so the screen
   * looked right for the wrong reason.
   *
   * ⚠ In a Tauri build it would not be. A failed `install_source` read, or a
   * host that has not implemented it — **Redline and Sequence, the moment C7
   * ports this module** — gives `isSupported() === true` with `source ===
   * "unknown"`: the button is correctly hidden and NOTHING says why.
   *
   * ⚠⚠ **A correct screen is not a correct decision.** Reading the French
   * settings page showed "Vous êtes à jour" with a caveat under it and I nearly
   * moved on; the caveat came from a different branch than the one under test.
   */
  it("⛔ `unknown` is not silent either — no button AND no explanation is the bug", () => {
    const text = updaterText();
    const answer = explicitResult(IDLE, "0.5.0 B1", text, "unknown");
    expect(answer, "an unidentified install reported a bare 'up to date'").toContain(
      text.cannotSelfUpdate,
    );
    // ⚠ And it must NOT claim a package: we do not know that it came from one.
    expect(answer, "it invented a fact about how this was installed").not.toContain(
      text.packageManaged,
    );
  });

  it("⚠ `dev` keeps its own sentence rather than gaining a second", () => {
    // The settings read-out already says "outside the desktop app" for dev, via
    // `isSupported()`. A second caveat would stack two explanations.
    const text = updaterText();
    const answer = explicitResult(IDLE, "0.5.0 B1", text, "dev");
    expect(answer).not.toContain(text.cannotSelfUpdate);
    expect(answer).not.toContain(text.packageManaged);
  });
});
