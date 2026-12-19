/**
 * Inline tool glyphs (24×24, currentColor). Stroke-based to echo the vector
 * drawing tools; the Select cursor is filled. Keyed by tool id (string) so it
 * covers both live tools and the disabled "coming soon" placeholders in the
 * toolbar; an unknown id falls back to a neutral dot.
 *
 * ⚠ **This said "kept dependency-free" until 2026-08-31**, and the one import
 * below is why it no longer does: §7.5a's library glyphs are keyed by a union
 * the engine owns, so that the stored icon of a library cannot name a glyph this
 * file has since renamed. A TYPE-only import, so nothing is pulled in at
 * runtime — but the sentence was a claim about this file, and a claim that has
 * stopped being true is worse than no claim.
 */
import type { LibraryIconId } from "../engine/scene/blockLibrary";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

const PATHS: Record<string, React.ReactNode> = {
  // Navigation
  select: <path d="M5 3v15l4-4 2.5 6 2-0.8-2.4-5.7H17z" fill="currentColor" stroke="none" />,
  textselect: <path d="M12 5v14M9.5 5h5M9.5 19h5" {...STROKE} />,
  pan: (
    <path
      d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"
      {...STROKE}
    />
  ),
  zoom: (
    <>
      <circle cx="10" cy="10" r="7" {...STROKE} />
      <line x1="15" y1="15" x2="21" y2="21" {...STROKE} />
      <line x1="10" y1="6.5" x2="10" y2="13.5" {...STROKE} />
      <line x1="6.5" y1="10" x2="13.5" y2="10" {...STROKE} />
    </>
  ),
  // Annotate
  text: <path d="M6 6h12M12 6v13M9 19h6" {...STROKE} />,
  pen: <path d="M3 14c1.6-4 3.2 4 5 0s3.4-4 5 0 2 2 3 0" {...STROKE} />,
  highlight: (
    <>
      <path d="M15 4l5 5-8 8-5 1 1-5 7-9z" {...STROKE} />
      <path d="M4 21h8" {...STROKE} />
    </>
  ),
  callout: (
    <>
      <rect x="9" y="4" width="12" height="9" rx="1" {...STROKE} />
      <path d="M9 13 3 20" {...STROKE} />
    </>
  ),
  // Sticky note: a page with a turned-up corner + ruled lines.
  note: (
    <>
      <path d="M5 4h10l4 4v12H5z" {...STROKE} />
      <path d="M15 4v4h4" {...STROKE} />
      <path d="M8 12h8M8 16h5" {...STROKE} />
    </>
  ),
  // Page flag: a signature tab — a rectangle notched by a triangle at one end.
  flag: <path d="M3 7h18l-5 5 5 5H3z" {...STROKE} />,
  // A postage stamp: perforated (dotted) border + a pictured centre.
  stamp: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1" strokeDasharray="0.5 2.4" {...STROKE} />
      <rect x="7.5" y="7.5" width="9" height="9" {...STROKE} />
      <path d="M7.5 16.5l2.6-3 1.7 1.7 2.1-2.5 1.6 1.9v1.9z" fill="currentColor" stroke="none" />
    </>
  ),
  // A paper plane (Takeoff tool — re-fires the last Takeoff Hanger tool).
  takeoff: (
    <>
      <path d="M21 3 10 14" {...STROKE} />
      <path d="M21 3 14.5 21 10 14 3 9.5z" {...STROKE} />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1" {...STROKE} />
      <circle cx="8.5" cy="10" r="1.5" {...STROKE} />
      <path d="M4 18l5-4 3.5 2.5L16 12l4 4" {...STROKE} />
    </>
  ),
  capture: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" {...STROKE} />
      <circle cx="12" cy="13" r="3.2" {...STROKE} />
    </>
  ),
  // Draw
  line: <line x1="4" y1="20" x2="20" y2="4" {...STROKE} />,
  arrow: <path d="M4 20 20 4M20 4l-6 1.4M20 4l-1.4 6" {...STROKE} />,
  polyline: <polyline points="3 15 8 8 13 15 20 6" {...STROKE} />,
  rectangle: <rect x="4" y="6" width="16" height="12" rx="1" {...STROKE} />,
  ellipse: <ellipse cx="12" cy="12" rx="9" ry="6" {...STROKE} />,
  polygon: <polygon points="12 3 21 9.5 17.5 20 6.5 20 3 9.5" {...STROKE} />,
  arc: <path d="M4 19A15 15 0 0 1 19 4" {...STROKE} />,
  dimension: (
    <path d="M4 12h16M5 9v6M19 9v6M8 12l-3-2M8 12l-3 2M16 12l3-2M16 12l3 2" {...STROKE} />
  ),
  // Measure
  setscale: (
    <>
      <rect x="3" y="8" width="18" height="7" rx="1" {...STROKE} />
      <path d="M7 8v3M11 8v4M15 8v3M19 8v3" {...STROKE} />
    </>
  ),
  regionscale: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" strokeDasharray="3 2" {...STROKE} />
      <path d="M8 15 16 9M8 15v-3M16 9h-3" {...STROKE} />
    </>
  ),
  length: (
    <>
      <path d="M5 19 19 5" {...STROKE} />
      <path d="M3 17l4 4M17 3l4 4" {...STROKE} />
    </>
  ),
  multilength: <polyline points="3 17 9 10 14 14 21 6" {...STROKE} />,
  perimeter: <polygon points="12 4 20 10 17 20 7 20 4 10" {...STROKE} />,
  area: (
    <>
      <rect x="4" y="6" width="16" height="12" {...STROKE} />
      <path d="M7 18 12 6M12 18 17 6" {...STROKE} />
    </>
  ),
  count: (
    <>
      <path d="M12 21s6-5.6 6-10a6 6 0 1 0-12 0c0 4.4 6 10 6 10z" {...STROKE} />
      <circle cx="12" cy="11" r="2" {...STROKE} />
    </>
  ),
  lengthdim: (
    <path d="M4 12h16M5 9v6M19 9v6M8 12l-3-2M8 12l-3 2M16 12l3-2M16 12l3 2" {...STROKE} />
  ),
};

