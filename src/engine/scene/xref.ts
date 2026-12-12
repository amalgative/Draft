import { t } from "../../i18n/t";
import type { Entity } from "./entity";
import type { BlockDefinition } from "./block";
import type { Layer } from "./layer";

/**
 * External references (spec.md §7.5).
 *
 * **An xref is a BLOCK DEFINITION whose geometry came from another file**, which
 * is not a convenience — it is §7.5's own first sentence ("an XREF behaves as a
 * block reference whose definition lives in another file") taken literally. The
 * whole reference side of the feature already existed because of that: a
 * `blockref` bounds, hit-tests, snaps, moves, rotates, scales, plots, exports to
 * DXF and round-trips through `.amdr` today, and none of it needed to learn what
 * an xref is. What was missing is entirely on the DEFINITION side — where the
 * geometry came from, and the rules for bringing it in.
 *
 * This module is the pure half: naming, the merge rules, and the recursion
 * guard. Reading files is `io/xrefLoad.ts`, because nothing in the engine may
 * reach the filesystem (plan.md §3.2).
 */

/**
 * §7.5's two kinds.
 *
 * An ATTACHED xref travels with the host when the host is itself referenced; an
 * OVERLAY is visible only in its direct host. §7.5 gives the reason in the same
 * breath — the overlay "is how recursive loading is avoided in practice" — and
 * that is worth restating, because it makes overlay the right default for two
 * offices exchanging plans that each reference the other's.
 */
export type XrefMode = "attach" | "overlay";

/**
 * Where a reference stands.
 *
 * TWO states, and a reader used to other CAD programs will notice a third missing: there
 * is no "unloaded". That is the same decision the commands record — §7.5 specifies
 * Attach, Overlay and Reload and nothing else, and unloading is ERASE on the
 * reference. A status nothing could ever set would be a value the panel had to
 * render and no drafter could ever see.
 */
export type XrefStatus = "loaded" | "unresolved";

export interface XrefSource {
  /** The path as given, and what RELOAD re-reads. */
  path: string;
  mode: XrefMode;
  status: XrefStatus;
  /**
   * ⚠⚠ **`mode` was DEFAULTED rather than read**, and the drawing says so for as
   * long as it exists.
   *
   * ## ⛔⛔ NO IMPORTER SETS THIS ANY MORE — 2026-09-19
   *
   * It existed for one reason: §7f recorded that a DWG's `BLOCK_HEADER` carries
   * an `Xref pname` that reads character for character against an independent
   * file **beside a `Blkisxref` flag reading false**, so the path was
   * trustworthy and the mode was not, and `dwgImport` wrote `overlay` for every
   * reference. **That flag was fine; `readDwgBlockHeader` was consuming two bits
   * the record does not carry.** With them gone, `xrefOverlaid` agrees with
   * the reference application's own DXF export on which of the corpus's six references
   * are overlays, BY NAME, so `dwgImport` reads the mode and writes nothing here.
   * `dxfImport` never set it. `xrefModeAssumed` is therefore 0 on both doors.
   *
   * ⚠⚠ **KEPT, AND NOT DEAD.** A drawing SAVED before that day carries it —
   * `amdr.ts` persists it and `XrefsPanel` still renders *Overlay (assumed)* —
   * so this is now a fact about a drawing's HISTORY rather than about an
   * importer. ⚠ Six observations from one office is what retired the guess;
   * a DWG from another application disagreeing would be news, and this field is
   * how a guess would be labelled again if one ever had to be made.
   *
   * ## ⚠ WHY THE OLD DEFAULT WAS `overlay` — DIRECTION, NOT ODDS
   *
   * ```
   * attach   an overlay PROPAGATES to whoever references this drawing —
   *          invisible to the drafter, visible only downstream
   * overlay  an attachment does NOT propagate — nested references are HIDDEN,
   *          the drawing looks simpler than it is, and the recipient sees a
   *          MISSING reference and asks about it
   * ```
   *
   * **The second fails where a human notices.** ⚠⚠ A frequency argument was
   * available — four of five references in one drawing are overlays — **and it
   * was discarded on purpose: that is a fact about one drawing, not about DWG
   * files, and it would flip the moment somebody opened a different one.**
   * Direction holds at any ratio. ▶ It was also the wrong answer twice in that
   * corpus: two LOADED references really were attaches.
   *
   * ⚠ Sparse, absent-means-read. **A guess that stays labelled is a different
   * thing from a guess that is announced once and thereafter indistinguishable**
   * — the import echo is read by whoever is at the screen, and this is read by
   * whoever inherits the file.
   */
  modeDefaulted?: boolean;
  /** Why it is unresolved — the read error, verbatim, for the panel to show. */
  problem?: string;
  /**
   * The chain of host paths that brought this reference in, outermost first.
   *
   * EMPTY for one a drafter attached here. A non-empty chain means it arrived
   * because something else was attached, and that is what makes Reload and
   * Detach refuse it: reloading a nested reference on its own would put geometry
   * in the host that its own parent does not know about, and the next reload of
   * the parent would silently undo it.
   */
  via: string[];
}

