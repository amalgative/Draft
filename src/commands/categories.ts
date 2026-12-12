import { registry } from "./registry";
import type { CommandDef } from "./types";
import { COMMAND_GROUPS } from "./groups";

/**
 * How commands are grouped for the menu bar (§11.5) and the ribbon (§11.3).
 *
 * **ONE schema for both surfaces**, which is the whole point. §11.3 requires the
 * ribbon to be "data-driven: the layout comes from a schema reading the command
 * registry, not from hardcoded markup", and §11.5 requires the menu bar's command
 * menus to be GENERATED from that same schema. Two hand-maintained lists is how
 * a command ends up in one surface and not the other — and Phase C's audit found
 * exactly that failure mode three times over in things that had no id at all.
 *
 * **The category comes from the command's own ID PREFIX**, not from a per-command
 * table. `draw.line` is a Draw command because it says so in its id, and a table
 * mapping 117 ids to categories would be 117 more things to keep in step. What
 * this file owns is only the mapping from NAMESPACE to menu.
 *
 * ⚠ **`groups.ts` comes FIRST** (review Q15, decided 2026-10-03): it already lists
 * every menu and ribbon command by id, for the ORDER, so a command it lists is in
 * the category it is listed under — including the ones whose namespace is not
 * where a drafter would look. The namespace answers only for what it does not
 * list; see `groupsCategory` below.
 */

/** The menus generated from the registry, in the order they appear. */
export const COMMAND_CATEGORIES = ["Draw", "Modify", "Annotate", "Structure", "Model"] as const;

export type CommandCategory = (typeof COMMAND_CATEGORIES)[number];

/**
 * Namespace → menu.
 *
 * `draw3d` is **Model** rather than Draw, and that is the one grouping decision
 * here rather than a mechanical mapping: a drafter reaching for EXTRUDE is doing
 * something different from one reaching for LINE, and burying twenty-two solid
 * commands at the bottom of Draw would make Draw the menu nobody can scan.
 */
const NAMESPACE_CATEGORY: Record<string, CommandCategory> = {
  draw: "Draw",
  draw3d: "Model",
  /**
   * §17's node graph is **Model**, beside `draw3d`, and for that entry's own
   * reason rather than by mechanical mapping: a drafter reaching for NODE is
   * doing something different from one reaching for LINE. It is not Draw because
   * NODE authors nothing itself — it edits the thing that authors — and it is not
   * Structure because a graph is not named in the drawing the way a block or a
   * layer is.
   */
  graph: "Model",
  /**
   * `docs/internal/MATERIALS_SCOPE.md` §9's MATERIALASSIGN is **Model**: a material says what
   * a SURFACE is made of, and the objects that can take one are solids,
   * surfaces and regions — the things the Model menu makes. The material TABLE
   * is edited in its panel, which is an application namespace like every panel.
   */
  material: "Model",
  /**
   * *System Definition Spec* §3.3/§6's FLEX, NAMEDCONFIG and FLEXTEST are
   * **Model**, beside `graph`, for that entry's reason: they turn the values
   * a system's geometry is made from, and draw nothing themselves. ⚠ NEWSYSTEM
   * and SYSPROPS stay `file.*` — they make and describe a DOCUMENT, which is
   * File's; these work inside one.
   */
  system: "Model",
  modify: "Modify",
  annotate: "Annotate",
  layer: "Structure",
  block: "Structure",
  // §7.5 is a section of §7 "Drawing structure", and an xref is a block
  // reference whose definition lives elsewhere — so it belongs beside BLOCK,
  // where a drafter looking for "bring another drawing in" would look.
  xref: "Structure",
  // §7.5b's UNDERLAY, beside `xref` for the reason §7.5b gives — "it is the same
  // relationship to an external file, and a drafter who has learned one should
  // not have to learn the other."
  //
  // ⚠ **A namespace of its own rather than an `xref.` id**, deliberately. Filing
  // it under `xref` would have taken this entry for free, and it would have been
  // a claim: `UnderlaySource` is explicitly NOT `XrefSource` — an underlay
  // cannot nest, has no attach/overlay distinction, and carries a page number
  // that no reference does. An id is a stable public name that aliases, macros
  // and the command register all quote, so it should not assert a kinship the
  // types refuse.
  underlay: "Structure",
  // §7.7 is a section of §7 "Drawing structure" for the same reason §7.5 is: a
  // group is named in the drawing and saved in it. PICKSTYLE rides along rather
  // than being filed with the drafting aids — it is a mode of the DRAWING, and
  // a drafter looking for it will look where GROUP is.
  group: "Structure",
  style: "Structure",
  layout: "Structure",
  /**
   * CAM (`docs/internal/CAM_SCOPE.md`) is **Modify**, beside §6.12's inquiries, and in a
   * NAMESPACE of its own rather than as `inquiry.` ids. PROFILECHECK is an
   * inquiry today, but the commands that follow it — profile export, kerf — are
   * not, and the owner is weighing work modes ("profiles") with CAM the likely
   * first. One namespace and one ribbon group means that mode can lift every CAM
   * command out together instead of hunting for them across three menus.
   */
  cam: "Modify",
};

