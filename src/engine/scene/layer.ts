import { t, tPlural } from "../../i18n/t";
import { BY_BACKGROUND } from "./entity";

/**
 * Layers (spec.md §7.1). Entities resolve colour, linetype and lineweight
 * through their layer unless they override it individually.
 *
 * The four states are user-visible and distinct — see the table in spec.md
 * §7.1. In particular Off and Frozen are NOT the same thing: both hide, but
 * frozen also drops out of extents and regeneration.
 */
export type LayerId = string;

export interface Layer {
  readonly id: LayerId;
  name: string;
  color: string;
  /** Lineweight in millimetres. */
  lineweight: number;
  linetype: string;
  /** Off: hidden, but still counted in extents. */
  on: boolean;
  /** Frozen: hidden AND excluded from extents/regeneration. */
  frozen: boolean;
  /** Locked: visible but never selectable. */
  locked: boolean;
  /** Plottable: drawn on screen but optionally excluded from plots. */
  plot: boolean;
  /**
   * How much of the background shows through everything on this layer — 0
   * opaque, 1 invisible. See `EntityBase.transparency`, which is the same
   * quantity per object and defaults to this.
   *
   * ⚠ **Sparse, and absent means 0**, the rule `parent` and `plotStyle` already
   * follow: a drawing with no transparency anywhere writes no field.
   *
   * ⚠⚠ **This is where the transparency in the real drawings actually lives.**
   * `basement_v1.dxf` and `Amalagtive_template.dxf` each set it on exactly one
   * layer — `TBLK-TEXT-NOT FOR CONSTRUCTION`, at 0.502 — and every entity-level
   * 440 in the whole corpus is ByBlock, which resolves back to here. So a
   * reader that did entities and skipped layers would carry 1,231 inheritances
   * of a number nothing held.
   *
   * ⚠ DXF keeps it in XDATA under the `AcCmTransparency` application rather
   * than in a group of the LAYER record — a different read path from every
   * other field on this interface.
   */
  transparency?: number;
  /**
   * Name of the plot style its objects plot with (spec.md §13.1b). Absent takes
   * the table's default. Meaningless without a table on the layout, which is
   * why it is optional rather than defaulted to something.
   */
  plotStyle?: string;
  /**
   * §7.1's NESTED LAYERS: the layer this one hangs under, or absent for a
   * top-level layer.
   *
   * ⚠ **Sparse, and absent means top level** — a drawing with no hierarchy
   * writes no field and its file is unchanged. The rule §16.1's normal, §16.8's
   * elevation and §9's viewport view all follow.
   *
   * ⚠ **It holds an ID, and in this project the NAME IS THE ID** (§14 gap 12).
   * So renaming a parent changes what its children point at, and `RENAME` has to
   * migrate them — the same migration it already does for entities, and the same
   * reason: a child left pointing at a name that no longer exists would silently
   * become top level, which is the most destructive thing a rename could do to a
   * hierarchy.
   */
  parent?: LayerId;
  /**
   * The MATERIAL every object on this layer takes when it names none of its
   * own — DXF's LAYER group 347 and the DWG LAYER's material handle
   * (`docs/internal/MATERIALS_SCOPE.md` §10). An id in `Drawing.materials()`, the way
   * `Entity.material` names one.
   *
   * ⚠ **Sparse, and absent means the format's `Global`** — the default every layer
   * of every real drawing names. So an import maps `Global` to ABSENT rather
   * than to `acad:Global`, and the writers put `Global` back: a drawing whose
   * layers name only the default writes no field, and its file is unchanged.
   *
   * ⚠ **An object's absent `material` is ByLayer**, and resolves to this
   * (`effectiveMaterial`). Nothing RENDERS materials yet (§6's ruling), so this
   * is data the formats carry and the panels show, not a look.
   */
  material?: string;
}

/** Layer "0" is the CAD convention for the default layer and cannot be deleted. */
export const DEFAULT_LAYER_ID = "0";

/**
 * The lineweight a layer has until someone changes it.
 *
 * Exported so the places that need to ask "has anyone actually SET a
 * lineweight?" — the DXF exporter, which cannot carry one — compare against one
 * value rather than each repeating the literal.
 */
export const DEFAULT_LINEWEIGHT = 0.25;

/**
 * A layer an IMPORT discovered, with everything but its name defaulted.
 *
 * ⚠ **Extracted because there were about to be two copies of it.** `dxfImport`
 * built this object inline, and §13.2's SVG importer needs the same one — a
 * layer that arrives from a file has a name and nothing else, and every other
 * field is this project's default rather than the file's. Two literals would
 * drift in exactly the way that shows up as an imported drawing whose layers
 * plot differently depending on which importer made them.
 *
 * ⚠ **The NAME is the id**, which is §7.1's convention for every named table:
 * re-importing the same file twice finds the layer already there rather than
 * making a second one called "Walls".
 */
