/**
 * The macOS menu bar, RENDERED FROM `menu.ts`'s tree — never a copy of it.
 *
 * ## ⚠⚠⚠ THE WHOLE POINT IS THAT THERE IS STILL ONE DEFINITION
 *
 * macOS puts an app's menus in the system bar, and Draft shipped Tauri's STOCK
 * default there — File / Edit / View / Window / Help, none of them Draft's
 * commands — while the real menus lived inside the window. Two menu bars, one
 * hollow.
 *
 * The tempting fix is to declare the menus again in Rust. **That is the defect
 * this family keeps rediscovering**: two copies of one list disagree, and the one
 * advertising a shortcut that does nothing is the one nobody compares. A second
 * menu declaration would be that failure with every label, every disabled rule
 * and every accelerator in it.
 *
 * ▶ So `menuBar()` stays the one definition and this SERIALISES it. Rust builds
 * the bar (`appmenu.rs`) and echoes back the id of whatever was chosen.
 *
 * ⚠ **An id here is a Draft COMMAND ID.** Draft's menu rows carry `command?:
 * string` rather than a closure, so the same command in two menus is not an
 * ambiguity — it is the same command, and running it is right either way. That
 * removes the label-path machinery Redline's equivalent needs rather than
 * porting it.
 *
 * ⚠ **The platform gate is HERE, at the call site.** The Rust command is
 * registered unconditionally because `generate_handler!` rejects `#[cfg]` on its
 * entries; Windows and Linux simply never call this and keep the in-window bar,
 * which is their convention anyway.
 */
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useSettingsStore } from "../state/settingsStore";
import { toolbarVisible } from "./toolbarModel";
import { setAppMenu } from "../ipc/commands";
import { hasTauri } from "../ipc/commands";
import { isMacPlatform } from "../commands/settings/keybindCommand";
import { activeBindings } from "../commands/settings/keybindCommand";
import { chordFor, normalizeChord } from "../commands/keybindings";
import { labelOf, type Menu, type MenuItem } from "./menu";

/** The shape `appmenu.rs` deserialises. */
export interface NativeItem {
  id: string;
  label: string;
  accelerator?: string;
  enabled: boolean;
  separatorBefore: boolean;
  children: NativeItem[];
}
export interface NativeMenu {
  label: string;
  items: NativeItem[];
}

/**
 * Draft's normalised key names → Tauri's accelerator spellings.
 *
 * ⚠⚠ **An explicit table, not title-casing.** `keybindings.ts` normalises every
 * base key to lower case and `NAMED_BASE` is a CLOSED set, so the two vocabularies
 * are known on both sides — and naive casing gets them wrong in both directions:
 * `pageup` would become `Pageup` and `arrowup` would become `Arrowup`, neither of
 * which Tauri accepts. Anything absent here returns `undefined` and the row simply
 * carries no accelerator.
 */
const NAMED_TO_ACCELERATOR: Readonly<Record<string, string>> = {
  escape: "Escape",
  tab: "Tab",
  enter: "Enter",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  arrowup: "Up",
  arrowdown: "Down",
  arrowleft: "Left",
  arrowright: "Right",
};

/**
 * A normalised chord (`"mod+shift+s"`) → Tauri's accelerator (`"CmdOrCtrl+Shift+S"`).
 *
 * ⚠ **Built from the RAW chord, not from `keyOf`'s display string.** `keyOf`
 * renders `⌘S` for a human; parsing that back would be a lossy round trip through
 * a form designed for reading, and the failure would be a menu advertising the
 * wrong key.
 *
 * ⚠ `CmdOrCtrl`, not `Cmd`: the same portability reason the bindings store `mod`
 * rather than a platform's spelling.
 *
 * ⛔ Returns `undefined` for anything it does not fully understand. **A WRONG
 * accelerator is worse than none** — the menu would then advertise a key that
 * does something else, which is precisely the two-copies defect this file exists
 * to avoid, arriving by a different door.
 */
