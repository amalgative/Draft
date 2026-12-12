import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { Command, CommandDelta } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import type { SpaceId } from "../scene/layout";
import type { BlockDefinition, BlockDefinitionId } from "../scene/block";
import type { Layer } from "../scene/layer";
import type { TextStyle } from "../scene/textStyle";
import type { DimStyle } from "../scene/dimStyle";
import { tableRowOf } from "../version/versionLog";

/**
 * Renaming a layer or a style (spec.md §14 gap 12).
 *
 * "The name IS the id for both, so a rename is a MIGRATION across every
 * referencing entity, not a field edit. No behaviour is specified for what
 * happens to references, or for a name collision."
 *
 * Both of those are decided here.
 *
 * **References all migrate.** The alternative — leaving them pointing at a name
 * that no longer exists — would silently move every object on the layer onto
 * whatever the fallback is, which is the single most destructive thing a rename
 * could do. Entities inside BLOCK DEFINITIONS migrate too: they carry a layerId
 * like anything else, and a definition left behind would draw its contents on a
 * layer the drawing no longer has.
 *
 * **A collision is REFUSED**, not merged. Renaming WALLS to DOORS when DOORS
 * exists is either a mistake or a request to merge two layers, and those want
 * different commands — merging is destructive in a way renaming is not, and
 * guessing which was meant would be wrong half the time.
 */

/** What can be renamed. All three keep their name AS their id. */
export type RenameKind = "layer" | "textstyle" | "dimstyle";

/**
 * ⚠⚠ **KEYS, not English nouns, and this table held nouns until 2026-08-31.**
 *
 * `t("rename.refuse.clashWouldMerge", { kind: ... })` substitutes this straight
 * into the sentence, so French read *"Un layer nommé X existe déjà."* — an
 * English word inside a French sentence, and no i18n guard could see it: the
 * literals live in a `.ts` file, and `"dimension style"` is two tokens, so the
 * census does not call it a sentence either.
 *
 * It is the same fault `refuseOnTiltedPlane` had at 19 call sites and for the
 * same reason — **a noun assembled in TypeScript is a noun no language can
 * choose.** The template type means a caller cannot pass an arbitrary string.
 */
const KIND_NAME: Record<RenameKind, `rename.kind.${string}` & StringKey> = {
  layer: "rename.kind.layer",
  textstyle: "rename.kind.textstyle",
  dimstyle: "rename.kind.dimstyle",
};

/** The existing names of that kind, for collision checks and prompts. */
export function namesOf(drawing: Drawing, kind: RenameKind): string[] {
  if (kind === "layer") return drawing.layers().map((l) => l.name);
  if (kind === "textstyle") return drawing.textStyles().map((s) => s.name);
  return drawing.dimStyles().map((s) => s.name);
}

/**
 * The name that cannot be renamed, and why.
 *
 * All three kinds have one, and for the same KIND of reason rather than the same
 * reason: `0` is the layer block geometry inherits from (§7.4), and `Standard`
 * is what every entity falls back to when its own style has gone. Renaming
 * either would make a name that the format's meaning depends on into a label
 * somebody chose.
 */
export const RESERVED: Record<RenameKind, string> = {
  layer: "0",
  textstyle: "Standard",
  dimstyle: "Standard",
};

