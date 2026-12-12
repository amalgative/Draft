import { MODEL_SPACE } from "../../engine/scene/layout";
import { STANDARD_LINETYPES } from "../../engine/scene/linetype";
import {
  emptyColorTable,
  isColorTable,
  monochromeColorTable,
  namedTables,
  type ColorPenEntry,
  type ColorPenTable,
  type PenTable,
  type PlotStyle,
  type PlotStyleTable,
} from "../../engine/scene/plotStyle";
import { NO_PEN_TABLE, sheetPenTable } from "../../engine/scene/plotPresets";
import { readCtb, writeCtb, type CtbLosses, type CtbRefusal } from "../../io/ctb";
import { pickFileToRead, pickSaveAs, readFileBytes, writeFileBytes } from "../../ipc/commands";
import { errorText } from "../errorText";
import type { CommandContext, CommandDef } from "../types";
import {
  PutPlotStyleTableCommand,
  SetDefaultPlotStyleTableCommand,
  SetLayoutPlotStyleCommand,
} from "../../engine/commands/layoutCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { t, tPlural } from "../../i18n/t";

/**
 * PLOTSTYLE — plot style tables and the styles in them (spec.md §13.1b).
 *
 * **`Set` attaches a table to the current LAYOUT**, because two sheets of the
 * same drawing legitimately issue differently: a coloured presentation plan and
 * a monochrome construction sheet.
 *
 * ⚠ **`New` and `Style` are why this command grew.** §13.1b describes three
 * layers — a table, named styles in it, and assignment per layer and per entity
 * — and the only one a drafter could reach was attaching the seeded Monochrome
 * table to a sheet. `monochromeTable()` ships with an EMPTY styles array, so
 * there was never a named style in a new drawing, so nothing could be assigned
 * one, so the per-layer assignment and the whole resolution order had no way to
 * do anything. Everything below the table was BUILT AND UNREACHABLE, and adding
 * per-entity assignment without this would have made it three layers deep.
 *
 * The option shape is DIMSTYLE's, which is the precedent beside it for "a named
 * thing with properties, edited from the command line" (§0.1 strikes the tabbed
 * dialog other CAD programs use for both).
 *
 * ⚠ **Only `Set` needs a layout.** Tables and styles belong to the DRAWING, so
 * creating one in model space is legitimate; the old command refused outright
 * before asking what the drafter wanted.
 */

/** "." is §13.1b's "use the object's" — absent, rather than any value. */
const OBJECTS = ".";

/**
 * One style, as a phrase — *"#ff0000, 50% ink, 0.25 mm, Dashed, plotted"*.
 *
 * ⚠ A colour and a linetype NAME are drawing data and stay verbatim; every
 * word around them is prose. The join is the catalogue's for the same reason
 * `layout.plot.clauseSep` is: a comma-space is punctuation, and punctuation
 * belongs to the language.
 */
const describeStyle = (s: PlotStyle): string =>
  [
    s.color ?? t("layout.style.objectColor"),
    s.screening !== undefined
      ? t("layout.style.screening", { percent: s.screening })
      : t("layout.style.fullInk"),
    s.lineweight !== undefined
      ? t("layout.style.lineweight", { mm: s.lineweight })
      : t("layout.style.objectWeight"),
    s.linetype ?? t("layout.style.objectLinetype"),
    s.plot === false ? t("layout.style.notPlotted") : t("layout.style.plotted"),
  ].join(t("layout.style.sep"));

