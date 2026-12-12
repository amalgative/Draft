import type { VersionLog } from "../../engine/version/versionLog";
import { versionGraph, type VersionGraph } from "./versionGraph";

/**
 * The open drawing's history, in the shape the shared layout takes.
 *
 * ⚠⚠ **This adapter is the whole reason the layout is portable.** `versionGraph`
 * knows nothing about §18, so the History panel translates a `VersionLog` here
 * and the file chooser translates a summary read off disk elsewhere — two
 * translations, ONE layout and ONE renderer. A layout that took a `VersionLog`
 * directly would have shut the chooser out of it, and the chooser would have
 * grown a second drawing of the same thing.
 */
export function graphOfLog(log: VersionLog): VersionGraph {
  const lengths = log.branchLengths();
  return versionGraph({
    current: log.branch(),
    head: log.length,
    branches: log.branches().map((b) => ({
      name: b.name,
      from: b.from,
      forkAt: b.forkAt,
      length: lengths.get(b.name),
    })),
    marks: log.allMarks().map((m) => ({
      name: m.name,
      at: m.at,
      time: m.time,
      branch: m.branch,
    })),
  });
}
