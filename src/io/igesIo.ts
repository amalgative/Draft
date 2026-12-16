import { nurbsSurface, v3 } from "@amalgative/geometry-kernel";
import type { Point } from "../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  type Entity,
  type SplineEntity,
  type SurfaceEntity,
} from "../engine/scene/entity";
import { defaultNurbsTol, makeNurbsSurfaceEntity } from "../engine/nurbs/surfaceOps";
import { worldNurbsFaces } from "../engine/nurbs/brepOps";
import { PRODUCT_NAME } from "../product";

export type IgesRefusal = "notIges" | "empty";

export type IgesImportResult =
  | {
      readonly ok: true;
      readonly entities: Entity[];
      readonly unitCode: number;
      readonly skippedTypes: ReadonlyMap<number, number>;
    }
  | { readonly ok: false; readonly refusal: IgesRefusal };

interface IgesDeRecord {
  readonly type: number;
  readonly paramPtr: number;
  readonly paramLines: number;
  readonly form: number;
}

const fmtNum = (n: number): string => {
  const r = Number(n.toFixed(6));
  return Object.is(r, -0) ? "0" : String(r);
};

const padCol80 = (text: string, sec: "S" | "G" | "D" | "P" | "T", seq: number): string => {
  const body = text.slice(0, 72).padEnd(72, " ");
  const numStr = String(seq).padStart(7, " ");
  return `${body}${sec}${numStr}`;
};

const dField = (val: string | number): string => String(val).slice(0, 8).padStart(8, " ");

function hollerith(s: string): string {
  return `${s.length}H${s}`;
}

function unescapeHollerith(tok: string): string {
  const m = /^\s*\d+H(.*)$/i.exec(tok);
  return m ? m[1] : tok.trim();
}

function splitIgesLines(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.length >= 73);
}

