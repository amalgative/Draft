import type { CommandCategory } from "../commands/categories";

/**
 * §11.6c's QUICK BAR — which of the properties bar's controls are on screen.
 *
 * Decided 2026-10-07, chosen from options: the bar **defaults to COLLAPSED**,
 * showing only the current layer, text style, plot style and hatch pattern;
 * it **expands with context** — the running command and the selection — and it
 * is **ALWAYS TWO ROWS**, so the window never jumps when a command starts.
 * ⛔ **ONE ROW since fix/109 (2026-10-31)**, the owner's ruling — still one
 * fixed height, so it still never jumps; see `LEAD_FIELDS`.
 *
 * ⛔⛔ **PURE, and that is why it is a file of its own.** The bar's risky
 * question is not how a control renders; it is WHICH controls are there while
 * TEXT runs over a selection holding a dimension. As a function of three plain
 * inputs that is a table of assertions; left inside the component it would be
 * reachable only by driving the app.
 *
 * ⚠ The lead controls are a CONSTANT, not an output: they never depend on
 * context. Only what follows each group's lead varies.
 */

/**
 * ⛔⛔ **ONE ROW since fix/109 (2026-10-31)** — the owner, pointing at the first
 * of the quick bar's two rows: *"that is the duplicate Current should just show
 * the line below and there shouldnt be two"*. The bar is one row: the scope
 * (`Current` / `N selected`), then each group — its toggle, its LEAD control,
 * and, while the group is shown, the rest of its controls — and Show all.
 *
 * The LEAD fields — always on the bar, beside their group's toggle, whatever is
 * running, selected or collapsed: what the two-row bar's first row carried, less
 * the plot style (now the Layer group's), plus the DIMENSION STYLE. ⚠ The
 * dimension style was on screen only once a dimension was selected or a
 * dimension command ran, so the owner could not set the current one with nothing
 * selected; layer, text style and hatch pattern were always on for exactly that
 * reason, and it had none not to be.
 */
export const LEAD_FIELDS = ["layer", "textStyle", "dimStyle", "hatchPattern"] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];

/**
 * The bar's groups, in bar order. ⚠ `object` is colour, linetype, lineweight
 * and plot style — what every entity carries — and is named for what it edits;
 * its TOGGLE reads "Layer", the control that leads it (`GROUP_LEAD`).
 */
export const CONTEXT_GROUPS = ["object", "text", "dim", "hatch"] as const;
export type ContextGroup = (typeof CONTEXT_GROUPS)[number];

/**
 * Every row-2 control, by group, in bar order.
 *
 * ⛔ **Every control the bar carried before 2026-10-07 is in exactly one of
 * these lists or in `LEAD_FIELDS`** — `propBarContext.test.ts` holds the union
 * to the bar's rendered aria-labels under "Show all", so a control dropped from
 * here cannot quietly become unreachable.
 */
export const GROUP_FIELDS = {
  // ⚠ Plot style joined the Layer group in fix/109: an object's appearance, set
  //   or edited beside its colour, linetype and lineweight.
  object: ["color", "linetype", "lineweight", "plotStyle"],
  text: [
    "font",
    "textHeight",
    "hAlign",
    "vAlign",
    "bold",
    "italic",
    "underline",
    "widthFactor",
    "oblique",
    "rotation",
    "singleLine",
  ],
  dim: [
    // ⚠ fix/098 — rendered only in a feet-and-inches drawing (`PropertiesBar`).
    "dimFootInch",
    // ⚠ fix/105 — likewise only in a feet-and-inches drawing.
    "dimZeroFeet",
    // ⚠ fix/105 — only in a METRIC drawing.
    "dimMetricUnit",
    "dimTextStyle",
    "dimFont",
    "dimTextHeight",
    "dimTextPlacement",
    "dimTextHorizontal",
    "dimTextOverride",
  ],
  hatch: ["hatchScale", "islands"],
} as const satisfies Record<ContextGroup, readonly string[]>;
export type ContextField = (typeof GROUP_FIELDS)[ContextGroup][number];

/**
 * Commands that put the TEXT controls up — they make or restyle text.
 *
 * ⚠ BY ID, because the category cannot say it: `draw.text` is a Draw command
 * and so is `draw.line`, and the rule gives them different rows.
 */
export const TEXT_COMMANDS: ReadonlySet<string> = new Set([
  "draw.text",
  "draw.style",
  "modify.textedit",
  "annotate.field",
  "annotate.textmask",
  "settings.textsize",
]);

/**
 * Commands that put the DIMENSION controls up. ⚠ Every id in `groups.ts`'s
 * Annotate › Dimensions group belongs here — `propBarContext.test.ts` checks
 * that, so a new dimension command added there and forgotten here fails by
 * name — plus DIMSTYLE and DIMOVERRIDE, which edit what the controls show.
 */
export const DIM_COMMANDS: ReadonlySet<string> = new Set([
  "annotate.dimlinear",
  "annotate.dimaligned",
  "annotate.dimangular",
  "annotate.dimarc",
  "annotate.dimradius",
  "annotate.dimdiameter",
  "annotate.dimjogged",
  "annotate.dimordinate",
  "annotate.dimcontinue",
  "annotate.dimbaseline",
  "annotate.qdim",
  "annotate.centermark",
  "annotate.centerline",
  "annotate.leader",
  "annotate.dimstyle",
  "annotate.dimoverride",
]);

