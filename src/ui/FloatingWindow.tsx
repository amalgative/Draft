import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { clampBox, MIN_HEIGHT, MIN_WIDTH, TITLE_H, type WindowBox } from "./windowBox";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { ContextMenuTailContext } from "./SurfaceMenu";
import { suppressesNativeMenu } from "./nativeContextMenu";

/** One place a floating window's contents can be shown instead, for its Position row. */
export interface WindowPlace {
  readonly key: StringKey;
  readonly current: boolean;
  readonly go: () => void;
}

/**
 * ⛔⛔ **A floating window's title-strip menu — fix/116, 2026-10-31.** The owner:
 * *"you should also give the activity bar and popout window similar right click
 * menu to the toolbar etc"*. The bars' shape: a segmented Position row with the
 * current place lit (where the window has other places to be), Reset, Close,
 * then the bars-and-toolbars block — `toolbarToggleItems`, the SAME rows every
 * bar's menu ends with, so no surface keeps a second list.
 *
 * ⚠ Shared by `FloatingWindow` (the node-graph and Publish windows) and by
 * §16.5's corner 3D window, which has its own frame but the same title strip.
 */
export function windowMenuItems({
  places,
  resetKey,
  onReset,
  onClose,
}: {
  places?: readonly WindowPlace[];
  resetKey: StringKey;
  onReset: () => void;
  onClose: () => void;
}): ContextMenuItem[] {
  return [
    ...(places && places.length > 1
      ? [
          {
            label: t("window.menu.position"),
            onClick: () => {},
            choices: places.map((p) => ({
              label: t(p.key),
              checked: p.current,
              onClick: () => {
                if (!p.current) p.go();
              },
            })),
          },
        ]
      : []),
    { label: t(resetKey), separatorBefore: !!places && places.length > 1, onClick: onReset },
    { label: t("window.aria.close"), onClick: onClose },
    // ⛔ No toolbar rows (the owner's ruling, 2026-10-31): a window's menu is the window's.
  ];
}

/**
 * A movable, resizable, closable window floating over the drawing.
 *
 * ⚠ §16.5's corner 3D window is the near relative and deliberately NOT reused:
 * it is anchored to a corner and only resizes, so it has no title bar to drag by
 * and no position to store. Rather than make that one movable and risk a working
 * feature, this is its own frame — and the arithmetic both would want lives in
 * `windowBox.ts`, where the next one can take it.
 *
 * ⚠⚠ **That file is `windowBox.ts` and NOT `floatingWindow.ts`, and the rename
 * is load-bearing.** A logic sibling named for its component differs from the
 * component only in CASE — and on a case-insensitive filesystem that is ONE
 * file included under two names. `tsc` refuses it with TS1149. **Found by the
 * first Windows build this project ever ran**, after five weeks of green on
 * Linux where the two spellings are genuinely two files.
 *
 * ⚠⚠ **PORTALLED to the document and positioned FIXED**, so it floats over the
 * whole application rather than over the drawing pane (decided 2026-09-02).
 *
 * The first version was `position: absolute` inside the drawing-area div while
 * `clampPosition` measured against the VIEWPORT — two different coordinate
 * frames, and the asymmetry was visible immediately: the top stopped at the
 * drawing area's edge while the sides and bottom were measured against a much
 * larger box. Making the frames agree is what lets the window be parked over
 * the ribbon or the panels, which is what a floating window is for.
 *
 * ⚠ It therefore sits ABOVE the command line now, where before it was
 * deliberately below. That argument was right while the window could only cover
 * the canvas and stops being coherent once it can be moved anywhere: a window
 * you can drag over anything will sometimes be over something, and the answer
 * is that you drag it away. It stays below §11's context menus and tooltips, so
 * a right-click over it still works.
 *
 * ⚠⚠ **The drag shape is `Corner3DPane`'s, including the reason.** Local state
 * drives the render and a REF decides what is stored: `onPointerUp` closes over
 * the state from the render it was attached in, so a `pointerup` delivered
 * before React has committed the last `pointermove` sees a STALE box — and that
 * stale box is what would be written to the settings file, permanently. It was
 * found by driving, in a panel that settled at one size on screen while the
 * store held another.
 */
