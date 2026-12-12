import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { ISO_ELEVATION, PRESET_VIEWS, presetLabel, type PresetView, type ViewAngles } from "./views";

/**
 * The ViewCube's arithmetic (spec.md §16.5).
 *
 * §16.5: "Clicking a face, edge or corner snaps to the corresponding preset with
 * the same eased transition; clicking the face you are already on rolls the view
 * 90°; dragging it orbits."
 *
 * **Twenty-six regions, and only ten of them are §16.4 presets.** The six faces
 * and the four upper corners are named views; the twelve edges and the four
 * lower corners are not, and inventing names for them would put fourteen entries
 * in §16.4's table that no drafter would ever type. So a region resolves to a
 * DIRECTION, and the named ones happen to coincide — which is a fact this module
 * asserts rather than assumes.
 *
 * **Pure, and free of three.js**, for the same reason `views.ts` is: which way a
 * cube corner looks is a question with an answer, and it should be checkable
 * without a renderer.
 */

/** A region of the cube: −1, 0 or +1 on each axis. `0` means "not on that side". */
export interface CubeRegion {
  readonly x: -1 | 0 | 1;
  readonly y: -1 | 0 | 1;
  readonly z: -1 | 0 | 1;
}

/**
 * How much of each face, as a fraction of the half-width, belongs to its edges
 * and corners.
 *
 * 0.3 is the number every ViewCube uses within a few percent, and the reason is
 * Fitts's law rather than taste: a corner is a 0.3 × 0.3 square where a face is
 * the remaining 0.4 × 0.4, so the eight corners are hittable without the six
 * faces — which are what a drafter clicks most — becoming small.
 */
export const EDGE_BAND = 0.3;

/**
 * Which region a point on the cube's surface falls in.
 *
 * `p` is in the cube's own frame, each component in [−1, 1]. The classification
 * is per axis and independent: an axis counts as "on that side" when the point
 * is within `band` of the face, which makes a corner exactly the intersection of
 * three such bands and an edge the intersection of two. No special cases.
 *
 * **A point on no side at all cannot happen for a point ON the cube** — one
 * component is always ±1 — but the function is total anyway and returns the
 * all-zero region, which `directionOf` refuses. A raycast that missed and was
 * not checked would otherwise snap the view to a direction nobody asked for.
 */
export function cubeRegion(
  p: { x: number; y: number; z: number },
  band: number = EDGE_BAND,
): CubeRegion {
  const side = (v: number): -1 | 0 | 1 => (v >= 1 - band ? 1 : v <= -(1 - band) ? -1 : 0);
  return { x: side(p.x), y: side(p.y), z: side(p.z) };
}

/** Is this a region at all — i.e. does it name a direction? */
export const isRegion = (r: CubeRegion): boolean => r.x !== 0 || r.y !== 0 || r.z !== 0;

/**
 * The view angles a region looks from.
 *
 * Spherical from the region vector, which reproduces every one of §16.4's ten
 * presets exactly — the test asserts that rather than trusting it, because the
 * two are derived independently and a disagreement would mean clicking the
 * cube's Top and typing `VIEW Top` gave different cameras.
 *
 * **The poles keep the preset's azimuth.** Straight down, the bearing is
 * undefined — every azimuth is the same camera position — but it still decides
 * which way NORTH points on screen, and §16.4's Top has already made that
 * choice: −90°, so world +Y projects upward and the 3D pane's top view agrees
 * with the 2D one.
 */
export function directionOf(r: CubeRegion): ViewAngles | null {
  if (!isRegion(r)) return null;
  if (r.x === 0 && r.y === 0) {
    return r.z > 0 ? PRESET_VIEWS.top : PRESET_VIEWS.bottom;
  }
  const len = Math.hypot(r.x, r.y, r.z);
  return {
    azimuth: Math.atan2(r.y, r.x),
    elevation: Math.asin(r.z / len),
  };
}