/** Why a rename cannot happen, or null. */
export function renameRefusal(
  drawing: Drawing,
  kind: RenameKind,
  from: string,
  to: string,
): string | null {
  const name = to.trim();
  /**
   * ⚠⚠ **This returned the raw English literal until 2026-09-05, and a French
   * drafter saw it.** Driven in `fr-FR`: renaming a layer or a style to a blank
   * name answered *"A name cannot be empty."* while `blockRenameRefusal` twelve
   * lines below answered *"Un nom ne peut pas être vide."* The key existed in
   * both languages the whole time.
   *
   * ⚠ `validateInventory.test.ts` asserts TOTALITY — no file holds an unkeyed
   * validate message — and passed over this, because it reads inside `validate:`
   * callbacks and this literal lives one hop away in the helper the callback
   * merely CALLS. A detector cannot see its own call form. The guard follows one
   * hop now.
   */
  if (!name) return t("rename.refuse.empty");
  if (name === from) return null;
  /**
   * ⚠⚠ **A NAME COULD NOT HAVE ITS CASE CHANGED — it collided with ITSELF.**
   * `Walls` → `WALLS` is not the same string as `from`, so the early return
   * above misses it, and the case-insensitive scan below then finds `Walls` in
   * the table and refuses. **The message named a layer that does not exist**:
   * "A layer called WALLS already exists."
   *
   * The scan is right and had one case too many in it. Every other lookup in the
   * app is case-insensitive (§2.1's LAYER finds `walls` when the layer is
   * `Walls`), so two names differing only in case would be one name to every
   * consumer and two to the table — that is what the check is FOR. The thing it
   * must not catch is the name being renamed, which is not a second name.
   *
   * ⚠ Compared against `from` case-insensitively rather than skipping the entity
   * by identity, because `from` is the id and the id IS the name for all three
   * kinds — matching on it is matching the row, and there is nothing else here
   * to match on.
   */
  const clash = namesOf(drawing, kind).find(
    (n) => n.toLowerCase() === name.toLowerCase() && n.toLowerCase() !== from.toLowerCase(),
  );
  if (clash) {
    // The clash as it is SPELLED, not as it was typed: "a layer called walls
    // already exists" sends a drafter looking for a row that reads `Walls`.
    return t("rename.refuse.clashWouldMerge", { kind: t(KIND_NAME[kind]), name: clash });
  }
  return null;
}

/** The entities one space holds that a rename changes, as they were and as they become. */
interface SpaceMigration {
  readonly space: SpaceId;
  readonly before: Entity[];
  readonly after: Entity[];
}

/**
 * Every entity a rename changes, in EVERY space, grouped by the space holding it.
 *
 * ⚠⚠ **Both renames used to walk `all()`, which is the ACTIVE space.** Measured:
 * a layer `WALLS` with a line in the model and one on a sheet, renamed `MURS`
 * from the model — the sheet's line stayed on `WALLS`, a layer that no longer
 * existed; and a text style renamed with a sheet open left the model's text on
 * a style that no longer existed, silently drawing as `Standard`. §14 gap 12's
 * rule is that a rename is a migration across EVERY referencing entity, and the
 * tab on screen is not every one.
 *
 * ⚠ Grouped by space so both directions write each entity back THERE:
 * `addMany` writes to whatever is on screen, and a sheet's title block would
 * land in the model.
 */
function migrateEverySpace(drawing: Drawing, change: (e: Entity) => Entity): SpaceMigration[] {
  return drawing
    .entitiesBySpace()
    .map(({ space, entities }) => {
      const before = entities.filter((e) => change(e) !== e);
      return { space, before: before.map((e) => ({ ...e })), after: before.map(change) };
    })
    .filter((m) => m.before.length);
}

function writeMigration(drawing: Drawing, migrated: readonly SpaceMigration[], side: "before" | "after"): void {
  for (const m of migrated) drawing.addManyTo(m.space, m[side]);
}

/**
 * Rename a layer, migrating every reference to it.
 *
 * One command, so the whole migration is one undoable step: a rename that could
 * be half-undone would leave entities pointing at a layer that is gone.
 */
export class RenameLayerCommand implements Command {
  readonly label = "Rename layer";
  readonly detail: string;

  private before: {
    layers: Layer[];
    /** The entities this rename moved, in every space — see `migrateEverySpace`. */
    migrated: SpaceMigration[];
    blocks: BlockDefinition[];
    active: string;
  } | null = null;

  constructor(
    private readonly drawing: Drawing,
    private readonly from: string,
    private readonly to: string,
  ) {
    this.detail = `${from} → ${to}`;
  }

