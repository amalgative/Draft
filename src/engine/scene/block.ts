import type { Point } from "../geometry/vec";
import type { Entity } from "./entity";
import type { XrefSource } from "./xref";
import type { XClip } from "./xclip";
import type { NodeGraph } from "../graph/nodeGraph";
import type { Constraint2D } from "../constraints/types";
import type { AssocViewSpec } from "../render3d/assocViews";

/**
 * Block definitions and references (spec.md §7.4).
 *
 * A DEFINITION is a named template: a base point plus a set of entities. A
 * REFERENCE is an instance — a pointer to the definition, an insertion point, a
 * rotation and a scale. Placing a block does not copy its geometry, which is the
 * entire point: a drawing with four hundred identical door symbols stores the
 * door once.
 */
export type BlockDefinitionId = string;

export interface BlockDefinition {
  readonly id: BlockDefinitionId;
  name: string;
  /**
   * The point in the definition's own coordinates that lands on the insertion
   * point. Stored rather than normalised away, so a definition can be re-based
   * later without moving every reference to it.
   */
  basePoint: Point;
  /**
   * The definition's geometry, in its OWN coordinates.
   *
   * Held here rather than in the drawing's entity table: these are not selectable,
   * not in the spatial index, and not part of model space. Mixing them in would
   * make every query in the drawing filter them out.
   */
  entities: Entity[];
  /**
   * Where the geometry came from, when it came from another file (spec.md §7.5).
   *
   * ABSENT for an ordinary §7.4 block, which is what makes this an addition
   * rather than a fork: every existing definition is unchanged, and every
   * mechanism that reads a definition — flattening, bounds, EXPLODE, PURGE,
   * serialization, the Blocks panel — goes on working without knowing the field
   * exists. §7.5's own sentence is that an xref "behaves as a block reference
   * whose definition lives in another file"; this is the only place the two
   * differ.
   */
  source?: XrefSource;
  /**
   * §17.6's COMPONENT: the graph this definition's contents are made by.
   *
   * ABSENT for an ordinary §7.4 block, on exactly the argument `source` makes
   * two fields above — every existing definition is unchanged and every
   * mechanism that reads one goes on working without knowing this exists. A
   * definition with a graph draws what the graph makes; one without draws
   * `entities`. There is one place that decides which (`componentContents`), for
   * the same reason `flattenBlockRef` is one walk: six consumers that could
   * disagree, and this way they cannot.
   *
   * ⚠⚠ **Plus whatever was drawn BY HAND in its block editor**, which is in
   * `entities` too, without §17.3's `node:` stamp, and is drawn at every
   * instance beside the graph's output (`componentContents`) — the same at
   * every parameter set, since nothing drives it.
   *
   * ⚠ `entities` is still populated for a component — with the geometry the
   * graph made at its DEFAULT parameters. Not a duplicate record: it is what a
   * reader that has never heard of §17.6 draws, which is §17.8's round-trip rule
   * applied one level up, and what the Blocks panel's preview uses without
   * evaluating anything.
   */
  graph?: NodeGraph;
  /**
   * §17.6's DECLARED PARAMETERS, with their defaults.
   *
   * Keyed `nodeId.paramName` — the same `a.b` form `NODESET` prompts in and
   * `NODELIST` prints, so what a drafter reads back is what they type in.
   *
   * ⚠⚠ **Declared when the GRAPH is written, and not in between.** `NODEPROMOTE`
   * declares every node parameter, and `BCLOSE` re-declares from the edited
   * graph (`redeclareParameters`): new ones appear — unless the list is
   * AUTHORED, see `explicitParams` — removed ones go, and every default
   * follows the graph's own value. This was once fixed at promotion,
   * and the stored defaults then overrode whatever the block editor changed —
   * a width edited from 36 to 50 drew 36. Which parameters a drafter is ASKED
   * for is `paramSchema`'s `visible`, not membership of this map.
   */
  params?: Readonly<Record<string, ParamValue>>;
  /**
   * `.amsys` §3.1's AUTHORED parameter list: `params` is exactly what the
   * definition declares, and nothing is declared for it.
   *
   * ⚠⚠ **ABSENT is every component made before 2026-09-23 and every one
   * nobody has authored, and it means the DERIVED rule, unchanged**: every
   * node input is a parameter, and `BCLOSE` declares each new one it finds.
   * `COMPPARAM Add` and `COMPPARAM Remove` set this — authoring one parameter
   * is authoring the list — and from then on `BCLOSE` only keeps what is
   * listed: a node input added in the block editor is NOT a parameter until
   * `COMPPARAM Add` declares it, and a listed one whose node is gone still
   * leaves (`redeclareParameters`).
   *
   * ⚠ A flag rather than a second list, because `params` already IS the list —
   * its keys, in declared order, with their defaults. Two lists would be two
   * answers to "what does this component declare".
   */
  explicitParams?: boolean;
  /**
   * How each declared parameter PRESENTS to a drafter — `.amsys` §3.1's schema,
   * the subset that is not already stored somewhere else. Keyed like `params`.
   *
   * ⚠⚠ **This is the first slice of `.amsys`, not a parallel design**, and the
   * field names are §3.1's for that reason. The rest of a §3.1 record already
   * exists and is not duplicated: its `id` is the KEY (`nodeId.paramName`,
   * stable because a node id is), its `default` is `params[id]`, its `kind`
   * follows from the default's type unless `kind` below refines a number, and
   * every parameter of a component is
   * `instance`-scoped because an instance is what carries one. `declaredParameters`
   * assembles the whole record in one place.
   *
   * ⚠⚠ **ABSENT is the common case and means the owner's rule** (decided
   * 2026-09-23): expose only number values by default. A component made
   * before this field existed — or one nobody has set up — shows its NUMBER
   * parameters and hides the rest. So a sparse entry, and a whole missing map,
   * are not "unknown": they are that rule, applied by `declaredParameters` and
   * nowhere else.
   */
  paramSchema?: Readonly<Record<string, ParamSchema>>;
  /**
   * §17.6's NAMED CONFIGURATIONS — a lookup table and a visibility state, which
   * are ONE thing here rather than two.
   *
   * ⚠⚠ Other CAD programs have both and they are separate machines: a visibility state
   * shows and hides geometry, a lookup table maps a name to a set of parameter
   * values. In a graph they collapse — geometry is hidden by a `gate` node
   * whose `on` is a parameter, so "no swing" is a configuration that turns a
   * parameter off and "42 inches" is one that turns a number up. **A second
   * mechanism would be a second answer to the same question**, which is the
   * refusal §17.1 makes about dependency graphs, one level down.
   *
   * ⚠ A configuration names PARAMETERS, not geometry. It cannot show something
   * the graph does not make, which is what keeps a definition's contents a
   * function of its graph rather than of a list of exceptions.
   */
  configurations?: readonly ComponentConfiguration[];
  /**
   * §7.4's ALIGNMENT — the definition turns to lie along whatever it is placed
   * against. A door dropped near a wall arrives parallel to it.
   *
   * ⚠ On ANY definition, not only a §17.6 component. Other CAD programs tie this to
   * their dynamic block and there is no technical reason to: the symbols it helps most
   * are exactly the ones too simple to need a graph.
   *
   * ⚠ ABSENT for a definition that does not, so nothing about an existing
   * drawing changes — the same sparseness `source`, `graph` and `params` keep.
   */
  aligns?: boolean;
  /**
   * 2D geometric and dimensional constraints scoped to this definition's
   * entities. Absent on ordinary blocks and graph-only components.
   */
  constraints?: readonly Constraint2D[];
  /** Live associative 2D projection/section/detail view specification. */
  assocView?: AssocViewSpec;
}

