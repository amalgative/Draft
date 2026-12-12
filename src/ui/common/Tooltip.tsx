import {
  cloneElement,
  useCallback,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { placeTooltip, type TooltipBox, type TooltipPlacement } from "./tooltipPlace";

type Placement = TooltipPlacement;

/**
 * A hover/focus tooltip, portaled to <body> so rail `overflow` can't clip it and
 * so it works in the desktop webview (native HTML `title` tooltips are unreliable
 * in Tauri/WKWebView). Wraps a single element child via cloneElement — no extra
 * wrapper DOM, so fl/grid layouts are preserved. Auto-places away from the
 * nearest window edge (so it points inward off a docked rail).
 */
export function Tooltip({
  content,
  children,
  delay = 350,
  placement,
}: {
  content: ReactNode;
  children: ReactElement;
  delay?: number;
  /** Force a side instead of auto-placing away from the nearest window edge. */
  placement?: Placement;
}) {
  const anchorRef = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [box, setBox] = useState<TooltipBox | null>(null);

  const place = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    // ⚠ Through `placeTooltip`, which `TooltipLayer` also calls: ONE answer to
    // "which way does it point off a docked rail".
    setBox(
      placeTooltip(el.getBoundingClientRect(), {
        width: window.innerWidth,
        height: window.innerHeight,
      }, placement),
    );
  }, [placement]);

  // Set while the control is being pressed, so the focus that a click moves onto
  // the control (focusin bubbles) can't immediately re-show the tooltip on top of
  // whatever popup just opened. Cleared when the pointer leaves.
  const suppressed = useRef(false);
  const show = useCallback(
    (immediate = false) => {
      if (suppressed.current) return;
      if (timer.current) clearTimeout(timer.current);
      if (immediate) place();
      else timer.current = setTimeout(place, delay);
    },
    [delay, place],
  );
  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setBox(null);
  }, []);

  const props = children.props as {
    onMouseEnter?: (e: MouseEvent) => void;
    onMouseLeave?: (e: MouseEvent) => void;
    onFocus?: (e: FocusEvent) => void;
    onBlur?: (e: FocusEvent) => void;
    ref?: Ref<HTMLElement>;
  };

  const child = cloneElement(children, {
    ref: (n: HTMLElement | null) => {
      anchorRef.current = n;
      const r = props.ref;
      if (typeof r === "function") r(n);
      else if (r && typeof r === "object") (r as { current: HTMLElement | null }).current = n;
    },
    onMouseEnter: (e: MouseEvent) => {
      props.onMouseEnter?.(e);
      show();
    },
    onMouseLeave: (e: MouseEvent) => {
      props.onMouseLeave?.(e);
      suppressed.current = false;
      hide();
    },
    // Dismiss as soon as the control is clicked (e.g. opening a colour/size
    // popup) and keep it dismissed until the pointer leaves, so it never lingers
    // on top of that popup (the click's focus would otherwise re-show it).
    onMouseDown: (e: MouseEvent) => {
      (props as { onMouseDown?: (e: MouseEvent) => void }).onMouseDown?.(e);
      suppressed.current = true;
      hide();
    },
    onFocus: (e: FocusEvent) => {
      props.onFocus?.(e);
      show(true);
    },
    onBlur: (e: FocusEvent) => {
      props.onBlur?.(e);
      hide();
    },
  } as Partial<typeof props>);

  return (
    <>
      {child}
      {box &&
        content != null &&
        content !== "" &&
        createPortal(
          <div
            className="tooltip"
            role="tooltip"
            data-placement={box.placement}
            data-align={box.align}
            style={{ left: box.x, top: box.y }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
