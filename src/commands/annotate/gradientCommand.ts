import { DEFAULT_APPEARANCE, type HatchEntity } from "../../engine/scene/entity";
import { makeHatchFields, type GradientKind } from "../../engine/scene/hatch";
import { t } from "../../i18n/t";
import { noteTiltedPlane } from "../planeGuard";
import type { CommandDef } from "../types";
import { acquireHatchBoundary } from "./hatchCommand";

const STYLE_KEYWORDS: Record<string, GradientKind> = {
  Linear: "linear",
  Cylinder: "cylinder",
  InvCylinder: "invCylinder",
  Spherical: "spherical",
  Hemispherical: "hemispherical",
  Curved: "curved",
};

const NAMED_COLORS: Record<string, string> = {
  red: "#ef4444",
  green: "#22c55e",
  blue: "#3b82f6",
  yellow: "#eab308",
  cyan: "#06b6d4",
  magenta: "#ec4899",
  white: "#ffffff",
  black: "#000000",
  gray: "#9ca3af",
  grey: "#9ca3af",
};

function parseColorInput(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (s in NAMED_COLORS) return NAMED_COLORS[s]!;
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  return null;
}

function resolveStyleKeyword(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  return Object.keys(STYLE_KEYWORDS).find((k) => k.toLowerCase() === clean) ?? null;
}

/**
 * GRADIENT (`gd`): fills a closed boundary with a two-colour linear,
 * cylindrical, spherical, hemispherical, or curved colour gradient.
 */
export const gradientCommand: CommandDef = {
  id: "annotate.gradient",
  title: "Gradient",
  aliases: ["gradient", "gd"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.hatch");

    const acquired = await acquireHatchBoundary(ctx);
    if (!acquired) return;

    const styleKeys = Object.keys(STYLE_KEYWORDS);
    const styleRes = await ctx.getString({
      prompt: t("gradient.prompt.style"),
      keywords: styleKeys,
      defaultValue: "Linear",
      validate: (v) =>
        resolveStyleKeyword(v) ? null : t("hatch.validate.oneOf", { options: styleKeys.join(", ") }),
    });
    if (styleRes.kind === "cancelled") return;
    const styleKey =
      styleRes.kind === "keyword"
        ? styleRes.keyword
        : resolveStyleKeyword(styleRes.value) ?? "Linear";
    const kind = STYLE_KEYWORDS[styleKey] ?? "linear";

    const c1Res = await ctx.getString({
      prompt: t("gradient.prompt.color1"),
      defaultValue: "#1e40af",
      validate: (v) => (parseColorInput(v) ? null : t("gradient.validate.color")),
    });
    if (c1Res.kind !== "string") return;
    const color1 = parseColorInput(c1Res.value)!;

    const c2Res = await ctx.getString({
      prompt: t("gradient.prompt.color2"),
      defaultValue: "#93c5fd",
      validate: (v) => (parseColorInput(v) ? null : t("gradient.validate.color")),
    });
    if (c2Res.kind !== "string") return;
    const color2 = parseColorInput(c2Res.value)!;

    const angleRes = await ctx.getValue({
      prompt: t("gradient.prompt.angle"),
      defaultValue: 0,
    });
    if (angleRes.kind === "cancelled") return;
    const deg = angleRes.kind === "value" ? angleRes.value : 0;
    const angle = (deg * Math.PI) / 180;

    const hatch: HatchEntity = {
      id: ctx.nextId(),
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(acquired.boundaryIds, acquired.loops, {
        patternName: "SOLID",
        islandMode: ctx.drawing.currentHatch.islandMode,
        gradient: { kind, color1, color2, angle, centered: true },
      }),
      ...(acquired.pickPoint ? { pickPoint: acquired.pickPoint } : {}),
    };

    ctx.commit([hatch], "Gradient");
    ctx.echo(t("gradient.echo.created", { kind: styleKey, color1, color2 }));
  },
};
