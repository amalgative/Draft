import type { AskAttachment, ProviderId } from "../assistant/providers";
import type { Proposal } from "../assistant/proposal";
import type { AskResult } from "../assistant/askRefusal";
import type { VportArrangement } from "../engine/render3d/viewports";
import type { ChromeState } from "../engine/workspace";
import type { PresetView } from "../engine/render3d/views";
import type { VisualStyle } from "../engine/render3d/visualStyle";
import type { LightingRigState } from "../engine/render3d/lightingRig";
import type { NamedView } from "../engine/scene/namedView";
import type { PaperRect } from "../engine/export/plotSheet";
import type { PlotInk } from "../ui/common/plotDialogModel";
import type { Bounds, CenterMagnification, Point } from "../engine/viewport/camera";

/**
 * Minimal typed pub/sub. Decouples subsystems (engine, panels, the Rust event
 * bridge) without direct imports.
 *
 * NOTE this is NOT the command bus. Commands go through the registry + command
 * stack (plan.md §4); this carries incidental notifications between chrome and
 * engine that are not undoable user actions.
 */
type Handler<T> = (payload: T) => void;

export class EventBus<Events extends Record<string, unknown>> {
  private readonly map = new Map<keyof Events, Set<Handler<unknown>>>();

  on<K extends keyof Events>(type: K, handler: Handler<Events[K]>): () => void {
    let set = this.map.get(type);
    if (!set) {
      set = new Set();
      this.map.set(type, set);
    }
    set.add(handler as Handler<unknown>);
    return () => {
      this.map.get(type)?.delete(handler as Handler<unknown>);
    };
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    this.map.get(type)?.forEach((h) => (h as Handler<Events[K]>)(payload));
  }

  /**
   * Whether anything is listening — for a command that must DEGRADE when the
   * shell is absent rather than emit into nothing.
   *
   * ⚠ **Only for that.** A command branching on this to decide WHAT it does,
   * rather than merely whether a surface can be shown, would make its behaviour
   * depend on which panels happen to be mounted — untestable and different in
   * every window. `PLOT` uses it to choose between opening its dialog and
   * asking the same questions at the prompt, which are two routes to one
   * result; that is the whole of its licence.
   */
  hasListeners<K extends keyof Events>(type: K): boolean {
    return (this.map.get(type)?.size ?? 0) > 0;
  }
}

/**
 * Chrome-driven view commands (the viewport owns the camera math).
 *
 * ⚠ `"previous"` was a member from the Phase 0 skeleton with no emitter and no
 * listener — the pane ignored it. Removed 2026-10-03 when ZOOM Previous was
 * built by another route (`view:showView` and `engine/viewport/viewHistory.ts`),
 * so that a menu item emitting it cannot compile and silently do nothing.
 */
export type ViewCommand = "extents" | "zoomIn" | "zoomOut";

/** App-wide event map. Extend as subsystems land. */
/**
 * **Two events were removed in an audit**, and both are worth naming so they are
 * not re-added by reflex. `camera:changed` had no emitter AND no listener —
 * entirely dead. `cursor:moved` was emitted on EVERY pointer move and listened to
 * by nobody: the status bar reads the cursor from the app store, so the event was
 * pure work on the hottest path in the application.
 */
