import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useRef, useState } from "react";
import {
  DEFAULT_HOME,
  cubeRegion,
  directionOf,
  isCurrentView,
  isRegion,
  regionLabel,
  rollView,
  type CubeRegion,
} from "../engine/render3d/viewCube";
import { PRESET_VIEWS, presetLabel, type ViewAngles } from "../engine/render3d/views";

/**
 * The ViewCube (spec.md §16.5).
 *
 * **CSS 3D rather than a second WebGL scene**, which is a decision about what a
 * ViewCube IS: six labelled faces and a compass, all of it text and flat colour.
 * Rendering it in three.js would mean a texture atlas for the labels, a second
 * camera and a scissor rect in the draw loop — for a widget that never shows a
 * model. The browser composites six divs for free, the labels stay crisp at any
 * `--ui-scale`, and the 3D pane's render loop is untouched.
 *
 * **Twenty-six hotspots come from the same classification the engine tests.**
 * Each face carries a 3×3 grid; a cell's centre is a point on that face, and
 * `cubeRegion` turns it into the region — so the cube's corners and the module's
 * corners cannot disagree. Nothing here decides what a region means.
 */
const HALF = 34;

/**
 * A face, described ONCE: its outward normal and the two directions that appear
 * RIGHT and DOWN on it, all in world coordinates (X east, Y north, Z up).
 *
 * **Both the CSS transform and the hotspot grid come from this triple**, which
 * is the whole point of writing it this way. They used to be written
 * separately — a per-face `rotateX/rotateY` string beside a per-axis cell
 * formula — and nothing forced them to agree, so on some faces the visual
 * top-left cell named a corner it did not sit on. Now the layout and the
 * classification read the same three vectors and cannot diverge.
 *
 * `V` is what makes the labels upright, too: CSS's own +Y is DOWN, so a face
 * whose V is world −Z reads the right way up without a counter-rotation.
 */
export interface Face {
  /** ⚠ IDENTITY — the React key and what `viewCube.test.ts` matches on. Never shown. */
  readonly label: string;
  /** What a drafter READS on the face, resolved at render time. */
  readonly labelKey: StringKey;
  /** Outward normal. */
  readonly n: readonly [number, number, number];
  /** Appears to the right on the face. */
  readonly u: readonly [number, number, number];
  /** Appears downward on the face. */
  readonly v: readonly [number, number, number];
}

export const FACES: readonly Face[] = [
  // Looking down, north is up and east is right — the same convention the 2D
  // pane's top view uses, so the cube's Top and the drawing agree.
  // ⚠ `label` is IDENTITY — the React key and what the tests match on. What a
  //   drafter reads is `labelKey`, resolved at render. Keeping both is the same
  //   split `PRESET_LABELS` / `presetLabel()` had to make, for the same reason.
  { label: "TOP", labelKey: "view.face.top", n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0] },
  { label: "BOT", labelKey: "view.face.bottom", n: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
  { label: "FRONT", labelKey: "view.face.front", n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { label: "BACK", labelKey: "view.face.back", n: [0, 1, 0], u: [-1, 0, 0], v: [0, 0, -1] },
  { label: "RIGHT", labelKey: "view.face.right", n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, -1] },
  { label: "LEFT", labelKey: "view.face.left", n: [-1, 0, 0], u: [0, -1, 0], v: [0, 0, -1] },
];

/**
 * World → the cube's CSS frame, which reverses Y.
 *
 * `rotateX(a) rotateZ(b)` is a ROTATION. The map from world to CSS screen space
 * — x right, y DOWN, z toward the viewer — is a REFLECTION, determinant −1, so
 * no rotation can express it and exactly one axis must come out reversed.
 * Driving it showed which: at SW isometric the cube showed BACK where FRONT
 * belongs, with Top and Left already correct.
 *
 * Applying it HERE rather than fixing it face by face is what keeps the face
 * table readable as plain world directions.
 */
const toCss = (v: readonly [number, number, number]): [number, number, number] => [v[0], -v[1], v[2]];

// NOTE: the reflection above is verified by DRIVING and by nothing else. Dropping
// it leaves every headless test passing — the face table, the classification and
// the regions are all unaffected, because it is a fact about how CSS composites a
// 3D transform and not about the cube's geometry. What it changes is which faces
// you SEE: without it, SW isometric shows BACK where FRONT belongs.

/** The CSS matrix placing a face: its columns are where the face's own axes go. */
function faceTransform(f: Face): string {
  const [ux, uy, uz] = toCss(f.u);
  const [vx, vy, vz] = toCss(f.v);
  const [nx, ny, nz] = toCss(f.n);
  return `matrix3d(${ux},${uy},${uz},0, ${vx},${vy},${vz},0, ${nx},${ny},${nz},0, ${nx * HALF},${ny * HALF},${nz * HALF},1)`;
}

/** How far from the face centre a 3×3 cell's centre sits, in cube units. */
export const CELL_FRACTION = 1 - 0.15;

