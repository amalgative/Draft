import { t } from "../i18n/t";

/**
 * Workspaces — a saved arrangement of the application (spec.md §11.4, §11.7).
 *
 * **A workspace is the CHROME plus the LAYOUT, and never the drawing.** Which
 * panels are open and where, and which of §11's surfaces are showing. Nothing
 * here describes geometry, and nothing here is undoable — it is the same kind of
 * thing as the current layer's *position on screen* rather than the current
 * layer itself.
 *
 * **Two mechanisms, deliberately separate**, because a drafter means two
 * different things by "remember my layout":
 *
 * - **`lastLayout` is automatic.** Rearrange anything and it is restored next
 *   launch. This is what makes the panels STABLE, which they were not: every
 *   reload rebuilt the default and threw away any arranging.
 * - **NAMED workspaces are explicit.** Saved on request, switched by command.
 *
 * Conflating them is the trap: auto-saving over a named workspace means a
 * drafter who drags one panel has silently redefined "Drafting", and asking
 * before every automatic save means a dialog on every window resize.
 */

/** Which of §11's surfaces are showing. */
export interface ChromeState {
  menuBar: boolean;
  ribbon: boolean;
  toolbars: boolean;
  propertiesBar: boolean;
  activityBar: boolean;
}

export interface Workspace {
  readonly name: string;
  /** Dockview's own layout JSON. Opaque here on purpose — see below. */
  readonly layout: unknown;
  readonly chrome: ChromeState;
}

/**
 * The layout is stored OPAQUE, and that is a decision rather than laziness.
 *
 * It is dockview's serialized grid, and this module cannot validate it without
 * vendoring dockview's schema — which is exactly the cross-language coupling
 * `plan.md` A9 avoided between the editor and the servers. What it does instead
 * is treat an unusable layout as ABSENT (below), so a layout written by a
 * different dockview version costs a drafter their arrangement and never their
 * session.
 */
export function isUsableLayout(layout: unknown): boolean {
  if (typeof layout !== "object" || layout === null || Array.isArray(layout)) return false;
  /**
   * ⚠⚠ **A layout with NO PANELS is not a layout, and one was being saved.**
   * Found by driving: `3D` refused with `dockview: referencePanel 'd1' does not
   * exist`, and the persisted `lastLayout` held `panels: {}`. Closing panels
   * until none are left writes that, the next launch restores it, and every
   * command that docks relative to the drawing then fails — **with no way to
   * recover from inside the app**, because there is no `WSRESET` yet. A drafter
   * meets it as "the 3D pane stopped working, permanently".
   *
   * ⚠ **This is not vendoring dockview's schema**, which the note above rightly
   * refuses. `panels` being a non-empty record is the minimum for the word
   * "usable" to mean anything — a check on the ONE property the failure is
   * about, not on the shape of the grid.
   */
  const panels = (layout as { panels?: unknown }).panels;
  if (panels === undefined) return true;
  if (typeof panels !== "object" || panels === null) return false;
  return Object.keys(panels as Record<string, unknown>).length > 0;
}

/**
 * What a workspace with no opinion resolves to.
 *
 * ⚠ **This is a SECOND COPY of the shipped chrome defaults** — `settingsStore`'s
 * `showMenuBar`/`showRibbon`/… are the first — and it cannot import them:
 * `engine/` does not depend on `state/` anywhere, and this module is the reason
 * a workspace can be reasoned about headlessly. So the copy stays and a TEST
 * holds the two together (`workspace.test.ts`), because the failure otherwise is
 * silent and asymmetric: a fresh launch would show the ribbon and restoring a
 * workspace saved before the ribbon existed would hide it, which reads as
 * "loading my workspace turns the ribbon off" and is a defect in neither file.
 */
export const DEFAULT_CHROME: ChromeState = {
  menuBar: true,
  ribbon: true,
  toolbars: false,
  propertiesBar: true,
  activityBar: true,
};

/**
 * Which layout wins when a drawing carries one and the app has a default.
 *
 * **The DRAWING wins**, which is the answer that makes a per-drawing layout
 * worth having at all: a drafter who arranged a four-up for a site model and
 * saved it expects it back when they reopen that model, not the flat-plan
 * arrangement they last used somewhere else.
 *
 * **An unusable layout falls through rather than failing.** A drawing written by
 * a newer build, or one whose layout was hand-edited, resolves to the app
 * default and then to the built-in — §13.1's forward-compatibility rule applied
 * to something that is not geometry, and the reason `isUsableLayout` exists.
 */
export function resolveLayout(
  fromDrawing: unknown,
  appDefault: unknown,
): unknown | null {
  if (isUsableLayout(fromDrawing)) return fromDrawing;
  if (isUsableLayout(appDefault)) return appDefault;
  return null;
}

/**
 * Chrome, resolved the same way — but MERGED rather than replaced.
 *
 * A workspace saved before `ribbon` existed has no opinion about it, and taking
 * its silence as "off" would mean every older workspace quietly turned off each
 * surface added after it. Merging over the defaults is what lets §11 grow.
 */
export function resolveChrome(saved: Partial<ChromeState> | undefined): ChromeState {
  return { ...DEFAULT_CHROME, ...(saved ?? {}) };
}

/** Refuse a workspace name that cannot be used, or null when it can. */
export function workspaceRefusal(name: string, existing: readonly string[]): string | null {
  const n = name.trim();
  if (!n) return t("workspace.refuse.needsName");
  // ⚠ Shared with `paletteNameRefusal` — see the note there.
  if (n.length > 40) return t("name.refuse.tooLong");
  // Case-insensitively, because every other name lookup in the app is (§14's
  // RENAME settled that for layers and styles) and "Drafting" beside "drafting"
  // is two workspaces a drafter cannot tell apart in a list.
  if (existing.some((e) => e.toLowerCase() === n.toLowerCase())) {
    return t("workspace.refuse.exists", { name: n });
  }
  return null;
}
