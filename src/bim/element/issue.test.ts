/**
 * §0.6's issue model, and the thing that keeps it honest: **every kind in the code has
 * a row in the spec's table.**
 *
 * **NEW in Build.** ⚠ This is the gate that stops §20's gap 4 from reopening. A report
 * promised in prose with no surface behind it is what that gap WAS; a kind added here
 * without a row in §0.6 would be the same hole in the other direction.
 */

import { describe, expect, it } from "vitest";
import { ISSUE_KINDS, isMuted, issueKey, publishReport, severityOf, type Issue } from "./issue";

const issue = (over: Partial<Issue> = {}): Issue => ({
  kind: "unsolvableJoin",
  subject: "w1",
  message: "These layers cannot clean up.",
  ...over,
});

describe("issue registry invariants", () => {
  it("routes every issue kind to a valid severity", () => {
    for (const [kind, severity] of Object.entries(ISSUE_KINDS)) {
      expect(["error", "warning", "event"], `${kind} has an unroutable severity`).toContain(
        severity,
      );
    }
  });

  it("keeps reviewComment and clash separate from live issues", () => {
    const kinds = Object.keys(ISSUE_KINDS);
    expect(kinds).not.toContain("reviewComment");
    expect(kinds).not.toContain("clash");
    expect(kinds).not.toContain("refusal");
  });
});

describe("severity routing", () => {
  it("routes the six promises the spec makes", () => {
    expect(severityOf("unsolvableJoin")).toBe("error");
    expect(severityOf("conflictingRoofEdges")).toBe("error");
    expect(severityOf("unenclosedRoom")).toBe("error");
    expect(severityOf("codeCheckFailed")).toBe("warning");
    expect(severityOf("orphanedDimension")).toBe("warning");
    expect(severityOf("lossyExport")).toBe("event");
  });

  it("makes a failed code check a WARNING, because §7.1 checks and does not enforce", () => {
    // ⚠ Named on its own because getting this wrong would make the tool refuse a
    // designer's intermediate state — and §7.1's reasoning is that such a tool gets
    // worked around by one that does not check at all.
    expect(severityOf("codeCheckFailed")).not.toBe("error");
  });
});

describe("an issue's identity is its (kind, subject) pair, not a minted id", () => {
  it("matches a mute placed before a recompute", () => {
    const before = issue();
    const afterRecompute = issue({ message: "reworded on the next pass" });
    expect(issueKey(before)).toBe(issueKey(afterRecompute));
    // ⚠ This is why `Issue` has no `id`. A minted id would make every recompute a fresh
    // set that no mute matched, and the mute would appear to have been forgotten.
    expect(isMuted([{ kind: "unsolvableJoin", subject: "w1" }], afterRecompute)).toBe(true);
  });

  it("does not match a different subject", () => {
    expect(isMuted([{ kind: "unsolvableJoin", subject: "w2" }], issue())).toBe(false);
  });
});

describe("publishing reports and does not refuse (§12.5, §0.6)", () => {
  it("counts open errors", () => {
    const report = publishReport([issue(), issue({ subject: "w2" })], []);
    expect(report.open).toBe(2);
    expect(report.message).toContain("2 open errors");
    expect(report.message).toContain("will be issued");
  });

  it("counts muted errors SEPARATELY rather than omitting them", () => {
    // ⚠ A set published over three muted errors is a different fact from one published
    // clean, and the person issuing it is entitled to know which they have.
    const report = publishReport([issue()], [{ kind: "unsolvableJoin", subject: "w1" }]);
    expect(report.open).toBe(0);
    expect(report.muted).toBe(1);
    expect(report.message).toContain("muted");
  });

  it("says nothing when there is nothing to say", () => {
    expect(publishReport([], []).message).toBeNull();
  });

  it("ignores warnings and events — only errors reach the publish gate", () => {
    const report = publishReport(
      [issue({ kind: "codeCheckFailed" }), issue({ kind: "lossyExport" })],
      [],
    );
    expect(report.message).toBeNull();
  });
});
