import type { BaseUnit } from "../engine/units/units";
import { unitScaleFactor } from "../engine/units/units";
import type { Point } from "../engine/geometry/vec";
import { pt } from "../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
} from "../engine/scene/entity";

/**
 * Redline → Draft markup importer supporting:
 *   1. PDF XFDF XML (`<xfdf><annots>...</annots></xfdf>`)
 *   2. Amalgative Redline Huddle / Plan Room markup JSON (`{ markups | annotations | items }`)
 *
 * Converts PDF point coordinates (72 pt/in) into current drawing units and
 * maps markups to Draft entities placed onto a dedicated non-plotting
 * `REDLINE-MARKUPS` layer (`plot: false`, accent color `#e11d48`).
 */

export const REDLINE_MARKUPS_LAYER = "REDLINE-MARKUPS";
export const REDLINE_MARKUPS_COLOR = "#e11d48";
const POINTS_PER_INCH = 72;

export interface ImportedMarkupItem {
  readonly kind: string;
  readonly author?: string;
  readonly subject?: string;
  readonly status?: string;
  readonly text?: string;
  readonly color?: string;
  readonly page?: number;
  readonly rect?: readonly [number, number, number, number];
  readonly start?: Point;
  readonly end?: Point;
  readonly vertices?: readonly Point[];
  readonly strokes?: readonly (readonly Point[])[];
}

export interface XfdfImportOptions {
  readonly nextId: () => string;
  readonly layerId: string;
  readonly baseUnit?: BaseUnit;
  readonly origin?: Point;
  /** Default text height in drawing units when annotation provides none. */
  readonly textHeight?: number;
  /** Optional 0-based PDF page filter. */
  readonly pageFilter?: number;
}

export interface XfdfImportResult {
  readonly entities: Entity[];
  readonly count: number;
  readonly authors: readonly string[];
}

/** Drawing units per PDF point (`1/72"`). */
export function drawingUnitsPerPdfPoint(baseUnit: BaseUnit = "inches"): number {
  const inchesToDrawing = unitScaleFactor("inches", baseUnit) ?? 1;
  return inchesToDrawing / POINTS_PER_INCH;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    attrs[m[1]!] = unescapeXml(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

function parseNumberList(raw: string | undefined): number[] {
  if (!raw) return [];
  return raw
    .trim()
    .split(/[\s,;]+/)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));
}

function toPointPairs(nums: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    out.push({ x: nums[i]!, y: nums[i + 1]! });
  }
  return out;
}

