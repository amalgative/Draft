/**
 * Keyboard focus for a MODAL surface: in on open, kept in while open, back out on close.
 *
 * ⚠⚠ **Found 2026-10-07, relayed from Sequence's accessibility pass.** The file chooser carried
 * `role="dialog"` and nothing else: no `aria-modal`, and Tab walked straight out of it, behind the
 * backdrop, into the ribbon and the command line — which then took Enter. None of Draft's other
 * modals (Settings, Plot, the model plot dialog, New drawing, Unsaved changes, Recovery, Updates)
 * kept Tab inside either, and none gave focus back on close: it dropped to `<body>`, where the
 * command line's own refocus rule is the only thing that ever recovers it.
 *
 * ⚠ **Portable, like the rest of `ui/common`: React and nothing of Draft's.** The rules are
 * Sequence's `src/common/modalFocus.ts` (the vendored licence module carries a third copy,
 * `licensing/ui/focusTrap.ts`). If one copy learns something, tell the others.
 *
 * The decisions are made without a DOM (`trapTarget`, `radioStops`, `returnTarget`, `topOfOrder`)
 * and the hook only asks; `modalFocus.test.tsx` holds them, and drives the hook in jsdom.
 */
import { useEffect, useRef, type RefObject } from "react";

/** What can take focus by Tab. Filtered further by `isTabbable` (disabled, hidden, inert, -1). */
export const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]';

/**
 * Where focus is when Tab is pressed, relative to the modal's tab stops:
 * - `on`: ON stop `index`;
 * - `between`: inside the modal but not on a stop (the frame itself, a row with `tabindex="-1"`),
 *   with `before` stops ahead of it in document order;
 * - `outside`: not in the modal at all.
 */
export type TrapPosition = { kind: "on"; index: number } | { kind: "between"; before: number } | { kind: "outside" };

/**
 * Where Tab (or Shift+Tab) should send focus, or `null` to let the browser move it as usual.
 *
 * - on the LAST stop and Tab → the first; on the FIRST and Shift+Tab → the last; anywhere else on a
 *   stop, the browser's own order (`null`);
 * - inside but between stops → the next stop each way, wrapping;
 * - outside → the first, or the last going backwards;
 * - no stops at all → the frame itself, so focus at least stays in the dialog.
 */
export function trapTarget<T>(items: readonly T[], at: TrapPosition, shift: boolean, frame: T): T | null {
  const n = items.length;
  if (n === 0) return frame;
  const first = items[0] as T;
  const last = items[n - 1] as T;
  if (at.kind === "outside") return shift ? last : first;
  if (at.kind === "between") {
    if (shift) return at.before > 0 ? (items[at.before - 1] as T) : last;
    return at.before < n ? (items[at.before] as T) : first;
  }
  if (shift && at.index === 0) return last;
  if (!shift && at.index === n - 1) return first;
  return null;
}

/**
 * The stops Tab really visits among `els` (document order): one per named radio group — the checked
 * one, else the first — as a browser does. Without this a group whose checked radio is not its last
 * looks like it has a stop after the real last one, and Tab walks out of the modal from there.
 */
export function radioStops<T>(els: readonly T[], radio: (el: T) => { name: string; checked: boolean } | null): T[] {
  return els.filter((el) => {
    const r = radio(el);
    if (!r || !r.name) return true;
    const group = els.filter((o) => radio(o)?.name === r.name);
    const checked = group.find((o) => radio(o)?.checked);
    return checked ? el === checked : el === group[0];
  });
}

/**
 * Where focus goes when the modal closes, or `null` to leave it.
 *
 * ⚠ Only focus the modal was holding is moved — on `<body>` (the focused control unmounted with the
 * dialog), or still inside it. If something else has taken focus meanwhile (the action the dialog
 * ran opened another one), that is where the person now is. Back to what had focus before the modal
 * opened if it is still on the page, else `fallback`.
 */
export interface ReturnScene<T> {
  active: T | null;
  isBody: (el: T) => boolean;
  /** Is this element inside the closing modal, or detached from the page with it? */
  inModal: (el: T) => boolean;
  remembered: T | null;
  isAttached: (el: T) => boolean;
  fallback: T | null;
}

export function returnTarget<T>(s: ReturnScene<T>): T | null {
  const held = s.active === null || s.isBody(s.active) || s.inModal(s.active);
  if (!held) return null;
  return s.remembered && s.isAttached(s.remembered) && !s.isBody(s.remembered) && !s.inModal(s.remembered)
    ? s.remembered
    : s.fallback;
}

/** Visible, enabled, not inert, not `tabindex="-1"` — a control Tab would really stop on. */
export function isTabbable(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.tabIndex < 0) return false;
  if (el.closest("[inert]")) return false;
  if (el.getClientRects().length === 0) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

/** The modal's tab stops, in document order. */
export function stopsIn(frame: Element): HTMLElement[] {
  const els = Array.from(frame.querySelectorAll<HTMLElement>(TABBABLE)).filter(isTabbable);
  return radioStops(els, (el) =>
    el instanceof HTMLInputElement && el.type === "radio" ? { name: el.name, checked: el.checked } : null,
  );
}

/**
 * One modal `useModalFocus` holds open: its frame, and the OTHER `aria-modal` elements already on
 * the page when it opened.
 */
