import { t } from "../i18n/t";
import { failureText } from "../failureText";
import { amdrJson, serialize } from "../io/amdr";
import {
  activeDocument,
  documentLabel,
  shellDocument,
  documents,
  subscribeDocuments,
  type DraftDocument,
} from "../state/documents";
import { useSettingsStore } from "../state/settingsStore";
import { AUTOSAVE_CHECK_MS, Autosaver, type AutosaveDoc } from "./autosave";
import type { RecoveryStore } from "./recoveryStore";

/**
 * What a recovery copy is made of -- **what SAVE would write**, taken the way
 * SAVE takes it. W2's `snapshotOf`, now both builds'.
 *
 * ⚠ `serialize` with the current units and NO workspace: the arrangement of
 * panels is the window's, not the drawing's content, and a restored drawing
 * must not rearrange the window it is restored into.
 *
 * ⚠ An EMPTY log is `null` (W2's rule): there is no history to carry, and a
 * restore then starts one fresh, as OPEN does for a file with no log.
 */
export function snapshotOf(doc: {
  readonly drawing: DraftDocument["drawing"];
  readonly session: { readonly versions: DraftDocument["session"]["versions"] };
}): { doc: string; versions: string | null } {
  const log = doc.session.versions.serialize();
  return {
    doc: amdrJson(serialize(doc.drawing, useSettingsStore.getState().units)),
    versions: log.deltas.length || log.marks.length || log.branches.length ? JSON.stringify(log) : null,
  };
}

export function asAutosaveDoc(doc: DraftDocument): AutosaveDoc {
  return {
    key: doc.drawing.id,
    modified: doc.drawing.modified,
    editCount: doc.drawing.editCount,
    idle: doc.session.idle,
    label: documentLabel(doc.drawing),
    filePath: doc.drawing.filePath,
    snapshot: () => snapshotOf(doc),
  };
}

/** The scheduler this window is running, for `restore.ts`. Null before start. */
let running: Autosaver | null = null;

export function activeAutosaver(): Autosaver | null {
  return running;
}

export interface AutosaveOptions {
  readonly now?: () => number;
  /**
   * Browser only: copy at once when the tab is hidden (`Autosaver.flush`, W2's
   * rule). A desktop window being minimised is not a moment it may die.
   */
  readonly flushWhenHidden?: boolean;
  /**
   * The sentence for a store that cannot keep copies. The desktop's and the
   * browser's differ because what the drafter can do about each differs.
   */
  readonly failureKey?: "recovery.echo.writeFailed" | "recovery.refuse.storeFailed";
}

/**
 * Start autosave for this window. Returns the stop.
 *
 * ⚠ **Every rule is in `Autosaver`; this only connects it.** A tick on a
 * timer, a `sync` whenever the open set, a drawing or the settings change, and
 * an `observe` on every drawing change so the interval is timed from the first
 * one — and, in the browser, a `flush` when the tab is hidden. Idempotent
 * under StrictMode's double mount: the second start replaces the first, whose
 * stop has already run. ONE runtime for both builds; `platform.ts` supplies
 * what differs.
 */
export function startAutosave(store: RecoveryStore, options: AutosaveOptions = {}): () => void {
  const clock = { now: options.now ?? (() => Date.now()) };
  const failureKey = options.failureKey ?? "recovery.echo.writeFailed";
  const saver = new Autosaver({
    store,
    docs: () => documents().map(asAutosaveDoc),
    settings: () => {
      const d = useSettingsStore.getState().drafting;
      // ⚠ `!== false`: a settings file from before this switch existed has no
      // key at all, and absence is the default — ON.
      return { enabled: d.autosave !== false, minutes: d.autosaveMinutes };
    },
    now: clock.now,
    report: (error) =>
      (activeDocument() ?? shellDocument())?.session.echo(
        t(failureKey, { error: failureText(error) }),
        "error",
      ),
  });
  running = saver;

  /**
   * ⚠ The two fire-and-forget doors, each written ONCE. `Autosaver`'s methods
   * resolve on every path and report their own failures — `autosave.test.ts`
   * asserts it with a store and a serializer that both throw.
   */
  // void-safe: Autosaver
  const sync = () => void saver.sync();
  // void-safe: Autosaver
  const tick = () => void saver.tick();
  /**
   * ⚠ NAMED and removed below (`wiring.test.ts`). `hidden` is the last moment a
   * browser tab is sure to run -- see `Autosaver.flush`.
   */
  const onVisibility = () => {
    // void-safe: Autosaver
    if (document.visibilityState === "hidden") void saver.flush();
  };
  if (options.flushWhenHidden) document.addEventListener("visibilitychange", onVisibility);

  let offDrawings: (() => void)[] = [];
  const watch = () => {
    for (const off of offDrawings) off();
    offDrawings = documents().map((d) =>
      d.drawing.subscribe(() => {
        saver.observe();
        // ⚠ A SAVE clears `modified` and repaints; this is how its copy goes
        // at once rather than at the next tick.
        if (!d.drawing.modified && saver.holds(d.drawing.id)) sync();
      }),
    );
    sync();
  };
  watch();
  const offDocs = subscribeDocuments(watch);
  let wasOn = useSettingsStore.getState().drafting.autosave;
  const offSettings = useSettingsStore.subscribe((s) => {
    if (s.drafting.autosave === wasOn) return;
    wasOn = s.drafting.autosave;
    sync();
  });
  const timer = setInterval(tick, AUTOSAVE_CHECK_MS);

  return () => {
    clearInterval(timer);
    if (options.flushWhenHidden) document.removeEventListener("visibilitychange", onVisibility);
    offDocs();
    offSettings();
    for (const off of offDrawings) off();
    offDrawings = [];
    if (running === saver) running = null;
  };
}
