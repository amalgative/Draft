import type { CommandCategory } from "./categories";

/**
 * How each menu's commands are grouped and ORDERED (spec.md §11.3, §11.5).
 *
 * **This is a per-command table, and `categories.ts` argues against one.** The
 * difference is that a CATEGORY can be derived — `draw3d.extrude` is a Model
 * command because its id says so — while a GROUP cannot. "Trim and Extend belong
 * beside Fillet and Chamfer" is an editorial judgement about drafting, and no
 * naming convention encodes it. So the table is the honest mechanism here where
 * it would have been laziness there.
 *
 * **What keeps it from rotting is the ORDER being the same data.** Alphabetical
 * ordering was what these menus had first, and it is genuinely bad in a CAD tool:
 * it put "3D Move" at the head of Modify and "Close Source Edit" third in Model,
 * ahead of Box. A menu a drafter cannot scan is one they stop opening.
 *
 * **And a test asserts every categorised command appears exactly once.** A new
 * command that nobody added here fails that test with its own id in the message,
 * rather than landing silently in a trailing "Other" that nobody reads.
 *
 * ⛔ **This table also decides the CATEGORY of every id it lists** (review Q15's
 * ruling, 2026-10-03): `categoryOf` reads it first, so the menu, the ribbon, HELP
 * and the bridge all give one answer. Moving an id between categories here moves
 * it everywhere; `groupsAgree.test.ts` holds them to it with no exceptions list.
 */

export interface CommandGroup {
  /** Rendered as a `menu-header` above the group. */
  readonly title: string;
  /** Command ids, in the order they should read. */
  readonly commands: readonly string[];
}

