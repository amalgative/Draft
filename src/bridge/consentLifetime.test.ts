import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { approveDrawing, drawingApproved, revokeClient } from "./geometry";

/**
 * Consent must not outlive the endpoint it was granted to.
 *
 * ⚠⚠ **THE ASSERTION IS THAT A DOCUMENT SWITCH DOES *NOT* REVOKE**, and it is
 * written first because the other direction is easy and would pass on the broken
 * version too. `useMcpBridge`'s main effect depends on the document, so revoking
 * in its cleanup would silently revoke every time a drafter switched tabs —
 * worse than the defect being fixed, and presenting as the feature randomly
 * forgetting rather than as a revoke.
 *
 * ⚠ **What this canNOT do: render the hook.** There is no hook renderer in this
 * repo and adding one is a dependency decision. So the dependency array is
 * asserted at the SOURCE. **That proves React is asked for the right behaviour,
 * not that React delivers it** — a limit stated rather than left to look
 * covered.
 */
const SOURCE = readFileSync(
  decodeURIComponent(new URL("./useMcpBridge.ts", import.meta.url).pathname),
  "utf8",
);

/** The `useEffect(...)` block containing `needle`, with its dependency array. */
function effectContaining(needle: string): string {
  const at = SOURCE.indexOf(needle);
  expect(at, `no effect contains ${needle}`).toBeGreaterThan(-1);
  const start = SOURCE.lastIndexOf("useEffect(", at);
  const end = SOURCE.indexOf("]);", at);
  return SOURCE.slice(start, end + 3);
}

describe("consent does not outlive its endpoint", () => {
  it("⚠⚠ a DOCUMENT switch does not revoke — the assertion, not the companion", () => {
    // The revoking effect must not depend on the drawing or the session, or
    // every tab change silently withdraws access the drafter granted.
    const effect = effectContaining("revokeClient(url)");
    expect(effect).toContain("}, [url]);");
    expect(effect).not.toContain("drawing");
    expect(effect).not.toContain("session");
  });

  it("⚠ and it is a SEPARATE effect from the one that dials", () => {
    // Folding the revoke into the connecting effect is exactly how it would
    // acquire the document dependency again.
    const dialing = effectContaining("startBridge(url");
    expect(dialing).not.toContain("revokeClient");
  });

  it("⚠ a ref comparing the previous url is NOT used", () => {
    // React double-invokes effects in strict mode, so a ref comparison would
    // revoke on the first mount. The cleanup captures the url instead.
    expect(SOURCE).not.toMatch(/useRef[^\n]*url/i);
  });

  it("revoking a client drops every drawing it was given", () => {
    revokeClient("ws://x");
    approveDrawing("ws://x", "d1");
    approveDrawing("ws://x", "d2");
    expect(drawingApproved("ws://x", "d1")).toBe(true);
    revokeClient("ws://x");
    expect(drawingApproved("ws://x", "d1")).toBe(false);
    expect(drawingApproved("ws://x", "d2")).toBe(false);
  });

  it("⚠⚠ and it does not touch another endpoint's approvals", () => {
    // The teardown revokes the url being LEFT. If it took everything, a drafter
    // retargeting would lose consent for a client that is still connected.
    revokeClient("ws://a");
    revokeClient("ws://b");
    approveDrawing("ws://a", "d1");
    approveDrawing("ws://b", "d1");
    revokeClient("ws://a");
    expect(drawingApproved("ws://a", "d1")).toBe(false);
    expect(drawingApproved("ws://b", "d1")).toBe(true);
  });

  it("⚠ the reason is recorded where the id is defined, or the guard has a half-life", () => {
    // A revoke that reads as tidiness is a revoke somebody removes. connection.ts
    // must say why consent keyed on an endpoint has to end with it.
    const threat = readFileSync(
      decodeURIComponent(new URL("./connection.ts", import.meta.url).pathname),
      "utf8",
    );
    expect(threat).toMatch(/whatever is listening on this address/i);
    expect(threat).toMatch(/useMcpBridge/);
  });
});