const FALLBACK_ICON = <circle cx="12" cy="12" r="3" {...STROKE} />;

export function ToolIcon({ tool }: { tool: string }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {PATHS[tool] ?? FALLBACK_ICON}
    </svg>
  );
}

/**
 * Left-rail panel glyphs (24×24, currentColor) for the activity bar. Covers the
 * live panels (pages/bookmarks/layers) and every disabled "coming soon" stub so
 * the whole roadmap is visible — see `commands/panels.ts`.
 */
export type PanelIconId =
  | "files"
  | "pages"
  | "bookmarks"
  | "layers"
  | "flags"
  | "forms"
  | "links"
  | "measurements"
  | "properties"
  | "redaction"
  | "search"
  | "sets"
  | "signatures"
  | "spaces"
  | "collaboration"
  | "toolbox"
  | "stamp-collection"
  | "version-control"
  | "3d-model"
  | "audit-log"
  | "color-palettes"
  | "nodegraph"
  | "block-library"
  | "materials"
  | "parameters"
  | "sheet"
  | "ai"
  | "bim"
  | "cam"
  | "render"
  | "coordination"
  | "millwork"
  | "site"
  | "mep";

/**
 * ⚠ EXPORTED so `commandIcons.tsx` can resolve `panel.*` through it. The rail
 * and the RIBBON must not draw two different pictures of the Layers panel — and
 * deriving the command's glyph from the panel's own entry means a tenth panel
 * gets its icon for free rather than by being remembered.
 *
 * ⚠ This sentence said "the rail and the TOOL PALETTE" until 2026-08-31, which
 * stopped being true the day §11.8 was retired. A comment naming a surface that
 * no longer exists is the staleness this repo keeps finding, one line long.
 */
