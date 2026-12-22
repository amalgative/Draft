import { t } from "../i18n/t";

/**
 * The `keybindings.json` cascade — input chords to command ids (spec.md §11.1).
 *
 * **The other half of §11.1, and the half that stayed unbuilt.** Aliases landed
 * first because §10.1 routes bare letters to the command line, so a CAD tool's
 * most-used shorthand never touches a key handler at all. What was left is the
 * set docs/keymap.md owns: the chords that must NOT reach the command line — modifier
 * combinations, function keys, Esc and Delete. Those were written by hand in
 * `App.tsx`, in a switch that no drafter could change and nothing could read.
 *
 * **Headless and pure**, like `aliases.ts` beside it: every function here takes
 * its bindings and its context as arguments. The store is consulted at the edge.
 *
 * **Draft has ONE platform modifier, `mod`.** §11.1's example writes `ctrl+m`,
 * but a single settings file ships to macOS and Windows both, and a drafter who
 * moves between them means the same finger either way. `ctrl`, `cmd` and `meta`
 * are all accepted spellings and all normalise to `mod`; a binding that meant
 * literal Control on macOS is not expressible, which is a deliberate loss —
 * Control chords there belong to the text field and the webview.
 */

/** A binding: a chord, what it runs, and when it applies. */
export interface KeyBinding {
  /** Normalised chord — see `normalizeChord`. */
  readonly key: string;
  /** Command id. The EMPTY string unbinds whatever the defaults put here. */
  readonly command: string;
  /** A `when` clause, or absent for "always". */
  readonly when?: string;
}

/**
 * The contexts a `when` clause may name.
 *
 * A CLOSED set on purpose. A clause naming something outside it is refused when
 * the cascade is built rather than silently evaluating false, because a typo
 * that quietly disables a binding is the hardest kind of settings bug to see:
 * nothing happens, and nothing says why.
 */
export const KEY_CONTEXTS = [
  "commandActive",
  "selection",
  "gripHot",
  "typing",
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
] as const;
export type KeyContextName = (typeof KEY_CONTEXTS)[number];
export type KeyContext = Readonly<Partial<Record<KeyContextName, boolean>>>;

const MOD_SPELLINGS: Record<string, string> = {
  mod: "mod",
  ctrl: "mod",
  control: "mod",
  cmd: "mod",
  command: "mod",
  meta: "mod",
  alt: "alt",
  option: "alt",
  shift: "shift",
};

/** Modifiers always appear in this order, so one chord has one spelling. */
const MOD_ORDER = ["mod", "alt", "shift"];

/** The base keys that are NAMED rather than typed — every one Draft can bind. */
const NAMED_BASE = new Set([
  "escape",
  "tab",
  "enter",
  "space",
  "backspace",
  "delete",
  "insert",
  "home",
  "end",
  "pageup",
  "pagedown",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
]);

/** Spellings that mean one of the above. `" "` is what a KEY EVENT carries. */
const NAMED_KEYS: Record<string, string> = {
  " ": "space",
  spacebar: "space",
  esc: "escape",
  del: "delete",
  return: "enter",
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
};

/**
 * Is this a key a chord can end in?
 *
 * A CLOSED set, and the closing is the point. Without it every token is a chord:
 * `not a chord!!` normalises to itself, passes the refusal, and settles into the
 * table as a binding that can never fire — which is exactly the silently-dead
 * settings entry `whenRefusal` exists to prevent on the other axis. Found by a
 * cascade test that expected six warnings and got five.
 *
 * The cost is that an exotic key — a media button, a keyboard's own macro key —
 * cannot be bound. That is a real loss and a small one: none of them survive a
 * webview reliably, and the set below is every key a CAD keymap has ever used.
 */
function isBaseKey(k: string): boolean {
  return k.length === 1 || /^f([1-9]|1[0-9]|2[0-4])$/.test(k) || NAMED_BASE.has(k);
}

/**
 * Put a chord into its one canonical spelling: modifiers in a fixed order,
 * everything lower case, `Ctrl`/`Cmd`/`Meta` folded to `mod`.
 *
 * Returns "" for anything that is not a chord, which is what `bindingRefusal`
 * turns into a reason.
 */
export function normalizeChord(chord: string): string {
  const parts = chord
    .split("+")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 0);
  if (!parts.length) return "";
  const mods = new Set<string>();
  const base: string[] = [];
  for (const p of parts) {
    const m = MOD_SPELLINGS[p];
    if (m) mods.add(m);
    else base.push(NAMED_KEYS[p] ?? p);
  }
  // Exactly one base key, and one Draft knows. Two means a chord like `mod+a+b`,
  // which no keyboard can produce and no lookup could ever match.
  if (base.length !== 1 || !isBaseKey(base[0])) return "";
  return [...MOD_ORDER.filter((m) => mods.has(m)), base[0]].join("+");
}

