import { formatDateTime } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useEffect, useMemo, useState } from "react";
import { t } from "../../i18n/t";
import { type HistoryEntry } from "../../engine/commands/history";
import type { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandSession } from "../../commands/session";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { graphOfLog } from "../version/fromVersionLog";
import { hasVersionHistory } from "../version/versionGraph";
import { VersionGraphView } from "../version/VersionGraphView";
import { PanelToolbar } from "./PanelToolbar";

/**
 * The history panel (spec.md §11.4, §14 gap 9) — two histories, two tabs.
 *
 * **Load-bearing rather than optional**, and the spec says so: §4.5.1 drops
 * the conventional `UNDO Mark`/`Back`/`<number>` on the grounds that a panel showing
 * labelled steps does their job better — "you click the step you want to return
 * to". That divergence was only honest once this existed, and until now it did
 * not, so multi-step rollback meant pressing the shortcut repeatedly and counting.
 *
 * ⚠⚠ **Two tabs rather than two panels, because they answer the same question at
 * two scales.** *History* is this session's undo stack — what I just did, and
 * how far back can I step. *Version Control* is §18's log — what this drawing has
 * been, across sessions and branches. A drafter looking for "get me back to
 * before I broke this" does not know in advance which of the two holds the
 * answer, and putting them in different panels would make that a guess.
 *
 * ⚠ **They are NOT the same list and must not be conflated.** §18's own note is
 * blunt about why: the undo stack is a ring buffer that drops its oldest step at
 * a depth cap — right for undo, fatal for a version. Undo forgets; the log does
 * not.
 */
export function HistoryPanel({
  session,
  drawing,
}: {
  session?: CommandSession;
  /**
   * ⚠ **Passed in rather than read off the session**, whose `drawing` is
   * private and should stay so. The shell knows which document is active — that
   * is its job — and undo being per drawing makes "which one" a question this
   * panel now has to be told the answer to.
   */
  drawing?: Drawing;
}) {
  /**
   * ⚠ Subscribes this panel to the language: dockview mounts it outside App's
   * React tree (`App.tsx`'s component map), so App re-rendering never reaches
   * it and it would keep its last render after a switch.
   */
  useLanguage();
  // §4.5's stack — the two commands that move through it, beside the panel that shows it.
  const menu = usePanelMenu();
  const [tab, setTab] = useState<"history" | "versions">("history");

  return (
    <div
      style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}
      onContextMenu={menu.open}
    >
      {/*
        ⚠ Only when there IS a session. This panel's `session` is optional — the
        shell mounts it before a document exists — and a menu offering UNDO with
        nothing to run it through would be two dead rows.
      */}
      {session && (
        <PanelMenu
          anchor={menu.anchor}
          onClose={menu.close}
          items={panelLevelItems(session, "history")}
        />
      )}
      <div style={tabs} role="tablist">
        {/* ⚠⚠ The TABS translate. The ENTRIES below them do NOT — they are undo
            labels, canonical by ruling and persisted into the version
            log. The two look identical from outside this file. */}
        <Tab id="history" tab={tab} onPick={setTab}>
          {t("historyPanel.tab.history")}
        </Tab>
        <Tab id="versions" tab={tab} onPick={setTab}>
          {t("historyPanel.tab.versions")}
        </Tab>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        {tab === "history" ? (
          <UndoHistory drawing={drawing} />
        ) : (
          <VersionHistory session={session} />
        )}
      </div>
    </div>
  );
}