/** The preset a region IS, when it is one of the ten. */
export function presetOf(r: CubeRegion): PresetView | null {
  const d = directionOf(r);
  if (!d) return null;
  for (const key of Object.keys(PRESET_VIEWS) as PresetView[]) {
    const p = PRESET_VIEWS[key];
    if (Math.abs(p.azimuth - d.azimuth) < 1e-9 && Math.abs(p.elevation - d.elevation) < 1e-9) {
      return key;
    }
  }
  return null;
}

/**
 * Which key names each face, by axis and sign.
 *
 * ⚠ Keys rather than words: these are read out to a drafter in the ViewCube
 * tooltip and on the command line, so they are display text.
 */
const AXIS_KEY: Record<string, StringKey> = {
  "x1": "view.axis.right",
  "x-1": "view.axis.left",
  "y1": "view.axis.back",
  "y-1": "view.axis.front",
  "z1": "view.axis.top",
  "z-1": "view.axis.bottom",
};

/**
 * What a region is called, for the tooltip and the command line.
 *
 * A PRESET's own name where there is one, because that is what the drafter can
 * also type. Otherwise the faces it lies between, in the order a person says
 * them: "Top-Front", not "Front-Top" — vertical first, as every compass and
 * every drawing convention puts it.
 */
export function regionLabel(r: CubeRegion): string {
  const preset = presetOf(r);
  if (preset) return presetLabel(preset);
  const parts: string[] = [];
  if (r.z !== 0) parts.push(t(AXIS_KEY[`z${r.z}`]));
  if (r.y !== 0) parts.push(t(AXIS_KEY[`y${r.y}`]));
  if (r.x !== 0) parts.push(t(AXIS_KEY[`x${r.x}`]));
  // ⚠ The separator and the ORDER were both English convention written in
  // TypeScript — `parts.join("-")`. Two keys carry them now, so a language that
  // says its faces the other way round, or joins them differently, can.
  return parts.length === 2
    ? t("view.region.two", { first: parts[0], second: parts[1] })
    : parts.length === 3
      ? t("view.region.three", { first: parts[0], second: parts[1], third: parts[2] })
      : (parts[0] ?? "");
}

/** Is the camera already looking from this direction? */
export function isCurrentView(r: CubeRegion, current: ViewAngles, tol = 1e-3): boolean {
  const d = directionOf(r);
  if (!d) return false;
  // Azimuth compared as a TURN, so 179° and −179° are two degrees apart rather
  // than three hundred and fifty-eight.
  const TAU = Math.PI * 2;
  const turn = Math.abs(((((d.azimuth - current.azimuth) % TAU) + TAU * 1.5) % TAU) - Math.PI);
  return turn < tol && Math.abs(d.elevation - current.elevation) < tol;
}

/**
 * §16.5's roll: clicking the face you are already on turns the view 90°.
 *
 * **A quarter turn about the VIEW axis, everywhere.** The first build could only
 * roll at the poles and refused elsewhere with a reason — that the camera had no
 * up-vector to turn, because §16.5 makes constrained orbit the default precisely
 * so world +Z stays up. That reason was true of the camera and not of the spec:
 * §16.5 also asks for free orbit, and once the camera carries a roll there is
 * something to turn from any direction.
 *
 * **At a pole the roll IS the azimuth**, and that is not a special case so much
 * as an identity: looking straight down, turning the up-vector and turning the
 * bearing are the same motion, and doing both would turn the view 180°. The
 * azimuth is the one a drafter can also reach by name, so it is the one used.
 */
export function rollView(current: ViewAngles): ViewAngles {
  const atPole = Math.abs(Math.abs(current.elevation) - Math.PI / 2) < 1e-2;
  if (atPole) {
    return { ...current, azimuth: current.azimuth + Math.PI / 2 };
  }
  return { ...current, roll: (current.roll ?? 0) + Math.PI / 2 };
}

/** Is the camera rolled off world-up? What tells a drafter they are not level. */
export const isRolled = (v: ViewAngles, tol = 1e-6): boolean => Math.abs(v.roll ?? 0) > tol;

/** The default Home view, per §16.5. Overridable in the settings. */
export const DEFAULT_HOME: PresetView = "sw";

/** Confirms the iso corners really are at the isometric elevation. */
export const ISO_CORNER_ELEVATION = ISO_ELEVATION;