export type AppEvents = {
  "drawing:opened": { path: string; name: string };
  /**
   * The recent-file list changed.
   *
   * ⚠ **Its own event because SAVING is not OPENING.** The shell refreshed the
   * list on `drawing:opened`, so a drawing that was saved never appeared until
   * something else happened to open one — the writer was correct and the reader
   * simply never asked again.
   */
  "recent:changed": void;
  /** PUBLISH's window — `publishCommand.ts`. Its listener IS the window route. */
  "publish:open": void;
  "view:command": ViewCommand;
  /** PAN by a world displacement (spec.md §2.1) — what the PAN command emits. */
  "view:panBy": { dx: number; dy: number };
  /** Set an absolute zoom level on the active view (anchored at centre). */
  "view:setZoom": number;
  /**
   * ZOOM Window (spec.md §2.2): fit this rectangle to the active view, whole and
   * centred. In the coordinates the corners were PICKED in — model, or paper on
   * a sheet, or model through an activated viewport — which the pane knows and
   * the command does not. Always has area: the command refuses one that does not.
   */
  "view:zoomWindow": Bounds;
  /**
   * ZOOM `nX` (spec.md §2.2): multiply the active view's CURRENT magnification
   * by this factor, about the pane's centre. Always positive and finite: the
   * command refuses any other.
   */
  "view:zoomBy": number;
  /**
   * ZOOM All and ZOOM Object (spec.md §2.2): frame this box exactly as ZOOM
   * EXTENTS frames the drawing's — the same margin, the same camera — so the
   * three options differ only in WHICH box. In the EDIT space's coordinates, as
   * `drawing.extents()` is.
   */
  "view:fitBounds": Bounds;
  /**
   * ZOOM Center (spec.md §2.2): put this point in the middle of the active
   * view, at a height of world or a factor on the current magnification. The
   * point is in the space it was PICKED in, as `view:zoomWindow`'s corners are.
   */
  "view:zoomCenter": { centre: Point; mag: CenterMagnification };
  /**
   * ZOOM Previous (spec.md §2.2): show this window — a centre and a half-height
   * in the CURRENT space's own coordinates — over the whole pane, and record
   * NOTHING. The one `view:*` event that skips the view history, because it is
   * the history being walked back (`engine/viewport/viewHistory.ts`).
   */
  "view:showView": { centre: Point; halfHeight: number };
  /**
   * ZOOM's REAL-TIME mode (spec.md §2.2): `start` it — a left-drag in the 2D
   * pane then zooms about the pane's centre — and end it, keeping the view
   * (Enter) or going back to where it began (`cancel`, Esc). The pane applies
   * `engine/viewport/realtimeZoom.ts`.
   */
  "view:realtime": "start" | "keep" | "cancel";
  /** Cursor position in world space, or null when outside the drawing area. */
  /** Theme changed — viewports repaint (grid, crosshair, snap marker colours). */
  "theme:changed": void;
  /** Open the Sun, Moon & Visual Settings dialog. */
  "dialog:sunVisual": void;
  /** Open the Dimension Styles dialog. */
  "dialog:dimStyle": void;
  /** Open the Text Styles dialog. */
  "dialog:textStyle": void;
  /** Open the Hatch dialog. */
  "dialog:hatch": void;
  /** Open the Array dialog. */
  "dialog:array": void;
  /** Open the BIM Type & Composite Assembly Manager modal. */
  "dialog:bimAssembly": { category?: string; typeId?: string } | undefined;
  /** Open the BIM Visual Custom Family (.amfam) Editor modal. */
  "dialog:bimFamilyEditor": { familyId?: string } | undefined;
  /** Open the New BIM Project Setup Wizard modal. */
  "dialog:bimProjectSetup": void;
  /** Open the BIM Copy Elements to Levels dialog. */
  "dialog:bimCopyLevels": { elementIds?: string[] } | undefined;
  /** Open the Visual BIM Sheet Composer modal. */
  "dialog:bimSheetComposer": { sheetId?: string } | undefined;
  /** Open the BIM Levels & Datums Manager modal. */
  "dialog:bimLevels": void;
  /** Open the BIM Create View modal. */
  "dialog:bimCreateView":
    | { kind?: "plan" | "rcp" | "framing" | "threeD" | "section" | "elevation" | "callout" | "legend" }
    | undefined;
  /** Open the BIM Phasing & Design Options modal. */
  "dialog:bimPhasing": void;
  /** Open the BIM Publish / IFC Export modal. */
  "dialog:bimExport": { tab?: "publish" | "ifc" } | undefined;
  /** Open the BIM Tag All Categories modal. */
  "dialog:bimTagAll": void;
  /** Open the BIM Quick Spec / Keynote Assign modal. */
  "dialog:bimSpecAssign": void;
  /** Open the BIM New Sheet / Place View modal. */
  "dialog:bimSheetCreate": { mode?: "new" | "place" } | undefined;
  /** Dock layout changed (panel added/removed/moved). */
  "layout:changed": void;
  /** A line for the command line's execution log (spec.md §10.4). */
  "cli:output": { text: string; kind: "prompt" | "input" | "info" | "error" };
  /** The command session changed its preview — repaint the interaction layer. */
  "session:repaint": void;
  /**
   * The session's prompt or busy state changed — a command started, stepped or
   * ended. For chrome that depends on whether a command is RUNNING rather than
   * on what it previews: the 3D gizmo, which §6.11 shows only when none is.
   */
  "session:state": { busy: boolean };
  /**
   * ⛔ `settings.json` could not be parsed, so Draft is on defaults and will not
   * write over it.
   *
   * ⚠⚠ **Through the bus because persistence has no session.** The refusal
   * protects the file and creates a second confusion — the drafter changes a
   * setting, it does not stick, and nothing says why — so the sentence is what
   * makes it legible. **It has to reach somebody who has not opened Settings:
   * the reset is visible everywhere and the reason is visible nowhere.**
   */
  "settings:notSaving": void;
  /**
   * ✅ `settings.json` would not parse, so the last-known-good copy was put back
   * and the unreadable file was moved aside — to `corrupt`.
   *
   * ⚠ The path travels in the PAYLOAD here, unlike `settings:notSaving`, and the
   * difference is which side knows it: quarantine CHOOSES the name (it takes the
   * next free one), so only persistence can say where the file actually went.
   */
  "settings:restored": { corrupt: string };
  /**
   * ⛔ The backup copy could not be written. The settings themselves are fine.
   *
   * ⚠ Said when it happens rather than when it is missed: a drafter told there
   * is no backup at the moment they need one cannot act on it.
   */
  "settings:backupFailed": void;
  /**
   * ⚠ One or more values in `settings.json` had the wrong shape and were
   * ignored. The rest of the file was applied.
   *
   * ⚠⚠ The KEYS travel in the payload because only the merge knows which ones
   * failed — it collects them as it walks. The path does not: the listener
   * resolves that, for the reason `settings:notSaving` gives.
   */
  "settings:ignoredValues": { keys: readonly string[] };
  /**
   * §10.4: play a saved macro's lines into the session.
   *
   * ⚠ **Through the BUS because a command has no session.** `CommandContext` is
   * deliberately the command's narrow interface — drawing, prompts, echo — and
   * widening it so `MACRO` could reach the session would widen it for all 200
   * commands to serve one. This is the same door `cli:output` uses for the same
   * reason: the shell owns the session, and an event is how something without
   * one asks it for something.
   */
  "macro:run": { name: string; lines: readonly string[] };
  /**
   * §7.3: a model has proposed something and it is ready to run.
   *
   * ⚠⚠ **Through the bus for `macro:run`'s reason** — the `ASSISTANT` command is
   * itself a running command, so running the proposal from inside it would
   * answer its own prompt with the first step. This lands on an IDLE session.
   */
  "assistant:propose": {
    provider: ProviderId;
    proposal: Proposal;
    followUp?: (observation: string, attachments?: readonly AskAttachment[]) => Promise<AskResult>;
    captureViewport?: () => AskAttachment | null;
  };
  /** Open the 3D pane (spec.md §16.5, plan.md Phase 4.1). */
  "pane:open3d": void;
  /**
   * Snap a 3D pane to a preset view (spec.md §16.4).
   *
   * The PANE ID is carried because §16.18's four-up made the old bare event
   * wrong: with three panes listening, clicking Front turned all of them. Absent
   * means every pane OF THE ACTIVE DRAWING, which is what a command like PLAN
   * means — other open drawings' panes are turned away by `activeDocumentOnly`
   * (`paneViewGate.ts`; before 2026-10-03 they turned too).
   */
  "view3d:preset": { view: PresetView; paneId?: string };
  /**
   * A document pane swaps between the 2D canvas and a 3D view (&sect;16.5).
   *
   * ⚠ Carried on the bus rather than held in the pane, because the MODE has to
   * outlive the pane: only the shell can see dockview, and a panel's params are
   * what `lastLayout` serialises. The pane asks; `App` writes it where it will
   * be found again.
   *
   * ⚠ `documentId` rather than a pane id, because this is the DOCUMENT's own
   * pane and its panel id IS the document's id. Naming it for the document says
   * which of several open drawings is being switched.
   */
  /**
   * ⚠ `"toggle"` is resolved by `App`, not by the caller, and deliberately: the
   * current mode lives in the panel's dockview params, which only the shell can
   * read. A command that had to know the mode before asking to flip it would
   * need the shell's state in the command layer — so it asks for the FLIP and
   * the shell decides what that means.
   */
  "pane:mode": {
    documentId: string;
    mode:
      | "2d"
      | "3d"
      | "graph"
      | "sheets"
      | "specs"
      | "schedules"
      | "cam"
      | "render"
      | "coordination"
      | "site"
      | "millwork"
      | "mep"
      | "toggle";
  };
  "pane:split3d": { documentId: string; action: "toggle" | "open" | "close" };
  /**
   * §17.7's node graph WINDOW — show it, hide it, or flip it.
   *
   * ⚠ Through the bus for the reason `pane:mode` gives one line up: whether the
   * window is open is SHELL state, and a command must not need to read it. The
   * command asks for the flip and the shell decides what that means.
   *
   * ⚠ `documentId` because the window belongs to a drawing, not to the
   * application: two documents open side by side each have their own.
   */
  "graph:window": { documentId: string; open: boolean | "toggle" };
  /**
   * Open a definition for editing (§7.4a), by NAME.
   *
   * ⚠⚠ Through the bus for the reason the two events above give, and for one
   * more that was learned the hard way: `CommandContext` withholds the session,
   * so `COMPNEW` cannot open its own tab. Putting the chain in the RAIL instead
   * made the button work and left the typed command creating a component and
   * going nowhere — while its echo said "is open". One rule at the point the
   * request arrives, so every door behaves alike.
   */
  "block:edit": { documentId: string; name: string };
  /**
   * Save the current arrangement under a name (spec.md §11.7).
   *
   * The command supplies the NAME and the chrome; only the shell can see
   * dockview's grid, so it fills in the layout — the same split §16.4's named
   * views use, and for the same reason.
   */
  "workspace:save": { name: string; chrome: ChromeState };
  /** Restore a saved workspace by name (spec.md §11.7). */
  "workspace:restore": string;
  /**
   * Put the panels back to the shipped arrangement — WSRESET (spec.md §11.7).
   *
   * ⚠ **The one layout event that carries NO layout.** Every other one hands
   * the shell an arrangement to apply; this one asks it to build the default,
   * because the situation it exists for is a stored layout that cannot be
   * applied at all. A reset that passed a layout in would have to have got one
   * from somewhere, and the somewhere is what is broken.
   */
  "workspace:reset": undefined;
  /**
   * Open a panel, bring it forward, or close it (spec.md §11.4).
   *
   * The shell owns dockview, so the COMMAND asks and the shell does — which is
   * what makes opening a panel an action with an id rather than a click that
   * reaches into the grid.
   */
  "panel:toggle": string;
  /**
   * Open a panel or bring it forward — and NEVER close it.
   *
   * ⚠ Its own event because `panel:toggle` closes a panel that is already in
   * front, which is right for a rail click and wrong for anything that is not a
   * click on that panel's door: a backtick line asking the Assistant
   * (`commands/askPrefix.ts`) must not be the way its panel disappears.
   */
  "panel:show": string;
  /**
   * Close a panel if it is open — and NEVER open it (fix/116: the rail's
   * right-click menu, whose Closed choice must not bring a panel that is open
   * BEHIND forward, which is what `panel:toggle` does with it).
   */
  "panel:close": string;
  /**
   * Open §7.5a's panel for ONE block library, by its id.
   *
   * ⚠ Its own event rather than `panel:toggle` with a composite id: a library
   * panel is created on demand and carries a PARAM, where every `panel:toggle`
   * id names a component the shell already knows. Overloading the string would
   * make the shell parse it to find out which kind it had.
   */
  "panel:library": string;
  /**
   * Open §11.1's Settings modal.
   *
   * Its own event rather than a `panel:toggle` value, because Settings is NOT in
   * §11.4's inventory and must not be: that table is read by the activity rail
   * and the Window menu, and both are about panels over the DRAWING. Settings is
   * about the application — the same line `categories.ts` draws when it puts the
   * `settings` namespace in `APP_NAMESPACES`.
   */
  /**
   * Open §11.1's settings surface, optionally on a named GROUP.
   *
   * The group is what makes `DS` possible (spec.md §15): it promises "Drafting
   * settings", which is one group of the four rather than the whole modal.
   * Absent means "wherever it was", which is what SETTINGS and the status bar's
   * gear both want.
   */
  "settings:open": { group?: string };
  /** Help ▸ EULA / About / Acknowledgements — the shell owns the dialog. */
  "help:open": { kind: "eula" | "about" | "acknowledgements" };
  /** Open or toggle the interactive keyboard & trackpad shortcuts cheat-sheet overlay (`?`). */
  "ui:shortcuts": { open?: boolean } | undefined;
  /**
   * Open `updates.md` §5's update panel — version, notes, Install and restart.
   *
   * ⚠ **Only ever emitted from something the drafter did**: the status-bar
   * indicator, or Help ▸ Check for Updates… finding an offer. §5's rule is
   * "notify; the user picks the moment" and it forbids the modal — so nothing on
   * the CHECK path may emit this. The four-hourly timer sets store state and
   * touches the status bar; that is the whole of what a silent check is allowed
   * to do to the screen.
   *
   * Its own event rather than a `help:open` kind, because those three are
   * documents that the licensing module owns and renders. This is the updater's
   * own surface and it has controls that act.
   */
  "updater:open": Record<string, never>;
  /**
   * Open §14 gap 4's VISUAL plot preview on a layout (spec.md §13.1a).
   *
   * Its own event rather than a `panel:toggle` value, for the reason
   * `settings:open` is one: §11.4's inventory is read by the activity rail and
   * the Window menu, and both are about panels kept open over the drawing. A
   * preview is a look at a sheet at the moment of issue, and a rail button for
   * it would offer to open a thing with nothing in it.
   *
   * The LAYOUT is carried because `PLOT` has already asked which sheet by the
   * time it offers a preview, and asking again in the modal would be a second
   * answer to a question the drafter has given.
   */
  /**
   * ⚠ `outPath` is EXPORT's: the drafter picked a filename in its dropdown, so
   * the plot dialog asks for paper and scale and writes to the name they gave
   * rather than raising a second save dialog. PLOT itself omits it.
   */
  "plot:preview": {
    layoutId?: string;
    ink?: PlotInk;
    window?: PaperRect;
    outPath?: string;
  };
  /**
   * Open the plot dialog's MODEL-SPACE surface (decided 2026-10-06: different
   * surfaces in model space and in paper space). Its own event rather
   * than a flag on `plot:preview`, because everything that event carries — a
   * sheet, a window ON the sheet — means nothing here. `outPath` is EXPORT's,
   * as above.
   */
  "plot:model": { outPath?: string; ink?: PlotInk };
  /**
   * The model surface's "Pick window" came back: the dialog hides while `PLOT`
   * takes two corners, and this says whether it kept a window
   * (`Drawing.lastPlotWindow`) or the pick was cancelled.
   */
  "plot:modelWindow": { picked: boolean };
  /**
   * Apply an arrangement the shell did not save (spec.md §11.7) — today, the one
   * a `.amdr` carries.
   *
   * Separate from `workspace:restore` because that one takes a NAME and looks it
   * up in the settings store, and a drawing's workspace has no name and is not
   * in the store. Same application path once it arrives.
   */
  "workspace:apply": { layout: unknown; chrome?: Partial<ChromeState> };
  /**
   * §16.5's ViewCube: snap this pane to a direction, eased.
   *
   * ANGLES rather than a preset name, because sixteen of the cube's twenty-six
   * regions are not §16.4 presets and naming them would put sixteen entries in
   * that table no drafter would ever type.
   */
  "view3d:glide": {
    azimuth: number;
    elevation: number;
    roll?: number;
    halfHeight?: number;
    target?: { x: number; y: number; z: number };
    paneId?: string;
  };
  /** Orbit this pane by a delta — the ViewCube's drag. */
  "view3d:orbit": { dAzimuth: number; dElevation: number; paneId?: string };
  /** Which pane just became active (spec.md §16.18) — the others drop their border. */
  "vports:active": string;
  /**
   * A pane's VISUAL STYLE changed (spec.md §16.7, §16.18).
   *
   * Carries the pane it applies to, like every other per-pane event here: `VS`
   * sets the ACTIVE pane's style, and a four-up whose other three panes redrew
   * with it would be the singleton this event exists to end.
   */
  "view3d:style": { paneId: string; style: VisualStyle };
  /** Global 3D PBR lighting / sun / shadow rig changed. */
  "view3d:lighting": LightingRigState;
  /** Toggle or configure interactive first-person walkthrough mode (WASD + Gamepad) in a 3D pane. */
  "view3d:walkthrough": { paneId?: string; active?: boolean; mode?: "walk" | "fly" };
  /** Apply a viewport configuration (spec.md §16.18). */
  "vports:apply": { count: 1 | 4; arrangement: VportArrangement; onlyIfOpen: boolean };
  /**
   * Restore a named view (spec.md §16.4).
   *
   * Both panes listen: the 2D one applies the window and ignores the direction,
   * because it is a fixed top view (§3.1); the 3D one applies all of it, eased.
   * ⚠ Only the ACTIVE drawing's panes — a named view belongs to one drawing
   * (`paneViewGate.ts`; both kinds of pane go through its rule).
   */
  "view:restore": NamedView;
  /** Open the DesignCenter modal dialog to import content from another drawing. */
  "designcenter:open": { targetDrawingId: string };
  /** Move the 3D viewport camera to an explicit eye/target viewpoint (e.g., BCF 3.0 topic focus). */
  "view3d:focusCamera": {
    eye: { x: number; y: number; z: number };
    target: { x: number; y: number; z: number };
    fov?: number;
  };
  /** Route an inbound `amalgative://open` / `amalgative-draft://open` deep link inside the app shell. */
  "deeplink:open": {
    kind: "planroom" | "huddle" | "draft_space" | "sequence_room";
    id: string;
    code?: string;
    label?: string;
    serverUrl?: string;
  };
};

export const bus = new EventBus<AppEvents>();
