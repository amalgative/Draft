// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PlotPreview } from "./PlotPreview";
import { Drawing } from "../engine/scene/drawing";
import { PAPER_SIZES } from "../engine/scene/layout";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import type { PlotSetup } from "./common/plotDialogModel";

/**
 * The PLOT dialog and the presets (decided 2026-10-06): it OPENS on the drawing's
 * default preset, shows COLOUR / GREY / MONO and the lineweights toggle as that
 * preset says, marks the default in the list, and "Make this the default"
 * moves it — read from the rendered tree and from the drawing, in jsdom.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

// ⚠ jsdom has no ResizeObserver and the preview surface measures itself with
// one; a do-nothing stand-in leaves the picture unmeasured, which this test
// does not read.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

const BASE: PlotSetup = {
  name: "Grey issue",
  paperIs: "sheet",
  scaleMode: { kind: "actual" },
  areaId: "sheet",
  monochrome: true,
  ink: "gray",
  lineweights: false,
};

function open(build: (d: Drawing) => void): { d: Drawing; el: HTMLElement } {
  const d = new Drawing("d", "Test");
  const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(sheet.id);
  d.add(makeLine("l", pt(1, 1), pt(10, 1), "0"));
  build(d);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PlotPreview open drawing={d} layoutId={sheet.id} onClose={() => {}} />));
  return { d, el: host };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const byLabel = (el: HTMLElement, label: string): HTMLElement => {
  const found = el.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  expect(found, `nothing labelled ${label}`).not.toBeNull();
  return found!;
};

describe("the PLOT dialog opens on the drawing's DEFAULT preset", () => {
  it("shows GREY and lineweights OFF because the default says so", () => {
    const { el } = open((d) => d.savePageSetup({ ...BASE, default: true }));
    expect(byLabel(el, "Plot in").textContent).toContain("Gray");
    expect(byLabel(el, "Plot lineweights").getAttribute("aria-checked")).toBe("false");
  });

  it("without a default it opens in COLOUR with lineweights ON — the old dialog", () => {
    const { el } = open(() => {});
    expect(byLabel(el, "Plot in").textContent).toContain("Color");
    expect(byLabel(el, "Plot lineweights").getAttribute("aria-checked")).toBe("true");
  });

  it("marks the default in the list, and 'Make this the default' moves it", () => {
    const { d, el } = open((dr) => {
      dr.savePageSetup({ ...BASE, default: true });
      dr.savePageSetup({ ...BASE, name: "Check", ink: "color", monochrome: false });
      dr.layouts()[0]!.pageSetup = "Check";
    });
    expect(byLabel(el, "Page setup").textContent).toContain("Check");
    const button = [...el.querySelectorAll("button")].find((b) => b.textContent === "Make this the default");
    expect(button, "no Make-default button for a non-default preset").toBeDefined();
    act(() => button!.click());
    expect(d.defaultPageSetup()?.name).toBe("Check");
    expect(d.pageSetups().filter((s) => s.default)).toHaveLength(1);
  });
});