/** Is this definition an external reference rather than a §7.4 block? */
export const isXref = (d: BlockDefinition): boolean => d.source !== undefined;

/** Did this reference arrive through another one (§7.5's attach nesting)? */
export const isNested = (s: XrefSource): boolean => s.via.length > 0;

/**
 * The namespace prefix a file contributes — §7.5's `BUILDING_A|A-WALL`.
 *
 * The file's STEM, taken verbatim: no case folding, because a layer table that
 * silently upper-cased half its names would be a worse surprise than a prefix
 * that does not match a drafter's habit, and no sanitising, because the one
 * character that would break the scheme is the separator itself and that is
 * handled below.
 */
export function xrefPrefix(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  // A stem containing the separator would make an unmangled name unrecoverable
  // and, worse, would let two different files produce the same prefix.
  return stem.replace(/\|/g, "_") || "xref";
}

/** The separator §7.5 names. */
export const XREF_SEPARATOR = "|";

/** `A-WALL` seen through `BUILDING_A` is `BUILDING_A|A-WALL`. */
export const mangle = (prefix: string, name: string): string =>
  `${prefix}${XREF_SEPARATOR}${name}`;

/**
 * The prefix a mangled name carries, or null.
 *
 * The FIRST separator, not the last: nesting prefixes left to right, so
 * `SITE|BUILDING_A|A-WALL` belongs to SITE and everything after is what SITE's
 * own reference called it. Reading from the right would attribute a nested
 * layer to the file that is two levels down and cannot be detached.
 */
export function mangledUnder(name: string): string | null {
  const i = name.indexOf(XREF_SEPARATOR);
  return i > 0 ? name.slice(0, i) : null;
}

/** Does this name belong to `prefix`, directly or through something it brought? */
export const belongsTo = (name: string, prefix: string): boolean =>
  name.startsWith(prefix + XREF_SEPARATOR);

/**
 * Are two paths the same file, as far as the recursion guard is concerned?
 *
 * Compared as WRITTEN, with separators normalised and case ignored. This is
 * deliberately a weaker test than "the same inode": Draft never resolves a path
 * itself — the shell hands one back from a picker or the drafter types one — so
 * a stricter comparison would be a claim the app cannot back up. The failure
 * mode of being too weak is refusing a legal attach that spelled its way there
 * twice; the failure mode of being too strong is a cycle that loads until the
 * stack gives out, and only one of those is recoverable.
 */
export const samePath = (a: string, b: string): boolean =>
  a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

/**
 * §7.5's "circular dependencies (A→B→C→A) must be detected on load and broken".
 *
 * `chain` is every file already open on this branch of the load, HOST FIRST.
 * Returns the point at which `path` re-enters it, or null.
 */
export function cycleAt(chain: readonly string[], path: string): number | null {
  const i = chain.findIndex((p) => samePath(p, path));
  return i === -1 ? null : i;
}