  do(): void {
    const layers = this.drawing.layers();
    // Captured whole rather than as a diff. A layer table is a handful of small
    // objects, and reconstructing one from a delta is how an undo comes back
    // subtly wrong — see the same choice in DeleteEntitiesCommand.
    // ⚠ The ENTITIES are not captured whole any more: the whole of every space
    // is the drawing, and undo needs only the ones the rename moved, each put
    // back in the space it came from.
    const migrated = migrateEverySpace(this.drawing, (e) =>
      e.layerId === this.from ? { ...e, layerId: this.to } : e,
    );
    this.before = {
      layers: layers.map((l) => ({ ...l })),
      migrated,
      blocks: this.drawing.blocks().map((b) => ({ ...b, entities: b.entities.map((e) => ({ ...e })) })),
      active: this.drawing.activeLayer,
    };

    // ⚠ **The rename migrates CHILDREN too** (§7.1's nested layers). The name IS
    // the id here, so renaming a parent changes what its children point at — and
    // a child left pointing at a name that no longer exists silently becomes a
    // TOP-LEVEL layer, which is the most destructive thing a rename could do to a
    // hierarchy and is invisible until someone freezes the parent and nothing
    // hides. Exactly the reasoning §14 gap 12 already gives for entity references.
    const renamed = layers.map((l) => {
      const next = l.id === this.from ? { ...l, id: this.to, name: this.to } : { ...l };
      if (next.parent === this.from) next.parent = this.to;
      return next;
    });
    this.drawing.setLayers(renamed);

    writeMigration(this.drawing, migrated, "after");
    // ⚠ Captured for §18's log: ONLY the entities whose layer actually changed.
    // `this.before` above holds the whole layer and block tables because undo
    // needs them; the version log must not, or one rename writes the entire
    // drawing into history.
    this.logged = {
      entitiesBefore: migrated.flatMap((m) => m.before.map((e) => ({ ...e }))),
      entitiesAfter: migrated.flatMap((m) => m.after),
      tablesBefore: layers.filter((l) => l.id === this.from || l.parent === this.from).map(cloneLayer),
      tablesAfter: renamed.filter((l) => l.id === this.to || l.parent === this.to).map(cloneLayer),
    };

    // Block definitions are not in the entity table and are missed by the walk
    // above — a definition whose contents stayed on the old name would draw on a
    // layer that no longer exists the moment it is inserted.
    const blocksBefore = this.drawing
      .blocks()
      .filter((b) => b.entities.some((e) => e.layerId === this.from))
      .map((b) => ({ ...b, entities: b.entities.map((e) => ({ ...e })) }));
    const blocks = this.drawing
      .blocks()
      .filter((b) => b.entities.some((e) => e.layerId === this.from))
      .map((b) => ({
        ...b,
        entities: b.entities.map((e) => (e.layerId === this.from ? { ...e, layerId: this.to } : e)),
      }));
    for (const b of blocks) this.drawing.setBlock(b);
    this.migratedBlocks = { before: blocksBefore, after: blocks };

    if (this.before.active === this.from) this.drawing.setActiveLayer(this.to);
  }

  undo(): void {
    const b = this.before;
    if (!b) return;
    this.drawing.setLayers(b.layers);
    writeMigration(this.drawing, b.migrated, "before");
    for (const def of b.blocks) this.drawing.setBlock(def);
    this.drawing.setActiveLayer(b.active);
  }

  private logged: {
    entitiesBefore: Entity[];
    entitiesAfter: Entity[];
    tablesBefore: Layer[];
    tablesAfter: Layer[];
  } | null = null;
  /**
   * The BLOCK definitions this rename migrated (§18.3 names blocks a name table).
   *
   * ⚠ Recorded as WHOLE definitions, which is what `TableKind`'s `block` means: a
   * definition contains entities, so merging into one would put geometry behind a
   * name key. Coarse and honest.
   */
  private migratedBlocks: { before: BlockDefinition[]; after: BlockDefinition[] } = {
    before: [],
    after: [],
  };

