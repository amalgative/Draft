import { t } from "../i18n/t";
import { failureText } from "../failureText";
import { deserialize } from "./amdr";
import { isExternalXrefPath } from "../commands/file/openFormats";
import { resolveRelativeInBrowserDir } from "../ipc/browserDirs";
import type { Drawing } from "../engine/scene/drawing";
import type { BlockDefinition } from "../engine/scene/block";
import type { Entity } from "../engine/scene/entity";
import type { Layer } from "../engine/scene/layer";
import type { DimStyle } from "../engine/scene/dimStyle";
import type { TextStyle } from "../engine/scene/textStyle";
import {
  belongsTo,
  cycleAt,
  describeCycle,
  mangle,
  mangleEntity,
  mangleLayer,
  mangleStyle,
  xrefPrefix,
  type XrefMode,
  type XrefSource,
} from "../engine/scene/xref";

/**
 * Reading an external reference off disk (spec.md §7.5).
 *
 * **Separate from `xref.ts` because this half touches the filesystem**, and the
 * engine may not (plan.md §3.2). The read itself is INJECTED rather than
 * imported, so the whole recursion — nesting, overlays, broken cycles, missing
 * files — is exercisable from a test with no Tauri, no disk and no app.
 *
 * **It reuses `deserialize` rather than parsing anything itself**, which is
 * worth saying because the alternative is tempting and wrong: a second, looser
 * reader for "just the geometry" would be a second answer to §13.1's
 * forward-compatibility rules, and the first entity type it did not know about
 * would be dropped differently from how the same file drops it when OPENED.
 */

/** How a file is read. `null` means it is not there — not an error. */
export type ReadDrawing = (path: string) => Promise<string | null>;

/** Loader for non-`.amdr` drawing/model formats (DWG, DXF, 3DM, AI, SVG, IFC, STEP, STL, OBJ). */
export type LoadExternalDrawing = (
  path: string,
) => Promise<{ drawing: Drawing; notes?: string[] } | { failed: string }>;

/** A file's contents, in ITS OWN namespace, with its own references resolved. */
interface XrefContent {
  entities: Entity[];
  blocks: BlockDefinition[];
  layers: Layer[];
  dimStyles: DimStyle[];
  textStyles: TextStyle[];
  notes: string[];
}

/** Everything one reference brings, already mangled into the host's namespace. */
export interface XrefLoad {
  /** The definition the host holds for this reference. */
  definition: BlockDefinition;
  /** Nested definitions it brings — §7.4 blocks and §7.5 attachments alike. */
  blocks: BlockDefinition[];
  layers: Layer[];
  dimStyles: DimStyle[];
  textStyles: TextStyle[];
  /**
   * What the load had to say: an overlay that did not travel, a cycle that was
   * broken, a nested file that could not be read.
   *
   * Collected rather than logged, because §11.5's rule for a refusal applies to
   * a report as well — one place composes the sentence and every surface that
   * loads a reference says the same thing.
   */
  notes: string[];
}

/**
 * Bring `path` in as a reference of the drawing saved at `hostPath`.
 *
 * `hostPath` is nullable because a drawing that has never been saved has no path
 * to compare against — and the honest consequence, recorded here rather than
 * hidden, is that the A→A case cannot be detected for an unsaved host. It is
 * also the one case that cannot arise: a file that has never been written cannot
 * be the file a drafter picks.
 */
/** Resolve a relative XREF target against a `fsadir:` host path when in a browser folder. */
function resolveXrefTargetPath(targetPath: string, hostPath: string | null): string {
  if (!hostPath) return targetPath;
  return resolveRelativeInBrowserDir(hostPath, targetPath) ?? targetPath;
}

