/**
 * Preset views (spec.md §16.4).
 *
 * Always available and needing no saving: the six orthographic views and the
 * four isometrics are what a drafter actually uses, and free orbit is for
 * inspection.
 *
 * ⚠⚠ ~~Saving NAMED views — camera, projection, visual style, UCS — is the rest
 * of §16.4 and is not built yet.~~ **STALE, struck 2026-08-14.**
 * `engine/scene/namedView.ts` stores exactly those: the camera in WORLD
 * quantities, `visualStyle`, the `ucs` BY VALUE, and the space — and its own
 * header says it closes §14 gap 3, *the last of them*. `viewPreset.ts` writes
 * them through `drawing.views.save(view)`, and `layoutCommands.ts` assigns one
 * to a viewport.
 * ⚠ **This file is the PRESETS**, which is why it never learned the other half
 * had arrived: nothing here imports `namedView.ts`, so no compiler could say.
 *
 * Pure spherical angles, no three.js: which direction a named view looks from
 * is a question with an answer, and it should be checkable without a renderer.
 */

import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

const DEG = Math.PI / 180;

/**
 * True isometric elevation, atan(1/√2) ≈ 35.264°.
 *
 * Not 30°. At 35.264° the three world axes project to exactly 120° apart and
 * equal lengths, which is what makes an isometric view measurable with an
 * isometric scale — the property the projection exists for.
 */
export const ISO_ELEVATION = Math.atan(1 / Math.SQRT2);

export type PresetView =
  | "top"
  | "bottom"
  | "front"
  | "back"
  | "left"
  | "right"
  | "sw"
  | "se"
  | "ne"
  | "nw";

export interface ViewAngles {
  /** Camera bearing about world +Z, radians. */
  azimuth: number;
  /** Camera angle above the XY plane, radians. */
  elevation: number;
  /**
   * Rotation about the VIEW axis, radians (spec.md §16.5's free orbit).
   *
   * **Optional, and absent means zero** — world +Z up, which is what constrained
   * orbit guarantees and what every view saved before this field existed meant.
   * Making it optional rather than defaulting it in the type is the same rule
   * §16.1's entity normal follows: absent must mean "the ordinary case", or
   * every existing drawing changes the day a field arrives.
   *
   * Present and non-zero, the camera is ROLLED and world +Z is no longer up.
   * §16.5 makes that available and not the default, because a model that ends up
   * subtly rolled is how a drafter gets lost.
   */
  roll?: number;
}

/**
 * Straight down, exactly.
 *
 * This table says what each view IS, and a top view looks along the axis. The
 * camera cannot sit exactly there — at ±90° the view direction is parallel to
 * world up and its roll is undefined — but that is the CAMERA's problem and the
 * camera already solves it, clamping a hair off the pole when it places itself.
 *
 * Keeping the fudge here as well cost more than it looked: FLATSHOT (§16.14)
 * projects along these directions, and a plan taken 0.1° off vertical draws
 * every pair of edges that should coincide as two lines a hundredth of a unit
 * apart. A projection is measured, not looked at.
 */
const POLE = 90 * DEG;

/**
 * Where each preset looks FROM.
 *
 * Azimuth is the compass bearing of the CAMERA, not of the view direction — a
 * front view looks north, so the camera sits to the south at −90°. Getting that
 * backwards mirrors every view and is invisible on a symmetric test model,
 * which is why the tests use an asymmetric one.
 */
export const PRESET_VIEWS: Record<PresetView, ViewAngles> = {
  // Azimuth −90° so world +Y (north) projects to up-on-screen, matching the 2D
  // pane — a top view that disagreed with the drawing would be unusable.
  top: { azimuth: -90 * DEG, elevation: POLE },
  bottom: { azimuth: -90 * DEG, elevation: -POLE },
  front: { azimuth: -90 * DEG, elevation: 0 },
  back: { azimuth: 90 * DEG, elevation: 0 },
  left: { azimuth: 180 * DEG, elevation: 0 },
  right: { azimuth: 0, elevation: 0 },
  sw: { azimuth: -135 * DEG, elevation: ISO_ELEVATION },
  se: { azimuth: -45 * DEG, elevation: ISO_ELEVATION },
  ne: { azimuth: 45 * DEG, elevation: ISO_ELEVATION },
  nw: { azimuth: 135 * DEG, elevation: ISO_ELEVATION },
};

/** The default 3D view, matching the conventional one: south-west isometric. */
export const DEFAULT_VIEW: PresetView = "sw";

/**
 * The CANONICAL preset names — identity, not display.
 *
 * ⚠⚠ **`parsePresetView` resolves typed input through this table**, so these
 * strings are part of what a drafter may TYPE. They stay in the canonical
 * language in every locale, for the same reason command keywords do: a French
 * drafter typing `SW Isometric` must still reach `sw`, and translating this
 * table would have moved the parser under them.
 *
 * ⚠ **For anything a drafter READS, call `presetLabel()` instead.** This table
 * used to serve both roles and seven display sites read it directly — the
 * `toLowerCase()` bridge between display and identity, in the engine.
 */
export const PRESET_LABELS: Record<PresetView, string> = {
  top: "Top",
  bottom: "Bottom",
  front: "Front",
  back: "Back",
  left: "Left",
  right: "Right",
  sw: "SW Isometric",
  se: "SE Isometric",
  ne: "NE Isometric",
  nw: "NW Isometric",
};

/**
 * What a drafter READS for a preset view, in the active language.
 *
 * ⚠ Separate from `PRESET_LABELS` on purpose — see the note there. A caller
 * that wants to compare or parse wants the canonical table; a caller that wants
 * to show something wants this.
 */
export function presetLabel(v: PresetView): string {
  return t(`view.preset.${v}` as StringKey);
}

/** Resolve a typed name to a preset, case-insensitively. Null if unknown. */
export function parsePresetView(input: string): PresetView | null {
  const q = input.trim().toLowerCase();
  if (!q) return null;
  // `q in PRESET_VIEWS` would answer true for "constructor" and "toString",
  // returning a Function where a PresetView is expected. Own keys only.
  if (Object.prototype.hasOwnProperty.call(PRESET_VIEWS, q)) return q as PresetView;
  // Also accept the full label, so "sw isometric" works as well as "sw".
  const byLabel = (Object.keys(PRESET_LABELS) as PresetView[]).find(
    (k) => PRESET_LABELS[k].toLowerCase() === q,
  );
  return byLabel ?? null;
}

/**
 * The unit vector from the target toward the camera, for a given view.
 *
 * Exposed because it is the honest way to TEST a view: "the front view looks
 * from the south" is a claim about this vector, whereas an azimuth in radians
 * is a claim about an encoding.
 */
export function viewDirection(v: ViewAngles): { x: number; y: number; z: number } {
  const c = Math.cos(v.elevation);
  return {
    x: c * Math.cos(v.azimuth),
    y: c * Math.sin(v.azimuth),
    z: Math.sin(v.elevation),
  };
}
