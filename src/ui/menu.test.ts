import { TOOLBAR_IDS } from "./toolbarIds";
import { describe, expect, it } from "vitest";
import { aliasOf, labelOf, menuBar, missingCommands } from "./menu";
import { registry } from "../commands/registry";
import {
  COMMAND_CATEGORIES,
  categoryOf,
  commandsByCategory,
  uncategorised,
  type CommandCategory,
} from "../commands/categories";
import { COMMAND_GROUPS, groupedIds } from "../commands/groups";
import {
  ACTIVITY_PANELS,
  VISIBLE_PANELS,
  WINDOW_NOT_PANEL,
  panelCommandId,
} from "../commands/panels";
import type { MenuItem } from "./menu";

/** Every leaf item in the bar, however deeply nested. */
function leaves(items: readonly MenuItem[]): MenuItem[] {
  return items.flatMap((i) => (i.children ? leaves(i.children) : i.header ? [] : [i]));
}

/**
 * The menu bar's structure (spec.md §11.5, `plan.md` Phase C.1).
 *
 * These are INVARIANTS rather than examples, and that is the point: a menu is
 * exactly the kind of thing that rots, because a wrong entry looks fine until
 * someone clicks it. Every test here is a statement that must hold for all 119
 * commands, not a check on four of them.
 */