/** True when a block definition carries parametric state (a node graph and/or 2D constraints). */
export const isParametricDefinition = (def: BlockDefinition): boolean =>
  Boolean(def.graph || def.constraints?.length);

/** One named set of parameter values a drafter can pick by name. */
export interface ComponentConfiguration {
  readonly name: string;
  readonly params: Readonly<Record<string, ParamValue>>;
}

/** What a node parameter, declared or overridden, may hold. */
export type ParamValue = number | string | boolean;

/**
 * One declared parameter's presentation — `.amsys` §3.1's `name`, `visible` and
 * `range`, each optional and each meaning "the default rule" when absent.
 *
 * ⚠ `range` is `{ min, max }` with either end open, which is §3.1's own shape
 * (*"min and max for numeric kinds"*). It is ignored on a parameter whose
 * default is not a number, rather than refused on read: a file is not the place
 * to find out, and a range on a Yes/No has nothing to bound.
 */
export interface ParamSchema {
  /** Display only. Renaming it changes nothing that references the parameter. */
  readonly name?: string;
  /** Shown at `INSERT`, `COMPEDIT` and in the Properties palette. */
  readonly visible?: boolean;
  readonly range?: { readonly min?: number; readonly max?: number };
  /**
   * §3.1's `kind`, stored only where the default's TYPE cannot say it: a
   * number that is a `length`, an `angle` or an `integer`. See `PARAM_KINDS`.
   *
   * ⚠⚠ **A `string`, not the union, on purpose.** A kind this build does not
   * honour — §3.1's `area`, written by a newer one — is KEPT through a save
   * (§17.8's rule for an unknown node type, one level down) and ignored where
   * it is read, so the parameter behaves as its default's type says. A kind
   * that does not fit the default (`length` on a Yes/No) is ignored the same
   * way. `declaredParameters` is the one reader that decides.
   */
  readonly kind?: string;
  /**
   * §3.1's `formula`: the parameter is DERIVED from other parameters of the
   * same definition — `n1.value = n8.value + 2*n9.value`, written by the
   * author as `Opening + 2*Frame`. See `componentFormula.ts`.
   *
   * ⚠⚠ **Stored by ID, shown by NAME.** §3.1: a `name` is *"renameable
   * without breaking references"* and an `id` is *"what everything actually
   * references"* — so `COMPPARAM Formula` rewrites each name the author typed
   * to the parameter's id before storing, and every surface rewrites it back.
   * Renaming Opening changes nothing stored.
   *
   * ⚠ Evaluated on every read, in dependency order, by `effectiveParams` —
   * an instance's own value for it, and a configuration's, are not used.
   */
  readonly formula?: string;
  /** Allowed option strings when `kind === "choice"`. */
  readonly choices?: readonly string[];
}

