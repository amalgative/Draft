import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEYBINDINGS,
  bindingRefusal,
  chordFor,
  chordOf,
  formatChord,
  lookupBinding,
  normalizeChord,
  resolveBindings,
  whenMatches,
  whenRefusal,
  type KeyBinding,
} from "./keybindings";
import { registry } from "./registry";
import { tIn } from "../i18n/t";
import { LANGUAGES } from "../i18n/locales";

/**
 * §11.1's key cascade, headless.
 *
 * The whole point of the module is that a chord and what it runs are separable,
 * so every test below is about the SEAM: the same chord spelled differently, a
 * user file over the shipped one, a clause that holds in one context and not
 * another, and an id whose command has gone.
 */
const known = (id: string) => registry.get(id) !== undefined;

describe("spelling a chord", () => {
  it("gives one spelling for every way of writing the same chord", () => {
    expect(normalizeChord("Ctrl+Shift+S")).toBe("mod+shift+s");
    expect(normalizeChord("shift+cmd+s")).toBe("mod+shift+s");
    expect(normalizeChord("  Meta + Shift + S ")).toBe("mod+shift+s");
  });

  it("folds ctrl and cmd together, because one file ships to both platforms", () => {
    expect(normalizeChord("ctrl+z")).toBe(normalizeChord("cmd+z"));
  });

  it("names the keys that cannot be typed", () => {
    expect(normalizeChord("Esc")).toBe("escape");
    // A key EVENT carries `" "`; a settings file has to write `space`, because
    // a chord is split on `+` and trimmed, so a literal space is whitespace by
    // the time it is read.
    expect(normalizeChord("Space")).toBe("space");
    expect(chordOf({ key: " " })).toBe("space");
    expect(normalizeChord("mod+Del")).toBe("mod+delete");
    expect(normalizeChord("mod+Up")).toBe("mod+arrowup");
  });

  it("REFUSES a base key it does not know, rather than taking any word", () => {
    // Without a closed set every token is a chord: `not a chord!!` normalises to
    // itself, passes the refusal and settles into the table as a binding that
    // can never fire. The silently-dead settings entry, on the other axis from
    // the one `whenRefusal` guards.
    expect(normalizeChord("not a chord!!")).toBe("");
    expect(normalizeChord("mod+nonsense")).toBe("");
    expect(normalizeChord("f25")).toBe("");
    expect(normalizeChord("f12")).toBe("f12");
  });

  it("rejects a chord with no key, or with two", () => {
    // `mod+a+b` is not a chord any keyboard produces, and a lookup could never
    // match it — better refused when written than silently dead.
    expect(normalizeChord("mod+shift")).toBe("");
    expect(normalizeChord("mod+a+b")).toBe("");
    expect(normalizeChord("")).toBe("");
  });

  it("reads a keyboard event into the same spelling", () => {
    expect(chordOf({ key: "S", metaKey: true, shiftKey: true })).toBe("mod+shift+s");
    expect(chordOf({ key: "s", ctrlKey: true, shiftKey: true })).toBe("mod+shift+s");
    expect(chordOf({ key: "F8" })).toBe("f8");
    expect(chordOf({ key: "Escape" })).toBe("escape");
  });
});

describe("refusing a binding", () => {
  it("REFUSES a bare printable key, and says where it should go instead", () => {
    // The reason docs/keymap.md is a separate document: §10.1 captures unmodified
    // printable keystrokes into the command line, so a binding here would fire
    // alongside the letter appearing rather than instead of it.
    const why = bindingRefusal("l");
    expect(why).toMatch(/command line/);
    expect(why).toMatch(/alias/);
  });

  it("allows the same key once it has a modifier, or is a named key", () => {
    expect(bindingRefusal("mod+l")).toBeNull();
    expect(bindingRefusal("f8")).toBeNull();
    expect(bindingRefusal("escape")).toBeNull();
  });

  it("refuses what is not a chord at all", () => {
    expect(bindingRefusal("")).toMatch(/needs a key/);
    expect(bindingRefusal("mod+shift")).toMatch(/not a key combination/);
  });
});

describe("`when` clauses", () => {
  it("refuses a context that does not exist, rather than evaluating it false", () => {
    // A typo that quietly disables a binding is the hardest settings bug to
    // see: nothing happens and nothing says why.
    expect(whenRefusal("selecton")).toMatch(/no context called "selecton"/);
    expect(whenRefusal("selection")).toBeNull();
    expect(whenRefusal("!commandActive && selection")).toBeNull();
  });

  it("refuses the grammar it does not have", () => {
    expect(whenRefusal("selection || typing")).toMatch(/no `\|\|`/);
    expect(whenRefusal("(selection)")).toMatch(/no `\|\|`/);
    expect(whenRefusal("selection &&")).toMatch(/empty term/);
    expect(whenRefusal("   ")).toMatch(/cannot be empty/);
  });

  it("holds, or does not, per context — and an absent clause always holds", () => {
    expect(whenMatches(undefined, {})).toBe(true);
    expect(whenMatches("selection", { selection: true })).toBe(true);
    expect(whenMatches("selection", {})).toBe(false);
    expect(whenMatches("!commandActive", {})).toBe(true);
    expect(whenMatches("!commandActive", { commandActive: true })).toBe(false);
    expect(whenMatches("selection && !typing", { selection: true })).toBe(true);
    expect(whenMatches("selection && !typing", { selection: true, typing: true })).toBe(false);
  });
});

