import { t, tPlural } from "../../i18n/t";
import type { Drawing } from "../../engine/scene/drawing";
import { isParametricDefinition, type BlockDefinition, type BlockDefinitionId } from "../../engine/scene/block";
import { blocksToMerge, captureEdit, layersToMerge } from "../../engine/scene/blockEdit";
import { definitionDependencies, wouldCycle } from "../../engine/scene/block";
import type { Entity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { BlockEditWriteBackCommand } from "../../engine/commands/blockCommands";
import { paramLabel } from "../../engine/scene/component";
import {
  definitionsLosing,
  instancesLosing,
  parameterChanges,
  reconcilePlacedValues,
  type ParameterChanges,
} from "../../engine/scene/componentRedeclare";
import { rangeText } from "./componentParamCommand";
import { showParam } from "./componentCommands";

/**
 * Which open tabs are block edits, and what each one belongs to — `spec.md` §7.4a.
 *
 * ⚠ **A module registry rather than a field on `Drawing`.** A block edit is a
 * relationship between two documents, not a property of one drawing, and adding
 * a `blockEdit` field to `Drawing` would put it in `serialize`, in every
 * `.amdr` written from that moment, and in the type every engine test
 * constructs. This is reachable from exactly the three places that need it.
 *
 * ⚠ Keyed by the EDIT drawing's id, because that is what the shell has in hand
 * when a tab closes.
 */
export interface BlockEditLink {
  /**
   * The drawing this edit is written BACK to.
   *
   * ⚠⚠ **For a NESTED edit this is the REAL drawing, not the tab it was opened
   * from.** Hosting the inner edit against the outer TAB loses the work, and
   * silently: `blocksToMerge` carries back only definitions the host has never
   * seen, so an edited inner definition — whose id the host already knows — is
   * filtered out when the outer tab closes, *after* the inner tab has already
   * said every reference to it was updated. True of the tab it was said in,
   * false of the drawing.
   *
   * ⚠ The exception is a definition CREATED inside the edit, which the real
   * host has never seen. That one is hosted by the edit tab and merges out with
   * it — see `blockEditHostFor`.
   */
  readonly host: Drawing;
  /**
   * The edit tab's own drawing, so a commit can refresh the other tabs drawing
   * this definition. Redundant with the map key, and kept because the key is a
   * string and the refresh needs the object.
   */
  readonly edit: Drawing;
  /**
   * The document at the top of the chain — the id of the real drawing.
   *
   * ⚠⚠ **A definition's id is its NAME** (`blockCommands.ts` mints `id: name`),
   * so two unrelated drawings both holding a `door` share the id `door`. Every
   * sweep across the registry MUST narrow to one family first, or a commit in
   * one document reaches into another document's edit tab.
   */
  readonly rootId: string;
  readonly blockId: BlockDefinitionId;
  readonly blockName: string;
  /**
   * The definition's entities as this tab LIFTED them — what the drafter
   * started from.
   *
   * ⚠⚠ **Required, because a write-back without it cannot tell the drafter's
   * edit from a stale copy.** Another tab may change this definition's placed
   * components while this one is open (a door's removed parameter drops its
   * value from the door inside this wall), and this tab's copy does not follow.
   * `reconcilePlacedValues` compares against this to know which values the
   * drafter touched here and which the host has the newer word on.
   */
  readonly lifted: readonly Entity[];
}

const links = new Map<string, BlockEditLink>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function subscribeBlockEdits(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function registerBlockEdit(editDrawingId: string, link: BlockEditLink): void {
  links.set(editDrawingId, link);
  notify();
}

export function blockEditFor(editDrawingId: string): BlockEditLink | undefined {
  return links.get(editDrawingId);
}

/**
 * Where a new edit tab must write back to, and which document family it is in.
 *
 * ⚠⚠ **§7.4a's nested case, and it was never refused.** The edit document is
 * seeded with the host's whole block table, so the Blocks panel offers every
 * nested definition from inside an edit — two clicks. Opening one used to host
 * it against the TAB, and `blocksToMerge` then dropped the edit on the outer
 * tab's close because the real host already knew that id.
 *
 * ⚠ Resolved EAGERLY, to the drawing at the top of the chain, so there is no
 * chain to keep consistent afterwards and **neither close order loses it**:
 * inner-first writes straight to the drawing, and outer-first cannot clobber it
 * because `blocksToMerge` filters a definition the host already has.
 *
 * ⚠ A definition CREATED inside the edit is the one case that stays hosted by
 * the tab. The real drawing has never seen it, so it has to merge out with its
 * parent rather than be written into a table with no row for it.
 */
export function blockEditHostFor(
  current: Drawing,
  blockId: BlockDefinitionId,
): { host: Drawing; rootId: string } {
  const parent = links.get(current.id);
  if (!parent) return { host: current, rootId: current.id };
  // ⚠ `parent.host` may ITSELF be an edit tab — the three-level case, where the
  // middle definition was created inside the outer one. The bound is not
  // ceremony: this walks shared mutable state, and an unbounded loop over it
  // hangs the app rather than failing.
  let root = parent.host;
  for (let guard = 0; links.has(root.id) && guard < 64; guard++) {
    root = links.get(root.id)!.host;
  }
  return root.block(blockId)
    ? { host: root, rootId: root.id }
    : { host: current, rootId: root.id };
}

/** Is this definition already open in a tab? */
export function openEditOf(blockId: BlockDefinitionId): string | undefined {
  for (const [drawingId, link] of links) if (link.blockId === blockId) return drawingId;
  return undefined;
}

export function forgetBlockEdit(editDrawingId: string): void {
  links.delete(editDrawingId);
  notify();
}

/** ⚠ TEST ONLY — the registry outlives a document, so cases must not leak into each other. */
export function resetBlockEdits(): void {
  links.clear();
  notify();
}

/**
 * The outcome of a write-back.
 *
 * ⚠⚠ **`ok` is separate from `said` because the CALLER decides whether the tab
 * closes.** A refusal that returned only a sentence would leave the shell unable
 * to tell "saved" from "cannot save", and the tab would close over the drafter's
 * work in the one case they most need it kept.
 */
export interface BlockEditResult {
  readonly ok: boolean;
  readonly said: string;
  /**
   * Further lines to say after `said`, each whole — what a component's
   * re-declared parameters changed (`parameterNotes`). Separate sentences rather
   * than clauses appended to `said`, for the reason `bclose.echo.savedLayers`
   * gives: the joining punctuation belongs to the language.
   */
  readonly notes?: readonly { readonly text: string; readonly kind?: "error" }[];
}

/**
 * Write an edit back to its host definition, and report what happened.
 *
 * ⚠⚠ **The layer merge is a ruling and it happens HERE, before the
 * geometry.** A layer created inside the edit joins the host drawing, because a
 * block genuinely carries layer references and inserting one brings its layers
 * with it — the conventional behaviour. Written first so the geometry never lands
 * referencing a layer the host does not yet have, which would be a frame of
 * default-styled entities on every reference.
 *
 * ⚠ Returns null when there is nothing to write back to — a host whose
 * definition was purged while its tab was open. The caller reports it; losing
 * the edit silently would be the worst outcome available.
 */
export function commitBlockEdit(editDrawingId: string, edit: Drawing): BlockEditResult | null {
  const link = links.get(editDrawingId);
  if (!link) return null;
  const def = link.host.block(link.blockId);
  if (!def) {
    // ⚠ `ok: true` — the tab MAY close. There is nothing to save it to and
    // nothing keeping it open would recover; holding a tab hostage to a
    // definition that no longer exists is a trap with no way out.
    return {
      ok: true,
      said: t("bclose.refuse.gone", { name: link.blockName }),
    };
  }

  const newLayers = layersToMerge(link.host.layers(), edit.layers());

  /**
   * ⚠⚠ Definitions MADE inside the edit come with it. `BLOCK` works in a block
   * edit — it is an ordinary drawing — so a drafter can build a sub-block there.
   * Written back without it, the geometry would reference a definition the host
   * cannot resolve and every insertion of the outer block would draw a hole.
   *
   * ⚠ Before the outer definition, so it can never land referencing one of these
   * a moment before the host has it.
   */
  const newBlocks = blocksToMerge(link.host.blocks(), edit.blocks()).filter(
    (b) => b.id !== link.blockId,
  );

  // ⚠ The edit document's GRAPH goes back too, for a component — see
  // `captureEdit`. It is the half that makes `NODEPROMOTE` reversible.
  /**
   * ⚠⚠ **The MODEL space, not `all()`, and `all()` emptied the definition.**
   * The edit tab is an ordinary document, so it has a sheet tab like any other
   * (`createDrawing` adds "Sheet 1"), and `all()` is whichever space is on
   * screen. Measured: a two-line block, the edit tab's sheet clicked, `BCLOSE` —
   * the definition held NOTHING, at every insertion. The lift writes into the
   * model; that is where the definition is.
   *
   * ⚠ And its placed components' values reconciled with the host's — see
   * `reconcilePlacedValues` for what a second tab used to write back.
   */
  const edited = reconcilePlacedValues(
    [...edit.modelSpace().all()],
    link.lifted,
    def.entities,
    (id) => link.host.block(id),
  );
  const after = captureEdit(def, edited, edit.nodeGraph(), edit.constraints());
  /**
   * ⚠⚠ **`setBlock` REFUSES a cycle, and that is a case a block editor makes
   * easy to reach**: open `doorsymbol`, insert `doorsymbol` into it. §7.4 refuses
   * it in the table rather than guarding during the draw, *"so the drawing never
   * holds one and a save can never write one out"*.
   *
   * Reported and the edit LEFT OPEN. Closing the tab on a refusal would discard
   * the work in the one case where the drafter most needs to see what they did —
   * and the geometry is still in front of them to fix.
   */
  /**
   * ⚠⚠ **Asked BEFORE anything is written, which it was not.** The layers and
   * the sub-blocks used to be merged first and the cycle found afterwards — so
   * a REFUSED close had already changed the host, while telling the drafter
   * *"nothing has been saved yet"*. Pure now, so the refusal costs nothing.
   */
  const lookup = (id: BlockDefinitionId): BlockDefinition | undefined =>
    link.host.block(id) ?? newBlocks.find((b) => b.id === id);
  if (definitionDependencies(after).some((dep) => wouldCycle(after.id, dep, lookup))) {
    return {
      ok: false,
      said: t("bclose.refuse.selfContaining", { name: link.blockName }),
    };
  }

  /**
   * ⚠⚠ **A component's parameters were re-declared by `captureEdit`, and a
   * parameter that is GONE may still have values on placed instances.** Those
   * are dropped (`withoutRemovedOverrides` says why dropping beats keeping them
   * inert) in the SAME step as the redefinition, so one Ctrl+Z restores both —
   * and said below, so nothing leaves a drafter's placed components silently.
   */
  const changes = isParametricDefinition(def) || isParametricDefinition(after) ? parameterChanges(def, after) : null;
  const removed = new Set(changes?.removed.map((p) => p.id) ?? []);
  const refs = removed.size ? instancesLosing(link.host, def.id, removed) : { before: [], after: [] };
  const nested = removed.size
    ? definitionsLosing(link.host, def.id, removed)
    : { before: [], after: [], count: 0 };

  /**
   * ⚠⚠ **ONE undoable step in the HOST's stack.** Writing straight to the
   * drawing meant Ctrl+Z after `BCLOSE` silently took back the drafter's
   * PREVIOUS operation while the redefinition — which reaches every reference —
   * stayed. `historyFor` rather than a passed-in stack: it is derived from the
   * host, so it cannot be the wrong document's by construction.
   */
  historyFor(link.host).execute(
    new BlockEditWriteBackCommand(link.host, { ...def }, after, newLayers, newBlocks, refs, nested),
  );

  /**
   * ⚠⚠ **Re-home any nested edit this tab was hosting.** A definition created
   * inside this edit is hosted by THIS drawing, and it has just merged out to
   * `link.host` a few lines above. A child left pointing here would write into
   * a document that is about to close — the same silent loss this whole
   * resolution exists to remove, reached by closing the tabs in the other
   * order.
   */
  for (const [otherId, other] of links) {
    if (otherId === editDrawingId) continue;
    if (other.host.id !== edit.id) continue;
    if (!link.host.block(other.blockId)) continue;
    links.set(otherId, { ...other, host: link.host });
  }

  /**
   * ⚠ Every OTHER open tab in THIS FAMILY that draws this definition redraws.
   * Its copy was taken when it opened, so without this the outer tab goes on
   * drawing the inner block as it was — the drafter saves a change and watches
   * the thing they changed stay the same.
   *
   * ⚠⚠ **`rootId` is what keeps this inside one document.** A definition's id
   * is its NAME, so an unscoped sweep would push this drawing's `door` into an
   * unrelated drawing's edit tab.
   *
   * ⚠ The return of `setBlock` is deliberately ignored: it refuses a cycle, and
   * a tab that cannot take the new copy keeps the one it has rather than losing
   * the definition. The host refused first if the cycle were real.
   */
  for (const [otherId, other] of links) {
    if (otherId === editDrawingId) continue;
    if (other.rootId !== link.rootId) continue;
    if (!other.edit.block(after.id)) continue;
    other.edit.setBlock({ ...after, entities: after.entities.map((e) => ({ ...e })) });
  }

  // ⚠ Said out loud when it happened, and silent when it did not. §7.4a's rule
  // is that the merge is the behaviour, not that it is hidden — a drafter who
  // gains two layers should be able to connect them to what they just did.
  const name = def.name;
  // ⚠⚠ The layer note was an OPTIONAL appended clause carrying its own
  // `n === 1` plural. Two whole sentences instead: the space joining them and
  // the colon inside are punctuation, and both belong to the language.
  return {
    ok: true,
    said: newLayers.length
      ? tPlural("bclose.echo.savedLayers", newLayers.length, {
          name,
          names: newLayers.map((l) => l.name).join(", "),
        })
      : t("bclose.echo.saved", { name }),
    notes: changes ? parameterNotes(name, changes, refs.after.length + nested.count) : [],
  };
}

/**
 * What a component's re-declaration changed, in the drafter's words.
 *
 * ⚠ A parameter is named the way `INSERT` asks for it (`paramLabel`) — a
 * removed one by the label it HAD, which is the only one the drafter knows.
 *
 * ⚠⚠ **A default outside its range is KEPT, and the range is kept, and this
 * is where that is said.** The graph is what the drafter just edited, so its
 * value is the newest word on the default; the range was set by hand in
 * `COMPPARAM`, and silently widening it — or clamping the number the drafter
 * just typed — would each overrule one of them without asking. Instances that
 * never overrode now draw the out-of-range default until one of the two
 * changes. An instance's OWN value is never moved: that is `COMPPARAM Range`'s
 * rule already, and neither the value nor the range changed here.
 */
function parameterNotes(
  name: string,
  changes: ParameterChanges,
  dropped: number,
): { text: string; kind?: "error" }[] {
  const notes: { text: string; kind?: "error" }[] = [];
  if (changes.added.length) {
    notes.push({
      text: tPlural("bclose.echo.paramsAdded", changes.added.length, {
        name,
        names: changes.added.map(paramLabel).join(", "),
      }),
    });
  }
  if (changes.removed.length) {
    notes.push({
      text: tPlural("bclose.echo.paramsRemoved", changes.removed.length, {
        name,
        names: changes.removed.map(paramLabel).join(", "),
      }),
    });
  }
  if (dropped) {
    notes.push({ text: tPlural("bclose.echo.overridesDropped", dropped, { name }), kind: "error" });
  }
  /**
   * ⚠ A formula that named a removed parameter is GONE, and said so as an
   * error: the parameter it drove is typeable again at its last value, which
   * is a change to how the component behaves that nothing on screen shows.
   */
  if (changes.formulasCleared.length) {
    notes.push({
      text: tPlural("bclose.echo.formulasCleared", changes.formulasCleared.length, {
        name,
        names: changes.formulasCleared.map(paramLabel).join(", "),
      }),
      kind: "error",
    });
  }
  /**
   * ⚠ An AUTHORED list declares nothing by itself, so a node input the
   * drafter just added in the block editor is not a parameter — said here,
   * where they would otherwise go to INSERT and wonder why it is not asked.
   * By KEY: an undeclared input has no name yet, and the key is what
   * `COMPPARAM Add` takes.
   */
  if (changes.undeclared.length) {
    notes.push({
      text: tPlural("bclose.echo.undeclared", changes.undeclared.length, {
        name,
        ids: changes.undeclared.join(", "),
      }),
    });
  }
  if (changes.configurations.length) {
    notes.push({
      text: tPlural("bclose.echo.configurationsLost", changes.configurations.length, {
        names: changes.configurations.join(", "),
      }),
    });
  }
  for (const p of changes.defaultOutsideRange) {
    notes.push({
      text: t("bclose.echo.defaultOutsideRange", {
        label: paramLabel(p),
        value: showParam(p, p.default),
        range: rangeText(p.range, (v) => showParam(p, v)) ?? "",
      }),
      kind: "error",
    });
  }
  return notes;
}