export async function loadXref(opts: {
  path: string;
  mode: XrefMode;
  hostPath: string | null;
  read: ReadDrawing;
  loadExternal?: LoadExternalDrawing;
}): Promise<XrefLoad> {
  const { path: rawPath, mode, hostPath, read, loadExternal } = opts;
  const path = resolveXrefTargetPath(rawPath, hostPath);
  const prefix = xrefPrefix(path);
  const chain = hostPath ? [hostPath] : [];
  const source: XrefSource = { path: rawPath, mode, status: "loaded", via: [] };

  const content = await resolveFile(path, chain, read, loadExternal);
  if ("failed" in content) {
    // An UNRESOLVED reference still gets a definition and therefore still gets a
    // row in the panel and a name in the list. A reference that vanished from
    // every surface the moment its file moved would leave a drafter with nothing
    // to point Reload at — which is exactly when they need it.
    return {
      definition: {
        id: prefix,
        name: prefix,
        basePoint: { x: 0, y: 0 },
        entities: [],
        source: { ...source, status: "unresolved", problem: content.failed },
      },
      blocks: [],
      layers: [],
      dimStyles: [],
      textStyles: [],
      notes: [],
    };
  }

  const m = mangleContent(content, prefix, path);
  return {
    definition: {
      id: prefix,
      name: prefix,
      // The WORLD ORIGIN, so a reference attached at 0,0 puts the referenced
      // drawing exactly where it was drawn. A §7.4 block stores a base point the
      // drafter picked; nobody picks one for an xref, and taking the source
      // drawing's extents corner instead would make the same two files line up
      // differently depending on what happened to be drawn near the edge.
      basePoint: { x: 0, y: 0 },
      entities: m.entities,
      source,
    },
    blocks: m.blocks,
    layers: m.layers,
    dimStyles: m.dimStyles,
    textStyles: m.textStyles,
    notes: m.notes,
  };
}

/** Everything in `c`, seen through `prefix` — §7.5's namespace mangling. */
function mangleContent(c: XrefContent, prefix: string, parentPath: string): XrefContent {
  return {
    entities: c.entities.map((e) => mangleEntity(e, prefix)),
    blocks: c.blocks.map((b) => ({
      id: mangle(prefix, b.id),
      name: mangle(prefix, b.name),
      basePoint: { ...b.basePoint },
      entities: b.entities.map((e) => mangleEntity(e, prefix)),
      // A reference carried up a level gains the file that carried it. That is
      // what `via` is for, and what makes Reload and Detach refuse it here.
      ...(b.source ? { source: { ...b.source, via: [parentPath, ...b.source.via] } } : {}),
    })),
    layers: c.layers.map((l) => mangleLayer(l, prefix)),
    dimStyles: c.dimStyles.map((s) => mangleStyle(s, prefix)),
    textStyles: c.textStyles.map((s) => mangleStyle(s, prefix)),
    notes: c.notes,
  };
}

/**
 * One file, with its own direct references resolved into it.
 *
 * Recursive, and the recursion is where §7.5's three rules actually live: an
 * OVERLAY is dropped because it "is visible only in its direct host", an ATTACH
 * is followed, and a path already on the branch is a CYCLE and stops.
 */
