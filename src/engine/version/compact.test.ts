import { describe, expect, it } from "vitest";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { VersionLog, type Delta } from "./versionLog";

function deltaStep(i: number): Delta {
  const id = `e-${i}`;
  return {
    before: [],
    after: [makeLine(id, pt(i, 0), pt(i, 10), "0")],
    label: `Step ${i}`,
    time: 1000 + i,
    author: "",
  };
}

describe("VersionLog snapshot compaction & incremental serialization", () => {
  it("compacts redundant intermediate snapshots while preserving mark & fork bases", () => {
    const log = new VersionLog();
    for (let i = 1; i <= 60; i++) {
      log.append(deltaStep(i));
      if (i % 10 === 0) {
        const ents = Array.from({ length: i }, (_, k) => makeLine(`e-${k + 1}`, pt(k + 1, 0), pt(k + 1, 10), "0"));
        log.addSnapshot({ at: i, entities: ents, tables: [] });
      }
    }

    // Named mark covered by snapshot at 20, child branch covered by snapshot at 30.
    const mark = log.mark("Milestone A", "");
    expect(mark.at).toBe(60);
    // Add an earlier mark at 25 via hydrate/manual mark by branching/replaying: instead test trunk snapshots 10,20,30,40,50,60:
    // Let's fork a branch when at 35 by trimming or let's build a log cleanly where mark & fork are at earlier steps.
    const log2 = new VersionLog();
    for (let i = 1; i <= 25; i++) {
      log2.append(deltaStep(i));
      if (i === 10 || i === 20) {
        const ents = Array.from({ length: i }, (_, k) => makeLine(`e-${k + 1}`, pt(k + 1, 0), pt(k + 1, 10), "0"));
        log2.addSnapshot({ at: i, entities: ents, tables: [] });
      }
    }
    const m25 = log2.mark("ReleaseBase", "");
    for (let i = 26; i <= 35; i++) {
      log2.append(deltaStep(i));
      if (i === 30) {
        const ents = Array.from({ length: i }, (_, k) => makeLine(`e-${k + 1}`, pt(k + 1, 0), pt(k + 1, 10), "0"));
        log2.addSnapshot({ at: i, entities: ents, tables: [] });
      }
    }
    log2.createBranch("feature", "alt");
    log2.checkout("main");
    for (let i = 36; i <= 60; i++) {
      log2.append(deltaStep(i));
      if (i === 40 || i === 50 || i === 60) {
        const ents = Array.from({ length: i }, (_, k) => makeLine(`e-${k + 1}`, pt(k + 1, 0), pt(k + 1, 10), "0"));
        log2.addSnapshot({ at: i, entities: ents, tables: [] });
      }
    }

    const beforeMarkState = log2.stateAt(m25.at);
    log2.checkout("feature");
    const beforeForkState = log2.stateAt(35);
    log2.checkout("main");

    // Snapshots on main were [10, 20, 30, 40, 50, 60].
    // Protected: 20 (covers m25@25), 30 (covers feature fork@35), 50 & 60 (keepRecent=2).
    // Removable: 10 and 40 -> 2 removed, 4 kept.
    const res = log2.compactSnapshots(2);
    expect(res.snapshotsRemoved).toBe(2);
    expect(res.snapshotsKept).toBe(4);
    expect(log2.snapshots().map((s) => s.at)).toEqual([20, 30, 50, 60]);

    expect(log2.stateAt(m25.at)).toEqual(beforeMarkState);
    log2.checkout("feature");
    expect(log2.stateAt(35)).toEqual(beforeForkState);
    expect(log2.stateAt(60)).not.toBeNull();
  });

  it("serializes only deltas past the persisted watermark", () => {
    const log = new VersionLog();
    log.append(deltaStep(1));
    log.append(deltaStep(2));
    const watermark = log.persistedWatermarks();

    log.append(deltaStep(3));
    log.append(deltaStep(4));
    const inc = log.serializeIncremental(watermark);
    expect(inc.deltas.map((d) => d.seq)).toEqual([3, 4]);
    expect(inc.branches).toEqual(log.branches());
  });
});