export function toAccelerator(chord: string | null | undefined): string | undefined {
  if (!chord) return undefined;
  const norm = normalizeChord(chord);
  if (!norm) return undefined;
  const parts = norm.split("+").filter(Boolean);
  if (!parts.length) return undefined;
  const key = parts.pop() as string;
  const out: string[] = [];
  for (const p of parts) {
    if (p === "mod") out.push("CmdOrCtrl");
    else if (p === "shift") out.push("Shift");
    else if (p === "alt") out.push("Alt");
    else return undefined; // an unknown modifier — say nothing rather than guess
  }
  if (key.length === 1) {
    // ⚠ Punctuation reaches Tauri as itself; only letters and digits are cased.
    return [...out, /^[a-z]$/.test(key) ? key.toUpperCase() : key].join("+");
  }
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) return [...out, key.toUpperCase()].join("+");
  const named = NAMED_TO_ACCELERATOR[key];
  // ⛔ Unknown key, no guess. Title-casing `key` would have produced `Pageup` and
  // `Arrowup`, which Tauri does not accept — the menu would then either fail to
  // build or, worse, build with a key that is not the one the drafter presses.
  return named ? [...out, named].join("+") : undefined;
}

/**
 * `&` is a MNEMONIC marker to the native menu library, and a single one is eaten.
 *
 * ⚠ Measured in Redline's built app: "Headers & Footers" arrived in the macOS bar
 * as "Headers  Footers". `&&` is the escape. ⚠ Applied only on the way to the
 * NATIVE menu — the in-window menu renders labels verbatim and would show the
 * doubled character.
 */
export function escapeMnemonic(label: string): string {
  return label.replace(/&/g, "&&");
}

/** A separator row: `appmenu.rs` skips it once it has emitted the separator. */
const SEPARATOR: NativeItem = {
  id: "",
  label: "",
  enabled: false,
  separatorBefore: true,
  children: [],
};

/**
 * Serialise `menus` for the native bar.
 *
 * `unavailable` is `MenuBar`'s own availability lookup, passed in rather than
 * recomputed — **the greyed-out rows must be the same rows**, and a second
 * availability source is the two-copies defect again.
 */
export function serialiseMenus(
  menus: readonly Menu[],
  unavailable: (commandId: string) => string | null,
): NativeMenu[] {
  const bindings = activeBindings();

  const walk = (items: readonly MenuItem[]): NativeItem[] => {
    const out: NativeItem[] = [];
    for (const it of items) {
      // ⚠ A header is a non-clickable caption in the in-window menu. macOS has no
      // such row, and rendering it as a disabled item would read as a broken
      // command, so it becomes a separator instead.
      if (it.header) {
        out.push(SEPARATOR);
        continue;
      }
      // ⛔ fix/112: a toolbar's toggle — echoed back as `toolbar:<id>`, which
      //   `MenuBar.runById` flips; its tick rides in the label, as the
      //   in-window row draws it.
      if (it.toolbar) {
        const on = toolbarVisible(useSettingsStore.getState().drafting, it.toolbar);
        out.push({
          id: `toolbar:${it.toolbar}`,
          label: escapeMnemonic(`${on ? "✓ " : ""}${labelOf(it)}`),
          accelerator: undefined,
          enabled: true,
          separatorBefore: !!it.separatorBefore,
          children: [],
        });
        continue;
      }
      if (it.chromeToggle) {
        const on = useSettingsStore.getState().drafting[it.chromeToggle];
        out.push({
          id: `chrome:${it.chromeToggle}`,
          label: escapeMnemonic(`${on ? "✓ " : ""}${labelOf(it)}`),
          accelerator: undefined,
          enabled: true,
          separatorBefore: !!it.separatorBefore,
          children: [],
        });
        continue;
      }
      const kids = it.children ? walk(it.children) : [];
      const why = it.command ? unavailable(it.command) : null;
      out.push({
        // ⚠ A submenu parent has no command and must echo nothing back.
        id: kids.length ? "" : (it.command ?? ""),
        label: escapeMnemonic(labelOf(it)),
        accelerator: kids.length ? undefined : toAccelerator(it.command ? chordFor(bindings, it.command) : null),
        // ⚠ A row with no command is not clickable even when available — enabling
        // it would give macOS a live row that does nothing.
        enabled: kids.length > 0 || (!!it.command && why === null),
        separatorBefore: !!it.separatorBefore,
        children: kids,
      });
    }
    return out;
  };

  return menus.map((m) => ({ label: escapeMnemonic(m.title), items: walk(m.items) }));
}