/**
 * Commands that put the HATCH controls up.
 *
 * ⚠⚠ **`annotate.hatch` is a DRAW command** — `groups.ts` files it under Draw ›
 * Fill and text, and that listing decides its category. So keyed by category
 * alone HATCH would show colour and linetype and never its own scale, which is
 * exactly backwards. The id table is consulted FIRST for that reason.
 */
export const HATCH_COMMANDS: ReadonlySet<string> = new Set([
  "annotate.hatch",
  "annotate.hatchedit",
  "annotate.hatchimport",
]);

/**
 * The categories whose commands DRAW something with a colour, linetype and
 * lineweight — by ruling, a drawing command gets the colour, linetype and lineweight.
 * Model is here because a solid is drawn in the current colour as a line is.
 * ⚠ Modify, Annotate and Structure are NOT: a MOVE acts on its selection, and
 * the selection rule below already shows what that selection carries.
 */
const DRAWING_CATEGORIES: ReadonlySet<CommandCategory> = new Set<CommandCategory>(["Draw", "Model", "Surfaces"]);

/** What a running command adds to row 2. `null` id — nothing running — adds nothing. */
export function commandGroups(id: string | null, category: CommandCategory | null): ContextGroup[] {
  if (!id) return [];
  if (TEXT_COMMANDS.has(id)) return ["text"];
  if (DIM_COMMANDS.has(id)) return ["dim"];
  if (HATCH_COMMANDS.has(id)) return ["hatch"];
  return category && DRAWING_CATEGORIES.has(category) ? ["object"] : [];
}

/**
 * What a selection adds to row 2, from the TYPES it holds.
 *
 * ⚠ Anything selected brings `object`: every entity carries a colour, a
 * linetype and a lineweight, and those three are how a selection is edited
 * from this bar. Text, dimensions and hatches add their own blocks.
 *
 * ⛔ **A selected HATCH brings the hatch group — decided 2026-10-07**, reversing
 * the first quick bar: the group's controls now EDIT the selected hatches
 * (pattern on row 1, scale and islands here), so they have something to do.
 * ⚠ A MASK (§7.6a's wipeout) arrives as `"mask"`, not `"hatch"`: it never
 * draws a pattern, so it raises nothing beyond `object`.
 */
export function selectionGroups(types: Iterable<string>): ContextGroup[] {
  const seen = new Set(types);
  if (!seen.size) return [];
  const out: ContextGroup[] = ["object"];
  if (seen.has("text")) out.push("text");
  if (seen.has("dimension")) out.push("dim");
  if (seen.has("hatch")) out.push("hatch");
  return out;
}

/**
 * Row 2: the groups the context asks for, deduplicated and in bar order.
 *
 * ⚠ `showAll` is the drafter's PIN — every group, whatever is running — and
 * the door that keeps every control reachable without a context for it.
 */
export function contextGroups(ctx: {
  command: string | null;
  category: CommandCategory | null;
  selectionTypes: Iterable<string>;
  showAll: boolean;
}): ContextGroup[] {
  if (ctx.showAll) return [...CONTEXT_GROUPS];
  const wanted = new Set([
    ...commandGroups(ctx.command, ctx.category),
    ...selectionGroups(ctx.selectionTypes),
  ]);
  return CONTEXT_GROUPS.filter((g) => wanted.has(g));
}

/** Row 2's fields, flattened in bar order — what the bar renders for `groups`. */
export function contextFields(groups: readonly ContextGroup[]): ContextField[] {
  return groups.flatMap((g) => [...GROUP_FIELDS[g]]);
}

/**
 * ⛔⛔ **THE GROUP TOGGLES — fix/109, 2026-10-31.** The owner saw *a duplicate
 * that doesn't expand on top of the one that works*: the first row read
 * `Layer: … Text style: … Hatch: …` and the second `Object: … Text: …
 * Dimension: … Hatch options: …`, in one dimmed label style, and only the
 * second row's names could be clicked. Now each group is named ONCE, by a toggle
 * button that heads it, and the bar is one row.
 *
 * Each group's LEAD control, which sits beside its toggle. `object` (colour,
 * linetype, lineweight, plot style) is led by the LAYER, where those lived
 * before the quick bar, and its button is named "Layer" for that reason.
 */
export const GROUP_LEAD: Readonly<Record<ContextGroup, LeadField>> = {
  object: "layer",
  text: "textStyle",
  dim: "dimStyle",
  hatch: "hatchPattern",
};

/**
 * Whether a group's controls (past its lead) are on the bar.
 *
 * ⚠ Three inputs, and their order is the whole rule: a group the drafter turned
 * OFF stays off whatever raises it (`collapsed`, the row-2 collapse list of
 * 2026-09-11, kept); otherwise it is on when the context raises it (`raised`,
 * which `contextGroups` fills with every group under Show all) or when the
 * drafter turned it ON with nothing raising it (`pinned`).
 */
