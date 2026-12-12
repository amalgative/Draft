import { describe, expect, it, beforeEach } from "vitest";
import { DRAFTING_TOGGLES, draftingToggleCommands, flipToggle } from "./toggleCommands";
import { registry } from "../registry";
import { DEFAULT_KEYBINDINGS } from "../keybindings";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * The drafting aids as COMMANDS (spec.md §11.1).
 *
 * The point of these tests is not that a flag flips — it is that the flag is
 * reachable through the REGISTRY, because §11.1's first line makes that the
 * requirement and everything downstream of it depends on the id existing: a
 * `keybindings.json` binding maps input to a command id, and a bridge that
 * drives Draft (`plan.md` Phase 6) exposes the registry and nothing else.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

const drafting = () => useSettingsStore.getState().drafting;

beforeEach(() => {
  useSettingsStore.getState().setDrafting({
    gridVisible: true,
    axesVisible: true,
    gridSnap: false,
    ortho: false,
    polar: false,
    osnap: true,
    showLineweights: true,
    // The chrome pair, because the prompt cases below assert the exact string
    // and it opens with the CURRENT state — a test that flipped one would move
    // an assertion in a describe it never touched.
    showMenuBar: true,
    showRibbon: true,
  });
});

describe("every drafting aid is in the registry", () => {
  it("resolves by its typed alias, which is what makes it reachable at all", () => {
    // Before this, six executable actions had no id: the status bar and the
    // F-key handler set the flags directly. They could be reached with a mouse
    // and in no other way — not from the command line, not from a binding, and
    // not from anything driving Draft that is not a hand.
    for (const t of DRAFTING_TOGGLES) {
      expect(registry.get(t.id), t.id).toBeDefined();
      for (const alias of t.aliases) {
        expect(registry.resolve(alias)?.id, alias).toBe(t.id);
      }
    }
  });

  it("covers every toggle the status bar shows", () => {
    // The list the status bar renders and the list registered here are one
    // table (`plan.md` §3.12), so a seventh button cannot be added without a
    // command behind it.
    expect(draftingToggleCommands.map((d) => d.id).sort()).toEqual(
      DRAFTING_TOGGLES.map((t) => t.id).sort(),
    );
  });

  it("is TRANSPARENT, because Ortho is reached mid-command", () => {
    // §4.3. Turning Ortho on halfway through a LINE is the commonest reason to
    // want one of these, and a command that cancelled the LINE to do it would
    // be worse than the status bar it replaces.
    for (const def of draftingToggleCommands) expect(def.transparent).toBe(true);
  });
});

describe("what the command does", () => {
  it("takes ON and OFf, and TOGGLES on a bare Enter", async () => {
    // Enter flips rather than doing nothing, because that is what the F-key and
    // the status-bar button do — the command must not be the one surface where
    // the same action means something else.
    const { session } = harness();
    const grid = registry.get("settings.grid")!;
    await run(session, grid, ["OFf"]);
    expect(drafting().gridVisible).toBe(false);
    await run(session, grid, ["ON"]);
    expect(drafting().gridVisible).toBe(true);
    await run(session, grid, [""]);
    expect(drafting().gridVisible).toBe(false);
  });

  it("keeps §2.4's rule that Ortho and Polar are mutually exclusive — BOTH ways", async () => {
    // The reason these route through the store's own actions rather than
    // writing the flags: a command that assigned the flag directly would leave
    // both on, which is a state §2.4 says does not exist.
    //
    // Both directions, because one is not enough: turning Polar on while Ortho
    // is on exercises POLAR's setter, and a broken ORTHO setter would still
    // pass. A mutation pass found exactly that — the first version of this test
    // only went one way.
    const { session } = harness();
    await run(session, registry.get("settings.ortho")!, ["ON"]);
    expect(drafting().ortho).toBe(true);
    await run(session, registry.get("settings.polar")!, ["ON"]);
    expect(drafting().polar).toBe(true);
    expect(drafting().ortho).toBe(false);

    // ...and back the other way, which is what tests ORTHO's own setter.
    await run(session, registry.get("settings.ortho")!, ["ON"]);
    expect(drafting().ortho).toBe(true);
    expect(drafting().polar).toBe(false);
  });

  it("reports what happened", async () => {
    const { session, echoes } = harness();
    await run(session, registry.get("settings.osnap")!, ["OFf"]);
    expect(echoes.join(" ")).toMatch(/Object snap off/);
  });
});

