import { DEFAULT_DIM_STYLE_ID, type ArrowKind, type DimStyle } from "./dimStyle";
import type { Drawing } from "./drawing";
import type { DimensionEntity } from "./entity";

export interface MLeaderStyle {
  readonly id: string;
  name: string;
  arrow: ArrowKind;
  arrowSize: number;
  textHeight: number;
  landingGap: number;
  landingLength: number;
  leaderType: "straight" | "spline";
  dogleg: boolean;
  frameText: boolean;
}

export const MLEADER_ARROW_KINDS: readonly ArrowKind[] = [
  "closed-filled",
  "open",
  "tick",
  "dot",
  "none",
];

export const DEFAULT_MLEADER_STYLES: readonly MLeaderStyle[] = [
  {
    id: "Standard",
    name: "Standard",
    arrow: "closed-filled",
    arrowSize: 1.5,
    textHeight: 2.5,
    landingGap: 0.6,
    landingLength: 3,
    leaderType: "straight",
    dogleg: true,
    frameText: false,
  },
  {
    id: "Architectural",
    name: "Architectural",
    arrow: "tick",
    arrowSize: 2,
    textHeight: 2.5,
    landingGap: 0.6,
    landingLength: 4,
    leaderType: "straight",
    dogleg: true,
    frameText: false,
  },
  {
    id: "Callout",
    name: "Callout",
    arrow: "dot",
    arrowSize: 1.2,
    textHeight: 2.5,
    landingGap: 0.8,
    landingLength: 3,
    leaderType: "straight",
    dogleg: true,
    frameText: true,
  },
];

export function cloneMLeaderStyle(style: MLeaderStyle): MLeaderStyle {
  return { ...style };
}

export function findMLeaderPreset(rawName: string): MLeaderStyle | null {
  const norm = rawName.trim().toLowerCase();
  const match = DEFAULT_MLEADER_STYLES.find(
    (s) => s.name.toLowerCase() === norm || s.name.toLowerCase().startsWith(norm),
  );
  return match ? cloneMLeaderStyle(match) : null;
}

export function patchMLeaderStyle(
  style: MLeaderStyle,
  patch: Partial<Omit<MLeaderStyle, "id">>,
): MLeaderStyle {
  return { ...style, ...patch };
}

/** Read effective multileader settings from a drawing's active leader/dimension style. */
export function mleaderStyleFromDrawing(
  drawing: Drawing,
  styleId = DEFAULT_DIM_STYLE_ID,
): MLeaderStyle {
  const dim = drawing.dimStyle(styleId);
  return {
    id: dim.id,
    name: dim.name,
    arrow: dim.arrow,
    arrowSize: dim.arrowSize,
    textHeight: dim.textHeight,
    landingGap: dim.textGap,
    landingLength: dim.leaderLanding,
    leaderType: "straight",
    dogleg: dim.leaderLanding > 0,
    frameText: false,
  };
}

/** Persist multileader style geometry parameters onto the drawing's DimStyle. */
export function applyMLeaderStyleToDrawing(
  drawing: Drawing,
  style: MLeaderStyle,
  styleId = DEFAULT_DIM_STYLE_ID,
): void {
  const patch: Partial<Omit<DimStyle, "id">> = {
    arrow: style.arrow,
    arrowSize: style.arrowSize,
    textHeight: style.textHeight,
    textGap: style.landingGap,
    leaderLanding: style.dogleg ? style.landingLength : 0,
  };
  drawing.updateDimStyle(styleId, patch);
}

/** Apply a multileader style as per-entity overrides on an existing leader entity. */
export function applyMLeaderStyleToLeader(
  leader: DimensionEntity,
  style: MLeaderStyle,
): DimensionEntity {
  return {
    ...leader,
    overrides: {
      ...leader.overrides,
      arrow: style.arrow,
      arrowSize: style.arrowSize,
      textHeight: style.textHeight,
      textGap: style.landingGap,
      leaderLanding: style.dogleg ? style.landingLength : 0,
    },
  };
}