export const PANEL_PATHS: Record<PanelIconId, React.ReactNode> = {
  /**
   * §7.5a's libraries: a folder with sheets in it, which is literally what one
   * is. ⚠ NOT the block glyph with a decoration — a library is not a kind of
   * block, it is where blocks are kept. It inherited `toolbox` from §11.8's
   * tool palette when it took that panel's slot, which drew a toolbox for a
   * folder of drawings.
   */
  "block-library": (
    <>
      <path d="M3 7h6l2 2h10" {...STROKE} />
      <rect x="3" y="9" width="18" height="11" rx="1" {...STROKE} />
      <path d="M8 13h8M8 16h5" {...STROKE} />
    </>
  ),
  /**
   * `docs/internal/MATERIALS_SCOPE.md` §9's panel: a ball with a band of shade across it —
   * the picture every material list uses for "what a surface is made of".
   * ⚠ A drawing of a material, not a render of one: it is two strokes.
   */
  materials: (
    <>
      <circle cx="12" cy="12" r="8.5" {...STROKE} />
      <path d="M4.2 13.5c2.5 2.6 13.1 2.6 15.6 0" {...STROKE} />
      <path d="M8 8.5a4.5 4.5 0 0 1 3.5-2" {...STROKE} />
    </>
  ),
  /**
   * *System Definition Spec* §3.3's parameter panel: three sliders at three
   * settings — the picture of "values you turn", which is what flexing is.
   */
  parameters: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" {...STROKE} />
      <circle cx="9" cy="6" r="2" {...STROKE} />
      <circle cx="15" cy="12" r="2" {...STROKE} />
      <circle cx="7" cy="18" r="2" {...STROKE} />
    </>
  ),
  /**
   * Paper space's Sheet panel: a landscape sheet with two viewports on it and
   * a title strip along the bottom — what a laid-out sheet looks like from
   * across the room. ⚠ NOT `pages` (named views) and not `files`: those are
   * lists of things, and this is ONE sheet being arranged.
   */
  sheet: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="1" {...STROKE} />
      <rect x="5" y="7.5" width="7" height="6.5" {...STROKE} />
      <rect x="13.5" y="7.5" width="5.5" height="6.5" {...STROKE} />
      <path d="M5 16.5h14" {...STROKE} />
    </>
  ),
  // A page with another page behind it.
  files: (
    <>
      <rect x="7" y="3" width="12" height="16" rx="1" {...STROKE} />
      <path d="M4 6v15h11" {...STROKE} />
    </>
  ),
  // A page (thumbnail) with text lines.
  pages: (
    <>
      <rect x="5" y="3" width="11" height="18" rx="1" {...STROKE} />
      <path d="M8 8h5M8 12h5M8 16h3" {...STROKE} />
    </>
  ),
  // A bookmark ribbon.
  bookmarks: <path d="M7 3h10v18l-5-4-5 4z" {...STROKE} />,
  // Stacked layers.
  layers: (
    <path d="M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5" {...STROKE} />
  ),
  // Stacked signature tabs (the flag glyph, twice).
  flags: (
    <>
      <path d="M3 4h18l-4.5 4L21 12H3z" {...STROKE} />
      <path d="M3 15h18l-4.5 3L21 21H3z" {...STROKE} />
    </>
  ),
  // A form field with a checkbox line.
  forms: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M8 10h8M8 14h5" {...STROKE} />
      <path d="M8 9.5l-2 0" {...STROKE} />
    </>
  ),
  // A chain link.
  links: (
    <>
      <path d="M10 14l4-4" {...STROKE} />
      <path d="M9 7l1.5-1.5a3.5 3.5 0 0 1 5 5L14 12" {...STROKE} />
      <path d="M15 17l-1.5 1.5a3.5 3.5 0 0 1-5-5L10 12" {...STROKE} />
    </>
  ),
  // A ruler.
  measurements: (
    <>
      <rect x="3" y="8" width="18" height="8" rx="1" {...STROKE} />
      <path d="M7 8v3M11 8v4M15 8v3" {...STROKE} />
    </>
  ),
  // Property sliders.
  properties: (
    <>
      <path d="M4 8h16M4 16h16" {...STROKE} />
      <circle cx="9" cy="8" r="2.2" {...STROKE} />
      <circle cx="15" cy="16" r="2.2" {...STROKE} />
    </>
  ),
  // Text with a filled redaction bar.
  redaction: (
    <>
      <path d="M4 7h16M4 18h9" {...STROKE} />
      <rect x="4" y="11" width="16" height="4" fill="currentColor" stroke="none" />
    </>
  ),
  // A magnifier.
  search: (
    <>
      <circle cx="10" cy="10" r="6" {...STROKE} />
      <line x1="15" y1="15" x2="21" y2="21" {...STROKE} />
    </>
  ),
  // A 2×2 grid of sheets (a drawing set).
  sets: (
    <>
      <rect x="4" y="4" width="7" height="7" {...STROKE} />
      <rect x="13" y="4" width="7" height="7" {...STROKE} />
      <rect x="4" y="13" width="7" height="7" {...STROKE} />
      <rect x="13" y="13" width="7" height="7" {...STROKE} />
    </>
  ),
  // A signature squiggle on a line.
  signatures: (
    <>
      <path d="M3 16c3 0 3-7 5.5-7S11 15 13.5 15 17 12 21 12" {...STROKE} />
      <path d="M3 20h18" {...STROKE} />
    </>
  ),
  // Partitioned rooms (a floor plan / spaces).
  spaces: (
    <>
      <rect x="3" y="4" width="18" height="16" {...STROKE} />
      <path d="M12 4v16M3 12h9" {...STROKE} />
    </>
  ),
  // Two people (collaboration / Studio).
  collaboration: (
    <>
      <circle cx="8" cy="9" r="2.6" {...STROKE} />
      <circle cx="16" cy="9" r="2.6" {...STROKE} />
      <path d="M3 19a5 5 0 0 1 9.4-2.4M11.6 16.6A5 5 0 0 1 21 19" {...STROKE} />
    </>
  ),
  // An aircraft hangar — arched-roof building with a door (Takeoff Hanger panel).
  toolbox: (
    <>
      <path d="M3 20v-7a9 5 0 0 1 18 0v7" {...STROKE} />
      <path d="M8.5 20v-5h7v5" {...STROKE} />
      <path d="M3 20h18" {...STROKE} />
    </>
  ),
  // A stack of postage stamps — perforated front stamp with a pictured scene,
  // plus a second stamp behind it (Stamp Collection panel; distinct from `sets`).
  "stamp-collection": (
    <>
      <rect x="8" y="3.5" width="12" height="12" rx="1" {...STROKE} />
      <rect x="4" y="8" width="12" height="12" rx="1" strokeDasharray="0.5 2.4" {...STROKE} />
      <path d="M6.5 19l2.5-3 1.8 1.8 2-2.4 1.7 2v1.6z" fill="currentColor" stroke="none" />
    </>
  ),
  // A version branch.
  "version-control": (
    <>
      <circle cx="7" cy="6" r="2" {...STROKE} />
      <circle cx="7" cy="18" r="2" {...STROKE} />
      <circle cx="17" cy="8" r="2" {...STROKE} />
      <path d="M7 8v8M7 13a6 6 0 0 0 8-3.5" {...STROKE} />
    </>
  ),
  // An isometric cube.
  "3d-model": (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" {...STROKE} />
      <path d="M12 12v9M4 7.5l8 4.5 8-4.5" {...STROKE} />
    </>
  ),
  // A log sheet with a check.
  "audit-log": (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1" {...STROKE} />
      <path d="M8 8h8M8 16h8M8 12l2 2 3-3" {...STROKE} />
    </>
  ),
  // A painter's palette.
  "color-palettes": (
    <>
      <path
        d="M12 3a9 9 0 0 0 0 18c1.4 0 2-1 1.6-2.2-.4-1.2.3-2.3 1.6-2.3h1.8A4 4 0 0 0 21 12c0-5-4-9-9-9z"
        {...STROKE}
      />
      <circle cx="8" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="16" cy="11" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  /**
   * §17's NODE GRAPH: two nodes wired to a third, which is the smallest picture
   * of what that editor is — boxes with ports, joined left to right.
   *
   * ⚠ **The node graph used the SPARKLE below until 2026-08-04**, and a sparkle
   * means one thing on a toolbar: an AI assistant. There is none in Draft — §17
   * is a parametric graph, nodes and wires and an evaluation pass — so the rail's
   * one disabled button promised a feature the product does not have and is not
   * building, to anyone who read the icon rather than hovering it.
   */
  nodegraph: (
    <>
      <rect x="3" y="4" width="6" height="4" rx="1" {...STROKE} />
      <rect x="3" y="13" width="6" height="4" rx="1" {...STROKE} />
      <rect x="15" y="8.5" width="6" height="4" rx="1" {...STROKE} />
      <path d="M9 6h3v4.5h3M9 15h3v-4.5h3" {...STROKE} />
    </>
  ),
  /**
   * A sparkle (AI assistant) — a large four-point star + a small one.
   *
   * ⚠ **IN USE from 2026-09-07 — §7.3's assistant panel, which this was kept
   * for.** It records an in-app assistant that PROPOSES edits through the
   * command registry, and that mechanism now ships: `ASSISTANT`/`AI` asks, the
   * proposal runs with its undo held, and a reject puts the drawing back.
   * **The note said "not scheduled and has no panel" until the panel existed**,
   * which is the one sentence in it that could go stale and did.
   */
  ai: (
    <>
      <path d="M13 3l1.8 4.7L19.5 9.5 14.8 11.3 13 16l-1.8-4.7L6.5 9.5l4.7-1.8z" {...STROKE} />
      <path d="M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" {...STROKE} />
    </>
  ),
  bim: (
    <>
      <path d="M3 10L12 4l9 6v10H3z" {...STROKE} />
      <path d="M9 20v-6h6v6M8 10h2M14 10h2" {...STROKE} />
    </>
  ),
  cam: (
    <>
      <path d="M9 3h6l-1 6-2 2-2-2z" {...STROKE} />
      <path d="M4 16h16M4 20h10a4 4 0 0 0 0-8H9" {...STROKE} />
    </>
  ),
  render: (
    <>
      <circle cx="12" cy="12" r="4.5" {...STROKE} />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" {...STROKE} />
    </>
  ),
  coordination: (
    <>
      <rect x="3" y="5" width="11" height="11" rx="1" {...STROKE} />
      <rect x="10" y="8" width="11" height="11" rx="1" {...STROKE} />
      <path d="M10 10l4 4M14 10l-4 4" {...STROKE} />
    </>
  ),
  millwork: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1" {...STROKE} />
      <path d="M12 4v16M3 10h18M7 7h1M16 7h1M7 15h1M16 15h1" {...STROKE} />
    </>
  ),
  site: (
    <>
      <path d="M3 17c3-4 6 2 9-3s6-5 9-1" {...STROKE} />
      <path d="M3 12c3-4 6 2 9-3s6-5 9-1" {...STROKE} />
      <path d="M3 20h18" {...STROKE} />
    </>
  ),
  mep: (
    <>
      <path d="M4 8h8v8h8" {...STROKE} />
      <circle cx="4" cy="8" r="2" {...STROKE} />
      <circle cx="20" cy="16" r="2" {...STROKE} />
      <path d="M10 5h4M10 11h4" {...STROKE} />
    </>
  ),
};