export const plotStyleCommand: CommandDef = {
  id: "layout.plotstyle",
  title: "Plot Style Table",
  aliases: ["plotstyle", "pstyle"],

  async run(ctx) {
    const drawing = ctx.drawing;
    const layout = drawing.layouts().find((l) => l.id === drawing.activeSpace);

    listTables(ctx);
    const what = await ctx.getString({
      // ⚠ `Set`, `New`, `Style` and `?` are typed KEYWORDS and are
      // substituted, so the sentence moves and what a drafter types does not.
      prompt: t("layout.prompt.plotStyleOption", { current: "Set" }),
      // ⚠ `Pen`, `Default`, `Import` and `Export` (added 2026-10-06): the
      // colour-dependent tables and the drawing's default table, typed.
      keywords: ["Set", "New", "Color", "Style", "Pen", "Default", "Import", "Export", "?"],
      defaultValue: "Set",
      validate: () =>
        t("layout.validate.plotStyleOption", {
          options: "Set, New, Color, Style, Pen, Default, Import, Export, ?",
        }),
    });
    if (what.kind === "cancelled") return;
    const option = what.kind === "keyword" ? what.keyword : what.value;

    if (option === "?") return listStyles(ctx);
    if (option === "New") return newTable(ctx);
    if (option === "Style") return editStyle(ctx);
    if (option === "Color") return newColorTable(ctx);
    if (option === "Pen") return editPen(ctx);
    if (option === "Default") return setDrawingDefault(ctx);
    if (option === "Import") return importCtb(ctx);
    if (option === "Export") return exportCtb(ctx);

    // Set. This is the half that needs a sheet — a table attaches to a LAYOUT.
    if (drawing.activeSpace === MODEL_SPACE || !layout) {
      // §13.1a lists fit-to-page model plotting as not built, so model space has
      // no plot of its own for the setting to apply to.
      ctx.echo(t("layout.refuse.tableNeedsSheet", { layout: "LAYOUT" }));
      return;
    }

    const names = drawing.plotStyleTableNames();
    /**
     * ⚠⚠ **`None` and `Inherit` are TWO answers since the drawing has a default
     * table** (decided 2026-10-06). `None` plots this sheet AS DRAWN even where
     * the drawing's default is monochrome (`NO_PEN_TABLE`); `Inherit` lets go,
     * so the sheet takes its preset's table or the drawing's default. Before
     * defaults existed the two meant the same, which is why `None` was enough.
     */
    const current =
      layout.plotStyleTable === undefined
        ? "Inherit"
        : layout.plotStyleTable === NO_PEN_TABLE
          ? "None"
          : layout.plotStyleTable;
    const res = await ctx.getString({
      // ⚠ `None` and `Inherit` are typed back, so the default shown stays
      // canonical and retypeable (§8.1).
      prompt: t("layout.prompt.plotStyleTable", { current, none: "None", inherit: "Inherit" }),
      defaultValue: current,
    });
    if (res.kind !== "string") return;

    const wanted = res.value.trim();
    if (wanted.toLowerCase() === "none") {
      // ⚠ Through the history engine, like the dialog's control — see
      // `SetLayoutPlotStyleCommand` for what assigning it straight cost.
      historyFor(ctx.drawing).execute(new SetLayoutPlotStyleCommand(ctx.drawing, layout.id, NO_PEN_TABLE));
      ctx.echo(t("layout.echo.plotsAsDrawn", { name: layout.name }));
      return;
    }
    if (wanted.toLowerCase() === "inherit") {
      historyFor(ctx.drawing).execute(new SetLayoutPlotStyleCommand(ctx.drawing, layout.id, undefined));
      const now = sheetPenTable(ctx.drawing, layout);
      ctx.echo(inheritedMessage(layout.name, now.name));
      return;
    }

    // Matched case-INSENSITIVELY, since the user is typing a name they read off
    // the echo above, but stored with the table's own casing.
    const match = names.find((n) => n.toLowerCase() === wanted.toLowerCase());
    if (!match) {
      ctx.echo(t("layout.refuse.noSuchTableUnchanged", { name: wanted }));
      return;
    }
    historyFor(ctx.drawing).execute(new SetLayoutPlotStyleCommand(ctx.drawing, layout.id, match));
    ctx.echo(t("layout.echo.plotsThrough", { name: layout.name, table: match }));
  },
};


