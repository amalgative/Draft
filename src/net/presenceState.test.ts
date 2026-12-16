import { describe, expect, it } from "vitest";
import { parsePresenceMembers, peerColorFor, PresenceTracker } from "./presenceState";

describe("presenceState", () => {
  it("picks deterministic palette colors", () => {
    const a = peerColorFor("alice@acme.test");
    expect(a).toMatch(/^#[0-9a-f]{6}$/i);
    expect(peerColorFor("alice@acme.test")).toBe(a);
  });

  it("parses valid presence members and ignores malformed rows", () => {
    const parsed = parsePresenceMembers([
      null,
      { clientId: "" },
      { clientId: "c-1", presence: { name: "Alice", color: "#10b981", cursor: { x: 10, y: 20 }, selection: ["e1", 9] } },
      { clientId: "c-2", presence: { name: "Bob", color: "#f59e0b", cursor: { x: Number.NaN, y: 1 } } },
    ]);
    expect(parsed).toEqual([
      {
        clientId: "c-1",
        presence: { name: "Alice", color: "#10b981", cursor: { x: 10, y: 20 }, selection: ["e1"] },
      },
      {
        clientId: "c-2",
        presence: { name: "Bob", color: "#f59e0b" },
      },
    ]);
  });

  it("filters out selfClientId and notifies subscribers on updates and clear", () => {
    const tracker = new PresenceTracker("self-1");
    let ticks = 0;
    const off = tracker.subscribe(() => {
      ticks++;
    });

    tracker.applyBroadcast([
      { clientId: "self-1", presence: { name: "Me", color: "#f59e0b" } },
      { clientId: "peer-2", presence: { name: "Alex", color: "#10b981", cursor: { x: 5, y: 8 } } },
    ]);
    expect(ticks).toBe(1);
    expect(tracker.peers()).toEqual([
      { clientId: "peer-2", presence: { name: "Alex", color: "#10b981", cursor: { x: 5, y: 8 } } },
    ]);

    tracker.clear();
    expect(ticks).toBe(2);
    expect(tracker.peers()).toEqual([]);
    off();
  });
});
