/**
 * Schedules (spec.md §14.1, §14.2) — **Phase 5, slice 1.**
 *
 * > *"Same mechanism (§11.1): an extent (a category), a filter, and a display definition."*
 *
 * ⚠⚠ **A SCHEDULE IS A VIEW, and that is not a metaphor — it is B7.** `schedule` has been in
 * `VIEW_TYPES` since Phase 3 and has refused by name ever since; this makes it resolve. The
 * definition hangs off the `View` beside `filterIds` and `overrides`, so a schedule inherits
 * §11.3's filters, §11.7's project browser and §12.1's placement on a sheet **for free**, and
 * `resolveView`'s answer is the row set.
 *
 * ⚠ **The alternative was a parallel "Schedule" object, and it is what B7 exists to refuse.**
 * §14.1's whole first sentence is that this is the same mechanism; a second one would mean two
 * places that decide which elements something shows, and they would disagree the first time a
 * filter changed.
 *
 * ⚠⚠ **§14.1's sharp clause: *"editing a cell in a schedule edits the ELEMENT, and vice versa,
 * because there is only one place the value lives."*** So a schedule holds **no cell data at
 * all** — `scheduleRows` reads the elements every time, and `editScheduleCell` writes the
 * element. A schedule that cached its rows would be the copy B7 refuses, and the copy would be
 * the one somebody printed.
 */

import type { Category } from "../element/category";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import type { ParameterValue } from "../element/parameter";
import { resolveElementKeynote, resolveElementSpecItem } from "../element/specLink";
import { isStructural } from "../element/structural";
import { resolveProjectParamValue, setProjectParamValue } from "../element/projectParam";
import { resolveView } from "./query";
import { viewRefusal, type View } from "./view";

/**
 * One column (§14.2's *"fields — any parameter of the category, plus computed fields"*).
 *
 * ⚠ **`key` is a PARAMETER NAME, or one of the computed names below.** It is deliberately not an
 * index into anything: a column that referred to "the third parameter" would silently become a
 * different column the day somebody added one.
 */
export interface ScheduleField {
  readonly key: string;
  /** What the column head reads. Composed from `key` when absent. */
  readonly heading?: string;
}

/**
 * §14.2's computed fields — the ones that are facts about the element rather than parameters
 * on it, and so cannot be typed over.
 *
 * ⚠ **This list is what `editScheduleCell` refuses**, and it is the mechanical half of §1.3's
 * *"a formula's result is derived: it is shown, scheduled and exported, and it cannot be typed
 * over"*. A schedule that let you type into a computed column would be offering to change a
 * number that is recomputed a millisecond later.
 */
export const COMPUTED_FIELDS = [
  "id",
  "category",
  "type",
  "level",
  "count",
  "structural",
  "specCode",
  "specTitle",
  "specDivision",
  "keynote",
] as const;

export type ComputedField = (typeof COMPUTED_FIELDS)[number];

const isComputed = (key: string): key is ComputedField =>
  (COMPUTED_FIELDS as readonly string[]).includes(key);

/** §14.2's display definition, stored on the view. */
export interface ScheduleDefinition {
  /** §14.1's extent. A schedule is *of* a category. */
  readonly category: Category;
  fields: ScheduleField[];
  /** Field keys, applied in order. */
  sortBy: string[];
  /** §14.2's *"filter, sort, group — with headers, footers and blank lines"*. */
  groupBy?: string;
  /** Field keys to total. ⚠ Numeric only; a total over text is meaningless and is skipped. */
  totals: string[];
  /**
   * §14.2's *"itemize every instance OFF, to collapse identical rows into a count"*.
   *
   * ⚠ **`true` is one row per element; `false` is one row per distinct combination, with a
   * count.** §14.2 names the second as the one that matters: *"doors by type with a quantity is
   * the schedule anyone actually issues."*
   */
  itemize: boolean;
}

export function makeSchedule(category: Category, fields: string[]): ScheduleDefinition {
  return {
    category,
    fields: fields.map((key) => ({ key })),
    sortBy: [],
    totals: [],
    // ⚠ Itemized by default, because that is the state a drafter can SEE is wrong. A schedule
    // that silently collapsed forty doors into one row before anybody chose that would read as
    // a model with one door in it.
    itemize: true,
  };
}

export interface ScheduleRow {
  /** The elements this row stands for — one when itemized, many when collapsed. */
  readonly elementIds: string[];
  readonly cells: Record<string, ParameterValue>;
  /** §14.2's count. Always present, and 1 on an itemized row. */
  readonly count: number;
}