export function groupShown(
  g: ContextGroup,
  raised: readonly ContextGroup[],
  pinned: readonly string[],
  collapsed: readonly string[],
): boolean {
  if (collapsed.includes(g)) return false;
  return raised.includes(g) || pinned.includes(g);
}

/**
 * One press of a group toggle: a group that was showing hides, one that was
 * hidden shows — whatever the reason it was in that state.
 *
 * ⚠⚠ **Why two lists and not one.** Turning ON a group nothing raises has to
 * outlive the press (it is how this drafter likes the bar), and so does turning
 * OFF a group the running command raises. One list could hold only one of the
 * two. ⚠ Each press takes the group out of the list that no longer applies, so
 * the two never both hold it.
 */
export function toggleGroup(
  g: ContextGroup,
  raised: readonly ContextGroup[],
  pinned: readonly string[],
  collapsed: readonly string[],
): { pinned: string[]; collapsed: string[] } {
  const without = (l: readonly string[]) => l.filter((k) => k !== g);
  if (groupShown(g, raised, pinned, collapsed)) {
    return {
      pinned: without(pinned),
      collapsed: raised.includes(g) ? [...without(collapsed), g] : without(collapsed),
    };
  }
  return {
    pinned: raised.includes(g) ? without(pinned) : [...without(pinned), g],
    collapsed: without(collapsed),
  };
}

/**
 * ⛔⛔ **SHOW ALL IS ON EXACTLY WHEN EVERY GROUP IS SHOWING — fix/110, 2026-10-31.**
 * The owner, on fix/109's bar: *"the show all button doesnt flip off when you
 * minimize one of the buttons and re expand them all when you re click it seams
 * to stop working after the first use"*.
 *
 * ⚠⚠ **The cause.** The switch drew the PERSISTED `propBarShowAll`, and a group
 * collapsed under it went into `collapsedPropBar`, which `groupShown` lets win
 * over everything. So collapsing Text left the switch ON over a bar that was not
 * showing all; and turning it off and on again changed `propBarShowAll` and
 * never touched `collapsedPropBar`, so the collapsed group stayed shut — "on"
 * opened nothing after its first use.
 *
 * ▶ So the SWITCH is derived (`allShown`), and the presses below keep the stored
 * state consistent with it: ON clears every collapse; collapsing a group while
 * Show all is on turns it OFF and pins the other three, so they stay open; OFF
 * returns each group to the context and the drafter's own pins. ⚠ Opening the
 * last closed group by hand makes all four show, and the switch says so — and
 * that is stored as Show all, NOT as a fourth pin, so OFF can still turn it off.
 */
export interface GroupState {
  readonly showAll: boolean;
  readonly pinned: readonly string[];
  readonly collapsed: readonly string[];
}

/** The groups showing: `context` is what the command and selection raise, WITHOUT Show all. */
export function shownGroups(context: readonly ContextGroup[], s: GroupState): ContextGroup[] {
  const raised: readonly ContextGroup[] = s.showAll ? CONTEXT_GROUPS : context;
  return CONTEXT_GROUPS.filter((g) => groupShown(g, raised, s.pinned, s.collapsed));
}

/** What the Show all switch reads: every group showing. */
export const allShown = (context: readonly ContextGroup[], s: GroupState): boolean =>
  shownGroups(context, s).length === CONTEXT_GROUPS.length;

/** The Show all switch, pressed to `on`. */
export function pressShowAll(on: boolean, context: readonly ContextGroup[], s: GroupState): GroupState {
  // ON opens all four, whatever was collapsed; the pins are kept for OFF to return to.
  if (on) return { showAll: true, pinned: [...s.pinned], collapsed: [] };
  const off: GroupState = { showAll: false, pinned: [...s.pinned], collapsed: [...s.collapsed] };
  // ⚠ Pins covering every group would leave OFF looking ON — a switch that cannot
  //   be turned off. Back to the context alone, then. (A context that itself
  //   raises all four — a selection holding every kind — is honestly "all".)
  return allShown(context, off) ? { ...off, pinned: [] } : off;
}

/** A group toggle, pressed. */
export function pressGroup(g: ContextGroup, context: readonly ContextGroup[], s: GroupState): GroupState {
  const shown = shownGroups(context, s);
  if (s.showAll && shown.includes(g)) {
    // Collapsing under Show all: Show all goes OFF, the others stay open as pins.
    return {
      showAll: false,
      pinned: shown.filter((x) => x !== g && !context.includes(x)),
      collapsed: context.includes(g) ? [g] : [],
    };
  }
  const raised: readonly ContextGroup[] = s.showAll ? CONTEXT_GROUPS : context;
  const after: GroupState = { showAll: s.showAll, ...toggleGroup(g, raised, s.pinned, s.collapsed) };
  if (!s.showAll && allShown(context, after)) {
    // The last closed group, opened by hand: that is Show all — stored as such,
    // with the pins as they were, so OFF has somewhere to return to.
    return { showAll: true, pinned: s.pinned.filter((x) => x !== g), collapsed: [] };
  }
  return after;
}