export function PanelIcon({ id }: { id: PanelIconId }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      {PANEL_PATHS[id]}
    </svg>
  );
}

/** View-control glyphs (24×24, currentColor) for the status bar / View menu. */
export type ViewIconId =
  | "fit"
  | "fitWidth"
  | "actualSize"
  | "pageSingle"
  | "pageScroll"
  | "markups"
  | "layout"
  | "addView"
  | "profiles"
  | "theme"
  | "darkSheets";

const VIEW_PATHS: Record<ViewIconId, React.ReactNode> = {
  // Markups list — text lines.
  markups: <path d="M5 7h14M5 12h14M5 17h9" {...STROKE} />,
  // Viewport layout — a split (two-pane) frame.
  layout: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M12 5v14" {...STROKE} />
    </>
  ),
  // New view — a frame with a plus.
  addView: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M12 9v6M9 12h6" {...STROKE} />
    </>
  ),
  // Fit page — corner brackets framing the view.
  fit: <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" {...STROKE} />,
  // Fit width — a horizontal double-arrow between two bars.
  fitWidth: (
    <>
      <path d="M4 6v12M20 6v12M7 12h10" {...STROKE} />
      <path d="M9 9l-3 3 3 3M15 9l3 3-3 3" {...STROKE} />
    </>
  ),
  // Actual size (1:1) — a framed "1:1".
  actualSize: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="1" {...STROKE} />
      <text x="12" y="15.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="currentColor" stroke="none">1:1</text>
    </>
  ),
  // Single page — one page sheet.
  pageSingle: <rect x="7" y="3.5" width="10" height="17" rx="1" {...STROKE} />,
  // Continuous scroll — stacked pages with a down chevron.
  pageScroll: (
    <>
      <rect x="6" y="2.5" width="12" height="8" rx="1" {...STROKE} />
      <rect x="6" y="13.5" width="12" height="8" rx="1" {...STROKE} />
    </>
  ),
  // Workspace profiles — a person / ID badge.
  profiles: (
    <>
      <circle cx="12" cy="8" r="3.5" {...STROKE} />
      <path d="M5 20a7 7 0 0 1 14 0" {...STROKE} />
    </>
  ),
  // Theme — a half-filled contrast circle (light/dark).
  theme: (
    <>
      <circle cx="12" cy="12" r="8" {...STROKE} />
      <path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none" />
    </>
  ),
  // Dark sheets (invert) — a page with its lower-right half darkened.
  darkSheets: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="1" {...STROKE} />
      <path d="M19 3.5 L5 20.5 L19 20.5 Z" fill="currentColor" stroke="none" />
    </>
  ),
};

