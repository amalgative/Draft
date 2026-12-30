import {
  DEFAULT_APPEARANCE,
  type Entity,
  type LineEntity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * Automated Light-Frame Wood, Cold-Formed Steel & CLT Panel Framing +
 * 1D Linear Stock Nesting Cut-List engine (`BIMFRAME` / `CUTLIST`).
 */

export type FramingSystemId = "wood_2x4" | "wood_2x6" | "cfs_steel" | "clt_panel";

export type FramingMemberRole =
  | "sole-plate"
  | "top-plate"
  | "common-stud"
  | "king-stud"
  | "jack-stud"
  | "header"
  | "sill-plate"
  | "cripple-stud"
  | "floor-joist"
  | "rim-joist"
  | "roof-truss"
  | "clt-panel";

export interface FramingMember {
  readonly memberId: string;
  readonly hostElementId: string;
  readonly role: FramingMemberRole;
  readonly profileCode: string;
  readonly lengthMm: number;
  readonly zBaseMm: number;
  readonly zTopMm: number;
}

export interface StockNestingResult {
  readonly stockLengthMm: number;
  readonly kerfMm: number;
  readonly stockBarsRequired: number;
  readonly totalCutLengthM: number;
  readonly wastePct: number;
}

export interface BimFramingOptions {
  readonly system: FramingSystemId;
  readonly spacingMm?: number;
  readonly stockLengthMm?: number;
  readonly levelId?: string;
}

export interface BimFramingReport {
  readonly system: FramingSystemId;
  readonly spacingMm: number;
  readonly wallsFramed: number;
  readonly floorsFramed: number;
  readonly roofsFramed: number;
  readonly members: readonly FramingMember[];
  readonly nesting: StockNestingResult;
  readonly previewEntities: readonly Entity[];
}

const PROFILE_CODES: Readonly<Record<FramingSystemId, { stud: string; header: string; joist: string }>> = {
  wood_2x4: { stud: "SPF-38x89", header: "DBL-38x235", joist: "SPF-38x235" },
  wood_2x6: { stud: "SPF-38x140", header: "DBL-38x286", joist: "SPF-38x286" },
  cfs_steel: { stud: "600S162-54", header: "1000S200-68", joist: "1000S200-68" },
  clt_panel: { stud: "CLT-5PLY-175", header: "CLT-LINTEL-175", joist: "CLT-5PLY-175" },
};

/** First-Fit-Decreasing 1D linear stock nesting optimizer for framing cut-lists. */
export function nestLinearCutList(
  members: readonly FramingMember[],
  stockLengthMm = 4880,
  kerfMm = 3,
): StockNestingResult {
  const stock = Math.max(1200, stockLengthMm);
  const kerf = Math.max(0, kerfMm);
  const lengths = members
    .map((m) => Math.max(50, Math.min(stock, Math.round(m.lengthMm))))
    .sort((a, b) => b - a);

  const bins: number[] = [];
  let totalCutMm = 0;

  for (const len of lengths) {
    totalCutMm += len;
    let placed = false;
    for (let i = 0; i < bins.length; i++) {
      if (bins[i]! >= len + kerf) {
        bins[i] = bins[i]! - len - kerf;
        placed = true;
        break;
      }
    }
    if (!placed) {
      bins.push(Math.max(0, stock - len));
    }
  }

  const totalStockMm = bins.length * stock;
  const wastePct =
    totalStockMm > 0
      ? Math.round(((totalStockMm - totalCutMm) / totalStockMm) * 1000) / 10
      : 0;

  return {
    stockLengthMm: stock,
    kerfMm: kerf,
    stockBarsRequired: bins.length,
    totalCutLengthM: Math.round((totalCutMm / 1000) * 100) / 100,
    wastePct: Math.max(0, wastePct),
  };
}

/**
 * Automatically frame BIM walls, floors, and roofs into constructible studs,
 * plates, headers, cripples, joists, trusses, or CLT panels.
 */
export function frameBimModel(
  model: ElementModel,
  nextId: () => string,
  opts: BimFramingOptions,
): BimFramingReport {
  const system = opts.system;
  const spacing = Math.max(200, opts.spacingMm ?? (system === "clt_panel" ? 2400 : 400));
  const profiles = PROFILE_CODES[system];

  const members: FramingMember[] = [];
  const previewEntities: Entity[] = [];
  let memberSeq = 1;
  let wallsFramed = 0;
  let floorsFramed = 0;
  let roofsFramed = 0;

  const pushMember = (
    hostElementId: string,
    role: FramingMemberRole,
    profileCode: string,
    lengthMm: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    zBaseMm: number,
    zTopMm: number,
  ) => {
    const memberId = "FR-" + String(memberSeq++);
    members.push({
      memberId,
      hostElementId,
      role,
      profileCode,
      lengthMm: Math.round(lengthMm),
      zBaseMm: Math.round(zBaseMm),
      zTopMm: Math.round(zTopMm),
    });
    const line: LineEntity = {
      id: nextId(),
      type: "line",
      layerId: "BIM_FRAMING",
      ...DEFAULT_APPEARANCE,
      color: system === "cfs_steel" ? "#38bdf8" : "#d97706",
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      elevation: zBaseMm,
    };
    previewEntities.push(line);
  };

  // Index hosted openings by host wall ID
  const openingsByWall = new Map<
    string,
    { distMm: number; widthMm: number; sillMm: number; heightMm: number }[]
  >();
  for (const el of model.elements()) {
    if (
      (el.category === "door" || el.category === "window" || el.category === "opening") &&
      el.host.kind === "element"
    ) {
      const ty = model.type(el.typeId);
      const distMm = Number(el.parameters[DISTANCE_PARAMETER] ?? 1000);
      const widthMm = Number(el.parameters[WIDTH_PARAMETER] ?? ty?.values[WIDTH_PARAMETER] ?? 900);
      const heightMm = Number(
        el.parameters[HEIGHT_PARAMETER] ??
          ty?.values[HEIGHT_PARAMETER] ??
          (el.category === "window" ? 1200 : 2100),
      );
      const sillMm = Number(
        el.parameters[SILL_PARAMETER] ??
          ty?.values[SILL_PARAMETER] ??
          (el.category === "window" ? 900 : 0),
      );
      let list = openingsByWall.get(el.host.id);
      if (!list) {
        list = [];
        openingsByWall.set(el.host.id, list);
      }
      list.push({ distMm, widthMm, sillMm, heightMm });
    }
  }

  for (const el of model.elements()) {
    if (opts.levelId && el.level !== opts.levelId) continue;
    const lvZ = model.level(el.level)?.elevation ?? 0;
    const ty = model.type(el.typeId);

    if (el.category === "wall" && el.location?.kind === "line") {
      const { start, end } = el.location;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      if (len < 150) continue;
      wallsFramed++;

      const ux = dx / len;
      const uy = dy / len;
      const wallH = Number(el.parameters.height ?? ty?.values.height ?? 3000);
      const plateT = 38;
      const studH = Math.max(300, wallH - plateT * 3);
      const openings = openingsByWall.get(el.id) ?? [];

      if (system === "clt_panel") {
        const panelCount = Math.max(1, Math.ceil(len / spacing));
        const step = len / panelCount;
        for (let i = 0; i < panelCount; i++) {
          const s0 = i * step;
          const s1 = (i + 1) * step;
          pushMember(
            el.id,
            "clt-panel",
            profiles.stud,
            wallH,
            start.x + ux * s0,
            start.y + uy * s0,
            start.x + ux * s1,
            start.y + uy * s1,
            lvZ,
            lvZ + wallH,
          );
        }
        continue;
      }

      // Sole plate + double top plates
      pushMember(el.id, "sole-plate", profiles.stud, len, start.x, start.y, end.x, end.y, lvZ, lvZ + plateT);
      pushMember(el.id, "top-plate", profiles.stud, len, start.x, start.y, end.x, end.y, lvZ + wallH - plateT * 2, lvZ + wallH - plateT);
      pushMember(el.id, "top-plate", profiles.stud, len, start.x, start.y, end.x, end.y, lvZ + wallH - plateT, lvZ + wallH);

      // Regular studs skipping inside openings
      const studCount = Math.max(1, Math.ceil(len / spacing));
      for (let i = 0; i <= studCount; i++) {
        const s = Math.min(len, i * spacing);
        const insideOpening = openings.some((op) => s > op.distMm + 20 && s < op.distMm + op.widthMm - 20);
        const px = start.x + ux * s;
        const py = start.y + uy * s;
        if (!insideOpening) {
          pushMember(el.id, "common-stud", profiles.stud, studH, px, py, px + ux * 38, py + uy * 38, lvZ + plateT, lvZ + wallH - plateT * 2);
        }
      }

      // Opening framing: king studs, jack studs, header, sill & cripples
      for (const op of openings) {
        const sLeft = Math.max(0, op.distMm);
        const sRight = Math.min(len, op.distMm + op.widthMm);
        const headZ = lvZ + op.sillMm + op.heightMm;
        const lx = start.x + ux * sLeft;
        const ly = start.y + uy * sLeft;
        const rx = start.x + ux * sRight;
        const ry = start.y + uy * sRight;

        // King studs (full height)
        pushMember(el.id, "king-stud", profiles.stud, studH, lx, ly, lx + ux * 38, ly + uy * 38, lvZ + plateT, lvZ + wallH - plateT * 2);
        pushMember(el.id, "king-stud", profiles.stud, studH, rx, ry, rx - ux * 38, ry - uy * 38, lvZ + plateT, lvZ + wallH - plateT * 2);

        // Jack (trimmer) studs supporting header
        const jackH = Math.max(200, op.sillMm + op.heightMm - plateT);
        pushMember(el.id, "jack-stud", profiles.stud, jackH, lx, ly, lx + ux * 38, ly + uy * 38, lvZ + plateT, headZ);
        pushMember(el.id, "jack-stud", profiles.stud, jackH, rx, ry, rx - ux * 38, ry - uy * 38, lvZ + plateT, headZ);

        // Header
        pushMember(el.id, "header", profiles.header, op.widthMm + 76, lx, ly, rx, ry, headZ, headZ + 235);

        // Window sill + cripples
        if (op.sillMm > 100) {
          pushMember(el.id, "sill-plate", profiles.stud, op.widthMm, lx, ly, rx, ry, lvZ + op.sillMm - plateT, lvZ + op.sillMm);
          const cripCount = Math.max(1, Math.floor(op.widthMm / spacing));
          for (let c = 1; c <= cripCount; c++) {
            const sc = sLeft + (op.widthMm * c) / (cripCount + 1);
            const cx = start.x + ux * sc;
            const cy = start.y + uy * sc;
            pushMember(el.id, "cripple-stud", profiles.stud, op.sillMm - plateT * 2, cx, cy, cx + ux * 38, cy + uy * 38, lvZ + plateT, lvZ + op.sillMm - plateT);
          }
        }
      }
    } else if ((el.category === "floor" || el.category === "roof") && el.location?.kind === "boundary" && el.location.points.length >= 3) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of el.location.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const spanX = maxX - minX;
      const spanY = maxY - minY;
      if (spanX < 400 || spanY < 400) continue;

      const isRoof = el.category === "roof";
      if (isRoof) roofsFramed++;
      else floorsFramed++;

      const role: FramingMemberRole = isRoof ? "roof-truss" : "floor-joist";
      const zPlane = isRoof ? lvZ + 3000 : lvZ;

      // Span joists/trusses across the shorter dimension
      if (spanX <= spanY) {
        const count = Math.max(2, Math.ceil(spanY / spacing));
        for (let i = 0; i <= count; i++) {
          const y = minY + (spanY * i) / count;
          pushMember(el.id, role, profiles.joist, spanX, minX, y, maxX, y, zPlane, zPlane + 235);
        }
        pushMember(el.id, "rim-joist", profiles.joist, spanY, minX, minY, minX, maxY, zPlane, zPlane + 235);
        pushMember(el.id, "rim-joist", profiles.joist, spanY, maxX, minY, maxX, maxY, zPlane, zPlane + 235);
      } else {
        const count = Math.max(2, Math.ceil(spanX / spacing));
        for (let i = 0; i <= count; i++) {
          const x = minX + (spanX * i) / count;
          pushMember(el.id, role, profiles.joist, spanY, x, minY, x, maxY, zPlane, zPlane + 235);
        }
        pushMember(el.id, "rim-joist", profiles.joist, spanX, minX, minY, maxX, minY, zPlane, zPlane + 235);
        pushMember(el.id, "rim-joist", profiles.joist, spanX, minX, maxY, maxX, maxY, zPlane, zPlane + 235);
      }
    }
  }

  const nesting = nestLinearCutList(members, opts.stockLengthMm ?? 4880, 3);
  return {
    system,
    spacingMm: spacing,
    wallsFramed,
    floorsFramed,
    roofsFramed,
    members,
    nesting,
    previewEntities,
  };
}

/** Build a 2D cut-list grid suitable for CSV download or Amalgative Sequence upsert. */
export function formatFramingCutListGrid(report: BimFramingReport): string[][] {
  return [
    ["memberId", "hostElementId", "role", "profileCode", "lengthMm", "zBaseMm", "zTopMm"],
    ...report.members.map((m) => [
      m.memberId,
      m.hostElementId,
      m.role,
      m.profileCode,
      String(m.lengthMm),
      String(m.zBaseMm),
      String(m.zTopMm),
    ]),
  ];
}

export function formatFramingCutListCsv(report: BimFramingReport): string {
  return formatGridCsv(formatFramingCutListGrid(report));
}
