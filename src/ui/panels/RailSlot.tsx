import { useLayoutEffect, useRef, useState } from "react";
import type { DockviewApi } from "dockview";
import type { CommandSession } from "../../commands/session";
import { useSettingsStore } from "../../state/settingsStore";
import { splitForActivityBar } from "../../engine/scene/blockLibrary";
import { VISIBLE_PANELS } from "../../commands/panels";
import { ActivityBar } from "./ActivityBar";
import { placeRail, type RailSlotGeometry } from "./railPlacement";

/** One rail button across a row: `.activity-btn`'s 28px, and the rail's 2px gap. */
export const RAIL_BUTTON_PX = 28;
export const RAIL_GAP_PX = 2;

/** How many buttons the rail has: every visible panel, the shown libraries, and the libraries' own overflow. */
export function railButtonCount(libraries: Parameters<typeof splitForActivityBar>[0]): number {
  const { shown, overflow } = splitForActivityBar(libraries);
  return VISIBLE_PANELS.length + shown.length + (overflow.length > 0 ? 1 : 0);
}

/**
 * ⛔⛔ fix/124: the activity bar as a ROW in the menu bar (Top) or the status bar
 * (Bottom), centred on the bar between what is on its left and what is on its
 * right. This element is the bar's FREE SLOT — `flex: 1`, between the menus (or
 * the readouts) and the bar's right end (or the toggles) — and the row is placed
 * inside it (`placeRail`): centred on the BAR, clamped into the slot so it covers
 * nothing, and with the buttons that do not fit behind a `»`.
 *
 * ⚠ The row is ABSOLUTE inside the slot, so it never widens it: the slot's width
 * is always the space the bar's own contents leave, which is what is measured.
 */
export function RailSlot({ api, session }: { api: DockviewApi | null; session: CommandSession }) {
  const ref = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<RailSlotGeometry | null>(null);
  const uiScale = useSettingsStore((s) => s.theme.uiScale);
  const libraries = useSettingsStore((s) => s.drafting.libraries);

  useLayoutEffect(() => {
    const slot = ref.current;
    const bar = slot?.parentElement;
    if (!slot || !bar) return;
    const read = () => {
      const b = bar.getBoundingClientRect();
      const r = slot.getBoundingClientRect();
      // ⚠ Unmeasured (no layout yet): every button, centred by CSS until it is.
      setGeo(b.width > 0 ? { bar: b.width, slotLeft: r.left - b.left, slotWidth: r.width } : null);
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(bar);
    ro.observe(slot);
    return () => ro.disconnect();
  }, []);

  const btn = (RAIL_BUTTON_PX + RAIL_GAP_PX) * (uiScale || 1);
  const count = railButtonCount(libraries);
  const fit = geo ? placeRail(geo, count, btn) : null;
  return (
    <div ref={ref} className="rail-slot" data-rail-slot>
      <div
        className="rail-slot-row"
        style={fit ? { left: fit.shift } : { left: "50%", transform: "translateX(-50%)" }}
      >
        <ActivityBar api={api} session={session} {...(fit ? { maxButtons: fit.shown } : {})} />
      </div>
    </div>
  );
}