describe("every menu item is a command id (spec.md §11.5)", () => {
  it("resolves every item in every menu", () => {
    // The load-bearing rule of §11.5. `menuBar()` drops unregistered ids, so
    // this can only fail if it stops dropping them — which is what makes the
    // next test the one that actually guards the authored half.
    for (const m of menuBar()) {
      for (const i of leaves(m.items)) {
        // ⚠ fix/112: Window ▸ Toolbars' rows are TOGGLES naming a toolbar, not
        //   commands — `toolbarMenu.test.tsx` holds them to the five toolbars.
        if (i.toolbar) {
          expect((TOOLBAR_IDS as readonly string[]).includes(i.toolbar), `${m.title} → ${i.toolbar}`).toBe(true);
          continue;
        }
        if (i.chromeToggle) {
          expect(i.chromeToggle).toBe("showRibbon");
          continue;
        }
        expect(i.command, `${m.title} has a leaf with no command`).toBeDefined();
        expect(registry.get(i.command!), `${m.title} → ${i.command}`).toBeDefined();
      }
    }
  });

  it("has no AUTHORED id naming a command that does not exist", () => {
    // The authored menus are hand-written ids, which is the one place §11.5's
    // rule can be broken by a typo — and a typo would just make the item vanish
    // silently. Ten of these were wrong on the first pass: guessed names like
    // `file.new`, `style.units` and `draw3d.pane` against real ids
    // `settings.units` and `view.pane3d`. Two of them were not typos at all but
    // genuinely missing commands (PAN and REGEN), which is how they were found.
    expect(missingCommands()).toEqual([]);
  });

  it("shows a label and an alias for every item", () => {
    for (const m of menuBar()) {
      for (const i of leaves(m.items)) {
        expect(labelOf(i).trim().length).toBeGreaterThan(0);
        // ⚠ fix/112: a toolbar's toggle has no alias — `TOOLBAR <name>` is its
        //   typed door, and the row says the toolbar's name.
        if (i.toolbar || i.chromeToggle) continue;
        // The alias is what a drafter types, and §11.5 says an in-window menu is
        // rendered rather than native precisely so it can show it.
        expect(aliasOf(i).trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("prefers a menu's own LABEL to the command's title", () => {
    // The override exists because a menu wants different words from the command
    // palette: `view.pane3d` is titled "3D View" and reads as "3D Pane" in a
    // menu, where "view" already means the camera. Without this, every override
    // could be ignored and every other test here would still pass.
    const view = menuBar().find((m) => m.title === "View")!;
    const pane = leaves(view.items).find((i) => i.command === "view.pane3d")!;
    expect(registry.get("view.pane3d")!.title).toBe("3D View");
    expect(labelOf(pane)).toBe("3D Pane");
    // And an item with no override falls back to the command's own title.
    const file = menuBar().find((m) => m.title === "File")!;
    expect(labelOf(leaves(file.items).find((i) => i.command === "file.save")!)).toBe("Save");
  });

  it("opens no menu onto nothing", () => {
    for (const m of menuBar()) expect(m.items.length).toBeGreaterThan(0);
  });
});

/**
 * ⚠⚠ **Every way of getting a drawing in or out has a door in the File menu.**
 *
 * `NEW` shipped with its own window — template, units, author tag, first
 * version, starting branch — and no File menu entry, so the whole thing was
 * reachable only by typing the word. `SAVETEMPLATE` and `TEMPLATE` the same.
 * Nothing failed: every existing test asked whether the menu's items resolve to
 * commands, and none asked the question the other way round.
 *
 * ⚠ **The absences are LISTED WITH THEIR REASON rather than inferred.** A rule
 * clever enough to work out that `DXFOUT` is covered by Export would also
 * quietly cover the next command that is not. A new `file.*` command fails this
 * test, and the fix is to put it in the menu or to say here why it does not go
 * there — which is the decision being forced, and the point.
 */
describe("the File menu is the door to every file command (spec.md §11.1)", () => {
  /** Reachable through a menu entry that ASKS which format — §13.2's one Import
      and one Export. The commands stay because §11.1 wants the name typable. */
  const VIA_FORMAT_PICKER = ["file.dxfin", "file.dwgin", "file.svgin", "file.stepin", "file.pdfimport"];
  const VIA_FORMAT_WRITER = [
    "file.dxfout",
    "file.stlout",
    "file.objout",
    "file.plyout",
    "file.usdout",
    "file.satout",
    "file.glbout",
    "file.igesout",
    "file.threemfout",
    "file.threedmout",
    "file.dwgout",
    "file.stepout",
  ];
  /** A diagnostic — "what IS this file" — not a way of opening or writing one. */
  const DIAGNOSTIC = ["file.identify"];
  const DELIBERATELY_ABSENT = [...VIA_FORMAT_PICKER, ...VIA_FORMAT_WRITER, ...DIAGNOSTIC];

  const inFileMenu = () => {
    const file = menuBar().find((m) => m.title === "File")!;
    return new Set(leaves(file.items).map((i) => i.command));
  };

  it("⚠ lists every file command, or names it as deliberately absent", () => {
    const listed = inFileMenu();
    const stray = registry
      .all()
      .map((d) => d.id)
      .filter((id) => id.startsWith("file."))
      .filter((id) => !listed.has(id) && !DELIBERATELY_ABSENT.includes(id));
    expect(stray, "reachable only by typing its name").toEqual([]);
  });

  it("⚠ and the exception list cannot rot into naming commands that are gone", () => {
    // An exception for a command that no longer exists is an exception that has
    // stopped being checked — and the next id to fall through it would be a
    // real one.
    for (const id of DELIBERATELY_ABSENT) {
      expect(registry.get(id), `${id} is excused from a menu it could not be in`).toBeDefined();
    }
  });

  it("⚠ NEW is the first entry, because that is where it is looked for", () => {
    const file = menuBar().find((m) => m.title === "File")!;
    expect(leaves(file.items)[0]!.command).toBe("file.new");
  });
});

describe("the category schema both surfaces read (spec.md §11.3, §11.5)", () => {
  it("GENERATES the Window menu from §11.4's inventory, as this channel shows it", () => {
    // It was one hand-written entry naming no panel at all, while `panels.ts`
    // claimed in its own comment that the rail and this menu "read the same
    // array". They did not. A comment saying two surfaces agree is worth
    // nothing beside a menu built from the table.
    // ⚠ VISIBLE_PANELS, not ACTIVITY_PANELS, since 2026-08-18: a `planned` panel
    // is listed in a dev build and hidden in a beta or release one. The rail,
    // this menu and `panelCommands` all read that same filtered list, which is
    // what keeps them agreeing — the property this test was written to defend.
    const win = menuBar().find((m) => m.title === "Window")!;
    const ids = win.items.map((i) => i.command);
    // ⚠⚠ `panelCommandId`, not `panel.${p.id}`. The property is "every visible
    // panel has a DOOR here", and for a floating window that door is its window
    // command — spelling it `panel.` asserted the existence of a command nothing
    // registers, which is how a generated `panel.nodegraph` row came to sit above
    // the real `graph.nodeWindow` one and be checked by this very test.
    for (const p of VISIBLE_PANELS) expect(ids, p.id).toContain(panelCommandId(p.id));
    // In the SAME ORDER as the rail, which is the half §11.4 actually asks for.
    expect(ids.filter((id) => id?.startsWith("panel."))).toEqual(
      VISIBLE_PANELS.filter((p) => !WINDOW_NOT_PANEL.has(p.id)).map((p) => `panel.${p.id}`),
    );
    // ⚠ And a hidden panel leaves NO door: not in the menu, and not registered.
    for (const p of ACTIVITY_PANELS.filter((x) => !VISIBLE_PANELS.includes(x))) {
      expect(ids, `${p.id} is hidden but still on the menu`).not.toContain(panelCommandId(p.id));
    }
  });

  it("puts every drawing command in exactly one menu", () => {
    // ONE schema for the menu and the ribbon is the whole point — two
    // hand-maintained lists is how a command lands in one surface and not the
    // other. `uncategorised` is the audit that makes that checkable.
    expect(uncategorised().map((d) => d.id)).toEqual([]);
  });

  it("never lists a command in two categories", () => {
    const seen = new Map<string, string>();
    for (const [category, list] of commandsByCategory()) {
      for (const d of list) {
        expect(seen.get(d.id), `${d.id} in ${seen.get(d.id)} and ${category}`).toBeUndefined();
        seen.set(d.id, category);
      }
    }
  });

  it("keeps APPLICATION commands out of the generated menus", () => {
    // §11.5's dividing line: File, Edit, View, Tools and Window are about the
    // APPLICATION and have no registry category to come from. Generating them
    // from a namespace would put Save in a menu built from `file.`.
    for (const id of ["file.save", "edit.undo", "view.zoom", "settings.grid"]) {
      const def = registry.get(id);
      expect(def, id).toBeDefined();
      expect(categoryOf(def!), id).toBeNull();
    }
  });

  it("sends solids to Model rather than burying them in Draw", () => {
    // The one grouping decision here rather than a mechanical mapping: twenty-two
    // solid commands at the bottom of Draw would make Draw the menu nobody scans.
    expect(categoryOf(registry.get("draw3d.extrude")!)).toBe("Model");
    expect(categoryOf(registry.get("draw.line")!)).toBe("Draw");
    // And HATCH is drawing content whatever its namespace says.
    expect(categoryOf(registry.get("annotate.hatch")!)).toBe("Draw");
  });

  it("puts the five categories under ONE Commands menu", () => {
    // Changed from five top-level menus, which made a bar of ten titles. A menu
    // bar a drafter has to read twice is one they stop using.
    const titles = menuBar().map((m) => m.title);
    expect(titles).toEqual(["File", "Edit", "Commands", "View", "Tools", "Window", "Help"]);

    const commands = menuBar().find((m) => m.title === "Commands")!;
    expect(commands.items.map((i) => i.label)).toEqual([...COMMAND_CATEGORIES]);
    for (const sub of commands.items) expect(sub.children?.length).toBeGreaterThan(0);
  });

  it("heads every group in every submenu", () => {
    // The headings (or cascading submenus for BIM) are what make a large menu
    // scannable, and they are the whole reason `groups.ts` exists.
    const commands = menuBar().find((m) => m.title === "Commands")!;
    for (const sub of commands.items) {
      const kids = sub.children!;
      if (sub.label === "BIM") {
        for (const g of COMMAND_GROUPS.BIM) {
          expect(kids.some((k) => Array.isArray(k.children) && k.label === g.title)).toBe(true);
        }
        continue;
      }
      expect(kids[0].header, `${sub.label} does not start with a heading`).toBe(true);
      for (const g of COMMAND_GROUPS[sub.label as CommandCategory]) {
        expect(
          kids.some(
            (k) => (k.header || Array.isArray(k.children)) && k.label === g.title,
          ),
        ).toBe(true);
      }
    }
  });

  it("groups EVERY categorised command exactly once", () => {
    // The invariant that keeps `groups.ts` honest. A command added to the
    // registry and forgotten here fails with its own id in the message, rather
    // than landing silently in a trailing "Other" nobody reads.
    const grouped = groupedIds();
    const ungrouped: string[] = [];
    for (const [, list] of commandsByCategory()) {
      for (const d of list) if (!grouped.has(d.id)) ungrouped.push(d.id);
    }
    expect(ungrouped).toEqual([]);

    // And nothing is listed twice, or listed at all without being categorised.
    const seen = new Set<string>();
    const dupes: string[] = [];
    const unknown: string[] = [];
    for (const groups of Object.values(COMMAND_GROUPS)) {
      for (const g of groups) {
        for (const id of g.commands) {
          if (seen.has(id)) dupes.push(id);
          seen.add(id);
          if (!registry.get(id)) unknown.push(id);
        }
      }
    }
    expect(dupes).toEqual([]);
    expect(unknown).toEqual([]);
  });

  it("orders each group as the table declares, not alphabetically", () => {
    // Alphabetical was what these menus had first, and it is bad in a CAD tool:
    // it put "3D Move" at the head of Modify and "Close Source Edit" third in
    // Model, ahead of Box.
    const commands = menuBar().find((m) => m.title === "Commands")!;
    const modify = commands.items.find((i) => i.label === "Modify")!;
    const first = modify.children!.filter((k) => !k.header).slice(0, 3);
    expect(first.map((i) => i.command)).toEqual(["modify.move", "modify.copy", "modify.rotate"]);
  });
});
