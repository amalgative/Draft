import { snapLabel, type SnapKind } from "../../engine/snap/snap";
import { t } from "../../i18n/t";

/**
 * A small picture of what each object snap finds (spec.md §2.5, §16.6).
 *
 * ⚠⚠ **The hints these sit beside used to be GENERATED from the label** —
 * *"Snap to the node of an object."* — which is a sentence that tells a drafter
 * who does not already know what a node is exactly nothing. Twelve rows carried
 * twelve tautologies, and the explanatory slot was occupied rather than empty,
 * which is why nobody noticed it was doing no work.
 *
 * ⚠ **Every marker here is drawn from `engine/render/snapMarker.ts`'s own
 * glyph** — square for Endpoint, triangle for Midpoint, X-in-a-box for Apparent,
 * hourglass for Nearest — so the picture teaches the marker the drafter will
 * actually see on the canvas. A diagram inventing its own shapes would be worse
 * than none: it would teach an alphabet the app does not speak.
 *
 * ⚠ `currentColor` for the geometry and `--snap-marker` for the glyph, the same
 * variable `DrawingView` passes to `drawSnapMarker`. If the marker colour
 * changes, these change with it rather than drifting into a second palette.
 */

const W = 64;
const H = 34;
/** Half the marker size, as `snapMarker.ts` uses `SIZE / 2`. */
const h = 5;

const geom = {
  stroke: "currentColor",
  strokeWidth: 1.2,
  fill: "none",
  opacity: 0.5,
} as const;

const mark = {
  stroke: "var(--snap-marker, #ffd24a)",
  strokeWidth: 1.4,
  fill: "none",
} as const;

/** One glyph per kind, each matching `snapMarker.ts`'s `glyph()` case for it. */
function Glyph({ kind, x, y }: { kind: SnapKind; x: number; y: number }) {
  switch (kind) {
    case "endpoint":
      return <rect {...mark} x={x - h} y={y - h} width={h * 2} height={h * 2} />;
    case "midpoint":
      return <polygon {...mark} points={`${x},${y - h} ${x + h},${y + h} ${x - h},${y + h}`} />;
    case "center":
      return <circle {...mark} cx={x} cy={y} r={h} />;
    case "quadrant":
      return <polygon {...mark} points={`${x},${y - h} ${x + h},${y} ${x},${y + h} ${x - h},${y}`} />;
    case "node":
      return (
        <g {...mark}>
          <circle cx={x} cy={y} r={h} />
          <path d={`M${x - h},${y} H${x + h} M${x},${y - h} V${y + h}`} />
        </g>
      );
    case "insert":
      // Two boxes sharing a corner — the conventional insertion glyph, as the
      // engine draws it.
      return (
        <g {...mark}>
          <rect x={x - h} y={y - h} width={h} height={h} />
          <rect x={x} y={y} width={h} height={h} />
        </g>
      );
    case "intersection":
      return <path {...mark} d={`M${x - h},${y - h} L${x + h},${y + h} M${x + h},${y - h} L${x - h},${y + h}`} />;
    case "apparent":
      // ⚠ The BOX is the whole distinction from a true Intersection (§16.6).
      return (
        <g {...mark}>
          <path d={`M${x - h},${y - h} L${x + h},${y + h} M${x + h},${y - h} L${x - h},${y + h}`} />
          <rect x={x - h} y={y - h} width={h * 2} height={h * 2} />
        </g>
      );
    case "perpendicular":
      return (
        <g {...mark}>
          <path d={`M${x - h},${y - h} V${y + h} H${x + h}`} />
          <path d={`M${x - h},${y + 1.5} H${x - 1.5} V${y + h}`} />
        </g>
      );
    case "tangent":
      return (
        <g {...mark}>
          <circle cx={x} cy={y + 1} r={h - 1} />
          <path d={`M${x - h},${y - h} H${x + h}`} />
        </g>
      );
    case "extension":
      // A dashed lead-in and a plus: the one glyph marking a place where nothing is.
      return (
        <g {...mark}>
          <path d={`M${x - h},${y} H${x - 1}`} strokeDasharray="2 1.5" />
          <path d={`M${x + 1},${y - h} V${y + h} M${x + 1 - h / 2},${y} H${x + 1 + h / 2}`} />
        </g>
      );
    case "parallel":
      // Two strokes, matching `snapMarker.ts` — a direction, not a place.
      return (
        <g {...mark}>
          <path d={`M${x - h},${y - h * 0.45} H${x + h}`} />
          <path d={`M${x - h},${y + h * 0.55} H${x + h}`} />
        </g>
      );
    case "gcenter":
      // Triangle with an inscribed circle, matching `snapMarker.ts` — neither
      // half alone would be distinct, since a triangle is Midpoint and a circle
      // is Centre.
      return (
        <g {...mark}>
          <polygon points={`${x},${y - h} ${x + h},${y + h} ${x - h},${y + h}`} />
          <circle cx={x} cy={y + h * 0.22} r={h * 0.42} />
        </g>
      );
    case "nearest":
      return (
        <polygon
          {...mark}
          points={`${x - h},${y - h} ${x + h},${y - h} ${x - h},${y + h} ${x + h},${y + h}`}
        />
      );
  }
}

