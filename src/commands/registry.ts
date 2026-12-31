/**
 * ⚠⚠ **ADDING A COMMAND MOVES SEVEN OTHER FILES, AND HERE IS THE LIST.**
 *
 * `COMMAND_REGISTER.html`'s own entry says the number of doors is not knowable
 * from inside the process. That is true in general and it stopped being true for
 * this one instance, because two commands were added on 2026-09-06 —
 * `settings.mcpbridge` and `settings.plugins` — and both moved **exactly the
 * same set**. It took three separate gate runs to find them the first time.
 * Written down so the third person does not pay for it again:
 *
 * | file | what moves |
 * |---|---|
 * | `ui/useAvailability.ts` | a prose count of registered commands |
 * | `ui/commandIcons.tsx` | the same count, in its own sentence |
 * | `commands/commandTitle.ts` | the count, THREE times in one paragraph |
 * | `commands/commandTitle.test.ts` | the count, twice |
 * | `ui/menu.ts` | TWO figures — commands with a shorthand, and the registry total |
 * | `commands/instructionsNameRealCommands.test.ts` | a `toBe(N)` and a dated note |
 * | `ui/paletteIconsComplete.test.ts` | ⚠ SETTINGS commands only — the glyph-less floor |
 *
 * Plus **`COMMAND_REGISTER.json` and `.html`**, which are the PM's and are gated
 * by `tools/commandRegister.test.ts` — five headline figures, a lede split, and
 * a table row per command.
 *
 * ⚠ **`docsAgree.test.ts` names most of these and `npm test` finds the rest.**
 * Do not take this list as complete: it is what two commands moved, not a proof
 * about the next one. **Run the whole gate, not the tests you expect to fail** —
 * the palette floor was found only by the full run, on the eighth site.
 */