/**
 * ⚠ The four helpers below exist for the ECHO INVENTORY's one allowance: a call
 * opening with `…Message(` counts as keyed, because such a helper resolves the
 * catalogue itself. `ctx.echo(cond ? t(a) : t(b))` does NOT — the detector reads
 * the call's first token and cannot see into a ternary — and that
 * over-inclusiveness is deliberate, so the fix is to name the composition rather
 * than to loosen the guard.
 */
const tableListMessage = (names: readonly string[]): string =>
  names.length
    ? t("layout.echo.tableList", { names: names.join(", ") })
    : t("layout.echo.tablesNone");

const layoutTableMessage = (name: string, table: string | undefined): string =>
  table
    ? t("layout.echo.layoutTable", { name, table })
    : t("layout.echo.layoutNoTable", { name });

const tableDefaultMessage = (name: string, dflt: PlotStyle | undefined): string =>
  dflt
    ? t("layout.echo.tableDefault", { name, style: describeStyle(dflt) })
    : t("layout.echo.tableNoDefault", { name });

const styleHeaderMessage = (existing: PlotStyle | undefined, name: string): string =>
  existing
    ? t("layout.echo.editingStyle", { name: existing.name, style: describeStyle(existing) })
    : t("layout.echo.newStyle", { name, objects: OBJECTS });

const inheritedMessage = (name: string, table: string | undefined): string =>
  table ? t("layout.echo.inheritsTable", { name, table }) : t("layout.echo.plotsAsDrawn", { name });

const defaultTableMessage = (table: string | undefined): string =>
  table ? t("layout.echo.defaultTable", { table }) : t("layout.echo.noDefaultTable");

const ctbRefusalMessage = (why: CtbRefusal): string =>
  why === "namedTable"
    ? t("layout.refuse.ctbIsStb")
    : why === "notCtb"
      ? t("layout.refuse.ctbNotCtb")
      : t("layout.refuse.ctbDamaged");

/** The tables, and which one this sheet plots through. */
function listTables(ctx: CommandContext): void {
  const names = ctx.drawing.plotStyleTableNames();
  const layout = ctx.drawing.layouts().find((l) => l.id === ctx.drawing.activeSpace);
  ctx.echo(tableListMessage(names));
  // ⚠ The table the sheet ACTUALLY plots through — its own, its preset's or the
  // drawing's default — not only the one it names (decided 2026-10-06).
  if (layout) ctx.echo(layoutTableMessage(layout.name, sheetPenTable(ctx.drawing, layout).name));
  const dflt = ctx.drawing.defaultPlotStyleTable;
  if (dflt) ctx.echo(t("layout.echo.defaultTable", { table: dflt }));
}

/** Every table with every style in it — §13.1b's `?`. */
function listStyles(ctx: CommandContext): void {
  // ⚠ `tbl`, not `t` — `noShadowedT` catches this the moment the file imports
  // the translator, and inside the shadow the correct call cannot be written.
  for (const tbl of namedTables(ctx.drawing.plotStyleTables())) {
    // A table need not have a default — one with none overrides nothing at all
    // until a style is assigned, which is what a freshly created table is.
    ctx.echo(tableDefaultMessage(tbl.name, tbl.default));
    if (!tbl.styles.length) ctx.echo(t("layout.echo.tableNoStyles"));
    for (const st of tbl.styles) {
      ctx.echo(t("layout.echo.tableStyle", { name: st.name, style: describeStyle(st) }));
    }
  }
  for (const tbl of ctx.drawing.plotStyleTables().filter(isColorTable)) listPens(ctx, tbl);
}

