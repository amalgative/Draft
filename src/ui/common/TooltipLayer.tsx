import { useEffect, useState } from "react";
import {
  clearOf,
  placeTooltip,
  type TooltipBox,
  type TooltipPlacement,
} from "./tooltipPlace";

const SIDES: readonly string[] = ["left", "right", "top", "bottom"];

/**
 * The side a SURFACE asks its hints to open on, and the surface itself, from
 * the nearest `data-tip-side` at or above the control — or `undefined`, which
 * lets `placeTooltip` guess from the nearest window edge.
 *
 * ⚠⚠ **The guess is right for a strip and wrong for a SLAB.** It points inward
 * only from within 140px of a side, which a one-column rail always is — but the
 * ribbon docked to a side became widenable on 2026-10-07, and a button in its
 * third column sits 200px from the edge: the guess then hung its hint ABOVE the
 * button, over the one in the row before it. The surface knows which way the
 * drawing is, so it says — and the hint is placed off the SURFACE's edge
 * (`clearOf`), so it does not cover the button's neighbours either.
 */
export function requestedSide(
  el: Element,
): { side: TooltipPlacement; surface: Element } | undefined {
  const surface = el.closest("[data-tip-side]");
  const side = surface?.getAttribute("data-tip-side");
  return surface && side && SIDES.includes(side)
    ? { side: side as TooltipPlacement, surface }
    : undefined;
}

/**
 * Hover hints for every control in the application (spec.md §11.6, §11.3).
 *
 * ⚠⚠ **NOTHING SHOWED A TOOLTIP, and the cause was not a missing tooltip.** Every
 * control carries a `title` — and the house rule is that a button's
 * accessible name IS its `title`. But **native `title` tooltips do not render in
 * Tauri's WKWebView**, which is where Draft actually runs. And the fix for that was
 * already written: `Tooltip.tsx` exists, is styled in `tokens.css`, and its own
 * comment says "native HTML `title` tooltips are unreliable in Tauri/WKWebView".
 * **It had exactly ONE consumer — `Select.tsx`.** A component built for a problem,
 * correct, and wired to almost nothing.
 *
 * ⚠ **So this reads `title` from the DOM rather than asking every call site to wrap
 * itself.** ⚠⚠ Both sentences used to say **43**, and by 2026-08-14 `title=` occurred
 * **81 times over 33 files** under `src/ui` — which does not weaken the argument, it
 * doubles it, and that is exactly why a count was the wrong thing to write down. The
 * `Tooltip.tsx`-has-one-consumer claim beside it was CHECKED and still holds:
 * `Select.tsx` imports it, and `App.tsx` takes `TooltipLayer` rather than `Tooltip`.
 * One listener, every control — including every control added later,
 * which is the half a wrapper cannot give: the next button somebody writes gets a
 * hint without knowing this file exists. It is the same argument §11.4 makes for
 * generating the Window menu from the panel table rather than hand-listing it.
 *
 * ⚠ **The native tooltip is SUPPRESSED while ours is up**, or a browser that does
 * render `title` shows both. The attribute is put back on the way out, and it is
 * never removed from a FOCUSED control — an accessible name is what focus needs,
 * and only the mouse path is being replaced.
 */

/**
 * Is this control's accessible name something OTHER than its `title`?
 *
 * ⛔ **The side rail showed its hint TWICE** (DRIVE ND1) — ours, and the native
 * one under it. A click FOCUSES a button in WebKitGTK (unlike WebKit on macOS),
 * and the rail is a row of buttons a drafter clicks and then hovers again; the
 * focus exemption below then kept `title` on the button, and WebKitGTK drew it.
 *
 * ⚠ The exemption exists for a control whose `title` IS its accessible name.
 * A control named by `aria-label` (every rail button) does not need its `title`
 * for that, so it is suppressed whether focused or not, like any other hint.
 */
const namedElsewhere = (el: HTMLElement): boolean =>
  !!el.getAttribute("aria-label")?.trim() || !!el.getAttribute("aria-labelledby")?.trim();

/** How long the pointer must rest before a hint appears. */
const DELAY_MS = 350;

/** Where the text was taken from, so it can be put back. */
interface Held {
  el: HTMLElement;
  text: string;
}

export function TooltipLayer() {
  const [box, setBox] = useState<TooltipBox | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let held: Held | null = null;

    /** Put the `title` back, so the accessible name survives our borrowing it. */
    const restore = (): void => {
      if (held) {
        // Only if nothing else has set one since — a re-render may have.
        if (!held.el.getAttribute("title")) held.el.setAttribute("title", held.text);
        held = null;
      }
    };

    const hide = (): void => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      restore();
      setBox(null);
    };

    const onOver = (e: PointerEvent): void => {
      const from = e.target;
      if (!(from instanceof Element)) return;
      // ⚠ Still inside the control we hold: its `title` is off (fix/122), so
      //   `closest` would no longer find it and would read this as leaving.
      if (held && held.el.contains(from)) return;
      const el = from.closest("[title]");
      // ⚠ A tooltip for the element the pointer is on NOW. Without the hide, moving
      // between two buttons leaves the first one's hint under the second's pointer.
      if (!(el instanceof HTMLElement) || el === held?.el) {
        if (!el) hide();
        return;
      }
      hide();
      const title = el.getAttribute("title");
      if (!title) return;
      /*
        ⛔⛔ fix/122 — **taken off NOW, on arrival, not when our hint appears.** The
        rail still showed two hints in WebKitGTK: WebKit picks a tooltip's text
        from the element under the pointer on each MOVE, and GTK shows it after its
        own delay — so a `title` still present on the last move before the pointer
        rested was shown natively, however promptly we removed it 350 ms later.
        Gone before that move, there is nothing for WebKit to pick up.
        Suppressed only for the POINTER path; a focused control keeps its name —
        unless its name is NOT the title (`namedElsewhere`). `hide` puts it back.
      */
      held = { el, text: title };
      if (document.activeElement !== el || namedElsewhere(el)) el.removeAttribute("title");
      timer = setTimeout(() => {
        // Re-read at the moment of showing: 350 ms is long enough for a control to
        // re-render with a different hint, and the stale one would be a lie. A
        // re-render that changed it put the attribute back, so take that one too.
        const fresh = el.getAttribute("title");
        const now = fresh ?? title;
        held = { el, text: now };
        if (fresh && (document.activeElement !== el || namedElsewhere(el))) el.removeAttribute("title");
        setText(now);
        const asked = requestedSide(el);
        const r = el.getBoundingClientRect();
        setBox(
          placeTooltip(
            asked ? clearOf(r, asked.surface.getBoundingClientRect(), asked.side) : r,
            {
              width: window.innerWidth,
              height: window.innerHeight,
            },
            asked?.side,
          ),
        );
      }, DELAY_MS);
    };

    document.addEventListener("pointerover", onOver, true);
    // A click opens something — a menu, a popup, a command — and a hint left over
    // it is in the way of the thing the drafter just asked for.
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("pointercancel", hide, true);
    // The anchor's rect is viewport-relative, so anything that moves it invalidates
    // the position rather than merely dating it.
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("pointercancel", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);

  if (!box || !text) return null;
  return (
    <div
      className="tooltip"
      // ⚠ `aria-hidden`, and NOT `role="tooltip"`: the text is the control's own
      // accessible name, which a screen reader already reads. Announcing it here
      // as well would say everything twice.
      aria-hidden="true"
      data-placement={box.placement}
      data-align={box.align}
      style={{ left: box.x, top: box.y }}
    >
      {text}
    </div>
  );
}