export function ViewIcon({ id }: { id: ViewIconId }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      {VIEW_PATHS[id]}
    </svg>
  );
}

/**
 * Layer-state glyphs (24x24, currentColor) for the Layers panel's toggles.
 *
 * **A third keyed set in this file rather than an entry in `commandIcons.tsx`**,
 * for the reason that file's own header gives: it is keyed by COMMAND ID, and a
 * layer's `locked` flag is a FIELD, not a command. `PanelIcon` and `ViewIcon`
 * are the same shape one level up -- a closed id union, a paths table, a
 * fixed-size wrapper -- so this is the pattern the file already keeps.
 *
 * ⚠⚠ **What these replaced, and why it was not only a matter of taste.** The
 * four toggles were TEXT: `◉ ◌` and `❄ ☀` are dingbats, but `🔒 🔓 🖨` are
 * EMOJI, which a platform font renders in COLOUR at its own size -- a gold
 * padlock and a grey-blue printer beside two thin monochrome outlines, ignoring
 * the button's `color` and its dimmed `opacity` alike.
 *
 * ⚠ And the fourth was worse than mismatched. The "does not plot" state was
 * U+20E0, whose Unicode category is **Me** -- a combining ENCLOSING mark. It is
 * deliberately NOT quoted here: it would combine with the character before it in
 * this very sentence, which is the defect. It
 * has no standalone form: it draws its slashed circle over the character BEFORE
 * it, and in its own `<button>` there is no such character. It is a glyph that
 * could only ever have rendered as a placeholder or as nothing.
 *
 * Every pair is (set, clear) in the same order as `STATES` in the panel, and
 * both members are drawn: the button dims the clear state to 0.45, so a state
 * has to be legible on its own rather than by being the absent one.
 */