describe("the cascade", () => {
  const defaults: readonly KeyBinding[] = [
    { key: "mod+z", command: "edit.undo" },
    { key: "delete", command: "modify.erase", when: "selection" },
  ];

  it("keeps a shipped binding the user file says nothing about", () => {
    // The direction that lets §11 grow: a file written before a binding existed
    // has no opinion about it, and treating silence as 'unbound' would mean
    // every older file quietly removed each shortcut added after it.
    const out = resolveBindings(defaults, [{ key: "mod+k", command: "modify.copy" }]);
    expect(out.find((b) => b.key === "mod+z")?.command).toBe("edit.undo");
    expect(out.find((b) => b.key === "mod+k")?.command).toBe("modify.copy");
  });

  it("overrides a shipped binding of the same chord AND clause", () => {
    const out = resolveBindings(defaults, [{ key: "Ctrl+Z", command: "modify.move" }]);
    expect(out.filter((b) => b.key === "mod+z")).toHaveLength(1);
    expect(out.find((b) => b.key === "mod+z")?.command).toBe("modify.move");
  });

  it("treats a different `when` as a DIFFERENT binding, not an override", () => {
    const out = resolveBindings(defaults, [
      { key: "delete", command: "modify.move", when: "!selection" },
    ]);
    expect(out.filter((b) => b.key === "delete")).toHaveLength(2);
  });

  it("UNBINDS on an empty command", () => {
    // A drafter who wants Ctrl+P back for the webview's print dialog has to be
    // able to say so, and a merge cannot express deleting an entry otherwise.
    const out = resolveBindings(defaults, [{ key: "mod+z", command: "" }]);
    expect(out.some((b) => b.key === "mod+z")).toBe(false);
  });

  it("DROPS a malformed entry with a warning and keeps the rest", () => {
    // §11.1: malformed JSON must never crash the app. One bad line costs that
    // line and nothing else.
    const warnings: string[] = [];
    const out = resolveBindings(
      defaults,
      [
        null,
        "mod+q",
        { key: "mod+shift" },
        { key: "not a chord!!", command: "modify.move" },
        { key: "mod+j", command: "modify.move", when: "nonsense" },
        { key: "mod+j", command: "modify.move", when: 7 },
        { key: "mod+m", command: "modify.move" },
      ],
      (m) => warnings.push(m),
    );
    expect(out.find((b) => b.key === "mod+m")?.command).toBe("modify.move");
    expect(out.some((b) => b.key === "mod+j")).toBe(false);
    expect(warnings).toHaveLength(6);
  });

  it("survives a user file that is not a list at all", () => {
    expect(resolveBindings(defaults, { "mod+z": "edit.undo" })).toHaveLength(defaults.length);
    expect(resolveBindings(defaults, null)).toHaveLength(defaults.length);
  });
});

describe("looking a chord up", () => {
  const bindings: readonly KeyBinding[] = [
    { key: "delete", command: "modify.erase", when: "selection && !typing" },
    { key: "mod+z", command: "edit.undo" },
  ];

  it("finds the binding whose clause holds", () => {
    expect(lookupBinding(bindings, "delete", { selection: true }, known)?.command).toBe(
      "modify.erase",
    );
    expect(lookupBinding(bindings, "delete", { selection: true, typing: true }, known)).toBeNull();
    expect(lookupBinding(bindings, "delete", {}, known)).toBeNull();
  });

  it("gives null for a chord nothing claims", () => {
    expect(lookupBinding(bindings, "mod+q", {}, known)).toBeNull();
  });

  it("lets the LAST match win", () => {
    const two: KeyBinding[] = [
      { key: "mod+z", command: "edit.undo" },
      { key: "mod+z", command: "edit.redo" },
    ];
    expect(lookupBinding(two, "mod+z", {}, known)?.command).toBe("edit.redo");
  });

  it("SKIPS a binding whose command has gone, rather than swallowing the chord", () => {
    // §11.1 says such a binding is silently ignored, and this is what ignored
    // has to mean for a §12 plugin's shortcut to stop shadowing a built-in when
    // the plugin is unloaded — the read-time rule §11.8's palettes follow.
    const shadowed: KeyBinding[] = [
      { key: "mod+z", command: "edit.undo" },
      { key: "mod+z", command: "plugin.gone" },
    ];
    expect(lookupBinding(shadowed, "mod+z", {}, known)?.command).toBe("edit.undo");
  });
});