  /**
   * What the rename contributed to §18's log — **only what changed**.
   *
   * ⚠⚠ **Deliberately NOT `this.before`, which holds the whole drawing.** Undo needs
   * a total capture and says why; the version log must not have one, because a
   * rename in a fifty-thousand-entity drawing would then be a single step larger
   * than the entire rest of the history — in a log whose one unsolved problem is
   * already SIZE (`plan.md` 7.1).
   *
   * ⚠ **The CHILD layers are in the table half too.** A rename migrates children's
   * `parent`, and this command's own comment calls a child left pointing at a name
   * that no longer exists "the most destructive thing a rename could do to a
   * hierarchy". A log that recorded only the renamed row would restore exactly that.
   *
   * ⚠ **BLOCK definitions ARE recorded now**, as whole values (§18.3 names blocks a
   * name table). Only the definitions this rename actually migrated — the ones
   * holding geometry on the old layer — for the same only-what-changed reason as
   * the entities.
   *
   * ⚠⚠ **That does not make blocks versioned in general.** `drawing.setBlock` is
   * called DIRECTLY by `BLOCK`, xref attach, `FLATSHOT` and merge-import, none of
   * which goes through `history.execute` — so a definition created or edited by any
   * of them reaches neither the undo stack nor the log. This command is simply the
   * one versioned path that happens to touch them.
   */
  versionDelta(): CommandDelta | null {
    const l = this.logged;
    if (!l) return null;
    return {
      before: l.entitiesBefore,
      after: l.entitiesAfter,
      tables: {
        before: [
          ...l.tablesBefore.map((x) => tableRowOf("layer", { ...x })),
          ...this.migratedBlocks.before.map((b) => tableRowOf("block", { ...b })),
        ],
        after: [
          ...l.tablesAfter.map((x) => tableRowOf("layer", { ...x })),
          ...this.migratedBlocks.after.map((b) => tableRowOf("block", { ...b })),
        ],
      },
    };
  }
}

/** A layer copy, so the log holds a value the drawing cannot mutate underneath it. */
const cloneLayer = (l: Layer): Layer => ({ ...l });


/**
 * Rename a TEXT or DIMENSION style, migrating every reference.
 *
 * The same shape as a layer rename and for the same reason — a style's name is
 * its id — but a narrower migration: only the entities that carry a `styleId` of
 * that kind, plus the same entities inside block definitions.
 *
 * **The style TABLE and the entities move together.** A drawing where the table
 * has been renamed and the entities have not is one where every one of them
 * silently falls back to Standard, which looks like a formatting change nobody
 * made.
 */
export class RenameStyleCommand implements Command {
  readonly label: string;
  readonly detail: string;

  private before: {
    text: TextStyle[];
    dim: DimStyle[];
    /** The entities this rename moved, in every space — see `migrateEverySpace`. */
    migrated: SpaceMigration[];
    blocks: BlockDefinition[];
  } | null = null;

  constructor(
    private readonly drawing: Drawing,
    private readonly kind: "textstyle" | "dimstyle",
    private readonly from: string,
    private readonly to: string,
  ) {
    this.label = kind === "textstyle" ? "Rename text style" : "Rename dimension style";
    this.detail = `${from} → ${to}`;
  }

  /** Does this entity read the kind of style being renamed? */
  private reads(e: Entity): boolean {
    return this.kind === "textstyle" ? e.type === "text" : e.type === "dimension";
  }

  private moved(e: Entity): Entity {
    return this.reads(e) && (e as { styleId?: string }).styleId === this.from
      ? ({ ...e, styleId: this.to } as Entity)
      : e;
  }