export function makeLayer(name: string, color = "#ffffff"): Layer {
  const id = name.trim() || DEFAULT_LAYER_ID;
  return {
    id,
    name: id,
    color,
    lineweight: DEFAULT_LINEWEIGHT,
    linetype: "Continuous",
    on: true,
    frozen: false,
    locked: false,
    plot: true,
  };
}

export function defaultLayers(): Layer[] {
  return [
    {
      id: DEFAULT_LAYER_ID,
      name: "0",
      // ⚠ Was the literal `#d8dce3` — correct on the dark model canvas, and pale
      // grey on a white sheet AND in the plotted PDF. See `BY_BACKGROUND`.
      color: BY_BACKGROUND,
      lineweight: DEFAULT_LINEWEIGHT,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    },
  ];
}

/**
 * The colour a layer gets when a DRAFTER makes one, as opposed to an importer.
 *
 * Layer 0's own colour, so a new layer looks like the one already there — and
 * since that is `BY_BACKGROUND`, a new layer reads on the dark canvas AND plots
 * black, which is what someone who never opened the colour picker meant. An
 * import gets `makeLayer`'s white, the file's convention rather than this
 * application's.
 */
export const NEW_LAYER_COLOR = BY_BACKGROUND;

/** A layer a drafter asked for — `LAYER New`, or the panel's own. */
export const newLayer = (name: string): Layer => makeLayer(name.trim(), NEW_LAYER_COLOR);

/**
 * Find a layer by name, case-INSENSITIVELY.
 *
 * The rule every named-table lookup in this app follows (§2.1, and
 * `renameRefusal` says it again): `WALLS` and `walls` are one layer, or they
 * would be one name to every consumer and two to the table.
 */
export const findLayerNamed = (layers: readonly Layer[], name: string): Layer | undefined => {
  const target = name.trim().toLowerCase();
  return layers.find((l) => l.name.toLowerCase() === target);
};

/** Why this name cannot be given to a NEW layer, or null. */
export function newLayerRefusal(layers: readonly Layer[], name: string): string | null {
  // ⚠ `trimmed`, not `t`. This bound `const t` and the moment the refusals
  // below became `t("…")` the call would have resolved to a STRING. Third file
  // this week where the domain wanted the translator's one-letter name.
  const trimmed = name.trim();
  if (!trimmed) return t("layer.validate.needsName");
  const clash = findLayerNamed(layers, trimmed);
  if (clash) return t("layer.validate.nameTaken", { name: clash.name });
  return null;
}

/** `Layer1`, or the first number after it that is free. */
export function nextLayerName(layers: readonly Layer[]): string {
  for (let n = 1; ; n++) {
    const candidate = `Layer${n}`;
    if (!findLayerNamed(layers, candidate)) return candidate;
  }
}

/**
 * Everything `layerDeleteRefusal` needs to decide. `Drawing` satisfies it.
 *
 * A structural interface rather than importing `Drawing`: this module is what
 * `drawing.ts` imports, and the rule below is what `Drawing.deleteLayer` now
 * asks. Naming the three things it reads is also the honest documentation of
 * what the rule depends on.
 */
export interface LayerTable {
  layers(): readonly Layer[];
  layerUsage(): ReadonlyMap<LayerId, number>;
  readonly activeLayer: LayerId;
}

/**
 * Why this layer cannot be deleted, or null (spec.md §7.1).
 *
 * ⚠⚠ **THREE PLACES KNEW THESE RULES AND THEY DID NOT AGREE.**
 * `Drawing.deleteLayer` enforced four of them; `LAYER Delete` probed with its own
 * copy that had a FIFTH — layer 0 — and phrased the other four differently; and
 * the panel was about to be a third. **`Drawing.deleteLayer` would therefore
 * delete layer 0** whenever it was empty and not current, which is reachable from
 * anything that is not the LAYER command. Nothing had ever asked it to, so
 * nothing failed.
 *
 * ⚠ **`DeleteLayerCommand` DISCARDS what `deleteLayer` returns**, so a refused
 * delete through it is a silent no-op that still pushes an undo step. That is
 * survivable only while every caller probes first — which is precisely the
 * arrangement that made the fifth rule invisible. The rule lives here now and
 * `Drawing.deleteLayer` asks it, so the two cannot drift again; callers still
 * probe, because a greyed control needs the REASON and not just a refusal.
 *
 * The order is the order a drafter meets them: the two that are about the
 * drawing, then the two that are about this layer.
 */