/** The geometry each snap is found ON, drawn faintly behind the glyph. */
function Scene({ kind }: { kind: SnapKind }) {
  switch (kind) {
    case "endpoint":
    case "nearest":
    case "midpoint":
      return <path {...geom} d="M10,24 L54,10" />;
    case "center":
      return <circle {...geom} cx={32} cy={17} r={12} />;
    case "quadrant":
      // Its own scene: the marker sits ON the circumference, so the circle is
      // pulled left to keep that point off the frame edge.
      return <circle {...geom} cx={28} cy={17} r={11} />;
    case "node":
      // A POINT entity has no extent — the marker IS the entity, so the scene is
      // deliberately empty rather than inventing a line to hang it on.
      return null;
    case "insert":
      // ⚠ Sized and placed by LOOKING at it: at 17px starting at x=20 the word
      // ran out of the 64-wide frame and the glyph landed on the "A".
      return (
        <text {...geom} x={30} y={23} fontSize={14} fontFamily="serif" stroke="none" fill="currentColor">
          Aa
        </text>
      );
    case "intersection":
      return <path {...geom} d="M10,8 L54,26 M10,26 L54,8" />;
    case "apparent":
      // ⚠ They must NOT touch: apparent intersection is where two entities cross
      // in the VIEW and miss in space, so a diagram drawing them meeting would
      // be drawing a true Intersection.
      return <path {...geom} d="M10,8 L28,15 M36,19 L54,26 M10,26 L54,8" />;
    case "perpendicular":
      /**
       * ⚠⚠ **The two lines have to MEET AT 90°, and the first draft's did not.**
       * It drew a base line and a diagonal at roughly 45°, which is a picture of
       * an intersection captioned "perpendicular" — the arriving line is
       * perpendicular to the target by definition, so a diagram at any other
       * angle teaches the opposite of the thing it names. Caught by rendering
       * it; the coordinates looked reasonable in the source.
       *
       * ⚠ The base sits high enough that the glyph, which `snapMarker.ts`
       * centres ON the point, stays inside the frame.
       */
      return <path {...geom} d="M8,24 L56,24 M30,5 L30,24" />;
    case "tangent":
      return (
        <g {...geom}>
          <circle cx={38} cy={20} r={10} />
          <path d="M8,10 L56,10" />
        </g>
      );
    case "extension":
      return (
        <g {...geom}>
          <path d="M8,24 L30,17" />
          <path d="M30,17 L56,9" strokeDasharray="3 2" />
        </g>
      );
    case "parallel":
      /**
       * TWO lines at the same angle, and the second is the point: one is the
       * reference the drafter hovered and the other is the track being offered.
       * A single line would be a picture of Nearest.
       */
      return <path {...geom} d="M8,27 L40,9 M24,31 L56,13" />;
    case "gcenter":
      /**
       * An L, and deliberately NOT a rectangle.
       *
       * On anything symmetrical the geometric centre lands exactly where the
       * bounds centre does, so a rectangle would illustrate this snap and the two
       * wrong answers it is not equally well. The L separates them: its area
       * centroid is at (27.2, 18.8) — computed from the two rectangles it is made
       * of — while the centre of its extent is (32, 16), a visibly different
       * place. The picture has to teach the difference the snap exists for.
       */
      return <path {...geom} d="M10,26 L54,26 L54,18 L24,18 L24,6 L10,6 Z" />;
  }
}

/** Where the glyph sits, per kind. */
const AT: Record<SnapKind, readonly [number, number]> = {
  endpoint: [54, 10],
  midpoint: [32, 17],
  center: [32, 17],
  quadrant: [39, 17],
  node: [32, 17],
  insert: [28, 23],
  intersection: [32, 17],
  apparent: [32, 17],
  perpendicular: [30, 24],
  tangent: [38, 10],
  extension: [48, 11],
  // The L's own area centroid — see the Scene case. Rounded to the pixel the
  // glyph is drawn on; the exact value is (27.15, 18.77).
  gcenter: [27, 19],
  // On the LOWER of the two lines — the track, not the reference. The glyph sits
  // on the line the snap would answer with.
  parallel: [40, 22],
  nearest: [24, 20],
};

export function SnapDiagram({ kind }: { kind: SnapKind }) {
  const [x, y] = AT[kind];
  return (
    <svg
      className="snap-diagram"
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      role="img"
      /* ⚠ The label repeats the row's own, so a screen reader is not told the
         picture is "an image" and nothing more. ⛔ It used to interpolate the
         raw `SnapKind` — so a French drafter's screen reader said "endpoint
         snap", an English sentence around an untranslated enum value. It now
         carries the SAME translated noun the row shows, through `snapLabel`. */
      aria-label={t("snapDiagram.aria.forSnap", { snap: snapLabel(kind) })}
      focusable="false"
    >
      <Scene kind={kind} />
      <Glyph kind={kind} x={x} y={y} />
    </svg>
  );
}