/** The chord a keyboard event produced, in the same canonical spelling. */
export function chordOf(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): string {
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push("mod");
  if (e.altKey) mods.push("alt");
  if (e.shiftKey) mods.push("shift");
  const key = e.key.toLowerCase();
  return [...mods, NAMED_KEYS[key] ?? key].join("+");
}

/**
 * Why a chord cannot be bound, or null when it can.
 *
 * **A bare printable key is refused**, and that refusal is the whole reason
 * docs/keymap.md exists as a separate document. §10.1 captures every unmodified
 * printable keystroke into the command line, so `L` draws a line because `l` is
 * LINE's *alias*. Binding one here would not override that — it would fire
 * alongside it, and a drafter would watch a stray letter appear in the command
 * line every time their shortcut ran.
 */
export function bindingRefusal(chord: string): string | null {
  const raw = chord.trim();
  if (!raw) return t("keybind.refuse.needsKey");
  const c = normalizeChord(raw);
  if (!c) return t("keybind.refuse.notAChord", { chord: raw });
  const parts = c.split("+");
  const base = parts[parts.length - 1];
  const hasMod = parts.length > 1;
  if (!hasMod && base.length === 1) {
    return t("keybind.refuse.bareLetter", { key: base.toUpperCase() });
  }
  return null;
}

/**
 * Why a `when` clause cannot be used, or null when it can.
 *
 * The grammar is deliberately tiny: context names joined by `&&`, each
 * optionally negated with `!`. There is no `||` and there are no parentheses,
 * because every clause §11.1 asks for is a conjunction and a settings file is
 * not a place to debug an expression language.
 */
export function whenRefusal(when: string): string | null {
  const clause = when.trim();
  if (!clause) return t("keys.refuse.whenEmpty");
  if (clause.includes("||") || /[()]/.test(clause)) {
    return t("keys.refuse.whenSyntax");
  }
  for (const atom of clause.split("&&")) {
    const name = atom.trim().replace(/^!/, "").trim();
    if (!name) return t("keys.refuse.whenEmptyTerm", { clause });
    if (!(KEY_CONTEXTS as readonly string[]).includes(name)) {
      return t("keys.refuse.whenUnknownContext", { name, known: KEY_CONTEXTS.join(", ") });
    }
  }
  return null;
}

/** Does a (valid) `when` clause hold in this context? Absent means always. */
export function whenMatches(when: string | undefined, ctx: KeyContext): boolean {
  if (when === undefined) return true;
  return when.split("&&").every((atom) => {
    // ⚠ NOT `t` — that is the translator, and this file imports it now that its
    // refusals are keyed. `noShadowedT` named it on the first run.
    const clause = atom.trim();
    const negated = clause.startsWith("!");
    const name = (negated ? clause.slice(1).trim() : clause) as KeyContextName;
    const value = ctx[name] === true;
    return negated ? !value : value;
  });
}

/**
 * The shipped defaults — docs/keymap.md's table, as data.
 *
 * Every one of these was a branch of `App.tsx`'s hand-written switch. They are
 * the same bindings; what changed is that they are now readable, rebindable, and
 * visible to the menu.
 */
export const DEFAULT_KEYBINDINGS: readonly KeyBinding[] = [
  { key: "mod+z", command: "edit.undo" },
  { key: "mod+shift+z", command: "edit.redo" },
  { key: "mod+y", command: "edit.redo" },
  { key: "mod+s", command: "file.save" },
  { key: "mod+shift+s", command: "file.saveAs" },
  { key: "mod+o", command: "file.open" },
  // The chord every drafter tries. PLOT already worked typed; only the binding
  // was missing — and it must preventDefault, or the webview's own print dialog
  // opens over the app.
  { key: "mod+p", command: "layout.plot" },
  // §15.1's F-keys. They route through the registry rather than the settings
  // store so that the status bar, the command line and the key press are one
  // path — the fix §11.1 records for six actions that had no id.
  { key: "f3", command: "settings.osnap" },
  // §2.3's ISOPLANE, on the conventional key. ⚠ §15.1's table left F5 unclaimed,
  // which is why this is an addition rather than a collision — and the
  // familiarity principle decides it: a drafter reaching for F5 on an isometric
  // grid is reaching for exactly this.
  { key: "f5", command: "settings.isoplanenext" },
  // §16.3's Dynamic UCS, on the key §15.1's table already assigns it.
  { key: "f6", command: "settings.dynucs" },
  { key: "f7", command: "settings.grid" },
  { key: "f8", command: "settings.ortho" },
  { key: "f9", command: "settings.snap" },
  { key: "f10", command: "settings.polar" },
  { key: "f11", command: "settings.otrack" },
  { key: "f12", command: "settings.dyninput" },
  // Noun-verb erase (§4.1). The `when` is the clause §11.1 promised: Delete only
  // means ERASE when something is selected, nothing is running, and the drafter
  // is not typing — where it means "delete a character" and always will.
  { key: "delete", command: "modify.erase", when: "selection && !commandActive && !typing" },
  { key: "backspace", command: "modify.erase", when: "selection && !commandActive && !typing" },
];