describe("the F-keys (spec.md §15.1, §11.1)", () => {
  it("bind to toggles that FLIP rather than commands that prompt", () => {
    // The F-keys used to be their own table in `App.tsx`; they are rows of
    // §11.1's binding table now. What is still worth asserting here is the
    // seam the merge cannot check: every F-key names an id `flipToggle`
    // recognises, because the key handler runs the command only when it does
    // not — and a toggle that fell through would PROMPT for ON/OFF where a
    // drafter expected the flip the status bar gives them.
    // ⚠ **What this actually cares about is that no F-key PROMPTS**, and being a
    // `DRAFTING_TOGGLES` row is one way to satisfy that rather than the only
    // one. §2.3's isoplane is a THREE-way cycle, which that boolean framework
    // cannot express — so it is named here, with its reason, exactly as
    // `wiring.test.ts` names the one inline listener the app is allowed.
    //
    // A command arriving in this list without a decision is what the assertion
    // is against; a command arriving WITH one belongs in it.
    const NO_PROMPT: Record<string, string> = {
      "settings.isoplanenext": "§2.3's isoplane cycle — three-way, so not a boolean toggle",
    };
    const fkeys = DEFAULT_KEYBINDINGS.filter((b) => /^f\d+$/.test(b.key));
    expect(fkeys.length).toBeGreaterThan(0);
    for (const b of fkeys) {
      expect(registry.get(b.command), b.command).toBeDefined();
      expect(
        DRAFTING_TOGGLES.some((t) => t.id === b.command) || b.command in NO_PROMPT,
        `${b.key} → ${b.command}`,
      ).toBe(true);
    }
  });
});