/** Parse fixed-width 80-column IGES 5.3 text into Draft entities. */
export function readIges(
  text: string,
  nextId: () => string,
  layerId = "0",
): IgesImportResult {
  const lines = splitIgesLines(text);
  if (lines.length === 0) return { ok: false, refusal: "notIges" };

  const startLines: string[] = [];
  const globalLines: string[] = [];
  const deRawLines: string[] = [];
  const paramLines = new Map<number, string>();
  let hasTerminate = false;

  for (const line of lines) {
    const sec = line[72];
    const seq = Number(line.slice(73, 80).trim());
    if (sec === "S") startLines.push(line.slice(0, 72));
    else if (sec === "G") globalLines.push(line.slice(0, 72));
    else if (sec === "D") deRawLines.push(line);
    else if (sec === "P" && Number.isFinite(seq)) paramLines.set(seq, line.slice(0, 64));
    else if (sec === "T") hasTerminate = true;
  }

  if (!hasTerminate && deRawLines.length === 0 && globalLines.length === 0) {
    return { ok: false, refusal: "notIges" };
  }

  let paramDelim = ",";
  let recordDelim = ";";
  let unitCode = 2; // mm default
  const globalJoined = globalLines.map((l) => l.trimEnd()).join("");
  if (globalJoined.length >= 2) {
    const pMatch = /^\d+H(.)/i.exec(globalJoined.trimStart());
    if (pMatch) paramDelim = pMatch[1];
    const gTokens = globalJoined.split(paramDelim);
    if (gTokens[1]) {
      const rStr = unescapeHollerith(gTokens[1]);
      if (rStr.length > 0) recordDelim = rStr[0];
    }
    const uNum = Number(gTokens[13]);
    if (Number.isInteger(uNum) && uNum >= 1 && uNum <= 11) unitCode = uNum;
  }

  const des: IgesDeRecord[] = [];
  for (let i = 0; i + 1 < deRawLines.length; i += 2) {
    const l1 = deRawLines[i]!;
    const l2 = deRawLines[i + 1]!;
    if (l1[72] !== "D" || l2[72] !== "D") continue;
    const type = Number(l1.slice(0, 8).trim());
    const paramPtr = Number(l1.slice(8, 16).trim());
    const paramLinesCount = Math.max(1, Number(l2.slice(24, 32).trim()) || 1);
    const form = Number(l2.slice(32, 40).trim()) || 0;
    if (Number.isFinite(type) && Number.isFinite(paramPtr)) {
      des.push({ type, paramPtr, paramLines: paramLinesCount, form });
    }
  }

  const entities: Entity[] = [];
  const skippedTypes = new Map<number, number>();
  const tol = defaultNurbsTol();

  const bumpSkip = (code: number) => {
    skippedTypes.set(code, (skippedTypes.get(code) ?? 0) + 1);
  };

  for (const de of des) {
    let rawParams = "";
    for (let k = 0; k < de.paramLines; k++) {
      rawParams += paramLines.get(de.paramPtr + k) ?? "";
    }
    const endIdx = rawParams.indexOf(recordDelim);
    const body = (endIdx >= 0 ? rawParams.slice(0, endIdx) : rawParams).trim();
    const nums = body.split(paramDelim).map((s) => Number(s.trim()));

    switch (de.type) {
      case 110: {
        // Line: 110, x1, y1, z1, x2, y2, z2
        if (nums.length >= 7 && nums.slice(1, 7).every(Number.isFinite)) {
          const line = makeLine(
            nextId(),
            { x: nums[1]!, y: nums[2]! },
            { x: nums[4]!, y: nums[5]! },
            layerId,
          );
          const avgZ = (nums[3]! + nums[6]!) * 0.5;
          if (Math.abs(avgZ) > 1e-9) line.elevation = avgZ;
          entities.push(line);
        }
        break;
      }
      case 100: {
        // Circular Arc: 100, zt, x0, y0, x1, y1, x2, y2
        if (nums.length >= 8 && nums.slice(1, 8).every(Number.isFinite)) {
          const zt = nums[1]!;
          const cx = nums[2]!;
          const cy = nums[3]!;
          const x1 = nums[4]!;
          const y1 = nums[5]!;
          const x2 = nums[6]!;
          const y2 = nums[7]!;
          const r = Math.hypot(x1 - cx, y1 - cy);
          if (r > 1e-9) {
            if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) {
              const c = makeCircle(nextId(), { x: cx, y: cy }, r, layerId);
              if (Math.abs(zt) > 1e-9) c.elevation = zt;
              entities.push(c);
            } else {
              const startAngle = Math.atan2(y1 - cy, x1 - cx);
              const endAngle = Math.atan2(y2 - cy, x2 - cx);
              const a = makeArc(nextId(), { center: { x: cx, y: cy }, radius: r, startAngle, endAngle }, layerId);
              if (Math.abs(zt) > 1e-9) a.elevation = zt;
              entities.push(a);
            }
          }
        }
        break;
      }
      case 116: {
        // Point: 116, x, y, z
        if (nums.length >= 4 && nums.slice(1, 4).every(Number.isFinite)) {
          const p = makePoint(nextId(), { x: nums[1]!, y: nums[2]! }, layerId);
          if (Math.abs(nums[3]!) > 1e-9) p.elevation = nums[3]!;
          entities.push(p);
        }
        break;
      }
      case 106: {
        // Copious Data: 106, ip (1=2D, 2=3D), n, [z_const if ip=1], coords...
        const ip = nums[1];
        const count = nums[2];
        if ((ip === 1 || ip === 2) && Number.isInteger(count) && count >= 2) {
          const pts: Point[] = [];
          let elev = 0;
          let cursor = 3;
          if (ip === 1) {
            elev = Number.isFinite(nums[cursor]) ? nums[cursor]! : 0;
            cursor++;
            for (let i = 0; i < count && cursor + 1 < nums.length; i++, cursor += 2) {
              const x = nums[cursor]!;
              const y = nums[cursor + 1]!;
              if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y });
            }
          } else {
            for (let i = 0; i < count && cursor + 2 < nums.length; i++, cursor += 3) {
              const x = nums[cursor]!;
              const y = nums[cursor + 1]!;
              const z = nums[cursor + 2]!;
              if (i === 0 && Number.isFinite(z)) elev = z;
              if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y });
            }
          }
          if (pts.length >= 2) {
            const poly = makePolyline(
              nextId(),
              pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
              false,
              layerId,
            );
            if (Math.abs(elev) > 1e-9) poly.elevation = elev;
            entities.push(poly);
          }
        }
        break;
      }
      case 126: {
        // Rational B-Spline Curve: 126, K, M, p1, p2, p3, p4, T..., W..., XYZ..., V0, V1
        const K = nums[1];
        const M = nums[2];
        const nCtrl = K + 1;
        const nKnots = K + M + 2;
        if (Number.isInteger(K) && Number.isInteger(M) && K >= 1 && M >= 1) {
          const knotsStart = 7;
          const weightsStart = knotsStart + nKnots;
          const ctrlStart = weightsStart + nCtrl;
          const needLen = ctrlStart + nCtrl * 3;
          if (nums.length >= needLen) {
            const knots = nums.slice(knotsStart, weightsStart);
            const weights = nums.slice(weightsStart, ctrlStart);
            const controls: Point[] = [];
            let elev = 0;
            for (let i = 0; i < nCtrl; i++) {
              const x = nums[ctrlStart + i * 3]!;
              const y = nums[ctrlStart + i * 3 + 1]!;
              const z = nums[ctrlStart + i * 3 + 2]!;
              if (i === 0 && Number.isFinite(z)) elev = z;
              controls.push({ x, y });
            }
            const closed = Boolean(nums[4]);
            const isRational = weights.some((w) => Math.abs(w - 1) > 1e-6);
            const spline: SplineEntity = {
              id: nextId(),
              type: "spline",
              points: controls.slice(),
              closed,
              nurbs: {
                degree: M,
                controls,
                knots,
                ...(isRational ? { weights } : {}),
              },
              ...(Math.abs(elev) > 1e-9 ? { elevation: elev } : {}),
              layerId,
              ...DEFAULT_APPEARANCE,
            };
            entities.push(spline);
          }
        }
        break;
      }
      case 128: {
        // Rational B-Spline Surface
        const K1 = nums[1];
        const K2 = nums[2];
        const M1 = nums[3];
        const M2 = nums[4];
        if (
          Number.isInteger(K1) &&
          Number.isInteger(K2) &&
          Number.isInteger(M1) &&
          Number.isInteger(M2) &&
          K1 >= 1 &&
          K2 >= 1
        ) {
          const nu = K1 + 1;
          const nv = K2 + 1;
          const nKnotsU = K1 + M1 + 2;
          const nKnotsV = K2 + M2 + 2;
          const knotsUStart = 10;
          const knotsVStart = knotsUStart + nKnotsU;
          const weightsStart = knotsVStart + nKnotsV;
          const ctrlStart = weightsStart + nu * nv;
          if (nums.length >= ctrlStart + nu * nv * 3) {
            const knotsU = nums.slice(knotsUStart, knotsVStart);
            const knotsV = nums.slice(knotsVStart, weightsStart);
            const rawWeights = nums.slice(weightsStart, ctrlStart);
            const controls = [];
            const weights: number[][] = [];
            const hasWeights = rawWeights.some((w) => Math.abs(w - 1) > 1e-6);
            for (let i = 0; i < nu; i++) {
              const row = [];
              const wRow: number[] = [];
              for (let j = 0; j < nv; j++) {
                // IGES Type 128 orders v outer or u inner: u varies fastest
                const idx = j * nu + i;
                const pOff = ctrlStart + idx * 3;
                row.push(v3(nums[pOff]!, nums[pOff + 1]!, nums[pOff + 2]!));
                wRow.push(rawWeights[idx] ?? 1);
              }
              controls.push(row);
              weights.push(wRow);
            }
            const built = nurbsSurface(
              {
                degreeU: M1,
                degreeV: M2,
                knotsU,
                knotsV,
                controls,
                ...(hasWeights ? { weights } : {}),
              },
              tol,
            );
            if (built.ok) {
              const entRes = makeNurbsSurfaceEntity(nextId(), [built.value], "IGES Surface", layerId, tol);
              if (entRes.ok) entities.push(entRes.value);
            } else {
              bumpSkip(128);
            }
          }
        }
        break;
      }
      default:
        bumpSkip(de.type);
        break;
    }
  }

  if (entities.length === 0 && des.length === 0) {
    return { ok: false, refusal: "empty" };
  }
  return { ok: true, entities, unitCode, skippedTypes };
}