export type LayerStateIconId =
  | "on"
  | "off"
  | "frozen"
  | "thawed"
  | "locked"
  | "unlocked"
  | "plots"
  | "noPlot";

const LAYER_STATE_PATHS: Record<LayerStateIconId, React.ReactNode> = {
  // On/off is a filled centre against a ring, the way `◉`/`◌` read -- kept
  // deliberately, since that pair was the one nobody mistook.
  on: (
    <>
      <circle cx="12" cy="12" r="7.5" {...STROKE} />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
    </>
  ),
  off: <circle cx="12" cy="12" r="7.5" strokeDasharray="2.4 2.4" {...STROKE} />,
  // Six arms with barbs. Three crossing lines alone read as an ASTERISK at
  // 16 px -- measured, not assumed: the first draft did, and the barbs are what
  // makes it a snowflake instead.
  frozen: (
    <>
      <path d="M12 3.5v17M4.6 7.75l14.8 8.5M19.4 7.75 4.6 16.25" {...STROKE} />
      <path d="M9.4 5.1 12 6.6l2.6-1.5M9.4 18.9 12 17.4l2.6 1.5" {...STROKE} />
      <path d="M5.6 11.1 5.1 8.2l2.6-1.3M18.4 12.9l.5 2.9-2.6 1.3" {...STROKE} />
      <path d="M7.7 17.1 5.1 15.8l.5-2.9M16.3 6.9l2.6 1.3-.5 2.9" {...STROKE} />
    </>
  ),
  thawed: (
    <>
      <circle cx="12" cy="12" r="4" {...STROKE} />
      <path
        d="M12 3.6v2.2M12 18.2v2.2M3.6 12h2.2M18.2 12h2.2M6.1 6.1l1.6 1.6M16.3 16.3l1.6 1.6M17.9 6.1l-1.6 1.6M7.7 16.3l-1.6 1.6"
        {...STROKE}
      />
    </>
  ),
  // The shackle is the whole difference: closed returns to the body, open stops
  // short of it. Same body, so the pair reads as one object in two states rather
  // than as two objects.
  locked: (
    <>
      <rect x="5.5" y="11" width="13" height="9" rx="1" {...STROKE} />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" {...STROKE} />
    </>
  ),
  unlocked: (
    <>
      <rect x="5.5" y="11" width="13" height="9" rx="1" {...STROKE} />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0" {...STROKE} />
    </>
  ),
  // Paper in, body, paper out -- `layout.plot`'s anatomy, so the panel toggle
  // and the PLOT command's ribbon glyph are recognisably the same printer.
  plots: (
    <>
      <path d="M7 9V4h10v5" {...STROKE} />
      <rect x="4" y="9" width="16" height="7" rx="1" {...STROKE} />
      <path d="M7 16h10v4H7z" {...STROKE} />
    </>
  ),
  noPlot: (
    <>
      <path d="M7 9V4h10v5" {...STROKE} />
      <rect x="4" y="9" width="16" height="7" rx="1" {...STROKE} />
      <path d="M7 16h10v4H7z" {...STROKE} />
      <path d="M3.5 20.5 20.5 3.5" {...STROKE} />
    </>
  ),
};

