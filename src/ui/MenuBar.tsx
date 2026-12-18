import { useSettingsStore } from "../state/settingsStore";
import { setToolbarShown, toolbarVisible } from "./toolbarModel";
import type { ToolbarId } from "./toolbarIds";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { syncNativeMenu, useNativeMenuBar } from "./nativeMenu";
import { aliasOf, keyOf, labelOf, menuBar, shorthandOf, type Menu, type MenuItem } from "./menu";
import { registry } from "../commands/registry";
import { bus } from "../ipc/bus";
import { useAvailability } from "./useAvailability";
import type { CommandSession } from "../commands/session";
import { menuTitle } from "./shellText";
import { t } from "../i18n/t";

/**
 * The menu bar (spec.md §11.5).
 *
 * **Phase 0 debt, paid.** §8's task list said "get a blank app booting with
 * dockview + theme + settings + menu bar"; the structure was forked and the menu
 * never arrived. Hidden by default, shown by `MENUBAR`.
 *
 * **It uses the family's own menu CSS**, which `tokens.css` already carried:
 * `.menubar`, `.menu-title`, `.menu-dropdown`, `.menu-item`, `.menu-submenu`,
 * `.menu-header`, `.menu-shortcut`. Draft's token file is byte-identical to the
 * editor's for its first ~2,378 lines, so a menu that looks like the family's
 * cost nothing but using the right class names — which is the copy-paste design
 * system doing the job it was chosen for. The first build styled everything
 * inline and looked like neither.
 *
 * **The component knows nothing about what is in the menu.** It renders `menu.ts`
 * and runs command ids. No branch for a particular command and no callback
 * anywhere, which is §11.5's rule made structural rather than remembered.
 */