/**
 * ⛔ **`groups.ts` RULES — the ruling on review Q15, 2026-10-03.**
 *
 * A command `COMMAND_GROUPS` lists is in the category it is listed under, and
 * that is the end of the question. Until then this file kept a second answer —
 * an OVERRIDES table for the ids whose namespace is not where a drafter would
 * look — beside the menu and ribbon's per-id table, and the two disagreed on
 * five ids (`edit.cutclip`, `edit.pasteblock`, `annotate.mask`,
 * `modify.tableedit`, `modify.tablecell`) with nothing comparing them. HELP and
 * the bridge's discovery said one thing and the surfaces showed another.
 *
 * Every override the table held is in `groups.ts` under the same category
 * (hatching under Draw, §6.12's inquiries and §6.15's clipboard under Modify),
 * so it was deleted rather than kept in step: a second table that agrees today
 * is the one that will not tomorrow. Their reasons now sit beside their entries
 * in `groups.ts`.
 *
 * ⚠ Built on first use, not at module load, because `groups.ts` is a plain
 * table and nothing here should depend on import order.
 * `groupsAgree.test.ts` holds every surface to this, with no exceptions list.
 */
let listedCategory: Map<string, CommandCategory> | null = null;
function groupsCategory(id: string): CommandCategory | undefined {
  if (!listedCategory) {
    listedCategory = new Map();
    for (const category of COMMAND_CATEGORIES) {
      for (const g of COMMAND_GROUPS[category]) for (const c of g.commands) listedCategory.set(c, category);
    }
  }
  return listedCategory.get(id);
}

/**
 * Namespaces that never appear in a generated menu.
 *
 * Not "commands we are hiding": each of these belongs in an AUTHORED menu
 * instead, because it is about the APPLICATION rather than about the drawing.
 * §11.5 draws that line and it is the reason the two halves of the menu bar are
 * built differently — File, Edit, View, Tools and Window have no registry
 * category to come from, and inventing one for them would put "Save" in a menu
 * generated from a namespace.
 */
// `panel` is here rather than in a category because §11.4's panels belong to the
// APPLICATION, not to the drawing: opening Layers draws nothing, and a Window
// menu generated from the inventory is where they already live.
// ⚠ `version` is an APP namespace, not a drafting one (`spec.md` §18). A version
// is about the DOCUMENT — when it was, who made it, coming back to it — and a
// drafter looking for it goes to File, beside Save, rather than to a menu of
// things that draw. The four are authored into the File menu below.
// ⚠ `help` is an APP namespace for the same reason as the rest: the agreement,
// the acknowledgements and the build identity are about the APPLICATION and draw
// nothing. They are authored into the Help menu, added 2026-08-18 with the
// licence gate — Draft had no Help menu before it.
const APP_NAMESPACES = new Set(["file", "edit", "view", "settings", "probe", "panel", "version", "help"]);

/** The menu a command belongs in, or null when it belongs in an authored one. */
export function categoryOf(def: CommandDef): CommandCategory | null {
  const listed = groupsCategory(def.id);
  if (listed) return listed;
  // ⚠ The NAMESPACE answers only for a command `groups.ts` does not list — a
  // new one, or a §12 plugin's. That is what makes `menu.test.ts`'s "groups
  // EVERY categorised command exactly once" fail naming a forgotten id, rather
  // than the id landing in no menu with nothing said.
  // No explicit APP_NAMESPACES check here, and a mutation pass is why: none of
  // those namespaces appears in `NAMESPACE_CATEGORY`, so the `?? null` below
  // already returns null for every one of them and the guard could take either
  // answer with nothing noticing. APP_NAMESPACES stays as the documented list
  // because `uncategorised` genuinely needs it — there it is the difference
  // between "no menu wants this" and "this belongs in an authored one", which
  // is not a distinction the fallback can make.
  return NAMESPACE_CATEGORY[def.id.split(".")[0]] ?? null;
}

/**
 * Every registered command, grouped, sorted by title.
 *
 * Read at RENDER time rather than built once, because §12's plugins register
 * commands during activation — a menu built at module load would miss every one
 * of them, which is the same staleness this file exists to prevent.
 */
export function commandsByCategory(): Map<CommandCategory, CommandDef[]> {
  const out = new Map<CommandCategory, CommandDef[]>();
  for (const c of COMMAND_CATEGORIES) out.set(c, []);
  for (const def of registry.all()) {
    const c = categoryOf(def);
    if (c) out.get(c)!.push(def);
  }
  for (const list of out.values()) list.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

/**
 * Commands in no menu at all — the audit this file makes possible.
 *
 * A command reachable only by typing is not a bug: `probe.*` is for tests and
 * §11.1 never required every command to be on a menu. What WOULD be a bug is not
 * knowing which ones, so this is reported rather than hidden, and a test asserts
 * the list contains nothing it should not.
 */
export function uncategorised(): CommandDef[] {
  return registry.all().filter((d) => {
    const namespace = d.id.split(".")[0];
    return categoryOf(d) === null && !APP_NAMESPACES.has(namespace);
  });
}