function wrapParamRecord(
  params: readonly string[],
  deSeq: number,
  startPSeq: number,
): string[] {
  const full = `${params.join(",")};`;
  const lines: string[] = [];
  let cursor = 0;
  let seq = startPSeq;
  while (cursor < full.length) {
    const chunk = full.slice(cursor, cursor + 64).padEnd(64, " ");
    const dePtr = String(deSeq).padStart(8, " ");
    const seqStr = String(seq++).padStart(7, " ");
    lines.push(`${chunk}${dePtr}P${seqStr}`);
    cursor += 64;
  }
  return lines;
}

/** Serialize Draft 2D/3D curves and NURBS surfaces into 80-column IGES 5.3 text. */
export function exportIges(
  entities: readonly Entity[],
  units: "MM" | "IN" = "MM",
): string {
  const sLines = [padCol80(["IGES", "5.3", "export", PRODUCT_NAME].join(" "), "S", 1)];

  const unitCode = units === "IN" ? 1 : 2;
  const unitName = units === "IN" ? "IN" : "MM";
  const gText = [
    hollerith(","),
    hollerith(";"),
    hollerith("Draft"),
    hollerith("draft.igs"),
    hollerith(PRODUCT_NAME),
    hollerith("0.7.0"),
    "32",
    "38",
    "6",
    "308",
    "15",
    hollerith("Draft"),
    "1.0",
    String(unitCode),
    hollerith(unitName),
    "1",
    "0.01",
    hollerith("20261215.000000"),
    "0.0001",
    "10000.0",
    hollerith("Amalgative"),
    hollerith("Amalgative"),
    "11",
    "0",
    hollerith("20261215.000000"),
  ].join(",") + ";";

  const gLines: string[] = [];
  for (let i = 0, seq = 1; i < gText.length; i += 72, seq++) {
    gLines.push(padCol80(gText.slice(i, i + 72), "G", seq));
  }

  const dLines: string[] = [];
  const pLines: string[] = [];
  const tol = defaultNurbsTol();

  const appendEntity = (typeCode: number, params: string[]) => {
    const deSeq = dLines.length + 1;
    const pStart = pLines.length + 1;
    const wrapped = wrapParamRecord(params, deSeq, pStart);
    pLines.push(...wrapped);

    const line1 =
      dField(typeCode) +
      dField(pStart) +
      dField(0) +
      dField(0) +
      dField(0) +
      dField(0) +
      dField(0) +
      dField(0) +
      dField("00000000");
    const line2 =
      dField(typeCode) +
      dField(0) +
      dField(0) +
      dField(wrapped.length) +
      dField(0) +
      dField(0) +
      dField(0) +
      dField(`IGES${typeCode}`) +
      dField(0);
    dLines.push(padCol80(line1, "D", deSeq));
    dLines.push(padCol80(line2, "D", deSeq + 1));
  };

  for (const e of entities) {
    const z = e.elevation ?? 0;
    switch (e.type) {
      case "line":
        appendEntity(110, [
          "110",
          fmtNum(e.a.x),
          fmtNum(e.a.y),
          fmtNum(z),
          fmtNum(e.b.x),
          fmtNum(e.b.y),
          fmtNum(z),
        ]);
        break;
      case "circle":
        appendEntity(100, [
          "100",
          fmtNum(z),
          fmtNum(e.center.x),
          fmtNum(e.center.y),
          fmtNum(e.center.x + e.radius),
          fmtNum(e.center.y),
          fmtNum(e.center.x + e.radius),
          fmtNum(e.center.y),
        ]);
        break;
      case "arc": {
        const x1 = e.center.x + e.radius * Math.cos(e.startAngle);
        const y1 = e.center.y + e.radius * Math.sin(e.startAngle);
        const x2 = e.center.x + e.radius * Math.cos(e.endAngle);
        const y2 = e.center.y + e.radius * Math.sin(e.endAngle);
        appendEntity(100, [
          "100",
          fmtNum(z),
          fmtNum(e.center.x),
          fmtNum(e.center.y),
          fmtNum(x1),
          fmtNum(y1),
          fmtNum(x2),
          fmtNum(y2),
        ]);
        break;
      }
      case "point":
        appendEntity(116, ["116", fmtNum(e.at.x), fmtNum(e.at.y), fmtNum(z), "0"]);
        break;
      case "polyline": {
        const pts = e.closed && e.vertices.length > 0 ? [...e.vertices, e.vertices[0]!] : e.vertices;
        if (pts.length >= 2) {
          const params = ["106", "1", String(pts.length), fmtNum(z)];
          for (const v of pts) {
            params.push(fmtNum(v.x), fmtNum(v.y));
          }
          appendEntity(106, params);
        }
        break;
      }
      case "spline": {
        if (e.nurbs && e.nurbs.controls.length >= 2) {
          const K = e.nurbs.controls.length - 1;
          const M = e.nurbs.degree;
          const weights = e.nurbs.weights ?? e.nurbs.controls.map(() => 1);
          const u0 = e.nurbs.knots[0] ?? 0;
          const u1 = e.nurbs.knots[e.nurbs.knots.length - 1] ?? 1;
          const params = [
            "126",
            String(K),
            String(M),
            "1",
            e.closed ? "1" : "0",
            weights.every((w) => Math.abs(w - 1) < 1e-6) ? "1" : "0",
            "0",
            ...e.nurbs.knots.map(fmtNum),
            ...weights.map(fmtNum),
          ];
          for (const c of e.nurbs.controls) {
            params.push(fmtNum(c.x), fmtNum(c.y), fmtNum(z));
          }
          params.push(fmtNum(u0), fmtNum(u1));
          appendEntity(126, params);
        } else if (e.points.length >= 2) {
          const K = e.points.length - 1;
          const M = Math.min(3, K);
          const knots: number[] = [];
          for (let i = 0; i <= M; i++) knots.push(0);
          const inner = K - M;
          for (let i = 1; i <= inner; i++) knots.push(i / (inner + 1));
          for (let i = 0; i <= M; i++) knots.push(1);
          const weights = e.points.map(() => "1");
          const params = ["126", String(K), String(M), "1", e.closed ? "1" : "0", "1", "0"];
          params.push(...knots.map(fmtNum), ...weights);
          for (const p of e.points) params.push(fmtNum(p.x), fmtNum(p.y), fmtNum(z));
          params.push("0", "1");
          appendEntity(126, params);
        }
        break;
      }
      case "surface": {
        const nurbsRes = worldNurbsFaces(e as SurfaceEntity, tol);
        if (!nurbsRes.ok) break;
        for (const s of nurbsRes.value) {
          const nu = s.controls.length;
          const nv = s.controls[0]?.length ?? 0;
          if (nu < 2 || nv < 2) continue;
          const K1 = nu - 1;
          const K2 = nv - 1;
          const u0 = s.knotsU[0] ?? 0;
          const u1 = s.knotsU[s.knotsU.length - 1] ?? 1;
          const v0 = s.knotsV[0] ?? 0;
          const v1 = s.knotsV[s.knotsV.length - 1] ?? 1;
          const params: string[] = [
            "128",
            String(K1),
            String(K2),
            String(s.degreeU),
            String(s.degreeV),
            "0",
            "0",
            s.weights ? "0" : "1",
            "0",
            "0",
            ...s.knotsU.map(fmtNum),
            ...s.knotsV.map(fmtNum),
          ];
          for (let j = 0; j < nv; j++) {
            for (let i = 0; i < nu; i++) {
              params.push(fmtNum(s.weights?.[i]?.[j] ?? 1));
            }
          }
          for (let j = 0; j < nv; j++) {
            for (let i = 0; i < nu; i++) {
              const cp = s.controls[i]![j]!;
              params.push(fmtNum(cp.x), fmtNum(cp.y), fmtNum(cp.z));
            }
          }
          params.push(fmtNum(u0), fmtNum(u1), fmtNum(v0), fmtNum(v1));
          appendEntity(128, params);
        }
        break;
      }
      default:
        break;
    }
  }

  const tText =
    "S" +
    String(sLines.length).padStart(7, " ") +
    "G" +
    String(gLines.length).padStart(7, " ") +
    "D" +
    String(dLines.length).padStart(7, " ") +
    "P" +
    String(pLines.length).padStart(7, " ");
  const tLines = [padCol80(tText, "T", 1)];

  return [...sLines, ...gLines, ...dLines, ...pLines, ...tLines].join("\n") + "\n";
}
