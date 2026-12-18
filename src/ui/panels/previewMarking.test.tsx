// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ActivityBar } from "./ActivityBar";
import { VISIBLE_PANELS, WINDOW_NOT_PANEL, isPanelBadged } from "../../commands/panels";
import { badged } from "../../licensing/core/stage";
import { VERSION } from "../../version";
import { labelOf, menuBar } from "../menu";
import { panelLabel, panelTitleById } from "../shellText";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { useSettingsStore } from "../../state/settingsStore";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";

/**
 * ⛔ **A PREVIEW panel is marked as one on every surface that lists it, and a shipped
 * one on none** (DRIVE ND1).
 *
 * `panels.ts` says the Parameters panel (`preview`) should meet a beta tester "marked
 * as a preview", and the Assistant is `preview` too — but `stage.ts`'s `badged()` had
 * no caller, so the tab, the rail button and its hint, and the Window menu all read
 * exactly as a finished panel's. Every one of them now goes through `panelShownLabel`
 * (the menu through a `preview` flag `labelOf` resolves, so the native menu has it
 * too), and this walks EVERY visible panel through EVERY surface rather than the two
 * preview panels of today.
 *
 * ⚠ The command TITLE is not one of these surfaces: it is the command's name, matched
 * by the palette's search, and `PARAMETERSPANEL`'s refusals name the panel in a sentence.
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  useSettingsStore.getState().setDrafting({ showAllActivityPanels: false });
  resetLanguageSource();
});

/** The shell's source, read as text (`windowClosePermission.test.ts`'s form). */
const SHELL = import.meta.glob("../App.tsx", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

const MARK = /\(preview\)$/;
const preview = VISIBLE_PANELS.filter((p) => p.stage === "preview");
const shipped = VISIBLE_PANELS.filter((p) => p.stage === "shipped");

function rail(): HTMLElement {
  useSettingsStore.getState().setDrafting({ showAllActivityPanels: true });
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<ActivityBar api={null} session={session} />));
  return host;
}

describe("⛔ preview panels are marked wherever they are listed", () => {
  it("⚠ the premise: preview badging follows stage.ts across channels", () => {
    expect(badged("preview", "beta")).toBe(true);
    expect(badged("preview", "release")).toBe(false);
    expect(preview).toEqual([]);
    expect(shipped.map((p) => p.id)).toEqual(expect.arrayContaining(["parameters", "assistant"]));
    expect(shipped.length).toBeGreaterThan(3);
    for (const p of VISIBLE_PANELS) expect(isPanelBadged(p), p.id).toBe(badged(p.stage, VERSION.channel));
  });

  it("⛔ its DOCK TAB — the one title every way of opening it takes", () => {
    setLanguageSource(() => "en-US");
    for (const p of preview) expect(panelTitleById(p.id), p.id).toBe(`${panelLabel(p)} (preview)`);
    for (const p of shipped) expect(panelTitleById(p.id), p.id).toBe(panelLabel(p));
    // ⚠ And the shell names its activity tabs through it, never the bare label —
    // `panel:toggle` used `panelLabel(def)` while the default layout and the retitle
    // used `panelTitleById`, so a reopened panel would have lost the mark.
    const app = Object.values(SHELL)[0]!.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(app).not.toMatch(/\bpanelLabel\(/);
    expect(app).toMatch(/title: panelTitleById\(def\.id\)/);
  });

  it("⛔ its RAIL button — the accessible name and the hint", () => {
    const el = rail();
    for (const p of VISIBLE_PANELS) {
      const name = p.stage === "preview" ? `${panelLabel(p)} (preview)` : panelLabel(p);
      const b = el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
      expect(b, `no rail button named "${name}"`).not.toBeNull();
      expect(b!.title.startsWith(`${name} — `), `${p.id}: ${b!.title}`).toBe(true);
      if (p.stage !== "preview") expect(b!.title, p.id).not.toMatch(/\(preview\)/);
    }
  });

  it("⛔ its WINDOW MENU row", () => {
    setLanguageSource(() => "en-US");
    const win = menuBar().find((m) => m.title === "Window")!;
    for (const p of VISIBLE_PANELS.filter((x) => !WINDOW_NOT_PANEL.has(x.id))) {
      const row = win.items.find((i) => i.command === `panel.${p.id}`)!;
      expect(labelOf(row), p.id).toBe(p.stage === "preview" ? `${panelLabel(p)} (preview)` : panelLabel(p));
    }
    // ⚠ Nothing else on the menu is marked.
    for (const i of win.items.filter((x) => !x.command?.startsWith("panel."))) {
      expect(labelOf(i)).not.toMatch(MARK);
    }
  });

  it("speaks the drafter's language", () => {
    setLanguageSource(() => "fr-FR");
    const params = shipped.find((p) => p.id === "parameters")!;
    expect(t("shell.panel.preview", { label: panelLabel(params) })).toBe(`${panelLabel(params)} (version préliminaire)`);
  });
});
