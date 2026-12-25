import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface ModalPortalProps {
  readonly children: ReactNode;
  readonly onEscape?: () => void;
}

/**
 * Portal modal backdrops onto `document.body` so they escape local stacking
 * contexts (such as dockview panes behind `.ribbon-grip`) and close cleanly on Escape.
 */
export function ModalPortal({ children, onEscape }: ModalPortalProps) {
  useEffect(() => {
    if (!onEscape || typeof window === "undefined") return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onEscape]);

  if (typeof document === "undefined" || !document.body) {
    return <>{children}</>;
  }
  return createPortal(children, document.body);
}