  do(): void {
    this.before = {
      text: this.drawing.textStyles().map((s) => ({ ...s })),
      dim: this.drawing.dimStyles().map((s) => ({ ...s })),
      migrated: migrateEverySpace(this.drawing, (e) => this.moved(e)),
      blocks: this.drawing.blocks().map((b) => ({ ...b, entities: b.entities.map((e) => ({ ...e })) })),
    };

    if (this.kind === "textstyle") {
      this.drawing.setTextStyles(
        this.before.text.map((s) => (s.id === this.from ? { ...s, id: this.to, name: this.to } : s)),
      );
    } else {
      this.drawing.setDimStyles(
        this.before.dim.map((s) => (s.id === this.from ? { ...s, id: this.to, name: this.to } : s)),
      );
    }

    writeMigration(this.drawing, this.before.migrated, "after");

    for (const b of this.drawing.blocks()) {
      if (!b.entities.some((e) => this.moved(e) !== e)) continue;
      this.drawing.setBlock({ ...b, entities: b.entities.map((e) => this.moved(e)) });
    }
  }

  undo(): void {
    const b = this.before;
    if (!b) return;
    this.drawing.setTextStyles(b.text);
    this.drawing.setDimStyles(b.dim);
    writeMigration(this.drawing, b.migrated, "before");
    for (const def of b.blocks) this.drawing.setBlock(def);
  }

  /**
   * ⚠⚠ **A STYLE RENAME WAS INVISIBLE TO §18 TOO, and it is reachable from the
   * command line today** — `RENAME` offers Textstyle and Dimstyle. Measured:
   * zero deltas for both kinds, against one for `RenameLayerCommand` through the
   * identical door. **§18.3 names text styles and dimension styles as name
   * tables that merge BY NAME**, so against a branch that kept the old name the
   * rename did not happen, and every entity this command migrated points at a
   * style row that branch has never heard of.
   *
   * ⚠ **Only what actually MOVED**, on `RenameLayerCommand`'s argument: the
   * entities and blocks this rename touched, not every one in the drawing. A
   * delta carrying the whole drawing would be correct and useless.
   */
  versionDelta(): CommandDelta | null {
    const b = this.before;
    if (!b) return null;
    const wasNamed = (rows: { id: string; name: string }[], name: string) =>
      rows.filter((r) => r.id === name).map((r) => ({ ...r }));
    const kind = this.kind === "textstyle" ? ("textStyle" as const) : ("dimStyle" as const);
    const beforeRows = this.kind === "textstyle" ? wasNamed(b.text, this.from) : wasNamed(b.dim, this.from);
    const afterRows =
      this.kind === "textstyle"
        ? wasNamed(this.drawing.textStyles() as never, this.to)
        : wasNamed(this.drawing.dimStyles() as never, this.to);

    // The entities whose styleId this rename actually moved, and their new form.
    const movedBefore = b.migrated.flatMap((m) => m.before);
    const movedAfter = movedBefore
      .map((e) => this.drawing.get(e.id))
      .filter((e): e is Entity => e !== undefined)
      .map((e) => ({ ...e }));

    const blocksBefore = b.blocks.filter((def) => def.entities.some((e) => this.reads(e) && (e as { styleId?: string }).styleId === this.from));
    const blocksAfter = blocksBefore
      .map((def) => this.drawing.block(def.id))
      .filter((def): def is BlockDefinition => def !== undefined)
      .map((def) => ({ ...def, entities: def.entities.map((e) => ({ ...e })) }));

    if (!beforeRows.length && !afterRows.length) return null;
    return {
      before: movedBefore.map((e) => ({ ...e })),
      after: movedAfter,
      tables: {
        before: [
          ...beforeRows.map((r) => tableRowOf(kind, { ...r })),
          ...blocksBefore.map((def) => tableRowOf("block", { ...def })),
        ],
        after: [
          ...afterRows.map((r) => tableRowOf(kind, { ...r })),
          ...blocksAfter.map((def) => tableRowOf("block", { ...def })),
        ],
      },
    };
  }
}

/**
 * Why a BLOCK cannot be renamed to this, or null (spec.md §7.4).
 *
 * ⚠⚠ **Blocks are NOT a `RenameKind`, and the reason is structural rather than
 * an oversight.** That union's contract is written above it — *"All three keep
 * their name AS their id"* — which is what lets `renameRefusal` match a row by
 * comparing against `from`, and what makes renaming one a migration of every
 * reference to it. A `BlockDefinition` carries `id` and `name` SEPARATELY, and a
 * reference points at `definitionId`. So a block rename touches exactly one
 * field and can leave nothing dangling; folding it into that union would mean
 * bending an invariant three kinds depend on, to share about four lines.
 */
