import { t } from "../i18n/t";

/**
 * A drawing's §18 state as one line, for the file chooser.
 *
 * ⚠ **A pure function over the summary**, so the wording is testable without a
 * window and without a database. The chooser only finds room for a string; this
 * decides what the string says.
 */
export interface VersionSummary {
  branch: string;
  branches: string[];
  /** `[name, at, epochMs]`, newest first. */
  marks: [string, number, number][];
}

/** How long ago, in the coarsest unit that is still useful. */
function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 90) return t("version.ago.justNow");
  const m = Math.round(s / 60);
  if (m < 90) return t("version.ago.minutes", { count: m });
  const h = Math.round(m / 60);
  if (h < 36) return t("version.ago.hours", { count: h });
  return t("version.ago.days", { count: Math.round(h / 24) });
}

/**
 * The line shown for a selected drawing, or null when there is nothing to say.
 *
 * ⚠ **The BRANCH is named only when it is not the trunk.** Every drawing is on
 * `main`, so saying so on every row is noise that trains a drafter to stop
 * reading the line — and the whole value of this is being read on the one row
 * where it says something unexpected.
 *
 * ⚠ **A drawing with no marks still reports its branch if it is unusual**: "on
 * wip" with no version is exactly the state a drafter needs warning about
 * before they open it and start drawing.
 */
export function versionDetail(
  summary: VersionSummary | null,
  now: number,
  trunk = "main",
): string | null {
  if (!summary) return null;
  const bits: string[] = [];
  if (summary.branch !== trunk) bits.push(`on ${summary.branch}`);
  const latest = summary.marks[0];
  if (latest) bits.push(`“${latest[0]}” ${ago(latest[2], now)}`);
  else if (bits.length === 0) return null;
  return bits.join(" · ");
}
