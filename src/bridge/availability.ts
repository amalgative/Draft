import { hasTauri } from "../ipc/commands";

/**
 * **May this build dial the MCP bridge at all?** Only the desktop app.
 *
 * ⛔⛔ **Ruled 2026-09-23 (`docs/internal/WEB_SCOPE.md` §1): the localhost bridge is
 * OFF on the web; the cloud assistant stays ON.** From a public HTTPS origin a
 * page that dials `ws://127.0.0.1` is the exposed surface `connection.ts`'s
 * threat model describes — anything local can answer on that port, and on the
 * web the page doing the dialling is one the visitor merely opened.
 *
 * ⚠⚠ **Checked at THREE doors, because the setting has three writers**: the
 * `MCPBRIDGE` command, the Settings row, and a hand-edited `settings.json`
 * (which in a browser is localStorage). Refusing at the command alone would
 * leave the other two able to set an endpoint that dials — so `startBridge`
 * itself refuses, and the command and the row only SAY so.
 */
export function bridgeAvailable(): boolean {
  return hasTauri();
}