async function resolveFile(
  path: string,
  chain: readonly string[],
  read: ReadDrawing,
  loadExternal?: LoadExternalDrawing,
): Promise<XrefContent | { failed: string }> {
  const cycle = cycleAt(chain, path);
  if (cycle !== null) return { failed: describeCycle(chain, path) };

  if (loadExternal && isExternalXrefPath(path)) {
    const extRes = await loadExternal(path);
    if ("failed" in extRes) return { failed: extRes.failed };
    const extDrawing = extRes.drawing;
    return {
      entities: [...extDrawing.modelSpace().ordered()],
      blocks: [...extDrawing.blocks()],
      layers: [...extDrawing.layers()],
      dimStyles: [...extDrawing.dimStyles()],
      textStyles: [...extDrawing.textStyles()],
      notes: extRes.notes ?? [],
    };
  }

  let json: string | null;
  try {
    json = await read(path);
  } catch (err) {
    return { failed: failureText(err) };
  }
  if (json === null) return { failed: t("xrefLoad.problem.noFile", { path }) };

  let drawing;
  try {
    drawing = deserialize(JSON.parse(json), `xref:${path}`).drawing;
  } catch (err) {
    return { failed: failureText(err) };
  }
  /**
   * ⛔⛔ **A SYSTEM DEFINITION is never referenced** — *System Definition Spec*
   * §10: *"Place a `.amsys` into an `.amdr` with a live link"* is prohibited,
   * *"Live placement is Build's"*. An xref IS a live link: it is re-read on every
   * open and every RELOAD.
   *
   * ⚠⚠ **Asked of the CONTENT, here, rather than of the name at XREF's prompt.**
   * The chooser no longer offers `.amsys` (`referenceDrawingRequest`), but a
   * typed path, a renamed file, a reference nested inside another drawing and a
   * RELOAD of one attached before this existed all arrive HERE and nowhere
   * else — *the instance you fixed is not the family*, so the family is caught
   * at the one seam every member passes.
   */
  if (drawing.system) return { failed: t("xrefLoad.problem.systemDefinition", { path }) };

  const notes: string[] = [];
  // A MAP so a freshly resolved nested definition overwrites the copy this file
  // was saved with, by id. Both have to be present at some point: the cached one
  // is what a failed re-read falls back to, and dropping it up front would turn
  // a missing grandchild into missing geometry rather than stale geometry.
  const blocks = new Map<string, BlockDefinition>();
  for (const def of drawing.blocks()) blocks.set(def.id, def);

  const layers = [...drawing.layers()];
  const dimStyles = [...drawing.dimStyles()];
  const textStyles = [...drawing.textStyles()];
  /** Definitions this file must not pass on — its overlays, and what they brought. */
  const dropped = new Set<string>();

  for (const def of drawing.blocks()) {
    const src = def.source;
    // Only this file's OWN references are followed. One with a `via` is a copy
    // of somebody else's, cached here by a save, and re-resolving it from this
    // level would give it the wrong prefix and the wrong parent.
    if (!src || src.via.length) continue;

    if (src.mode === "overlay") {
      // §7.5: "an overlay is visible only in its direct host". This file is not
      // the direct host — it is being read as somebody's reference — so the
      // overlay stops here, and so does everything it named.
      dropped.add(def.id);
      for (const id of blocks.keys()) if (belongsTo(id, def.id)) dropped.add(id);
      notes.push(
        t("xrefLoad.note.overlayNotTravelled", {
          child: xrefPrefix(src.path),
          parent: xrefPrefix(path),
        }),
      );
      continue;
    }

    const child = await resolveFile(resolveXrefTargetPath(src.path, path), [...chain, path], read, loadExternal);
    if ("failed" in child) {
      // The copy saved inside the parent is what stays. It may be stale, and a
      // note says so — an empty hole where a building was would be worse, and it
      // would be indistinguishable from a building that had been demolished.
      notes.push(
        t("xrefLoad.note.usingSavedCopy", {
          child: xrefPrefix(src.path),
          problem: child.failed,
          parent: xrefPrefix(path),
        }),
      );
      blocks.set(def.id, { ...def, source: { ...src, problem: child.failed } });
      continue;
    }

    const m = mangleContent(child, xrefPrefix(src.path), path);
    blocks.set(def.id, {
      ...def,
      entities: m.entities,
      source: { ...src, status: "loaded", problem: undefined },
    });
    for (const b of m.blocks) blocks.set(b.id, b);
    layers.push(...m.layers);
    dimStyles.push(...m.dimStyles);
    textStyles.push(...m.textStyles);
    notes.push(...m.notes);
  }

  for (const id of dropped) blocks.delete(id);

  return {
    // A reference to something that did not travel is removed rather than left
    // dangling. It would draw nothing either way — `blockRefBounds` returns null
    // for an unknown definition — but a selectable object with no geometry is
    // the kind of thing a drafter finds by accidentally moving it.
    entities: withoutDropped([...drawing.modelSpace().all()], dropped),
    blocks: [...blocks.values()].map((b) => ({
      ...b,
      entities: withoutDropped(b.entities, dropped),
    })),
    layers,
    dimStyles,
    textStyles,
    notes,
  };
}

const withoutDropped = (es: readonly Entity[], dropped: ReadonlySet<string>): Entity[] =>
  dropped.size === 0
    ? [...es]
    : es.filter((e) => !(e.type === "blockref" && dropped.has(e.definitionId)));
