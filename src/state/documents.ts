import { forgetHistory } from "../engine/commands/historyFor";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import type { UnitSettings } from "../engine/units/units";
import { unitSettingsForLanguage } from "../engine/units/unitSystem";
import { registry } from "../commands/registryCore";
import {
  defaultModeForDocKind,
  findWorkspaceMode,
  isModeCompatible,
  registerWorkspaceLoader,
  type DocumentKind,
  type WorkspaceModeId,
} from "../engine/workspaceModes";

registerWorkspaceLoader("bim", () => import("../bim/loader").then((m) => m.loadBimWorkspace()));
import { t } from "../i18n/t";
import { useSettingsStore } from "./settingsStore";

/**
 * The open drawings and which one the drafter is looking at
 * (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
 *
 * ⚠⚠ **A DOCUMENT is a drawing and its session together, and they must not come
 * apart.** The session owns §18's version log and the prompt machinery, and it
 * is constructed around one `Drawing` — so a shell that kept a list of drawings
 * and one session would run every document's commands through the first
 * document's log. Pairing them here makes that unrepresentable.
 *
 * ⚠ **Undo is already per drawing** (`historyFor`), so this module deliberately
 * does not hold stacks: two places that both knew which undo belonged to which
 * document would be one fact stated twice, and the WeakMap is the one that
 * cannot go stale.
 *
 * ⚠ **A plain store with a subscribe, not zustand.** `settingsStore` is
 * serialized to `settings.json`; a `Drawing` and a `CommandSession` are live
 * objects that must never be, and putting them in the same store is one
 * `JSON.stringify` away from writing a whole drawing into a preferences file.
 */

/**
 * What a document's TAB is called.
 *
 * ⚠⚠ **The FILE's name once there is one**, which is what other CAD programs' tabs show
 * and what a drafter looks for. A drawing carries the name it was created with,
 * so two files both saved from a `Drawing1` gave two identical tabs — found by
 * driving, and the one thing a tab strip must never do.
 *
 * ⚠ **Here rather than in the strip**, because the dockview tab title and
 * anything else that names a document have to agree. The strip that used to own
 * this rule is gone; the rule outlived it.
 */
export function documentLabel(drawing: Drawing): string {
  const path = drawing.filePath;
  /**
   * ⛔⛔ **Three sources, in this order, and the middle one is why this changed.**
   * A file names its document; failing that a document may still KNOW what it
   * is — `Drawing.displayName`, set by `VOPEN` — and only failing both does the
   * drawing's own internal name stand.
   *
   * ⚠⚠ Falling straight from `filePath` to `name` treated **"no save target"**
   * as **"no identity"**, and those stopped being the same thing when a
   * version-open was made not to own its path. This function has 17 consumers
   * including the close and quit guards, so the fix belongs here rather than at
   * the tab strip: *every surface that names a document gets it, or none does.*
   */
  if (!path) return drawing.displayName ?? drawing.name;
  return fileLabel(path);
}

/**
 * **What a document's TAB says** — its label, marked when it is a `.amsys`
 * SYSTEM DEFINITION (*System Definition Spec* §2).
 *
 * ⚠⚠ **The tab is where the KIND has to show, and only the tab.** `door.amdr`
 * and `door.amsys` both have the label `door` — `fileLabel` drops the extension
 * — so without the mark two tabs would read identically, *the one thing a tab
 * strip must never do* (`documentLabel`'s own reason for existing).
 *
 * ⛔ **NOT in `documentLabel`**, whose 17 consumers include `exportBaseName`:
 * the mark there would become part of every default file name — `door (system).dxf`.
 * A label and a tab are different questions, and the mark answers only the second.
 */
export function tabLabel(drawing: Drawing): string {
  const label = documentLabel(drawing);
  const kind = documentKindOf(drawing);
  if (kind === "amsys") return t("system.tab.label", { label });
  if (kind === "ambd") return t("bim.tab.label", { label });
  return label;
}

