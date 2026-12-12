import { t } from "../../i18n/t";
import { useEffect, useState } from "react";
import { amdrVersionSummary } from "../../ipc/commands";
import { graphOfSummary } from "./fromSummary";
import { hasVersionHistory, type VersionGraph } from "./versionGraph";
import { VersionGraphView } from "./VersionGraphView";

/**
 * A drawing's version tree, beside it in the file chooser (`spec.md` §18).
 *
 * ⚠⚠ **This is DRAFT'S component, handed to a portable chooser.** The chooser
 * takes a `preview` callback and gives it room; it never learns what a branch
 * is, never reads a summary, and never waits for one. That is what keeps
 * `ui/common/` copyable by Editor and Manage, and `portable.test.ts` is what
 * stops the convenient import that would undo it.
 *
 * ⚠ **It loads its OWN data**, which is why the chooser's slot is a component
 * rather than a value. Selection moves with the arrow keys, so this runs against
 * files a drafter never opens — `amdr_version_summary` is read-only and opens
 * nothing, which is the property that makes that safe.
 *
 * ⚠ **Silent for a file with no history**, and for anything that is not a
 * drawing. A panel that said "no versions" beside every `.txt` in a folder is a
 * panel a drafter stops seeing.
 */
export function VersionPreview({ path }: { path: string }) {
  const [graph, setGraph] = useState<VersionGraph | null>(null);

  useEffect(() => {
    let stale = false;
    setGraph(null);
    void amdrVersionSummary(path)
      .then((s) => {
        if (!stale) setGraph(graphOfSummary(s));
      })
      .catch(() => {
        // ⚠ A preview is a courtesy. A file that cannot be read is a file the
        // chooser still has to list, and an error here must not reach it.
        if (!stale) setGraph(null);
      });
    return () => {
      stale = true;
    };
  }, [path]);

  if (!graph || !hasVersionHistory(graph)) return null;

  return (
    <>
      <div
        style={{
          font: "11px/1 system-ui, sans-serif",
          color: "var(--text-dim)",
          textTransform: "uppercase",
          letterSpacing: 0.4,
          marginBottom: 8,
        }}
      >
        {/*
          ⚠ No `useLanguage()` here, deliberately: `FileDialog` calls it and
          this is its child, so a language switch re-renders it from above.
          A panel mounted by Dockview would need its own — see `useLanguage`.
        */}
        {t("version.preview.head")}
      </div>
      {/* ⚠ The SAME renderer the History panel uses, compact. Two surfaces, one
          drawing of a merge — see `versionGraph.ts` on why a second copy would
          drift rather than fail. */}
      <VersionGraphView graph={graph} compact />
    </>
  );
}