async function newTable(ctx: CommandContext): Promise<void> {
  const res = await ctx.getString({
    prompt: t("layout.prompt.newTableName"),
    validate: (v) =>
      !v.trim()
        ? t("layout.validate.tableNeedsName")
        : ctx.drawing.plotStyleTableNames().some((n) => n.toLowerCase() === v.trim().toLowerCase())
          ? t("layout.validate.tableNameTaken", { name: v.trim() })
          : null,
  });
  if (res.kind !== "string") return;
  // A table whose default overrides NOTHING, so attaching it changes no sheet
  // until a style is put in it. The alternative — seeding it with the
  // monochrome default — would make "new table" silently mean "plot in black".
  // ⚠ Through the history engine since 2026-10-06: U takes a new table back.
  put(ctx, {
    name: res.value.trim(),
    default: { name: "Default" },
    styles: [],
  });
  ctx.echo(t("layout.echo.tableCreated", { name: res.value.trim(), style: "Style" }));
}

/** Add or replace a table, undoably. */
const put = (ctx: CommandContext, table: PenTable): void =>
  historyFor(ctx.drawing).execute(new PutPlotStyleTableCommand(ctx.drawing, table));

/** A name no table has yet, or a refusal. */
const tableNameRefusal = (ctx: CommandContext, v: string): string | null =>
  !v.trim()
    ? t("layout.validate.tableNeedsName")
    : ctx.drawing.plotStyleTableNames().some((n) => n.toLowerCase() === v.trim().toLowerCase())
      ? t("layout.validate.tableNameTaken", { name: v.trim() })
      : null;

/**
 * A new COLOUR-DEPENDENT table (added 2026-10-06) — the conventional `.ctb`.
 *
 * ⚠ `Monochrome` starts every one of the 255 pens black, which is what most
 * offices' `.ctb` is; `Empty` overrides nothing until a pen is edited — the
 * same rule `New` follows for a named table.
 */
async function newColorTable(ctx: CommandContext): Promise<void> {
  const res = await ctx.getString({
    prompt: t("layout.prompt.newTableName"),
    validate: (v) => tableNameRefusal(ctx, v),
  });
  if (res.kind !== "string") return;
  const name = res.value.trim();
  const start = await ctx.getString({
    prompt: t("layout.prompt.colorTableStart", { current: "Empty" }),
    keywords: ["Empty", "Monochrome"],
    defaultValue: "Empty",
    validate: () => t("layout.validate.oneOf", { options: "Empty, Monochrome" }),
  });
  if (start.kind === "cancelled") return;
  const mono = (start.kind === "keyword" ? start.keyword : start.value) === "Monochrome";
  put(ctx, mono ? monochromeColorTable(name) : emptyColorTable(name));
  ctx.echo(t("layout.echo.colorTableCreated", { name, pen: "Pen" }));
}

/** One pen of a colour table, as a phrase — the named style's phrase without a name. */
const describePen = (p: ColorPenEntry): string => describeStyle({ name: "", ...p });

/** Every pen a colour table overrides, by colour index. */
function listPens(ctx: CommandContext, table: ColorPenTable): void {
  ctx.echo(t("layout.echo.colorTable", { name: table.name, count: table.pens.length }));
  for (const p of table.pens) ctx.echo(t("layout.echo.colorPen", { aci: p.aci, pen: describePen(p) }));
}