export function FloatingWindow({
  title,
  box,
  onChange,
  onClose,
  onReset,
  places,
  children,
}: {
  title: string;
  box: WindowBox;
  /** Called ONCE per gesture, when it settles — never per pointer move. */
  onChange: (box: WindowBox) => void;
  onClose: () => void;
  /** fix/116: put the window back at its default place and size (its title strip's menu). */
  onReset: () => void;
  /** fix/116: where else its contents can be shown, for the menu's Position row. */
  places?: readonly WindowPlace[];
  children: ReactNode;
}) {
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  /** The box mid-gesture, or null when none is running. */
  const [live, setLive] = useState<WindowBox | null>(null);
  const latest = useRef<WindowBox | null>(null);
  const from = useRef<{ x: number; y: number; box: WindowBox } | null>(null);
  const mode = useRef<"move" | "resize" | null>(null);

  const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });
  // ⚠ Clamped on READ as well as at the end of a gesture, which is the rule
  // `clampCorner3dSize` already follows: a window stored while the window was
  // wide is off screen after the app is made narrow, and nobody touched it.
  const shown = clampBox(live ?? box, viewport().vw, viewport().vh);

  // A window left off screen by a resize of the APP is put back the next time
  // the viewport changes, rather than waiting for somebody to notice.
  useEffect(() => {
    const onResize = () => {
      const fixed = clampBox(box, window.innerWidth, window.innerHeight);
      if (fixed.x !== box.x || fixed.y !== box.y) onChange(fixed);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [box, onChange]);

  const begin = (e: React.PointerEvent, kind: "move" | "resize") => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    mode.current = kind;
    from.current = { x: e.clientX, y: e.clientY, box: shown };
    latest.current = shown;
    setLive(shown);
  };

  const during = (e: React.PointerEvent) => {
    const start = from.current;
    if (!start || !mode.current) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const next =
      mode.current === "move"
        ? { ...start.box, x: start.box.x + dx, y: start.box.y + dy }
        : { ...start.box, width: start.box.width + dx, height: start.box.height + dy };
    const { vw, vh } = viewport();
    // ⚠ The GESTURE decides which edge gives way — see `clampBox`. A move stops
    // and keeps its size; a resize stops growing and keeps its position.
    const box2 = clampBox(next, vw, vh, mode.current);
    latest.current = box2;
    setLive(box2);
  };

  const end = () => {
    const settled = latest.current;
    // ⚠ From the REF, never from `live` — see the header.
    if (from.current && settled) onChange(settled);
    from.current = null;
    latest.current = null;
    mode.current = null;
    setLive(null);
  };

  /** The window's own rows — its title strip's menu, and the tail of every menu inside it. */
  const menuItems = (): ContextMenuItem[] =>
    windowMenuItems({
      places,
      resetKey: "window.menu.reset",
      onReset: () => {
        onReset();
        setMenuAt(null);
      },
      onClose: () => {
        setMenuAt(null);
        onClose();
      },
    });

  return createPortal(
    <div
      role="dialog"
      aria-label={title}
      /*
        ⛔⛔ fix/122 (the owner's ruling): a right-click on EMPTY space anywhere in
        the window opens the window's menu, as the title strip does. Anything with
        a menu of its own claims the event first (`defaultPrevented`), and a text
        field keeps the webview's Cut / Copy / Paste.
      */
      onContextMenu={(e) => {
        if (e.defaultPrevented) return;
        if (!suppressesNativeMenu(e.target as Element)) return;
        e.preventDefault();
        setMenuAt({ x: e.clientX, y: e.clientY });
      }}
      style={{
        position: "fixed",
        left: shown.x,
        top: shown.y,
        width: shown.width,
        height: shown.height,
        display: "flex",
        flexDirection: "column",
        // ⛔ fix/119: the DOCKED panels' tokens — `--bg-panel` for the body,
        //   `--bg-elev` for the title strip, as dockview's active tab. These read
        //   `--panel-bg` / `--panel-header-bg` before, which no stylesheet
        //   defines, so the fallbacks drew a DARK window in every theme.
        background: "var(--bg-panel)",
        border: "1px solid var(--border, #2a2d33)",
        boxShadow: "0 6px 24px rgba(0,0,0,0.45)",
        // ⚠ REGISTERED in `inlineZIndex.test.ts`. Above the command line (100),
        // below §11's tooltips (10100) and context menus (10201) so a right-click
        // over the window still opens a menu ON it — and BELOW every modal and
        // the file chooser (500/10000): PUBLISH opened its PDF chooser under itself.
        zIndex: 400,
        minWidth: MIN_WIDTH,
        minHeight: MIN_HEIGHT,
      }}
    >
      <div
        data-window-title
        onPointerDown={(e) => {
          // ⚠ A RIGHT press opens the menu; it must not start a move.
          if (e.button !== 0) return;
          begin(e, "move");
        }}
        onPointerMove={during}
        onPointerUp={end}
        // ⛔ fix/116: the title strip's menu. Only the STRIP — the contents keep
        //   their own right-click (the graph's node menu, Publish's fields).
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setMenuAt({ x: e.clientX, y: e.clientY });
        }}
        style={{
          height: TITLE_H,
          flex: "0 0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 4px 0 10px",
          borderBottom: "1px solid var(--border, #2a2d33)",
          background: "var(--bg-elev)",
          color: "var(--text, #e4e9ee)",
          font: "12px system-ui, sans-serif",
          cursor: "move",
          userSelect: "none",
          touchAction: "none",
        }}
      >
        <span>{title}</span>
        <button
          type="button"
          aria-label={t("window.aria.close")}
          title={t("window.tip.close")}
          // ⚠ The close button must not start a MOVE. It sits inside the title
          // bar, which is the drag surface, so the pointer down has to stop
          // there or every click on it would also be a one-pixel drag.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          style={{
            border: "none",
            background: "transparent",
            color: "var(--text-dim, #9aa0a6)",
            cursor: "pointer",
            font: "14px system-ui, sans-serif",
            lineHeight: 1,
            padding: "4px 6px",
          }}
        >
          {"×"}
        </button>
      </div>

      {/* ⚠ The style object is broken across lines rather than kept on one with
          the child: `jsxChildExpressions` reads a LINE, so a CSS value sharing
          one with `{children}` reads to it as an English literal in a child
          expression. The guard is right about the shape it looks for; this line
          was just written in a way it cannot parse. */}
      <div
        style={{
          position: "relative",
          flex: "1 1 auto",
          minHeight: 0,
        }}
      >
        {/* ⛔ fix/122: a menu the CONTENTS open (its own items first) ends with the window's rows. */}
        <ContextMenuTailContext.Provider value={menuItems}>{children}</ContextMenuTailContext.Provider>
      </div>

      <div
        role="separator"
        aria-label={t("window.aria.resize")}
        title={t("window.tip.resize")}
        onPointerDown={(e) => begin(e, "resize")}
        onPointerMove={during}
        onPointerUp={end}
        style={{
          position: "absolute",
          right: 0,
          bottom: 0,
          width: 16,
          height: 16,
          cursor: "nwse-resize",
          touchAction: "none",
          // Two hairlines rather than a filled block: the grip has to be findable
          // without drawing attention away from what the window contains.
          background:
            "linear-gradient(135deg, transparent 0 45%, var(--text-dim, #9aa0a6) 45% 55%, transparent 55% 70%, var(--text-dim, #9aa0a6) 70% 80%, transparent 80%)",
        }}
      />
      {menuAt && (
        <ContextMenu
          x={menuAt.x}
          y={menuAt.y}
          onClose={() => setMenuAt(null)}
          items={menuItems()}
        />
      )}
    </div>,
    // ⚠ The document, not the drawing pane. A `position: fixed` element still
    // resolves against an ancestor that has a transform or a filter, so the
    // portal is what makes the frame unambiguous rather than dependent on what
    // CSS somebody adds to a container three levels up.
    document.body,
  );
}
