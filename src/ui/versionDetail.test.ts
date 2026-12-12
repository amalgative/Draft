import { describe, expect, it } from "vitest";
import { versionDetail, type VersionSummary } from "./versionDetail";

/**
 * The one line a chooser shows about a selected drawing (§18).
 *
 * ⚠ Tested as a pure function because the decision worth pinning is EDITORIAL —
 * what is worth saying — and that is the part a database test cannot reach.
 */

const NOW = new Date(2026, 7, 11, 12, 0, 0).getTime();
const ago = (mins: number) => NOW - mins * 60_000;

const summary = (over: Partial<VersionSummary> = {}): VersionSummary => ({
  branch: "main",
  branches: ["main"],
  marks: [],
  ...over,
});

describe("what is worth saying", () => {
  it("⚠ says NOTHING for an ordinary drawing on the trunk with no versions", () => {
    // The whole value of this line is being read on the row where it says
    // something unexpected. A line on every row is one a drafter stops seeing.
    expect(versionDetail(summary(), NOW)).toBeNull();
  });

  it("says nothing at all for a file that is not a drawing", () => {
    expect(versionDetail(null, NOW)).toBeNull();
  });

  it("⚠ names the branch only when it is NOT the trunk", () => {
    expect(versionDetail(summary({ branch: "wip" }), NOW)).toBe("on wip");
    expect(versionDetail(summary({ branch: "main" }), NOW)).toBeNull();
  });

  it("warns about an unusual branch even with no versions", () => {
    // "on wip, never marked" is exactly the state to know about BEFORE opening
    // it and starting to draw.
    expect(versionDetail(summary({ branch: "issue-12" }), NOW)).toBe("on issue-12");
  });

  it("shows the latest mark, and only the latest", () => {
    const s = summary({
      marks: [
        ["issued for tender", 8, ago(30)],
        ["first cut", 2, ago(6000)],
      ],
    });
    const line = versionDetail(s, NOW);
    expect(line).toContain("issued for tender");
    expect(line).not.toContain("first cut");
  });

  it("combines an unusual branch with its latest mark", () => {
    const s = summary({ branch: "wip", marks: [["issued", 3, ago(30)]] });
    expect(versionDetail(s, NOW)).toBe("on wip · “issued” 30 min ago");
  });
});

describe("how long ago, in a unit a drafter reads", () => {
  const marked = (mins: number) => summary({ marks: [["v", 1, ago(mins)]] });

  it("is coarse on purpose — the point is recency, not precision", () => {
    expect(versionDetail(marked(0), NOW)).toContain("just now");
    expect(versionDetail(marked(45), NOW)).toContain("45 min ago");
    expect(versionDetail(marked(180), NOW)).toContain("3 h ago");
    expect(versionDetail(marked(60 * 24 * 3), NOW)).toContain("3 d ago");
  });

  it("never reports a negative age from a clock that disagrees", () => {
    // A file written by another machine can carry a future timestamp; "-2 min
    // ago" would read as a bug in Draft rather than a skewed clock.
    expect(versionDetail(marked(-120), NOW)).toContain("just now");
  });
});