export function blockRenameRefusal(
  drawing: Drawing,
  id: BlockDefinitionId,
  to: string,
): string | null {
  const name = to.trim();
  if (!name) return t("rename.refuse.empty");
  const def = drawing.block(id);
  // Nothing to rename is not a refusal to report — the row has gone.
  if (!def) return null;
  /**
   * ⚠ An XREF's name is not the drafter's to choose (§7.5). It comes from the
   * file, it is the prefix its layers arrive under, and the next RELOAD would
   * put it back — so a rename here would look like it worked until then.
   */
  if (def.source) return t("blocks.refuse.renameXref", { name: def.name });
  /**
   * ⚠⚠ **THERE IS NO "renaming to its own name" EARLY RETURN, and its absence is
   * the point.** `renameRefusal` needs one because it matches rows by NAME, so
   * `Walls` → `WALLS` finds itself in the table and refuses — the defect its own
   * comment records. This matches by **id**, so the row being renamed is
   * excluded structurally and cannot collide with itself at any spelling.
   *
   * ⚠ A guard was written here anyway and then removed: a mutant that broke it
   * killed NOTHING, because the scan below already returned the same answer. A
   * line that cannot change an outcome is not a safety net — it is a claim that
   * there is a hazard here, and there is not.
   */
  const clash = drawing
    .blocks()
    .find((b) => b.id !== id && b.name.toLowerCase() === name.toLowerCase());
  if (clash) {
    return t("rename.refuse.clashWouldMerge", { kind: t("rename.kind.block"), name: clash.name });
  }
  return null;
}

/**
 * Rename a block definition (spec.md §7.4).
 *
 * ⚠ One field, and no reference migration — see `blockRenameRefusal` for why
 * that is a property of the type rather than a shortcut taken here.
 */
export class RenameBlockCommand implements Command {
  readonly label = "Rename block";
  readonly detail: string;

  private before: BlockDefinition | null = null;

  constructor(
    private readonly drawing: Drawing,
    private readonly id: BlockDefinitionId,
    private readonly to: string,
  ) {
    this.detail = `${drawing.block(id)?.name ?? id} \u2192 ${to}`;
  }

  do(): void {
    const def = this.drawing.block(this.id);
    if (!def) return;
    this.before = { ...def, entities: def.entities.map((e) => ({ ...e })) };
    this.drawing.setBlock({ ...def, name: this.to.trim() });
  }

  undo(): void {
    if (this.before) this.drawing.setBlock(this.before);
  }

  /**
   * ⚠⚠ **WITHOUT THIS, A BLOCK RENAME WAS INVISIBLE TO §18 AND SILENTLY LOST ON
   * MERGE.** Measured through the same door as `RenameLayoutCommand`: that one
   * produced one delta and this produced ZERO, so `VERSIONS`, `VDIFF` and
   * `VMERGE` could not see the rename at all. **§18.3 merges NAME TABLES BY
   * NAME**, so against a branch that kept the old name the rename simply did not
   * happen — a data-loss shape rather than a tidiness one.
   *
   * ⚠ **A rename is a change of KEY, so it reads as a removal plus an
   * addition** — the shape `RenameLayoutCommand` already uses, and honest for
   * the same reason: the row is not edited, it moves.
   *
   * ⚠ This does NOT make blocks versioned in general — see the note at
   * `RenameLayerCommand.versionDelta`. What it closes is the case §18.3 names.
   */
  versionDelta(): CommandDelta | null {
    const now = this.drawing.block(this.id);
    if (!now || !this.before) return null;
    return {
      before: [],
      after: [],
      tables: {
        before: [tableRowOf("block", { ...this.before })],
        after: [tableRowOf("block", { ...now })],
      },
    };
  }
}
