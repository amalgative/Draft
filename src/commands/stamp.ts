import type { Drawing } from "../engine/scene/drawing";
import { BY_LAYER, type Entity, type Inherited, type SolidEntity } from "../engine/scene/entity";
import type { Point3 } from "../engine/geometry/plane";
import { constructionElevation, isTiltedUcs, type Ucs } from "../engine/scene/ucs";
import { solidOnPlane } from "../engine/scene/solidOnPlane";

/**
 * What a commit is handing over, and so how much of the current state it takes
 * (`CommandContext.commit`'s third argument).
 *
 * - **`"new"`** (the default) — geometry the command built from points picked
 *   on the CONSTRUCTION PLANE. It is stamped with the current elevation,
 *   thickness, plane and appearance, which is what puts it on that plane.
 * - **`"placed"`** — NEW objects that already stand where they belong in the
 *   WORLD: bodies derived from existing ones (a region boolean's result, a face
 *   extruded off a solid), and objects built at world positions (a section cut
 *   at a stated level, an interference body where two solids overlap). They are
 *   NOT given the current elevation, thickness or plane, which would MOVE them
 *   off where they were put — but they are new, so a ByLayer one takes the
 *   current appearance as anything drawn does.
 * - **`"copy"`** — a DUPLICATE of an existing object: COPY, PASTE, OFFSET, and
 *   MIRROR / ROTATE / SCALE keeping the source. Nothing is stamped at all: a
 *   copy keeps every property its source had — position, plane, layer, colour,
 *   linetype, lineweight, transparency — ByLayer included. FILLET's arc and
 *   CHAMFER's line in No trim mode come through here too: each is built from
 *   the first object picked and takes ALL of its properties from it, as
 *   they do in other CAD programs (fix/066-small-five).
 *
 * ⚠ An EDIT of an existing object is none of these: it is `ctx.modify`, which
 * records the object as it was so Undo can put it back. TABLEDIT and TABLECELL
 * committed their edited table as NEW geometry until fix/066-small-five — it
 * rose to ELEV and took the current colour, and Undo REMOVED the table.
 *
 * ⚠⚠ **A copy of a ByLayer object used to take the current colour** (CECOLOR),
 * and `currentStyle.test.ts` pinned it as a decision left open. It was ruled
 * (2026-10-06) that a copy keeps ByLayer, as the conventional COPY does; new objects
 * still take the current properties (fix/066-ucs-commands). OFFSET was stamped
 * as NEW geometry outright, so an offset of a line at Z 0 under ELEV 10 rose to
 * Z 10 and, on a tilted UCS, an offset of a plan line took the tilted plane's
 * normal — the defect COPY had until fix/066-tilted-ucs-solids, in the one copy
 * that branch did not list.
 *
 * ⚠⚠ **Before this existed every commit was `"new"`, and copies were stamped as
 * if they had just been drawn** (measured, fix/066-tilted-ucs-solids). With ELEV
 * at 10, a COPY, a PASTE or a ROTATE Copy of anything at Z 0 landed at Z 10 —
 * "absent" read as "not decided yet", when on a copy it means zero. With the UCS
 * tilted, a copy of a PLAN line was given the tilted plane's normal, which moved
 * it onto the tilted plane; SECTION's outlines and INTERFERE's bodies moved the
 * same ways. A copy was never new geometry; it said so nowhere.
 */
export type CommitAs = "new" | "placed" | "copy";

/**
 * What `ctx.commit` does to NEW entities before they enter the drawing — the
 * current elevation, thickness, plane and appearance (§16.8, §16.1, §7.1).
 *
 * ⚠ Exported so a command's PREVIEW of new geometry can be stamped the same way
 * (`draw3d/prompts.ts`'s height prompt): a box previewed at elevation 0 and
 * committed at ELEV 60 is a preview that lied, and the only way to be sure the
 * two agree is for both to come through here.
 */
