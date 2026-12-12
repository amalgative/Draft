import { t, tPlural } from "../../i18n/t";
import type { Entity } from "../../engine/scene/entity";
import {
  generatedGroupName,
  groupKey,
  isGrouped,
  ungrouped,
} from "../../engine/scene/group";
import { flipPrompt } from "../format";
import type { CommandContext, CommandDef } from "../types";

/**
 * GROUP, UNGROUP, GROUPEDIT and PICKSTYLE (spec.md §7.7) — one of §15's twelve
 * refusals, specified before being built.
 *
 * **Membership is a field on the object**, so every one of these is an ordinary
 * `ctx.modify` and the history needs no case for groups at all: undo after GROUP
 * ungroups, undo after UNGROUP regroups. §7.4's block table is the contrast —
 * undoing a BLOCK restores the geometry and leaves the definition behind.
 *
 * **The selection prompts expand to whole groups already** (§7.7), which is what
 * makes "select the group to dissolve" a plain selection step rather than a
 * special kind of pick: a drafter clicks any member and has the group.
 */

/** The entities behind a set of ids, in the order the ids came. */
const entitiesOf = (ctx: CommandContext, ids: readonly string[]): Entity[] =>
  ids.map((id) => ctx.drawing.get(id)).filter((e): e is Entity => e !== undefined);

/** "3 objects" / "1 object" — the singular is the reading a drafter gets most. */
// ⚠⚠ A COUNT PHRASE, not a sentence — it is spliced into the middle of six
// messages, two of which carry TWO counts. `tPlural` keys on one count, so the
// phrase is its own pair and the sentences take it pre-rendered. Same shape as
// `xref.describe.loaded`.
const objects = (n: number): string => tPlural("grouping.count.objects", n);

/**
 * What a set of objects is currently in, as `key → spelling`.
 *
 * The SPELLING is carried because §7.7 compares names case-insensitively: a
 * message about the group an object is leaving must call it what the drawing
 * calls it, not what the drafter typed a moment ago.
 */
function currentGroups(entities: readonly Entity[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of entities) if (isGrouped(e)) out.set(groupKey(e.group), e.group.trim());
  return out;
}

/**
 * Where the drafter says WHICH group by pointing at something in it.
 *
 * Returns the drawing's spelling of the name, or null when nothing usable was
 * picked — having already said why, since every reason is one a drafter can act
 * on.
 */
async function pickGroup(ctx: CommandContext, prompt: string): Promise<string | null> {
  const sel = await ctx.getSelection({ prompt, useExisting: true });
  if (sel.kind === "cancelled" || !sel.ids.length) return null;

  const groups = currentGroups(entitiesOf(ctx, sel.ids));
  if (!groups.size) {
    ctx.echo(t("grouping.refuse.noneInGroup"), "error");
    return null;
  }
  if (groups.size > 1) {
    // Reachable only with group selection OFF — with it on, a selection is
    // whole groups. Refusing beats picking one of them, because nothing on
    // screen would say which.
    ctx.echo(
      t("grouping.refuse.severalGroups", {
        count: groups.size,
        names: [...groups.values()].join(", "),
      }),
      "error",
    );
    return null;
  }
  return [...groups.values()][0];
}

/** Put `name` on every entity, reporting the groups they are leaving (§7.7). */
function assign(ctx: CommandContext, entities: readonly Entity[], name: string): number {
  const key = groupKey(name);
  const moving = entities.filter((e) => !isGrouped(e) || groupKey(e.group) !== key);
  if (!moving.length) return 0;

  // Counted per group, because "2 objects left" is the number a drafter checks
  // against the group they still believe in.
  const left = new Map<string, number>();
  for (const e of moving) {
    if (!isGrouped(e) || groupKey(e.group) === key) continue;
    left.set(e.group.trim(), (left.get(e.group.trim()) ?? 0) + 1);
  }
  ctx.modify(moving, moving.map((e) => ({ ...e, group: name })), "Group");
  if (left.size) {
    // §7.7: an object is in at most ONE group, so this MOVED things. Saying so
    // with both names is the rule — at-most-one is not visible on screen, and a
    // silent move takes objects out of a group the drafter still believes in.
    ctx.echo(
      t("grouping.echo.leftFor", {
        clauses: [...left]
          .map(([from, n]) => t("grouping.echo.leftClause", { objects: objects(n), from }))
          .join(", "),
        name,
      }),
    );
  }
  return moving.length;
}

/**
 * Run one selection step with group selection OFF (spec.md §7.7).
 *
 * ⚠ GROUPEDIT's Add and Remove are the two prompts that must not expand.
 * Everything else about a group is "select any member and mean all of them"; but
 * clicking an object to ADD to a group would drag its CURRENT group in with it,
 * so adding one object would swallow another group whole — and clicking one to
 * REMOVE would empty the group it was picked from.
 */
async function withoutGroupSelection<T>(
  ctx: CommandContext,
  run: () => Promise<T>,
): Promise<T> {
  const restore = ctx.drawing.groupSelection;
  ctx.drawing.setGroupSelection(false);
  try {
    return await run();
  } finally {
    ctx.drawing.setGroupSelection(restore);
  }
}