/**
 * 16 px rather than `PanelIcon`'s 18 or `ViewIcon`'s 15: four of these sit in one
 * table cell per layer row, and the row height is the text's.
 */
export function LayerStateIcon({ id }: { id: LayerStateIconId }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {LAYER_STATE_PATHS[id]}
    </svg>
  );
}

/**
 * A row's REMOVE control (24x24, currentColor).
 *
 * ⚠ An SVG rather than the `✕` this replaced in the Blocks panel, and for the
 * reason the layer toggles moved this morning: it now sits beside
 * `CommandIcon`'s stroked glyph, and a text symbol next to an SVG is the same
 * mismatch one step smaller. `✕` is at least monochrome — unlike the emoji it
 * was found with — so this is consistency rather than a defect.
 */
export function RemoveIcon({ size = 13 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d="M6 6 18 18M18 6 6 18" {...STROKE} />
    </svg>
  );
}

/**
 * The status bar's SETTINGS gear (24x24, currentColor) — fix/110, 2026-10-31.
 *
 * ⛔ **An SVG, because the `⚙` it replaced drew 9x8 px of ink at 17px.** The owner
 * reported it hard to read twice (2026-09-10, when the font size went to 17px,
 * and 2026-10-31). The glyph's size is the FONT's to decide — the monospace face
 * draws U+2699 at about half its em — so raising `font-size` bought almost
 * nothing. A drawn gear is the same size whatever font the machine has: at the
 * default 16px its ink measured 16x16 px in WebKitGTK (the SNAP label beside it: 9 tall).
 *
 * Eight teeth around a hub, drawn in this file rather than taken from an icon set.
 */