function firstTagText(inner: string, tagName: string): string | undefined {
  const m = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`, "i").exec(inner);
  if (!m) return undefined;
  const stripped = m[1]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return stripped ? unescapeXml(stripped) : undefined;
}

/** Parse XFDF XML text into normalized markup items. */
export function parseXfdfXml(xml: string): ImportedMarkupItem[] {
  const items: ImportedMarkupItem[] = [];
  const annotsMatch = /<annots\b[^>]*>([\s\S]*?)<\/annots>/i.exec(xml);
  const body = annotsMatch ? annotsMatch[1]! : xml;

  const tagRe = /<(text|freetext|line|polyline|polygon|square|circle|ink|highlight|callout|stamp)\b([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(body)) !== null) {
    const kind = m[1]!.toLowerCase();
    const attrs = parseAttrs(m[2] ?? "");
    const inner = m[3] ?? "";

    const rectNums = parseNumberList(attrs.rect);
    const rect: readonly [number, number, number, number] | undefined =
      rectNums.length >= 4 ? [rectNums[0]!, rectNums[1]!, rectNums[2]!, rectNums[3]!] : undefined;

    const startNums = parseNumberList(attrs.start);
    const endNums = parseNumberList(attrs.end);
    const start = startNums.length >= 2 ? { x: startNums[0]!, y: startNums[1]! } : undefined;
    const end = endNums.length >= 2 ? { x: endNums[0]!, y: endNums[1]! } : undefined;

    const vertsMatch = /<vertices\b[^>]*>([\s\S]*?)<\/vertices>/i.exec(inner);
    const vertices = vertsMatch ? toPointPairs(parseNumberList(vertsMatch[1])) : undefined;

    const strokes: Point[][] = [];
    const gestureRe = /<gesture\b[^>]*>([\s\S]*?)<\/gesture>/gi;
    let gm: RegExpExecArray | null;
    while ((gm = gestureRe.exec(inner)) !== null) {
      const pts = toPointPairs(parseNumberList(gm[1]));
      if (pts.length >= 2) strokes.push(pts);
    }

    const contents =
      firstTagText(inner, "contents") ??
      firstTagText(inner, "contents-richtext") ??
      (attrs.contents ? attrs.contents : undefined);

    const page = attrs.page !== undefined && Number.isFinite(Number(attrs.page)) ? Number(attrs.page) : undefined;
    const author = attrs.title || attrs.author || undefined;
    const subject = attrs.subject || undefined;
    const status = attrs.state || attrs.status || undefined;

    items.push({
      kind,
      ...(author ? { author } : {}),
      ...(subject ? { subject } : {}),
      ...(status ? { status } : {}),
      ...(contents ? { text: contents } : {}),
      ...(attrs.color ? { color: attrs.color } : {}),
      ...(page !== undefined ? { page } : {}),
      ...(rect ? { rect } : {}),
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
      ...(vertices && vertices.length ? { vertices } : {}),
      ...(strokes.length ? { strokes } : {}),
    });
  }
  return items;
}

/** Parse Redline Huddle / Plan Room markup JSON into normalized items. */
export function parseRedlineMarkupJson(raw: unknown): ImportedMarkupItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? ((raw as { markups?: unknown; annotations?: unknown; items?: unknown }).markups ??
          (raw as { annotations?: unknown }).annotations ??
          (raw as { items?: unknown }).items ??
          [])
      : [];
  if (!Array.isArray(list)) return [];
  const items: ImportedMarkupItem[] = [];
  for (const row of list) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const kind = String(r.kind ?? r.type ?? r.subtype ?? "text").toLowerCase();
    const ptOf = (v: unknown): Point | undefined =>
      v && typeof v === "object" && typeof (v as { x?: unknown }).x === "number" && typeof (v as { y?: unknown }).y === "number"
        ? { x: (v as { x: number }).x, y: (v as { y: number }).y }
        : undefined;
    const vertsRaw = Array.isArray(r.vertices)
      ? r.vertices.map(ptOf).filter((p): p is Point => !!p)
      : Array.isArray(r.points)
        ? r.points.map(ptOf).filter((p): p is Point => !!p)
        : undefined;
    const rectRaw =
      Array.isArray(r.rect) && r.rect.length >= 4 && r.rect.every((n) => typeof n === "number")
        ? ([r.rect[0], r.rect[1], r.rect[2], r.rect[3]] as const)
        : typeof r.x === "number" && typeof r.y === "number" && typeof r.w === "number" && typeof r.h === "number"
          ? ([r.x, r.y, r.x + r.w, r.y + r.h] as const)
          : undefined;
    const start = ptOf(r.start);
    const end = ptOf(r.end);
    const strokesRaw = Array.isArray(r.strokes)
      ? (r.strokes as unknown[])
          .map((s) => (Array.isArray(s) ? s.map(ptOf).filter((p): p is Point => !!p) : []))
          .filter((s) => s.length >= 2)
      : undefined;
    const text =
      typeof r.text === "string"
        ? r.text
        : typeof r.contents === "string"
          ? r.contents
          : typeof r.comment === "string"
            ? r.comment
            : typeof r.label === "string"
              ? r.label
              : undefined;
    items.push({
      kind,
      ...(typeof r.author === "string" && r.author ? { author: r.author } : {}),
      ...(typeof r.subject === "string" && r.subject ? { subject: r.subject } : {}),
      ...(typeof r.status === "string" && r.status ? { status: r.status } : {}),
      ...(text ? { text } : {}),
      ...(typeof r.color === "string" && r.color ? { color: r.color } : {}),
      ...(typeof r.page === "number" ? { page: r.page } : {}),
      ...(rectRaw ? { rect: rectRaw } : {}),
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
      ...(vertsRaw && vertsRaw.length ? { vertices: vertsRaw } : {}),
      ...(strokesRaw && strokesRaw.length ? { strokes: strokesRaw } : {}),
    });
  }
  return items;
}

function formatMarkupLabel(item: ImportedMarkupItem): string | null {
  const body = item.text?.trim() || item.subject?.trim();
  const meta: string[] = [];
  if (item.author?.trim()) meta.push(item.author.trim());
  if (item.status?.trim()) meta.push(`[${item.status.trim()}]`);
  if (!body && meta.length === 0) return null;
  if (!body) return meta.join(" ");
  return meta.length ? meta.join(" ") + ": " + body : body;
}

/**
 * Convert parsed XFDF or JSON markup items into Draft entities on `options.layerId`.
 */
export function convertMarkupsToEntities(
  items: readonly ImportedMarkupItem[],
  options: XfdfImportOptions,
): XfdfImportResult {
  const scale = drawingUnitsPerPdfPoint(options.baseUnit ?? "inches");
  const ox = options.origin?.x ?? 0;
  const oy = options.origin?.y ?? 0;
  const mapPt = (p: Point): Point => pt(ox + p.x * scale, oy + p.y * scale);
  const mapPoly = (pts: readonly Point[]) => pts.map((p) => ({ ...mapPt(p), bulge: 0 }));
  const textHeight = options.textHeight ?? (unitScaleFactor("inches", options.baseUnit ?? "inches") ?? 1) * 0.14;
  const entities: Entity[] = [];
  const authorSet = new Set<string>();
  let count = 0;

  for (const item of items) {
    if (options.pageFilter !== undefined && item.page !== undefined && item.page !== options.pageFilter) {
      continue;
    }
    count++;
    if (item.author?.trim()) authorSet.add(item.author.trim());
    const app = item.color && /^#[0-9a-fA-F]{3,8}$/.test(item.color)
      ? { ...DEFAULT_APPEARANCE, color: item.color }
      : { ...DEFAULT_APPEARANCE, color: REDLINE_MARKUPS_COLOR };

    const append = (e: Entity) => {
      entities.push({ ...e, ...app });
    };

    const rectAnchor = (): Point =>
      item.rect
        ? mapPt({ x: item.rect[0], y: item.rect[3] })
        : item.start
          ? mapPt(item.start)
          : item.vertices?.[0]
            ? mapPt(item.vertices[0])
            : pt(ox, oy);

    if (item.kind === "line" && item.start && item.end) {
      append(makeLine(options.nextId(), mapPt(item.start), mapPt(item.end), options.layerId));
    } else if ((item.kind === "polyline" || item.kind === "polygon" || item.kind === "cloud") && item.vertices && item.vertices.length >= 2) {
      append(
        makePolyline(
          options.nextId(),
          mapPoly(item.vertices),
          item.kind === "polygon" || item.kind === "cloud",
          options.layerId,
        ),
      );
    } else if (item.kind === "ink" && item.strokes && item.strokes.length) {
      for (const stroke of item.strokes) {
        if (stroke.length >= 2) {
          append(makePolyline(options.nextId(), mapPoly(stroke), false, options.layerId));
        }
      }
    } else if (item.kind === "circle" && item.rect) {
      const [x1, y1, x2, y2] = item.rect;
      const cx = ((x1 + x2) / 2) * scale + ox;
      const cy = ((y1 + y2) / 2) * scale + oy;
      const rx = Math.abs(x2 - x1) * 0.5 * scale;
      const ry = Math.abs(y2 - y1) * 0.5 * scale;
      if (Math.abs(rx - ry) < 1e-4) {
        append(makeCircle(options.nextId(), pt(cx, cy), Math.max(rx, 1e-3), options.layerId));
      } else {
        const major = rx >= ry ? pt(Math.max(rx, 1e-3), 0) : pt(0, Math.max(ry, 1e-3));
        const ratio = Math.min(rx, ry) / Math.max(rx, ry, 1e-6);
        append(
          makeEllipse(
            options.nextId(),
            { center: pt(cx, cy), major, ratio: Math.max(ratio, 0.05) },
            options.layerId,
          ),
        );
      }
    } else if ((item.kind === "square" || item.kind === "rect" || item.kind === "highlight" || item.kind === "stamp") && item.rect) {
      const [x1, y1, x2, y2] = item.rect;
      append(
        makePolyline(
          options.nextId(),
          mapPoly([
            { x: x1, y: y1 },
            { x: x2, y: y1 },
            { x: x2, y: y2 },
            { x: x1, y: y2 },
          ]),
          true,
          options.layerId,
        ),
      );
    } else if (item.kind === "callout" && item.vertices && item.vertices.length >= 2) {
      append(makePolyline(options.nextId(), mapPoly(item.vertices), false, options.layerId));
    }

    const label = formatMarkupLabel(item);
    if (label) {
      const anchor = item.vertices?.length ? mapPt(item.vertices[item.vertices.length - 1]!) : rectAnchor();
      const wrapWidth = item.rect
        ? Math.max(Math.abs(item.rect[2] - item.rect[0]) * scale, textHeight * 12)
        : textHeight * 24;
      append(
        makeText(options.nextId(), anchor, label, textHeight, options.layerId, { wrapWidth }),
      );
    }
  }

  return { entities, count, authors: [...authorSet] };
}

/** Auto-detect XFDF XML vs Redline JSON text and convert to Draft entities. */
export function importMarkupsFromText(
  rawText: string,
  options: XfdfImportOptions,
): XfdfImportResult {
  const trimmed = rawText.trim();
  const items = trimmed.startsWith("<")
    ? parseXfdfXml(trimmed)
    : parseRedlineMarkupJson(JSON.parse(trimmed));
  return convertMarkupsToEntities(items, options);
}
