import {
  buildFcfBlockEntities,
  insertFcfBlock,
  type FcfRow,
  type FcfSpec,
  type GdtSymbol,
  type MaterialModifier,
} from "../../engine/gdt/fcf";
import { t } from "../../i18n/t";
import type { GhostBuffer } from "../ghost";
import type { CommandDef } from "../types";

const SYMBOL_KEYWORDS = [
  "Position",
  "Perpendicularity",
  "Parallelism",
  "Flatness",
  "Straightness",
  "Circularity",
  "Cylindricity",
  "Angularity",
  "ProfileLine",
  "ProfileSurface",
  "Concentricity",
  "Symmetry",
  "CircularRunout",
  "TotalRunout",
] as const;

const KEYWORD_TO_SYMBOL: Readonly<Record<(typeof SYMBOL_KEYWORDS)[number], GdtSymbol>> = {
  Position: "position",
  Perpendicularity: "perpendicularity",
  Parallelism: "parallelism",
  Flatness: "flatness",
  Straightness: "straightness",
  Circularity: "circularity",
  Cylindricity: "cylindricity",
  Angularity: "angularity",
  ProfileLine: "profileLine",
  ProfileSurface: "profileSurface",
  Concentricity: "concentricity",
  Symmetry: "symmetry",
  CircularRunout: "circularRunout",
  TotalRunout: "totalRunout",
};

function parseToleranceInput(raw: string): {
  tolerance: string;
  diameter: boolean;
  modifier?: MaterialModifier;
} {
  let s = raw.trim();
  let diameter = false;
  if (s.startsWith("Ø") || s.startsWith("ø") || /^[dD](?=\d|\.)/.test(s)) {
    diameter = true;
    s = s.slice(1).trim();
  }
  let modifier: MaterialModifier | undefined;
  const modMatch = /^(.*?)(?:\(([MLSmls])\)|([MLSmls]))$/.exec(s);
  if (modMatch && modMatch[1]?.trim()) {
    s = modMatch[1].trim();
    modifier = (modMatch[2] ?? modMatch[3])!.toUpperCase() as MaterialModifier;
  }
  return { tolerance: s || "0.05", diameter, modifier };
}

function parseDatumToken(token: string): { datum: string; mod?: MaterialModifier } | null {
  const s = token.trim();
  if (!s) return null;
  const m = /^([A-Za-z0-9-]+?)(?:\(([MLSmls])\))?$/.exec(s);
  if (!m) return { datum: s };
  return {
    datum: m[1]!,
    ...(m[2] ? { mod: m[2].toUpperCase() as MaterialModifier } : {}),
  };
}

function previewFcfAt(spec: FcfSpec, at: { x: number; y: number }, ghost: GhostBuffer): void {
  let pIdx = 0;
  const ents = buildFcfBlockEntities(spec, () => `preview-${++pIdx}`);
  for (const e of ents) {
    if (e.type === "line") {
      ghost.line({ x: at.x + e.a.x, y: at.y + e.a.y }, { x: at.x + e.b.x, y: at.y + e.b.y });
    } else if (e.type === "circle") {
      ghost.circle({ x: at.x + e.center.x, y: at.y + e.center.y }, e.radius);
    } else if (e.type === "arc") {
      ghost.arc({
        center: { x: at.x + e.center.x, y: at.y + e.center.y },
        radius: e.radius,
        startAngle: e.startAngle,
        endAngle: e.endAngle,
      });
    }
  }
}

/**
 * TOLERANCE — create an ASME Y14.5 GD&T Feature Control Frame block instance.
 */
export const toleranceCommand: CommandDef = {
  id: "annotate.tolerance",
  title: "Geometric Tolerance",
  aliases: ["tolerance", "tol", "gdt", "fcf"],

  async run(ctx) {
    const symVal = await ctx.getValue({
      prompt: t("tol.prompt.symbol"),
      keywords: [...SYMBOL_KEYWORDS],
      emptyKeyword: "Position",
    });
    if (symVal.kind === "cancelled") return;

    const kw =
      symVal.kind === "keyword"
        ? (symVal.keyword as (typeof SYMBOL_KEYWORDS)[number])
        : SYMBOL_KEYWORDS[symVal.value - 1];
    const symbol: GdtSymbol = (kw && KEYWORD_TO_SYMBOL[kw]) ?? "position";

    const tolRaw = await ctx.getString({
      prompt: t("tol.prompt.value"),
      defaultValue: "0.05",
    });
    if (tolRaw.kind === "cancelled") return;
    const tolStr = tolRaw.kind === "string" ? tolRaw.value : tolRaw.keyword;
    const parsedTol = parseToleranceInput(tolStr || "0.05");

    let modifier = parsedTol.modifier;
    if (!modifier) {
      const modVal = await ctx.getValue({
        prompt: t("tol.prompt.modifier"),
        keywords: ["None", "MMC", "LMC", "RFS"],
        emptyKeyword: "None",
      });
      if (modVal.kind === "cancelled") return;
      const modKw = modVal.kind === "keyword" ? modVal.keyword : "None";
      if (modKw === "MMC") modifier = "M";
      else if (modKw === "LMC") modifier = "L";
      else if (modKw === "RFS") modifier = "S";
    }

    const datumsRaw = await ctx.getString({
      prompt: t("tol.prompt.datums"),
      defaultValue: "",
    });
    if (datumsRaw.kind === "cancelled") return;
    const datumsStr = datumsRaw.kind === "string" ? datumsRaw.value : datumsRaw.keyword;
    const datumTokens = datumsStr
      .split(/[\s,;]+/)
      .map(parseDatumToken)
      .filter((x): x is { datum: string; mod?: MaterialModifier } => x !== null)
      .slice(0, 3);

    const textH = ctx.drawing.currentTextStyle.height || 0.125;
    const row: FcfRow = {
      symbol,
      ...(parsedTol.diameter ? { diameter: true } : {}),
      tolerance: parsedTol.tolerance,
      ...(modifier ? { modifier } : {}),
      ...(datumTokens[0]
        ? {
            datum1: datumTokens[0].datum,
            ...(datumTokens[0].mod ? { datum1Mod: datumTokens[0].mod } : {}),
          }
        : {}),
      ...(datumTokens[1]
        ? {
            datum2: datumTokens[1].datum,
            ...(datumTokens[1].mod ? { datum2Mod: datumTokens[1].mod } : {}),
          }
        : {}),
      ...(datumTokens[2]
        ? {
            datum3: datumTokens[2].datum,
            ...(datumTokens[2].mod ? { datum3Mod: datumTokens[2].mod } : {}),
          }
        : {}),
    };
    const spec: FcfSpec = { rows: [row], height: textH };

    const pt = await ctx.getPoint({
      prompt: t("tol.prompt.location"),
      onPreview: (p, ghost) => previewFcfAt(spec, p, ghost),
    });
    if (pt.kind !== "point") return;

    const { def } = insertFcfBlock(ctx.drawing, spec, pt.point, ctx.nextId, ctx.history);
    ctx.echo(t("tol.echo.created", { name: def.name }), "info");
  },
};
