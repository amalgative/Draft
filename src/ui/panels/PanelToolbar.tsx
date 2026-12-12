import type { ReactNode } from "react";
import { registry } from "../../commands/registry";
import { commandTitle } from "../../commands/commandTitle";
import { CommandIcon } from "../commandIcons";
import { useAvailability } from "../useAvailability";
import type { CommandSession } from "../../commands/session";

/**
 * A strip of icon buttons across the top of a panel (added 2026-08-31).
 *
 * **The ask was for buttons, where possible, for everything that needs a command,**
 * and the shape it took is: PANEL-WIDE actions here, ROW actions on the row.
 * A button in a list of definitions that acts on whatever happens to be selected
 * in the DRAWING is acting on something the panel is not showing — so
 * `EXPLODE`, `ATTEDIT` and `ATTEXT` are deliberately not in the Blocks strip,
 * and the right-click menu and the command line still reach them.
 *
 * ⚠⚠ **Through the REGISTRY, never into the panel's own functions.** §11.1's
 * rule: an executable action has an id, so it can be typed, bound, and driven.
 * A toolbar that called `purgeBlock` directly would be a row of actions nothing
 * else could reach — the exact defect the activity bar was found to have, nine
 * times over.
 *
 * ⚠ **Availability comes from the registry too**, so a button that cannot do
 * anything is DISABLED with the command's own reason rather than absent. §11.5:
 * a greyed control that says "no sheets to plot" teaches the rule; one that
 * vanishes teaches that the app is unreliable.
 *
 * ⚠ Icons rather than labels, and the arithmetic is why: a panel is about 270 px
 * and these strips carry up to six commands. Three text buttons fit per line and
 * would wrap to three rows, eating the list the panel exists to show.
 */
export interface PanelToolbarItem {
  /** A registered command id — resolved here, never called directly. */
  command: string;
  /** Runs before the command, for §3.4's noun-first preselection. */
  before?: () => void;
  /** A separator drawn to the LEFT of this button. */
  separatorBefore?: boolean;
  /** Overrides the icon, when the command's own glyph is not the right picture. */
  icon?: ReactNode;
}

export function PanelToolbar({
  session,
  items,
}: {
  session: CommandSession;
  items: readonly PanelToolbarItem[];
}) {
  /**
   * ⚠ A FUNCTION, not a map, and deliberately not memoised — its own comment
   * says why: it reads live state when called, and a stale closure would grey
   * the wrong things until the next repaint.
   */
  const unavailable = useAvailability(session);

  const live = items.filter((i) => registry.get(i.command) !== undefined);
  // ⚠ Nothing at all rather than an empty bar: a 1 px rule above a list, with no
  // buttons under it, reads as a panel that failed to load.
  if (!live.length) return null;

  return (
    <div className="panel-toolbar" role="toolbar">
      {live.map((item) => {
        const def = registry.get(item.command)!;
        const why = unavailable(item.command);
        const label = commandTitle(def);
        return (
          <button
            key={item.command}
            type="button"
            className={`panel-tool${item.separatorBefore ? " sep" : ""}`}
            // ⚠ The command's OWN title, so the strip cannot come to call a
            // command something the ribbon and the menu do not.
            aria-label={label}
            title={why ? `${label} — ${why}` : label}
            disabled={why !== null}
            onClick={() => {
              item.before?.();
              void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
            }}
          >
            {item.icon ?? <CommandIcon id={item.command} size={15} />}
          </button>
        );
      })}
    </div>
  );
}