export interface ScheduleGroup {
  /** The value of `groupBy` for this group, as a heading. Null for an ungrouped schedule. */
  readonly heading: string | null;
  readonly rows: ScheduleRow[];
  /** Per-group totals — §14.2's *"totals on any numeric field, per group and overall"*. */
  readonly totals: Record<string, number>;
}

export interface ScheduleResult {
  readonly groups: ScheduleGroup[];
  readonly totals: Record<string, number>;
  readonly rowCount: number;
  /** Why nothing came back. */
  readonly refusal: string | null;
}

/** One cell's value, reading a computed field or a parameter. */
export function cellValue(model: ElementModel, element: Element, key: string): ParameterValue {
  switch (key) {
    case "id":
      return element.id;
    case "category":
      return element.category;
    case "type":
      return model.type(element.typeId)?.name ?? element.typeId;
    case "level":
      return model.level(element.level)?.name ?? element.level;
    case "count":
      return 1;
    case "structural":
      return isStructural(model, element);
    case "specCode":
      return resolveElementSpecItem(model, element)?.code ?? "";
    case "specTitle":
      return resolveElementSpecItem(model, element)?.title ?? "";
    case "specDivision":
      return resolveElementSpecItem(model, element)?.division ?? "";
    case "keynote":
      return resolveElementKeynote(model, element);
    default: {
      // ⚠ **Instance first, then the TYPE** — §1.2's split, read in the order that makes a
      // schedule useful: an instance value is this one's, and a type value is what every
      // instance of it shares. Reading only the instance would leave a fire-rating column
      // empty on every door whose rating is on its type.
      const customDef = model.projectParameterByName(key);
      if (customDef && customDef.categories.includes(element.category)) {
        return resolveProjectParamValue(model, element, customDef);
      }
      const own = element.parameters[key];
      if (own !== undefined) return own;
      return model.type(element.typeId)?.values[key] ?? null;
    }
  }
}

const numeric = (v: ParameterValue): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/**
 * Resolve a schedule against the model (§14.1, §14.2).
 *
 * ⚠ **It reads `elements` from the caller**, which is `resolveView`'s answer — so a schedule
 * inherits §11.3's filters rather than growing its own. Passing the model and re-querying here
 * would be the second opinion about what a view shows that B7 refuses.
 */
export function scheduleRows(
  model: ElementModel,
  definition: ScheduleDefinition,
  elements: readonly Element[],
): ScheduleResult {
  const keys = definition.fields.map((f) => f.key);
  if (!keys.length) {
    return { groups: [], totals: {}, rowCount: 0, refusal: "This schedule has no fields." };
  }

  const ofCategory = elements.filter((e) => e.category === definition.category);

  // §14.2's itemize. ⚠ Collapsed rows are keyed on EVERY field's value, so two doors differing
  // only in a column the schedule does not show collapse together — which is the whole point of
  // "doors by type with a quantity" rather than a list of forty identical lines.
  const rows: ScheduleRow[] = [];
  if (definition.itemize) {
    for (const e of ofCategory) {
      rows.push({
        elementIds: [e.id],
        cells: Object.fromEntries(keys.map((k) => [k, cellValue(model, e, k)])),
        count: 1,
      });
    }
  } else {
    const byKey = new Map<string, { ids: string[]; cells: Record<string, ParameterValue> }>();
    for (const e of ofCategory) {
      const cells = Object.fromEntries(keys.map((k) => [k, cellValue(model, e, k)]));
      // ⚠ `count` is excluded from the identity, or every row would be its own group.
      const signature = JSON.stringify(keys.filter((k) => k !== "count").map((k) => cells[k]));
      const row = byKey.get(signature) ?? { ids: [], cells };
      row.ids.push(e.id);
      byKey.set(signature, row);
    }
    for (const { ids, cells } of byKey.values()) {
      rows.push({ elementIds: ids, cells: { ...cells, ...(keys.includes("count") ? { count: ids.length } : {}) }, count: ids.length });
    }
  }

  // §14.2's sort, applied in the order the fields are named.
  const compare = (a: ScheduleRow, b: ScheduleRow): number => {
    for (const key of definition.sortBy) {
      const x = a.cells[key];
      const y = b.cells[key];
      const nx = numeric(x);
      const ny = numeric(y);
      const d = nx !== null && ny !== null ? nx - ny : String(x ?? "").localeCompare(String(y ?? ""));
      if (d !== 0) return d;
    }
    // ⚠ A stable tie-break on the first element id — invariant 11. Without it two identical
    // rows could swap between regenerations and a re-issued schedule would show a spurious diff.
    return (a.elementIds[0] ?? "").localeCompare(b.elementIds[0] ?? "");
  };
  rows.sort(compare);

  const totalsOf = (of: readonly ScheduleRow[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const key of definition.totals) {
      let sum = 0;
      let any = false;
      for (const row of of) {
        const n = numeric(row.cells[key]);
        // ⚠ A collapsed row's total counts it ONCE PER ELEMENT. A schedule showing "12 doors"
        // whose area column totalled one door's area is the arithmetic nobody checks and
        // everybody prices off.
        if (n !== null) {
          sum += n * (key === "count" ? 1 : row.count);
          any = true;
        }
      }
      if (any) out[key] = sum;
    }
    return out;
  };

  let groups: ScheduleGroup[];
  if (definition.groupBy) {
    const by = new Map<string, ScheduleRow[]>();
    for (const row of rows) {
      const heading = String(row.cells[definition.groupBy] ?? "");
      by.set(heading, [...(by.get(heading) ?? []), row]);
    }
    groups = [...by.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([heading, rs]) => ({ heading, rows: rs, totals: totalsOf(rs) }));
  } else {
    groups = [{ heading: null, rows, totals: totalsOf(rows) }];
  }

  return {
    groups,
    totals: totalsOf(rows),
    rowCount: rows.reduce((n, r) => n + r.count, 0),
    refusal: null,
  };
}