export function stampForCommit(
  drawing: Drawing,
  entities: readonly Entity[],
  as: CommitAs = "new",
): readonly Entity[] {
  // A copy is its source again, somewhere else: it takes nothing of the
  // current state (see `CommitAs`).
  if (as === "copy") return entities;
  // New geometry is created at the current elevation (spec.md §16.8).
  // Stamped HERE because this is the one path new entities take — every
  // draw command commits through it — and deliberately NOT in
  // `Drawing.add`, which deserialization also uses: stamping there would
  // overwrite the elevation of every entity in a file being loaded with
  // whatever the session happened to be set to.
  //
  // Only when the entity has none of its own, and only when the current
  // elevation is non-zero, so a flat drawing carries no field at all and
  // nothing about its file or its equality changes.
  const u = drawing.ucs.current;
  const positioned = as === "new";
  // The elevation an entity ends up with is measured along the plane's OWN
  // normal, and ELEV is measured from the UCS XY plane (§16.8) — so a UCS
  // whose origin has been lifted off its plane contributes too. On the
  // world plane with an origin in the plan, this is `currentElevation` and
  // nothing else, which is what it has always been.
  const z = positioned ? constructionElevation(u, drawing.currentElevation) : 0;
  const th = positioned ? drawing.currentThickness : 0;
  // The PLANE new geometry is created on (spec.md §16.1, §16.3). Stamped
  // sparsely and only when it is not the plan, so a 2D drawing's file is
  // untouched — the same rule `elevation` follows, for the same reason.
  const tilted = positioned && isTiltedUcs(u);
  const n = tilted ? u.normal : undefined;
  // Annotation is flat by definition (spec.md §16.8), so thickness is not
  // stamped onto it — offering the property and ignoring it would be worse
  // than not offering it. Nor onto a solid or a surface, which have a shape of
  // their own and draw no thickness: the field would be stray.
  const flat = new Set(["text", "dimension", "hatch", "viewport", "solid", "surface"]);
  // §7.1's current APPEARANCE for new geometry — CECOLOR / CELTYPE /
  // CELWEIGHT. Stamped here for exactly the reason the elevation above is:
  // this is the one path new entities take, so fifty draw commands get it
  // without one of them being edited. ByLayer is the default and is left
  // ALONE rather than written, so a drawing that never sets one carries no
  // field and its file is unchanged.
  const col = drawing.currentColor;
  const lt = drawing.currentLinetype;
  const lw = drawing.currentLineweight;
  // §11.6c's CPLOTSTYLE, on the same rule: ByLayer stamps nothing.
  const ps = drawing.currentPlotStyle;
  const appearance = col !== BY_LAYER || lt !== BY_LAYER || lw !== BY_LAYER || ps !== BY_LAYER;

  const stamped =
    z === 0 && th === 0 && !tilted && !appearance
      ? entities
      : entities.map((e) => {
          // ⚠⚠ A SOLID is not planar: it is placed by `at`, `elevation` and
          // `tilt`, all in the WORLD, and nothing that draws one reads a normal.
          // On a tilted UCS it was given the plane's normal — a stray field —
          // and left standing upright in plan at the construction-plane
          // coordinates it was built from, with an elevation measured along the
          // tilted normal: not on the construction plane §16.10 creates it on.
          const onPlane = tilted && e.type === "solid";
          const s = onPlane ? onTiltedPlane(e, u, z) : e;
          // ⚠⚠ A layout VIEWPORT takes no position from the current state at
          // all: it is a window on the flat sheet, and the sheet has one plane
          // at one height (§9). MVIEW, its presets and LAYOUT ▸ Fit were given
          // ELEV, a lifted UCS origin's height and a tilted UCS's normal here
          // until fix/066-viewport-stays-on-sheet — a window BORN off its sheet.
          const sheet = s.type === "viewport";
          const patch: {
            elevation?: number;
            thickness?: number;
            normal?: Point3;
            color?: Inherited<string>;
            linetype?: string;
            lineweight?: Inherited<number>;
            plotStyle?: string;
          } = {};
          // A solid put on a tilted plane above already has its WORLD elevation,
          // and absent there means world Z 0, not "not decided yet".
          if (z !== 0 && s.elevation === undefined && !onPlane && !sheet) patch.elevation = z;
          if (th !== 0 && s.thickness === undefined && !flat.has(s.type)) {
            patch.thickness = th;
          }
          if (n !== undefined && s.normal === undefined && s.type !== "solid" && s.type !== "surface" && !sheet) {
            patch.normal = { ...n };
          }
          // Only where the entity has not asked for something else. An
          // EXTRUDE inherits its profile's colour deliberately (§16.11),
          // and a current colour must not overrule that.
          if (col !== BY_LAYER && s.color === BY_LAYER) patch.color = col;
          if (lt !== BY_LAYER && s.linetype === BY_LAYER) patch.linetype = lt;
          if (lw !== BY_LAYER && s.lineweight === BY_LAYER) patch.lineweight = lw;
          // ⚠ ABSENT is what means ByLayer for a plot style (`Entity.plotStyle`),
          //   so "still ByLayer" is `undefined` here, not the string.
          if (ps !== BY_LAYER && s.plotStyle === undefined) patch.plotStyle = ps;
          // ⚠ A solid that brought its OWN elevation keeps it (a BOX about a
          // Center is lowered by half its height), and one that lands at world
          // Z 0 that way carries no field, as every other solid at Z 0 does
          // (`solidOnPlane`) — absent and 0 mean the same there, and only one
          // of them should be what a file holds.
          if (s.type === "solid" && s.elevation === 0) {
            const { elevation: _z, ...rest } = s;
            return { ...rest, ...patch };
          }
          return Object.keys(patch).length ? { ...s, ...patch } : s;
        });
  return stamped;
}

/**
 * A NEW solid, built in construction-plane terms, put on a TILTED construction
 * plane (spec.md §16.10: "created on the construction plane — the base sits on
 * it, and height runs along UCS Z").
 *
 * A primitive command builds its body as if the plane were the plan: `at` in
 * the plane's own coordinates, height along local Z, any lean in `tilt`. Placing
 * it is the plane's frame applied to all of that — the base point goes through
 * `place` (the frame every planar entity on that plane stores its coordinates
 * in), and the frame's rotation is composed AFTER the body's own tilt. `rotation`
 * is untouched: it is a bearing in the body's own frame, which turns with it.
 *
 * ⚠ The elevation the body brings, if any, is along the plane's normal — the
 * meaning every planar entity's has — and otherwise it is the construction
 * plane's own.
 */
function onTiltedPlane(e: SolidEntity, u: Ucs, z: number): SolidEntity {
  // ⚠ The one placement every solid takes onto a plane — EXTRUDE and the other
  // profile solids reach the same function from their profile's plane.
  return solidOnPlane(e, u.normal, e.elevation ?? z);
}
