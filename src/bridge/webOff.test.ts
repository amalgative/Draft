import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ## The MCP bridge is OFF on the web (ruled 2026-09-23 — `docs/internal/WEB_SCOPE.md` §1)
 *
 * ⛔⛔ **Asserted at the SOCKET, the one door every writer of the setting
 * reaches.** The command and the Settings row only say so; a hand-edited
 * `settings.json` (localStorage, in a browser) reaches neither, and would dial
 * unless `startBridge` itself refused.
 *
 * ⚠ `availability` is mocked so the SAME test proves both directions — a gate
 * permanently shut would pass every "it refuses" case, and the desktop case is
 * what says the gate opens at all.
 */
let desktop = false;
vi.mock("./availability", () => ({ bridgeAvailable: () => desktop }));

import { startBridge, stopBridge } from "./socket";
import type { BridgeContext } from "./protocol";

let dialled: string[] = [];

function fakeWebSocket() {
  dialled = [];
  vi.stubGlobal(
    "WebSocket",
    class {
      static OPEN = 1;
      readyState = 0;
      onopen: unknown = null;
      onclose: unknown = null;
      onerror: unknown = null;
      onmessage: unknown = null;
      constructor(url: string) {
        dialled.push(url);
      }
      close() {}
      send() {}
    },
  );
}

afterEach(async () => {
  await stopBridge();
  vi.unstubAllGlobals();
});

const ctx = () => ({}) as unknown as BridgeContext;

describe("⛔ the bridge does not dial from a browser", () => {
  it("⛔ in a BROWSER, an endpoint in the settings dials nothing", () => {
    desktop = false;
    fakeWebSocket();
    startBridge("ws://127.0.0.1:8787", ctx);
    expect(dialled).toEqual([]);
  });

  it("⚠ on the DESKTOP the same call dials — the gate is not simply shut", () => {
    desktop = true;
    fakeWebSocket();
    startBridge("ws://127.0.0.1:8787", ctx);
    expect(dialled).toEqual(["ws://127.0.0.1:8787"]);
  });
});