/**
 * §14.1's *"editing a cell in a schedule edits the element"*.
 *
 * ⚠⚠ **This is the whole reason a schedule holds no data.** There is one place the value lives,
 * and it is the element — so this writes there and the next `scheduleRows` sees it, rather than
 * a cell being updated and an element being told about it afterwards.
 *
 * ⚠ **A COMPUTED field is refused, naming what owns it** (§1.3's discipline). Typing into a
 * `type` or `count` column would be offering to change a number that is recomputed a
 * millisecond later, and §1.3 requires the refusal to say *which formula owns the field* rather
 * than silently discarding the keystroke.
 *
 * ⚠ **A collapsed row edits EVERY element it stands for**, and the caller is told how many. That
 * is §1.2's count confirmation arriving in a second place — a drafter typing a fire rating into a
 * row that reads "12" has changed twelve doors, and must be told so.
 */
export function editScheduleCell(
  model: ElementModel,
  row: ScheduleRow,
  key: string,
  value: ParameterValue,
): { changed: number } | { refused: string } {
  if (isComputed(key)) {
    return {
      refused:
        `"${key}" is computed from the model, not stored on the element, so it ` +
        `cannot be typed over. Change what it is derived from instead.`,
    };
  }
  const elements = row.elementIds.map((id) => model.element(id)).filter((e): e is Element => !!e);
  if (!elements.length) return { refused: "That row's elements are gone." };

  // ⚠ A parameter declared with a FORMULA is derived too (§1.3), and the refusal names it.
  for (const e of elements) {
    const def = model.type(e.typeId)?.parameters.find((p) => p.name === key);
    if (def?.formula) {
      return {
        refused:
          `"${key}" is driven by the formula \`${def.formula}\`, so it cannot be ` +
          `typed over. Edit the formula, or the parameters it reads.`,
      };
    }
  }

  const customDef = model.projectParameterByName(key);
  if (customDef) {
    let changed = 0;
    for (const e of elements) {
      if (!customDef.categories.includes(e.category)) continue;
      const res = setProjectParamValue(model, e, customDef, value);
      if (!res.ok) return { refused: res.reason };
      changed += 1;
    }
    return { changed };
  }

  for (const e of elements) e.parameters[key] = value;
  return { changed: elements.length };
}

/** The schedule definition a view carries, if it is one. */
export function scheduleOf(view: View): ScheduleDefinition | null {
  return view.type === "schedule" ? (view.schedule ?? null) : null;
}

/**
 * Resolve a schedule view to its rows — **the one path**, shared by `SCHEDULE`, the conductor
 * action and §14.2's placement on a sheet.
 *
 * ⚠⚠ **One path rather than three, and B7 is why.** A schedule drawn on a sheet and a schedule
 * read at the command line must be the same answer, or the thing somebody issued disagrees with
 * the thing they checked. Each caller re-doing `resolveView` + `scheduleRows` would be three
 * places that decide what a schedule shows, and they would diverge the first time one of them
 * gained a filter the others did not.
 */
export function resolveSchedule(
  model: ElementModel,
  view: View,
): { refused: string } | { definition: ScheduleDefinition; result: ScheduleResult } {
  const definition = scheduleOf(view);
  if (!definition) return { refused: `"${view.name}" is not a schedule.` };
  const contents = resolveView(model, view, model.filters(), viewRefusal(view));
  if (contents.refusal) return { refused: contents.refusal };
  return { definition, result: scheduleRows(model, definition, contents.elements) };
}