const identity = (b: KeyBinding): string => `${b.key}|${b.when ?? ""}`;

/**
 * The cascade: shipped defaults, then the drafter's own file over the top.
 *
 * **Merged by (chord, when) rather than replaced wholesale**, which is §11.1's
 * "only specified keys are overridden" and the same direction `mergeSettings`
 * and `resolveChrome` both take. A file written before a binding existed has no
 * opinion about it, and taking silence as "unbound" would mean every older
 * settings file quietly removed each shortcut added after it.
 *
 * **An empty command UNBINDS.** A drafter who wants Ctrl+P back for the
 * webview's print dialog has to be able to say so, and deleting an entry from a
 * file they did not write is not something a merge can express.
 *
 * **Malformed entries are DROPPED with a warning, never thrown** (§11.1:
 * "malformed JSON must never crash the app"). A settings file is edited by hand;
 * one bad line must cost that line and nothing else.
 */
export function resolveBindings(
  defaults: readonly KeyBinding[],
  user: unknown,
  warn: (message: string) => void = () => {},
): KeyBinding[] {
  const merged = new Map<string, KeyBinding>();
  for (const b of defaults) merged.set(identity(b), b);

  if (!Array.isArray(user)) return [...merged.values()];

  for (const raw of user as unknown[]) {
    if (typeof raw !== "object" || raw === null) {
      warn("A keybinding that is not an object was ignored.");
      continue;
    }
    const entry = raw as Record<string, unknown>;
    if (typeof entry.key !== "string" || typeof entry.command !== "string") {
      warn("A keybinding without a `key` and a `command` was ignored.");
      continue;
    }
    const key = normalizeChord(entry.key);
    if (!key) {
      warn(`"${entry.key}" is not a key combination — that binding was ignored.`);
      continue;
    }
    let when: string | undefined;
    if (entry.when !== undefined) {
      if (typeof entry.when !== "string") {
        warn(`The \`when\` on "${entry.key}" is not text — that binding was ignored.`);
        continue;
      }
      const why = whenRefusal(entry.when);
      if (why) {
        warn(`${why} ("${entry.key}" was ignored.)`);
        continue;
      }
      when = entry.when.trim();
    }
    const id = `${key}|${when ?? ""}`;
    if (!entry.command.trim()) {
      merged.delete(id);
      continue;
    }
    merged.set(id, { key, command: entry.command.trim(), when });
  }
  return [...merged.values()];
}

/**
 * What a chord runs right now, or null.
 *
 * **The LAST match wins** (§11.1: "conflicts resolve deterministically"), which
 * with the merge above means the drafter's own entry beats a shipped one even
 * when their `when` differs from its.
 *
 * **A binding to a command that does not exist is skipped, not treated as a
 * match**, so it falls through to whatever else claims the chord. §11.1 says
 * such a binding is silently ignored, and this is what "ignored" has to mean if
 * a §12 plugin's shortcut is to stop shadowing a built-in when the plugin is
 * unloaded — the same read-time rule §11.8's palettes follow.
 */
export function lookupBinding(
  bindings: readonly KeyBinding[],
  chord: string,
  ctx: KeyContext,
  known: (id: string) => boolean,
): KeyBinding | null {
  let hit: KeyBinding | null = null;
  for (const b of bindings) {
    if (b.key !== chord) continue;
    if (!whenMatches(b.when, ctx)) continue;
    if (!known(b.command)) continue;
    hit = b;
  }
  return hit;
}

/**
 * A chord as a person reads it: `⇧⌘S` on macOS, `Ctrl+Shift+S` elsewhere.
 *
 * Platform is an ARGUMENT rather than sniffed here, so this stays pure and the
 * menu can be tested on either.
 */
export function formatChord(chord: string, isMac: boolean): string {
  const parts = normalizeChord(chord).split("+");
  if (parts.length === 1 && !parts[0]) return "";
  const base = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  const label =
    base.length === 1
      ? base.toUpperCase()
      : base.charAt(0).toUpperCase() + base.slice(1);
  if (isMac) {
    const glyphs: string[] = mods.map((m) => (m === "mod" ? "⌘" : m === "alt" ? "⌥" : "⇧"));
    // macOS orders them ⌃⌥⇧⌘ — the command key sits nearest the letter.
    const order: string[] = ["⌥", "⇧", "⌘"];
    return [...order.filter((g) => glyphs.includes(g)), label].join("");
  }
  const names = mods.map((m) => (m === "mod" ? "Ctrl" : m === "alt" ? "Alt" : "Shift"));
  return [...names, label].join("+");
}

/** The chord bound to a command, for the menu to show. Null when there is none. */
export function chordFor(bindings: readonly KeyBinding[], commandId: string): string | null {
  // The FIRST match, so the shipped chord is what the menu teaches when a
  // command has several — `mod+z` for undo rather than whichever was added last.
  for (const b of bindings) if (b.command === commandId && b.when === undefined) return b.key;
  return null;
}