/**
 * Every drafting mode is VISIBLE — a source sweep over the status bar.
 *
 * ⚠ **This gate exists because §2.3's ISOMETRIC mode had no indicator**, and it
 * is the mode with the largest visible effect of the eight: one F5 replaces a
 * square grid with a triangular lattice, changes what the snap rounds to and
 * changes which directions Ortho offers. It PERSISTS across restarts (§11.1's
 * settings file), so a drafter who pressed F5 once met that lattice every time
 * they opened Draft, with nothing on screen saying why and nothing to click to
 * undo it. **It reads as a rendering fault rather than as a mode.**
 *
 * ⚠ **A behavioural test cannot catch this** — the toggle worked perfectly, and
 * so did the grid. What was missing was a BUTTON, which has no behaviour and no
 * type. `wiring.test.ts`'s pattern is the answer, and this is the eighth
 * sweep-shaped gate in the project.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../ui/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the two grids are two switches (spec.md §2.3, §16.5)", () => {
  it("GRID3D moves the 3D pane's flag and leaves the 2D pane's alone", () => {
    // ⚠ Asserted in BOTH directions, because one shared flag satisfies either
    // half on its own: a GRID3D that wrote `gridVisible` would still look like a
    // working switch from the 3D pane.
    useSettingsStore.getState().setDrafting({ gridVisible: true, grid3dVisible: true });
    expect(flipToggle("settings.grid3d")).toBe(false);
    expect(drafting().grid3dVisible).toBe(false);
    expect(drafting().gridVisible).toBe(true);

    expect(flipToggle("settings.grid")).toBe(false);
    expect(drafting().gridVisible).toBe(false);
    expect(drafting().grid3dVisible).toBe(false);

    expect(flipToggle("settings.grid3d")).toBe(true);
    expect(drafting().grid3dVisible).toBe(true);
    expect(drafting().gridVisible).toBe(false);
  });

  it("names the OTHER command, so each says what it does not cover", () => {
    // A drafter who turns one off and sees the other grid still there needs to
    // be told there are two, at the moment they find out.
    const grid3d = DRAFTING_TOGGLES.find((t) => t.id === "settings.grid3d")!;
    expect(grid3d.describe(false)).toMatch(/GRID\b/);
  });
});

describe("§2.3's isometric mode as a toggle", () => {
  it("flips the MODE and leaves the plane alone", () => {
    // ⚠ The plane surviving is what keeps §2.3's "two commands would make a
    // plane but not isometric expressible" true: the plane is not a second
    // state, it is a value that means nothing until the mode is on. Turning the
    // mode off and on again must come back to the plane you were drawing on.
    useSettingsStore.getState().setDrafting({ isometric: false, isoplane: "right" });
    expect(flipToggle("settings.isometric")).toBe(true);
    expect(drafting().isometric).toBe(true);
    expect(drafting().isoplane).toBe("right");
    expect(flipToggle("settings.isometric")).toBe(false);
    expect(drafting().isometric).toBe(false);
    expect(drafting().isoplane).toBe("right");
  });

  it("says which isoplane it turned on, so the mode explains itself", async () => {
    // A drafter who clicks ISO has changed the grid, the snap AND Ortho. Being
    // told only "on" leaves them to work out which of the three faces they are
    // now drawing on.
    useSettingsStore.getState().setDrafting({ isometric: false, isoplane: "top" });
    const { session, echoes } = harness();
    await run(session, registry.get("settings.isometric")!, ["ON"]);
    expect(drafting().isometric).toBe(true);
    expect(echoes.join(" ")).toMatch(/isoplane/i);
  });

  it("does NOT take §15's `isometric` alias from ISOPLANE", () => {
    // §15 documents `ISOPLANE` and the word "isometric" resolves to it, because
    // naming a plane is what a drafter types that word for. This command is
    // `ISOMODE`, on the pattern of `gridmode`, `snapmode` and `orthomode`.
    expect(registry.resolve("isometric")?.id).toBe("settings.isoplane");
    expect(registry.resolve("isomode")?.id).toBe("settings.isometric");
  });
});

describe("the status bar shows every drafting mode", () => {
  it("has an indicator for each `DRAFTING_TOGGLES` row", () => {
    const key = Object.keys(SOURCES).find((p) => /(^|\/)StatusBar\.tsx$/.test(p));
    expect(key, "StatusBar.tsx moved — this sweep needs to find it").toBeDefined();
    // ⚠ COMMENTS STRIPPED FIRST. A sweep matching raw source passed while the
    // code was wrong once here already, because the branch's own explanatory
    // comment contained the word being matched — and this file's comments name
    // every toggle id.
    const src = SOURCES[key!]
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");

    // ⚠ The stripping ASSERTED, not assumed. A mutation removing it survived
    // until this line existed — today no comment in that file happens to contain
    // a `flipToggle("…")` call, so the sweep passed either way, and the next
    // comment that quotes one would have made the gate blind without failing.
    expect(src, "comments are not being stripped").not.toContain("§2.3's ISOMETRIC mode");

    const wired = [...src.matchAll(/flipToggle\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
    // ⚠ NOT load-bearing, and recorded as such rather than left to look like it
    // is: the loop below asserts each id is present, so a regex that stopped
    // matching would fail there anyway. It stays because it fails with a clearer
    // message — "the sweep broke" rather than eight "this mode is missing".
    expect(wired.length).toBeGreaterThanOrEqual(DRAFTING_TOGGLES.length);

    for (const t of DRAFTING_TOGGLES) {
      expect(
        wired,
        `${t.id} ("${t.title}") is a drafting mode with no status-bar indicator — ` +
          "a mode a drafter cannot see is one they cannot turn off (§2.3's isometric was exactly this)",
      ).toContain(t.id);
    }
  });

  it("⚠ names the ISOPLANE beside the ISO indicator, because the mode is three-valued", () => {
    // The button answers "is it on"; the plane it is on is the other half, and
    // it is in the button's own accessible name rather than a ninth button.
    const key = Object.keys(SOURCES).find((p) => /(^|\/)StatusBar\.tsx$/.test(p))!;
    const src = SOURCES[key].replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).toContain("d.isoplane");
  });
});

describe("the shared entry point", () => {
  it("is what the F-keys and the status bar both call", () => {
    // One implementation, three surfaces. Two call sites setting the same flag
    // is how they end up doing subtly different things.
    expect(drafting().gridSnap).toBe(false);
    expect(flipToggle("settings.snap")).toBe(true);
    expect(drafting().gridSnap).toBe(true);
    expect(flipToggle("settings.snap")).toBe(false);
  });

  it("answers null for an id it does not have, rather than flipping something", () => {
    expect(flipToggle("settings.nonexistent")).toBeNull();
  });
});

describe("what a toggle PROMPT says", () => {
  /**
   * ⚠ Found by a drafter reading one, not by a test — which is why these exist.
   *
   * Every drafting toggle rendered its keyword list TWICE:
   * `Ortho [ON/OFf] <OFF, Enter toggles> [ON/OFf]:`. The session appends
   * `[ON/OFf]` from `keywords` (see `CommandSession.prompt`), and the prompt
   * text carried its own as well. Nothing asserted a prompt string anywhere in
   * the app, so it survived from the day the toggles shipped.
   *
   * The rule is one line and applies to every command: **the prompt text does
   * not name its own keywords.** These check it for the two families that had
   * broken it — which is every boolean setting in the app.
   */
  const promptOf = async (def: CommandDef): Promise<string> => {
    const drawing = new Drawing("d", "D");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(def);
    await settle();
    const p = session.prompt;
    session.cancel();
    await running;
    return p;
  };

  const BOOLEAN_COMMANDS = () => [
    ...draftingToggleCommands,
    // ⚠ fix/112: `settings.toolbar` left this list — TOOLBAR also names each of
    //   the five toolbars, so its keywords are more than ON/OFf
    //   (`toolbarMenu.test.tsx` holds its prompt).
    // ⚠ fix/124: `settings.activitybar` left too — ACTIVITYBAR also names the rail's
    //   four places (`activityBarPosition.test.tsx` holds its prompt).
    ...["settings.ribbon", "settings.viewcube",
        "settings.menubar", "settings.propbar", "settings.severwarn"]
      .map((id) => registry.get(id)!),
  ];

  it("names its keywords exactly ONCE, in every boolean setting", async () => {
    for (const def of BOOLEAN_COMMANDS()) {
      const p = await promptOf(def);
      const occurrences = p.split("[ON/OFf]").length - 1;
      expect(occurrences, `${def.id} → ${p}`).toBe(1);
    }
  });

  it("ends with the ', or' the appended list continues", async () => {
    // The house style §10.2 settled on: "<default>, or [ON/OFf]:". A prompt
    // that stops before the "or" reads as "Ortho is OFF [ON/OFf]:", which is
    // two sentences jammed together.
    for (const def of BOOLEAN_COMMANDS()) {
      const p = await promptOf(def);
      expect(p, def.id).toContain(", or [ON/OFf]: ");
    }
  });

  it("says what the keys DO rather than only which keys exist", async () => {
    // "Enter 1 or 0" is a menu with the labels removed. A drafter has to guess
    // which of the two shows the ribbon, and a wrong guess at a settings prompt
    // is the case where nothing on screen explains what just happened.
    const ribbon = await promptOf(registry.get("settings.ribbon")!);
    expect(ribbon).toBe("Ribbon: ON — Enter or OFf to hide, ON to show, or [ON/OFf]: ");

    // The drafting aids take no 1 or 0 at all — any number FLIPS them, matching
    // the F-key and the status bar — so their prompt must not offer one.
    const ortho = await promptOf(registry.get("settings.ortho")!);
    expect(ortho).toBe("Ortho: OFF — Enter switches to ON, or [ON/OFf]: ");
    expect(ortho).not.toContain("1");
  });

  it("names the keys it OFFERS, and never a 1 or a 0 it does not", async () => {
    // ⚠⚠ The defect one level up from the case above, and the reason it
    // survived: "enter 1 to show it or 0 to hide it" DOES say what the keys do.
    // It just says it about a different pair of keys than `[ON/OFf]`, which is
    // the only pair the prompt actually offers — so a drafter could read the
    // whole line and still not know that ON and 1 are the same answer.
    //
    // Over EVERY boolean setting rather than the one that was reported, because
    // the wording lives in two shared helpers and the drift is per call site.
    for (const def of BOOLEAN_COMMANDS()) {
      const p = await promptOf(def);
      expect(p, `${def.id} → ${p}`).not.toMatch(/\b(?:enter|type)\s+[01]\b/i);
      expect(p, `${def.id} → ${p}`).not.toMatch(/\b[01]\s+to\s+\w/);
    }
  });

  it("still TAKES the 1 and the 0 it stopped advertising", async () => {
    // The half worth keeping. The conventional `MENUBAR 1` is muscle memory, these are
    // `getValue` requests, and dropping the numbers from the prompt must not
    // drop them from the parser — that would be fixing a labelling problem by
    // breaking an input one.
    const menubar = registry.get("settings.menubar")!;
    // Both notations, against the same setting, so "ON" and "1" are shown to be
    // one answer rather than two that happen to work.
    for (const [typed, expected] of [
      ["0", false],
      ["1", true],
      ["OFf", false],
      ["ON", true],
    ] as const) {
      useSettingsStore.getState().setDrafting({ showMenuBar: !expected });
      const { session } = harness();
      await run(session, menubar, [typed]);
      expect(drafting().showMenuBar, `MENUBAR ${typed}`).toBe(expected);
    }
  });
});