/** Ask for a colour table by name. */
async function whichColorTable(ctx: CommandContext): Promise<ColorPenTable | null> {
  const tables = ctx.drawing.plotStyleTables().filter(isColorTable);
  if (!tables.length) {
    ctx.echo(t("layout.refuse.noColorTables", { command: "Color" }), "error");
    return null;
  }
  const which = await ctx.getString({
    prompt: t("layout.prompt.whichTable", { current: tables[0]!.name }),
    defaultValue: tables[0]!.name,
    validate: (v) =>
      tables.some((tbl) => tbl.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("layout.refuse.tableNotFound", { name: v.trim() }),
  });
  if (which.kind !== "string") return null;
  return tables.find((tbl) => tbl.name.toLowerCase() === which.value.trim().toLowerCase()) ?? null;
}

/**
 * Edit one PEN of a colour table — what an object of one ACI colour plots as.
 *
 * ⚠ The same four questions `Style` asks, with "." meaning the object's, so a
 * drafter who knows one knows the other. A pen left overriding nothing is
 * REMOVED, keeping the table sparse.
 */
async function editPen(ctx: CommandContext): Promise<void> {
  const table = await whichColorTable(ctx);
  if (!table) return;
  const index = await ctx.getString({
    prompt: t("layout.prompt.penIndex"),
    validate: (v) => (/^\d+$/.test(v.trim()) && +v >= 1 && +v <= 255 ? null : t("layout.validate.penIndex")),
  });
  if (index.kind !== "string") return;
  const aci = Number(index.value.trim());
  const start: ColorPenEntry = table.pens.find((p) => p.aci === aci) ?? { aci };
  ctx.echo(t("layout.echo.editingPen", { aci, pen: describePen(start) }));

  const color = await override(
    ctx,
    t("layout.prompt.styleColor"),
    start.color,
    (v) => (/^#?[0-9a-f]{6}$/i.test(v) ? (v.startsWith("#") ? v : `#${v}`) : null),
    (v) => v,
  );
  if (!color) return;
  const screening = await override(
    ctx,
    t("layout.prompt.styleScreening"),
    start.screening,
    (v) => (/^\d+(\.\d+)?$/.test(v) && Number(v) >= 0 && Number(v) <= 100 ? Number(v) : null),
    (v) => String(v),
  );
  if (!screening) return;
  const lineweight = await override(
    ctx,
    t("layout.prompt.styleLineweight"),
    start.lineweight,
    (v) => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : null),
    (v) => String(v),
  );
  if (!lineweight) return;
  const plot = await ctx.getValue({
    prompt: start.plot === false ? t("layout.prompt.stylePlotsNot") : t("layout.prompt.stylePlotsYes"),
    keywords: ["Yes", "No"],
    defaultValue: start.plot === false ? 0 : 1,
  });
  if (plot.kind === "cancelled") return;
  const plotted = plot.kind === "keyword" ? plot.keyword === "Yes" : plot.value !== 0;

  const pen: ColorPenEntry = {
    aci,
    ...(color.value !== undefined ? { color: color.value } : {}),
    ...(screening.value !== undefined ? { screening: screening.value } : {}),
    ...(lineweight.value !== undefined ? { lineweight: lineweight.value } : {}),
    ...(start.linetype !== undefined ? { linetype: start.linetype } : {}),
    ...(plotted ? {} : { plot: false }),
  };
  const others = table.pens.filter((p) => p.aci !== aci);
  const pens = Object.keys(pen).length > 1 ? [...others, pen].sort((a, b) => a.aci - b.aci) : others;
  put(ctx, { ...table, pens });
  ctx.echo(t("layout.echo.penSaved", { table: table.name, aci, pen: describePen(pen) }));
}

/** The drawing's DEFAULT pen table — what a sheet plots through when nothing else names one. */
async function setDrawingDefault(ctx: CommandContext): Promise<void> {
  const names = ctx.drawing.plotStyleTableNames();
  const current = ctx.drawing.defaultPlotStyleTable ?? "None";
  const res = await ctx.getString({
    // ⚠ `None` is typed back — canonical, retypeable (§8.1).
    prompt: t("layout.prompt.defaultTable", { current }),
    defaultValue: current,
    validate: (v) =>
      v.trim().toLowerCase() === "none" || names.some((n) => n.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("layout.refuse.tableNotFound", { name: v.trim() }),
  });
  if (res.kind !== "string") return;
  const wanted = res.value.trim();
  const match = names.find((n) => n.toLowerCase() === wanted.toLowerCase());
  historyFor(ctx.drawing).execute(new SetDefaultPlotStyleTableCommand(ctx.drawing, match));
  ctx.echo(defaultTableMessage(match));
}

/** What a `.ctb` read or write could not carry, as one sentence each — or none. */
function ctbLosses(ctx: CommandContext, losses: CtbLosses): void {
  if (losses.linetypes) ctx.echo(tPlural("layout.warn.ctbLinetypes", losses.linetypes), "error");
  if (losses.penFeatures) ctx.echo(tPlural("layout.warn.ctbPenFeatures", losses.penFeatures), "error");
  if (losses.notPlotted) ctx.echo(tPlural("layout.warn.ctbNotPlotted", losses.notPlotted), "error");
}

/** Import a `.ctb` plot-style file as a colour table. */
async function importCtb(ctx: CommandContext): Promise<void> {
  const path = await pickFileToRead(t("layout.ctb.pickTitle"), t("layout.ctb.pickLabel"), ["ctb"]);
  if (!path) return;
  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(path);
  } catch {
    ctx.echo(t("layout.refuse.ctbUnreadable"), "error");
    return;
  }
  const base = (path.split(/[\\/]/).pop() ?? "Imported").replace(/\.ctb$/i, "") || "Imported";
  const res = await ctx.getString({
    prompt: t("layout.prompt.importTableName", { current: base }),
    defaultValue: base,
    validate: (v) => tableNameRefusal(ctx, v),
  });
  if (res.kind !== "string") return;
  const read = await readCtb(bytes, res.value.trim());
  if ("refused" in read) {
    ctx.echo(ctbRefusalMessage(read.refused), "error");
    return;
  }
  put(ctx, read.table);
  ctx.echo(t("layout.echo.ctbImported", { name: read.table.name, count: read.table.pens.length }));
  ctbLosses(ctx, read.losses);
}

/** Export a colour table as a `.ctb` plot-style file. */
async function exportCtb(ctx: CommandContext): Promise<void> {
  const table = await whichColorTable(ctx);
  if (!table) return;
  const path = await pickSaveAs(`${table.name.replace(/\.ctb$/i, "")}.ctb`, t("layout.ctb.pickLabel"), "ctb");
  if (!path) return;
  const { bytes, losses } = await writeCtb(table);
  try {
    await writeFileBytes(path, bytes);
  } catch (err) {
    ctx.echo(t("layout.refuse.ctbWriteFailed", { error: errorText(err) }), "error");
    return;
  }
  ctx.echo(t("layout.echo.ctbExported", { name: table.name, path }));
  ctbLosses(ctx, losses);
}

/** Ask for one override, where Enter keeps what is there and "." defers to the object. */
async function override<T>(
  ctx: CommandContext,
  prompt: string,
  current: T | undefined,
  parse: (v: string) => T | null,
  show: (v: T) => string,
): Promise<{ value: T | undefined } | null> {
  const shown = current === undefined ? OBJECTS : show(current);
  const res = await ctx.getString({
    prompt: t("layout.prompt.override", { what: prompt, current: shown }),
    defaultValue: shown,
    validate: (v) =>
      v.trim() === OBJECTS || parse(v.trim()) !== null
        ? null
        : t("layout.validate.override", { value: v.trim(), objects: OBJECTS }),
  });
  if (res.kind !== "string") return null;
  const typed = res.value.trim();
  // "." is the only way BACK to "use the object's" — without it a property could
  // be set and never unset, which is the shape §7.1's ByLayer exists to avoid.
  //
  // ⚠ A mutation removing this check SURVIVES, and it is an equivalent mutant
  // rather than a missing test: every parser above happens to reject "." on its
  // own, so `parse(".") ?? undefined` gives the same answer today. The check
  // stays because that agreement is a COINCIDENCE of four regexes — a parser
  // that ever accepted the sentinel would silently store it as a value — and
  // stating the sentinel once is what makes it a decision rather than luck.
  return { value: typed === OBJECTS ? undefined : (parse(typed) ?? undefined) };
}

async function editStyle(ctx: CommandContext): Promise<void> {
  const tables = namedTables(ctx.drawing.plotStyleTables());
  if (!tables.length) {
    ctx.echo(t("layout.refuse.noTables", { command: "New" }), "error");
    return;
  }
  const which = await ctx.getString({
    prompt: t("layout.prompt.whichTable", { current: tables[0].name }),
    defaultValue: tables[0].name,
    validate: (v) =>
      tables.some((tbl) => tbl.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("layout.refuse.tableNotFound", { name: v.trim() }),
  });
  if (which.kind !== "string") return;
  const table = tables.find((tbl) => tbl.name.toLowerCase() === which.value.trim().toLowerCase())!;

  const named = await ctx.getString({
    prompt: t("layout.prompt.styleName"),
    validate: (v) => (v.trim() ? null : t("layout.validate.styleNeedsName")),
  });
  if (named.kind !== "string") return;
  const name = named.value.trim();
  const existing = table.styles.find((s) => s.name.toLowerCase() === name.toLowerCase());
  const start: PlotStyle = existing ?? { name };
  ctx.echo(styleHeaderMessage(existing, name));

  const color = await override(
    ctx,
    t("layout.prompt.styleColor"),
    start.color,
    (v) => (/^#?[0-9a-f]{6}$/i.test(v) ? (v.startsWith("#") ? v : `#${v}`) : null),
    (v) => v,
  );
  if (!color) return;

  const screening = await override(
    ctx,
    t("layout.prompt.styleScreening"),
    start.screening,
    (v) => (/^\d+(\.\d+)?$/.test(v) && Number(v) >= 0 && Number(v) <= 100 ? Number(v) : null),
    (v) => String(v),
  );
  if (!screening) return;

  const lineweight = await override(
    ctx,
    t("layout.prompt.styleLineweight"),
    start.lineweight,
    (v) => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : null),
    (v) => String(v),
  );
  if (!lineweight) return;

  const linetype = await override(
    ctx,
    t("layout.prompt.styleLinetype", {
      names: STANDARD_LINETYPES.map((l) => l.name).join(", "),
    }),
    start.linetype,
    (v) => STANDARD_LINETYPES.find((l) => l.name.toLowerCase() === v.toLowerCase())?.name ?? null,
    (v) => v,
  );
  if (!linetype) return;

  const plot = await ctx.getValue({
    // ⚠ TWO keys rather than one with an optional tail — rule 3: the space
    // before the parenthesis is punctuation and belongs to the language.
    prompt:
      start.plot === false
        ? t("layout.prompt.stylePlotsNot")
        : t("layout.prompt.stylePlotsYes"),
    keywords: ["Yes", "No"],
    defaultValue: start.plot === false ? 0 : 1,
  });
  if (plot.kind === "cancelled") return;
  const plotted = plot.kind === "keyword" ? plot.keyword === "Yes" : plot.value !== 0;

  const style: PlotStyle = {
    name: existing?.name ?? name,
    ...(color.value !== undefined ? { color: color.value } : {}),
    ...(screening.value !== undefined ? { screening: screening.value } : {}),
    ...(lineweight.value !== undefined ? { lineweight: lineweight.value } : {}),
    ...(linetype.value !== undefined ? { linetype: linetype.value } : {}),
    // Stored only when FALSE, so a style that plots carries no field — the same
    // sparse rule the entity fields follow.
    ...(plotted ? {} : { plot: false }),
  };

  const next: PlotStyleTable = {
    ...table,
    styles: existing
      ? table.styles.map((s) => (s.name === existing.name ? style : s))
      : [...table.styles, style],
  };
  put(ctx, next);
  ctx.echo(
    t("layout.echo.styleSaved", {
      table: table.name,
      name: style.name,
      style: describeStyle(style),
    }),
  );
}