/**
 * The §3.1 kinds Draft HONOURS — the ones a node parameter can hold and a
 * prompt, a palette row and a grip can each treat correctly.
 *
 * - `number`, `text`, `yes/no`: the three a default's TYPE already says.
 * - `length`: a number in DRAWING UNITS, typed and shown the way every other
 *   length is (`3'6"`, `=1200 / 3`, the drawing's own format).
 * - `angle`: a number in DEGREES — what a `number` node feeds an `angle` node's
 *   `degrees` input — typed in §8.1's angle syntax and shown in the drawing's
 *   angle format.
 * - `area`, `volume`: numbers carrying squared/cubed drawing-unit formatting.
 * - `integer`: a whole number, refused otherwise at a prompt and rounded by a
 *   gesture that cannot be refused.
 * - `material`, `choice`, `system-reference`: string parameters representing a
 *   drawing material, an enumerated option list (`ParamSchema.choices`), or a
 *   referenced `.amsys` system id.
 */
export const PARAM_KINDS = [
  "number",
  "length",
  "angle",
  "integer",
  "area",
  "volume",
  "text",
  "yes/no",
  "material",
  "choice",
  "system-reference",
] as const;
export type ParamKind = (typeof PARAM_KINDS)[number];

/**
 * A block reference's scale, per axis.
 *
 * ⚠ Stored as an object rather than two fields so that `{ ...ref, scale }` stays
 * one substitution, and so an old file's scalar has exactly one place to become
 * — see `blockScale`.
 */
export interface BlockScale {
  x: number;
  y: number;
}

/**
 * Normalise a scale that may have arrived as an old scalar.
 *
 * ⚠⚠ **THE ONE PLACE A SCALAR BECOMES A PAIR**, and it is used by the `.amdr`
 * migration, by the constructor, and by nothing else. Entities are persisted as
 * raw JSON and read back with `as Entity`, so **nothing validates the field on
 * load** — a widened type without this is a well-typed lie on every file saved
 * before today.
 *
 * ⚠ `x` AND `y` both take the scalar. Defaulting `y` to 1 would silently squash
 * every uniformly-scaled reference in an existing drawing, which is the failure
 * that would be blamed on the drawing rather than on the reader.
 */
export function blockScale(v: number | BlockScale | undefined): BlockScale {
  if (typeof v === "number") return { x: v, y: v };
  if (v && typeof v === "object" && typeof v.x === "number" && typeof v.y === "number") {
    return { x: v.x, y: v.y };
  }
  // ⚠ A missing or malformed scale is 1, which is what an absent field has always
  // meant — not 0, which would collapse the reference to a point.
  return { x: 1, y: 1 };
}