let lastJson = "";
/** Set once `set_app_menu` has actually SUCCEEDED — see `useNativeMenuBar`. */
let installed = false;
const watchers = new Set<(v: boolean) => void>();
let listening = false;
let runRef: ((commandId: string) => void) | undefined;

/**
 * Is this the macOS build, inside the Tauri shell?
 *
 * ⚠ Kept for readability at other call sites, but `syncNativeMenu` spells the
 * check out rather than calling this — `tauriDesktopOnly.test.ts` matches
 * `hasTauri()` TEXTUALLY, and an alias defeats it. A guard keyed to a name cannot
 * see a wrapper, and being exempted by my own helper is worse than one duplicated
 * condition.
 */
export function nativeMenuApplies(): boolean {
  return isMacPlatform() && hasTauri();
}

/**
 * Push `menus` to the native bar, and route clicks back to `run`.
 *
 * ⚠ Diffed against the last push: this is called on every render of the menu bar,
 * and rebuilding an NSMenu on each keystroke would flicker the bar and burn the
 * main thread. **Only a CHANGED tree crosses the boundary.**
 */
export async function syncNativeMenu(
  menus: readonly Menu[],
  unavailable: (commandId: string) => string | null,
  run: (commandId: string) => void,
): Promise<void> {
  // ⚠ Spelled out rather than `nativeMenuApplies()` — see the note on that helper.
  if (!isMacPlatform() || !hasTauri()) return;
  runRef = run;

  if (!listening) {
    // ⚠⚠ Set BEFORE the await, so a second render during registration cannot
    // register a second listener and run every command twice.
    listening = true;
    try {
      await listen<string>("native-menu", (e) => {
        // ⚠ An unknown id is not worth throwing over: the menu can outlive a
        // rebuild by a frame, and a click landing in that gap should do nothing
        // rather than crash the application.
        if (e.payload) runRef?.(e.payload);
      });
    } catch (e) {
      // ⛔ Caught so this function NEVER rejects — `MenuBar` voids the call, and a
      // rejecting promise there would be an unhandled rejection on every render.
      // The in-window bar stays, which is the correct degradation.
      listening = false;
      console.error("native menu events could not be subscribed:", e);
      return;
    }
  }

  const tree = serialiseMenus(menus, unavailable);
  const json = JSON.stringify(tree);
  if (json === lastJson) return;
  lastJson = json;
  try {
    await setAppMenu(tree);
    if (!installed) {
      installed = true;
      for (const w of watchers) w(true);
    }
  } catch (e) {
    /*
     * ⚠⚠ Reported, not thrown, AND `installed` stays false — which is what keeps
     * the in-window menu bar on screen. A native menu that failed to build must
     * not leave the drafter with NO menus at all; the app falls back to exactly
     * what Windows and Linux do.
     * ⚠ `lastJson` is cleared so the next render RETRIES rather than diffing
     * against a tree that was never installed.
     */
    lastJson = "";
    console.error("native menu could not be built — keeping the in-window bar:", e);
  }
}

/**
 * True once the system menu bar is CONFIRMED to hold the menus.
 *
 * ## ⚠⚠ IT IS "INSTALLED", NOT "IS macOS", AND THE DIFFERENCE IS THE FALLBACK
 *
 * Hiding the in-window bar on the platform check alone means a native menu that
 * failed to build leaves the drafter with **no menus at all** — every command
 * unreachable, from one rejected `invoke`. So the in-window bar stays until
 * `set_app_menu` has actually returned, and any failure simply leaves it showing:
 * the app degrades to exactly what it does on Windows and Linux, which is a
 * working product.
 *
 * ⚠ Subscribed rather than read once, because the confirmation arrives one tick
 * AFTER the first render — a plain read would latch `false` for the session.
 */
export function useNativeMenuBar(): boolean {
  const [on, setOn] = useState(installed);
  useEffect(() => {
    if (installed) {
      setOn(true);
      return;
    }
    watchers.add(setOn);
    // ⚠ A block body, not `void` — `delete` returns a boolean and the discard
    // idiom reads as a floating promise to any scanner looking for one.
    return () => {
      watchers.delete(setOn);
    };
  }, []);
  return on;
}

/** ⚠ Tests only — module state outlives a test file otherwise. */
export function resetNativeMenuForTest(): void {
  lastJson = "";
  installed = false;
  listening = false;
  runRef = undefined;
  watchers.clear();
}
