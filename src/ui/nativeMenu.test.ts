import { TOOLBAR_IDS } from "./toolbarIds";
import { describe, expect, it } from "vitest";
import { serialiseMenus, toAccelerator, escapeMnemonic, type NativeItem } from "./nativeMenu";
import { menuBar } from "./menu";
import { registry } from "../commands/registry";

/**
 * ⚠⚠⚠ **THE NATIVE MENU BAR MUST STAY A RENDERING OF `menu.ts`, NOT A COPY.**
 *
 * macOS shipped Tauri's stock File/Edit/View/Window/Help while Draft's real menus
 * lived inside the window — two bars, one hollow. The tempting fix is to declare
 * the menus again in Rust, which is the defect this family keeps rediscovering:
 * two copies of one list drift, and the copy advertising a key that does nothing
 * is the one nobody compares.
 *
 * These tests exist so that staying a rendering is CHECKED rather than intended.
 */

const nothingUnavailable = () => null;
const everythingUnavailable = () => "not now";

const flatten = (items: readonly NativeItem[]): NativeItem[] =>
  items.flatMap((i) => [i, ...flatten(i.children)]);

describe("⚠ toAccelerator — built from the RAW chord, never from the display form", () => {
  it("converts a normalised chord", () => {
    expect(toAccelerator("mod+s")).toBe("CmdOrCtrl+S");
    expect(toAccelerator("mod+shift+s")).toBe("CmdOrCtrl+Shift+S");
    expect(toAccelerator("alt+f4")).toBe("Alt+F4");
  });

  /**
   * ⛔⛔ **Title-casing would have been wrong in BOTH directions** — `pageup` →
   * `Pageup` and `arrowup` → `Arrowup`, neither of which Tauri accepts. The
   * mapping is an explicit table because both vocabularies are closed sets.
   */
  it("⛔⛔ named keys use Tauri's spelling, not a title-cased guess", () => {
    expect(toAccelerator("mod+pageup")).toBe("CmdOrCtrl+PageUp");
    expect(toAccelerator("mod+arrowup")).toBe("CmdOrCtrl+Up");
    expect(toAccelerator("mod+arrowright")).toBe("CmdOrCtrl+Right");
    expect(toAccelerator("escape")).toBe("Escape");
  });

  it("⚠ punctuation reaches Tauri as itself, uncased", () => {
    expect(toAccelerator("mod+,")).toBe("CmdOrCtrl+,");
  });

  /**
   * ⛔⛔ **The display form must NOT parse.** `keyOf` renders `⌘S` for a human, and
   * accepting it here would be a lossy round trip through a string designed for
   * reading — the failure being a menu that advertises the wrong key. Refusing is
   * the whole contract: a WRONG accelerator is worse than none.
   */
  it("⛔ refuses the ⌘ display form rather than guessing at it", () => {
    expect(toAccelerator("⌘S")).toBeUndefined();
    expect(toAccelerator("⌘⇧S")).toBeUndefined();
  });

  it("⛔ refuses an unknown modifier rather than dropping it", () => {
    expect(toAccelerator("hyper+s")).toBeUndefined();
    expect(toAccelerator("meta+super+s")).toBeUndefined();
  });

  it("⚠ nothing in, nothing out — an unbound command has no accelerator", () => {
    expect(toAccelerator(null)).toBeUndefined();
    expect(toAccelerator(undefined)).toBeUndefined();
    expect(toAccelerator("")).toBeUndefined();
  });
});

describe("⚠ escapeMnemonic", () => {
  /**
   * ⚠ Measured in Redline's built app: "Headers & Footers" reached the macOS bar
   * as "Headers  Footers" — the native library eats a single `&` as a mnemonic
   * marker.
   */
  it("⛔ doubles an ampersand, which the native bar would otherwise eat", () => {
    expect(escapeMnemonic("Headers & Footers")).toBe("Headers && Footers");
  });

  it("⚠ CONTROL — a label with no ampersand is untouched", () => {
    expect(escapeMnemonic("Save As…")).toBe("Save As…");
  });
});