export interface BlockRefEntityFields {
  readonly type: "blockref";
  definitionId: BlockDefinitionId;
  /** Where the definition's base point lands. */
  at: Point;
  rotation: number;
  /**
   * PER-AXIS scale (spec.md §7.4, widened 2026-09-05 by ruling).
   *
   * ⚠⚠ **This was a uniform `number`, and the reason it was narrowed no longer
   * held.** The comment here said *"there is no ellipse entity yet — plan.md
   * Phase 1.2"*, and `EllipseEntity` has been in the union for some time; §13.2
   * had already settled the principle for SVG import — *"a circle under a
   * non-uniform scale arrives as an ELLIPSE, because that is what it is."* Two
   * documents justified the narrowing with a blocker that was gone.
   *
   * ⚠ **It was also WRONG on real files.** Draft read DXF code 41 and applied it
   * to both axes: 76 references across two of the three real drawings are mirrors
   * — `-1/1` — and every one arrived ROTATED instead of reflected, silently.
   *
   * ⚠ **Two axes, not three.** A block reference is a 2D placement (§16.1) and
   * `Mat` is a 2D affine; a Z factor has nowhere to go in it. DXF's code 43 is
   * read for DETECTION only.
   */
  scale: BlockScale;

  /**
   * §7.4's ATTRIBUTES: this instance's values, by tag.
   *
   * "Text fields whose value is per-instance — the geometry is shared but a
   * room-tag block's number differs at every insertion." The map is the
   * per-reference half; the placeholders it answers are texts inside the
   * definition carrying the same tags (`TextEntity.tag`).
   *
   * ABSENT, or missing a tag, means the definition's own default — so a reference
   * placed before a tag existed keeps drawing what it always drew, and adding a
   * placeholder to a definition does not invalidate the references to it.
   */
  attributes?: Record<string, string>;

  /**
   * World bounds from the last recompute.
   *
   * The same cache contract as a dimension's: re-derived whenever the reference
   * or its definition changes, never the source of truth. It exists because
   * bounds are computed in the headless entity module, which has no definition
   * table and so cannot know what the reference draws.
   */
  /**
   * §17.6's PER-INSTANCE PARAMETER VALUES, overriding the definition's defaults.
   *
   * *"A block reference carries a position, a rotation and a scale; a component
   * reference carries those plus its parameter values, and regenerates its
   * contents from the definition's graph when they change."*
   *
   * ⚠ SPARSE: only what differs from the declared default is stored, so an
   * instance left alone costs nothing and a definition that changes a default
   * moves every instance that never overrode it. That is the behaviour a
   * drafter expects from a default, and the reason this is not filled in with a
   * full copy at insert time.
   *
   * ⚠ A key naming a parameter the definition does not declare is IGNORED
   * rather than dropped — §17.8's rule about unknown node types, applied to the
   * same problem one level up: a file written by a newer build must come back
   * out intact.
   */
  params?: Record<string, ParamValue>;
  /**
   * §17.6's chosen CONFIGURATION, by name.
   *
   * ⚠⚠ **The NAME rather than the values it stands for**, and that is the whole
   * reason a configuration is worth having over typing the numbers: changing
   * what "42 inches" means in the definition reaches every instance on it. The
   * same argument that keeps `params` sparse, one level up.
   *
   * ⚠ A name the definition no longer has is IGNORED rather than dropped — the
   * instance falls back to the declared defaults and keeps the name, so a file
   * from a newer build comes back out intact and a definition that regains the
   * configuration puts every instance back on it.
   */
  state?: string;
  cachedBounds?: { minX: number; minY: number; maxX: number; maxY: number };

  /**
   * XCLIP's boundary (spec.md §7.5), in the DEFINITION's own coordinates.
   *
   * On the REFERENCE rather than the definition, which is the whole point: two
   * references to one site plan can show two different parts of it, and a clip
   * on the definition would be an edit to somebody else's file.
   *
   * In definition coordinates rather than world, so MOVE, ROTATE and SCALE
   * carry it without any of them being told it exists — `refMatrix` maps
   * definition space to world already, and the clip goes through the same map
   * as the geometry it clips. Storing it in world space would have meant a new
   * case in each of four per-type transform switches, and the fourth one added
   * later would be the one that forgot.
   */
  clip?: XClip;
}

export const makeBlockRefFields = (
  definitionId: BlockDefinitionId,
  at: Point,
  opts: {
    rotation?: number;
    /** ⚠ A scalar is accepted and widened — see `blockScale`. */
    scale?: number | BlockScale;
    attributes?: Record<string, string>;
    params?: Record<string, ParamValue>;
  } = {},
): BlockRefEntityFields => ({
  type: "blockref",
  definitionId,
  at: { ...at },
  rotation: opts.rotation ?? 0,
  scale: blockScale(opts.scale),
  // Sparse: a reference to a definition with no attributes carries no map, so
  // nothing about an existing drawing changes (§7.4).
  ...(opts.attributes && Object.keys(opts.attributes).length
    ? { attributes: { ...opts.attributes } }
    : {}),
  // §17.6, and sparse for the same reason: a reference to an ordinary block
  // carries no parameter map, so nothing about an existing drawing changes.
  ...(opts.params && Object.keys(opts.params).length ? { params: { ...opts.params } } : {}),
});

