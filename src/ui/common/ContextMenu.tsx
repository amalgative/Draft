import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Segmented } from "./Segmented";

export interface ContextMenuItem {
  label: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Draw a thin divider above this item. */
  separatorBefore?: boolean;
  /**
   * A row that PICKS one of a few values rather than doing one thing: `label`
   * is the question, and the choices sit beside it as a `Segmented` control
   * with the current one lit. Choosing one runs its `onClick` and closes the
   * menu.
   *
   * ⚠ The row's own `onClick` is NOT called — a press on the caption beside the
   * segments does nothing rather than guessing which value was meant. It stays a
   * required field so that every existing reader of `onClick()` keeps compiling;
   * a choice row passes a no-op.
   */
  choices?: readonly ContextMenuChoice[];
}

/** One value in a `choices` row. */
export interface ContextMenuChoice {
  label: ReactNode;
  checked: boolean;
  onClick: () => void;
  title?: string;
}

interface ContextMenuProps {
  /** Anchor point in viewport (client) pixels — usually the right-click position. */
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

/**
 * A body-portaled right-click menu, positioned at the cursor and flipped away
 * from the nearest window edge. Reuses the square `.uisel-popup` styling shared
 * with Select. Closes on item choice, click-away, scroll, or Escape.
 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Place at the cursor, nudged back inside the viewport if it would overflow.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 6;
    let left = x;
    let top = y;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, x - r.width);
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, y - r.height);
    setPos({ left, top });
  }, [x, y]);

  // Dismiss on Escape or any scroll; click-away is handled by the backdrop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    // A scroll INSIDE the menu (a tall one, capped to the viewport) is not a scroll away.
    const onScroll = (e: Event) => (e.target instanceof Node && ref.current?.contains(e.target) ? undefined : onClose());
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  return createPortal(
    <>
      {/*
       * Full-window backdrop catches the click-away (and any right-click).
       *
       * ⚠⚠⚠ **10001/10002, AND THESE TWO NUMBERS ARE WHY THE CLASS BELOW IS NOT
       * ENOUGH.** The menu carries `uisel-popup`, whose rule in `tokens.css`
       * says `z-index: 10000` — and an INLINE style beats a class, so the
       * computed value was **321** and the stylesheet's 10000 was never in
       * force. `.tooltip` is 9000, so a hover hint painted OVER a menu the
       * drafter had opened on purpose.
       *
       * ⚠ Measured in the running app rather than reasoned about: with a
       * tooltip up and a context menu open, `getComputedStyle` returned 9000
       * and 321, both elements sat in the ROOT stacking context (every ancestor
       * `position: static`, `z-index: auto`), and their rects overlapped.
       *
       * ⚠⚠ **`elementFromPoint` says the MENU is on top and it is the wrong
       * instrument** — the tooltip is `pointer-events: none`, so that call
       * answers "what receives the pointer", not "what is painted". It made the
       * defect look absent. Which arguably makes the bug worse than it reads:
       * the menu is covered but still clickable, so it looks blocked and is not.
       *
       * ⚠ ABOVE `.uisel-popup`'s 10000, not level with it: among equal
       * z-indexes DOM order decides, and nobody decided that. A menu somebody
       * opened on purpose should sit over a list and over a hover hint.
       *
       * ⛔ 10201/10202 since 2026-10-07: the file chooser rose above the licence
       * gate (10000), the tooltip above it (10100) and `.uisel-popup` to 10200,
       * and this menu — which the chooser opens on a right-click — with them.
       *
       * ⚠⚠⚠ **FOUND BY THE SEQUENCE SESSION, correcting a claim I had made from
       * one file read.** I grepped this file for `uisel-popup`, saw the class,
       * and told two other repos that Draft "sets no inline z-index". I had not
       * grepped for `zIndex`. All five Amalgative apps carried 320/321.
       * `inlineZIndex.test.ts` now reads these numbers out of this file, so
       * the guard measures the value that is IN FORCE rather than the one the
       * stylesheet declares.
       */}
      <div
        style={{ position: "fixed", inset: 0, zIndex: 10201 }}
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        role="menu"
        className="uisel-popup context-menu"
        style={{
          position: "fixed",
          left: pos?.left ?? -9999,
          top: pos?.top ?? -9999,
          zIndex: 10202,
          visibility: pos ? "visible" : "hidden",
        }}
      >
        {items.map((it, i) =>
          it.choices ? (
            <div
              key={i}
              role="group"
              className="context-menu-choices"
              style={it.separatorBefore ? { borderTop: "1px solid var(--border)", marginTop: 2, paddingTop: 4 } : undefined}
              // ⚠ Swallowed so a press on the caption keeps the menu open and
              // the focus where it was; only a SEGMENT acts.
              onPointerDown={(e) => e.preventDefault()}
            >
              <span className="context-menu-choices-label">{it.label}</span>
              <Segmented
                compact
                value={String(it.choices.findIndex((c) => c.checked))}
                options={it.choices.map((c, j) => ({
                  value: String(j),
                  label: c.label,
                  ...(c.title ? { title: c.title } : {}),
                }))}
                onChange={(v) => {
                  it.choices?.[Number(v)]?.onClick();
                  onClose();
                }}
              />
            </div>
          ) : (
            <div
              key={i}
              role="menuitem"
              aria-disabled={it.disabled || undefined}
              className={"uisel-option" + (it.disabled ? " disabled" : "")}
              style={it.separatorBefore ? { borderTop: "1px solid var(--border)", marginTop: 2, paddingTop: 4 } : undefined}
              onPointerDown={(e) => {
                e.preventDefault();
                if (it.disabled) return;
                it.onClick();
                onClose();
              }}
            >
              {it.label}
            </div>
          ),
        )}
      </div>
    </>,
    document.body,
  );
}