/**
 * **The name a SAVE AS or an EXPORT offers** — the name the TAB shows.
 *
 * ⛔⛔ **It was `drawing.name`, at twelve sites, and that is the name stored
 * INSIDE the file** (0.6.4 drive test, 2026-09-23, "D6"): open
 * `drive-save-Drawing1.amdr`, whose drawing was created as `Drawing1`, and the
 * tab read the file's name while DWGOUT offered `Drawing1.dwg`. The drafter
 * named that file; the export must follow what they named, as every CAD
 * program's does. True on the desktop's chooser as much as the browser's
 * download, since both were handed the same default.
 *
 * ⚠ One function over `documentLabel`, so the tab and the default name cannot
 * come apart again. `exportNamesAndErrors.test.ts` holds `src/commands` to
 * it: no default file name built from `drawing.name`.
 */
export function exportBaseName(drawing: Drawing): string {
  return documentLabel(drawing);
}

/**
 * **The name a FILE gives a document** — its basename without the extension.
 *
 * ⚠ Its own function because `VOPEN` needs the same string to build a label for
 * a document that has no `filePath`. *Two producers of one string is the shape
 * this codebase keeps paying for*; this is the one producer.
 */
export function fileLabel(path: string): string {
  const base = path.split("/").pop() ?? path;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

export interface DraftDocument {
  readonly drawing: Drawing;
  readonly session: CommandSession;
}

const open: DraftDocument[] = [];
let activeId: string | null = null;
const listeners = new Set<() => void>();
const modeListeners = new Set<() => void>();
const ownMode = new WeakMap<Drawing, WorkspaceModeId>();
let pendingNewMode: WorkspaceModeId | null = null;
let lastNotifiedModeKey = "";

const kindDetectors: ((drawing: Drawing) => DocumentKind | null)[] = [];

/** Register a non-cyclic document-kind detector (e.g. `.ambd` BIM models). */
export function registerDocumentKindDetector(
  detector: (drawing: Drawing) => DocumentKind | null,
): void {
  if (!kindDetectors.includes(detector)) kindDetectors.push(detector);
}

export function documentKindOf(drawing: Drawing): DocumentKind {
  for (const detect of kindDetectors) {
    const kind = detect(drawing);
    if (kind) return kind;
  }
  return drawing.system ? "amsys" : "amdr";
}

export function setPendingNewMode(mode: WorkspaceModeId | null): void {
  pendingNewMode = mode;
}

export function getPendingNewMode(): WorkspaceModeId | null {
  return pendingNewMode;
}

export function modeOf(drawing: Drawing): WorkspaceModeId {
  return ownMode.get(drawing) ?? defaultModeForDocKind(documentKindOf(drawing));
}

export function setDocumentMode(drawing: Drawing, mode: WorkspaceModeId): boolean {
  const def = findWorkspaceMode(mode);
  if (!def || !def.available) return false;
  const docKind = documentKindOf(drawing);
  if (!isModeCompatible(mode, docKind)) return false;
  ownMode.set(drawing, mode);
  if (def.loader) void def.loader().catch(() => {});
  const active = activeDocument();
  if (active?.drawing === drawing) {
    registry.setActiveContext({ docKind, mode });
    syncModeListeners();
  }
  return true;
}

export function activeWorkspaceMode(): WorkspaceModeId {
  const active = activeDocument();
  return active ? modeOf(active.drawing) : "drafting";
}

export function setActiveWorkspaceMode(mode: WorkspaceModeId): boolean {
  const active = activeDocument();
  if (!active || isShellDrawing(active.drawing)) return false;
  return setDocumentMode(active.drawing, mode);
}

export function subscribeWorkspaceMode(fn: () => void): () => void {
  modeListeners.add(fn);
  return () => modeListeners.delete(fn);
}

function syncModeListeners(): void {
  const active = activeDocument();
  const docKind: DocumentKind = active ? documentKindOf(active.drawing) : "amdr";
  const mode: WorkspaceModeId = active ? modeOf(active.drawing) : "drafting";
  registry.setActiveContext({ docKind, mode });
  const key = [active?.drawing.id ?? "", docKind, mode].join(":");
  if (key !== lastNotifiedModeKey) {
    lastNotifiedModeKey = key;
    for (const fn of modeListeners) fn();
  }
}

function notify(): void {
  followActiveUnits();
  syncModeListeners();
  for (const fn of listeners) fn();
}

/**
 * **Each drawing's own units** (spec.md §8.1), keyed by the drawing (fix/076,
 * 2026-10-20).
 *
 * ⛔⛔ **Units were APPLICATION state, and §8.1 said so and said when that would
 * stop being true:** *"equivalent while only one drawing is open at a time; it
 * becomes wrong the moment document tabs land, and moves onto the document
 * then."* Tabs landed and nothing moved. OPEN set the session's units to the
 * file's and nothing ever set them back, so after opening a millimetre drawing
 * beside an inch one, the inch tab read, saved, plotted and was PUBLISHED in
 * millimetres — an inch sheet came out 25.4 times too small (§13.1c's note).
 *
 * ⚠⚠ **The SESSION's units stay the ACTIVE drawing's**, which is what the forty
 * readers of `useSettingsStore.units` — the readout, the prompts, SAVE, PLOT —
 * already assume. What changes is that the assumption is now kept: a drawing
 * that loses the focus keeps what the session said of it, and the one that gains
 * it brings its own back. So OPEN, NEW, a template and UNITS, which all write the
 * session while their drawing is active, need no change to be recorded.
 *
 * ⚠ Here rather than in a module of its own because it must run on EVERY change
 * of the active document, before any listener sees it; a subscriber installed by
 * an import would be one missing import from silently not running.
 */
const ownUnits = new WeakMap<Drawing, UnitSettings>();
let unitsHolder: Drawing | null = null;

function followActiveUnits(): void {
  const now = activeDocument()?.drawing ?? null;
  if (now === unitsHolder) return;
  // ⚠ Read BEFORE anything is set: the session still holds the units of the
  // drawing that is losing the focus.
  if (unitsHolder) ownUnits.set(unitsHolder, { ...useSettingsStore.getState().units });
  unitsHolder = now;
  const own = now ? ownUnits.get(now) : undefined;
  // A drawing seen for the first time — NEW, or OPEN before it reads its file —
  // takes the session's as it always did, and whatever it sets next is its own.
  if (own) useSettingsStore.getState().setUnits(own);
}

/**
 * The units `drawing` is drawn in: the session's when it is the active drawing,
 * else what it held when it last lost the focus.
 *
 * ⚠ A drawing that was never a document — a test's bare `Drawing`, a headless
 * run — has no units of its own and gets the session's, which is what every
 * caller read before this existed.
 */
export function unitsOf(drawing: Drawing): UnitSettings {
  if (drawing === unitsHolder) return useSettingsStore.getState().units;
  return ownUnits.get(drawing) ?? useSettingsStore.getState().units;
}

/** Set the per-drawing units for `drawing` (and sync the store when `drawing` is active). */
export function setUnitsOf(drawing: Drawing, units: UnitSettings): void {
  ownUnits.set(drawing, { ...units });
  if (drawing === unitsHolder || (!unitsHolder && activeDocument()?.drawing === drawing)) {
    useSettingsStore.getState().setUnits({ ...units });
  }
}

/** Subscribe to the open set or the active document changing. */
export function subscribeDocuments(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Every open document, in the order their tabs appear. */
export function documents(): readonly DraftDocument[] {
  return open;
}

/** The document being drawn on, or null before the shell has made one. */
export function activeDocument(): DraftDocument | null {
  return open.find((d) => d.drawing.id === activeId) ?? null;
}

export function activeDocumentId(): string | null {
  return activeId;
}

/**
 * Add a document and make it active — what NEW and OPEN do.
 *
 * ⚠ **Newly opened wins the focus**, which is what every editor does and what a
 * drafter means by "open it": the alternative is a file that opens invisibly
 * behind the one they were on.
 */
export function addDocument(doc: DraftDocument): DraftDocument {
  if (pendingNewMode !== null) {
    const chosen = pendingNewMode;
    pendingNewMode = null;
    const def = findWorkspaceMode(chosen);
    if (def && def.available && isModeCompatible(chosen, documentKindOf(doc.drawing))) {
      ownMode.set(doc.drawing, chosen);
    }
  }
  open.push(doc);
  activeId = doc.drawing.id;
  notify();
  return doc;
}

/** Switch tabs. Unknown ids are ignored rather than clearing the active one. */
export function setActiveDocument(id: string): void {
  if (id === activeId || !open.some((d) => d.drawing.id === id)) return;
  activeId = id;
  notify();
}

/**
 * Close a document, returning whether it went.
 *
 * ⚠ **The caller decides about unsaved work**, not this module: a store that
 * refused on `modified` would put a policy question — and one that needs a
 * dialog — inside a list. What this guarantees is the bookkeeping: the undo
 * stack is released, and the active id lands somewhere real.
 *
 * ⚠ **The neighbour takes focus, not the first tab.** Closing the third of five
 * should leave a drafter looking at what was next to it; jumping to the start of
 * the strip loses their place in a way that reads as the app doing something
 * else entirely.
 */
/**
 * Asked before a document closes; false VETOES the close.
 *
 * ⚠⚠ **Installed by the shell, exactly as `factory` is, and for the same
 * reason** — the one caller today is `spec.md` §7.4a's block editor, which has
 * to write the definition back before its tab goes. Without a hook here `BCLOSE`
 * would save and the tab's ✕ would discard, which are the same gesture to a
 * drafter and opposite outcomes.
 *
 * ⚠ A store that imported the block-edit machinery would be the state layer
 * depending on the commands; this way the store only knows that something may
 * object.
 */
let beforeClose: ((id: string) => boolean) | null = null;

/**
 * Where a document goes BACK to when it closes — the document it was opened FROM.
 *
 * ⛔ **A block-edit tab closed by its ✕ landed on its NEIGHBOUR, not on the drawing
 * it edits** (DRIVE ND1). `BCLOSE` seemed to return to the host only because the
 * edit tab is appended last and the host was usually the tab before it — the same
 * neighbour rule, agreeing by luck. The rule the drafter meant is "back to where I
 * came from", and only the opener knows where that is, so it says so here
 * (`returnTo`) and every way of closing — the command, the ✕, a script — reads it.
 *
 * ⚠ Consulted only when the closing document is the ACTIVE one: closing a tab in
 * the background must not move the drafter off the one they are looking at.
 * ⚠ A home that has itself closed since is ignored, and the neighbour rule stands.
 */
const homes = new Map<string, string>();

/** Record that `id` was opened from `fromId`, so closing it returns there. */
export function returnTo(id: string, fromId: string): void {
  if (id !== fromId) homes.set(id, fromId);
}

export function serveBeforeClose(fn: (id: string) => boolean): () => void {
  beforeClose = fn;
  return () => {
    if (beforeClose === fn) beforeClose = null;
  };
}

export function closeDocument(id: string): boolean {
  const i = open.findIndex((d) => d.drawing.id === id);
  if (i < 0) return false;
  // ⚠ BEFORE the splice — the veto needs the document still open to read its
  // geometry, and a refused close must leave the shell exactly as it was.
  if (beforeClose && !beforeClose(id)) return false;
  const [gone] = open.splice(i, 1);
  gone!.session.dispose();
  forgetHistory(gone!.drawing);
  const homeId = homes.get(id);
  homes.delete(id);
  /**
   * ⚠⚠ **CLOSING THE LAST DRAWING NOW LEAVES THE WINDOW EMPTY** (requested
   * 2026-09-02: there should be a state with no drawing open; closing a drawing
   * used to open a new blank drawing automatically).
   *
   * This used to refill: `open.push(factory())` right here, before `notify`.
   * The comment that stood in its place said the store *"never publishes an
   * empty window"* and called it an invariant the shell is built on — and it
   * WAS, for a reason worth keeping written down. Closing the last tab took the
   * entire window down: `notify()` below re-renders every panel synchronously,
   * `useActiveDocument()` is non-null BY CONTRACT, and for that one render there
   * was nothing to be active. A blank tree, React unmounting on a throw. **Found
   * by driving; the store's own unit test passed, because a store with no React
   * attached cannot crash.**
   *
   * ⚠ **The refill was a fix for a SHELL problem, applied in the store**, which
   * is why removing it needed the shell fixed first. `App` now splits: the outer
   * half owns the document factory and the dialogs and survives an empty window,
   * and the inner `Workspace` — which is what holds every `useActiveDocument()`
   * — is not mounted at all when nothing is open. The contract still holds
   * everywhere it is relied on; there is simply nothing relying on it.
   */
  if (activeId === id) {
    // ⚠ HOME first (`returnTo`), then the neighbour.
    const home = homeId === undefined ? undefined : open.find((d) => d.drawing.id === homeId);
    const next = home ?? open[i] ?? open[i - 1] ?? null;
    activeId = next ? next.drawing.id : null;
  }
  notify();
  return true;
}

/**
 * How the shell builds a document, installed by it at startup.
 *
 * ⚠⚠ **A FACTORY rather than this module doing it**, because a session needs the
 * shell's callbacks — the prompt, the busy flag, the command log — and a store
 * that imported those would be the UI depending on itself. The same shape
 * `requestFilePath` and `requestNewFile` already use: the shell serves, the
 * command asks.
 *
 * ⚠ **Absent means headless.** A test or a script has no shell, and `NEW` then
 * says so rather than half-opening something nothing can draw.
 */
let factory: ((scaffolding?: boolean, name?: string) => DraftDocument) | null = null;

export function serveDocuments(build: (scaffolding?: boolean, name?: string) => DraftDocument): () => void {
  factory = build;
  return () => {
    if (factory === build) factory = null;
  };
}

/**
 * Open a fresh document, or null when there is no shell to build one.
 *
 * ⛔ **`named` for a document that will NOT be called `DrawingN`** (DRIVE 10-19):
 * an IMPORT or OPEN tab, named after its file, a block being edited, a system
 * definition. Without it the document takes the next untitled number whether or
 * not it ever shows it — and keeps it even when the tab is closed because the
 * file was refused — so NEW after Drawing1 and three IMPORTs opened `Drawing5`.
 * Only NEW and the template doors leave it out.
 */
export function newDocument(named?: string): DraftDocument | null {
  return factory ? addDocument(factory(false, named)) : null;
}

/**
 * A document for the SHELL to bind to when none is open (spec.md §11.9).
 *
 * Requested 2026-09-02: on start-up the whole UI should be visible, with simply
 * no drawing present. The ribbon, the panels, the command line and the
 * status bar all take a drawing and a session; rather than making every one of
 * them nullable — three hundred places, to describe one state — they bind to
 * this.
 *
 * ⚠⚠ **It is NOT in `open`, so it has no tab, is never saved, never listed and
 * never counted.** `documents()` is empty and says so, which is what the start
 * panel and §11.9's command gate both read. This is the shell's scaffolding, not
 * a drawing that is hiding.
 *
 * ⚠⚠ **Nothing may DRAW into it**, which is exactly what `runsWithoutADrawing`
 * enforces at `CommandSession.run`: without that gate, `LINE` at the start
 * screen would author entities into a drawing nobody can see or save. The two
 * are one feature and neither is safe alone.
 *
 * ⚠ Built ONCE and kept, rather than rebuilt each time the window empties. A
 * fresh one per empty would give the panels a new drawing to subscribe to on
 * every close, and the ones that hold a subscription would be watching a
 * drawing that had already been replaced.
 */
let shell: DraftDocument | null = null;

export function shellDocument(): DraftDocument | null {
  // ⚠ `true` — the shell must not take a NUMBER from the drawing sequence, or
  // the first drawing a drafter creates is `Drawing2`. See `createDrawing`.
  if (!shell && factory) shell = factory(true);
  return shell;
}

/**
 * Whose command line reads a message about a CLOSE: the document now on
 * screen, or — when the window has just been emptied — the start screen's.
 *
 * ⛔ **The message about closing the LAST drawing was never said** (found
 * 2026-10-20). `CLOSE` and `CLOSEALL` echoed to "whoever is left", reasoning
 * that closing the last tab refills the window — which stopped being true on
 * 2026-09-02, when an emptied window became the start screen (spec.md §11.9).
 * With nothing left there was nobody to say it to, and `close.echo.lastOne`
 * still claimed *"a new one is open"*. The start screen has a command line; it
 * is the SHELL's.
 */
export function closeMessageReader(): DraftDocument | null {
  return activeDocument() ?? documents()[0] ?? shellDocument();
}

/**
 * Is this the SHELL's scaffolding drawing rather than a document?
 *
 * ⚠⚠ **The condition §11.9's command gate asks, and it took a wrong answer to
 * find it.** The first version asked `documents().length === 0`, which is the
 * same question from the SHELL's side and a completely different one from a
 * command's: eight hundred tests build a session on a bare `Drawing` that was
 * never added to the store, and every one of them was refused. So would a macro,
 * a headless driver, and §12's plugin API.
 *
 * ⚠ Asking about the DRAWING is the precise statement of the hazard: what must
 * not happen is authoring geometry into something nobody can see or save, and
 * that is a property of the drawing in hand, not of how many tabs are open.
 */
export function isShellDrawing(drawing: unknown): boolean {
  return shell !== null && shell.drawing === drawing;
}

/**
 * Step to the next document — Ctrl+Tab, and Ctrl+Shift+Tab backwards.
 *
 * ⚠ **Wraps**, because a cycle that stopped at the last tab would leave the
 * keystroke doing nothing exactly when a drafter presses it hardest.
 *
 * ⚠ **In tab ORDER, not most-recently-used.** MRU is what a window switcher
 * does and it is genuinely better for two documents; it is also invisible, and
 * a drafter looking at a strip of five tabs can predict "next" only if next
 * means the one to the right.
 */
export function cycleDocument(step: 1 | -1): void {
  if (open.length < 2) return;
  const i = open.findIndex((d) => d.drawing.id === activeId);
  if (i < 0) return;
  const next = (i + step + open.length) % open.length;
  setActiveDocument(open[next]!.drawing.id);
}

/**
 * ⚠ **TEST ONLY** — empty the shell between cases. Production reaches an empty
 * window by closing the last drawing, which is a state the shell renders as a
 * start screen; this is the same end state reached without a shell at all.
 */
export function resetDocuments(): void {
  // ⚠ The factory still goes first, though `closeDocument` no longer refills:
  // a test that left it served would have the shell's builder reachable from
  // the next case, and the point of a reset is that nothing survives it.
  factory = null;
  for (const d of [...open]) closeDocument(d.drawing.id);
  open.length = 0;
  activeId = null;
  homes.clear();
  unitsHolder = null;
  pendingNewMode = null;
  lastNotifiedModeKey = "";
  // ⚠ The shell document too, or a case that served a factory would leave the
  // next one binding to a drawing built by a shell that no longer exists.
  shell = null;
  notify();
}

/**
 * Sync the active unit settings to match the configured language & unit-system
 * preference (`en-US` → Architectural inches, any other language → Metric
 * Decimal millimeters when `defaultUnitSystem === "auto"`). Skips when an open
 * user drawing already contains geometry unless `force` is true.
 */
export function syncDefaultDrawingUnits(force = false): boolean {
  const active = activeDocument();
  if (!force && active && !isShellDrawing(active.drawing) && !active.drawing.all().next().done) {
    return false;
  }
  const st = useSettingsStore.getState();
  const precision = {
    millimeters: st.drafting.precisionMillimeters,
    centimeters: st.drafting.precisionCentimeters,
    meters: st.drafting.precisionMeters,
    inchFraction: st.drafting.precisionInchFraction,
    inchDecimals: st.drafting.precisionInchDecimals,
  };
  st.setUnits(unitSettingsForLanguage(st.units, st.drafting.language, st.drafting.defaultUnitSystem, precision));
  return true;
}
