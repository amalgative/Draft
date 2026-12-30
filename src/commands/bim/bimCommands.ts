import type { CommandContext, CommandDef } from "../types";

/**
 * Lazy proxy stubs for all 44 `.ambd` BIM commands so the BIM ribbon tab, menu bar,
 * toolbar, `COMMAND_REGISTER`, and command-line autocomplete can enumerate and invoke them
 * without pulling `src/bim/` into Draft's initial startup chunk.
 */
function bimStub({
  id,
  title,
  aliases,
}: {
  id: string;
  title: string;
  aliases: readonly string[];
}): CommandDef {
  return {
    id,
    title,
    aliases,
    docKinds: ["ambd"],
    async run(ctx: CommandContext) {
      const { runBimCommand } = await import("../../bim/loader");
      await runBimCommand(id, ctx);
    },
  };
}

export const BIM_COMMAND_STUBS: readonly CommandDef[] = [
  bimStub({ id: "bim.level", title: "BIM Level", aliases: ["level", "lvl", "bimlevel"] }),
  bimStub({ id: "bim.grid", title: "Structural Grid", aliases: ["grid", "gr", "bimgrid"] }),
  bimStub({ id: "bim.wall", title: "Wall", aliases: ["wall", "wa"] }),
  bimStub({ id: "bim.wallType", title: "Wall Type", aliases: ["walltype"] }),
  bimStub({ id: "bim.door", title: "Door", aliases: ["door", "dr"] }),
  bimStub({ id: "bim.window", title: "Window", aliases: ["window", "wn"] }),
  bimStub({ id: "bim.opening", title: "Wall Opening", aliases: ["opening"] }),
  bimStub({ id: "bim.flip", title: "Flip Swing", aliases: ["flip", "fliphand", "flipfacing"] }),
  bimStub({ id: "bim.join", title: "Wall Join", aliases: ["walljoin", "bimjoin"] }),
  bimStub({ id: "bim.trim", title: "Trim / Extend Walls", aliases: ["bimtrim", "wtrim"] }),
  bimStub({ id: "bim.split", title: "Split Wall", aliases: ["bimsplit", "wsplit"] }),
  bimStub({ id: "bim.align", title: "Align BIM Element", aliases: ["bimalign", "balign"] }),
  bimStub({ id: "bim.match", title: "Match BIM Properties", aliases: ["bimmatch", "bmatch"] }),
  bimStub({ id: "bim.offset", title: "Offset Wall", aliases: ["bimoffset", "woffset"] }),
  bimStub({ id: "bim.mirror", title: "Mirror BIM Elements", aliases: ["bimmirror", "bmirror"] }),
  bimStub({ id: "bim.floor", title: "Floor", aliases: ["floor", "fl"] }),
  bimStub({ id: "bim.roof", title: "Roof", aliases: ["roof", "rf"] }),
  bimStub({ id: "bim.attachRoof", title: "Attach Wall to Roof", aliases: ["attachroof"] }),
  bimStub({ id: "bim.detachRoof", title: "Detach Wall from Roof", aliases: ["detachroof"] }),
  bimStub({ id: "bim.roofTrim", title: "Roof Trim", aliases: ["rooftrim", "fascia", "gutter"] }),
  bimStub({ id: "bim.ceiling", title: "Ceiling", aliases: ["ceiling", "clg"] }),
  bimStub({ id: "bim.room", title: "Room", aliases: ["room", "rm"] }),
  bimStub({ id: "bim.stair", title: "Stair", aliases: ["stair", "str"] }),
  bimStub({ id: "bim.ramp", title: "Ramp", aliases: ["ramp"] }),
  bimStub({ id: "bim.railing", title: "Railing", aliases: ["railing", "rlg"] }),
  bimStub({ id: "bim.curtainWall", title: "Curtain Wall", aliases: ["curtainwall", "cw"] }),
  bimStub({ id: "bim.mass", title: "Mass", aliases: ["mass"] }),
  bimStub({ id: "bim.component", title: "Component", aliases: ["component", "cm", "bimcomponent"] }),
  bimStub({ id: "bim.column", title: "Structural Column", aliases: ["column", "col"] }),
  bimStub({ id: "bim.beam", title: "Structural Beam", aliases: ["beam", "bm"] }),
  bimStub({ id: "bim.brace", title: "Structural Brace", aliases: ["brace", "br"] }),
  bimStub({ id: "bim.foundation", title: "Foundation", aliases: ["foundation", "fnd", "footing"] }),
  bimStub({ id: "bim.beamSystem", title: "Beam System", aliases: ["beamsystem", "bsys"] }),
  bimStub({ id: "bim.structural", title: "Toggle Structural", aliases: ["structural", "structflag"] }),
  bimStub({ id: "bim.view", title: "BIM View", aliases: ["bimview"] }),
  bimStub({ id: "bim.sheet", title: "BIM Sheet", aliases: ["bimsheet"] }),
  bimStub({ id: "bim.place", title: "Place View on Sheet", aliases: ["placeview"] }),
  bimStub({ id: "bim.publish", title: "Publish BIM Sheets", aliases: ["publish", "bimpublish", "issueset"] }),
  bimStub({ id: "bim.phase", title: "BIM Phase", aliases: ["phase", "bimphase"] }),
  bimStub({ id: "bim.demolish", title: "Demolish Elements", aliases: ["demolish"] }),
  bimStub({ id: "bim.takeoff", title: "Quantity Takeoff", aliases: ["takeoff", "schedule", "qexport"] }),
  bimStub({ id: "bim.dim", title: "BIM Dimension", aliases: ["bimdim", "chaindim", "eqdim"] }),
  bimStub({ id: "bim.tagAll", title: "Tag All", aliases: ["tagall", "bimtag", "bimtagall"] }),
  bimStub({ id: "bim.autoCd", title: "Auto CD Sheet Set", aliases: ["autocd", "bimautocd", "autosheets"] }),
  bimStub({ id: "bim.traceWalls", title: "Trace Plan to BIM", aliases: ["bimtrace", "tracewalls", "plantobim"] }),
  bimStub({ id: "bim.section", title: "BIM Section", aliases: ["bimsection", "sectionview"] }),
  bimStub({ id: "bim.elevation", title: "BIM Elevation", aliases: ["bimelevation", "elevationview"] }),
  bimStub({ id: "bim.callout", title: "BIM Callout", aliases: ["callout", "bimcallout"] }),
  bimStub({ id: "bim.legend", title: "BIM Legend", aliases: ["bimlegend", "doorlegend", "walllegend"] }),
  bimStub({ id: "bim.designOption", title: "Design Options", aliases: ["designoption", "bimoption"] }),
  bimStub({ id: "bim.clash", title: "Clash Check", aliases: ["bimclash", "clashcheck"] }),
  bimStub({ id: "bim.ifcOut", title: "Export IFC4", aliases: ["ifcout", "bimifcout", "exportifc"] }),
  bimStub({ id: "bim.ifcIn", title: "Import IFC", aliases: ["ifcin", "bimifcin", "importifc"] }),
  bimStub({ id: "bim.dwgSheet", title: "Export Sheet DWG", aliases: ["bimdwg", "sheetdwg", "sheetdxf"] }),
  bimStub({ id: "bim.specInit", title: "Init Project Spec", aliases: ["specinit", "bimspec", "specbuilder"] }),
  bimStub({ id: "bim.specAssign", title: "Assign Spec Item", aliases: ["specassign", "assignspec"] }),
  bimStub({ id: "bim.keynote", title: "BIM Keynote", aliases: ["keynote", "bimkeynote"] }),
  bimStub({ id: "bim.specAudit", title: "Spec Audit", aliases: ["specaudit", "checkspec"] }),
  bimStub({ id: "bim.specOut", title: "Export Spec (.amspec)", aliases: ["specout", "exportamspec", "specmanifest"] }),
  bimStub({ id: "bim.specIn", title: "Import Spec (.amspec)", aliases: ["specin", "importamspec"] }),
  bimStub({ id: "bim.specPdf", title: "Export Spec Manual PDF", aliases: ["specpdf", "projectmanual"] }),
];