describe("showing a chord", () => {
  it("uses the platform's own glyphs and order", () => {
    expect(formatChord("mod+shift+s", true)).toBe("⇧⌘S");
    expect(formatChord("mod+shift+s", false)).toBe("Ctrl+Shift+S");
    expect(formatChord("f8", false)).toBe("F8");
    expect(formatChord("mod+delete", true)).toBe("⌘Delete");
  });

  it("finds the chord a command answers to, ignoring the conditional ones", () => {
    // A menu teaches the chord that always works; `Delete` beside Erase would be
    // a promise that fails whenever nothing is selected.
    expect(chordFor(DEFAULT_KEYBINDINGS, "edit.undo")).toBe("mod+z");
    expect(chordFor(DEFAULT_KEYBINDINGS, "modify.erase")).toBeNull();
    expect(chordFor(DEFAULT_KEYBINDINGS, "modify.move")).toBeNull();
  });
});

describe("the shipped defaults", () => {
  /**
   * ⛔⛔ **F1 IS DELIBERATELY UNBOUND — ruled 2026-09-23: F1 for help is very
   * annoying, do not do it.** The startup banner once said "press F1" with
   * nothing bound, and the first fix bound F1 to HELP; that was rejected, so the
   * banner now names HELP instead. Do not bind F1 to help to "fix" a banner.
   *
   * ⚠ The banner test below still holds the general rule both halves came
   * from: the first line a drafter reads may name only keys that are bound and
   * commands that exist, in every language.
   */
  it("⛔ leaves F1 unbound, by the owner's ruling", () => {
    expect(DEFAULT_KEYBINDINGS.some((b) => b.key === "f1")).toBe(false);
  });

  it("⛔ the startup banner names only keys that are bound and commands that exist", () => {
    for (const lang of LANGUAGES) {
      const banner = tIn(lang.tag, "shell.banner");
      for (const m of banner.matchAll(/\bF(\d{1,2})\b/g)) {
        const key = `f${m[1]}`;
        expect(lookupBinding(DEFAULT_KEYBINDINGS, key, {}, known), `${lang.tag}: "${banner}" names ${key.toUpperCase()}`).not.toBeNull();
      }
      // The commands it names are typed as written, in every language.
      for (const name of ["LINE", "ERASE", "HELP"]) {
        expect(banner, `${lang.tag} banner`).toContain(name);
        expect(registry.resolve(name), name).toBeDefined();
      }
    }
  });

  it("name commands that exist and chords that are legal", () => {
    // A shipped binding to a dead id is the one case §11.1's 'silently ignored'
    // rule would hide from us rather than from a drafter.
    for (const b of DEFAULT_KEYBINDINGS) {
      expect(registry.get(b.command), b.command).toBeDefined();
      expect(bindingRefusal(b.key), b.key).toBeNull();
      expect(normalizeChord(b.key), b.key).toBe(b.key);
      if (b.when !== undefined) expect(whenRefusal(b.when), b.when).toBeNull();
    }
  });

  it("carries every F-key the status bar toggles", () => {
    // ⚠ A gate that makes a new F-key a DECISION rather than a drift. `f5` is
    // §2.3's ISOPLANE, added deliberately: §15.1's table left F5 unclaimed and
    // the conventional F5 is isoplane, so the familiarity principle decides it.
    // ⚠ 2026-09-01: `f6` joined, and unlike `f5` it needed no deciding —
    // §15.1's table assigns F6 to Dynamic UCS (§16.3) and the conventional F6 is
    // the same. The command it routes to, `settings.dynucs`, carries `UCSDETECT` as
    // an alias for the same familiarity reason.
    const fkeys = DEFAULT_KEYBINDINGS.filter((b) => /^f\d+$/.test(b.key)).map((b) => b.key);
    expect(fkeys.sort()).toEqual(["f10", "f11", "f12", "f3", "f5", "f6", "f7", "f8", "f9"]);
  });
});

describe("document kind and workspace mode contexts", () => {
  it("accepts cadDoc, bimDoc, and mode* contexts in when clauses", () => {
    for (const ctxName of [
      "cadDoc",
      "bimDoc",
      "modeDrafting",
      "mode3d",
      "modeBim",
      "modeCam",
      "modeSheets",
      "modeRender",
      "modeCoordination",
      "modeMillwork",
      "modeSite",
      "modeMep",
      "modeSpecs",
    ]) {
      expect(whenRefusal(ctxName), ctxName).toBeNull();
    }
    const bindings: KeyBinding[] = [
      { key: "mod+g", command: "settings.grid", when: "cadDoc" },
      { key: "mod+g", command: "datum.grid", when: "bimDoc && modeBim" },
    ];
    const knownAll = () => true;
    expect(lookupBinding(bindings, "mod+g", { cadDoc: true }, knownAll)?.command).toBe("settings.grid");
    expect(lookupBinding(bindings, "mod+g", { bimDoc: true, modeBim: true }, knownAll)?.command).toBe("datum.grid");
    expect(lookupBinding(bindings, "mod+g", { modeCam: true }, knownAll)).toBeNull();
  });
});