import { registry } from "./registryCore";
import { lazyCommand } from "./lazyCommand";
import { BIM_COMMAND_STUBS } from "./bim/bimCommands";
import { lineCommand } from "./draw/line";
import { arcCommand, circleCommand } from "./draw/circle";
import { ellipseCommand } from "./draw/ellipse";
import { splineCommand, splineEditCommand } from "./draw/spline";
import { rayCommand, xlineCommand } from "./draw/xlineCommands";
import { polylineCommand, rectangleCommand } from "./draw/polyline";
import { styleCommand, textCommand, textEditCommand, textSizeCommand } from "./draw/textCommands";
import { tableCellCommand, tableCommand, tableEditCommand } from "./draw/tableCommands";
import { bomScheduleCommand, tableCsvCommand, tableUpdateCommand } from "./draw/scheduleCommands";
import { constraintBadgesCommand } from "./settings/constraintBadgesCommand";
import { mleaderStyleCommand } from "./annotate/mleaderStyleCommand";
import { spellCommand } from "./annotate/spellCommand";
import { toleranceCommand } from "./annotate/toleranceCommand";
import { sheetSetCommand } from "./layout/sheetSetCommand";
import { publishRedlineCommand } from "./layout/publishRedlineCommand";
import { importMarkupsCommand, pullRedlineCommand } from "./xref/redlineReviewCommands";
import { sequenceSyncCommand } from "./annotate/sequenceSyncCommand";
import { auditCommand } from "./file/auditCommand";
import { recoverCommand } from "./file/recoverCommand";
// DesignCenter is lazy-registered below.
import { eraseCommand } from "./modify/erase";
import { detachCommand } from "./modify/detachCommand";
import {
  autoConstrainCommand,
  dcAngleCommand,
  dcDistanceCommand,
  dcRadiusCommand,
  dimConstraintCommand,
  gcCoincidentCommand,
  gcEqualCommand,
  gcFixCommand,
  gcHorizontalCommand,
  gcParallelCommand,
  gcPerpendicularCommand,
  gcTangentCommand,
  gcVerticalCommand,
  geoConstraintCommand,
} from "./constraints/constraintCommands";
import { oopsCommand } from "./modify/oopsCommand";
import { propertiesCommand } from "./modify/propertiesCommand";
import {
  drawOrderCommand,
  bringToFrontCommand,
  sendToBackCommand,
} from "./modify/drawOrderCommand";
import { vportsCommand } from "./view/vportsCommand";
import { panCommand, regenCommand } from "./view/panRegenCommands";
import { menuBarCommand } from "./settings/menuBarCommand";
import { aliasCommand } from "./settings/aliasCommand";
import { keybindCommand } from "./settings/keybindCommand";
import { propertiesBarCommand } from "./settings/propertiesBarCommand";
import { copyHistoryCommand, historyCommand } from "./settings/historyCommands";
import {
  vcompactCommand,
  vdiffCommand,
  versionCommand,
  versionsCommand,
  vrestoreCommand,
} from "./version/versionCommands";
import {
  vbranchCommand,
  vbranchesCommand,
  vcheckoutCommand,
  vmergeCommand,
} from "./version/branchCommands";
import { shareCommand, unshareCommand } from "./version/shareCommands";
import { serverAuthCommand } from "./version/serverAuthCommand";
import { draftSpaceCommand } from "./version/draftSpaceCommand";
import { macroCommand, macroStopCommand } from "./settings/macroCommand";
import { workspaceCommand } from "./settings/workspaceCommand";
import { workspaceModeCommand } from "./view/workspaceModeCommand";
import { wsresetCommand } from "./settings/wsresetCommand";
import { ribbonToolsCommand } from "./settings/ribbonToolsCommand";
import { propertiesBarDockCommand, propertiesBarSizeCommand } from "./settings/propertiesBarDockCommand";
import { themeCommand } from "./settings/themeCommand";
import { ribbonDockCommand } from "./settings/ribbonDockCommand";
import { ribbonAlignCommand, ribbonIconsCommand } from "./settings/ribbonStyleCommands";
import { cubeHomeCommand } from "./settings/cubeHomeCommand";
import { orbitCommand } from "./view/orbitCommand";
import {
  apertureCommand,
  gridUnitCommand,
  polarAngCommand,
  snapUnitCommand,
} from "./settings/gridUnitCommands";
import { panelCommands } from "./view/panelCommands";
import {
  activityBarCommand,
  ribbonCommand, viewCubeCommand,
  toolbarCommand,
} from "./settings/chromeCommands";
// Transfer commands (import/importInto/export) are lazy-registered below.
import {
  currentColorCommand,
  currentLineweightCommand,
  currentLinetypeCommand,
  currentPlotStyleCommand,
} from "./layer/currentStyleCommands";
import { extendCommand, offsetCommand, trimCommand } from "./modify/trimCommands";
import { chamferCommand, filletCommand } from "./modify/filletCommands";
import { stretchCommand } from "./modify/stretchArrayCommands";
import { changeLayerCommand, layerCommand } from "./layer/layerCommands";
import { materialAssignCommand } from "./material/materialAssignCommand";
import { materialPresetCommand } from "./material/materialPresetCommand";
import { shaderGraphCommand } from "./material/shaderGraphCommand";
import {
  linetypeCommand,
  lineweightCommand,
  ltscaleCommand,
  plinegenCommand,
} from "./layer/styleCommands";
import {
  copyCommand,
  mirrorCommand,
  moveCommand,
  rotateCommand,
  scaleCommand,
} from "./modify/transformCommands";
import { redoCommand, undoCommand } from "./edit/undo";
import { newBimCommand, openCommand, saveAsCommand, saveCommand } from "./file/fileCommands";
// Heavy format import/export & converter commands are lazy-registered below.
import { packageCommand } from "./file/packageCommand";
import { zoomCommand, zoomExtentsCommand } from "./view/zoom";
import { ucsCommand, ucsIconCommand } from "./view/ucsCommand";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeDeleteCommand,
  nodeListCommand,
  nodePromoteCommand,
  nodeMoveCommand,
  nodeDisconnectCommand,
  nodeTextCommand,
  nodeComponentTextCommand,
  nodeBakeBimCommand,
  nodeParameterizeCommand,
  nodeWindowCommand,
  nodeSetCommand,
} from "./graph/nodeCommands";
import { nodePickCommand } from "./graph/nodePickCommands";
import { revcloudCommand } from "./draw/revcloudCommand";
import { sketchCommand } from "./draw/sketchCommand";
import { sketchMaxCommand } from "./settings/sketchMaxCommand";
import {
  layFreezeCommand,
  layIsoCommand,
  layOffCommand,
  layOnCommand,
} from "./layer/layerVisibility";
import { view3dCommand } from "./view/view3d";
import { corner3dCommand } from "./view/corner3dCommand";
import { boxCommand } from "./draw3d/boxCommand";
import { cylinderCommand } from "./draw3d/cylinderCommand";
import { coneCommand } from "./draw3d/coneCommand";
import { pyramidCommand } from "./draw3d/pyramidCommand";
import { wedgeCommand } from "./draw3d/wedgeCommand";
import { sphereCommand } from "./draw3d/sphereCommand";
import { torusCommand } from "./draw3d/torusCommand";
import { extrudeCommand } from "./draw3d/extrudeCommand";
import { revolveCommand } from "./draw3d/revolveCommand";
import { sweepCommand } from "./draw3d/sweepCommand";
import { loftCommand } from "./draw3d/loftCommand";
import { pressPullCommand } from "./draw3d/pressPullCommand";
// Surface, B-rep, and SubD commands are lazy-registered below so the NURBS &
// B-rep kernel stays out of the cold-boot bundle.
import { intersectCommand, subtractCommand, unionCommand } from "./draw3d/booleanCommands";
import { filletSolidCommand } from "./draw3d/filletCommand";
import { chamferSolidCommand } from "./draw3d/chamferCommand";
import { draftFaceCommand, shellCommand } from "./draw3d/shellDraftCommands";
// SubD commands are lazy-registered below.
import { featureTreeCommand } from "./draw3d/featureTreeCommand";
import {
  detailViewCommand,
  sectionViewCommand,
  viewBaseCommand,
  viewUpdateCommand,
} from "./draw3d/assocViewCommands";
import { spellCheckCommand } from "./settings/spellCheckCommand";
import { sectionCommand, sliceCommand } from "./draw3d/cutCommands";
import { flatshotCommand } from "./draw3d/flatshotCommand";
// Mesh, 3DM, DWG, and STEP export commands are lazy-registered below.
import { rotate3dCommand } from "./draw3d/rotate3dCommand";
import { solidEditCommand } from "./draw3d/solidEditCommand";
import { threeDRotateCommand } from "./draw3d/threeDRotateCommand";
import { alignCommand, move3dCommand } from "./draw3d/alignCommands";
import { sourceCloseCommand, sourceEditCommand } from "./draw3d/sourceEditCommands";
import { interfereCommand } from "./draw3d/interfereCommand";
import { arrayCommand } from "./modify/arrayCommand";
import { arrayEditCommand } from "./modify/arrayEditCommand";
import { quickSelectCommand, selectSimilarCommand } from "./modify/filterCommands";
import { selectCommand } from "./modify/selectCommand";
import { dxfVersionCommand } from "./settings/dxfVersionCommand";
import { filterCommand } from "./modify/filterCommand";
import { breakCommand, joinCommand, lengthenCommand } from "./modify/curveEditCommands";
import { matchPropCommand } from "./modify/matchPropCommand";
import { groupCommands } from "./group/groupCommands";
import { wblockCommand } from "./file/wblockCommand";
import { closeCommand } from "./file/closeCommand";
import {
  closeAllCommand,
  closeOthersCommand,
  copyPathCommand,
  revealCommand,
} from "./file/tabCommands";
import { quitCommand } from "./file/quitCommand";
import { leaderCommand } from "./annotate/dimCommands";
import { dimOverrideCommand } from "./annotate/dimOverrideCommand";
import { copyClipCommand, cutClipCommand, pasteBlockCommand, pasteClipCommand } from "./edit/clipboardCommands";
import { boundaryCommand } from "./draw/boundaryCommand";
import { regionCommand } from "./draw/regionCommand";
import { polygonCommand } from "./draw/polygonCommand";
import { renameCommand } from "./layer/renameCommand";
import { viewPresetCommand } from "./view/viewPreset";
import { planCommand } from "./view/planCommand";
import { hideCommand, visualStyleCommand } from "./view/visualStyleCommands";
import { iesLightCommand, lightingCommand, sectionBoxCommand } from "./view/lightingCommands";
import { modelDiffCommand } from "./view/modelDiffCommand";
import { renderCommand, rtBenchCommand } from "./view/renderCommand";
import { walkthroughCommand } from "./view/walkthroughCommand";
import { unitsCommand } from "./settings/unitsCommand";
import { viewTransitionCommand } from "./settings/viewTransitionCommand";
import { performanceModeCommand } from "./settings/performanceModeCommand";
import { severWarnCommand } from "./settings/severWarnCommand";
import { projModeCommand } from "./settings/projModeCommand";
import { osnapTypesCommand } from "./settings/osnapTypesCommand";
import { pdModeCommand, pdSizeCommand, pointCommand } from "./draw/pointCommands";
import { divideCommand, measureCommand } from "./draw/divideCommands";
import {
  areaCommand,
  distCommand,
  idCommand,
  listCommand,
  massPropCommand,
} from "./inquiry/inquiryCommands";
import { ifcBrowserCommand } from "./inquiry/ifcBrowserCommand";
// CAM commands are lazy-registered below to keep toolpath/DXF/nesting engines
// out of the cold-boot bundle.
import {
  cmdDockCommand,
  cmdFontCommand,
  cmdLinesCommand,
  cmdOpacityCommand,
  cmdSuggestCommand,
} from "./settings/commandLineCommands";
import { zoomSpeedCommand } from "./settings/zoomSpeedCommand";
import { workingFolderCommand } from "./settings/workingFolderCommand";
import { templatesFolderCommand } from "./settings/templatesFolderCommand";
import { materialsFolderCommand } from "./settings/materialsFolderCommand";
import { camPostCommand, camToolCommand } from "./settings/camSettingsCommands";
import { newFileCommand, saveTemplateCommand, templateCommand } from "./file/templateCommands";
import { newSystemCommand, systemPropsCommand } from "./file/systemCommands";
import { flexCommand, namedConfigCommand } from "./system/flexCommands";
import { flexTestCommand } from "./system/flexTestCommand";
import { paramCommand } from "./system/paramCommand";
import { refPlaneCommand } from "./system/refPlaneCommand";
import { openVersionCommand } from "./file/openVersionCommand";
import { draftingSettingsCommand, settingsCommand } from "./settings/settingsCommand";
import { helpCommands } from "./help/helpCommands";
import { helpReferenceCommand } from "./help/helpReference";
import { updateFieldCommand } from "./modify/updateFieldCommand";
import { fieldCommand } from "./annotate/fieldCommand";
import { updateCommands } from "./updates/updateCommands";
import { autosaveCommands } from "./settings/autosaveCommands";
import { blockEditCommands } from "./block/blockEditCommands";
import { settingsReloadCommand } from "./settings/settingsFileCommand";
import { elevCommand } from "./settings/elevCommand";
import { draftingToggleCommands } from "./settings/toggleCommands";
import { isoplaneCommand, isoplaneNextCommand } from "./settings/isoplaneCommand";
import { limitsCommand } from "./settings/limitsCommand";
import { blockCommand, explodeCommand, insertCommand, purgeCommand } from "./block/blockCommands";
import { attDefCommand, attEditCommand, attExtCommand } from "./block/attributeCommands";
import { componentEditCommand } from "./block/componentCommands";
import { componentParamCommand } from "./block/componentParamCommand";
import {
  blockAlignCommand,
  componentNewCommand,
  componentStateCommand,
} from "./block/stateCommands";
import { visretainCommand, xrefCommand } from "./xref/xrefCommands";
import { libraryCommand } from "./block/libraryCommands";
import { xclipCommand } from "./xref/xclipCommand";
import { underlayAttachCommand, underlayExtractCommand } from "./xref/underlayCommands";
import {
  gapToleranceCommand,
  hatchConstructionCommand,
  hatchCommand,
} from "./annotate/hatchCommand";
import { gradientCommand } from "./annotate/gradientCommand";
import { maskCommand } from "./annotate/maskCommand";
import { hatchEditCommand } from "./annotate/hatchEditCommand";
import { hatchImportCommand } from "./annotate/hatchImportCommand";
import { textMaskCommand } from "./annotate/textMaskCommand";
import {
  annoAllVisibleCommand,
  annoAutoScaleCommand,
  annoScaleCommand,
  annotativeCommand,
  objectScaleCommand,
} from "./annotate/annotativeCommands";
import {
  layoutCommand,
  mviewCommand,
  mspaceCommand,
  pspaceCommand,
  vpLockCommand,
  vpLayerCommand,
  vpClipCommand,
  vpViewCommand,
  vpScaleCommand,
} from "./layout/layoutCommands";
import { plotCommand } from "./layout/plotCommand";
import { plotPreviewCommand } from "./layout/plotPreviewCommand";
import { publishCommand } from "./layout/publishCommand";
import { pageSetupCommand } from "./layout/pageSetupCommand";
import { customPaperCommand } from "./layout/customPaperCommand";
import { plotStyleCommand } from "./layout/plotStyleCommand";
import { snapColorCommand } from "./settings/snapColorCommand";
import { gripColorCommand } from "./settings/gripColorCommand";
import { gripSizeCommand, gripStyleCommand, gripWidthCommand, snapSizeCommand } from "./settings/gripSizeCommands";
import { mcpBridgeCommand } from "./settings/mcpBridgeCommand";
import { pluginsCommand } from "./settings/pluginsCommand";
import { aiAccessCommand } from "./settings/aiAccessCommand";
import { aiKeyCommand } from "./settings/aiKeyCommand";
import { assistantCommand } from "./settings/assistantCommand";
import { languageCommand } from "./settings/languageCommand";
import { langPackCommand } from "./settings/langPackCommand";
import { unitSystemCommand } from "./settings/unitSystemCommand";
import { setupCommand } from "./settings/setupCommand";
import {
  centerLineCommand,
  centerMarkCommand,
  dimAlignedCommand,
  dimAngularCommand,
  dimArcCommand,
  dimDiameterCommand,
  dimJoggedCommand,
  dimLinearCommand,
  dimRadiusCommand,
  dimOrdinateCommand,
  qdimCommand,
  dimContinueCommand,
  dimBaselineCommand,
  dimStyleCommand,
} from "./annotate/dimCommands";

