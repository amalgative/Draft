import { useMemo } from "react";
import type { BlockDefinition } from "../engine/scene/block";
import type { BlockLookup } from "../engine/scene/blockGeometry";
import { PAD, thumbnailPaths } from "./blockThumbnailPaths";

/**
 * What a block definition LOOKS like, for the Blocks and Xrefs panels
 * (spec.md §7.4, §7.5, §11.4).
 *
 * §11.4's one-line case for the Blocks panel is "insert by picking rather than
 * by typing a name" — and a name is only half of picking. A drafter with twenty
 * door symbols cannot remember which is which by name any more than by id; what
 * they recognise is the SHAPE. So the row leads with the geometry.
 *
 * **One component for both panels, because an xref IS a block definition** —
 * §7.5's own sentence is that it "behaves as a block reference whose definition
 * lives in another file", and `XrefSource` is a FIELD on `BlockDefinition`
 * rather than a second type. The two panels cannot drift apart.
 *
 * ⚠⚠ **SVG rather than a canvas, and not as an aesthetic choice.** The file
 * chooser's preview (`drawingThumbnail.ts`) renders a whole drawing through
 * `drawEntities` onto a canvas and hands back an object URL — right for a 260 px
 * page preview with colours, linetypes and hatch fills, and wrong here. A panel
 * row is 34 px and there is one per definition: a canvas each would mean a
 * context, a blob and a `URL.revokeObjectURL` per row per repaint, and the
 * drawing repaints constantly. This is markup, so React's reconciliation is the
 * whole lifecycle and there is nothing to leak. It also inherits `currentColor`,
 * so it themes with the panel rather than baking the literal palette
 * `drawingThumbnail` must hard-code for want of an element to read a style from.
 *
 * ⚠ The projection lives in `blockThumbnailPaths.ts` so it can be tested; this
 * file is markup and nothing else.
 */
export function BlockThumbnail({
  definition,
  lookup,
  size = 34,
}: {
  definition: BlockDefinition;
  lookup: BlockLookup;
  size?: number;
}) {
  const paths = useMemo(() => thumbnailPaths(definition, lookup, size), [definition, lookup, size]);

  const box = { viewBox: `0 0 ${size} ${size}`, width: size, height: size };

  /**
   * ⚠ Three states, not two, and they are different facts a drafter would want
   * told apart — the distinction `drawingThumbnail` records learning the hard
   * way. A definition with NO geometry gets the dashed box; one whose geometry
   * draws no path (points only, whose symbol is a setting rather than geometry,
   * §5.7) gets the dot; anything else gets its shape.
   */
  if (paths === null) {
    return (
      <svg className="block-thumb" {...box} aria-hidden="true">
        <rect
          x={PAD}
          y={PAD}
          width={size - 2 * PAD}
          height={size - 2 * PAD}
          fill="none"
          stroke="currentColor"
          strokeWidth={1}
          strokeDasharray="2 2"
          opacity={0.35}
        />
      </svg>
    );
  }

  return (
    <svg className="block-thumb" {...box} aria-hidden="true">
      {paths.length === 0 ? (
        <circle cx={size / 2} cy={size / 2} r={1.4} fill="currentColor" opacity={0.55} />
      ) : (
        paths.map((points, i) => (
          <polyline
            key={i}
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth={1}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))
      )}
    </svg>
  );
}
