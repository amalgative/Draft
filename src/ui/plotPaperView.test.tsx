// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PlotPaperView, visiblePaper, type PaperPicture } from "./PlotPaperView";
import { zoomAt, type PaperArea, type PreviewCamera } from "./common/plotCamera";
import { t } from "../i18n/t";

/**
 * The LIVE preview's surface (added 2026-10-07): it redraws on every change
 * with no refresh step, it debounces a burst of changes into one compose, it
 * keeps the previous picture until the next one is drawn, and it zooms.
 *
 * ⚠ jsdom has no 2D canvas, so the PAINT is not observed here — that half is
 * `livePlotExact.test.ts`, against poppler. What is observed is the SCHEDULE:
 * what was composed, what was drawn, for which area, and what was let go.
 */
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

const PAGE: PaperArea = { min: { x: 0, y: 0 }, max: { x: 12, y: 9 } };
const CAM: PreviewCamera = { scale: 50, center: { x: 6, y: 4.5 }, width: 600, height: 450 };

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** A picture that records what it was asked to draw and whether it was released. */
function picture(tag: string, log: string[]): PaperPicture {
  return {
    kind: "ready",
    draw: async (area) => {
      log.push(`draw ${tag} ${area.min.x.toFixed(2)},${area.min.y.toFixed(2)}`);
      return { tag } as unknown as CanvasImageSource;
    },
    close: () => log.push(`close ${tag}`),
  };
}

interface Rig {
  log: string[];
  composed: string[];
  quick: string[];
  cameras: PreviewCamera[];
  expanded: boolean[];
  /** Resolve the compose started for `fingerprint`. */
  resolve: (fingerprint: string) => Promise<void>;
  render: (fingerprint: string, camera?: PreviewCamera) => void;
}

function rig(): Rig {
  const log: string[] = [];
  const composed: string[] = [];
  const quick: string[] = [];
  const cameras: PreviewCamera[] = [];
  const expanded: boolean[] = [];
  const pending = new Map<string, () => void>();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const render = (fingerprint: string, camera: PreviewCamera = CAM) =>
    act(() =>
      root!.render(
        <PlotPaperView
          page={PAGE}
          fingerprint={fingerprint}
          compose={() => {
            composed.push(fingerprint);
            return new Promise<PaperPicture>((done) => pending.set(fingerprint, () => done(picture(fingerprint, log))));
          }}
          quick={(area) => {
            quick.push(`${fingerprint} ${area.min.x.toFixed(2)}`);
            return { quick: fingerprint } as unknown as CanvasImageSource;
          }}
          camera={camera}
          onCamera={(c) => cameras.push(c)}
          onResize={() => {}}
          onFit={() => {}}
          fitLabel="Fit"
          printedScale={96}
          expanded={false}
          onExpanded={(next) => expanded.push(next)}
        />,
      ),
    );
  const resolve = async (fingerprint: string) => {
    const go = pending.get(fingerprint);
    if (!go) throw new Error(`nothing composing for ${fingerprint}`);
    await act(async () => {
      go();
      await Promise.resolve();
    });
    // The draw that follows is a promise too.
    await act(async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    });
  };
  return { log, composed, quick, cameras, expanded, resolve, render };
}

const state = (): string => host!.querySelector('[data-testid="plot-preview-state"]')?.textContent ?? "";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

describe("⚠⚠ LIVE: a change recomposes, with no refresh step", () => {
  it("the first picture is composed at once, and drawn from the file", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    expect(r.composed).toEqual(["A"]);
    expect(state()).toBe(t("plot.preview.updating"));
    await r.resolve("A");
    expect(r.log).toEqual(["draw A 0.00,0.00"]);
    // ⚠ The claim is EARNED: shown only once the file itself is on screen.
    expect(state()).toBe(t("plot.preview.exact"));
  });

  it("⚠⚠ a burst of changes is ONE compose, of the last — debounced 150 ms", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    await r.resolve("A");
    r.render("B");
    await act(async () => vi.advanceTimersByTime(60));
    r.render("C");
    await act(async () => vi.advanceTimersByTime(60));
    r.render("D");
    await act(async () => vi.advanceTimersByTime(149));
    expect(r.composed, "composed before the debounce ran out").toEqual(["A"]);
    await act(async () => vi.advanceTimersByTime(1));
    expect(r.composed).toEqual(["A", "D"]);
    // The stand-in went up for the first picture and then for D alone — never for B or C.
    expect(r.quick).toEqual(["A 0.00", "D 0.00"]);
  });

  it("⚠⚠ the PREVIOUS picture is kept until the next one is drawn — nothing flashes", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    await r.resolve("A");
    r.render("B");
    await act(async () => vi.advanceTimersByTime(150));
    // A is still the page in force while B composes; it is released only when B arrives.
    expect(r.log).not.toContain("close A");
    expect(state()).toBe(t("plot.preview.updating"));
    await r.resolve("B");
    expect(r.log).toEqual(["draw A 0.00,0.00", "close A", "draw B 0.00,0.00"]);
    expect(state()).toBe(t("plot.preview.exact"));
  });

  it("⚠ a compose overtaken by a newer change is dropped and released, never shown", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    r.render("B");
    await act(async () => vi.advanceTimersByTime(150));
    await r.resolve("A");
    expect(r.log).toEqual(["close A"]);
    await r.resolve("B");
    expect(r.log).toEqual(["close A", "draw B 0.00,0.00"]);
  });

  it("back to the answers already on screen inside the debounce: nothing is composed", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    await r.resolve("A");
    r.render("B");
    await act(async () => vi.advanceTimersByTime(50));
    r.render("A");
    await act(async () => vi.advanceTimersByTime(500));
    await act(async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    });
    expect(r.composed).toEqual(["A"]);
    expect(state()).toBe(t("plot.preview.exact"));
  });
});