/** Where cell (u, v) sits on `f`, in WORLD coordinates — the grid's other half. */
export function cellPoint(f: Face, u: number, v: number): { x: number; y: number; z: number } {
  return {
    x: f.n[0] + f.u[0] * u * CELL_FRACTION + f.v[0] * v * CELL_FRACTION,
    y: f.n[1] + f.u[1] * u * CELL_FRACTION + f.v[1] * v * CELL_FRACTION,
    z: f.n[2] + f.u[2] * u * CELL_FRACTION + f.v[2] * v * CELL_FRACTION,
  };
}

export interface ViewCubeProps {
  /** Where the camera is now, so the cube shows the same orientation. */
  view: ViewAngles;
  /** Snap to a direction, eased — the same transition §16.4's presets use. */
  onView: (angles: ViewAngles, label: string) => void;
  /** Orbit by a screen-space drag. */
  onOrbit: (dxRadians: number, dyRadians: number) => void;
  /** The view HOME goes to (spec.md §16.5), defaulting to SW isometric. */
  home?: keyof typeof PRESET_VIEWS;
  /** Context menu handler (e.g. swapping between ViewCube and preset view list). */
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
}

export function ViewCube({ view, onView, onOrbit, home = DEFAULT_HOME, onContextMenu }: ViewCubeProps) {
  const [hover, setHover] = useState<string | null>(null);
  // A drag that has moved is not a click. Without this, orbiting the cube and
  // releasing over a face would snap the view the drafter just spent the drag
  // getting away from.
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const deg = (rad: number) => (rad * 180) / Math.PI;
  // Derived in the module docstring's terms: a local vector v appears at
  // Rx(90° − elevation)·Rz(azimuth + 90°)·v, which is exactly the screen basis
  // `place()` builds the real camera from.
  // The ROLL turns the whole widget in the screen plane, which is what a rolled
  // camera does to everything else in the pane — a cube that stayed level while
  // the model tipped would be the one thing on screen still claiming +Z is up.
  const cubeTransform =
    `rotate(${-deg(view.roll ?? 0)}deg) ` +
    `rotateX(${90 - deg(view.elevation)}deg) rotateZ(${deg(view.azimuth) + 90}deg)`;

  const pick = (region: CubeRegion) => {
    if (!isRegion(region)) return;
    if (isCurrentView(region, view)) {
      onView(rollView(view), t("view.region.rolled", { region: regionLabel(region) }));
      return;
    }
    const d = directionOf(region);
    if (d) onView(d, regionLabel(region));
  };

  return (
    <div
      className="viewcube"
      onContextMenu={onContextMenu}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { x: e.clientX, y: e.clientY, moved: false };
        (e.target as Element).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 3) return;
        d.moved = true;
        d.x = e.clientX;
        d.y = e.clientY;
        // 0.01 rad/px — a full turn in roughly the cube's own width times eight,
        // which is what makes a small widget usable as an orbit handle rather
        // than a hair trigger.
        onOrbit(-dx * 0.01, -dy * 0.01);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerLeave={() => {
        drag.current = null;
        setHover(null);
      }}
    >
      <div className="viewcube-stage">
        <div className="viewcube-body" style={{ transform: cubeTransform }}>
          {FACES.map((f) => (
            <div className="viewcube-face" key={f.label} style={{ transform: faceTransform(f) }}>
              <span className="viewcube-label">{t(f.labelKey)}</span>
              {[-1, 0, 1].map((v) =>
                [-1, 0, 1].map((u) => {
                  const region = cubeRegion(cellPoint(f, u, v));
                  const label = regionLabel(region);
                  return (
                    <button
                      key={`${u},${v}`}
                      type="button"
                      className={`viewcube-cell${hover === label ? " hot" : ""}`}
                      title={label}
                      aria-label={label}
                      onPointerEnter={() => setHover(label)}
                      onClick={() => {
                        // A drag that ended over a cell is not a click on it.
                        if (drag.current?.moved) return;
                        pick(region);
                      }}
                    />
                  );
                }),
              )}
            </div>
          ))}
        </div>
      </div>

      {/* §16.5's compass RING, marking WCS north. A ring rather than a letter,
          because what it has to answer is "which way is north from here" — a
          bearing, which a mark on a circle states and a floating N does not.
          It turns with the azimuth and does NOT tilt with the elevation: a
          compass that pitched away from the drafter would stop being readable at
          exactly the angles a 3D view spends most of its time at. */}
      <svg
        className="viewcube-compass"
        viewBox="0 0 100 100"
        aria-hidden="true"
        style={{ transform: `rotate(${-deg(view.azimuth) - 90}deg)` }}
      >
        <circle className="viewcube-ring" cx="50" cy="50" r="46" />
        {/* The three minor ticks are what make the ring read as a bearing rather
            than as a decoration: without them north has nothing to be north OF. */}
        {[90, 180, 270].map((a) => (
          <line
            key={a}
            className="viewcube-tick"
            x1="50"
            y1="4"
            x2="50"
            y2="10"
            transform={`rotate(${a} 50 50)`}
          />
        ))}
        <polygon className="viewcube-north" points="50,1 46,11 54,11" />
      </svg>

      <button
        type="button"
        className="viewcube-home"
        title={t("view.cube.homeTitle", { view: presetLabel(home) })}
        aria-label={t("viewCube.aria.home")}
        onClick={() => onView(PRESET_VIEWS[home], t("view.cube.home", { view: presetLabel(home) }))}
      >
        ⌂
      </button>
    </div>
  );
}