export const COMMAND_GROUPS: Record<CommandCategory, readonly CommandGroup[]> = {
  Draw: [
    {
      title: "Lines",
      // POINT sits with the geometry that STAYS rather than with §5.9's
      // construction lines, whose group note is that they are "drawing AIDS,
      // drawn to be consumed". A setting-out point is the opposite: it is placed
      // to be kept and snapped to (§2.5's Node), and it survives the drawing it
      // helped make.
      commands: [
        "draw.line",
        "draw.polyline",
        "draw.rectangle",
        "draw.polygon",
        // §5.14 beside §5.12's BOUNDARY: both answer "this enclosed area",
        // BOUNDARY by tracing it as a curve and REGION by making it an area.
        "draw.boundary", "draw.region", "draw.revcloud",
        "draw.sketch",
        "draw.point",
      ],
    },
    {
      // §5.8's two, which place points by MEASUREMENT rather than by picking:
      // they consume a curve that is already drawn instead of drawing one, so
      // they do not belong in "Lines" beside the tools that make geometry —
      // but they place POINTS, which is why they are in Draw at all.
      title: "Setting out",
      commands: ["draw.divide", "draw.measure"],
    },
    {
      title: "Curves",
      commands: ["draw.circle", "draw.arc", "draw.ellipse", "draw.spline"],
    },
    {
      // §5.9's construction lines are drawing AIDS rather than content — they
      // are drawn to be consumed — so they group apart from the geometry that
      // stays.
      title: "Construction",
      commands: ["draw.xline", "draw.ray"],
    },
    {
      title: "Fill and text",
      commands: [
        // Hatching is drawing content, not annotation, whatever its namespace
        // says; editing one and importing patterns for one file beside it.
        // ⚠ Listing an id here DECIDES its category (`categories.ts`, Q15).
        "annotate.hatch",
        "annotate.gradient",
        "annotate.hatchedit",
        "annotate.hatchimport",
        // §7.6a's mask is a hatch that fills with the PAPER, so it files with
        // the hatch it is a kind of rather than with the markup it is used for.
        "annotate.mask",
        "draw.text",
        "draw.style",
        // §8.12's table files with the annotation it is, beside text — a
        // schedule is a label with a grid round it, not a piece of geometry.
        "draw.table",
        "modify.tableedit",
        "modify.tablecell",
        "draw.bomschedule",
        "modify.tablecsv",
      ],
    },
  ],

  Modify: [
    {
      // The order of the conventional Modify toolbar, which is the order a drafter's
      // hand already knows.
      title: "Transform",
      commands: [
        "modify.move",
        "modify.copy",
        "modify.rotate",
        "modify.scale",
        "modify.mirror",
        "modify.stretch",
        "modify.align",
        "modify.move3d",
      ],
    },
    {
      // §1.7's "the hard ones", together because a drafter reaching for one is
      // usually deciding between them.
      title: "Trim and join",
      commands: [
        "modify.trim",
        "modify.extend",
        "modify.fillet",
        "modify.chamfer",
        "modify.offset",
        // §6.13's three. Beside TRIM and EXTEND because all five change how much
        // of a curve there is — what separates these is that the drafter says
        // where, rather than other geometry deciding.
        "modify.break",
        "modify.join",
        "modify.lengthen",
      ],
    },
    { title: "Arrays", commands: ["modify.array", "modify.arrayedit"] },
    {
      title: "Edit",
      commands: [
        "modify.properties",
        // §6.14 sits beside PROPERTIES: both put appearance onto a selection,
        // and the only difference is where the values come from.
        "modify.matchprop",
        // §6.11's draw order. Beside PROPERTIES and MATCHPROP because all three
        // change how an object LOOKS without changing where it is — and a
        // drafter reaching for "why is my hatch on top of the walls" is already
        // looking in Edit.
        "modify.draworder",
        "modify.bringtofront",
        "modify.sendtoback",
        "modify.textedit",
        // §8.2's UPDATEFIELD, immediately after EDIT TEXT because it is the
        // other way a drafter changes what a piece of text SAYS — and because
        // it exists only for the fields EDIT TEXT cannot bring up to date: the
        // date is exempt from the automatic pass, so without this verb a
        // "drawn on" field could never move at all.
        "modify.updatefield",
        "modify.splinedit",
        // §17.4's way out of a generated-geometry refusal. In **Edit** rather than in a
        // group of its own: a drafter reaches for it at the moment an edit was refused,
        // which is when they are already looking here.
        "modify.detach",
        "modify.erase",
        // §4.5's OOPS, immediately after the command it undoes the effect of —
        // which is where a drafter looks for it, and the only place that
        // explains what it is for without a sentence.
        "modify.oops",
      ],
    },
    // §3.6's SELECT leads the group: it is the plain form, and the other three
    // are ways of describing a set rather than pointing at one.
    {
      title: "Select",
      commands: ["modify.select", "modify.qselect", "modify.selectsimilar", "modify.filter"],
    },
    {
      title: "Constraints",
      commands: [
        "modify.geoconstraint",
        "modify.dimconstraint",
        "modify.autoconstrain",
        "modify.gccoincident",
        "modify.gchorizontal",
        "modify.gcvertical",
        "modify.gcperpendicular",
        "modify.gcparallel",
        "modify.gctangent",
        "modify.gcequal",
        "modify.gcfix",
        "modify.dcdistance",
        "modify.dcradius",
        "modify.dcangle",
      ],
    },
    // §6.12. Last in Modify because they are the only entries that change
    // nothing — a drafter scanning this menu for an edit should reach them after
    // everything that is one.
    {
      title: "Inquiry",
      commands: ["inquiry.dist", "inquiry.area", "inquiry.id", "inquiry.list", "inquiry.massprop", "inquiry.ifcbrowser"],
    },
    {
      // §6.15's clipboard is an EDIT, filed with Modify for §6.12's reason: it
      // is what a drafter reaches for mid-edit. The `edit` namespace has no
      // category, so this listing is the ONLY thing that puts these four here.
      title: "Clipboard",
      commands: ["edit.copyclip", "edit.cutclip", "edit.pasteclip", "edit.pasteblock"],
    },
  ],

  Annotate: [
    {
      // Linear first and the chains last, which is the order they are USED in:
      // §8.10's DIMCONTINUE and DIMBASELINE both need a dimension to exist first.
      title: "Dimensions",
      commands: [
        "annotate.dimlinear",
        "annotate.dimaligned",
        "annotate.dimangular",
        // §8.14 beside DIMANGULAR because it draws the same picture over the same
        // two picks; what differs is that its text is a LENGTH.
        "annotate.dimarc",
        "annotate.dimradius",
        "annotate.dimdiameter",
        // §8.15 after the radial pair it is a special case of: a radius for a
        // curve whose centre is off the sheet.
        "annotate.dimjogged",
        "annotate.dimordinate",
        "annotate.dimcontinue",
        "annotate.dimbaseline",
        // ⚠ QDIM sits with the two it generalises rather than beside DIMLINEAR:
        // it emits a RUN of dimensions and its keywords are Continuous and
        // Baseline, so a drafter looking for it is looking here.
        "annotate.qdim",
        // §8.13's two are dimensions too — `dimType: "centermark"` and
        // `"centerline"` — and sit beside the radial pair, which is what
        // generates a centre mark of its own.
        "annotate.centermark",
        "annotate.centerline",
        // §8.11's leader is a DIMENSION — `dimType: "leader"` — so it belongs in
        // this group rather than in one of its own, and last in it because it is
        // the one that measures nothing.
        "annotate.leader",
      ],
    },
    {
      title: "Annotative",
      commands: [
        "annotate.cannoscale",
        "annotate.annotative",
        "annotate.objectscale",
        "annotate.annoautoscale",
        "annotate.annoallvisible",
      ],
    },
    // §8.2's mask sits with the TEXT tools rather than under Settings: it is a
    // property of the objects a drafter has selected, not a drawing-wide value.
    // ⚠ DIMOVERRIDE sits NEXT TO DIMSTYLE, and that is the placement decision:
    // they are the two surfaces onto the same nineteen properties — one edits the
    // family, the other detaches one member from it (§8.3). A drafter who cannot
    // find the second after using the first would conclude the override does not
    // exist, which is what it looked like for as long as nothing could write it.
    {
      /**
       * §8.2's FIELDS. **A group of its own rather than a member of one that
       * exists**, and the three alternatives were each wrong in a different
       * way: a field is not a DIMENSION, has nothing to do with ANNOTATIVE
       * scaling, and is not a SETTING.
       *
       * ⚠ `Settings` was the tempting one because it is already a loose
       * catch-all — it holds `textmask`, which is not a setting either — and
       * **adding a second wrong member to a drifting group is how the group
       * stops meaning anything.**
       *
       * ⚠ One member today. `UPDATEFIELD` does NOT join it: a drafter running
       * that is modifying, so it sits beside EDIT TEXT, and `annotate` is where
       * a field is created.
       */
      title: "Fields",
      commands: ["annotate.field", "annotate.tableupdate"],
    },
    {
      title: "Settings",
      commands: [
        "annotate.dimstyle",
        "annotate.dimoverride",
        "annotate.hpgaptol",
        "annotate.hpxline",
        "annotate.textmask",
        "annotate.mleaderstyle",
        "annotate.tolerance",
        "annotate.spell",
      ],
    },
  ],

  Structure: [
    {
      // ⚠ The four VISIBILITY commands sit beside `LAYER` rather than in a group
      // of their own: they are the same subject reached by picking an object
      // instead of naming a layer, and a second "Layer visibility" group would
      // ask a drafter to know which of two places to look for the same thing.
      title: "Layers",
      commands: [
        "layer.manage",
        "layer.assign",
        "layer.rename",
        "layer.off",
        "layer.on",
        "layer.isolate",
        "layer.freeze",
      ],
    },
    {
      title: "Blocks",
      // WBLOCK last, after the three that work INSIDE this drawing: it is the
      // one that sends geometry out of it (§7.8).
      commands: [
        "block.define",
        "block.insert",
        // §7.4a's editor, beside the two commands it completes: BLOCK makes a
        // definition, INSERT places it, BEDIT is how it is changed afterwards.
        "block.edit",
        "block.close",
        // §7.4's attributes, between placing a block and taking one apart: ATTDEF
        // authors the placeholder, ATTEDIT changes one instance's values.
        "block.attdef",
        "block.attedit",
        "block.attext",
        "block.compedit",
        "block.compnew",
        "block.compstate",
        // `.amsys` §3.1's name, visibility and range — how a component's
        // parameters PRESENT, beside the two commands that ask for them.
        "block.compparam",
        "block.balign",
        "block.explode",
        "block.purge",
        "block.wblock",
        // §7.5a. Beside WBLOCK because they are the two halves of one idea:
        // WBLOCK writes a definition OUT to a file, and a library is a folder of
        // such files read back IN.
        "block.library",
        "block.designcenter",
      ],
    },
    // §7.5's commands, and §7.5b's. Beside Blocks rather than under it, because
    // the two answer different questions — BLOCK reuses geometry from THIS
    // drawing, XREF brings in somebody else's — and because PURGE and ERASE,
    // which are how a reference is removed, are already in the panel next door.
    //
    // ⚠ §7.5b's UNDERLAY sits here rather than in a panel of its own: it is the
    // same relationship to an external file, and §7.5b says in as many words
    // that "a drafter who has learned one should not have to learn the other".
    // A separate panel would be the first place that claim stopped being true.
    {
      title: "References",
      commands: ["xref.manage", "xref.xclip", "underlay.attach", "underlay.extract"],
    },
    {
      // §7.7's four, beside Blocks because that is the comparison a drafter is
      // making when they reach for either: a block is one object with a shared
      // definition, a group keeps the parts real.
      title: "Groups",
      commands: ["group.create", "group.ungroup", "group.edit", "group.pickstyle"],
    },
    {
      // The CURRENT three first — what the next object will look like — then the
      // per-LAYER ones. They read alike and mean different things, which is
      // exactly why they sit together where the difference is visible.
      title: "Appearance",
      commands: [
        "style.cecolor",
        "style.celtype",
        "style.celweight",
        // §11.6c's CPLOTSTYLE, the fourth CURRENT property, beside the three.
        "style.cplotstyle",
        "style.linetype",
        "style.lineweight",
        "style.ltscale",
        "style.plinegen",
      ],
    },
  ],

  Model: [
    {
      // §16.10's seven, in the order that section builds them.
      title: "Primitives",
      commands: [
        "draw3d.box",
        "draw3d.wedge",
        "draw3d.cylinder",
        "draw3d.cone",
        "draw3d.pyramid",
        "draw3d.sphere",
        "draw3d.torus",
      ],
    },
    {
      title: "From profiles",
      commands: [
        "draw3d.extrude",
        "draw3d.revolve",
        "draw3d.sweep",
        "draw3d.loft",
        "draw3d.presspull",
      ],
    },
    {
      title: "Booleans",
      commands: ["draw3d.union", "draw3d.subtract", "draw3d.intersect"],
    },
    {
      title: "Edit",
      commands: [
        // ⚠ Here rather than in "Booleans" or "From profiles": a fillet does not
        // COMBINE bodies and does not make one from a profile — it modifies a
        // body that already exists, which is what every other command in this
        // group does.
        "draw3d.fillet",
        "draw3d.chamfer",
        "draw3d.shell",
        "draw3d.draftface",
        "draw3d.rotate3d",
        "draw3d.threedrotate",
        "draw3d.solidedit",
        "draw3d.slice",
        "draw3d.section",
        "draw3d.source",
        "draw3d.sourceclose",
        "draw3d.featuretree",
      ],
    },
    {
      // §16.14's whole justification for the phase: 3D that cannot produce
      // drawings is a viewer.
      title: "From the model",
      commands: [
        "draw3d.flatshot",
        "draw3d.viewbase",
        "draw3d.sectionview",
        "draw3d.detailview",
        "draw3d.viewupdate",
        "draw3d.interfere",
      ],
    },
  ],

  Surfaces: [
    {
      title: "Create",
      commands: [
        "draw3d.surfextrude",
        "draw3d.surfrevolve",
        "draw3d.surfsweep",
        "draw3d.surfloft",
        "draw3d.surfloftguide",
        "draw3d.surfpatch",
        "draw3d.surfnetwork",
        "draw3d.surfblend",
      ],
    },
    {
      title: "Edit",
      commands: [
        "draw3d.surfoffset",
        "draw3d.thicken",
        "draw3d.surfsculpt",
        "draw3d.surfintersect",
        "draw3d.surftrim",
        "draw3d.surfsplit",
        "draw3d.surfcvedit",
        "draw3d.surfrebuild",
        "draw3d.surfextractiso",
        "draw3d.surfuntrim",
      ],
    },
    {
      title: "SubD",
      commands: ["draw3d.subdbox", "draw3d.subdedit", "draw3d.subdtonurbs"],
    },
  ],

  Parametric: [
    {
      title: "System",
      commands: ["system.param", "system.refplane", "system.flex", "system.namedConfig", "system.flexTest"],
    },
    {
      title: "Node graph",
      commands: [
        "graph.nodeAdd",
        "graph.nodeConnect",
        "graph.nodeDisconnect",
        "graph.nodePick",
        "graph.nodeSet",
        "graph.nodeDelete",
        "graph.nodePromote",
        "graph.nodeMove",
        "graph.nodeText",
        "graph.componentText",
        "graph.bakeBim",
        "graph.parameterize",
        "graph.nodeWindow",
        "graph.nodeList",
      ],
    },
  ],

  Output: [
    {
      title: "Sheets",
      commands: [
        "layout.manage",
        "layout.mview",
        "layout.mspace",
        "layout.pspace",
        "layout.vpscale",
        "layout.vpview",
        "layout.vplock",
        "layout.vplayer",
        "layout.vpclip",
        "layout.sheetset",
      ],
    },
    {
      title: "Plot & Setup",
      commands: [
        "layout.pagesetup",
        "layout.papersize",
        "layout.plot",
        "layout.plotPreview",
        "layout.publish",
        "layout.plotstyle",
      ],
    },
    {
      title: "Suite",
      commands: [
        "layout.publishRedline",
        "underlay.pullRedline",
        "underlay.importMarkups",
        "annotate.seqsync",
      ],
    },
  ],

  Visualize: [
    {
      title: "Materials",
      commands: ["material.assign", "material.preset", "material.shaderGraph"],
    },
    {
      title: "Render & Lighting",
      commands: [
        "view.render",
        "view.lighting",
        "view.iesLight",
        "view.sightline",
        "view.sectionBox",
        "view.modelDiff",
        "draw3d.scatter",
        "view.groundStyle",
        "view.surfaceProbe",
        "tools.sceneAudit",
      ],
    },
    {
      title: "3D Views",
      commands: [
        "view.visualStyle",
        "view.pane3d",
        "view.orbit",
        "view.preset",
        "view.vports",
        "view.ucs",
        "view.ucsicon",
      ],
    },
  ],

  CAM: [
    {
      title: "Toolpaths",
      commands: [
        "cam.gcodeout",
        "cam.pocketout",
        "cam.drillout",
        "cam.preview",
        "cam.profileout",
        "cam.profilesvg",
      ],
    },
    {
      title: "Prep & Nesting",
      commands: ["cam.profilecheck", "cam.nest2d", "cam.textoutline"],
    },
  ],

  BIM: [
    {
      title: "Datum",
      commands: ["bim.level", "bim.grid"],
    },
    {
      title: "Walls & Openings",
      commands: [
        "bim.wall",
        "bim.wallType",
        "bim.door",
        "bim.window",
        "bim.opening",
        "bim.flip",
        "bim.join",
        "bim.trim",
        "bim.split",
        "bim.align",
        "bim.match",
        "bim.offset",
        "bim.mirror",
      ],
    },
    {
      title: "Floors & Roofs",
      commands: [
        "bim.floor",
        "bim.roof",
        "bim.roofGen",
        "bim.topoSite",
        "bim.attachRoof",
        "bim.detachRoof",
        "bim.roofTrim",
        "bim.skylight",
        "bim.balcony",
        "bim.ceiling",
      ],
    },
    {
      title: "Circulation & Massing",
      commands: [
        "bim.room",
        "bim.roomFitout",
        "bim.stair",
        "bim.elevator",
        "bim.ramp",
        "bim.railing",
        "bim.curtainWall",
        "bim.mass",
        "bim.component",
      ],
    },
    {
      title: "Structure",
      commands: [
        "bim.column",
        "bim.beam",
        "bim.brace",
        "bim.foundation",
        "bim.autoFooting",
        "bim.penetrationAudit",
        "bim.beamSystem",
        "bim.structural",
        "bim.frameAssembly",
        "bim.rebar",
        "bim.steelConn",
      ],
    },
    {
      title: "Views & Callouts",
      commands: [
        "bim.view",
        "bim.section",
        "bim.autoSection",
        "bim.elevation",
        "bim.callout",
        "bim.legend",
        "bim.dim",
      ],
    },
    {
      title: "Sheets & Tags",
      commands: [
        "bim.sheet",
        "bim.place",
        "bim.tagAll",
        "bim.autoCd",
        "bim.autoDetail",
        "bim.traceWalls",
        "bim.layoutSolve",
        "bim.codeCheck",
        "bim.energyAudit",
        "bim.solarPv",
        "bim.mepRoute",
        "bim.sprinkler",
        "bim.acousticCheck",
        "bim.acousticRay",
        "bim.auralize",
        "bim.dataLink",
        "bim.modelQa",
        "bim.publish",
        "bim.dwgSheet",
      ],
    },
    {
      title: "Phasing & Coordination",
      commands: [
        "bim.phase",
        "bim.demolish",
        "bim.designOption",
        "bim.takeoff",
        "bim.clash",
        "bim.clashSolve",
        "bim.craneReach",
      ],
    },
    {
      title: "IFC Exchange",
      commands: ["bim.ifcIn", "bim.ifcOut", "bim.scanToBim", "bim.idsCheck", "bim.digitalTwin"],
    },
    {
      title: "Specs",
      commands: [
        "bim.specInit",
        "bim.specAssign",
        "bim.keynote",
        "bim.specAudit",
        "bim.specIn",
        "bim.specOut",
        "bim.specPdf",
      ],
    },
  ],
};

/** Every id the table mentions, for the invariant test and for `categories.ts`. */
export function groupedIds(): Set<string> {
  const out = new Set<string>();
  for (const groups of Object.values(COMMAND_GROUPS)) {
    for (const g of groups) for (const id of g.commands) out.add(id);
  }
  return out;
}
