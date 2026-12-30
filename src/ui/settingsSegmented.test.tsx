// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SettingsPanel } from "./SettingsPanel";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { t } from "../i18n/t";

/**
 * ⛔ The Settings window's Ribbon rows are SEGMENTED — every choice on show —
 * and they change the setting (reported 2026-10-07: the ribbon's sizes and docks
 * had shipped behind dropdowns and a typed command, and went unnoticed as a
 * result).
 *
 * ⚠⚠ And the row is not a `<label>`. A click on a label's caption is
 * re-dispatched to its first control, which for a segmented row is the FIRST
 * SEGMENT — so a drafter clicking the word "Dock" would dock the ribbon at the
 * top. Asserted by clicking the caption, not by reading the tag alone.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const DEFAULTS = useSettingsStore.getInitialState().drafting;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  useSettingsStore.getState().setDrafting({
    ribbonDock: DEFAULTS.ribbonDock,
    ribbonIconSize: DEFAULTS.ribbonIconSize,
    ribbonAlign: DEFAULTS.ribbonAlign,
  });
});

const open = (): HTMLElement => {
  const d = new Drawing("d", "Test");
  const session = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <SettingsPanel open onClose={() => {}} session={session} openGroup={{ group: "Interface", at: 1 }} />,
    ),
  );
  // The Ribbon sub-tab: the segmented rows live there.
  const tab = [...document.querySelectorAll<HTMLElement>("button")].find(
    (b) => b.textContent === t("settings.sub.ribbon"),
  );
  expect(tab, "no Ribbon sub-tab in Interface").toBeDefined();
  act(() => tab!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  return document.body;
};

/** The settings row whose COMMAND chip reads `command`. */
const rowFor = (el: HTMLElement, command: string): HTMLElement => {
  const chip = [...el.querySelectorAll<HTMLElement>(".frow .menu-chord")].find(
    (c) => c.textContent === command,
  );
  expect(chip, `no row for ${command}`).toBeDefined();
  return chip!.closest<HTMLElement>(".frow")!;
};

const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });

describe("⛔ the ribbon's Settings rows are segmented", () => {
  it("⛔ the three rows are marked segmented in the schema, and only short ones", () => {
    const seg = ALL_SETTING_ROWS.filter((r) => r.control.kind === "choice" && r.control.segmented);
    // ⚠ fix/111: the properties bar's Small / Medium / Large joined the ribbon's three.
    expect(seg.map((r) => r.key).sort()).toEqual([
      // ⛔ fix/124: where the activity bar sits — Left / Right / Top / Bottom.
      "activityBarPosition",
      "gripStyle",
      "propBarSize",
      "ribbonAlign",
      "ribbonDock",
      "ribbonIconSize",
      // ⚠ fix/114: each toolbar's place, `toolbarDock.<id>`, is a DROPDOWN now —
      //   the four edges and Floating are five, too many for one segmented row.
      // ⛔ fix/121: rows or columns per EDGE (fix/113 had one per toolbar), 1–4.
      "toolbarEdgeLines.bottom",
      "toolbarEdgeLines.left",
      "toolbarEdgeLines.right",
      "toolbarEdgeLines.top",
      // 3D trackpad nav mode toggle (Auto / Trackpad / Mouse).
      "trackpadNav3d",
      // ⛔ fix/125: the theme — Dark / Light / OLED / System (sorted last).
      "uiTheme",
      "view3dNavMode",
    ]);
    for (const r of seg) {
      if (r.control.kind !== "choice") continue;
      expect(r.control.options.length, r.key).toBeLessThanOrEqual(4);
    }
  });

  it("⛔⛔ Dock shows all four, the current one lit, and a segment sets it", () => {
    const row = rowFor(open(), "RIBBONDOCK");
    const segs = [...row.querySelectorAll<HTMLButtonElement>(".seg-btn")];
    expect(segs.map((s) => s.textContent)).toEqual([
      t("interface.dock.top"),
      t("interface.dock.bottom"),
      t("interface.dock.left"),
      t("interface.dock.right"),
    ]);
    expect(segs[0]!.getAttribute("aria-checked")).toBe("true");
    click(segs[3]!);
    expect(useSettingsStore.getState().drafting.ribbonDock).toBe("right");
    expect(segs[3]!.getAttribute("aria-checked")).toBe("true");
  });

  it("⛔⛔ clicking the row's CAPTION does not choose the first segment", () => {
    useSettingsStore.getState().setDrafting({ ribbonIconSize: "large" });
    const row = rowFor(open(), "RIBBONICONS");
    expect(row.tagName, "a <label> re-dispatches a caption click to its first control").not.toBe("LABEL");
    const caption = row.querySelector<HTMLElement>(":scope > span")!;
    click(caption);
    expect(useSettingsStore.getState().drafting.ribbonIconSize).toBe("large");
  });

  it("⚠ Icon size sets the size", () => {
    const row = rowFor(open(), "RIBBONICONS");
    const small = [...row.querySelectorAll<HTMLButtonElement>(".seg-btn")].find(
      (b) => b.textContent === t("interface.iconSize.small"),
    );
    click(small!);
    expect(useSettingsStore.getState().drafting.ribbonIconSize).toBe("small");
  });
});