describe("ZOOMABLE: a pan or a zoom redraws the file at the new view, and composes nothing", () => {
  it("a new camera is a new DRAW of the same page, for the area now in view", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    await r.resolve("A");
    r.render("A", { ...CAM, scale: 200, center: { x: 3, y: 3 } });
    await act(async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    });
    expect(r.composed).toEqual(["A"]);
    expect(r.log).toEqual(["draw A 0.00,0.00", "draw A 1.50,1.88"]);
  });

  it("⚠ while new answers compose, a pan is drawn by the STAND-IN, not by the page just left", async () => {
    const r = rig();
    r.render("A");
    await act(async () => vi.advanceTimersByTime(0));
    await r.resolve("A");
    r.render("B");
    await act(async () => vi.advanceTimersByTime(150));
    r.render("B", { ...CAM, scale: 200, center: { x: 3, y: 3 } });
    await act(async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    });
    expect(r.log).toEqual(["draw A 0.00,0.00"]);
    expect(r.quick).toEqual(["A 0.00", "B 0.00", "B 1.50"]);
  });

  it("the wheel zooms about the cursor", () => {
    const r = rig();
    r.render("A");
    const box = host!.querySelector<HTMLElement>('[data-testid="plot-paper-view"]')!;
    const canvas = box.querySelector("canvas")!;
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, right: 610, bottom: 470, width: 600, height: 450, x: 10, y: 20, toJSON: () => ({}) });
    act(() => {
      box.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: 110, clientY: 120, bubbles: true, cancelable: true }));
    });
    expect(r.cameras).toEqual([zoomAt(CAM, { x: 100, y: 100 }, 1.15)]);
  });

  it("ACTUAL SIZE zooms to the printed scale, and the bar says how big the picture is", () => {
    const r = rig();
    r.render("A", { ...CAM, scale: 48 });
    expect(host!.querySelector('[data-testid="plot-zoom"]')?.textContent).toBe(
      t("plot.preview.zoomPercent", { percent: 50 }),
    );
    const button = [...host!.querySelectorAll("button")].find((b) => b.textContent === t("plot.preview.actualSize"));
    act(() => button!.click());
    expect(r.cameras).toEqual([{ ...CAM, scale: 96 }]);
  });

  it("BIGGER: the Large preview toggle asks the host to give the picture the window", () => {
    const r = rig();
    r.render("A");
    const toggle = host!.querySelector<HTMLElement>('[role="switch"]')!;
    expect(toggle.textContent).toContain(t("plot.preview.expand"));
    act(() => toggle.click());
    expect(r.expanded).toEqual([true]);
  });
});

describe("visiblePaper", () => {
  it("asks for the visible paper at DEVICE pixels — sharp on a 2× screen", () => {
    expect(visiblePaper(CAM, PAGE, 2)).toEqual({ area: PAGE, widthPx: 1200, heightPx: 900 });
  });
  it("is clipped to the paper, and null when the paper is off screen", () => {
    const zoomed = visiblePaper({ ...CAM, scale: 100, center: { x: 1, y: 1 } }, PAGE, 1)!;
    expect(zoomed.area).toEqual({ min: { x: 0, y: 0 }, max: { x: 4, y: 3.25 } });
    expect(visiblePaper({ ...CAM, center: { x: 100, y: 100 } }, PAGE, 1)).toBeNull();
  });
});