export function MenuBar({
  session,
  middle,
  trailing,
}: {
  session: CommandSession;
  /** fix/124: the activity bar's row, centred in the bar (Top) — `RailSlot`. */
  middle?: ReactNode;
  /** Compact Blender-style workflow mode switcher rendered at the bar's trailing edge. */
  trailing?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [menus, setMenus] = useState<Menu[]>(() => menuBar());
  const barRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [dropStyle, setDropStyle] = useState<{ maxHeight?: number; left?: number }>({});

  useLayoutEffect(() => {
    const el = dropdownRef.current;
    if (!open || !el) {
      setDropStyle({});
      return;
    }
    const update = () => {
      const parent = el.parentElement;
      const pRect = parent?.getBoundingClientRect();
      const top = pRect ? pRect.bottom : el.getBoundingClientRect().top;
      const maxHeight = Math.max(120, window.innerHeight - top - 8);
      const width = el.offsetWidth;
      let left: number | undefined;
      if (pRect && width > 0 && pRect.left + width > window.innerWidth - 8) {
        left = Math.max(-pRect.left + 8, window.innerWidth - 8 - width - pRect.left);
      }
      setDropStyle({ maxHeight, ...(left !== undefined ? { left } : {}) });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open]);

  /** Rebuilt when the registry may have changed — §12's plugins register late. */
  useEffect(() => bus.on("layout:changed", () => setMenus(menuBar())), []);

  // Click-away and Escape close it, which a menu bar has to do or the first
  // stray click leaves a dropdown floating over the drawing.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  const unavailable = useAvailability(session);

  /**
   * ⚠ By ID, so the NATIVE menu bar can share this exact path. `appmenu.rs` echoes
   * back a Draft command id and it runs here — the action never leaves the
   * frontend, and there is no second mapping from a row to a behaviour.
   */
  const runById = (commandId: string) => {
    // ⛔ fix/112: Window ▸ Toolbars' rows are toggles, not commands.
    if (commandId.startsWith("toolbar:")) {
      const id = commandId.slice("toolbar:".length) as ToolbarId;
      setToolbarShown(id, !toolbarVisible(useSettingsStore.getState().drafting, id));
      return;
    }
    if (commandId === "chrome:showRibbon") {
      const st = useSettingsStore.getState();
      st.setDrafting({ showRibbon: !st.drafting.showRibbon });
      return;
    }
    const def = registry.get(commandId);
    // Cannot be null in practice — `menuBar()` drops unregistered ids — but the
    // menu must not be the thing that throws if it ever is.
    if (def) void session.run(def);
  };

  /**
   * ⚠⚠ **No dependency array, deliberately.** Availability changes on every
   * selection and the labels change with the language; `syncNativeMenu` diffs the
   * serialised tree itself, so only a CHANGED menu crosses the IPC boundary.
   * Listing deps here would mean guessing what makes a row grey out, and guessing
   * wrong leaves the system bar stale.
   */
  useEffect(() => {
    /*
     * Its contract IS the fallback: both failure paths — subscribing to the menu
     * event and `set_app_menu` itself — are caught inside, because any failure
     * must leave the in-window bar rendering rather than reach a drafter. So it
     * resolves on every path and there is nothing here to handle.
     */
    // void-safe: syncNativeMenu
    void syncNativeMenu(menus, unavailable, runById);
  });

  /**
   * ⛔ **"Installed", not "is macOS".** If `set_app_menu` ever fails, this stays
   * false and the in-window bar keeps rendering — a drafter must never be left
   * with no menus at all because one `invoke` was rejected.
   */
  const nativeBar = useNativeMenuBar();

  // ⚠ Routed through `runById` rather than repeating the lookup: one path from a
  // row to a command, whichever bar the click came from. Two copies of "look it up
  // and run it" is the same shape this whole change exists to avoid.
  const run = (i: MenuItem) => {
    setOpen(null);
    if (i.toolbar) runById(`toolbar:${i.toolbar}`);
    else if (i.chromeToggle) runById(`chrome:${i.chromeToggle}`);
    else if (i.command) runById(i.command);
  };

  // ⚠ After every hook — React forbids a conditional hook, and an early return
  // above `useNativeMenuBar` would be exactly that.
  // ⚠ fix/124: with the OS drawing the menus, the rail's row (Top) still needs a strip.
  if (nativeBar)
    return middle || trailing ? (
      <div
        className="menubar rail-strip"
      >
        {middle ?? <span className="menubar-spacer" />}
        {trailing}
      </div>
    ) : null;

  return (
    <div className="menubar" role="menubar" aria-label={t("shell.aria.menuBar")} ref={barRef}>
      {menus.map((m) => (
        <div className="menu" key={m.title}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === m.title}
            className={`menu-title${open === m.title ? " open" : ""}`}
            // Opening on HOVER once something is already open is what makes a
            // menu bar feel like one: a drafter clicks File, sees the wrong
            // menu, and slides sideways rather than clicking again.
            onPointerEnter={() => open && setOpen(m.title)}
            onClick={() => setOpen(open === m.title ? null : m.title)}
          >
            {menuTitle(m.title)}
          </button>
          {open === m.title && (
            <div className="menu-dropdown" role="menu" ref={dropdownRef} style={dropStyle}>
              {m.items.map((i, n) => (
                <Fragment key={`${n}:${i.command ?? i.label}`}>
                  {i.separatorBefore && n > 0 && <div className="menu-sep" />}
                  <MenuRow item={i} run={run} unavailable={unavailable} />
                </Fragment>
              ))}
            </div>
          )}
        </div>
      ))}
      {middle ?? (trailing ? <span className="menubar-spacer" /> : null)}
      {trailing}
    </div>
  );
}

/**
 * One row: a section heading, a leaf that dispatches, or a parent that flies out
 * its children.
 *
 * RECURSIVE, so a submenu may itself nest — which the Commands menu uses one
 * level of and nothing yet uses two. Each parent owns its own open state and
 * opens on hover, and the flyout is a DOM child of the wrapper so moving into it
 * never triggers `mouseleave`. That is the editor's own structure, kept
 * deliberately: §6's fork table says "keep structure, replace the command set".
 */
function MenuRow({
  item,
  run,
  unavailable,
}: {
  item: MenuItem;
  run: (i: MenuItem) => void;
  unavailable: (id: string) => string | null;
}) {
  const [openSub, setOpenSub] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const [subStyle, setSubStyle] = useState<{
    position?: "fixed";
    left?: number;
    top?: number;
    maxHeight?: number;
  }>({});

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const sub = subRef.current;
    if (!openSub || !wrap || !sub) {
      setSubStyle({});
      return;
    }
    const update = () => {
      const wRect = wrap.getBoundingClientRect();
      const sRect = sub.getBoundingClientRect();
      const pad = 8;
      const maxViewportHeight = Math.max(120, window.innerHeight - pad * 2);
      const subWidth = sRect.width || sub.offsetWidth || 230;
      const subHeight = Math.max(sub.scrollHeight, sRect.height);
      let left = wRect.right - 2;
      if (left + subWidth > window.innerWidth - pad) {
        left = Math.max(pad, wRect.left - subWidth + 2);
      }
      const visibleHeight = Math.min(subHeight, maxViewportHeight);
      const top = Math.max(pad, Math.min(wRect.top - 5, window.innerHeight - visibleHeight - pad));
      const maxHeight = Math.max(120, window.innerHeight - top - pad);
      setSubStyle({ position: "fixed", left, top, maxHeight });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [openSub]);

  if (item.header) return <div className="menu-header">{labelOf(item)}</div>;

  if (!item.children) {
    /**
     * Why this row cannot run, or null (`availability.ts`).
     *
     * A greyed row carries the REASON as its tooltip. A disabled item that says
     * nothing is the worst kind: it names the thing a drafter wants, refuses it,
     * and leaves them to guess — which is why every reason names the fix.
     */
    const why = item.command ? unavailable(item.command) : null;
    if (item.toolbar) return <ToolbarRow item={item} run={run} />;
    if (item.chromeToggle) return <ChromeToggleRow item={item} run={run} />;
    return (
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        disabled={why !== null}
        title={why ?? undefined}
        onClick={() => run(item)}
      >
        <span className="menu-check" />
        <span className="menu-label">{labelOf(item)}</span>
        {/* TWO different promises, kept apart. The ALIASES are what a drafter
            TYPES — the canonical name and the shorthand beside it, because §15's
            tables are keyed on the shorthand and it is the half the hand learns.
            The CHORD is what a drafter PRESSES, and it only appeared once
            §11.1's binding table existed to read; before that the menu showed
            aliases alone rather than dress one up as the other. */}
        <span className="menu-shortcut">
          {aliasOf(item)}
          {shorthandOf(item) && (
            <span className="menu-shorthand"> · {shorthandOf(item)}</span>
          )}
          {keyOf(item) && <span className="menu-chord">{keyOf(item)}</span>}
        </span>
      </button>
    );
  }

  return (
    <div
      ref={wrapRef}
      className="menu-subwrap"
      onMouseEnter={() => setOpenSub(true)}
      onMouseLeave={() => setOpenSub(false)}
    >
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        className={`menu-item menu-parent${openSub ? " open" : ""}`}
        onClick={() => setOpenSub((v) => !v)}
      >
        <span className="menu-check" />
        <span className="menu-label">{labelOf(item)}</span>
        <span className="menu-arrow">▸</span>
      </button>
      {openSub && (
        <div className="menu-submenu" role="menu" ref={subRef} style={subStyle}>
          {item.children.map((c, n) => (
            <Fragment key={`${n}:${c.command ?? c.label}`}>
              {c.separatorBefore && n > 0 && <div className="menu-sep" />}
              <MenuRow item={c} run={run} unavailable={unavailable} />
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * ⛔ fix/112: one toolbar's row in Window ▸ Toolbars — a TOGGLE, its tick in the
 * check column the command rows keep empty. Subscribed, so the tick follows a
 * toolbar turned on or off from any other door while the menu is open.
 */
function ToolbarRow({ item, run }: { item: MenuItem; run: (i: MenuItem) => void }) {
  const on = useSettingsStore((st) => toolbarVisible(st.drafting, item.toolbar!));
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      className="menu-item"
      data-toolbar={item.toolbar}
      onClick={() => run(item)}
    >
      <span className="menu-check">{on ? "✓" : ""}</span>
      <span className="menu-label">{labelOf(item)}</span>
      <span className="menu-shortcut" />
    </button>
  );
}

function ChromeToggleRow({ item, run }: { item: MenuItem; run: (i: MenuItem) => void }) {
  const key = item.chromeToggle!;
  const on = useSettingsStore((st) => st.drafting[key]);
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      className="menu-item"
      data-chrome-toggle={key}
      onClick={() => run(item)}
    >
      <span className="menu-check">{on ? "✓" : ""}</span>
      <span className="menu-label">{labelOf(item)}</span>
      <span className="menu-shortcut" />
    </button>
  );
}
