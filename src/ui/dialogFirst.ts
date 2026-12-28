import { registry } from "../commands/registry";
import type { CommandSession } from "../commands/session";
import { bus } from "../ipc/bus";
import { activeDocumentId } from "../state/documents";

/**
 * UI-triggered commands that open a dedicated modal dialog or studio viewport
 * first when clicked from a menu or ribbon button. Typed command-line
 * invocation continues to run the underlying registry command directly (and
 * every dialog provides a clean fallback path).
 */
export const DIALOG_FIRST_COMMANDS: Readonly<Record<string, string>> = {
  "annotate.dimstyle": "dialog:dimStyle",
  "draw.style": "dialog:textStyle",
  "annotate.hatch": "dialog:hatch",
  "modify.array": "dialog:array",
  "view.lighting": "dialog:sunVisual",
  "bim.wallType": "dialog:bimAssembly",
  "bim.level": "dialog:bimLevels",
  "bim.view": "dialog:bimCreateView",
  "bim.section": "dialog:bimCreateView",
  "bim.elevation": "dialog:bimCreateView",
  "bim.callout": "dialog:bimCreateView",
  "bim.legend": "dialog:bimCreateView",
  "bim.sheet": "dialog:bimSheetCreate",
  "bim.place": "dialog:bimSheetCreate",
  "bim.publish": "dialog:bimExport",
  "bim.dwgSheet": "dialog:bimExport",
  "bim.ifcOut": "dialog:bimExport",
  "bim.ifcIn": "dialog:bimExport",
  "bim.phase": "dialog:bimPhasing",
  "bim.demolish": "dialog:bimPhasing",
  "bim.designOption": "dialog:bimPhasing",
  "bim.tagAll": "dialog:bimTagAll",
  "bim.specAssign": "dialog:bimSpecAssign",
  "bim.keynote": "dialog:bimSpecAssign",
};

function openStudioMode(mode: "specs" | "schedules" | "coordination"): boolean {
  const docId = activeDocumentId();
  if (!docId || !bus.hasListeners("pane:mode")) return false;
  bus.emit("pane:mode", { documentId: docId, mode });
  return true;
}

/**
 * Dispatch a command from UI chrome (menu bar, ribbon, contextual strip).
 * If the command has a dialog-first modal with an active listener (or maps
 * to a dedicated studio viewport), open that UI; otherwise run the command
 * directly on `session`.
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
    case "bim.wallType":
      if (bus.hasListeners("dialog:bimAssembly")) {
        bus.emit("dialog:bimAssembly", { category: "wall" });
        return;
      }
      break;
    case "bim.level":
      if (bus.hasListeners("dialog:bimLevels")) {
        bus.emit("dialog:bimLevels", undefined);
        return;
      }
      break;
    case "bim.view":
      if (bus.hasListeners("dialog:bimCreateView")) {
        bus.emit("dialog:bimCreateView", { kind: "plan" });
        return;
      }
      break;
    case "bim.section":
      if (bus.hasListeners("dialog:bimCreateView")) {
        bus.emit("dialog:bimCreateView", { kind: "section" });
        return;
      }
      break;
    case "bim.elevation":
      if (bus.hasListeners("dialog:bimCreateView")) {
        bus.emit("dialog:bimCreateView", { kind: "elevation" });
        return;
      }
      break;
    case "bim.callout":
      if (bus.hasListeners("dialog:bimCreateView")) {
        bus.emit("dialog:bimCreateView", { kind: "callout" });
        return;
      }
      break;
    case "bim.legend":
      if (bus.hasListeners("dialog:bimCreateView")) {
        bus.emit("dialog:bimCreateView", { kind: "legend" });
        return;
      }
      break;
    case "bim.sheet":
      if (bus.hasListeners("dialog:bimSheetCreate")) {
        bus.emit("dialog:bimSheetCreate", { mode: "new" });
        return;
      }
      break;
    case "bim.place":
      if (bus.hasListeners("dialog:bimSheetCreate")) {
        bus.emit("dialog:bimSheetCreate", { mode: "place" });
        return;
      }
      break;
    case "bim.publish":
    case "bim.dwgSheet":
      if (bus.hasListeners("dialog:bimExport")) {
        bus.emit("dialog:bimExport", { tab: "publish" });
        return;
      }
      break;
    case "bim.ifcOut":
    case "bim.ifcIn":
      if (bus.hasListeners("dialog:bimExport")) {
        bus.emit("dialog:bimExport", { tab: "ifc" });
        return;
      }
      break;
    case "bim.phase":
    case "bim.demolish":
    case "bim.designOption":
      if (bus.hasListeners("dialog:bimPhasing")) {
        bus.emit("dialog:bimPhasing", undefined);
        return;
      }
      break;
    case "bim.tagAll":
      if (bus.hasListeners("dialog:bimTagAll")) {
        bus.emit("dialog:bimTagAll", undefined);
        return;
      }
      break;
    case "bim.specAssign":
    case "bim.keynote":
      if (bus.hasListeners("dialog:bimSpecAssign")) {
        bus.emit("dialog:bimSpecAssign", undefined);
        return;
      }
      break;
    case "bim.specInit":
    case "bim.specAudit":
    case "bim.specIn":
    case "bim.specOut":
    case "bim.specPdf":
      if (openStudioMode("specs")) return;
      break;
    case "bim.takeoff":
      if (openStudioMode("schedules")) return;
      break;
    case "bim.clash":
      if (openStudioMode("coordination")) return;
      break;
  }
  const def = registry.get(commandId);
  if (def) void session.run(def).catch(() => {});
}