export const groupCommand: CommandDef = {
  id: "group.create",
  title: "Group",
  aliases: ["group", "g"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("grouping.prompt.select"),
      useExisting: true,
    });
    if (sel.kind === "cancelled" || !sel.ids.length) return;
    const entities = entitiesOf(ctx, sel.ids);
    if (!entities.length) return;

    // §7.7: Enter alone accepts a generated name, so grouping a selection costs
    // two keystrokes — and the group still HAS a name, which is what keeps it
    // reachable by §3.4's `Group` option rather than by pointing only.
    const suggested = generatedGroupName(ctx.drawing.all());
    const res = await ctx.getString({
      prompt: t("grouping.prompt.name", { default: suggested }),
      defaultValue: suggested,
      validate: (v) => {
        const name = v.trim();
        if (!name) return t("grouping.validate.needsName");
        if (ctx.drawing.groupMembers(name).length) {
          return t("grouping.validate.existsAdd", { name });
        }
        return null;
      },
    });
    if (res.kind !== "string") return;
    const name = res.value.trim();

    const n = assign(ctx, entities, name);
    ctx.echo(t("grouping.echo.created", { name, objects: objects(n) }));
  },
};

export const ungroupCommand: CommandDef = {
  id: "group.ungroup",
  title: "Ungroup",
  aliases: ["ungroup"],

  async run(ctx) {
    const name = await pickGroup(ctx, t("groups.prompt.dissolve"));
    if (!name) return;

    const members = ctx.drawing.groupMembers(name);
    ctx.modify(members, members.map(ungrouped), "Ungroup");
    // NOTHING is erased and nothing moves (§7.7) — said out loud, because
    // "dissolve" is a word that can be read either way and the objects are still
    // highlighted while it is read.
    ctx.echo(t("grouping.echo.dissolved", { name, objects: objects(members.length) }));
  },
};

export const groupEditCommand: CommandDef = {
  id: "group.edit",
  title: "Group Edit",
  aliases: ["groupedit"],

  async run(ctx) {
    const name = await pickGroup(ctx, t("groups.prompt.edit"));
    if (!name) return;

    const what = await ctx.getValue({
      prompt: t("grouping.prompt.edit", { name, objects: objects(ctx.drawing.groupMembers(name).length) }),
      keywords: ["Add", "Remove", "REName"],
    });
    if (what.kind !== "keyword") return;

    if (what.keyword === "REName") {
      const res = await ctx.getString({
        prompt: t("grouping.prompt.rename", { name }),
        validate: (v) => {
          const next = v.trim();
          if (!next) return t("grouping.validate.needsName");
          if (groupKey(next) === groupKey(name)) return null;
          if (ctx.drawing.groupMembers(next).length) {
            return t("grouping.validate.exists", { name: next });
          }
          return null;
        },
      });
      if (res.kind !== "string") return;
      const next = res.value.trim();
      const members = ctx.drawing.groupMembers(name);
      ctx.modify(members, members.map((e) => ({ ...e, group: next })), "Rename group");
      ctx.echo(t("grouping.echo.renamed", { name, next }));
      return;
    }

    if (what.keyword === "Add") {
      const sel = await withoutGroupSelection(ctx, () =>
        // ⚠ `useExisting: false`. A selection is ALREADY live here — the group
        // itself, picked a prompt ago — and `getSelection` resolves from one
        // without asking. Add would then "add" the group to itself and Remove
        // would empty it, both without a prompt appearing.
        ctx.getSelection({ prompt: t("grouping.prompt.addTo", { name }), useExisting: false }),
      );
      if (sel.kind === "cancelled" || !sel.ids.length) return;
      const n = assign(ctx, entitiesOf(ctx, sel.ids), name);
      // ⚠⚠ Branch on the KEY, not on the call — and the first version of this
      // did the opposite, three lines under a comment saying so. `ctx.echo(cond
      // ? t(a) : t(b))` reads as an unkeyed echo to anything inspecting the
      // call, and the echo inventory is one such thing: it kept this file
      // listed while every string in it was already keyed.
      ctx.echo(
        t(n ? "grouping.echo.added" : "grouping.echo.nothingToAdd", {
          added: objects(n),
          name,
          total: objects(ctx.drawing.groupMembers(name).length),
        }),
      );
      return;
    }

    const sel = await withoutGroupSelection(ctx, () =>
      ctx.getSelection({
        prompt: t("grouping.prompt.removeFrom", { name }),
        useExisting: false,
      }),
    );
    if (sel.kind === "cancelled" || !sel.ids.length) return;
    const leaving = entitiesOf(ctx, sel.ids).filter(
      (e) => isGrouped(e) && groupKey(e.group) === groupKey(name),
    );
    if (!leaving.length) {
      ctx.echo(t("grouping.refuse.noneInNamed", { name }), "error");
      return;
    }
    ctx.modify(leaving, leaving.map(ungrouped), "Remove from group");
    const left = ctx.drawing.groupMembers(name).length;
    // §7.7: a group whose last member goes ceases to exist. There is nothing
    // left to say the name of, so the message has to.
    ctx.echo(
      t(left ? "grouping.echo.removed" : "grouping.echo.removedLast", {
        removed: objects(leaving.length),
        name,
        total: objects(left),
      }),
    );
  },
};

export const pickStyleCommand: CommandDef = {
  id: "group.pickstyle",
  title: "Group Selection",
  aliases: ["pickstyle", "groupselection"],
  // Transparent (§4.3) for the same reason the drafting toggles are: the moment
  // a drafter wants one member of a group is usually halfway through the command
  // that wants it.
  transparent: true,

  async run(ctx) {
    const current = ctx.drawing.groupSelection;
    const res = await ctx.getValue({
      prompt: flipPrompt(t("flip.subject.groupSelection"), current),
      keywords: ["ON", "OFf"],
      defaultValue: 0,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : !current;
    ctx.drawing.setGroupSelection(next);
    ctx.echo(t(next ? "grouping.echo.selectionOn" : "grouping.echo.selectionOff"));
  },
};

export const groupCommands: CommandDef[] = [
  groupCommand,
  ungroupCommand,
  groupEditCommand,
  pickStyleCommand,
];
