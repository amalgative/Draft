import { registry } from "../commands/registry";
import type { CommandSession } from "../commands/session";
import { bus } from "../ipc/bus";

/**
 * UI-triggered commands that open a dedicated modal dialog first when clicked
 * from a menu or ribbon button. Typed command-line invocation continues to run
 * the underlying registry command directly (and every dialog provides a
 * "Command Line…" fallback button).
 */
export const DIALOG_FIRST_COMMANDS: Readonly<Record<string, string>> = {
  "annotate.dimstyle": "dialog:dimStyle",
  "draw.style": "dialog:textStyle",
  "annotate.hatch": "dialog:hatch",
  "modify.array": "dialog:array",
  "view.lighting": "dialog:sunVisual",
};

/**
 * Dispatch a command from UI chrome (menu bar, ribbon, contextual strip).
 * If the command has a dialog-first modal with an active listener, emit its
 * bus event; otherwise run the command directly on `session`.
 */
export function dispatchUiCommand(commandId: string, session: CommandSession): void {
  switch (commandId) {
    case "annotate.dimstyle":
      if (bus.hasListeners("dialog:dimStyle")) {
        bus.emit("dialog:dimStyle", undefined);
        return;
      }
      break;
    case "draw.style":
      if (bus.hasListeners("dialog:textStyle")) {
        bus.emit("dialog:textStyle", undefined);
        return;
      }
      break;
    case "annotate.hatch":
      if (bus.hasListeners("dialog:hatch")) {
        bus.emit("dialog:hatch", undefined);
        return;
      }
      break;
    case "modify.array":
      if (bus.hasListeners("dialog:array")) {
        bus.emit("dialog:array", undefined);
        return;
      }
      break;
    case "view.lighting":
      if (bus.hasListeners("dialog:sunVisual")) {
        bus.emit("dialog:sunVisual", undefined);
        return;
      }
      break;
  }
  const def = registry.get(commandId);
  if (def) void session.run(def).catch(() => {});
}