export function GearIcon({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={{ display: "block" }}>
      <path
        d="M19.73 9.93L22.31 10L22.31 14L19.73 14.07L18.93 16L20.7 17.87L17.87 20.7L16 18.93L14.07 19.73L14 22.31L10 22.31L9.93 19.73L8 18.93L6.13 20.7L3.3 17.87L5.07 16L4.27 14.07L1.69 14L1.69 10L4.27 9.93L5.07 8L3.3 6.13L6.13 3.3L8 5.07L9.93 4.27L10 1.69L14 1.69L14.07 4.27L16 5.07L17.87 3.3L20.7 6.13L18.93 8Z"
        {...STROKE}
      />
      <circle cx="12" cy="12" r="3.2" {...STROKE} />
    </svg>
  );
}

/**
 * Block-library glyphs (24x24, currentColor) for the activity bar (spec.md §7.5a).
 *
 * ⚠ A closed set from Draft's own family rather than an image file a drafter
 * supplies. An icon in the activity bar has to theme with the app — a
 * dark-on-dark PNG there is invisible — and an arbitrary asset would need
 * storage, a size policy and a format policy for one button.
 *
 * ⚠ These name a KIND of symbol collection, not a drawing. A drafter picking one
 * is labelling a folder, so they are generic on purpose: the alternative is
 * forty glyphs nobody can tell apart at 18 px.
 */
const LIBRARY_PATHS: Record<LibraryIconId, React.ReactNode> = {
  // Stacked sheets — the generic collection, and the default.
  library: (
    <>
      <path d="M4 7h7l2 2h7" {...STROKE} />
      <rect x="4" y="9" width="16" height="10" rx="1" {...STROKE} />
    </>
  ),
  // A leaf swinging on its hinge — the plan symbol every door library holds.
  door: (
    <>
      <path d="M6 20V5h9v15" {...STROKE} />
      <path d="M15 20a9 9 0 0 0-9-9" {...STROKE} />
    </>
  ),
  // An opening in a wall, drawn as a plan window.
  window: (
    <>
      <path d="M3 8h18M3 16h18" {...STROKE} />
      <path d="M8 8v8M16 8v8" {...STROKE} />
    </>
  ),
  furniture: (
    <>
      <rect x="4" y="9" width="16" height="8" rx="1" {...STROKE} />
      <path d="M7 17v3M17 17v3M4 12h16" {...STROKE} />
    </>
  ),
  fixture: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0z" {...STROKE} />
      <path d="M12 13v7M9 20h6" {...STROKE} />
    </>
  ),
  electrical: <path d="M13 3 6 13h5l-2 8 8-11h-5z" {...STROKE} />,
  plant: (
    <>
      <path d="M12 20V9" {...STROKE} />
      <path d="M12 12C9 12 6 10 6 6c4 0 6 2 6 6zM12 14c3 0 6-2 6-6-4 0-6 2-6 6z" {...STROKE} />
    </>
  ),
  // A detail callout — a circled fragment, which is what a detail library is.
  detail: (
    <>
      <circle cx="10" cy="10" r="6" {...STROKE} />
      <path d="M14.5 14.5 21 21" {...STROKE} />
      <path d="M7 11l2-2 2 2 2-3" {...STROKE} />
    </>
  ),
};

export function LibraryIcon({ id, size = 18 }: { id: LibraryIconId; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {LIBRARY_PATHS[id]}
    </svg>
  );
}
