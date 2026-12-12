// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesBar } from "./PropertiesBar";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";
import { RIBBON_DOCKS, isVertical } from "./ribbonLayout";
import { registry } from "../commands/registry";

/**
 * ⛔ **§11.6's DOCKING — the last genuinely-open item on `docs/internal/SCOPE_1_0.md` §3.**
 *
 * §11.6 said *"the editor's own bar docks to any edge and this one sits under the
 * menu bar"*, and called the fix **"a dockview arrangement"**. ⚠⚠ **It is not
 * one**: the bar renders in one of four SLOTS in the shell, exactly as the ribbon
 * already does, and no dockview is involved. The note named the wrong mechanism,
 * which is worth recording because it is what made this look larger than it is.
 *
 * ⚠ `@vitest-environment jsdom` per file, and the REAL store rather than
 * `renderToStaticMarkup` — under static rendering every component reading settings
 * through the zustand hook renders with the SHIPPED DEFAULTS whatever the store
 * holds, which is how an earlier feature here shipped with tests that passed on
 * nothing. See `propertiesBarCollapse.test.tsx` for the measurement.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const render = (): HTMLElement => {
  const d = new Drawing("d", "Test");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={d} />));
  return host;
};

const bar = (el: HTMLElement): HTMLElement => {
  const found = el.querySelector<HTMLElement>(".propbar");
  expect(found, "no .propbar rendered at all").not.toBeNull();
  return found!;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  // ⚠ Back to the SHIPPED default, not to "top" spelled again — if the default
  // ever moves, this restores whatever it became rather than pinning a stale one.
  useSettingsStore.getState().setDrafting({
    propertiesBarDock: useSettingsStore.getInitialState().drafting.propertiesBarDock,
  });
});

describe("⛔ the properties bar carries its dock", () => {
  /** ⚠ The upgrade promise: nobody's window rearranges itself. */
  it("⛔⛔ defaults to TOP, which is where it already sat", () => {
    expect(useSettingsStore.getInitialState().drafting.propertiesBarDock).toBe("top");
  });

  it("⚠ vacuity — the bar really renders and really carries a dock class", () => {
    const el = bar(render());
    expect(el.className).toContain("propbar-top");
  });

  /**
   * ⛔⛔ **Both directions.** A class that is always present and one that is never
   * present both pass a single-sided assertion, and "vertical" is the whole
   * behaviour: it is what turns the row into a column.
   */
  it("⛔⛔ only the SIDE docks are vertical", () => {
    for (const dock of RIBBON_DOCKS) {
      act(() => useSettingsStore.getState().setDrafting({ propertiesBarDock: dock }));
      const el = bar(render());
      expect(el.className, `${dock} named the wrong dock`).toContain(`propbar-${dock}`);
      expect(
        el.classList.contains("propbar-vertical"),
        `propbar-vertical was ${el.classList.contains("propbar-vertical")} for ${dock}`,
      ).toBe(isVertical(dock));
      act(() => root?.unmount());
      host?.remove();
    }
  });
});

/**
 * ⚠⚠ **ONE vocabulary for "an edge a bar docks to".** The ribbon asked first, so
 * the type is named for it; a parallel four-member union for the properties bar
 * would be the two-copies defect with a fresh chance to disagree the first time
 * anyone adds an edge.
 */
describe("⚠ the dock vocabulary is shared, not twinned", () => {
  it("⛔ every ribbon dock is a valid properties-bar dock", () => {
    for (const dock of RIBBON_DOCKS) {
      act(() => useSettingsStore.getState().setDrafting({ propertiesBarDock: dock }));
      expect(useSettingsStore.getState().drafting.propertiesBarDock).toBe(dock);
    }
  });
});

describe("⛔ PROPBARDOCK", () => {
  const def = registry.get("settings.propbardock");

  it("⚠ is registered and answers to a typed name", () => {
    expect(def, "settings.propbardock resolves to nothing").toBeDefined();
    expect(def!.aliases).toContain("propbardock");
  });

  /** A harness answering the one keyword prompt, and recording the echo. */
  const run = async (keyword: string) => {
    const echoes: string[] = [];
    await def!.run({
      getString: async () => ({ kind: "keyword" as const, keyword }),
      echo: (m: string) => echoes.push(m),
    } as never);
    return echoes;
  };

  it("⛔⛔ moves the bar to the edge asked for", async () => {
    await run("Left");
    expect(useSettingsStore.getState().drafting.propertiesBarDock).toBe("left");
    await run("Bottom");
    expect(useSettingsStore.getState().drafting.propertiesBarDock).toBe("bottom");
  });

  /**
   * ⛔⛔ **Docking a surface that is HIDDEN is a setting a drafter cannot see the
   * effect of.** RIBBONDOCK records that argument; this is the same one, and
   * without it PROPBARDOCK silently does nothing visible.
   */
  it("⛔⛔ shows the bar when it was hidden, and says so", async () => {
    act(() => useSettingsStore.getState().setDrafting({ showPropertiesBar: false }));
    const echoes = await run("Right");
    expect(useSettingsStore.getState().drafting.showPropertiesBar, "left it hidden").toBe(true);
    expect(echoes.join(" "), "moved it without mentioning it was hidden").toMatch(/PROPBAR 0/);
    act(() => useSettingsStore.getState().setDrafting({ showPropertiesBar: true }));
  });

  it("⚠ and says nothing about hiding when it was already showing", async () => {
    act(() => useSettingsStore.getState().setDrafting({ showPropertiesBar: true }));
    const echoes = await run("Top");
    expect(echoes.join(" ")).not.toMatch(/PROPBAR 0/);
  });

  /** ⚠ Cancelling must not move it — `getString` returning anything but a keyword. */
  it("⚠ a cancelled prompt leaves the dock alone", async () => {
    act(() => useSettingsStore.getState().setDrafting({ propertiesBarDock: "left" }));
    await def!.run({
      getString: async () => ({ kind: "cancelled" as const }),
      echo: () => {},
    } as never);
    expect(useSettingsStore.getState().drafting.propertiesBarDock).toBe("left");
  });
});