function Tab({
  id,
  tab,
  onPick,
  children,
}: {
  id: "history" | "versions";
  tab: string;
  onPick: (tab: "history" | "versions") => void;
  children: React.ReactNode;
}) {
  const on = tab === id;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={() => onPick(id)}
      style={{
        flex: 1,
        background: "transparent",
        border: 0,
        // The active tab is marked by a rule under it rather than a filled
        // background: the panel is already a box inside a dock, and a second
        // filled surface reads as a third level of nesting.
        borderBottom: `2px solid ${on ? "var(--accent)" : "transparent"}`,
        color: on ? "var(--text)" : "var(--text-dim)",
        font: "12px/1 system-ui, sans-serif",
        padding: "7px 4px",
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

/**
 * The undo stack.
 *
 * **The redo future is listed too, greyed.** A drafter who rolls back too far
 * needs to see what they have rolled past — otherwise the panel makes
 * overshooting easy and recovering from it blind.
 */
function UndoHistory({ drawing }: { drawing?: Drawing }) {
  const [, bump] = useState(0);
  /**
   * ⚠⚠ **THIS drawing's stack, and it re-subscribes when the drawing changes.**
   * Undo is per document now, so a panel that subscribed once to a module
   * singleton would keep showing the first drawing a session ever had — and
   * clicking a row would roll back the wrong document. The dependency is what
   * makes the panel follow the active tab rather than the first one.
   */
  useEffect(
    () => (drawing ? historyFor(drawing).subscribe(() => bump((n) => n + 1)) : undefined),
    [drawing],
  );

  // No drawing means no shell yet; an empty stack is the honest thing to draw.
  const done = drawing ? historyFor(drawing).entries() : [];
  const future = drawing ? historyFor(drawing).redoEntries() : [];

  if (!done.length && !future.length) {
    return <div style={empty}>{t("historyPanel.empty")}</div>;
  }

  return (
    <div style={{ height: "100%", overflow: "auto", font: "12px/1.5 system-ui, sans-serif" }}>
      {/* Newest FIRST: the panel is read from "now" backwards, which is the
          direction a drafter thinks in when they want to undo something. */}
      {future
        .slice()
        .reverse()
        .map((e, i) => (
          <Row
            key={`redo-${i}`}
            entry={e}
            pending
            // `future` is next-first, so the row at display index i from the top
            // needs `future.length - i` redos to reach it.
            onClick={() => drawing && historyFor(drawing).redoTo(future.length - i)}
          />
        ))}

      <div style={now}>▸ {t("historyPanel.now")}</div>

      {done
        .slice()
        .reverse()
        .map((e, i) => (
          <Row
            key={`undo-${done.length - 1 - i}`}
            entry={e}
            // Clicking a row rolls back TO it — undoing that command and every
            // one after it, which is §11.4's "click the step you want to return
            // to". The topmost row is the last thing done, so clicking it undoes
            // exactly that one.
            onClick={() => drawing && historyFor(drawing).undoTo(done.length - 1 - i)}
          />
        ))}
    </div>
  );
}

/**
 * §18's log, drawn.
 *
 * ⚠ **Redraws on the log's OWN signal** (`onChanged`), not on the undo stack's.
 * Naming a version, cutting a branch and checking one out are not undoable steps
 * and move nothing on the undo stack — a panel listening there would show a
 * drafter a graph that did not change when they had just changed it.
 *
 * ⚠⚠ **The drawing is NOT restored from here.** Clicking a version NAMES the
 * command that would do it and stops. Restoring is a real edit — §18.1 makes it
 * an appended step — and a panel where a stray click on a graph modifies the
 * drawing is a panel a drafter learns not to touch. The undo tab clicks through
 * to an action because undo is what it is FOR; this one is a view.
 */
/**
 * §18's commands, as a strip (requested 2026-08-31 — buttons for everything that
 * requires a command, where possible).
 *
 * ⚠ ALL TEN, because every one of them is about the log this tab SHOWS — which
 * is the line that was drawn: a panel gets buttons for what it lists, not for what
 * happens to share its namespace. The ones that need a value (a mark label, a
 * branch name, a merge target) open their normal prompts, which is what every
 * other panel button in Draft does and needs no new machinery.
 *
 * ⚠ Grouped by what they DO rather than alphabetically: make a version, move
 * between versions, look at them, share them.
 */
const VERSION_TOOLS = [
  { command: "version.mark" },
  { command: "version.branch" },
  { command: "version.merge" },
  { command: "version.checkout", separatorBefore: true },
  { command: "version.restore" },
  { command: "version.list", separatorBefore: true },
  { command: "version.branches" },
  { command: "version.diff" },
  { command: "version.share", separatorBefore: true },
  { command: "version.unshare" },
] as const;

function VersionHistory({ session }: { session?: CommandSession }) {
  // ⚠ The COUNTER is the dependency, not the setter. `bump` is stable across
  // renders, so a memo keyed on it would be computed once and never again — the
  // graph would freeze at whatever the log held when the tab first opened.
  const [rev, bump] = useState(0);
  const log = session?.versions;

  useEffect(() => log?.onChanged(() => bump((n) => n + 1)), [log]);

  const graph = useMemo(() => (log ? graphOfLog(log) : null), [log, rev]);

  /**
   * ⚠ The strip is rendered in BOTH states, and the empty one is where it
   * matters most: the text there NAMES `VERSION` and `VBRANCH` as things to
   * type, and a panel that names a command while offering no way to run it is
   * the fault the Blocks panel was found to have this morning.
   */
  const toolbar = session ? <PanelToolbar session={session} items={VERSION_TOOLS} /> : null;

  if (!graph || !hasVersionHistory(graph)) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        {toolbar}
        <div style={empty}>
        {/* ⚠ VERSION and VBRANCH are TYPED commands — canonical in every
            language. Only the three fragments around them translate. */}
          {t("historyPanel.noVersions.before")} <b>VERSION</b>{" "}
          {t("historyPanel.noVersions.middle")} <b>VBRANCH</b>{" "}
          {t("historyPanel.noVersions.after")}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {toolbar}
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "6px 10px 10px" }}>
      <VersionGraphView
        graph={graph}
        onPick={(mark, branch) =>
          // ⚠ One key, not two concatenated fragments: the sentence break and
          // the spacing around it belong to the LANGUAGE, and a `+` in the code
          // decides both on English's behalf.
          session?.echo(t("version.echo.markPicked", { mark, branch }))
        }
      />
      </div>
    </div>
  );
}

function Row({
  entry,
  pending,
  onClick,
}: {
  entry: HistoryEntry;
  pending?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={t(pending ? "historyPanel.tip.redo" : "historyPanel.tip.undo")}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 8,
        width: "100%",
        textAlign: "left",
        background: "transparent",
        border: 0,
        borderBottom: "1px solid var(--border)",
        padding: "5px 10px",
        font: "inherit",
        cursor: "pointer",
        // Undone steps are still THERE and still reachable; greyed says "ahead of
        // now" rather than "gone".
        color: pending ? "var(--text-dim)" : "var(--text)",
        opacity: pending ? 0.65 : 1,
      }}
    >
      <span style={{ flex: 1 }}>{entry.label}</span>
      {entry.detail && (
        <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{entry.detail}</span>
      )}
      <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{clock(entry.time)}</span>
    </button>
  );
}

/** Local wall-clock time, which is what a drafter recognises a step by. */
const clock = (ms: number) =>
  formatDateTime(ms, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

const tabs: React.CSSProperties = {
  display: "flex",
  borderBottom: "1px solid var(--border)",
  flex: "0 0 auto",
};
const now: React.CSSProperties = {
  padding: "4px 10px",
  color: "var(--accent)",
  fontSize: 11,
  letterSpacing: 0.4,
  textTransform: "uppercase",
};
const empty: React.CSSProperties = {
  padding: 12,
  color: "var(--text-dim)",
  font: "12px/1.6 system-ui, sans-serif",
};
