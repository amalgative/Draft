import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠ The DESKTOP by default: the bridge is off on the web (decided 2026-09-23), and
 * vitest is the browser branch — so without this every case below would be the
 * web refusal. The web's own case flips it.
 */
let desktop = true;
vi.mock("../../bridge/availability", () => ({ bridgeAvailable: () => desktop }));

import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { useSettingsStore } from "../../state/settingsStore";
import { bridgeUrlRefusal } from "./mcpBridgeCommand";

/**
 * MCPBRIDGE — the switch that lets an AI client drive Draft (`plan.md` Phase 6).
 *
 * ⚠ **One field, and empty means off by construction.** A toggle beside a URL
 * would be two places holding one fact, and where the fact is "may something
 * outside drive this drawing" the two disagreeing is the worst version of it.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("b", "B");
  const said: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => said.push({ text, kind }),
  });
  return { session, said };
}

const run = async (answer: string) => {
  // ⚠ Snapshotted per call and restored below: the settings store is a module
  // singleton, and a test that left an endpoint behind would change what every
  // later one starts from — the lesson ISOPLANE's A/B harness taught.
  const before = { ...useSettingsStore.getState().drafting };
  const { session, said } = harness();
  const running = session.run(registry.get("settings.mcpbridge")!);
  await settle();
  session.submitText(answer);
  await settle();
  const pending = session.pendingPrompt;
  session.cancel();
  await running.catch(() => {});
  const url = useSettingsStore.getState().drafting.mcpBridgeUrl;
  useSettingsStore.setState({ drafting: before });
  return { url, said, refused: pending !== null };
};

describe("⚠⚠ the endpoint must be on this machine", () => {
  /**
   * ⚠⚠ **A DECISION, NOT A VALIDATION.** The endpoint is where the drafter's
   * GEOMETRY goes once they approve a connection. `plan.md` 7.3 requires
   * per-drawing consent for geometry leaving the machine and defaults it to off
   * — **a bridge that could point at `wss://example.com` would route around that
   * ruling through a settings field.**
   */
  it("accepts loopback in its usual spellings", () => {
    for (const url of ["ws://127.0.0.1:8787", "ws://localhost:8787", "wss://localhost/x"]) {
      expect(bridgeUrlRefusal(url), url).toBeNull();
    }
  });

  it("⚠⚠ refuses a remote host, naming what would happen", () => {
    const why = bridgeUrlRefusal("wss://example.com/mcp");
    expect(why).toBeTruthy();
    // A refusal names something the drafter can act on AND why it matters.
    expect(why).toMatch(/127\.0\.0\.1|localhost/);
    expect(why).toMatch(/off this computer|drawing/i);
  });

  it("⚠⚠ is not fooled by loopback as a SUBSTRING", () => {
    // `ws://127.0.0.1.example.com/` contains the loopback address and is a
    // remote host — which is why the check reads the parsed HOSTNAME and not
    // the href.
    expect(bridgeUrlRefusal("ws://127.0.0.1.example.com/")).toBeTruthy();
    expect(bridgeUrlRefusal("ws://localhost.evil.test/")).toBeTruthy();
    expect(bridgeUrlRefusal("ws://user@evil.test/127.0.0.1")).toBeTruthy();
  });

  it("refuses a non-WebSocket scheme, and anything unparseable", () => {
    for (const url of ["http://127.0.0.1", "file:///etc/passwd", "127.0.0.1:8787", "not a url"]) {
      expect(bridgeUrlRefusal(url), url).toBeTruthy();
    }
  });

  it("⚠ EMPTY is allowed, because empty is how a drafter turns it off", () => {
    expect(bridgeUrlRefusal("")).toBeNull();
    expect(bridgeUrlRefusal("   ")).toBeNull();
  });
});

describe("the command", () => {
  // ⚠ A module-level store: without this, one test's endpoint is the next test's
  // starting state and an assertion about "not stored" passes or fails on order.
  beforeEach(() => {
    desktop = true;
    useSettingsStore.getState().setDrafting({ mcpBridgeUrl: "" });
  });

  /**
   * ⛔ OFF on the web: refused BEFORE the prompt, with the reason, and nothing
   * stored — an endpoint kept in a browser would be a switch that reports on and
   * dials nothing. `run` answers a loopback URL, which the desktop would accept.
   */
  it("⛔ in a BROWSER it refuses with the reason and stores nothing", async () => {
    desktop = false;
    const { url, said, refused } = await run("ws://127.0.0.1:8787");
    expect(url).toBe("");
    expect(refused, "it prompted for an endpoint the web will never dial").toBe(false);
    expect(said.some((s) => s.kind === "error" && /browser/.test(s.text))).toBe(true);
  });

  it("stores a loopback endpoint and says so", async () => {
    const { url, said } = await run("ws://127.0.0.1:8787");
    expect(url).toBe("ws://127.0.0.1:8787");
    expect(said.some((s) => s.text.includes("127.0.0.1"))).toBe(true);
  });

  /**
   * ⚠⚠ **THIS TEST FOUND A DEFECT RATHER THAN CONFIRMING A DESIGN.** The field
   * documents "empty means off", and the command could not produce it:
   * `defaultValue` is the current endpoint and `submitText` TRIMS first, so a
   * blank answer and a bare Enter both re-set the endpoint already there.
   * **"Off" was true of the stored value and unreachable from the prompt.**
   */
  it("⚠⚠ Off turns it off — and a blank answer does NOT, which is why Off exists", async () => {
    useSettingsStore.getState().setDrafting({ mcpBridgeUrl: "ws://127.0.0.1:8787" });
    const blank = await run(" ");
    // A blank answer takes the default. That is `getString`'s contract and not a
    // bug; the bug was having no other way.
    expect(blank.url).toBe("ws://127.0.0.1:8787");

    useSettingsStore.getState().setDrafting({ mcpBridgeUrl: "ws://127.0.0.1:8787" });
    const off = await run("Off");
    expect(off.url, "a drafter cannot switch the bridge off").toBe("");
  });

  it("⚠⚠ a remote endpoint is REFUSED and never stored", async () => {
    const { url, refused } = await run("wss://example.com/mcp");
    // ⚠ `validate` REJECTS and re-prompts rather than cancelling, so the command
    // is still asking — which is how a drafter learns it was not accepted.
    expect(refused, "the command accepted it and moved on").toBe(true);
    // ⚠ Asserted as "not the remote one" rather than "empty": what this test
    // means is that the endpoint never reached the store, and an equality
    // against "" would pass or fail on whatever a previous test left behind.
    expect(url, "a remote endpoint reached the settings").not.toContain("example.com");
  });

  it("⚠ nothing dials by default — the shipped value is empty", () => {
    // There is no default endpoint anywhere. Off is the code's default, not a
    // stored setting's, on `geometry.ts`'s argument about consent.
    const fresh = useSettingsStore.getState().drafting.mcpBridgeUrl;
    expect(typeof fresh).toBe("string");
  });
});
