// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ParametersPanel } from "./ParametersPanel";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { graphEdit } from "../../engine/commands/graphCommands";
import { HEIGHT, WIDTH, frameGraph, frameSystem } from "../../engine/system/__fixtures__/frameSystem";
import { CommandSession } from "../../commands/session";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { givesWay, rigidTables } from "../../testing/narrowDock";

/**
 * ⛔ **A long parameter name does not squeeze the VALUE column** (DRIVE ND1).
 *
 * Measured in WebKitGTK at the panel's 280 px floor: with a parameter named
 * `OverallFlangeWidthIncludingLips` the name column held its whole width, the value
 * boxes shrank from 114 px to 68 (text 94 px wide in a 66 px box), and
 * `98765432.125` showed as `98765432.12` — a believable number with digits hidden.
 * With the name wrapping anywhere the box is 114 px again and the name takes two
 * lines.
 *
 * ⛔ **And a value too long for ANY box says so**: an input clips silently, so the box
 * ends in "…" (`text-overflow`, which WebKitGTK draws on an unfocused input —
 * snapshotted, `1234567890123…`) and carries the whole value as its tooltip.
 *
 * ⚠ jsdom lays nothing out: like `materialsPanelOverflow.test.tsx`, these read the
 * inline styles whose absence was measured (`testing/narrowDock.ts`).
 */

const LONG = "OverallFlangeWidthIncludingLips";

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
  resetLanguageSource();
});

function render(): HTMLElement {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "Frame");
  drawing.setSystem(frameSystem([{ ...WIDTH, name: LONG, value: 98765432.125, range: undefined }, HEIGHT]));
  const r = graphEdit(drawing, frameGraph(), "Graph text");
  if ("refusal" in r) throw new Error(r.refusal.key);
  historyFor(drawing).execute(r.command);
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<ParametersPanel drawing={drawing} session={session} />));
  return host;
}

describe("⛔ the Parameters panel's value column keeps its width", () => {
  it("⛔ the table has a column that gives way in every row — the NAME, which wraps anywhere", () => {
    const el = render();
    expect(el.querySelectorAll("table")).toHaveLength(1);
    expect(rigidTables(el)).toEqual([]);
    const name = [...el.querySelectorAll<HTMLTableCellElement>('tr[data-parameter="a-1"] td')].find(
      (c) => c.textContent === LONG,
    );
    expect(name, "no cell holds the parameter's name").toBeDefined();
    expect(givesWay(name!)).toBe(true);
  });

  it("⛔ a value box ellipsizes rather than clipping, and carries the whole value as its tooltip", () => {
    const el = render();
    const box = el.querySelector<HTMLInputElement>(`input[aria-label="${LONG}"]`)!;
    // ⚠ The premise: the box holds the long value.
    expect(box.value).toBe("98765432.1250");
    expect(box.style.textOverflow).toBe("ellipsis");
    expect(box.title).toBe(box.value);
  });
});