export interface OpenModal<T> {
  frame: T;
  /** `aria-modal` elements present when this one opened — so, by construction, beneath it. */
  beneath: ReadonlySet<T>;
}

/**
 * The modals `useModalFocus` holds open right now, in the order they OPENED — the last is on top.
 * Module state, because two modals in different trees still have to agree on which is above.
 */
const openOrder: OpenModal<Element>[] = [];

/**
 * Is `frame` the modal on top, given what is open (`order`, oldest first) and every `aria-modal`
 * element on the page now (`present`)?
 *
 * ⚠⚠ **By the order they OPENED, never by where they sit in the document.** Draft's file chooser is
 * mounted ONCE, in `App`, BEFORE `NewFileDialog`; Plot, Settings and the model plot dialog sit
 * inside `Workspace`. So "New drawing ▸ Choose template…" opens a chooser that is EARLIER in the
 * document than the dialog under it, and "the last `aria-modal` in the document" — the vendored
 * licence trap's rule, and Sequence's until 2026-10-07 — would hand Tab to the dialog underneath.
 *
 * A modal this hook did not open (the vendored licence's Help dialogs keep their own trap) is above
 * a registered one only if it was not already on the page when that one opened.
 * A frame this hook does not know falls back to document order.
 */
export function topOfOrder<T>(frame: T, order: readonly OpenModal<T>[], present: readonly T[]): boolean {
  const live = order.filter((m) => present.includes(m.frame));
  const mine = live.find((m) => m.frame === frame);
  if (!mine) {
    const top = present[present.length - 1];
    return top === undefined || top === frame;
  }
  if (live[live.length - 1] !== mine) return false;
  const registered = new Set(live.map((m) => m.frame));
  return !present.some((el) => el !== frame && !registered.has(el) && !mine.beneath.has(el));
}

/** Every `aria-modal` on the page, in document order. */
function presentModals(): Element[] {
  return Array.from(document.querySelectorAll('[aria-modal="true"]'));
}

export function isTopModal(frame: Element): boolean {
  return topOfOrder(frame, openOrder, presentModals());
}

export interface ModalFocusOptions {
  /** Focus this on open instead of the first control (the name field of a Save, a list). */
  initial?: RefObject<HTMLElement | null>;
  /** Do not move focus on open — the component focuses something itself (`autoFocus`). */
  noInitialFocus?: boolean;
  /** Where focus goes on close when what had it before has gone. Default: nowhere. */
  fallback?: () => HTMLElement | null;
  /**
   * For a component that stays mounted and renders nothing while closed (`if (!open) return null`):
   * the trap starts when this turns true and gives focus back when it turns false. Default `true` —
   * a modal that unmounts to close.
   */
  open?: boolean;
}

/**
 * Keep keyboard focus in the modal `ref` points at while it is open, and give it back on close.
 *
 * ⚠ `ref` is the element carrying `role="dialog"` and `aria-modal="true"`; it is given
 * `tabIndex=-1` if it has none, so focus can rest on the frame when the modal holds no control.
 *
 * ⚠ Call it ABOVE any early `return null`, like every hook.
 */
export function useModalFocus(ref: RefObject<HTMLElement | null>, opts: ModalFocusOptions = {}): void {
  const { initial, noInitialFocus, fallback, open = true } = opts;
  /**
   * ⚠ What had focus is read at the RENDER that opens the modal, not in the effect: a child's
   * effects run before this one, and a child that focuses its own field (`autoFocus`) would
   * otherwise leave nothing outside the modal to remember.
   */
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") opener.current = document.activeElement;
  wasOpen.current = open;
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  useEffect(() => {
    const frame = ref.current;
    if (!open || !frame) return;
    const a = opener.current;
    const remembered = a instanceof HTMLElement && a !== document.body && !frame.contains(a) ? a : null;
    if (!frame.hasAttribute("tabindex")) frame.tabIndex = -1;
    if (!noInitialFocus && !frame.contains(document.activeElement)) {
      (initial?.current ?? stopsIn(frame)[0] ?? frame).focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!frame.isConnected || !isTopModal(frame)) return;
      const items = stopsIn(frame);
      const act = document.activeElement;
      let at: TrapPosition = { kind: "outside" };
      if (act && frame.contains(act)) {
        const index = items.indexOf(act as HTMLElement);
        at =
          index >= 0
            ? { kind: "on", index }
            : {
                kind: "between",
                before: items.filter((it) => act.compareDocumentPosition(it) & Node.DOCUMENT_POSITION_PRECEDING).length,
              };
      }
      const go = trapTarget<HTMLElement>(items, at, e.shiftKey, frame);
      if (go) {
        e.preventDefault();
        go.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    const entry: OpenModal<Element> = { frame, beneath: new Set(presentModals().filter((el) => el !== frame)) };
    openOrder.push(entry);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = openOrder.indexOf(entry);
      if (at >= 0) openOrder.splice(at, 1);
      const target = returnTarget<Element>({
        active: document.activeElement,
        isBody: (el) => el === document.body,
        inModal: (el) => frame.contains(el) || !el.isConnected,
        remembered,
        isAttached: (el) => el.isConnected,
        fallback: fallbackRef.current?.() ?? null,
      });
      if (target instanceof HTMLElement) target.focus();
    };
    // ⚠ Once per opening: the modal's open lifetime IS the trap's. `initial` is read at open.
  }, [open]);
}