describe("⛔ serialiseMenus — the shape the native bar is built from", () => {
  it("⚠ a header becomes a SEPARATOR, never a disabled row", () => {
    const out = serialiseMenus(
      [{ title: "T", items: [{ header: true, label: "Recent" }, { command: "file.save" }] }],
      nothingUnavailable,
    );
    const first = out[0].items[0];
    expect(first.label, "a header rendered as a row would read as a broken command").toBe("");
    expect(first.separatorBefore).toBe(true);
    expect(first.id).toBe("");
  });

  /**
   * ⛔ A submenu parent must echo NOTHING back. Giving it the child's id would run
   * a command on opening a submenu.
   */
  it("⛔ a submenu parent carries no id and no accelerator", () => {
    const out = serialiseMenus(
      [{ title: "T", items: [{ label: "More", children: [{ command: "file.save" }] }] }],
      nothingUnavailable,
    );
    const parent = out[0].items[0];
    expect(parent.id).toBe("");
    expect(parent.accelerator).toBeUndefined();
    expect(parent.enabled, "a submenu still opens").toBe(true);
    expect(parent.children).toHaveLength(1);
  });

  /**
   * ⚠⚠ The greyed rows must be the SAME rows as the in-window menu's, which is why
   * `MenuBar` passes its own `unavailable` in rather than this recomputing one.
   * A second availability source is the two-copies defect wearing another hat.
   */
  it("⛔⛔ availability comes from the caller — an unavailable command is disabled", () => {
    const menus = [{ title: "T", items: [{ command: "file.save" }] }] as const;
    expect(serialiseMenus(menus, nothingUnavailable)[0].items[0].enabled).toBe(true);
    expect(serialiseMenus(menus, everythingUnavailable)[0].items[0].enabled).toBe(false);
  });

  it("⚠ a row with no command is never enabled — macOS would show a live dead row", () => {
    const out = serialiseMenus([{ title: "T", items: [{ label: "Nothing" }] }], nothingUnavailable);
    expect(out[0].items[0].enabled).toBe(false);
  });
});

describe("⛔⛔ the REAL menu tree — this is the one definition, serialised", () => {
  const tree = serialiseMenus(menuBar(), nothingUnavailable);

  it("⚠ vacuity — the real tree is actually being walked", () => {
    expect(tree.length, "menuBar() produced no menus").toBeGreaterThan(3);
    expect(flatten(tree.flatMap((m) => m.items)).length).toBeGreaterThan(50);
  });

  /**
   * ⛔⛔ **Every id the native bar can echo back must be a command the registry
   * can run.** This is the assertion that makes "a rendering, not a copy" true:
   * an id that resolves to nothing is a row that looks live and does nothing,
   * which is exactly Stamp's dead shortcut in a different surface.
   */
  it("⛔⛔ every echoed id resolves to a registered command", () => {
    const orphans = flatten(tree.flatMap((m) => m.items))
      .filter((i) => i.id !== "")
      .map((i) => i.id)
      // ⚠ fix/112: `toolbar:<id>` is Window ▸ Toolbars' toggle, which `MenuBar.runById` flips.
      // `chrome:showRibbon` is Window ▸ Ribbon's toggle, which `MenuBar.runById` flips too.
      .filter(
        (id) =>
          !registry.get(id) &&
          !TOOLBAR_IDS.some((tb) => id === `toolbar:${tb}`) &&
          id !== "chrome:showRibbon",
      );
    expect(orphans, "these ids would echo back and run nothing").toEqual([]);
  });

  /** ⚠ A label the native bar cannot show is a row a drafter cannot identify. */
  it("⚠ every clickable row has a label", () => {
    const blank = flatten(tree.flatMap((m) => m.items)).filter((i) => i.id !== "" && !i.label);
    expect(blank).toEqual([]);
  });

  /**
   * ⚠ Accelerators are OPTIONAL but must be well formed where present — a
   * malformed one makes the whole menu fail to build in Rust, and `appmenu.rs`
   * only degrades one row because it retries without it.
   */
  it("⚠ every accelerator produced is in Tauri's form", () => {
    const bad = flatten(tree.flatMap((m) => m.items))
      .map((i) => i.accelerator)
      .filter((a): a is string => !!a)
      .filter((a) => !/^((CmdOrCtrl|Shift|Alt)\+)*[^+]+$/.test(a));
    expect(bad).toEqual([]);
  });
});
