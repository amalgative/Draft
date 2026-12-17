import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearSuiteActivity,
  listSuiteActivity,
  markAllSuiteActivityRead,
  recordSuiteActivity,
  resetSuiteActivityForTests,
  subscribeSuiteActivity,
  unreadSuiteActivityCount,
} from "./suiteActivity";

describe("suiteActivity ring buffer", () => {
  beforeEach(() => {
    resetSuiteActivityForTests();
  });

  afterEach(() => {
    resetSuiteActivityForTests();
  });

  it("records newest-first events, tracks unread counts, marks read, and notifies subscribers", () => {
    let ticks = 0;
    const off = subscribeSuiteActivity(() => {
      ticks += 1;
    });

    recordSuiteActivity({
      kind: "redline.publish",
      heading: "PUBLISHREDLINE",
      detail: "Planroom A-101 (2 sheets)",
      targetRef: "PR-101",
      timestamp: 1000,
    });
    recordSuiteActivity({
      kind: "sequence.sync",
      heading: "SEQSYNC",
      detail: "Door Schedule (12 cells)",
      timestamp: 2000,
    });

    const list = listSuiteActivity();
    expect(list).toHaveLength(2);
    expect(list[0]!.kind).toBe("sequence.sync");
    expect(list[1]!.targetRef).toBe("PR-101");
    expect(unreadSuiteActivityCount()).toBe(2);
    expect(ticks).toBe(2);

    markAllSuiteActivityRead();
    expect(unreadSuiteActivityCount()).toBe(0);
    expect(ticks).toBe(3);

    clearSuiteActivity();
    expect(listSuiteActivity()).toHaveLength(0);
    expect(ticks).toBe(4);
    off();
  });

  it("enforces the 50-entry ring buffer cap deterministically", () => {
    for (let i = 1; i <= 60; i++) {
      recordSuiteActivity({
        kind: "collab.mention",
        heading: `Mention#${i}`,
        detail: "Ping",
        timestamp: i,
      });
    }
    const list = listSuiteActivity();
    expect(list).toHaveLength(50);
    expect(list[0]!.timestamp).toBe(60);
    expect(list[49]!.timestamp).toBe(11);
  });

  it("coalesces rapid events sharing a kind and coalesceKey within the window", () => {
    recordSuiteActivity({
      kind: "collab.push",
      heading: "Push to main",
      detail: "1 delta",
      targetRef: "main",
      coalesceKey: "push:room:main",
      timestamp: 10_000,
    });
    recordSuiteActivity({
      kind: "collab.push",
      heading: "Push to main",
      detail: "2 deltas",
      targetRef: "main",
      coalesceKey: "push:room:main",
      timestamp: 15_000,
    });
    expect(listSuiteActivity()).toHaveLength(1);
    expect(listSuiteActivity()[0]!.detail).toBe("2 deltas");

    recordSuiteActivity({
      kind: "collab.branch",
      heading: "Branch alt",
      detail: "sam cut alt",
      targetRef: "alt",
      coalesceKey: "branch:room:alt",
      timestamp: 16_000,
    });
    expect(listSuiteActivity()).toHaveLength(2);
    expect(listSuiteActivity()[0]!.kind).toBe("collab.branch");
  });
});