/**
 * ⚠ The registry INSTANCE lives in `registryCore.ts`; this file POPULATES it.
 * Re-exported so the seventy modules that `import { registry } from "./registry"`
 * keep working — and so that importing this file, which is what makes the table
 * non-empty, stays the ordinary thing to do.
 */
export { registry } from "./registryCore";


registry.register(lineCommand);
registry.register(polylineCommand);
registry.register(circleCommand);
registry.register(arcCommand);
registry.register(ellipseCommand);
registry.register(splineCommand);
registry.register(splineEditCommand);
registry.register(geoConstraintCommand);
registry.register(dimConstraintCommand);
registry.register(autoConstrainCommand);
registry.register(gcCoincidentCommand);
registry.register(gcHorizontalCommand);
registry.register(gcVerticalCommand);
registry.register(gcPerpendicularCommand);
registry.register(gcParallelCommand);
registry.register(gcTangentCommand);
registry.register(gcEqualCommand);
registry.register(gcFixCommand);
registry.register(dcDistanceCommand);
registry.register(dcRadiusCommand);
registry.register(dcAngleCommand);
registry.register(xlineCommand);
registry.register(rayCommand);
registry.register(rectangleCommand);
registry.register(textCommand);
registry.register(textEditCommand);
// §8.12's two. TABLE draws one and TABLEDIT is the typed route to everything the
// gestures do — §11.1 will not have an action that is only a gesture.
registry.register(tableCommand);
registry.register(tableEditCommand);
// The double-click's typed equivalent, on `MSPACE`'s terms: §11.1 will not have
// an action reachable only by a gesture, and the gesture RUNS this rather than
// being a second implementation beside it.
registry.register(tableCellCommand);
registry.register(styleCommand);
registry.register(eraseCommand);
// §4.5's OOPS sits immediately after ERASE, which is the command it restores
// from — the only placement that says what it is for without a sentence.
registry.register(oopsCommand);
// §17.4's way out of a generated-geometry refusal.
registry.register(detachCommand);
registry.register(moveCommand);
registry.register(copyCommand);
registry.register(rotateCommand);
registry.register(scaleCommand);
registry.register(mirrorCommand);
registry.register(trimCommand);
registry.register(extendCommand);
registry.register(offsetCommand);
registry.register(filletCommand);
registry.register(chamferCommand);
registry.register(stretchCommand);
registry.register(layerCommand);
registry.register(changeLayerCommand);
registry.register(materialAssignCommand);
registry.register(materialPresetCommand);
registry.register(shaderGraphCommand);
registry.register(linetypeCommand);
registry.register(lineweightCommand);
registry.register(ltscaleCommand);
registry.register(plinegenCommand);
registry.register(undoCommand);
registry.register(redoCommand);
registry.register(saveCommand);
registry.register(saveAsCommand);
registry.register(openCommand);
registry.register(
  lazyCommand(
    { id: "file.dxfout", title: "DXF Export", aliases: ["dxfout", "dxfexport"] },
    () => import("./file/dxfCommands").then((m) => m.dxfOutCommand),
  ),
);
registry.register(packageCommand);
registry.register(
  lazyCommand(
    { id: "file.dxfin", title: "DXF Import", aliases: ["dxfin", "dxfimport"] },
    () => import("./file/dxfCommands").then((m) => m.dxfInCommand),
  ),
);
// §13.2's SVG reader. No dependency and no writer: the table's question is
// whether Draft can HOLD what the format carries, and for SVG that is almost yes.
registry.register(
  lazyCommand(
    { id: "file.svgin", title: "SVG Import", aliases: ["svgin", "svgimport"] },
    () => import("./file/svgCommands").then((m) => m.svgInCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.pdfimport", title: "PDF Import", aliases: ["pdfimport", "pdfin"] },
    () => import("./file/pdfImportCommand").then((m) => m.pdfImportCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.stepin", title: "STEP Import", aliases: ["stepin", "stepimport"] },
    () => import("./file/stepCommands").then((m) => m.stepInCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.dwgin", title: "DWG Import", aliases: ["dwgin", "dwgimport"] },
    () => import("./file/convertCommands").then((m) => m.dwgInCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.identify", title: "Identify File", aliases: ["identify", "fileinfo"] },
    () => import("./file/convertCommands").then((m) => m.identifyCommand),
  ),
);
registry.register(zoomCommand);
registry.register(zoomExtentsCommand);
registry.register(ucsCommand);
// §17.7's gestures, one id each — see `nodeCommands.ts` for why not one command.
registry.register(nodeAddCommand);
registry.register(nodeConnectCommand);
registry.register(nodeSetCommand);
registry.register(nodeDeleteCommand);
registry.register(nodeListCommand);
registry.register(nodePromoteCommand);
registry.register(nodeMoveCommand);
registry.register(nodeDisconnectCommand);
registry.register(nodePickCommand);
registry.register(layOffCommand);
registry.register(layOnCommand);
registry.register(layIsoCommand);
registry.register(layFreezeCommand);
registry.register(cutClipCommand);
registry.register(pasteBlockCommand);
registry.register(revcloudCommand);
registry.register(sketchCommand);
registry.register(sketchMaxCommand);
registry.register(nodeTextCommand);
registry.register(nodeComponentTextCommand);
registry.register(nodeBakeBimCommand);
registry.register(nodeParameterizeCommand);
registry.register(nodeWindowCommand);
registry.register(componentEditCommand);
registry.register(componentStateCommand);
registry.register(blockAlignCommand);
registry.register(componentNewCommand);
registry.register(componentParamCommand);
registry.register(ucsIconCommand);
registry.register(view3dCommand);
registry.register(corner3dCommand);
registry.register(viewPresetCommand);
registry.register(planCommand);
registry.register(visualStyleCommand);
registry.register(lightingCommand);
registry.register(sectionBoxCommand);
registry.register(iesLightCommand);
registry.register(modelDiffCommand);
registry.register(renderCommand);
registry.register(rtBenchCommand);
registry.register(walkthroughCommand);
registry.register(hideCommand);
registry.register(boxCommand);
registry.register(cylinderCommand);
registry.register(coneCommand);
registry.register(pyramidCommand);
registry.register(wedgeCommand);
registry.register(sphereCommand);
registry.register(torusCommand);
registry.register(extrudeCommand);
registry.register(revolveCommand);
registry.register(sweepCommand);
registry.register(loftCommand);
registry.register(pressPullCommand);
registry.register(
  lazyCommand(
    { id: "draw3d.surfextrude", title: "Surface Extrude", aliases: ["surfextrude", "sextrude"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfExtrudeCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfrevolve", title: "Surface Revolve", aliases: ["surfrevolve", "srevolve"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfRevolveCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfloft", title: "Surface Loft", aliases: ["surfloft", "sloft"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfLoftCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfloftguide", title: "Guided Surface Loft", aliases: ["surfloftguide", "loftguide", "sloftguide"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfLoftGuidedCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfsweep", title: "Surface Sweep", aliases: ["surfsweep", "ssweep"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfSweepCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfpatch", title: "Surface Patch", aliases: ["surfpatch", "spatch", "coons"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfPatchCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfoffset", title: "Surface Offset", aliases: ["surfoffset", "soffset"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfOffsetCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.thicken", title: "Thicken", aliases: ["thicken"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.thickenCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfsculpt", title: "Surface Sculpt", aliases: ["surfsculpt", "stitch"] },
    () => import("./draw3d/surfaceCommands").then((m) => m.surfSculptCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfintersect", title: "Surface Intersect", aliases: ["surfintersect", "sintersect"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfIntersectCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surftrim", title: "Surface Trim", aliases: ["surftrim", "strim"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfTrimCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfsplit", title: "Surface Split", aliases: ["surfsplit", "ssplit"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfSplitCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfnetwork", title: "Surface Network", aliases: ["surfnetwork", "snetwork", "gordon"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfNetworkCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfcvedit", title: "Surface CV Edit", aliases: ["surfcvedit", "scvedit"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfCvEditCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfrebuild", title: "Surface Rebuild", aliases: ["surfrebuild", "srebuild"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfRebuildCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfextractiso", title: "Extract Isocurve", aliases: ["surfextractiso", "sextractiso"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfExtractIsoCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfuntrim", title: "Surface Untrim", aliases: ["surfuntrim", "suntrim"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfUntrimCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.surfblend", title: "Surface Blend", aliases: ["surfblend", "sblend"] },
    () => import("./draw3d/brepCommands").then((m) => m.surfBlendCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.subdbox", title: "SubD Box", aliases: ["subdbox", "subd"] },
    () => import("./draw3d/subdCommands").then((m) => m.subdBoxCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.subdedit", title: "SubD Edit", aliases: ["subdedit", "subdcage"] },
    () => import("./draw3d/subdCommands").then((m) => m.subdEditCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.subdtonurbs", title: "SubD to NURBS", aliases: ["subdtonurbs", "tonurbs"] },
    () => import("./draw3d/subdCommands").then((m) => m.subdToNurbsCommand),
  ),
);
registry.register(unionCommand);
registry.register(filletSolidCommand);
registry.register(chamferSolidCommand);
registry.register(shellCommand);
registry.register(draftFaceCommand);
registry.register(spellCheckCommand);
registry.register(subtractCommand);
registry.register(intersectCommand);
registry.register(sliceCommand);
registry.register(sectionCommand);
registry.register(flatshotCommand);
registry.register(viewBaseCommand);
registry.register(sectionViewCommand);
registry.register(detailViewCommand);
registry.register(viewUpdateCommand);
registry.register(
  lazyCommand(
    { id: "file.stlout", title: "STL Export", aliases: ["stlout", "stl"] },
    () => import("./file/meshCommands").then((m) => m.stlOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.objout", title: "OBJ Export", aliases: ["objout", "obj"] },
    () => import("./file/meshCommands").then((m) => m.objOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.plyout", title: "PLY Export", aliases: ["plyout", "ply"] },
    () => import("./file/meshCommands").then((m) => m.plyOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.usdout", title: "USD Export", aliases: ["usdout", "usdexport", "usda"] },
    () => import("./file/meshCommands").then((m) => m.usdOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.webPresent", title: "Export Interactive HTML Deck", aliases: ["webexport", "present", "clientdeck"] },
    () => import("./file/webPresentCommand").then((m) => m.webPresentCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.siteImport", title: "Import Site Context (GeoJSON / XYZ)", aliases: ["siteimport", "geojsonin", "osmin"] },
    () => import("./file/siteImportCommand").then((m) => m.siteImportCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "draw3d.scatter", title: "Scatter 3D", aliases: ["scatter3d", "entourage", "scatter"] },
    () => import("./draw3d/scatterCommand").then((m) => m.scatter3dCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "view.sightline", title: "Sightline & Isovist", aliases: ["sightline", "isovist", "cvalue"] },
    () => import("./view/sightlineCommand").then((m) => m.sightlineCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "view.groundStyle", title: "Site Ground Style", aliases: ["groundstyle", "siteground"] },
    () => import("./view/groundStyleCommand").then((m) => m.groundStyleCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "view.surfaceProbe", title: "3D Surface Probe", aliases: ["probe3d", "luxprobe", "daylightprobe"] },
    () => import("./view/surfaceProbeCommand").then((m) => m.surfaceProbeCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "tools.sceneAudit", title: "Scene Health Audit", aliases: ["sceneaudit", "visualcritic", "fixscene"] },
    () => import("./inquiry/sceneAuditCommand").then((m) => m.sceneAuditCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.glbout", title: "GLB Export", aliases: ["glbout", "gltfout", "glb"] },
    () => import("./file/meshCommands").then((m) => m.glbOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.satout", title: "ACIS SAT Export", aliases: ["satout", "sat"] },
    () => import("./file/meshCommands").then((m) => m.satOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.igesout", title: "IGES Export", aliases: ["igesout", "iges", "igs"] },
    () => import("./file/meshCommands").then((m) => m.igesOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.threemfout", title: "3MF Export", aliases: ["3mfout", "3mf"] },
    () => import("./file/meshCommands").then((m) => m.threeMfOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.threedmout", title: "3DM Export", aliases: ["3dmout", "3dm"] },
    () => import("./file/threeDmCommands").then((m) => m.threeDmOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.dwgout", title: "DWG Export", aliases: ["dwgout", "dwgexport"] },
    () => import("./file/dwgOutCommand").then((m) => m.dwgOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.stepout", title: "STEP Export", aliases: ["stepout", "stpout", "stepexport"] },
    () => import("./file/stepOutCommand").then((m) => m.stepOutCommand),
  ),
);
registry.register(rotate3dCommand);
registry.register(solidEditCommand);
registry.register(threeDRotateCommand);
registry.register(alignCommand);
registry.register(move3dCommand);
registry.register(sourceEditCommand);
registry.register(sourceCloseCommand);
registry.register(featureTreeCommand);
registry.register(interfereCommand);
registry.register(arrayCommand);
registry.register(arrayEditCommand);
registry.register(selectCommand);
registry.register(dxfVersionCommand);
registry.register(selectSimilarCommand);
registry.register(quickSelectCommand);
registry.register(distCommand);
registry.register(areaCommand);
registry.register(copyClipCommand);
registry.register(pasteClipCommand);
registry.register(idCommand);
registry.register(listCommand);
registry.register(massPropCommand);
registry.register(ifcBrowserCommand);
registry.register(
  lazyCommand(
    { id: "cam.profilecheck", title: "Profile Check", aliases: ["profilecheck"] },
    () => import("./cam/profileCheckCommand").then((m) => m.profileCheckCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.profileout", title: "Profile Export", aliases: ["profileout"] },
    () => import("./cam/profileOutCommand").then((m) => m.profileOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.profilesvg", title: "Profile SVG Export", aliases: ["profilesvg"] },
    () => import("./cam/profileOutCommand").then((m) => m.profileSvgCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.gcodeout", title: "G-Code Export", aliases: ["gcodeout", "gcode", "cncout"] },
    () => import("./cam/gcodeOutCommand").then((m) => m.gcodeOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.pocketout", title: "Pocket G-Code Export", aliases: ["pocketout", "pocket"] },
    () => import("./cam/pocketOutCommand").then((m) => m.pocketOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.drillout", title: "Drill G-Code Export", aliases: ["drillout", "drill", "peckdrill"] },
    () => import("./cam/drillOutCommand").then((m) => m.drillOutCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.preview", title: "CAM Toolpath Preview", aliases: ["campreview", "toolpathpreview"] },
    () => import("./cam/camPreviewCommand").then((m) => m.camPreviewCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.nest2d", title: "Nest 2D Parts", aliases: ["nest2d", "sheetnest"] },
    () => import("./cam/nest2dCommand").then((m) => m.nest2dCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "cam.textoutline", title: "Text to Outlines", aliases: ["txtoutline", "textoutline", "txtexp"] },
    () => import("./cam/textOutlineCommand").then((m) => m.textOutlineCommand),
  ),
);
registry.register(filterCommand);
registry.register(breakCommand);
registry.register(joinCommand);
registry.register(lengthenCommand);
registry.register(matchPropCommand);
// §7.7's four: GROUP, UNGROUP, GROUPEDIT and PICKSTYLE. A refusal leaving §15's
// list has never meant one new command, and this is the first one where it shows.
for (const c of groupCommands) registry.register(c);
// §7.8, and it is a BLOCK command rather than a file one by its id: what a
// drafter is doing is extracting part of the drawing, and the file is where it
// lands rather than what the command is about.
registry.register(wblockCommand);
// The way out of the unsaved-close refusal, so the veto is not a trap.
registry.register(closeCommand);
registry.register(closeOthersCommand);
registry.register(closeAllCommand);
registry.register(copyPathCommand);
registry.register(revealCommand);
// The way out of the WINDOW-close refusal, for the same reason CLOSE exists.
registry.register(quitCommand);
// §8.11, and the LAST of §15's twelve refusals: `unbuilt.ts` is deleted.
registry.register(leaderCommand);
registry.register(boundaryCommand);
registry.register(regionCommand);
registry.register(polygonCommand);
registry.register(renameCommand);
registry.register(unitsCommand);
registry.register(viewTransitionCommand);
registry.register(performanceModeCommand);
registry.register(settingsCommand);
registry.register(camPostCommand);
registry.register(camToolCommand);
registry.register(mcpBridgeCommand);
registry.register(pluginsCommand);
registry.register(aiAccessCommand);
registry.register(aiKeyCommand);
registry.register(assistantCommand);
for (const c of helpCommands) registry.register(c);
registry.register(helpReferenceCommand);
registry.register(updateFieldCommand);
registry.register(fieldCommand);
for (const c of updateCommands) registry.register(c);
// §13.3 — recovery copies: AUTOSAVE and SAVETIME, each a settings row too.
for (const c of autosaveCommands) registry.register(c);
for (const c of blockEditCommands) registry.register(c);
// §2.3's ISOMETRIC drafting, as one command: naming a plane turns the style on,
// `Off` returns to the square lattice. Two commands would make "isometric but no
// plane" an expressible state that means nothing.
registry.register(isoplaneCommand);
// F5's no-prompt CYCLE. Separate because a function key must not open a prompt —
// `toggleCommands.test.ts` is the gate that says so.
registry.register(isoplaneNextCommand);
// §2.3's GRID LIMITS — confine the lattice to a rectangle. The LATTICE only: the
// axes say where the frame's origin is, and one stopping at a site boundary
// would say the frame stops there. ⚠ Not §2.2's zoom "Limits", which is not a
// command; and it does not refuse picks outside the rectangle, which is
// the conventional separate LIMCHECK.
registry.register(limitsCommand);
registry.register(draftingSettingsCommand);
registry.register(settingsReloadCommand);
registry.register(textSizeCommand);
registry.register(cmdLinesCommand);
registry.register(cmdSuggestCommand);
registry.register(cmdDockCommand);
registry.register(cmdOpacityCommand);
registry.register(cmdFontCommand);
registry.register(zoomSpeedCommand);
registry.register(workingFolderCommand);
registry.register(templatesFolderCommand);
registry.register(materialsFolderCommand);
registry.register(newFileCommand);
registry.register(openVersionCommand);
registry.register(saveTemplateCommand);
registry.register(templateCommand);
// The `.amsys` document kind (*System Definition Spec* §2).
registry.register(newSystemCommand);
registry.register(newBimCommand);
registry.register(systemPropsCommand);
// §3.3's flex and §6's harness (*System Definition Spec*), and §8's PARAM
// (Add and Remove only — see its header).
registry.register(paramCommand);
registry.register(refPlaneCommand);
registry.register(flexCommand);
registry.register(namedConfigCommand);
registry.register(flexTestCommand);
registry.register(severWarnCommand);
registry.register(projModeCommand);
registry.register(osnapTypesCommand);
registry.register(pointCommand);
registry.register(divideCommand);
registry.register(measureCommand);
registry.register(pdModeCommand);
registry.register(pdSizeCommand);
registry.register(elevCommand);
// §2.3/§2.4/§2.5's drafting aids. Registered from a table rather than one line
// each, because they ARE a table (plan.md §3.12) and the status bar and the
// F-key handler read the same one.
for (const def of draftingToggleCommands) registry.register(def);
registry.register(dimLinearCommand);
registry.register(dimAlignedCommand);
registry.register(dimAngularCommand);
registry.register(dimArcCommand);
registry.register(dimJoggedCommand);
registry.register(dimRadiusCommand);
registry.register(centerMarkCommand);
registry.register(centerLineCommand);
registry.register(dimDiameterCommand);
registry.register(dimOrdinateCommand);
registry.register(qdimCommand);
registry.register(dimContinueCommand);
registry.register(dimBaselineCommand);
registry.register(dimStyleCommand);
registry.register(dimOverrideCommand);
registry.register(blockCommand);
registry.register(insertCommand);
registry.register(attDefCommand);
registry.register(attEditCommand);
registry.register(attExtCommand);
registry.register(purgeCommand);
registry.register(explodeCommand);
registry.register(xrefCommand);
registry.register(xclipCommand);
registry.register(visretainCommand);
registry.register(underlayAttachCommand);
registry.register(underlayExtractCommand);
registry.register(libraryCommand);
registry.register(hatchCommand);
registry.register(gradientCommand);
registry.register(maskCommand);
registry.register(hatchEditCommand);
registry.register(hatchImportCommand);
registry.register(gapToleranceCommand);
registry.register(hatchConstructionCommand);
registry.register(textMaskCommand);
registry.register(annoScaleCommand);
registry.register(annotativeCommand);
registry.register(objectScaleCommand);
registry.register(annoAllVisibleCommand);
registry.register(annoAutoScaleCommand);
registry.register(layoutCommand);
registry.register(mviewCommand);
registry.register(mspaceCommand);
registry.register(pspaceCommand);
registry.register(vpScaleCommand);
registry.register(vpLockCommand);
registry.register(vpLayerCommand);
registry.register(vpClipCommand);
registry.register(vpViewCommand);
registry.register(plotCommand);
// §14 gap 4's VISUAL half: the sheet painted through the plotter's own
// decisions. `PLOT Preview` opens the same modal — this is the typed door to it
// for a drafter who does not want to answer the ink question first.
registry.register(plotPreviewCommand);
// PUBLISH (added 2026-10-06) — a saved LIST of sheets from one drawing or
// several, issued to one PDF, a PDF per sheet, or a printer. It was an alias
// of PLOT until then, which promised a batch PLOT does not do.
registry.register(publishCommand);
// §9's PAGE SETUP — a sheet's paper size and orientation. ⚠ `Layout.paper` was a
// ONE-WAY DOOR before this: set at `LAYOUT New` and mutable nowhere, so changing
// sheet size meant deleting the layout and rebuilding it. Portrait was
// unreachable altogether, every preset being stored landscape.
registry.register(pageSetupCommand);
registry.register(customPaperCommand);
registry.register(plotStyleCommand);
registry.register(propertiesCommand);
registry.register(drawOrderCommand);
registry.register(bringToFrontCommand);
registry.register(sendToBackCommand);
registry.register(vportsCommand);
registry.register(panCommand);
registry.register(regenCommand);
registry.register(menuBarCommand);
registry.register(aliasCommand);
registry.register(keybindCommand);
registry.register(
  lazyCommand(
    { id: "file.import", title: "Import", aliases: ["import"] },
    () => import("./file/transferCommands").then((m) => m.importCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.importInto", title: "Import into Drawing", aliases: ["importinto"] },
    () => import("./file/transferCommands").then((m) => m.importIntoCommand),
  ),
);
registry.register(
  lazyCommand(
    { id: "file.export", title: "Export", aliases: ["export"] },
    () => import("./file/transferCommands").then((m) => m.exportCommand),
  ),
);
registry.register(currentColorCommand);
registry.register(currentLinetypeCommand);
registry.register(currentLineweightCommand);
registry.register(currentPlotStyleCommand);
registry.register(propertiesBarCommand);
registry.register(copyHistoryCommand);
registry.register(historyCommand);
registry.register(macroCommand);
registry.register(macroStopCommand);
registry.register(ribbonCommand);
registry.register(viewCubeCommand);
registry.register(toolbarCommand);
registry.register(activityBarCommand);
registry.register(workspaceCommand);
registry.register(workspaceModeCommand);
registry.register(wsresetCommand);
registry.register(ribbonToolsCommand);
registry.register(ribbonDockCommand);
registry.register(propertiesBarDockCommand);
// fix/125: the drafter's theme — Settings ▸ Interface ▸ Theme's typed door.
registry.register(themeCommand);
registry.register(propertiesBarSizeCommand);
registry.register(ribbonIconsCommand);
registry.register(ribbonAlignCommand);
registry.register(cubeHomeCommand);
registry.register(orbitCommand);
registry.register(gridUnitCommand);
registry.register(snapUnitCommand);
registry.register(apertureCommand);
registry.register(snapColorCommand);
registry.register(snapSizeCommand);
registry.register(gripColorCommand);
registry.register(gripSizeCommand);
registry.register(gripStyleCommand);
registry.register(gripWidthCommand);
registry.register(languageCommand);
registry.register(langPackCommand);
registry.register(unitSystemCommand);
registry.register(setupCommand);
registry.register(polarAngCommand);
// §11.4's panels, from the inventory rather than one line each — a hand-written
// list beside a table is how a panel ends up in one and not the other.
// §18's four. Registered together because they are one feature and a drafter who
// finds VERSION expects VERSIONS to exist beside it (§11.1).
registry.register(versionCommand);
registry.register(versionsCommand);
registry.register(vdiffCommand);
registry.register(vrestoreCommand);
registry.register(vcompactCommand);
// §18.2's branches and §18.3's merge, beside them for the same reason: a drafter who
// finds VBRANCH expects VBRANCHES and VMERGE next to it (§11.1).
registry.register(vbranchCommand);
registry.register(vbranchesCommand);
registry.register(vcheckoutCommand);
registry.register(vmergeCommand);
// §18.5's live session. Beside the rest of §18 because a shared drawing is a thing
// you do to the document's history, and a drafter who finds VMERGE will look here.
registry.register(shareCommand);
registry.register(unshareCommand);
registry.register(draftSpaceCommand);
registry.register(serverAuthCommand);
registry.register(bomScheduleCommand);
registry.register(tableCsvCommand);
registry.register(tableUpdateCommand);
registry.register(constraintBadgesCommand);
registry.register(mleaderStyleCommand);
registry.register(sheetSetCommand);
registry.register(auditCommand);
registry.register(recoverCommand);
registry.register(
  lazyCommand(
    { id: "block.designcenter", title: "DesignCenter", aliases: ["designcenter", "adcenter", "adc"] },
    () => import("./block/designCenterCommand").then((m) => m.designCenterCommand),
  ),
);
registry.register(spellCommand);
registry.register(toleranceCommand);
registry.register(publishRedlineCommand);
registry.register(pullRedlineCommand);
registry.register(importMarkupsCommand);
registry.register(sequenceSyncCommand);

for (const def of panelCommands) registry.register(def);
for (const def of BIM_COMMAND_STUBS) registry.register(def);