/**
 * The attribute PLACEHOLDERS a definition asks for, in the order they are drawn
 * (spec.md §7.4).
 *
 * ⚠ **Direct children only**, and that is a decision rather than an oversight: a
 * nested reference carries its own values, stored on the reference INSIDE the
 * definition, so every instance of the outer block shares them. Other CAD programs
 * do the same, and the alternative — attributes propagating down through nesting —
 * makes one insertion prompt for tags belonging to symbols the drafter did not place
 * and cannot see the names of.
 *
 * The tag is the NAME and the text's own content is the DEFAULT; §7.4 records the
 * narrowing.
 */
export function attributeDefsOf(def: BlockDefinition): AttributeDef[] {
  const out: AttributeDef[] = [];
  const seen = new Set<string>();
  for (const e of def.entities) {
    if (e.type !== "text" || !e.tag) continue;
    // One prompt per TAG. Two placeholders sharing a tag is a legitimate way to
    // show a room number twice on one symbol, and asking twice for it would be
    // asking the same question twice.
    //
    // ⚠ The MODES come from the FIRST placeholder with that tag, for the same
    // reason: there is one question per tag, so there is one answer about how it
    // is asked. Two copies disagreeing about Constant is a definition to fix
    // rather than a state to honour.
    if (seen.has(e.tag)) continue;
    seen.add(e.tag);
    out.push({
      tag: e.tag,
      value: e.content,
      ...(e.attMode ? { mode: e.attMode } : {}),
      ...(e.attInvisible ? { invisible: true } : {}),
    });
  }
  return out;
}

/**
 * One tag a definition declares, with §7.4's modes.
 *
 * Named rather than inlined because four surfaces read it — INSERT, ATTEDIT, the
 * substitution walk and the availability of each — and a mode a caller forgets to
 * carry is a mode that only works in some of them.
 */
export interface AttributeDef {
  tag: string;
  /** The definition's DEFAULT, which for a Constant tag is the only value. */
  value: string;
  mode?: "constant" | "preset" | "verify";
  invisible?: boolean;
}

/**
 * The definition ids a definition depends on, directly.
 *
 * Feeds the same dependency graph dimensions use (plan.md §3.10): a definition
 * that contains a reference DEPENDS on what that reference points at, and that
 * is what makes "a definition may never contain itself, directly or
 * transitively" a question the graph can answer rather than a bespoke walk.
 */
export function definitionDependencies(def: BlockDefinition): BlockDefinitionId[] {
  const ids = new Set<BlockDefinitionId>();
  for (const e of def.entities) {
    if (e.type === "blockref") ids.add(e.definitionId);
  }
  return [...ids];
}

/**
 * Would inserting `child` into `parent` create a cycle (§7.4)?
 *
 * A block containing itself has no finite geometry: rendering recurses forever
 * and the file cannot be loaded by anything. Checked before the insert rather
 * than guarded against during the draw, so the drawing never holds one.
 */
export function wouldCycle(
  parentId: BlockDefinitionId,
  childId: BlockDefinitionId,
  lookup: (id: BlockDefinitionId) => BlockDefinition | undefined,
): boolean {
  if (parentId === childId) return true;
  const seen = new Set<BlockDefinitionId>();
  const stack = [childId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === parentId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const def = lookup(id);
    if (def) stack.push(...definitionDependencies(def));
  }
  return false;
}

/** Depth of the deepest nesting under a definition, for a sanity bound. */
export function nestingDepth(
  id: BlockDefinitionId,
  lookup: (id: BlockDefinitionId) => BlockDefinition | undefined,
  seen = new Set<BlockDefinitionId>(),
): number {
  if (seen.has(id)) return 0; // already counted on this path; cycles cannot deepen it
  const def = lookup(id);
  if (!def) return 0;
  seen.add(id);
  let deepest = 0;
  for (const child of definitionDependencies(def)) {
    deepest = Math.max(deepest, 1 + nestingDepth(child, lookup, seen));
  }
  seen.delete(id);
  return deepest;
}