export function layerDeleteRefusal(table: LayerTable, id: LayerId): string | null {
  const layers = table.layers();
  // ⚠ The name is the id — §7.1's convention for every named table — and it is
  // passed because the message names it. Four other callers already passed a
  // `name` this message did not use; the message now uses it, and this was the
  // one site that would have rendered literal braces instead.
  if (!layers.some((l) => l.id === id)) return t("layer.refuse.noSuchLayer", { name: id });
  if (layers.length <= 1) return t("layer.refuse.lastLayer");
  if (id === table.activeLayer) return t("layer.refuse.isCurrent");
  const used = table.layerUsage().get(id) ?? 0;
  if (used > 0) return tPlural("layer.refuse.stillHolds", used);
  // Layer 0 is what every entity falls back to and what block geometry inherits
  // from (§7.4) — its existence is part of the format's meaning. The same reason
  // `RESERVED.layer` refuses to rename it.
  if (id === DEFAULT_LAYER_ID) return "layer 0 cannot be deleted.";
  return null;
}

/** Look a layer up by id — what the hierarchy walks through. */
export type LayerLookup = (id: LayerId) => Layer | undefined;

/**
 * How deep a chain may be before it is treated as malformed.
 *
 * ⚠ **A CYCLE GUARD, and it is not theoretical.** Nothing in the UI can build a
 * cycle — `LAYER Parent` refuses one — but the FILE-LOAD path replaces the layer
 * table wholesale without that check, so a hand-edited or corrupted `.amdr` can
 * put `A → B → A` in front of this walk. `BlockTable.set` has exactly the same
 * hole and §2.5's insertion snap records it; a walk that hangs the app is a worse
 * failure than a hierarchy that stops resolving.
 */
const MAX_DEPTH = 64;

/**
 * A layer and every ancestor above it, nearest first.
 *
 * Stops at a missing parent — a dangling id resolves as "top level from here"
 * rather than throwing, because the one thing that must not happen when a file
 * is slightly wrong is that the drawing refuses to open.
 */
export function layerChain(l: Layer, lookup: LayerLookup): Layer[] {
  const chain: Layer[] = [l];
  const seen = new Set<LayerId>([l.id]);
  let current = l;
  while (current.parent && chain.length < MAX_DEPTH) {
    const next = lookup(current.parent);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    chain.push(next);
    current = next;
  }
  return chain;
}

/**
 * §7.1's four states, resolved through the hierarchy.
 *
 * ⚠ **PER FLAG, not one boolean**, because §7.1's own table makes Off and Frozen
 * different things: both hide, and only frozen also drops out of extents and
 * regeneration. Collapsing them here would make a child of a frozen parent merely
 * hidden — still counted in ZOOM EXTENTS — which is the distinction §7.1 exists
 * to draw.
 *
 * A layer is ON only if every ancestor is; it is FROZEN, LOCKED or non-PLOTTING
 * if any ancestor is. That asymmetry is the hierarchy's whole meaning: a parent
 * hides its children, and a child cannot escape by being on.
 */
export interface LayerState {
  on: boolean;
  frozen: boolean;
  locked: boolean;
  plot: boolean;
}

export function layerState(l: Layer, lookup?: LayerLookup): LayerState {
  // Without a lookup there is no hierarchy to walk, which is what every caller
  // meant before this existed — so they keep their old answer exactly.
  const chain = lookup ? layerChain(l, lookup) : [l];
  return {
    on: chain.every((x) => x.on),
    frozen: chain.some((x) => x.frozen),
    locked: chain.some((x) => x.locked),
    plot: chain.every((x) => x.plot),
  };
}

/** Is anything on this layer visible? */
export const layerVisible = (l: Layer, lookup?: LayerLookup): boolean => {
  const s = layerState(l, lookup);
  return s.on && !s.frozen;
};

/** Is anything on this layer selectable? Locked layers render but never pick. */
export const layerSelectable = (l: Layer, lookup?: LayerLookup): boolean =>
  layerVisible(l, lookup) && !layerState(l, lookup).locked;

/**
 * Would making `child` a child of `parent` create a cycle?
 *
 * ⚠ **Asked BEFORE the edit, because after it the walk is the thing that hangs.**
 * `layerChain`'s depth cap catches a cycle that arrives in a FILE; this is what
 * stops one being made in the app, and the two are different jobs.
 */
export function wouldCycle(childId: LayerId, parentId: LayerId, lookup: LayerLookup): boolean {
  // ⚠ Redundant TODAY and a mutation deleting it survives: `layerChain` starts
  // with the layer itself, so the walk below already finds `childId` when the
  // two are the same. It stays because it says the rule out loud — a layer
  // cannot be its own parent — and because it becomes load-bearing the moment
  // `layerChain` stops including its own starting point, which is a rule that
  // could reasonably change.
  if (childId === parentId) return true;
  const parent = lookup(parentId);
  if (!parent) return false;
  return layerChain(parent, lookup).some((a) => a.id === childId);
}
