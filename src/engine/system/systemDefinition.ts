import type { ParamValue } from "../scene/block";

/**
 * **A `.amsys` system definition — the RECORD that makes a drawing one**
 * (*Draft — System Definition Spec (`.amsys`)* §2, revived 2026-09-23).
 *
 * §2.2's structure, field for field:
 *
 * ```
 * system
 * ├── meta          name, category (opaque), version, author, description
 * ├── parameters[]  name, kind, scope, default, range, formula, role (opaque)
 * ├── framework     reference planes, reference lines, labelled dimensions
 * ├── geometry[]    Draft entities, constrained to the framework
 * ├── nested[]      references to other .amsys, by id and version
 * ├── host          opaque record, stored only
 * └── representations[]
 * ```
 *
 * ⚠⚠ **`geometry[]` is NOT a field here — it is the drawing's own entities.**
 * §2.1: a `.amsys` *"opens in an ordinary Draft window"*, and §5.1: its geometry
 * is *"ordinary Draft entities and solids"*. A second list of entities beside the
 * drawing's would be a second model of the same geometry, and the first thing
 * every command would get wrong. So a system definition is a DRAWING that
 * carries this record, and the record holds everything a drawing does not.
 *
 * ⚠⚠ **§1's opacity rule is why so much of this is typed as `string` and
 * `unknown`.** `category`, `host`, `role` and `view_kind` are stored, validated
 * SYNTACTICALLY and never interpreted: nothing in Draft may switch on them. A
 * `kind` is a string for `ParamSchema.kind`'s reason — a kind a newer build (or
 * Build) wrote is KEPT through a save rather than refused.
 *
 * ⚠ **The framework, nested and representation rows are kept WHOLE and are not
 * yet modelled.** §4 (the framework), §5.2 (representations) and §7 (publishing,
 * and with it nesting) are later slices; what §2 needs of them is that the slot
 * exists, that §2.3's ids are there, and that a file written by something that
 * DOES model them survives Draft's save. Every unknown field of every row rides
 * through untouched — the reader passes them through rather than stripping them.
 *
 * ⚠ **Field names are the spec's own**, `view_kind` included, because Build
 * reads this file. A camel-cased Draft spelling would be a translation layer at
 * the seam the spec exists to fix.
 *
 * ⚠ **A leaf on purpose** — it imports one type and nothing else, so the reader
 * (`io/amdr.ts`), the drawing and the commands can all depend on it.
 */

/** The extension a system definition is saved under — §2.1. */
export const SYSTEM_EXTENSION = "amsys";

/**
 * §2.2's `meta`.
 *
 * ⚠ `category` is OPAQUE (§1): Draft checks it is not empty and never reads it.
 * ⚠ `version` is an integer that §7's publish bumps. Nothing in Draft bumps it
 * yet, so every system Draft makes is version 1 until publishing exists.
 */
export interface SystemMeta {
  readonly name: string;
  readonly category: string;
  readonly version: number;
  readonly author: string;
  readonly description: string;
}

/**
 * One of §3.1's parameters, as STORED.
 *
 * ⚠ `scope` is `type` or `instance` by §3.1, and stored as a string here for
 * `kind`'s reason: §2 stores and round-trips; §3's PARAM is what will refuse a
 * bad one at the gesture. ⚠ `role` is opaque (§1) — a hint Build maps.
 */
export interface SystemParameter {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly scope: string;
  readonly default: ParamValue;
  readonly range?: { readonly min?: number; readonly max?: number };
  readonly formula?: string;
  readonly role?: string;
  readonly visible?: boolean;
  /** Allowed values when `kind === "choice"`. */
  readonly choices?: readonly string[];
  /** Fields a newer build wrote — kept, never read. */
  readonly [extra: string]: unknown;
}

/**
 * A row this build keeps but does not yet model — a reference plane, a
 * reference line, a dimension, a representation.
 *
 * ⚠ `id` is required only where §2.3 requires one: *"every parameter, reference
 * plane and representation carries a stable client-prefixed id"*. Reference
 * lines and dimensions are not named there, so their rows are kept as written.
 */
export interface SystemRow {
  readonly [field: string]: unknown;
}

/** A reference plane or a representation: a kept row with §2.3's id. */
export interface IdentifiedRow extends SystemRow {
  readonly id: string;
}

/** §5.2's named bucket, with its OPAQUE slot key (§1). */
export interface RepresentationRow extends IdentifiedRow {
  readonly view_kind: string;
}

/** §2.2's `nested[]`: another `.amsys`, by its id and version. */
export interface NestedRow extends SystemRow {
  readonly id: string;
  readonly version: number;
}

