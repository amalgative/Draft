import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import {
  assignDrawingIdRange,
  clearDrawingIdRange,
  drawingIdRangeRemaining,
  makeIdRangeRequest,
  parseIdRangeGrant,
} from "./idRange";

describe("collaborative ID-range allocation (draftIdReq)", () => {
  it("builds draftIdReq payloads and validates grant responses", () => {
    expect(makeIdRangeRequest(500.8, "  alice ")).toEqual({
      kind: "draftIdReq",
      count: 500,
      author: "alice",
    });

    expect(parseIdRangeGrant({ prefix: "s1", start: 100, end: 199 })).toEqual({
      prefix: "s1",
      start: 100,
      end: 199,
    });
    expect(parseIdRangeGrant({ prefix: "s1", start: 0, end: 10 })).toBeNull();
    expect(parseIdRangeGrant({ prefix: "s1", start: 20, end: 10 })).toBeNull();
    expect(parseIdRangeGrant(null)).toBeNull();
  });

  it("issues disjoint IDs across peers and falls back to Drawing handle sequence on exhaustion", () => {
    const peerA = new Drawing("a", "PeerA");
    const peerB = new Drawing("b", "PeerB");

    assignDrawingIdRange(peerA, { prefix: "rA", start: 10, end: 11 });
    assignDrawingIdRange(peerB, { prefix: "rB", start: 10, end: 11 });

    expect(drawingIdRangeRemaining(peerA)).toBe(2);
    const idA1 = peerA.nextId();
    const idA2 = peerA.nextId();
    const idB1 = peerB.nextId();
    const idB2 = peerB.nextId();

    expect(idA1).not.toBe(idB1);
    expect(idA1.startsWith("rA-")).toBe(true);
    expect(idB1.startsWith("rB-")).toBe(true);
    expect(idA2).not.toBe(idA1);
    expect(idB2).not.toBe(idB1);
    expect(drawingIdRangeRemaining(peerA)).toBe(0);

    // Falls back seamlessly once exhausted.
    const fallbackId = peerA.nextId();
    expect(fallbackId.startsWith("rA-")).toBe(false);

    assignDrawingIdRange(peerA, { prefix: "rA", start: 100, end: 105 });
    clearDrawingIdRange(peerA);
    expect(drawingIdRangeRemaining(peerA)).toBe(0);
  });
});