/** The sentence a broken cycle is reported with — one place, so it reads alike. */
export const describeCycle = (chain: readonly string[], path: string): string =>
  t("xref.refuse.circular", { chain: [...chain, path].map((p) => xrefPrefix(p)).join(" → ") });

/**
 * Rewrite every NAME an entity resolves through, so nothing from the reference
 * can merge with a host identifier of the same name (§7.5's namespace mangling).
 *
 * Three fields and no more, which is worth stating because the list looks short:
 * a layer, a text or dimension STYLE, and — for a nested block — the definition
 * it points at. Everything else an entity carries is either geometry or a
 * literal, and a literal cannot collide.
 *
 * **Entity IDS are deliberately untouched.** Definition geometry does not live
 * in the drawing's entity table (see `BlockDefinition.entities`), so two files'
 * ids can never meet; renaming them would break the one place they are used —
 * a hatch inside the reference naming its own boundaries.
 */
export function mangleEntity(e: Entity, prefix: string): Entity {
  const out: Entity = { ...e, layerId: mangle(prefix, e.layerId) };
  if (out.type === "text" || out.type === "dimension") {
    return { ...out, styleId: mangle(prefix, out.styleId) };
  }
  if (out.type === "blockref") {
    return { ...out, definitionId: mangle(prefix, out.definitionId) };
  }
  return out;
}

/** A layer as the host sees it: its id AND its name prefixed. */
export const mangleLayer = (l: Layer, prefix: string): Layer => ({
  ...l,
  id: mangle(prefix, l.id),
  name: mangle(prefix, l.name),
});

/** A style row — dimension or text — as the host sees it. */
export const mangleStyle = <T extends { id: string; name: string }>(
  s: T,
  prefix: string,
): T => ({ ...s, id: mangle(prefix, s.id), name: mangle(prefix, s.name) });

/**
 * §7.5's VISRETAIN, which is the whole reason a reload is not just a re-read.
 *
 * "The host may override the appearance of referenced layers (colour, linetype,
 * freeze) WITHOUT modifying the source file. On reload, new geometry is merged
 * in but the host's overrides survive." So a layer the host already has KEEPS
 * its own row while a layer it has never seen arrives from the reference. The
 * incoming row is not consulted at all in that case — not merged field by field
 * — because "which fields did the drafter deliberately change" is not a question
 * a layer row can answer, and a per-field merge would quietly restore whatever
 * they had not touched.
 *
 * With VISRETAIN off the incoming row wins, which is the conventional `VISRETAIN 0` and
 * is what a drafter wants when the source drawing is the authority on how its
 * own layers look.
 *
 * Layers the reference has DROPPED are left alone rather than removed. They are
 * empty by then and PURGE-shaped work; deleting a row a drafter may have
 * deliberately frozen, because a file they do not control changed, is a bigger
 * surprise than a stale row in the table.
 */
export function mergeXrefLayers(
  host: readonly Layer[],
  incoming: readonly Layer[],
  visretain: boolean,
): Layer[] {
  const byId = new Map(host.map((l) => [l.id, l]));
  for (const l of incoming) {
    const existing = byId.get(l.id);
    if (existing && visretain) continue;
    byId.set(l.id, { ...l });
  }
  return [...byId.values()];
}

/**
 * The same rule for anything else keyed by id — dimension and text styles.
 *
 * Separate from the layers above only because §7.5 says "without modifying the
 * source file" about layer APPEARANCE specifically, and the argument transfers
 * exactly: a host that has restyled a referenced dimension style has done so on
 * purpose, and a reload must not undo it.
 */
export function mergeXrefStyles<T extends { id: string }>(
  host: readonly T[],
  incoming: readonly T[],
  visretain: boolean,
): T[] {
  const byId = new Map(host.map((s) => [s.id, s]));
  for (const s of incoming) {
    if (byId.has(s.id) && visretain) continue;
    byId.set(s.id, { ...s });
  }
  return [...byId.values()];
}