/** §2.2's `framework`. Kept whole until §4 models it. */
export interface SystemFramework {
  readonly reference_planes: readonly IdentifiedRow[];
  readonly reference_lines: readonly SystemRow[];
  readonly dimensions: readonly SystemRow[];
}

export interface SystemDefinition {
  /**
   * **The system's OWN id** — what §2.2's `nested[]` references and §7's
   * published copy records as its source.
   *
   * ⚠⚠ **A UUID rather than a handle from the drawing's sequence.** Every other
   * id here is unique within ONE document, which a handle guarantees; this one
   * is referenced from OTHER documents and from a library, where `k7-12` in two
   * files would be two systems with one name. Minted once, at NEWSYSTEM, and
   * never changed — a renamed system is still the same system.
   */
  readonly id: string;
  readonly meta: SystemMeta;
  readonly parameters: readonly SystemParameter[];
  readonly framework: SystemFramework;
  readonly nested: readonly NestedRow[];
  /** §2.2's opaque host record — stored and round-tripped, never read (§1). */
  readonly host: Readonly<Record<string, unknown>> | null;
  readonly representations: readonly RepresentationRow[];
}

/**
 * A new, empty system — what NEWSYSTEM makes.
 *
 * ⚠ **No origin reference-plane pair, though §8's NEWSYSTEM row asks for one.**
 * A reference plane is §4's, and §4 is not built: there is no plane to draw,
 * snap to or dimension from. Writing two rows of an invented shape now would
 * fix §4's schema before §4 exists. Recorded as a remaining item.
 */
export function newSystemDefinition(fields: {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly author?: string;
  readonly description?: string;
}): SystemDefinition {
  return {
    id: fields.id,
    meta: {
      name: fields.name,
      category: fields.category,
      version: 1,
      author: fields.author ?? "",
      description: fields.description ?? "",
    },
    parameters: [],
    framework: { reference_planes: [], reference_lines: [], dimensions: [] },
    nested: [],
    host: null,
    representations: [],
  };
}

/**
 * Mint a system's own id. `random` is injectable so a test can pin it.
 *
 * ⚠ `crypto.randomUUID` exists in every webview Draft ships in and in Node; a
 * host without it is not one this product runs on.
 */
export function mintSystemId(random: () => string = () => globalThis.crypto.randomUUID()): string {
  return random();
}

/**
 * The meta fields a command may change. `version` is not one of them: §7's
 * publish is what moves it, and a hand-typed version is a library lying about
 * what it holds.
 */
export const EDITABLE_META = ["name", "category", "author", "description"] as const;
export type EditableMeta = (typeof EDITABLE_META)[number];

/** The record with one meta field changed — a new object; the old is untouched. */
export function withMeta(def: SystemDefinition, field: EditableMeta, value: string): SystemDefinition {
  return { ...def, meta: { ...def.meta, [field]: value } };
}

/**
 * Why a category cannot be used, as a REASON CODE, or null when it can.
 *
 * ⚠ §1: *"An opaque string. Validated as non-empty. Never switched on."* This is
 * the whole of Draft's validation, and it must stay the whole of it — knowing
 * WHICH categories exist is Build's, which refuses an unknown one at load.
 *
 * ⚠ A code rather than a sentence so this module stays a leaf; the command
 * phrases it.
 */
export function categoryProblem(category: string): "empty" | null {
  return category.trim() ? null : "empty";
}

/** How many of each row the record holds — what SYSPROPS and OPEN report. */
export interface SystemCounts {
  readonly parameters: number;
  readonly referencePlanes: number;
  readonly referenceLines: number;
  readonly dimensions: number;
  readonly nested: number;
  readonly representations: number;
}

export function systemCounts(def: SystemDefinition): SystemCounts {
  return {
    parameters: def.parameters.length,
    referencePlanes: def.framework.reference_planes.length,
    referenceLines: def.framework.reference_lines.length,
    dimensions: def.framework.dimensions.length,
    nested: def.nested.length,
    representations: def.representations.length,
  };
}

/**
 * Rows after the FIRST to repeat an id — §2.3, kept by the reader as data.
 *
 * ⚠⚠ **§2.3 is why this is a drop and not a warning.** *"A project references
 * the id and displays the name"*: two parameters under one id are one reference
 * with two meanings, and whichever a consumer resolves first silently wins. The
 * first is kept because it is the one a reader scanning in order has always
 * resolved; the rest are reported, like every other row a load loses (§13.1).
 */
export function firstById<T extends { readonly id: string }>(rows: readonly T[]): { rows: T[]; dropped: number } {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return { rows: out, dropped: rows.length - out.length };
}
