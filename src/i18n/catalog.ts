/**
 * The string catalogue — one place a piece of user-facing text lives.
 *
 * ⚠⚠ **This is groundwork, and it is DELIBERATELY INCOMPLETE.** What was asked
 * for is full multi-language support (2026-08-20), knowing it is days of work rather
 * than hours. What is here is the seam and a first migrated slice; the rest of
 * the app still holds its strings inline. `drafterFacingCensus.test.ts` is what stops
 * that being an excuse — its `UNCOUNTED_CEILING` may only fall.
 *
 * ⚠ This named *i18nRatchet.test.ts* until 2026-08-28 — **unbackticked on
 * purpose: a dead name mentioned as HISTORY is not a reference, and
 * `testRefsResolve.test.ts` would rightly refuse it if it were.** No such file
 * has ever
 * existed**; the ratchet idea landed as the census plus
 * `settingsKeyRatchet.test.ts`. Found by a sweep for backticked TEST names
 * that do not resolve — see `testRefsResolve.test.ts`.
 *
 * ## The rules this is built on
 *
 * ⚠ **The canonical spelling is US** (ruled 2026-08-20), so
 * `en-US` needs no override file and is the fallback for every key. British is
 * an overlay in `locales/en-GB.ts`.
 *
 * ⚠⚠ **TYPED COMMAND NAMES AND ALIASES ARE NOT TRANSLATED, and that is a
 * decision.** They are the app's API: scripts, keyboard muscle memory and every
 * `plan.md` example depend on `LINE` being `LINE`. Some CAD programs do
 * localise command names and have to carry an underscore escape (`_LINE`) so
 * scripts keep working — a complication with no upside here. **What IS
 * translated is everything the app SAYS.**
 *
 * ⚠ **Input stays permissive in every language.** A prompt rendered in British
 * still accepts the US spelling and vice versa, because a toggle that changes
 * what is displayed but not what is accepted is a toggle that lies. Aliases
 * already work this way — `currentColorCommand` takes `color`, `colour`,
 * `cecolor` and `cecolour`.
 */

/**
 * Every key, with its canonical (US English) text.
 *
 * ⚠ A flat map with dotted keys rather than nested objects: the ratchet test and
 * the unused-key check both want to enumerate, and one path syntax beats a tree
 * walk. The prefix before the first dot is the owning area.
 */
export const CATALOG = {
  /* ── Object snap ─────────────────────────────────────────────────────── */
  /* ── §17's node graph ─────────────────────────────────────────────────── */
  "balign.prompt.on": "Align \"{name}\" to what it is placed against?",
  "balign.refuse.selectOne": "Select one block reference first.",
  "balign.echo.on": "\"{name}\" will turn to lie along what it is placed against. Insertions from now on.",
  "balign.echo.off": "\"{name}\" no longer aligns. Insertions from now on.",
  "balign.echo.alreadyOn": "\"{name}\" already aligns.",
  "balign.echo.alreadyOff": "\"{name}\" already does not align.",
  "cmd.block.balign.title": "Block Align",
  "compnew.prompt.name": "Name for the new component",
  "compnew.echo.made": "\"{name}\" is open. Build its graph, then BCLOSE and INSERT it.",
  "cmd.block.compnew.title": "Component New",
  "compstate.prompt.pick": "Component state",
  "compstate.prompt.name": "Name for this state",
  "compstate.prompt.newName": "New name",
  "compstate.prompt.delete": "State to delete",
  "compstate.prompt.rename": "State to rename",
  "compstate.validate.needsName": "A state needs a name.",
  "compstate.refuse.noSuchState": "\"{name}\" is not a state of this component.",
  "compstate.refuse.none": "\"{name}\" has no saved states — COMPSTATE Save makes one.",
  "compstate.echo.set": "{component} is now \"{name}\".",
  "compstate.echo.saved.one": "Saved \"{name}\" on {component} — {count} parameter.",
  "compstate.echo.saved.other": "Saved \"{name}\" on {component} — {count} parameters.",
  "compstate.echo.deleted": "Deleted the state \"{name}\".",
  "compstate.echo.renamed": "\"{from}\" is now \"{to}\".",
  "cmd.block.compstate.title": "Component State",
  "component.prompt.value": "{name} <{current}>",
  "component.prompt.text": "{name} <{current}>",
  "component.prompt.yesNo": "{name} <{current}>",
  "component.refuse.selectOne": "Select one component reference first.",
  "component.refuse.notComponent": "\"{name}\" is an ordinary block — it has no parameters to change.",
  "component.echo.set.one": "{name}: {pairs}",
  "component.echo.set.other": "{name}: {pairs}",
  "cmd.block.compedit.title": "Component Edit",
  "component.param.unnamed": "{drives} ({node})",
  "component.validate.between": "{name} must be from {min} to {max}.",
  "component.validate.atLeast": "{name} must be at least {min}.",
  "component.validate.atMost": "{name} must be at most {max}.",
  "component.validate.whole": "{name} must be a whole number.",
  "component.validate.angle": "{name} needs an angle, such as 45, 45d30' or 0.785r.",
  "component.refuse.noneExposed": "\"{name}\" shows none of its parameters — COMPPARAM Show exposes one.",
  "component.echo.derived": "{name} is {value}, set by its formula: {formula}",
  "component.refuse.allDerived": "Every parameter \"{name}\" shows is set by a formula — COMPPARAM Formula Clear makes one typeable.",
  "cmd.block.compparam.title": "Component Parameter",
  "compparam.echo.row.shown": "{label} — {id} = {value}",
  "compparam.echo.row.shownRange": "{label} — {id} = {value}, {range}",
  "compparam.echo.row.hidden": "{label} — {id} = {value} (hidden)",
  "compparam.echo.row.hiddenRange": "{label} — {id} = {value}, {range} (hidden)",
  "compparam.range.both": "from {min} to {max}",
  "compparam.range.min": "at least {min}",
  "compparam.range.max": "at most {max}",
  "compparam.prompt.which": "Parameter, by its name or id",
  "compparam.validate.unknown": "\"{text}\" is not a parameter of {name}.",
  "compparam.prompt.action": "Change {label}",
  "compparam.prompt.name": "Name for {id}",
  "compparam.prompt.nameCurrent": "Name for {id} <{current}>",
  "compparam.validate.needsName": "A name cannot be empty — Reset takes a name away.",
  "compparam.validate.nameTaken": "\"{name}\" already names another parameter of this component.",
  "compparam.prompt.min": "Smallest value",
  "compparam.prompt.minCurrent": "Smallest value <{current}>",
  "compparam.prompt.max": "Largest value",
  "compparam.prompt.maxCurrent": "Largest value <{current}>",
  "compparam.validate.minAboveDefault": "The smallest value cannot be above the default, {value}.",
  "compparam.validate.maxBelowDefault": "The largest value cannot be below the default, {value}.",
  "compparam.echo.named": "{id} is now shown as \"{name}\".",
  "compparam.echo.shown": "{label} is shown — INSERT, COMPEDIT and Properties ask for it.",
  "compparam.echo.hidden": "{label} is hidden. Instances keep the values they have.",
  "compparam.echo.alreadyShown": "{label} is already shown.",
  "compparam.echo.alreadyHidden": "{label} is already hidden.",
  "compparam.echo.ranged": "{label}: {range}.",
  "compparam.echo.unranged": "{label} has no range now.",
  "compparam.echo.reset.shown": "{label} has no name, kind or range, and is shown because it is a number.",
  "compparam.echo.reset.hidden": "{label} has no name, kind or range, and is hidden because it is not a number.",
  /* `.amsys` §3.1 — an AUTHORED parameter list: COMPPARAM Add, Remove, Kind.
     Add, Remove, Kind, Number, Length, Angle, Integer, Yes and No are TYPED
     keywords and stay canonical in every language. */
  "compparam.echo.explicit": "\"{name}\" declares its own parameters: BCLOSE adds none, and COMPPARAM Add declares a node input.",
  "compparam.echo.candidate": "{label} — {id} = {value}",
  "compparam.echo.nothingToAdd": "Every node input of \"{name}\" is already a parameter.",
  "compparam.prompt.input": "Node input to declare",
  "compparam.validate.notInput": "\"{text}\" is not a node input of {name} that is not already a parameter.",
  "compparam.prompt.kind": "Kind of {label} <{current}>",
  "compparam.validate.kind": "Answer Number, Length, Angle or Integer.",
  "compparam.prompt.addName": "Name for {id}, or Enter for none",
  "compparam.prompt.addRange": "Limit {label} to a range? <{current}>",
  "compparam.validate.yesNo": "Answer Yes or No.",
  "compparam.validate.nameIsKeyword": "\"{name}\" would be read as Add when this command asks for a parameter — choose another name.",
  "compparam.echo.added": "{label} ({id}) is now a parameter of \"{name}\": {kind}, {value} by default.",
  "compparam.echo.kindSet": "{label} is now {kind}.",
  "compparam.echo.alreadyKind": "{label} is already {kind}.",
  "compparam.refuse.notWhole": "{label} is {value} by default, which is not a whole number, so it cannot be an integer.",
  "compparam.echo.removed": "{label} is no longer a parameter of \"{name}\". BCLOSE will not declare it again; COMPPARAM Add can.",
  "compparam.kind.number": "a number",
  "compparam.kind.length": "a length",
  "compparam.kind.angle": "an angle",
  "compparam.kind.integer": "an integer",
  "compparam.kind.text": "text",
  "compparam.kind.yesNo": "a Yes/No",
  "compparam.echo.noConsumer.one": "Warning: nothing reads {names} — no wire and no formula uses it. That is usually a leftover.",
  "compparam.echo.noConsumer.other": "Warning: nothing reads {count} parameters — no wire and no formula uses them: {names}. Those are usually leftovers.",
  "compparam.echo.formulaRow": "{label} is set by the formula {formula}.",
  "compparam.echo.formulaBroken": "{label} stays at {value} because its formula does not work: {why}",
  "compparam.formula.syntax": "That is not a formula Draft can read — use numbers, parameter names, + - * / and brackets, and [Door width] for a name with spaces.",
  "compparam.formula.unknown": "\"{name}\" is not a parameter of {component}.",
  "compparam.formula.notNumber": "{name} is not a number, so a formula cannot use it.",
  "compparam.formula.marks": "Feet and inch marks belong only in a length's formula.",
  "compparam.formula.cycle": "That formula goes round in a circle: {cycle}.",
  "compparam.prompt.formula": "Formula for {label}",
  "compparam.prompt.formulaCurrent": "Formula for {label} <{current}>",
  "compparam.echo.alreadyFormula": "{label} is already set by {formula}.",
  "compparam.echo.formulaSet": "{label} = {formula} — {value} at the defaults. INSERT, COMPEDIT, Properties and grips no longer set it.",
  "compparam.echo.formulaOverrides.one": "{count} placed \"{name}\" had its own value for {label}; its formula sets it now. UNDO brings it back.",
  "compparam.echo.formulaOverrides.other": "{count} placed \"{name}\" components had their own values for {label}; its formula sets them now. UNDO brings them back.",
  "compparam.echo.noFormula": "{label} has no formula.",
  "compparam.echo.formulaCleared": "{label} has no formula now and keeps {value} as its default — INSERT, COMPEDIT, Properties and grips set it again.",
  "compparam.refuse.kindMarks": "{label}'s formula uses feet and inch marks, which only a length's formula may — change the formula first.",
  "compparam.refuse.readByFormula": "{label} is read by the formula of {readers} — change or clear that formula first.",
  "corner3d.menu.graphWindow": "Node graph window",
  "corner3d.menu.graph": "Node graph",
  "corner3d.button.graph": "GRAPH",
  "graphText.prompt.text": "Graph text",
  "graphText.echo.atLine": "Line {line}: {why}",
  "graphText.echo.applied.one": "{count} node.",
  "graphText.echo.applied.other": "{count} nodes.",
  "graphText.refuse.statement": "\"{text}\" is not a statement. Each one reads: name = type(socket: value).",
  "graphText.refuse.duplicate": "\"{id}\" is declared twice.",
  "graphText.refuse.argument": "\"{text}\" needs a name and a value, separated by a colon.",
  "graphText.refuse.name": "\"{name}\" is not a socket or parameter name.",
  "graphText.refuse.value": "{name} cannot be \"{text}\" — use a number, true, false, \"text\", or node.socket.",
  "graphText.refuse.noNode": "Nothing here is called \"{id}\".",
  "menuItem.graph.nodeWindow": "Node Graph Window",
  "cmd.graph.nodeWindow.title": "Node Graph Window",
  "cmd.graph.nodeText.title": "Node Text",
  "graphRail.title": "Graphs",
  "graphRail.thisDrawing.one": "This drawing ({count} node)",
  "graphRail.thisDrawing.other": "This drawing ({count} nodes)",
  "graphRail.noComponents": "No components yet",
  "graphRail.new": "New",
  "graphRail.promote": "Promote",
  "graphRail.tip.promote": "Make this drawing's graph into a named component",
  "graphRail.rename": "Rename",
  "graphRail.delete": "Delete",
  "graphRail.tip.edit": "Open \"{name}\" for editing, in its own tab",
  "graphRail.tip.new": "Make a new component and open it to build in",
  "graphRail.tip.rename": "Rename a component",
  "graphRail.tip.delete": "Remove a component that nothing uses",
  "graphRail.collapse": "Toggle graphs list",
  "graphToolbar.aria": "Node palette",
  "graphToolbar.searchPlaceholder": "Filter nodes…",
  "graphToolbar.noMatches": "No matching nodes",
  "graphToolbar.collapse": "Toggle node palette",
  "graphToolbar.tip.add": "Add a {type} node",
  "graphToolbar.tip.delete": "Delete the selected node",
  /* ── §17.7's node palette, in shelves down the right ─────────────────── */
  /* ⚠ The GROUP names are the palette's own, not the socket kinds they are   */
  /*   derived from: a drafter reaching for a shelf is asking what a node is   */
  /*   FOR, and "Values" answers that where "number | angle | vector" does not.*/
  "graphToolbar.group.values": "Values",
  "graphToolbar.group.points": "Points",
  "graphToolbar.group.curves": "Curves",
  "graphToolbar.group.modify": "Modify",
  "graphToolbar.group.output": "Output",
  /* ⚠⚠ "Delete node", not "Delete", and the LAYOUT is why. The palette moved  */
  /*   to the right rail on 2026-09-04, so this button and `graphRail.delete`  */
  /*   — which removes a COMPONENT — are now on screen together, in opposite   */
  /*   bottom corners. They said the same word for different objects. The old  */
  /*   label was fine while this button sat among the node-type buttons.       */
  "graphToolbar.deleteNode": "Delete node",
  "graphWindow.tabs": "Node graph views",
  "graphWindow.tab.graph": "Graph",
  "graphWindow.tab.code": "Text",
  "graphCode.aria": "Node graph as text",
  "graphCode.apply": "Apply",
  "graphCode.revert": "Revert",
  "graphCode.open": "Open...",
  "graphCode.save": "Save...",
  "graphCode.unapplied": "not applied yet",
  "graphWindow.title": "Node graph",
  "window.aria.close": "Close",
  "window.tip.close": "Close this window",
  "window.aria.resize": "Resize",
  "window.tip.resize": "Drag to resize",
  "graphPane.empty": "No nodes yet — NODEADD starts one.",
  "graphPane.aria": "Node graph",
  "graphPane.zoomReset": "Reset zoom to 100%",
  "graphPane.fit": "Fit",
  "graphPane.fitTip": "Fit graph to viewport (F)",
  "graphPane.tidy": "Tidy",
  "graphPane.tidyTip": "Auto-arrange nodes cleanly",
  "graphPane.quickAddPlaceholder": "Add node…",
  "graphPane.inspectorTitle": "Parameters",
  "graphPane.inspectorSelect": "Select one node to edit parameters.",
  "graphPane.menu.addNode": "Add Node…",
  "graphPane.menu.fit": "Fit Graph",
  "graphPane.menu.tidy": "Auto-Arrange",
  "graphPane.menu.editParams": "Focus Parameters",
  "graphPane.node.lockAi": "Lock for AI",
  "graphPane.node.unlockAi": "Unlock for AI",
  "graphPane.group.add": "Add to Group",
  "graphPane.group.remove": "Remove from Group",
  "graphPane.group.selected": "Group Selected",
  "graphPane.group.lockAi": "Lock Group {group} for AI",
  "graphPane.group.unlockAi": "Unlock Group {group} for AI",
  "graphPane.node.lockSelectedAi": "Lock Selected for AI",
  "graphPane.multi.count": "{count} nodes selected",
  "graphPane.menu.disconnect": "Disconnect Wires",
  "graphPane.menu.delete": "Delete Node",
  "graphPane.menu.disconnectWire": "Disconnect Wire",
  "cmd.graph.nodeAdd.title": "Node Add",
  "cmd.graph.nodeConnect.title": "Node Connect",
  "cmd.graph.nodeSet.title": "Node Set",
  "cmd.graph.nodeDelete.title": "Node Delete",
  "cmd.graph.nodeMove.title": "Node Move",
  "cmd.graph.nodePromote.title": "Node Promote",
  "cmd.graph.nodeList.title": "Node List",
  "node.prompt.type": "Node type [{types}]",
  "node.prompt.from": "From, as node.socket",
  "node.prompt.to": "To, as node.socket",
  "node.prompt.componentName": "Name for the component",
  "node.prompt.disconnect": "Input to disconnect, as node.socket",
  "node.echo.noWires": "Nothing is wired yet.",
  "node.echo.disconnected": "Disconnected {from} from {to}.",
  "node.refuse.notWired": "Nothing is wired into {socket} — name the INPUT end of the wire.",
  "cmd.graph.nodeDisconnect.title": "Node Disconnect",
  "node.prompt.moveTo": "Move it to",
  "node.prompt.which": "Which node",
  "node.prompt.param": "Parameter [{names}]",
  "node.prompt.value": "New {name}",
  "node.refuse.noType": "There is no node type called {type}.",
  "node.refuse.socketForm": "Name a socket as node.socket — NODE List shows them.",
  "node.refuse.promoteEmpty": "This drawing has no graph to promote — NODEADD starts one.",
  "node.refuse.promoteNothing": "This graph draws nothing yet, so there is no component to make.",
  "node.refuse.noParams": "A {type} node has no parameters to set.",
  "node.refuse.noParam": "A {type} node has no parameter called {name}.",
  "node.echo.added": "Added {id}, a {type} node.",
  "node.echo.connected": "Connected {from} to {to}.",
  "node.echo.set": "{id} {name} is now {value}.",
  "node.echo.deleted.one": "Deleted {id} and the {count} wire that reached it.",
  "node.echo.deleted.other": "Deleted {id} and the {count} wires that reached it.",
  "node.echo.promoted.one": "\"{name}\" is a component — {count} object moved into it.",
  "node.echo.promoted.other": "\"{name}\" is a component — {count} objects moved into it.",
  "node.echo.moved": "Moved {id}.",
  "node.echo.row": "{id}  {type}  {params}",
  "node.echo.wire": "    {from} to {to}",
  "node.echo.empty": "This drawing has no nodes yet — NODEADD starts one.",
  "node.echo.truncated": "Lists of different lengths were matched and cut short at: {nodes}.",
  "node.echo.undrawn.one":
    "{count} curve was computed and none was drawn — add a DRAW node and wire it to the curve you want.",
  "node.echo.undrawn.other":
    "{count} curves were computed and none were drawn — add a DRAW node and wire it to the curve you want.",
  "cmd.graph.nodePick.title": "Node Pick",
  "nodePick.prompt.select": "Select the objects the graph should read",
  "nodePick.prompt.target": "Node to read them ({nodes}) <New>",
  "nodePick.prompt.targetNone": "Node to read them, and there are none yet <New>",
  "nodePick.refuse.generated.one": "{ids} was drawn by the graph, so the graph cannot read it back.",
  "nodePick.refuse.generated.other": "{ids} were drawn by the graph, so the graph cannot read them back.",
  "nodePick.refuse.notPick": "{id} is not a pick node.",
  "nodePick.refuse.noneToDetach": "Nothing is picked into a node, so there is nothing to detach.",
  "nodePick.echo.assigned.one": "{id} now reads {count} object.",
  "nodePick.echo.assigned.other": "{id} now reads {count} objects.",
  "nodePick.echo.detached.one": "{count} object is no longer read by the graph.",
  "nodePick.echo.detached.other": "{count} objects are no longer read by the graph.",
  "node.refuse.promotePicks.one": "A component cannot read the drawing, so {nodes} has to go before this graph can be promoted.",
  "node.refuse.promotePicks.other": "A component cannot read the drawing, so {nodes} have to go before this graph can be promoted.",
  "session.refuse.noDrawing": "{command} needs a drawing. NEW starts one, or OPEN opens one.",
  "cmd.draw.revcloud.title": "Revision Cloud",
  "cmd.settings.mcpbridge.title": "AI Bridge",
  "cmd.settings.aiaccess.title": "AI Access",
  "cmd.settings.plugins.title": "Plugins",
  "cmd.settings.spellcheck.title": "Spell Checking",
  "cmd.settings.sketchmax.title": "Sketch Vertex Limit",
  "cmd.draw.sketch.title": "Sketch",
  "revcloud.prompt.arcLength": "Arc length <{size}>",
  "revcloud.prompt.firstCorner": "First corner",
  "revcloud.prompt.oppositeCorner": "Opposite corner",
  "revcloud.prompt.object": "Select the object to cloud",
  "revcloud.refuse.arcLength": "An arc length has to be greater than zero.",
  "revcloud.refuse.tooSmall": "That is too small for even three arcs — pick a shorter arc length or a bigger area.",
  "revcloud.refuse.oneObject": "Cloud one object at a time.",
  "revcloud.refuse.notClosed": "A cloud follows a closed outline, and that object has none.",
  "revcloud.echo.drawn.one": "Revision cloud drawn — {count} arc.",
  "revcloud.echo.drawn.other": "Revision cloud drawn — {count} arcs.",
  "cmd.edit.cutclip.title": "Cut to Clipboard",
  "cmd.edit.pasteblock.title": "Paste as Block",
  "clipboard.prompt.selectToCut": "Select objects to cut",
  "clipboard.prompt.blockName": "Name for the pasted block",
  "clipboard.echo.cut.one": "{count} object cut.",
  "clipboard.echo.cut.other": "{count} objects cut.",
  "clipboard.echo.cutKeptSupport.one": "{count} object it depends on was copied as well and left in place.",
  "clipboard.echo.cutKeptSupport.other": "{count} objects it depends on were copied as well and left in place.",
  "clipboard.echo.pastedBlock.one": "\"{name}\" inserted — {count} object in the definition.",
  "clipboard.echo.pastedBlock.other": "\"{name}\" inserted — {count} objects in the definition.",
  "cmd.layer.off.title": "Layer Off",
  "cmd.layer.on.title": "Layer On",
  "cmd.layer.isolate.title": "Layer Isolate",
  "cmd.layer.freeze.title": "Layer Freeze",
  "layerVis.prompt.off": "Select objects on the layers to turn off",
  "layerVis.prompt.isolate": "Select objects on the layers to keep",
  "layerVis.prompt.freeze": "Select objects on the layers to freeze",
  "layerVis.refuse.noLayers": "Nothing in that selection is still in the drawing.",
  "layerVis.echo.nothingToDo": "Every one of those layers is already like that.",
  "layerVis.echo.off.one": "{count} layer turned off.",
  "layerVis.echo.off.other": "{count} layers turned off.",
  "layerVis.echo.on.one": "{count} layer turned back on.",
  "layerVis.echo.on.other": "{count} layers turned back on.",
  "layerVis.echo.isolated.one": "{count} layer left visible.",
  "layerVis.echo.isolated.other": "{count} layers left visible.",
  "layerVis.echo.frozen.one": "{count} layer frozen.",
  "layerVis.echo.frozen.other": "{count} layers frozen.",
  "start.tab": "Start",
  "start.title": "Amalgative Draft",
  "start.subtitle": "No drawing is open.",
  "start.new": "New drawing",
  "start.open": "Open a drawing",
  "start.update": "Update to {version}",
  "start.updateNoVersion": "Update available",
  "start.downloadingPercent": "Downloading {version}… {percent}%",
  "start.downloadingPercentNoVersion": "Downloading update… {percent}%",
  "start.downloading": "Downloading {version}…",
  "start.downloadingNoVersion": "Downloading update…",
  "start.restartToUpdate": "Restart to update",
  "start.recent": "Recent",
  "propPanel.pickNode": "Read by node",
  "propPanel.pickNode.none": "Not read",
  "propPanel.pickNode.new": "New pick node",
  "propPanel.pickNode.generated": "Drawn by {node}",
  "graph.kind.number": "number",
  "graph.kind.point": "point",
  "graph.kind.vector": "vector",
  "graph.kind.angle": "angle",
  "graph.kind.string": "string",
  "graph.kind.boolean": "boolean",
  "graph.kind.curve": "curve",
  "graph.kind.surface": "surface",
  "graph.kind.solid": "solid",
  /**
   * ⚠⚠ **This loss did not exist before `vector3` and the change that created it
   * is the change that refuses it.** A graph POINT is `{x, y}` and feeds `line`,
   * `circle`, `arc` and `rectangle`, which author world-plane entities — so a
   * height reaching `translate` has nowhere in the model to go.
   *
   * ⚠ **It NAMES THE ALTERNATIVE, because there is one and it is the point of
   * the slice.** *A refusal telling a drafter they cannot do something, over a
   * build where they can do exactly that one node along, reads as a missing
   * feature.* `move` and `array` carry height correctly.
   *
   * ⚠⚠ **`move` and `array` are NODE TYPES, which a drafter TYPES** — `n5 =
   * move(...)` — **so they are canonical and stay English in every language,
   * like a command name. Translating them would name a node that cannot be
   * typed.**
   *
   * ⚠ Fires only on a NON-ZERO z, so every graph written before today and every
   * plain `vector` passes straight through. Follows `offset`'s precedent twenty
   * lines away: *refuse rather than skip, because skipping shortens the list and
   * per-index matching then truncates everything downstream in silence.*
   */
  "graph.refuse.pointHasNoHeight":
    "A point in a graph has no height, so a displacement of {dz} in Z cannot be applied. Use `move` or `array` to lift geometry instead.",
  "graph.refuse.noNode": "there is no node {id}",
  "graph.refuse.selfWire": "a node cannot be wired to itself",
  "graph.refuse.notAType": "{type} is not a node type",
  "graph.refuse.noOutput": "{type} has no output called {socket}",
  "graph.refuse.noInput": "{type} has no input called {socket}",
  "graph.refuse.typeMismatch": "this input takes a {input}; that output is a {output}",
  "graph.refuse.occupied": "{socket} is already wired — disconnect it first",
  "graph.refuse.loop": "that would make a loop, and the graph has to stay acyclic",
  "graph.refuse.hasLoop": "the graph has a loop in it and cannot be run",
  /**
   * ⚠⚠ **The third door.** `NODEADD` loops `nextNodeId()` until the id is free
   * and the graph TEXT editor refuses a duplicate by line — so both surfaces a
   * drafter drives already prevent this. **A graph LOADED FROM A FILE does
   * not**: `amdr.ts` drops dangling wires and never asks whether two nodes
   * share an id, and §17.8 deliberately allows files from builds this one does
   * not understand.
   *
   * ⚠ It is checked in `evaluateGraph`, where all three routes converge, rather
   * than in the loader — **a graph built in memory by a future feature would
   * bypass a loader check exactly as the file bypasses the two UI ones.** One
   * check at the join, not a fourth door.
   *
   * ⚠⚠ **What made it worth a key of its own is that the old behaviour LIED.**
   * Measured across four shapes: a duplicate was silently ignored twice, lost
   * the drawing silently once, and once refused with `graph.refuse.hasLoop` —
   * *naming a cycle in a graph that has none*. **A drafter sent looking for a
   * loop that does not exist is worse off than one told nothing**, and a wrong
   * cause is the expensive kind of wrong.
   *
   * ⚠ Worded to match its neighbours rather than as prose: this family renders
   * its fragments directly through `ctx.echo`, lowercase and unpunctuated, and
   * the remedy clause follows `graph.refuse.occupied`'s em-dash imperative. It
   * keeps `hasLoop`'s "and cannot be run" because the observed symptom is an
   * empty drawing, and without that clause nothing connects the message to it.
   * ⚠ `{id}` is named because a graph has 26 node types and "one of them" is
   * not a place to look.
   */
  "graph.refuse.duplicateNode":
    "the graph has two nodes called {id} and cannot be run \u2014 rename one of them",
  "graph.refuse.mathOp": "A math node does one of add, subtract, multiply or divide — not \"{op}\".",
  "graph.refuse.divideByZero":
    "A math node was asked to divide by zero. Nothing was drawn, because a value of infinity would flow into the geometry without saying so.",
  "graph.refuse.offsetRefused": "An offset node could not offset that: {reason}",
  "graph.refuse.componentNested":
    "A component node cannot be used inside a component's own graph. A definition is drawn at every reference, so it has no drawing of its own to instance from.",
  "graph.refuse.componentGone": "The graph instances a component called \"{id}\", and there is no such definition.",
  "graph.refuse.extrudeOpen":
    "An extrude node needs a CLOSED profile, and that {type} is not one. Wire a rectangle, a circle, or a closed polyline.",
  "graph.refuse.revolveOpen":
    "A revolve node needs a CLOSED profile, and that {type} is not one.",
  "graph.refuse.revolveAxis": "A revolve node's axis needs two distinct points.",
  "graph.refuse.revolveCrossesAxis":
    "A revolve node's profile crosses or lies flat on its axis.",
  "graph.refuse.sweepOpen":
    "A sweep node needs a CLOSED profile, and that {type} is not one.",
  "graph.refuse.sweepPath": "A sweep node cannot sweep along that path: {reason}",
  "graph.refuse.loftTooFew": "A loft node needs at least two cross-sections.",
  "graph.refuse.loftOpen":
    "A loft node needs CLOSED cross-sections, and that {type} is not one.",
  "graph.refuse.loftStack": "A loft node's cross-sections cannot stack: {reason}",
  "graph.refuse.booleanOp":
    "A boolean node does union, subtract or intersect — not \"{op}\".",
  "graph.refuse.booleanFailed":
    "A boolean node ({op}) could not combine those solids.",
  "graph.refuse.booleanEmpty":
    "A boolean node ({op}) removed everything — no solid remained.",
  "graph.refuse.booleanNoOverlap":
    "A boolean node ({op}) found nothing overlapping between the solids.",
  "graph.refuse.filletRefused": "A fillet node could not round that solid: {reason}",
  "graph.refuse.chamferRefused": "A chamfer node could not bevel that solid: {reason}",
  "graph.refuse.chamferNoFace": "A chamfer node could not find a bevel face on that solid.",
  "graph.refuse.pickNoDrawing": "a pick node reads objects from a drawing, and a component definition has no one drawing to read",
  "graph.refuse.pickGone": "the graph picks {id}, and there is no such object any more",
  "graph.refuse.pickGenerated": "the graph picks {id}, which the graph itself drew",
  "graph.refuse.pickNoGrip": "the graph picks {id}, which has no point to read",
  /* ⚠ The snap diagram's own label, for a screen reader. It interpolated the raw
     `SnapKind`, so it said "endpoint snap" in every language. */
  "snapDiagram.aria.forSnap": "Diagram of the {snap} snap",
  "snap.endpoint.label": "Endpoint",
  "snap.endpoint.hint": "The end of a line, arc or polyline segment.",
  "snap.midpoint.label": "Midpoint",
  "snap.midpoint.hint": "The halfway point along a segment or arc.",
  "snap.center.label": "Center",
  "snap.center.hint":
    "The center of a circle, arc or ellipse — a point that is not on the curve itself.",
  "snap.gcenter.label": "Geometric center",
  "snap.gcenter.hint":
    "Where a closed outline or a hatched region would balance — its area centroid, which on any shape but a circle is NOT the middle of its extent.",
  "snap.quadrant.label": "Quadrant",
  "snap.quadrant.hint": "The 0°, 90°, 180° and 270° points of a circle, arc or ellipse.",
  "snap.node.label": "Node",
  "snap.node.hint": "A POINT entity — one placed by POINT, or by DIVIDE and MEASURE.",
  "snap.insert.label": "Insertion",
  "snap.insert.hint":
    "Where a block reference or a piece of text is anchored, which is rarely its visual center.",
  "snap.intersection.label": "Intersection",
  "snap.intersection.hint": "Where two entities genuinely cross.",
  "snap.apparent.label": "Apparent intersection",
  "snap.apparent.hint":
    "Where two entities cross IN THIS VIEW but miss in space. Its marker is boxed so it is never read as a true intersection.",
  "snap.perpendicular.label": "Perpendicular",
  "snap.perpendicular.hint": "The point making a right angle with the last point picked.",
  "snap.tangent.label": "Tangent",
  "snap.tangent.hint":
    "The point on a circle or arc where a line from the last point just touches it.",
  "snap.parallel.label": "Parallel",
  "snap.parallel.hint":
    "A point along the line through your last point that runs parallel to one you have hovered. Hover a straight edge to acquire its direction.",
  "snap.extension.label": "Extension",
  "snap.extension.hint":
    "A point along where a line or arc WOULD carry on. Nothing is drawn there — hover the end first to arm it.",
  "snap.nearest.label": "Nearest",
  "snap.nearest.hint":
    "The closest point anywhere on an entity. ⚠ It matches almost everywhere, so leaving it on can mask the others.",
  /* ⚠ NOT a SnapKind — `none` SUPPRESSES snapping for the next pick, and it  */
  /*   is the one row of the Shift+right-click override menu that names no    */
  /*   snap. It was the last inline literal in that menu.                     */
  "snap.none.label": "None",

  /* ── Drafting settings (Grid & Snap, Ortho & Polar, Object snap) ─────── */
  "drafting.gridVisible.label": "Show the grid",

  /**
   * ⚠ The settings panel's ACTION buttons — `Aliases…`, `Workspaces…`, the rest.
   *
   * ⚠⚠ The `labelKey`/`hintKey` fields existed on `SettingAction` and **not one
   * of the six actions carried one**, so the reader below them was correct and
   * had nothing to read. A key that nothing supplies and a reader that ignores
   * keys look identical from the outside: English text on the button.
   */
  "settings.action.ribbontools.label": "Hidden tools and panels…",
  "settings.action.ribbontools.hint": "Per-button hiding. Two hundred commands is more than any one drafter uses.",
  "settings.action.alias.label": "Command aliases…",
  "settings.action.alias.hint": "The alias map — the equivalent of the alias file a drafting tool keeps beside its program. A drafter who has typed C for COPY for twenty years must be able to keep doing it.",
  "settings.action.keybind.label": "Keyboard shortcuts…",
  "settings.action.keybind.hint": "The keybinding cascade. Your entries only; the shipped table is merged underneath at read time.",
  "settings.action.workspace.label": "Workspaces…",
  "settings.action.workspace.hint": "Saved arrangements of panels and chrome.",
  "settings.action.library.label": "Block libraries…",
  "settings.action.library.hint": "Folders of symbol drawings, and which of them get a button.",
  "settings.action.checkforupdates.label": "Check for Updates…",
  "settings.action.checkforupdates.hint": "Asks now, and answers either way — including when there is nothing.",
  "drafting.gridVisible.hint": "The visual grid lattice. F7.",
  "drafting.grid3dVisible.label": "Show the 3D pane's grid",
  "drafting.grid3dVisible.hint": "Its own switch: the 2D lattice measures a drawing, the 3D one is a ground plane.",
  "drafting.axesVisible.label": "Show the axis lines",
  "drafting.axesVisible.hint": "The current UCS's axes, independent of the lattice, and shared by both panes.",
  /* ── §8.17's spell checking ───────────────────────────────────────────── */
  /* ⚠ `drafting.*`, not `settings.*`: the `settings.*` rows are the app's own  */
  /*   (language, marker colour, the action buttons), and this one is a         */
  /*   drafting behaviour, which is also where the store puts it.               */
  /* ⚠⚠ `spell.echo.*` sits here rather than in key order so the feature's      */
  /*   three keys are read together — the hint promises the system's            */
  /*   dictionaries and the echo is what fires when there is not one.           */
  "drafting.spellCheck.label": "Check spelling while editing text",
  "drafting.spellCheck.hint":
    "Underlines misspelled words in the text editor and offers corrections on right-click. Uses your system's dictionaries.",
  /* ⚠⚠ `{language}` is the ENDONYM and sits in PARENTHESES on purpose. It was
     first written as an adjective — "no {language} dictionary" — and driving it
     in French produced *"aucun dictionnaire Français"*, which reads as a French
     PERSON: the adjective is lowercase in French and takes an article. The
     endonym is correct as a LABEL and wrong as a substituted adjective, and no
     i18n guard can see it — the key exists, the placeholder resolves, and the
     French is fluent and wrong. Carrying a lowercase adjectival form per
     language would fix it and add eight fields nobody maintains; putting the
     value where a capital IS correct removes the agreement from the problem. */
  "spell.echo.dictionaryMissing":
    "Spell checking is on, but no dictionary is installed for this language ({language}) — install a hunspell dictionary and misspellings will be underlined.",
  "drafting.sketchMaxVertices.label": "Sketch vertex limit",
  "drafting.sketchMaxVertices.hint":
    "The most vertices one SKETCH stroke keeps. Reaching it doubles the record increment rather than stopping the pen, so a higher number is a finer line that is harder to grip-edit.",
  "drafting.gridSpacing.label": "Grid interval",
  "drafting.gridSpacing.hint": "World units between grid lines.",
  "drafting.gridMajorEvery.label": "Major line every",
  "drafting.gridMajorEvery.hint": "Every Nth grid line is drawn heavier.",
  "drafting.gridSnap.label": "Snap to the grid",
  "drafting.gridSnap.hint": "Independent of whether the grid is visible. F9.",
  "drafting.snapSpacing.label": "Snap interval",
  "drafting.snapSpacing.hint": "Separate from the visual interval, deliberately.",
  "drafting.isometric.label": "Isometric drafting",
  "drafting.isometric.hint": "A triangular lattice, its snap, and Ortho on the isoplane's axes. F5 cycles.",
  "drafting.isoplane.label": "Isoplane",
  "drafting.isoplane.hint": "Which face of the isometric cube you are drawing on. Only meaningful while isometric drafting is on.",
  "drafting.ortho.label": "Ortho",
  "drafting.ortho.hint": "Constrain to the axes. F8. Mutually exclusive with polar.",
  "drafting.polar.label": "Polar tracking",
  "drafting.polar.hint": "Constrain to increments of the angle below. F10.",
  "drafting.polarIncrement.label": "Polar increment",
  "drafting.polarIncrement.hint": "Degrees between tracking directions.",
  "drafting.polarThreshold.label": "Tracking window",
  "drafting.polarThreshold.hint": "How near a direction the cursor must be, in degrees, before polar engages.",
  "drafting.osnap.label": "Object snap",
  "drafting.osnap.hint": "The master toggle. F3.",
  "drafting.otrack.label": "Object snap tracking",
  "drafting.otrack.hint": "Track alignment rays off acquired object snap points. F11.",
  "drafting.dynucs.label": "Dynamic UCS",
  "drafting.dynucs.hint":
    "Hovering a solid's face lends its plane while a command asks for a point. F6.",
  "drafting.dyninput.label": "Dynamic input",
  "drafting.dyninput.hint":
    "Show a live distance and angle readout beside the cursor while picking. F12.",
  "drafting.aperturePx.label": "Aperture",
  "drafting.aperturePx.hint": "Snap search radius in screen pixels.",
  "drafting.snapMarkerSizePx.label": "Snap marker size",
  "drafting.snapMarkerSizePx.hint": "Size of the object-snap glyph in screen pixels.",
  /* ── Object-snap COMMAND output (OSNAPS, APERTURE, SNAPCOLOR) ────────── */
  /* ⚠ `{name}` placeholders, not template literals: a translation reorders */
  /*   the parts, and a literal bakes English word order into the code.    */
  "osnaps.list": "Object snaps: {list}",
  "osnaps.values": "Aperture {aperture} px · marker {marker}",
  "osnaps.marker.theme": "follows the theme",
  "osnaps.masterOff": "Object snap is OFF overall (F3) — these take effect when it is on.",
  "osnaps.allTurned": "Every object snap turned {state}.",
  "osnaps.oneTurned": "{name} snap turned {state}.",
  "osnaps.state.on": "on",
  "osnaps.state.off": "off",
  /* ⚠⚠ TWO commands set the aperture — APERTURE (gridUnitCommands) and     */
  /*   OSNAPS' Aperture branch — and they had SEPARATE copies of the prompt */
  /*   and the message. The migrated one used the tPlural pair; the other    */
  /*   hardcoded "pixels" and said "1 pixels", in English, always.           */
  /*   Found by driving APERTURE with the value 1.                           */
  /* ── THE ON/OFF ASSEMBLER, shared by nine commands ────────────────────  */
  /* ⚠⚠ FRENCH uses "{subject} : ON" — an adjective would have to agree with  */
  /*   the subject, "activée" for a barre, "activé" for un mode, and the     */
  /*   subject is a placeholder. ON and OFf are typed KEYWORDS, so they carry */
  /*   the state without agreeing anything.                                  */
  /* ⛔⛔ ENGLISH SAID "{subject} is ON" and this note said it needed no       */
  /*   change. It inflects the verb: `Toolbars` made "Toolbars is ON — ... to */
  /*   hide it", `flip.prompt`'s twin of the AUTOSAVE defect (0.6.4 drive     */
  /*   test, 2026-09-23). So English takes the French shape — a label and a  */
  /*   colon — and "show"/"hide" lost their "it" as French lost its "le".    */
  "onoff.prompt.on": "{subject}: ON — Enter or OFf to {off}, ON to {on}, or",
  "onoff.prompt.off": "{subject}: OFF — Enter or ON to {on}, OFf to {off}, or",
  "onoff.action.show": "show",
  "onoff.action.hide": "hide",
  /* ⚠⚠ The chrome ECHO uses the KEYWORDS in French, not an adjective:      */
  /*   "affiché" would agree with the subject — "Barre de menus affichÉE"   */
  /*   against "Ruban affichÉ" — and the subject is a placeholder. Same     */
  /*   dodge as the on/off prompt above, for the same reason.               */
  "subject.ribbon": "Ribbon",
  "subject.toolbars": "Toolbars",
  "subject.activityBar": "Activity bar",
  /* ⚠ Identical in French: a product term, like a format name. */
  "subject.viewCube": "ViewCube",
  "chrome.echo.shown": "{subject}: shown.",
  "chrome.echo.hidden": "{subject}: hidden.",
  "subject.menuBar": "Menu bar",
  "subject.propertiesBar": "Properties bar",
  "projmode.subject": "Trimming against entities on other planes",
  "projmode.on": "use the view projection",
  "projmode.off": "trim coplanar only",
  "severwarn.subject": "Warning before a subobject edit severs a solid's history",
  "severwarn.on": "warn",
  "severwarn.off": "sever silently",
  "visretain.subject": "Keeping this drawing's overrides of referenced layers",
  "visretain.on": "keep them",
  "visretain.off": "take the referenced file's overrides",
  "aperture.prompt.pick": "Pick aperture in pixels <{current}>",
  "aperture.validate.range": "The aperture is between 1 and 50 pixels.",
  "aperture.set.one": "Pick aperture: {count} pixel.",
  "aperture.set.other": "Pick aperture: {count} pixels.",
  "gripSize.prompt.pick": "Grip handle size in pixels, 4–24 <{current}>",
  "gripSize.validate.range": "A grip handle size is between 4 and 24 pixels.",
  "gripSize.set.one": "Grip size: {count} pixel.",
  "gripSize.set.other": "Grip size: {count} pixels.",
  "snapSize.prompt.pick": "Snap marker size in pixels, 5–28 <{current}>",
  "snapSize.validate.range": "A snap marker size is between 5 and 28 pixels.",
  "snapSize.set.one": "Snap marker size: {count} pixel.",
  "snapSize.set.other": "Snap marker size: {count} pixels.",
  /* ── THE AI BRIDGE (plan.md Phase 6) ──────────────────────────────────── */
  /**
   * ⚠ `{current}` is the endpoint itself and is NOT translated — it is what the
   * drafter typed. `mcpBridge.prompt.off` is the word shown when there is none.
   */
  "mcpBridge.prompt.url": "AI bridge endpoint <{current}>",
  /**
   * ⚠⚠ NO TRAILING COLON. The proposed wording ended "…or [Off]:" and no prompt
   * in this catalogue carries a terminator — the session appends it, and
   * spacedPunctuation.test.ts enforces that. The family's shape is a default in
   * angle brackets and a trailing ", or" offering the keywords, as
   * xclip.prompt.mode does.
   */
  "plugins.prompt.folder": "Plugin folder <{current}>, or",
  "plugins.prompt.off": "off",
  /**
   * ⚠ Bare, with no count. The proposed version named how many files were NOT
   * loaded and told the drafter to run PLUGINS again to see why — but every
   * refusal is already echoed individually above this line, and "again" is odd
   * in the output of the run they just did. It would also have read "0 files
   * were not loaded" on an empty folder.
   *
   * ⚠⚠ FOUND, not "loaded" — and the second sentence says so. These read
   * "{count} plugins loaded." while no plugin host ran at all: nothing outside
   * src/plugins/ calls loadPlugins, so a drafter was told their plugins were
   * running when Draft had only listed the folder. When the host is wired,
   * this is the sentence to change back.
   */
  "plugins.echo.none": "No plugins found.",
  "plugins.echo.found.one": "{count} plugin found and loaded into the sandboxed Worker host.",
  "plugins.echo.found.other": "{count} plugins found and loaded into the sandboxed Worker host.",
  /**
   * ⚠ Each says what happened AND what the drafter does about it.
   *
   * ⚠⚠ duplicateName names BOTH files. "The second was not loaded" leaves a
   * drafter working out which one Draft means, and {kept} is the one that
   * loaded.
   *
   * ⚠ tooLarge takes {limit} by substitution from MAX_PLUGIN_BYTES, never
   * written into the prose — the same rule as {target} in the plot clamp note.
   *
   * ⚠ badName gives a WORKED EXAMPLE rather than a rule, because "use letters
   * and digits" does not tell somebody why pipe.tools.js failed, and the extra
   * dot is the mistake people actually make.
   */
  "plugins.refuse.notJavascript": "{file} is not a script — Draft loads .js and .mjs files only.",
  "plugins.refuse.hidden":
    "{file} is hidden, so Draft left it alone. Editors leave files like this behind; rename it if you meant it.",
  "plugins.refuse.isADirectory":
    "{file} is a folder, not a file. Draft does not look inside folders in the plugin folder.",
  "plugins.refuse.emptyFile": "{file} is empty.",
  "plugins.refuse.tooLarge":
    "{file} is larger than {limit} and was not read. A plugin is a script, not a data file.",
  "plugins.refuse.badName":
    "{file} cannot be a plugin name. Use letters, digits, - and _, with no spaces and no extra dots — pipe-tools.js works, pipe.tools.js does not.",
  "plugins.refuse.duplicateName":
    "{skipped} and {kept} are the same plugin name, so {skipped} was not loaded. Rename one of them.",
  /**
   * ⚠ unreadable names the three ordinary causes rather than guessing which. A
   * permission error and a vanished drive arrive identically at that call, and
   * the honest report is that Draft could not read it.
   */
  "plugins.folder.noFolder": "No plugin folder is set. Run PLUGINS to choose one.",
  "plugins.folder.notAFolder": "{path} is not a folder.",
  "plugins.folder.unreadable":
    "Draft could not read {path}. It may have been moved, renamed, or be on a drive that is not connected.",
  "plugins.folder.noHost": "Plugins need the desktop app — the browser build has no filesystem.",
  "mcpBridge.prompt.off": "off",
  "mcpBridge.echo.on": "AI bridge will connect to {url}.",
  "mcpBridge.echo.off": "AI bridge off.",
  "mcpBridge.validate.url": "A ws:// or wss:// address, or empty to turn it off.",
  /**
   * ⚠⚠ Names the reason a drafter can act on, and the reason itself: a remote
   * endpoint is where their geometry would go, which is a different decision
   * from this one (§7.3).
   */
  "mcpBridge.refuse.notLocal":
    "The bridge only connects to this machine — use 127.0.0.1 or localhost. A remote address would send your drawing off this computer.",
  /**
   * ⛔ Ruled 2026-09-23 (WEB_SCOPE §1): the bridge is OFF on the web.
   * A public web page dialling a port on the visitor's own machine is the
   * exposed surface `bridge/connection.ts` describes — anything local can
   * answer there. The sentence names what still works, so it reads as a
   * boundary rather than as the assistant being missing.
   */
  "mcpBridge.refuse.web":
    "The AI bridge is off in the browser version — a web page must not connect to programs on your computer. The Assistant panel still works here.",
  "interface.pluginFolder.label": "Plugin folder",
  /**
   * ⚠⚠ All three things, and length is not the constraint: empty means off, it
   * is read at startup and on PLUGINS, and it is NOT watched. A drafter who
   * drops a file in and sees nothing happen will otherwise think it is broken.
   */
  /**
   * ⚠⚠ The last sentence names the ACTION, not the mechanism. The true statement
   * about the sandbox is "network is absent unless someone gets clever" — the
   * globals are deleted before plugin code loads, a nested worker gets fresh
   * ones, and tauri.conf.json has csp: null. A hint is not the place for that:
   * a drafter cannot act on "unless someone works at it". What they CAN act on
   * is "only install plugins you trust".
   *
   * ⚠ The precise version lives in pluginSandbox.ts, where a reader can do
   * something with it. "Cannot reach your files" is true by construction and is
   * stated flatly for that reason.
   */
  "interface.pluginFolder.hint":
    "The folder Draft loads sandboxed plugins from. Plugins run in an isolated Web Worker after static security auditing and hash-pinned first-read consent. Draft reads the folder when you launch, change it, or run PLUGINS — it is not watched. A plugin cannot reach your files or network directly, so only install plugins you trust.",
  "interface.mcpBridgeUrl.label": "AI bridge endpoint",
  "interface.mcpBridgeUrl.hint":
    "Lets an AI client drive Draft through the command registry. Empty is off, and only a loopback address is accepted.",
  "snapColor.theme": "Snap marker color follows the theme.",
  "snapColor.set": "Snap marker color: {color}.",
  "gripColor.theme": "Grip color follows the theme.",
  "gripColor.set": "Grip color: {color}.",
  "gripHot.theme": "Hot grip color follows the theme.",
  "gripHot.set": "Hot grip color: {color}.",
  "gripHover.theme": "Grip hover outline color follows the theme.",
  "gripHover.set": "Grip hover outline color: {color}.",
  /* ── LAYER's table and its flags ──────────────────────────────────────── */
  /* ⚠ Column widths are COMPUTED from these at render time, never hand-  */
  /*   spaced: a translated header is a different length in every language.*/
  "layer.col.name": "Name",

  /**
   * ⚠⚠ **ENTITY TYPE NOUNS — display only. The TOKEN stays canonical.**
   *
   * `e.type` is `"polyline"` in every language: serialised into `.amdr`,
   * switched on in code, compared across the collaboration seam. These are what
   * a drafter READS, resolved through `entityTypeName()`. Translating the token
   * itself would be the RIBBONALIGN `"centre"` defect at sixteen times the size.
   *
   * ⚠ Until this landed, `fillet.echo.joined` rendered *"Fusionné en un seul
   * polyline"* — English noun, and *polyligne* is feminine so the article was
   * wrong as well.
   *
   * ⚠⚠ **Callers put the noun in a PARENTHETICAL, never where a word agrees
   * with it.** French needs *un solide* but *une polyligne*, and no article the
   * catalogue can supply fits both, so the English is reworded per the
   * ruling: *"a ${e.type}, which is not a solid"* became *"not a solid
   * ({type})"*. The alternative is a sentence per noun per language.
   *
   * ⚠ `xline` reads *construction line*. The token is the DXF spelling; the
   * noun is what a drafter calls it.
   *
   * ⚠ The refusals below (`boolean.*`, `profile.*`, `sweep.*`) are mostly
   * per-CASE whole sentences with the noun already written in — which is the
   * right shape and was never blocked. **I said in 66e6db6 that these four
   * files could not be keyed until the nouns landed; that was an
   * overstatement.** Only the three sites that interpolate `${e.type}` were.
   */
  "entity.type.arc": "arc",
  "entity.type.array": "array",
  "entity.type.blockref": "block reference",
  "entity.type.circle": "circle",
  "entity.type.dimension": "dimension",
  "entity.type.ellipse": "ellipse",
  "entity.type.hatch": "hatch",
  "entity.type.line": "line",
  "entity.type.point": "point",
  "entity.type.polyline": "polyline",
  "entity.type.region": "region",
  "entity.type.image": "image",
  "entity.type.underlay": "underlay",
  "entity.type.solid": "solid",
  "entity.type.spline": "spline",
  /**
   * ⚠ LOWERCASE, like every noun in this family — "arc", "block reference",
   * "construction line". They are substituted INTO sentences, so a capital
   * would read as a proper noun mid-clause. The twentieth member, and
   * `entityTypeName.test.ts` could not compile without it.
   *
   * ⚠⚠ **"surface", not "sheet body".** The second is the STEP term and it is
   * correct there; a drafter meets this through the entity list and the
   * properties panel, not through a file format. *The importer's vocabulary
   * is not the drawing's vocabulary.*
   */
  "entity.type.surface": "surface",
  /* ── ETRANSMIT's manifest — §14.6 ──────────────────────────────────────── */
  /* ⚠⚠ RECIPIENT-facing, and keyed anyway. The audience is not the drafter,   */
  /*   which is what made an ASCII-English exemption look reasonable — but      */
  /*   AUDIENCE and LANGUAGE are different axes, and hardcoded English is not   */
  /*   neutral, it is English. The sender's locale is the only one anything     */
  /*   knows, it is what the reference application's own transmittal report    */
  /*   uses, and rendering in it is the only arrangement that gives a French    */
  /*   drafter any way to hand a French colleague something they can read.      */
  /* ⚠ The leading spaces in the manifest are LAYOUT and stay in the writer.    */
  /*   So does the wrapping: a translated paragraph does not break where the    */
  /*   English one does, so these hold whole paragraphs and the writer wraps.   */
  /* ── §14.6's PACKAGE ──────────────────────────────────────────────────── */
  /* ⚠⚠ Two REFUSALS, and they do not contradict the archive's own rule that a  */
  /*   reference which cannot be found does not fail the archive. A missing     */
  /*   xref is the DRAWING's problem, reported, and the drafter may legitimately */
  /*   want to send it anyway. An unsaved drawing is the COMMAND'S INPUT being   */
  /*   wrong — and the asymmetry that decides it is that the RECIPIENT can see a */
  /*   missing reference named in the manifest and cannot see a stale drawing at */
  /*   all. One keystroke against an unrecoverable wrong-version send.           */
  /* ⚠ `done` counts the files IN the archive, which includes the drawing, so it */
  /*   is never zero. Counting dependencies would need a sentence that reads     */
  /*   correctly at 0 — the count that always looks plural in testing.           */
  /* ⚠⚠ `missing` and `unresolvable` are NOT shared: they have different         */
  /*   repairs. Missing means go and find the file. Unresolvable means the file  */
  /*   IS here and the path is baked into the drawing — telling that drafter to  */
  /*   go looking would send them after something already in their hands.        */
  "cmd.file.package.title": "Package Drawing",
  "package.refuse.notSaved":
    "Save the drawing before packaging it — PACKAGE archives the file on disk, and this one has never been written.",
  /* ⚠ W1. The browser keeps the drawing in its own storage, not as a file, and
     cannot reach the files a drawing refers to — so there is nothing to archive.
     Refused FIRST, before "save it first", because saving here would not help. */
  "package.refuse.browser":
    "PACKAGE archives the drawing's file and the files it refers to, and the browser version keeps neither on a disk. Package this drawing in the desktop app.",
  /**
   * §13.4. ⛔⛔ **A REFUSAL, not a report of damage** — nothing is written when
   * this fires, which is why *"Nothing was saved"* comes second rather than
   * last: it is the fact that stops a drafter hunting for a file that does not
   * exist.
   *
   * ⚠⚠ **The hedge is load-bearing.** *"A ZIP cannot hold that much"* flatly is
   * FALSE — ZIP64 holds it — and naming ZIP64 makes the limit **the format's
   * rather than Draft's**, which is true, and gives them a term to search.
   *
   * ⚠ **No size is interpolated, deliberately.** The figure is a sum over files
   * a drafter cannot see individually, and *"4.2 GB"* invites them to hunt for
   * the 200 MB drawing rather than the underlay that is most of it. If this
   * ever fires in anger, the useful number is the LARGEST SINGLE ENTRY, and it
   * is not in the result shape yet.
   */
  /**
   * §13.4. ⛔⛔ **A SECOND KEY RATHER THAN A SHARED ONE, and the REMEDY is what
   * decides it.** This and `tooLarge` are both "the bundle will not fit", and
   * they are not one message:
   *
   * | | limit | what a drafter does |
   * |---|---|---|
   * | `tooLarge` | total **bytes** > 4 GB | fewer references, **or a smaller underlay** |
   * | this | total **files** > 65,535 | fewer references, **and nothing else** |
   *
   * ⚠⚠ *"A smaller underlay" is useless advice for a count limit* — and it is
   * exactly what a shared key would have to carry to cover both. **Two facts
   * that share a remedy can share a key; two that do not, cannot**, because the
   * shared version is vague about which limit was hit and then vague about what
   * to do, and a message that cannot be acted on is one drafters learn to skip.
   *
   * ⚠ **"cannot LIST that many", not "hold"** — the ZIP's limit here is the
   * count in its end record, not size, and the verb is the only place that
   * distinction can live. *"Hold" would be subtly false about a format.*
   *
   * ⚠ Deliberately parallel to `tooLarge` so a drafter who has met one
   * recognises the other, differing only where the facts differ.
   */
  "package.refuse.tooManyFiles":
    "This drawing and the files it needs come to more than 65,535 files. Nothing was saved \u2014 a plain ZIP cannot list that many, and the larger ZIP64 format is one Draft does not write. Packaging fewer references will bring it under.",
  "package.refuse.tooLarge":
    "This drawing and the files it needs come to more than 4 GB. Nothing was saved \u2014 a plain ZIP cannot hold that much, and the larger ZIP64 format is one Draft does not write. Packaging fewer references, or a smaller underlay, will bring it under.",
  "package.refuse.unsaved":
    "Save the drawing first. PACKAGE archives the saved file, so what you send would not be what is on your screen.",
  "package.echo.done.one": "Packaged {count} file to {path}.",
  "package.echo.done.other": "Packaged {count} files to {path}.",
  "package.echo.missing.one":
    "{count} reference could not be found. It is named in the manifest inside the archive — check it before you send this.",
  "package.echo.missing.other":
    "{count} references could not be found. They are named in the manifest inside the archive — check them before you send this.",
  "package.echo.unresolvable.one":
    "{count} reference is in the archive but will not resolve: the drawing asks for it at a location on this machine. The manifest names it.",
  "package.echo.unresolvable.other":
    "{count} references are in the archive but will not resolve: the drawing asks for them at locations on this machine. The manifest names them.",
  "etransmit.manifest.stored":
    "This archive is STORED, not compressed. Any zip tool will open it.",
  "etransmit.manifest.flatPaths":
    "All files are at the top level of the archive, because a reference written as ..\\folder\\file.dwg cannot be stored as a path in a zip. The drawing therefore still refers to its ORIGINAL locations, and you may have to repoint the references after extracting.",
  "etransmit.manifest.included": "INCLUDED ({count}):",
  "etransmit.manifest.noneNeeded": "(none — this drawing depends on no other file)",
  "etransmit.manifest.unresolvable": "WILL NOT RESOLVE EVEN THOUGH THEY ARE HERE ({count}):",
  "etransmit.manifest.unresolvableWhy":
    "These are referenced by ABSOLUTE path. The file is in this archive, but the drawing asks for it at a location on the sender's machine.",
  "etransmit.manifest.missing": "MISSING - NOT IN THIS ARCHIVE ({count}):",
  "etransmit.manifest.missingWhy": "The sender's copy could not find these either.",
  "etransmit.manifest.nothingMissing":
    "Nothing is missing: every file this drawing references is included.",
  "entity.type.table": "table",
  "entity.type.text": "text",
  "entity.type.viewport": "viewport",
  "entity.type.xline": "construction line",
  "boolean.refuse.thickened":
    "a thickened surface, which has no volume. Use EXTRUDE to make a solid from its outline.",
  "boolean.refuse.notSolid": "not a solid ({type})",
  "boolean.refuse.kernelLoading": "the geometry kernel is still loading.",
  "boolean.refuse.needTwo": "a boolean needs at least two solids.",
  "boolean.refuse.clashNeedTwo": "a clash check needs at least two solids.",
  "boolean.refuse.notClosed":
    "one of the solids is not a closed body — its surface has a hole or crosses itself, so it has no defined inside.",
  "boolean.refuse.kernelFailed": "the kernel could not complete the operation ({status}).",
  "profile.refuse.point": "a point, which encloses no area.",
  "profile.refuse.xline": "A construction line is not a closed profile.",
  "profile.refuse.ellipticalArc":
    "an elliptical arc, which is open. An open profile would extrude to a surface, and Draft has no surface body.",
  "profile.refuse.openSpline":
    "an open spline, which would extrude to a surface, and Draft has no surface body.",
  "profile.refuse.openPolyline":
    "an open polyline. Draw the closing segment and JOIN them, or give it a thickness for a surface.",
  "profile.refuse.open":
    "open, which would extrude to a surface, and Draft has no surface body ({type}).",
  "profile.refuse.alreadySolid": "already a solid.",
  "profile.refuse.array": "an array — extrude its source instead, and every item follows.",
  "profile.refuse.hatch": "a hatch — extrude the boundary it was made from instead.",
  "profile.refuse.text": "text, which is annotation and has no area.",
  /**
   * ⚠ Every underlay refusal points at EXTRACT, which is §7.5b's own answer to
   * "I need to work on that". A refusal that only closes a door leaves the
   * drafter with nothing; this one names the way through.
   */
  "profile.refuse.underlay":
    "an underlay, which is paint rather than geometry — extract the part you need first.",
  "profile.refuse.dimension": "a dimension, which is annotation and has no area.",
  "profile.refuse.table": "a table, which is annotation and has no area.",
  /* ⚠⚠ Refused for HOLES specifically, and the reason is not "unbuilt". */
  /*   `profileLoop` reads `flatten(e)[0]` — the first loop — so a region with  */
  /*   holes would extrude as a solid body with its holes silently dropped.    */
  /*   A region of one loop is accepted, because for that one there is nothing */
  /*   to drop.                                                                */
  "profile.refuse.regionHoles":
    "a region with holes. Extruding it would fill them in; extrude its outer boundary, or subtract the holes from the solid afterwards.",
  /**
   * ⚠⚠ The boundary, not the entity type. A bowtie polyline passed every
   * `profileRefusal` check and extruded to a body whose volume came from a
   * loop with no consistent inside.
   */
  "profile.refuse.selfIntersecting.one":
    "That outline crosses itself, so there is no single area to build from. Fix the crossing first.",
  "profile.refuse.selfIntersecting.other":
    "That outline crosses itself at {count} places, so there is no single area to build from. Fix the crossings first.",
  "profile.refuse.notFinite":
    "That outline carries a coordinate that is not a number, so nothing can be built from it. Check the object for corrupt geometry.",
  "profile.refuse.blockref": "a block reference. Explode it first, then extrude the outline.",
  "profile.refuse.viewport": "a viewport, which is a window onto the drawing rather than geometry.",
  "sweep.refuse.point": "a point, which has no length to sweep along.",
  "sweep.refuse.xline": "A construction line has no length to sweep along.",
  "sweep.refuse.region": "a region, which is an area rather than a curve to travel along.",
  "sweep.refuse.underlay":
    "an underlay, which is paint rather than geometry — extract the part you need first.",
  "sweep.refuse.solid": "a solid. A path is a curve, not a body.",
  "sweep.refuse.array": "an array. A path is a single curve, not a set of copies of one.",
  "sweep.refuse.hatch": "a hatch — sweep along the boundary it was made from instead.",
  "sweep.refuse.text": "text, which is annotation.",
  "sweep.refuse.dimension": "a dimension, which is annotation.",
  "sweep.refuse.table": "a table, which is annotation.",
  "sweep.refuse.blockref": "a block reference. Explode it first.",
  "sweep.refuse.viewport": "a viewport, which is a window onto the drawing rather than geometry.",

  /**
   * ⚠ `engine/scene`'s refusals — the second of the two directories that were
   * in NO inventory, and the reason it was never slice-planned is worse than
   * being invisible: several of its messages compose FRAGMENTS around an entity
   * type noun.
   *
   * ⚠⚠ So this covers the files that do NOT. `boolean.ts`, `profile.ts`,
   * `sweep.ts` and `solid.ts` build sentences like *"a ${e.type}, which is not
   * a solid"* — an article and a noun that French must agree with, from a set
   * of nouns that is translated NOWHERE. **They need the entity-type-names
   * slice first**, and keying them before it would bake the English noun into a
   * French sentence.
   *
   * ⚠ `properties.ts` is excluded for a different reason and it is a RULING,
   * not a slice: `propertiesCommand.ts` derives its typed keyword from the
   * label (`f.label.replace(/[^A-Za-z]/g, "")`), so those ~50 labels are typed
   * INPUT as well as display. Translating them changes what a drafter types at
   * the PROPERTIES prompt.
   */
  "array.refuse.nothingFits": "nothing fits: the path is {total} long and the spacing is {step}.",
  "array.validate.whole": "the number of {what} has to be a whole number.",
  "array.validate.atLeastOne": "the number of {what} has to be at least one.",
  "blockEdit.refuse.xref":
    "\"{name}\" is an external reference — its geometry lives in {path}. Open that file to change it.",
  "draworder.refuse.needReference": "DRAWORDER \"{how}\" needs a reference entity",
  "drawing.validate.authorTag": "Author tag must be 2–8 lower-case alphanumerics: \"{tag}\"",
  "drawing.refuse.cycle": "Associativity cycle involving {ids}",
  "layer.validate.needsName": "A layer needs a name.",
  "layer.validate.nameTaken": "A layer named \"{name}\" already exists.",
  "layer.refuse.noSuchLayer": "No layer named \"{name}\".",
  "layer.refuse.lastLayer": "a drawing must keep at least one layer.",
  "layer.refuse.isCurrent": "it is the current layer.",
  "layer.refuse.stillHolds.one": "it still holds {count} object.",
  "layer.refuse.stillHolds.other": "it still holds {count} objects.",
  "loft.refuse.sharedElevation":
    "two cross-sections in a row share an elevation, so the body between them has no height. Set them apart with ELEV.",
  "loft.refuse.doubleBack":
    "the cross-sections double back — their elevations must climb all the way through, or fall all the way through. A stack that reverses passes through itself.",
  "loft.refuse.notParallel":
    "the cross-sections are not on parallel planes, and a loft rises from one to the next along the normal they share. Draw each section on a plane parallel to the first.",
  "namedView.validate.needsName": "A view needs a name.",
  "namedView.refuse.noSuchView": "There is no view named \"{name}\".",
  "namedView.validate.nameTaken": "A view named \"{name}\" already exists.",
  "region.note.islands.one":
    "{count} island inside that area was massed through: one loop makes one solid, so an extrusion cannot carry a hole. Press it separately and SUBTRACT it to cut one.",
  "region.note.islands.other":
    "{count} islands inside that area were massed through: one loop makes one solid, so an extrusion cannot carry a hole. Press them separately and SUBTRACT them to cut holes.",
  "table.refuse.outside": "That reaches outside the table, which only goes to {last}.",
  "table.refuse.singleCell": "A single cell is not a merge. Give two different cells.",
  "table.refuse.alreadyMerged": "{cell} is already part of a merged cell. Unmerge it first.",
  "ucs.refuse.xIsOrigin": "The X-axis point is the origin — there is no direction in it.",
  "ucs.refuse.onXAxis": "That point is on the X axis, so it says nothing about where Y is.",
  "ucs.refuse.pointNoDirection":
    "A point has no direction to align the axes with — use UCS Origin to move the origin to it.",
  "xref.refuse.circular": "{chain} — circular reference, broken here",

  /**
   * ⚠ The plot dialog — the last thing a drafter reads before committing paper.
   *
   * ⚠⚠ `plot.msg.nowLandscape` / `plot.msg.nowPortrait` are TWO WHOLE KEYS for
   * what was one sentence with `${next ? "landscape" : "portrait"}` in the
   * middle. Rule 1: a placeholder must never be the grammatical subject or
   * predicate. The English word would have rendered untranslated inside a
   * French sentence, and in a language where the adjective agrees it would be
   * unfixable from the catalogue.
   *
   * ⚠ `plot.warnings.*` replaces a literal `"thing(s)"`. The parenthesised `s`
   * is a way of not choosing, and it does not survive translation: French wants
   * *point* / *points*, and a language with three plural forms has nowhere to
   * put them.
   *
   * ⚠ `plot.sec.*` are read by `ALL_SECTIONS`, a MODULE-LEVEL table, so they
   * are stored as keys and resolved at the call site — twice over, because
   * `PlotSectionRail` is in `ui/common/` and portable code may not import the
   * catalogue. The resolution happens where the two constraints meet.
   */
  "plot.sec.setup": "Page setup",
  "plot.sec.sheets": "Sheets",
  "plot.sec.printer": "Printer",
  "plot.sec.paper": "Paper",
  "plot.sec.area": "Plot area",
  "plot.sec.scale": "Plot scale",
  "plot.sec.offset": "Plot offset",
  "plot.sec.options": "Plot options",
  "plot.sec.style": "Plot style",
  "plot.sec.orientation": "Orientation",
  "plot.sec.stamp": "Plot stamp",
  /**
   * ⚠⚠⚠ **THE PLOT DIALOG'S REMAINING FORTY-FOUR WORDS**, keyed 2026-08-28.
   *
   * The nine controls are PORTABLE and byte-identity gated, so they held these
   * as literals and DEFAULT PARAMETERS that Draft never passed. Six group
   * HEADINGS read in English beside a rail that named the same six sections in
   * French — `Mise en page` in the rail, `PAGE SETUP` over the group.
   *
   * ⚠ None of the three `ui/` guards could see any of it: all ten files are on
   * their GATED exclusion list by name. **A guard that excludes a directory is
   * not a guard for it** — the same lesson the file chooser cost 23 strings to
   * learn, met again in the folder next door.
   */
  "plot.sheetItselfActualSize": "The sheet itself (actual size)",
  "plot.fitToPaperHint": "Scale the sheet to fill the paper. NOT to scale.",
  "plot.noOtherPaperToFitTo": "There is no other paper to fit to — choose one above.",
  "plot.scaledToFillPaper":
    "The sheet is scaled to fill the paper — a ruler will NOT agree with its scale bar.",
  "plot.actualSizeRuler":
    "Actual size — a ruler on the print agrees with the sheet's own scale bar.",
  "plot.scaleLineweightsHint":
    "Thin the lines in proportion with the plot. A half-size check then looks like a half-size drawing.",
  "plot.nothingToScaleHint":
    "Nothing to scale at actual size — lineweights plot at their true width.",
  "plot.lineweightsNotTrue":
    "⚠ Lineweights are NOT true width on this plot — do not measure weights off it.",
  "plot.lineweightsTrueWidth": "Lineweights plot at their true width, whatever the plot scale.",
  "plot.offsetXLabel": "X:",
  "plot.offsetYLabel": "Y:",
  "plot.offsetX": "Plot offset X",
  "plot.offsetY": "Plot offset Y",
  "plot.centringDecidesOffset": "Centering decides the offset. Turn off \"Center the plot\" to set it.",
  "plot.fromLeftEdge": "From the left edge of the paper, in {unit}.",
  "plot.fromBottomEdge": "From the bottom edge of the paper, in {unit}.",
  "plot.centredOnPaper": "Centered on the paper — the offset is worked out for you.",
  "plot.measuredFromCorner": "Measured from the paper's bottom-left corner, in {unit}.",
  "plot.plotArea": "Plot area",
  "plot.dragARectangle":
    "Drag a rectangle on the sheet. That rectangle becomes the page, at the same scale.",
  "plot.noWindowPicked": "No window picked yet.",
  "plot.cancelThePick": "Cancel the pick",
  "plot.pickAnotherWindow": "Pick another window",
  "plot.pickWindow": "Window",
  "plot.pageSetupTitle": "Page setup",
  "plot.theSheet": "the sheet",
  "plot.forgetNamed": "Forget \"{name}\"",
  "plot.printerPlotter": "Printer/plotter",
  "plot.noPrintersFound": "No printers found.",
  "plot.sheetsTitle": "Sheets",
  /** ⚠ The JOINER is a key like `diff.summary.join` — a comma-space is not universal. */
  "plot.sheets.join": ", ",
  /**
   * ⚠⚠⚠ **EVERY SENTENCE `ui/common/plotDialogModel.ts` USED TO WRITE ITSELF.**
   *
   * That file is the plot dialog's PURE RULES — no DOM, byte-identical across
   * two repos — and it was producing English prose: nine refusals, three scale
   * descriptions, six page-range errors, four setup descriptions, and an
   * ENGLISH PLURALISATION TABLE for unit names. A rule may be shared between
   * applications; a sentence belongs to a language.
   *
   * ⚠⚠ **The FRAGMENTS are whole keys and the JOINS came with them.** The old
   * code concatenated `"… does not fit … " + at + ". Use larger paper…"` and
   * joined two overflows with a hardcoded `" and "`. Word order and
   * conjunctions are grammar: a template that has already decided them cannot
   * be translated, only filled in.
   *
   * ⚠ `.mono` is a SECOND WHOLE SENTENCE rather than a suffix. `", monochrome"`
   * was appended to three of these, and a clause a language may need to place
   * elsewhere cannot be glued to the end of one.
   */
  "plotModel.unitMismatch":
    "The sheet is in {sheetUnit} and the paper is in {paperUnit}. Convert one before plotting.",
  "plotModel.sheetHasNoSize": "That sheet has no size.",
  "plotModel.paperHasNoSize": "That paper has no size.",
  "plotModel.scaleMustBePositive": "A plot scale has to be greater than zero.",
  "plotModel.atActualSize": "at actual size",
  "plotModel.atScale": "at {scale}",
  "plotModel.doesNotFit":
    "\"{label}\" is {w} × {h} {unit} and does not fit {pw} × {ph} {paperUnit} {at}. Use larger paper, or choose \"Fit to paper\" — which will NOT be actual size.",
  "plotModel.offsetMustBeNumber": "A plot offset has to be a number.",
  "plotModel.overLeft": "{amount} off the left",
  "plotModel.overBottom": "{amount} off the bottom",
  "plotModel.overRight": "{amount} off the right",
  "plotModel.overTop": "{amount} off the top",
  "plotModel.overJoin": " and ",
  "plotModel.offsetCrops":
    "That offset puts the plot {over} of the paper, and everything past the edge will be CROPPED. Center the plot, or use an offset that keeps it on.",
  "plotModel.scaleActualSize": "1:1 (actual size)",
  "plotModel.scaleEnlarged": "{factor}:1 — NOT actual size",
  "plotModel.scaleReduced": "1:{factor} — NOT actual size",
  "plotModel.measure": "{n} {unit}",
  "plotModel.setupNeedsName": "A page setup needs a name.",
  "plotModel.setupNameTaken": "A page setup named \"{name}\" already exists.",
  "plotModel.setupMakesSheet": "Makes {sheetLabel} {paperName}.",
  "plotModel.setupMakesSheet.mono": "Makes {sheetLabel} {paperName}, monochrome.",
  "plotModel.setupMakesSheet.gray": "Makes {sheetLabel} {paperName}, gray.",
  "plotModel.setupSheetOwnSize": "{sheetLabel} at its own size.",
  "plotModel.setupSheetOwnSize.mono": "{sheetLabel} at its own size, monochrome.",
  "plotModel.setupSheetOwnSize.gray": "{sheetLabel} at its own size, gray.",
  "plotModel.setupOnPaper": "{paper}, {scale}.",
  "plotModel.setupOnPaper.mono": "{paper}, {scale}, monochrome.",
  "plotModel.setupOnPaper.gray": "{paper}, {scale}, gray.",
  "plotModel.setupScaleActual": "actual size",
  "plotModel.setupScaleFit": "fit to paper — NOT to scale",
  "plotModel.setupScaleFactor": "{factor}× — NOT actual size",
  "plotModel.marginNotNumber": "Each margin has to be a number.",
  "plotModel.marginNegative": "A margin cannot be negative.",
  "plotModel.marginLeavesNothing": "Those margins leave nothing of the sheet to print.",
  "plotModel.noSheetsToPlot": "There are no sheets to plot.",
  "plotModel.emptyRangeIn": "\"{text}\" has an empty range in it.",
  "plotModel.notASheetNumber": "\"{part}\" is not a sheet number.",
  "plotModel.sheetDoesNotExist": "Sheet {n} does not exist — there are {total}.",
  /**
   * ⚠⚠ **`sheet(s)` — and `parenthesisedPlural` had this sentence's FILE listed
   * as the one cross-repo exception it could not fix.** It could not, while the
   * words lived in `ui/common/plotDialogModel.ts`, where a `tPlural` pair cannot
   * reach. Moving them out made it fixable, and that guard SAID SO on the first
   * run — *"this is fixed, delete it from CROSS_REPO"*.
   */
  "plotModel.rangeOutside.one": "{from}-{to} is outside the {total} sheet there is.",
  "plotModel.rangeOutside.other": "{from}-{to} is outside the {total} sheets there are.",
  "plotModel.rangeBackwards": "{from}-{to} runs backwards.",
  "plot.plotStyleTableTitle": "Plot style table (pen assignments)",
  "plot.drawingOrientationTitle": "Drawing orientation",
  "plot.coloursFromTable": "Colors and weights come from \"{name}\" rather than from the drawing.",
  "plot.plotsAsDrawingLooks": "The sheet plots as the drawing looks.",
  "plot.plotAsDrawn": "Plot as drawn (no table)",
  "plot.followDefaultTable": "Follow the drawing's default",
  "plot.followsDefaultTable": "Follows the drawing's default: colors and weights come from \"{name}\".",
  "plot.followsNoDefault": "Follows the drawing's default, and it has none — the sheet plots as the drawing looks.",
  "plot.noTablesInDrawing": "No tables in this drawing — the sheet plots as the drawing looks.",
  "plot.inkTitle": "Ink and lineweights",
  "plot.ink": "Plot in",
  "plot.ink.color": "Color",
  "plot.ink.gray": "Gray",
  "plot.ink.mono": "Monochrome",
  "plot.ink.color.hint": "Every color plots as it is drawn.",
  "plot.ink.gray.hint": "Every color plots as its own shade of gray, so colors stay told apart. Masks and images are left as they are.",
  "plot.ink.mono.hint": "Every color plots black. Masks and images are left as they are.",
  "plot.plotLineweights": "Plot lineweights",
  "plot.lineweightsOffHint": "Every line plots at the hairline, 0.09 mm.",
  "plot.defaultMarked": "{name} (default)",
  "plot.setAsDefault": "Make this the default",
  "plot.isTheDefault": "This is the drawing's default: new sheets start from it.",
  "plot.drawingThePreview": "Drawing the preview…",
  "plot.previewCouldNotBeDrawn": "The preview could not be drawn.",
  "plot.plotStampTitle": "Plot stamp",
  "plot.stampThisPlot": "Stamp this plot",
  "plot.stampFieldRow": "{label} — {value}",
  "plot.stampFieldEmpty": "{label} — none",
  "plot.nothingAddedToPaper": "Nothing is added to the paper.",
  "plot.stampPrints": "Prints: {preview}",
  "plot.nothingTicked": "Nothing ticked — the stamp is on, but nothing will be printed.",
  "plot.sheetsChosen.one": "1 sheet — {names}",
  "plot.sheetsChosen.other": "{count} sheets — {names}",
  "plot.area.sheet": "The whole sheet",
  "plot.area.sheet.detail": "{w} × {h} {unit}.",
  "plot.area.extents": "Extents",
  "plot.area.extents.detail": "Everything that plots — {w} × {h} {unit}, cut from {pw} × {ph}.",
  "plot.area.window.detail": "A window of the sheet — {w} × {h} {unit}, cut from {pw} × {ph}.",
  "plot.area.windowFallback": "a window of the sheet",
  "plot.msg.noSheet": "There is no sheet to plot.",
  "plot.msg.nothingOnIt": "\"{name}\" has nothing on it to plot.",
  "plot.msg.resized": "\"{name}\" is now {w} × {h} {unit}.",
  "plot.msg.ownSettings":
    "These settings are now \"{name}\"'s own. Save them as a page setup to reuse them on other sheets.",
  "plot.msg.plotsThrough": "\"{name}\" plots through \"{table}\".",
  "plot.msg.followsTable": "\"{name}\" follows the drawing's default and plots through \"{table}\".",
  "plot.msg.plotsAsDrawn": "\"{name}\" plots as the drawing looks.",
  "plot.msg.nowLandscape": "\"{name}\" is now landscape — {w} × {h} {unit}.",
  "plot.msg.nowPortrait": "\"{name}\" is now portrait — {w} × {h} {unit}.",
  "plot.msg.defaultSet": "\"{name}\" is now this drawing's default page setup.",
  "plot.msg.setupSaved": "Page setup \"{name}\" saved in this drawing.",
  "plot.title": "Plot — {name}",
  /** ⚠ The heading with no sheet to name — a FALLBACK, and it was English. */
  "plot.titleNoSheet": "Plot",
  "plot.noSheetShort": "No sheet to plot.",
  "plot.sheets.each.one": "{count} sheet — under its own page setup",
  "plot.sheets.each.other": "{count} sheets — each under its own page setup",
  "plot.sheetToPreview": "Sheet to preview",
  "plot.printer.default": "{name} (default)",
  /**
   * WHOSE border a fit keeps off the paper's edge (decided 2026-10-06: ask each
   * printer for its real printable area). ⚠ `unknown` is the ruled fallback
   * and must be SAID — a quarter inch that reads as the printer's own answer
   * is the defect it replaces.
   */
  "plot.border.printer":
    "Fit fills {printer}'s printable area: {x} {unit} in from each side, {y} {unit} from top and bottom.",
  "plot.border.unknown": "Printer margins unknown for {printer}, using {border} {unit}.",
  "plot.border.pdfKeeps": "A PDF has no printer: it keeps a {border} {unit} border, at {scale}.",
  "plot.btn.window": "PLOT Window",
  "plot.btn.monochrome": "PLOT Monochrome",
  "plot.btn.fitPage": "Fit the page",
  "plot.btn.fitSheet": "Fit the sheet",
  "plot.tip.dragRect":
    "Drag a rectangle on the sheet. That rectangle becomes the page, at the same scale.",
  "plot.tip.scrollZoom": "Scroll to zoom, drag to pan.",
  /**
   * The LIVE preview's own bar (added 2026-10-07): live, exact, bigger and
   * zoomable. ⚠ `plot.preview.exact` is a CLAIM the picture earns — it is shown
   * only once the picture on screen has been drawn from the plot file itself.
   */
  "plot.preview.fitTitle": "Show the whole page.",
  "plot.preview.actualSize": "Actual size",
  "plot.preview.actualSizeTitle": "Zoom to the size the paper will be printed at.",
  "plot.preview.zoomPercent": "{percent}% of printed size",
  "plot.preview.zoomTitle": "How large the preview is shown, against the paper as it will be printed.",
  "plot.preview.updating": "Updating the preview…",
  "plot.preview.exact": "This is the plot file itself, exactly as it will print.",
  "plot.preview.expand": "Large preview",
  "plot.preview.expandTitle": "Give the preview the whole window. Turn this off to see the settings again.",
  "plot.warnings.one": "{count} thing to look at before issuing.",
  "plot.warnings.other": "{count} things to look at before issuing.",
  "plot.noWarnings": "This is what will be written.",
  "plot.tip.keepSettings": "Keep these settings on this sheet, without plotting.",
  /**
   * ⚠⚠ The dialog's FOOTER, and it read in English off a French screen until
   * 2026-08-28. `jsxTextChildren` could not see either: both are a text child
   * ALONE on its line, which neither of that guard's two patterns reached until
   * a third was added for exactly this shape.
   */
  "plot.btn.close": "Close",
  "plot.btn.applyToLayout": "Apply to Layout",
  /**
   * ⚠⚠ The two OUTPUT buttons and their in-flight labels. They read in
   * English off a French dialog until 2026-08-28 — a literal in a JSX child
   * EXPRESSION, which is the shape `jsxChildExpressions` was written for.
   * ⚠ `plot.btn.pdf` names the OUTPUT, not a verb (decided 2026-08-14), and the
   * ellipsis stays: it opens the save chooser.
   */
  "plot.btn.print": "Print",
  "plot.btn.sending": "Sending…",
  "plot.btn.pdf": "PDF…",
  "plot.btn.writing": "Writing…",
  "plot.btn.printTo": "Print to {printer}",
  "plot.btn.noPrinter": "No printer to send to.",
  "plot.tip.writePdf": "Write a PDF of this sheet.",

  /**
   * ⚠ The status bar — the strip a drafter reads more often than anything else
   * in the product, and the last piece of shell chrome still in English.
   *
   * ⚠⚠ The CHIP LABELS are not here and must not be: `ISO`, `ORTHO`, `POLAR`,
   * `OSNAP`, `LWT` are the canonical tokens, the same words a drafter TYPES at
   * the command line. Only the `hint` beside each one is display text. Same
   * identity/display split as `snap.*.label` against the prompt keyword.
   *
   * ⚠ `status.iso.hint` and `status.iso.hint.plane` are TWO WHOLE KEYS for one
   * tooltip, because the isoplane clause is optional. The old code interpolated
   * `${d.isometric ? ` — isoplane ${d.isoplane}` : ""}` into the middle of the
   * sentence — rule 3 in `t.ts`: an optional part gets its own key, never a
   * fragment of punctuation baked into a substituted value.
   */
  "status.update.available":
    "{label} — click for release notes and to install (Help ▸ Check for Updates…)",
  "status.readout.ucs": "X, Y in the current UCS — type UCS World to go back to world coordinates",
  "status.readout.z": "X, Y, Z — the drawing is not flat",
  "status.layer.current": "Current layer",
  /**
   * ⚠⚠ TWO tooltips, because CONNECTED and ALLOWED are different states and the
   * difference is the whole safety property. A client can be attached and unable
   * to read anything.
   *
   * ⚠ And NOTHING when the bridge is off. §16.3's UCS-icon argument is for state
   * that is ON; an indicator always present teaches people to stop seeing it.
   */
  "status.aiBridge.connected": "AI",
  "status.aiBridge.reading": "AI ●",
  "status.aiBridge.tooltip.connected": "An AI client is connected at {url}. It cannot read this drawing.",
  "status.aiBridge.tooltip.allowed": "An AI client is connected at {url} and may read this drawing.",
  /**
   * ⚠⚠ ONE command carries both the permission and the record, because "what
   * may this client read" and "what did it read" are one question a drafter asks
   * in one moment: they say yes, and later they check. A record behind a second
   * name they have to know about is how an observability promise stays unread.
   *
   * ⚠⚠ "It can read all of it" is deliberate. PHASE6_GEOMETRY_PAYLOAD.md (removed 2026-10-27; in git history) settled
   * that the tiers control COST, not REACH — so the consent sentence must not
   * imply a limit the design does not enforce. The moment of approving is the
   * only place that can be honest about it.
   *
   * ⚠ "Anything it read while it was allowed, it still has" is the half people
   * forget: REVOKING IS NOT RECALL.
   *
   * ⚠ refuse.noDrawing teaches as well as refuses — per-drawing rather than
   * once-for-Draft is the thing a drafter will assume wrong.
   */
  "aiAccess.prompt.action": "AI access for this drawing <{state}>, or",
  "aiAccess.state.allowed": "allowed",
  "aiAccess.state.notAllowed": "not allowed",
  "aiAccess.echo.allowed":
    "{client} may now read this drawing. It can read all of it — every entity, on every layer, in every space. Run AIACCESS again to see what it has read, or to withdraw this.",
  "aiAccess.echo.revoked":
    "{client} can no longer read this drawing. Anything it read while it was allowed, it still has.",
  "aiAccess.refuse.noDrawing": "Open a drawing first — access is granted per drawing, not once for Draft.",
  "aiAccess.record.none": "{client} has read nothing from this drawing.",
  /**
   * ⚠⚠ NO NOUN after the counts, and that is a fix rather than a shortening.
   * The proposal read "{returned} of {requested} objects", which says "1 of 1
   * objects" whenever either is one — in English and worse in French. A log line
   * carries its own context: the summary variant below spells out what it is,
   * and these are objects because the record holds nothing else.
   *
   * ⚠ Never coordinates. AccessRecord carries counts and a call name by design,
   * and this sentence must not suggest Draft kept a copy of what was sent.
   */
  "aiAccess.record.line": "{when} — {call}, {returned} of {requested}",
  "aiAccess.record.summaryLine": "{when} — a summary of the whole drawing",
  "aiAccess.record.total.one": "{count} read.",
  "aiAccess.record.total.other": "{count} reads.",
  /**
   * ⚠⚠ THREE STATES, NOT A BOOLEAN, and the middle one is why. Consent is keyed
   * on the plugin's SOURCE HASH, so a plugin whose file changed is neither new
   * nor still approved. A `false` carries no history, and every caller holding
   * one would word its prompt as "new" — a lie about the drafter's own past
   * whenever the truth is "this one changed". They are separate keys here so
   * the collapse is impossible in the catalogue as well as in the code.
   *
   * ⚠ Asked at the FIRST READ, not at startup. A prompt about a file that has
   * never run is asked at the moment of least information — the drafter has a
   * filename and nothing else — and five files would mean five prompts before
   * they can draw. A prompt answered without information is not consent, it is
   * a click, and it trains a drafter to dismiss the one that matters. A plugin
   * that only draws never asks, and must not.
   *
   * ⚠ The explanation is an ECHO and the question is a PROMPT, following
   * `aiAccess` above: the session appends the terminator, so a prompt carrying
   * a full stop renders `.:`.
   *
   * ⚠⚠ "It can read all of it" is the same honesty owed to a network client —
   * the tiers control COST, not REACH.
   */
  "plugins.consent.echo.new":
    "{plugin} wants to read this drawing. It can read all of it — every entity, on every layer, in every space.",
  "plugins.consent.echo.changed":
    "{plugin} has changed since you approved it. This is not the code you allowed.",
  /**
   * ⚠ The ask runs as an UNREGISTERED `CommandDef`, so it still needs a title —
   * `registry.get("plugin.<id>.__consent")` is undefined by design, but the
   * command line renders the name of whatever is running. Keyed like any other,
   * because "unregistered" describes its reachability, not its language.
   */
  "plugins.consent.title": "Plugin access",
  "plugins.consent.prompt.allow": "Allow {plugin} to read this drawing?",
  /**
   * ⚠⚠ NO `action.withdraw` KEY, DELIBERATELY. `Withdraw` is a command-line
   * KEYWORD, and keywords in this app are canonical English literals beside
   * `Allow`, `Revoke` and `Record` — never `t()` calls. A translated keyword is
   * the "Répondez Oui ou Non" defect: it tells a French drafter to type a word
   * the parser rejects. The §6f session refused a key I offered, on exactly
   * this ground, and was right to.
   *
   * ⚠ AIACCESS opens when EITHER a client is connected OR a plugin holds an
   * approval. It used to refuse outright without a bridge — so with approvals
   * on disk and no socket, the one surface that answers "what has read this
   * drawing" could not be opened, and a plugin could not be withdrawn at all.
   */
  "aiAccess.state.noClient": "no AI client",
  "aiAccess.refuse.nothing":
    "Nothing has access to this drawing — no AI client is connected, and no plugin has been approved.",
  "aiAccess.prompt.withdraw": "Withdraw access from which plugin?",
  /**
   * ⚠ A typed name matching nothing is NAMED rather than ignored. A withdrawal
   * that silently did nothing is the worst answer to this particular question:
   * the drafter walks away believing they revoked something.
   */
  "aiAccess.refuse.noSuchPlugin": "{plugin} has no access to withdraw.",
  /**
   * ⚠⚠ A drafter must not have to know whether a read came over a socket or out
   * of a folder — but they must be able to TELL. "Read by an AI client" and
   * "read by a plugin you installed" are different facts about where a drawing
   * went, and one row shape for both erases the difference the record exists to
   * preserve. An approval whose file is gone is still listed: an approval
   * nobody can see is one nobody can revoke.
   */
  "aiAccess.source.client": "AI client — {url}",
  "aiAccess.source.plugin": "Plugin — {plugin}",
  "aiAccess.plugin.missing": "{plugin} — this file is no longer in the plugin folder.",
  /**
   * ⚠⚠ A FAILED SAVE IS NOT SYMMETRICAL. Losing one after an approval costs a
   * grant and the plugin asks again — harmless. Losing one after a WITHDRAWAL
   * leaves the old approval on disk: a withdrawal that did not happen, silently.
   * So this says what is still true and what stops being true, rather than
   * "could not save" — and it is echoed BEFORE the list, because it changes
   * what the list means.
   */
  "aiAccess.persist.failed":
    "Your last change to this list was not saved. It holds until Draft closes; after that, the previous permissions return.",
  /**
   * ⚠ A command registered by a plugin outlives nothing — it is withdrawn before
   * the worker is terminated — so a drafter should only meet this if the worker
   * died between the command being offered and being run. It says the plugin is
   * gone rather than that the command is unknown, because the command WAS real
   * and the drafter did not mistype it.
   */
  "plugins.invoke.refuse.gone": "{plugin} is no longer running.",
  /**
   * §13.2 STEP import. The `fileImport.*` prefix and `use`/`refuse`/`echo` are
   * the table's existing shape — the 3DM row is the closest analogue, since it
   * also bypasses `convertToDxf`.
   *
   * ⚠ `lost` is a NEW segment beside them, on arity: 3DM has one loss and folds
   * it into `echo`; STEP has six. A category with six members earns a segment.
   * §13.2's losses are a claim about FIDELITY, not a thing that happened.
   *
   * ⚠⚠ THREE REFUSALS, NOT NINETEEN. The kernel declares nineteen `stepUnsupported*`
   * keys; a census over 23 real files found exactly three that FIRE. Sixteen
   * sentences for refusals nobody has ever triggered is sixteen chances to be
   * wrong in a way no test can catch — so the rest take `stepUnmapped`, which
   * REFUSES loudly rather than passing the raw identifier through.
   *
   * ⚠ And `stepFaceNotSimple` is NOT a `step*` key in the kernel — it is a
   * general geometry refusal arriving through the per-face path. A prefix-keyed
   * map would have missed it on a file that exists today.
   */
  /**
   * §7.3 AIKEY. Named for what a drafter DOES, not for what the Rust command
   * stores — they are adding a key to a provider, not managing secrets — and it
   * sits in the family they already have: MCPBRIDGE, AIACCESS, PLUGINS.
   *
   * ⚠⚠ THE RULE "NEVER ECHO A KEY" WAS UNKEEPABLE AS I FIRST WROTE IT.
   * `session.submitText` echoes every typed answer as "input", unconditionally,
   * before the command resumes — so a key typed at an ordinary prompt is in the
   * command log whatever the command then chooses to do. Draft had no way to ask
   * for a secret at all. `StringRequest.secret` masks at the one line that
   * echoes, which is the only place it CAN be honoured.
   *
   * ⚠ The mask is a fixed width, not the value's: a mask that matched would
   * publish how long the key is. And it masks the ECHO, not the typing — a
   * drafter pasting a key needs to see it arrived whole; what must not persist
   * is the transcript line.
   *
   * ⚠ Provider ids and `Remove` are canonical English literals, not t() calls.
   * A translated keyword is a word the parser rejects.
   */
  "cmd.settings.aikey.title": "AI Key",
  "cmd.settings.assistant.title": "Assistant",
  /**
   * §7.3's join — a drafter asks, a model proposes, the drawing changes, they
   * keep it or it goes back.
   *
   * ⚠⚠ `echo.note` is a FRAME around the model's OWN WORDS. Draft cannot
   * translate what it did not write, so the words stay as the model wrote them
   * and the frame says whose they are — an unframed line would read as Draft
   * speaking. This is the ONE place where text a drafter reads is not keyed,
   * and it is the crossing of the boundary set on the system prompt's ceiling
   * exemption: that exemption held while everything the model emitted was
   * consumed by a PARSER, and a note is not.
   *
   * ⚠⚠ `refuse.notRestored` should not be reachable. It fires when a reject
   * ran and the drawing did NOT come back — the exact failure this whole slice
   * was built to prevent. It is worded as an alarm rather than as a tidy
   * failure, because a drafter told "discarded" over a drawing that was not is
   * worse off than one told nothing: they will carry on and save it.
   *
   * ⚠ `prompt.accept` names the STEP COUNT, because "keep this?" over a
   * drawing that changed in five places is a question a drafter cannot answer
   * without counting for themselves.
   */
  "assistant.prompt.question": "What would you like help with?",
  "assistant.echo.asking": "Asking {provider}…",
  "assistant.echo.note": "{provider} says: {note}",
  /**
   * ⚠ A line typed at the command line that starts with a backtick asks the
   * Assistant (`commands/askPrefix.ts`). `askedSeePanel` follows a question the
   * assistant took; `keptInPanel` follows the status lines when it could not
   * take one — those lines ARE the explanation, so this only says where the
   * words went. ⚠⚠ "Not sent" is literal: nothing left the machine.
   *
   * ⚠ `thread.*` are the panel's conversation rows. The colon is IN the key
   * for French (`help.echo.group` has the argument).
   */
  "assistant.echo.askedSeePanel": "Asked the Assistant — see its panel.",
  "assistant.echo.keptInPanel": "Not sent — your question is kept in the Assistant panel.",
  "assistant.thread.asked": "You asked: {question}",
  "assistant.thread.notSent": "Not sent: {question}",
  "assistant.prompt.accept": "{steps} steps ran. Keep this?",
  "assistant.accept.title": "Assistant proposal",
  /**
   * ⚠⚠ **The verbs MATCH THE ECHOES they cause**, and that is the whole reason
   * they are not "Accept" and "Reject". `echo.accepted` is *"Kept."* and
   * `echo.rejected` is *"Discarded — the drawing is back as it was."*
   * **A drafter who clicks Discard reads the word they clicked in the line that
   * comes back**, which is what makes it obvious the button did the thing and
   * not a different thing. A third vocabulary for one action would not.
   *
   * ⚠⚠ **These are LABELS and they are NOT the prompt's keywords.** The accept
   * prompt offers `["Yes", "No"]` — canonical and untranslated, because those
   * are TYPED. **The buttons SUBMIT `Yes`/`No` and are LABELLED `Keep`/`Discard`
   * — the same label-versus-name split this repository already holds for
   * commands, arriving one level down.**
   *
   * ⚠ The buttons exist only while the accept prompt is actually pending. A
   * button that submits `"Yes"` submits it into WHATEVER prompt is up, and
   * `acceptAsk` refuses to register its def for exactly that reason: *"a drafter
   * could type it out of nowhere and accept a proposal that was never made."*
   * **An always-live button is that same door, reached with a mouse.**
   */
  "assistant.button.keep": "Keep",
  "assistant.button.discard": "Discard",
  "assistant.echo.accepted": "Kept.",
  "assistant.echo.rejected": "Discarded — the drawing is back as it was.",
  "assistant.refuse.ask": "{provider} could not answer ({reason}).",
  "assistant.refuse.proposal": "Draft would not run that ({reason}).",
  "assistant.refuse.notRestored":
    "Something has gone wrong: the drawing was NOT put back. It is not what it was before the assistant ran. Do not save it — close it without saving, or use UNDO until it looks right.",
  /**
   * §7.3 the assistant's status line. SIX STATES, one message each, from a union
   * rather than a list — so a seventh cannot be added without a sentence.
   *
   * ⚠⚠ `ready` is TWO KEYS, not one with an optional {model}. A local provider
   * names its model and a cloud one does not, and one string carrying a hole is
   * the ternary-inside-echo shape a guard here already refuses.
   *
   * ⚠ `notBuilt` is tested FIRST, before "no local model is running": every row
   * is unbuilt today, and telling a drafter to install a runner for a provider
   * Draft cannot talk to yet sends them to install software for a feature that
   * would not use it. Wasting an afternoon is a worse failure than an honest
   * "not yet", and the honest one is shorter.
   *
   * ⚠⚠ `needsConsent` takes NO {provider}, deliberately. §7.3's consent is per
   * DRAWING, so one approval covers the file whatever provider asks — naming a
   * provider would imply an approval NARROWER than the one being given. And
   * because the command loops over four rows, an identical sentence is said
   * ONCE: three copies would read as three problems.
   */
  "assistant.status.notBuilt": "Draft cannot use {provider} yet.",
  "assistant.status.needsKey": "{provider} needs an API key. Run AIKEY to add one.",
  "assistant.status.needsConsent":
    "This drawing has not been approved to leave this machine. Run AIACCESS to allow it.",
  "assistant.status.ready": "Ready — {provider}.",
  "assistant.status.readyModel": "Ready — {provider}, using {model}.",
  "assistant.label.provider": "Provider",
  "assistant.label.cloudConsent": "Allow cloud AI on this drawing",
  "assistant.hint.cloudConsent": "Grant per-drawing consent to send geometry summary and prompts to cloud providers.",
  "assistant.confirm.title": "Confirm action",
  "assistant.prompt.confirm": "Allow {commands} to run?",
  "assistant.button.run": "Run",
  "assistant.button.cancel": "Cancel",
  "assistant.echo.confirmCancelled": "Cancelled — nothing was run.",
  "assistant.echo.completedReadOnly": "Inspection complete.",
  "assistant.echo.inspecting": "Inspecting drawing (round {round})…",
  "assistant.refuse.lockedNode": "Blocked — locked nodes cannot be modified by AI: {nodes}.",
  "assistant.badge.commands": "{count} commands available",
  "assistant.skills.toggle": "Skills & Brief",
  "assistant.skills.heading": "Skills",
  "assistant.skills.saveNamePlaceholder": "Skill name",
  "assistant.skills.save": "Save Skill",
  "assistant.skills.delete": "Delete",
  "assistant.skills.export": "Export",
  "assistant.skills.import": "Import",
  "assistant.skills.imported": "Imported {count} skills.",
  "assistant.skills.importFailed": "Could not import skills ({reason}).",
  "assistant.brief.heading": "Project Brief",
  "assistant.brief.placeholder": "Standards, units, constraints, or style rules for this drawing…",
  "assistant.attach.image": "Attach",
  "assistant.attach.viewport": "Viewport",
  "assistant.attach.remove": "Remove attachment",
  "assistant.attach.limit": "Up to {max} images per prompt.",
  "assistant.attach.failed": "Could not capture viewport image.",
  "assistant.voice.start": "Dictate",
  "assistant.voice.stop": "Listening…",
  "assistant.response.outputs": "Outputs ({count})",
  "assistant.skill.bimAudit.name": "BIM Audit",
  "assistant.skill.bimAudit.desc": "Run clash, spec, and takeoff checks",
  "assistant.skill.bimAudit.prompt": "Inspect this BIM model using bim.clash, bim.specAudit, and bim.takeoff with continue:true, then summarize any issues.",
  "assistant.skill.parametricGraph.name": "Parametric Graph",
  "assistant.skill.parametricGraph.desc": "Build or refine the node graph",
  "assistant.skill.parametricGraph.prompt": "Inspect the current node graph and update it cleanly via graph.nodeText while preserving all [locked] nodes.",
  "assistant.skill.drawingCleanup.name": "Drawing Cleanup",
  "assistant.skill.drawingCleanup.desc": "Audit layers, unused blocks, and integrity",
  "assistant.skill.drawingCleanup.prompt": "Audit this drawing using inquiry.list and propose safe cleanup commands (layers, unused blocks, file.audit).",
  "assistant.skill.camCheck.name": "CAM Check",
  "assistant.skill.camCheck.desc": "Validate profiles and preview toolpaths",
  "assistant.skill.camCheck.prompt": "Run cam.profilecheck with continue:true, report any open or invalid loops, and offer cam.preview if ready.",
  "assistant.skill.planTo3d.name": "Plan to 3D",
  "assistant.skill.planTo3d.desc": "Switch to 3D view and prepare shading",
  "assistant.skill.planTo3d.prompt": "Open the 3D view (view.pane3d), frame an isometric angle (view.preset), and suggest extrusions or lighting setup.",
  "assistant.tab.brief": "Brief",
  "assistant.tab.config": "Config",
  "assistant.label.model": "Model",
  "assistant.label.modelAuto": "Auto",
  "assistant.label.modelOverride": "Model override",
  "assistant.label.modelOverridePlaceholder": "Default model",
  "assistant.label.baseUrl": "Custom endpoint URL",
  "assistant.label.baseUrlPlaceholder": "http://127.0.0.1:11434 or https://.../v1",
  "assistant.label.baseUrlInvalid": "Enter a valid http:// or https:// URL.",
  "assistant.button.testConnection": "Test Connection",
  "assistant.button.testing": "Testing…",
  "assistant.connection.ok": "Connected ({ms} ms) — {detail}",
  "assistant.connection.failed": "Connection failed ({reason}).",
  "assistant.badge.commandsShort": "{count} cmds",
  "assistant.status.allProviders": "All providers ({count})",
  "assistant.status.dotReady": "Ready",
  "assistant.status.dotAction": "Action needed",
  "assistant.status.dotOffline": "Unavailable",
  "assistant.button.send": "Send",
  "assistant.button.retry": "Retry",
  "assistant.button.refine": "Refine",
  "assistant.button.discardRefine": "Discard & Refine",
  "assistant.accept.highlightHint": "Created entities are outlined green; modified entities amber.",
  "assistant.attach.pdfFailed": "Could not render PDF page.",
  "assistant.skill.run": "Run skill",
  /**
   * ⚠⚠ TWO STATES, NOT ONE. A server RUNNING WITH NO MODEL answers 200 with an
   * empty list — and telling that drafter to install what they already have is
   * the answer that makes them distrust the panel.
   *
   * ⚠ `notRunning` names no product: the endpoint table has more than one row,
   * so naming one would be wrong for the second and would date the way the ports
   * do. `noModel` names the URL, because a drafter running two needs to know
   * which is empty.
   */
  "providers.local.refuse.notRunning":
    "No local model is running. Draft can use one with no account and nothing leaving this machine — start one and this panel turns on.",
  "providers.local.refuse.noModel":
    "A local model server is running at {url} but has no models. Pull one, then reopen this panel.",
  "cmd.file.stepin.title": "STEP Import",
  "aiKey.state.stored": "{provider}: key stored",
  "aiKey.state.none": "{provider}: no key",
  "aiKey.prompt.provider": "Add a key for which provider?",
  "aiKey.prompt.key": "Paste the key for {provider}, or Remove to delete it",
  /**
   * ⚠⚠ "Draft will not show it again" is load-bearing rather than polite: a
   * drafter who assumes they can read it back later keeps no copy of their own.
   */
  "aiKey.echo.stored": "A key for {provider} is stored. Draft will not show it again.",
  "aiKey.echo.removed": "The key for {provider} is removed.",
  /**
   * ⚠ Names the provider, because a bare "nothing changed" after two prompts
   * leaves a drafter unsure which one they were on. Covers both paths: Remove
   * with no key held, and an empty paste.
   */
  "aiKey.echo.unchanged": "Nothing changed for {provider}.",
  "aiKey.refuse.noSuchProvider": "{provider} does not take a key.",
  "fileImport.refuse.stepUnexpectedToken":
    "{file} is not readable as STEP — the file ends part-way through a record.",
  /**
   * ⚠ The same kernel key as the sentence above, told apart by its `expected`
   * (`"a finite number"`) in `stepRefusal`: a number like `1.E400` that no
   * length can be. The file is complete, so the truncation sentence is false.
   */
  "fileImport.refuse.stepNumberNotFinite":
    "{file} contains a number too large to represent. The file is malformed.",
  "fileImport.refuse.stepUnresolvedReference":
    "{file} refers to a definition it does not contain. The file is incomplete.",
  "fileImport.refuse.stepFaceNotSimple":
    "{file} contains a face whose boundary crosses itself. Draft cannot build it.",
  "fileImport.refuse.stepTrimAlongSeam":
    "{file} contains a curved face trimmed along its own seam — the line where the surface closes back on itself. Draft cannot build it.",
  /**
   * ⚠⚠ **THESE THREE WERE UNMAPPED UNTIL A SECOND FORMAT CAME THROUGH THE SAME
   * PARSER.** The kernel's part-21 reader has emitted them since it shipped,
   * and no STEP file in Draft's corpus malformed in any of these three ways —
   * so all three fell through to `stepUnmapped`, which names a raw kernel
   * identifier at a drafter.
   *
   * ⚠ They were found by running the parser over the 19 IFC files on this
   * machine, 16 of which are ifcopenshell's part-21 conformance suite and 9 of
   * which are deliberately malformed. **A corpus built to break a parser is
   * where a refusal map gets tested**, and Draft had never had one.
   *
   * ⚠ Worded without naming STEP, because both importers reach them now.
   * `stepUnexpectedToken` above still says "as STEP" and is reachable from an
   * IFC import, which is a smaller version of this same gap.
   *
   * ⚠⚠ Only `{file}` is substituted, because `stepRefusal` passes only that.
   * The kernel's refusal carries the section name, the offset and the duplicate
   * id, and none of them reach here — stated so the next person adding a
   * placeholder finds out from a comment rather than from an empty slot.
   */
  "fileImport.refuse.stepMissingSection":
    "{file} is not a complete interchange file — one of the sections it must contain is missing.",
  "fileImport.refuse.stepDuplicateInstance":
    "{file} declares the same entity twice. Draft cannot tell which one the rest of the file refers to.",
  "fileImport.refuse.stepUnexpectedCharacter":
    "{file} contains a character that cannot appear where it does. The file is malformed.",
  "fileImport.refuse.stepUnmapped": "Draft cannot read {file}: {key}.",
  /**
   * ⚠⚠ TWO SENTENCES, NOT ONE, AND THE DISTINCTION IS THE POINT. A file with no
   * bodies and a file whose bodies could not be built look identical to a
   * drafter — an empty canvas — and telling them their supplier sent an empty
   * file when the truth is that Draft cannot read it is a false statement about
   * somebody else's work.
   *
   * ⚠ "Cannot YET", and it does not say why: "no parameter curves" is not
   * something a drafter can act on, and the limit is real but temporary.
   */
  "fileImport.echo.stepNoSolids":
    "{file} was read successfully. It contains no solid bodies — an assembly structure or a drawing with no geometry.",
  "fileImport.echo.stepBodiesNotBuilt":
    "{file} was read, but none of its {faces} surfaces could be built. Draft cannot yet read solids from this file.",
  "fileImport.use.stepLabel": "STEP",
  /**
   * §13.2 what a DWG import could not carry. All three reach a drafter through
   * NOTHING today — the counters exist and are returned and no surface reads
   * them, which is the built-and-unreachable shape at counter scale.
   *
   * ⚠⚠ `attributesCollapsed` is an ERROR rather than a note: rows the drafter
   * HAD are gone. Draft holds one value per tag and a DWG title block stores a
   * revision row per tag, so the first is kept and the rest are dropped.
   *
   * ⚠ `cyclicReferences` is reported even at zero, because the reference
   * application refuses a self-referential block: non-zero means either a
   * damaged file OR a wrong ownership resolution in this reader, and those are
   * very different things. A drafter can act on the first; only we can act on
   * the second, and neither is served by silence.
   *
   * ⚠⚠ The two plural bases are invisible to `tsc` — `tPlural` takes a plain
   * `string`, so a missing form is not a compile error, it is the wrong grammar
   * in front of a drafter. `pluralCoverage.test.ts` is the only thing between
   * those two and a French plural that never renders.
   */
  /**
   * ⚠⚠ "READ but not imported", never "could not be read". These records WERE
   * read, correctly and completely — `unmapped` counts objects Draft has no
   * equivalent for, and it shrinks as types are MAPPED rather than as bugs are
   * fixed. Telling a drafter their records could not be read points them at
   * their file when the fact is about ours.
   *
   * ⚠ The §13.2 session held this key back rather than wire a readable sentence
   * that was false, and a test now asserts `unmapped` does not claim
   * unreadability.
   */
  "mergeImport.echo.dwgUnsupported":
    "{count} {type} records were read but not imported — Draft has no equivalent for them.",
  /**
   * ## ⚠⚠ AND THE SAME KEY ACQUIRED A SECOND FALSEHOOD BY BEING REUSED
   *
   * On 2026-09-06 it told a drafter *"Draft has no equivalent for them"* about
   * **INSERT — in a drawing where 224 of 230 block references came through by
   * the same code.** The twelve were title blocks sitting on paper sheets the
   * importer did not carry. **Not silent; confidently wrong**, and in the
   * direction that blames Draft's capability instead of saying where the title
   * block went.
   *
   * ⚠⚠ *A bucket labelled "unsupported" collects whatever falls into it, and a
   * partition cannot see a misclassification.* **The guard above — asserting
   * this key does not claim unreadability — was true the whole time and about a
   * different sentence.** *A test that pins one wrong reading does not pin the
   * next one.*
   *
   * ⚠ A truthful `dwgPaperSpaceSkipped` pair was written for it and lived about
   * two hours: §9's sheets landed, `mergeDwg` now CARRIES those twelve, and the
   * loss stopped existing. **Fix first, then see what needs saying** — the
   * second time that ordering cost a key the same evening.
   */
  "mergeImport.echo.attributesCollapsed.one":
    "{count} attribute value was dropped: a block can show one value per tag here, and a title block's revision rows share theirs — the first row is kept.",
  "mergeImport.echo.attributesCollapsed.other":
    "{count} attribute values were dropped: a block can show one value per tag here, and a title block's revision rows share theirs — the first row of each is kept.",
  "mergeImport.echo.cyclicReferences.one":
    "{count} block reference points at a block that contains it. It was not placed — a drawing cannot contain itself.",
  "mergeImport.echo.cyclicReferences.other":
    "{count} block references point at blocks that contain them. They were not placed — a drawing cannot contain itself.",
  /**
   * ⚠ MAPPED, never rendered. These are Draft's keys for the kernel's own
   * identifiers — rendering a kernel key would put an untranslated string from
   * another repository on a drafter's command line, with no compiler between
   * them the day it is renamed.
   *
   * ⚠⚠ `stepUnitNotApplied` is mapped although nothing has ever fired it, which
   * is the one exception to the rule above it. A units failure is the only
   * SILENT WRONG ANSWER in the set — every length 25.4x off with no error — so
   * the cost of meeting it unmapped is a drawing that looks right and is not.
   */
  "fileImport.lost.stepParametricHistory":
    "The bodies arrive as meshes. How they were modelled is not in the file.",
  "fileImport.lost.stepExactSurfaces":
    "Curved faces are approximated by triangles, not held as exact surfaces.",
  /**
   * ⚠⚠ **The sentence above became HALF false the moment Draft began keeping
   * exact surfaces, and half of it is still true.** A drafter was being told, at
   * ERROR severity, that their surface data was gone — while 144 of them sat on
   * the entity in the same commit. *They would have gone back to their CAD
   * system to re-export something Draft already had.*
   *
   * ⚠ So this REPLACES it rather than suppressing it, because suppression would
   * trade a false sentence for a missing one:
   *
   *     "curved faces are approximated by triangles"   still TRUE — the mesh is
   *                                                    what draws, plots and exports
   *     "not held as exact surfaces"                   FALSE, now
   *
   * ⚠⚠ **Both keys stay, and the choice is PER IMPORT rather than permanent.**
   * The old sentence is still exactly right when the exact read fails — a
   * geometry-only file, a surface kind the reader refuses — so a build that
   * emitted only the new one would lie in the other direction. *The condition
   * is "were the surfaces attached", not "does this Draft version keep them".*
   *
   * ⚠ It says the picture is the approximation and the geometry is not, because
   * that is the distinction a drafter acts on: `worstDeviation` quantifies what
   * they SEE, and nothing is lost from what they have.
   */
  "fileImport.lost.stepSurfacesKept":
    "Curved faces are drawn as triangles, and the exact surfaces they were read from are kept with the body — so the picture is an approximation and the geometry is not.",
  "fileImport.lost.stepShellHasCracks": "A body's surface does not close completely.",
  "fileImport.lost.stepRefusedFaces": "Some faces could not be built and are absent.",
  "fileImport.lost.stepOpenShellHasNoVolume":
    "A body is an open shell — it encloses no volume, so it cannot be measured or cut.",
  /**
   * ⚠⚠ **Two ends of the same refusal, and they must not share a key.**
   *
   * `stepNothingMeshed` means NO face was built — the file describes its shapes
   * in a way this reader cannot follow at all. `stepIncompleteBody` means most
   * of them were and the body was still withheld, which is a different piece of
   * news and points at a different remedy.
   *
   * ⚠ Draft withholds a partial body under the ruling of 2026-09-06: a shell
   * with holes in it has no volume, so it cannot be measured or cut, and a
   * drafter who does not notice the holes will treat it as a solid. The kernel
   * keeps `facesMeshed` honest at the real figure — **withholding the mesh
   * while lying about the count would be the same failure one level down.**
   */
  "fileImport.lost.stepNothingMeshed":
    "None of the file's faces could be built, so nothing was placed. The file describes its shapes in a way this reader cannot follow.",
  "fileImport.lost.stepIncompleteBody":
    "A body was left out because some of its faces could not be built. A shape with holes in it has no volume, so it cannot be measured or cut, and Draft does not place a partial one.",
  /**
   * ⚠ Kernel `step.lost.looseGeometry` (pin `73ec76e`): items of a
   * `GEOMETRIC_CURVE_SET` / `GEOMETRIC_SET` or a wireframe model, outside every
   * body. **No count**, because the kernel's key is bare and `stepLoss` passes
   * only `{file}` — a number here would be invented. Says the geometry is IN the
   * file, so a drafter knows to look for it there rather than blame the export.
   */
  "fileImport.lost.stepLooseGeometry":
    "The file also holds curves, points or surfaces outside every body — wireframe or construction geometry — and they were not imported.",
  /**
   * ⚠⚠ PLURAL BASES, and `tsc` CANNOT SEE THEM — `tPlural` takes a plain string,
   * so a typo in a base is invisible to the compiler. `pluralCoverage.test.ts`
   * is what catches it, and it fails once per language until both forms exist in
   * all eight. A hole in the type, covered by a gate.
   *
   * ⚠ `stepBodiesDropped` is the MIXED file: some solids built and some did not.
   * Neither sentence above covers it, because both assume nothing was built.
   */
  "fileImport.echo.stepImported.one": "{count} body imported from {file}.",
  "fileImport.echo.stepImported.other": "{count} bodies imported from {file}.",
  "fileImport.echo.stepBodiesDropped.one":
    "{count} further body could not be built and was left out.",
  "fileImport.echo.stepBodiesDropped.other":
    "{count} further bodies could not be built and were left out.",
  /**
   * ⛔ PLACED bodies whose triangles stray further from their true surface than
   * the import asks the kernel for — said since 2026-09-23; before, the
   * kernel's verdict was carried and read by nothing. See `stepToleranceLines`.
   *
   * ⚠⚠ {deviation} and {tolerance} are BOTH in the drawing's units, each with
   * its unit named (`unitAmount`), and given enough significant figures to
   * differ — the drawing's display precision can round them to one text.
   *
   * ⚠ A NOTICE, not an error: the body is placed and usable, only coarser than
   * asked. The named form is used when exactly one body is over and the file
   * names it.
   */
  "fileImport.echo.stepOverTolerance.one":
    "{count} body is drawn less accurately than the import aims for — its triangles stray up to {deviation} from the true surface, where the aim is {tolerance}. It is placed and usable.",
  "fileImport.echo.stepOverTolerance.other":
    "{count} bodies are drawn less accurately than the import aims for — their triangles stray up to {deviation} from the true surface, where the aim is {tolerance}. They are placed and usable.",
  "fileImport.echo.stepOverToleranceNamed":
    "The body {name} is drawn less accurately than the import aims for — its triangles stray up to {deviation} from the true surface, where the aim is {tolerance}. It is placed and usable.",
  "plugins.consent.echo.revoked":
    "{plugin} can no longer read this drawing. Anything it read while it was allowed, it still has.",
  "plugins.consent.echo.allowed":
    "{plugin} may now read this drawing, and will not ask again unless its file changes. Run AIACCESS to see what it has read, or to withdraw this.",
  "status.plane.edgeOn":
    "The construction plane is edge-on to the drawing pane: no grid, no axes, and point picks are refused. Click to return the frame to World (UCS World).",
  "status.pickstyle.off": "Group selection off — a pick selects one object (PICKSTYLE)",
  "status.mspace": "Editing the model through a viewport — click to return to the sheet (PSPACE)",
  "status.editingSource": "Editing the geometry this solid was made from. Click to finish.",
  "status.snap.hint": "Grid snap (F9, SNAP)",
  "status.grid.hint": "Grid display in the 2D pane (F7, GRID)",
  "status.grid3d.hint":
    "Grid display in the 3D pane (GRID3D) — the axes are shared with the 2D pane (AXES)",
  "status.axes.hint": "Axis lines of the current UCS, independent of the grid (AXES)",
  "status.iso.hint": "Isometric drafting (F5 cycles, ISOPLANE chooses)",
  "status.iso.hint.plane": "Isometric drafting — isoplane {plane} (F5 cycles, ISOPLANE chooses)",
  "status.ortho.hint": "Ortho (F8, ORTHO)",
  "status.polar.hint": "Polar tracking (F10, POLAR)",
  "status.osnap.hint": "Object snap (F3)",
  "status.otrack.hint": "Object snap tracking (F11, OTRACK)",
  "status.dynucs.hint": "Dynamic UCS (F6)",
  "status.dyninput.hint": "Dynamic input (F12, DYNINPUT)",
  "status.lwt.hint": "Show lineweights — off draws everything hairline for crisp drafting",
  "status.vs.hint": "Visual style of the active 3D pane",

  /**
   * ⚠ The remaining dock panels — Blocks, Xrefs, Views, Filter, and the panel
   * menu's missing-command diagnostic.
   *
   * ⚠⚠ Three of these files hand-built their plurals (`${n} reference${n === 1
   * ? "" : "s"}`) and sat on `PLURALISES_ITSELF`. They use `tPlural` now, so the
   * ZERO case follows the LANGUAGE — French says *0 référence*, English *0
   * references* — and all three come off that list.
   *
   * ⚠ `blocks.use.refs` / `blocks.use.objects` are SHARED by BlocksPanel and
   * XrefsPanel, which built the same phrase twice. One key, one translation.
   *
   * ⚠ `filter.excluded.*` are plain `t` with a `{count}` and NOT `tPlural`: no
   * word in them inflects in either language, and asking a translator for two
   * identical strings invites them to differ.
   *
   * ⚠ The ` · ` separators stay in CODE. Baking one into a translated value
   * makes it something a translator can get wrong, and rule 3 wants an optional
   * part as its own key rather than punctuation inside a substituted value.
   */
  "blocks.use.refs.one": "{count} reference",
  "blocks.use.refs.other": "{count} references",
  "blocks.use.objects.one": "{count} object",
  "blocks.use.objects.other": "{count} objects",
  "blocks.use.unused": "Unused",
  "blocks.refuse.inUse.one": "\"{name}\" is used by {count} reference — erase it first",
  "blocks.refuse.inUse.other": "\"{name}\" is used by {count} references — erase them first",
  "blocks.use.componentPrefix.one": "Component, {count} parameter",
  "blocks.use.componentPrefix.other": "Component, {count} parameters",
  "blocks.use.externalPrefix": "External reference",
  "blocks.tip.placeAnother":
    "Place another reference to \"{name}\" — its geometry lives in {source}",
  "xref.use.notPlaced": "not placed",
  "xref.mode.attach": "Attached",
  "xref.mode.overlay": "Overlay",
  /**
   * ⛔⛔ **THIS LABEL IS HISTORICAL SINCE 2026-09-19 — NO IMPORT PRODUCES IT.**
   *
   * It used to read: *"a DWG cannot tell Draft which of the two a reference is…
   * no alignment of the flag run satisfies the modes AND the base points
   * together"*, and the importer defaulted to overlay. **The flag was fine;
   * `readDwgBlockHeader` was two bits late.** `dwgImport` now reads
   * `xrefOverlaid`, and it agrees with the reference application's own DXF
   * export on which of the corpus's six references are overlays, by name.
   *
   * ⚠⚠ **Kept, and still rendered.** A drawing SAVED before that day carries
   * `modeDefaulted` and comes back off disk with it, so `XrefsPanel` must still
   * have this sentence. It is also where a mode would be labelled again if a
   * DWG from outside that one office ever forced a guess — six references is
   * enough to stop guessing, not enough to prove the field can never be unread.
   *
   * ⚠ The retired default was chosen on DIRECTION, not frequency. Defaulting to
   * attach lets an overlay propagate into a drawing that references this one —
   * *invisible in the drafter's own file and visible only to whoever receives
   * it*. Defaulting to overlay means an attachment fails to propagate, its
   * nested references are hidden, and the recipient sees a missing reference
   * and asks about it. **That holds at any ratio; "wrong less often" would not,
   * and was measured on one drawing.** ▶ It was also wrong twice in six.
   *
   * ⚠⚠ Labelled rather than announced: an echo is read once and then the guess
   * is indistinguishable from a reading. This survives the save, because
   * `modeDefaulted` is persisted.
   */
  "xref.mode.overlayAssumed": "Overlay (assumed)",
  "xref.tip.cameThrough": "Came in through {via} — reload that instead",
  "xref.tip.reload": "Reload \"{name}\" from {path}",
  "xref.tip.commandsFor": "Xref commands for {name}",
  "xref.tip.whichReference": "WHICH reference, and a right-click has already answered",
  "views.tip.otherSpace": "A view of {space} — switch to it first",
  "views.describe.high": "{size} high",
  "filter.tip.clearAll": "Clear every criterion (FILTER Off)",
  "filter.echo.off": "Selection filter off.",
  "filter.btn.open": "Open FILTER",
  "filter.tip.open": "Open the FILTER command",
  "filter.excluded.locked": "{count} on locked layers",
  "filter.excluded.hidden": "{count} on layers that are off or frozen",
  "filter.excluded.consumed": "{count} consumed as a solid's source",
  "filter.excluded.some":
    "{parts} — selection rules, which no filter overrides. Use LAYER for the first two.",
  "filter.excluded.none":
    "Nothing. The selection rules — locked layers, invisible layers, consumed solid sources — are excluding nothing in this drawing.",
  /**
   * ⚠ The panel's EMPTY STATE, split around `<code>FILTER</code>` — a typed
   * command name is canonical and cannot sit inside a translated half. Same
   * shape as `newFile.hint.template*`.
   */
  "filter.empty.before":
    "Nothing to filter yet. A selection filter narrows what picking and windowing pick up — by object type, layer or color — without hiding anything or changing what commands can reach.",
  "filter.empty.after": "does the same thing typed.",
  "panelMenu.missingCommand": "{label} — missing command \"{id}\"",

  /**
   * ⚠ The Layers panel — tooltips, its row context menu, and two `aria-label`s.
   *
   * ⚠⚠ It renders 44 drafter-facing strings and `drafterFacingCensus` saw 30.
   * The others are short: *"{name} is current"*, *"Turn off"*, *"Plot"* — under
   * the census's three-long-words bar for prose. **The census is a floor over
   * the FILES to migrate, not a list of the strings inside them**; migrating a
   * file means reading it, not working the census's rows.
   *
   * ⚠ Three literals here are NOT keyed and must not be: `Layer ${key}`,
   * `Layer color` and `Layer ${s.key}` are the third argument to `patch()` —
   * UNDO LABELS, which were ruled to stay canonical because they are serialised
   * into the version log and cross the collaboration seam.
   */
  "layer.tip.on.off": "On — click to turn off",
  "layer.tip.on.on": "Off — click to turn on",
  "layer.tip.frozen.off": "Frozen — click to thaw",
  "layer.tip.frozen.on": "Thawed — click to freeze",
  "layer.tip.locked.off": "Locked — click to unlock",
  "layer.tip.locked.on": "Unlocked — click to lock",
  "layer.tip.plot.off": "Plots — click to disable",
  "layer.tip.plot.on": "Not plotted — click to enable",
  "layer.menu.freezeInViewport": "Freeze in viewport",
  "layer.menu.thawInViewport": "Thaw in viewport",
  "layer.vp.noViewport": "No viewport is active — MSPACE chooses one.",
  "layer.vp.frozenInDrawing":
    "Frozen in the drawing — a viewport can freeze what the drawing shows and cannot thaw what it hides.",
  "layer.vp.frozenHere": "Frozen in this viewport — click to thaw it here",
  "layer.vp.visibleHere": "Visible in this viewport — click to freeze it here only",
  "layer.menu.isCurrent": "{name} is current",
  "layer.menu.makeCurrent": "Make {name} current",
  "layer.menu.renameRefused": "Rename — layer 0 cannot be renamed",
  "layer.menu.rename": "Rename {name}…",
  "layer.menu.newLayer": "New layer…",
  "layer.menu.deleteRefused": "Delete {name} — {reason}",
  "layer.menu.delete": "Delete {name}",
  "layer.menu.colorIsDefault": "Color: background default (plots black)",
  "layer.menu.useDefaultColor": "Use the background default color",
  "layer.menu.turnOff": "Turn off",
  "layer.menu.turnOn": "Turn on",
  "layer.menu.doNotPlot": "Do not plot",
  "layer.menu.plot": "Plot",
  "layer.aria.newName": "Name for the new layer",
  "layer.aria.renameLayer": "New name for this layer",
  "layer.vp.frozenHereOnly":
    "Frozen in THIS viewport only — the drawing and other viewports are unaffected (VPLAYER)",
  "layer.vp.chooseViewport":
    "Double-click inside a viewport, or run MSPACE, to choose which window this applies to",
  "layer.tip.frozenNotCurrent": "Frozen layers cannot be made current",
  "layer.tip.clickMakeCurrent": "Click to make current",
  "layer.aria.colorOf": "Color of layer {name}",
  "layer.aria.linetypeOf": "Linetype of layer {name}",
  "layer.aria.lineweightOf": "Lineweight of layer {name}",
  "layer.aria.materialOf": "Material of layer {name}",
  /**
   * ⚠ A layer with no material of its own. A DWG or DXF file writes it as the
   * `Global` material every layer names by default (`Layer.material`).
   */
  "layer.material.none": "None",
  "layer.material.missing": "A material this drawing no longer holds",
  "layer.tip.material":
    "The material objects on this layer take when they name none of their own. Kept in the file; not yet drawn.",
  "layer.tip.backgroundDefault":
    "Background default — reads on the dark canvas and plots BLACK. Right-click to restore it after picking a color.",
  "layer.tip.currentNotFrozen": "The current layer cannot be frozen",
  "layer.tip.addLayer": "Add a layer (LAYER New)",
  "layer.tip.selectToDelete": "Click a layer to select it, then delete it",
  /**
   * ⚠⚠ The panel's two FOOTER buttons. Both were English text children under
   * a `t()`-resolved `title` — hidden because the `+` and the `−` sit before
   * the word, and the guard was anchored at a capital. **The glyph stays in
   * the JSX**: it is an icon, not a word.
   */
  "layersPanel.btn.new": "New",
  "layersPanel.btn.delete": "Delete",
  "layer.tip.deleteSelected": "Delete {name} (LAYER Delete)",
  "layer.tip.deleteRefusal": "{name}: {reason}",
  "layer.tip.rightClick": "Right-click a layer for more.",
  "layer.col.state": "State",
  "layer.col.color": "Color",
  "layer.col.objects": "Objects",
  "layer.flag.current": "current",
  "layer.flag.off": "off",
  "layer.flag.frozen": "frozen",
  "layer.flag.locked": "locked",
  "layer.flag.noplot": "no-plot",
  "layer.flag.none": "—",
  "layer.moved.one": "{count} object moved to \"{layer}\".",
  "layer.moved.other": "{count} objects moved to \"{layer}\".",
  /* ── The settings panel's own furniture ───────────────────────────────── */
  /* ⚠⚠ A group's and a sub's `group`/`sub` string is IDENTITY — `DS` sends   */
  /*   "Drafting" over the bus and the panel matches on it. These are the    */
  /*   DISPLAY names beside it, never a replacement for it. Same split as    */
  /*   `snap.*.label` against the prompt keyword.                            */
  /* ⚠⚠ Fires when settings.json could not be PARSED. It says two things and only
     one is about Draft: the drafter's macros and workspaces are still IN that
     file, and Draft is not going to write over it. Without the second sentence
     the reset reads as data loss, and the natural response — set the grid back
     and carry on — is the gesture that WOULD have destroyed the rest, because a
     change-gated write rewrites the file as the one setting that changed.
     ⚠ Refusing to write is the fix; saying so is what stops the refusal being a
     second mystery, and it is the clause a spec elsewhere specified and nobody
     built. The BACKUP that lets them recover rather than merely not-lose-more
     is a separate commit and brings two more keys with it. */
  /* ⚠⚠ The backup exists because `notSaving` alone stops the bleeding and gives
     the drafter nothing back. NOTHING IS EVER DELETED on any branch: the
     unreadable file is moved aside, not replaced — a backup that overwrites the
     evidence is not a backup, and a drafter whose macros are in that file must
     be able to open it in a text editor tomorrow.
     ⚠ The copy is taken AFTER a successful parse, never on write: a partial
     write is one of the ways this happens, so a copy made at write time can
     capture a half-written file. The last file that PARSED is the only thing
     worth keeping. */
  "settings.echo.restored":
    "Draft could not read your settings, so it has put back the copy it saved when you last started successfully. The file it could not read is kept at {corrupt} in case you want it.",
  /* ⚠⚠ Reported when the backup FAILS, not when it is missed. A drafter told
     "there was no backup" at the moment they need one cannot act on it; told at
     the time, they can look at their disk. This is the key easiest to leave out
     and the only one that buys anything before the damage. */
  "settings.echo.backupFailed":
    "Draft could not save a backup copy of your settings to {path}. Your settings are fine; if the file is ever damaged there will be nothing to put back.",
  /* ⚠⚠ The last clause is the load-bearing one and it is not politeness.
     Without "everything else was applied", this reads as "my settings were
     reset" — and the drafter then changes a setting to put it back, which is
     the gesture that used to rewrite the file as that one setting and destroy
     their macros. ⚠ The sentence has to actively prevent the recovery attempt.
     ⚠ It NAMES the keys because a drafter cannot repair what is not named, and
     names {path} because repairing it means opening the file. */
  "settings.echo.ignoredValues.one":
    "Draft ignored one setting in {path} because its value was the wrong type: {keys}. Everything else in the file was applied normally.",
  "settings.echo.ignoredValues.other":
    "Draft ignored {count} settings in {path} because their values were the wrong type: {keys}. Everything else in the file was applied normally.",
  "settings.echo.notSaving":
    "Draft could not read your settings, so it is using defaults and will NOT save over the file — everything in it is still there. Repair or move {path}, then restart Draft.",
  "settings.group.drafting": "Drafting",

  /**
   * ⚠ The rest of the settings panel — five group tabs, fifteen sub-tabs, three
   * notes and thirty-three rows. Only the Drafting group was keyed before, so
   * the French rail read **Dessin, Drawing, Interface, Customize, 3D, License**:
   * one translated tab beside five English ones.
   *
   * ⚠⚠ `settings.group.drawing` is **"Document"** in French, not *Dessin* —
   * `settings.group.drafting` already holds that word, and the reference
   * application's French Options dialog names the drafting tab *Dessin* too, so
   * a drafter's habit points there. Two tabs reading *Dessin* would be worse
   * than a slight rewording, and this group IS the drawing-stored settings.
   */
  "settings.group.drawing": "Drawing",
  "settings.group.interface": "Interface",
  "settings.group.customize": "Customize",
  "settings.group.3d": "3D",
  "settings.group.license": "License",
  "settings.sub.appearance": "Appearance",
  /**
   * ⚠ Its own sub-section rather than three more rows under `appearance`.
   * **Decimal places, smallest fraction and angle precision are never all
   * relevant at once** — which format is current decides which of the first two
   * does anything — so under a general heading they read as three unrelated
   * spinners beside lineweights and text height. A heading says what they are.
   */
  "settings.sub.precision": "Precision",
  "settings.sub.newDrawingPrecision": "New drawings",
  "settings.precisionMillimeters.label": "Millimeter decimal places",
  "settings.precisionMillimeters.hint": "How many decimal places a new millimeter drawing and its dimensions start with. Drawings already open or saved keep theirs.",
  "settings.precisionCentimeters.label": "Centimeter decimal places",
  "settings.precisionCentimeters.hint": "How many decimal places a new centimeter drawing and its dimensions start with. Drawings already open or saved keep theirs.",
  "settings.precisionMeters.label": "Meter decimal places",
  "settings.precisionMeters.hint": "How many decimal places a new meter drawing and its dimensions start with. Drawings already open or saved keep theirs.",
  "settings.precisionInchFraction.label": "Smallest inch fraction",
  "settings.precisionInchFraction.hint": "The finest fraction a new architectural or fractional drawing and its dimensions start with. Drawings already open or saved keep theirs.",
  "settings.precisionInchDecimals.label": "Inch decimal places",
  "settings.precisionInchDecimals.hint": "How many decimal places a new engineering or decimal-inch drawing and its dimensions start with. Drawings already open or saved keep theirs.",
  "settings.sub.textAndDimensions": "Text & Dimensions",
  "settings.sub.points": "Points",
  "settings.sub.references": "References",
  "settings.sub.recovery": "Recovery",
  "settings.sub.showAndHide": "Show & hide",
  "settings.sub.ribbon": "Ribbon",
  "settings.sub.commandLine": "Command line",
  "settings.sub.mouse": "Mouse",
  "settings.sub.input": "Input",
  "settings.sub.layout": "Layout",
  "settings.sub.view": "View",
  "settings.sub.viewCube": "ViewCube",
  "settings.sub.editing": "Editing",
  "settings.sub.license": "License",
  "settings.sub.updates": "Updates",
  "settings.note.textAndDimensions":
    "Which text and dimension style is CURRENT is set by STYLE and DIMSTYLE — the styles themselves live in the drawing rather than in settings.",
  "settings.note.showAndHide":
    "The same five the status bar's gear offers — this is the other door to them.",
  "settings.note.input":
    "The alias map and the keybinding list. Both are files a drafter can also edit by hand — these are the commands that edit them in place.",
  "drawing.showLineweights.label": "Show lineweights",
  "drawing.showLineweights.hint": "Off draws everything hairline for crisp drafting.",
  "drawing.continuousPolylinePattern.label": "Continuous polyline pattern",
  "drawing.continuousPolylinePattern.hint":
    "PLINEGEN — run the dash pattern across vertices rather than restarting.",
  "drawing.ucsIcon.label": "Show the UCS icon",
  "drawing.ucsIcon.hint": "A drafter must never have to TEST which frame they are typing into.",
  /**
   * ⚠⚠ **These three are DRAWING properties, not preferences, and the hints say
   * so because the panel cannot.** `units` is in `amdr` and travels with the
   * file; `drafting` is not. *A drafter changing precision here is editing THIS
   * DRAWING* — and without the sentence they will expect it to follow them into
   * the next one.
   *
   * ⚠⚠ **`fractionDenominator`'s hint carries an argument rather than a
   * description, and deliberately.** Other CAD programs have ONE precision
   * field that silently means places in one format and a denominator in
   * another, so switching format reinterprets the stored value — precision 4
   * becomes 1/4" instead of four places. Draft keeps two fields on purpose.
   * **The panel is exactly where a future tidy would collapse them into one
   * "Precision" spinner**, because one control looks tidier than two; the code
   * comment says so for whoever edits the code, and this hint is what stops a
   * DRAFTER expecting a single control in the first place.
   *
   * ⚠ Angle precision is here because a panel offering length precision and not
   * angle precision reads as Draft being unable to set the second.
   */
  "drawing.decimalPlaces.label": "Decimal places",
  "drawing.decimalPlaces.hint":
    "Digits after the point, for the decimal, engineering and scientific formats. Stored with the drawing, not with your preferences.",
  "drawing.fractionDenominator.label": "Smallest fraction",
  "drawing.fractionDenominator.hint":
    "The finest fraction shown, for the architectural and fractional formats. A separate setting from decimal places, so changing format never reinterprets your precision.",
  "drawing.angleDecimalPlaces.label": "Angle decimal places",
  "drawing.angleDecimalPlaces.hint":
    "Digits after the point on angles. Separate from length precision.",
  "drawing.textHeight.label": "Text height",
  "drawing.textHeight.hint":
    "The default at the TEXT prompt. A style with a fixed height wins over it.",
  "drawing.pointStyle.label": "Point style",
  "drawing.pointStyle.hint":
    "The point symbol, by name rather than the numeric code the drawing format stores. Changes every point at once.",
  "drawing.pointSize.mode.label": "Point size measured in",
  "drawing.pointSize.mode.hint":
    "Relative is a percentage of the viewport and stays the same size at any zoom; absolute is drawing units.",
  "drawing.pointSize.value.label": "Point size",
  "drawing.pointSize.value.hint": "Per the mode above.",
  "drawing.visretain.label": "Keep my overrides of referenced layers",
  "drawing.visretain.hint":
    "VISRETAIN — on, a reload keeps how you set an xref's layers; off, the referenced file wins.",
  "drawing.autosave.label": "Keep recovery copies",
  "drawing.autosave.hint": "A copy of each drawing with unsaved changes, kept apart from your file and offered back after a crash. Your file is never touched.",
  "drawing.autosaveMinutes.label": "Minutes between recovery copies",
  "drawing.autosaveMinutes.hint": "How long a drawing may hold unsaved changes before a copy is made. The SAVETIME command sets the same value.",
  "interface.showMenuBar.label": "Menu bar",
  "interface.showMenuBar.hint":
    "The complete surface — everything Draft can do, with each command's alias beside it. On by default.",
  "interface.showRibbon.label": "Ribbon",
  "interface.showRibbon.hint":
    "The default command surface, and on by default. Right-click a button to hide just that one.",
  "interface.showToolbars.label": "Toolbars",
  "interface.showToolbars.hint":
    "Off by default — the ribbon already shows these, with tabs to organize them.",
  "interface.propertiesBarDock.hint":
    "A side dock suits a wide screen; the bar becomes a column.",
  "interface.propertiesBarDock.label": "Properties bar position",
  "interface.showPropertiesBar.label": "Properties bar",
  "interface.showPropertiesBar.hint":
    "STATE rather than a command surface, so it is on by default.",
  "interface.showActivityBar.label": "Activity bar",
  "status.more": "More toggles",
  "settings.sub.theme": "Theme",
  "interface.uiTheme.label": "Theme",
  "interface.uiTheme.hint": "Dark, Light, OLED (true black), or System — the desktop's light or dark. Light uses a light drawing canvas by default; customize it in Viewport & Colors.",
  "interface.theme.dark": "Dark",
  "interface.theme.light": "Light",
  "interface.theme.oled": "OLED",
  "interface.theme.system": "System",
  "theme.prompt": "Theme is {theme} — which should Draft use?",
  "theme.echo": "Theme: {theme}.",
  "theme.echo.system": "Theme: System — the desktop prefers {preset}, so Draft is {preset}.",
  "cmd.settings.theme.title": "Theme",
  "rail.more": "More panels",
  "interface.activityBarPosition.label": "Activity bar position",
  "interface.activityBarPosition.hint": "Left or right of the window, or centered in the menu bar (top) or the status bar (bottom).",
  "activityBar.place.left": "on the left",
  "activityBar.place.right": "on the right",
  "activityBar.place.top": "in the menu bar",
  "activityBar.place.bottom": "in the status bar",
  "activityBar.echo.position": "Activity bar: {place}.",
  "interface.showActivityBar.hint":
    "The activity rail — the only thing making a closed panel reachable.",
  "interface.ribbonDock.label": "Dock",
  "interface.ribbonDock.hint": "The side docks are for a wide screen with a tall drawing.",
  "interface.ribbonIconSize.label": "Icon size",
  "interface.ribbonIconSize.hint":
    "Named sizes rather than a pixel number — the overflow measurement caches a width per tab.",
  "interface.ribbonAlign.label": "Panel alignment",
  "interface.ribbonAlign.hint": "Means top/middle/bottom in a side dock.",
  "interface.commandLines.label": "Visible lines",
  "interface.commandLines.hint":
    "Four by default. Dragging the command line's edge sets this same value, so whichever you did last — the drag or this field — is what opens next time. It never takes more than a quarter of the window's height; a short window shows fewer lines.",
  "interface.suggestionRows.label": "Autocomplete rows",
  "interface.suggestionRows.hint": "How many suggestions show before the list scrolls.",
  "interface.commandLineDock.label": "Position",
  "interface.commandLineDock.hint": "Floating overlays the drawing and fades while you draw.",
  "interface.commandLineOpacity.label": "Fade while drawing",
  "interface.commandLineOpacity.hint":
    "State-driven opacity, and only while FLOATING — a docked command line has nothing behind it to see.",
  "interface.commandLineFont.label": "Font family",
  "interface.commandLineFont.hint":
    "Monospace is appended whatever you choose, so coordinates stay aligned.",
  "interface.commandLineFontSize.label": "Font size",
  "interface.commandLineFontSize.hint":
    "In pixels. The log's height is stored in LINES, so this changes how tall those lines are.",
  "interface.commandLineLineHeight.label": "Line height",
  "interface.commandLineLineHeight.hint": "A multiple of the font size.",
  "interface.workingFolder.label": "Working folder",
  "interface.workingFolder.hint":
    "Where file dialogs start when nothing better is known — a project folder outlasts a session. WORKFOLDER opens a picker.",
  "interface.zoomSpeed.label": "Wheel zoom speed",
  "interface.zoomSpeed.hint":
    "1 is finest, 10 is fastest; 5 doubles the view in about 3 notches. A trackpad swipe scales by how far it actually moved.",
  "3d.visualStyle.label": "Visual style of a new pane",
  "3d.visualStyle.hint":
    "Least to most rendered. A style is per PANE — VS sets the one you are looking at, and this is what the next pane opens with.",
  "3d.vportArrangement.label": "Viewport arrangement",
  "3d.vportArrangement.hint":
    "Third angle is the US default; first angle is what a European drawing office reads without thinking.",
  "3d.viewTransitionMs.label": "View transition",
  "3d.viewTransitionMs.hint": "Milliseconds for an eased camera move. Zero is instant.",
  "3d.showViewCube.label": "Show the ViewCube",
  "3d.showViewCube.hint":
    "The orientation cube in the corner of a 3D pane — click a face to look at it.",
  "3d.viewCubeHome.label": "Home view",
  "3d.viewCubeHome.hint":
    "One of the named view presets, so Home is somewhere a drafter can also reach by NAME.",
  "3d.orbitFree.label": "Free orbit",
  "3d.orbitFree.hint": "Off keeps world +Z up, which is the default.",
  "3d.trackpadNav.label": "Trackpad 3D navigation",
  "3d.trackpadNav.hint": "Auto maps two-finger trackpad swipes to orbit (Shift pans, pinch zooms) while keeping mouse wheel zoom.",
  "3d.trackpadNav.auto": "Auto",
  "3d.trackpadNav.trackpad": "Trackpad",
  "3d.trackpadNav.mouse": "Mouse",
  "3d.warnOnSever.label": "Warn before severing history",
  "3d.warnOnSever.hint":
    "The one-time warning before a subobject edit severs a solid's history, and the way back from having suppressed it.",
  "license.autoUpdateCheck.label": "Check for updates automatically",
  "license.autoUpdateCheck.hint":
    "The silent check, at start and every four hours. Off leaves Help ▸ Check for Updates working.",
  "settings.sub.freehand": "Freehand",
  "settings.sub.gridAndSnap": "Grid & Snap",
  "settings.sub.orthoAndPolar": "Ortho & Polar",
  "settings.sub.objectSnap": "Object snap",
  "settings.note.objectSnap":
    "The per-type toggles. The master switch is F3; a type turned off here can still be forced for one pick by the Shift+right-click override.",
  /* ⚠⚠ tPlural, never `n === 1`. This rendered as `{n} setting{s}` inline    */
  /*   until 2026-08-20, which is right in English and wrong in French at    */
  /*   ZERO — the commonest count a search shows.                            */
  "settings.search.hits.one": "{count} setting matching \"{query}\".",
  "settings.search.hits.other": "{count} settings matching \"{query}\".",
  /* ── The panel's own CHROME ───────────────────────────────────────────── */
  /* ⚠⚠ These belong to no group, so no group-level ratchet can ever reach  */
  /*   them: with every group migrated, the panel would still have said     */
  /*   "Settings", "Search settings" and "Done" in English. That is the     */
  /*   shape of an "almost complete" migration nobody can see the edge of.  */
  "settings.title": "Settings",
  "settings.search.placeholder": "Search settings",
  /* ⚠ An aria-label is read ALOUD. A screen-reader user is exactly the     */
  /*   reader who cannot compensate for it being in the wrong language.     */
  "settings.section.aria": "Settings section",
  "settings.applyNote": "Changes apply as you make them.",
  "settings.done": "Done",
  "settings.action.open": "Open",
  "settings.color.followTheme": "Follow the theme",
  /** ⚠ ONE button with two labels: it clears an override, or names what
   * clearing would give you. Both were English literals in a ternary. */
  "settings.color.reset": "Reset",
  "settings.color.theme": "Theme",
  /**
   * ⚠⚠⚠ **WHAT THE SETTINGS DROPDOWNS SAY.** Seven of the nine `choice`
   * controls had no labels at all and rendered `pretty(storedValue)` — the
   * TOKEN, title-cased.
   *
   * ⚠⚠ **And it was wrong in ENGLISH, not only untranslated:** the visual-style
   * list read `ShadedEdges` and `Xray`, and the ViewCube's read `Sw`/`Se`/`Ne`/
   * `Nw`, while the label tables two files away said *"Shaded with Edges"* and
   * *"SW Isometric"*. `pretty()` title-cases the first letter and expands
   * hyphens; a camelCase token comes through untouched.
   *
   * ⛔ **The stored VALUE is unchanged and stays canonical.** `RIBBONDOCK`
   * really does parse `Top`, and `parseVisualStyle` really does match
   * `wireframe` — these are the READING half only, the same split
   * `snap.center.label` settled: a prompt keyword is typed input and never
   * translates, while the panel shows this.
   *
   * ⚠ `visualStyle.name.*` and `view.preset.*` are NOT here: fifteen of the
   * thirty-five keys already existed, with `visualStyleLabel()` and
   * `presetLabel()` beside them, and nothing in the panel was calling either.
   */
  "point.style.dot": "Dot",
  "point.style.cross": "Cross",
  "point.style.x": "X",
  "point.style.circleCross": "Circle with a cross",
  "point.style.square": "Square",
  "point.sizeMode.relative": "Relative",
  "point.sizeMode.absolute": "Absolute",
  "interface.dock.top": "Top",
  "interface.dock.bottom": "Bottom",
  "interface.dock.left": "Left",
  "interface.dock.right": "Right",
  "interface.iconSize.small": "Small",
  "interface.iconSize.medium": "Medium",
  "interface.iconSize.large": "Large",
  "interface.align.left": "Left",
  "interface.align.centre": "Center",
  "interface.align.right": "Right",
  "interface.cmdDock.bottom": "Bottom",
  "interface.cmdDock.top": "Top",
  "interface.cmdDock.floating": "Floating",
  "3d.vport.thirdAngle": "Third angle",
  "3d.vport.firstAngle": "First angle",
  "3d.vport.reading": "Reading",
  /**
   * ⚠⚠⚠ **THE LICENCE SURFACES — the FIRST thing anyone sees, and every word
   * of it was English until 2026-08-28.**
   *
   * `LicenseGate` wraps the whole application in `main.tsx`, so until the
   * agreement is accepted NOTHING else renders — including Settings, which is
   * where the language chooser lives. A reader who does not read English met a
   * legal agreement they could not escape.
   *
   * ⚠ `src/licensing/` is VENDORED from `amalgative-support/licence`. These keys fill
   * its `LicenseText` contract, built in `ui/licenseText.ts`. The module ships
   * the same English as `DEFAULT_LICENSE_TEXT`, and `licenseTextDrift` holds
   * the two identical — a catalogue that quietly reworded one of these would
   * make Draft say something different from Redline and Sequence.
   *
   * ⛔ **The AGREEMENT TEXT is not here and must not be.** Acceptance is
   * recorded against its `sha256`; translating it forces re-consent, and it
   * carries no governing-language clause. It was ruled 2026-08-28 that the
   * English text IS the agreement — `licence.agreementIsEnglish` says so.
   */
  "license.agreementAria": "License agreement",
  "license.scrollToEndFirst": " — please scroll to the end first",
  "license.optionalLegend": "Optional — so we can tell you when your build is about to expire",
  "license.nameLabel": "Name",
  "license.emailLabel": "Email",
  "license.saveACopy": "Save a copy…",
  "license.decline": "Decline",
  "license.agreeAndContinue": "Agree and continue",
  "license.agreementIsEnglish":
    "The agreement is written in English, and the English text is the agreement. This translation of the surrounding page is provided for convenience only.",
  "license.installAgainAnyTime":
    "You can install it again at any time and the agreement will be offered afresh.",
  "license.backToTheAgreement": "Back to the agreement",
  "license.expiredTitle": "This beta build has expired",
  "license.workNotAffected": "Your work is not affected.",
  "license.workNotAffectedBody":
    "Nothing has been deleted, and any files you saved remain exactly where you left them.",
  "license.checking": "Checking…",
  "license.checkForCurrentBuild": "Check for the current build",
  "license.downloadCurrentBuild": "Download the current build",
  "license.orGoTo": "Or go to",
  "license.saveAgreementCopy": "Save a copy of the agreement",
  /**
   * The FORMAT row and the title of the chooser that saves a copy of the
   * agreement (`draftHost.ts` → `pickSaveAs`). It was a literal, British-spelt,
   * so the French chooser read "Enregistrer : Licence agreement".
   */
  "license.saveFormatLabel": "License agreement",
  "license.quit": "Quit",
  "license.updateNow": "Update now",
  "license.dismiss": "Dismiss",
  "license.checkingForNewer": "Checking for a newer build…",
  "license.noNewerBuildExpired":
    "No newer build has been published yet — use the download link below.",
  "license.couldNotCheck": "Could not check for a newer build.",
  "license.useDownloadLinkBelow": " Use the download link below.",
  "license.notYetAccepted": "Not yet accepted.",
  "license.buildLabel": "Build",
  "license.releasedLabel": "Released",
  "license.builtLabel": "Built",
  "license.platformLabel": "Platform",
  "license.expiresLabel": "Expires",
  "license.agreementLabel": "Agreement",
  "license.copyThisLine": "Copy this line into any bug report:",
  "license.acknowledgements": "Acknowledgements",
  "license.noticesFailed":
    "The third-party notices could not be loaded, which is a defect rather than an absence of obligations. They are published at",
  "license.loading": "Loading…",
  "license.filterPlaceholder": "Filter by name or license…",
  "license.filterAria": "Filter acknowledgements",
  "license.eulaTitle": "End User License Agreement",
  "license.close": "Close",
  "license.thisBuild": "This build",
  "license.versionLabel": "Version",
  "license.updateSoon": " — update soon",
  "license.buildHasExpired": "this build has expired",
  "license.betaExpiryNote":
    "Beta builds stop working about 120 days after their release date, so that an old one does not stay in use long after its problems were fixed. Updating replaces the clock.",
  "license.agreementHeading": "License agreement",
  "license.reading": "Reading…",
  "license.statusLabel": "Status",
  "license.neverSentNote": "Stored only on this computer. Never sent to Amalgative.",
  "license.saveAgreementCopyEllipsis": "Save a copy of the agreement…",
  "license.licenseHeading": "License",
  "license.contributionsNote":
    "If you would like to support development, contributions are welcome — and are a gift: they grant no license, no entitlement and no claim on any future release.",
  "license.supportDevelopment": "Support development…",
  "license.whereThisIsStored": "Where this is stored",
  /* ⚠ Two keys because `t` has no conditional: a build that is not a release claims no
     release day (owner's wording, 2026-09-27 — amalgative-support licence `agreementSubtitle`). */
  "license.agreementSubtitle":
    "{display} (released {releasedOn}) · Beta license agreement, text revised {effectiveDate}",
  "license.agreementSubtitleUnreleased":
    "{display} · Beta license agreement, text revised {effectiveDate}",
  "license.iHaveRead": "I have read and agree to the {product} Beta License Agreement",
  "license.storedOnThisComputer":
    "Stored only on this computer, in {product}'s configuration file. Never sent to Amalgative. Leave both blank if you prefer — nothing is restricted either way.",
  "license.willClose": "{product} will close",
  "license.declineBody":
    "You have not agreed to the license agreement, so {product} cannot run. Nothing has been saved and nothing has been sent anywhere.",
  "license.closeProduct": "Close {product}",
  "license.expiredBody":
    "{product} {display} stopped running on {date}. Beta builds expire so that an old one does not stay in use long after its problems were fixed.",
  "license.updateDownloading":
    "A newer build is downloading. {product} will restart when it is ready.",
  "license.alreadyCurrent": "{product} is already the current build.",
  "license.couldNotCheckWhy": "Could not check for a newer build: {reason}.",
  "license.acceptedBy": "Accepted {when} by {who} — {revision}",
  "license.acceptedOn": "Accepted {when} — {revision}",
  // ⚠ Two phrasings, not one string with a placeholder: since 2026-09-14 the
  // agreement is identified by its revision DATE, but records made before then
  // carry the old app-style number ("0.7.0") and are named honestly rather than
  // called a revision they are not. Draft picks the branch so the wording can be
  // TRANSLATED — the vendored module hard-codes English for both.
  "license.agreementRevised": "agreement revised {version}",
  "license.agreementVersion": "agreement version {version}",
  "license.nothingMatches": "Nothing matches \"{filter}\".",
  "license.freeOfCharge":
    "{product} is in beta and is provided free of charge. No license key is required, and none is issued.",
  "license.expiresInDays.one": "This beta build expires in 1 day. Update to keep using {product}.",
  "license.expiresInDays.other":
    "This beta build expires in {days} days. Update to keep using {product}.",
  "license.noticesIntro.one":
    "{product} is built on {count} open-source component. Their licenses require that these notices travel with the software, and they are reproduced here in full.",
  "license.noticesIntro.other":
    "{product} is built on {count} open-source components. Their licenses require that these notices travel with the software, and they are reproduced here in full.",
  "license.expiresInLabel.one": "in {days} day",
  "license.expiresInLabel.other": "in {days} days",
  /* ⚠ An OPEN product's words (`OpenLicenceText`) and Help's report items (`ReportText`),
     the vendored module's two other all-or-nothing contracts. `licenseTextDrift` holds this
     English identical to `DEFAULT_OPEN_LICENCE_TEXT` and `DEFAULT_REPORT_TEXT`. */
  "license.open.licenceTitle": "License",
  "license.open.licenceSubtitle": "{product} {display} · {name}",
  "license.open.licenceLabel": "License",
  "license.open.withoutWarranty":
    "{product} is open-source software, provided without warranty of any kind. The license sets out the terms in full.",
  "license.open.readTheLicence": "Read the license",
  "license.open.readTheLicenceEllipsis": "Read the license…",
  "license.open.saveLicenceCopy": "Save a copy of the license…",
  "license.open.back": "Back",
  "license.open.supportHeading": "Support development",
  "license.report.heading": "Report a problem",
  "license.report.reportIssue": "Report an Issue…",
  "license.report.requestFeature": "Request a Feature…",
  "license.report.openIssueOnGitHub": "Open an Issue on GitHub…",
  "license.report.githubIsPublic":
    "GitHub issues are public and need a GitHub account. Please don't include project names, schedules or drawings — use email for anything private.",
  "license.saveLicenceFormatLabel": "License text",
  /* ── THE APP SHELL — strings owned by no group and no command ─────────── */
  /* ⚠⚠ THIS IS THE THIRD TIME THIS CATEGORY HAS BEEN FOUND. The settings    */
  /*   panel's chrome belonged to no GROUP; the command titles belonged to   */
  /*   no settings group; and these belong to neither. A ratchet built       */
  /*   around a container can only ever see what the container owns —        */
  /*   ⚠ so **a fully migrated app by those ratchets would still have BOOTED */
  /*   IN ENGLISH**: menu bar, panel titles, ribbon tabs, and the single     */
  /*   most-read string in the product, the idle `Command: ` prompt.        */
  /*                                                                        */
  /* ⚠ `menu.*`, `panel.*` and `category.*` are DISPLAY only. Each has an    */
  /*   identity twin that must never translate — the menu title is the open- */
  /*   state key, the panel id is stored, and a category is persisted inside */
  /*   `hiddenRibbon`'s `groupKey`. Same split as `settings.group.*`.        */
  /* ── MENU ITEM labels ─────────────────────────────────────────────────  */
  /* ⚠⚠ 48 of the menu bar's 58 items passed an English `label` override and */
  /*   NONE passed a `labelKey`, while `labelOf` returns `label` BEFORE the  */
  /*   keyed `commandTitle` fallback — so File, View, Window and Help were   */
  /*   English in every language while Edit and ~10 others translated.       */
  /*   The dock-tab failure at menu scale: the key existed, the reader did   */
  /*   not use it.                                                           */
  /*                                                                        */
  /* ⚠ Their OWN keys, not `cmd.<id>.title`. A menu says "Close" where the   */
  /*   palette says "Close Drawing" — the File menu supplies the noun. That  */
  /*   is deliberate menu writing, so the two must be free to differ in      */
  /*   every language, not just in English.                                  */
  /* ⚠ `menuItem.` not `menu.` — `menu.*` is the seven MENU TITLES.          */
  "menuItem.file.new": "New…",
  "menuItem.file.template": "New From Template…",
  "menuItem.file.saveTemplate": "Save as Template…",
  "menuItem.file.close": "Close",
  "menuItem.file.closeOthers": "Close Others",
  "menuItem.file.closeAll": "Close All",
  "menuItem.file.quit": "Quit",
  "menuItem.file.copyPath": "Copy Full Path",
  "menuItem.file.reveal": "Show in Folder",
  "menuItem.file.import": "Import…",
  "menuItem.file.importInto": "Import into Drawing…",
  "menuItem.file.export": "Export…",
  "menuItem.layout.plot": "Plot…",
  "menuItem.layout.plotPreview": "Plot Preview…",
  "menuItem.version.mark": "Name a Version…",
  "menuItem.version.list": "Versions",
  "menuItem.version.diff": "Compare Versions…",
  "menuItem.version.restore": "Restore a Version…",
  "menuItem.file.openVersion": "Open at a Version…",
  "menuItem.version.branch": "New Branch…",
  "menuItem.version.branches": "Branches",
  "menuItem.version.checkout": "Switch Branch…",
  "menuItem.version.merge": "Merge a Branch…",
  "menuItem.version.share": "Share This Drawing…",
  "menuItem.version.unshare": "Stop Sharing",
  "menuItem.version.draftspace": "Draft Space…",
  "menuItem.version.auth": "Server Sign In…",
  "menuItem.settings.settings": "Settings…",
  "menuItem.view.preset": "Named Views…",
  "menuItem.view.orbit": "Orbit…",
  "menuItem.view.pane3d": "3D Pane",
  "menuItem.view.visualStyle": "Visual Style…",
  "menuItem.view.vports": "Viewports…",
  "menuItem.view.ucs": "UCS…",
  "menuItem.view.ucsicon": "UCS Icon",
  "menuItem.settings.elev": "Elevation…",
  "menuItem.settings.units": "Units…",
  "menuItem.annotate.cannoscale": "Annotation Scale…",
  "menuItem.draw.style": "Text Style…",
  "menuItem.annotate.dimstyle": "Dimension Style…",
  "menuItem.annotate.hpgaptol": "Hatch Gap Tolerance…",
  "menuItem.annotate.hpxline": "Hatch Construction Lines…",
  "menuItem.settings.workspace": "Workspaces…",
  "menuItem.settings.wsreset": "Reset Workspace",
  "menuItem.help.docs": "Documentation…",
  "menuItem.help.updates": "Check for Updates…",
  "menuItem.help.eula": "License…",
  "menuItem.help.acknowledgements": "Acknowledgements…",
  "menuItem.help.report": "Report an Issue…",
  "menuItem.help.feature": "Request a Feature…",
  /**
   * ⚠ The same words as the module's `license.report.openIssueOnGitHub` (About's button), and a
   * key of its own because that one is a LICENCE string: pinned to a reviewed language, so in a
   * preview language it would put English in a translated menu. `helpGitHub.test.ts` holds the
   * two equal in every reviewed language — two key families for one word agree or they drift.
   */
  "menuItem.help.github": "Open an Issue on GitHub…",
  "menuItem.help.support": "Support Development…",
  "menuItem.versionControl": "Version Control",
  "menu.file": "File",
  "menu.edit": "Edit",
  "menu.commands": "Commands",
  "menu.view": "View",
  "menu.tools": "Tools",
  "menu.window": "Window",
  "menu.help": "Help",
  /* ⚠ Derived `panel.<id>.label`, checked BOTH ways against ACTIVITY_PANELS */
  /*   — the same argument that makes `cmd.<id>.title` safe.                */
  "panel.properties.label": "Properties",
  "panel.layers.label": "Layers",
  "panel.history.label": "History",
  /**
   * §7.3's panel, added 2026-09-07 at stage `preview`.
   *
   * ⚠⚠ **The purpose line says "accept or reject it" and the PANEL DOES
   * NEITHER.** Both stay on the command line, where the prompt names how many
   * steps ran and Escape means no. **That is deliberate**: a panel that makes
   * rejection a single click makes `assistant.refuse.notRestored` cheaper to
   * reach, and that message exists for a drawing that did NOT come back. The
   * sentence describes the CYCLE a drafter is entering, not the buttons.
   *
   * ⚠ What the panel adds is the one thing the command line cannot: every
   * provider's status, probed when it opens — §11.4's inventory is for things a
   * drafter wants to SEE rather than ask about.
   */
  "panel.assistant.label": "Assistant",
  "panel.assistant.purpose": "Ask a model to propose an edit; accept or reject it",
  "panel.blocks.label": "Blocks",
  "panel.xrefs.label": "Xrefs",
  "panel.underlays.label": "Underlays",
  "panel.materials.label": "Materials",
  "panel.parameters.label": "Parameters",
  "panel.views.label": "Views",
  "panel.nodegraph.label": "Node graph",
  "panel.filter.label": "Selection filter",
  /* ⚠ The ribbon tabs and the generated command menus are ONE schema        */
  /*   (`categories.ts`), so these five serve both surfaces.                */
  "category.Draw": "Draw",
  "category.Modify": "Modify",
  "category.Annotate": "Annotate",
  "category.Structure": "Structure",
  "category.Model": "Model",
  "category.Surfaces": "Surfaces",
  "category.Parametric": "Parametric",
  "category.Output": "Output",
  "category.Visualize": "Visualize",
  "category.CAM": "CAM",
  "category.BIM": "BIM",
  /* ⚠⚠ The RIBBON PANEL CAPTIONS, which are also the menu section headings */
  /*   — `COMMAND_GROUPS`' 25 titles, drawn under every ribbon panel and     */
  /*   above every section of a generated command menu. The FOURTH surface   */
  /*   owned by no container: no settings group, no command prefix, no       */
  /*   command file, so no ratchet could see them. The app booted in French  */
  /*   with `LINES`, `SETTING OUT`, `CURVES`, `CONSTRUCTION` and             */
  /*   `FILL AND TEXT` still in English across the Draw tab alone.           */
  /*                                                                        */
  /* ⚠⚠ IDENTITY TWIN, and a PERSISTED one. `hiddenRibbon` stores            */
  /*   `groupKey(category, title)` — so the title itself stays canonical and */
  /*   `commandGroupTitle` is the lookup beside it. See `shellText.ts`.      */
  /*                                                                        */
  /* ⚠ Keyed by CATEGORY and title both, because `Edit` is a group in Modify */
  /*   AND in Model. Same two parts as `groupKey`.                          */
  "group.Draw.lines": "Lines",
  "group.Draw.settingout": "Setting out",
  "group.Draw.curves": "Curves",
  "group.Draw.construction": "Construction",
  "group.Draw.fillandtext": "Fill and text",
  "group.Modify.transform": "Transform",
  "group.Modify.trimandjoin": "Trim and join",
  "group.Modify.arrays": "Arrays",
  "group.Modify.edit": "Edit",
  "group.Modify.select": "Select",
  "group.Modify.clipboard": "Clipboard",
  "group.Modify.inquiry": "Inquiry",
  "group.Modify.constraints": "Constraints",
  "group.Annotate.dimensions": "Dimensions",
  "group.Annotate.annotative": "Annotative",
  /* ⚠⚠ ITS OWN GROUP, not `settings`. A field is not a dimension, is not about
     annotative scaling, and is not a setting — and `settings` is the tempting
     answer only because it is ALREADY a loose catch-all holding `textmask`,
     which is not a setting either. Adding a second wrong member to a drifting
     group is how the group stops meaning anything.
     ⚠ And it needs a key at all because `commandGroupTitle` FALLS BACK to the
     literal English title when none exists: a new group without one renders
     English in every language and nothing fails. A silent gap, of exactly the
     kind a fallback creates — the fallback is the defect shape, and this key
     is the workaround. */
  "group.Annotate.fields": "Fields",
  "group.Annotate.settings": "Settings",
  "group.Structure.layers": "Layers",
  "group.Structure.blocks": "Blocks",
  "group.Structure.references": "References",
  "group.Structure.groups": "Groups",
  "group.Structure.appearance": "Appearance",
  "group.Model.primitives": "Primitives",
  "group.Model.fromprofiles": "From profiles",
  "group.Model.booleans": "Booleans",
  "group.Model.edit": "Edit",
  "group.Model.fromthemodel": "From the model",
  "group.Surfaces.create": "Create",
  "group.Surfaces.edit": "Edit",
  "group.Surfaces.subd": "SubD",
  "group.Parametric.system": "System",
  "group.Parametric.nodegraph": "Node graph",
  "group.Output.sheets": "Sheets",
  "group.Output.plotsetup": "Plot & Setup",
  "group.Visualize.materials": "Materials",
  "group.Visualize.renderlighting": "Render & Lighting",
  "group.Visualize.3dviews": "3D Views",
  /* ⚠⚠ The idle prompt. Shown whenever no command is running, which is most */
  /*   of the time a drafter looks at the app.                              */
  "shell.commandPrompt": "Command: ",
  "shell.banner": "Amalgative Draft — type a command (LINE, ERASE), or HELP for the list.",
  /* ⚠ Landmark labels. Spoken, never seen — and so the ones a sighted sweep */
  /*   never catches. See the settings panel's `aria-label` for the same.    */
  "shell.aria.menuBar": "Menu bar",
  "shell.aria.toolbars": "Toolbars",
  "shell.aria.ribbon": "Ribbon",
  "shell.aria.activityBar": "Activity bar",
  "shell.aria.settings": "Settings",
  /* ── THE PROMPT LINE ITSELF ───────────────────────────────────────────── */
  /* ⚠⚠ The keyword list is GENERATED by `session.ts` from `req.keywords`,   */
  /*   not written into the prompt — so a command supplies TEXT only and     */
  /*   the assembly lives here, once, for all ~516 prompts.                  */
  /*                                                                        */
  /* ⚠⚠ AND THE TERMINATOR IS NOT `": "` IN EVERY LANGUAGE. French puts a    */
  /*   space BEFORE a colon, which this catalogue's own French already does  */
  /*   (`"Accrochages : {list}"`). `session.ts` hardcoded `": "`, so every    */
  /*   prompt would have contradicted the app's own convention — and it      */
  /*   would have read as a translation-quality problem rather than as one   */
  /*   character in one getter.                                             */
  /*                                                                        */
  /* ⚠ Keywords stay CANONICAL inside the brackets: they are typed input.    */
  /*   What a language controls here is the punctuation and the ORDER.       */
  "prompt.line": "{prompt}: ",
  "prompt.line.keywords": "{prompt} [{keywords}]: ",
  /* ⚠ §16.1's point filter REPLACES the prompt while a coordinate is being */
  /*   composed — found by driving, because the echo and the live prompt    */
  /*   disagreed. It is a prompt too, so it is keyed with the others.       */
  "prompt.filter.take": "Take {taking} of: ",
  "prompt.filter.need": "(need {need}) — take {taking} of: ",
  /* ── Prompt TEXT: XLINE and RAY (§5.9), the first migrated command file ── */
  /* ⚠ The noun is a `{noun}` placeholder because one code path serves both   */
  /*   commands. A template literal would have baked English word order in,  */
  /*   and French puts the adjective after the noun in one of the two.       */
  "xline.noun.xline": "construction line",
  "xline.noun.ray": "ray",
  "xline.prompt.first": "Specify a point on the {noun} or",
  "xline.prompt.through": "Specify a point the {noun} passes through",
  "xline.prompt.passesThrough": "Specify a point it passes through",
  "xline.prompt.angle": "Specify the angle",
  "xline.prompt.vertex": "Specify the angle vertex",
  "xline.prompt.firstArm": "Specify a point on the first arm",
  "xline.prompt.secondArm": "Specify a point on the second arm",
  "xline.prompt.parallelTo": "Select a line to be parallel to",
  /* ── COMMAND TITLES ───────────────────────────────────────────────────── */
  /* ⚠⚠ The key is DERIVED — `cmd.<id>.title` — because there are 258 of     */
  /*   them and a `titleKey` field per definition would be 258 edits whose   */
  /*   only content is the id restated. Safe because the registry is         */
  /*   ENUMERABLE: `commandTitle.test.ts` checks both directions exactly.    */
  /*                                                                        */
  /* ⚠⚠ A TITLE is read; a NAME and its ALIASES are typed and never          */
  /*   translate. `LINE` stays `LINE` in every language — it is the API.     */
  /*   ⚠ And a title is ALSO matched on by the suggestion list, so           */
  /*   `searchTitles` scores BOTH forms: translating widens, never narrows.  */
  "cmd.draw.line.title": "Line",
  "cmd.draw.polyline.title": "Polyline",
  "cmd.draw.circle.title": "Circle",
  "cmd.draw.arc.title": "Arc",
  "cmd.draw.ellipse.title": "Ellipse",
  "cmd.draw.spline.title": "Spline",
  "cmd.draw.xline.title": "Construction Line",
  "cmd.draw.ray.title": "Ray",
  "cmd.draw.rectangle.title": "Rectangle",
  "cmd.draw.text.title": "Text",
  "cmd.draw.table.title": "Table",
  "cmd.draw.style.title": "Text Style",
  "cmd.draw.boundary.title": "Boundary",
  "cmd.draw.polygon.title": "Polygon",
  "cmd.draw.point.title": "Point",
  "cmd.draw.divide.title": "Divide",
  "cmd.draw.measure.title": "Measure",
  /* ── modify. — 33. ⚠ A TITLE is matched on by `registryCore.search()`,   */
  /*   so translating one WIDENS what is accepted, never narrows it.        */
  "cmd.modify.align.title": "Align",
  "cmd.modify.array.title": "Array",
  "cmd.modify.arrayedit.title": "Array Edit",
  "cmd.modify.break.title": "Break",
  "cmd.modify.bringtofront.title": "Bring to Front",
  "cmd.modify.chamfer.title": "Chamfer",
  "cmd.modify.copy.title": "Copy",
  "cmd.modify.detach.title": "Detach",
  "cmd.modify.draworder.title": "Draw Order",
  "cmd.modify.erase.title": "Erase",
  "cmd.modify.extend.title": "Extend",
  "cmd.modify.fillet.title": "Fillet",
  "cmd.modify.filter.title": "Selection Filter",
  "cmd.modify.join.title": "Join",
  "cmd.modify.lengthen.title": "Lengthen",
  "cmd.modify.matchprop.title": "Match Properties",
  "cmd.modify.mirror.title": "Mirror",
  "cmd.modify.move.title": "Move",
  "cmd.modify.move3d.title": "3D Move",
  "cmd.modify.offset.title": "Offset",
  "cmd.modify.oops.title": "Oops",
  "cmd.modify.properties.title": "Properties",
  "cmd.modify.qselect.title": "Quick Select",
  "cmd.modify.select.title": "Select",
  "cmd.modify.rotate.title": "Rotate",
  "cmd.modify.scale.title": "Scale",
  "cmd.modify.selectsimilar.title": "Select Similar",
  "cmd.modify.sendtoback.title": "Send to Back",
  "cmd.modify.splinedit.title": "Edit Spline",
  "cmd.modify.stretch.title": "Stretch",
  "cmd.modify.tablecell.title": "Edit Table Cell",
  "cmd.modify.tableedit.title": "Edit Table",
  "cmd.modify.textedit.title": "Edit Text",
  /* ⚠ `modify`, beside EDIT TEXT, because that is what a drafter is doing —
     not `annotate`, which is where a field is CREATED. And it exists as a
     command at all because DATE is deliberately excluded from automatic
     re-evaluation: without an explicit verb a date field could never be
     brought up to date at all. */
  "cmd.modify.updatefield.title": "Update Fields",
  /* ⚠⚠ NO {count}, deliberately, and the reason is not laziness. `refreshAllFields`
     returns a boolean; a count would mean changing the engine, and a count here
     can genuinely be 0, 1 or many — so it would need real plural forms in all
     eight languages. That is the branch that always looks right in testing and
     is wrong exactly once, and a third plural form has already crashed this app
     with `tsc` clean. The drafter's question is "did it do anything", and a
     boolean answers it honestly.
     ⚠ And nothing is SILENT: a command that changes the drawing and says
     nothing is the shape that teaches a drafter to press it twice. */
  /* ── §8.2's FIELD ─────────────────────────────────────────────────────── */
  /* ⚠⚠ THE FOUR KINDS GET NO TRANSLATED NOUN, DELIBERATELY. `Date`,
     `Filename`, `SheetName` and `SheetNumber` are KEYWORDS — `PromptState`
     documents them as "exactly as they may be typed" — so they are code, not
     catalogue, on the same reasoning that keeps HELP as HELP.
     ⚠ Giving them display nouns would create TWO KEY FAMILIES FOR ONE WORD:
     the typed keyword and the shown noun, each guarded for EXISTING and
     neither for AGREEING. This repo has already shipped that shape once — a
     panel's label and its command's title. A word in two places diverges; a
     word in one cannot.
     ⚠⚠ And `placed` reports the VALUE rather than the kind, which is not an
     economy — it is more useful. The drafter already knows which field they
     asked for; what they cannot know is what it RESOLVED to. It also answers
     the unresolvable case in the same sentence: a sheet field in model space
     says "showing ####", which tells them it has nothing to resolve against,
     instead of a confident "sheet name field placed" over a row of hashes.
     ⛔ NO refusal key. A field that cannot resolve is not an error — an
     unsaved drawing genuinely has no filename — and refusing would make a
     legitimate placement impossible, since the drafter usually wants the field
     BEFORE the sheet exists. */
  "field.prompt.kind": "Specify the field type",
  "field.prompt.point": "Specify the insertion point",
  "field.validate.kind": "Type one of: {keys}.",
  "field.echo.placed": "Field placed, showing {value}.",
  "field.echo.updated": "Fields updated.",
  "field.echo.noneToUpdate": "No fields needed updating.",
  "cmd.modify.trim.title": "Trim",
  /* ── view. — 13. ⚠ `UCS` the COMMAND stays UCS; only the title moves.   */
  "cmd.view.zoom.title": "Zoom",
  "cmd.view.zoomExtents.title": "Zoom Extents",
  "cmd.view.ucs.title": "UCS",
  "cmd.view.ucsicon.title": "UCS Icon",
  "cmd.view.pane3d.title": "3D View",
  "cmd.view.corner3d.title": "3D Window",
  "cmd.view.preset.title": "View",
  "cmd.view.plan.title": "Plan",
  "cmd.view.visualStyle.title": "Visual Style",
  "cmd.view.hide.title": "Hide",
  "cmd.view.vports.title": "Viewports",
  "cmd.view.pan.title": "Pan",
  "cmd.view.regen.title": "Regenerate",
  "cmd.view.orbit.title": "Orbit",
  /* ── layout. — the sheet side of §9.                                    */
  "cmd.layout.manage.title": "Layout",
  "cmd.layout.mview.title": "Viewport",
  "cmd.layout.pspace.title": "Paper Space",
  "cmd.layout.mspace.title": "Model Space (through a viewport)",
  "cmd.layout.vpscale.title": "Viewport Scale",
  "cmd.layout.vplock.title": "Lock Viewport",
  "cmd.layout.vplayer.title": "Viewport Layer Override",
  "cmd.layout.vpclip.title": "Clip Viewport",
  "cmd.layout.vpview.title": "Viewport View",
  "cmd.layout.plot.title": "Plot",
  "cmd.layout.plotPreview.title": "Plot Preview",
  "cmd.layout.pagesetup.title": "Page Setup",
  "cmd.layout.plotstyle.title": "Plot Style Table",
  /* ── draw3d. — 24. §16 solids.                                          */
  "cmd.draw3d.box.title": "Box",
  "cmd.draw3d.cone.title": "Cone",
  "cmd.draw3d.cylinder.title": "Cylinder",
  "cmd.draw3d.extrude.title": "Extrude",
  "cmd.draw3d.flatshot.title": "Flatshot",
  "cmd.draw3d.interfere.title": "Interfere",
  "cmd.draw3d.intersect.title": "Intersect",
  "cmd.draw3d.loft.title": "Loft",
  "cmd.draw3d.presspull.title": "Press/Pull",
  "cmd.draw3d.pyramid.title": "Pyramid",
  "cmd.draw3d.revolve.title": "Revolve",
  "cmd.draw3d.rotate3d.title": "Rotate About an Axis",
  "cmd.draw3d.section.title": "Section",
  "cmd.draw3d.slice.title": "Slice",
  "cmd.draw3d.solidedit.title": "Solid Edit",
  "cmd.draw3d.sourceclose.title": "Close Source Edit",
  "cmd.draw3d.source.title": "Source Edit",
  "cmd.draw3d.sphere.title": "Sphere",
  "cmd.draw3d.subtract.title": "Subtract",
  "cmd.draw3d.sweep.title": "Sweep",
  "cmd.draw3d.threedrotate.title": "3D Rotate",
  "cmd.draw3d.torus.title": "Torus",
  "cmd.draw3d.union.title": "Union",
  "cmd.draw3d.fillet.title": "Fillet Solid",
  "cmd.draw3d.chamfer.title": "Chamfer Solid",
  "cmd.draw3d.wedge.title": "Wedge",
  /* ── file. — 25. ⚠⚠ DXF/DWG/SVG/STL/OBJ are FORMAT NAMES: they are      */
  /*   canonical in every language, exactly like a command name.           */
  "cmd.file.closeAll.title": "Close All Drawings",
  "cmd.file.close.title": "Close Drawing",
  "cmd.file.closeOthers.title": "Close Other Drawings",
  "cmd.file.copyPath.title": "Copy Full Path",
  "cmd.file.dwgin.title": "DWG Import",
  "cmd.file.dxfin.title": "DXF Import",
  "cmd.file.dxfout.title": "DXF Export",
  "cmd.file.export.title": "Export",
  "cmd.file.identify.title": "Identify File",
  "cmd.file.import.title": "Import",
  "cmd.file.importInto.title": "Import into Drawing",
  "cmd.file.new.title": "New Drawing",
  "cmd.file.objout.title": "OBJ Export",
  "cmd.file.plyout.title": "PLY Export",
  "cmd.file.glbout.title": "GLB Export",
  "cmd.file.open.title": "Open",
  "cmd.file.openVersion.title": "Open at a Version",
  "cmd.file.quit.title": "Quit",
  "cmd.file.reveal.title": "Show in Folder",
  "cmd.file.saveAs.title": "Save As",
  "cmd.file.save.title": "Save",
  "cmd.file.saveTemplate.title": "Save as Template",
  "cmd.file.stlout.title": "STL Export",
  "cmd.file.threedmout.title": "3DM Export",
  "cmd.file.svgin.title": "SVG Import",
  "cmd.file.pdfimport.title": "PDF Import",
  "cmd.file.satout.title": "ACIS SAT Export",
  "cmd.file.template.title": "New From Template",
  "cmd.file.newSystem.title": "New System Definition",
  "cmd.file.systemProps.title": "System Properties",
  "cmd.system.flex.title": "Flex",
  "cmd.system.namedConfig.title": "Named Configuration",
  "cmd.system.flexTest.title": "Flex Test",
  "cmd.system.param.title": "Parameter",
  /* ── annotate. — 20. ⚠ French dimensioning says "cote", not "dimension". */
  "cmd.annotate.annoallvisible.title": "Annotative Visibility",
  "cmd.annotate.annoautoscale.title": "Annotative Auto Scale",
  "cmd.annotate.annotative.title": "Annotative",
  /**
   * ⚠⚠ **Two refusals for the per-scale nudge, and the first is worded against a
   * claim the census disproves.** `ACDB_ALDIMOBJECTCONTEXTDATA_CLASS` is 124
   * records across the three real drawings, 84 in `basement.dwg` alone — *the
   * reference application stores per-scale data for dimensions in these very
   * files.* So "a dimension cannot have a per-scale position" would be false
   * about the world, and a drafter could disprove it by opening the file. **The
   * refusal is about DRAFT.**
   *
   * ⚠ And the mechanism is not the one first suspected. A nudge does NOT change
   * a dimension's measured number — that is stored, and translation preserves
   * distance. **`recomputeDimension` rewrites all four points FROM THE REFS**, so
   * an offset applied to the geometry is silently reverted on the next
   * associativity pass: no edit, no undo entry, nothing to look at. *That is why
   * it is a refusal rather than a gap.*
   *
   * ⚠ Both say what a drafter still HAS — a dimension is still annotative and
   * still rescales — because the refusal is about one operation, not the feature.
   */
  "annotative.refuse.dimensionNudge":
    "A dimension can be annotative and will rescale, but Draft cannot move one at a single scale: its four points belong to the geometry it measures, and its text has no separate position yet.",
  "annotative.refuse.hatchNudge":
    "A hatch has no position to move at one scale \u2014 its boundary is the geometry itself, so there is nothing to place differently.",
  "cmd.annotate.cannoscale.title": "Annotation Scale",
  "cmd.annotate.centerline.title": "Center Line",
  "cmd.annotate.centermark.title": "Center Mark",
  "cmd.annotate.dimaligned.title": "Aligned Dimension",
  "cmd.annotate.dimangular.title": "Angular Dimension",
  "cmd.draw.region.title": "Region",
  "cmd.annotate.dimarc.title": "Arc Length Dimension",
  "cmd.annotate.dimjogged.title": "Jogged Radius Dimension",
  "cmd.annotate.dimbaseline.title": "Baseline Dimension",
  "cmd.annotate.dimcontinue.title": "Continued Dimension",
  "cmd.annotate.dimdiameter.title": "Diameter Dimension",
  "cmd.annotate.dimlinear.title": "Linear Dimension",
  "cmd.annotate.dimordinate.title": "Ordinate Dimension",
  "cmd.annotate.dimoverride.title": "Dimension Override",
  "cmd.annotate.dimradius.title": "Radius Dimension",
  "cmd.annotate.dimstyle.title": "Dimension Style",
  "cmd.annotate.field.title": "Field",
  "cmd.annotate.hatchedit.title": "Hatch Edit",
  "cmd.annotate.hatch.title": "Hatch",
  "cmd.annotate.gradient.title": "Gradient",
  "cmd.annotate.mask.title": "Mask",
  "cmd.annotate.hpgaptol.title": "Hatch Gap Tolerance",
  "cmd.annotate.hpxline.title": "Hatch Construction Lines",
  "cmd.annotate.leader.title": "Leader",
  "cmd.annotate.objectscale.title": "Object Scale",
  "cmd.annotate.qdim.title": "Quick Dimension",
  "cmd.annotate.textmask.title": "Background Mask",
  /* ── block. ── §12 blocks.                                             */
  "cmd.block.attdef.title": "Define Attribute",
  "cmd.block.attedit.title": "Edit Attributes",
  "cmd.block.attext.title": "Extract Attributes",
  "cmd.block.close.title": "Save and Close Block",
  "cmd.block.define.title": "Block",
  "cmd.block.edit.title": "Edit Block",
  "cmd.block.explode.title": "Explode",
  "cmd.block.insert.title": "Insert",
  "cmd.block.purge.title": "Purge",
  "cmd.block.wblock.title": "Write Block",
  /* ── edit. ──                                                          */
  "cmd.edit.redo.title": "Redo",
  "cmd.edit.undo.title": "Undo",
  /* ── group. ──                                                         */
  "cmd.group.create.title": "Group",
  "cmd.group.edit.title": "Group Edit",
  "cmd.group.pickstyle.title": "Group Selection",
  "cmd.group.ungroup.title": "Ungroup",
  /* ── help. ── ⚠ "Amalgative Draft" is the PRODUCT NAME: never translated.*/
  "cmd.help.about.title": "About Amalgative Draft",
  "cmd.help.acknowledgements.title": "Acknowledgements",
  "cmd.help.docs.title": "Documentation…",
  "cmd.help.eula.title": "License",
  "cmd.help.feature.title": "Request a Feature…",
  "cmd.help.github.title": "Open an Issue on GitHub…",
  "cmd.help.report.title": "Report an Issue…",
  "cmd.help.support.title": "Support Development…",
  "cmd.help.updates.title": "Check for Updates…",
  /* ── inquiry. ──                                                       */
  "cmd.inquiry.area.title": "Area",
  "cmd.inquiry.ifcbrowser.title": "IFC Browser",
  "cmd.inquiry.dist.title": "Distance",
  "cmd.edit.copyclip.title": "Copy to Clipboard",
  "cmd.edit.pasteclip.title": "Paste from Clipboard",
  "cmd.inquiry.id.title": "ID Point",
  "cmd.inquiry.list.title": "List",
  "cmd.inquiry.massprop.title": "Mass Properties",
  /* ── cam. ──                                                           */
  "cmd.cam.profilecheck.title": "Profile Check",
  "cmd.cam.nest2d.title": "Nest 2D Parts",
  "cmd.cam.textoutline.title": "Text to Outlines",
  "cmd.cam.profileout.title": "Profile Export",
  "cmd.cam.profilesvg.title": "Profile SVG Export",
  /* ── layer. ──                                                         */
  "cmd.layer.assign.title": "Change Layer",
  "cmd.material.assign.title": "Assign Material",
  "cmd.material.preset.title": "Material Preset",
  "cmd.layer.manage.title": "Layer",
  "cmd.layer.rename.title": "Rename",
  /* ── panel. ── ⚠ the SAME French as `panel.<id>.label`: one panel, one
  /*   name. A command that opens Blocks must say what its tab says.*/
  /**
   * ⚠⚠ **A panel needs TWO key families and they are not interchangeable.**
   * `panel.assistant.label` is §11.4's INVENTORY string; this is the generated
   * COMMAND's title, derived by `titleKeyFor` as `cmd.<id>.title`. The label
   * cannot satisfy it — different family, different derivation.
   *
   * ⚠ **It is a verbatim duplicate of the label, and so are all nine of its
   * siblings, in both languages.** `panelCommands` sets `title: panelLabel(p)`,
   * already resolved through the catalogue, and `commandTitle` prefers
   * `cmd.panel.*.title` then falls back to exactly that string. **The fallback
   * is already correct and already translated; this key exists to satisfy the
   * registry-wide gate, not to say anything new.**
   *
   * ⚠⚠ Nothing compared the two families until 2026-09-07 — `shellText` checks
   * labels exist, `commandTitle` checks titles exist, and neither asserted they
   * AGREE. **A panel could read one way on its tab and another in the command
   * list, in one language only, with the suite green.**
   */
  "cmd.panel.assistant.title": "Assistant",
  "cmd.panel.blocks.title": "Blocks",
  "cmd.panel.filter.title": "Selection filter",
  "cmd.panel.history.title": "History",
  "cmd.panel.layers.title": "Layers",
  /**
   * ⚠ NEW on 2026-09-10, when the node graph gained a dock. `panelCommands`
   * generates `panel.<id>` for every visible panel that is not in
   * `WINDOW_NOT_PANEL`, and the graph left that set — so this is the title the
   * generated command needs and did not have while it was the exception.
   * ⚠ "Node graph", matching `panel.nodegraph.label`. The FLOATING window is
   * `menuItem.graph.nodeWindow` — "Node Graph Window" — and the extra word is the
   * whole distinction between the two doors, so neither string may borrow it.
   */
  "cmd.panel.nodegraph.title": "Node graph",
  "cmd.panel.properties.title": "Properties",
  "cmd.panel.views.title": "Views",
  "cmd.panel.xrefs.title": "Xrefs",
  "cmd.panel.underlays.title": "Underlays",
  "cmd.panel.materials.title": "Materials",
  "cmd.panel.parameters.title": "Parameters",
  /* ── style. ──                                                         */
  "cmd.style.cecolor.title": "Current Color",
  "cmd.style.celtype.title": "Current Linetype",
  "cmd.style.celweight.title": "Current Lineweight",
  "cmd.style.cplotstyle.title": "Current Plot Style",
  "style.echo.plotStyles": "Plot styles: {names}",
  "style.echo.noPlotStyles": "This drawing has no named plot styles, so only {byLayer} can be chosen. PLOTSTYLE New makes a table, and Style adds a style to it.",
  "style.prompt.plotStyle": "Enter plot style name or {byLayer} <{current}>",
  "style.refuse.plotStyleUnknown": "No plot style named \"{name}\".",
  "style.echo.plotStyleByLayer": "New objects take their layer's plot style.",
  "style.echo.plotStyleSet": "New objects take the plot style {value}.",
  "cmd.style.linetype.title": "Linetype",
  "cmd.style.lineweight.title": "Lineweight",
  "cmd.style.ltscale.title": "Linetype Scale",
  "cmd.style.plinegen.title": "Polyline Generation",
  /* ── version. ──                                                       */
  "cmd.version.branches.title": "Branches",
  "cmd.version.branch.title": "New Branch",
  "cmd.version.checkout.title": "Switch Branch",
  "cmd.version.diff.title": "Compare Versions",
  "cmd.version.list.title": "List Versions",
  "cmd.version.mark.title": "Name a Version",
  "cmd.version.compact.title": "Compact History",
  "cmd.version.merge.title": "Merge a Branch",
  "cmd.version.restore.title": "Restore a Version",
  "cmd.version.share.title": "Share This Drawing",
  "cmd.version.unshare.title": "Stop Sharing",
  "cmd.version.draftspace.title": "Draft Space",
  "cmd.version.auth.title": "Server Sign In",
  /* ── xref. ──                                                          */
  "cmd.xref.manage.title": "Xref",
  "cmd.xref.xclip.title": "Xclip",
  "cmd.underlay.attach.title": "Underlay",
  "cmd.underlay.extract.title": "Underlay Extract",
  /* ── settings. ── 60, the last and largest prefix. ⚠ `ViewCube` is a
  /*   product term and stays canonical, like a format name.*/
  "cmd.settings.activitybar.title": "Activity Bar",
  "cmd.settings.alias.title": "Command Alias",
  "cmd.settings.aperture.title": "Pick Aperture",
  "cmd.settings.autoupdate.title": "Check for Updates Automatically",
  "cmd.settings.autosave.title": "Autosave",
  "cmd.settings.savetime.title": "Autosave Interval",
  "cmd.settings.axes.title": "Axis Lines",
  "cmd.settings.cmddock.title": "Command Line Position",
  "cmd.settings.cmdfont.title": "Command Line Font",
  "cmd.settings.cmdlines.title": "Command Line Height",
  "cmd.settings.cmdopacity.title": "Command Line Fade",
  "cmd.settings.cmdsuggest.title": "Autocomplete Rows",
  "cmd.settings.copyhist.title": "Copy History",
  "cmd.settings.cubehome.title": "ViewCube Home",
  "cmd.settings.drafting.title": "Drafting Settings",
  "cmd.settings.elev.title": "Elevation",
  "cmd.settings.grid3d.title": "3D Grid Display",
  "cmd.settings.grid.title": "Grid Display",
  "cmd.settings.gridunit.title": "Grid Spacing",
  "cmd.settings.history.title": "History",
  "cmd.settings.isometric.title": "Isometric Drafting",
  "cmd.settings.isoplane.title": "Isoplane",
  "cmd.settings.isoplanenext.title": "Next Isoplane",
  "cmd.settings.keybind.title": "Keyboard Shortcut",
  "cmd.settings.language.title": "Language",
  "cmd.settings.limits.title": "Grid Limits",
  "cmd.settings.lineweightdisplay.title": "Show Lineweights",
  "cmd.settings.macro.title": "Macro",
  "cmd.settings.macrostop.title": "Stop Macro",
  "cmd.settings.menubar.title": "Menu Bar",
  "cmd.settings.ortho.title": "Ortho",
  "cmd.settings.osnap.title": "Object Snap",
  "cmd.settings.otrack.title": "Object Snap Tracking",
  "cmd.settings.dynucs.title": "Dynamic UCS",
  "cmd.settings.dyninput.title": "Dynamic Input",
  "cmd.settings.osnaps.title": "Object Snap Types",
  "cmd.settings.pdmode.title": "Point Style",
  "cmd.settings.pdsize.title": "Point Size",
  "cmd.settings.polarang.title": "Polar Increment",
  "cmd.settings.polar.title": "Polar Tracking",
  "cmd.settings.projmode.title": "Projection Mode",
  "cmd.settings.propbar.title": "Properties Bar",
  "cmd.settings.propbardock.title": "Properties Bar Position",
  "cmd.settings.reload.title": "Reload Settings Files",
  "cmd.settings.ribbonalign.title": "Ribbon Alignment",
  "cmd.settings.ribbondock.title": "Ribbon Position",
  "cmd.settings.ribbonicons.title": "Ribbon Icon Size",
  "cmd.settings.ribbon.title": "Ribbon",
  "cmd.settings.ribbontools.title": "Ribbon Tools",
  "cmd.settings.settings.title": "Settings",
  "cmd.settings.severwarn.title": "Sever Warning",
  "cmd.settings.snapcolor.title": "Snap Marker Color",
  "cmd.settings.snapsize.title": "Snap Marker Size",
  "cmd.settings.gripcolor.title": "Grip Color",
  "cmd.settings.gripsize.title": "Grip Size",
  "cmd.settings.snap.title": "Grid Snap",
  "cmd.settings.snapunit.title": "Snap Spacing",
  "cmd.settings.templatesFolder.title": "Templates Folder",
  "cmd.settings.textsize.title": "Text Height",
  "cmd.settings.toolbar.title": "Toolbars",
  "cmd.settings.units.title": "Units",
  "cmd.settings.viewcube.title": "ViewCube",
  "cmd.settings.viewTransition.title": "View Transition",
  "cmd.settings.visretain.title": "Xref Layer Overrides",
  "cmd.settings.workfolder.title": "Working Folder",
  "cmd.settings.workspace.title": "Workspace",
  "cmd.settings.wsreset.title": "Reset Workspace",
  "cmd.settings.zoomspeed.title": "Zoom Speed",
  /* ── PROMPTS: draw/line, draw/polygon, draw/divide ─────────────────────  */
  /* ⚠ The `<default>` and the KEYWORDS inside a prompt stay canonical —     */
  /*   `<Inscribed>` is what a drafter types, so it does not translate even  */
  /*   inside a French sentence.                                            */
  /* ⚠⚠ `measure.validate.tooMany` is a tPlural pair: a COUNT in a sentence  */
  /*   is prose, and English and French disagree at ZERO.                    */
  "line.prompt.first": "Specify first point",
  "polygon.prompt.sides": "Enter the number of sides <6>",
  "polygon.validate.sides": "A whole number of sides, {min} to {max}.",
  "polygon.prompt.center": "Specify the center of the polygon or",
  "polygon.prompt.edgeFirst": "Specify the first end of the edge",
  "polygon.prompt.edgeSecond": "Specify the second end of the edge",
  "polygon.prompt.option": "Enter an option <Inscribed>, or",
  "polygon.validate.option": "Enter Inscribed or Circumscribed.",
  "polygon.prompt.acrossFlats": "Specify a point on an edge (the across-flats radius)",
  "polygon.prompt.acrossCorners": "Specify a point on a vertex (the across-corners radius)",
  "divide.prompt.select": "Select an object to divide",
  "measure.prompt.select": "Select an object to measure",
  "divide.prompt.blockName": "Enter block name to insert <{name}>",
  "divide.validate.noBlock": "No block named \"{name}\".",
  "divide.prompt.segments": "Enter the number of segments, or",
  "divide.prompt.segmentsAgain": "Enter the number of segments",
  "divide.validate.segments": "The number of segments is a whole number from 2 to 32767.",
  "measure.prompt.length": "Specify the length of segment (the object is {length} long), or",
  "measure.prompt.lengthAgain": "Specify the length of segment",
  "measure.validate.tooMany.one": "That would place {count} marker along an object {length} long. Use a longer interval.",
  "measure.validate.tooMany.other": "That would place {count} markers along an object {length} long. Use a longer interval.",
  "measure.validate.zero": "The segment length must be greater than zero.",
  /* ── SHARED prompt sentences ──────────────────────────────────────────  */
  /* ⚠⚠ One sentence, one key, even across commands. "Specify next point   */
  /*   or" is LINE, PLINE and SPLINE; 20 sentences repeat across 58 of the  */
  /*   275 plain-string prompts. Keying them per FILE would put the same    */
  /*   text in the catalogue a dozen times, which is how the snap lists     */
  /*   and the LAYER widths drifted. `<command>.prompt.*` is for a sentence */
  /*   only that command says; `prompt.*` is for one several of them share. */
  "prompt.nextPoint": "Specify next point or",
  "prompt.firstCorner": "Specify first corner",
  "prompt.oppositeCorner": "Specify opposite corner",
  "prompt.otherAxisEndpoint": "Specify other endpoint of axis",
  /* ── SHARED, continued: the three commonest prompts in the product.       */
  /*   "Select objects" alone is SEVEN commands.                            */
  "prompt.selectObjects": "Select objects",
  "prompt.basePoint": "Specify base point",
  "prompt.secondPointDisp": "Specify second point of displacement",
  "prompt.arrayCenter": "Specify the center point of the array",
  /* ── PROMPTS: draw/circle, draw/ellipse, draw/polyline, draw/spline ────  */
  "circle.prompt.center": "Specify center point or",
  "circle.prompt.diameter": "Specify diameter",
  "circle.prompt.radius": "Specify radius",
  "circle.validate.radius": "A circle needs a non-zero radius.",
  "circle.prompt.diaFirst": "Specify first end of diameter",
  "circle.prompt.diaSecond": "Specify second end of diameter",
  "circle.prompt.tangent1": "Specify point on object for first tangent of circle",
  "circle.prompt.tangent2": "Specify point on object for second tangent of circle",
  "circle.prompt.p1": "Specify first point on circle",
  "circle.prompt.p2": "Specify second point on circle",
  "circle.prompt.p3": "Specify third point on circle",
  "arc.prompt.start": "Specify start point of arc",
  "arc.prompt.second": "Specify second point of arc",
  "arc.prompt.end": "Specify end point of arc",
  "ellipse.prompt.axisEnd": "Specify axis endpoint of ellipse or",
  "ellipse.prompt.otherAxisDist": "Specify distance to other axis",
  "ellipse.validate.secondAxis": "An ellipse needs a non-zero second axis.",
  "ellipse.prompt.center": "Specify center of ellipse",
  "ellipse.prompt.axisEndpoint": "Specify endpoint of axis",
  "ellipse.prompt.arcAxisEnd": "Specify axis endpoint of elliptical arc or",
  "ellipse.prompt.startAngle": "Specify start angle",
  "ellipse.prompt.endAngle": "Specify end angle",
  "polyline.prompt.start": "Specify start point",
  "polyline.prompt.arcPoint": "Specify point on arc or",
  "polyline.prompt.arcEnd": "Specify arc endpoint",
  "spline.prompt.first": "Specify first point of spline",
  "spline.prompt.startTangent": "Specify start tangent direction (Enter for none)",
  "spline.prompt.endTangent": "Specify end tangent direction (Enter for none)",
  "spline.prompt.select": "Select a spline",
  "spline.prompt.edit": "Spline [Add/Remove/{toggle}/eXit]",
  "spline.validate.edit": "Answer Add, Remove, Close/Open or eXit.",
  "spline.prompt.method": "Enter spline creation method",
  "spline.validate.method": "Answer Fit or CV.",
  "spline.prompt.firstCv": "Specify first control point",
  "spline.prompt.nextCv": "Specify next control point",
  "spline.refuse.editControlVertex":
    "That spline came from a file as a control-vertex curve, so it has no fit points to edit. SPLINEDIT works on splines drawn here.",
  "spline.prompt.removeFit": "Pick the fit point to remove",
  "spline.prompt.addFit": "Pick where to add a fit point",
  /* ── PROMPTS: draw/text and draw/table ────────────────────────────────  */
  /* ⚠ `{keys}` and the bracketed lists are typed vocabulary and stay      */
  /*   canonical inside a translated sentence. `table.axis.*` is the       */
  /*   opposite: Row/Column read as NOUNS there, so they translate.        */
  "text.prompt.start": "Specify start point of text or",
  "text.prompt.justify": "Enter justification [{keys}]",
  "text.validate.justify": "Not a justification. One of: {keys}.",
  "text.prompt.height": "Specify height <{height}> or",
  "text.validate.height": "Text height must be greater than zero.",
  "text.prompt.wrapWidth": "Specify wrap width",
  "text.validate.wrapWidth": "The wrap width must be greater than zero.",
  "text.prompt.rotation": "Specify rotation angle of text <0>",
  "text.prompt.type": "Type the text. Enter makes a new line; Ctrl+Enter finishes; Esc cancels; or click away",
  "text.prompt.select": "Select the text to edit",
  "text.prompt.edit": "Edit the text. Enter makes a new line; Ctrl+Enter finishes; Esc cancels; or click away",
  "text.prompt.defaultHeight": "Default text height <{height}>",
  /**
   * §8.2's BOXED text — requested 2026-09-29: the standard text tool should let
   * you draw a rectangle to create text in, with the option of single-line
   * text. The prompt ends in "or" because the keywords follow it, like
   * `text.prompt.start`.
   */
  "text.prompt.boxCorner": "Specify first corner of the text box or",
  "text.prompt.boxOpposite": "Specify opposite corner of the text box",
  "text.prompt.boxHeight": "Specify text height <{height}>",
  "text.refuse.boxWidth": "The text box needs a width. Pick the opposite corner to the left or right of the first.",
  "text.echo.singleLine": "Single-line text: TEXT now places one line at a point. Box switches back.",
  "text.echo.boxMode": "Boxed text: TEXT now takes a rectangle and wraps to its width. Single switches back.",
  "text.echo.styleOwnsHeight": "Style \"{name}\" fixes the height at {height}.",
  "textstyle.prompt.name": "Enter style name <{name}>",
  "textstyle.validate.noStyle": "No text style named \"{name}\". Use STYLE to create one.",
  "textstyle.prompt.createOrEdit": "Enter style name to create or edit <{name}>",
  "textstyle.validate.name": "A style needs a name.",
  "textstyle.list.fonts.one": "{count} font installed on this computer: {fonts}",
  "textstyle.list.fonts.other": "{count} fonts installed on this computer: {fonts}",
  "textstyle.list.noFonts": "This computer does not list its fonts — type a family name.",
  "textstyle.warn.fontMissing":
    "{font} is not installed here — this drawing will plot in a substitute on this computer.",
  "textstyle.prompt.font": "Enter font family <{font}>",
  "textstyle.prompt.height": "Enter height (0 for variable) <{height}>",
  "textstyle.validate.negative": "Height cannot be negative.",
  "textstyle.prompt.widthFactor": "Enter width factor <{factor}>",
  "textstyle.validate.widthFactor": "The width factor must be greater than zero.",
  "textstyle.prompt.oblique": "Enter oblique angle in degrees <{angle}>",
  "textstyle.validate.oblique": "The oblique angle must be under 85°.",
  "table.prompt.corner": "Specify the table's top-left corner",
  "table.prompt.columns": "Number of columns <3>",
  "table.validate.columns": "A table needs at least one whole column.",
  "table.prompt.rows": "Number of rows <4>",
  "table.validate.rows": "A table needs at least one whole row.",
  "table.prompt.select": "Select a table",
  "table.prompt.editWhat": "Edit what <Cell>",
  "table.validate.editWhat": "One of: Cell, Row, Column, Fit, Merge, Unmerge.",
  "table.prompt.cellText": "Text for {cell}",
  "table.validate.cellName": "Not a cell name. Use a column letter and a row number, like B3.",
  "table.axis.row": "Row",
  "table.axis.column": "Column",
  "table.prompt.axisAction": "{axis} <Insert>",
  "table.validate.axisAction": "One of: Insert, Delete.",
  "table.validate.range": "Out of range for this table.",
  "table.prompt.pickCell": "Pick a cell to edit",
  /* ⚠⚠ "Ctrl+Enter finishes" was MISSING here from 2026-07-31 until the    */
  /*   i18n migration made this prompt visible to `textPrompt.test.ts` —     */
  /*   the sweep read double-quoted literals and this one was a BACKTICK.    */
  /*   The editor has always bound Ctrl/Cmd+Enter; the sentence hid it.      */
  "table.prompt.editing":
    "Editing {cell}. Enter makes a new line; Ctrl+Enter finishes; Esc cancels",
  /* ── PROMPTS: the small modify/ commands ──────────────────────────────  */
  /* ⚠⚠ `qselect.prompt.colorValue` and `.linetypeValue` are TWO SENTENCES  */
  /*   where the English was one with a {noun} hole. A placeholder cannot   */
  /*   carry it: French needs "LA couleur telle quenregistrÉE" against      */
  /*   "LE type de ligne tel quenregistrÉ" — the article AND the participle */
  /*   agree with the noun. A gendered language does not take an English    */
  /*   sentence with a slot in it.                                          */
  /* ⚠ `draworder.prompt.option` is a tPlural PAIR: the count was built in  */
  /*   with `n === 1`, which is the rule this seam exists to enforce.       */
  "detach.prompt.select": "Select generated objects to detach",
  "offset.prompt.distance": "Specify offset distance or",
  "offset.validate.distance": "The offset distance must be greater than zero.",

  /**
   * ⚠⚠ **`engine/geometry`'s refusals — a directory that was in NO inventory.**
   *
   * These are what TRIM, EXTEND, OFFSET, BREAK, LENGTHEN and JOIN say when they
   * will not do the thing. They reach a drafter as a `reason` field on a result
   * object, which a command then echoes — so `echoInventory`, which reads
   * `ctx.echo(...)` arguments, never saw one of them, and `engine/geometry`
   * echoes nothing at all. 79 strings, zero coverage, never slice-planned.
   *
   * ⚠ Four interpolated `${e.type}` as the grammatical SUBJECT — *"A ${e.type}
   * has no length to break"*. That is rule 1 in `t.ts`, and the English is
   * REWORDED to *"That object has no length to break"* per the ruling: the
   * alternative is a sentence per noun per language, and French would need the
   * gender of every entity type before it could agree.
   *
   * ⚠ Entity type names are translated NOWHERE — `fillet.echo.joined` renders
   * *"Fusionné en un seul polyline"* today. Out of scope here (13 strings
   * repo-wide interpolate a type); recorded so it is not mistaken for done.
   */
  "break.refuse.notCurve": "That object has no length along it to break. ERASE removes it whole.",
  "break.refuse.zeroLength": "That object has no length to break.",
  "break.refuse.wholeObject": "That break would remove the whole object. ERASE does that.",
  "lengthen.refuse.notCurve": "That object has no length to change.",
  "lengthen.refuse.closed": "That object is closed — it has no end to lengthen from.",
  "lengthen.refuse.noLength": "That object has no length.",
  "lengthen.validate.positive": "A length has to be greater than zero.",
  "lengthen.refuse.leavesNothing": "That length leaves nothing.",
  "lengthen.refuse.lineNoDirection": "That line has no direction to extend along.",
  "lengthen.refuse.arcNoRadius": "That arc has no radius.",
  "lengthen.refuse.polylineNoSegment": "That polyline has no segment to extend.",
  "lengthen.refuse.polylineArcEnd":
    "That end of the polyline is an arc. Lengthening it could mean a longer arc or a tangent line, and Draft will not guess which — move the vertex instead.",
  "lengthen.refuse.segmentNoDirection": "That end segment has no direction to extend along.",
  "join.refuse.needOpenCurves":
    "JOIN needs two or more open curves that meet — lines, arcs or polylines. A closed one is already whole.",
  "join.refuse.gap":
    "Those do not meet — the nearest ends are {gap} apart. JOIN links curves that touch; it will not bridge a gap, because a bridged gap is invisible afterwards.",
  "join.refuse.forksOnly":
    "Those meet only where three or more come together, and JOIN will not choose which two to link there. Select only the curves of one path.",
  "offset.refuse.collapse": "That offset would collapse the geometry.",
  "offset.refuse.pickSideCurve": "Pick a point to one side of the curve.",
  "offset.refuse.point": "A point has no side to offset to — it is a position, not a curve.",
  "offset.refuse.array": "An array has no curve to offset — offset its source instead.",
  /**
   * ⚠⚠ **The image refusals name NO way out, deliberately.** The underlay's five
   * all end *"extract the part you need first"* — and `extractIn` is
   * `PdfSheet.extractIn`, which pulls VECTOR GEOMETRY out of a PDF page.
   * **A raster has none.** Promising a drafter a command that cannot apply to
   * what they selected is advice they cannot act on, which is worse than no
   * advice.
   *
   * ⚠ Each says the same true thing in the caller's own terms: a picture is
   * pixels rather than geometry, so the operation has no subject.
   */
  "offset.refuse.image": "An image is pixels, not geometry — there is no curve to offset.",
  "trim.refuse.image": "An image is pixels, not geometry — there is nothing to cut.",
  "extend.refuse.image": "An image is pixels, not geometry — there is nothing to lengthen.",
  "sweep.refuse.image": "An image is pixels, not geometry — there is no profile to sweep.",
  "profile.refuse.image": "An image is pixels, not geometry — it has no profile to take.",
  "offset.refuse.underlay":
    "An underlay cannot be offset — extract the part you need first.",
  /* ⚠ UNBUILT, not a boundary, and the sentence says which. Offsetting an   */
  /*   area is a real operation: the holes travel the other way, adjacent    */
  /*   loops merge, small holes vanish. It arrives with the booleans.        */
  "offset.refuse.region":
    "Offsetting a region is not built yet. Offset its boundary as a polyline, or grow the area with UNION.",
  "offset.refuse.solid":
    "A solid cannot be offset — that would be a shell, which Draft does not do.",
  "offset.refuse.pickSideXline": "Pick a point to one side of the construction line.",
  "offset.refuse.pickSideLine": "Pick a point to one side of the line.",
  "offset.refuse.viewport": "A viewport cannot be offset.",
  "offset.refuse.hatch": "A hatch cannot be offset — offset its boundary and the fill follows.",
  "offset.refuse.block": "A block reference cannot be offset — explode it first.",
  "offset.refuse.dimension": "A dimension cannot be offset.",
  "offset.refuse.text": "Text cannot be offset.",
  "offset.refuse.table": "A table cannot be offset.",
  "offset.refuse.tooSmall": "That curve is too small to offset.",
  /**
   * ⚠⚠ A SUCCESS that reports. OffsetOutcome was {ok:true, entity} |
   * {ok:false, reason} — so a refusal could speak and a success could not, and
   * offsetting an ellipse or a spline has silently returned an approximating
   * fit for as long as either has existed.
   *
   * ⚠ The approximation is NECESSARY, not a defect: the exact offset of an
   * ellipse or a spline is not one. The silence was the defect.
   *
   * ⚠ {tolerance} is the fit's own bound in DRAWING UNITS, so a drafter can
   * compare it against their own — the same courtesy offset.refuse.selfCross
   * pays eleven lines below by naming {radius} and {limit}.
   */
  "offset.echo.approximated":
    "Offset as a fitted curve, accurate to {tolerance} — the exact offset of an ellipse or a spline is not itself one.",
  "offset.refuse.selfCross":
    "That offset would cross itself: somewhere the curve bends tighter than {radius}. The largest offset on that side is {limit}.",
  "offset.refuse.selfCrossDoubleBack":
    "That offset would cross itself where the curve doubles back near itself. Try a smaller distance.",
  "trim.refuse.ellipseNeedsTwo": "An ellipse needs two intersections to be trimmed.",
  "trim.refuse.arcNoBound": "No intersections bound that part of the arc.",
  "trim.refuse.objectNoBound": "No intersections bound that part of the object.",
  "trim.refuse.circleNeedsTwo": "A circle needs two intersections to be trimmed.",
  "trim.refuse.point": "A point has no length between cutters to trim.",
  "trim.refuse.region":
    "A region is an area, not a curve to cut. Use SUBTRACT to take a piece out of it.",
  "trim.refuse.array": "An array cannot be trimmed. Edit its source, or explode it first.",
  "trim.refuse.solid": "A solid cannot be trimmed. Use SLICE to cut it with a plane.",
  "trim.refuse.spline":
    "A spline cannot be trimmed: part of it is not a spline through the same points. Move or remove a fit point with SPLINEDIT instead.",
  "trim.refuse.text": "Text cannot be trimmed.",
  "trim.refuse.table": "A table cannot be trimmed.",
  "trim.refuse.dimension": "A dimension cannot be trimmed.",
  "trim.refuse.block": "Explode the block before trimming it.",
  /**
   * ⚠⚠ Deliberately NOT sharing trim.refuse.block. "Explode the block" is the
   * nearest existing sentence and it would send a drafter to a command that
   * cannot help them — an underlay does not explode, it extracts.
   */
  "trim.refuse.underlay":
    "An underlay is paint, not geometry — extract the part you need, then trim that.",
  "trim.refuse.hatch": "Trim the boundary; the hatch follows it.",
  "trim.refuse.viewport": "A viewport is a window, not geometry.",
  "trim.refuse.xlineNoCross": "Nothing crosses that construction line.",
  "trim.refuse.polylineNoSegments": "That polyline has no segments.",
  "trim.refuse.polylineNoBound": "No intersections bound that part of the polyline.",
  "trim.refuse.polylinePointNotFound": "Could not locate that point on the polyline.",
  "trim.refuse.closedPolylineNeedsTwo": "A closed polyline needs two intersections to be trimmed.",
  "extend.refuse.ellipseClosed": "An ellipse is already closed — there is nothing to extend.",
  "extend.refuse.noBoundary": "No boundary found in that direction.",
  "extend.refuse.point": "A point has no end to extend to a boundary.",
  "extend.refuse.region":
    "A region's boundary is closed, so it has no end to extend. Use UNION to grow it.",
  "extend.refuse.solid": "A solid cannot be extended.",
  "extend.refuse.array": "An array cannot be extended. Edit its source, or explode it first.",
  "extend.refuse.spline":
    "A spline cannot be extended: a longer curve is not a spline through the same points. Add a fit point with SPLINEDIT instead.",
  /**
   * ⚠⚠ **The curve does not STOP at its pole — it goes to infinity and comes
   * back on the far branch, spatially NEARBY.** A rational quadratic is a
   * conic and both branches genuinely belong to it, so a cutter past the pole
   * is reachable in the algebra and unreachable as a drawn shape. Measured on
   * a `w = 2` quadratic: |C| is 2.78 at t=1.1, 4.95e+4 at the pole t=1.366,
   * and back to 12.4 at t=1.5.
   *
   * ⚠ So this is NOT "your curve stops existing" — the first wording, which the
   * measurement refuted — and it is not "no boundary in that direction", since
   * there demonstrably is one. **Everything before the pole IS searched**, so
   * it fires only when the ONLY crossing is on the far branch. Rare.
   *
   * ⚠⚠ **It replaces `extend.refuse.splineNoCurveBeyond`, which was written
   * three hours before the continuation existed and argued that a spline has no
   * shape beyond its ends.** It has one. The key was correct when written, the
   * ground moved under it, and it goes rather than being reworded — *a refusal
   * that outlives its reason tells a drafter they cannot do a thing they can.*
   *
   * ⚠ Unreachable from any real drawing on hand: all 10,194 splines in the corpus
   * are polynomial, so `W === 1` and no pole can exist. It needs a CONSTRUCTED
   * test, and this comment, or the first reader to find zero coverage deletes
   * the branch as dead.
   */
  "extend.refuse.splineThroughInfinity":
    "Extending to that boundary would take the curve out through infinity and back on its far side, which is not a shape Draft can draw. Choose a boundary before that point, or extend the other end.",
  "extend.refuse.closedCurve": "A closed curve cannot be extended.",
  "extend.refuse.circle": "A circle cannot be extended.",
  "extend.refuse.closedPolyline": "A closed polyline has no ends to extend.",
  "extend.refuse.polylineTooShort": "That polyline is too short to extend.",
  "extend.refuse.text": "Text cannot be extended.",
  "extend.refuse.table": "A table cannot be extended.",
  "extend.refuse.dimension": "A dimension cannot be extended.",
  "extend.refuse.block": "Explode the block before extending it.",
  "extend.refuse.underlay":
    "An underlay is paint, not geometry — extract the part you need, then extend that.",
  "extend.refuse.hatch": "Extend the boundary; the hatch follows it.",
  "extend.refuse.xlineInfinite": "A construction line is already infinite.",
  "extend.refuse.rayNothingBehind": "Nothing behind that ray to extend it to.",
  "matchprop.prompt.from": "Select the object to copy properties FROM",
  "matchprop.prompt.to": "Select the objects to copy them TO",
  "filter.prompt.option": "Enter an option to set <Enter to finish>, or",
  "draworder.prompt.option.one": "Enter object ordering option ({count} object)",
  "draworder.prompt.option.other": "Enter object ordering option ({count} objects)",
  "draworder.prompt.refAbove": "Select reference object to draw above",
  "draworder.prompt.refUnder": "Select reference object to draw under",
  /* ── XREF: what a loaded reference CONTAINS ───────────────────────────  */
  /* ⚠⚠ `describeLoad` broke three of `t.ts`'s four rules at once: three     */
  /*   hand-rolled `n === 1` plurals, an OPTIONAL middle clause appended by  */
  /*   the code, and the commas joining them living in TypeScript rather     */
  /*   than in the sentence.                                                 */
  /*   Now: each count is its own tPlural pair, and TWO whole sentences      */
  /*   carry the commas — so a language that punctuates a list differently    */
  /*   can reach them. ⚠ `describe.unresolved` is where the French colon      */
  /*   spacing shows: "{name} : {problem}".                                  */
  "xref.count.objects.one": "{count} object",
  "xref.count.objects.other": "{count} objects",
  "xref.count.nested.one": "{count} nested reference",
  "xref.count.nested.other": "{count} nested references",
  "xref.count.layers.one": "{count} layer",
  "xref.count.layers.other": "{count} layers",
  "xref.describe.loaded": "{name} — {objects}, {layers}.",
  "xref.describe.loadedNested": "{name} — {objects}, {nested}, {layers}.",
  "xref.describe.unresolved": "{name}: {problem}",
  /* ── XREF reload results ──────────────────────────────────────────────  */
  /* ⚠⚠ These four were CONTROL FLOW before they were strings: three call   */
  /*   sites read `said.startsWith("Reloaded")` to pick the echo severity,   */
  /*   so translating the success message would have made every successful   */
  /*   reload report as an ERROR. `reloadXref` returns { ok, message } now.  */
  "xref.echo.notAReference": "\"{name}\" is a block, not an external reference.",
  "xref.echo.nested": "\"{name}\" came in through {via} — reload that instead.",
  "xref.echo.unresolved": "{name}: {problem}. The geometry saved in this drawing is still shown.",
  "xref.echo.reloaded": "Reloaded {what}",
  /* ⚠ For a reload that THREW rather than one that failed a §7.5 check.
     Deliberately says only that it failed: the named outcomes above —
     nested, unresolved, not-a-reference — are the ones we can identify,
     and claiming this is one of them would be a guess. What the key buys
     over echoing the raw exception is a LOCALISED FRAME around a detail
     that cannot be localised, so a French drafter is not shown a bare
     English throw with no sentence around it. */
  "xref.echo.reloadFailed": "Reload failed: {error}",
  /* ── §16.1 / §16.3 PLANE GUARDS — 10 files across FIVE directories ────  */
  /* ⚠⚠ `refuseOnTiltedPlane` took its noun as an ENGLISH ARGUMENT — 19    */
  /*   sites passing "A polygon", "An external reference", "Text" — and the  */
  /*   noun was the GRAMMATICAL SUBJECT of the sentence. That is rule 1 in   */
  /*   `t.ts`, and it is unfixable by translation: French agrees the         */
  /*   participle with the subject, so one sentence cannot serve *"une       */
  /*   référence externe … placée"* and *"un polygone … placé"*.             */
  /*   Reworded so the sentence owns its subject and the noun is the OBJECT  */
  /*   of an infinitive — nothing agrees with it, in any gendered language.  */
  /*   ⚠ The English barely changed, which is exactly what made it invisible.*/
  /* ⚠⚠ A NOTICE, not a refusal, since the ruling of 2026-08-30 (§16.1).       */
  /*   `plane.refuse.create` is gone with the guard that echoed it.            */
  /* ⚠ `{what}` is in OBJECT position on purpose. It carries its own article   */
  /*   (`plane.thing.*`), and a French past participle placed after it would   */
  /*   have to agree with a gender the sentence cannot know.                   */
  "plane.note.unforeshortened":
    "The 2D pane draws {what} unforeshortened on this tilted plane — in the right place, at full size — because a projection shears, which a glyph box, a block's uniform scale and an array's placements cannot express.",
  /* ⚠ Object form WITH its article, so each language sets its own — French  */
  /*   needs "une"/"un"/"du" and English needs "a"/"an"/nothing, and neither */
  /*   can be derived from the other.                                        */
  "plane.thing.array": "an array",
  "plane.thing.attributeDefinition": "an attribute definition",
  "plane.thing.blockReference": "a block reference",
  "plane.thing.clippingBoundary": "a clipping boundary",
  "plane.thing.dimension": "a dimension",
  "plane.thing.hatch": "a hatch",
  "plane.thing.leader": "a leader",
  "plane.thing.mask": "a mask",
  "plane.thing.polygon": "a polygon",
  "plane.thing.table": "a table",
  "plane.thing.text": "text",
  "plane.thing.xref": "an external reference",
  /* ⚠ TWO keys rather than a placeholder, because the subject here is       */
  /*   either a canonical command name or the generic phrase — rule 3. A     */
  /*   command name IS safe as a subject: it is invariant and the verb that  */
  /*   follows is finite, so nothing agrees in gender with it.               */
  "plane.refuse.pickGeneric":
    "This command picks objects by clicking them, and a click is resolved on the construction plane — which is tilted, so the pick would land somewhere other than where you pointed. Set UCS World to work on this geometry.",
  "plane.refuse.pickNamed":
    "{command} picks objects by clicking them, and a click is resolved on the construction plane — which is tilted, so the pick would land somewhere other than where you pointed. Set UCS World to work on this geometry.",
  /* ⚠⚠ `someOnOtherPlane` was `${off.length} of those are`, which rendered  */
  /*   *"1 of those are on a different plane"* — an agreement fault in the   */
  /*   ENGLISH, shipped, and reachable any time exactly one of a multi-      */
  /*   entity selection sits off-plane. A tPlural pair fixes both languages. */
  "plane.refuse.allOnOtherPlane":
    "That selection is on a different plane from the current UCS, and this command works in the construction plane. Set the UCS to that plane — UCS Object, pointing at one of them, is the shortest way — and run it again.",
  "plane.refuse.someOnOtherPlane.one":
    "{count} of those is on a different plane from the current UCS, and this command works in the construction plane. Set the UCS to that plane — UCS Object, pointing at it, is the shortest way — and run it again.",
  "plane.refuse.someOnOtherPlane.other":
    "{count} of those are on a different plane from the current UCS, and this command works in the construction plane. Set the UCS to that plane — UCS Object, pointing at one of them, is the shortest way — and run it again.",
  /* ── XCLIP (§7.5) ─────────────────────────────────────────────────────  */
  /* ⚠ The boundary-point prompt carries a COUNT with no noun after it, so   */
  /*   it needs no plural pair — "0 so far" and "1 so far" differ in no      */
  /*   language here. The two forms are rule 3: the keyword clause only      */
  /*   exists once three points are down.                                    */
  "xclip.prompt.selectReference": "Select the reference or underlay to clip",
  "xclip.prompt.firstCorner": "Specify first corner of the clipping rectangle",
  "xclip.prompt.oppositeCorner": "Specify opposite corner",
  "xclip.prompt.boundaryPointNeeded": "Specify boundary point ({count} so far, 3 needed)",
  "xclip.prompt.boundaryPointMore": "Specify boundary point ({count} so far), or",
  "xclip.prompt.mode": "Replace the boundary, or turn it on and off <New>, or",
  "xclip.prompt.shape": "Rectangular or polygonal boundary <Rectangular>, or",
  "xclip.refuse.notAReference":
    "Nothing there is a block reference, an external reference or an underlay. CLIP limits what a reference SHOWS; to cut ordinary geometry, use TRIM.",
  "xclip.refuse.tooFewPoints": "A boundary needs at least three points.",
  "xclip.refuse.zeroScale": "\"{id}\" has a zero scale and cannot be clipped.",
  /* ⚠⚠ ON and OFF are TWO KEY PAIRS, not one with a {state} hole. The state  */
  /*   word is an adjective in French — *activée* / *désactivée* — and even   */
  /*   though it would agree with a FIXED subject here, a hole that holds an  */
  /*   inflecting word is the shape rule 1 exists to stop. Two keys costs two */
  /*   lines and cannot be got wrong later.                                   */
  /**
   * ⚠⚠ These three took a {count} and EMBEDDED the noun, which worked while
   * there was one clippable kind. With two, the noun has to vary — and three
   * nouns times three verbs is eighteen keys for a sentence that already knew
   * how to take a phrase, as xclip.echo.clipped below always has.
   *
   * ⚠ So they take {objects}, built from the xclip.count.* pairs. The plural
   * lives in the COUNT phrase, where it belongs, rather than being multiplied
   * through every sentence that mentions one.
   */
  "xclip.echo.on": "Clipping on for {objects}.",
  "xclip.echo.off": "Clipping off for {objects}.",
  "xclip.echo.removed": "Clipping boundary removed from {objects}.",
  /* ⚠ Two counts in one sentence, so each is its own pair and the SENTENCE   */
  /*   carries the words between them — the same shape `xref.describe.*` had  */
  /*   to be rebuilt into, and for the same reason.                           */
  /**
   * ⚠ references STAYS. A pure block-reference selection still reads "2
   * references" — no regression for the case that existed before underlays.
   * Calling an underlay a reference would be wrong in English and worse in
   * French, where the two nouns are not even the same gender.
   */
  "xclip.count.references.one": "{count} reference",
  "xclip.count.references.other": "{count} references",
  "xclip.count.underlays.one": "{count} underlay",
  "xclip.count.underlays.other": "{count} underlays",
  "xclip.count.objects.one": "{count} object",
  "xclip.count.objects.other": "{count} objects",
  "xclip.count.points.one": "{count} boundary point",
  "xclip.count.points.other": "{count} boundary points",
  "xclip.echo.clipped": "Clipped {objects} to {points}.",
  /* ── XREF command surface (§7.5) ──────────────────────────────────────  */
  "xref.prompt.pathOrBrowse": "Enter the drawing to reference, or",
  "xref.validate.pathOrBrowse": "Enter a path, or B to browse.",
  "xref.echo.nothingChosen": "Nothing chosen.",
  "xref.refuse.nameTaken":
    "A block named \"{name}\" already exists in this drawing. Rename it, or reference a file with a different name.",
  "xref.refuse.couldNotReference": "Could not reference {path}: {problem}",
  /* ⚠ Reworded from *"{path} has no model-space geometry"*: a path in SUBJECT */
  /*   position takes a verb that agrees, and the sentence now owns its head   */
  /*   noun with the path behind a preposition (rule 1).                       */
  "xref.refuse.noGeometry":
    "There is no model-space geometry in {path} — nothing would be shown.",
  "xref.refuse.unsupportedFormat":
    "Cannot reference {path}: unsupported file format.",
  "xref.prompt.insertionPoint": "Specify insertion point or",
  /* ⚠ Reworded to a LABEL for the same reason — *"{name} is loaded but not    */
  /*   placed"* puts two participles after a hole that decides their gender.   */
  "xref.echo.loadedNotPlaced":
    "Loaded but not placed: {name}. Run XREF again to place it.",
  "xref.echo.referenced": "Referenced {what}",
  "xref.echo.noReferences": "No external references. XREF Attach brings one in.",
  /* ⚠ TWO keys, not one with an {action} hole: *attached* / *overlaid* are   */
  /*   participles, and French inflects them — a hole holding an inflecting    */
  /*   word is exactly the shape rule 1 forbids.                               */
  "xref.echo.attachedAt": "{name} attached at {x}, {y}.",
  "xref.echo.overlaidAt": "{name} overlaid at {x}, {y}.",
  "xref.prompt.what":
    "Attach another drawing, or reload and list what this one references <List>, or",
  "cmd.block.library.title": "Block Library",
  "library.prompt.what": "Add a library, remove one, or list what is set up",
  "library.pick.folder": "Choose a folder of symbol drawings",
  "library.prompt.name": "Name for this library",
  "library.prompt.icon": "Icon for its button",
  "library.prompt.openWhich": "Open which library?",
  "library.prompt.renameWhich": "Rename which library?",
  "library.prompt.upWhich": "Move which library up?",
  "library.prompt.downWhich": "Move which library down?",
  "library.prompt.newName": "New name for this library",
  "library.refuse.nameTaken": "Another library is already called \"{name}\".",
  "library.refuse.atEnd": "\"{name}\" is already at that end.",
  "library.echo.renamed": "\"{from}\" is now \"{to}\".",
  "library.echo.moved": "Moved \"{name}\".",
  "library.prompt.removeWhich": "Remove which library?",
  "library.validate.needsName": "A library needs a name.",
  "library.validate.noSuchLibrary": "There is no library by that name.",
  "library.refuse.none": "No block libraries yet.",
  "library.refuse.alreadyAdded": "\"{name}\" already points at {folder}.",
  "library.echo.nothingChosen": "No folder chosen.",
  "library.echo.added": "Added the library \"{name}\", reading {folder}.",
  "library.echo.removed":
    "Draft has forgotten the library \"{name}\". The folder and its drawings are untouched.",
  "library.echo.librariesAre": "Libraries: {names}.",
  "library.echo.row": "{name} — {folder}",
  "libraryPanel.empty": "This folder holds no drawings yet.",
  "libraryPanel.unreadable": "Could not read {folder}.",
  "libraryPanel.couldNotRead": "Could not read \"{name}\": {problem}",
  "libraryPanel.tip.insert": "Insert \"{name}\" from this library",
  "libraryPanel.echo.alreadyDefined":
    "This drawing already has a block called \"{name}\", so that one is placed rather than the library's.",
  "librariesPanel.empty.before": "No block libraries yet.",
  "librariesPanel.empty.after":
    "points Draft at a folder of symbol drawings; every file in it becomes a block you can place.",
  "librariesPanel.btn.add": "Add",
  "librariesPanel.tip.add": "Choose a folder of symbol drawings",
  "librariesPanel.hint": "Click a row to open it. The dimmed button hides one from the left bar.",
  "librariesPanel.tip.open": "Open \"{name}\" — {folder}",
  "librariesPanel.tip.chooseIcon": "Choose an icon",
  "librariesPanel.aria.chooseIcon": "Choose an icon for {name}",
  "librariesPanel.tip.showInRail": "Show \"{name}\" in the left bar",
  "librariesPanel.tip.hideFromRail": "Hide \"{name}\" from the left bar",
  "librariesPanel.aria.showInRail": "Show {name} in the left bar",
  "librariesPanel.tip.forget": "Forget \"{name}\". The folder and its drawings are untouched.",
  "librariesPanel.aria.rename": "Rename {name}",
  "librariesPanel.aria.forget": "Forget {name}",
  "librariesPanel.capped":
    "The left bar shows {cap}; {count} more are behind its overflow button.",
  "library.overflow.title": "More libraries",
  "xref.refuse.nothingToDetach": "Nothing to detach — this drawing references no files.",
  "xref.refuse.notAReference": "\"{name}\" is a block definition, not an external reference.",
  "xref.refuse.detachNested":
    "\"{name}\" came in through {via}, so detaching it here would be undone by that reference's next reload. Detach {via} instead.",
  "xref.refuse.detachPlacedInBlock":
    "\"{name}\" was not detached — blocks still place it: {blocks}. Remove it from them with BEDIT, then detach it.",
  "xref.prompt.detachWhich": "Detach which reference?",
  "xref.echo.detached":
    "Detached \"{name}\". Its layers stay in the table — PURGE removes the empty ones.",
  "xref.refuse.nothingToReload": "Nothing to reload — this drawing references no files.",
  "xref.echo.referencesAre": "References: {names}",
  "xref.prompt.reloadWhich": "Reload which reference?, or",
  "xref.validate.noSuchReference": "No reference by that name.",
  /* ── the XREF listing ─────────────────────────────────────────────────  */
  /* ⚠⚠ `mode` and `status` were RAW DATA WORDS echoed straight out of the    */
  /*   source record — *"attach, loaded"* — so the listing spoke English even  */
  /*   though every sentence around it was keyed. A field that is displayed is */
  /*   display text, whatever it is called in the type.                        */
  /* ⚠ FOUR row keys rather than one with appendable clauses: "through" and    */
  /*   "problem" are independently optional, and rule 3 says an optional part  */
  /*   is a KEY, never punctuation glued on in TypeScript.                     */
  "xref.status.loaded": "loaded",
  "xref.status.unresolved": "unresolved",
  "xref.count.references.one": "{count} reference",
  "xref.count.references.other": "{count} references",
  "xref.list.row": "{name} — {mode}, {status}, {count} — {path}",
  "xref.list.rowThrough": "{name} (through {via}) — {mode}, {status}, {count} — {path}",
  "xref.list.rowProblem": "{name} — {mode}, {status}, {count} — {path} — {problem}",
  "xref.list.rowThroughProblem":
    "{name} (through {via}) — {mode}, {status}, {count} — {path} — {problem}",
  /* ── VISRETAIN echoes (§7.5) ──────────────────────────────────────────  */
  "visretain.echo.on": "Reloading a reference keeps this drawing's overrides of its layers.",
  "visretain.echo.off": "Reloading a reference takes the referenced file's own layer settings.",
  /* ── the XREF LOADER's own sentences (io/xrefLoad.ts) ─────────────────  */
  /* ⚠⚠ An OUTSIDE PRODUCER: these are made in `io/` and echoed by the XREF   */
  /*   command, so no directory-shaped inventory reads them — `xrefLoad.ts`   */
  /*   holds no `ctx.echo` at all, it RETURNS strings. The fifth slice in a   */
  /*   row to find English made elsewhere and spoken here.                     */
  /* ⚠ `problem` is substituted into `xref.describe.unresolved` and two       */
  /*   refusals, so it must be a sentence FRAGMENT with no leading capital    */
  /*   and no full stop — the sentence that receives it owns both.            */
  "xrefLoad.problem.noFile": "no file at {path}",
  /** *System Definition Spec* §10 — a reference is a LIVE link, and live placement of a system is Build's. */
  "xrefLoad.problem.systemDefinition":
    "{path} is a system definition, and a reference is a live link — placing a system live is Build's job, not Draft's",
  "xrefLoad.note.overlayNotTravelled":
    "{child} is an overlay in {parent}, so it did not travel with it.",
  "xrefLoad.note.usingSavedCopy":
    "{child}: {problem}. The copy saved in {parent} is being used instead.",
  /* ══ validate: REFUSALS — the fifth reach (see validateInventory.test.ts) ══ */
  /* ⚠⚠ A `validate:` callback's return value is echoed by `session.ts` as an  */
  /*   error. It is drafter-facing and it was invisible to every inventory,    */
  /*   because the literal sits in a command file and the echo happens in      */
  /*   another. 65 of these were still English on 2026-08-26.                  */

  /* ── shared confirmations — one concept, one key ──────────────────────  */
  /* ⚠ `array.validate.yesOrNo` was this string under a directory's name; two */
  /*   more files had their own copy. A shared refusal gets a shared prefix.  */
  "confirm.validate.yesOrNo": "Answer Yes or No.",
  "confirm.validate.yesNoAlways": "Answer Yes, No, or Always to stop being asked.",
  /* ⚠ The FRAME around §16.9's sever warning. The warning itself was already
     keyed; the " Continue? <No>" glued after it was not, so a French drafter
     read a French sentence ending in an English question. {warning} and
     {fallback} are substituted -- the fallback is a canonical keyword. */
  "confirm.prompt.continueWithDefault": "{warning} Continue? <{fallback}>",
  "confirm.validate.onOrOff": "Answer ON or OFF.",

  /* ── §16.10 solid primitives ──────────────────────────────────────────  */
  /* ⚠⚠ ONE key where there were FIVE spellings of one refusal — box,        */
  /*   cylinder, extrusion, wedge and a generic `A ${noun} must have a       */
  /*   height`. The noun was the GRAMMATICAL SUBJECT (rule 1) and the prompt */
  /*   above each already names the solid, so dropping it loses nothing and  */
  /*   makes the sentence translatable.                                       */
  "solid.validate.heightNonZero": "The height cannot be zero. Negative extrudes downward.",
  "solid.validate.pushDistance": "A push or pull needs a distance.",
  "solid.validate.radiusPositive": "The radius must be greater than zero.",
  "solid.validate.diameterPositive": "The diameter must be greater than zero.",
  "solid.validate.topRadiusNegative": "A top radius cannot be negative. Zero comes to a point.",
  "solid.validate.keywordOneOf": "Enter one of {keywords}.",
  "box.validate.lengthNonZero": "The length cannot be zero.",
  "box.validate.widthNonZero": "The width cannot be zero.",
  "torus.validate.tubeRadius": "The tube radius must be greater than zero.",
  "pyramid.validate.sides": "A pyramid needs a whole number of sides, three or more.",
  /* ⚠⚠ What a sentence calls a KIND of solid (`solidKindName`). The kind id
     (`extrusion`, `boolean`) is the file's token, never the drafter's word, and
     a tapered or sheared extrusion is named as one because that is what FILLET
     and CHAMFER refuse. Every sentence that uses these holds the noun as a
     PARENTHETICAL, so no article has to agree with it in any language. */
  "solid.kind.box": "box",
  "solid.kind.cylinder": "cylinder",
  "solid.kind.cone": "cone",
  "solid.kind.sphere": "sphere",
  "solid.kind.torus": "torus",
  "solid.kind.wedge": "wedge",
  "solid.kind.pyramid": "pyramid",
  "solid.kind.extrusion": "extrusion",
  "solid.kind.taperedExtrusion": "tapered extrusion",
  "solid.kind.shearedExtrusion": "sheared extrusion",
  "solid.kind.revolution": "revolved solid",
  "solid.kind.sweep": "sweep",
  "solid.kind.loft": "loft",
  "solid.kind.boolean": "boolean result",
  "solid.kind.fillet": "filleted solid",
  "solid.kind.chamfer": "chamfered solid",
  "solid.kind.imported": "imported body",

  /* ── LENGTHEN ─────────────────────────────────────────────────────────  */
  "lengthen.validate.percentPositive": "A percentage greater than zero.",

  /* ── PROPERTIES ───────────────────────────────────────────────────────  */
  "properties.validate.oneOf": "One of: {options}.",
  "properties.underlay.fade": "Fade",
  /**
   * ⚠⚠ READ-ONLY rows, and they scope propertiesOf's stated reason rather than
   * overturning it. "Its geometry is a list of points and a row of numbers is
   * the wrong shape for it" still stands — degree and control count are not
   * geometry, they are IDENTITY, and that is a different question.
   *
   * ⚠ Why they exist: Draft imports a 3DM curve EXACTLY — degree, control
   * net, knots and weights, nothing sampled — and nothing anywhere told a
   * drafter that. An exactly-imported curve looked identical to a sketched one,
   * so the whole value of reading 3DM precisely was invisible to the person
   * it was done for.
   *
   * ⚠⚠ "Rational" is not used and is NOT a row. A "Rational: No" row asks a
   * drafter to interpret a term to learn nothing — the answer is no almost
   * always and yes only on imported conics. It is a QUALIFIER on the definition
   * value, present only when true: an absent word is not a question.
   *
   * ⚠ Read-only by construction rather than convention: a ReadingField has no
   * `set`, so ReadingRow takes no onChange and there is nothing it could call
   * by mistake.
   */
  /**
   * §13.2 an imported solid. THREE READINGS, and three of these six keys are
   * VALUES rather than labels — a `ReadingField`'s `get` returns display text,
   * so "Closed solid" and "Open shell" are strings a drafter reads, exactly as
   * `properties.spline.controlsWeighted` is.
   *
   * ⚠ The body row is OMITTED when the name is empty rather than reading
   * "unnamed". A row that changes nothing on screen reads as broken, and this
   * one self-corrects: the reference kernel does not name bodies and neither do
   * NIST's exports, so it is invisible today and appears the day a file names
   * one.
   *
   * ⚠⚠ The shell row is a READING of a two-state fact, not a toggle. A drafter
   * cannot make an open shell closed, and §16.9's distinction is that an open
   * shell has NO VOLUME rather than being a worse solid — so it cannot be
   * measured or cut, which is the consequence they will meet.
   */
  "properties.imported.file": "Source file",
  "properties.imported.body": "Body",
  "properties.imported.shell": "Body type",
  "properties.imported.closedSolid": "Closed solid",
  "properties.imported.openShell": "Open shell",
  "properties.spline.definition": "Definition",
  "properties.spline.fitPoints": "Fit points",
  "properties.spline.controls": "Control vertices",
  "properties.spline.controlsWeighted": "Control vertices, weighted",
  "properties.spline.degree": "Degree",
  "properties.spline.controlCount": "Control vertices",
  /**
   * ⚠ Names the COUNT and the ACTION. A cap message without the number is one a
   * drafter cannot act on — they need to know how much smaller to draw.
   * ⚠ Not plural-keyed: count is always greater than cap and cap is at least 1,
   * so the singular is unreachable. A .one form here would be a key nothing
   * consumes, which fails the gate for a better reason than it would pass one.
   * ⚠⚠ That holds ONLY while the cap cannot be set below 1. A settable cap of 0
   * makes "1 object, more than the cap of 0" reachable and this needs plural
   * forms that day — the unreachability is a property of the CAP's range, not
   * of the sentence.
   */
  "underlay.extract.refuse":
    "That area holds {count} objects, more than the {cap} this can extract at once. Pick a smaller area.",
  "underlay.extract.none": "There is no underlay in this drawing to extract from.",
  "underlay.extract.prompt.select": "Select the underlay to extract from",
  "underlay.extract.notUnderlay": "That is not an underlay.",
  "underlay.extract.refuseImage":
    "Image underlays are raster images and have no vector geometry to extract.",
  "underlay.extract.prompt.corner": "First corner of the area to extract",
  "underlay.extract.prompt.opposite": "Opposite corner",
  /**
   * ⚠⚠ SHARED BY BOTH UNDERLAY COMMANDS, and that is why they are keyed
   * `underlay.refuse.*` rather than under either one. A message keyed
   * `underlay.attach.*` and displayed by EXTRACT is a misfiling, and this
   * family had one before — `prompt.notUnderlay` was an error echo wearing a
   * prompt's name. One concept, one key, inside the family that owns it: not
   * the cross-namespace borrowing that lets a reworded xref sentence say the
   * wrong noun here.
   *
   * ⚠ noReader is a real STATE, not an error: a build with no pdf.js still
   * draws, moves, clips and erases an underlay. "This build cannot" rather than
   * "something went wrong" is the difference between a drafter waiting for a
   * fix and one knowing what they have.
   *
   * ⚠⚠ {pages} is a COMPOSED PLURAL PHRASE, never a bare number. A one-page
   * PDF asked for page 2 would otherwise read "has 1 pages" — the same defect
   * as a participle that cannot agree with a substituted noun, and it was
   * written again an hour after that one was fixed. The plural lives in the
   * count phrase where it belongs.
   */
  "underlay.refuse.noReader": "This build cannot read underlay pages.",
  "underlay.refuse.unreadable": "Could not read {file}.",
  "underlay.refuse.noSuchPage": "{file} has {pages}, so there is no page {page}.",
  "underlay.count.pages.one": "{count} page",
  "underlay.count.pages.other": "{count} pages",
  "underlay.extract.empty": "Nothing to extract in that area.",
  "underlay.extract.label": "Extract from underlay",
  "underlay.extract.done.one": "{count} object extracted.",
  "underlay.extract.done.other": "{count} objects extracted.",
  /**
   * ⚠ §13.2's approximated channel one level down: a flattened curve is not the
   * curve that was drawn. extractIn already counts them, so reporting costs a
   * line and the drafter is the one who can judge whether it matters.
   */
  "underlay.extract.approximated.one": "{count} curve was flattened to line segments.",
  "underlay.extract.approximated.other": "{count} curves were flattened to line segments.",
  /**
   * ⚠ These duplicate two xref sentences word for word — deliberately, as their
   * own keys. Sharing would give an underlay command a key named xref.*, and the
   * day somebody rewords xref's to mention a DRAWING this one says the wrong
   * noun with nothing to catch it. The failure mode of sharing is silent; the
   * failure mode of duplicating is a tidy-up.
   *
   * ⚠⚠ validate.path names the LETTER B, in both languages, copying
   * xref.validate.pathOrBrowse exactly. A translated keyword the parser rejects
   * has bitten this project before.
   */
  "underlay.attach.prompt.pathOrBrowse": "Enter the PDF or image to attach, or",
  "underlay.attach.prompt.page": "Page to attach",
  "underlay.attach.prompt.at": "Specify insertion point",
  "underlay.attach.prompt.scale": "Specify scale factor",
  "underlay.attach.prompt.rotation": "Specify rotation angle",
  "underlay.attach.validate.page": "A page number is a whole number, 1 or more.",
  "underlay.attach.validate.scale": "A scale factor must be greater than zero.",
  "underlay.attach.pick.title": "Attach a PDF or image underlay",
  "underlay.attach.pick.label": "PDF or image",
  "underlay.attach.echo.nothingChosen": "Nothing chosen.",
  "underlay.attach.echo.attached": "Attached page {page} of {file}.",
  "underlay.attach.echo.attachedImage": "Attached image underlay {file}.",
  "underlay.attach.label": "Attach underlay",

  /* ── blocks ───────────────────────────────────────────────────────────  */
  "block.validate.noUnusedBlock": "No unused block by that name.",
  "keys.refuse.whenEmpty": "A `when` clause cannot be empty — leave it out for 'always'.",
  "keys.refuse.whenSyntax":
    "A `when` clause is context names joined by `&&`, optionally negated with `!`. There is no `||`.",
  "keys.refuse.whenEmptyTerm": "\"{clause}\" has an empty term.",
  "keys.refuse.whenUnknownContext": "There is no context called \"{name}\". Known: {known}.",
  "layout.validate.sheetNeedsName": "A sheet needs a name.",
  "layout.validate.sheetNameTaken": "A sheet named \"{name}\" already exists.",
  /* The kind of thing being renamed, as the OBJECT of the sentence below — a
     key rather than an English noun, so each language chooses its own. */
  "rename.kind.layer": "layer",
  "rename.kind.textstyle": "text style",
  "rename.kind.dimstyle": "dimension style",
  "rename.kind.block": "block",
  "rename.refuse.empty": "A name cannot be empty.",
  "blocks.refuse.renameXref":
    "\"{name}\" is an external reference, so its name comes from its file and the next reload would put it back.",
  "rename.refuse.clashWouldMerge":
    "A {kind} called {name} already exists. Renaming onto it would MERGE the two, which is a different operation.",
  "convert.skp.cfbWrapped":
    "This is a CFB-wrapped SKP model, which is how releases before 2013 stored them.",
  "subobject.refuse.nothingSelected":
    "Nothing sub-selected. Ctrl+click a face, an edge or a vertex of a solid in the 3D pane first.",
  "table.prompt.mergeFrom": "Merge from cell",
  "table.prompt.mergeTo": "Merge to cell",
  "generated.by.node": "a node",
  "generated.by.block": "a block definition",
  "generated.by.other": "something else in this drawing",
  "generated.by.many": "generators in this drawing",
  "generated.verb.editing.one": "editing it",
  "generated.verb.editing.other": "editing them",
  "generated.verb.erasing.one": "erasing it",
  "generated.verb.erasing.other": "erasing them",
  "generated.verb.moving.one": "moving it",
  "generated.verb.moving.other": "moving them",
  "generated.refuse.one":
    "That object was generated by {by}, so {verb} would be discarded the next time it regenerates. Edit what generated it, or DETACH it to take ownership of the geometry.",
  "generated.refuse.all":
    "Those objects were generated by {by}, so {verb} would be discarded the next time they regenerate. Edit what generated them, or DETACH them to take ownership of the geometry.",
  "generated.refuse.some":
    "{count} of those were generated by {by}, so {verb} would be discarded the next time they regenerate. Edit what generated them, or DETACH them to take ownership of the geometry.",
  "hatch.pattern.solid": "Solid fill",
  "hatch.pattern.ansi31": "Iron, brick, stone masonry",
  /**
   * ⚠⚠ **`ansi32` is ALREADY "Steel", so this one cannot be.** `acad.pat` calls
   * it *Steel material*, and two patterns described by the same word would be
   * indistinguishable in the one place a drafter chooses between them.
   *
   * ⚠ **Derived from the real DXFs, not from `acad.pat` — there is none on
   * this machine.** The reference application writes the pattern lines into
   * each HATCH record, and DXF groups 45/46 are the offset in WORLD coordinates
   * where `acad.pat` and Draft use the LINE's own frame. **Rotating by −angle
   * reproduces Draft's existing ANSI31 exactly**, which is the one validation
   * that transform has; STEEL shares its 45° angle, and PLASTI is at 0° where
   * the transform is the identity. STEEL agrees across two independent
   * drawings.
   */
  "hatch.pattern.steel": "Steel material",
  "hatch.pattern.plasti": "Plastic material",
  "hatch.pattern.ansi32": "Steel",
  "hatch.pattern.ansi37": "Lead, zinc, magnesium",
  "hatch.pattern.net": "Horizontal / vertical grid",
  "hatch.pattern.dots": "Dotted fill",
  "hatch.pattern.cmuSoldierStacked": "Concrete block, stacked bond",
  "hatch.echo.patternRow": "  {name} {description}",
  "attr.validate.tagRequired":
    "An attribute needs a tag — it is the name the value is stored under.",
  "attr.validate.tagNoSpaces": "A tag cannot contain spaces. Try ROOM_NUMBER.",
  "print.refuse.previewNoPrinter": "The browser preview cannot reach a printer.",
  "print.echo.sentToPrinter": "Sent to the printer.",
  "block.validate.scalePositive":
    "The scale factor must be greater than zero. Blocks scale uniformly.",
  "attext.validate.format": "One of: File, Table.",
  "wblock.validate.what": "Enter Selection or Block.",
  /* ⚠ §7.8's source prompt, English until 2026-09-08. The "or" LAST, because
     the session appends the keyword list after this string. */
  "wblock.prompt.what": "Write a <{fallback}>, or",
  "wblock.validate.noBlock": "No block named \"{name}\".",

  /* ── dimension styles ─────────────────────────────────────────────────  */
  /* ⚠ NOT shared with `textstyle.validate.name` even though the English is  */
  /*   identical: a dimension style and a text style are different objects,  */
  /*   and a language that wants to name which kind must be able to.         */
  "dimstyle.validate.name": "A style needs a name.",
  "dim.validate.landingPositive": "A landing must be longer than nothing.",

  /* ── UCS and views ────────────────────────────────────────────────────  */
  "ucs.validate.saveRestoreDelete": "Answer Save, Restore or Delete.",
  "ucs.validate.noNamedUcs": "No named UCS by that name.",
  "ucs.validate.nameEmpty": "A name cannot be empty.",
  "ucs.validate.worldReserved": "World is the WCS — it cannot be redefined.",
  "view.validate.noSuchView": "No view by that name.",

  /* ── the command line's own settings ──────────────────────────────────  */
  /* ⚠ `A whole number of ${noun}s from …` pluralised by appending "s" to a   */
  /*   substituted noun — English morphology in TypeScript, and rule 1 as     */
  /*   well. The prompt above it already says what is being counted.          */
  /* ⚠⚠ TWO keys, one per unit, rather than `A whole number of ${noun}s from…`. */
  /*   That form pluralised by APPENDING "s" to a substituted noun — English    */
  /*   morphology written in TypeScript — and put the noun where a language     */
  /*   may need to inflect it. The unit is a CLOSED SET of two, so naming both  */
  /*   costs one line and keeps the refusal saying what is being counted. ⚠ The */
  /*   first attempt dropped the noun entirely and a test caught it: something  */
  /*   was guarding that the refusal names its unit, and it was right to.       */
  "commandLine.validate.wholeLines": "A whole number of lines from {min} to {max}.",
  "commandLine.validate.wholeRows": "A whole number of rows from {min} to {max}.",
  "commandLine.validate.position": "Bottom, Top or Floating.",
  "commandLine.validate.opacity": "A number from {min} to 1. Below that it cannot be read.",
  "commandLine.validate.fontFamily": "A font family name, or a comma-separated stack.",
  "commandLine.validate.fontSize": "A size from {min} to {max} pixels.",
  "commandLine.validate.lineHeight": "A multiple from {min} to {max}.",

  /* ── grid, snap and polar ─────────────────────────────────────────────  */
  "grid.validate.spacingPositive": "The grid spacing must be greater than zero.",
  "grid.validate.majorEvery":
    "A major line falls every whole number of minor lines, at least one.",
  "snap.validate.spacingPositive": "The snap spacing must be greater than zero.",
  "polar.validate.increment": "The polar increment is between 0 and 180 degrees.",
  "polar.validate.trackingWindow": "The tracking window is between 0 and 90 degrees.",
  "isoplane.validate.oneOf": "One of: Left, Top, Right, Off.",

  /* ── other settings ───────────────────────────────────────────────────  */
  "language.validate.oneOf": "Enter one of: {tags}.",
  "macro.validate.needsName": "A macro needs a name.",
  "macro.validate.noSuchMacro": "No macro called \"{name}\".",
  "osnap.validate.type": "Enter a snap type, All, None, Aperture, Color, or press Escape.",
  "snapColor.validate.color": "Enter a color such as #ffd24a, or Reset to follow the theme.",
  "gripColor.validate.color": "Enter a color such as #00a2ff, or Reset to follow the theme.",
  "workspace.validate.noSuchWorkspace": "No workspace called \"{name}\".",
  "units.validate.oneOf": "One of: {keys}.",
  "units.validate.powerOfTwo": "Must be a power of two from 1 to 256.",
  "units.validate.zeroToEight": "Must be a whole number from 0 to 8.",
  "viewTransition.validate.duration": "Enter a duration between 0 and 5000 milliseconds.",
  "zoomSpeed.validate.range": "A whole number from {min} to {max}.",
  /* ── PRESET VIEWS and the VIEWCUBE (§16 3D views) ─────────────────────  */
  /* ⚠⚠ `PRESET_LABELS` in `engine/render3d/views.ts` was BOTH display and     */
  /*   IDENTITY: `parsePresetView` resolves typed input by lower-casing those  */
  /*   very strings, so "sw isometric" reaches the `sw` preset THROUGH the     */
  /*   label. Translating that table in place would have made the PARSER       */
  /*   language-dependent — a French drafter typing the English name would be  */
  /*   refused, and the canonical spelling would stop working. That is         */
  /*   `toLowerCase()` bridging display to identity, in the engine.            */
  /*   ✅ The two roles are separate now: `PRESET_LABELS` stays canonical and  */
  /*   serves the PARSER only; `presetLabel()` resolves these keys for DISPLAY.*/
  "view.preset.top": "Top",
  "view.preset.bottom": "Bottom",
  "view.preset.front": "Front",
  "view.preset.back": "Back",
  "view.preset.left": "Left",
  "view.preset.right": "Right",
  "view.preset.sw": "SW Isometric",
  "view.preset.se": "SE Isometric",
  "view.preset.ne": "NE Isometric",
  "view.preset.nw": "NW Isometric",
  /* ⚠ The ViewCube's edge and corner names. `regionLabel` joins two or three  */
  /*   of these — "Top-Front" — and BOTH the order and the hyphen were English */
  /*   convention living in TypeScript (rule 2). The joined forms are keys of  */
  /*   their own now, so a language sets its own order and its own separator.  */
  "view.axis.right": "Right",
  "view.axis.left": "Left",
  "view.axis.back": "Back",
  "view.axis.front": "Front",
  "view.axis.top": "Top",
  "view.axis.bottom": "Bottom",
  "view.region.two": "{first}-{second}",
  "view.region.three": "{first}-{second}-{third}",
  /* ⚠ ", rolled" was appended to a finished label in `ui/ViewCube.tsx` — a    */
  /*   participle glued to a value, which is rule 1 and rule 2 at once.        */
  "view.region.rolled": "{region}, rolled",
  "view.cube.homeTitle": "Home — {view} (CUBEHOME changes it)",
  "view.cube.home": "Home — {view}",
  /* ⚠⚠ The six words PAINTED ON THE CUBE, and rule 4 governs them: the face is
     a few dozen pixels of a rotating 3D box, so these are ABBREVIATIONS, not
     sentences. A translation that does not fit is a translation that is wrong
     here — check them on the cube itself, not in a settings panel. */
  "view.face.top": "TOP",
  "view.face.bottom": "BOT",
  "view.face.front": "FRONT",
  "view.face.back": "BACK",
  "view.face.right": "RIGHT",
  "view.face.left": "LEFT",
  /* ── VISUAL STYLES (§16.8) ────────────────────────────────────────────  */
  /* ⚠⚠ The SECOND table in `engine/render3d` that was display AND identity.
     `parseVisualStyle` matches `VISUAL_STYLE_LABELS[s].toLowerCase()` with the
     spaces stripped, so "shadedwithedges" resolves THROUGH the label. Same
     split as `PRESET_LABELS`: the table parses, these keys are read. Two
     instances in one directory is a pattern, not a coincidence — a new
     `*_LABELS` map in engine/ should be assumed to be doing both jobs until
     someone checks. */
  "visualStyle.name.wireframe": "Wireframe",
  "visualStyle.name.hidden": "Hidden",
  "visualStyle.name.shaded": "Shaded",
  "visualStyle.name.shadedEdges": "Shaded with Edges",
  "visualStyle.name.xray": "X-Ray",
  "visualStyle.prompt.which": "Visual style <{current}>",
  /* ⚠ Rule 3: the multi-pane clause is optional, so it is its own key rather
     than a fragment appended in TSX. */
  "visualStyle.status.title": "Visual style of the active 3D pane: {style}. Click to change it (VS).",
  "visualStyle.status.titleMulti":
    "Visual style of the active 3D pane: {style} — the other panes keep their own. Click to change it (VS).",
  /* ── CUBEHOME (§16.4) ─────────────────────────────────────────────────  */
  "cubeHome.prompt.which": "Home is {view} — which view should it be?",
  "cubeHome.echo.set": "ViewCube Home: {view}.",
  /* ══ commands/view (§16 views, §16.3 UCS) ═════════════════════════════ */

  /* ── ORBIT ────────────────────────────────────────────────────────────  */
  /* ⚠ TWO keys, not `Orbit is ${free ? "free" : "constrained"}` — the state  */
  /*   word is an adjective and French inflects it (rule 1).                  */
  "orbit.echo.isFree": "Orbit is free — Shift+middle-drag turns the view.",
  "orbit.echo.isConstrained": "Orbit is constrained — Shift+middle-drag turns the view.",
  "orbit.echo.alreadyLevel": "The view is already level.",
  "orbit.echo.levelled": "View levelled — world +Z is up again.",
  "orbit.echo.setFree":
    "Orbit: free. Shift+middle-drag now rolls as well as pitches — ORBIT Level puts it back.",
  "orbit.echo.setConstrained": "Orbit: constrained. World +Z stays up.",

  /* ── PAN / REGEN ──────────────────────────────────────────────────────  */
  "pan.prompt.basePoint": "Specify base point",
  "pan.prompt.secondPoint": "Specify second point",
  "pan.echo.panned": "Panned by {dx}, {dy}.",
  "regen.echo.done": "Regenerated — annotation recomputed and the view redrawn.",

  /* ── the 3D pane ──────────────────────────────────────────────────────  */
  "view3d.echo.toggled": "Pane switched. Shift+middle-drag orbits, middle-drag pans, wheel zooms; 3D switches back.",
  "corner3d.echo.toggled": "3D window toggled. 3DWINDOW closes it again.",
  /* ⚠⚠ Reworded from `${p.label} is not built yet.` — a panel name in SUBJECT */
  /*   position, which French cannot agree (rule 1). This is also the whole of  */
  /*   the `unavailable:` reach in this directory.                             */
  /* ⚠ Two sentences, because `isPanelEnabled` is false for three reasons and
     only `planned` is "not built". `preview` and `internal` are BUILT and simply
     not in this channel -- see `panelUnavailableKey`. */
  "panelCmd.refuse.notBuilt": "Not built yet: {panel}.",
  "panelCmd.refuse.notInThisBuild": "Not available in this build: {panel}.",

  /* ── ZOOM ─────────────────────────────────────────────────────────────  */
  /* ⚠ The corner leads because a pick at this prompt IS the first corner of a */
  /*   window (`acceptsPoint`) — the prompt says what a click does.           */
  /* ⚠ `(n, nX or nXP)` because the scales are TYPED, not keywords, so the    */
  /*   bracket list cannot advertise them — the classic prompt names them the  */
  /*   same way. `nX` and `nXP` are canonical in every language: they are     */
  /*   what the parsers read.                                                 */
  /* ⚠ A NEW key, not `zoom.prompt.scaleFactor` reworded (2026-10-03, `nXP`): */
  /*   the five previews translated the old sentence, and a reworded English  */
  /*   key would have left them saying `(n or nX)` with nothing to flag it.   */
  /*   Retiring the key makes them show this English until they catch up.     */
  /* ⚠ `<real time>` is what ENTER does here (2026-10-03), as the conventional */
  /*   prompt says — a default nobody types, so it is translated, unlike       */
  /*   `<Inscribed>`.                                                         */
  "zoom.prompt.cornerOrScale":
    "Specify corner of window, enter a scale factor (n, nX or nXP) <real time>, or",
  "zoom.refuse.empty": "Nothing to zoom to — the drawing is empty.",
  "zoom.validate.positive": "Scale factor must be greater than zero.",
  "zoom.refuse.noArea": "A zoom window needs a width and a height — those corners enclose no area.",
  "zoom.refuse.no2dPane":
    "ZOOM moves the 2D pane, and this drawing is showing 3D or its node graph. The wheel zooms here; 3D switches back to 2D.",
  /* ZOOM's classic options, 2026-10-02: All, Center and Object. */
  "zoom.refuse.allNoExtent":
    "Nothing to zoom to — every object is on a frozen layer or is a construction line, and no LIMITS are set.",
  "zoom.prompt.center": "Specify center point",
  /* ⚠ A bare number is a HEIGHT at this prompt, where at ZOOM's first prompt */
  /*   it is an absolute scale — the classic Center's meaning, so it is said.  */
  "zoom.prompt.magnificationOrHeight": "Enter magnification (nX) or height",
  "zoom.validate.heightPositive": "Height must be greater than zero.",
  "zoom.prompt.selectObjects": "Select objects to zoom to",
  "zoom.refuse.objectNoExtent":
    "Nothing selected has an extent to zoom to — a construction line is infinite.",
  /* ZOOM Previous, 2026-10-03. "Here" because the history is per space and */
  /*   per viewport: a sheet's zooms are not the model's to go back through. */
  "zoom.refuse.noPrevious": "No previous view saved — nothing has zoomed or panned here yet.",
  /* ZOOM nXP, 2026-10-03: a viewport's scale against the sheet (§9). */
  "zoom.refuse.paperNeedsViewport":
    "nXP sets a viewport's scale against the sheet, so it works only inside one — double-click into a viewport on a sheet (or MSPACE) first.",
  "zoom.refuse.paperLocked": "This viewport is locked, so nXP leaves its scale alone — unlock it with VPLOCK first.",
  /* ZOOM real-time, 2026-10-03: what the drag does and how it ends. */
  "zoom.prompt.realtime":
    "Drag up to zoom in, down to zoom out — Enter keeps the view, Esc goes back to where it was",

  /* ── VPORTS ───────────────────────────────────────────────────────────  */
  /* ⚠ `ARRANGEMENT_LABELS` was a local English table substituted into two     */
  /*   sentences. Keyed, and it never fed a parser — unlike PRESET_LABELS.     */
  "vports.arrangement.thirdAngle": "third-angle projection (Top above Front, Right beside it)",
  "vports.arrangement.firstAngle": "first-angle projection (Front above Top, Right on the left)",
  "vports.arrangement.reading": "reading order (no projection convention)",
  "vports.prompt.configuration": "Viewport configuration <4>, or",
  "vports.echo.arrangementIs": "Arrangement is {arrangement}.",
  "vports.echo.arrangementSet": "Arrangement: {arrangement}.",
  "vports.echo.one": "One viewport. The 3D panes are closed.",
  "vports.refuse.onlyOneAndFour":
    "Only 1 and 4 are built. \"{choice}\" is the same mechanism with a different split.",
  /* ⚠ ONE key, not two joined with `+`. The old form ended a value with a
     TRAILING SPACE so the halves would meet — punctuation living in a string
     because the code was doing the joining (rule 2). */
  "vports.echo.four":
    "Four viewports, {arrangement}. The drawing pane is {quadrant} — it is the Top view, and the only pane you can draw in.",
  "vports.quadrant.topLeft": "top-left",
  "vports.quadrant.topRight": "top-right",
  "vports.quadrant.bottomLeft": "bottom-left",
  "vports.quadrant.bottomRight": "bottom-right",
  "vports.quadrant.notShown": "not shown",
  "vports.prompt.arrangement": "Arrangement",

  /* ── VISUAL STYLE echoes ──────────────────────────────────────────────  */
  "visualStyle.echo.activePane": "{style} — the active 3D pane's style. The others keep theirs.",
  "visualStyle.echo.onlyPane": "{style} — the 3D pane's style; the 2D pane is always Wireframe.",
  "visualStyle.echo.hidden": "Hidden — occluded edges removed. Use VS to go back to Wireframe.",
  /** VS, HIDE, the status-bar chip and VIEW Restore while the 2D pane has the border (decided 2026-10-06). */
  "visualStyle.refuse.drawingPane": "Click a 3D pane first: the 2D pane has no visual style.",

  /* ── PLAN ─────────────────────────────────────────────────────────────  */
  "plan.prompt.which": "Plan view of <Current>, or",
  "plan.use.worldUcs": "the World UCS",
  "plan.use.currentUcs": "the current UCS",
  "plan.use.namedUcs": "UCS \"{name}\"",
  "plan.refuse.noneSaved":
    "No named coordinate systems have been saved. Use UCS Named to save one.",
  "plan.prompt.whichOne": "Which one? [{names}]",
  "plan.echo.done":
    "Plan view of {label}. The 2D pane is already that view, so this points the 3D pane at it.",
  "plan.echo.done3d":
    "Plan view of {label}, in the 3D pane. The 2D pane is a fixed top view and keeps showing the projection.",
  /* ── named VIEWS (§16.4) ──────────────────────────────────────────────  */
  "view.prompt.preset": "Preset view or",
  "view.echo.presetSet": "{view}.",
  /* ⚠ Rule 3: the list of existing names is optional, so it is a second key. */
  "view.prompt.nameForCurrent": "Enter a name for the current view",
  "view.prompt.nameForCurrentWith": "Enter a name for the current view [{names}]",
  /* ⚠⚠ TWO keys, not `${overwriting ? "Replaced" : "Saved"} view "{name}"`.
     Both are participles and French inflects them — a hole holding an
     inflecting word is exactly what rule 1 forbids. */
  "view.echo.saved": "Saved view \"{name}\".",
  "view.echo.replaced": "Replaced view \"{name}\".",
  "view.refuse.otherSpace": "\"{name}\" is a view of {space}. Switch to it first.",
  "view.echo.restored": "Restored \"{name}\".",
  /**
   * §13.2's rule at the VIEW: a loss is reported where it is observable.
   *
   * ⚠⚠ A NOTE rather than a refusal — the zoom still happens and frames
   * everything else, which is the whole point. It says what was left out and
   * why, because the alternative is a drawing that silently omits an object
   * from its own extents.
   *
   * ⚠ It names the COUNT and not the ids: on a file where this happens it is
   * rarely one object, and a drafter cannot act on an entity id.
   */
  "view.note.implausibleCoords.one":
    "{count} object has a coordinate too large to be a position and was left out of the extents.",
  "view.note.implausibleCoords.other":
    "{count} objects have coordinates too large to be positions and were left out of the extents.",
  "view.echo.restoredTopOnly":
    "Restored \"{name}\". The 2D pane is a top view, so only its window applies there.",
  "view.prompt.restoreWhich": "Restore which view?",
  "view.prompt.deleteWhich": "Delete which view?",
  "view.prompt.renameWhich": "Rename which view?",
  "view.prompt.newNameFor": "Enter a new name for \"{name}\"",
  "view.echo.deleted": "Deleted view \"{name}\".",
  "view.echo.renamed": "Renamed \"{from}\" to \"{to}\".",
  "view.echo.noneSavedWithPresets":
    "No named views have been saved. The ten presets are always available.",
  "view.refuse.noneSaved": "No named views have been saved.",
  /* ⚠⚠ `${saved.length} named view(s):` — the PARENTHESISED S, a refusal to
     choose a form that translates even worse than a ternary: French wants
     *vue* / *vues*, and a three-category language has nowhere to put them.
     ⚠ `commands/view` was on NO plural inventory, because that detector is
     line-based and cannot tell `basis(s)` in the spline maths from a dodge
     inside a literal. See the note in `pluralRule.test.ts`. */
  "view.count.named.one": "{count} named view:",
  "view.count.named.other": "{count} named views:",
  "view.prompt.pickWith": "{prompt} [{names}]",
  "view.list.row": "  {name} — {direction}, {height} high, {style}, UCS {ucs}",
  "view.list.rowInSpace": "  {name} — {direction}, {height} high, {style}, UCS {ucs} ({space})",
  "view.use.unnamedUcs": "unnamed",
  "view.space.model": "model space",
  "view.space.aLayout": "a layout",
  /* ── UCS (§16.3) ──────────────────────────────────────────────────────  */
  "ucs.prompt.newOrigin": "Specify new origin or",
  "ucs.echo.nowWorld": "UCS is now World.",
  "ucs.refuse.noPrevious": "No previous UCS in this session.",
  /* The "nothing sub-selected" case reuses subobject.refuse.nothingSelected,
     which already names the gesture. Two wordings of one instruction is how
     two of them come to disagree. */
  "ucs.refuse.notAFace": "A face must be sub-selected, not an edge or a vertex.",
  "ucs.refuse.faceDegenerate": "That face does not define a construction plane.",
  /* No bracketed list here: CommandSession appends one from `keywords`, and a
     prompt that writes its own renders it twice -- promptKeywordSweep gates it. */
  "ucs.prompt.faceAdjust": "Accept the face plane or",
  /* View reads the camera where the panes publish it, so its only failure is a
     camera that names no plane at all - unreachable today, and refused rather
     than left to do nothing silently. */
  "ucs.refuse.cameraDegenerate":
    "The current view direction does not define a construction plane.",
  /* ⚠ The axis is a canonical X/Y/Z token, not a translated noun — safe in a
     hole for the same reason a command name is. */
  "ucs.prompt.rotationAngle": "Specify rotation angle about {axis} <0>",
  "ucs.warn.edgeOn":
    "That plane is edge-on to the drawing pane, so point picks in it will be refused. Typed coordinates and object snaps still work.",
  "ucs.prompt.newOriginPoint": "Specify new origin point",
  "ucs.prompt.positiveX": "Specify point on positive portion of X axis",
  "ucs.prompt.positiveY": "Specify point on positive-Y portion of the plane",
  "ucs.prompt.selectObject": "Select an object to align the UCS with",
  "ucs.refuse.cannotAlign": "Cannot align to {reason}",
  "ucs.prompt.named": "Named UCS",
  "ucs.refuse.noneSaved": "No named coordinate systems have been saved.",
  "ucs.prompt.whichOne": "Which one? [{names}]",
  "ucs.prompt.nameForCurrent": "Enter a name for the current UCS",
  "ucs.echo.savedAs": "Saved as \"{name}\".",
  "ucs.echo.current": "Current: {ucs}",
  "ucs.echo.noneSavedReport": "No named coordinate systems saved.",
  /* ⚠ The indent AND the colon belong to the language — French puts a space
     before ":". My prose scan missed this one entirely: strip the two
     interpolations and all that is left is "  : ", which has no words in it. */
  "ucs.list.row": "  {name}: {ucs}",
  "ucs.echo.deleted": "Deleted \"{name}\".",
  /* ⚠⚠ FOUR keys, because the NAME and the PLANE NORMAL are independently
     optional and the old form appended each with punctuation glued on in
     TypeScript — `${u.name ? ` "${u.name}"` : ""}` put a leading space and a
     pair of quotes inside a substituted VALUE, which is rule 3 exactly. */
  "ucs.describe.world": "UCS is World.",
  "ucs.describe.plain": "UCS: origin {origin}, X axis at {deg}°.",
  "ucs.describe.named": "UCS \"{name}\": origin {origin}, X axis at {deg}°.",
  "ucs.describe.plainTilted": "UCS: origin {origin}, X axis at {deg}°, plane normal {normal}.",
  "ucs.describe.namedTilted":
    "UCS \"{name}\": origin {origin}, X axis at {deg}°, plane normal {normal}.",
  "ucsIcon.prompt.show": "Show the UCS icon?",
  "ucsIcon.echo.on": "UCS icon on.",
  "ucsIcon.echo.off": "UCS icon off.",
  /* ══ SHARED COUNT NOUNS — the `(s)` class ═════════════════════════════ */
  /* ⚠⚠ `${n} layer(s)` — the PARENTHESISED S. The same refusal to choose a
     form as a ternary, and it translates worse: French wants *calque* /
     *calques*, and a language with three plural categories has nowhere to put
     them. 18 of these were live on 2026-08-26.

     ⚠ `pluralRule.test.ts` had recorded this as UNGUARDABLE: `/\w\(s\)/`
     matches `basis(s)` in the spline maths, and *"telling them apart needs to
     know whether the match is inside a literal, which this line-based sweep
     cannot."* A literal-aware scan can, and finds zero spline false positives.

     ⚠ These are COUNT PAIRS ONLY, composed into sentences that are still
     English — the same shape `xref.count.*` uses. The surrounding prose belongs
     to `commands/file` and `commands/settings`, which are unmigrated; fixing the
     plural does not require migrating the sentence, and pretending otherwise
     would be scope creep into two whole directories. */
  "count.layers.one": "{count} layer",
  "count.layers.other": "{count} layers",
  "count.blockDefinitions.one": "{count} block definition",
  "count.blockDefinitions.other": "{count} block definitions",
  "count.sheets.one": "{count} sheet",
  "count.sheets.other": "{count} sheets",
  "count.entities.one": "{count} entity",
  "count.entities.other": "{count} entities",
  "count.solids.one": "{count} solid",
  "count.solids.other": "{count} solids",
  "count.triangles.one": "{count} triangle",
  "count.triangles.other": "{count} triangles",
  "count.viewports.one": "{count} viewport",
  "count.viewports.other": "{count} viewports",
  "count.objects.one": "{count} object",
  "count.objects.other": "{count} objects",
  "count.templates.one": "{count} template",
  "count.templates.other": "{count} templates",
  "count.shippedTemplates.one": "{count} shipped template",
  "count.shippedTemplates.other": "{count} shipped templates",
  "count.drawings.one": "{count} drawing",
  "count.drawings.other": "{count} drawings",
  "count.lines.one": "{count} line",
  "count.lines.other": "{count} lines",
  "count.items.one": "{count} item",
  "count.items.other": "{count} items",
  "count.unresolvedConflicts.one": "{count} unresolved conflict",
  "count.unresolvedConflicts.other": "{count} unresolved conflicts",
  "count.snapshots.one": "{count} snapshot",
  "count.snapshots.other": "{count} snapshots",
  "count.outlinePolylines.one": "{count} outline polyline",
  "count.outlinePolylines.other": "{count} outline polylines",
  /* ══ commands/file (§7.8, §13.2 and the document tabs) ═══════════════ */
  /* ⚠ `String(err)` stays interpolated everywhere below: it is a SYSTEM error
     text, not ours to translate, and inventing a sentence around it would hide
     what the OS actually said. The sentence that CARRIES it is keyed. */

  /* ── SAVE / OPEN ──────────────────────────────────────────────────────  */
  "file.echo.savedTo": "Saved to {path}",
  "file.refuse.saveFailed": "Save failed: {error}",
  "file.echo.saveCancelled": "Save cancelled.",
  "file.use.drawingFilter": "Amalgative drawing",
  "file.refuse.openNeedsWindow": "Opening a drawing needs the application window.",
  "file.refuse.couldNotRead": "Could not read {path}: {error}",
  /* ⛔ 0.6.7: the ENGINE's exception is not a sentence (`readFailure.ts`), and a
     DXF's text is decoded by its own era (`decodeTextDxf`). */
  "file.refuse.couldNotReadUnexpected":
    "Could not read {path}: Draft met something in it that it did not expect, and stopped before changing the drawing.",
  "fileImport.refuse.dxfNotUtf8":
    "Could not read {path}: it is a DXF from 2007 or later, whose text must be UTF-8, and some of it is not.",
  "fileImport.refuse.dxfEncodingUnknown":
    "Could not read {path}: it states no DXF version, and its text is not UTF-8, so Draft cannot tell how to read it.",
  "file.refuse.noSuchDrawing": "No such drawing: {path}",
  /* ⚠ `file.refuse.dwgNeedsDesktop` stood here, and the six "needs the desktop
     app" refusals for DWG, 3DM, `.ai`, binary STL and IDENTIFY went with it
     (WEB_SCOPE W1): each refused a READ, and every one of those readers runs in
     a browser. What is still desktop-only — the external converter — says
     `desktop.only`, the one sentence for that. */
  /* ⚠⚠ THE SAME DEFECT, APPLIED TO THE PATTERN. Cutting a DWG door and
     stopping there would leave 3DM, SVG and STEP reaching `amdrRead` and
     printing SQLite's `file is not a database` — the exact sentence the DWG
     door was cut to remove, in four more places. A fix that is not applied to
     the pattern is how this repository has shipped a defect it had already
     fixed twice.
     ⚠ A REFUSAL rather than a door: these formats MERGE into a drawing, and
     `OPEN` making an empty one to merge into would be inventing a meaning for
     them. The sentence names the command that does work, so the drafter is not
     merely stopped. {format} and {command} are canonical product tokens,
     substituted rather than translated. */
  "file.refuse.openNeedsImport":
    "{path} is a {format} file. Draft merges those into a drawing rather than opening them as one — start or open a drawing, then run {command}.",
  /* ⚠⚠ A REFUSAL, not a failure, and the distinction is the reason for two
     keys rather than one. Draft's own reader needs the R2004 system header,
     which the R13-R2000 generations do not have — so this is a property of the
     file's format generation and no amount of retrying changes it. Saying
     "install a converter", which is all this case said before, sends a drafter
     to fix something that was never wrong.
     ⚠ {release} is the format owner's own designation — "2000-2002", "Release
     14" — canonical in every language and substituted, never translated. When
     the signature has no name this key is not used; `dwgUnreadable` is. */
  /*
   * ⚠⚠ **This said "an older one needs a converter" until 2026-09-18, and by then
   * Draft had no converter to mean.** The third-party converters were removed on
   * licensing grounds, so the sentence sent a drafter to install something Draft
   * would not look for. Same defect as the "No DWG converter was found" paragraph
   * reported the same day: a message that outlived the thing it described.
   *
   * ⚠ Pre-2004 was a SETTLED refusal — older than 2004 was ruled not needed on
   * 2026-09-18 — until the library model arrived saved as 2000 on 2026-09-24, and
   * R2000 is read since. It names the re-save, which always works and needs
   * nothing installed.
   *
   * ⛔⛔ **"Draft reads the 2004 format and later" was not true, and a 2007
   * drawing proved it (a real one, 2026-09-24).** The floor Draft has verified is
   * 2010 (AC1024); 2007 (AC1021) is a container this reader does not decode at
   * all, and 2004 (AC1018) is tried but has never been seen to read. So the
   * sentence now states the verified floor, and it ALSO covers a 2007 file
   * refused up front and a 2004 file whose try failed — neither of which may be
   * called damaged. The re-save offers DXF as well, which every version of the
   * program that wrote it can produce.
   * ⚠ "{release} format" rather than "from {release}": the release can be
   * "Release 14", and "from Release 14" read as a date.
   *
   * ⚠ The floor moved to 2000 the same day: Draft now decodes the R2007 and
   * R13–R15 containers and the pre-R2007 object formats, and has read the real
   * 2007, 2004 and 2000 drawings to match the same model saved as 2018
   * (docs/formats/DWG_R2007.md). The floor is still the VERIFIED one, nothing lower — so
   * this sentence now speaks only to R14 and older.
   */
  "file.refuse.dwgTooOld":
    "{path} is a DWG in the {release} format, which Draft cannot read. Draft reads DWG from the 2000 format onward — re-save it from the program that wrote it as a 2000 or newer DWG, or as a DXF.",
  /* ⚠ NOT the same fact as `dwgTooOld`: this file IS a generation Draft reads
     (2000 onward since 2026-09-24) and it still could not be read. Damage and an unsupported
     structure are both live possibilities and the sentence says so rather than
     guessing.
     ⛔ It ended "a converter would read it more completely" until 2026-09-24 —
     but the converters were removed 2026-09-18, the Bridge has no download to
     name, and a missing converter is reported as nothing. It recommended a thing
     Draft does not offer; the DXF re-save is what Draft CAN take. */
  "file.refuse.dwgUnreadable":
    "Could not read {path} as a DWG. The file may be damaged, or it may use something Draft's own reader does not cover yet — re-saving it as a DXF from the program that wrote it gives Draft another way to read it.",
  /* ⚠ Rule 3: the skipped clause is optional, so it is its own key rather than
     a fragment appended with a leading comma in TypeScript. */
  "file.echo.opened": "Opened {path} — {objects}",
  "file.echo.openedSkipped": "Opened {path} — {objects}, {skipped} unreadable and skipped",
  /* ⚠⚠ Not a refusal, and worded so: the drafter asked to see a file and the
     file is now in front of them. Opening one drawing into two tabs let the
     second tab to SAVE destroy the first one's saved work, so the second OPEN
     switches instead — and it says so, because a tab change with no sentence
     reads as "I clicked Open and nothing happened". */
  "file.echo.alreadyOpen": "{path} is already open — switched to that tab.",
  "file.echo.someDamaged": "Some of {path} was damaged: {lost}.",
  /* ⚠ A `.dwt` is a TEMPLATE, so OPEN starts a drawing FROM it rather than
     opening it (decided 2026-09-08). That is a surprise to somebody who pressed
     OPEN, so the sentence names what happened AND the consequence they meet
     next: this drawing has no file, so Save asks. */
  "file.echo.startedFromTemplate":
    "Started a new drawing from the template {name} — {objects}. Save will ask where to put it.",
  /* ⛔⛔ The end of `file is not a database`. A file whose NAME told OPEN
     nothing and whose CONTENTS `sniff` recognised is refused by what it IS —
     the drafter renamed something, and being told which format they are
     actually holding is the only useful sentence. */
  /**
   * ⚠⚠ **ITS OWN SENTENCE, because the ACTION differs from `openNeedsImport`'s.**
   * Importing reads a foreign file as itself (IMPORT INTO DRAWING merges it);
   * a template starts a new drawing that is nobody's file.
   * **Telling a drafter to IMPORT a template would pour an office title block
   * into their work** — the 2026-09-08 data loss arriving by another door.
   *
   * ⚠ There is no companion key for the FOREIGN case, deliberately.
   * `openNeedsImport` was already that sentence and already takes `{command}`;
   * a second one drafted beside this on 2026-09-09 said the same thing in
   * different words and was cut before it shipped.
   */
  "file.refuse.openIsATemplate":
    "{path} is a template. Use NEW FROM TEMPLATE to start a drawing from it \u2014 opening it would make your work overwrite it.",
  /* ⚠ And when `sniff` recognised NOTHING either, the failure is still not
     SQLite's to describe. The platform's words are kept, in brackets, after a
     sentence that says what actually happened. */
  /* ⛔⛔ "Imported" was ENGLISH on every import, in every language — the counts
     were keyed and the verb was not, because the sentence was built as a
     template literal. `proseInTemplates` was written for this exact verb and
     could not see it once the noun became a `tPlural` call. */
  "mergeImport.echo.imported": "Imported {parts}.",
  /* ⚠ A VARIABLE-length list, so the separator is a key — the same reasoning
     `amdr.list.separator` carries. */
  "mergeImport.list.separator": ", ",
  "file.refuse.notADrawing":
    "Draft could not open {path}. It is not an Amalgative drawing, and its contents match no format Draft recognises. ({error})",

  /* ── CLOSE ────────────────────────────────────────────────────────────  */
  "close.prompt.discard": "\"{name}\" has unsaved changes. Discard them? <No>",
  "close.echo.leftOpen": "\"{name}\" was left open.",
  "close.refuse.couldNotClose": "\"{name}\" could not be closed.",
  "close.echo.lastOne": "Closed \"{name}\" — it was the last drawing, so none is open now.",
  "close.echo.closed": "Closed \"{name}\".",
  "close.dialog.title": "Unsaved changes",
  "close.dialog.body.one": "{names} has unsaved changes. Save it before closing?",
  "close.dialog.body.other": "These drawings have unsaved changes: {names}. Save them before closing?",
  "close.dialog.save": "Save",
  "close.dialog.discard": "Don't Save",
  "close.dialog.cancel": "Cancel",
  /**
   * ⚠ Why a drawing nobody edited asks to be saved: OPEN rebuilt its filleted
   * solids (`Drawing.rebuiltOnOpen`). Said beside every save question, because
   * "unsaved changes" on a drawing just opened reads as a defect otherwise.
   */
  "close.why.rebuiltFillets.one":
    "\"{name}\" was changed when it opened — Draft rebuilt {count} filleted solid that an earlier version had saved out of place. Save to keep the repair.",
  "close.why.rebuiltFillets.other":
    "\"{name}\" was changed when it opened — Draft rebuilt {count} filleted solids that an earlier version had saved out of place. Save to keep the repair.",
  /**
   * ⚠ The second reason (fix/066-tilted-followups): OPEN rebuilt solids an
   * earlier build stood upright from an outline on a tilted plane
   * (`rebuildOldProfileSolids`).
   */
  "close.why.rebuiltProfileSolids.one":
    "\"{name}\" was changed when it opened — Draft rebuilt {count} solid that an earlier version had stood upright instead of on the tilted plane its outline was drawn on. Save to keep the repair.",
  "close.why.rebuiltProfileSolids.other":
    "\"{name}\" was changed when it opened — Draft rebuilt {count} solids that an earlier version had stood upright instead of on the tilted plane their outlines were drawn on. Save to keep the repair.",
  /**
   * ⚠ The third reason (fix/066-revolve-rebuild): OPEN rebuilt REVOLVEs an
   * earlier build flipped end for end along their axis (`rebuildOldFlippedRevolves`).
   */
  "close.why.rebuiltRevolves.one":
    "\"{name}\" was changed when it opened — Draft rebuilt {count} revolved solid that an earlier version had flipped end for end along its axis. Save to keep the repair.",
  "close.why.rebuiltRevolves.other":
    "\"{name}\" was changed when it opened — Draft rebuilt {count} revolved solids that an earlier version had flipped end for end along their axes. Save to keep the repair.",
  "close.guard.unsaved":
    "\"{name}\" has unsaved changes — SAVE it, or CLOSE to discard them.",
  "recovery.dialog.intro.one": "This drawing had unsaved changes when Draft last closed, and a recovery copy of it was kept:",
  "recovery.dialog.intro.other": "These {count} drawings had unsaved changes when Draft last closed, and recovery copies of them were kept:",
  "recovery.row.fileSaved": "File last saved {when}",
  "recovery.row.fileMissing": "The file is no longer where it was saved",
  "recovery.row.newerOnDisk": "The file was saved after this copy was made. A restored copy will not replace it: SAVE will ask where to put it.",
  "recovery.echo.pathNewer": "{path} was saved after that copy was made, so the restored drawing will not overwrite it — SAVE will ask where to put it.",
  "recovery.echo.pathOpen": "{path} is already open in another tab, so the restored drawing will not save over it — SAVE will ask where to put it.",
  "recovery.echo.kept": "The recovery copy of \"{name}\" was kept and will be offered again at the next start.",
  "recovery.echo.later": "Recovery copies kept — they will be offered again the next time Draft starts.",
  "recovery.echo.writeFailed": "Could not write a recovery copy: {error}. Your drawing is unaffected; save it to be safe.",
  "recovery.refuse.couldNotDiscard": "Could not discard the recovery copy of \"{name}\": {error}",

  /* ── QUIT ─────────────────────────────────────────────────────────────  */
  /* ⚠⚠ The guard BUILT ITS OWN AGREEMENT: `${names} ${isAre} unsaved changes —
     SAVE ${n === 1 ? "it" : "them"}`. Two inflecting words chosen by hand in
     TypeScript, which is rule 1 twice over — a tPlural pair carries both. */
  "quit.guard.unsaved.one": "{names} has unsaved changes — SAVE it, or QUIT to close anyway.",
  "quit.guard.unsaved.other": "{names} have unsaved changes — SAVE them, or QUIT to close anyway.",
  /* ⚠ TWO keys rather than a `${what}` hole holding a VERB — "Close them" and
     "Quit" cannot share a sentence in a language that inflects them. */
  "quit.prompt.wouldBeLost": "{names} would be lost. Quit anyway? <No>",
  "tab.prompt.wouldBeLostClose": "{names} would be lost. Close them anyway? <No>",
  "quit.echo.stillOpen": "Still open.",
  "quit.refuse.needsWindow": "Quitting needs the application window — close the browser tab.",

  /* ── document TABS ────────────────────────────────────────────────────  */
  "tab.refuse.noOtherDrawing": "There is no other drawing open.",
  "tab.echo.allClosed": "All drawings closed.",
  /* ⚠ `${n} drawing${n === 1 ? "" : "s"} closed.` — and my prose scan MISSED it,
     because the interpolation sits between the two words so there is never a
     letters-space-letters run for the two-word bar to catch. The echo inventory
     found it. */
  "tab.echo.closed.one": "{count} drawing closed.",
  "tab.echo.closed.other": "{count} drawings closed.",
  "tab.refuse.neverSavedNoPath": "\"{name}\" has never been saved, so it has no path.",
  "tab.refuse.neverSavedNothingToShow":
    "\"{name}\" has never been saved, so there is nothing to show.",
  "tab.refuse.copyFailed": "{path} — could not be copied ({error})",
  /**
   * `revealPath`'s answer in the browser build, echoed by Show in Folder. It was
   * a hard-coded English fragment in `ipc/commands.ts`, so a French drafter got
   * English, lower-case and unpunctuated.
   */
  "tab.refuse.noFileManager": "Show in Folder needs the desktop app — the browser build has no file manager.",
  /**
   * `reveal_path` could not start `xdg-open`: the package that provides it
   * (xdg-utils) is only RECOMMENDED by the .deb and .rpm, so a minimal system
   * may lack it. Said in a sentence, with the folder to open by hand, as
   * printing says "is CUPS installed?".
   */
  "tab.refuse.revealNeedsXdgOpen": "Show in Folder needs xdg-open, which is not installed (it comes with the xdg-utils package). The folder is {folder}.",
  /**
   * A file Draft was STARTED with — `amalgative-draft plan.xyz`, a double-click,
   * Open With — that no door takes (`commands/file/launchFiles.ts`).
   */
  "launch.refuse.unknownFormat": "{name} was not opened — Draft does not read .{extension} files.",
  "launch.refuse.notLocal": "{uri} was not opened — it is not a file on this computer.",

  /* ── NEW / TEMPLATES ──────────────────────────────────────────────────  */
  "template.use.filter": "Amalgative template",
  "template.refuse.noSuch": "No such template: {path}",
  "template.echo.startedFrom": "Started from {name}.",
  "template.refuse.couldNotRead": "That template could not be read: {error}",
  "template.echo.notSaved": "Template not saved.",
  "template.refuse.saveFailed": "Template save failed: {error}",
  "template.echo.savedTo": "Template saved to {path}.",
  "template.refuse.newNeedsWindow": "A new drawing needs the application window.",
  /* ══ `.amsys` SYSTEM DEFINITIONS — the document kind (*System Definition Spec*
     §2). `commands/file/systemCommands.ts` and OPEN/SAVE in `fileCommands.ts`.
     ⚠ `{field}` is a KEYWORD (Name, Category, Author, Description) and stays
     English in every language, like a command name; `{category}` is OPAQUE
     (§1) and is shown exactly as stored. ══ */
  "system.prompt.name": "System name",
  "system.prompt.category": "Category — stored as written, and read only by Build",
  "system.validate.needsName": "A system needs a name — it is what a library lists it under.",
  "system.validate.needsCategory":
    "A system needs a category. Draft stores it as written; Build decides what it means.",
  "system.refuse.newNeedsWindow": "A new system definition needs the application window.",
  "system.echo.created": "New system definition {name} — category \"{category}\". SAVE writes it as .{extension}.",
  "system.refuse.notASystem": "This drawing is not a system definition — {command} starts one.",
  "system.props.header": "{name} — system definition {id}",
  "system.props.category": "Category: {category}",
  "system.props.version": "Version: {version}",
  "system.props.author": "Author: {author}",
  "system.props.description": "Description: {description}",
  "system.props.none": "(none)",
  "system.props.contents": "Holds {parameters}, {planes}, {lines}, {dimensions}, {nested} and {representations}.",
  "system.count.parameters.one": "{count} parameter",
  "system.count.parameters.other": "{count} parameters",
  "system.count.referencePlanes.one": "{count} reference plane",
  "system.count.referencePlanes.other": "{count} reference planes",
  "system.count.referenceLines.one": "{count} reference line",
  "system.count.referenceLines.other": "{count} reference lines",
  "system.count.dimensions.one": "{count} dimension",
  "system.count.dimensions.other": "{count} dimensions",
  "system.count.nested.one": "{count} nested system",
  "system.count.nested.other": "{count} nested systems",
  "system.count.representations.one": "{count} representation",
  "system.count.representations.other": "{count} representations",
  "system.prompt.which": "Change which field",
  "system.validate.pickField": "Answer with one of the fields offered.",
  "system.prompt.field": "{field}: new value",
  "system.prompt.fieldCurrent": "{field} <{current}>",
  "system.echo.fieldUnchanged": "{field} is unchanged.",
  "system.echo.fieldSet": "{field} is now \"{value}\".",
  "system.echo.fieldCleared": "{field} is now empty.",
  "system.refuse.saveNeedsAmsys":
    "{path} is not a .{extension} name — a system definition is saved as .{extension}, so no other program or older build takes it for a drawing.",
  "system.refuse.drawingIsNotASystem":
    "{path} is a system definition's name, and this is a drawing — save it as .amdr, or start a system definition with {command}.",
  "system.refuse.notATemplate":
    "A system definition cannot be saved as a template — a template starts a drawing. {command} keeps it as .amsys.",
  "system.echo.opened": "{name} is a system definition — category \"{category}\", version {version}, {parameters}.",
  "system.echo.noCategory": "{name} has no category, and Build will refuse it at load — {command} sets one.",
  "system.echo.notNamedAmsys":
    "{path} holds a system definition but is not named .{extension} — it is open, and SAVE will ask where to keep it.",
  "system.echo.namedButNotASystem":
    "{path} is named .amsys but holds no system definition — it opened as a drawing, and SAVE will ask where to keep it.",
  /** A system definition's TAB — `{label}` is the name every other surface shows. */
  "system.tab.label": "{label} (system)",
  /* ── System Definition Spec §3.3 / §6: FLEX, NAMEDCONFIG, FLEXTEST, the binding a parameter drives ── */
  "system.scope.type": "type",
  "system.scope.instance": "instance",
  "system.binding.malformed": "{name} drives \"{drives}\", which names no node input — it moves nothing.",
  "system.binding.noNode": "{name} drives node {node}, which the graph no longer has — it moves nothing.",
  "system.binding.noSetting": "{name} drives {setting} on node {node}, which that node does not have — it moves nothing.",
  "system.binding.type": "{name} drives {setting} on node {node}, which holds a different kind of value — it moves nothing.",
  "system.param.row": "{name} = {value} — {kind}, {scope}; default {fallback}",
  "system.param.rowRanged": "{name} = {value} — {kind}, {scope}; default {fallback}, {range}",
  "system.param.rowDerived": "{name} = {value} — {kind}, {scope}; set by its formula: {formula}",
  "system.param.formulaBroken": "{name}'s formula does not work, so it holds its default: {why}",
  "system.refuse.noParameters": "{name} has no parameters yet — {command} adds one.",
  "system.prompt.flexWhich": "Parameter to flex",
  "system.validate.noSuchParameter": "No parameter is called \"{name}\".",
  "system.validate.derived": "{name} is set by its formula: {formula} — flex what it reads instead.",
  "system.validate.wrongType": "{name} takes {kind}.",
  "system.refuse.flexRange": "{why} Nothing changed.",
  "system.refuse.flex": "{name} cannot be {value}: {why} Nothing changed.",
  "system.echo.flexUnchanged": "{name} is already {value}.",
  "system.echo.flexed": "{name} is now {value}, and what it drives has regenerated.",
  "system.echo.flexedDerived": "{name} follows, at {value} (its formula: {formula}).",
  "system.echo.configList": "Named configurations: {names}.",
  "system.echo.configNone": "No named configurations yet.",
  "system.prompt.configName": "Name for the current values",
  "system.validate.configName": "A configuration needs a name.",
  "system.prompt.configReplace": "Replace the configuration {name}?",
  "system.echo.configKept": "{name} is kept as it was.",
  "system.echo.configSaved.one": "Saved the configuration {name} — {count} value. FLEXTEST runs it.",
  "system.echo.configSaved.other": "Saved the configuration {name} — {count} values. FLEXTEST runs it.",
  "system.echo.configReplaced.one": "Replaced the configuration {name} — {count} value.",
  "system.echo.configReplaced.other": "Replaced the configuration {name} — {count} values.",
  "system.prompt.configDelete": "Configuration to delete",
  "system.validate.noSuchConfig": "No configuration is called \"{name}\".",
  "system.echo.configDeleted": "Deleted the configuration {name}.",
  "system.prompt.flexTest": "Run with {samples} between each minimum and maximum, slow above {threshold} ms",
  "system.validate.flexTestOption": "Press Enter to run, or answer Samples or Threshold.",
  "system.prompt.flexBetween": "Samples between each minimum and maximum <{current}>",
  "system.prompt.flexThreshold": "Slow above, in milliseconds <{current}>",
  "system.validate.wholeAtLeast": "Give a whole number, at least {min}.",
  "system.count.samples.one": "{count} sample",
  "system.count.samples.other": "{count} samples",
  "system.count.errors.one": "{count} error",
  "system.count.errors.other": "{count} errors",
  "system.count.warnings.one": "{count} warning",
  "system.count.warnings.other": "{count} warnings",
  "system.flexTest.header": "FLEXTEST {name}: {samples}, {errors}, {warnings}.",
  "system.flexTest.sample.defaults": "the defaults",
  "system.flexTest.sample.parameter": "{name} = {value}",
  "system.flexTest.sample.configuration": "the configuration {name}",
  "system.flexTest.solid.selfIntersecting": "its profile crosses itself",
  "system.flexTest.solid.degenerate": "it has no volume",
  "system.flexTest.solid.open": "its faces leave a gap",
  "system.flexTest.solid.notFinite": "a coordinate is not a number",
  "system.flexTest.regenerate": "Error — it does not regenerate at {sample}: {why}",
  "system.flexTest.empty": "Error — it draws nothing at {sample}, where the defaults draw something.",
  "system.flexTest.formula": "Error — {name}'s formula does not work: {why}",
  "system.flexTest.formulaAt": "Error — {name}'s formula cannot be worked out at {sample}.",
  "system.flexTest.manifold": "Error — solid {solid} is not a closed body at {sample}: {why}.",
  "system.flexTest.nested": "Error — the system nests itself: {cycle}.",
  "system.flexTest.consumer": "Warning — nothing reads {name}: it drives no graph input and no formula names it.",
  "system.flexTest.consumerBinding": "Warning — {why}",
  "system.flexTest.slow": "Warning — regenerating took {ms} ms at {sample}, over the {threshold} ms threshold.",
  "system.flexTest.configuration": "Warning — the configuration {name} names {id}, which is not a parameter of this system.",
  "system.flexTest.unsampled.derived": "Not sampled: {name} — its formula sets it.",
  "system.flexTest.unsampled.choice": "Not sampled: {name} — the file lists no choices to try.",
  "system.flexTest.unsampled.text": "Not sampled: {name} — a text has no range to try.",
  "system.flexTest.unsampled.noRange": "Not sampled: {name} — it has no range.",
  "system.flexTest.dimensionsNotRead": "This file's reference framework holds dimensions, and this build does not read them — a parameter only they use is reported above as read by nothing.",
  "system.flexTest.notChecked.constraints": "Not checked: constraint failures and over-constraint — reference planes are not in this build yet.",
  "system.flexTest.notChecked.referencePlanes": "Not checked: reference planes crossing the planes they are dimensioned from — reference planes are not in this build yet.",
  "system.flexTest.notChecked.nestedLibrary": "Not checked: nesting cycles through other systems — those open from a library, which is not in this build yet.",
  "system.flexTest.passes": "{name} flexes: no errors.",
  "system.flexTest.fails": "{name} does not flex — fix the errors above before it can be published.",
  "node.refuse.drivenBySystem": "{node}.{name} is set by the system parameter {parameter} — {command} changes it.",
  "system.echo.noParametersYet": "{name} has no parameters yet.",
  "system.prompt.param": "Add, edit or remove a parameter",
  "system.validate.paramVerb": "Answer Add, Edit or Remove.",
  "system.echo.paramInput": "Graph input {id}, now {value}",
  "system.prompt.paramInput": "Graph input it drives, or None",
  "system.validate.paramInput": "\"{text}\" is not a graph input free to drive — answer one listed above, or None.",
  "system.validate.paramInputType": "{input} is {actual} — it cannot take {name} ({expected}).",
  "system.prompt.paramName": "Parameter name",
  "system.validate.paramNameEmpty": "A parameter needs a name — it is what the panel and a project show.",
  "system.validate.paramNameTaken": "This system already has a parameter called {name}.",
  /* {current} is the keyword Enter takes — canonical, as typed (DRIVE ND1: the
     prompt showed no default although Enter took Instance). */
  "system.prompt.paramScope": "Scope of {name} <{current}>",
  "system.validate.paramScope": "Answer Type or Instance.",
  "system.echo.paramAddedDriving": "Added {name}, {kind}, at {value} — it drives {input}.",
  "system.echo.paramAdded": "Added {name}, {kind}, at {value}. Nothing reads it until a formula names it.",
  "system.prompt.paramEdit": "Parameter to edit",
  "system.prompt.paramField": "Change what on {name}",
  "system.validate.paramField": "Answer Name, Kind, Range, Default, Scope, Formula, Drives, Show or Hide.",
  "system.validate.paramFieldSimple": "Answer Name, Default, Scope, Drives, Show or Hide.",
  "system.echo.paramRenamed": "Renamed {was} to {name}.",
  "system.echo.paramDefaultSet": "Default for {name} is now {value}.",
  "system.echo.paramScopeSet": "Scope of {name} is now {scope}.",
  "system.echo.paramDrivesSet": "{name} now drives {input}.",
  "system.echo.paramDrivesCleared": "{name} no longer drives a graph input.",
  "system.echo.paramFormulaSet": "{name} = {formula} — {value} at the defaults. FLEX and the panel no longer set it.",
  "system.echo.paramFormulaCleared": "{name} has no formula now and keeps {value} as its default — FLEX and the panel set it again.",
  "system.echo.paramShown": "{name} is shown in the Parameters panel.",
  "system.echo.paramHidden": "{name} is hidden from the Parameters panel.",
  "system.refuse.defaultIsDerived": "{name} is set by {formula} — edit Formula (or Clear it) instead.",
  "system.prompt.paramRemove": "Parameter to remove",
  "system.echo.paramRemoved": "Removed {name}.",
  "newFile.echo.created": "New drawing — {description}.",
  "newFile.validate.authorTag": "An author tag is 2–8 lower-case letters or digits.",
  "newFile.validate.branchSpace": "A branch name cannot start or end with a space.",
  "newFile.validate.branchSlash": "A branch name cannot contain a slash.",
  "newFile.validate.versionSpace": "A version name cannot start or end with a space.",
  /* ── OPEN AT A VERSION (§18) ──────────────────────────────────────────  */
  "openVersion.refuse.noVersions":
    "That drawing has no named versions — OPEN reads its current state.",
  "openVersion.prompt.which": "Open at which version <{newest}>",
  "openVersion.refuse.noSuchVersion": "No version called \"{name}\" in that drawing.",
  "openVersion.echo.alreadyThere": "Opened at \"{mark}\" — the drawing was already in that state.",
  "openVersion.use.label": "Open at \"{mark}\"",
  /* ⚠ ONE key: the old form was two string literals joined with `+`, so the
     space between the halves lived in TypeScript. */
  /* ⚠⚠ A document opened at a version has NO file, deliberately — owning the path
     let a plain SAVE revert it. So this is the only thing naming it, in the tab,
     the window title, the close guard and the quit guard's unsaved list. Two
     facts, because "which version of which drawing" is two questions, and the
     drawing comes first: a tab reading "ver" is already usable, one reading
     "Drawing5" is not. */
  "openVersion.label.document": "{file} at {mark}",
  "openVersion.echo.newStep":
    "Opened at \"{mark}\". This is a new step — every version made after it is still in the log and still restorable.",

  /* ── WBLOCK (§7.8) ────────────────────────────────────────────────────  */
  "wblock.echo.cancelled": "WBLOCK cancelled.",
  "wblock.refuse.sameFile":
    "WBLOCK will not write over the drawing it is extracting from ({path}). Choose another file.",
  "wblock.refuse.failed": "WBLOCK failed: {error}",
  "wblock.prompt.selectObjects": "Select objects to write out",
  "wblock.prompt.basePoint": "Specify the base point — it becomes the origin of the new drawing",
  /* ⚠ Was `${extra} more object${extra === 1 ? "" : "s"}` — a hand-rolled plural. */
  "wblock.echo.extraCame.one":
    "{count} more object came too — geometry the selection is drawn through.",
  "wblock.echo.extraCame.other":
    "{count} more objects came too — geometry the selection is drawn through.",
  "wblock.refuse.noDefinitions": "This drawing has no block definitions. BLOCK makes one.",
  "wblock.prompt.blockName": "Enter block name <{first}>",
  "wblock.echo.written": "{what} written to {path} — {objects}",
  "wblock.echo.writtenWith": "{what} written to {path} — {objects}, with {extras}.",

  /* ── IMPORT / EXPORT (§13.2) ──────────────────────────────────────────  */
  /**
   * ⚠⚠ **THIS SENTENCE STOPPED BEING TRUE THE DAY `.ai` BECAME READABLE.** It
   * said `.ai` and PDF were *"PDF underneath, which Draft cannot read yet"* —
   * and an `.ai` is now an IMPORT format of its own, measured against two real
   * files. A refusal that sends a drafter away from a door that has since been
   * opened is worse than a refusal with no advice in it.
   *
   * ⚠ The product name went with the correction, per the rule beside
   * `convert.format.*`: a drafter identifies the file by its extension, and
   * `.ai` is the half of the old sentence that was carrying the recognition.
   */
  "fileImport.refuse.notSvg":
    "That is not an SVG document. A `.ai` is PDF underneath — import it as AI; a PDF arrives as an underlay.",
  "fileImport.refuse.svgEmpty": "That SVG contained no geometry Draft can read.",
  /**
   * ⚠⚠ **A REFUSAL WITH THE ONE ACTION THAT WORKS IN IT.** A pre-CS `.ai` is a
   * PostScript file and Draft reads the PDF-based form; re-saving from the
   * editor that wrote it is the only way across, and a refusal that does not
   * say so leaves the drafter with a file and no next step.
   */
  /**
   * ⚠⚠ **THIS SENTENCE SAID "Re-saving it WITH PDF compatibility turned on" AND
   * `instructionsNameRealCommands.test.ts` WAS RIGHT TO REJECT IT.** The guard
   * matches `with|use|run` + an ALL-CAPS token because that is what an
   * instruction naming a command looks like, and *"with PDF"* is exactly that
   * shape — a drafter could reasonably read it as a command to type.
   *
   * ⚠ Reworded rather than exempted. The guard's own note says a long
   * `NOT_COMMANDS` list means the PATTERN is wrong; one more format name in it
   * would have been this sentence's problem solved at the pattern's expense.
   */
  "fileImport.refuse.aiPostScript":
    "That is an older PostScript-based `.ai`, which Draft cannot read. Draft reads the PDF-compatible form — re-saving it from the editor that wrote it will produce one.",
  /**
   * ⚠ NOT the same case as `svgEmpty`. An `.ai` saved without PDF
   * compatibility holds all its artwork and no readable page at all, so the
   * sentence names the setting rather than blaming the drawing.
   */
  "fileImport.refuse.aiNoPage":
    "That `.ai` carries no readable page. It was saved without PDF compatibility, which is the part Draft reads.",
  /**
   * ⚠⚠ **THE FOUR BELOW REPLACED A RAW PARSER ERROR.** Until 2026-10-18 each of
   * these files reached the drafter as pdf.js's own exception text (`Invalid
   * PDF structure.`, `No password given`). Each now says what is wrong and the
   * one thing that helps — and they differ because the next step differs: a
   * fresh copy for an empty or cut-short file, the right file for a renamed
   * one, a re-save without a password for an encrypted one.
   */
  "fileImport.refuse.aiEmpty":
    "That `.ai` is empty — it holds no bytes at all. A copy or download that did not finish leaves a file like this; copy it again from where it came from.",
  "fileImport.refuse.aiNotPdf":
    "That file is named `.ai` but is not a PDF-based `.ai` — its contents are some other kind of file. Check it is the file you meant; if it is artwork, re-saving it from the editor that wrote it in the PDF-compatible form will give Draft one it can read.",
  "fileImport.refuse.aiDamaged":
    "That `.ai` is damaged or cut short: it begins as a PDF, but its structure cannot be read. Copy it again from where it came from, or re-save it from the editor that wrote it.",
  "fileImport.refuse.aiEncrypted":
    "That `.ai` is protected by a password, and Draft cannot open an encrypted file. Re-save it from the editor that wrote it without a password, then import it again.",
  "fileImport.use.svgLabel": "SVG import",
  "fileImport.use.aiLabel": "AI import",
  "fileImport.use.ifcLabel": "IFC import",
  "fileImport.use.threeDmLabel": "3DM import",
  /* ⚠⚠ A LABEL, not a sentence. The old form was `${count} ${what} not
     imported.`, where `{what}` comes from `io/svgImport.ts` and is either one of
     two English phrases or a RAW SVG ELEMENT NAME (`filter`, `mask`). No
     sentence can agree a count with an arbitrary foreign noun, so it does not
     try to — the count sits in brackets and nothing inflects. */
  "fileImport.echo.notImported": "Not imported: {what} ({count}).",
  /* ⚠⚠ THE DISTINCTION FROM `notImported` ABOVE IS THE WHOLE REASON THIS KEY
     EXISTS, and it is not obvious from the two strings side by side.
     `notImported` is a statement about DRAFT — this is a thing Draft cannot
     represent. This one is a statement about the FILE: the record was
     malformed and could not be read. Phrased any closer to its neighbour it
     would tell a drafter "Draft cannot do rectangles", which is false — Draft
     draws rectangles perfectly well and this file's rectangle was broken.
     `{what}` is an element name (`rect`, `circle`) or `transform translate()`. */
  "fileImport.echo.skipped": "Not read: {what} ({count}) — malformed in the file.",

  /* ── STL and OBJ import (spec.md §13.2, §16.16) ──────────────────────────
     ⚠⚠ The MIRROR of `export.mesh.*` below, and the two pairs are deliberately
     the same two sentences said in the two directions. A drafter who exports a
     part and reimports it should not be told two different things about what
     the format can hold.
     ⚠ `{file}` is in every refusal here. A drafter importing an assembly needs
     to know WHICH file Draft could not read, and a refusal that does not say is
     the one they cannot act on. */
  "fileImport.use.stlLabel": "STL import",
  "fileImport.use.objLabel": "OBJ import",
  "fileImport.use.plyLabel": "PLY import",
  "fileImport.use.gltfLabel": "glTF import",
  "fileImport.use.usdLabel": "USD import",
  "fileImport.use.dwfLabel": "DWF import",
  "fileImport.refuse.notPly": "{file} is not a valid PLY mesh file.",
  "fileImport.refuse.plyTruncated": "{file} ends unexpectedly inside PLY data.",
  "fileImport.refuse.notGltf": "{file} is not a valid glTF 2.0 / GLB file.",
  "fileImport.refuse.notUsd": "{file} is not a valid OpenUSD (.usd, .usda, .usdc, .usdz) file.",
  "fileImport.refuse.gltfVersion": "{file} uses an unsupported glTF version; Draft imports glTF 2.0.",
  "fileImport.refuse.notDwf": "{file} is not a valid DWF or DWFx drawing.",
  "fileImport.refuse.dwfCorruptZip": "{file} is damaged or uses an unsupported ZIP compression method.",
  "fileImport.refuse.dwfEmpty": "{file} contains no DWF/DWFx geometry Draft can read.",
  "fileImport.echo.dwfImported.one": "Imported {count} entity from {file} ({pages}).",
  "fileImport.echo.dwfImported.other": "Imported {count} entities from {file} ({pages}).",
  "fileImport.refuse.notStl":
    "{file} is not an STL. Draft reads both the text and the binary form, and this is neither.",
  /* ⚠⚠ BOTH NUMBERS, because they are what makes the sentence actionable — and
     because the file that forced this refusal declares 171,409,921 triangles
     over 165 KB, which tells a drafter at a glance that it is not a mesh at all.
     Draft used to read the fragment and hand over a body made of nothing. */
  "fileImport.refuse.stlShortOfCount":
    "{file} says it holds {declared} triangles and contains only {holds}. It is damaged or is not an STL, and Draft will not import part of a body without knowing which part.",
  "fileImport.refuse.notObj":
    "{file} is not a Wavefront OBJ — it has no vertex list. A compiled object file uses the same extension and is not a mesh.",
  "fileImport.refuse.meshEmpty": "{file} contained no triangles Draft can read.",
  "fileImport.echo.meshImported.one": "Imported {count} body from {file} — {triangles}.",
  "fileImport.echo.meshImported.other": "Imported {count} bodies from {file} — {triangles}.",
  /* ⚠ `count.triangles` is NOT added here — it already existed for the SOLIDS
     panel, and `tPlural` reads the same pair. A second copy would have been a
     duplicate property in this object, which TypeScript accepts silently in a
     file this size.
     ⚠⚠ The same two facts `export.mesh.parametricLost` and `export.mesh.noUnits`
     state on the way out. Always said, never conditional: they are a RECEIPT for
     what a mesh format is, on `fileImport.echo.stepUnit`'s reasoning — a
     conditional sentence makes its own absence meaningful. */
  "fileImport.lost.meshParametric":
    "The bodies arrived as a mesh — neither STL nor OBJ carries a parametric definition, so there are no parameters to edit.",
  "fileImport.lost.meshNoUnits":
    "Neither format records units — the numbers in {file} were read as drawing units.",
  /* ⚠⚠ THE ONE REAL JUDGEMENT THIS IMPORT MAKES, said out loud. An STL facet
     states which way it faces twice — as a stored normal and as the order of its
     three vertices — and a file can contradict itself. Draft keeps the winding
     and says so, because the drafter is the only one who can tell whether their
     exporter or their model is at fault. */
  "fileImport.lost.meshNormalsDisagree.one":
    "{count} facet in {file} stores a normal pointing the opposite way from its own three vertices. Draft used the vertex order, which is what a slicer and a renderer use.",
  "fileImport.lost.meshNormalsDisagree.other":
    "{count} facets in {file} store a normal pointing the opposite way from their own three vertices. Draft used the vertex order, which is what a slicer and a renderer use.",
  /* ⚠⚠ CONDITIONAL, unlike the two receipts above — it describes THIS file, and
     every real mesh in the corpus reports zero. spec.md §16.16 makes a clear
     account of exactly this the condition on shipping mesh import: an imported
     mesh that does not close is a second-class object that cannot take part in
     a boolean, and a drafter who is not told discovers it at the operation. */
  "fileImport.lost.meshOpenEdges.one":
    "{count} edge of this mesh is not shared by exactly two triangles, so the bodies do not close. Draft holds them as surfaces: they have no volume and cannot be cut or combined.",
  "fileImport.lost.meshOpenEdges.other":
    "{count} edges of this mesh are not shared by exactly two triangles, so the bodies do not close. Draft holds them as surfaces: they have no volume and cannot be cut or combined.",
  "fileImport.lost.stlTrailingBytes":
    "{bytes} bytes follow the last triangle {file} declares. They were not read — the count in the header is what Draft believed.",
  "fileImport.lost.stlTruncated":
    "{file} declares {declared} triangles and {found} were read before the bytes ran out.",
  "net.status.connected": "Connected to {room}.",
  "net.status.refused": "The server refused a message ({code}): {message}",
  "net.status.disconnectedRetrying":
    "Disconnected. Work is still recorded and will be sent on reconnect — retrying in {seconds} s.",
  "net.status.serverRestartingRetrying":
    "Server is restarting. Work is still recorded and will resume automatically — reconnecting in {seconds} s.",
  "net.status.unreachableRetrying":
    "Could not reach {url} \u2014 retrying in {seconds} s. Work is recorded and will be sent when it connects.",
  "file.echo.openedOfTotal": "{opened} of {total} opened.",
  "select.echo.groupFound": "{count} found \u2014 group \"{group}\".",
  "version.graph.markOnBranch": "\"{mark}\" on {branch}",
  "version.graph.clickToOpen": "Click for how to open at this version",
  "version.graph.branchIsHere": "{branch} is here",
  "version.echo.markPicked":
    "\"{mark}\" on {branch} \u2014 run VRESTORE to put the drawing back to it. Restoring is a step, not a rewind: everything after it stays.",
  "fileImport.reason.roundedCorners": "rounded rectangle corners",
  "fileImport.reason.ellipticalArcs": "elliptical arcs (sampled)",
  "export.refuse.noSolids":
    "Nothing to export — {format} carries solids, and the model has none.",
  "export.refuse.failed": "{format} export failed: {error}",
  "export.refuse.dxfFailed": "DXF export failed: {error}",
  /* ⚠ Was `entity/entities` — the SLASH form of the parenthesised-s dodge, and
     the second one found. `parenthesisedPlural.test.ts` cannot see it. */
  /* ⛔⛔ THE VERSION IS SUBSTITUTED, and it was HARDCODED "R12" until 2026-09-08
     -- written when R12 was the only version Draft could write, and never
     revisited when R2000 landed as the DEFAULT on 2026-08-30. So every SAVE AS
     and every DXFOUT since then has written an R2000 file and told the drafter
     it was R12, in every language.
     ⚠⚠ Found by exporting one and reading the FILE: the header said AC1015 and
     it carried LWPOLYLINE, which R12 does not have. The artefact was right and
     the sentence about it was wrong -- and this sentence is the ONLY place the
     version is stated. A drafter who needs R12 for an old system is told they
     got it, sends R2000, and the recipient cannot open it.
     ⚠ {version} is a format name and stays canonical in every language. */
  "export.echo.dxfWritten": "Exported {entities} to DXF {version}.",
  /* ── DXF R12 EXPORT — what a downgrade costs (§13.2) ──────────────────  */
  /* ⚠ An OUTSIDE PRODUCER: `engine/export/dxf.ts` builds these and
     `commands/file/saveFormats.ts` echoes them in a loop, so the directory is
     not done while they are English. Format names (DXF, R12, MTEXT, SOLID,
     3DFACE, SPATIAL_FILTER, XLINE/RAY, HATCH) are CANONICAL and stay. */
  "dxfExport.degraded.xlines":
    "construction lines (XLINE/RAY) dropped — R12 has no infinite line, and clipping one would export it as ordinary geometry",
  "dxfExport.degraded.arrays": "associative arrays exported as their items",
  /**
   * §7.2. ⛔⛔ **ABOUT THE RECIPIENT, and that is what makes it a different fact
   * from the import's `fileImport.echo.linetypeUndefined` rather than a repeat
   * of it.** The import says *this draws solid on your screen*; this says *this
   * will draw solid for whoever opens the file you are about to send*.
   *
   * ⚠⚠ **The test that settled the wording: if the sentence would be equally
   * true as an import message, it is the wrong sentence.** This one is not — it
   * is about a file that does not exist yet and a reader who is not here.
   */
  "dxfExport.degraded.linetypeUndefined.one":
    "{count} linetype has no dash pattern to write \u2014 it will draw solid for whoever opens this file, under a name that travels without it",
  "dxfExport.degraded.linetypeUndefined.other":
    "{count} linetypes have no dash pattern to write \u2014 they will draw solid for whoever opens this file, under names that travel without them",
  /* ⚠ DXF's REGION is an ACIS body — encoded SAT in groups 1 and 3, which   */
  /*   Draft neither writes nor reads. The SHAPE arrives exactly; what is     */
  /*   lost is that it stops being one area with booleans behind it.          */
  "dxfExport.degraded.regions": "regions exported as their boundary loops, which have no booleans behind them",
  /**
   * ⚠⚠ This is the only entry in this list that is a TOTAL loss rather than a
   * lesser form. Everything else here was written in some shape a reader can
   * open; an underlay is not written at all, so the sentence says "not exported
   * at all" rather than leaning on the word degraded to carry it.
   */
  /**
   * ⚠ Reported rather than dropped silently: the entity is written nowhere,
   * because an `IMAGEDEF` in the OBJECTS section is a second half that does not
   * exist yet.
   *
   * ⚠⚠ **It carries NO `{files}`, unlike `underlays` next door, and that is the
   * point.** An underlay's path is on the ENTITY; an image's is on its shared
   * DEFINITION, which is why the entity holds a `definitionId` instead — and the
   * definition table is not built. **The three ways to fill the placeholder were
   * an id rendered as a filename, an empty gap in a sentence, or a lookup
   * invented to satisfy a parameter.** *The parameter should follow the data,
   * not the data be invented for the parameter.* It can gain the names back when
   * the table lands, and the sentence gets better then.
   */
  /**
   * ⚠⚠ **`dxfExport.degraded.images` said "not exported at all" and that stopped
   * being true when the writer landed.** It did not become FALSE — it became
   * NARROWER, and it is still true on both paths below. **A notice that outlives
   * its degradation is the harder direction to catch, because nothing fails**;
   * this one was caught while it was still accurate and only its scope had
   * moved.
   *
   * ⚠ Two keys rather than one with a reason parameter, because the REPAIRS are
   * different and a drafter acts on the repair: R12 is one save-as away, and a
   * missing file record is not fixable by re-saving at all.
   *
   * ⚠⚠ **`{files}` is the DEFINITION's path, so ten placements of one scan are
   * one name and one repair** — the same reason the import-side key counts files
   * rather than entities. It is available now only because the definition table
   * exists; when this key's ancestor was first drafted the path was not
   * reachable from the entity and a `{files}` placeholder would have rendered
   * empty.
   *
   * ⚠ Worded as lowercase fragments to match this family, which assembles them
   * into a list — `dxfExport.degraded.underlays` is the exact template, down to
   * "including {files}".
   */
  "dxfExport.degraded.imagesR12":
    "images not exported, including {files} \u2014 R12 has nowhere to name an image file, and saving as R2000 or later keeps them",
  "dxfExport.degraded.imagesOrphaned":
    "images whose file record is missing not exported at all, including {files}",
  "dxfExport.degraded.underlays": "underlays not exported at all, including {files}",
  "dxfExport.degraded.components": "components exported as ordinary blocks, one per parameter set, which cannot be retuned",
  "dxfExport.degraded.nodeGraph": "the node graph exported as its geometry, which cannot be retuned",
  "dxfExport.degraded.tables": "tables exported as their lines and text",
  "dxfExport.degraded.splines":
    "splines exported as polylines — DXF R12 has no spline entity, so what returns is faceted",
  "dxfExport.degraded.ellipses":
    "ellipses exported as polylines — DXF R12 has no ellipse entity, so what returns is faceted",
  "dxfExport.degraded.mtext":
    "Multi-line text was split into separate single-line TEXT entities — R12 has no MTEXT.",
  /* ⛔⛔ THE SAME SPLIT, A DIFFERENT REASON, and it was reported with the line
     above until 2026-09-08 — so an R2000 export blamed R12, a version the
     drafter had not chosen. `dxf.ts` records that exact defect as FIXED; the
     fix reached the branch that CAN use MTEXT and not the one that cannot.
     ⚠⚠ And this one is ACTIONABLE where the other is not. R12's limit is the
     format's; this is MTEXT's own — it has no attachment point meaning
     "baseline" — so the drafter can export it whole by changing the text's
     vertical alignment. A loss the reader can undo should say how. */
  "dxfExport.degraded.mtextBaseline":
    "Multi-line text was split into separate single-line TEXT entities — MTEXT has no baseline attachment, so a baseline-aligned text cannot be written whole. Setting its vertical alignment to top, middle or bottom exports it as one entity.",
  "dxfExport.degraded.textTooLong":
    "A line of text longer than {limit} characters, the most one DXF string can hold at this version, was broken at its spaces into several single-line TEXT entities.",
  /* ⛔⛔ FIRED AT EVERY VERSION and blamed R12 at every version, until
     2026-09-23 -- the 0.6.4 drive test read it on an R2000 export. R2000 CAN
     carry a clip (SPATIAL_FILTER is an OBJECTS-section record reached through
     the INSERT's extension dictionary, R14 onward); THIS WRITER does not write
     one at any version. So the true reason names Draft, not the format, and it
     tells an R12 drafter what "R12 has no" never did: saving as R2000 will not
     bring the boundary back. `viewports`' shape, for `viewports`' reason.
     ⚠ "block references", not "xref": XCLIP takes ordinary blocks too, and
     the clip lives on the same `blockref` either way. */
  "dxfExport.degraded.xclip":
    "clipping boundaries on block references dropped — Draft does not write SPATIAL_FILTER at any version, so a clipped reference exports whole",
  /* ⚠⚠ The ENDING differs from every other member of this family on purpose.
     `solids` lose editability and `surfaces` lose their definition — both are
     still what they were. A FIELD STOPS BEING ONE. That is a change of kind,
     not a degradation of quality, and it is why this sentence does not end
     the way its neighbours do.
     ⚠ It is also the only loss on this list a re-open cannot recover: the
     drafter's own .amdr still holds the field, the recipient gets a caption,
     and a Draft that re-imports its OWN export has lost it permanently. */
  "dxfExport.degraded.fields":
    "Fields were written as the text they last showed — the words are right, and nothing in the file says they were fields, so they will never update again.",
  "dxfExport.degraded.solids":
    "Solids were written as faceted 3DFACE entities — Draft does not write their parametric definition at any version, so the shape is right and it is no longer editable as a solid.",
  /**
   * ⚠⚠ **Deliberately NOT sharing `dxfExport.degraded.solids`, which is false
   * of a surface in BOTH halves.** A surface is not a solid, and it has no
   * parametric definition to lose — *what it loses is the exact surface
   * itself*. A cylinder of a stated radius becomes triangles and the radius
   * is gone; nothing in the file says it was ever a cylinder.
   *
   * ⚠ A degradation and not a refusal: the shape IS written, so a recipient
   * gets usable geometry. What they cannot get back is what it was.
   */
  "dxfExport.degraded.surfaces":
    "Surfaces were written as faceted 3DFACE entities — the shape is right, and the exact surface each was read from (a cylinder of a stated radius, a torus of stated radii) is not in the file.",
  /**
   * ⚠⚠ TWO KEYS, because they are two different losses that happened to share a
   * sentence while only one version was checked. At R12 there is no DIMENSION
   * record at all, so every dimension explodes. At R2000 the dimensions ARE
   * written as records and only leaders and center marks explode — because none
   * of those is a DIMENSION in DXF's sense at ANY version.
   *
   * ⚠ The old sentence named R12 as the reason while firing on an R2000 export,
   * and it overstated the loss: "dimensions were exploded" described 161 -> 34
   * on a real drawing, where 34 is what SURVIVED as records.
   *
   * ⚠ The R2000 one names no version, because the reason is not version-specific.
   */
  /**
   * ⚠⚠ **The exporter can SEE this one, so it must report it.** `entityRenderer`
   * and `plotSheet` both go through `drawing.displayed()`; `dxf.ts` does not. So
   * a label nudged at one scale is right on screen, right on paper, and written
   * at its authored point — *the drawing and the file disagree about where it
   * sits, and the drafter's own screen still shows it correctly*, which is the
   * one direction they cannot notice.
   */
  "dxfExport.degraded.annotativePositions":
    "per-scale label positions not written, so a label nudged at one scale is exported where it was authored",
  /**
   * ⚠⚠ **NOT "R12 cannot carry formatting" — that is false about half the
   * cases.** A text with runs is written as a plain `TEXT` record for two
   * unrelated reasons: R12 has no `MTEXT` at all, and `mtextAttachment()`
   * returns null for a `baseline` vAlign, so *an R2000 export falls through
   * too*. **`baseline` is `makeText`'s own default**, which makes the second
   * path common rather than exotic.
   *
   * ⚠ It says the text arrives UNFORMATTED rather than damaged, because that
   * is what happens: every word, its position, its size and its alignment
   * survive. *A recipient gets a correct drawing that has lost an emphasis*,
   * which wants a different sentence from a corrupted one.
   *
   * ⚠⚠ Fires only where runs EXIST — 259 of the 356 MTEXTs in the real drawings
   * carry none, and a warning on every text is one a drafter learns to skip.
   */
  "dxfExport.degraded.textRuns":
    "text formatting not written \u2014 the words, their sizes, positions and alignment are all there, and the fonts and weights within them are not",
  /**
   * ⚠⚠ **THREE TEXT LOSSES THIS WRITER MADE AND NEVER SAID, 2026-09-23.** A wrap
   * width on a one-line top/middle/bottom text is now CARRIED, as MTEXT; these
   * are what still cannot be. Each ends on what arrives, and `textWrap` on the
   * one thing a drafter can change, `mtextBaseline`'s call.
   */
  "dxfExport.degraded.textWrap":
    "wrap widths not written on some text, so it runs on as single lines \u2014 only text anchored top, middle or bottom, at R2000 or later, carries one",
  "dxfExport.degraded.textEmphasis":
    "bold or italic set within a text without a font not written, so those words arrive in their style's weight and slant \u2014 DXF text carries bold and italic only alongside a font name",
  "dxfExport.degraded.styleUnderline":
    "underlining set on a text style not written, so text in that style arrives without it \u2014 a DXF text style has no underline",
  /* ⚠ §7.4's stretch reaches a text only by EXPLODE of a block scaled unequally.
     A one-line TEXT carries it (41 and 51); an MTEXT has no group for it. */
  "dxfExport.degraded.textStretch":
    "the stretch of multi-line text exploded from an unequally scaled block not written, so it arrives at its style's width and slant \u2014 DXF multi-line text has no width factor of its own",
  "dxfExport.degraded.dimensions":
    "Every dimension was exploded into lines, arcs, filled arrowheads and text — DXF R12 has no dimension record, so their associativity is gone.",
  "dxfExport.degraded.dimensionsExploded":
    "Leaders and center marks were exploded into lines, arcs, filled arrowheads and text — DXF has no dimension record for them at any version, so their associativity is gone.",
  /**
   * ⚠⚠ It names the CASE rather than the operation. A drafter whose drawing is
   * primary colors loses nothing and should not be alarmed; one whose #123456
   * reaches a consultant as near-black has. "Colour was converted" would tell
   * both of them the same thing.
   *
   * ⚠ And per §13.2 it says what survived AND what the drafter can do about it:
   * R2000 carries every color exactly, measured on layer and entity.
   *
   * ⚠⚠ FIFTEEN, not 255, and the first version of this sentence said 255. Draft's
   * ACI_BASE is fifteen entries — "the first 15 ACI entries, which cover nearly
   * all hand-assigned layer colours" — and toAci picks the nearest of THOSE.
   * That is why #123456 reaches near-black: the table holds no dark blue to be
   * nearest to. A drafter reading "255" would picture a small shift and get a
   * large one, so the real number is named rather than dropped — fifteen tells
   * them immediately why their navy went black.
   *
   * ⚠ If ACI_BASE is ever widened to the full 255-entry palette, this sentence
   * changes with it. The table's own comment argues the first seven indices are
   * pinned deliberately, because "getting red back as index 12 instead of 1
   * looks like a bug", and any widening has to preserve that.
   */
  "dxfExport.degraded.colorPalette":
    "Colors were written as palette indices — R12 has no true color, so each was approximated to the nearest of the fifteen Draft maps. Exact matches such as pure red are unchanged; a color between them shifts, and a dark one may reach black. Exporting R2000 instead carries every color exactly.",
  "dxfExport.degraded.hatches":
    "Hatches were exploded into their pattern lines — DXF R12 has no HATCH entity.",
  "dxfExport.degraded.solidIslands":
    "A solid fill's islands were not cut out — R12's SOLID has no hole support.",
  /* ⚠ The DWG writer's `hatchPatternMissing`, in this writer's uncounted form:
     the fill matches what Draft draws, and the NAME is what did not travel. */
  "dxfExport.degraded.hatchPatternMissing":
    "Hatches naming a pattern this drawing does not define were written as solid fills — which is how they draw here.",
  /* ⛔ NOT WRITTEN, as the DWG writer's `hatchMask`: a HATCH paints in ink
     what a mask paints in paper. DXF's mask is a WIPEOUT, not written yet. */
  "dxfExport.degraded.hatchMask":
    "Masks were not written — DXF export does not write masks yet, so what they hide will show through.",
  /* ⛔ The ACAD_GROUP dictionary is written empty: the objects go out, loose. */
  "dxfExport.degraded.groups":
    "Groups were not written — DXF export does not write groups yet, so their objects go out ungrouped.",
  "dxfExport.degraded.viewports":
    "Viewports were omitted — Draft does not write a live paper-space window at any version.",
  /* ⚠⚠ Was `${n} layout(s) were not exported` — and `parenthesisedPlural`
     reported this file CLEAN because a trailing comment four hundred lines
     above leaked an apostrophe and inverted the quote parity. See
     `sourceScan.ts`. */
  "dxfExport.degraded.layouts.one":
    "{count} layout was not exported — Draft writes model space only, so the sheet and everything on it stayed behind. The model itself is complete.",
  "dxfExport.degraded.layouts.other":
    "{count} layouts were not exported — Draft writes model space only, so those sheets and everything on them stayed behind. The model itself is complete.",
  /* ── §13.2's DXF release, chosen by DXFVERSION ─────────────────────────── */
  /* ⚠ The release NAMES are not translated: `R2000` is what the format calls  */
  /*   itself and what a recipient's software says back, exactly as a command  */
  /*   name is not translated.                                                 */
  "dxf.prompt.version": "DXF export version <{current}>",
  "dxf.echo.versionR2000":
    "DXF export writes R2000: true color, lineweights, real hatches and dimensions.",
  "dxf.echo.versionR12":
    "DXF export writes R12. Ellipses, splines, hatches and dimensions will be exploded, and lineweights dropped.",
  "cmd.settings.dxfversion.title": "DXF Export Version",
  "dxfExport.degraded.lineweights":
    "Lineweights were not exported — DXF R12 has no group for them, so every object plots at the reader's default.",
  /**
   * ⛔⛔ **THE UNIT, and this pair exists because the writer sent `$INSUNITS 0`
   * for every drawing it ever wrote.** Draft's own importer reads `0` back as
   * unitless, so the round trip agreed with itself and only a RECIPIENT could
   * see the loss — which is why both sentences are written about them.
   *
   * ⚠ Two keys and not one with a reason parameter, for `imagesR12`'s stated
   * reason: the REPAIRS differ. Declaring a unit is the `UNITS` command; R12's
   * limit is one save-as away.
   *
   * ⚠ `{unit}` arrives from `unitName()` — lower case, plural, inside a
   * sentence — so it is translated with the rest of the line rather than being
   * an identity token showing through in French.
   */
  "dxfExport.degraded.unitless":
    "No drawing unit was declared — the file says unitless, so whoever inserts it as a block gets it at whatever scale their own drawing assumes. Setting the units before exporting is what travels.",
  "dxfExport.degraded.unitsR12":
    "The drawing unit ({unit}) was not exported — DXF R12 has nowhere to record one, and saving as R2000 or later keeps it.",
  /* ── DWG EXPORT (AC1032 / R2018) — what a DWG export leaves behind ───  */
  /* ⚠ An OUTSIDE PRODUCER, exactly as the DXF block above is: `io/dwgExport.ts`
     builds these through `dwgExportDegraded` and whatever echoes a save will
     print them. Format names (DWG, LINE, ARC, LWPOLYLINE) are CANONICAL and
     stay; so does the layer name `Continuous`, which is a table entry a
     recipient's CAD will look up by that spelling. */
  /**
   * ⚠⚠ **NAMES THE TYPES, not just the count.** `threeDmExport.ts` records
   * why: a drafter reading *"3 entities not exported"* has to guess which three,
   * and the answer decides whether the file is usable or useless.
   */
  /**
   * ⚠⚠ **`{written}` IS THE WRITER'S OWN LIST**, `DWG_WRITTEN_TYPES` through
   * `entityTypeName`, not prose. This sentence said "lines, arcs, circles,
   * points, polylines, text and blocks" for a day after ellipses, splines,
   * hatches and attributes had started going out — a list written by hand is
   * a list nobody updates. `dwgExport.test.ts` holds it to the writer's.
   */
  "dwgExport.degraded.unsupported.one":
    "{count} object was not written to the DWG at all, and it is {types} \u2014 DWG export writes these so far: {written}",
  "dwgExport.degraded.unsupported.other":
    "{count} objects were not written to the DWG at all, and they are {types} \u2014 DWG export writes these so far: {written}",
  /**
   * ⚠⚠ **A LAYER THAT WAS SWITCHED OFF ARRIVES SWITCHED ON**, which is the one
   * loss here that changes what a recipient SEES rather than how it is stored.
   * It is said in those terms for that reason.
   */
  "dwgExport.degraded.layerOff.one":
    "{count} switched-off layer was exported switched on \u2014 whoever opens this file will see what you had hidden",
  "dwgExport.degraded.layerOff.other":
    "{count} switched-off layers were exported switched on \u2014 whoever opens this file will see what you had hidden",
  "dwgExport.degraded.layerLinetype.one":
    "{count} layer was exported with the linetype Continuous, so a dashed layer draws solid for whoever opens this file",
  "dwgExport.degraded.layerLinetype.other":
    "{count} layers were exported with the linetype Continuous, so dashed layers draw solid for whoever opens this file",
  "dwgExport.degraded.layerLineweight.one":
    "{count} layer lost its lineweight and will plot at the reader's default",
  "dwgExport.degraded.layerLineweight.other":
    "{count} layers lost their lineweights and will plot at the reader's default",
  "dwgExport.degraded.layerNesting.one":
    "{count} nested layer was exported at the top level, with its parent's state already folded in",
  "dwgExport.degraded.layerNesting.other":
    "{count} nested layers were exported at the top level, with their parents' state already folded in",
  "dwgExport.degraded.entityColor.one":
    "{count} object had a color of its own, and it was exported as its layer's color instead",
  "dwgExport.degraded.entityColor.other":
    "{count} objects had colors of their own, and they were exported as their layers' colors instead",
  "dwgExport.degraded.entityLineweight.one":
    "{count} object had a lineweight of its own, and it was exported with its layer's lineweight instead",
  "dwgExport.degraded.entityLineweight.other":
    "{count} objects had lineweights of their own, and they were exported with their layers' lineweights instead",
  "dwgExport.degraded.entityLinetype.one":
    "{count} object had a linetype of its own, and it was exported with its layer's linetype instead",
  "dwgExport.degraded.entityLinetype.other":
    "{count} objects had linetypes of their own, and they were exported with their layers' linetypes instead",
  /**
   * ⚠⚠ **Said as what ARRIVES** — an outline where a surface was, and geometry
   * lying in the XY plane — because that is what a recipient sees. Fires only
   * for a drafter's own non-zero thickness or off-plane object: a flat drawing,
   * which is nearly every drawing, never hears either.
   */
  "dwgExport.degraded.entityThickness.one":
    "{count} object had a thickness, and it was exported flat \u2014 whoever opens this file sees its outline, not the surface it sweeps",
  "dwgExport.degraded.entityThickness.other":
    "{count} objects had a thickness, and they were exported flat \u2014 whoever opens this file sees their outlines, not the surfaces they sweep",
  "dwgExport.degraded.entityPlane.one":
    "{count} object was raised above or tilted out of the XY plane, and it was exported lying flat in that plane",
  "dwgExport.degraded.entityPlane.other":
    "{count} objects were raised above or tilted out of the XY plane, and they were exported lying flat in that plane",
  /* MAT-7: an object's own material is not written to a DWG \u2014 every object
     goes out by layer, and the sentence says what the recipient gets. */
  "dwgExport.degraded.entityMaterial.one":
    "{count} object had a material of its own, and it was exported with its layer's material instead",
  "dwgExport.degraded.entityMaterial.other":
    "{count} objects had materials of their own, and they were exported with their layers' materials instead",
  /**
   * ⛔ A LAYER whose material was not written — refused as not whole, or not in
   * the drawing's table — names `Global` in the file instead (`Layer.material`).
   */
  "dwgExport.degraded.layerMaterial.one":
    "{count} layer's material was not written, and it was exported with the default material, Global, instead",
  "dwgExport.degraded.layerMaterial.other":
    "{count} layers' materials were not written, and they were exported with the default material, Global, instead",
  /**
   * ⚠⚠ **THE TEXT FAMILY, 2026-09-23 — one sentence per thing a recipient
   * would otherwise discover.** Each says what arrives rather than what the
   * format lacks, and `textLines` ends on how to avoid it, because it is the
   * one the drafter can undo before exporting: `dxfExport.degraded.mtextBaseline`
   * made the same call for the same split.
   */
  "dwgExport.degraded.textLines.one":
    "{count} multi-line text anchored on its baseline was exported as one text object per line. Setting its vertical alignment to top, middle or bottom exports it whole",
  "dwgExport.degraded.textLines.other":
    "{count} multi-line texts anchored on their baselines were exported as one text object per line. Setting their vertical alignment to top, middle or bottom exports them whole",
  "dwgExport.degraded.textWrap.one":
    "{count} baseline-anchored text with a wrap width was exported without it, so it runs on as one line for whoever opens this file",
  "dwgExport.degraded.textWrap.other":
    "{count} baseline-anchored texts with a wrap width were exported without it, so they run on as single lines for whoever opens this file",
  "dwgExport.degraded.textFormatting.one":
    "{count} text lost some of its formatting \u2014 the words and their position are there, and some of the fonts, sizes, bold, italic or underlining within it are not",
  "dwgExport.degraded.textFormatting.other":
    "{count} texts lost some of their formatting \u2014 the words and their positions are there, and some of the fonts, sizes, bold, italic or underlining within them are not",
  /* ⚠ Same change-of-kind ending as `dxfExport.degraded.fields`, and for its
     reason: a field that goes out as its last value STOPS BEING ONE. */
  "dwgExport.degraded.textFields.one":
    "{count} text with fields was written as the words it last showed, so its fields will never update again",
  "dwgExport.degraded.textFields.other":
    "{count} texts with fields were written as the words they last showed, so their fields will never update again",
  "dwgExport.degraded.textBackground.one":
    "{count} text had a background mask, and it was exported without one \u2014 geometry behind it will show through",
  "dwgExport.degraded.textBackground.other":
    "{count} texts had background masks, and they were exported without them \u2014 geometry behind them will show through",
  "dwgExport.degraded.textStretch.one":
    "{count} multi-line text was stretched by an unequally scaled block and exported at its style's width and slant \u2014 a DWG multi-line text has no width factor of its own",
  "dwgExport.degraded.textStretch.other":
    "{count} multi-line texts were stretched by unequally scaled blocks and exported at their style's width and slant \u2014 a DWG multi-line text has no width factor of its own",
  /**
   * ⚠⚠ **THE BLOCK FAMILY, 2026-09-23 — each said as what ARRIVES.** A block
   * reference always goes out; these are what it goes out WITHOUT, or looking
   * different. ⚠ `blockLayerZero` was the one that was not a loss in the file
   * at all — the DWG reads a layer-0 object in a block through the reference's
   * layer and Draft did not — and it was REMOVED on 2026-09-23, the day Draft
   * started drawing that rule itself: a report of a difference that no longer
   * exists is a false one.
   */
  /* ⚠ `blockAttributes` ("exported without its attributes") and
     `attributeDefinition` ("not written to the DWG") were REMOVED on 2026-09-23,
     the day ATTDEF and ATTRIB began to go out. What an attribute still cannot
     carry is its second and later lines: the record written is single-line. */
  "dwgExport.degraded.attributeLines.one":
    "{count} attribute of several lines was exported with its first line only \u2014 DWG export writes single-line attributes",
  "dwgExport.degraded.attributeLines.other":
    "{count} attributes of several lines were exported with their first lines only \u2014 DWG export writes single-line attributes",
  "dwgExport.degraded.blockClip.one":
    "{count} clipped block reference was exported unclipped \u2014 whoever opens this file sees the whole of it",
  "dwgExport.degraded.blockClip.other":
    "{count} clipped block references were exported unclipped \u2014 whoever opens this file sees the whole of each",
  "dwgExport.degraded.blockRenamed.one":
    "{count} block was renamed in the DWG file, because its name held a character a DWG block name cannot",
  "dwgExport.degraded.blockRenamed.other":
    "{count} blocks were renamed in the DWG file, because their names held characters a DWG block name cannot",
  /* ⚠ Same change-of-kind ending as `dxfExport.degraded.components`, and for its
     reason: the SHAPE is exact, and what stops is being able to retune it. */
  "dwgExport.degraded.components.one":
    "{count} component was written as ordinary blocks, one per set of parameter values in use \u2014 its shape is right, and it can no longer be retuned from this file",
  "dwgExport.degraded.components.other":
    "{count} components were written as ordinary blocks, one per set of parameter values in use \u2014 their shapes are right, and they can no longer be retuned from this file",
  /**
   * ⚠⚠ **ELLIPSE, SPLINE AND HATCH, 2026-09-23 — each said as what ARRIVES.**
   * `splineFitPoints` is a change of KIND with the curve exact, the ending
   * `components` uses; `hatchPatternMissing` says the fill matches what Draft
   * draws, because it does — the NAME is what did not travel.
   */
  "dwgExport.degraded.splineFitPoints.one":
    "{count} spline drawn through points was written as a control-point spline \u2014 its curve is exact, and whoever opens this file edits it by its control points rather than by the points it passes through",
  "dwgExport.degraded.splineFitPoints.other":
    "{count} splines drawn through points were written as control-point splines \u2014 their curves are exact, and whoever opens this file edits them by their control points rather than by the points they pass through",
  "dwgExport.degraded.hatchAssociative.one":
    "{count} hatch was written without its link to its boundary \u2014 it keeps its shape, and no longer follows the boundary when that is edited",
  "dwgExport.degraded.hatchAssociative.other":
    "{count} hatches were written without their links to their boundaries \u2014 they keep their shapes, and no longer follow the boundaries when those are edited",
  "dwgExport.degraded.hatchPatternMissing.one":
    "{count} hatch named a pattern this drawing does not define, and was written as a solid fill \u2014 which is how it draws here",
  "dwgExport.degraded.hatchPatternMissing.other":
    "{count} hatches named patterns this drawing does not define, and were written as solid fills \u2014 which is how they draw here",
  "dwgExport.degraded.hatchSolidColor.one":
    "{count} solid fill had its own fill color, and was written in its layer's color instead",
  "dwgExport.degraded.hatchSolidColor.other":
    "{count} solid fills had their own fill colors, and were written in their layers' colors instead",
  /* ── dimensions: written, and what they leave behind ─────────────────  */
  "dwgExport.degraded.dimensionAssociative.one":
    "{count} dimension was written without its link to the geometry it measures \u2014 it keeps its picture and its measurement, and no longer follows that geometry when it is edited",
  "dwgExport.degraded.dimensionAssociative.other":
    "{count} dimensions were written without their links to the geometry they measure \u2014 they keep their pictures and their measurements, and no longer follow that geometry when it is edited",
  "dwgExport.degraded.dimensionOverrides.one":
    "{count} dimension had settings of its own on top of its style \u2014 it is drawn with them, and if it is edited in the program that opens this file it is redrawn by its style alone",
  "dwgExport.degraded.dimensionOverrides.other":
    "{count} dimensions had settings of their own on top of their styles \u2014 they are drawn with them, and any edited in the program that opens this file are redrawn by their styles alone",
  "dwgExport.degraded.dimensionBackground.one":
    "{count} dimension had a background mask behind its text, which was not written \u2014 what lies behind the text will show through",
  "dwgExport.degraded.dimensionBackground.other":
    "{count} dimensions had background masks behind their text, which were not written \u2014 what lies behind the text will show through",
  "dwgExport.degraded.dimensionAnnotative.one":
    "{count} annotative dimension was written at its style's own size, not at the drawing's annotation scale",
  "dwgExport.degraded.dimensionAnnotative.other":
    "{count} annotative dimensions were written at their styles' own sizes, not at the drawing's annotation scale",
  "dwgExport.degraded.dimStyleTextDirection.one":
    "{count} dimension style sets the direction of angular and linear dimension text differently \u2014 a DWG dimension style has one setting for both, and it was written as the linear one",
  "dwgExport.degraded.dimStyleTextDirection.other":
    "{count} dimension styles set the direction of angular and linear dimension text differently \u2014 a DWG dimension style has one setting for both, and each was written as the linear one",
  "dwgExport.degraded.dimStyleSubStyles.one":
    "{count} dimension style varies by type of dimension, and was written without its variations \u2014 its dimensions are drawn with them",
  "dwgExport.degraded.dimStyleSubStyles.other":
    "{count} dimension styles vary by type of dimension, and were written without their variations \u2014 their dimensions are drawn with them",
  "dwgExport.degraded.dimStyleLineweight.one":
    "{count} dimension style has a lineweight the DWG file has no value for, and was written as ByBlock",
  "dwgExport.degraded.dimStyleLineweight.other":
    "{count} dimension styles have lineweights the DWG file has no value for, and were written as ByBlock",
  /* ⛔ NOT WRITTEN, as distinct from written differently — every sentence above
     describes something that arrived. An external reference is neither written
     nor bound into a copy, and a reference to a block the drawing lacks drew
     nothing and is not written either. */
  "dwgExport.degraded.externalReference.one":
    "{count} external reference was not written to the DWG \u2014 DWG export does not carry references to other files yet, so wherever it was placed is empty",
  "dwgExport.degraded.externalReference.other":
    "{count} external references were not written to the DWG \u2014 DWG export does not carry references to other files yet, so wherever they were placed is empty",
  "dwgExport.degraded.blockMissing.one":
    "{count} block reference named a block this drawing does not have, and was not written \u2014 it drew nothing here either",
  "dwgExport.degraded.blockMissing.other":
    "{count} block references named blocks this drawing does not have, and were not written \u2014 they drew nothing here either",
  /* ⛔ NOT WRITTEN, like the three above: a mask would arrive as ink where
     Draft paints paper, and the other two drew nothing, or nothing a DWG
     spline can carry. */
  /* ⛔ Counted per GROUP; every member went out, ungrouped. */
  "dwgExport.degraded.groups.one":
    "{count} group was not written \u2014 DWG export does not write groups yet, so its objects went out ungrouped",
  "dwgExport.degraded.groups.other":
    "{count} groups were not written \u2014 DWG export does not write groups yet, so their objects went out ungrouped",
  "dwgExport.degraded.hatchMask.one":
    "{count} mask was not written to the DWG \u2014 DWG export does not write masks yet, so what it hides will show through",
  "dwgExport.degraded.hatchMask.other":
    "{count} masks were not written to the DWG \u2014 DWG export does not write masks yet, so what they hide will show through",
  "dwgExport.degraded.hatchEmpty.one":
    "{count} hatch had no boundary enclosing any area, and was not written \u2014 it drew nothing here either",
  "dwgExport.degraded.hatchEmpty.other":
    "{count} hatches had no boundary enclosing any area, and were not written \u2014 they drew nothing here either",
  "dwgExport.degraded.splineInvalid.one":
    "{count} spline had no curve the DWG file can hold \u2014 too few points, or a definition Draft cannot evaluate \u2014 and was not written",
  "dwgExport.degraded.splineInvalid.other":
    "{count} splines had no curve the DWG file can hold \u2014 too few points, or definitions Draft cannot evaluate \u2014 and were not written",
  /* ⛔ NOT WRITTEN: the five kinds no DWG DIMENSION record holds — arc length
     and jogged radius are class-based records in the reference application, a
     leader, a center mark and a center line are not dimensions there at all
     (2026-10-02). */
  "dwgExport.degraded.dimensionKind.one":
    "{count} dimension was not written to the DWG — DWG export writes linear, aligned, angular, radius, diameter and ordinate dimensions, and this one is an arc length, a jogged radius, a center mark or a center line",
  "dwgExport.degraded.dimensionKind.other":
    "{count} dimensions were not written to the DWG — DWG export writes linear, aligned, angular, radius, diameter and ordinate dimensions, and these are arc lengths, jogged radii, center marks or center lines",
  /* ⛔ NOT WRITTEN: a dimension Draft draws nothing for — an aligned one
     between one point and itself, a radius of zero, an angle without a vertex. */
  "dwgExport.degraded.dimensionEmpty.one":
    "{count} dimension measured nothing Draft could draw, and was not written \u2014 it drew nothing here either",
  "dwgExport.degraded.dimensionEmpty.other":
    "{count} dimensions measured nothing Draft could draw, and were not written \u2014 they drew nothing here either",
  /* ⚠ WRITTEN, APPROXIMATED: an ordinate's record holds a distance, so a
     feature below or left of its datum loses its minus sign once the reference
     application redraws it. Draft's own picture keeps the sign until then. */
  "dwgExport.degraded.dimensionOrdinateSign.one":
    "{count} ordinate dimension reads a negative coordinate \u2014 the DWG format stores its distance from the datum without a sign, so it shows without the minus sign once the dimension is redrawn",
  "dwgExport.degraded.dimensionOrdinateSign.other":
    "{count} ordinate dimensions read negative coordinates \u2014 the DWG format stores their distances from the datum without a sign, so they show without the minus sign once the dimensions are redrawn",
  /* ⛔ APPROXIMATED: a 3D solid goes out as a polyface mesh, because a DWG
     3DSOLID is an ACIS model nothing here can check (2026-10-02). */
  "dwgExport.degraded.solidMesh.one":
    "{count} 3D solid was written as a polyface mesh \u2014 the DWG keeps its shape as faces, not as a solid that can be edited or measured as one",
  "dwgExport.degraded.solidMesh.other":
    "{count} 3D solids were written as polyface meshes \u2014 the DWG keeps their shapes as faces, not as solids that can be edited or measured as one",
  /* ⛔ NOT WRITTEN: a solid with no face to write, or more corners or faces
     than one polyface mesh can index (32,767). Whole or not at all. */
  "dwgExport.degraded.solidEmpty.one":
    "{count} 3D solid had no faces to write, and was not written",
  "dwgExport.degraded.solidEmpty.other":
    "{count} 3D solids had no faces to write, and were not written",
  "dwgExport.degraded.solidTooLarge.one":
    "{count} 3D solid has more corners or faces than one polyface mesh can hold, and was not written \u2014 save as DXF to keep it as faces",
  "dwgExport.degraded.solidTooLarge.other":
    "{count} 3D solids have more corners or faces than one polyface mesh can hold, and were not written \u2014 save as DXF to keep them as faces",
  /* ⚠ APPROXIMATED: a sheet's name with a character a layout name may not hold. */
  "dwgExport.degraded.layoutRenamed.one":
    "{count} sheet was renamed in the DWG because its name held a character a DWG layout name cannot",
  "dwgExport.degraded.layoutRenamed.other":
    "{count} sheets were renamed in the DWG because their names held characters a DWG layout name cannot",
  /* ⚠ APPROXIMATED: a sheet's page setup, own plot settings and plot style
     table go out as an unset page; the paper size travels as the sheet's limits. */
  "dwgExport.degraded.layoutPlotSettings.one":
    "{count} sheet was written without its page setup, plot settings or plot style table \u2014 its paper size goes with it, but the plotter, scale and plot style must be chosen again",
  "dwgExport.degraded.layoutPlotSettings.other":
    "{count} sheets were written without their page setups, plot settings or plot style tables \u2014 their paper sizes go with them, but the plotter, scale and plot style must be chosen again",
  /* ⛔ NOT WRITTEN: viewports the writer cannot carry whole. Written as a plain
     plan rectangle each would show more than the drafter's sheet does. */
  "dwgExport.degraded.viewportBoundary.one":
    "{count} viewport with a boundary that is not a rectangle was not written \u2014 DWG export writes rectangular viewports only",
  "dwgExport.degraded.viewportBoundary.other":
    "{count} viewports with boundaries that are not rectangles were not written \u2014 DWG export writes rectangular viewports only",
  "dwgExport.degraded.viewportView.one":
    "{count} viewport showing a 3D view was not written \u2014 DWG export writes viewports looking straight down only",
  "dwgExport.degraded.viewportView.other":
    "{count} viewports showing 3D views were not written \u2014 DWG export writes viewports looking straight down only",
  "dwgExport.degraded.viewportOverrides.one":
    "{count} viewport with layer settings of its own was not written \u2014 DWG export cannot carry them yet",
  "dwgExport.degraded.viewportOverrides.other":
    "{count} viewports with layer settings of their own were not written \u2014 DWG export cannot carry them yet",
  /* ⛔ NOT WRITTEN: every sheet empty, so none is written and the recipient
     supplies its default layout — counted unless the one sheet is the untouched
     `Sheet 1` every new drawing starts with. */
  "dwgExport.degraded.sheetsEmpty.one":
    "{count} empty sheet was not written \u2014 DWG export writes the sheets only when one of them holds something, so the program that opens the file supplies its own default layout",
  "dwgExport.degraded.sheetsEmpty.other":
    "{count} empty sheets were not written \u2014 DWG export writes the sheets only when one of them holds something, so the program that opens the file supplies its own default layout",
  "dwgExport.degraded.viewportEmpty.one":
    "{count} viewport had no size or no scale, and was not written \u2014 it showed nothing here either",
  "dwgExport.degraded.viewportEmpty.other":
    "{count} viewports had no size or no scale, and were not written \u2014 they showed nothing here either",
  /**
   * ⛔⛔ **THE DRAWING-LEVEL SENTENCE, and it is deliberately ONE sentence
   * rather than one per table.** A drafter needs to know the shape of what they
   * are about to send. It said *"Sheets are not written yet"* until sheets were
   * (2026-10-02), and its key named that — `modelSpaceOnly` — so the key went
   * with the sentence.
   */
  "dwgExport.degraded.drawingContents":
    "This DWG holds model space and every sheet \u2014 geometry, text, blocks, dimensions and viewports \u2014 with their layers, text styles and dimension styles. 3D solids are written as polyface meshes.",
  /* ── the rest of commands/file ────────────────────────────────────────  */
  "template.echo.added": "{templates} added to your templates folder",
  "template.echo.replaced": "{templates} replaced by this version's: {names}",
  "template.refuse.couldNotWrite": "could not write: {names}",
  "fileImport.echo.svgOnLayers": " on {layers} from groups",
  /* ⚠ Same fragment shape as svgOnLayers — a leading space and a trailing
     phrase, both the language's to place. The artwork's own layer names. */
  "fileImport.echo.aiOnLayers": " on {layers} from the artwork",
  /**
   * ⚠ Same fragment shape as svgOnLayers above, deliberately: the leading space
   * and the trailing phrase belong to the LANGUAGE, and French already reorders
   * its own version. A new shape here would have been a second pattern for one
   * idea, which is what a reader has to learn twice.
   */
  "fileImport.echo.threeDmOnLayers": " on {layers}",
  "fileImport.echo.threeDmImported.one": "Imported {count} entity{layers}.",
  "fileImport.echo.threeDmImported.other": "Imported {count} entities{layers}.",
  /**
   * ⚠⚠ ITS OWN SENTENCE, not a reason fragment in a generic frame. This began
   * as `fileImport.reason.flattened` and had nowhere to go: `echo.skipped` and
   * `echo.notImported` are both false here because the geometry DID arrive, and
   * `echo.approximated` is hardcoded to resampling — it would have told a
   * drafter their curves are accurate to a thousandth while what happened is
   * that two walls a metre apart now share a line.
   *
   * ⚠ The family's pattern is a cause-specific sentence per importer, not a
   * fragment: mergeImport says "given as control points", underlay.extract says
   * "flattened to line segments". Read the neighbours.
   *
   * ⚠⚠ Dropping Z is a PROJECTION, not a tolerance, so it names the
   * consequence AND that it is one-way. A 3DM model is usually not flat, so
   * this is the sentence almost every real .3dm will show.
   */
  "fileImport.echo.threeDmFlattened.one":
    "{count} object lay off the Z plane and was flattened onto it — geometry at different heights now coincides, and re-exporting will not return it to three dimensions.",
  "fileImport.echo.threeDmFlattened.other":
    "{count} objects lay off the Z plane and were flattened onto it — geometry at different heights now coincides, and re-exporting will not return it to three dimensions.",
  "fileImport.refuse.notThreeDm": "That file is not a 3DM model Draft can read.",
  "fileImport.refuse.threeDmEmpty": "That model contained no geometry Draft can read.",
  /* ⚠ MATERIALS (`docs/internal/MATERIALS_SCOPE.md` §6) — kept and NOT drawn. The first says
     so, because a drafter who sees no change on screen would otherwise assume
     they were thrown away. Each loss says what the drafter still HAS as well as
     what is missing: "not read" alone reads as the whole material gone. */
  "fileImport.echo.threeDmMaterials.one":
    "Kept {count} material from the model. Draft does not draw materials yet; it saves them and writes them back to 3DM.",
  "fileImport.echo.threeDmMaterials.other":
    "Kept {count} materials from the model. Draft does not draw materials yet; it saves them and writes them back to 3DM.",
  "fileImport.echo.threeDmMaterialRenderContent.one":
    "{count} material is linked to a renderer or render material in the 3DM file whose own settings were not read \u2014 its colors and basic settings were kept.",
  "fileImport.echo.threeDmMaterialRenderContent.other":
    "{count} materials are linked to a renderer or render material in the 3DM file whose own settings were not read \u2014 their colors and basic settings were kept.",
  /* A 3DM layer's material is KEPT since fix/076; these two are what is still
     lost around it. The first: a layer naming a material the table could not
     supply. The second: an object whose material is its own but names none
     (the authoring application's default) on a layer that has one — a Draft
     object has no default of its own, only its layer's. */
  "fileImport.echo.threeDmLayerMaterialMissing.one":
    "{count} layer in the 3DM file names a material the file does not hold or that could not be read, so it arrived without one.",
  "fileImport.echo.threeDmLayerMaterialMissing.other":
    "{count} layers in the 3DM file name a material the file does not hold or that could not be read, so they arrived without one.",
  "fileImport.echo.threeDmObjectDefaultMaterial.one":
    "{count} object in the 3DM file uses the default material on a layer that has a material of its own. A Draft object without a material takes its layer's, so it arrived with the layer's material.",
  "fileImport.echo.threeDmObjectDefaultMaterial.other":
    "{count} objects in the 3DM file use the default material on a layer that has a material of its own. A Draft object without a material takes its layer's, so they arrived with their layer's material.",
  /* A 3DM layer has a display colour and a plot colour; a Draft layer has one. */
  "fileImport.echo.threeDmLayerPlotColor.one":
    "{count} layer in the 3DM file plots in a color of its own. Draft layers have one color, so it plots in the color it is shown in.",
  "fileImport.echo.threeDmLayerPlotColor.other":
    "{count} layers in the 3DM file plot in a color of their own. Draft layers have one color, so they plot in the color they are shown in.",
  "fileImport.echo.threeDmTextureMapping.one":
    "{count} texture was kept as a file path with its repeat, offset and rotation; its wrap mode, mapping channel and blending were not read.",
  "fileImport.echo.threeDmTextureMapping.other":
    "{count} textures were kept as file paths with their repeat, offset and rotation; their wrap mode, mapping channel and blending were not read.",
  /* ⛔ BODIES (`io/threeDmBrep.ts`) — every one of these was refused until
     2026-09-23. The first is a RECEIPT, always and at `info`, on the STEP row's
     rule (`stepSurfacesKept`): it says the picture is the approximation and the
     geometry is not, because that is the distinction a drafter acts on.
     ⚠ "the 3DM file", never a product name — the bundle audit refuses those. */
  "fileImport.echo.threeDmBodies.one":
    "{count} body arrived as a solid or a surface. Its faces keep their exact surfaces from the 3DM file and are drawn as triangles — the picture is an approximation and the geometry is not.",
  "fileImport.echo.threeDmBodies.other":
    "{count} bodies arrived as solids or surfaces. Their faces keep their exact surfaces from the 3DM file and are drawn as triangles — the picture is an approximation and the geometry is not.",
  /* ⚠ Which triangles: the file's own, not Draft's. The distance is MEASURED
     against the exact surfaces on every import, and is a number in the
     DRAWING's units — it converts with the geometry it measures (A7). Until
     2026-09-23 it was in the file's, because the geometry was too. */
  "fileImport.echo.threeDmFileMesh.one":
    "{count} body is drawn with the mesh stored in the 3DM file rather than one Draft made; it lies within {deviation} of the exact surfaces, measured.",
  "fileImport.echo.threeDmFileMesh.other":
    "{count} bodies are drawn with the meshes stored in the 3DM file rather than ones Draft made; they lie within {deviation} of the exact surfaces, measured.",
  /**
   * ⛔ THE UNIT RECEIPT (A7, `io/threeDmImport.ts`) — always, and at `info`,
   * on the STEP row's ruling beside `fileImport.echo.stepUnit`: a fact stated
   * every time is a receipt, not a warning worn out, and a conditional sentence
   * would make its absence mean something. Until 2026-09-23 a 3DM model landed
   * at the file's own numbers and nothing said which unit those were in.
   * ⚠ Their OWN keys rather than STEP's, though the English nearly matches —
   * `ifcUnit`'s reasoning: a translator seeing `threeDm` knows which importer's
   * sentence they are in. The unit is `unitName()`'s running-text form.
   */
  "fileImport.echo.threeDmUnit":
    "This model was drawn in {fileUnit}. Draft has converted it to {drawingUnit}.",
  /* ⛔ The file's unit IS the drawing's: the factor is exactly 1 and nothing was
     converted. Until 2026-09-23 this case took `threeDmUnit` and said "Draft has
     converted it to millimeters" of a millimetre model in a millimetre drawing. */
  "fileImport.echo.threeDmUnitSame":
    "This model was drawn in {fileUnit}, the same unit as this drawing, so it arrived at its own size.",
  /* ⚠ A unit Draft has no word for — yards, microns, and the rest openNURBS
     names. The FACTOR is stated instead, on `stepUnitFactor`'s reasoning: a
     number is true in every language, and it is what decided the size. */
  "fileImport.echo.threeDmUnitFactor":
    "This model was drawn in a unit Draft has no name for, {factor} mm. Draft has converted it to {drawingUnit}.",
  /* ⚠ The file states no unit at all. Its numbers arrive unchanged — the only
     honest thing to do, and worth saying out loud. */
  "fileImport.echo.threeDmUnitUnknown":
    "This model states no length unit. Its coordinates arrived unchanged.",
  /* ⚠ Custom units: the file names a scale of its own, and the library Draft
     reads it with does not expose that scale — measured. Unchanged, and said. */
  "fileImport.echo.threeDmUnitCustom":
    "This model is drawn in custom units whose size Draft cannot read. Its coordinates arrived unchanged.",
  /* ⚠ The DRAWING is unitless, so there is no size to convert into. */
  "fileImport.echo.threeDmUnitKept":
    "This drawing has no unit, so the model's coordinates arrived unchanged.",
  /* ⛔ MESHES (`io/threeDmImport.ts`) — refused until 2026-09-23, and 3DM
     export writes every solid as one, so Draft could not read back its own
     file. A RECEIPT, always and at `info`: unlike a body above, a mesh has no
     exact surfaces behind its triangles, and that is what a drafter acts on.
     `{triangles}` is `count.triangles`. */
  "fileImport.echo.threeDmMeshes.one":
    "{count} mesh arrived as a mesh body of {triangles}. A mesh has no exact surfaces, so the triangles are the geometry.",
  "fileImport.echo.threeDmMeshes.other":
    "{count} meshes arrived as mesh bodies, {triangles} in all. A mesh has no exact surfaces, so the triangles are the geometry.",
  /* ⚠ What a mesh stores beyond its triangles, which a Draft mesh body has
     nowhere to keep. Said by MESH, not by field. */
  "fileImport.echo.threeDmMeshExtras.one":
    "{count} mesh stored vertex normals, colors or texture coordinates. Draft draws a mesh from its triangles alone and did not keep them.",
  "fileImport.echo.threeDmMeshExtras.other":
    "{count} meshes stored vertex normals, colors or texture coordinates. Draft draws a mesh from its triangles alone and did not keep them.",
  "fileImport.echo.threeDmCoarse.one":
    "{count} face could not be drawn as finely as asked and is coarser; its exact surface is kept.",
  "fileImport.echo.threeDmCoarse.other":
    "{count} faces could not be drawn as finely as asked and are coarser; their exact surfaces are kept.",
  "fileImport.echo.threeDmTurnedOutward.one":
    "{count} closed body had its faces pointing inward in the 3DM file; they were turned to face outward, as a solid's faces do.",
  "fileImport.echo.threeDmTurnedOutward.other":
    "{count} closed bodies had their faces pointing inward in the 3DM file; they were turned to face outward, as a solid's faces do.",
  "fileImport.echo.threeDmPlanFromEdges.one":
    "{count} body has no outline Draft could project, so the plan view shows it by its edges.",
  "fileImport.echo.threeDmPlanFromEdges.other":
    "{count} bodies have no outline Draft could project, so the plan view shows them by their edges.",
  /* ⚠ A REFUSAL with its reason, in `echo.notImported`'s frame so the three
     read alike. `{what}` is the model's own type name — Brep, Extrusion,
     Surface — as every 3DM refusal here gives it. */
  "fileImport.echo.threeDmBrepPole":
    "Not imported: {what} ({count}) — a face is trimmed at a pole of its surface, and the 3DM file does not store a mesh for the whole body.",
  "fileImport.echo.threeDmBrepTrim":
    "Not imported: {what} ({count}) — a face's trimming edges do not join into a loop, or could not be placed on its surface.",
  "fileImport.echo.threeDmBrepSurface":
    "Not imported: {what} ({count}) — a face's surface could not be read.",
  "fileImport.echo.threeDmBrepMesh":
    "Not imported: {what} ({count}) — a face could not be meshed, and the 3DM file does not store a mesh for the whole body.",

  /* ── 3DM EXPORT (spec.md §13.2) — the other direction ─────────────────
     ⚠⚠ An OUTSIDE PRODUCER, on the DXF R12 block's pattern: `io/threeDmExport.ts`
     counts losses under short internal reasons and `commands/file/saveFormats.ts`
     maps each to one of these. The MAP is what makes the reasons drafter-facing;
     the writer never sees a sentence.
     ⚠ Each says what the drafter now HAS, not what the writer did — "written as
     polylines" rather than "tessellated", because the second is our word for it. */
  "export.refuse.noThreeDmContent":
    "Nothing to export \u2014 a 3DM carries curves, points, solids and materials, and this drawing has none.",
  "export.refuse.noDwgContent":
    "There is nothing in this drawing a DWG can carry \u2014 lines, arcs, circles, points, polylines, text and blocks are what this writer produces.",
  "export.echo.dwgWritten.one": "Exported {count} entity to DWG on {layers}.",
  "export.echo.dwgWritten.other": "Exported {count} entities to DWG on {layers}.",
  "cmd.file.dwgout.title": "DWG Export",
  "export.echo.threeDmWritten.one": "Exported {count} object to 3DM on {layers}.",
  "export.echo.threeDmWritten.other": "Exported {count} objects to 3DM on {layers}.",
  /* ⚠ A drawing holding ONLY materials (ruled 2026-10-03, Q4) writes a library
     file; "Exported 0 objects" would read as a failure, so it says what it holds. */
  "export.echo.threeDmMaterialsOnly.one":
    "Exported {count} material to 3DM \u2014 the drawing has no objects, so the file holds only its material library.",
  "export.echo.threeDmMaterialsOnly.other":
    "Exported {count} materials to 3DM \u2014 the drawing has no objects, so the file holds only its material library.",
  /* ⚠ `{what}` is DRAFT's own type name — what the properties panel calls it —
     so the drafter can go and select the thing that did not travel. */
  "export.threeDm.notWritten": "Not exported: {what} ({count}).",
  "export.threeDm.couldNotWrite": "Could not be written: {what} ({count}).",
  "export.threeDm.splineFit":
    "Splines through fit points were written as polylines \u2014 {objects}. The curve is no longer editable by its points.",
  "export.threeDm.splineNurbs":
    "Splines with an unreadable knot vector were written as polylines \u2014 {objects}.",
  "export.threeDm.ellipseArc":
    "Elliptical arcs were written as polylines \u2014 {objects}. Full ellipses are written exactly.",
  "export.threeDm.solidMesh":
    "Solids were written as meshes \u2014 {objects}. A mesh cannot be regenerated finer, and will not return as a solid.",
  "export.threeDm.surfaceMesh":
    "Surfaces were written as meshes \u2014 {objects}.",
  "export.threeDm.polylineBulge":
    "Curved polyline segments were written as straight ones \u2014 {objects}.",
  /* The first three count LAYERS rather than objects, which is why
     `saveFormats.ts` keeps them in a map of their own; `layerMissing` counts
     objects and sits with the rest. The 3DM format has ONE visibility flag
     where Draft has On and Frozen, so a frozen layer is written hidden and
     cannot come back knowing which of the two it was. */
  "export.threeDm.layerFrozen":
    "Frozen layers were written as hidden \u2014 {layers}. The 3DM format has one visibility setting, so they will return as off rather than frozen.",
  "export.threeDm.layerColor":
    "Layer colors that Draft could not read were written as black \u2014 {layers}.",
  "export.threeDm.layerSettings":
    "Layer lineweight, linetype, plotting and nesting were not written \u2014 {layers}.",
  /* A layer's material IS written since fix/078; this is the one case it is not
     — a layer naming a material the drawing's table does not hold, the
     counterpart of `materialMissing` for objects below. */
  "export.threeDm.layerMaterialMissing":
    "Layers naming a material this drawing does not have were written without one, so objects taking their layer's material arrive without one \u2014 {layers}.",
  "export.threeDm.layerMissing":
    "Objects on a layer this drawing does not list were written on layer 0 \u2014 {objects}.",
  "export.threeDm.materialMissing":
    "Objects naming a material this drawing does not have were written without one \u2014 {objects}.",
  /* \u26a0\u26a0 MATERIALS ACROSS FORMATS (`docs/internal/MATERIALS_SCOPE.md` \u00a78, `io/acadMaterial.ts`).
     One vocabulary of what a material can lose on its way through a door, each
     named, and one frame per door that lists the names met \u2014 so a drafter reads
     WHICH settings did not travel, not that "some" did. The names are plain
     words for what the setting does; no product is named. */
  "export.threeDm.materials": "Materials were written without what a 3DM file cannot hold: {what}.",
  "dxfExport.degraded.materials": "Materials were written without what a DXF file cannot hold: {what}.",
  "dxfExport.degraded.materialsR12":
    "Materials were not written \u2014 an R12 DXF file has no place for them. Save as R2000 to keep them.",
  "dxfExport.degraded.materialNames":
    "Materials that shared a name were given distinct names, because a DXF file tells materials apart by name \u2014 {names}.",
  "dxfExport.degraded.materialMissing":
    "Objects naming a material this drawing does not have were written without one.",
  "dxfExport.degraded.layerMaterialMissing.one":
    "{count} layer named a material this drawing does not have, and was written with the default material, Global.",
  "dxfExport.degraded.layerMaterialMissing.other":
    "{count} layers named a material this drawing does not have, and were written with the default material, Global.",
  /* \u26d4 MAT-6: a DWG material is written WHOLE or not at all
     (`dwgExportMaterials.ts`), so the table's refusals are said once, with
     what stopped them \u2014 {what} is the material-loss list below. */
  "dwgExport.degraded.materialsNotWritten.one":
    "{count} material was not written, because a DWG file from Draft holds a material only when it can hold all of it, and it has no place for {what}. Objects that named it arrive with none. Save as DXF to keep it.",
  "dwgExport.degraded.materialsNotWritten.other":
    "{count} materials were not written, because a DWG file from Draft holds a material only when it can hold all of it, and it has no place for {what}. Objects that named them arrive with none. Save as DXF to keep them.",
  "dwgExport.degraded.materialNames":
    "Materials that shared a name were given distinct names, because a DWG file tells materials apart by name \u2014 {names}.",
  "fileImport.echo.acadMaterials.one":
    "Kept {count} material from the drawing. Draft does not draw materials yet; it saves them and writes them back to DXF and 3DM.",
  "fileImport.echo.acadMaterials.other":
    "Kept {count} materials from the drawing. Draft does not draw materials yet; it saves them and writes them back to DXF and 3DM.",
  "fileImport.echo.acadMaterialLosses": "Materials were kept without what Draft does not read yet: {what}.",
  /* ⛔ 0.6.7: the file's dimension styles (`landDimStyles`). {settings} lists the
     format's own variable names, untranslated, each with its count. */
  "fileImport.echo.dimStyleLosses.one":
    "{count} dimension style setting from the file has no place in Draft's dimension styles, so the dimensions that use it draw with Draft's nearest form \u2014 {settings}. The number beside it counts the styles and the dimension overrides that set it.",
  "fileImport.echo.dimStyleLosses.other":
    "{count} dimension style settings from the file have no place in Draft's dimension styles, so the dimensions that use them draw with Draft's nearest form \u2014 {settings}. The number beside each counts the styles and the dimension overrides that set it.",
  "fileImport.dimStyleLoss.item":
    "{name} ({count})",
  "fileImport.echo.dimStylesKept.one":
    "{count} dimension style from the file has the name of one this drawing already has, and different settings; its dimensions use the drawing's \u2014 {names}.",
  "fileImport.echo.dimStylesKept.other":
    "{count} dimension styles from the file have the names of ones this drawing already has, and different settings; their dimensions use the drawing's \u2014 {names}.",
  "fileImport.echo.dimStylesUnread.one":
    "{count} dimension style in the file could not be read, so the dimensions that use it take Draft's default style.",
  "fileImport.echo.dimStylesUnread.other":
    "{count} dimension styles in the file could not be read, so the dimensions that use them take Draft's default style.",
  /* ⛔ 0.6.7: the file's text styles (`landTextStyles`). */
  "fileImport.echo.textStyleLosses.one":
    "{count} text style setting from the file has no place in Draft's text styles, so the text that uses it draws without it \u2014 {settings}. The number beside it counts the styles that set it.",
  "fileImport.echo.textStyleLosses.other":
    "{count} text style settings from the file have no place in Draft's text styles, so the text that uses them draws without them \u2014 {settings}. The number beside each counts the styles that set it.",
  "fileImport.textStyleLoss.vertical":
    "vertical text",
  "fileImport.textStyleLoss.backwards":
    "backwards text",
  "fileImport.textStyleLoss.upsideDown":
    "upside-down text",
  "fileImport.textStyleLoss.bigFont":
    "a big font for Asian characters",
  "fileImport.echo.fontSubstitutions.one":
    "{count} font named by the file's text styles is a shape font Draft does not draw, so its text draws in the nearest face Draft has \u2014 {fonts}. The number beside it counts the styles that use it.",
  "fileImport.echo.fontSubstitutions.other":
    "{count} fonts named by the file's text styles are shape fonts Draft does not draw, so their text draws in the nearest face Draft has \u2014 {fonts}. The number beside each counts the styles that use it.",
  "fileImport.fontSubstitution.item":
    "{font} as {face} ({count})",
  "fileImport.echo.textStylesKept.one":
    "{count} text style from the file has the name of one this drawing already has, and different settings; its text uses the drawing's \u2014 {names}.",
  "fileImport.echo.textStylesKept.other":
    "{count} text styles from the file have the names of ones this drawing already has, and different settings; their text uses the drawing's \u2014 {names}.",
  "material.loss.separator": ", ",
  "material.loss.pbr": "the physically based settings (metal, roughness, clear coat, sheen and the rest)",
  "material.loss.emission": "the emission color",
  "material.loss.reflectionColor": "the reflection color",
  "material.loss.transparentColor": "the color light takes on passing through",
  "material.loss.fresnel": "Fresnel reflections",
  "material.loss.glossiness": "the glossiness of reflections and refractions",
  "material.loss.disableLighting": "the setting that ignores lighting",
  "material.loss.textureSlot": "textures in a channel the file has no place for",
  "material.loss.texturePlacement": "texture repeat, offset and rotation",
  "material.loss.textureOff": "which textures were switched off",
  "material.loss.objectColor": "channels that take the object's own color",
  "material.loss.channelStrength": "channel and texture strengths",
  "material.loss.textureMapping": "how textures are projected and tiled",
  "material.loss.description": "descriptions",
  "material.loss.channelsOff": "which channels were switched off",
  "material.loss.colors": "material colors of their own",
  "material.loss.textureFiles": "texture image files",
  "material.loss.reflectivity": "reflectivity",
  "material.loss.proceduralMap": "procedural and scene maps",
  "material.loss.normalMap": "normal maps",
  "material.loss.advanced":
    "advanced render settings (self-illumination, luminance, translucence, global illumination)",
  "material.loss.textureTiling": "the tiling records stored beside a textured material",
  "material.loss.colorIndex": "colors given as palette numbers, kept as the colors they show",
  "material.loss.unreadSettings": "settings of a kind no measured file holds yet, kept at their defaults",
  /* \u26a0\u26a0 STEP EXPORT. The writer counts short CODES and `saveFormats.ts` maps each
     to one of these, for the reason the 3DM block above records: a geometry
     module that built English would have to be given a language, and the losses
     would then be untranslatable in exactly the files that travel furthest.
     \u26a0 THREE tables, not two. A count of `splineFit` is a number of OBJECTS, a
     count of `regionBoundary` is a number of ENTITIES \u2014 one region becomes a
     curve per loop \u2014 and a count of `layerAppearance` is a number of LAYERS. One
     message shape saying all three would be grammatical, plausible and wrong. */
  "cmd.file.stepout.title": "STEP Export",
  "export.refuse.noStepContent":
    "There is nothing in this drawing a STEP file can carry \u2014 this writer produces curves and points, and the drawing has none.",
  "export.echo.stepWritten.one": "Exported {count} object to STEP on {layers}.",
  "export.echo.stepWritten.other": "Exported {count} objects to STEP on {layers}.",
  /* \u26a0\u26a0 Reported on EVERY run, clean or not, as the DWG writer's omissions are.
     It names a property of this WRITER rather than of the drawing, and no file
     it produces has been opened by another CAD system \u2014 so a silent export
     would let someone believe a solid had travelled. */
  "export.step.wireframeOnly":
    "This STEP file is a wireframe \u2014 curves and points only. Solids and surfaces are not written; STL, OBJ and 3DM carry those.",
  "export.step.unitAssumed":
    "This drawing has no units, so the file declares millimeters. The coordinates were not changed \u2014 anything opening it will read them as millimeters.",
  /* \u26a0 `{what}` is DRAFT's own type name, so the drafter can go and select the
     thing that did not travel. */
  "export.step.notWritten": "Not exported: {what} ({count}).",
  "export.step.couldNotWrite": "Could not be written: {what} ({count}).",
  "export.step.splineFit":
    "Splines through fit points were written as polylines \u2014 {objects}. The curve is no longer editable by its points.",
  "export.step.polylineWidth":
    "Polyline width was not written \u2014 {objects}. A STEP curve has no thickness.",
  "export.step.layerMissing":
    "Objects on a layer this drawing does not list were written on layer 0 \u2014 {objects}.",
  "export.step.regionBoundary":
    "Regions were written as their boundary curves \u2014 {entities}. The area is gone, and nothing in the file says which loop is a hole.",
  "export.step.layerAppearance":
    "Layer color, lineweight, linetype, visibility and locking were not written \u2014 {layers}. Only the layer NAME travels.",
  "export.step.solidFaceted": "{entities} exported to STEP as faceted planar B-rep bodies.",
  "export.step.surfaceFaceted": "{entities} exported to STEP as faceted planar surface shells.",
  "fileImport.echo.svgImported.one": "Imported {count} entity{layers}.",
  "fileImport.echo.svgImported.other": "Imported {count} entities{layers}.",
  "fileImport.echo.aiImported.one": "Imported {count} entity{layers}.",
  "fileImport.echo.aiImported.other": "Imported {count} entities{layers}.",
  /**
   * ⚠⚠ **THE LOSS THAT IS MOST OF THE FILE, AND §13.2 SAYS IT IS REPORTED
   * WHERE IT IS OBSERVABLE — which is only here.** Measured: 334,481 bytes in
   * `logo.ai` and 311,210 in `banner.ai`, 85.9% and 83.3% of each. The page
   * Draft reads is a compatibility rendering of that artwork; gradients,
   * symbols, brush patterns, placed images and live text are all in the part
   * that did not come through.
   *
   * ⚠ ALWAYS, and `info` rather than `error`, on the STEP unit receipt's
   * reasoning: a fact stated every time is a receipt rather than a warning worn
   * out, and a conditional sentence makes its own absence meaningful.
   */
  /**
   * ⚠⚠ **A PERCENTAGE, NOT A BYTE COUNT, AND THE REASON IS `t.ts`'s.** There is
   * no `formatNumber` in this project and there must not be — a decimal comma
   * would make the command line read its own output back as a coordinate — so a
   * substituted `334481` would arrive unseparated and unreadable. A percentage
   * is one small integer, is the same in every locale, and is the figure a
   * drafter can actually act on: *most of my file did not come through* is a
   * different decision from *some of it did not*.
   *
   * ⚠ The `%` sign belongs to the LANGUAGE and sits inside each string —
   * French writes `86 %` with a space and English `86%` without. Putting it in
   * the code would have hardcoded the English spacing, which is the fault
   * `french-colon-spacing` records.
   */
  "fileImport.lost.aiPrivateArtwork":
    "{percent}% of this file is editable artwork held in a private format Draft does not read. What arrived is the compatible page the file carries beside it.",
  /* ⚠ A layer the artwork names and the page paints nothing into. Said so a
     drafter counting layers against their own editor knows which of the two
     things happened — Draft lost them, or they were empty. */
  "fileImport.echo.aiLayersEmpty.one": "{count} further layer in the artwork is empty.",
  "fileImport.echo.aiLayersEmpty.other": "{count} further layers in the artwork are empty.",
  /* ⚠ A section painted inside a group whose name could not be read. Its
     geometry is on the active layer, which is what a file with no layers would
     also produce — so without this the two look identical. */
  "fileImport.echo.aiLayersUnnamed.one":
    "{count} section could not be matched to a named layer; it is on the active layer.",
  "fileImport.echo.aiLayersUnnamed.other":
    "{count} sections could not be matched to a named layer; they are on the active layer.",
  "fileImport.echo.ifcImported.one": "{count} curve imported from the plan of {file}.",
  "fileImport.echo.ifcImported.other": "{count} curves imported from the plan of {file}.",
  /**
   * ⚠⚠ **THE RECEIPT, AND IT IS THE SENTENCE THIS IMPORTER EXISTS TO SAY.**
   *
   * An IFC file is a BUILDING — walls with heights, slabs with thicknesses,
   * property sets, a site-building-storey tree. What Draft takes out of it is
   * the plan: the outline each shape was swept from. A drafter who is not told
   * gets a drawing that looks complete and is one dimension short, and the
   * thing they would notice last is the thing they most need to know first.
   *
   * ⚠ ALWAYS, and at `info`, on the STEP unit receipt's reasoning that a fact
   * stated every time is a receipt rather than a warning worn out — and a
   * conditional sentence makes its own absence meaningful.
   */
  "fileImport.lost.ifcPlanOnly":
    "This is a building model and Draft has read its plan. The shapes arrived as the outlines they were swept from; their heights are not in the drawing.",
  /* ⚠ Counted separately from the headline because a file where nothing was
     swept — an annotation-only model — loses nothing here, and saying so of
     every file would make the number meaningless. */
  "fileImport.echo.ifcFlattened.one": "{count} extruded shape arrived as its outline.",
  "fileImport.echo.ifcFlattened.other": "{count} extruded shapes arrived as their outlines.",
  /**
   * ⚠⚠ **The property sets are most of what an IFC file IS, and Draft has
   * nowhere to put them.** A wall carries its fire rating, its load-bearing
   * flag and its thermal transmittance; an imported polyline carries a layer
   * and a color. Reporting the count is the difference between a drafter
   * knowing the data is still in their file and assuming Draft has it.
   */
  "fileImport.lost.ifcPropertySets":
    "{sets} property sets holding {properties} properties were not imported. Draft stores no properties on an imported curve; the data is still in the file.",
  /* ⚠ The spatial tree is the other half of what makes an IFC a model rather
     than a drawing. Everything arrives on the active layer instead. */
  "fileImport.lost.ifcSpatial":
    "{count} spatial containers — the site, building and storey structure — were not imported. Everything arrived on one layer.",
  /* ⚠ Named by the file's OWN entity name, so a drafter can search their model
     for the thing that did not arrive. Draft has no better word for it, and
     inventing one would name something their authoring tool does not. */
  /**
   * ⚠⚠ A text value is not what the file says it is, which is a quieter loss
   * than a missing shape and a worse one to discover later. The escape is shown
   * because a drafter searching the model needs the literal characters they
   * will find in the text, not a description of them.
   */
  "fileImport.echo.ifcUndecodedEscape.one":
    "{count} text value contains an escape Draft could not decode — it shows the escape itself rather than the character it stands for.",
  "fileImport.echo.ifcUndecodedEscape.other":
    "{count} text values contain escapes Draft could not decode — they show the escapes themselves rather than the characters they stand for.",
  "fileImport.echo.ifcNotRead": "{what} was not read — {count}.",
  /* ⚠ A DIFFERENT cause from the line above, and a different remedy: the shape
     was readable and its position was not, because Draft's entities are planar
     and this one is placed out of the drawing plane. */
  "fileImport.echo.ifcNotInPlane.one":
    "{count} shape is placed out of the drawing plane and was not imported.",
  "fileImport.echo.ifcNotInPlane.other":
    "{count} shapes are placed out of the drawing plane and were not imported.",
  /* ⚠ The file was read and held nothing this importer draws — a model of
     nothing but meshes, or of nothing but data. Distinguished from a refusal:
     the file was fine. */
  "fileImport.echo.ifcNothingDrawn":
    "{file} was read and holds {products} shapes, none of which Draft could draw as a plan.",
  /* ⚠ The file declares no length unit at all. Its numbers arrive unchanged,
     which is the only honest thing to do and is worth saying out loud. */
  "fileImport.echo.ifcUnitUnknown":
    "This file declares no length unit. Its coordinates arrived unchanged.",
  /**
   * ⚠ Its own key rather than STEP's, though the English is word for word the
   * same today. `fileImport.echo.stepUnit` is named for a FORMAT, and an IFC
   * import borrowing it would make the catalogue say a STEP file was read —
   * which the next person grepping for what an IFC import can say would find
   * and disbelieve. Identical English is not automatically one concept, and a
   * translator seeing `ifcUnit` knows which importer's sentence they are in.
   */
  "fileImport.echo.ifcUnit":
    "This model is drawn in {fileUnit}. Draft has converted it to {drawingUnit}.",
  /* ⚠ A unit Draft has no word for. The FACTOR is stated instead of the file's
     token, on `stepUnitFactor`'s reasoning: a number is true in every language,
     and it is the thing that actually determined the scale. */
  "fileImport.echo.ifcUnitFactor":
    "This model is drawn in a unit Draft has no name for, {factor} mm. Draft has converted it to {drawingUnit}.",
  /**
   * \u26a0\u26a0 **This named a cause that stopped happening.** It said "resampled
   * from a b\u00e9zier" until 2026-09-05, and b\u00e9ziers have been PRESERVED since
   * 2026-09-03. Measured: a cubic gives `approximated` 0, a quadratic 0, a
   * skewed circle 0 (a skewed circle IS an ellipse, exactly), and only a true
   * elliptical arc gives 1. So a drafter importing an SVG with one elliptical
   * arc and no b\u00e9zier at all was told a b\u00e9zier had been resampled.
   *
   * \u26a0 "the original control points" went with it: control points are a
   * b\u00e9zier's vocabulary and an elliptical arc has none. The sentence now names
   * what happened rather than one thing that used to cause it.
   */
  /**
   * ⚠⚠ Its own sentence rather than a row in `unsupported`, whose frame reads
   * "Not imported: {what}" — and these objects WERE imported, geometry intact,
   * with ONE property defaulted. Reporting them there would state something
   * false about the drawing, which is the defect `AREA` had when it told a
   * drafter their region was not closed.
   *
   * ⚠ It names what happened AND what the drafter now has. "Color index not
   * supported" leaves someone unable to tell whether their object came in black,
   * invisible, or at all.
   *
   * ⚠⚠ It said "objects kept their layer's color" until the LAYER TABLE started
   * reporting too — and a layer does not keep "its layer's" colour, it keeps its
   * own default. The sentence now names the INDEX that went unread rather than
   * the kind of thing carrying it, which is true of both and needed no second key.
   */
  /**
   * ⚠ Both halves deliberately: what happened, AND what the drafter now has.
   * "Not supported" alone leaves someone unable to tell whether their reference
   * came in at the wrong size, invisible, or at all.
   *
   * ⚠⚠ **"rotated or squashed", NOT "the wrong proportions", and the difference
   * is measured rather than stylistic.** Every real case in the corpus is a
   * MIRROR — `-1/1/-1`, `-16/16/16` — whose magnitudes are equal, so its
   * proportions are correct and its handedness is not. A uniform negative scale
   * is a rotation by π, so a mirrored reference arrives ROTATED. "Wrong
   * proportions" would be false for all eighteen of them and true only for the
   * squashed case, which the corpus does not contain.
   */
  /**
   * ⚠⚠ **57% to 76% of the real drawings, and the TEMPLATE is the worst.**
   * DXF's group 60 marks an entity invisible, per entity and not by layer, and
   * Draft read it nowhere until 2026-09-06 — so it drew everything the drafter
   * had hidden and wrote it back out visible for the recipient too.
   *
   * ⚠ **This fires on essentially every real drawing opened, so it must read as
   * INFORMATION and not as a warning.** A note a drafter learns to skip costs
   * them the ones that matter, and this one is not reporting a fault.
   *
   * ⚠⚠ **It says the objects are IN the drawing.** Not "skipped", not "not
   * imported" — a drafter who reads it as a loss goes hunting for geometry that
   * is present and correct. **And it names the FILE as the source of the
   * setting**, because a sentence about hidden objects with no owner reads as a
   * defect report about Draft.
   *
   * ⚠ No advice, deliberately: there is no unhide command yet. Telling somebody
   * to do a thing they cannot do is worse than telling them nothing.
   */
  /* ── The STEP import receipt ───────────────────────────────────────────── */
  /* ⚠⚠ ALWAYS, and `info` rather than `error`. Those look like they conflict —
     this repo narrowed `mtextWrapped` precisely because a warning that fires on
     everything is one a drafter learns to skip. They are answered on different
     axes: a fact stated every time is not a warning worn out, it is a RECEIPT.
     "This file was in inches" is the same kind of sentence as "6 files
     packaged", and neither should shout.
     ⚠ Deliberately NOT conditional on the unit differing from the drawing's. A
     conditional sentence makes its own absence meaningful, and its absence
     would be the case where nothing seemed to happen — which is exactly when a
     drafter needs to know a conversion ran.
     ⚠ The unit NAME comes from `baseUnitName()`, keyed and translated, mapped
     from the factor. The file's own token is a raw STEP string with a space in
     it — "MILLI METRE" — which reads as a typo in our software rather than a
     fact about their file, and is in a language nobody chose. */
  "fileImport.echo.stepUnit":
    "This file was drawn in {fileUnit}. Draft has converted it to {drawingUnit}.",
  /* ⚠ For a unit Draft has no word for — MICRO METRE and its relatives. States
     the factor rather than the token, for the same reason. */
  "fileImport.echo.stepUnitFactor":
    "This file was drawn in a unit Draft has no name for, {factor} mm. Draft has converted it to {drawingUnit}.",
  "fileImport.echo.hidden.one":
    "One object in this file is marked hidden. It is in the drawing and is not drawn \u2014 that is the file's own setting, not something Draft did.",
  "fileImport.echo.hidden.other":
    "{count} objects in this file are marked hidden. They are in the drawing and are not drawn \u2014 that is the file's own setting, not something Draft did.",
  /**
   * ⚠⚠ **The counterpart of `dxfExport.degraded.xclip`, and the direction that
   * was silent.** Going out, a clipped reference is reported: Draft writes no
   * SPATIAL_FILTER and the drafter is told. **Coming in, 36 `SPATIAL_FILTER` records are
   * dropped and nothing says so** — so a drafter opens a drawing whose
   * references were clipped and sees the whole of each one, *showing more than
   * the original drawing showed, with everything looking correct*.
   *
   * ⚠ Neither importer reads it — this is not a DWG-versus-DXF asymmetry like
   * `SORTENTSTABLE`. Both doors drop it equally; only the EXPORT direction was
   * ever honest, which is what made the import side easy to miss when reading
   * the code.
   *
   * ⚠⚠ It says the reference shows MORE, not that something is missing. *An
   * absent thing is noticed; a thing showing too much looks like the drawing.*
   * That is the whole reason this sentence exists ahead of the reader that
   * would make it unnecessary.
   */
  "fileImport.echo.xclipDropped.one":
    "{count} reference in this file is clipped, and Draft has brought it in whole. It shows more than the drawing showed \u2014 nothing is missing, there is extra.",
  "fileImport.echo.xclipDropped.other":
    "{count} references in this file are clipped, and Draft has brought them in whole. They show more than the drawing showed \u2014 nothing is missing, there is extra.",
  /**
   * ⚠⚠ **Per IMPORT and counting REFERENCES, not files.** Each reference has
   * its own mode, unlike an image path where ten placements share one repair —
   * and the drafter's action is one action over a set: *go and check which of
   * these should nest*. Five identical lines would be five copies of one job.
   *
   * ⚠ It names the remedy in the drafter's terms rather than Draft's: "set it
   * back to an attachment" is a thing they can do in the panel, and the panel
   * carries `xref.mode.overlayAssumed` on each one so the echo is a prompt and
   * not the only record.
   */
  "fileImport.echo.xrefModeAssumed.one":
    "{count} reference came in as an overlay because this file's own reference flag could not be read. If it should nest into drawings that reference this one, set it back to an attachment.",
  "fileImport.echo.xrefModeAssumed.other":
    "{count} references came in as overlays because this file's own reference flag could not be read. If any of them should nest into drawings that reference this one, set them back to attachments.",
  /**
   * ⚠⚠ **Two losses found by an audit that was asking about BYTES.** The export
   * of `basement_v1.dxf` is 44% smaller than the original and the question was
   * where 3.9 MB went; these are 120 KB and 0 KB of that, and they are the only
   * part of it a recipient can tell.
   *
   * ⚠ **Both are IMPORT losses reported at import, and that was not obvious.**
   * They were first written as `fileExport.*` — and an exporter takes a Draft
   * DRAWING, so by then the facts are already gone. ***An exporter cannot report
   * a loss it cannot observe.*** Import is the only moment the information still
   * exists to be counted.
   *
   * ⚠ `annotative` says what a recipient LOSES rather than which flag was
   * dropped: a drafter has never heard of `AcadAnnotative` and does not need to.
   * Neither key names DXF or a version — three sibling messages spent tonight
   * blaming R12 for limits that were Draft's.
   *
   * ⚠⚠ **The count is 460, not 488.** 488 is the number of `1001 AcadAnnotative`
   * TAGS; 460 is the number of ENTITIES that lose annotativity, and the other 28
   * are repeat tags on one record or sit outside `ENTITIES`/`BLOCKS`. *A count
   * answers a question, and only one of those two is the drafter's.*
   *
   * ⚠ Counted DXF-side only: `importDwg` reads no xdata. The ordinary DWG route
   * converts to DXF first and IS counted; a DWG opened where no converter is
   * installed loses this silently, alongside the 260 entities that path already
   * loses. Stated at the counter as well as here.
   */
  "fileImport.echo.blockVisibilityStates.one":
    "{count} dynamic block loses its visibility states. It arrives with the geometry it currently shows and no way to switch.",
  "fileImport.echo.blockVisibilityStates.other":
    "{count} dynamic blocks lose their visibility states. They arrive with the geometry they currently show and no way to switch.",
  "fileImport.echo.annotative.one":
    "{count} annotative object arrives at its current size. It will not rescale in viewports.",
  "fileImport.echo.annotative.other":
    "{count} annotative objects arrive at their current size. They will not rescale in viewports.",
  /**
   * ⚠⚠ **219 of 329 hatches in the real drawings, and the TEMPLATE is the
   * worst of them.** Draft knows six patterns; those files use `STEEL`, `PLASTI`
   * and `CMU_SOLIDER_STACKED_C`. An unknown name FILLS SOLID, by a design
   * decision whose reasoning is sound and whose consequence was never measured:
   * *a blank region reads as "no hatch here", which is a different drawing.*
   *
   * ⚠ **The sentence says the hatch is CORRECT except for its pattern**, because
   * it is: boundary, islands, scale and angle all arrived. A message implying
   * the geometry is damaged sends a drafter hunting a problem that is not there.
   *
   * ⚠⚠ **And it NAMES the pattern**, which was free — the names were already in
   * the map. *"STEEL"* tells a drafter something *"a pattern"* does not, and it
   * says the file is fine and Draft is short, rather than the other way round.
   *
   * ⚠ Echoed at `"error"` on `attributesCollapsed`'s model: a drafter who does
   * not notice gets a printed sheet with black rectangles where their masonry
   * was. That is not a notice.
   */
  "fileImport.echo.unknownHatchPattern.one":
    "{count} hatch uses a pattern Draft does not have \u2014 {names}. It is filled solid rather than left blank, because a blank region reads as no hatch at all. Its boundary, islands, scale and angle are correct; only the pattern is missing.",
  "fileImport.echo.unknownHatchPattern.other":
    "{count} hatches use patterns Draft does not have \u2014 {names}. They are filled solid rather than left blank, because a blank region reads as no hatch at all. Their boundaries, islands, scale and angle are correct; only the patterns are missing.",
  /**
   * ⚠⚠ **TIFF does not decode in the WebKit that ships, and nothing fails when
   * it does not.** The DWG reads, the `IMAGEDEF` is found, the path resolves,
   * the placement lands at the right size and angle, the frame draws exactly
   * where the picture belongs — and the picture never arrives. Measured in
   * `webkit2gtk4.1-2.52.5` itself, not in the preview: PNG, JPEG, GIF, BMP and
   * WebP decode; TIFF, TGA, PCX and ICO return "Cannot decode the data". TIFF
   * fails as a CONTAINER — uncompressed, LZW, Deflate and Group 4 alike — and
   * `.tif` is the classic CAD raster reference: scans and aerials.
   *
   * ⚠⚠ **Reported at IMPORT rather than at decode, and that is the whole
   * design.** Decoding is lazy, so the failure happens on first paint, in a
   * renderer with no text channel at all — `drawPlaceholderFrame` takes a
   * COLOUR, not a string. But the FORMAT is knowable at import from the path's
   * extension, without decoding anything, at the moment the drafter has just
   * opened the file. *A loss is reported where it is observable, and this one is
   * observable a step earlier than it occurs.*
   *
   * ⚠ **`{count}` counts FILES — image definitions — not placements.** A path
   * lives on the shared `IMAGEDEF`, so ten placements of one scan are one file
   * and one name. Counting entities here would report ten problems with one
   * repair.
   *
   * ⚠⚠ **The sentence that earns the key is the one naming the REPAIR.** An
   * empty frame means "the file has moved" everywhere else in Draft, and that
   * sends a drafter hunting for a file that is exactly where it should be. Find
   * it versus convert it are different days' work. The listed formats are the
   * five that were measured to work, not the five we hope do.
   */
  "fileImport.echo.imageFormatUnsupported.one":
    "{count} image is in a format Draft cannot display \u2014 {names}. The file was found and the placement is right; it is the format that cannot be read, so the repair is to convert it rather than to go looking for the file. Draft reads PNG, JPEG, GIF, BMP and WebP.",
  "fileImport.echo.imageFormatUnsupported.other":
    "{count} images are in formats Draft cannot display \u2014 {names}. The files were found and the placements are right; it is the formats that cannot be read, so the repair is to convert them rather than to go looking for the files. Draft reads PNG, JPEG, GIF, BMP and WebP.",
  "fileImport.echo.colorIndexed.one":
    "{count} palette color index was not read \u2014 Draft reads DXF's true color and not its palette indices, so that object or layer is Draft's default color rather than the one the file names. Everything else about it is right.",
  "fileImport.echo.colorIndexed.other":
    "{count} palette color indices were not read \u2014 Draft reads DXF's true color and not its palette indices, so those objects and layers are Draft's default color rather than the ones the file names. Everything else about them is right.",
  /**
   * §13.2 for MTEXT's remaining import loss.
   *
   * ## ⚠⚠ There were TWO here, and the other one had a life of four hours
   *
   * `mtextWrapped` counted paragraphs that arrived unwrapped, and its message
   * said *"Draft's text has no column width"*. **That was false.**
   * `TextEntity.wrapWidth` exists, §0.1 designed it for exactly this case —
   * *"ONE entity for both single- and multi-line: giving it a wrapWidth makes
   * it wrap"* — TEXT prompts for it, the screen renderer reads it, the plot
   * path wraps to it. **The DXF importer simply never read group 41.**
   *
   * ⚠ The cause was invented from an imported entity's key list, **where a
   * field nobody set looks exactly like a field that does not exist**. That is
   * `?? []` in another costume, from the same session four hours later.
   *
   * ⚠⚠ **So the key was deleted rather than corrected**: the importer now reads
   * the column, nothing is lost, and a counter that can no longer report a real
   * loss reports *"nothing was lost"* forever — a tautology wearing a
   * guarantee's clothes. **The right order was fix the thing, then see what
   * needs saying**; a message got built for a defect one line away from not
   * existing.
   *
   * ⚠ Explicit `\P` breaks were never a loss and never had a key: Draft
   * converts them to real newlines. **Measured, not assumed** — the claim that
   * started this work covered both and was wrong about that half.
   *
   * ⚠ Line spacing (group 44) IS still dropped and has no key. Named in
   * `what-remains`, not reported, because nothing has yet shown a drawing where
   * it changes what a drafter sees.
   */
  "fileImport.echo.mtextFormatting.one":
    "{count} text object lost its inline formatting \u2014 Draft's text has one height and one color for the whole string, so sizes and colors set inside it are gone. The words are unchanged.",
  "fileImport.echo.mtextFormatting.other":
    "{count} text objects lost their inline formatting \u2014 Draft's text has one height and one color for the whole string, so sizes and colors set inside them are gone. The words are unchanged.",
  /**
   * A ROTATED dimension at an angle Draft's dimensions cannot hold, read as
   * the nearest aligned one (`readRotatedDimension`). A notice: the number
   * and the line are the file's.
   */
  "fileImport.echo.dimensionsApproximated.one":
    "{count} dimension measures along an angle that is neither horizontal, vertical nor along its own points, which Draft's dimensions cannot hold. It comes in as an aligned dimension with the same number and dimension line; one of its extension lines starts at a different point.",
  "fileImport.echo.dimensionsApproximated.other":
    "{count} dimensions measure along an angle that is neither horizontal, vertical nor along their own points, which Draft's dimensions cannot hold. They come in as aligned dimensions with the same numbers and dimension lines; one extension line of each starts at a different point.",
  "fileImport.echo.polylineWidths.one":
    "{count} polyline tapers — its width changes along its length, which a Draft polyline cannot hold, so it comes in at no width, as a line along its center. Everything else about it is as the file says.",
  "fileImport.echo.polylineWidths.other":
    "{count} polylines taper — their width changes along their length, which a Draft polyline cannot hold, so they come in at no width, as lines along their centers. Everything else about them is as the file says.",
  /**
   * §9. ⛔⛔ **The loss is REPORTED because it cannot be carried**: Draft models
   * per-viewport visibility (`engine/scene/vpOverride.ts`) and neither reader
   * fills it, so a sheet's hidden layers arrive visible in that viewport.
   *
   * ⚠⚠ **"Nothing else about the layer changes" is the clause that earns its
   * place.** Per-viewport freezing is a SHEET concern and the layer's global
   * state is untouched — **without that sentence a drafter reads "hidden layer"
   * as "my layer settings were mangled" and goes looking for damage that is not
   * there.**
   *
   * ⚠ `{count}` is DISTINCT LAYERS, not one per viewport: a layer frozen in
   * three viewports is one layer to a drafter and one here. The corpus cannot
   * tell those two rules apart, so the distinction is asserted synthetically.
   */
  /**
   * §13.2. ⛔⛔ **A COVERAGE STATEMENT, NOT A SUSPECTED DEFECT** — and the
   * distinction is the whole message.
   *
   * `dwgIsR2010Plus` is false for AC1018 (R2004) and older, and `importDwg`
   * does not refuse them: the reader has a full pre-R2010 path and **not one
   * line of it is exercised by anything.** Hardcoding that predicate to `true`
   * passes the entire suite.
   *
   * ⚠⚠ **WARN rather than REFUSE, because untested is not broken.** That path
   * was written from the specification; nothing says it is wrong, only that
   * nothing has ever asked. **A refusal converts a possibly-correct import into
   * a certain failure**, and a drafter with a 2004 drawing gets nothing where
   * they might have got their drawing. *IMPORT is "it might work" — this states
   * the limit that promise already covers.*
   *
   * ⚠⚠ **"It imported without error" is deliberately weaker than "it was read
   * in full."** Completeness on that path is exactly what nothing has verified,
   * so the message must not claim it. *A warning that a path is untested cannot
   * itself make a confident claim about what that path did.* What is observable
   * is that it did not fail, and that is what is said.
   *
   * ⚠ **"may be perfectly correct" is load-bearing too.** Without it the
   * sentence reads as *"we think this is broken"* — **the doubt is about our
   * coverage, not about their drawing.**
   *
   * ⚠ Two checks, in increasing cost. The second removes the doubt entirely,
   * which is worth them knowing: a drafter who can re-save from the reference
   * application does not need to compare anything.
   */
  "fileImport.echo.untestedVersion":
    "This drawing is {version} ({release}). It imported without error and may be perfectly correct \u2014 but no drawing this old has ever been checked against Draft's reader. Compare it with the original before you rely on it, or re-save it from the program that made it as a newer version and import that instead.",
  "fileImport.echo.viewportFrozenLayers.one":
    "This drawing hides {count} layer inside a sheet viewport, and Draft does not carry per-viewport visibility \u2014 so it will be visible there. Nothing else about the layer changes.",
  "fileImport.echo.viewportFrozenLayers.other":
    "This drawing hides {count} layers inside sheet viewports, and Draft does not carry per-viewport visibility \u2014 so they will be visible there. Nothing else about those layers changes.",
  /**
   * §7.7's groups from a DXF, landing in a drawing that already uses the name —
   * the ruling on Q11 (2026-10-03): the INCOMING group is renamed and nothing
   * already in the drawing changes. `{names}` is a list of
   * `fileImport.echo.groupRenamedPair`, joined by `plot.sheets.join`.
   */
  "fileImport.echo.groupRenamed.one":
    "{count} group was renamed because this drawing already has a group of that name — {names}. The drawing's own groups are unchanged.",
  "fileImport.echo.groupRenamed.other":
    "{count} groups were renamed because this drawing already has groups of those names — {names}. The drawing's own groups are unchanged.",
  "fileImport.echo.groupRenamedPair": "\"{name}\" → \"{next}\"",
  /* §7.7 holds an object in ONE group; the file had it in several. */
  "fileImport.echo.groupMembershipsDropped.one":
    "{count} object was in more than one group — Draft keeps an object in one group only, so it stays in the first group the file lists and has left the others.",
  "fileImport.echo.groupMembershipsDropped.other":
    "{count} objects were in more than one group — Draft keeps an object in one group only, so each stays in the first group the file lists and has left the others.",
  "fileImport.echo.linetypeUndefined.one":
    "This drawing defines {count} linetype Draft does not have, so it draws solid. The name is kept and every line is there \u2014 only the dash pattern is missing.",
  "fileImport.echo.linetypeUndefined.other":
    "This drawing defines {count} linetypes Draft does not have, so they draw solid. Their names are kept and every line is there \u2014 only the dash patterns are missing.",
  /**
   * ⛔ A DWG's 3D solids and surfaces that were NOT placed, by reason — never
   * silent (`dwgSolids.ts`). One key per reason, because the reason is what a
   * drafter acts on: a surface kind not read yet is waiting on Draft, a shape
   * not stored where Draft reads it is a fact about the file.
   */
  "fileImport.echo.dwgSolidsRefused.surfaces.one":
    "One 3D solid or surface was not imported: its surfaces are of a kind Draft does not read yet.",
  "fileImport.echo.dwgSolidsRefused.surfaces.other":
    "{count} 3D solids and surfaces were not imported: their surfaces are of a kind Draft does not read yet.",
  "fileImport.echo.dwgSolidsRefused.curves.one":
    "One 3D solid or surface was not imported: its edges follow curves Draft does not read yet.",
  "fileImport.echo.dwgSolidsRefused.curves.other":
    "{count} 3D solids and surfaces were not imported: their edges follow curves Draft does not read yet.",
  "fileImport.echo.dwgSolidsRefused.structure.one":
    "One 3D solid or surface was not imported: its shape is built in a way Draft does not read yet.",
  "fileImport.echo.dwgSolidsRefused.structure.other":
    "{count} 3D solids and surfaces were not imported: their shapes are built in a way Draft does not read yet.",
  "fileImport.echo.dwgSolidsRefused.notStored.one":
    "One 3D solid or surface was not imported: its shape is not stored where Draft reads it.",
  "fileImport.echo.dwgSolidsRefused.notStored.other":
    "{count} 3D solids and surfaces were not imported: their shapes are not stored where Draft reads them.",
  "fileImport.echo.dwgSolidsRefused.mesh.one":
    "One 3D solid or surface was not imported: Draft read its shape and could not build it into faces.",
  "fileImport.echo.dwgSolidsRefused.mesh.other":
    "{count} 3D solids and surfaces were not imported: Draft read their shapes and could not build them into faces.",
  /**
   * ⛔ A DXF's MESHES (`dxfMesh.ts`): three things that are not a failure to
   * import and are still not what the file said. Notices, not errors — each
   * body is there, in its place and colour.
   */
  "fileImport.echo.meshSmoothed.one":
    "One smoothed mesh was imported without its smoothing: Draft placed the coarser mesh the smooth surface is computed from.",
  "fileImport.echo.meshSmoothed.other":
    "{count} smoothed meshes were imported without their smoothing: Draft placed the coarser meshes the smooth surfaces are computed from.",
  "fileImport.echo.facesJoined.one":
    "{count} 3D face was joined to the faces it shares corners with, so it is selected with them as one mesh rather than on its own.",
  "fileImport.echo.facesJoined.other":
    "{count} 3D faces were joined into meshes where they share corners, so each mesh is selected as one object rather than one face at a time.",
  "fileImport.echo.meshHiddenEdges.one":
    "One mesh marks some of its edges as invisible. Draft draws a mesh's edges where its surface folds or ends, so an edge hidden in the file may show.",
  "fileImport.echo.meshHiddenEdges.other":
    "{count} meshes mark some of their edges as invisible. Draft draws a mesh's edges where its surface folds or ends, so an edge hidden in the file may show.",
  "fileImport.echo.linetypeComplex.one":
    "{count} linetype in this drawing draws text along the line \u2014 a gas or sewer line that writes GAS or 8\"S along itself. Draft's linetypes are dashes only, so it draws solid: the dashes are withheld deliberately rather than drawn without their labels.",
  "fileImport.echo.linetypeComplex.other":
    "{count} linetypes in this drawing draw text along the line \u2014 gas or sewer lines that write GAS or 8\"S along themselves. Draft's linetypes are dashes only, so they draw solid: the dashes are withheld deliberately rather than drawn without their labels.",
  "fileImport.echo.approximated.one":
    "{count} curve was resampled \u2014 the drawing is accurate to about a thousandth of each curve, but re-exporting will not return the exact curve the file described.",
  "fileImport.echo.approximated.other":
    "{count} curves were resampled \u2014 the drawing is accurate to about a thousandth of each curve, but re-exporting will not return the exact curve the file described.",
  "mergeImport.refuse.noGeometry": "That file contained no geometry Draft can read.",
  /* ⚠⚠ TWO more `entity/entities` — the SLASH form again, and the third and
     fourth found. `parenthesisedPlural` is blind to it by construction. */
  "mergeImport.echo.malformedSkipped": "{entities} malformed and skipped.",
  "mergeImport.echo.approximated.one":
    "{count} spline was given as control points and has been resampled — the drawing is accurate to about a thousandth of each curve, but re-exporting will not return the original control points.",
  "mergeImport.echo.approximated.other":
    "{count} splines were given as control points and have been resampled — the drawing is accurate to about a thousandth of each curve, but re-exporting will not return the original control points.",
  /**
   * ⚠ Beside `malformedSkipped`, never instead of it. The total is the sentence
   * a drafter already knows; this says WHICH damage, which is the half they can
   * act on — a stray attribute is a place in the file, "malformed" is not.
   *
   * ⚠⚠ `{cause}` comes from `DXF_SKIP_CAUSES` and is NOT translated, on the same
   * footing as `{type}` above and as `overdrawn`'s causes: these are the
   * reader's own vocabulary rather than prose. **A real gap, shared with every
   * other channel, and not one to close in one reader alone.**
   */
  "mergeImport.echo.malformedCause": "Malformed: {cause} ({count}).",
  "mergeImport.echo.unsupported": "Not imported: {type} ({count}) — not supported.",
  /**
   * ⚠⚠ **§13.2's FOURTH channel, and the first key that renders it.** The other
   * three say something did NOT arrive; this says Draft drew something the
   * source does not show, which runs the opposite way and is the harder one to
   * notice — a missing entity is an absence somebody eventually looks for,
   * while extra linework simply looks like the drawing.
   *
   * ⚠ `{what}` is `PDF_OVERDRAWN_CAUSES` — `clip`, `not painted` — and is NOT
   * translated, on the same footing as `mergeImport.echo.malformedCause`'s
   * `{cause}`: the reader's own vocabulary rather than prose. The same real gap,
   * and not one to close in one reader alone.
   */
  "fileImport.echo.overdrawn":
    "Drawn but not shown in the source: {what} ({count}) — geometry the file hides.",
  "transfer.refuse.notBuilt": "That format is not built yet ({id}).",
  "transfer.use.importableFiles": "Importable files",
  "transfer.refuse.noImporter":
    "No importer for \".{extension}\". DXF, DWG and SVG are built — describing this one instead.",
  "transfer.refuse.noExporter": "No exporter for \"{which}\". DXF, STL, OBJ and PDF are built.",
  "dxf.use.importLabel": "Import DXF",
  "svg.use.importLabel": "Import SVG",
  /* ⚠ NATIVE FILE-DIALOG titles — drafter-facing, and easy to miss because they
     read like the `title:` fallbacks beside them. A `title:` on a CommandDef is
     superseded by `cmd.<id>.title`; these are not superseded by anything. */
  "openVersion.use.dialogTitle": "Open at a Version",
  "template.use.newFromDialogTitle": "New From Template",
  /* ══ the .amdr READER (io/amdr.ts) ═══════════════════════════════════ */
  /* ⚠⚠ `describeDropped` was a hand-rolled English pluraliser:
       `plural = (n, one, many = one + "s")` — morphology by suffix — plus a list
       joined with ", " and "and" in TypeScript, and `was`/`were` chosen by hand.
       Rules 1, 2 and 3 in one function. Each noun is its own pair now, the list
       joins through keys, and the closing agreement is a pair. */
  "amdr.dropped.layers.one": "{count} layer",
  "amdr.dropped.layers.other": "{count} layers",
  "amdr.dropped.textStyles.one": "{count} text style",
  "amdr.dropped.textStyles.other": "{count} text styles",
  "amdr.dropped.patterns.one": "{count} hatch pattern definition",
  "amdr.dropped.patterns.other": "{count} hatch pattern definitions",
  "amdr.dropped.tableStyles.one": "{count} table style",
  "amdr.dropped.tableStyles.other": "{count} table styles",
  "amdr.dropped.dimStyles.one": "{count} dimension style",
  "amdr.dropped.dimStyles.other": "{count} dimension styles",
  "amdr.dropped.plotStyles.one": "{count} plot style",
  "amdr.dropped.plotStyles.other": "{count} plot styles",
  "amdr.dropped.views.one": "{count} named view",
  "amdr.dropped.views.other": "{count} named views",
  "amdr.dropped.sheets.one": "{count} sheet",
  "amdr.dropped.sheets.other": "{count} sheets",
  "amdr.dropped.plotStyleTables.one": "{count} plot style table",
  "amdr.dropped.plotStyleTables.other": "{count} plot style tables",
  "amdr.dropped.pageSetups.one": "{count} page setup",
  "amdr.dropped.pageSetups.other": "{count} page setups",
  "amdr.dropped.namedUcs.one": "{count} named coordinate system",
  "amdr.dropped.namedUcs.other": "{count} named coordinate systems",
  "amdr.dropped.materials.one": "{count} material",
  "amdr.dropped.materials.other": "{count} materials",
  "amdr.dropped.table.patterns": "the patterns",
  "amdr.dropped.table.textStyles": "the text styles",
  "amdr.dropped.table.dimStyles": "the dimension styles",
  "amdr.dropped.table.tableStyles": "the table styles",
  "amdr.dropped.table.blocks": "the blocks",
  "amdr.dropped.table.imageDefs": "the image definitions",
  "amdr.dropped.table.materials": "the materials",
  "amdr.dropped.table.nodes": "the node graph",
  "amdr.dropped.table.wires": "the node connections",
  "amdr.dropped.table.layouts": "the sheets",
  "amdr.dropped.table.plotStyleTables": "the plot style tables",
  "amdr.dropped.table.pageSetups": "the page setups",
  "amdr.dropped.table.views": "the named views",
  "amdr.dropped.ucs": "the coordinate systems",
  "amdr.dropped.workspace": "the saved arrangement",
  /* The `.amsys` record's losses (`SystemDropped`). ⚠ `{table}` is the list's
     §2.2 FIELD NAME — `reference_planes` — which is the file's own vocabulary
     and Build's, so it is not translated, like a keyword. */
  "amdr.dropped.system.record": "the system definition record (the file opened as a plain drawing)",
  "amdr.dropped.system.meta.one": "{count} field of the system's description",
  "amdr.dropped.system.meta.other": "{count} fields of the system's description",
  "amdr.dropped.system.host": "the system's host record",
  "amdr.dropped.system.table": "the system's {table} list",
  "amdr.dropped.system.rows.one": "{count} row of the system's {table}",
  "amdr.dropped.system.rows.other": "{count} rows of the system's {table}",
  /* ⚠ The separator is a KEY because the list is VARIABLE length — the fixed
     shape `xref.describe.*` uses (commas inside one sentence) cannot express it,
     and a language that punctuates a list differently must be able to reach it. */
  "amdr.list.separator": ", ",
  "amdr.list.lastJoin": "{init} and {last}",
  "amdr.dropped.summary.one": "{list} could not be read and was dropped",
  "amdr.dropped.summary.other": "{list} could not be read and were dropped",
  /* ⚠ `{detail}` and `{name}` below carry ZOD's own wording, which is library
     text and not ours to translate — the sentence AROUND it is. */
  "amdr.refuse.notMatchingFormat": "it does not match the drawing format.",
  "amdr.refuse.fieldMissing": "\"{name}\" is missing.",
  /* ⚠ No pair: the caller only reaches this branch when more than one field is
     missing — the single case is `fieldMissing` above. */
  "amdr.refuse.fieldsMissing": "{count} required fields are missing — {names}.",
  "amdr.refuse.newerVersion":
    "This drawing was saved by a newer version of Draft (format {saved}, this build reads {supported}).",
  /* ⚠⚠ This sentence was a hardcoded template literal in `amdr.ts` until
     2026-09-05, FOUR LINES from the localised throw above it. A French drafter
     opening a corrupt drawing read it in English — and it did not look like a
     leaked exception, it looked like an authored sentence, which is why nobody
     spotted it. A raw key screams; fluent English in a French session reads as
     something merely not translated yet, and no guard can tell those apart.
     `{detail}` is `describeParseFailure`, which already degrades correctly:
     `t(...)` where it can, Zod's untranslatable English where it cannot. The
     inside was careful and only the frame was not. */
  /**
   * ⛔⛔ **The drawing is too large to be WRITTEN AT ALL** — the whole document
   * goes to disk as one string and V8 caps a string at 512 MB.
   *
   * ⚠ **Leads with entities, not megabytes, because a drafter has no lever on
   * bytes.** They cannot make a polyline smaller; they can move part of the
   * drawing elsewhere. Both figures are estimates — the throw happens before
   * anything can measure the result — so the ceiling is stated as "about".
   *
   * ⚠⚠ **"Saving will keep failing" is load-bearing.** Without it this reads as
   * a one-off and the drafter retries; every later save fails identically.
   *
   * ⚠⚠ **`{entities}` rather than `{count}`, and that is forced.** `tPlural`
   * spreads its own raw `count` LAST over the caller's params, so `{count}` can
   * never carry a grouped number — a plural string that wants one must name a
   * second placeholder. Both figures here are grouped for the language; see
   * `amdr.ts` for why localising a COUNT is not what `numbersAndDates.test.ts`
   * forbids.
   *
   * ⚠ WBLOCK is named because it is the only honest next action AND because
   * `amdrJson` guards it too — a selection under the ceiling writes fine through
   * the same code. Nothing else is offered: a 1.68M-entity DXF export has not
   * been measured, and an illustrative remedy becomes a fact once written down.
   */
  "amdr.refuse.tooLargeToWrite.one":
    "This drawing is too large to write. Nothing was saved \u2014 it has {entities} entity, and about {limit} is the most that can be saved. Saving will keep failing until the drawing is smaller; WBLOCK part of it to a separate drawing.",
  "amdr.refuse.tooLargeToWrite.other":
    "This drawing is too large to write. Nothing was saved \u2014 it has {entities} entities, and about {limit} is the most that can be saved. Saving will keep failing until the drawing is smaller; WBLOCK part of it to a separate drawing.",
  "amdr.refuse.notValidDrawing": "Not a valid drawing file: {detail}",

  /* ══ the long tail ═══════════════════════════════════════════════════ */
  /* ── HELP (§19) ───────────────────────────────────────────────────────  */
  "help.echo.agreement": "The agreement you accepted, with the date you accepted it.",
  "help.echo.license": "The license Draft is released under.",
  /* ── §11.7's generated command reference ──────────────────────────────── */
  /* ⚠⚠ HELP is a CANONICAL KEYWORD and stays HELP in every language. A French
     drafter told to type a translated word would be told to type something the
     parser rejects — the exact defect a fluent wrong translation causes and no
     i18n guard can see.
     ⚠ `{count}` and `{categories}` are NOT pluralised: 311 and 20, never one
     or zero. A plural form here would be the branch that always looks right in
     testing and is wrong exactly once, which is why it is stated rather than
     silently omitted.
     ⚠⚠ TWO refusals, and the second is why: "Did you mean ?" with an empty
     list is worse than not asking, and a {suggestions} that can be empty is
     the shape that ships as a dangling question mark. */
  "help.reference.title": "Command reference",
  /* ⚠⚠ SAME WORDS, TWO KEYS, TWO JOBS — and this repo has been bitten by that
     pairing before: a panel's label and its command's title, each guarded for
     EXISTING and neither for AGREEING. `titleKeyFor` builds `cmd.<id>.title`
     and a gate requires it, so the command cannot register without this one;
     `help.reference.title` above is the list's HEADING. ⚠ They are meant to
     read identically. If one is ever reworded, reword both. */
  "cmd.help.reference.title": "Command reference",
  /* ⚠⚠ The colon is IN THE KEY, not concatenated at the call site. French puts
     a space before it — a hardcoded `": "` is wrong in every French build and
     invisible to every i18n guard, because the key it would need never existed
     to be checked. One hardcoded ": " nearly broke 516 prompts here once.
     ⚠ The command NAMES inside {commands} stay canonical and untranslated:
     they are what a drafter TYPES, on the same reasoning that keeps HELP as
     HELP in the French string above. */
  "help.echo.group": "{group}: {commands}",
  "help.prompt.which": "Command name, or Enter for the list",
  "help.echo.categories":
    "{count} commands in {categories} categories. Type HELP followed by a command name.",
  /* ⚠ The backtick is TYPED and stays a backtick in every language; the
     example question after it is free text and is translated. */
  "help.echo.askPrefix": "Start a line with ` to ask the Assistant — for example `how do I hatch this?",
  "help.echo.command": "{title} — type {aliases}",
  "help.refuse.noSuchCommand": "There is no command {name}. Did you mean {suggestions}?",
  "help.refuse.noSuchCommandNoGuess": "There is no command {name}.",
  "help.echo.acknowledgements":
    "The open-source components Draft is built on, with their licences.",
  "help.echo.openingDocs": "Opening the documentation in your browser.",
  "help.echo.openingMailWithBuild":
    "Opening your mail client. The build identifier is prefilled — please keep it.",
  "help.echo.openingMail": "Opening your mail client.",
  /** ⚠ GITHUB echoes the module's public warning after this; it is not repeated here. */
  "help.echo.openingGitHub": "Opening a new GitHub issue in your browser.",
  "help.echo.openingDonationPage":
    "Opening the donation page. Contributions are a gift — they grant no license or entitlement.",

  /**
   * ⚠ TWO keys, not one with a substituted noun. The ACTION a drafter takes
   * differs: one hands them a URL to open, the other an address to write to.
   * A shared sentence would have to say "open it or write to it", which is
   * neither instruction.
   */
  "help.refuse.couldNotOpenBrowser":
    "Could not open your browser. The page is {url} — open it by hand, or set a default browser.",
  "help.refuse.couldNotOpenMail":
    "Could not open your mail client. Write to {address} instead, or set a default mail client.",
  /**
   * ⚠ A build whose licence record names no public repository — every beta. The menu has no
   * GitHub item there, but GITHUB can still be typed. `{command}` is Report an Issue…'s own menu
   * label, substituted, so the name cannot drift from the menu it points at.
   */
  "help.refuse.noPublicRepo": "This build has no public issue tracker. Use {command} to send a report by email.",

  /* ── INQUIRY: DIST, AREA, LIST (§12) ──────────────────────────────────  */
  "inquiry.prompt.firstPoint": "Specify first point",
  "inquiry.prompt.secondPoint": "Specify second point",
  "inquiry.prompt.firstCorner": "Specify the first corner or",
  "inquiry.prompt.selectToMeasure": "Select the object to measure",
  "inquiry.refuse.nothingThere": "Nothing at that point.",
  /* ⚠⚠ `That ${hit.type} is not closed` put an ENTITY-TYPE NOUN in subject
     position (rule 1). `entityTypeName()` already resolves those nouns, so the
     sentence takes the resolved noun after a preposition instead. */
  /* ⚠⚠ `That ${hit.type} is not closed` put the noun in SUBJECT position, where
     French agrees the participle with it — *"Cette ligne n'est pas fermée"* /
     *"Ce cercle n'est pas fermé"* (rule 1). ⚠ And `entityTypeName()` returns a
     BARE noun with no article, so the first reword read *"— line encloses no
     area"*. It sits after a colon now, as a LABEL, where nothing agrees with it
     and no article is needed. */
  "inquiry.refuse.notClosed":
    "AREA needs a closed shape, and this one is not: {what}. It takes a closed polyline, a circle, an ellipse, a hatch or a region, or corner points.",
  /**
   * ⚠⚠ AREA returned 0.0000 for a bowtie before this existed — the shoelace
   * gives the two lobes opposite signs and they cancel, and `Math.abs` cannot
   * tell that from a real zero. A crossing boundary has no enclosed area to
   * report, so it is refused by name like an open one.
   */
  "inquiry.refuse.selfIntersecting.one":
    "That boundary crosses itself, so it encloses no single area. AREA needs a boundary that does not cross.",
  "inquiry.refuse.selfIntersecting.other":
    "That boundary crosses itself at {count} places, so it encloses no single area. AREA needs a boundary that does not cross.",
  /**
   * ⚠ A coordinate that is not a real number. Its own reason because the
   * crossing test above does NOT fail on a NaN — every comparison against one
   * is false, so it reports crossings that are not there and would send a
   * drafter to redraw a boundary that is fine.
   */
  "inquiry.refuse.notFinite":
    "That boundary carries a coordinate that is not a number, so it cannot be measured. Check the object for corrupt geometry.",
  /**
   * ⚠ NOT the same as a non-finite coordinate. Every number in the boundary is
   * real; their PRODUCT is not. A square of side 1e160 reported an area of
   * Infinity, which is a non-answer wearing an answer's shape.
   */
  "inquiry.refuse.tooLargeToMeasure":
    "That boundary is too large to measure — its area is beyond what a number can hold. Check the drawing units.",
  "inquiry.prompt.nextCorner": "Specify the next corner <Enter to finish, {count} so far>, or",
  "inquiry.refuse.threeCorners":
    "Three corners at least — two points enclose nothing. Use DIST to measure between two.",
  "inquiry.echo.area": "Area {area} sq units, perimeter {perimeter}.",
  "inquiry.echo.dist": "Distance {distance}, angle {angle}, ΔX {dx}, ΔY {dy}.",
  "inquiry.echo.distZ": "Distance {distance}, angle {angle}, ΔX {dx}, ΔY {dy}, ΔZ {dz}.",
  "export.echo.meshWritten": "Exported {solids} as {triangles}.",
  "align.echo.moved": "Moved {objects}.",
  "align.echo.movedUp": "Moved {objects}, up {rise}.",
  "align.echo.movedDown": "Moved {objects}, down {rise}.",
  "plot.hint.pickViewport": "{viewports} — click one to look at it.",
  "clipboard.prompt.selectToCopy": "Select objects to copy",
  "clipboard.prompt.insertionPoint": "Specify the insertion point",
  "clipboard.refuse.writeFailed": "The clipboard would not accept it. Nothing was copied.",
  "clipboard.refuse.readFailed": "The clipboard could not be read.",
  "clipboard.refuse.notDraftContent": "There is no Draft geometry on the clipboard. COPYCLIP puts some there.",
  "clipboard.refuse.empty": "The copied selection held nothing to paste.",
  "clipboard.echo.copied.one": "{count} object copied.",
  "clipboard.echo.copied.other": "{count} objects copied.",
  "clipboard.echo.pasted.one": "{count} object pasted.",
  "clipboard.echo.pasted.other": "{count} objects pasted.",
  "clipboard.echo.adopted.one":
    "{count} definition already existed here, so the pasted objects took this drawing's: {names}.",
  "clipboard.echo.adopted.other":
    "{count} definitions already existed here, so the pasted objects took this drawing's: {names}.",
  "inquiry.prompt.idPoint": "Specify point",
  "inquiry.echo.id": "X {x}, Y {y}",
  "inquiry.echo.idZ": "X {x}, Y {y}, Z {z}",
  "inquiry.prompt.selectToMass": "Select solids to measure",
  "inquiry.refuse.nothingMeasurable":
    "Nothing in that selection is a solid or a region. MASSPROP measures bodies and areas — BOX and EXTRUDE make a body, and REGION makes an area from a closed outline.",
  "inquiry.echo.massRegionCount.one": "{count} region measured.",
  "inquiry.echo.massRegionCount.other": "{count} regions measured.",
  "inquiry.echo.massRegionArea": "Area {area} sq units.",
  "inquiry.echo.massRegionPerimeter": "Perimeter {perimeter}.",
  "inquiry.echo.massRegionCentroid": "Centroid X {x}, Y {y}",
  "inquiry.echo.massCount.one": "{count} solid measured.",
  "inquiry.echo.massCount.other": "{count} solids measured.",
  "inquiry.echo.massSkipped.one": "{count} other object ignored.",
  "inquiry.echo.massSkipped.other": "{count} other objects ignored.",
  "inquiry.echo.massVolume": "Volume {volume} cu units, surface area {area} sq units.",
  /* §16.1's plane, said only when an entity is off the world plane. */
  "inquiry.list.plane": "Plane normal {normal}",
  "inquiry.echo.massCentroid": "Centroid {point}.",
  "inquiry.echo.massBounds": "Bounding box {min} to {max}.",
  "boundary.prompt.internalPoint": "Pick a point inside the area",
  /* ── §5.14's REGION ───────────────────────────────────────────────────── */
  "region.prompt.select": "Select closed objects to convert",
  /* ── REGION BOOLEANS (§5.14) ──────────────────────────────────────────  */
  /* ⚠ These run through the SAME commands as §16.12's solid booleans — UNION,
     SUBTRACT and INTERSECT — because a drafter who has learned that a union
     combines two things should not learn a second name for combining two flat
     ones. The operand TYPE chooses the path, so these messages have to say
     "region" where the solid ones say "solid". */
  "regionBoolean.refuse.needsTwo": "A region boolean needs at least two regions.",
  "regionBoolean.refuse.notAnArea":
    "One of these regions has no closed area to work with, so there is nothing to combine.",
  /* ⚠ Names the operation that failed rather than saying "it did not work". The
     reason arrives from the geometry kernel and is not a sentence a drafter can
     act on, so it is not shown — but which of the three failed, is. */
  /* ⚠⚠ **The drawing is FINE — this is the only region refusal that does not
     mean the geometry is wrong.** A feature smaller than the arithmetic can
     resolve, on a region that opens, renders and hatches perfectly. It must not
     share a sentence with the boundary-crossing one: that sends a drafter to fix
     something they do not have. Names the way OUT, since there is one. */
  "regionBoolean.refuse.tooFine":
    "One of these regions has a detail too small to combine reliably at the current precision. The shape is fine \u2014 the drawing units are too coarse for it. Work at a larger scale, or in smaller units.",
  /**
   * ⚠⚠ An OPERAND crosses itself. REGION refuses this at creation, so this
   * sentence is for a region SAVED before that check existed — which is why
   * it names re-making the region rather than fixing the boundary in place.
   */
  "regionBoolean.refuse.operandCrosses":
    "One of those regions has a boundary that crosses itself, so it encloses no single area. Trace it again with BOUNDARY and make a new region from it.",
  "regionBoolean.refuse.operandNotFinite":
    "One of those regions carries a coordinate that is not a number, so it cannot be combined. Check the object for corrupt geometry.",
  /**
   * ⚠⚠ Arrived with the kernel bump of 2026-09-05, and `regionRefusalCoverage`
   * is what caught it — a dependency added a refusal and nothing else would
   * have noticed it quietly inheriting "your boundary crosses itself", which
   * would be FALSE about a drawing whose only fault is being enormous.
   *
   * ⚠ It says the same thing `inquiry.refuse.tooLargeToMeasure` says for AREA,
   * because it is the same fact reached from the other side: an area beyond
   * what a double can hold. The two sentences are deliberately close.
   */
  "regionBoolean.refuse.operandTooLarge":
    "One of those regions is too large to combine — its area is beyond what a number can hold. Check the drawing units.",
  /**
   * ⚠ The wording follows `boolean.refuse.noOverlap*` deliberately: the same
   * situation in two dimensions should not read as a different event, and a
   * drafter who has met one has met the other.
   */
  "regionBoolean.refuse.noOverlapSubtract":
    "Nothing to subtract: the regions do not overlap. Both are left as they were.",
  "regionBoolean.refuse.noOverlapIntersect":
    "Nothing in common: the regions do not overlap. Both are left as they were.",
  "regionBoolean.refuse.kernel":
    "The areas could not be combined. Check that each region's boundary does not cross itself.",
  /* ⚠⚠ Refused rather than resolved. There is no meaningful union of a flat area
     and a solid body, and quietly picking one of the two would be answering a
     question nobody asked. */
  "regionBoolean.refuse.mixed":
    "Select either regions or solids, not both — an area and a body cannot be combined.",
  "regionBoolean.echo.removedEverything":
    "Nothing left: the operation removed the whole area. The regions have been erased.",
  "regionBoolean.echo.done.one": "{count} region.",
  /* ⚠ Plural because §5.14's "one entity is one CONNECTED area" means a union of
     two shapes that do not touch produces TWO regions, and the drafter is told
     how many they now have. */
  "regionBoolean.echo.done.other": "{count} regions.",

  "region.echo.made.one": "{count} region created.",
  "region.echo.made.other": "{count} regions created.",
  "region.refuse.openPolyline":
    "That polyline is open, so it encloses no area. Close it with JOIN, or trace the area with BOUNDARY.",
  "region.refuse.degenerate": "That shape has too few vertices to enclose an area.",
  /**
   * ⚠⚠ Refused at CREATION rather than left to a boolean. A crossing loop has
   * no consistent inside, so its area depends on which winding rule happens to
   * run; two hatch boundaries in the real corpus are this shape and REGION took
   * one of them. Named at the moment the object is picked, so the drafter knows
   * WHICH object is meant — a boolean failing later could only say that
   * something about one of its operands did not work.
   */
  "region.refuse.selfIntersecting.one":
    "That boundary crosses itself, so it has no single inside. Fix the crossing, or trace the area with BOUNDARY.",
  "region.refuse.selfIntersecting.other":
    "That boundary crosses itself at {count} places, so it has no single inside. Fix the crossings, or trace the area with BOUNDARY.",
  /* ⚠⚠ UNBUILT and it says so, rather than tessellating quietly. A region loop  */
  /*   holds lines and circular arcs; an ellipse or a spline would have to be    */
  /*   approximated, and a region standing in for the curve a drafter drew is    */
  /*   the wrong trade to make silently (§13.2).                                 */
  "region.refuse.approximate":
    "An ellipse or spline boundary would have to be approximated, which is not built. Convert it to a polyline first.",
  "region.refuse.notClosed": "A region needs a closed object — a closed polyline or a circle.",
  "boundary.echo.created.one": "{count} boundary polyline created.",
  "boundary.echo.created.other": "{count} boundary polylines created.",
  "inquiry.prompt.selectToList": "Select objects to list",
  "inquiry.echo.moreNotListed.one":
    "{count} more not listed — a command line is not a report window. Select fewer, or read them one at a time in the Properties panel.",
  "inquiry.echo.moreNotListed.other":
    "{count} more not listed — a command line is not a report window. Select fewer, or read them one at a time in the Properties panel.",

  /* ── PROFILECHECK — CAM slice S1 (docs/internal/CAM_SCOPE.md §3) ────────────────────  */
  /* ⚠ An inquiry: every line here reports, none refuses. Lengths arrive
     formatted; a gap below the display precision arrives in full, because
     "0.0000 apart" reads as "they meet". Points arrive as "(x, y)". */
  "profileCheck.prompt.select": "Select the objects to cut",
  "cam.nest.prompt.select": "Select closed parts or contours to nest",
  "cam.nest.prompt.sheetWidth": "Specify sheet width",
  "cam.nest.prompt.sheetHeight": "Specify sheet height",
  "cam.nest.prompt.spacing": "Specify part spacing",
  "cam.nest.validate.positive": "Value must be greater than zero.",
  "cam.nest.validate.nonNegative": "Value cannot be negative.",
  "cam.nest.refuse.noParts": "No parts fit inside the specified sheet dimensions.",
  "cam.nest.echo.placed.one": "Nested {count} part across {sheets} ({utilization}% utilization).",
  "cam.nest.echo.placed.other": "Nested {count} parts across {sheets} ({utilization}% utilization).",
  "cam.nest.echo.unplaced.one": "{count} part exceeded sheet dimensions and could not be nested.",
  "cam.nest.echo.unplaced.other": "{count} parts exceeded sheet dimensions and could not be nested.",
  "cam.textOutline.prompt.select": "Select text objects to convert to outlines",
  "cam.textOutline.refuse.needText": "Select one or more text objects.",
  "cam.textOutline.echo.converted.one": "Converted {count} text object into {paths}.",
  "cam.textOutline.echo.converted.other": "Converted {count} text objects into {paths}.",
  "profileCheck.echo.nothingToCut": "Nothing in that selection is linework a laser could cut.",
  "profileCheck.echo.parts.one": "{count} part — a closed outline of material.",
  "profileCheck.echo.parts.other": "{count} parts — closed outlines of material.",
  "profileCheck.echo.holes.one": "{count} hole — a closed outline inside a part.",
  "profileCheck.echo.holes.other": "{count} holes — closed outlines inside parts.",
  "profileCheck.echo.againstConvention.one":
    "{count} closed outline runs the other way from the cutting convention: parts anticlockwise, holes clockwise.",
  "profileCheck.echo.againstConvention.other":
    "{count} closed outlines run the other way from the cutting convention: parts anticlockwise, holes clockwise.",
  "profileCheck.echo.inexact.one":
    "{count} closed outline includes an ellipse or a spline, so it is not made only of lines and arcs.",
  "profileCheck.echo.inexact.other":
    "{count} closed outlines include an ellipse or a spline, so they are not made only of lines and arcs.",
  "profileCheck.echo.open.one": "{count} open chain — it does not close, so it will not cut as a shape:",
  "profileCheck.echo.open.other": "{count} open chains — they do not close, so they will not cut as shapes:",
  "profileCheck.echo.openChain": "Open chain with its ends {gap} apart, at {from} and {to}.",
  "profileCheck.echo.nearestEnd": "The end at {at} is {gap} from another chain's end at {other}.",
  "profileCheck.echo.branch": "{ends} ends meet at {at}, so which way the cut goes there is ambiguous.",
  "profileCheck.echo.overlap": "Overlap near {at} ({a}, {b}) — that line would be cut twice.",
  "profileCheck.echo.selfCrossing.one": "A closed outline crosses itself at {at}.",
  "profileCheck.echo.selfCrossing.other": "A closed outline crosses itself at {count} places, the first at {at}.",
  "profileCheck.echo.crossing": "Two separate paths meet or cross at {at}.",
  "profileCheck.echo.faceted.one":
    "{count} straight segment near {center} looks like an arc of radius {radius} — a laser cuts the facets.",
  "profileCheck.echo.faceted.other":
    "{count} straight segments near {center} look like an arc of radius {radius} — a laser cuts the facets.",
  "profileCheck.echo.clean": "Every path closes, and nothing overlaps, crosses or is faceted.",
  "profileCheck.echo.more.one": "{count} more not listed.",
  "profileCheck.echo.more.other": "{count} more not listed.",
  "profileCheck.echo.unexamined.notLinework": "Not examined, not cut linework: {types}.",
  "profileCheck.echo.unexamined.threeD": "Not examined, 3D bodies rather than profiles: {types}.",
  "profileCheck.echo.unexamined.offPlane": "Not examined, drawn off the XY plane: {types}.",
  "profileCheck.echo.unexamined.nonUniformScale":
    "Not examined, block references scaled differently in X and Y, which this check cannot open faithfully: {types}.",
  "profileCheck.echo.unexamined.missingDefinition":
    "Not examined, references whose definition is missing: {types}.",
  "profileCheck.echo.unexamined.notFinite": "Not examined, coordinates that are not numbers: {types}.",
  "profileCheck.echo.unexamined.degenerate": "Not examined, curves with no length: {types}.",

  /* ── PROFILEOUT — CAM slices S2 and S3 (docs/internal/CAM_SCOPE.md §3) ────────────── */
  /* ⚠ Sizes arrive formatted, points as "(x, y)". Refusals say where; every
     bridge is reported with its size and both ends. "laser software", never a
     product name. */
  "profileOut.prompt.tolerance": "Heal gaps up to <{size}>",
  "profileOut.validate.tolerance": "The tolerance cannot be negative.",
  /* ── S6, the kerf. ⚠ `{unit}` arrives from `unitName()` — lower case, plural,
     inside a sentence. `{kerf}` and `{half}` arrive formatted. */
  "profileOut.prompt.kerf": "Kerf, the beam's width, in {unit} <{size}>",
  "profileOut.validate.kerf": "The kerf cannot be negative.",
  "profileOut.refuse.narrowFeature":
    "A feature at {at} is {width} wide, narrower than the kerf of {kerf} — the beam cannot get into it, so the part would not be the one drawn.",
  "profileOut.refuse.kerfCrossing":
    "Offset by half the kerf of {kerf}, outlines would run into each other at {at} — they are closer together than the beam is wide.",
  "profileOut.echo.kerf":
    "Kerf {kerf}: parts were offset outward and holes inward by {half}, so each cuts to its drawn size. Outside corners are rounded to {half}, the beam's own radius.",
  "profileOut.echo.kerfNone":
    "No kerf: every outline is cut on its drawn line. Give the beam's width at the prompt of PROFILEOUT.",
  "profileOut.echo.kerfOpen.one":
    "{count} open path was cut on its line, not offset — it has no inside to offset from.",
  "profileOut.echo.kerfOpen.other":
    "{count} open paths were cut on their lines, not offset — they have no inside to offset from.",
  "profileOut.refuse.headline": "Nothing was written — a laser would cut these wrongly:",
  "profileOut.refuse.selfCrossing":
    "A closed outline crosses itself at {at}, so it has no inside to cut round.",
  "profileOut.refuse.contourCrossing":
    "Two closed outlines meet or cross at {at}, so which is a part and which a hole cannot be told.",
  "profileOut.refuse.contourOverlap":
    "Two closed outlines run along each other near {at} — a duplicate or a shared edge, cut twice, and which is a part and which a hole cannot be told.",
  "profileOut.refuse.nonUniformScale":
    "Block references scaled differently in X and Y cannot be opened faithfully, so their outlines would be missing from the file: {types}.",
  "profileOut.echo.written.one": "Exported {count} path to DXF {version} for laser software.",
  "profileOut.echo.written.other": "Exported {count} paths to DXF {version} for laser software.",
  "profileOut.echo.reversed.one":
    "{count} closed outline was turned round, so parts run anticlockwise and holes clockwise.",
  "profileOut.echo.reversed.other":
    "{count} closed outlines were turned round, so parts run anticlockwise and holes clockwise.",
  "profileOut.echo.toleranceDefault":
    "Gaps up to {size} were healed — a ten-thousandth of the linework's extent. Give another size at the prompt of PROFILEOUT.",
  "profileOut.echo.toleranceSet": "Gaps up to {size} were healed.",
  "profileOut.echo.bridge": "Bridged a gap of {size} between {from} and {to}.",
  "profileOut.echo.ambiguous":
    "Not bridged at {at}: more than one other end lies within {size}, so which way it closes is the drafter's choice.",
  "profileOut.echo.open.one": "{count} open path written as drawn — it does not close:",
  "profileOut.echo.open.other": "{count} open paths written as drawn — they do not close:",
  "profileOut.echo.curvesFaceted.one":
    "{count} path holds an ellipse or a spline, written as straight segments within {size} of the curve.",
  "profileOut.echo.curvesFaceted.other":
    "{count} paths hold an ellipse or a spline, written as straight segments within {size} of the curve.",
  "profileOut.echo.mixedLayers.one":
    "{count} path joins objects on more than one layer and was written on the layer of its first, starting at {at}.",
  "profileOut.echo.mixedLayers.other":
    "{count} paths join objects on more than one layer and were each written on the layer of their first, the first starting at {at}.",
  "profileOut.echo.hidden.one": "{count} object on a layer that is off or frozen was left out.",
  "profileOut.echo.hidden.other": "{count} objects on layers that are off or frozen were left out.",
  "profileOut.echo.leftOut.notLinework": "Left out, not cut linework: {types}.",
  "profileOut.echo.leftOut.threeD": "Left out, 3D bodies rather than profiles: {types}.",
  "profileOut.echo.leftOut.offPlane": "Left out, drawn off the XY plane: {types}.",
  "profileOut.echo.leftOut.missingDefinition": "Left out, references whose definition is missing: {types}.",
  "profileOut.echo.leftOut.notFinite": "Left out, coordinates that are not numbers: {types}.",
  "profileOut.echo.leftOut.degenerate": "Left out, curves with no length: {types}.",
  /* ── S4, lines cut once. ⚠ EVERY removal is echoed, uncapped, as bridges
     are. `{length}` and `{size}` arrive formatted, `{at}` as "(x, y)". */
  "profileOut.echo.mergeTolerance": "Lines within {size} of each other were cut once:",
  "profileOut.echo.merged": "Cut once: {length} of line lying along another was removed at {at}.",
  "profileOut.echo.mergedOutline": "Cut once: a duplicate outline, {length} round, was removed at {at}.",
  /* ── S5, curves as arcs. `{arcs}` is a count; `{size}` the fitting tolerance. */
  "profileOut.echo.curvesFitted.one":
    "{count} ellipse or spline was written as {arcs} tangent arcs, within {size} of the drawn curve.",
  "profileOut.echo.curvesFitted.other":
    "{count} ellipses and splines were written as {arcs} tangent arcs, within {size} of the drawn curves.",
  /* ── The SVG file (PROFILESVG, and EXPORT's SVG row). ⚠ `{unit}` is the
     file's own unit token, `mm` or `in`, written straight after the number. */
  "profileOut.echo.writtenSvg.one": "Exported {count} path to SVG for laser software, {width}{unit} × {height}{unit}.",
  "profileOut.echo.writtenSvg.other":
    "Exported {count} paths to SVG for laser software, {width}{unit} × {height}{unit}.",
  "profileOut.echo.svgUnitAssumed":
    "The drawing has no unit, so the SVG takes one drawing unit as one millimeter. Set the unit with UNITS if that is not what was drawn.",
  "profileOut.refuse.svgFailed": "SVG export failed: {error}",

  /* ── UPDATES (§20) ────────────────────────────────────────────────────  */
  "updates.refuse.notDesktop":
    "This build cannot update itself — {version} is running outside the desktop app.",
  "updates.echo.downloadsAt": "Downloads are at https://amalgative.com/draft.",
  "updates.echo.checking": "Checking for updates…",
  "updates.echo.autoOn": "Automatic update checks on — silently, at start and every four hours.",
  "updates.echo.autoOff": "Automatic update checks off — Help ▸ Check for Updates still works.",

  /* ── odds and ends ────────────────────────────────────────────────────  */
  "session.refuse.filterExcludes":
    "The selection filter excludes that {what} — it admits {admits}. FILTER Off clears it.",
  "block.refuse.openForEditing": "\"{name}\" is open for editing — close that tab first.",
  "text.echo.defaultHeight":
    "Default text height: {height}. A text style with a fixed height still wins.",
  "dimstyle.echo.varies": "\"{name}\" varies: {types}.",
  "dimstyle.echo.variesNothing":
    "\"{name}\" varies no type yet — every dimension uses its own values.",
  /* ⚠ TWO keys, not an `${axis === "vertical" ? "Y" : "X"}` hole followed by an
     appended clause: the axis letter is canonical, the sentence is not. */
  "dim.echo.ordinateX": "X ordinate = {value} (measured from the UCS origin as it was when this was placed).",
  "dim.echo.ordinateY": "Y ordinate = {value} (measured from the UCS origin as it was when this was placed).",
  /* ══ commands/draw3d — §16.10 solid primitives and editing ═══════════ */
  /* ── shared primitive prompts (prompts.ts and the primitives) ─────────  */
  "solid.prompt.baseCenter": "Specify base center point",
  "solid.prompt.center": "Specify center point",
  /* ⛔⛔ §16.10's BASE RADIUS/DIAMETER, and they were HARDCODED ENGLISH until
     2026-09-08 — built as `Specify ${[qualifier, "radius"].join(" ")}`, so
     CYLINDER, CONE and SPHERE prompted in English in every language. Found by
     drawing a sphere in a French build and reading the command line.
     ⚠⚠ Invisible to BOTH i18n instruments, for the reason this repository has
     already recorded once: a sentence ASSEMBLED FROM FRAGMENTS never appears in
     the census, and the echo guard reads the call's first token. A template
     literal is the shape neither can see.
     ⚠ Keyed per qualifier rather than composed, because composing a sentence
     from a noun and an adjective is a grammar assumption — French puts "de
     base" after the noun, and a language that inflects would need more. The
     pyramid keys next door already do it this way. */
  "solid.prompt.baseRadius": "Specify base radius",
  "solid.prompt.baseDiameter": "Specify base diameter",
  /* ⚠ The FRAME around a prompt that carries a default. `<default>` first and
     the "or" LAST, because the session appends the keyword list after this
     string. ⚠⚠ The ", or" was English in every language; the prompt and the
     default are substituted and stay canonical. */
  "solid.prompt.withDefault": "{prompt} <{fallback}>, or",
  "solid.prompt.height": "Specify height",
  "solid.prompt.heightOr": "Specify height, or",
  "solid.prompt.topRadius": "Specify top radius",
  "solid.prompt.baseCenterOr": "Specify base center point, or",
  "solid.prompt.firstCornerOr": "Specify first corner, or",
  "solid.prompt.otherCornerOr": "Specify other corner, or",
  "box.prompt.cornerOr": "Specify a corner, or",
  "box.prompt.length": "Specify length",
  "box.prompt.width": "Specify width",
  "solid.prompt.axisEndpoint": "Specify axis endpoint",
  "solid.refuse.axisIsCentre": "The axis endpoint is the base center — an axis needs a length.",
  "box.refuse.cornersAlike": "A box needs two corners that differ in both X and Y.",
  "wedge.refuse.cornersAlike": "A wedge needs two corners that differ in both X and Y.",
  "torus.prompt.radius": "Specify torus radius, center to tube center",
  "torus.prompt.tubeRadius": "Specify tube radius",
  "pyramid.prompt.sides": "Specify number of sides <4>",
  /* ⚠ TWO keys, not a `${circumscribed ? … : …}` hole: both words are
     adjectives and French inflects them (rule 1). */
  "pyramid.prompt.baseRadiusInscribed": "Specify base radius (inscribed)",
  "pyramid.prompt.baseRadiusCircumscribed": "Specify base radius (circumscribed)",

  /* ── 3D ALIGN / 3D MOVE (§16.11) ──────────────────────────────────────  */
  "align.refuse.nothingSelectable": "Nothing selectable in that selection.",
  "align.prompt.selectObjects": "Select objects to align",
  "align.prompt.sourcePoint": "Specify source point {nth}",
  "align.prompt.sourcePointOrEnter": "Specify source point {nth}, or Enter to align",
  "align.prompt.destinationPoint": "Specify destination point {nth}",
  "align.prompt.scaleToPoints": "Scale objects to the alignment points? <No>",
  "align.refuse.collinear":
    "Those three points are in a line, so they describe no plane and no unique placement.",
  "align.refuse.noMovement":
    "Those points describe no movement — a source and a destination span both need a length.",
  "align.echo.aligned.one": "Aligned to {count} point pair",
  "align.echo.aligned.other": "Aligned to {count} point pairs",
  "align.prompt.selectToMove": "Select objects to move",
  "align.prompt.basePoint": "Specify base point",
  "align.prompt.secondPoint": "Specify second point",
  /* ── BOOLEANS (§16.12) ────────────────────────────────────────────────  */
  /* ⚠⚠ THREE WHOLE SENTENCES per message, keyed by operation — not a `${VERB[op]
     .noun}` hole. "The union" / "The subtraction" carry their own article, and
     `unioned` / `subtracted` are past participles; both inflect, and a hole
     holding an inflecting word is rule 1. ⚠ `VERB[op].title` is NOT here: it is
     the UNDO LABEL, canonical by the ruling of 2026-08-21. */
  "boolean.echo.removedEverything.union": "The union removed everything — nothing is left.",
  "boolean.echo.removedEverything.subtract":
    "The subtraction removed everything — nothing is left.",
  "boolean.echo.removedEverything.intersect":
    "The intersection removed everything — nothing is left.",
  /* ⚠ No plural pair: every path here is guarded to at least two solids
     (`A union needs at least two solids`), so the singular is unreachable. */
  "boolean.echo.combined.union":
    "{count} solids unioned into one. Each is kept as the result's source and regenerates it when edited.",
  "boolean.echo.combined.subtract":
    "{count} solids subtracted into one. Each is kept as the result's source and regenerates it when edited.",
  "boolean.echo.combined.intersect":
    "{count} solids intersected into one. Each is kept as the result's source and regenerates it when edited.",
  "boolean.refuse.kernelUnavailable":
    "The geometry kernel could not be loaded, so booleans are unavailable.",
  "boolean.echo.nothingDone": "Nothing done: {reason}",
  "boolean.refuse.noOverlapSubtract":
    "Nothing to subtract: the solids do not overlap. Both are left as they were.",
  "boolean.refuse.noOverlapIntersect":
    "Nothing in common: the solids do not overlap. Both are left as they were.",
  "boolean.prompt.selectUnion": "Select solids to union",
  "boolean.refuse.unionNeedsTwo": "A union needs at least two solids.",
  "boolean.prompt.selectSubtractFrom": "Select solids to subtract FROM",
  "boolean.prompt.selectSubtract": "Select solids to subtract",
  "boolean.refuse.subtractFromItself": "A solid cannot be subtracted from itself.",
  "boolean.prompt.selectIntersect": "Select solids to intersect",
  "boolean.refuse.intersectNeedsTwo": "An intersection needs at least two solids.",
  /* ── FILLET on a SOLID (§16.13) ───────────────────────────────────────  */
  /* ⚠⚠ **`filletSolid.*`, NOT `fillet.*`, because `fillet.*` is already taken
     by the 2D corner command** — `fillet.prompt.radius` exists and means
     "Specify fillet radius" for a polyline corner. Two different commands, both
     correctly called FILLET, and the collision was a compile error only because
     an object literal cannot repeat a key. Had these lived in separate files it
     would have been a silent overwrite, and one command would have started
     speaking the other's sentences. */
  /* ⚠⚠ **THE REFUSALS ARE THIS COMMAND'S MAIN OUTPUT, NOT ITS ERROR PATH.**
     The geometry kernel's own note says so: *"It demos beautifully on a box and
     refuses on exactly the bodies people want to fillet. Ship it only if the
     refusal is honest and visible in the UI"* — and *"the refusal being VISIBLE
     is Draft's, and it is not something this package can check."*
     So each one names WHICH body and WHY, and where there is a number it states
     it. "The kernel said no" is not a sentence anyone can act on. */
  "filletSolid.prompt.selectSolid": "Select a solid to fillet",
  "filletSolid.prompt.radius": "Fillet radius",
  "filletSolid.refuse.needsOne": "Select one solid to fillet.",
  "filletSolid.refuse.isMesh":
    "This body is a mesh — its faces have no memory of the shapes that made it, so there are no edges to round. Fillet the solids it was built from instead.",
  /* ⚠ The kind is a PARENTHETICAL (`solidKindName`), not the subject after "A":
     it was the raw kind id there, so a tapered extrusion read "A extrusion…",
     in English in every language. */
  "filletSolid.refuse.notPrimitive":
    "This solid cannot be filleted yet ({kind}). Boxes, cylinders, cones, wedges, pyramids, revolutions and straight extrusions can.",
  /* ⚠ Distinct from `notPrimitive`'s "yet" on purpose: this one is never, and
     saying "yet" would promise a tier that is not coming. Distinct from
     `degenerate` too — that is a solid flattened to nothing, this is a solid
     that is smooth by nature. */
  "filletSolid.refuse.hasNoEdge":
    "This solid is smooth all over ({kind}) — it has no edges, so there is nothing for a fillet to round.",
  "filletSolid.refuse.unknownKind": "This solid cannot be filleted ({kind}).",
  "filletSolid.refuse.degenerate":
    "This solid has no size in at least one direction, so it has no edge to round.",
  "filletSolid.refuse.radiusNotPositive": "A fillet radius must be greater than zero.",
  /* ⚠ The LIMIT is quoted, because Draft computes it rather than asking the
     kernel — the whole reason for owning that calculation is to be able to say
     the number here. */
  "filletSolid.refuse.radiusTooLarge":
    "A radius of {asked} does not fit on this solid. The largest that does is {limit}.",
  /* ⚠⚠ The same refusal where Draft has NO limit to quote — a wedge, pyramid,
     extrusion or revolution, which the kernel measures and Draft does not, or a
     radius the kernel refused at Draft's own limit. Until 2026-10-20 those were
     said with the sentence above and nothing to put in it: "The largest that
     does is NaN." A sentence never quotes a number nobody computed. */
  "filletSolid.refuse.radiusDoesNotFit": "A radius of {asked} does not fit on this solid. Use a smaller radius.",
  "filletSolid.echo.done": "Filleted at radius {radius}.",
  /**
   * ⚠ §13.2: an approximation is REPORTED. Said BESIDE the result rather than
   * instead of it — the body is drawable and correct to look at, and what is
   * unverified is only the bound on how far its facets sit from the true
   * surface. It names the cause the drafter can act on, which is the radius.
   */
  "filletSolid.echo.approximate":
    "The rounded faces are approximate — they could not be built to the accuracy asked for. A larger radius meshes more finely.",
  /**
   * ⚠ OPEN rebuilt filleted solids an earlier build had saved out of place
   * (`rebuildOldFillets`). A NOTE, not an error — nothing was lost — and it ends
   * on the one thing to do, because the drawing now opens modified.
   */
  "filletSolid.echo.rebuiltOnOpen.one":
    "Rebuilt {count} filleted solid that an earlier version of Draft had saved out of place. Save the drawing to keep the repair.",
  "filletSolid.echo.rebuiltOnOpen.other":
    "Rebuilt {count} filleted solids that an earlier version of Draft had saved out of place. Save the drawing to keep the repair.",
  /**
   * ⚠ OPEN rebuilt solids an earlier build had stood UPRIGHT from an outline on
   * a tilted plane (`rebuildOldProfileSolids`). A note, as the fillet one is.
   */
  "profileSolid.echo.rebuiltOnOpen.one":
    "Rebuilt {count} solid that an earlier version of Draft had stood upright instead of on the tilted plane its outline was drawn on. Save the drawing to keep the repair.",
  "profileSolid.echo.rebuiltOnOpen.other":
    "Rebuilt {count} solids that an earlier version of Draft had stood upright instead of on the tilted plane their outlines were drawn on. Save the drawing to keep the repair.",
  /**
   * ⚠ OPEN rebuilt REVOLVEs an earlier build had flipped end for end along their
   * axis, and the fillets made on them (`rebuildOldFlippedRevolves`).
   */
  "revolve.echo.rebuiltOnOpen.one":
    "Rebuilt {count} revolved solid that an earlier version of Draft had flipped end for end along its axis. Save the drawing to keep the repair.",
  "revolve.echo.rebuiltOnOpen.other":
    "Rebuilt {count} revolved solids that an earlier version of Draft had flipped end for end along their axes. Save the drawing to keep the repair.",

  /* ── CHAMFER on a SOLID (§16.13) ──────────────────────────────────────  */
  /* ⚠ `chamferSolid.*`, NOT `chamfer.*`, for `filletSolid.*`'s reason: the 2D
     corner command owns `chamfer.*`. The refusals are mapped from the kernel's
     keys in `engine/scene/chamfer.ts` and are never its keys raw. `Next`, `OK`
     and `Loop` are canonical keywords and stay untranslated in every language. */
  "chamferSolid.prompt.edge": "Select an edge of a solid",
  "chamferSolid.prompt.surface": "Enter surface selection option <OK>",
  "chamferSolid.validate.surface": "Enter Next to outline the other surface, or OK to keep this one.",
  "chamferSolid.prompt.baseDistance": "Specify base surface chamfer distance",
  "chamferSolid.prompt.baseDistanceDefault": "Specify base surface chamfer distance <{distance}>",
  "chamferSolid.prompt.otherDistance": "Specify other surface chamfer distance",
  "chamferSolid.prompt.otherDistanceDefault": "Specify other surface chamfer distance <{distance}>",
  "chamferSolid.prompt.edges": "Select an edge or",
  "chamferSolid.echo.alreadyChosen": "That edge is already selected.",
  "chamferSolid.echo.done.one": "{count} edge chamfered: {dBase} on the base surface, {dOther} on the other.",
  "chamferSolid.echo.done.other": "{count} edges chamfered: {dBase} on the base surface, {dOther} on the other.",
  "chamferSolid.refuse.noEdgeThere":
    "No edge of a solid there. Click on an edge in the 3D pane, or type a point on one.",
  "chamferSolid.refuse.corner":
    "That point is on a corner, where several edges meet. Pick the edge away from its ends.",
  "chamferSolid.refuse.isMesh":
    "This body is a mesh — its faces have no memory of the shapes that made it, so its edges cannot be chamfered. Chamfer the solids it was built from instead.",
  /* ⚠ The kind is a PARENTHETICAL, for `filletSolid.refuse.notPrimitive`'s reason. */
  "chamferSolid.refuse.hasNoEdge":
    "This solid is smooth all over ({kind}) — it has no edges, so there is nothing for a chamfer to bevel.",
  /* ⚠ Two lists of what CAN, chosen by what the installed geometry kernel does
     (`chamferRefusalMessage`): the public kernel bevels round edges, and the one
     pinned before it did not. `notPrimitiveFlatOnly` goes when that pin does. */
  "chamferSolid.refuse.notPrimitive":
    "This solid cannot be chamfered yet ({kind}). Boxes, wedges, pyramids, cylinders, cones, revolved solids and straight extrusions with a convex profile can.",
  "chamferSolid.refuse.notPrimitiveFlatOnly":
    "This solid cannot be chamfered yet ({kind}). Boxes, wedges, pyramids and straight extrusions with a convex profile can.",
  "chamferSolid.refuse.unknownKind": "This solid cannot be chamfered ({kind}).",
  "chamferSolid.refuse.concave":
    "This extrusion's profile turns inward at a corner. A chamfer there would add material rather than remove it, which is not built yet — only convex profiles can be chamfered.",
  "chamferSolid.refuse.concaveRim":
    "That rim is an inside corner of the revolved section. A chamfer there would add material rather than remove it, which is not built yet — pick a rim on an outside corner.",
  "chamferSolid.refuse.edgeNotOnBase":
    "That edge does not border the base surface. Every chamfered edge must lie on the surface the base distance is measured across.",
  "chamferSolid.refuse.noEdge": "No edge is selected to chamfer.",
  "chamferSolid.refuse.tooLarge":
    "A chamfer of {dBase} on the base surface and {dOther} on the other would cut a whole face away. Use smaller distances.",
  /* ⚠ Said at the BASE prompt, before the other distance exists — so it quotes
     only the number the drafter has typed. */
  "chamferSolid.refuse.baseTooLarge":
    "A base surface distance of {dBase} would cut a whole face away. Use a smaller distance.",
  "chamferSolid.refuse.distanceNotPositive": "A chamfer distance must be greater than zero.",
  /* ⚠ A chamfer FOLLOWS its source (2026-10-20) — except where its edge names
     could mean other edges. The regenerate cannot speak (it runs inside the
     edit), so SOURCE says it of a chamfer with no record when it opens one, and
     SOURCECLOSE says it of an edit the chamfer did not follow. NOTES, not
     errors: nothing was lost, and each ends on the one thing to do. */
  "chamferSolid.echo.sourceUnrecorded":
    "This chamfer was made by an earlier version of Draft, which did not record its source's faces, so it keeps its shape when the source is edited. Chamfer the solid again to make one that follows it.",
  "chamferSolid.echo.facesChanged":
    "The chamfer did not follow: the edit changed which faces its source has, so its chamfered edges cannot be told from new ones. Its body is kept as it was — chamfer the edited solid again.",
  "chamferSolid.echo.notRebuilt": "The chamfer did not follow the edit, and its body is kept as it was: {reason}",

  /* ── SLICE / SECTION (§16.12) ─────────────────────────────────────────  */
  /* ⚠⚠ THREE agreements in one sentence — the noun, the VERB (`was`/`were`) and
     the PRONOUN (`it`/`them`) — all chosen by hand in TypeScript. A count with a
     suffix cannot express that; each pair carries the WHOLE clause. */
  "slice.echo.missed.one": "{count} solid was left alone — the plane misses it.",
  "slice.echo.missed.other": "{count} solids were left alone — the plane misses them.",
  "slice.echo.emptied.one":
    "{count} solid was left alone — the kept side of the plane holds none of it.",
  "slice.echo.emptied.other":
    "{count} solids were left alone — the kept side of the plane holds none of them.",
  /* ⚠ FOUR keys: the count is a pair and the "both halves" clause is optional,
     and rule 3 says an optional part is a key rather than punctuation appended
     in TypeScript. */
  "slice.echo.sliced.one":
    "{count} solid sliced. Each is kept as the result's source and re-cuts when it changes.",
  "slice.echo.sliced.other":
    "{count} solids sliced. Each is kept as the result's source and re-cuts when it changes.",
  "slice.echo.slicedBoth.one":
    "{count} solid sliced into both halves. Each is kept as the result's source and re-cuts when it changes.",
  "slice.echo.slicedBoth.other":
    "{count} solids sliced into both halves. Each is kept as the result's source and re-cuts when it changes.",
  "slice.prompt.firstPoint": "Specify first point of the cutting plane, or",
  "slice.prompt.level": "Specify the level to cut at <{current}>",
  "slice.prompt.secondPoint": "Specify second point of the cutting plane",
  "slice.refuse.samePoints": "The two points are the same — a cutting plane needs a direction.",
  "slice.prompt.selectSolids": "Select solids to slice",
  "slice.prompt.sideToKeep": "Specify a point on the side to keep, or",
  "slice.refuse.kernelUnavailable":
    "The geometry kernel could not be loaded, so SLICE is unavailable.",
  "slice.echo.nothingSliced": "Nothing sliced: {reason}",
  /* ⚠ SIX commands echoed their own copy of this — boolean, cut, extrude,
     interfere, revolve and sweep. One key, because six copies of one sentence
     is how one of them ends up saying something different. */
  "solid.echo.skipped.one": "Skipped {count} object: {why}",
  "solid.echo.skipped.other": "Skipped {count} objects: {why}",
  "section.prompt.selectSolids": "Select solids to section",
  "section.refuse.kernelUnavailable":
    "The geometry kernel could not be loaded, so SECTION is unavailable.",
  "section.echo.notReaching.one": "{count} solid does not reach that level.",
  "section.echo.notReaching.other": "{count} solids do not reach that level.",
  "section.refuse.nothingAtLevel": "Nothing to section at that level.",
  "section.echo.drawn.one":
    "{count} outline at {level}. The solids are untouched, and the outlines are a snapshot — they do not follow the model.",
  "section.echo.drawn.other":
    "{count} outlines at {level}. The solids are untouched, and the outlines are a snapshot — they do not follow the model.",
  /* ── 3DROTATE (§16.11) ────────────────────────────────────────────────  */
  /* ⚠ The axis label carries its own article and is the object of a preposition
     — rule 1's prescribed shape, so a hole is safe here. {named} is X/Y/Z. */
  "rotate3d.use.namedAxis": "the {named} axis",
  "rotate3d.use.theAxis": "the axis",
  "rotate3d.prompt.axisPointOr": "Specify a point on the axis, or",
  "rotate3d.prompt.pointOnNamedAxis": "Specify a point the {named} axis passes through",
  "rotate3d.prompt.secondAxisPoint": "Specify the second point on the axis",
  "rotate3d.refuse.samePoints": "The two points are the same — an axis needs a direction.",
  "rotate3d.prompt.selectObjects": "Select objects to rotate",
  "rotate3d.prompt.angle": "Specify rotation angle",
  "rotate3d.refuse.zeroRotation": "A rotation of zero changes nothing.",
  "rotate3d.echo.turned.one": "{count} object turned about {axis}.",
  "rotate3d.echo.turned.other": "{count} objects turned about {axis}.",

  /* ── SOLIDEDIT (§16.13) ───────────────────────────────────────────────  */
  "solidEdit.echo.nothingChanged": "Nothing changed.",
  "solidEdit.prompt.faceOption": "Enter a face editing option",
  "solidEdit.prompt.offsetDistance": "Specify the offset distance, or negative to offset inward",
  "solidEdit.prompt.pullDistance": "Specify distance to pull the face out, or negative to press in",
  "solidEdit.prompt.basePoint": "Specify base point",
  "solidEdit.prompt.secondPoint": "Specify second point",
  "solidEdit.refuse.samePoints": "Those two points are the same — that is a move of nothing.",
  "solidEdit.prompt.angle": "Specify rotation angle",
  "solidEdit.refuse.zeroRotation": "A rotation of zero changes nothing.",
  "solidEdit.echo.faceTurned": "Face turned about {axis}.",

  /* ── FLATSHOT (§16.14) ────────────────────────────────────────────────  */
  "flatshot.prompt.presetView": "Preset view to project from",
  "flatshot.prompt.insertionPoint": "Specify insertion point for the projection, or",
  "flatshot.refuse.empty": "The projection came out empty.",
  "flatshot.refuse.noBlock": "Could not define the projection block.",
  "flatshot.echo.made":
    "{visible} visible and {hidden} obscured edges from the {view} view, as block \"{name}\". It is a SNAPSHOT — it does not follow the model.",

  /* ── INTERFERE (§16.12) ───────────────────────────────────────────────  */
  "interfere.use.clashSnapshot":
    "an interference solid from an earlier check, which lies inside both bodies it came from.",
  "interfere.prompt.firstSet": "Select the first set of solids",
  "interfere.prompt.secondSet":
    "Select the second set of solids, or Enter to check the first against itself",
  "interfere.refuse.needsTwo": "A clash check needs at least two solids.",
  "interfere.refuse.kernelUnavailable":
    "The geometry kernel could not be loaded, so INTERFERE is unavailable.",
  "interfere.echo.nothingChecked": "Nothing checked: {reason}",
  /* ⚠ Two forms rather than a `${pairs}` fragment built in TypeScript — one
     counts a set against another, the other counts a single set. */
  "interfere.use.against": "{first} against {second}",
  "interfere.use.solids": "{count} solids",
  "interfere.echo.none": "No interference. {pairs} checked, nothing overlaps.",
  "interfere.echo.pair": "{a} × {b} — {volume} cubic units",
  "interfere.echo.found.one": "{count} interference found among {pairs}.",
  "interfere.echo.found.other": "{count} interferences found among {pairs}.",
  "interfere.prompt.createSolids": "Create interference solids? <No>",
  "interfere.echo.drawn.one":
    "{count} interference solid drawn on layer {layer}. They are a snapshot — nothing else was changed.",
  "interfere.echo.drawn.other":
    "{count} interference solids drawn on layer {layer}. They are a snapshot — nothing else was changed.",
  /* ── shared PROFILE / PATH vocabulary (extrude, sweep, revolve, loft) ─  */
  /* ⚠ Keyed ONCE and reused. Four commands each carried their own copy of these
     sentences, which is how one of them ends up saying something different. */
  "profile.refuse.degenerate": "degenerate — it encloses no area.",
  "profile.refuse.outlineDegenerate": "That outline is degenerate — it encloses no area.",
  "profile.echo.retainOn": "Retain on — a visible copy of each profile is kept.",
  "profile.echo.retainOff": "Retain off — each profile is kept as the solid's hidden source.",
  "profile.use.copyKept": "A visible copy of each profile was kept.",
  "profile.use.sourceKept":
    "Each profile is kept as the solid's source and regenerates it when edited.",
  "profile.refuse.thatIs": "That is {why}",
  "path.refuse.noObject": "No object at that point. Pick a line, arc, polyline or circle.",
  "path.refuse.tooShort": "That object is too short to be a path.",
  /* ⚠ The note list is VARIABLE length, so its separator and its brackets are
     keys — the same reason `amdr.list.separator` exists. */
  "solid.note.separator": ", ",
  "solid.note.profileRetained": "profile retained",
  "solid.note.profilesRetained": "profiles retained",
  "solid.note.alignmentOff": "alignment off",
  "solid.note.basePointSet": "base point set",
  "solid.note.taper": "taper {degrees}°",
  "solid.note.scale": "scale {factor}",
  "solid.note.twist": "twist {degrees}°",

  /* ── EXTRUDE (§16.10) ─────────────────────────────────────────────────  */
  "extrude.prompt.directionStart": "Specify start point of direction",
  "extrude.prompt.directionEnd": "Specify end point of direction",
  "extrude.refuse.directionInPlane":
    "That direction lies in the construction plane, so it sweeps no volume. Give the second point a height — `10,0,6` — or use a plain height.",
  "extrude.prompt.pathPoint": "Select a point on the extrusion path",
  "extrude.refuse.pathIsProfile":
    "That is one of the profiles being extruded — a path has to be a different object.",
  "extrude.prompt.selectProfiles": "Select closed profiles to extrude",
  "extrude.refuse.nothingToExtrude":
    "Nothing to extrude. EXTRUDE needs a closed profile — a circle, or a closed polyline.",
  "extrude.prompt.height": "Specify height of extrusion, or",
  "extrude.prompt.heightWithNotes": "Specify height of extrusion ({notes}), or",
  "extrude.echo.alongPath.one":
    "{count} solid created along the path. Extruding along a path IS a sweep, so that is what these are — the path stays visible and they follow it.",
  "extrude.echo.alongPath.other":
    "{count} solids created along the path. Extruding along a path IS a sweep, so that is what these are — the path stays visible and they follow it.",
  "extrude.prompt.taper": "Specify the taper angle <0>",
  "extrude.refuse.taperTooSteep":
    "A taper has to be less than 90° — at 90° the section closes at once.",
  "extrude.echo.skippedTaper.one":
    "{count} profile was skipped: a taper of {degrees}° closes the section before it reaches a height of {height}.",
  "extrude.echo.skippedTaper.other":
    "{count} profiles were skipped: a taper of {degrees}° closes the section before it reaches a height of {height}.",
  "extrude.echo.createdKept.one": "{count} solid created. {note}",
  "extrude.echo.createdKept.other": "{count} solids created. {note}",

  /* ── SWEEP (§16.10) ───────────────────────────────────────────────────  */
  "sweep.prompt.selectProfiles": "Select closed profiles to sweep",
  "sweep.refuse.nothingToSweep":
    "Nothing to sweep. SWEEP needs a closed profile — a circle, or a closed polyline.",
  "sweep.prompt.pathPoint": "Select a point on the sweep path",
  "sweep.prompt.pathPointWithNotes": "Select a point on the sweep path ({notes})",
  "sweep.echo.alignmentOn": "Alignment on — the profile turns perpendicular to the path.",
  "sweep.echo.alignmentOff": "Alignment off — the profile keeps the orientation it was drawn in.",
  "sweep.prompt.basePoint": "Specify the base point on the profile",
  "sweep.echo.basePointSet": "Base point set — that point of the profile rides the path.",
  "sweep.prompt.scale": "Specify the scale factor at the end of the path <1>",
  "sweep.validate.scalePositive": "A scale factor has to be greater than zero.",
  "sweep.echo.scaleSet": "Scale {factor} — the section tapers to that factor along the path.",
  "sweep.prompt.twist": "Specify the twist angle along the path <0>",
  "sweep.echo.twistSet":
    "Twist {degrees}° from the start of the path to its end.",
  "sweep.refuse.pathIsProfile":
    "That is one of the profiles being swept — a path has to be a different object.",
  "sweep.echo.created.one":
    "{count} solid created. The path stays visible and the solid follows it when it is edited.",
  "sweep.echo.created.other":
    "{count} solids created. The path stays visible and the solid follows it when it is edited.",
  "sweep.echo.createdKept.one":
    "{count} solid created. A visible copy of each profile was kept. The path stays visible and the solid follows it when it is edited.",
  "sweep.echo.createdKept.other":
    "{count} solids created. A visible copy of each profile was kept. The path stays visible and the solid follows it when it is edited.",
  /* ── SUBOBJECTS: face / edge / vertex (§16.13) ────────────────────────  */
  /* ⚠ `KIND_LABEL` stays canonical — it feeds the UNDO LABEL
     (`Rotate ${KIND_LABEL[kind]}`), which is written into the version log. No
     display nouns are needed beside it: the sentences that mention a subobject
     are keyed per kind below, so the noun never has to be substituted. */
  /* ⚠⚠ THREE keys, because the old form CAPITALISED a substituted noun to start
     a sentence — `${what.charAt(0).toUpperCase()}${what.slice(1)}`. Capitalising
     a translated word in TypeScript assumes the target language capitalises the
     same way and that the noun even starts the sentence there. */
  /* ⚠ SOLIDEDIT's move echo, keyed PER KIND for the reason the note above gives:
     it used to capitalise `KIND_LABEL`'s noun in TypeScript to start a sentence. */
  "solidEdit.echo.movedFace": "Face moved.",
  "solidEdit.echo.movedEdge": "Edge moved.",
  "solidEdit.echo.movedVertex": "Vertex moved.",
  "threeDRotate.echo.turnedFace": "Face turned about the gizmo's {axis} axis.",
  "threeDRotate.echo.turnedEdge": "Edge turned about the gizmo's {axis} axis.",
  "threeDRotate.echo.turnedVertex": "Vertex turned about the gizmo's {axis} axis.",
  /* ⚠ The frame note is appended to a prompt, so it is a key rather than a
     fragment concatenated in TypeScript (rule 3). */
  "threeDRotate.note.face": " — Z is the face's own normal",
  "threeDRotate.note.edge": " — X runs along the edge",
  "threeDRotate.note.vertex": " — world axes, since a vertex has no direction of its own",
  "threeDRotate.prompt.selectObjects": "Select objects to rotate",
  "threeDRotate.refuse.noExtent": "That selection has no extent to turn about.",
  "threeDRotate.echo.turned.one": "{count} object turned about the gizmo's {axis} axis.",
  "threeDRotate.echo.turned.other": "{count} objects turned about the gizmo's {axis} axis.",
  "threeDRotate.prompt.pickAxis": "Pick a rotation axis{note}",
  "threeDRotate.prompt.angle": "Specify rotation angle",
  "threeDRotate.refuse.zeroRotation": "A rotation of zero changes nothing.",
  "threeDRotate.refuse.vertexOnOwnAxis":
    "A vertex turned about an axis through itself does not move. Sub-select a face or an edge, or use ROTATE3D on the whole body.",
  "threeDRotate.echo.nothingChanged": "Nothing changed.",

  /* ── SEVER warning (§16.9) ────────────────────────────────────────────  */
  /* ⚠⚠ The primitive kind sat after an ARTICLE — `Editing a ${kind}` — which
     French cannot agree. It is a PARENTHETICAL now, which is the shape
     ruled for exactly this case in `engine/scene/boolean.ts`. Two keys, because
     what stops driving it differs by kind. */
  "subobject.warn.severProfile":
    "This edit SEVERS the parametric history ({kind}) — it becomes a mesh, and its profile stops driving it.",
  "subobject.warn.severParameters":
    "This edit SEVERS the parametric history ({kind}) — it becomes a mesh, and its parameters stop driving it.",
  "subobject.echo.severWarnOff":
    "Subobject edits will sever without asking. SEVERWARN 1 restores the warning.",
  "subobject.echo.facePulled": "Face pulled out {distance}.",
  "subobject.echo.facePressed": "Face pressed in {distance}.",

  /* ── PRESSPULL (§16.10) ───────────────────────────────────────────────  */
  /* ⚠ Same parenthetical rule: the subobject kind was after an article. */
  "pressPull.refuse.noNormal":
    "That has no normal to press along ({kind}) — SOLIDEDIT moves one. Press Escape and clear the sub-selection to press a whole solid.",
  "pressPull.prompt.pickArea": "Pick inside an area to extrude, or a closed outline or a solid",
  "pressPull.echo.nothingChanged": "Nothing changed.",
  "pressPull.prompt.pullFace": "Specify distance to pull the face out, or negative to press in",
  "pressPull.prompt.pullDistance": "Specify distance to pull out, or negative to press in",
  "pressPull.refuse.cannotPress": "Cannot press that: {reason}",
  "pressPull.echo.facePulled": "Face pulled out.",
  "pressPull.echo.facePressed": "Face pressed in.",
  "pressPull.prompt.height": "Specify height of extrusion",
  "pressPull.echo.regionMade":
    "Solid created from the area around that point. Its boundary is not an object, so it REMEMBERS the click and finds the area again — move a wall and the massing follows.",
  "pressPull.echo.outlineMade":
    "Solid created. The outline is kept as its source and regenerates it when edited — press or pull the solid again to change its height.",
  "sourceEdit.echo.closed": "Source edit closed.",

  /* ── SOURCEEDIT (§16.9) ───────────────────────────────────────────────  */
  "sourceEdit.prompt.selectObject": "Select an object to edit the geometry it was made from",
  "sourceEdit.refuse.nothingThere": "Nothing at that point.",
  "sourceEdit.refuse.fromArea":
    "That solid was made from an AREA rather than from an object, so there is no hidden source to open. Edit the walls around it directly — they are ordinary drawing content, and the massing follows them.",
  /* ⚠ TWO keys, not a nested ternary with the entity type in subject position. */
  "sourceEdit.refuse.primitive":
    "That solid is a primitive — its shape is its own parameters. Nothing to edit.",
  "sourceEdit.refuse.notFromObject":
    "That was not made from another object ({what}). Nothing to edit.",
  "sourceEdit.echo.open.one":
    "{count} source object open for editing. Edit them and the solid follows; type SOURCECLOSE when done.",
  "sourceEdit.echo.open.other":
    "{count} source objects open for editing. Edit them and the solid follows; type SOURCECLOSE when done.",

  /* ── REVOLVE / LOFT (§16.10) ──────────────────────────────────────────  */
  "revolve.prompt.axisStart": "Specify axis start point",
  "revolve.prompt.axisStartRetained": "Specify axis start point (profiles retained)",
  "revolve.echo.created.one": "{count} solid created. {note}",
  "revolve.echo.created.other": "{count} solids created. {note}",
  "revolve.refuse.inPlane":
    "A profile drawn in the XY plane cannot be revolved about Z — it would sweep within its own plane. Use an axis IN the plane.",
  "revolve.prompt.axisEnd": "Specify axis end point",
  "revolve.refuse.samePoints": "The two axis points are the same — an axis needs a direction.",
  "revolve.prompt.selectProfiles": "Select closed profiles to revolve",
  "revolve.refuse.nothingToRevolve":
    "Nothing to revolve. REVOLVE needs a closed profile — a circle, or a closed polyline.",
  "revolve.echo.crossed.one":
    "1 profile crosses the axis and was skipped — a body revolved through its own axis is self-intersecting.",
  "revolve.echo.crossed.other":
    "{count} profiles cross the axis and were skipped — a body revolved through its own axis is self-intersecting.",
  "loft.prompt.section": "Select cross-section {nth} in order{suffix}",
  "loft.prompt.sectionOrEnter": "Select cross-section {nth} in order, or Enter to loft{suffix}",
  "loft.use.sectionsRetained": " (sections retained)",
  "loft.echo.retainOn": "Retain on — a visible copy of each cross-section is kept.",
  "loft.echo.retainOff": "Retain off — each cross-section is kept as the solid's hidden source.",
  "loft.refuse.noObject": "No object at that point. Pick a closed outline — a circle, or a closed polyline.",
  "loft.refuse.alreadyInStack": "That cross-section is already in the stack.",
  "loft.echo.sectionAt": "Cross-section {nth} at elevation {elevation}.",
  "loft.echo.nothingLofted": "Nothing lofted: {reason}",
  "loft.echo.created.one":
    "Solid created through {count} cross-section. Each is kept as the solid's source and regenerates it when edited.",
  "loft.echo.created.other":
    "Solid created through {count} cross-sections. Each is kept as the solid's source and regenerates it when edited.",
  "loft.echo.createdKept.one":
    "Solid created through {count} cross-section. A visible copy of each was kept.",
  "loft.echo.createdKept.other":
    "Solid created through {count} cross-sections. A visible copy of each was kept.",
  /* ── the COMMAND LINE's own replies (a THIRD echo channel) ────────────  */
  /* ⚠⚠ These reach the drafter through `appendLog` / `appendLogLines`, NOT
     `ctx.echo` — so `echoInventory` cannot see them by construction, and
     `submitLine.ts` was on no inventory at all while holding the single
     most-seen message in the program. Found by DRIVING, not by a detector. */
  "commandLine.refuse.unknownCommand": "Unknown command \"{command}\".",
  "commandLine.refuse.badFormula": "Cannot work out \"{formula}\".",
  "commandLine.formula.result": "= {value}",
  "macro.refuse.alreadyRunning": "A macro is already running. ESC stops it.",
  "macro.echo.stopped": "Macro \"{name}\" stopped after {played} of {lines}.",
  "macro.echo.finished": "Macro \"{name}\" finished — {lines}.",
  /* ── SHARED echo sentences — several commands say each of these ───────  */
  "echo.nothingThere": "Nothing there.",
  "echo.lockedLayer": "That object is on a locked layer.",
  "echo.nothingToDo": "Nothing to do.",
  /* ── FILLET / CHAMFER echoes ──────────────────────────────────────────  */
  /* ⚠ `rounded` and `roundedSkipped` are TWO tPlural pairs, not one with an */
  /*   optional tail: the comma and the space before "{skipped}" are        */
  /*   punctuation and belong to the language (rule 3 in `t.ts`).           */
  "fillet.echo.circleFirst": "A circle cannot be filleted directly — BREAK it into an arc first.",
  "fillet.echo.joined": "Joined into one object ({type}).",
  "fillet.echo.notAllMeet.one": "Those pieces do not all meet, so the corner is {count} object.",
  "fillet.echo.notAllMeet.other": "Those pieces do not all meet, so the corner is {count} objects.",
  "fillet.echo.needPolyline": "The Polyline option needs a polyline ({type}).",
  "fillet.echo.radiusFirst": "Set a radius greater than zero before rounding a polyline.",
  "fillet.echo.noRoom": "No corner has room for a radius of {radius}. Try a smaller one.",
  "fillet.echo.rounded.one": "{count} corner rounded.",
  "fillet.echo.rounded.other": "{count} corners rounded.",
  "fillet.echo.roundedSkipped.one": "{count} corner rounded, {skipped} skipped for want of room.",
  "fillet.echo.roundedSkipped.other": "{count} corners rounded, {skipped} skipped for want of room.",
  "fillet.echo.arcNeedsRadius": "A fillet against an arc needs a radius greater than zero.",
  "fillet.echo.noTangent": "No fillet of radius {radius} is tangent to both — try a larger radius, or pick nearer the corner you mean.",
  "fillet.echo.beyondArc": "That fillet touches the arc's circle beyond the arc itself.",
  "fillet.echo.settings": "Current settings: Radius = {radius}, Trim = {mode}",
  "fillet.echo.radiusZero": "Radius 0 — corners will be cleaned rather than rounded.",
  "fillet.echo.radiusSet": "Radius set to {radius}.",
  "corner.echo.trimMode": "Trim mode: {mode}.{hint}",
  "chamfer.echo.settings": "Current settings: Dist1 = {d1}, Dist2 = {d2}, Trim = {mode}",
  "chamfer.echo.distancesSet": "Distances set to {d1} and {d2}.",
  /* ── FILLET / CHAMFER message TABLES ──────────────────────────────────  */
  /* ⚠ Four lookup tables of English, in two files — `filletMessage` lives  */
  /*   in `engine/geometry/fillet.ts`, the rest in the command. Tables of   */
  /*   prose are the shape that drifts, so they are keyed together.         */
  /* ⚠⚠ `corner.mode.*` is DISPLAY only: `cornerMode` itself stays          */
  /*   "none"/"trim"/"join" — it is the stored token.                       */
  /**
   * ⚠⚠ It says what these DO take, not what they refuse. The old sentence —
   * "straight segments only" — was true when written and became false when arcs
   * were made filletable, so a drafter who picked a spline was told they could
   * not fillet two arcs either, when they can.
   *
   * ⚠ CHECKED against the code rather than transcribed: filletCommands.ts:127
   * accepts `isFilletable(hit) || hit.type === "arc"`, and isFilletable is
   * `e.type === "line"`. Lines and arcs. The polyline in that file is what the
   * result may be MERGED into, not something a drafter can pick.
   */
  "fillet.fail.notLines": "Fillet and chamfer work on lines and arcs.",
  "fillet.fail.parallel": "Those lines are parallel.",
  "fillet.fail.collinear": "Those segments lie on the same line — there is no corner.",
  "fillet.fail.noCorner": "Those lines have no intersection to work from.",
  "fillet.fail.tooLarge": "The radius or distance is too large for those segments.",
  "fillet.fail.degenerate": "One of those segments is degenerate.",
  "chamfer.fail.noCorner": "Those two do not cross, so there is no corner to chamfer.",
  "chamfer.fail.tooLarge": "That distance is longer than one of them has to give past the corner.",
  "chamfer.fail.degenerate": "One of those is degenerate, or the chamfer has no length.",
  "chamfer.fail.offArc": "They cross outside the arc itself — the corner is not on it.",
  "corner.mode.none": "No trim",
  "corner.mode.trim": "Trim",
  "corner.mode.join": "Join",
  "corner.hint.join": " The originals are trimmed, then merged with the new corner into one object.",
  "fillet.prompt.polyline": "Select the polyline to round",
  "fillet.prompt.radius": "Specify fillet radius",
  "fillet.validate.radius": "The radius cannot be negative.",
  "chamfer.prompt.dist1": "Specify first chamfer distance",
  "chamfer.prompt.dist2": "Specify second chamfer distance <{distance}>",
  "chamfer.validate.distance": "The distance cannot be negative.",
  "qselect.prompt.select": "Select objects to match",
  /* ⚠⚠ NEITHER writes its own [Type/Layer/…] list any more. QSELECT rendered */
  /*   it TWICE — "…property? [A/B/C] [A/B/C] :" — because the prompt wrote   */
  /*   the list and `session.ts` appends it from `keywords`. That is the      */
  /*   defect `promptKeywordSweep` exists for, third instance, and the gate   */
  /*   could not see it: the prompt is a TERNARY, not a literal.              */
  "qselect.prompt.which": "Select by which property?",
  "qselect.prompt.another": "Add another property, or Enter to select",
  "qselect.prompt.type": "Enter the object type [{types}]",
  "qselect.prompt.layer": "Enter the layer name [{layers}]",
  "qselect.prompt.colorValue": "Enter the color as stored, or ByLayer",
  "qselect.prompt.linetypeValue": "Enter the linetype as stored, or ByLayer",
  /* ── PROMPTS: modify/transform and modify/curveEdit ───────────────────  */
  /* ⚠ `mirror.prompt.erase` ends in a QUESTION MARK, and French puts a     */
  /*   space before one — the same rule as the colon and the semicolon.     */
  "rotate.prompt.angle": "Specify rotation angle or",
  "rotate.prompt.refFirst": "Specify reference angle — first point",
  "rotate.prompt.newAngle": "Specify the new angle",
  "scale.prompt.factor": "Specify scale factor or",
  "scale.prompt.refFirst": "Specify reference length — first point",
  "scale.prompt.refSecond": "Specify reference length — second point",
  "scale.prompt.newLength": "Specify the new length",
  "mirror.prompt.first": "Specify first point of mirror line",
  "mirror.prompt.second": "Specify second point of mirror line",
  "mirror.prompt.erase": "Erase source objects?",
  /* ── PROMPTS PASSED AS ARGUMENTS ──────────────────────────────────────  */
  /* ⚠⚠ These were invisible to the inventory for a day: it detected        */
  /*   `prompt:` and these are positional arguments to a helper. BREAK and   */
  /*   LENGTHEN asked in English after their file was marked done, and       */
  /*   DRIVING the app found it — no test did.                              */
  "trim.prompt.selectCutting": "Select objects to trim (hold Shift to extend instead)",
  "trim.prompt.selectOne": "Select object to trim or",
  "extend.prompt.selectBoundary": "Select objects to extend",
  "extend.prompt.selectOne": "Select object to extend or",
  "offset.prompt.selectOne": "Select object to offset or",
  "fillet.prompt.first": "Select first object or",
  "fillet.prompt.second": "Select second object",
  "fillet.validate.two": "Pick two different objects.",
  "chamfer.prompt.first": "Select first line or",
  "chamfer.prompt.second": "Select second line",
  "chamfer.validate.two": "Pick two different lines.",
  "stretch.prompt.select": "Select objects to stretch with a CROSSING window",
  /* ⚠⚠ `groups.` not `group.` — `group.<Category>.<slug>` is the RIBBON      */
  /*   CAPTION namespace, and `shellText.test.ts` checks it BOTH ways, so a   */
  /*   command prompt filed under `group.` reads as a caption key naming no   */
  /*   group. Its own guard caught this within a minute of the collision.     */
  "groups.prompt.dissolve": "Select objects in the group to dissolve",
  "groups.prompt.edit": "Select objects in the group to edit",
  "spline.validate.twoPoints": "Pick at least two points before setting a tangent.",
  "xline.validate.pickLine": "Pick a line or another construction line.",
  "break.prompt.select": "Select the object to break",
  "lengthen.prompt.select": "Select the object to lengthen",
  "break.prompt.first": "Specify the first break point",
  "break.prompt.second": "Specify the second break point <Enter to break at the first, with no gap>, or",
  "join.prompt.select": "Select curves to join",
  "lengthen.prompt.option": "Enter an option <Total>, or",
  "lengthen.prompt.delta": "Enter the length to add (negative shortens)",
  "lengthen.prompt.percent": "Enter the percentage of the current length <100>",
  "lengthen.prompt.total": "Enter the total length <{length}>",
  "lengthen.prompt.pickEnd": "Pick the end to change",
  /* ── FILTER, REWORDED so the noun stops governing the sentence ────────  */
  /* ⚠⚠ Ruled 2026-08-21. The English was `Enter ${label}s to               */
  /*   admit` — the placeholder was the grammatical SUBJECT, so French had   */
  /*   to agree the article and the participle with whatever it held:        */
  /*   "les calques … séparés" against "les couleurs … séparées". One        */
  /*   sentence with a hole cannot carry that.                               */
  /*                                                                        */
  /*   Reworded, `{label}` is the object of a PREPOSITION and "values" is    */
  /*   the head noun, so agreement is fixed by the sentence rather than by   */
  /*   the substitution — in every gendered language, not just this one.     */
  /* ⚠ TWO keys rather than an optional `<{default}>`: the angle brackets    */
  /*   and the space around them are PUNCTUATION and belong to the language, */
  /*   not baked into a substituted value.                                   */
  /* ⚠ `{label}` itself stays canonical — Type/Layer/Color are the OPTIONS   */
  /*   keywords a drafter types.                                             */
  "filter.echo.nothing": "Nothing in this drawing can be filtered by {label}.",
  "filter.echo.present": "Values present for {label}: {values}",
  "filter.prompt.values": "Enter values to admit for {label}, separated by commas — or Enter alone for any",
  "filter.prompt.valuesWithDefault": "Enter values to admit for {label}, separated by commas <{default}> — or Enter alone for any",
  /* ── ARRAY ────────────────────────────────────────────────────────────  */
  /* ⚠ The `?` prompts take a French space before the mark; the bracketed   */
  /*   [Yes/No] and [Rectangular/Polar/Path] are typed KEYWORDS and stay.   */
  "array.prompt.columns": "Enter the number of columns <4>",
  "array.prompt.rows": "Enter the number of rows <3>",
  "array.prompt.colDistance": "Enter the distance between columns",
  "array.prompt.rowDistance": "Enter the distance between rows",
  /**
   * §6.10's third axis, reachable from the command line at last — the field
   * shipped wired to the graph and to code while `arrayCommand.ts` never asked
   * for it, so a drafter could not get at it at all.
   *
   * ⚠⚠ **`<1>` is the load-bearing character here.** Columns default to 4 and
   * rows to 3 because a drafter running ARRAY wants an array; levels default to
   * ONE so that pressing Enter produces **exactly the array they get today**.
   * A default of 2 would add a storey to every array anyone makes, silently,
   * and it would look like a considered choice.
   *
   * ⚠ `levelDistance`, not `levelSpacing`, to sit beside `colDistance` and
   * `rowDistance` — the engine's field is `levelSpacing` and the PROMPT is not
   * the field. A prompt's wording belongs to its siblings on the command line,
   * not to the type it fills in.
   */
  "array.prompt.levels": "Enter the number of levels <1>",
  "array.prompt.levelDistance": "Enter the distance between levels",
  "array.prompt.items": "Enter the number of items <6>",
  "array.prompt.fillAngle": "Specify the angle to fill <360>",
  "array.prompt.rotateItems": "Rotate the items as they are copied? <Yes>",
  "array.prompt.pathPoint": "Select a point on the path",
  "array.prompt.distribute": "Distribute by <Divide>",
  "array.prompt.alignItems": "Align the items to the path? <Yes>",
  "array.prompt.select": "Select objects to array",
  "array.prompt.type": "Enter the type of array <Rectangular>",
  /* ── Ribbon chrome ────────────────────────────────────────────────────── */
  /* ⚠ `{name}` rather than a template literal: a translation reorders it.   */
  "ribbon.hideTool": "Hide {name}",
  /* ⚠ Was a template literal — `` `Hide the ${g.title} panel` `` — sitting  */
  /*   one line under a `t(...)` call, which is exactly how a free literal   */
  /*   survives a slice. `{name}` because a translation reorders the parts.  */
  "ribbon.hideGroup": "Hide the {name} panel",
  /**
   * §11.3a's per-panel collapse, beside `ribbon.hideGroup` in the same menu.
   *
   * ⚠⚠ **THE ENGLISH PAIR IS WEAKER THAN THE FRENCH ONE AND THAT WAS
   * CONSIDERED.** `Réduire`/`Masquer` is reduce-versus-conceal and unmistakable;
   * `Collapse`/`Hide` leans on a convention. **It stays because the ▴ button
   * already teaches this verb** — `ribbon.tooltip.collapse` is "Collapse to
   * tabs" / "Réduire aux onglets" — so a group-level collapse inherits a meaning
   * a drafter has already met, in BOTH languages. A different English verb here
   * would compete with the one the button taught them.
   *
   * ⛔ And it does NOT name the result ("collapse to a button"): that would be a
   * string asserting what the flyout looks like, and a restyle would falsify it.
   * `Collapse` names the outcome — still present, still reachable, less room.
   */
  "ribbon.collapseGroup": "Collapse the {name} panel",
  "ribbon.expandGroup": "Expand the {name} panel",
  /* ⚠ An `aria-label` — spoken, never seen, and so the shape a sighted    */
  /*   sweep never catches. Same class as `shell.aria.*`.                   */
  "ribbon.morePanels": "More panels",
  /* ⚠⚠ The right-click menu's repeat item. `{name}` is a COMMAND TITLE, and  */
  /*   it reached this label as a raw `def.title` — the call-site guard for   */
  /*   that read is scoped to `src/ui/` and this is `src/commands/`, so the   */
  /*   menu said "Repeat Line" while every other surface said "Ligne".        */
  "rightClick.repeat": "Repeat {name}",

  /**
   * ⚠⚠ **THE PROPERTIES PALETTE — and its labels are TYPED as well as read.**
   *
   * `propertiesCommand` derives the keyword a drafter types from the label
   * (`label.replace(/[^A-Za-z]/g, "")`), so *Start angle* is how `Startangle`
   * comes to exist. **It was ruled 2026-08-22 that the keyword stays canonical
   * English** — a French drafter reads *Angle de départ* and types `Startangle`,
   * exactly as command names and prompt keywords already work. Macros keep
   * working and nothing typed changes with the language.
   *
   * So every row carries `labelKey` BESIDE `label`; `label` keeps feeding
   * `keywordFor`, the undo label and `fieldNamed`, and only the readers resolve
   * the key. `propertiesKeyword.test.ts` drives the command in French and
   * watches all three stay English.
   *
   * ⚠⚠ **`prop.opt.*` ARE TYPED TOO**, and that was nearly missed. The choice
   * prompt passes the option labels as its `keywords` and opens on one as its
   * `<default>`, which §8.1 requires to be RETYPEABLE VERBATIM. They are
   * resolved by the panel's dropdown — which is picked, not typed — and by
   * nothing in the command.
   *
   * ⚠ **The count in the handoff was 48 and the real surface is 85.** That
   * number came from `label: "` alone, which cannot see a positional argument:
   * `coord("Center X", …)`, `on("Radius", …)`, `numberRow("Text gap", …)` are
   * 65 of the 93 sites, and `"Spacing"` hides inside a ternary. **65 distinct
   * field labels and 19 options** — counted from the source, then pinned at
   * RUNTIME by `propertiesKeys.test.ts`, which walks every entity type and
   * every solid primitive rather than any listing of the file.
   *
   * ⚠ Two placeholders are NOT here: `"ByLayer"` and `"Drawing"` are words the
   * text rows ACCEPT back, so they are typed vocabulary. `"none"` on an affix
   * row is prose and nothing reads it, so it is the one that is keyed.
   */
  "prop.x": "X",
  "prop.y": "Y",
  "prop.throughX": "Through X",
  "prop.throughY": "Through Y",
  "prop.angle": "Angle",
  "prop.startX": "Start X",
  "prop.startY": "Start Y",
  "prop.endX": "End X",
  "prop.endY": "End Y",
  "prop.centerX": "Center X",
  "prop.centerY": "Center Y",
  "prop.radius": "Radius",
  "prop.startAngle": "Start angle",
  "prop.endAngle": "End angle",
  "prop.majorRadius": "Major radius",
  "prop.minorRadius": "Minor radius",
  "prop.rotation": "Rotation",
  "prop.height": "Height",
  "prop.backgroundMask": "Background mask",
  "prop.attributeMode": "Attribute mode",
  "prop.attributeInvisible": "Attribute invisible",
  "prop.elevation": "Elevation",
  "prop.componentParameter": "Parameter",
  "prop.componentFormula": "{value} — formula: {formula}",
  "prop.titleRow": "Title row",
  "prop.headerRow": "Header row",
  "prop.mask": "Mask",
  "prop.patternName": "Pattern",
  "prop.islands": "Islands",
  "prop.patternScale": "Pattern scale",
  "prop.patternAngle": "Pattern angle",
  "prop.originX": "Origin X",
  "prop.originY": "Origin Y",
  "prop.length": "Length",
  "prop.width": "Width",
  "prop.baseRadius": "Base radius",
  "prop.topRadius": "Top radius",
  "prop.sides": "Sides",
  "prop.tubeRadius": "Tube radius",
  "prop.taper": "Taper",
  "prop.scale": "Scale",
  "prop.twist": "Twist",
  "prop.columns": "Columns",
  "prop.rows": "Rows",
  "prop.columnSpacing": "Column spacing",
  "prop.rowSpacing": "Row spacing",
  "prop.gridAngle": "Grid angle",
  "prop.items": "Items",
  "prop.fillAngle": "Fill angle",
  "prop.spacing": "Spacing",
  "prop.extendBeyond": "Extend beyond",
  "prop.originOffset": "Origin offset",
  "prop.lineColor": "Line color",
  "prop.lineWeight": "Line weight",
  "prop.arrowhead": "Arrowhead",
  "prop.arrowSize": "Arrow size",
  "prop.centerMark": "Center mark",
  "prop.textStyle": "Text style",
  "prop.textHeight": "Text height",
  "prop.textColor": "Text color",
  "prop.textPlacement": "Text placement",
  "prop.textJustify": "Text justify",
  "prop.textGap": "Text gap",
  "prop.fit": "Fit",
  "prop.decimalPlaces": "Decimal places",
  "prop.prefix": "Prefix",
  "prop.suffix": "Suffix",
  "prop.footInchForm": "Lengths in",
  "prop.zeroFeet": "Zero feet",
  "prop.metricUnit": "Lengths in",
  "prop.baselineSpacing": "Baseline spacing",
  "prop.leaderLanding": "Leader landing",

  /* ── The Properties palette's OPTIONS — typed, so canonical at the prompt ── */
  "prop.opt.askOnce": "Ask once",
  "prop.opt.constant": "Constant",
  "prop.opt.verify": "Verify",
  "prop.opt.preset": "Preset",
  "prop.opt.normal": "Normal",
  "prop.opt.outer": "Outer",
  "prop.opt.ignore": "Ignore",
  "prop.opt.closed": "Closed",
  "prop.opt.open": "Open",
  "prop.opt.tick": "Tick",
  "prop.opt.dot": "Dot",
  "prop.opt.none": "None",
  "prop.opt.above": "Above",
  "prop.opt.centered": "Centered",
  "prop.opt.first": "First",
  "prop.opt.second": "Second",
  "prop.opt.feetAndInches": "Feet and inches",
  "prop.opt.inchesOnly": "Inches only",
  "prop.opt.text": "Text",
  "prop.opt.arrows": "Arrows",
  "prop.opt.both": "Both",

  /**
   * The Properties PANEL's own chrome, and the command's label-bearing lines.
   *
   * ⚠ `propPanel.noGeometry` and `propPanel.selection.typed.*` name an ENTITY
   * TYPE, so the noun is a PARENTHETICAL — the ruling of 2026-08-22. The
   * English used to read *"A {type} has no simple numeric geometry"*, which
   * French cannot translate at all: *un solide* against *une polyligne*, and no
   * article the catalogue can supply fits both.
   *
   * ⚠ `propPanel.lineweight` and `prop.lineWeight` are the same word in both
   * languages and are still two keys: one is the panel's General row over
   * §7.3's entity lineweight, the other is §8.3's dimension-line override. They
   * are free to diverge and a shared key would silently couple them.
   *
   * ⚠ `onoff.action.turnOn`/`turnOff` join `show it`/`hide it` in the assembler's
   * own namespace — `onOffPrompt` is keyed already, and these are the two
   * clauses the Properties toggle rows feed it.
   */
  "prop.placeholder.none": "none",
  "prop.prompt.value": "Enter a value for {label} <{current}>",
  "onoff.action.turnOn": "turn on",
  "onoff.action.turnOff": "turn off",
  "prop.echo.refused.one":
    "{count} object could not take that value: \"{label}\" would leave geometry the drawing cannot hold.",
  "prop.echo.refused.other":
    "{count} objects could not take that value: \"{label}\" would leave geometry the drawing cannot hold.",
  "prop.echo.set.one": "{label} = {value} on {count} object.",
  "prop.echo.set.other": "{label} = {value} on {count} objects.",
  "propPanel.empty": "Nothing selected. Select objects to edit their properties.",
  "propPanel.selection.plain.one": "{count} object",
  "propPanel.selection.plain.other": "{count} objects",
  "propPanel.selection.typed.one": "{count} object ({type})",
  "propPanel.selection.typed.other": "{count} objects ({type})",
  "propPanel.group": "group {name}",
  "propPanel.general": "General",
  "propPanel.layer": "Layer",
  "propPanel.color": "Color",
  "propPanel.linetype": "Linetype",
  "propPanel.lineweight": "Lineweight",
  "propPanel.plotStyle": "Plot style",
  "propPanel.material": "Material",
  "propPanel.material.none": "None",
  "propPanel.material.missing": "A material this drawing no longer holds",
  /**
   * ⚠ An object naming no material of its own takes its LAYER's
   * (`Layer.material`). `ByLayer` is the canonical word, kept in every language
   * as the colour and linetype prompts keep it; `{name}` is the layer's material.
   */
  "propPanel.material.byLayer": "ByLayer ({name})",
  "propPanel.material.byLayerVaries": "ByLayer (varies)",
  "propPanel.varies": "*varies*",
  "propPanel.geometry": "Geometry",
  "propPanel.parameters": "Parameters",
  "propPanel.pattern": "Pattern",
  "propPanel.noGeometry": "There is no simple numeric geometry to edit here ({type}).",
  "propPanel.dimStyle": "Dimension style",
  "propPanel.following": "Following the style. Changing a value here detaches just that one.",
  "propPanel.overridden.one":
    "{count} overridden. Setting it back to the style's value re-attaches it.",
  "propPanel.overridden.other":
    "{count} overridden. Setting one back to the style's value re-attaches it.",
  "propPanel.multiNote":
    "Geometry is shown for one object at a time. Appearance above applies to all {count}.",

  /**
   * ⚠⚠ **`io/convert` — the LAST of the four directories that were in NO
   * inventory.** It echoes nothing and prompts for nothing, so both ratchets
   * were silent about it while 46 drafter-facing strings sat here: the report a
   * drafter reads when an import fails, which is the moment they least want to
   * be reading English.
   *
   * ## The identity/display split, met for the third time
   *
   * | canonical, never keyed | why |
   * |---|---|
   * | `DXF_BINARY_SENTINEL`, `SKP_SIGNATURE` | compared against bytes inside somebody else's file |
   * | converter names — *Amalgative DWG Bridge* | product names, like command names |
   * | `RELEASES` — *Release 14*, *2018 and later* | the format owner's own designations, keyed by byte signature |
   * | `FormatId` — `"dxf-binary"`, `"stl"` | the token every switch and test compares on |
   * | `String(err)`, converter stderr, file paths | not ours to translate |
   *
   * ⚠ **The one that genuinely needed a decision was decided 2026-08-26.** The format
   * LABELS translate their English half and keep their acronym (*DWG drawing* →
   * *Dessin DWG*), because a label is display and `FormatId` carries identity.
   *
   * ⚠ `convert.evidence.*` follows the label rule: the format token stays
   * verbatim and the English around it translates — *%PDF- header* → *en-tête
   * %PDF-*. Deciding per row whether a phrase is "technical enough" would have
   * been the split-by-judgement this repo has watched drift twice.
   *
   * ⚠⚠ **`convert.report.mismatch` is rule 1 again.** The English was *"named
   * like {a} but its contents are {b}"*, which forces French to choose an
   * article for a noun the catalogue supplies — *un dessin* against *une
   * famille*. Each side now SAYS a label instead, which needs no determiner in
   * either language.
   *
   * ⚠⚠ **NAMED `rvtKind`, AFTER THE EXTENSION — the KEY ships in the bundle.**
   * It was named after the authoring product until 2026-08-26, and `npm run audit` failed
   * on all four the first time the bundle was rebuilt after they landed. ⚠ The
   * settled policy behind that check (PLAN.md §7 O-h, recorded in
   * `bundle-audit.config.json`) is *"every string a DRAFTER READS names a
   * format and never a product"*, and its only exemptions are MAGIC BYTES —
   * literals found inside somebody else's file. **A key name is neither.** No
   * drafter reads the product's name; the VALUES are "model"/"family"/"modèle"/"famille".
   * So the key was renamed to the extension, which `convert.rvt.notContainer`
   * beside it already uses, rather than weakening the exemption list.
   *
   * ⚠⚠ **The audit reads `dist/` and never builds it**, so it had been passing
   * on a stale bundle since these keys were written.
   *
   * ⚠⚠ **`convert.rvtKind.*` is the entity-type-noun class, in a directory
   * with no entities.** `kind` was interpolated raw, so a French report read
   * *"BIM model"*. The nouns are lower-case and FRENCH REORDERS its sentences
   * so the noun is never sentence-initial — which is what named placeholders
   * are for, and which left the English wording untouched. That mattered:
   * `describeRvt`'s own comment says `amalgative-support`'s `files.md` quotes
   * that line.
   *
   * ⚠ `convert.dialog.*` sits behind `hasTauri()`, so **neither vitest nor the
   * browser preview renders it.** Keyed for completeness; only a `tauri dev` run
   * can show it.
   */
  "convert.format.dwg": "DWG drawing",
  "convert.format.dxfAscii": "DXF (ASCII)",
  "convert.format.dxfBinary": "DXF (binary)",
  "convert.format.rvt": "BIM model (RVT)",
  "convert.format.rfa": "BIM family (RFA)",
  "convert.format.skp": "SKP model",
  "convert.format.ifcStep": "IFC (STEP-encoded)",
  "convert.format.ifczip": "IFC (zipped)",
  "convert.format.step": "STEP",
  "convert.format.threeDm": "3DM model",
  "convert.format.pdf": "PDF",
  /**
   * ⚠ Names the FORMAT and carries the extension, exactly as `rvt` and `skp`
   * do above and for the settled reason: the product name is not ours, and the
   * token is the recognition a drafter navigates their own disk by.
   */
  "convert.format.ai": "Vector artwork (AI)",
  "convert.format.svg": "SVG",
  "convert.format.stlAscii": "STL (ASCII)",
  "convert.format.stlBinary": "STL (binary)",
  "convert.format.obj": "Wavefront OBJ",
  "convert.format.gltf": "glTF (JSON)",
  "convert.format.glb": "glTF (binary)",
  "convert.format.usd": "USD scene",
  "convert.format.ply": "PLY mesh",
  "convert.format.dwf": "DWF design",
  "convert.format.dwfx": "DWFx design (XPS)",
  "convert.format.amdr": "Amalgative drawing",
  "convert.format.amsys": "Amalgative system definition",
  "convert.format.cfb": "Compound File Binary container",
  "convert.format.zip": "ZIP container",
  "convert.format.unknown": "unrecognised",
  "convert.evidence.empty": "the file is empty",
  "convert.evidence.unreadable": "the file could not be read",
  "convert.evidence.dwgSignature": "DWG version signature {signature}",
  "convert.evidence.dxfSentinel": "binary DXF sentinel",
  "convert.evidence.cfb": "Compound File Binary (OLE2) container",
  "convert.evidence.skpHeader": "SKP header signature",
  "convert.evidence.zipHeader": "ZIP local file header",
  "convert.evidence.pdfHeader": "%PDF- header",
  /* The container the artwork actually lives in — 86% of one real file. */
  "convert.evidence.aiPrivateData": "%PDF- header with an AI private-data stream",
  "convert.evidence.aiPostScript": "PostScript header with an AI creator comment",
  "convert.evidence.glbMagic": "glTF binary magic",
  "convert.evidence.threeDmHeader": "3DM header",
  "convert.evidence.ifcSchema": "ISO-10303-21 with an IFC FILE_SCHEMA",
  "convert.evidence.stepHeader": "ISO-10303-21 header",
  "convert.evidence.dxfStream": "DXF group-code stream",
  "convert.evidence.svgRoot": "<svg> root element",
  "convert.evidence.stlFacets": "ASCII STL facet records",
  "convert.evidence.gltfAsset": "glTF asset block",
  "convert.evidence.usdaHeader": "#usda ASCII header",
  "convert.evidence.usdcMagic": "PXR-USDC binary header",
  "convert.evidence.usdzArchive": "USDZ archive",
  "convert.evidence.plyHeader": "PLY mesh header",
  "convert.evidence.dwfStream": "DWF ASCII stream",
  "convert.evidence.objRecords": "OBJ vertex and face records",
  "convert.evidence.stlBinaryCount": "binary STL triangle count matches the file length",
  "convert.evidence.noSignature": "no recognised signature in the first bytes",
  "convert.report.unreadable": "Could not read {path}: {error}",
  "convert.report.mismatch":
    "The file name says {named}; the contents say {actual} ({evidence}). Reading it as {actual}.",
  "convert.refuse.noReader":
    "Draft cannot read this format ({format}). The file was identified; nothing was imported.",
  "convert.refuse.rvt":
    "Reading this BIM model's geometry needs a licensed component Draft does not include. The file's version and contents were read; its geometry was not.",
  "convert.refuse.rfa":
    "Reading this BIM family's geometry needs a licensed component Draft does not include. The family's version and contents were read; its geometry was not.",
  "convert.refuse.skp":
    "Reading this sketch model's geometry needs a component whose license terms are not settled. The file was identified; its geometry was not read.",
  /* ⛔⛔ THIS SENTENCE WENT STALE AND STAYED STALE. It said "a suitable reader
     exists and is planned; no adapter is written" long after the adapter was
     written and shipping -- `threeDmImport.ts` reads a .3dm and
     `threeDmExport.ts` writes one. A drafter running CONVERT on a 3DM model
     was told Draft could not read it, while IMPORT two menus away would have.
     ⚠ The refusal is still CORRECT about this route: `convertToDxf` produces
     DXF and there is no 3DM-to-DXF adapter. What it must not do is describe the
     route's limit as Draft's. So it now says what did not happen AND what to do
     instead, which is what a refusal owes the person reading it. */
  "convert.refuse.3dm":
    "This converter produces DXF and has no 3DM adapter. Draft reads 3DM models directly \u2014 use Open or Import instead.",
  "convert.dwg.release": "DWG {signature} — {release}.",
  "convert.dwg.unnamedRelease": "DWG {signature} — a release this build does not have a name for.",
  "convert.dwg.encrypted":
    "This DWG declares encrypted contents; no converter can open it without its password.",
  "convert.dwg.truncated":
    "This DWG's section table points past the end of the file — it is truncated or corrupt.",
  "convert.dwg.unknownSignature":
    "The version signature is well-formed but unknown here; conversion may still work.",
  "convert.skp.truncatedHeader":
    "The header stops before its version fields; the file is truncated.",
  "convert.skp.unrecognisedHeader":
    "The header is not laid out the way this build expects, so no version is reported.",
  "convert.skp.unknownVersion":
    "Header version {version} — this build cannot map that to a known SKP release.",
  "convert.skp.modelNamed": "{product} model.",
  "convert.skp.modelPlain": "SKP model.",
  "convert.rvtKind.model": "model",
  "convert.rvtKind.family": "family",
  "convert.rvtKind.template": "template",
  "convert.rvtKind.file": "file",
  "convert.rvt.notContainer": "not a readable BIM container: {reason}",
  "convert.rvt.noBasicFileInfo":
    "This container has no BasicFileInfo stream, so its version could not be read.",
  "convert.rvt.basicFileInfoUnreadable":
    "BasicFileInfo is present but its bytes could not be read.",
  "convert.rvt.basicFileInfoEmpty": "BasicFileInfo held no recognisable fields.",
  "convert.rvt.versionNotStated": "BIM {kind}, version not stated in the file.",
  "convert.rvt.formatKnown": "{format}-format BIM {kind}.",
  "convert.rvt.formatUnknown":
    "BIM {kind}, format code {format} — not one this build has a name for.",
  "convert.rvt.build": "Build {build}.",
  "convert.rvt.worksharing": "Worksharing: {state}.",
  "convert.cfb.notContainer": "not a Compound File Binary container",
  "convert.cfb.truncatedHeader": "the container header is truncated",
  "convert.cfb.sectorSize": "unsupported sector size (shift {shift})",
  "convert.cfb.miniSectorSize": "unsupported mini sector size (shift {shift})",
  "convert.cfb.miniCutoff": "unsupported mini stream cutoff ({cutoff} bytes; the format fixes it at 4096)",
  "convert.cfb.noAllocationTable": "the container has no allocation table",
  "convert.cfb.noDirectory": "the container has no directory",
  "convert.cfb.noRootEntry": "the container's root entry is missing",
  "convert.dialog.title": "Import or Identify",
  "convert.dialog.allSupported": "All supported",
  "convert.dialog.drawingExchange": "Drawing exchange",
  "convert.dialog.amalgativeDrawing": "Amalgative drawing",
  "convert.dialog.buildingModels": "Building models (identify only)",
  /* ⚠ IDENTIFY's two lines. They live in `commands/file/` and READ what     */
  /*   `io/convert` produces — the reader outside the directory, again.       */
  "convert.identify.line": "{name}: {format} ({evidence}).",
  "convert.identify.importable": "This file can be imported — run {import} or {dwgin}.",

  /**
   * ⚠⚠ **`commands/layout` — the first directory taken off BOTH inverted
   * inventories in one slice.** `UNMIGRATED_PROMPT_FILES` and
   * `UNMIGRATED_ECHO_FILES` are each held exactly equal to a computed set from
   * both sides, so removing a directory from them is a CHECKED claim rather than
   * a stated one. No slice had managed it before.
   *
   * ## ⚠ What stayed canonical, and why each one is identity
   *
   * | | |
   * |---|---|
   * | `"Viewport"`, `"Lock viewport"`, `"Fitted layout"` … | UNDO labels — written into the version log and across the collaboration seam (ruled 2026-08-21) |
   * | `` `Sheet ${n}` `` in `spaces.ts` | the layout's STORED NAME, matched case-insensitively against what is taken |
   * | `Set` `New` `Fit` `ON` `OFF` `Lock` `Freeze` `Plan` `SW` `keep` `None` `.` | typed KEYWORDS, and every `<default>` that shows one (§8.1: retypeable verbatim) |
   * | `LAYOUT` `MVIEW` `VPSCALE` `PSPACE` `PAGESETUP` `VPCLIP` `U` | command names, substituted into the sentence |
   * | `ARCH-D`, `1:48`, `1/4"=1'-0"`, `#ff8800` | paper keys, scales and colours a drafter retypes |
   *
   * ## ⚠⚠ Three shapes this directory had that a suffix cannot fix
   *
   * 1. **`viewport(s)`** — the parenthesised `s`, eleven times. `pluralRule`'s
   *    own header names it as the blind spot it cannot detect, so nothing had
   *    ever reported them. All eleven are `tPlural` now, and French is singular
   *    at zero.
   * 2. **A VERB pluralised beside its noun** — *"{n} viewport{s} now fall{s}
   *    outside the paper"*. A plural rule reaches the whole sentence, so the pair
   *    has to be two sentences.
   * 3. ⚠⚠ **A verb phrase in a VARIABLE** — `VPLAYER` built
   *    `` `"${layer}" is ${said} ${n} viewport(s).` `` where `said` was
   *    *"frozen in"* or *"drawn #ff0000 in"*. Neither half can move without the
   *    other, and no language but English orders them that way. Six whole
   *    sentences now, one per branch.
   *
   * ⚠ `layout.plot.clauseSep`, `layout.style.sep` and `layout.override.partSep`
   * are PUNCTUATION as keys. Rule 2 says punctuation belongs to the language and
   * rule 3 forbids baking it into a substituted value; four independent optional
   * clauses would be sixteen sentences, so the separator itself is what moves —
   * and `layout.override.partSep` really does differ, because French spaces a
   * semicolon.
   */
  "layout.echo.alreadyThatPaper": "Already {paper} — nothing changed.",
  "layout.echo.clipSourceConsumed":
    "The shape it was cut from is gone — the window's own frame is that outline now. Its grips edit it; {vpclip} makes it rectangular again.",
  "layout.echo.currentScale": "Current scale: {scale}",
  "layout.echo.editingStyle": "Editing \"{name}\": {style}",
  "layout.echo.layers": "Layers: {names}",
  "layout.echo.layoutCreated": "Layout \"{name}\" created at {size} ({dimensions}) and made current.",
  "layout.echo.layoutCurrent": "Layout \"{name}\" is current.",
  "layout.echo.layoutFitted":
    "Layout \"{name}\" created at {size}, fitted to the drawing at {scale}. {vpscale} sets an exact scale; the sheet plots like any other.",
  "layout.echo.layoutIsNow": "Layout \"{name}\" is now {paper}.",
  "layout.echo.layoutList": "Layouts: {model}, {names}",
  "layout.echo.layoutNoTable": "Layout \"{name}\" plots through: none",
  "layout.echo.layoutPaper": "Layout \"{name}\" is {paper}.",
  "layout.echo.layoutTable": "Layout \"{name}\" plots through: {table}",
  "layout.echo.layoutsNone": "Layouts: {model} (no sheets yet)",
  "layout.echo.modelCurrent": "Model space is current.",
  "layout.echo.modelThroughViewport":
    "{model} — editing through the viewport at {scale}. {pspace}, or a double-click outside it, returns to the sheet.",
  "layout.echo.namedViews": "Named views: {names}.",
  "layout.echo.newStyle": "New style \"{name}\". \"{objects}\" at any prompt means \"use the object's\".",
  "layout.echo.noNamedViews": "No named views saved; the presets below are always available.",
  "layout.echo.offDrawsBorderOnly.one": "It draws its border and no model geometry.",
  "layout.echo.offDrawsBorderOnly.other": "They draw their border and no model geometry.",
  "layout.echo.paperSpace": "{paper} — back to the sheet.",
  "layout.echo.plotWindowPicked":
    "Plot window {width} × {height} — the page is the window, at the same scale. Enter to plot it, or {window} again to change it.",
  "layout.echo.plotsAsDrawn": "Layout \"{name}\" plots as the drawing looks.",
  "layout.echo.plotsThrough": "Layout \"{name}\" plots through \"{table}\".",
  "layout.echo.plotting": "Plotting \"{name}\". Nothing is written until you plot.",
  "layout.echo.previewClean":
    "Preview only — nothing written. Nothing on this sheet needs attention.",
  "layout.echo.previewing": "Previewing \"{name}\". Nothing is written until you plot.",
  "layout.echo.sheetDeletedEmpty": "Sheet \"{name}\" deleted. {undo} puts it back.",
  "layout.echo.sheetSizes": "Sheet sizes: {sizes}",
  "layout.echo.styleSaved": "\"{table}\" / \"{name}\": {style}",
  "layout.echo.tableCreated": "Created plot style table \"{name}\". Use {style} to add styles to it.",
  "layout.echo.tableDefault": "{name} — default: {style}",
  "layout.echo.tableList": "Plot style tables: {names}",
  "layout.echo.tableNoDefault": "{name} — default: no override",
  "layout.echo.tableNoStyles": "    (no named styles)",
  "layout.echo.tableStyle": "    {name}: {style}",
  "layout.echo.tablesNone": "Plot style tables: (none)",
  "layout.echo.viewportCreated":
    "Viewport created at {scale}. Use {vpscale} to set an exact scale.",
  "layout.note.directedViewportLinework":
    "A directed viewport draws model LINEWORK: text, dimensions and hatches in model space do not project. Annotate on the sheet.",
  "layout.note.scaleNowSafe": "The plotted scale is now safe from an accidental zoom.",
  "layout.note.setWindowIgnored":
    "\"{name}\" is set up to plot a picked window, which a set cannot reproduce — the whole sheet was plotted.",
  "layout.override.bitSep": ", ",
  "layout.override.frozen": "frozen",
  "layout.override.layer": "{name} ({bits})",
  "layout.override.mm": "{mm} mm",
  "layout.override.none": "This viewport shows the drawing's own layers.",
  "layout.override.partSep": "; ",
  "layout.override.summary": "This viewport overrides: {parts}.",
  "layout.paper.describedNamed": "{name} {size} ({orientation})",
  "layout.paper.landscape": "landscape",
  "layout.paper.portrait": "portrait",
  "layout.paper.sizeOnly": "{size} ({orientation})",
  "layout.plot.clause.copies": "{count} copies",
  "layout.plot.clause.gray": "gray",
  "layout.plot.clause.noLineweights": "lineweights off",
  "layout.plot.clause.monochrome": "monochrome",
  "layout.plot.clause.window": "a window of the sheet",
  "layout.plot.clauseSep": ", ",
  "layout.plot.printError": "Print failed: {error}",
  "layout.plot.printFailedStaged": "{reason} The print-ready PDF is at {path}.",
  "layout.plot.sentOne": "Sent \"{name}\" to {printer} — {size}{extras}. {reason}",
  "layout.plot.warnAppendix": " ⚠ {notes}",
  "layout.plot.writeFailed": "Plot failed: {error}",
  "layout.plot.wroteOne": "Plotted \"{name}\" to {path} — {size}{extras}.",
  "layout.prompt.action": "Layout <{current}>",
  "layout.prompt.clipShape": "Select a closed shape on the sheet to clip to",
  "layout.prompt.deleteName": "Enter layout name to delete",
  "layout.prompt.layerColor": "Enter color for {layer} <{current}>",
  "layout.prompt.layerLineweight": "Enter lineweight in mm for {layer} <{current}>",
  "layout.prompt.layerName": "Enter layer name",
  "layout.prompt.lockOrUnlock": "Those are not all the same — lock or unlock <{current}>",
  "layout.prompt.newName": "Enter new layout name",
  "layout.prompt.newTableName": "Enter a name for the new plot style table",
  "layout.prompt.orientation": "Orientation <{current}>",
  "layout.prompt.override": "{what} <{current}>",
  "layout.prompt.plotIn": "Plot in <{current}>",
  "layout.prompt.plotStyleOption": "Enter an option <{current}>, or",
  "layout.ctb.pickTitle": "Choose a .ctb pen table",
  "layout.ctb.pickLabel": "Color-dependent pen table (.ctb)",
  "layout.echo.colorPen": "  ACI {aci}: {pen}",
  "layout.echo.colorTable": "Color table \"{name}\" — {count} pens override something; every other color plots as drawn.",
  "layout.echo.colorTableCreated": "Color table \"{name}\" created. Use {pen} to say what each color plots as.",
  "layout.echo.ctbExported": "Color table \"{name}\" written to {path}.",
  "layout.echo.ctbImported": "Imported \"{name}\": {count} pens override something.",
  "layout.echo.defaultTable": "The drawing's default pen table is \"{table}\": every sheet that names none plots through it.",
  "layout.echo.noDefaultTable": "The drawing has no default pen table: a sheet that names none plots as the drawing looks.",
  "layout.echo.editingPen": "Pen for ACI {aci}: {pen}",
  "layout.echo.inheritsTable": "{name} now plots through \"{table}\", from its page setup or the drawing's default.",
  "layout.echo.penSaved": "{table}, ACI {aci}: {pen}",
  "layout.prompt.colorTableStart": "Start from <{current}>",
  "layout.prompt.defaultTable": "Default pen table for the drawing, or None <{current}>",
  "layout.prompt.importTableName": "Name for the imported table <{current}>",
  "layout.prompt.penIndex": "Color index to set, 1 to 255",
  "layout.refuse.ctbDamaged": "That pen table is damaged and could not be read.",
  "layout.refuse.ctbIsStb": "That is a named plot style table (.stb), not a color-dependent one (.ctb).",
  "layout.refuse.ctbNotCtb": "That file is not a .ctb pen table.",
  "layout.refuse.ctbUnreadable": "That file could not be read.",
  "layout.refuse.ctbWriteFailed": "The pen table could not be written: {error}",
  "layout.refuse.noColorTables": "This drawing has no color tables — make one with {command}, or import a .ctb.",
  "layout.validate.penIndex": "A color index is a whole number from 1 to 255.",
  "layout.warn.ctbLinetypes.one": "{count} pen's linetype is one of the .ctb format's numbered patterns, which Draft has no name for — it plots with the object's linetype.",
  "layout.warn.ctbLinetypes.other": "{count} pens' linetypes are the .ctb format's numbered patterns, which Draft has no names for — they plot with the objects' linetypes.",
  "layout.warn.ctbPenFeatures.one": "{count} pen uses a virtual pen, dithering, grayscale or a line end, join or fill style, which Draft does not plot.",
  "layout.warn.ctbPenFeatures.other": "{count} pens use a virtual pen, dithering, grayscale or a line end, join or fill style, which Draft does not plot.",
  "layout.warn.ctbNotPlotted.one": "{count} pen is set not to plot, which a .ctb cannot say — a program reading it will plot it.",
  "layout.warn.ctbNotPlotted.other": "{count} pens are set not to plot, which a .ctb cannot say — a program reading it will plot them.",
  "layout.echo.inkNow": "{name} now plots in {ink}.",
  "layout.echo.lineweightsOff": "{name} now plots every line at the hairline.",
  "layout.echo.lineweightsOn": "{name} now plots its lineweights.",
  "layout.echo.marginsNow": "{name} now keeps a non-printing margin of {margins}.",
  "layout.echo.marginsOff": "{name} now has no margin: the whole sheet prints.",
  "layout.echo.noDefaultPageSetup": "The drawing has no default page setup now: new sheets start from the built-in answers.",
  "layout.echo.pageSetupList": "Page setups: {names}",
  "layout.prompt.defaultPageSetup": "Default page setup for the drawing, or None <{current}>",
  "layout.prompt.applyPageSetup": "Page setup for {name}, or {none} <{current}>",
  "layout.echo.pageSetupApplied": "{name} now issues under the page setup \"{preset}\".",
  "layout.echo.pageSetupReleased": "{name} now issues under no named page setup: it follows the drawing's default.",
  "modelPlot.title": "Plot — Model",
  "modelPlot.paperIs": "{w} × {h} {unit} ({paper})",
  "modelPlot.thePaperHere": "the paper chosen here",
  "modelPlot.setupOnto": "Onto {paper}, at the scale chosen here.",
  "modelPlot.setupOnto.mono": "Onto {paper}, at the scale chosen here, monochrome.",
  "modelPlot.setupOnto.gray": "Onto {paper}, at the scale chosen here, gray.",
  "modelPlot.setupOwnPaper": "On the paper chosen here.",
  "modelPlot.setupOwnPaper.mono": "On the paper chosen here, monochrome.",
  "modelPlot.setupOwnPaper.gray": "On the paper chosen here, gray.",
  "modelPlot.refuse.noLastWindow": "No window has been plotted from model space in this drawing yet — {window} picks one.",
  "modelPlot.refuse.nothingToPlot":
    "Nothing in model space will plot: nothing is drawn, or everything is on a layer that is off, frozen or set not to plot.",
  "modelPlot.refuse.noDisplay": "There is no 2D view to plot yet — show the drawing in its 2D pane first.",
  "modelPlot.refuse.noFourUp": "The four-panel view is not open — {vports} opens it.",
  "modelPlot.refuse.paneClosed": "That pane is not open.",
  "modelPlot.refuse.noArea": "That area has no size — pick two corners that are apart.",
  "modelPlot.refuse.offPaper": "That offset puts part of the plot off the paper.",
  "modelPlot.refuse.tooBig":
    "At {scale} the area is {w} × {h} {unit}, and the paper's printable area is {pw} × {ph} — choose a smaller scale, a larger paper, or {fit}.",
  "modelPlot.echo.windowKept": "Plot window {w} × {h} — kept in the drawing; {last} plots it again.",
  "modelPlot.echo.fitScale.one": "Fitted to the paper: it plots at {scales}.",
  "modelPlot.echo.fitScale.other": "Each pane fitted to its quarter of the paper: they plot at {scales}.",
  "modelPlot.echo.atScale": "It plots at {scale}.",
  "modelPlot.prompt.area": "Plot area <{current}>",
  "modelPlot.prompt.pane": "Which pane <{current}>",
  "modelPlot.prompt.paper": "Paper <{current}>",
  "modelPlot.prompt.scale": "Plot scale — {fit}, or a scale such as 1:48 <{current}>",
  "modelPlot.validate.scale": "Type {fit}, or a scale such as 1:48 or 1/4\"=1'-0\".",
  "modelPlot.area.last": "Last window",
  "modelPlot.area.lastDetail": "The last window picked: {w} × {h} {unit}, saved in the drawing.",
  "modelPlot.area.extents": "Extents",
  "modelPlot.area.display": "Display",
  "modelPlot.area.view": "Current viewport",
  "modelPlot.area.pane": "One pane",
  "modelPlot.area.all4": "All four panes",
  "modelPlot.aria.pane": "Pane to plot",
  "modelPlot.hint.last": "The last window picked for a plot, saved in the drawing.",
  "modelPlot.hint.extents": "Everything that will plot — objects on layers that are off, frozen or set not to plot are left out.",
  "modelPlot.hint.display": "What the 2D pane shows now.",
  "modelPlot.hint.view": "The pane with the active-viewport border — the one you last clicked in.",
  "modelPlot.hint.pane": "One pane of the four-panel view, as it shows it.",
  "modelPlot.hint.all4": "All four panes on one page, laid out as on screen.",
  "modelPlot.hint.fourUp": "One pane and All four need the four-panel view — {vports}.",
  "modelPlot.btn.pick": "Pick a window on screen",
  "modelPlot.btn.pickAnother": "Pick a new window on screen",
  "modelPlot.tip.fit": "Fit the area to the paper — the scale it comes out at is shown below.",
  "modelPlot.scale.custom": "Other…",
  "modelPlot.scale.typedLabel": "Scale:",
  "modelPlot.scale.typed": "Typed scale",
  "modelPlot.scale.stated": "Plots at {scale}",
  "layout.prompt.ink": "Plot in <{current}>",
  "layout.prompt.margins": "Margins — one size, or top,right,bottom,left — or {off} <{current}>",
  "layout.prompt.plotLineweights": "Plot lineweights <{current}>",
  "layout.refuse.noPageSetups": "This drawing has no page setups yet — save one from the PLOT dialog first.",
  "layout.refuse.noSuchPageSetup": "There is no page setup called \"{name}\".",
  "layout.validate.margins": "Type one size, four sizes as top,right,bottom,left, or {off}.",
  "layout.prompt.plotStyleTable": "Plot style table, {none} (plot as drawn) or {inherit} (follow the drawing's default) <{current}>",
  "layout.prompt.scale": "Enter scale ({examples}) <{current}>",
  "layout.prompt.selectToTurnOff": "Select viewports to turn off",
  "layout.prompt.selectToTurnOn": "Select viewports to turn on",
  "layout.prompt.selectViewport": "Select viewport",
  "layout.prompt.setName": "Enter layout name <{current}>",
  "layout.prompt.sheetSizeKeep": "Enter sheet size <{current}>",
  "layout.prompt.sheetSizeNew": "Enter sheet size <{current}>",
  "layout.prompt.styleColor": "Plotted color as #rrggbb",
  "layout.prompt.styleLinetype": "Plotted linetype ({names})",
  "layout.prompt.styleLineweight": "Plotted lineweight in mm",
  "layout.prompt.styleName": "Enter a style name to add or edit",
  "layout.prompt.stylePlotsNot": "Plot objects using this style (currently NOT plotted)",
  "layout.prompt.stylePlotsYes": "Plot objects using this style",
  "layout.prompt.styleScreening": "Screening, 0-100% of full ink",
  "layout.prompt.viewportFirst": "Specify first corner of viewport or",
  "layout.prompt.viewportOpposite": "Specify opposite corner",
  "layout.prompt.viewportView": "Enter a view name or preset ({presets}), or {plan} to clear",
  "layout.prompt.vpclipOption": "Enter an option <{current}>",
  "layout.prompt.vplayerOption": "Enter an option <{current}>",
  "layout.prompt.whichLayout": "Enter layout to plot <{current}>",
  "layout.prompt.whichTable": "Which table <{current}>",
  "layout.prompt.windowFirst": "Specify first corner of the plot window",
  "layout.prompt.windowOpposite": "Specify opposite corner",
  "layout.refuse.clipNotClosed":
    "A clipping boundary has to be a CLOSED shape — a closed polyline, a circle, an ellipse or a rectangle.",
  "layout.refuse.noSheetHere": "There is no sheet here — use {layout} to make one current.",
  "layout.refuse.noSuchLayer": "No layer named \"{name}\".",
  "layout.refuse.noSuchLayout": "No layout named \"{name}\".",
  "layout.refuse.noSuchTableUnchanged": "No plot style table named \"{name}\". Nothing changed.",
  "layout.refuse.noSuchView": "No view or preset called \"{name}\".",
  "layout.refuse.noTables": "This drawing has no plot style tables. Use {command} first.",
  "layout.refuse.noViewportsInSelection": "Nothing in that selection is a viewport.",
  "layout.refuse.notAViewport": "That is not a viewport.",
  "layout.refuse.notActivatable":
    "That is not a viewport this sheet can activate — a plan viewport that is on.",
  "layout.refuse.nothingToFit":
    "Nothing to fit — the model is empty. {command} makes a blank sheet.",
  "layout.refuse.sheetGone": "That sheet no longer exists.",
  "layout.refuse.spaceGone": "That space no longer exists.",
  "layout.refuse.tableNeedsSheet":
    "Attaching a table applies to a layout. Use {layout} to switch to a sheet first.",
  "layout.refuse.tableNotFound": "No plot style table named \"{name}\".",
  "layout.refuse.viewportDegenerate": "A viewport needs a non-zero width and height.",
  "layout.refuse.windowDegenerate": "A plot window needs two different corners.",
  "layout.refuse.windowNeedsSheet":
    "A plot window is picked ON the sheet. Switch to \"{name}\" first — {command} — then run {plot}.",
  "layout.style.fullInk": "full ink",
  "layout.style.lineweight": "{mm} mm",
  "layout.style.notPlotted": "NOT PLOTTED",
  "layout.style.objectColor": "object color",
  "layout.style.objectLinetype": "object linetype",
  "layout.style.objectWeight": "object weight",
  "layout.style.plotted": "plotted",
  "layout.style.screening": "{percent}% ink",
  "layout.style.sep": ", ",
  "layout.validate.lineweight": "A lineweight cannot be negative.",
  "layout.validate.lockOrUnlock": "{lock} or {unlock}.",
  "layout.validate.nameTaken": "A layout named \"{name}\" already exists.",
  "layout.validate.needsName": "A layout needs a name.",
  "layout.validate.oneOf": "One of: {options}.",
  "layout.validate.orientation": "{portrait} or {landscape}.",
  "layout.validate.override": "\"{value}\" is not valid here. \"{objects}\" uses the object's.",
  "layout.validate.plotStyleOption": "Enter one of: {options}.",
  "layout.validate.scale": "Not a scale. Try {examples}, or a plain ratio.",
  "layout.validate.styleNeedsName": "A style needs a name.",
  "layout.validate.tableNameTaken": "There is already a table named \"{name}\".",
  "layout.validate.tableNeedsName": "A table needs a name.",
  "layout.validate.viewportView": "Name a view, a preset, or {plan}.",
  "layout.echo.alreadyOff.one": "Already off — {count} viewport unchanged.",
  "layout.echo.alreadyOff.other": "Already off — {count} viewports unchanged.",
  "layout.echo.alreadyOn.one": "Already on — {count} viewport unchanged.",
  "layout.echo.alreadyOn.other": "Already on — {count} viewports unchanged.",
  "layout.echo.layerColorReset.one": "\"{layer}\" is back to the layer's color in {count} viewport.",
  "layout.echo.layerColorReset.other":
    "\"{layer}\" is back to the layer's color in {count} viewports.",
  "layout.echo.layerColored.one": "\"{layer}\" is drawn {color} in {count} viewport.",
  "layout.echo.layerColored.other": "\"{layer}\" is drawn {color} in {count} viewports.",
  "layout.echo.layerFrozen.one": "\"{layer}\" is frozen in {count} viewport.",
  "layout.echo.layerFrozen.other": "\"{layer}\" is frozen in {count} viewports.",
  "layout.echo.layerThawed.one": "\"{layer}\" is thawed in {count} viewport.",
  "layout.echo.layerThawed.other": "\"{layer}\" is thawed in {count} viewports.",
  "layout.echo.layerWeight.one": "\"{layer}\" is {mm} mm in {count} viewport.",
  "layout.echo.layerWeight.other": "\"{layer}\" is {mm} mm in {count} viewports.",
  "layout.echo.layerWeightReset.one":
    "\"{layer}\" is back to the layer's lineweight in {count} viewport.",
  "layout.echo.layerWeightReset.other":
    "\"{layer}\" is back to the layer's lineweight in {count} viewports.",
  "layout.echo.previewWithWarnings.one":
    "Preview only — nothing written. {count} thing to look at above.",
  "layout.echo.previewWithWarnings.other":
    "Preview only — nothing written. {count} things to look at above.",
  "layout.echo.sheetDeletedWith.one":
    "Sheet \"{name}\" deleted, with {count} object on it. {undo} puts it back.",
  "layout.echo.sheetDeletedWith.other":
    "Sheet \"{name}\" deleted, with {count} objects on it. {undo} puts it back.",
  "layout.echo.turnedOff.one": "{count} viewport turned off.",
  "layout.echo.turnedOff.other": "{count} viewports turned off.",
  "layout.echo.turnedOn.one": "{count} viewport turned on.",
  "layout.echo.turnedOn.other": "{count} viewports turned on.",
  "layout.echo.viewportsClipped.one": "{count} viewport clipped to a {points}-point boundary.",
  "layout.echo.viewportsClipped.other": "{count} viewports clipped to a {points}-point boundary.",
  "layout.echo.viewportsLayersReset.one": "{count} viewport shows the drawing's own layers again.",
  "layout.echo.viewportsLayersReset.other":
    "{count} viewports show the drawing's own layers again.",
  "layout.echo.viewportsLocked.one": "{count} viewport locked.",
  "layout.echo.viewportsLocked.other": "{count} viewports locked.",
  "layout.echo.viewportsPlanAgain.one": "{count} viewport shows a plan again.",
  "layout.echo.viewportsPlanAgain.other": "{count} viewports show a plan again.",
  "layout.echo.viewportsScaled.one": "{count} viewport set to {scale}.",
  "layout.echo.viewportsScaled.other": "{count} viewports set to {scale}.",
  "layout.echo.viewportsShow.one": "{count} viewport now shows {view}.",
  "layout.echo.viewportsShow.other": "{count} viewports now show {view}.",
  "layout.echo.viewportsUnclipped.one": "{count} viewport is rectangular again.",
  "layout.echo.viewportsUnclipped.other": "{count} viewports are rectangular again.",
  "layout.echo.viewportsUnlocked.one": "{count} viewport unlocked.",
  "layout.echo.viewportsUnlocked.other": "{count} viewports unlocked.",
  "layout.echo.wereAlreadyLocked.one": "{count} was already locked.",
  "layout.echo.wereAlreadyLocked.other": "{count} were already locked.",
  "layout.echo.wereAlreadyOff.one": "{count} was already off.",
  "layout.echo.wereAlreadyOff.other": "{count} were already off.",
  "layout.echo.wereAlreadyOn.one": "{count} was already on.",
  "layout.echo.wereAlreadyOn.other": "{count} were already on.",
  "layout.echo.wereAlreadyUnlocked.one": "{count} was already unlocked.",
  "layout.echo.wereAlreadyUnlocked.other": "{count} were already unlocked.",
  "layout.plot.sentSet.one":
    "Sent {count} sheet to {printer}, each under its own page setup{extras}. {reason}",
  "layout.plot.sentSet.other":
    "Sent {count} sheets to {printer}, each under its own page setup{extras}. {reason}",
  "layout.plot.wroteSet.one": "Plotted {count} sheet to {path}, each under its own page setup.",
  "layout.plot.wroteSet.other": "Plotted {count} sheets to {path}, each under its own page setup.",
  "layout.warn.geometryOffSheet.one":
    "{count} object now falls outside the paper and will not plot. Nothing was moved.",
  "layout.warn.geometryOffSheet.other":
    "{count} objects now fall outside the paper and will not plot. Nothing was moved.",
  "layout.warn.viewportsOffSheet.one":
    "⚠ {count} viewport now falls outside the paper and would plot blank. Nothing was moved — {move} or {stretch} them onto the sheet.",
  "layout.warn.viewportsOffSheet.other":
    "⚠ {count} viewports now fall outside the paper and would plot blank. Nothing was moved — {move} or {stretch} them onto the sheet.",
  /* ⚠ `plotReport` — the PREFLIGHT a drafter reads before the PDF exists.  */
  /*   `commands/layout` ECHOES these, so it could not leave the echo       */
  /*   inventory until they were keyed: a directory that echoes English     */
  /*   produced elsewhere is not done, whatever its own files say.          */
  "plot.warn.viewportNote": "Viewport at {at}: {note}",
  "plot.note.styleTableApplies":
    "Plot style table \"{table}\" applies, so plotted colors and lineweights can differ from the drawing.",
  /* ⛔ A sheet with nothing that will mark the paper. A WARNING rather than a
     refusal: a blank page is a legal artefact, unlike an empty STL, so the
     drafter is told before the sheet is issued and left to decide. */
  "plot.warn.nothingToPlot":
    "Nothing on this sheet will plot — the page will come out blank. A layout needs a viewport (MVIEW) or geometry of its own.",
  "plot.warn.penTableMissing": "This sheet plots through \"{table}\", which this drawing no longer holds, so it plots as the drawing looks.",
  "plot.warn.pastMargins.one": "{count} object reaches past this sheet's margins and will be cut at the border.",
  "plot.warn.pastMargins.other": "{count} objects reach past this sheet's margins and will be cut at the border.",
  "plot.note.noStyleTable": "No plot style table — the sheet plots as the drawing looks.",
  "plot.warn.viewportsOffPaper.one":
    "{count} viewport falls outside the paper and will plot blank.",
  "plot.warn.viewportsOffPaper.other":
    "{count} viewports fall outside the paper and will plot blank.",
  "plot.warn.viewportsOff.one":
    "{count} viewport is switched off and will plot as an empty frame. {mview} turns them back on.",
  "plot.warn.viewportsOff.other":
    "{count} viewports are switched off and will plot as an empty frame. {mview} turns them back on.",
  "plot.note.unplottableLayers.one":
    "{count} layer ({names}) is visible but not plottable — on screen, not on paper.",
  "plot.note.unplottableLayers.other":
    "{count} layers ({names}) are visible but not plottable — on screen, not on paper.",
  /* ⚠ The DEGRADATION notes — what the written file lost, said out loud.       */
  /*   §13.2's lossy-degradation rule: a sheet that came back looking wrong    */
  /*   with no explanation reads as a plotting fault.                         */
  "export.mesh.parametricLost": "Solids were written as a mesh — their parametric definition is not carried by STL or OBJ.",
  "export.mesh.noUnits": "Neither format records units — the file is in drawing units.",
  "export.sat.skippedOpenBody": "Skipped an open or non-manifold body that cannot be written as an ACIS SAT solid.",
  "pdfImport.pick.title": "Import PDF Vector Geometry",
  "pdfImport.pick.label": "PDF files",
  "pdfImport.prompt.base": "Specify insertion point",
  "pdfImport.prompt.scale": "Specify scale factor <1>",
  "pdfImport.echo.empty": "{file} contained no vector geometry to import.",
  "pdfImport.undo.label": "PDF import",
  "pdfImport.echo.imported.one": "Imported {count} vector entity from {file} (page {page}).",
  "pdfImport.echo.imported.other": "Imported {count} vector entities from {file} (page {page}).",
  "ifcBrowser.refuse.none": "No IFC model metadata is attached to this drawing. Import an .ifc file first.",
  "ifcBrowser.echo.summary": "IFC metadata for {file}: {spatial} spatial nodes, {elements} elements, {psets} property sets.",
  "ifcBrowser.prompt.mode": "Inspect IFC model",
  "ifcBrowser.echo.noSpatial": "This IFC file contains no spatial hierarchy nodes.",
  "ifcBrowser.echo.spatialNode": "{indent}[{type}] {name}{elev} ({elements} elements, {psets} Psets)",
  "ifcBrowser.prompt.elementQuery": "Enter element name, tag, or #id",
  "ifcBrowser.echo.noMatches": "No IFC elements matched \"{query}\".",
  "ifcBrowser.prompt.classFilter": "Enter IFC class name to filter (e.g. WALL, DOOR)",
  "plot.note.fontSubstitution": "Plotted with a standard PDF face in place of: {families}. A PDF carries the standard 14 fonts; weight and slant are preserved.",
  "plot.note.glyphSubstitution": "Text was changed to plot with the standard font: {parts}. A plotted sheet carries the WinAnsi character set only.",
  "plot.note.noEquivalent": "no equivalent",
  "plot.note.faceSubstituted": "Font \"{asked}\" plotted as \"{got}\" — the nearest face on this machine.",
  /**
   * ⚠ The FONT's licence (OS/2 fsType: Restricted License), not a failure: the
   * face is installed and draws on screen, and may not be copied into a PDF.
   * Names the font and the reason, and what the sheet carries instead (§13.2).
   */
  "plot.note.faceRestricted":
    "Font \"{font}\" does not permit embedding — its text was plotted with a standard PDF face.",
  /**
   * ⚠⚠ It says "{target} Draft plots at", NOT "the {requested} you asked for".
   * NOTHING IN DRAFT ASKS FOR A DPI — PlotPdfOptions carries loadFont,
   * pointsPerPaperUnit and monochrome; settingsStore has no plot-resolution
   * entry; plotDialogModel has no control for one. A sentence naming a request
   * would print Draft's own constant back to the drafter as their choice, and
   * they would go looking for the setting they supposedly used.
   *
   * ⚠ {target} is SUBSTITUTED, not written out, so it cannot drift from
   * PLOT_TARGET_DPI. A number in prose beside a constant is the rot this page
   * has produced all day.
   *
   * ⚠⚠ BOTH forms name {actual}, and this was WRONG in its first version. The
   * singular named it and the plural did not, on the reasoning that one figure
   * cannot stand for several pages clamping by different amounts. True — but
   * plural variants of ONE key must take the SAME parameters, or a translator
   * into a language with more plural forms has to guess which get it, and
   * placeholdersAgree said so. The fix is not an exemption: the plural names
   * the WORST page and says "or below", which is honest, actionable — it tells
   * a drafter the floor — and strictly more informative than the version that
   * named nothing.
   *
   * ⚠ The reported dpi comes from the scale factor actually used, never from
   * the target: a dpi computed from the target would say 300 on a page that
   * clamped.
   *
   * ⚠⚠ And it says what SURVIVED, per §13.2. A drafter who bins a sound plot
   * because the message sounded total has been harmed, and nothing records it.
   */
  "plot.note.underlayClamped.one":
    "{count} underlay was rendered at {actual} dpi rather than the {target} Draft plots at — the sheet is larger than one image can hold at that resolution. Only the traced background is softer; the geometry is unaffected.",
  "plot.note.underlayClamped.other":
    "{count} underlays were rendered at {actual} dpi or below, rather than the {target} Draft plots at — the sheet is larger than one image can hold at that resolution. Only the traced backgrounds are softer; the geometry is unaffected.",
  "plot.note.shadedAsLinework": "{style} plots as linework: a shaded viewport would have to plot as raster, which Draft does not do.",
  /* ⚠⚠ `availability.ts` — the refusals that GATE a command before it runs. */
  /*   Found by DRIVING: `commands/layout` was fully keyed and `MVIEW`     */
  /*   still refused in English, because the predicate lives here. Fifth   */
  /*   time in three slices that a migrated directory's strings were not   */
  /*   all in it.                                                          */
  "avail.noUndo": "Nothing to undo.",
  "avail.noRedo": "Nothing to redo.",
  "avail.noSheets": "Nothing to plot: this drawing has no sheets. Use {layout} to make one.",
  "avail.needsPaperSpace": "Viewports live on a sheet. Use {layout} to make one current first.",
  "avail.alreadyModel":
    "Model space is already current. {mspace} edits the model THROUGH a viewport on a sheet — use {layout} to make one current first.",
  "avail.noViewportHere":
    "This sheet has no viewport to edit the model through. Use {mview} to make one.",
  "avail.notActivated":
    "Paper space is already current — nothing is activated. Double-click inside a viewport, or run {mspace}, to edit the model through one.",
  "avail.noAttributes":
    "Nothing to extract — no block reference in this drawing has attributes. {attdef} defines one, and it has to be inside the block.",
  "avail.noBlocks": "No block definitions in this drawing. Use {block} to create one.",
  "avail.noSolids": "Nothing to project — the model has no solids.",
  "avail.noMaterials": "This drawing has no materials. Make one in the Materials panel ({materials}).",
  "avail.noSourceEdit": "No source edit is open.",

  /**
   * ⚠⚠ **`commands/annotate` — dimensions, hatches, masks and annotative scale.**
   *
   * Six files, 213 keys, and the whole directory off `UNMIGRATED_PROMPT_FILES`.
   *
   * ## ⚠ The shapes this directory had that a suffix cannot carry
   *
   * | | |
   * |---|---|
   * | ⚠⚠ **`what` as the SUBJECT** | `DIMSTYLE` echoed *"{what} updated"* where `what` was *primary units* or *text*. French agrees the participle with it — *les unités … mises à jour* against *le texte … mis à jour* — so the English is reworded until `{what}` follows a colon and governs nothing |
   * | **a pronoun agreeing with a count** | `TEXTMASK` wrote *"{n} object{s} now draw{s} … {their/its} text"*. ⚠ **Driving had already found both halves wrong in ENGLISH once**; the file's own comment says so. `tPlural` owns the whole sentence now |
   * | **`island(s)`, `object(s)`, `dimension(s)`** | the parenthesised `s`, which `pluralRule`'s header names as the blind spot it cannot detect |
   * | **an ENTITY TYPE in a sentence** | `HATCHEDIT`'s *"That is a {type}, not a hatch"* — the parenthetical rule, met in a third directory |
   * | **a DIMENSION TYPE in a sentence** | `dim.refuse.chainNoExtensionLine` — a second family of nouns needing the same treatment |
   *
   * ## ⚠ What stayed canonical
   *
   * `Lines` `Symbols` `Text` `Fit` `Units` `leaDer` `eXit` `Closed` `Open`
   * `Tick` `Dot` `None` `Above` `Centered` `First` `Second` `Xdatum` `Ydatum`
   * `Normal` `Outer` `Ignore` `Drawing` `ByLayer` `<>` — every one is TYPED, and
   * every `<default>` that shows one has to be retypeable verbatim (§8.1).
   * Undo labels, `ANSI31` and the command names substituted into sentences are
   * canonical too.
   *
   * ⚠⚠ **`dimo.label.*` is the `properties.ts` split again**: `DIMOVERRIDE`'s
   * `Overridable.key` is what a drafter TYPES at `Override [Overshoot/Offset/…]`
   * and `labelKey` is what they READ. They were one `label: string` until this
   * slice.
   *
   * ⚠ `hatch.island.*` is the same split once more — `ISLAND_NAMES` is the typed
   * keyword and was being `.toLowerCase()`d for prose, which works only while the
   * two spellings coincide.
   */
  "anno.echo.allAlreadySupport": "All of them already support {scale}.",
  "anno.echo.allVisibleOff":
    "{command} off — an annotative object is hidden where its scale list does not reach.",
  "anno.echo.allVisibleOn": "{command} on — annotative objects show at every scale.",
  "anno.echo.alreadyOff": "Already not annotative.",
  "anno.echo.alreadyOn": "Already annotative.",
  "anno.echo.autoScaleOff": "{command} off.",
  "anno.echo.autoScaleOn":
    "{command} on — {cannoscale} will add the new scale to whatever is selected.",
  "anno.echo.everyScale":
    "{type} {handle}: every scale (no list — drawn before per-object scale lists existed).",
  "anno.echo.noneSupports":
    "None of them supports {scale}, or it is the only one left (an annotative object must keep at least one).",
  "anno.echo.scaleList": "{type} {handle}: {scales}",
  "anno.echo.scaleOnly": "Annotation scale {scale}.",
  "anno.prompt.allVisible": "Show annotative objects at every scale? <{current}>, or",
  "anno.prompt.annotative": "Annotative",
  "anno.prompt.autoScale":
    "Add the new scale to selected objects on a scale change? <{current}>, or",
  "anno.prompt.objectScale": "Object scale <{current}>, or",
  "anno.prompt.scale": "Annotation scale <{current}>",
  "anno.prompt.selectAnnotative": "Select annotative objects",
  "anno.prompt.selectToMake": "Select objects to make annotative",
  "anno.prompt.whichScale": "Which scale <{current}>",
  "anno.refuse.noScaleList":
    "Those objects have no scale list — they already support every scale. Delete a scale to start one, or re-run {command} to stamp the current scale.",
  "anno.refuse.noneAnnotative": "Nothing there is annotative. Use {command} first.",
  "anno.refuse.notEligible":
    "Nothing there can be annotative — it applies to text, dimensions, hatches and blocks.",
  "anno.validate.scale": "Enter a scale such as 1:50, 1/4\"=1'-0\" or 0.02.",
  "dim.echo.angle": "Angle = {value}",
  "dim.echo.arcLength": "Arc length = {value}",
  "dim.echo.diameter": "Diameter = {value}",
  "dim.echo.leaderNoNote": "Leader placed, with no note.",
  "dim.echo.leaderWithNote": "Leader placed: \"{note}\".",
  "dim.echo.measured": "Dimension = {value}",
  "dim.echo.nothingAdded": "Nothing added.",
  "dim.echo.radius": "Radius = {value}",
  "dim.echo.styleCreated": "Style \"{name}\" created from \"{from}\" and made current.",
  "dim.echo.styleCurrent": "Style \"{name}\" is current — new dimensions take it.",
  "dim.echo.styleRow": "  {marker} {name} text {textHeight}  arrow {arrow}  fit {fit}",
  "dim.echo.styleUpdatedAll":
    "Style \"{name}\" — updated: {what}. Every dimension using it is re-rendered.",
  "dim.echo.styleUpdatedForType": "Style \"{name}\" — updated: {what}, for the type {type} only.",
  "dim.echo.stylesHeading": "Dimension styles:",
  "dim.echo.textStyles": "Text styles: {names}",
  "dim.label.lineColor": "Dimension and extension line color",
  "dim.label.textColor": "Text color",
  "dim.prompt.angleFirst": "Specify first angle endpoint",
  "dim.prompt.angleSecond": "Specify second angle endpoint",
  "dim.prompt.angleVertex": "Specify angle vertex",
  "dim.prompt.angularText": "Angular dimension text <{current}>",
  "dim.prompt.arcLocation": "Specify dimension arc line location",
  "dim.prompt.arrowSize": "Arrow size <{current}>",
  "dim.prompt.arrowhead": "Arrowhead <{current}>",
  "dim.prompt.baselineSpacing": "Baseline spacing <{current}>",
  "dim.prompt.centerMark": "Center mark size, 0 for none <{current}>",
  "dim.prompt.chainBaseline": "Specify second extension line origin from the baseline, or",
  "dim.prompt.chainContinue": "Specify second extension line origin or",
  "dim.prompt.color": "{label} as a hex value or {byLayer} <{current}>",
  "dim.prompt.continueFrom": "Select the dimension to continue from",
  "dim.prompt.decimalPlaces":
    "Decimal places, or {drawing} to follow the drawing's units <{current}>",
  "dim.prompt.extendBeyond": "Extend beyond dimension line <{current}>",
  "dim.prompt.featureLocation": "Specify feature location",
  "dim.prompt.firstLine": "Select first line (or Enter for three points)",
  "dim.prompt.firstOrigin": "Specify first extension line origin",
  "dim.prompt.fit": "Move outside when the space is too small <{current}>",
  "dim.prompt.leaderEndFree": "Specify leader endpoint or",
  "dim.prompt.leaderEndX": "Specify leader endpoint ({axis} datum) or",
  "dim.prompt.leaderEndY": "Specify leader endpoint ({axis} datum) or",
  "dim.prompt.leaderLanding": "Leader landing length <{current}>",
  "dim.prompt.leaderNoteAt": "Specify where the note sits",
  "dim.prompt.leaderNoteText": "Enter the note, or press Enter for a leader with no text",
  "dim.prompt.leaderTarget": "Specify the point the leader points at",
  "dim.prompt.lineLocationOr": "Specify dimension line location or",
  "dim.prompt.lineLocationPlain": "Specify dimension line location",
  "dim.prompt.linearText": "Linear dimension text <{current}>",
  "dim.prompt.footInchForm": "Lengths in feet and inches, or inches only <{current}>",
  "dim.prompt.zeroFeet": "Show zero feet, as in 0'-6\" <{current}>",
  "dim.prompt.metricUnit": "Lengths in millimeters, centimeters or meters <{current}>",
  "dim.prompt.lineweight": "Line weight in mm or {byLayer} <{current}>",
  "dim.prompt.newStyleName": "Enter a name for the new style, copied from \"{from}\"",
  "dim.prompt.originOffset": "Offset from origin <{current}>",
  "dim.prompt.secondLine": "Select second line",
  "dim.prompt.secondOrigin": "Specify second extension line origin",
  /* ── §8.15's jogged radius ─────────────────────────────────────────────── */
  /* ⚠ "Center location" rather than "center point": what the drafter is       */
  /*   giving is where the leader should START, not where the centre is. The   */
  /*   centre is off the sheet, which is the reason this command exists.       */
  "dim.prompt.centerOverride": "Specify center location override",
  "dim.prompt.selectArcForLength": "Select arc",
  "dim.prompt.selectArcOrCircle": "Select arc or circle",
  /* ── §8.16's quick dimension ──────────────────────────────────────────── */
  /* ⚠ Carries its default, as every other `dim.prompt` with one does. QDIM    */
  /*   derives the run's AXIS rather than asking, so the MODE is the only      */
  /*   thing left to ask, and a prompt that hides its default makes the        */
  /*   drafter press Enter to find out what they agreed to.                    */
  "dim.prompt.qdimMode": "Dimension type <{current}>",
  "dim.prompt.styleGroup": "Style \"{where}\" [{options}]",
  "dim.prompt.styleName": "Enter style name <{current}>",
  "dim.prompt.styleOption": "Enter an option <{current}>, or",
  "dim.prompt.styleToEdit": "Enter style name to edit <{current}>",
  "dim.prompt.styleToSet": "Enter the style to make current",
  "dim.prompt.textGap": "Offset from dimension line <{current}>",
  "dim.prompt.textHeight": "Text height <{current}>",
  "dim.prompt.textJustify": "Horizontal text placement <{current}>",
  "dim.prompt.textPlacement": "Vertical text placement <{current}>",
  "dim.prompt.textPlain": "Enter dimension text ({token} is the measurement)",
  "dim.prompt.textStyle": "Text style <{current}>",
  "dim.prompt.textWithMeasure": "Enter dimension text ({token} is the measurement, {measured})",
  "dim.prompt.typeToVary": "Dimension type to vary",
  "dim.refuse.chainAngular":
    "An angular dimension cannot be continued here. A chain of them shares a vertex and stacks by arc radius rather than by offset, which is a different construction — place each one on its own.",
  "dim.refuse.chainNoExtensionLine":
    "That dimension has no extension line to continue from ({type}). Continue from a linear or aligned dimension.",
  "dim.refuse.linesParallel": "Those lines are parallel — there is no angle between them.",
  "dim.refuse.needArcOrCircle": "A radius or diameter needs an arc or a circle.",
  /* ── §8.14's arc length ───────────────────────────────────────────────── */
  /* ⚠ Its OWN sentence, for the reason §8.13's pair below have theirs: the    */
  /*   restriction is narrower than §8.7's, not the same one. A circle is a     */
  /*   legal target for a radius and not for an arc length, so refusing one     */
  /*   with "needs an arc or a circle" would name a shape this command had      */
  /*   just rejected.                                                           */
  "dim.refuse.arcLengthNeedsArc": "An arc length needs an arc.",
  /* ── §8.13's centre marks and centrelines ────────────────────────────── */
  /* ⚠⚠ NOT shared with §8.7's `needArcOrCircle`, and the first build was.     */
  /*   The RESTRICTION is the same; the SENTENCE is not. Driving it in the app  */
  /*   is what showed why: CENTERMARK refused a line by saying "A radius or     */
  /*   diameter needs an arc or a circle" — naming two commands the drafter had */
  /*   not run. One rule, two subjects, two sentences.                          */
  "dim.refuse.centerMarkNeedsArcOrCircle": "A center mark needs an arc or a circle.",
  "dim.refuse.centerMarkSizeZero":
    "The current dimension style draws no center mark (size 0). DIMSTYLE sets it.",
  "dim.refuse.needLine": "A center line needs a straight line.",
  "dim.refuse.centerLineSameLine": "That is the same line. A center line needs two.",
  "dim.refuse.centerLineDegenerate":
    "Those two lines have no center line between them — they run in opposite directions.",
  "dim.prompt.centerLineFirst": "Select the first line",
  "dim.prompt.centerLineSecond": "Select the second line",
  "dim.echo.centerMarkPlaced": "Center mark placed.",
  "dim.echo.centerLinePlaced": "Center line placed.",
  "dim.refuse.needLineHere": "Angular dimensions need a line here.",
  "dim.refuse.needLineOrThreePoints":
    "Angular dimensions need a line here. Use the three-point mode instead.",
  "dim.refuse.noSuchStyle": "No dimension style named \"{name}\".",
  "dim.refuse.noSuchTextStyle": "No text style named \"{name}\".",
  "dim.refuse.notADimension": "That is not a dimension.",
  "dim.refuse.nothingToContinue":
    "There is no dimension to continue from. Place a linear or aligned dimension first.",
  /* ⚠⚠ NOT shared with `nothingToContinue`, which refuses an empty DRAWING.  */
  /*   This one refuses a non-empty SELECTION whose objects have no point to   */
  /*   measure to — the drafter picked things and got nothing, and "place a    */
  /*   dimension first" would be advice they have already taken.               */
  "dim.refuse.qdimNoFeatures":
    "A quick dimension needs points to measure between — nothing in that selection has any.",
  "dim.validate.answer": "Answer {options}.",
  "dim.validate.arrowSizeNotNegative": "Arrow size cannot be negative.",
  "dim.validate.baselinePositive": "Baseline spacing must be greater than zero.",
  "dim.validate.centerMarkNotNegative": "A center mark cannot be smaller than nothing.",
  "dim.validate.color": "A color is #rrggbb, or {byLayer}.",
  "dim.validate.decimalPlaces": "Enter a whole number of decimal places, or {drawing}.",
  "dim.validate.distanceNotNegative": "A distance cannot be negative.",
  "dim.validate.gapNotNegative": "A gap cannot be negative.",
  "dim.validate.lineweight": "A lineweight is a width in millimeters, or {byLayer}.",
  "dim.validate.styleGroup": "Answer one of: {options}.",
  "dim.validate.styleNameTaken": "A dimension style named \"{name}\" already exists.",
  "dim.validate.styleOption": "Enter one of: {options}.",
  "dim.validate.textHeightPositive": "Text height must be greater than zero.",
  "dim.what.fit": "fit",
  "dim.what.leaderLanding": "leader landing",
  "dim.what.lines": "lines",
  "dim.what.symbols": "symbols and arrows",
  "dim.what.text": "text",
  "dim.what.units": "primary units",
  "dimo.affix.none": "none",
  "dimo.echo.nothingToClear": "Nothing to clear — none of the selection overrides anything.",
  "dimo.label.arrowSize": "Arrow size",
  "dimo.label.arrowhead": "Arrowhead",
  "dimo.label.baselineSpacing": "Baseline spacing",
  "dimo.label.centerMark": "Center mark size, 0 for none",
  "dimo.label.decimalPlaces": "Decimal places",
  "dimo.label.extendBeyond": "Extend beyond dimension line",
  "dimo.label.fit": "Move outside when the space is too small",
  "dimo.label.leaderLanding": "Leader landing length",
  "dimo.label.lineColor": "Dimension and extension line color",
  "dimo.label.originOffset": "Offset from origin",
  "dimo.label.prefix": "Text prefix",
  "dimo.label.suffix": "Text suffix",
  "dimo.label.footInchForm": "Lengths in",
  "dimo.label.zeroFeet": "Show zero feet",
  "dimo.label.metricUnit": "Lengths in",
  "dimo.label.textColor": "Text color",
  "dimo.label.textGap": "Offset from dimension line",
  "dimo.label.textHeight": "Text height",
  "dimo.label.textJustify": "Horizontal text placement",
  "dimo.label.textPlacement": "Vertical text placement",
  "dimo.prompt.color": "{label} as a hex value or {byLayer} <{current}>",
  "dimo.prompt.decimalPlaces":
    "Decimal places, or {drawing} to follow the drawing's units <{current}>",
  "dimo.prompt.groupProperty": "{group} property",
  "dimo.prompt.override": "Override [{options}]",
  "dimo.prompt.select": "Select dimensions to override",
  "dimo.prompt.value": "{label} <{current}>",
  "dimo.refuse.noDimensions":
    "No dimensions in the selection — an override is a property of a dimension.",
  "dimo.validate.answer": "Answer {options}.",
  "dimo.validate.color": "A color is #rrggbb, or {byLayer}.",
  "dimo.validate.decimalPlaces": "Enter a whole number of decimal places, or {drawing}.",
  "dimo.validate.greaterThan": "{label} must be greater than {min}.",
  "dimo.validate.notNegative": "{label} cannot be negative.",
  "dimo.validate.override": "Answer {options}, {clear} or {exit}.",
  "hatch.describe.pattern":
    "{pattern}, scale {scale}, angle {angle}°, origin {origin}, {islands} islands",
  "hatch.describe.solid": "{pattern}, {islands} islands",
  "hatch.describe.gradient": "Gradient ({kind}: {color1} -> {color2}), {islands} islands",
  "material.preset.prompt.choose": "Choose PBR material preset",
  "material.preset.echo.created": "Created preset material {name}.",
  "material.preset.echo.assigned.one": "Assigned preset material {name} to {count} object.",
  "material.preset.echo.assigned.other": "Assigned preset material {name} to {count} objects.",
  "gradient.prompt.style": "Choose gradient style",
  "gradient.prompt.color1": "Enter first gradient color <#1e40af>",
  "gradient.prompt.color2": "Enter second gradient color <#93c5fd>",
  "gradient.prompt.angle": "Enter gradient angle in degrees <0>",
  "gradient.validate.color": "Enter a #rrggbb hex color or standard color name (red, green, blue, yellow, cyan, magenta, white, black, gray).",
  "gradient.echo.created": "Applied {kind} gradient fill ({color1} to {color2}).",
  "hatch.echo.gapSet":
    "Gap tolerance {value}. Gaps up to this are bridged when a boundary is found.",
  "hatch.echo.constructionOff":
    "Construction lines no longer bound a hatch — XLINE and RAY are ignored when a boundary is found.",
  "hatch.echo.constructionOn":
    "Construction lines now bound a hatch — an XLINE or RAY closes a region like any other edge.",
  "hatch.echo.gapZero": "Gap tolerance 0 — boundary lines must actually meet.",
  "hatch.echo.hatchedPlain": "Hatched with {pattern}.",
  "hatch.echo.is": "Hatch: {hatch}",
  "cmd.annotate.hatchimport.title": "Hatch Import",
  "hatchImport.pick.title": "Import Hatch Patterns",
  "hatchImport.pick.label": "Hatch patterns (.pat)",
  "hatchImport.refuse.unreadable": "That file could not be read.",
  "hatchImport.prompt.units": "Units the file is written in <Inches>",
  "hatchImport.validate.oneOf": "One of: {options}.",
  "hatchImport.echo.added.one": "{count} pattern imported",
  "hatchImport.echo.added.other": "{count} patterns imported",
  "hatchImport.echo.kept.one": "{count} name already in this drawing, kept: {names}",
  "hatchImport.echo.kept.other": "{count} names already in this drawing, kept: {names}",
  "hatchImport.echo.issues.one": "{count} line could not be read, on line {lines}",
  "hatchImport.echo.issues.other": "{count} lines could not be read, on lines {lines}",
  "hatchImport.echo.none": "That file defines no hatch patterns.",
  "hatch.echo.patterns": "Patterns: {names}",
  "hatch.island.ignore": "ignore",
  "hatch.island.normal": "normal",
  "hatch.island.outer": "outer",
  "hatch.prompt.construction": "Do construction lines bound a hatch?",
  "hatch.prompt.gapTolerance": "Hatch gap tolerance <{current}>",
  "hatch.prompt.internalPoint": "Pick an internal point or",
  "hatch.prompt.islandDetection": "Island detection <{current}>",
  "hatch.prompt.optionToChange": "Enter an option to change <Enter to finish>, or",
  "hatch.prompt.patternAngle": "Specify the pattern angle",
  "hatch.prompt.patternName": "Enter pattern name <{current}>",
  "hatch.prompt.patternOrigin": "Specify the pattern origin",
  "hatch.prompt.patternScale": "Enter pattern scale <{current}>",
  "hatch.prompt.selectBoundary": "Select closed boundary objects",
  "hatch.prompt.selectToEdit": "Select the hatch to edit",
  "hatch.refuse.noClosedBoundary":
    "None of those form a closed boundary. Hatch needs closed polylines, circles or rectangles — or pick a point inside the area instead.",
  "hatch.refuse.noSuchPattern": "No pattern named \"{name}\".",
  "hatch.refuse.notAHatch": "That is not a hatch ({type}).",
  "hatch.refuse.notEnclosed":
    "That point is not inside a closed area. Nothing visible encloses it — check for a gap in the boundary, or raise the gap tolerance with {command}.",
  "hatch.refuse.nothingThere": "Nothing at that point.",
  "hatch.validate.gapNotNegative": "The gap tolerance cannot be negative.",
  "hatch.validate.oneOf": "One of: {options}.",
  "hatch.validate.scalePositive": "The pattern scale must be greater than zero.",
  "sketchmax.prompt.limit": "Most vertices in one stroke <{current}>",
  "sketchmax.validate.range": "Enter a whole number between {min} and {max}.",
  "sketchmax.echo.set": "A sketch stroke keeps at most {value} vertices.",
  "sketchmax.echo.setHigh":
    "A sketch stroke keeps at most {value} vertices. That records finely; a polyline that long is hard to grip-edit.",
  "autosave.echo.on.one": "Recovery copies on — a drawing with unsaved changes is copied, apart from its file, after {count} minute.",
  "autosave.echo.on.other": "Recovery copies on — a drawing with unsaved changes is copied, apart from its file, after {count} minutes.",
  "autosave.echo.off": "Recovery copies off — a crash now loses everything since the last save.",
  "savetime.prompt.minutes": "Minutes of unsaved work before a recovery copy <{current}>",
  "savetime.validate.range": "Enter a whole number of minutes from {min} to {max}. AUTOSAVE turns recovery copies off.",
  "savetime.echo.set.one": "A recovery copy is made after {count} minute of unsaved work.",
  "savetime.echo.set.other": "A recovery copy is made after {count} minutes of unsaved work.",
  "sketch.prompt.increment": "Record increment <{size}>",
  "sketch.prompt.penDown": "Pen down",
  "sketch.prompt.penDownAgain": "Pen down again, or press Escape to finish",
  "sketch.prompt.penUp": "Sketch, then click to lift the pen",
  "sketch.refuse.increment": "A record increment has to be greater than zero.",
  "sketch.echo.emptyStroke": "The pen did not move — nothing drawn.",
  "sketch.echo.nothingDrawn": "Nothing was sketched.",
  "sketch.echo.coarsened":
    "That stroke reached the vertex limit, so the increment was doubled to keep it editable.",
  "sketch.echo.drawn.one": "Sketched — {count} stroke.",
  "sketch.echo.drawn.other": "Sketched — {count} strokes.",
  "mask.prompt.internalPoint": "Pick a point inside the area to mask, or",
  "mask.prompt.selectBoundary": "Select closed objects to mask",
  "mask.refuse.noClosedBoundary":
    "None of those form a closed boundary. A mask needs closed polylines, circles or rectangles — or pick a point inside the area instead.",
  "mask.echo.masked": "Masked. Use {command} if anything still draws over it.",
  "textmask.action.clear": "clear the mask",
  "textmask.action.maskIt": "mask it",
  "textmask.action.maskThem": "mask them",
  "textmask.prompt.select": "Select text or dimensions to mask",
  "textmask.refuse.notMaskable":
    "Nothing there is text or a dimension. A background mask hides geometry behind GLYPHS; everything else is the geometry.",
  "anno.echo.autoScaleAdded.one": "{command}: {scale} added to {count} selected object.",
  "anno.echo.autoScaleAdded.other": "{command}: {scale} added to {count} selected objects.",
  "anno.echo.couldNotBe.one": "{count} could not be.",
  "anno.echo.couldNotBe.other": "{count} could not be.",
  "anno.echo.noLongerAnnotative.one": "{count} object is no longer annotative.",
  "anno.echo.noLongerAnnotative.other": "{count} objects are no longer annotative.",
  "anno.echo.nowAnnotative.one": "{count} object is now annotative.",
  "anno.echo.nowAnnotative.other": "{count} objects are now annotative.",
  "anno.echo.scaleAdded.one": "{scale} added to {count} object.",
  "anno.echo.scaleAdded.other": "{scale} added to {count} objects.",
  "anno.echo.scaleRemoved.one": "{scale} removed from {count} object.",
  "anno.echo.scaleRemoved.other": "{scale} removed from {count} objects.",
  "anno.echo.scaleSetResized.one": "Annotation scale {scale}. {count} annotative object resized.",
  "anno.echo.scaleSetResized.other":
    "Annotation scale {scale}. {count} annotative objects resized.",
  "dimo.echo.cleared.one":
    "Cleared the overrides on {count} dimension; it follows its style again.",
  "dimo.echo.cleared.other":
    "Cleared the overrides on {count} dimensions; they follow their style again.",
  "dimo.echo.nowOverride.one":
    "{count} dimension now overrides {label}; every other property still follows the style.",
  "dimo.echo.nowOverride.other":
    "{count} dimensions now override {label}; every other property still follows the style.",
  "hatch.echo.hatchedWithIslands.one": "Hatched with {pattern}, {count} island.",
  "hatch.echo.hatchedWithIslands.other": "Hatched with {pattern}, {count} islands.",
  "hatch.echo.openIgnored.one": "{count} open object ignored.",
  "hatch.echo.openIgnored.other": "{count} open objects ignored.",
  "hatch.refuse.tooManyEdges.one":
    "There is {count} edge near that point and the search looks at {limit} at most. Select the boundary objects instead, or zoom in and hatch a smaller area.",
  "hatch.refuse.tooManyEdges.other":
    "There are {count} edges near that point and the search looks at {limit} at most. Select the boundary objects instead, or zoom in and hatch a smaller area.",
  "textmask.echo.off.one": "{count} object no longer draws a background behind its text.",
  "textmask.echo.off.other": "{count} objects no longer draw a background behind their text.",
  "textmask.echo.on.one": "{count} object now draws a background behind its text.",
  "textmask.echo.on.other": "{count} objects now draw a background behind their text.",
  "textmask.prompt.subject.one": "A background mask on {count} object",
  "textmask.prompt.subject.other": "A background mask on {count} objects",
  "textmask.prompt.subjectSome.one": "A background mask on {count} object ({masked} already masked)",
  "textmask.prompt.subjectSome.other": "A background mask on {count} objects ({masked} already masked)",

  /**
   * ⚠⚠ **`commands/layer` — the first directory off BOTH inverted inventories.**
   *
   * 4 files, 83 keys, and ZERO structural echo blockers — checked before the
   * slice was chosen rather than discovered at the end of it. `layout` and
   * `annotate` each left the prompt list only; this is the first directory that
   * is provably done across all three reaches.
   *
   * ## ⚠ Two more typed-keyword-lowered-into-prose defects
   *
   * `LAYER`'s state branch built its prompt as
   * `` `Enter layer name to ${res.keyword.toLowerCase()}` `` — the typed keyword
   * `OFf`, `LOck`, `Thaw` lowered into a sentence. That works only while the two
   * spellings coincide, which is exactly what translating ends. `layer.pick.*`
   * is six infinitives now, so French can put them after *à* without agreeing
   * anything, and `OFf` stays what a drafter types.
   *
   * ⚠ `styleCommands`' `pickLayer(ctx, "Enter layer name to restyle")` took a
   * prompt STRING; it takes a `StringKey` now, the same shape `properties.ts`
   * and `DIMOVERRIDE` use.
   *
   * ## ⚠⚠ `linetype.*` — a producer outside the directory, the SEVENTH
   *
   * `STANDARD_LINETYPES` in `engine/scene/linetype.ts` carried a `description`
   * that `LINETYPE` echoes. It is `descriptionKey` now.
   *
   * > ⚠ **The ASCII art is a PICTURE of the dash pattern and never moves.**
   * > Only the leading word translates, so a French table reads
   * > `Dashed       Tirets __ __ __` — canonical NAME beside a translated
   * > description. The name is what a drafter types and what a layer stores.
   */
  "layer.echo.created": "Layer \"{name}\" created.",
  "layer.echo.deleted": "Layer \"{name}\" deleted.",
  "layer.echo.nowCurrent": "{name} is now the current layer.",
  "layer.echo.nowUnder":
    "\"{name}\" is now under \"{parent}\" — turning {parent} off, freezing or locking it now reaches this layer too.",
  "layer.echo.topLevel": "\"{name}\" is a top-level layer again.",
  "layer.pick.child": "Enter the CHILD layer name",
  "layer.pick.delete": "Enter layer name to delete",
  "layer.pick.destination": "Enter destination layer name",
  "layer.pick.freeze": "Enter layer name to freeze",
  "layer.pick.lock": "Enter layer name to lock",
  "layer.pick.makeCurrent": "Enter layer name to make current",
  "layer.pick.recolour": "Enter layer name to recolour",
  "layer.pick.restyle": "Enter layer name to restyle",
  "layer.pick.thaw": "Enter layer name to thaw",
  "layer.pick.turnOff": "Enter layer name to turn off",
  "layer.pick.turnOn": "Enter layer name to turn on",
  "layer.pick.unlock": "Enter layer name to unlock",
  "layer.prompt.color": "Enter color (CSS hex or name) <{current}>",
  "layer.prompt.newName": "Enter name for new layer",
  "layer.prompt.option": "Enter an option",
  "layer.prompt.parent": "Enter its parent layer, or {none} <{current}>",
  "layer.prompt.pick": "{what} <{current}>",
  "layer.prompt.selectObjects": "Select objects",
  "layer.refuse.cannotDelete": "Cannot delete \"{name}\": {reason}",
  "layer.refuse.freezeCurrent": "The current layer cannot be frozen.",
  "layer.refuse.frozenCannotBeCurrent": "\"{name}\" is frozen and cannot be made current.",
  "layer.refuse.nothingMovable": "Nothing movable in that selection.",
  "layer.refuse.ownParent": "A layer cannot be its own parent.",
  "layer.refuse.parentLoop": "That would make a loop — \"{parent}\" is already under \"{child}\".",
  "layer.validate.color": "That is not a usable color.",
  "linetype.center": "Center ____ _ ____",
  "linetype.continuous": "Solid line",
  "linetype.dashDot": "Dash dot __ . __",
  "linetype.dashed": "Dashed __ __ __",
  "linetype.divide": "Divide ____ . . ____",
  "linetype.dot": "Dot . . . . .",
  "linetype.hidden": "Hidden _ _ _ _",
  "linetype.hidden2": "Hidden half _ _ _ _",
  "linetype.hidden4": "Hidden quarter _ _ _ _",
  "linetype.center2": "Center half ___ _ ___",
  "linetype.phantom2": "Phantom half ___ _ _ ___",
  "linetype.phantom": "Phantom ____ _ _ ____",
  "rename.echo.layerOnly": "Layer {from} renamed to {to}.",
  "rename.echo.blockRenamed": "Block {from} renamed to {to}, and every insertion followed.",
  "rename.echo.sheetRenamed": "Sheet {from} renamed to {to}.",
  "rename.echo.styleRenamed":
    "Style {from} renamed to {to}, and everything using it moved with it.",
  "rename.prompt.newName": "Enter the new name for {from}",
  /**
   * ⚠ NO bracket list — the prompt carries a real `keywords:` array now and
   * `prompt.line.keywords` renders `[…]`, as it does for every other prompt.
   * Writing its own was what kept its words out of the surface census.
   */
  "rename.prompt.what": "Rename what?",
  "rename.prompt.whichLayer": "Rename which layer? [{names}]",
  "rename.prompt.whichStyle": "Rename which style? [{names}]",
  "rename.prompt.whichBlock": "Rename which block? [{names}]",
  "rename.prompt.whichSheet": "Rename which sheet? [{names}]",
  "rename.refuse.noSuchLayer": "No layer by that name.",
  "rename.refuse.noSuchStyle": "No style by that name.",
  "rename.refuse.noSuchBlock": "No block by that name.",
  "rename.refuse.noSuchSheet": "No sheet by that name.",
  /**
   * ⚠ NOT `avail.noSheets`, which opens "Nothing to plot" — true where PLOT uses
   * it and a non-sequitur to a drafter who is renaming.
   */
  "rename.refuse.noSheets": "This drawing has no sheets. Use {layout} to make one.",
  "rename.refuse.reservedLayer":
    "Layer {name} cannot be renamed — block geometry drawn on it inherits the layer it is inserted onto.",
  "rename.refuse.reservedStyle":
    "{name} cannot be renamed — it is what every entity falls back to when its own style has gone.",
  "rename.validate.what": "Answer {options}.",
  "style.echo.availableLinetypes": "Available linetypes:",
  "style.echo.colorByLayer": "New objects take their layer's color.",
  "style.echo.colorSet": "New objects are {value}.",
  "style.echo.layerLinetype": "Layer \"{name}\" is now {linetype}.",
  "style.echo.layerLineweightHairline":
    "Layer \"{name}\" is now {mm} mm — {command} is off, so it draws hairline until you turn it on.",
  "style.echo.layerWeightSet": "Layer \"{name}\" is now {mm} mm.",
  "style.echo.linetypeByLayer": "New objects take their layer's linetype.",
  "style.echo.linetypeRow": "  {name} {description}",
  "style.echo.linetypeSet": "New objects are drawn {value}.",
  "style.echo.linetypes": "Linetypes: {names}",
  "style.echo.lineweightByLayer": "New objects take their layer's lineweight.",
  "style.echo.lineweights": "Standard lineweights: {weights} mm, or {byLayer}.",
  "style.echo.ltscaleSet": "{command} set to {value} for this drawing.",
  "style.echo.plinegenContinuous": "Pattern runs continuously — a corner may fall in a gap.",
  "style.echo.plinegenRestart": "Pattern restarts at each vertex — corners are always solid.",
  "style.echo.snapped": "Snapped to the nearest standard weight: {mm} mm.",
  "style.echo.standardWeights": "Standard weights (mm): {weights}",
  "style.echo.weightSet": "New objects are drawn at {mm} mm.",
  "style.prompt.color": "Enter color as #rrggbb or {byLayer} <{current}>",
  "style.prompt.layerLinetype": "Enter linetype name <{current}>",
  "style.prompt.layerLineweight": "Enter lineweight in mm <{current}>",
  "style.prompt.linetype": "Enter linetype name <{current}>",
  "style.prompt.lineweight": "Enter lineweight in mm or {byLayer} <{current}>",
  "style.prompt.ltscale": "Enter new linetype scale factor <{current}>",
  "style.prompt.plinegenOff": "Dash pattern across vertices is restarted",
  "style.prompt.plinegenOn": "Dash pattern across vertices is continuous",
  "style.refuse.linetypeUnknown": "No linetype named \"{name}\".",
  "style.refuse.noSuchLinetypeHint": "No linetype named \"{name}\". Use {command} to list them.",
  "style.validate.color": "A color is #rrggbb, or {byLayer}.",
  "style.validate.lineweightRange": "Lineweight must be between {min} and {max} mm.",
  "style.validate.ltscalePositive": "The scale factor must be greater than zero.",
  "style.validate.weightWord": "A lineweight is a width in millimeters, or {byLayer}.",
  "rename.echo.layerRenamedWith.one":
    "Layer {from} renamed to {to}, and {count} object moved with it.",
  "rename.echo.layerRenamedWith.other":
    "Layer {from} renamed to {to}, and {count} objects moved with it.",

  /**
   * ⚠⚠ **`commands/draw` — the primitive surface, and the second directory off
   * BOTH inverted inventories.** LINE, CIRCLE, ARC, ELLIPSE, SPLINE, POLYLINE,
   * RECTANGLE, POLYGON, POINT, TEXT, TABLE, XLINE, DIVIDE, MEASURE.
   *
   * ⚠ It was ALREADY off `UNMIGRATED_PROMPT_FILES` before this slice; what was
   * left was its echoes. The one structural echo — `tableCommands`'s `refusal` —
   * turned out to come from `mergeRefusal`, **which was already fully keyed**, so
   * the wrapper is an honest `…Message` rather than a contortion. That was
   * checked and reported BEFORE the slice was written.
   *
   * ## ⚠⚠ Four shapes here that no suffix can carry
   *
   * | | |
   * |---|---|
   * | **a TRANSLATED noun in a hole with `(s)` glued on** | `XLINE` wrote `` `${count} ${noun}(s) drawn.` `` where `noun` was already `t(…)`. French needs the participle to agree with it as well — *3 droites tracées* — so it is one plural family per noun |
   * | **a noun AND a verb in one sentence** | `DIVIDE` wrote *"A {type} has no length to {verb} along"*. The type is a parenthetical now and the verb is two whole keys, because *diviser* and *mesurer* inflect the sentence differently |
   * | **`column(s) × row(s)`** | the parenthesised dodge TWICE in one sentence, neither count able to drive the other's form. Two `tPlural` calls compose the size |
   * | **`{doing === "insert" ? "inserted" : "deleted"}` beside `row`/`column`** | four whole sentences, because the participle agrees with *ligne* and *colonne* |
   *
   * ⚠ `STYLE_LABEL` (`Cross`, `Square`), the justification keys and the point
   * size modes are TYPED keywords `chooseKeyword` offers, so they stay canonical
   * and the drafter reads back what they typed.
   */
  "circle.refuse.coincident": "Those points are coincident.",
  "circle.refuse.noTangentCircle": "No circle of radius {radius} is tangent to both — try another radius, or pick nearer where it should touch.",
  "circle.refuse.notTangentable": "A tangent circle can touch a line, an arc or a circle — pick one of those.",
  "circle.refuse.collinearArc": "Those three points are collinear — no arc passes through them.",
  "circle.refuse.collinearCircle":
    "Those three points are collinear — no circle passes through them.",
  "divide.echo.blockList": "Blocks: {names}",
  "divide.refuse.lockedLayer": "That object is on a locked layer.",
  "divide.refuse.noLength": "That object has no length.",
  "divide.refuse.notDivisible":
    "That object has no length to divide along ({type}). Pick a line, arc, circle, ellipse, polyline or spline.",
  "divide.refuse.nothingThere": "Nothing there.",
  "divide.refuse.nothingToPlace": "Nothing to place — the interval is longer than the object.",
  "ellipse.refuse.atCenter": "That is the center — an axis needs a length.",
  "ellipse.refuse.axisNoLength": "Those points are coincident — an axis needs a length.",
  "ellipse.refuse.collapsed": "That collapses the ellipse — it needs two non-zero axes.",
  "ellipse.refuse.noSweep": "Those angles are the same — an arc needs a sweep.",
  "line.refuse.needSegment": "Draw at least one segment before closing.",
  "line.refuse.noSegmentsToUndo": "All segments already undone.",
  "measure.refuse.notDivisible":
    "That object has no length to measure along ({type}). Pick a line, arc, circle, ellipse, polyline or spline.",
  "point.echo.sizeAbsolute":
    "Points draw {value} drawing units across — they grow and shrink with the drawing.",
  "point.echo.sizeRelative":
    "Points draw at {value}% of the viewport height — the same size at any zoom.",
  "point.echo.style": "Points draw as {style} — every point in the drawing, at once.",
  "point.prompt.first": "Specify a point",
  "point.prompt.next": "Specify next point",
  "point.prompt.sizeAbsolute": "Size in drawing units <{current}>",
  "point.prompt.sizeMode": "Point size measured in",
  "point.prompt.sizeRelative": "Size as a percentage of the viewport height <{current}>",
  "point.validate.sizeAbsolute": "An absolute size must be greater than zero.",
  "point.validate.sizeRelative": "A relative size is between 0 and 100 percent of the viewport.",
  "polygon.echo.drawn": "{sides}-sided polygon.",
  "polyline.note.collinearStraight": "Those points are collinear — adding a straight span instead.",
  "polyline.refuse.needTwo": "A polyline needs at least two vertices.",
  "polyline.refuse.nothingToUndo": "Nothing to undo.",
  "rectangle.refuse.degenerate": "A rectangle needs non-zero width and height.",
  "spline.refuse.alreadyFit": "That is already a fit point.",
  "spline.refuse.closedNeedsThree": "A closed spline needs at least three points.",
  "spline.refuse.needsTwo": "A spline needs at least two points — erase it instead.",
  "spline.refuse.noneSelected": "No spline selected. {command} edits splines.",
  "spline.refuse.samePoint": "That is the previous point — a spline needs distinct points.",
  "table.echo.cellReport":
    "{cell} — {tier} tier. Height {height} ({heightFrom}), {align} ({alignFrom}).",
  "table.echo.columnDeleted": "Column {at} deleted.",
  "table.echo.columnInserted": "Column {at} inserted.",
  "table.echo.created":
    "Table: {size}, {first} to {last}. Double-click a cell to fill it in, or run {command}.",
  "table.echo.fitted": "Columns fitted: {widths}.",
  "table.echo.merged": "{from} to {to} is now one cell, addressed as {as}.",
  "table.echo.rowDeleted": "Row {at} deleted.",
  "table.echo.rowInserted": "Row {at} inserted.",
  "table.echo.unmerged":
    "Unmerged. The cells underneath keep whatever text they had before the merge.",
  "table.from.cell": "this cell",
  "table.from.style": "the style",
  "table.prompt.cellName": "Enter cell (e.g. {example})",
  "table.prompt.columnNumber": "Column (1 to {limit}, where 1 is {first})",
  "table.prompt.rowNumber": "Row number (1 to {limit})",
  "table.prompt.unmergeWhich": "Unmerge which cell",
  "table.refuse.needColumn": "A table needs at least one column. Erase the table instead.",
  "table.refuse.needRow": "A table needs at least one row. Erase the table instead.",
  "table.refuse.noTableThere": "No table there.",
  "table.refuse.noneSelected": "Nothing selected is a table.",
  "table.refuse.notMerged": "{cell} is not part of a merged cell.",
  "table.refuse.onEdge": "That is on the table's edge rather than in a cell.",
  "table.refuse.onlyGoesTo": "This table only goes to {last}.",
  "text.echo.justification": "Justification: {key}.",
  "text.echo.styleBold": "  bold",
  "text.echo.styleCreated": "Style \"{name}\" created and made current.",
  "text.echo.styleItalic": "  italic",
  "text.echo.styleList": "Text styles: {names}",
  "text.echo.styleRow": "  {name} {font}  height {height}  width {width}",
  /**
   * ⚠⚠ **INFO, not error — the drafter can already see it.** They edited
   * deliberately, the formatting vanished in front of them, and the drawing is
   * correct. *This sentence explains WHY; it does not alert.*
   * `fileImport.echo.hidden` is the precedent.
   *
   * ⚠⚠ **It fires on 3.4% of single-character edits and very nearly fired on
   * ALL of them.** The first implementation of "an ambiguous edit degrades to
   * plain" reported a loss on **834 of 834** typo fixes across the thirteen
   * formatted texts in the real drawings — every keystroke, on the title blocks
   * the feature exists for. *A message that fires always is one nobody reads.*
   *
   * ⚠ The fix was containment, not wording: a replacement STRICTLY INSIDE one
   * run is unambiguous, because the run's own characters surround it on both
   * sides. What remains is edits crossing a run BOUNDARY, which is where the
   * loss is real. Insertions never fire; unformatted text never fires.
   *
   * ⚠ Once per edit, not per run — and it says the text is unchanged, because
   * it is. *A correct drawing that has lost an emphasis is not a damaged one*,
   * the same distinction `dxfExport.degraded.textRuns` draws at the other door.
   */
  "text.echo.runsDropped":
    "Your text is unchanged \u2014 the edit crossed the edge of a formatted run, so that formatting was not carried over. Nothing else about the text has moved.",
  "text.echo.styleUpdated": "Style \"{name}\" updated — every text using it is restyled.",
  "text.echo.stylesHeading": "Text styles:",
  "text.height.variable": "variable",
  "text.refuse.noneSelected": "No text selected. {command} edits text objects.",
  "xline.echo.bisector": "Bisector at {angle}°.",
  "xline.refuse.armNoDirection": "An arm has no direction — pick points clear of the vertex.",
  "xline.refuse.samepoints": "Those two points are the same — there is no direction.",
  "divide.echo.blocksPlaced.one": "{count} block reference placed along the object ({type}).",
  "divide.echo.blocksPlaced.other": "{count} block references placed along the object ({type}).",
  "divide.echo.pointsPlaced.one": "{count} point placed along the object ({type}).",
  "divide.echo.pointsPlaced.other": "{count} points placed along the object ({type}).",
  "point.echo.placed.one": "{count} point placed.",
  "point.echo.placed.other": "{count} points placed.",
  "table.count.columns.one": "{count} column",
  "table.count.columns.other": "{count} columns",
  "table.count.columnsNow.one": "{count} column now.",
  "table.count.columnsNow.other": "{count} columns now.",
  "table.count.rows.one": "{count} row",
  "table.count.rows.other": "{count} rows",
  "table.count.rowsNow.one": "{count} row now.",
  "table.count.rowsNow.other": "{count} rows now.",
  "xline.echo.raysDrawn.one": "{count} ray drawn.",
  "xline.echo.raysDrawn.other": "{count} rays drawn.",
  "xline.echo.xlinesDrawn.one": "{count} construction line drawn.",
  "xline.echo.xlinesDrawn.other": "{count} construction lines drawn.",
  /**
   * ⚠⚠ **`commands/modify` — the seventh slice, 2026-08-26.**
   *
   * ⚠⚠ **The three TERNARY prompts are why this block exists.** MOVE/COPY's
   * second point, TRIM's fence pair and OFFSET's through point had been English
   * in a French app since the prompt seam was built, and the prompt inventory
   * could not see a ternary until the detector was widened the same day.
   *
   * ⚠ **COPY's second branch was a SECOND COPY of `prompt.secondPointDisp`**,
   * written inline two lines below a call that already resolved that key. A
   * duplicate literal beside its own key is the shape a grep for the string
   * finds and a grep for the key does not.
   *
   * ⚠ **`filter.criterion.*` and the `OPTIONS`/`PROPERTIES` keyword lists share
   * a spelling and must NOT share a string.** `"Type"`, `"Layer"`, `"Color"` are
   * TYPED by the drafter, so the keyword stays canonical; the same word inside a
   * sentence is read, so it is keyed. The two diverge the moment French is on,
   * and `as` would have let the compiler say nothing.
   *
   * ⚠ `"Bring to front"` / `"Send to back"` in `drawOrderCommand.ts` are UNDO
   * LABELS and stay English by the 2026-08-21 ruling. `"Oops (n objects)"` is
   * the same. They are not omissions.
   */
  /* ── SHARED, because four modify/ commands say it ─────────────────────  */
  "echo.nothingSelectable": "Nothing selectable in that selection.",
  /* ── ERASE ────────────────────────────────────────────────────────────  */
  /* ⚠ Two pairs, not one sentence with a tail: French agrees the past      */
  /*   participle with the count — "1 effacé" against "3 effacés".          */
  "erase.echo.erased.one": "{count} erased.",
  "erase.echo.erased.other": "{count} erased.",
  "erase.echo.lockedIgnored.one": "{count} object on a locked layer was ignored.",
  "erase.echo.lockedIgnored.other": "{count} objects on locked layers were ignored.",
  /* ── DETACH ───────────────────────────────────────────────────────────  */
  /* ⚠ The English built "it is"/"they are" with a second `n === 1`, inside  */
  /*   the same sentence as the first. One tPlural pair carries both.       */
  "detach.echo.nothingGenerated":
    "Nothing in that selection was generated — there is nothing to detach.",
  "detach.echo.detached.one":
    "{count} object detached — it is ordinary geometry now, and will not regenerate.",
  "detach.echo.detached.other":
    "{count} objects detached — they are ordinary geometry now, and will not regenerate.",
  /* ── OOPS ─────────────────────────────────────────────────────────────  */
  "oops.refuse.nothingErased": "Nothing has been erased yet — OOPS restores the last erased set.",
  "oops.echo.alreadyPresent": "Those objects are already in the drawing.",
  "oops.echo.restored.one": "{count} object restored.",
  "oops.echo.restored.other": "{count} objects restored.",
  /* ── STRETCH ──────────────────────────────────────────────────────────  */
  "stretch.refuse.needsCrossing":
    "STRETCH needs a crossing window — drag right-to-left across the objects.",
  "stretch.echo.windowIsMove": "Window selection captures whole objects — this will behave as MOVE.",
  "stretch.echo.preselectionNotSwept":
    "That selection was not swept with a window, so STRETCH cannot tell which points to move. Select the objects with a crossing window.",
  "stretch.echo.nothingStretchable": "Nothing in that window could be stretched.",
  /* §6.6 across planes (added 2026-08-31). Two whole sentences per form, not
     one with a count pasted in front: the subject differs and each language
     chooses its own. */
  /**
   * ⚠⚠ It said "which a drawing cannot store", and a drawing stores it: a LINE
   * moved out of its plane is on a DIFFERENT plane, not on none, and ROTATE puts
   * one there today. What genuinely cannot be stored is a boundary of three or
   * more vertices whose points stop being coplanar — so the sentence now names
   * the shape rather than the storage, and the advice is the same either way.
   */
  "stretch.refuse.wouldLeavePlane.one":
    "That would leave a {names} with its points no longer on one plane, which a drawing cannot store. Move the whole object, or stretch it along the plane it is on.",
  "stretch.refuse.wouldLeavePlane.other":
    "That would leave {count} objects ({names}) with their points no longer on one plane, which a drawing cannot store. Move them whole, or stretch along the planes they are on.",
  "stretch.echo.outsideWindow.one":
    "{count} selected object has no points inside the window and was not stretched.",
  "stretch.echo.outsideWindow.other":
    "{count} selected objects have no points inside the window and were not stretched.",
  "stretch.echo.outsideLastWindow.one":
    "{count} selected object has no points inside the last window and was not stretched.",
  "stretch.echo.outsideLastWindow.other":
    "{count} selected objects have no points inside the last window and were not stretched.",
  "stretch.echo.stretched.one": "{count} object stretched.",
  "stretch.echo.stretched.other": "{count} objects stretched.",
  /* ── MATCHPROP ────────────────────────────────────────────────────────  */
  /* ⚠⚠ TWO whole sentences rather than one with an optional plot-style     */
  /*   tail — the comma before it is punctuation and belongs to the         */
  /*   language (rule 3 in `t.ts`), the same fix `xref.describe.*` needed.  */
  /* ⚠ `{type}` is a PARENTHETICAL: the English was "that {type}:", which   */
  /*   made the noun govern the demonstrative and French cannot agree with  */
  /*   a hole. The 2026-08-21 ruling.                                       */
  /* ⚠ "ByLayer" is a TYPED word and stays canonical, like "Drawing".       */
  "matchprop.echo.copyingFrom":
    "Copying from that object ({type}): layer {layer}, color {color}, linetype {linetype}, lineweight {lineweight}.",
  "matchprop.echo.copyingFromPlotStyle":
    "Copying from that object ({type}): layer {layer}, color {color}, linetype {linetype}, lineweight {lineweight}, plot style {plotStyle}.",
  "matchprop.refuse.noTargets": "Nothing to copy to — the only thing selected was the source.",
  "matchprop.echo.alreadyMatch.one": "{count} object already matches.",
  "matchprop.echo.alreadyMatch.other": "{count} objects already match.",
  "matchprop.echo.matched.one": "{count} object matched.",
  "matchprop.echo.matched.other": "{count} objects matched.",
  "matchprop.echo.matchedSome.one": "{count} object matched — {already} already did.",
  "matchprop.echo.matchedSome.other": "{count} objects matched — {already} already did.",
  /* ── SELECT SIMILAR and QSELECT ───────────────────────────────────────  */
  "selectsimilar.echo.selected.one": "{count} object selected — {filters}.",
  "selectsimilar.echo.selected.other": "{count} objects selected — {filters}.",
  "qselect.validate.oneOf": "One of: {values}.",
  "qselect.validate.noLayer": "No layer by that name.",
  "qselect.refuse.noProperty": "No property chosen — nothing selected. Use ALL to select everything.",
  "qselect.echo.selected.one": "{count} object selected — {filter}.",
  "qselect.echo.selected.other": "{count} objects selected — {filter}.",
  /* ── FILTER, and the two `describeFilter`s it echoes ──────────────────  */
  /* ⚠⚠ BOTH `describeFilter` functions live in `engine/scene` and produced  */
  /*   English that three commands echo — the `plotReport` shape a second    */
  /*   time. `filter.ts`'s serves SELECT SIMILAR and QSELECT;                */
  /*   `selectionFilter.ts`'s serves FILTER, the panel and `session.ts`.     */
  /*   A directory that echoes English made elsewhere is not done.           */
  /* ⚠ `" or "` and `", "` are JOINING WORDS, not punctuation the code owns. */
  "filter.criterion.type": "Type",
  "filter.criterion.layer": "Layer",
  "filter.criterion.color": "Color",
  "filter.describe.noRestrictions": "no restrictions",
  "filter.describe.everything": "everything",
  "filter.describe.or": " or ",
  "filter.describe.and": ", ",
  "filter.describe.onLayers": "on {values}",
  "filter.describe.inColors": "in {values}",
  "filter.describe.onLayer": "on layer {name}",
  "filter.describe.colored": "colored {color}",
  "filter.describe.linetype": "linetype {linetype}",
  "filter.echo.offCount.one": "Selection filter off — all {count} object can be selected.",
  "filter.echo.offCount.other": "Selection filter off — all {count} objects can be selected.",
  "filter.echo.state.one": "Selection filter: {describe} — {admitted} of {count} object.",
  "filter.echo.state.other": "Selection filter: {describe} — {admitted} of {count} objects.",
  "filter.echo.dropped": "Dropped from the filter — no longer in this drawing: {values}.",
  "filter.validate.notPresent": "Not present in this drawing: {values}.",
  /* ── DRAWORDER ────────────────────────────────────────────────────────  */
  /* ⚠⚠ `describe()` interpolated the raw token `how` — "sent to the front"   */
  /*   from `"front"` — which is the RIBBONALIGN defect in miniature: a      */
  /*   stored token reaching the screen. Four whole sentences instead, and   */
  /*   the reference type is a parenthetical.                                */
  "draworder.refuse.referenceIsMoving": "The reference object is one of the objects being moved.",
  "draworder.refuse.noRoom": "Draw order could not find room — the drawing was not changed.",
  "draworder.echo.front.one": "{count} object sent to the front.",
  "draworder.echo.front.other": "{count} objects sent to the front.",
  "draworder.echo.back.one": "{count} object sent to the back.",
  "draworder.echo.back.other": "{count} objects sent to the back.",
  "draworder.echo.above.one": "{count} object sent above the reference object ({type}).",
  "draworder.echo.above.other": "{count} objects sent above the reference object ({type}).",
  "draworder.echo.under.one": "{count} object sent under the reference object ({type}).",
  "draworder.echo.under.other": "{count} objects sent under the reference object ({type}).",
  /* ── BREAK, JOIN, LENGTHEN ────────────────────────────────────────────  */
  /* ⚠ "A {type} has no length along it" made the type the SUBJECT.          */
  "curve.refuse.noLengthAlong":
    "That object has no length along it ({type}). ERASE removes it whole; BREAK and LENGTHEN need something with a length to measure along.",
  "break.refuse.notOnObject": "That point is not on the object.",
  "break.echo.onePiece": "Broken — one piece left, {length} long.",
  "break.echo.pieces.one": "Broken into {count} piece.",
  "break.echo.pieces.other": "Broken into {count} pieces.",
  "join.echo.joined.one": "{count} joined into one object ({type}), {length} long.",
  "join.echo.joined.other": "{count} joined into one object ({type}), {length} long.",
  "join.echo.joinedMany.one": "Joined {objects} objects into {count} object.",
  "join.echo.joinedMany.other":
    "Joined {objects} objects into {count} separate objects, one for each connected set.",
  "join.echo.leftAlone.one": "{count} selected object could not be joined and was left as it was.",
  "join.echo.leftAlone.other":
    "{count} selected objects could not be joined and were left as they were.",
  "join.echo.forks.one":
    "At {count} point three or more curves meet; JOIN does not choose which two to link there, so each run stops at it.",
  "join.echo.forks.other":
    "At {count} points three or more curves meet; JOIN does not choose which two to link there, so each run stops at them.",
  "lengthen.echo.current": "Current length {length}.",
  "lengthen.validate.option": "Enter DElta, Percent or Total.",
  "lengthen.echo.now": "Now {length} long.",
  /* ── ARRAY and ARRAYEDIT ──────────────────────────────────────────────  */
  /* ⚠⚠ `array.prompt.itemCount` is the TERNARY the widened detector found.  */
  /* ⚠ `[Yes/No] <Yes>` and `<5>` live INSIDE the value, matching the        */
  /*   convention `array.prompt.rotateItems` already set. The brackets are   */
  /*   written here because these calls pass no `keywords` for the session   */
  /*   to append — two bracket groups is the defect, one is the contract.    */
  /* ⚠ `array.validate.whole`/`.atLeastOne` above are lowercase FRAGMENTS    */
  /*   the engine embeds; these are whole sentences a prompt returns.        */
  "array.validate.wholeAtLeastOne": "A whole number, at least one.",
  "array.validate.distancePositive": "A distance greater than zero.",
  "array.validate.divideOrMeasure": "Answer Divide or Measure.",
  "array.validate.arrayType": "Answer Rectangular, Polar or Path.",
  "array.refuse.noObjectThere": "No object at that point. Pick a line, arc, polyline or circle.",
  "array.refuse.pathIsSource":
    "That is one of the objects being arrayed — a path has to be a different object.",
  "array.refuse.pathTooShort": "That object is too short to be a path.",
  "array.refuse.notAPath": "That is {why}",
  "array.refuse.nestedArray": "An array cannot be arrayed. Explode it first, or array its source.",
  "array.refuse.nothingDone": "Nothing done: {why}",
  "array.prompt.itemDistance": "Enter the distance between items",
  "array.prompt.itemCount": "Enter the number of items <5>",
  "array.echo.created":
    "{count} items. The source is kept and every item follows it — type SOURCE to edit it.",
  "arrayedit.prompt.select": "Select the array to edit",
  "arrayedit.prompt.option": "Enter an option to change <Enter to finish>, or",
  "arrayedit.prompt.default": "{prompt} <{current}>",
  "arrayedit.prompt.yesNo": "{prompt} <{current}>",
  "arrayedit.prompt.columns": "Enter the number of columns",
  "arrayedit.prompt.rows": "Enter the number of rows",
  "arrayedit.prompt.gridAngle": "Specify the angle of the grid",
  "arrayedit.prompt.items": "Enter the number of items",
  "arrayedit.prompt.fillAngle": "Specify the angle to fill",
  "arrayedit.prompt.rotateItems": "Rotate the items as they are copied?",
  "arrayedit.prompt.alignItems": "Align the items to the path?",
  "arrayedit.prompt.method": "Distribute by <{current}>",
  "arrayedit.refuse.spacingPositive": "The spacing has to be greater than zero.",
  "arrayedit.refuse.notAnArray": "That is not an array ({type}).",
  "arrayedit.refuse.nothingChanged": "Nothing changed: {why}",
  "arrayedit.echo.items": "{count} items.",
  /* ── TRIM, EXTEND, OFFSET ─────────────────────────────────────────────  */
  /* ⚠⚠ `trim.prompt.fenceFirst`/`.fenceNext` and                            */
  /*   `offset.prompt.throughPoint` are two of the three ternaries.          */
  "trim.prompt.fenceFirst": "Specify first fence point",
  "trim.prompt.fenceNext": "Specify next fence point, or Enter to trim",
  "trim.refuse.fenceNeedsTwo": "A fence needs at least two points.",
  "trim.echo.fenceNothing": "The fence crossed nothing that could be trimmed.",
  "trim.echo.fenceTrimmed.one": "{count} object trimmed along the fence.",
  "trim.echo.fenceTrimmed.other": "{count} objects trimmed along the fence.",
  "trim.echo.trimmed.one": "{count} object trimmed.",
  "trim.echo.trimmed.other": "{count} objects trimmed.",
  "extend.echo.extended.one": "{count} object extended.",
  "extend.echo.extended.other": "{count} objects extended.",
  "offset.prompt.throughPoint": "Specify through point",
  "offset.prompt.sidePoint": "Specify point on side to offset",
  "offset.refuse.noBothSides": "This object has no direction here, so there are no two sides to offset to",
  "offset.refuse.noDistanceFromPoint": "Could not determine an offset distance from that point.",
  "offset.echo.created.one": "{count} offset created.",
  "offset.echo.created.other": "{count} offsets created.",
  /* ── MOVE, COPY, ROTATE, SCALE, MIRROR ────────────────────────────────  */
  /* ⚠⚠ `copy.prompt.nextPoint` is the third ternary, and its OTHER branch   */
  /*   was a second inline copy of `prompt.secondPointDisp`.                 */
  "copy.prompt.nextPoint": "Specify second point or press Enter to finish",
  "copy.echo.placed.one": "{count} copy placed.",
  "copy.echo.placed.other": "{count} copies placed.",
  "rotate.echo.copying": "Rotating a copy; the originals will be kept.",
  "scale.echo.copying": "Scaling a copy; the originals will be kept.",
  "scale.validate.factorPositive": "Scale factor must be greater than zero.",
  "scale.refuse.referenceZero": "The reference length cannot be zero.",
  "scale.validate.newLengthPositive": "The new length must be greater than zero.",
  "mirror.refuse.needTwoPoints": "The mirror line needs two distinct points.",
  /* ── PROPERTIES — the half the 2026-08-22 slice left ──────────────────  */
  /* ⚠⚠ The four appearance NAMES reuse `propPanel.*` — the Properties      */
  /*   panel already names these same four rows, and a second set of keys    */
  /*   for one vocabulary is the drift `filletMessage`'s note warns about.   */
  /*   `APPEARANCE`'s keywords — "Color", "LType", "LWeight", "PStyle" —     */
  /*   are TYPED and stay canonical, and `properties.ts`'s header says       */
  /*   `label` is IDENTITY and `keywordFor` must go on reading it. This      */
  /*   block touches neither. Linetype's list, prompt and refusal reuse      */
  /*   `style.*` for the same reason: LINETYPE already says all three.       */
  "prop.prompt.which.one": "Enter property to change ({count} object) or",
  "prop.prompt.which.other": "Enter property to change ({count} objects) or",
  "prop.prompt.whichMixed.one":
    "Enter property to change ({count} object, mixed types — geometry not offered) or",
  "prop.prompt.whichMixed.other":
    "Enter property to change ({count} objects, mixed types — geometry not offered) or",
  "prop.value.on": "on",
  "prop.value.off": "off",
  "prop.echo.appearanceSet.one": "{label} set on {count} object.",
  "prop.echo.appearanceSet.other": "{label} set on {count} objects.",
  "prop.prompt.color": "Enter color as a hex value or ByLayer <{current}>",
  "prop.validate.color": "A color is #rrggbb, or ByLayer.",
  "prop.refuse.noPlotStyleTables":
    "This drawing has no plot style tables, so there are no styles to assign. Plot styles are defined per table, and a layout plots through one.",
  "prop.echo.plotStyleList": "Plot styles: {names}",
  "prop.prompt.plotStyle": "Enter plot style name <{current}>",
  "prop.validate.noPlotStyle": "No plot style named \"{name}\".",
  "prop.echo.lineweightList": "Standard lineweights: {values} mm, or ByLayer.",
  "prop.prompt.lineweight": "Enter lineweight in mm or ByLayer <{current}>",
  "prop.validate.lineweight": "A lineweight is a width in millimeters, or ByLayer.",
  /**
   * ⚠⚠ **`commands/session.ts` — the COMMAND LINE ITSELF, eighth slice,
   * 2026-08-26.** Every command in the program reaches these strings.
   *
   * They were invisible to every instrument at once, which is why they lasted:
   * `echoInventory` matched `ctx.echo(` and this file calls `this.cb.onEcho` —
   * **which IS that callback**; the AST census filed them as `"other"`, a bucket
   * in nobody's territory; and `isSentence` could not see
   * `` `"${text}" is not a selection option…` `` at all, because it opens with a
   * quote. Being listed on `UNMIGRATED_PROMPT_FILES` is what made the file look
   * accounted for.
   *
   * ⚠⚠ **AND MY OWN COUNT WAS WRONG TWICE OVER.** The handoff said 22; it is 25.
   * The extractor required a capital letter immediately after the opening quote,
   * so it missed `"${text}" is not…`, `"A group name is needed."` and
   * `` `A ${…} needs at least…` `` — two of them because `A ` is a single capital
   * and a space. **A count produced by a detector is a claim about the
   * detector**, which this project has now learned four times.
   *
   * ## ⚠ Three things here are NOT new strings
   *
   * | | |
   * |---|---|
   * | `Take {taking} of:` | a DUPLICATE of `prompt.filter.take`, inline **958 lines below a call that already resolves that key** |
   * | `Specify opposite corner` | `prompt.oppositeCorner` already existed |
   * | `${def.title} failed:` | a READER gap — `commandTitle(def)` resolves the keyed title and this file already uses it at line 424 **under a comment saying "⚠⚠ `commandTitle`, not `.title`"** |
   *
   * ## ⚠⚠ Two keys were nearly SHARED with TRIM, and sharing them was wrong
   *
   * `"Specify first fence point"` and `"A fence needs at least two points."` are
   * character-identical to `trim.prompt.fenceFirst` and
   * `trim.refuse.fenceNeedsTwo`, so moving both into the shared namespace looked
   * obviously right — and the move was made, then reverted.
   *
   * **The French says why.** TRIM's fence is *"le tracé de coupe"* — a CUTTING
   * line. A selection fence cuts nothing; it encloses. One French word cannot
   * serve both, and a shared key would have silently told a French drafter that
   * selecting was cutting.
   *
   * > ⚠⚠ **Identical English is not evidence of one concept.** Before sharing a
   * > key because two strings match, read the OTHER language — that is where two
   * > meanings wearing one spelling come apart, and `as const` will never say so.
   *
   * ⚠ `Window`, `Crossing`, `ALL` and `GROUP` inside these sentences are TYPED
   * words and stay canonical. The crossing/window MODE token is not — it was
   * being interpolated raw, so those are whole sentences.
   */
  "session.echo.commandFailed": "{command} failed: {error}",
  /* ⛔ 0.6.7: what `{error}` says when the failure is the ENGINE's own exception
     (`failureText`) — a clause, since it fills the `{error}` slot of every frame. */
  "error.unexpected": "Draft met something it did not expect",
  "session.refuse.edgeOn":
    "The construction plane is edge-on to this view, so a pick cannot land on it. Type a coordinate, snap to an object, or set a UCS you can see.",
  "session.refuse.grazing":
    "This view looks along the construction plane, so a pick cannot land on it. Orbit, type a coordinate, snap to an object, or set a UCS you can see.",
  "session.validate.needDistance": "Requires a distance.",
  "session.validate.needAngle": "Requires an angle.",
  "session.validate.needValue": "Requires a numeric value.",
  "session.refuse.invalidPoint": "Invalid point.",
  "session.echo.angleLocked": "Angle locked to {angle}. Enter a distance:",
  /* ── Typed SELECTION — ALL / Window / Crossing / Fence / GROUP ─────────  */
  /* ⚠ `select.echo.found` is a tPlural PAIR: the count was built by       */
  /*   interpolation in FOUR separate places, all reading "{n} found.".     */
  "select.echo.found.one": "{count} found.",
  "select.echo.found.other": "{count} found.",
  /* ⚠ §3.6's SELECT closes the prompt; the `found` pair above counts a single  */
  /*   typed option while it is still open. Two questions, two sentences.       */
  "select.echo.selected.one": "{count} selected.",
  "select.echo.selected.other": "{count} selected.",
  /* ⚠ Zero is its OWN sentence rather than the count form at 0 — §3.6 makes an */
  /*   empty answer a deliberate act, and French puts 0 in the `one` category.  */
  "select.echo.cleared": "Selection cleared.",
  "select.refuse.notAnOption":
    "\"{text}\" is not a selection option. Type ALL, Window or Crossing, or pick objects.",
  "select.prompt.groupName": "Enter the group name",
  "select.refuse.groupNameNeeded": "A group name is needed.",
  "select.refuse.groupUnreachable":
    "Every object in \"{name}\" is on a locked, frozen or off layer.",
  "select.refuse.noGroupWithList": "No group named \"{name}\". This drawing has {groups}.",
  "select.refuse.noGroupNone":
    "No group named \"{name}\". This drawing has no groups — GROUP makes one.",
  "select.prompt.fenceFirst": "Specify first fence point",
  "select.prompt.fenceNext": "Specify next fence point, or Enter to finish",
  "select.prompt.polygonFirstCrossing": "Specify first crossing polygon point",
  "select.prompt.polygonFirstWindow": "Specify first window polygon point",
  "select.prompt.polygonNext": "Specify next polygon point, or Enter to finish",
  "select.prompt.firstCornerCrossing": "Specify first corner of the crossing",
  "select.prompt.firstCornerWindow": "Specify first corner of the window",
  "select.refuse.fenceNeedsTwo": "A fence needs at least two points.",
  "select.refuse.polygonNeedsThree": "A polygon needs at least three points.",
  /* An empty Enter at a typed W or C's corner prompt: the box is abandoned and
     the selection prompt comes back, as the two above do. */
  "select.refuse.windowNeedsTwoCorners": "A window needs two corners.",
  "select.refuse.crossingNeedsTwoCorners": "A crossing window needs two corners.",
  /* ── `commands/pointFilter.ts` — §16.2's point filters ────────────────  */
  /* ⚠ It RETURNS these; `session.ts` echoes them. A producer outside the   */
  /*   file being migrated, which is the `plotReport` shape a third time.   */
  /* ⚠ `{have}` and `{need}` are AXIS LETTERS — "XY", "Z" — canonical.      */
  "filter.point.alreadyHave": "Already have {have}. Still need {need}.",
  "filter.point.need": "(need {need})",
  /**
   * ⚠⚠ **`commands/block` — the ninth slice, 2026-08-26.**
   *
   * ⚠ **Three echoes here were built from OPTIONAL CLAUSES**, which is the shape
   * `xref.describe.*` had to be rebuilt for: INSERT appends *"(nested N deep)"*
   * and *", N attribute(s) set"*, and EXPLODE appends *", N skipped"*. The
   * commas and the parentheses are punctuation and belong to the LANGUAGE, so
   * each combination is a whole sentence. INSERT's two independent optionals
   * make four, and the attribute count pluralises, so it is six keys — which is
   * the honest cost of a sentence a drafter can read in any language.
   *
   * ⚠⚠ **`att.mode.*` is DISPLAY only.** `MODE_KEYS` — `constant`, `verify`,
   * `preset` — are STORED tokens and `Invisible`/`Constant`/`Verify`/`Preset`
   * are TYPED keywords. `modeSummary` was building its labels by capitalising
   * the token, so a stored value was reaching the screen. Same shape as
   * DRAWORDER's `how` and FILTER's criterion labels.
   *
   * ⚠ `Y`/`N` in that summary stay canonical: the conventional `-ATTDEF` opens
   * with exactly this line and the familiarity is the reason it exists.
   */
  "block.prompt.selectObjects": "Select objects for the block definition",
  "block.prompt.name": "Enter block name",
  "block.prompt.basePoint": "Specify insertion base point",
  "block.validate.needsName": "A block needs a name.",
  "block.validate.nameTaken":
    "A block named \"{name}\" already exists. Pick another name — redefining an existing block is not supported yet.",
  "block.refuse.selfContaining": "That definition would contain itself.",
  "block.echo.defined.one": "Block \"{name}\" defined from {count} object.",
  "block.echo.defined.other": "Block \"{name}\" defined from {count} objects.",
  "block.refuse.noSuchDefinition": "There is no such block definition.",
  /* ⚠⚠ An AVAILABILITY predicate, not an echo or a prompt — a fourth reach   */
  /*   that no directory-shaped inventory reads, and DRIVING is what found    */
  /*   it: PURGE answered in English while every guard was green.             */
  /* ⚠ CORRECTED. The commit that added this said "17 predicates, 3 keyed",   */
  /*   from a heuristic that scanned a 400-character window for `t(` and so   */
  /*   could not follow a predicate to a keyed helper. `availability.ts`      */
  /*   CENTRALISES them and is fully keyed — 13 `t(` calls, no literals.      */
  /*   The true remainder is TWO: `view/panelCommands.ts` and                 */
  /*   `version/shareCommands.ts`, both in directories still unmigrated.      */
  /*   ⚠⚠ It is NOT a class. Same mistake this repo logged four times today:  */
  /*   a count produced by a detector is a claim about the detector.          */
  "block.refuse.nothingToPurge": "Nothing to purge — every block definition is in use.",
  "block.refuse.inUse.one": "\"{name}\" is used by {count} reference — erase them first.",
  "block.refuse.inUse.other": "\"{name}\" is used by {count} references — erase them first.",
  "block.echo.unusedList": "Unused blocks: {names}",
  "block.prompt.purgeWhich": "Purge which unused block?, or",
  "block.echo.purgedAll.one": "Purged {count} block: {names}.",
  "block.echo.purgedAll.other": "Purged {count} blocks: {names}.",
  "block.echo.purgedOne": "Purged \"{name}\".",
  "block.echo.inserting": "Inserting \"{name}\".",
  "block.echo.blockList": "Blocks: {names}",
  "block.prompt.insertName": "Enter block name to insert <{default}>",
  "block.validate.noSuchName": "No block named \"{name}\".",
  "block.prompt.insertPoint": "Specify insertion point or",
  "block.prompt.scale": "Enter scale factor <{current}>",
  "block.prompt.rotation": "Specify rotation angle <0>",
  /* ⚠ FOUR sentences, two independent optional clauses. See the note above. */
  "block.echo.inserted": "Inserted \"{name}\" at scale {scale}.",
  "block.echo.insertedNested": "Inserted \"{name}\" at scale {scale} (nested {depth} deep).",
  "block.echo.insertedSet.one": "Inserted \"{name}\" at scale {scale}, {count} attribute set.",
  "block.echo.insertedSet.other": "Inserted \"{name}\" at scale {scale}, {count} attributes set.",
  "block.echo.insertedNestedSet.one":
    "Inserted \"{name}\" at scale {scale} (nested {depth} deep), {count} attribute set.",
  "block.echo.insertedNestedSet.other":
    "Inserted \"{name}\" at scale {scale} (nested {depth} deep), {count} attributes set.",
  "block.prompt.selectToExplode": "Select blocks to explode",
  "block.refuse.nothingExplodable": "Nothing there could be exploded.",
  /* ⚠ THREE counts, and the key's plural follows only the first. `{objects}` is
     `count.objects` and `{skipped}` is `block.count.skipped`, each already in
     its own plural — "into {objects} objects" read "1 objects" (0.6.4 drive). */
  "block.echo.exploded.one": "{count} block exploded into {objects}.",
  "block.echo.exploded.other": "{count} blocks exploded into {objects}.",
  "block.echo.explodedSkipped.one":
    "{count} block exploded into {objects}, {skipped}.",
  "block.echo.explodedSkipped.other":
    "{count} blocks exploded into {objects}, {skipped}.",
  "block.echo.hatchBoundaryLost.one":
    "{count} hatch lost its boundary in the explosion and no longer follows it.",
  "block.echo.hatchBoundaryLost.other":
    "{count} hatches lost their boundaries in the explosion and no longer follow them.",
  "block.count.skipped.one": "{count} skipped",
  "block.count.skipped.other": "{count} skipped",
  /* ── BEDIT / BCLOSE ───────────────────────────────────────────────────  */
  "bedit.refuse.noDefinitions":
    "There are no block definitions to edit. BLOCK turns a selection into one.",
  "bedit.prompt.name": "Enter block name to edit",
  "bedit.validate.noSuchName": "There is no block named \"{name}\".",
  "bedit.refuse.alreadyOpen": "\"{name}\" is already open for editing.",
  "bedit.refuse.needsWindow": "Editing a block needs the application window.",
  "bedit.echo.opened.one":
    "Editing \"{name}\" — {count} object. BCLOSE saves it back to every reference; closing the tab does the same.",
  "bedit.echo.opened.other":
    "Editing \"{name}\" — {count} objects. BCLOSE saves it back to every reference; closing the tab does the same.",
  "bclose.refuse.notABlockEdit": "This tab is not a block edit. BEDIT opens one.",
  "bclose.refuse.gone": "\"{name}\" is no longer in the drawing, so there was nothing to save it to.",
  "bclose.refuse.selfContaining":
    "\"{name}\" cannot contain itself. Remove the reference to it and close again — nothing has been saved yet.",
  /* ⚠ The layer note was an OPTIONAL appended clause with its own `n === 1`.  */
  "bclose.echo.saved": "Saved \"{name}\" — every reference to it is updated.",
  "bclose.echo.savedLayers.one":
    "Saved \"{name}\" — every reference to it is updated. {count} new layer joined the drawing: {names}.",
  "bclose.echo.savedLayers.other":
    "Saved \"{name}\" — every reference to it is updated. {count} new layers joined the drawing: {names}.",
  /* §17.6 — what re-declaring a component's parameters on BCLOSE changed.
     Each a WHOLE sentence, echoed on its own line after the save. */
  "bclose.echo.paramsAdded.one": "\"{name}\" has a new parameter: {names}.",
  "bclose.echo.paramsAdded.other": "\"{name}\" has {count} new parameters: {names}.",
  "bclose.echo.paramsRemoved.one":
    "\"{name}\" no longer has the parameter {names} — it is no longer in the graph.",
  "bclose.echo.paramsRemoved.other":
    "\"{name}\" no longer has {count} parameters — they are no longer in the graph: {names}.",
  "bclose.echo.overridesDropped.one":
    "{count} placed \"{name}\" had its own value for a removed parameter, and that value is gone with it. UNDO brings both back.",
  "bclose.echo.overridesDropped.other":
    "{count} placed \"{name}\" components had their own values for a removed parameter, and those values are gone with it. UNDO brings both back.",
  "bclose.echo.undeclared.one":
    "\"{name}\" declares its own parameters, so its new node input is not one: {ids}. COMPPARAM Add declares it.",
  "bclose.echo.undeclared.other":
    "\"{name}\" declares its own parameters, so its {count} new node inputs are not parameters: {ids}. COMPPARAM Add declares one.",
  "bclose.echo.configurationsLost.one": "Configuration {names} no longer sets a removed parameter.",
  "bclose.echo.configurationsLost.other": "Configurations {names} no longer set a removed parameter.",
  "bclose.echo.formulasCleared.one": "\"{name}\" lost the formula of {names}: it named a parameter that is gone. It keeps its value and is typeable again.",
  "bclose.echo.formulasCleared.other": "\"{name}\" lost the formulas of {count} parameters, which named a parameter that is gone: {names}. Each keeps its value and is typeable again.",
  "bclose.echo.defaultOutsideRange":
    "{label} is now {value} by default, outside its range ({range}). Both are kept, so instances that never changed it draw {value}; COMPPARAM Range changes the range.",
  /* ── ATTDEF / ATTEDIT / ATTEXT ────────────────────────────────────────  */
  "att.echo.defined": "Attribute {tag} defined at {height} text, default \"{value}\". BLOCK it with the symbol's geometry; {willDo}",
  "att.willDo.constant": "INSERT will NOT ask — every reference says \"{value}\".",
  "att.willDo.preset": "INSERT will not ask; it takes \"{value}\", and ATTEDIT can change it.",
  "att.willDo.verify": "INSERT asks for its value twice.",
  "att.willDo.normal": "INSERT then asks for its value.",
  "att.willDo.invisible": " It will not be drawn.",
  "att.mode.summary": "Current modes: {modes}",
  "att.mode.invisible": "Invisible",
  "att.mode.constant": "Constant",
  "att.mode.verify": "Verify",
  "att.mode.preset": "Preset",
  "att.prompt.modeToggle": "Enter a mode to toggle <Done>",
  "att.prompt.tag": "Enter attribute tag (the name its value is stored under)",
  "att.prompt.defaultValue": "Enter default value for {tag} <{tag}>",
  "att.prompt.placement": "Specify placement for {tag}",
  "att.prompt.selectRef": "Select a block reference",
  "att.prompt.value": "Enter {tag} <{current}>",
  "att.prompt.verify": "Verify {tag} <{value}>",
  "att.prompt.selectToExtract": "Select block references to extract (Enter for all)",
  "att.prompt.extractTo": "Extract to <File>",
  "att.prompt.scheduleCorner": "Specify the schedule's top-left corner",
  "att.refuse.notAMode": "\"{answer}\" is not a mode.",
  "att.refuse.notABlockRef": "That is not a block reference.",
  "att.echo.editingFirst.one":
    "{count} selected; editing the first. Attribute values are per-reference.",
  "att.echo.editingFirst.other":
    "{count} selected; editing the first. Attribute values are per-reference.",
  "att.refuse.definitionMissing": "That reference's definition is missing.",
  "att.refuse.noAttributes":
    "\"{name}\" has no attributes. ATTDEF defines one; it has to be inside the block.",
  "att.echo.constantTags.one":
    "{tags} is constant — the same in every reference. Change the definition's placeholder to change it.",
  "att.echo.constantTags.other":
    "{tags} are constant — the same in every reference. Change the definition's placeholder to change it.",
  "att.refuse.allConstant": "Every attribute on \"{name}\" is constant; there is nothing to edit.",
  "att.echo.edited": "{name}: {pairs}.",
  "att.refuse.noneHaveAttributes":
    "None of those references has attributes. ATTDEF defines one; it has to be inside the block.",
  "att.refuse.nothingToExtract":
    "Nothing to extract — no block reference in model space has attributes. Select references on a sheet to extract those.",
  "att.echo.modelSpaceOnly":
    "Read model space only. References on sheets are not included; select them to extract them.",
  "att.echo.extractedTable.one":
    "{count} reference extracted into a table, {columns} columns: {names}.",
  "att.echo.extractedTable.other":
    "{count} references extracted into a table, {columns} columns: {names}.",
  "att.echo.extractedFile.one": "{count} reference extracted, {columns} attributes per row: {names}.",
  "att.echo.extractedFile.other":
    "{count} references extracted, {columns} attributes per row: {names}.",
  "att.echo.skipped.one": "{count} reference skipped — its block declares no attributes.",
  "att.echo.skipped.other": "{count} references skipped — their blocks declare no attributes.",
  "att.refuse.extractFailed": "Extract failed: {error}",
  /**
   * ⚠⚠ **`commands/version` — the tenth slice, 2026-08-26.**
   *
   * ⚠ **THREE clause-assemblers here**, which is the `xref.describe.*` shape a
   * third time: `summarise` joins *"3 added"*, *"1 changed"*, *"2 erased"*;
   * VMERGE joins four count clauses; VBRANCHES joins a fork-point clause with an
   * author suffix. Whole sentences do not scale to 2³ combinations, so the
   * established answer applies — **each clause is its own keyed tPlural pair,
   * the JOINER is a key, and one wrapper sentence owns the final stop.** That is
   * exactly what `xref.count.*` + `xref.describe.*` settled on.
   *
   * ⚠ `Restore "{name}"` and `Merge…` as passed to `RestoreCommand` /
   * `CheckoutCommand` are UNDO LABELS and stay canonical by ruling.
   * ⚠ `Mine`/`Theirs`, `List`, and the command names inside these sentences —
   * VERSION, VERSIONS, VCHECKOUT, VBRANCHES, VMERGE, SHARE, UNSHARE — are TYPED.
   */
  "diff.summary.none": "No changes.",
  "diff.summary.wrap": "{parts}.",
  "diff.summary.join": ", ",
  "diff.count.added.one": "{count} added",
  "diff.count.added.other": "{count} added",
  "diff.count.changed.one": "{count} changed",
  "diff.count.changed.other": "{count} changed",
  "diff.count.removed.one": "{count} erased",
  "diff.count.removed.other": "{count} erased",
  /* ⚠ The two leading spaces are LAYOUT; the colon takes a space in French.  */
  "diff.detail.changed": "  {type} {handle}: {properties}",
  "diff.detail.added": "  {type} {handle}: added",
  "diff.detail.removed": "  {type} {handle}: erased",
  "diff.detail.more": "  … and {count} more.",
  "diff.type.unknown": "object",
  // §18.3's NAMED tables in VDIFF — they have no geometry to ghost, so they are
  // listed. `{name}` is the name a drafter knows (a material's NAME, never its id).
  "diff.count.named.one": "{count} change to named objects",
  "diff.count.named.other": "{count} changes to named objects",
  "diff.table.added": "  {kind} \"{name}\": added",
  "diff.table.removed": "  {kind} \"{name}\": deleted",
  "diff.table.changed": "  {kind} \"{name}\": {properties}",
  "diff.table.renamed": "  {kind} \"{from}\" → \"{to}\"",
  "diff.table.renamedChanged": "  {kind} \"{from}\" → \"{to}\": {properties}",
  "diff.tableKind.layer": "layer",
  "diff.tableKind.textStyle": "text style",
  "diff.tableKind.dimStyle": "dimension style",
  "diff.tableKind.layout": "layout",
  "diff.tableKind.block": "block",
  "diff.tableKind.pageSetup": "page setup",
  "diff.tableKind.material": "material",
  /* ── VERSION / VERSIONS / VDIFF / VRESTORE ────────────────────────────  */
  "version.echo.named.one":
    "Version \"{name}\" names the current state — {count} step of work. SAVE writes it to the drawing.",
  "version.echo.named.other":
    "Version \"{name}\" names the current state — {count} steps of work. SAVE writes it to the drawing.",
  "version.prompt.name": "Name this version",
  "version.prompt.diffReview":
    "Changes since \"{name}\" — ghosts are how it was. Escape when done",
  "version.echo.none": "No versions yet. VERSION names the current state.",
  "version.echo.compacted.one": "Removed {count} redundant snapshot; {kept} remaining.",
  "version.echo.compacted.other": "Removed {count} redundant snapshots; {kept} remaining.",
  "version.echo.alreadyCompact.one": "History is already compact ({count} snapshot kept).",
  "version.echo.alreadyCompact.other": "History is already compact ({count} snapshots kept).",
  "version.echo.row": "{name} — {when}{who} (step {at})",
  /** The file chooser's version strip heading. ⚠ Rendered UPPERCASE by CSS. */
  "version.preview.head": "Versions",
  "version.refuse.noneToCompare": "No versions to compare. VERSION names the current state.",
  "version.prompt.compareWhich": "Compare which version with now <{default}>",
  "version.refuse.noSuchVersion": "No version called \"{name}\". VERSIONS lists them.",
  "version.echo.since": "Since \"{name}\": {summary}",
  "version.refuse.noneToRestore": "No versions to restore. VERSION names the current state.",
  "version.prompt.restoreWhich": "Restore which version <{default}>",
  "version.echo.alreadyAt": "Already at \"{name}\" — nothing to restore.",
  "version.echo.restored":
    "Restored \"{name}\". This is a new step — the work after it is still in the log, and VERSIONS still lists every version made since.",
  /* ── VBRANCH / VBRANCHES / VCHECKOUT / VMERGE ─────────────────────────  */
  "branch.prompt.newFrom": "New branch from \"{from}\"",
  "branch.prompt.switchWhich": "Switch to which branch <{default}>",
  "branch.refuse.needsName": "A branch needs a name.",
  "branch.refuse.exists": "\"{name}\" already exists. VCHECKOUT switches to it.",
  "branch.refuse.couldNotCreate": "Could not create \"{name}\".",
  "branch.echo.forked":
    "Branch \"{name}\" forked from \"{from}\" at step {at}, and you are on it. Work here does not appear on the other branch until VMERGE. SAVE writes it to the drawing.",
  "branch.echo.row": "{marker}{name} — {where}{who}",
  "branch.where.trunk": "the trunk",
  "branch.where.forked": "from \"{from}\" at step {at}",
  "branch.refuse.noSuchBranch": "No branch called \"{name}\". VBRANCHES lists them.",
  "branch.echo.alreadyOn": "Already on \"{name}\".",
  "branch.refuse.couldNotSwitch": "Could not switch to \"{name}\".",
  "branch.echo.switchedMoved":
    "Now on \"{name}\" — the drawing was brought to it. Work is recorded here from now on.",
  "branch.echo.switchedSame": "Now on \"{name}\". It holds the same state, so the drawing did not change.",
  "branch.refuse.nothingToMerge":
    "Nothing to merge into \"{name}\" — no branch was cut from it. VBRANCHES lists them.",
  "branch.prompt.mergeWhich": "Merge which branch into \"{name}\" <{default}>",
  "branch.refuse.cannotMerge":
    "Cannot merge \"{name}\" into \"{into}\". Only a branch cut from this one can be merged into it. VBRANCHES lists them.",
  "branch.echo.mergeAbandoned": "Merge of \"{name}\" abandoned. Nothing in the drawing changed.",
  "branch.echo.nothingNew": "\"{name}\" has nothing this branch does not already have.",
  "branch.echo.merged":
    "Merged \"{name}\" into \"{into}\" — {counts}. \"{name}\" still exists and still holds its own history.",
  "branch.count.none": "no changes",
  "branch.count.written.one": "{count} written",
  "branch.count.written.other": "{count} written",
  "branch.count.erased.one": "{count} erased",
  "branch.count.erased.other": "{count} erased",
  "branch.count.tableRows.one": "{count} table row",
  "branch.count.tableRows.other": "{count} table rows",
  "branch.count.regenerated.one": "{count} regenerated",
  "branch.count.regenerated.other": "{count} regenerated",
  /* ── Conflict resolution ──────────────────────────────────────────────  */
  "conflict.echo.header.one":
    "{count} conflict. Each is drawn: your version in the drawing, theirs as a ghost. Pick the one to keep, or answer Mine/Theirs.",
  "conflict.echo.header.other":
    "{count} conflicts. Each is drawn: your version in the drawing, theirs as a ghost. Pick the one to keep, or answer Mine/Theirs.",
  "conflict.prompt.entityDeleted":
    "Conflict {n}/{total}: {what} {handle} — erased on one side, edited on the other. Pick the version to keep",
  "conflict.echo.pointCannotTell":
    "Neither version is near that point — say which you want: Mine or Theirs.",
  "conflict.prompt.entityChanged":
    "Conflict {n}/{total}: {what} {handle} — both changed {properties}. Pick the version to keep",
  "conflict.prompt.tablePlain": "Conflict {n}/{total}: {kind} \"{name}\". Keep Mine or Theirs",
  "conflict.prompt.tableChanged":
    "Conflict {n}/{total}: {kind} \"{name}\" — both changed {properties}. Keep Mine or Theirs",
  "conflict.describe.erased": "{what} (erased)",
  /* ── SHARE / UNSHARE ──────────────────────────────────────────────────  */
  "share.echo.leftUnresolved": "Left unresolved. The other drafter's work will be offered again.",
  "share.echo.resolved.one": "Resolved. {count} object from another drafter.",
  "share.echo.resolved.other": "Resolved. {count} objects from another drafter.",
  "share.echo.stillConflicted": "Still conflicted — nothing changed.",
  "share.echo.written.one": "{count} object from another drafter.",
  "share.echo.written.other": "{count} objects from another drafter.",
  "share.echo.conflicts.one": "{count} conflict with another drafter. Nothing has changed yet.",
  "share.echo.conflicts.other": "{count} conflicts with another drafter. Nothing has changed yet.",
  "share.echo.offerLater": "It will be offered when you have finished what you are doing.",
  "share.echo.untagged.one":
    "⚠ {count} object was drawn before this drawing was shared, so its ids carry no author. If another drafter's drawing holds the same ids, one set will overwrite the other with no conflict shown.",
  "share.echo.untagged.other":
    "⚠ {count} objects were drawn before this drawing was shared, so their ids carry no author. If another drafter's drawing holds the same ids, one set will overwrite the other with no conflict shown.",
  "share.echo.idsScoped": "This drawing's ids are now scoped to \"{tag}\".",
  "share.refuse.serverRefused": "The server refused a request ({reason}).",
  "share.refuse.serverRefusedBranch": "The server refused a request ({reason}, {branch}).",
  "share.refuse.alreadySharing": "Already sharing in {room}. UNSHARE leaves it.",
  "share.prompt.server": "Server <ws://localhost:8080>",
  "share.prompt.room": "Room <doc:project/drawing>",
  "share.echo.connecting":
    "Connecting. Work already in this drawing is sent once the server has been caught up with — nothing is published before that, or a peer's edit to the same object would be lost rather than merged.",
  "share.refuse.notSharing": "Not sharing. SHARE joins a room.",
  "share.echo.left": "Left {room}. Anything not yet sent stays in this drawing's log.",
  "share.echo.usingSignedIn": "Using signed-in server session for {email}.",
  "vcompact.echo.checkpointSaved": "Saved server checkpoint on {branch} at seq {seq}.",
  "vcompact.echo.checkpointFailed": "Local history compacted, but server checkpoint upload failed: {detail}",
  "serverAuth.prompt.server": "Server URL <http://localhost:8080>",
  "serverAuth.prompt.action": "Server auth action",
  "serverAuth.prompt.email": "Email address",
  "serverAuth.prompt.code": "Verification code",
  "serverAuth.prompt.oidcToken": "Paste session token or redirect URL with #token=",
  "serverAuth.prompt.legacyCode": "Room join code",
  "serverAuth.prompt.methodBoth": "Sign-in method",
  "serverAuth.prompt.methodBothWithCode": "Sign-in method",
  "serverAuth.prompt.methodEmailWithCode": "Sign-in method",
  "serverAuth.prompt.methodOidcWithCode": "Sign-in method",
  "serverAuth.echo.emailSent": "Verification code sent to {email}.",
  "serverAuth.echo.signedIn": "Signed in as {email} via {method}.",
  "serverAuth.echo.oidcOpened": "Opened SSO sign-in in your browser: {url}",
  "serverAuth.echo.sessionInvalid": "Session token was rejected or expired.",
  "serverAuth.echo.authOff": "No interactive sign-in methods enabled (server auth mode: {mode}).",
  "serverAuth.echo.statusSignedIn": "Signed in as {email} ({method}); server auth mode is {mode}.",
  "serverAuth.echo.statusSignedOut": "Not signed in; server auth mode is {mode}.",
  "serverAuth.echo.signedOut": "Signed out of server session.",
  "serverAuth.echo.unknownAction": "Unknown auth action \"{action}\". Use Status, SignIn, or SignOut.",
  "serverAuth.echo.browserOpened": "Opened browser sign-in page: {url}",
  "serverAuth.echo.notSignedIn": "Not signed in to this server yet.",
  "serverAuth.echo.noSessions": "No active sessions returned for this account.",
  "serverAuth.echo.sessionRowCurrent": "  {id} ({provider}, current) — {identity}",
  "serverAuth.echo.sessionRow": "  {id} ({provider}) — {identity}",
  "serverAuth.echo.signedOutOthers.one": "Signed out {count} other session.",
  "serverAuth.echo.signedOutOthers.other": "Signed out {count} other sessions.",
  "serverAuth.echo.failed": "Server auth failed: {detail}",
  "draftSpace.prompt.action": "Draft Space action",
  "draftSpace.prompt.server": "Server URL <http://localhost:8080>",
  "draftSpace.prompt.identity": "Your display name or email",
  "draftSpace.prompt.title": "Project space title",
  "draftSpace.prompt.mode": "Access mode",
  "draftSpace.prompt.code": "Draft Space join code",
  "draftSpace.prompt.password": "Space password (Enter for none)",
  "draftSpace.prompt.drawing": "Drawing name or ID to open/create",
  "draftSpace.prompt.inviteEmail": "Email or identity to invite",
  "draftSpace.prompt.inviteRole": "Member role",
  "draftSpace.prompt.uninviteEmail": "Email or identity to remove",
  "draftSpace.prompt.pickAsset": "Choose XREF or asset file to upload",
  "draftSpace.prompt.assetId": "Asset ID or filename to download",
  "draftSpace.prompt.checkpointDir": "Checkpoint action",
  "draftSpace.fileFilter.assets": "Draft Space Assets",
  "draftSpace.echo.created": "Created Draft Space \"{title}\" ({spaceId}), join code {code}, role {role}.",
  "draftSpace.echo.joined": "Joined Draft Space \"{title}\" ({spaceId}) as {role} — {drawings} drawings, {assets} assets.",
  "draftSpace.echo.status": "Draft Space \"{title}\" ({spaceId}) — role {role}, mode {mode}, {drawings} drawings, {assets} assets.",
  "draftSpace.echo.noDrawings": "This Draft Space has no drawing rooms yet. Use Open to create one.",
  "draftSpace.echo.drawingRow": "  {drawingId}: {name} ({roomId})",
  "draftSpace.echo.openedDrawing": "Opened drawing room \"{name}\" ({drawingId}) at {roomId}.",
  "draftSpace.echo.invited": "Invited {email} with role {role}.",
  "draftSpace.echo.uninvited": "Removed invite for {email}.",
  "draftSpace.echo.assetUploaded": "Uploaded asset \"{name}\" ({assetId}, {bytes} bytes).",
  "draftSpace.echo.assetDownloaded": "Downloaded asset {assetId} to {path}.",
  "draftSpace.echo.assetDownloadedCached": "Saved cached asset {assetId} (304 ETag hit) to {path}.",
  "draftSpace.echo.checkpointPushed": "Uploaded checkpoint for {drawingId} ({branch} seq {seq}).",
  "draftSpace.echo.noCheckpoint": "No server checkpoint found on branch {branch}.",
  "draftSpace.echo.checkpointFound": "Latest checkpoint on {branch}: seq {seq} ({tailDeltas} trailing deltas).",
  "draftSpace.echo.left": "Left Draft Space.",
  "draftSpace.echo.notConnected": "Not connected to a Draft Space.",
  "draftSpace.echo.joinFirst": "Create or join a Draft Space first.",
  "draftSpace.echo.unknownAction": "Unknown Draft Space action \"{action}\".",
  "draftSpace.echo.failed": "Draft Space request failed: {detail}",
  /**
   * ⚠⚠ **`commands/group` — the eleventh slice, 2026-08-26. ONE file.**
   *
   * ⚠ **`flipPrompt` came with it.** It lives in `commands/format.ts`, builds
   * *"{subject} is ON — Enter turns it off, or"* as raw English, and has three
   * callers. `format.ts` is on NO inventory, so it is the `describeFilter` /
   * `pointFilter` shape a fourth time: **a producer outside the directory whose
   * output the directory cannot make French without.** Two of the three
   * subjects were literals and are keyed here; the third already passes a
   * variable.
   *
   * ⚠⚠ **`objects(n)` was a plural helper spliced into the MIDDLE of six
   * sentences** — `${objects(n)} added to "${name}" — ${objects(m)} in it now.`
   * Two counts in one sentence, and `tPlural` keys on one. So the count phrase
   * is its own pair and the sentences take it pre-rendered, which is exactly
   * `xref.describe.loaded`'s shape.
   *
   * ⚠ `GROUPEDIT`, `ON`/`OFf` and `Add` are TYPED and stay canonical.
   *
   * ⚠⚠ **NAMED `grouping.*`, NOT `group.*` — that namespace was already taken.**
   * `group.<id>` is the RIBBON's panel captions, and `shellText.test.ts` asserts
   * that *every* `group.*` key names a ribbon group that exists. Writing
   * `group.echo.created` demanded a ribbon group called `echo`. The guard caught
   * it on the first run, which is the whole point of a total check over a
   * prefix — and is why this slice is `grouping.*`.
   */
  /* ⚠⚠ `{subject}` is the grammatical SUBJECT here, which rule 1 in `t.ts`   */
  /*   forbids — French must agree the participle with it and cannot, so the  */
  /*   French made the state a LABEL after a colon. Found by driving PICKSTYLE. */
  /* ⛔⛔ AND ENGLISH INFLECTS TOO. "The English inflects nothing" was written  */
  /*   here while every subject was singular; two of three are plural, so a    */
  /*   drafter read "Recovery copies is ON" (AUTOSAVE) and "Automatic update   */
  /*   checks is ON" — 0.6.4 drive test, 2026-09-23. English takes the French  */
  /*   shape now: a label, a colon, and no verb or pronoun to agree.           */
  "flip.prompt.on": "{subject}: ON — Enter switches to OFF, or",
  "flip.prompt.off": "{subject}: OFF — Enter switches to ON, or",
  "flip.subject.groupSelection": "Group selection",
  "flip.subject.autoUpdate": "Automatic update checks",
  "flip.subject.autosave": "Recovery copies",
  "grouping.count.objects.one": "{count} object",
  "grouping.count.objects.other": "{count} objects",
  "grouping.refuse.noneInGroup": "None of those objects is in a group.",
  "grouping.refuse.severalGroups":
    "Those objects are in {count} different groups ({names}). Select objects from one.",
  "grouping.echo.leftClause": "{objects} left \"{from}\"",
  "grouping.echo.leftFor": "{clauses} for \"{name}\".",
  "grouping.prompt.select": "Select objects to group",
  "grouping.prompt.name": "Enter a name for the group <{default}>",
  "grouping.validate.needsName": "A group needs a name.",
  "grouping.validate.existsAdd":
    "A group named \"{name}\" already exists — GROUPEDIT Add puts objects into it.",
  "grouping.validate.exists": "A group named \"{name}\" already exists.",
  "grouping.echo.created": "Group \"{name}\" — {objects}.",
  "grouping.echo.dissolved": "Group \"{name}\" dissolved. Its {objects} are unchanged.",
  "grouping.prompt.edit": "Group \"{name}\" — {objects}, or",
  "grouping.prompt.rename": "Enter a new name for \"{name}\"",
  "grouping.echo.renamed": "Group \"{name}\" is now \"{next}\".",
  "grouping.prompt.addTo": "Select objects to add to \"{name}\"",
  "grouping.echo.added": "{added} added to \"{name}\" — {total} in it now.",
  "grouping.echo.nothingToAdd": "Already in \"{name}\" — nothing to add.",
  "grouping.prompt.removeFrom": "Select objects to remove from \"{name}\"",
  "grouping.refuse.noneInNamed": "None of those objects is in \"{name}\".",
  "grouping.echo.removed": "{removed} removed from \"{name}\" — {total} in it now.",
  "grouping.echo.removedLast": "{removed} removed. \"{name}\" has no members left and is gone.",
  "grouping.echo.selectionOn": "Group selection on — picking one member selects the whole group.",
  "grouping.echo.selectionOff":
    "Group selection off — a pick selects one object, and groups stay as they are.",
  /* ── commands/settings — the shell chrome: MENUBAR, RIBBONDOCK, RIBBONICONS, RIBBONALIGN, RIBBONTOOLS ─── */
  "command.refuse.noSuchCommand": "No command called \"{name}\".",
  "menuBar.echo.stillTyped": " Everything is still on the command line.",
  "ribbon.dock.top": "at the top",
  "ribbon.dock.bottom": "at the bottom",
  "ribbon.dock.left": "on the left",
  "ribbon.dock.right": "on the right",
  "propbar.echo.docked": "Properties bar docked {dock}.",
  "propbar.echo.wasHidden":
    " It was hidden, so it is showing now — PROPBAR 0 hides it again.",
  "propbar.prompt.dock": "Properties bar is docked {dock} — where should it go?",
  "ribbon.prompt.dock": "Ribbon is docked {dock} — where should it go?",
  "ribbon.echo.docked": "Ribbon docked {dock}.",
  "ribbon.echo.wasHidden": " It was hidden, so it is showing now — RIBBON 0 hides it again.",
  "ribbon.iconSize.small": "small",
  "ribbon.iconSize.medium": "medium",
  "ribbon.iconSize.large": "large",
  "ribbon.prompt.iconSize": "Ribbon icons are {size} — what size?",
  "ribbon.echo.iconSize": "Ribbon icons: {size}.",
  "ribbon.align.left": "on the left",
  "ribbon.align.center": "centered",
  "ribbon.align.right": "on the right",
  "ribbon.prompt.align": "Ribbon panels sit {align} — where should they sit?",
  "ribbon.echo.align": "Ribbon panels: {align}.",
  "ribbonTools.prompt.which": "Enter the command to hide from the ribbon, or",
  "ribbonTools.echo.noneHidden": "Nothing is hidden from the ribbon.",
  "ribbonTools.echo.hiddenList": "Hidden: {list}.",
  "ribbonTools.label.panel": "{name} panel",
  "ribbonTools.echo.shownAgain.one": "{count} item shown again.",
  "ribbonTools.echo.shownAgain.other": "{count} items shown again.",
  "ribbonTools.echo.nothingWasHidden": "Nothing was hidden.",
  "ribbonTools.echo.hidden":
    "Hidden from the ribbon: {name}. RIBBONTOOLS Show puts everything back.",
  /* ── commands/settings — the drafting-aid toggles, and ISOPLANE ──────────────────────────────── */
  "toggle.grid.on": "Grid on.",
  "toggle.grid.off": "Grid off.",
  "toggle.grid3d.on": "3D pane grid on — the 2D grid is GRID.",
  "toggle.grid3d.off": "3D pane grid off — the 2D grid is GRID.",
  /* ⚠ Its ON line SAYS WHAT HAPPENS, because the feature is invisible until a
     word is wrong: "Spell checking on." would leave a drafter watching a
     correctly-spelled title block for a squiggle that is never coming. */
  "toggle.spellcheck.on": "Spell checking is on — misspelled words are underlined as you type.",
  "toggle.spellcheck.off": "Spell checking is off.",
  "toggle.axes.on":
    "Axis lines on — independent of the grid lattice, which GRID switches separately.",
  "toggle.axes.off":
    "Axis lines off — independent of the grid lattice, which GRID switches separately.",
  "toggle.isometric.on":
    "Isometric drafting on — the grid, the snap and Ortho follow the current isoplane. ISOPLANE chooses it.",
  "toggle.isometric.off": "Isometric drafting off — the grid and snap are square again.",
  "toggle.snap.on": "Grid snap on.",
  "toggle.snap.off": "Grid snap off.",
  "toggle.ortho.on": "Ortho on.",
  "toggle.ortho.off": "Ortho off.",
  "toggle.polar.on": "Polar tracking on.",
  "toggle.polar.off": "Polar tracking off.",
  "toggle.osnap.on": "Object snap on.",
  "toggle.osnap.off": "Object snap off.",
  "toggle.otrack.on": "Object snap tracking on.",
  "toggle.otrack.off": "Object snap tracking off.",
  "toggle.dynucs.on": "Dynamic UCS on.",
  "toggle.dynucs.off": "Dynamic UCS off.",
  "toggle.dyninput.on": "Dynamic input on.",
  "toggle.dyninput.off": "Dynamic input off.",
  "toggle.lineweight.on": "Lineweight display on.",
  "toggle.lineweight.off": "Lineweight display off.",
  "isoplane.name.left": "Left",
  "isoplane.name.top": "Top",
  "isoplane.name.right": "Right",
  "isoplane.axes.top": "30° and 150°",
  "isoplane.axes.left": "150° and vertical",
  "isoplane.axes.right": "30° and vertical",
  "isoplane.echo.set": "Isoplane {plane} — Ortho locks to {axes}.",
  /* ── commands/settings — PROJMODE, SEVERWARN, VIEWTRANS, ZOOMSPEED, ELEV, LANGUAGE, SETTINGS, WSRESET ─── */
  "projmode.echo.on":
    "TRIM and EXTEND now cut against what crosses in the VIEW; each entity keeps its own plane.",
  "projmode.echo.off": "TRIM and EXTEND cut against COPLANAR entities only.",
  "severwarn.echo.on": "Subobject edits will ask before severing a solid's history.",
  "severwarn.echo.off": "Subobject edits will sever without asking.",
  "viewTransition.prompt.duration": "View transition in milliseconds <{current}>",
  "viewTransition.echo.instant": "View transitions are instant.",
  "viewTransition.echo.set": "View transitions take {ms} ms.",
  "zoomSpeed.rate": "{factor}× a notch, about {notches} notches to double",
  "zoomSpeed.prompt.speed":
    "Wheel zoom speed is {current} ({rate}) — 1 is finest, {max} is fastest <{current}>",
  "zoomSpeed.echo.set": "Wheel zoom speed: {speed} — {rate}.",
  "elev.prompt.elevation": "Specify new default elevation <{current}>",
  "elev.prompt.thickness": "Specify new default thickness <{current}>",
  "elev.echo.set": "Elevation {z}, thickness {thickness}.",
  "elev.note.surfaces": " Thickened entities are SURFACES, not solids — use EXTRUDE for volume.",
  "elev.note.atZ": " New geometry is created at this Z; the plan view is unchanged.",
  "elev.note.flat": " New geometry is flat on the WCS XY plane.",
  "language.echo.current": "Language: {language}. ",
  "language.echo.typedUnaffected":
    "Commands you TYPE are unaffected — they are English in every language.",
  "language.prompt.which": "Language <{current}>",
  "language.echo.set": "Language: {language}.",
  /* ⚠⚠ A PREVIEW language's mark (added 2026-10-02) — and it is rendered in
     THAT language, never the current one: `languageLabel()` reads it with
     `tIn(tag, …)`, so the German entry reads "Deutsch (Vorabversion)" in
     Settings and LANGUAGE whatever the app is speaking, for the reason the
     chooser shows endonyms at all. (The licence gate lists no preview.) It also keeps the Settings table's frozen labels honest.
     ⚠ "Preview" here is a PRE-RELEASE, not the plot preview — one English word,
     two concepts, and the target languages are where they come apart.
     {language} is the endonym. */
  "language.label.preview": "{language} (preview)",
  /* The LANGUAGE command's list of what may be chosen. The prompt's own
     brackets show only TAGS, because a tag is what is typed — so without this a
     preview's mark would appear nowhere in the command. {choices} is
     "tag label" pairs, comma-separated. */
  "language.echo.choices": "Languages: {choices}.",
  /* ⚠⚠ Said ONCE, when a drafter CHOOSES a preview — from Settings or
     LANGUAGE (`languagePreviewNotice.ts`). Rendered in the
     language just chosen. REPORT is a command name and stays REPORT in every
     language: it is what the drafter types. {language} is the endonym. */
  "language.echo.preview":
    "{language} is a preview: a machine-drafted translation that no native speaker has reviewed yet. Reports of anything that reads wrong are welcome — type REPORT.",
  "settingsOpen.echo.all":
    "Settings opened. Every control names the command that does the same thing.",
  "settingsOpen.echo.drafting":
    "Drafting settings opened. Every control there names the command that does the same thing — SNAP, GRID, POLAR, OSNAPS and the rest still work typed.",
  "wsreset.prompt.confirm": "Reset the panels and toolbars to the shipped arrangement?",
  "wsreset.echo.kept": "Workspace left as it is.",
  "wsreset.echo.reset":
    "Workspace reset to the shipped arrangement. Named workspaces are untouched.",
  /* ── commands/settings — WORKFOLDER, TEMPLATEFOLDER, SNAPCOLOR, OSNAPS, SETTINGSRELOAD, HISTORY/COPYHIST ─── */
  "workFolder.dialog.title": "Choose Working Folder",
  "workFolder.echo.current": "Working folder: {folder}",
  "workFolder.echo.none": "No working folder set.",
  "templatesFolder.dialog.title": "Choose Templates Folder",
  "templatesFolder.echo.current": "Templates folder: {folder}",
  "templatesFolder.echo.noHost": "Templates are not stored on this host.",
  "templatesFolder.echo.set":
    "Templates folder: {folder} — templates already written stay where they are.",
  "snapColor.prompt.pick": "Snap marker color <{current}>",
  "snapColor.prompt.pickTheme": "Snap marker color <follows the theme>",
  "gripColor.prompt.pick": "Grip color <{current}>",
  "gripColor.prompt.pickTheme": "Grip color <follows the theme>",
  "gripHot.prompt.pick": "Hot grip color <{current}>",
  "gripHot.prompt.pickTheme": "Hot grip color <follows the theme>",
  "gripHover.prompt.pick": "Grip hover outline color <{current}>",
  "gripHover.prompt.pickTheme": "Grip hover outline color <follows the theme>",
  "osnaps.prompt.type": "Enter a snap type to toggle, or",
  "settingsFile.refuse.notFound": "Could not find the settings files: {error}",
  "settingsFile.refuse.unreadable": "Could not read the settings files: {error}",
  "settingsFile.echo.settingsAt": "settings.json is at {path}",
  "settingsFile.echo.applied": "Settings re-read and applied.",
  "settingsFile.echo.unchanged": "Settings re-read — nothing had changed on disk.",
  "settingsFile.echo.settingsPath": "settings.json: {path}",
  "settingsFile.echo.keybindingsPath": "keybindings.json: {path}",
  "commandHistory.echo.logEmpty": "There is nothing in the log yet.",
  "commandHistory.echo.copied.one": "{count} line copied to the clipboard.",
  "commandHistory.echo.copied.other": "{count} lines copied to the clipboard.",
  "commandHistory.echo.noClipboard": "The clipboard is not available here.",
  "commandHistory.echo.nothingTyped": "Nothing has been typed yet this session.",
  "commandHistory.echo.inputCount.one": "{count} input. COPYHIST copies the full log.",
  "commandHistory.echo.inputCount.other": "{count} inputs. COPYHIST copies the full log.",
  /* ── commands/settings — ALIAS, KEYBIND, WORKSPACE, TOOLPALETTE, and the four refusals made OUTSIDE the directory ─── */
  "name.refuse.tooLong": "That name is too long — 40 characters at most.",
  "aliasing.prompt.which": "Enter the alias to reassign, or",
  "aliasing.echo.noneReassigned":
    "No aliases have been reassigned — every command answers to its defaults.",
  "aliasing.echo.reset": "Aliases reset to their defaults.",
  "aliasing.prompt.reassign":
    "\"{alias}\" currently runs {command} — enter the command it should run, or",
  "aliasing.prompt.reassignNothing":
    "\"{alias}\" currently runs nothing — enter the command it should run, or",
  "aliasing.echo.cleared": "\"{alias}\" is back to its default.",
  "aliasing.echo.assigned": "\"{alias}\" now runs {command} ({aliases}).",
  "aliasing.echo.lostBy": " {command} no longer answers to it.",
  "aliasing.refuse.empty": "An alias cannot be empty.",
  "aliasing.refuse.hasSpace": "\"{alias}\" has a space in it — an alias is one word.",
  "aliasing.refuse.looksLikeCoordinate":
    "\"{alias}\" starts like a coordinate — the command line reads a leading digit, sign, \".\", \",\", \"@\" or \"<\" as a point being typed, so an alias cannot begin with one.",
  "aliasing.refuse.noSuchId": "There is no command with id \"{id}\".",
  "keybind.prompt.chord": "Press-and-type the key combination to bind (e.g. mod+shift+p), or",
  "keybind.label.when": " (when {when})",
  "keybind.echo.reset": "Keyboard shortcuts reset to their defaults.",
  "keybind.prompt.reassign":
    "{chord} currently runs {command} — enter the command it should run, or",
  "keybind.prompt.reassignNothing":
    "{chord} currently runs nothing — enter the command it should run, or",
  "keybind.echo.default": "{chord} is back to its default",
  "keybind.echo.defaultIs": " — {command}.",
  "keybind.echo.defaultNothing": " (nothing).",
  "keybind.echo.unbound": "{chord} no longer runs anything.",
  "keybind.echo.bound": "{chord} now runs {command}.",
  "keybind.refuse.needsKey": "A binding needs a key.",
  "keybind.refuse.notAChord": "\"{chord}\" is not a key combination.",
  "keybind.refuse.bareLetter":
    "\"{key}\" on its own goes to the command line as typing — bind it as an alias instead, or add a modifier.",
  "workspace.prompt.pick": "Workspaces: {names}. Enter one to restore, or",
  "workspace.prompt.noneYet": "No workspaces saved yet",
  "workspace.echo.noneSaved": "No workspaces saved. WORKSPACE Save keeps the current arrangement.",
  "workspace.prompt.name": "Enter a name for this workspace",
  "workspace.echo.saved":
    "Workspace \"{name}\" saved — the panel layout and which bars are showing.",
  "workspace.prompt.delete": "Enter the workspace to delete",
  "workspace.echo.deleted": "Workspace \"{name}\" deleted.",
  "workspace.refuse.noSuch": "No workspace called \"{name}\". WORKSPACE List shows them.",
  "workspace.echo.restored": "Workspace \"{name}\" restored.",
  "workspace.refuse.needsName": "A workspace needs a name.",
  "workspace.refuse.exists":
    "A workspace called \"{name}\" already exists. Delete it first, or pick another name.",
  /* ── commands/settings — GRIDUNIT, SNAPUNIT, POLARANG, LIMITS, UNITS ─────────────────────────── */
  "grid.prompt.spacing": "Grid spacing <{current}>",
  "grid.prompt.majorEvery": "Major line every <{current}>",
  "grid.echo.majorEvery": "Major grid line every {every}.",
  "grid.echo.spacing": "Grid spacing: {spacing}.",
  "snap.prompt.spacing": "Snap spacing <{current}>",
  "snap.echo.spacing": "Snap spacing: {spacing}.",
  "polar.prompt.increment": "Polar increment in degrees <{current}>",
  "polar.prompt.trackingWindow": "Tracking window in degrees <{current}>",
  "polar.echo.trackingWindow": "Polar tracking window: {degrees}°.",
  "polar.echo.everyDirectionTracks":
    " That is half the {increment}° increment or more, so every direction tracks.",
  "polar.echo.increment": "Polar increment: {degrees}°.",
  "limits.echo.areOn": "Grid limits are on: {from} to {to}.",
  "limits.echo.areOff": "Grid limits are off: {from} to {to}.",
  "limits.echo.noneSet": "No grid limits are set — the grid is drawn to the view edge.",
  "limits.prompt.lowerLeft": "Specify the lower-left corner or",
  "limits.refuse.noneToToggle": "No limits are set to turn on or off — pick two corners first.",
  "limits.echo.alreadyOn": "Grid limits are already on.",
  "limits.echo.alreadyOff": "Grid limits are already off.",
  "limits.echo.turnedOn": "Grid limits on — the lattice stops at the rectangle.",
  "limits.echo.turnedOff":
    "Grid limits off — the lattice is drawn to the view edge. The rectangle is kept.",
  "limits.prompt.upperRight": "Specify the upper-right corner",
  "limits.refuse.degenerate": "Those two corners make no rectangle — the grid would vanish.",
  "limits.echo.set": "Grid limits set to {width} by {height}, and turned on.",
  "units.prompt.lengthFormat": "Length format",
  "units.prompt.fractionDenominator": "Smallest fraction denominator (2, 4, 8 … 256) <{current}>",
  "units.prompt.decimalPlaces": "Decimal places <{current}>",
  "units.prompt.angleFormat": "Angle format",
  "units.prompt.angleDecimalPlaces": "Angle decimal places <{current}>",
  "units.prompt.baseUnit": "Insertion base unit",
  "units.echo.length": "Length: {format} — {sample} reads {reads}",
  "units.prompt.newMillimeters": "Decimal places for new millimeter drawings <{current}>",
  "units.prompt.newCentimeters": "Decimal places for new centimeter drawings <{current}>",
  "units.prompt.newMeters": "Decimal places for new meter drawings <{current}>",
  "units.prompt.newInchFraction": "Smallest inch fraction for new architectural drawings (2, 4 … 128) <{current}>",
  "units.prompt.newInchDecimals": "Decimal places for new engineering and decimal-inch drawings <{current}>",
  "units.validate.newInchFraction": "Enter one of {list}.",
  "units.echo.newDefaults": "New drawings will start with these. Drawings already open or saved keep theirs.",
  "units.echo.angle": "Angle: {format} — 45° reads {reads}",
  "units.echo.baseUnit": "Insertion base unit: {unit}",
  /* ── commands/settings — CMDLINES, CMDSUGGEST, CMDDOCK, CMDOPACITY, CMDFONT, MACRO ───────────── */
  "commandLine.prompt.lines.one": "The command line shows {count} line — how many <{count}>",
  "commandLine.prompt.lines.other": "The command line shows {count} lines — how many <{count}>",
  "commandLine.echo.lines.one": "The command line: {count} line.",
  "commandLine.echo.lines.other": "The command line: {count} lines.",
  "commandLine.prompt.rows.one": "Autocomplete shows {count} row — how many <{count}>",
  "commandLine.prompt.rows.other": "Autocomplete shows {count} rows — how many <{count}>",
  "commandLine.echo.rows.one": "Autocomplete: {count} row.",
  "commandLine.echo.rows.other": "Autocomplete: {count} rows.",
  "commandLine.dock.bottom": "docked at the bottom",
  "commandLine.dock.top": "docked at the top",
  "commandLine.dock.floating": "floating over the drawing",
  "commandLine.prompt.dock": "The command line is {where} — where should it go <{current}>, or",
  "commandLine.echo.dock": "The command line is {where}.",
  "commandLine.echo.fadeHint": " CMDOPACITY sets how far it fades while you draw.",
  "commandLine.prompt.opacity":
    "The floating command line fades to {current} while you draw — how faint <{current}>",
  "commandLine.echo.opacity": "The floating command line fades to {opacity} while you draw.",
  "commandLine.echo.dockedHint":
    " It is docked at the moment, so nothing fades until CMDDOCK Floating.",
  "commandLine.prompt.font":
    "The command line is {size}px {family} at {lineHeight} line height — change which <Size>, or",
  "commandLine.prompt.fontFamily": "Enter a monospace font family <{current}>",
  "commandLine.echo.fontFamily":
    "The command line is set in {family}, with monospace as the fallback.",
  "commandLine.prompt.fontSize": "Enter a font size in pixels <{current}>",
  "commandLine.echo.fontSize": "The command line is {size}px.",
  "commandLine.echo.fontSizeTall.one": " Its {count} line is {tall}px tall now.",
  "commandLine.echo.fontSizeTall.other": " Its {count} lines are {tall}px tall now.",
  "commandLine.prompt.lineHeight":
    "Enter a line height, as a multiple of the font size <{current}>",
  "commandLine.echo.lineHeight": "The command line's line height is {multiple}× its font size.",
  "macro.prompt.action.one": "Macro — {count} saved <Run>",
  "macro.prompt.action.other": "Macro — {count} saved <Run>",
  "macro.prompt.actionNone": "Macro — none saved yet <Save>",
  "macro.echo.noneSavedHint": "No macros saved. MACRO Save keeps the last few things you typed.",
  "macro.echo.listRow": "{name} — {lines}: {body}",
  "macro.prompt.whichDelete": "Enter the macro to delete",
  "macro.echo.deleted": "Macro \"{name}\" deleted.",
  "macro.prompt.whichRun": "Enter the macro to run",
  "macro.echo.running": "Running \"{name}\" — {lines}. ESC stops it.",
  "macro.refuse.nothingTyped": "Nothing has been typed yet to save.",
  "macro.prompt.howMany": "How many of the last inputs? {available} available <{current}>",
  "macro.refuse.zeroLines": "That is no lines at all.",
  "macro.echo.saving": "Saving: {body}",
  "macro.prompt.name": "Enter a name for the macro",
  "macro.echo.saved": "Macro \"{name}\" saved — {lines}. ",
  "macro.echo.typedOnly": "⚠ It replays what you TYPED; anything done with the mouse is not in it.",
  "macro.refuse.noneSaved": "No macros saved.",
  "macro.prompt.withList": "{prompt} [{names}]",
  "macro.echo.stoppedNow": "Macro stopped.",
  "macro.echo.noneRunning": "No macro is running.",
  /* ── commands/settings — ISOPLANE's own prompt, the last inline one in the directory ─────────── */
  "isoplane.prompt.which": "Isoplane <{default}>",
  "isoplane.prompt.cycle": "cycle",
  /* ── ui/Ribbon.tsx — four strings found by DRIVING the settings slice, not by any list ───────── */
  "ribbon.showEverything.one": "Show everything hidden ({count})",
  "ribbon.showEverything.other": "Show everything hidden ({count})",
  "ribbon.aria.expand": "Expand ribbon",
  "ribbon.aria.collapse": "Collapse ribbon",
  "ribbon.tooltip.expand": "Expand",
  "ribbon.tooltip.collapse": "Collapse to tabs",
  /* ── ui/Ribbon.tsx — the handle that stacks the buttons in more columns or  */
  /*   rows (added 2026-10-07), and the menu item that does its double-click. */
  "ribbon.menu.fit": "Fit every panel",
  "ribbon.menu.showLabels": "Button names",
  "ribbon.menu.hide": "Hide ribbon",
  "ribbon.group.pinned": "Pinned",
  "ribbon.bringToolForward": "Bring {name} forward",
  "ribbon.sendToolBack": "Send {name} back",
  "ribbon.bringGroupForward": "Bring the {name} panel forward",
  "ribbon.sendGroupBack": "Send the {name} panel back",
  "ribbon.resetOrder": "Reset ribbon order",
  "ribbon.grip.aria": "Ribbon size",
  /* ── ui/ — the ActivityBar's tooltips, and the nine PURPOSES that live in commands/panels.ts ─── */
  "shell.panel.tooltip": "{label} — {purpose}",
  "shell.panel.notBuilt": "{label} — not built yet",
  "shell.panel.notInThisBuild": "{label} — not available in this build",
  /* ⚠ A PREVIEW panel's name wherever it is listed — its tab, its rail button and
     hint, the Window menu (`panelShownLabel`; DRIVE ND1). "Preview" is a
     PRE-RELEASE here, as in `language.label.preview`, never the plot preview.
     {label} is the panel's name. */
  "shell.panel.preview": "{label} (preview)",
  "panel.properties.purpose": "What the selection is, and editing it",
  "panel.layers.purpose": "The layer table — color, linetype, lineweight, freeze, lock, plot",
  "panel.history.purpose": "The undo stack, newest first — click a step to roll back to it",
  "panel.libraries.label": "Block libraries",
  "panel.libraries.purpose": "Folders of symbol drawings, and which of them get a button",
  "cmd.panel.libraries.title": "Block libraries",
  "panel.blocks.purpose": "The block definitions — insert by picking rather than typing a name",
  "panel.xrefs.purpose": "Attached references, their paths and their reload state",
  "panel.underlays.purpose": "Attached PDF underlays, their pages and whether each still reads",
  /**
   * ⚠ The state.* strings are LABELS and carry no full stop; the empty state
   * and the echo are sentences and do.
   *
   * ⚠⚠ They are PdfSheetOpen's own three causes, not a fourth vocabulary
   * invented for the panel — this build has no reader, this file will not read,
   * this file has only N pages. The count survives to the row.
   *
   * ⚠ noSuchPage takes {pages} as a composed count phrase (underlay.count.pages)
   * so a one-page file reads "has only 1 page" rather than "1 pages".
   */
  "underlaysPanel.empty": "No underlays attached.",
  "underlaysPanel.row.name": "{file}, page {page}",
  "underlaysPanel.state.checking": "Checking\u2026",
  "underlaysPanel.state.ok": "Reads normally",
  "underlaysPanel.state.noReader": "This build cannot read underlay pages",
  "underlaysPanel.state.unreadable": "This file will not read",
  "underlaysPanel.state.noSuchPage": "This file has only {pages}",
  "underlaysPanel.tip.select": "Select this underlay \u2014 {file}",
  "underlaysPanel.tip.recheck": "Check this file again",
  "underlaysPanel.aria.recheck": "Check {file} again",
  /* ── ui/panels/MaterialsPanel — docs/internal/MATERIALS_SCOPE.md §9. Nothing here is drawn. ── */
  "panel.materials.purpose": "The drawing's materials — kept with the file and edited here, not drawn",
  /* ── ui/panels/ParametersPanel — System Definition Spec §3.3 ── */
  "panel.parameters.purpose": "A system definition's parameters — flexed here, and the geometry follows",
  "parametersPanel.notASystem": "This drawing is not a system definition — {command} starts one.",
  "parametersPanel.empty": "This system has no parameters yet — {command} adds one.",
  "parametersPanel.col.name": "Parameter",
  "parametersPanel.col.value": "Value",
  "parametersPanel.derived": "Set by its formula: {formula}",
  "parametersPanel.unreadable": "{name} cannot be \"{text}\" — that is not a value it reads.",
  "parametersPanel.detail": "{kind}, {scope}; default {fallback}",
  "parametersPanel.detailRanged": "{kind}, {scope}; default {fallback}, {range}",
  "parametersPanel.footer": "Each value regenerates the system as you enter it. {flex} does the same at the command line, and {test} tries every value in each range.",
  "parametersPanel.constraints.heading": "2D Constraints",
  "parametersPanel.constraints.dof": "{n} DOF",
  "parametersPanel.constraints.fullyConstrained": "Fully constrained",
  "parametersPanel.constraints.conflicting": "Conflicting",
  "parametersPanel.constraints.redundant": "Redundant",
  "parametersPanel.constraints.delete": "Delete constraint",
  "parametersPanel.constraints.paramLinked": "Driven by {param}",
  "parametersPanel.constraints.unreadable": "{id} cannot be \"{text}\".",
  "parametersPanel.constraints.positive": "{id} must be greater than zero.",
  "parametersPanel.constraints.kind.coincident": "Coincident",
  "parametersPanel.constraints.kind.fix": "Fix",
  "parametersPanel.constraints.kind.horizontal": "Horizontal",
  "parametersPanel.constraints.kind.vertical": "Vertical",
  "parametersPanel.constraints.kind.parallel": "Parallel",
  "parametersPanel.constraints.kind.perpendicular": "Perpendicular",
  "parametersPanel.constraints.kind.collinear": "Collinear",
  "parametersPanel.constraints.kind.equal": "Equal",
  "parametersPanel.constraints.kind.concentric": "Concentric",
  "parametersPanel.constraints.kind.midpoint": "Midpoint",
  "parametersPanel.constraints.kind.tangent": "Tangent",
  "parametersPanel.constraints.kind.symmetric": "Symmetric",
  "parametersPanel.constraints.kind.distance": "Distance",
  "parametersPanel.constraints.kind.dx": "Horizontal offset",
  "parametersPanel.constraints.kind.dy": "Vertical offset",
  "parametersPanel.constraints.kind.angle": "Angle",
  "parametersPanel.constraints.kind.radius": "Radius",
  "materialsPanel.empty": "This drawing has no materials. Use New to make one.",
  "materialsPanel.col.swatch": "Diffuse color",
  "materialsPanel.col.name": "Name",
  "materialsPanel.col.source": "Source",
  "materialsPanel.col.objects": "Objects",
  "materialsPanel.btn.new": "New",
  "materialsPanel.btn.duplicate": "Duplicate",
  "materialsPanel.btn.delete": "Delete",
  "materialsPanel.btn.assign": "Assign to selection",
  "materialsPanel.btn.clear": "Clear from selection",
  "materialsPanel.tip.new": "Make a new material",
  "materialsPanel.tip.duplicate": "Make a copy of \"{name}\"",
  "materialsPanel.tip.delete": "Delete \"{name}\"",
  "materialsPanel.tip.selectFirst": "Click a material in the list first",
  "materialsPanel.tip.selectObjects": "Select objects in the drawing first",
  "materialsPanel.tip.assign.one": "Give the {count} selected object \"{name}\"",
  "materialsPanel.tip.assign.other": "Give the {count} selected objects \"{name}\"",
  "materialsPanel.tip.nothingToClear": "No selected object has a material",
  "materialsPanel.tip.clear.one": "Take the material off {count} selected object",
  "materialsPanel.tip.clear.other": "Take the material off {count} selected objects",
  "materialsPanel.notDrawn": "Materials render in 3D shaded/PBR views and export to STEP, glTF, 3DM, and IFC.",
  "materialsPanel.section.colors": "Colors",
  "materialsPanel.section.surface": "Surface",
  "materialsPanel.section.pbr": "Physically based",
  "materialsPanel.section.textures": "Texture maps",
  "materialsPanel.noTextures": "No texture maps.",
  "materialsPanel.textureOff": "(off)",
  /* fix/069: the list and the editor take turns (`MaterialsPanel.tsx`'s      */
  /*   header).                                                               */
  "materialsPanel.btn.back": "Back",
  "materialsPanel.tip.back": "Back to the list of materials",
  "materialsPanel.tip.open": "Edit \"{name}\"",
  "materialsPanel.tip.renameHere": "Double-click to rename",
  /* A folding section heading, shared by the Materials editor and the Sheet    */
  /*   panel (`ui/panels/foldSection.tsx`, fix/070 — these two were           */
  /*   `materialsPanel.tip.collapseSection` / `…expandSection` until then).    */
  /*   `{section}` is the section's own heading as shown.                      */
  "panelSection.tip.collapse": "Hide {section}",
  "panelSection.tip.expand": "Show {section}",
  "material.aria.newName": "New material name",
  "material.aria.rename": "Rename material",
  "material.menu.rename": "Rename \"{name}\"",
  "material.menu.duplicate": "Duplicate \"{name}\"",
  "material.menu.new": "New material",
  "material.menu.assign": "Assign \"{name}\" to the selection",
  "material.menu.delete": "Delete \"{name}\"",
  "material.menu.deleteRefused": "Delete \"{name}\" — {reason}",
  "material.validate.needsName": "A material needs a name.",
  "material.validate.nameTaken": "A material called \"{name}\" already exists.",
  "material.validate.number": "Enter a number.",
  "material.validate.unit": "Enter a number from 0 to 1.",
  "material.validate.shine": "Enter a number from 0 to 255.",
  "material.validate.positive": "Enter a number greater than 0.",
  "material.validate.nonNegative": "Enter a number of 0 or more.",
  "material.refuse.noSuch": "That material is no longer in the drawing.",
  "material.refuse.stillUsed.one": "{count} object still uses \"{name}\". Assign it another material first.",
  "material.refuse.stillUsed.other": "{count} objects still use \"{name}\". Assign them another material first.",
  "material.refuse.layerUses.one":
    "{count} layer still uses \"{name}\". Give it another material in the Layers panel first.",
  "material.refuse.layerUses.other":
    "{count} layers still use \"{name}\". Give them another material in the Layers panel first.",
  "material.refuse.noSuchNamed": "No material is called \"{name}\".",
  "material.refuse.ambiguous": "{count} materials are called \"{name}\". Choose one in the Materials panel ({materials}).",
  "material.prompt.name": "Enter material name to assign",
  "material.echo.assigned.one": "\"{name}\" assigned to {count} object.",
  "material.echo.assigned.other": "\"{name}\" assigned to {count} objects.",
  "material.echo.cleared.one": "Material removed from {count} object.",
  "material.echo.cleared.other": "Material removed from {count} objects.",
  "material.echo.skipped.one": "{count} object skipped: only solids, surfaces and regions take a material.",
  "material.echo.skipped.other": "{count} objects skipped: only solids, surfaces and regions take a material.",
  "material.echo.nothingChanged": "Nothing changed.",
  /* The Materials panel's edits, said on the command line (fix/068, DRIVE      */
  /*   10-19 (d)): none has a typed command, so the panel says them itself.     */
  /* ⚠ `{field}` is the editor row's own label (`material.field.*`,             */
  /*   `material.pbr.*`), and `{value}` the number or colour as its box shows   */
  /*   it. On and off are two sentences, never a translated word substituted.   */
  "material.echo.created": "Material \"{name}\" created.",
  "material.echo.renamed": "Material \"{from}\" renamed \"{name}\".",
  "material.echo.duplicated": "\"{name}\" copied as \"{copy}\".",
  "material.echo.deleted": "Material \"{name}\" deleted.",
  "material.echo.valueSet": "\"{name}\": {field} set to {value}.",
  "material.echo.switchedOn": "\"{name}\": {field} turned on.",
  "material.echo.switchedOff": "\"{name}\": {field} turned off.",
  "material.source.draft": "Made in Draft",
  "material.source.3dm": "3DM file",
  "material.source.dxf": "DXF file",
  "material.source.dwg": "DWG file",
  "material.source.step": "STEP file",
  "material.source.unknown": "Not recorded",
  "material.field.diffuse": "Diffuse",
  "material.field.ambient": "Ambient",
  "material.field.specular": "Specular",
  "material.field.emission": "Emission",
  "material.field.reflection": "Reflection",
  "material.field.transparent": "Transparent color",
  "material.field.shine": "Shine (0–255)",
  "material.field.transparency": "Transparency",
  "material.field.reflectivity": "Reflectivity",
  "material.field.ior": "Refraction index",
  "material.field.fresnelIor": "Fresnel index",
  "material.field.reflectionGloss": "Reflection gloss",
  "material.field.refractionGloss": "Refraction gloss",
  "material.field.fresnel": "Fresnel reflections",
  "material.field.disableLighting": "Ignore lighting",
  "material.pbr.baseColor": "Base color",
  "material.pbr.subsurfaceColor": "Subsurface color",
  "material.pbr.emission": "Emission",
  "material.pbr.metallic": "Metallic",
  "material.pbr.roughness": "Roughness",
  "material.pbr.specular": "Specular",
  "material.pbr.specularTint": "Specular tint",
  "material.pbr.subsurface": "Subsurface",
  "material.pbr.subsurfaceRadius": "Subsurface radius",
  "material.pbr.anisotropic": "Anisotropy",
  "material.pbr.anisotropicRotation": "Anisotropy rotation",
  "material.pbr.sheen": "Sheen",
  "material.pbr.sheenTint": "Sheen tint",
  "material.pbr.clearcoat": "Clear coat",
  "material.pbr.clearcoatRoughness": "Clear coat roughness",
  "material.pbr.opacity": "Opacity",
  "material.pbr.opacityIor": "Opacity refraction index",
  "material.pbr.opacityRoughness": "Opacity roughness",
  "material.slot.diffuse": "Diffuse map",
  "material.slot.bump": "Bump map",
  "material.slot.transparency": "Transparency map",
  "material.slot.environment": "Environment map",
  "material.slot.pbrSubsurface": "Subsurface map",
  "material.slot.pbrSubsurfaceScattering": "Scattering color map",
  "material.slot.pbrSubsurfaceScatteringRadius": "Scattering radius map",
  "material.slot.pbrMetallic": "Metallic map",
  "material.slot.pbrSpecular": "Specular map",
  "material.slot.pbrSpecularTint": "Specular tint map",
  "material.slot.pbrRoughness": "Roughness map",
  "material.slot.pbrAnisotropic": "Anisotropy map",
  "material.slot.pbrAnisotropicRotation": "Anisotropy rotation map",
  "material.slot.pbrSheen": "Sheen map",
  "material.slot.pbrSheenTint": "Sheen tint map",
  "material.slot.pbrClearcoat": "Clear coat map",
  "material.slot.pbrClearcoatRoughness": "Clear coat roughness map",
  "material.slot.pbrOpacityIor": "Opacity refraction map",
  "material.slot.pbrOpacityRoughness": "Opacity roughness map",
  "material.slot.pbrEmission": "Emission map",
  "material.slot.pbrAmbientOcclusion": "Ambient occlusion map",
  "material.slot.pbrDisplacement": "Displacement map",
  "material.slot.pbrClearcoatBump": "Clear coat bump map",
  "material.slot.specular": "Specular color map",
  "material.slot.refraction": "Refraction map",
  /**
   * ⚠⚠ A NOUN PHRASE in French, and that is not a translation choice. There is
   * nothing stable for a participle to agree with: "page" is feminine and
   * "fichier" masculine, and which one it appears to modify depends on what the
   * substitution looks like. Naming "sous-couche" gives it a fixed subject.
   * The same trap as xclip.echo.clipped's participle, caught while drafting.
   */
  "underlaysPanel.echo.selected": "Selected {file}, page {page}.",
  "underlaysPanel.echo.selectedImage": "Selected {file}.",
  "panel.views.purpose": "Named views, restorable by clicking",
  "panel.nodegraph.purpose": "The node editor — the one panel that is a canvas rather than a list",
  "panel.filter.purpose": "What can be picked, plus the criteria FILTER sets",
  /* ── ui/panels — the HISTORY, VIEWS, FILTER, XREFS and BLOCKS panels' own chrome ─────────────── */
  "historyPanel.tab.history": "History",
  "historyPanel.tab.versions": "Version Control",
  "historyPanel.empty": "Nothing done yet. Edits appear here as you make them.",
  "historyPanel.tip.redo": "Click to redo up to here",
  "historyPanel.tip.undo": "Click to roll back to here",
  "viewsPanel.tip.restore": "Restore \"{name}\"",
  "viewsPanel.aria.delete": "Delete {name}",
  "viewsPanel.tip.delete": "Delete \"{name}\"",
  "viewsPanel.echo.deleted": "Deleted view \"{name}\".",
  "filterPanel.clear": "Clear the filter",
  "filterPanel.alwaysExcluded": "Always excluded",
  /**
   * ⚠ The three criteria HEADINGS. They were arguments to a local `section()`
   * helper that renders them, which is why no guard listed them until one
   * asked about child EXPRESSIONS rather than child text.
   */
  "filterPanel.section.type": "Type",
  "filterPanel.section.layer": "Layer",
  "filterPanel.section.color": "Color",
  /**
   * ⚠⚠ **The separator is IN the key**, not concatenated at the call site.
   * French sets a space before a colon; a hardcoded ": " is the fault that
   * nearly broke 516 prompts.
   */
  "filterPanel.section.item": "{section}: {value}",
  /**
   * ⚠⚠ The panel's two HEADLINE sentences, interleaved with expressions inside
   * a fragment — the one shape none of the four `ui/` guards reads, because
   * every one of them works a line at a time. Found by READING the file.
   * ⚠ `noCriteria` is a PLURAL: at one object the English read "all 1
   * selectable objects".
   */
  "filterPanel.noCriteria.one":
    "No criteria — the 1 selectable object can be picked. Switch anything on below to narrow it.",
  "filterPanel.noCriteria.other":
    "No criteria — all {count} selectable objects can be picked. Switch anything on below to narrow it.",
  "filterPanel.admittedOf": "{admitted} of {total}",
  /** ⚠ `{trim}` and `{fillet}` arrive as the canonical typed names. */
  "filterPanel.narrowed":
    "objects can be picked. Everything else still draws, still snaps, and is still reachable by {trim} and {fillet} — it just will not join a selection.",
  "xrefsPanel.tip.detach": "Detach \"{name}\" and remove its references",
  "xrefsPanel.aria.detach": "Detach {name}",
  "xrefsPanel.tip.rightClick": "Right-click a reference for more.",
  "xrefsPanel.tip.openXref": "Open XREF",
  "xrefsPanel.action.reload": "Reload \"{name}\"",
  "xrefsPanel.action.clip": "Clip \"{name}\"…",
  "xrefsPanel.action.reloadAll": "Reload all",
  "blocksPanel.tip.edit": "Edit \"{name}\" in the block editor",
  "blocksPanel.aria.edit": "Edit {name}",
  "blocksPanel.aria.renameBlock": "Rename block",
  "blocksPanel.tip.rightClick": "Right-click a block for more.",
  "blocks.menu.rename": "Rename \"{name}\"\u2026",
  "blocks.tip.renameRefused": "Cannot rename \"{name}\": {reason}",
  "blocksPanel.tip.purge": "Purge \"{name}\"",
  "blocksPanel.echo.purged": "Purged \"{name}\".",
  /* ── ui/ — the command line's grip, the 3D corner button, and the properties bar ─────────────── */
  "commandLine.aria.resize": "Resize the command line",
  "commandLine.tip.resize": "Drag to resize — CMDLINES sets it by number",
  "commandLine.menu.copyFailed": "Could not write to the clipboard.",
  "commandLine.menu.copy": "Copy",
  "commandLine.menu.copyAll": "Copy all",
  "commandLine.aria.input": "Command input",
  "commandLine.aria.inputBusy": "Command input (command running)",
  "corner3d.aria.mode": "Switch this pane between 2D and 3D",
  "corner3d.menu.2d": "2D drawing",
  "corner3d.menu.3d": "3D in this pane",
  "corner3d.menu.paperViewport3d": "3D viewport on sheet",
  "corner3d.menu.cornerWindow": "Corner 3D window",
  "corner3d.menu.fourViewports": "Four viewports",
  "corner3d.menu.singleViewport": "Single viewport",
  "corner3d.tip.to3d": "Show this pane in 3D",
  "corner3d.tip.paperViewport3d": "Toggle selected viewport 3D or add a 3D viewport on this sheet",
  "corner3d.tip.to2d": "Back to the 2D drawing",
  "corner3d.aria.resize": "Resize the 3D view",
  "corner3d.tip.resize": "Drag the corner to resize",
  "corner3d.aria.close": "Close the 3D view",
  "corner3d.tip.close": "Close the 3D view (3D reopens it)",
  "propBar.tip.layerOf": "The selection's layer",
  "propBar.tip.layerNew": "The layer new objects are drawn on",
  "propBar.tip.colorOf": "The selection's color",
  "propBar.tip.colorNew": "The color new objects are drawn in",
  "propBar.aria.linetype": "Linetype",
  "propBar.aria.lineweight": "Lineweight",
  /**
   * §11.6a's hatch controls. ⚠ Three, because the bar carries three facts about
   * the next hatch and one control cannot say all of them: the PICTURE says which
   * pattern, the NUMBER says at what scale, and islands says what happens inside.
   * ⚠ `propBar.aria.islands` is the only one that needs the word: a swatch and a
   * number announce themselves, "Normal / Outer / Ignore" does not.
   */
  /**
   * §11.6a's text block, requested 2026-09-11: like the current layer and
   * current hatch, also show the current text with its options — height, style,
   * justification, B, I, U, top, middle, bottom — and the same for dim style.
   *
   * ⚠⚠ **Justification is NOT `interface.align.*`.** Those three read "Left",
   * "Center", "Right" in English and mean the RIBBON's position on screen —
   * `RIBBONALIGN`'s stored token, which this repo already records as an identity
   * token rather than prose. **Identical English is not one concept**, and a
   * translator handed one key for both would be told they are.
   */
  /**
   * §11.6b's B / I / U. ⚠⚠ **The GLYPH is translated, not just the label.** A
   * French drafter's toolbar reads **G** (gras), **I** (italique), **S**
   * (souligné) — the letters are initials of the words, so a hardcoded "B" is
   * the same defect as hardcoded prose wearing one character.
   */
  /**
   * ⛔⛔ **`0` means "take the style's height", and it must NOT render as `—`.**
   * The bar already uses `—` for *a mixed selection whose values disagree*.
   * Height 0 is not a disagreement — it is a definite, meaningful choice that
   * the style decides. **Identical rendering, two different facts**, and a
   * drafter reading `—` would have no way to tell "they differ" from "by style".
   */
  "propBar.opt.heightByStyle": "By style",
  /**
   * ⚠ The tips for CURRENT mode — nothing selected, so these controls set what
   * the NEXT text is made with rather than changing anything that exists.
   * Separate keys from the `…Of` family because the two say different things:
   * one describes the selection, the other describes the future.
   */
  "propBar.tip.textStyleNext": "The text style for the next text",
  "propBar.tip.textHeightNext": "The height for the next text",
  "propBar.tip.hAlignNext": "How the next text sits against its insertion point",
  "propBar.tip.vAlignNext": "Where the next text sits vertically against its insertion point",
  "propBar.tip.dimStyleNext": "The style for the next dimension",
  /**
   * §11.6c's GROUP LABELS — requested 2026-09-11: a label beside current
   * layer, current text and current hatch in the bar, so everyone knows what
   * they are looking at.
   *
   * ⚠⚠ **Load-bearing, not decoration.** The follow-up request — make them
   * collapsible — makes the label the thing that REMAINS when a group is
   * collapsed, so a group a drafter cannot name is a group they cannot find
   * again. The two requests are one feature.
   *
   * ⛔⛔ **THE COLON IS INSIDE THE STRING, and that is not tidiness.** The request
   * was for `Layer:` on 2026-09-11 — and **French spaces its colon**: `Calque :`,
   * with the space before it. `locales.ts` already says the space before a colon
   * is FRENCH PUNCTUATION and belongs to the string; appending `":"` in the
   * component would hardcode English punctuation into a translated surface and
   * `spacedPunctuation.test.ts` would refuse it.
   *
   * ⚠ A fourth, `dim`, that was not asked for: the dimension control sits on
   * the bar unlabelled, and leaving exactly one group anonymous is the complaint
   * that was raised. **Say no and it is one line.**
   */
  "propBar.aria.plotStyle": "Plot style",
  "propBar.tip.plotStyleNew": "The plot style new objects take",
  "propBar.tip.plotStyleOf": "The selection's plot style",
  "propBar.tip.plotStyleNone": "This drawing has no named plot styles. PLOTSTYLE New makes a table, and Style adds a style to it",
  "propBar.showAll": "Show all",
  "propBar.aria.showAll": "Show every properties-bar control",
  "propBar.tip.showAll": "On: every group's controls are on the bar. Off: the bar opens what the running command and the selection need, and the groups you turned on",
  "propBar.aria.more": "More properties",
  "propBar.tip.more": "The controls that do not fit on this row",
  "interface.toolbarShowNames.label": "Toolbar names",
  "interface.toolbarShowNames.hint": "Each docked toolbar shows its name beside its grip (under it down a side, once the column is wide enough). Floating toolbars already have a title.",
  "toolbar.menu.names": "Toolbar names",
  "toolbar.grip.named": "{name} — {tip}",
  "interface.toolbarIconSize.label": "Toolbar icon size",
  "interface.toolbarIconSize.hint": "One size for every toolbar, docked or floating. Also from any toolbar's right-click menu, or Shift and drag its edge.",
  "toolbar.size.xlarge": "X-Large",
  "toolbar.size.xxlarge": "XX-Large",
  "interface.toolbarEdgeLines.top.label": "Toolbar rows, top edge",
  "interface.toolbarEdgeLines.bottom.label": "Toolbar rows, bottom edge",
  "interface.toolbarEdgeLines.left.label": "Toolbar columns, left edge",
  "interface.toolbarEdgeLines.right.label": "Toolbar columns, right edge",
  "interface.toolbarEdgeLines.hint": "Every toolbar docked to this edge lays its buttons in this many rows (top and bottom) or columns (sides). Setting it on any of them sets it here.",
  "chrome.dockGrip.tipToolbar": "Drag to an edge of the window to dock this toolbar there, onto a floating toolbar to join it, or let go over the drawing to float it. From the keyboard, use the Dock row of the toolbar's right-click menu",
  "toolbar.float.titleTip": "Drag to move these toolbars; let go at an edge of the window to dock them there, or on another floating toolbar to join it. Right-click for the menu",
  "rail.menu.open": "Open",
  "rail.menu.closed": "Closed",
  "window.menu.position": "Position",
  "window.menu.place.window": "Window",
  "window.menu.place.pane": "This pane",
  "window.menu.place.panel": "Docked panel",
  "window.menu.place.corner": "Corner",
  "window.menu.reset": "Reset position and size",
  "window.menu.resetSize": "Reset size",
  "panelTab.menu.close": "Close",
  "panelTab.menu.closeOthers": "Close others in this group",
  "panelTab.menu.closeAll": "Close all in this group",
  "panelTab.menu.defaultPlace": "Return to default place",
  "interface.dock.float": "Floating",
  "interface.toolbarDock.hint": "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.",
  "toolbar.float.close": "Close the {name} toolbar",
  "toolbar.menu.rows": "Rows",
  "toolbar.menu.columns": "Columns",
  "chrome.toolbarGrip.rows": "Drag to add or remove a row of buttons; hold Shift to make this toolbar Small, Medium or Large instead. Escape cancels",
  "chrome.toolbarGrip.columns": "Drag to add or remove a column of buttons; hold Shift to make this toolbar Small, Medium or Large instead. Escape cancels",
  "toolbar.name.draw": "Draw toolbar",
  "toolbar.name.modify": "Modify toolbar",
  "toolbar.name.annotate": "Annotate toolbar",
  "toolbar.name.structure": "Structure toolbar",
  "toolbar.name.model": "Model toolbar",
  "toolbar.name.surfaces": "Surfaces toolbar",
  "toolbar.name.parametric": "Parametric toolbar",
  "toolbar.name.output": "Output toolbar",
  "toolbar.name.visualize": "Visualize toolbar",
  "menuItem.toolbars": "Toolbars",
  "interface.toolbarShown.hint": "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.",
  "interface.toolbarDock.draw.label": "Draw toolbar position",
  "interface.toolbarDock.modify.label": "Modify toolbar position",
  "interface.toolbarDock.annotate.label": "Annotate toolbar position",
  "interface.toolbarDock.structure.label": "Structure toolbar position",
  "interface.toolbarDock.model.label": "Model toolbar position",
  "interface.toolbarDock.surfaces.label": "Surfaces toolbar position",
  "interface.toolbarDock.parametric.label": "Parametric toolbar position",
  "interface.toolbarDock.output.label": "Output toolbar position",
  "interface.toolbarDock.visualize.label": "Visualize toolbar position",
  "propBar.menu.size": "Size",
  "propBar.menu.on": "On",
  "propBar.menu.off": "Off",
  "chrome.dockGrip.aria": "Move this bar to another edge",
  "chrome.dockGrip.tip": "Drag to an edge of the window to dock this bar there. Bars dock to an edge; they do not float. From the keyboard, use the Dock row of the bar's right-click menu",
  "chrome.sizeGrip.aria": "Bar size",
  "chrome.sizeGrip.tip": "Drag to make this bar Small, Medium or Large. Escape cancels",
  "interface.propBarSize.label": "Properties bar size",
  "interface.propBarSize.hint": "Small, Medium or Large: the controls, text and group buttons together. Medium is the bar as it shipped.",
  "ribbon.grip.rowsSize": "Drag to add or remove a row of buttons; hold Shift to change the icon size instead. Double-click to fit every panel.",
  "ribbon.grip.columnsSize": "Drag to add or remove a column of buttons; hold Shift to change the icon size instead. Double-click to fit every panel.",
  "cmd.settings.propbarsize.title": "Properties Bar Size",
  "propbar.size.small": "small",
  "propbar.size.medium": "medium",
  "propbar.size.large": "large",
  "propbar.prompt.size": "Properties bar is {size} — what size?",
  "propbar.echo.size": "Properties bar: {size}.",
  "propBar.tip.fontNextSet": "The font for the next text. By style follows its text style",
  "propBar.tip.widthNext": "The width factor for the next text. Its text style's value follows the style",
  "propBar.tip.obliqueNext": "The oblique angle for the next text. Its text style's value follows the style",
  "propBar.tip.dimNext": "The next dimension's, from its style. Choose another value to override the style for the dimensions you draw next",
  "propBar.tip.dimOverriddenNext": "Overridden for the dimensions you draw next. Choose the style's value to follow the style again",
  "propBar.toggle.object": "Layer",
  "propBar.toggle.text": "Text",
  "propBar.toggle.dim": "Dimension",
  "propBar.toggle.hatch": "Hatch",
  "propBar.tip.toggle.object": "Color, linetype, lineweight and plot style. Lit while they show. Click to show or hide them",
  "propBar.tip.toggle.text": "The text controls: font, height, justification and more. Lit while they show. Click to show or hide them",
  "propBar.tip.toggle.dim": "The dimension controls: units, text style, height and placement. Lit while they show. Click to show or hide them",
  "propBar.tip.toggle.hatch": "The hatch scale and islands. Lit while they show. Click to show or hide them",
  /**
   * §22's DESKTOP-ONLY REFUSAL — ruled 2026-09-14, for `draft.amalgative.com`.
   *
   * ⛔⛔ **One sentence, so the wording cannot drift.** Every refusal goes
   * through `desktopOnly()`; a second phrasing of "this needs the app" is the
   * two-vocabularies defect this repo has been caught by before.
   *
   * ⚠⚠ **`{what}` MUST be a SUBJECT NOUN PHRASE**, because it is the subject of
   * this sentence in both languages — *"Converting DWG files needs…"*, *"La
   * conversion des fichiers DWG nécessite…"*. A bare verb or an object would
   * compose in English and fail in French, which is why the argument is a
   * catalogue KEY rather than a string: a translator sees the noun phrase and
   * the frame together.
   *
   * ⚠ This is a LAST RESORT, not the default answer. The ruling is: browser
   * native where it can be — a call a browser API can serve should be served,
   * and only the genuinely impossible ones reach this sentence.
   */
  "desktop.only": "{what} needs the desktop app.",
  "desktop.what.fileOps": "Creating, renaming and deleting files",
  "desktop.what.recoveryFolder": "Keeping recovery copies in the app's data folder",
  /**
   * ⚠⚠ **NOT a `desktop.only` sentence, and the difference is the point**
   * (WEB_SCOPE W1). A browser CAN read files — the ones a drafter chooses — so
   * "needs the desktop app" would be false; what is true is that THIS path was
   * never chosen here. An xref or an image written into a drawing on another
   * machine lands on this sentence, as does a file chosen before a reload.
   */
  "browserFiles.refuse.notChosen":
    "A browser can read only the files you choose, and \"{name}\" was not chosen in this tab. Choose it again.",
  /**
   * ⚠ A chosen `.amdr` or `.amdt` whose READER did not load — the SQLite build
   * (`sqliteLoader.ts`) is fetched on the first OPEN, so this is a dropped
   * connection or a deploy replaced under an open tab, and trying again is the
   * action. Refused by name, so it never reads as "no such file" about a file
   * the drafter is holding. (Until the engine shipped it said "cannot read one
   * yet".)
   */
  "browserFiles.refuse.drawingFile":
    "\"{name}\" could not be opened: the part of Draft that reads drawing files did not load. Check your connection and try again.",
  /**
   * ⚠ SAVE whose WRITER did not load, for the reason above. It names what still
   * holds the work, so a drafter is not left thinking the drawing is gone.
   */
  "browserDrawings.refuse.cannotWrite":
    "\"{name}\" was not saved: the part of Draft that writes drawing files did not load. Your work stays open, and a recovery copy is kept in this browser.",
  /** A save that reached delivery with nothing written — a defect, said rather than downloaded empty. */
  "browserDrawings.refuse.nothingWritten": "Nothing was written to \"{name}\", so there is no file to hand over.",
  /**
   * §W3 HANDLES — the drafter's real file, in a browser that hands one over.
   * ⚠ Each names the command that recovers: a permission is asked again only
   * on a click, so "try again" means a command, not a wait.
   */
  "browserHandles.refuse.readPermission":
    "This browser was not allowed to open \"{name}\". Choose it again with OPEN, and allow access when the browser asks.",
  "browserHandles.refuse.writePermission":
    "This browser was not allowed to save to \"{name}\", so the drawing is still unsaved. SAVE again and allow access when the browser asks, or SAVEAS to choose another file.",
  "browserHandles.refuse.gone":
    "\"{name}\" can no longer be reached — it was moved or deleted, or this browser has forgotten it. Choose it again with OPEN.",
  /** ⚠ Said ONCE per page, and only where the browser cannot save in place (ruled 2026-09-23). */
  "file.echo.browserSavedAsDownload":
    "Saved as a download. This browser cannot write back to the file you opened, so each save is a new file in your downloads.",
  /** ⚠ The API has no rename — said at SAVE AS, where a drafter would expect one. */
  "file.echo.browserOldFileKept":
    "{path} is still where it was. A browser can save to a new file but cannot rename or delete the old one.",
  /**
   * §W4 PRINT in a browser — the plotted PDF, through the browser's own dialog.
   * ⚠⚠ The scale warning is the point: the desktop forbids the driver to
   * resize; a page cannot, so the drafter is told what to choose.
   */
  "print.browser.controls":
    "Print opens this browser's own print dialog on the plotted PDF. The printer, paper tray and copies are chosen there — Draft cannot set them. Choose actual size there: fitting to the page changes the printed scale.",
  "plot.btn.printInBrowser": "Print through this browser's print dialog",
  "layout.plot.browserPrintDialog":
    "The browser's print dialog is open on \"{name}\". Choose actual size there: fitting to the page changes the printed scale.",
  "layout.plot.browserPrintTab":
    "\"{name}\" opened in a new tab. Print it from there at actual size: fitting to the page changes the printed scale.",
  "layout.plot.browserPrintDownloaded":
    "This browser would not print from the page, so \"{name}\" was downloaded. Print it from your PDF viewer at actual size.",
  /**
   * §W2 RECOVERY — the Restore / Discard / Later offer, the web half.
   *
   * ⚠ "Recovery copy", never "autosave file": it is NOT a file and never
   * touches one, and calling it one would suggest OPEN could find it.
   */
  "recovery.dialog.title": "Recover unsaved work",
  "recovery.dialog.legacyBody":
    "\"{name}\" was saved inside this browser by an earlier version of Draft, which did not save drawings as files. Restore it, then save it to keep it as a file.",
  "recovery.dialog.autosavedAt": "Recovery copy taken: {time}",
  "recovery.dialog.savedAt": "Last saved or opened: {time}",
  "recovery.dialog.neverSaved": "Never saved as a file.",
  "recovery.dialog.restore": "Restore",
  "recovery.dialog.discard": "Discard",
  "recovery.dialog.later": "Later",
  "recovery.echo.restored": "Restored \"{name}\" from its recovery copy of {when}. It has not been saved — SAVE keeps it as a file.",
  "recovery.echo.discarded": "Discarded the recovery copy of \"{name}\".",
  "recovery.refuse.restoreFailed": "Could not restore \"{name}\": {error}. The recovery copy was kept.",
  "recovery.refuse.storeFailed": "Recovery copies cannot be kept in this browser: {error}",
  "recovery.refuse.blocked":
    "Another tab is holding this browser's Draft storage open with an older version. Reload or close that tab.",
  "propBar.aria.bold": "Bold",
  "propBar.aria.italic": "Italic",
  "propBar.aria.underline": "Underline",
  "propBar.glyph.bold": "B",
  "propBar.glyph.italic": "I",
  "propBar.glyph.underline": "U",
  "propBar.aria.textStyle": "Text style",
  "propBar.aria.textHeight": "Text height",
  "propBar.aria.hAlign": "Text justification",
  "propBar.aria.vAlign": "Vertical alignment",
  "propBar.aria.dimStyle": "Dimension style",
  "propBar.tip.textStyleOf": "The selection's text style",
  "propBar.tip.textHeightOf": "The selection's text height",
  "propBar.tip.hAlignOf": "How the selection's text sits against its insertion point",
  "propBar.tip.vAlignOf": "Where the selection's text sits vertically against its insertion point",
  "propBar.tip.dimStyleOf": "The selection's dimension style",
  /**
   * ⚠ Select text to use these. The properties bar's other controls fall back to
   * the CURRENT value when nothing is selected; these cannot yet, because the
   * drawing has no current text or dimension style to fall back to — that is
   * being added. **Said rather than left as a grey control with no explanation.**
   */
  "propBar.tip.selectTextFirst": "Select text to change this",
  "propBar.tip.selectDimFirst": "Select a dimension to change this",
  "propBar.opt.hAlign.left": "Left",
  "propBar.opt.hAlign.center": "Center",
  "propBar.opt.hAlign.right": "Right",
  "propBar.opt.vAlign.top": "Top",
  "propBar.opt.vAlign.middle": "Middle",
  "propBar.opt.vAlign.baseline": "Baseline",
  "propBar.opt.vAlign.bottom": "Bottom",
  /**
   * 2026-09-29 — requested: clicking on text should make the properties bar bring
   * up all text properties (text style, font, text height, justification, bold
   * and so on), and the same for dimensions with text. And, with several texts
   * selected in different fonts, it should show Varies — so the text and dimension blocks say
   * "Varies" where the layer group still says `—` (see `PropertiesBar.tsx`).
   */
  "propBar.varies": "Varies",
  "propBar.aria.font": "Font",
  "propBar.tip.fontOf": "The selection's font, from its text style",
  "propBar.tip.fontOverridden": "The selection's font, overridden on the text, so a style edit will not change it",
  "propBar.opt.fontByStyle": "By style ({font})",
  "propBar.opt.byStyle": "By style",
  "propBar.tip.heightOverridden": "The selection's text height, overridden: its style fixes a different height",
  "propBar.aria.widthFactor": "Width factor",
  "propBar.aria.oblique": "Oblique angle",
  "propBar.aria.rotation": "Text rotation",
  "propBar.tip.widthOf": "The selection's width factor, from its text style",
  "propBar.tip.widthOverridden": "The selection's width factor, overridden on the text",
  "propBar.tip.obliqueOf": "The selection's oblique angle, from its text style",
  "propBar.tip.obliqueOverridden": "The selection's oblique angle, overridden on the text",
  "propBar.tip.rotationOf": "The selection's text rotation",
  "propBar.tip.rotationNext": "TEXT asks for the rotation as it places a single line. Select text to rotate it",
  "propBar.opt.degrees": "{angle}°",
  "propBar.singleLine": "Single line",
  "propBar.aria.singleLine": "Single-line text",
  "propBar.tip.singleLine": "On: TEXT places one line at a point. Off: TEXT takes a rectangle and wraps to its width",
  "propBar.tip.singleLineSelected": "Sets how the next TEXT is placed. Clear the selection to change it",
  "propBar.aria.dimTextStyle": "Dimension text style",
  "propBar.aria.dimFont": "Dimension font",
  "propBar.aria.dimTextHeight": "Dimension text height",
  "propBar.aria.dimTextPlacement": "Dimension text vertical placement",
  "propBar.aria.dimTextHorizontal": "Dimension text horizontal placement",
  "propBar.aria.dimTextOverride": "Dimension text",
  "propBar.tip.dimTextStyleOf": "The selection's dimension text style",
  "propBar.tip.dimTextHeightOf": "The selection's dimension text height",
  "propBar.tip.dimTextPlacementOf": "Where the selection's dimension text sits against the dimension line",
  "propBar.tip.dimTextHorizontalOf": "Where the selection's dimension text sits along the dimension line",
  "propBar.tip.dimOverridden": "Overridden on this dimension. Setting it back to the style's value rejoins the style",
  "propBar.tip.dimFont": "A dimension's font is its text style's. Change the text style to change it",
  "propBar.tip.dimTextOverride": "Text shown instead of the measurement. <> stands for the measurement; empty shows just the measurement",
  "propBar.placeholder.measurement": "<>",
  "propBar.opt.dimV.above": "Above",
  "propBar.opt.dimV.centered": "Centered",
  "propBar.opt.dimH.centered": "Centered",
  "propBar.opt.dimH.atFirst": "At first line",
  "propBar.opt.dimH.atSecond": "At second line",
  "propBar.aria.dimFootInch": "Dimension lengths in feet and inches or inches only",
  "propBar.tip.dimFootInchOf": "Whether the selection's dimensions read in feet and inches (5'-6\") or inches only (66\")",
  "propBar.aria.dimZeroFeet": "Show zero feet in dimensions",
  "propBar.tip.dimZeroFeetOf": "On: a length under a foot reads 0'-6\". Off: 6\"",
  "propBar.aria.dimMetricUnit": "Dimension lengths in millimeters, centimeters or meters",
  "propBar.tip.dimMetricUnitOf": "The unit the selection's dimensions read in: 1200 mm reads 120 in centimeters",
  "propBar.aria.hatch": "Hatch pattern",
  "propBar.aria.hatchScale": "Hatch pattern scale",
  "propBar.aria.islands": "Hatch islands",
  "propBar.tip.selectHatchFirst": "Select a hatch to change this",
  "propBar.tip.hatchNext": "The pattern the next hatch takes",
  "propBar.tip.hatchOf": "The selected hatches' pattern",
  "propBar.tip.hatchScaleNext": "The pattern scale the next hatch takes",
  "propBar.tip.hatchScaleOf": "The selected hatches' pattern scale",
  "propBar.tip.islandsNext": "How the next hatch treats islands inside its boundary",
  "propBar.tip.islandsOf": "How the selected hatches treat islands inside their boundary",
  /**
   * ⚠ `status.*`, not `propBar.*`: this control MOVED to the status bar on
   * 2026-09-11 under the ruling that the status bar sets the drawing's
   * global and the properties palette overrides per entity. **A key named for
   * the surface it no longer sits on is how a translator is told the wrong
   * thing about where their words appear.**
   */
  "status.tip.annoScale":
    "Annotation scale {scale} — the size annotative objects are drawn at (CANNOSCALE)",
  /* ── ui/View3D — the 3D pane's own sentences, and the subobject kinds ────────────────────────── */
  "subobject.kind.face": "face",
  "subobject.kind.edge": "edge",
  "subobject.kind.vertex": "vertex",
  "subobject.echo.subSelected": "Sub-selected on solid {entity} ({kind}). SOLIDEDIT edits it.",
  "subobject.warn.severHow": " UNDO puts it back; SEVERWARN 0 stops the warning.",
  "ortho3d.echo.lockedTo": "Ortho: locked to UCS {axis}.",
  "view3d.aria.visualStyle": "Visual style",
  "view3d.tip.visualStyle": "Visual style (VS)",
  "view3d.aria.activeViewport": "Active viewport",
  /* ── ui/SpaceTabs — the model/sheet tab strip ────────────────────────────────────────────────── */
  "spaceTabs.aria.strip": "Model and sheets",
  "spaceTabs.aria.rename": "New name for this sheet",
  "spaceTabs.tip.model": "Model space — the drawing itself (LAYOUT Set Model)",
  "spaceTabs.tip.sheet": "Sheet \"{name}\" — right-click to rename, delete or set up the page",
  "spaceTabs.tip.add": "Add a sheet at {paper} (LAYOUT New names one and chooses its size)",
  "spaceTabs.aria.add": "Add a sheet",
  "spaceTabs.echo.added": "Sheet \"{name}\" added at {paper} and made current. ",
  "spaceTabs.echo.addedHow":
    "Right-click the tab to rename it or set up the page; MVIEW adds a viewport onto the model.",
  /* ── ui/ — the model tab's own name, and the Views panel's empty state ───────────────────────── */
  "spaceTabs.model": "Model",
  "viewsPanel.space.model": "model space",
  "viewsPanel.space.aLayout": "a layout",
  "viewsPanel.empty.before": "No named views yet.",
  "viewsPanel.empty.after":
    "keeps the way you are looking at the drawing; the ten presets are always available without saving.",
  /* ── ui/DrawingView — the viewport sentences, and the grip mode names ────────────────────────── */
  "viewport.echo.locked":
    "This viewport is locked, so its scale is safe from a zoom — the sheet moves instead (VPLOCK).",
  "viewport.echo.enterModel":
    "MODEL — editing through the viewport at {scale}. Double-click outside it, or PSPACE, to return to the sheet.",
  "viewport.refuse.directed":
    "A directed viewport draws linework, not entities, so the model cannot be edited through it. VPVIEW Plan returns it to a plan.",
  "viewport.refuse.off":
    "That viewport is off — there is no model in it to edit. Turn it on first.",
  // ROTATE, MIRROR, ALIGN, 3DROTATE and ROTATE3D, through `refuseViewportOffSheet`.
  "viewport.refuse.offSheet":
    "A viewport is a window on the flat sheet and cannot be turned or mirrored off it. Keep the operation in the plane of the sheet, or leave the viewports out.",
  "viewport.echo.backToSheet": "PAPER — back to the sheet.",
  "grip.echo.mode": "** {mode} **",
  "grip.mode.stretch": "Stretch",
  "grip.mode.move": "Move",
  "grip.mode.rotate": "Rotate",
  "grip.mode.scale": "Scale",
  "grip.mode.mirror": "Mirror",
  "grip.mode.pushPull": "Push/Pull",
  "grip.mode.extrudeFace": "Extrude face",
  "grip.mode.moveFace": "Move face",
  "grip.mode.rotateFace": "Rotate face",
  "grip.mode.taper": "Taper",
  "grip.mode.offset": "Offset",
  /* §6.11's TYPED answer at a hot 2D grip (`hotGripInput.ts`): the prompt the
     typed line answers. Seen when the line does not resolve and the prompt
     stays — "Invalid point." under it. Mirror's is MIRROR's own second point. */
  "grip.prompt.stretchTo": "Specify stretch point",
  "grip.prompt.moveTo": "Specify move point",
  "grip.prompt.rotation": "Specify rotation angle",
  "grip.prompt.scaleFactor": "Specify scale factor",
  "solidGrip.prompt.distance": "Specify the distance to drag the grip",
  "solidGrip.prompt.distanceFace": "Specify the distance, or press Space for the next grip mode",
  "solidGrip.prompt.corner": "Specify the new corner",
  "solidGrip.prompt.scale": "Specify the scale factor, or press Space for the next grip mode",
  "solidGrip.prompt.mirror": "Click to mirror across the plane through the grip, or press Space for the next grip mode",
  "solidGrip.refuse.mirrorUpright": "Mirror needs an upright plane — click the gizmo's red or green handle to choose one.",
  "solidGrip.prompt.moveTo": "Specify where the face moves to, or press Space for the next grip mode",
  "solidGrip.prompt.angle": "Specify the angle to turn, or press Space for the next grip mode",
  "solidGrip.refuse.insideOut": "That would turn the solid inside out or collapse a face. Nothing changed — try a smaller distance.",
  /* ── ui/NewFileDialog — the New Drawing dialog, and the unit names it shares with UNITS ──────── */
  "newFile.title": "New Drawing",
  "newFile.format.template": "Amalgative template",
  "newFile.head.startFrom": "Start from",
  "newFile.label.template": "Template",
  "newFile.hint.templateBefore": "A",
  "newFile.hint.templateAfter":
    "brings its layers, styles, blocks and sheets. The new drawing has no file of its own until you save it.",
  "newFile.blank": "Blank drawing",
  "newFile.action.choose": "Choose…",
  /** ⚠ Clears the chosen template back to a blank drawing. */
  "newFile.action.clear": "Clear",
  /**
   * ⚠⚠ Two PLACEHOLDERS that describe what happens if the box is left empty.
   * They were `minted` and `none`, and `literalRenderedAttrs` could not see
   * them: its "a single lower-case token is a css class" exemption is true of
   * every attribute EXCEPT `placeholder`, which carries nothing but words.
   * ⚠ The third box keeps `main` — a branch name is typed, not read.
   */
  "newFile.placeholder.authorTag": "minted for you",
  "newFile.placeholder.firstVersion": "no first version",
  "newFile.head.units": "Units",
  "newFile.hint.lengthFormat":
    "How lengths are written and read back. Architectural reads feet and inches; Engineering reads decimal feet.",
  "newFile.hint.baseUnit": "What one drawing unit IS, for scales and plots.",
  "units.format.decimal": "Decimal",
  "units.format.architectural": "Architectural",
  "units.format.engineering": "Engineering",
  "units.format.fractional": "Fractional",
  /**
   * ⚠ Appended rather than slotted in: this family is in Draft's own order —
   * decimal, architectural, engineering, fractional — which is NOT the
   * conventional UNITS order and never was. Inserting "scientific" where other
   * CAD programs put it would imply a correspondence that does not hold.
   *
   * ⚠⚠ The FORMAT itself is pinned by a property rather than by a source:
   * `parseLength(formatLength(v))` must return `v`, and `DECIMAL`'s own regex
   * already accepts `1.5500E+02`. **That is self-verifying and needs no oracle
   * at all** — it fixes mantissa, separator, exponent marker and sign syntax,
   * which is everything that could make Draft print what Draft cannot read.
   * What it does NOT fix is the four habits — uppercase `E`, always-explicit
   * sign, exponent padded to two, mantissa from the precision setting — and
   * those are the conventional CAD habits, recorded in the fixtures as
   * convention and NOT as anything verified against the reference application.
   */
  "units.format.scientific": "Scientific",
  "units.base.inches": "Inches",
  "units.base.feet": "Feet",
  "units.base.millimeters": "Millimeters",
  "units.base.centimeters": "Centimeters",
  "units.base.meters": "Meters",
  "units.base.unitless": "Unitless",
  /**
   * ⚠⚠⚠ **A THIRD FORM OF THE SAME SIX WORDS, and the one every sentence needs.**
   *
   * `units.base.*` is *"Inches"*, *"Pouces"* — CAPITALISED, because it was built
   * for the New Drawing dialog's dropdown. Dropped into a sentence it gives
   * *"36 × 24 Inches"* and *"9 Pouces au-delà du bord droit"*. **The display half
   * existed and was the wrong FORM**, which is the reason fifteen sites rendered
   * the raw identity token instead and nothing looked wrong enough to fix.
   *
   * ⚠ `units.name.*` is the mid-sentence plural. `units.amount.*` AGREES IN
   * NUMBER — *"1 inch"*, not *"1 inches"* — and replaces a hand-rolled
   * `SINGULAR` map that lived in the portable plot model until 2026-08-28 and
   * was an English dictionary in code two applications share.
   *
   * ⛔ **The TOKEN stays identity** — `UnitSettings` stores it and
   * `BASE_KEYWORDS` parses a typed answer into it. Three forms, one token; see
   * `units.ts` and `unitIsNotRendered.test.ts`.
   */
  "units.name.unitless": "units",
  "units.name.inches": "inches",
  "units.name.feet": "feet",
  "units.name.millimeters": "millimeters",
  "units.name.centimeters": "centimeters",
  "units.name.meters": "meters",
  "units.amount.unitless.one": "{n} unit",
  "units.amount.unitless.other": "{n} units",
  "units.amount.inches.one": "{n} inch",
  "units.amount.inches.other": "{n} inches",
  "units.amount.feet.one": "{n} foot",
  "units.amount.feet.other": "{n} feet",
  "units.amount.millimeters.one": "{n} millimeter",
  "units.amount.millimeters.other": "{n} millimeters",
  "units.amount.centimeters.one": "{n} centimeter",
  "units.amount.centimeters.other": "{n} centimeters",
  "units.amount.meters.one": "{n} meter",
  "units.amount.meters.other": "{n} meters",
  "newFile.head.versionControl": "Version control",
  "newFile.label.authorTag": "Author tag",
  "newFile.hint.authorTag":
    "Who minted a handle, so two drafters never mean one object. Left empty, Draft mints one — and it cannot be changed later without leaving existing ids behind.",
  "newFile.label.branch": "Starting branch",
  "newFile.hint.branch": "Empty is the trunk, \"main\".",
  "newFile.label.firstVersion": "First version",
  "newFile.hint.firstVersion":
    "Names the drawing's first state, so it has a history from the beginning rather than from whenever somebody remembered.",
  "newFile.action.cancel": "Cancel",
  "newFile.action.create": "Create",
  /* ── ui/ — the last literal aria-labels, the class no guard could see ────────────────────────── */
  "propBar.aria.layer": "Layer",
  "propBar.aria.color": "Color",
  "status.aria.annoScale": "Annotation scale",
  "textEditor.aria.edit": "Edit text",
  "viewCube.aria.home": "Home view",
  "blocksPanel.aria.purge": "Purge {name}",
  /* ── ui/ — the JSX TEXT CHILDREN, which the census cannot see at all ─────────────────────────── */
  "layersPanel.col.name": "Name",
  "layersPanel.col.color": "Col",
  "layersPanel.col.linetype": "Type",
  /**
   * ⚠ `LW` is an English abbreviation of "lineweight" for a 56 px column, on the
   * same principle that makes `Col` the abbreviation of "colour" — **it is
   * DISPLAY text and each language abbreviates its own word**, which is why the
   * French is `Épais.` and not `LW`. ⛔ The status bar's `LWT` is a different
   * thing: a chip label is an identity token, the word a drafter TYPES, and
   * clicking it does what typing it does. **A column header runs nothing.**
   * `VP` becoming `FEN` in French is the proof these headers are display.
   */
  "layersPanel.col.lineweight": "LW",
  "layersPanel.col.state": "State",
  "layersPanel.col.vp": "VP",
  "layersPanel.col.material": "Mat",
  "layersPanel.col.objects": "Obj",
  "layersPanel.vp.chooseBefore": "to choose a viewport for the",
  "layersPanel.vp.chooseAfter": "column.",
  "historyPanel.now": "now",
  "plotPreview.nothingToReport": "Nothing on this sheet needs attention.",
  /**
   * ⚠⚠ **A LABEL, and on the status bar it earns its place twice over.** The
   * strip already prints a zoom factor — `1.25×` — a few items to the left, so
   * an unlabelled ratio beside it reads as "how far in am I zoomed" rather than
   * "what size are annotative objects drawn at". **Two scales on one strip, and
   * only one of them is the drawing's.**
   */
  "status.label.scale": "Scale",
  "shell.loading3d": "Loading 3D…",
  /* ── ui/ — the last two JSX text sentences, both split around a canonical command name ───────── */
  "historyPanel.noVersions.before": "No versions yet.",
  "historyPanel.noVersions.middle": "names the drawing as it stands now, and",
  "historyPanel.noVersions.after":
    "starts a branch from it — both survive closing the drawing, which the History tab does not.",
  /* ── ui/panels — two empty states no instrument had ever named ───────────────────────────────── */
  "blocksPanel.empty.before": "No block definitions yet.",
  "blocksPanel.empty.after":
    "turns a selection into one, and every insertion of it is a pointer rather than a copy.",
  "xrefsPanel.empty.before": "No external references.",
  "xrefsPanel.empty.after":
    "Attach brings another drawing in as a reference — its geometry stays in its own file, and its layers arrive under its name.",
  /* ── ui/ — the sheet-tab menu, the template chooser, and the seven ACI colour names ──────────── */
  "spaceTabs.menu.newSheet": "New sheet",
  "spaceTabs.menu.fit": "Fit a sheet to the model (LAYOUT Fit)",
  "spaceTabs.menu.rename": "Rename \"{name}\"…",
  "spaceTabs.menu.delete": "Delete \"{name}\"",
  "spaceTabs.menu.pageSetup": "Page setup…",
  "spaceTabs.menu.plot": "Plot…",
  "newFile.dialog.chooseTemplate": "Choose Template",
  "color.red": "Red",
  "color.yellow": "Yellow",
  "color.green": "Green",
  "color.cyan": "Cyan",
  "color.blue": "Blue",
  "color.magenta": "Magenta",
  "color.white": "White",
  /* ── ui/ — the New Drawing summary, which renders in the dialog AND in NEW's echo ────────────── */
  "newFile.describe.fromTemplate": "from {name}",
  "newFile.describe.blank": "blank",
  "newFile.describe.units": "{format} {unit}",
  "newFile.describe.unitsFromTemplate": "units from the template",
  "newFile.describe.onBranch": "on {branch}",
  "newFile.describe.asAuthor": "as {tag}",
  "newFile.describe.marked": "marked \"{name}\"",
  /* ── ui/PropertiesBar — the selection scope, found by driving ────────────────────────────────── */
  "propBar.scope.current": "Current",
  "propBar.selected.one": "{count} selected",
  "propBar.selected.other": "{count} selected",
  /* ── ui/View3D — the WebGL fallback, assigned to textContent ─────────────────────────────────── */
  "view3d.noWebGL": "3D view unavailable: this system has no WebGL context.",
  /* ── The web build only: a newer version has been deployed while this tab was open ─── */
  /**
   * ⚠ Names the PRODUCT, not "the page" or "the app": a drafter who sees this has
   * a drawing open and needs to know what is being replaced.
   */
  "webUpdate.available": "A new version of Amalgative Draft is available.",
  /**
   * ⚠⚠ The action is RELOAD, never "Update". Nothing is installed and nothing is
   * downloaded in the background — the tab fetches the new build the way any
   * reload does, and saying "Update" would promise a process that does not exist.
   */
  "webUpdate.reload": "Reload",
  "webUpdate.dismiss": "Not now",
  /* ── Outside ui/ — the native file dialogs, the canvas right-click menu, the UI density presets ─── */
  "fileDialog.open.title": "Open Drawing",
  "fileDialog.saveAs.title": "Save Drawing As",
  /**
   * ⚠⚠ **ITS OWN TITLE, not a share of the one above.** EXPORT raises the same
   * chooser as SAVE AS — same folder, same filename field, same format rows —
   * so **the title is the only thing in it that says which command is running**.
   * It read "Save Drawing As" for one commit, found by driving the built app.
   *
   * ⚠ "Export" rather than "Export Drawing As": what EXPORT writes is not the
   * drawing, it is a rendering of it in somebody else's format, and the drawing
   * stays where it was. Saying "As" would promise the file becomes the document.
   */
  "fileDialog.export.title": "Export",
  /* ⚠ The BROWSER's EXPORT: no dialog, so no rows, so it writes {format}.
     `{commands}` is typed names (STLOUT, PROFILEOUT, PLOT…), canonical in
     every language and derived in `browserFormatNote`, never listed here. */
  "export.echo.browserOneFormat":
    "In the browser, EXPORT writes {format} — each other format is written by its own command: {commands}.",
  "fileDialog.plotPdf.title": "Plot to PDF",
  /**
   * `pickSaveAs`' chooser title, for a save in ONE named format — `{label}` is
   * the format row's own label ("DXF", "Laser profiles", "Amalgative drawing").
   * ⚠ The whole template is keyed so each language places `{label}` and its
   * own punctuation; French puts a space before the colon.
   */
  "fileDialog.saveFormat.title": "Save {label}",
  "fileDialog.format.amdr": "Amalgative drawing",
  /** A `.amsys` system definition (*System Definition Spec* §2) — OPEN's and SAVE's row. */
  "fileDialog.format.amsys": "Amalgative system definition",
  /** OPEN's first row: every format OPEN takes, so no door is hidden behind the dropdown. */
  "fileDialog.format.draftDocuments": "Amalgative Draft files",
  "fileDialog.format.referenceDrawings": "Reference drawings",
  /** EXPORT's laser row (`cam.profileout`). It writes `.dxf`, as the DXF row does. */
  "fileDialog.format.camProfiles": "Laser profiles",
  /** EXPORT's SVG laser row and PROFILESVG's save dialog (`cam.profilesvg`). */
  "fileDialog.format.camProfilesSvg": "Laser profiles (SVG)",
  "rightClick.enter": "Enter",
  "rightClick.cancel": "Cancel",
  "rightClick.deselect": "Deselect",
  /* ── ui/common's FILE CHOOSER — supplied to the portable component as props, never imported by it ─── */
  "chooser.back": "Back",
  "chooser.forward": "Forward",
  "chooser.upOneFolder": "Up one folder",
  "chooser.path": "Path",
  "chooser.places": "Places",
  /* ⚠ The SIDEBAR label only. The other four places are real directory
     basenames read off the disk and are deliberately NOT translated. */
  "chooser.home": "Home",
  "chooser.files": "Files",
  "chooser.hiddenFiles": "Hidden files",
  "chooser.newFolder": "New folder",
  "chooser.addToFavorites": "Add to favorites",
  "chooser.removeFromFavorites": "Remove from favorites",
  "chooser.addThisFolderToFavorites": "Add this folder to favorites",
  "chooser.removeThisFolderFromFavorites": "Remove this folder from favorites",
  "chooser.openFolder": "Open folder",
  "chooser.choose": "Choose",
  "chooser.rename": "Rename…",
  "chooser.newFolderItem": "New folder…",
  "chooser.newFileItem": "New file…",
  "chooser.refresh": "Refresh",
  "chooser.delete": "Delete…",
  "chooser.renameSelected": "Rename the selected file",
  "chooser.fileName": "File name",
  "chooser.saveAsType": "Save as type",
  "chooser.filesOfType": "Files of type",
  "chooser.newName": "New name",
  "chooser.newFileName": "New file name",
  "chooser.newFolderName": "New folder name",
  "chooser.chooseFolder": "Choose Folder",
  "chooser.save": "Save",
  "chooser.open": "Open",
  "chooser.refuse.notAFolder": "Not a folder: {path}",
  "chooser.refuse.noSuchPath": "No such file or folder: {path}",
  "chooser.refuse.noFileCalled": "No file called {name} here",
  "chooser.nothingMatching": "Nothing here matching {format}.",
  /* ── ui/common's FILE CHOOSER, part 2 — the button labels and confirmations, all JSX TEXT CHILDREN ─── */
  "chooser.newFolderButton": "+ Folder",
  "chooser.favorites": "Favorites",
  "chooser.recent": "Recent",
  "chooser.renameButton": "Rename",
  "chooser.cancel": "Cancel",
  "chooser.create": "Create",
  "chooser.keepIt": "Keep it",
  "chooser.moveToTrash": "Move to Trash",
  "chooser.replace": "Replace",
  "chooser.deleteNote": "You can restore it from your system Trash.",
  "chooser.renameHeading": "Rename",
  "chooser.newFileIn": "New file in",
  "chooser.newFolderIn": "New folder in",
  "chooser.deleteConfirmBefore": "Move",
  "chooser.deleteConfirmAfter": "to Trash?",
  "chooser.overwriteAfter": "already exists. Replace it?",
  /* ⛔⛔ The line above answers "does a file already exist there". This one
     answers the question that actually costs work: the target is open in
     another tab RIGHT NOW, so saving onto it aims two tabs at one path and the
     next save from either destroys the other's. Measured 2026-09-10 — two tabs,
     one line saved from each, 23 objects in the file rather than 24. */
  "chooser.overwriteOpenElsewhere":
    "It is open in another tab. Saving here points both tabs at one file, and whichever saves next overwrites the other's work.",
  /* ── ui/common's FILE CHOOSER, part 3 — the aria-labels a widened guard found ────────────────── */
  "chooser.removeNamedFromFavorites": "Remove {path} from favorites",
  /* ── ui/common — the all-files row, supplied by the ungated consumer ─────────────────────────── */
  "chooser.allFiles": "All files",
  /* ── ui/common's CHOOSER THUMBNAIL — byte-identity gated, so its words come from the host ────── */
  "thumbnail.previewUnavailable": "Preview unavailable",
  "thumbnail.noPreview": "No preview",
  "thumbnail.noNamedPreview": "No {label} preview",
  "thumbnail.previousPage": "Previous page",
  "thumbnail.nextPage": "Next page",
  "thumbnail.previewZoom": "Preview zoom",
  "thumbnail.fit": "Fit",
  "chooser.kind.drawing": "drawing",
  /* ── ui/common's PLOT DIALOG — byte-identity gated, so every word comes from the host ────────── */
  "plot.paperSize": "Paper size",
  "plot.paperToPlotOnto": "Paper to plot onto",
  "plot.plotScale": "Plot scale",
  "plot.fitToPaper": "Fit to paper",
  "plot.scaleLineweights": "Scale lineweights",
  "plot.choosePaperFirst": "choose a paper first",
  "plot.noEffectAtActualSize": "no effect at actual size",
  "plot.plotOffset": "Plot offset",
  "plot.centerThePlot": "Center the plot",
  "plot.centerThePlotHint":
    "Put the plot in the middle of the paper. Draft's behavior before offsets existed.",
  "plot.whatToPlot": "What to plot",
  "plot.whatToPlotLabel": "What to plot:",
  "plot.window": "Window",
  "plot.pageSetup": "Page setup",
  "plot.pageSetupName": "Name for this page setup",
  "plot.none": "<None>",
  "plot.add": "Add…",
  "plot.cancel": "Cancel",
  "plot.save": "Save",
  "plot.noPageSetups": "No page setups saved in this drawing yet.",
  "plot.printer": "Printer",
  "plot.printerDefault": "<Printer default>",
  "plot.nameLabel": "Name:",
  "plot.paperSource": "Paper source",
  "plot.paperSourceLabel": "Paper source:",
  "plot.copies": "Copies",
  "plot.numberOfCopies": "Number of copies",
  "plot.sentAtScaleAbove": "Sent at the scale above — the printer is never allowed to resize it.",
  "plot.sheetsToPlot": "Sheets to plot",
  "plot.sheetsToPlotLabel": "Sheets to plot:",
  "plot.sheetRangeHint": "A sheet number, or a range like 1-3,7. Empty plots every sheet.",
  "plot.all": "All",
  "plot.plotStyleTable": "Plot style table",
  "plot.drawingOrientation": "Drawing orientation",
  "plot.portrait": "Portrait",
  "plot.landscape": "Landscape",
  "plot.orientationHint": "Turns the sheet itself. Nothing on it moves.",
  "plot.sections": "Plot settings sections",
  "plot.plotStampCorner": "Plot stamp corner",
  "plot.corner.bottomLeft": "Bottom left",
  "plot.corner.bottomRight": "Bottom right",
  "plot.corner.topLeft": "Top left",
  "plot.corner.topRight": "Top right",
  "plot.field.drawingName": "Drawing name",
  "plot.field.layoutName": "Sheet name",
  "plot.field.paperSize": "Paper size",
  "plot.field.plotScale": "Plot scale",
  "plot.field.date": "Date and time",
  "plot.field.login": "Login name",
  /* ── ui/common's COLOUR SWATCH — supplied to the portable component as props ──────────────────── */
  /* ⚠ Its own None. `snap.none.label` is Aucun and `prop.opt.none` is Aucune;
     French agrees with the noun and a colour is une couleur. */
  "colorField.none": "None",
  "colorField.custom": "Custom…",
  "colorField.customAria": "Custom {label}",
  /* ── THE UPDATER — `core/policy.ts` is import-free, so its words arrive as `UpdaterText` ─────── */
  "updater.indicator.available": "Update available",
  "updater.indicator.availableVersion": "Update available — {version}",
  "updater.indicator.downloading": "Downloading update…",
  "updater.indicator.downloadingPercent": "Downloading update — {percent}%",
  "updater.indicator.readyRestart": "Update ready — restart to install",
  "updater.result.available": "An update is available.",
  "updater.result.availableVersion": "Update available — {version}.",
  "updater.result.downloading": "An update is downloading.",
  "updater.result.downloadingVersion": "Downloading {version} — it will be ready to install shortly.",
  "updater.result.ready": "An update is downloaded and ready to install.",
  "updater.result.readyVersion": "{version} is downloaded and ready — restart to install it.",
  "updater.result.couldNotCheck": "Could not check for updates: {reason}",
  "updater.result.cannotSelfUpdate": "This build cannot update itself — see the download page for the latest release.",
  "updater.result.packageManaged": "Installed from a system package — update through your package manager.",
  "updater.panel.packageManaged": "This build was installed from a system package, so it does not update itself. Your package manager does, and the download page has every release:",
  "updater.result.unknownError": "unknown error",
  "updater.result.checking": "Checking…",
  "updater.result.upToDate": "You're up to date — {version}.",
  /* ── THE UPDATE PANEL and its settings read-out — `updater/ui/`, Draft's own ─────────────────── */
  "updater.panel.aria.dialog": "Software update",
  "updater.panel.title.ready": "Update ready",
  "updater.panel.title.downloading": "Downloading update",
  "updater.panel.title.error": "Update check failed",
  "updater.panel.title.available": "Update available — {version}",
  "updater.panel.title.updates": "Updates",
  "updater.panel.bytes.one": "{count} byte",
  "updater.panel.bytes.other": "{count} bytes",
  "updater.field.installed": "Installed",
  "updater.field.available": "Available",
  "updater.field.size": "Size",
  "updater.field.releaseNotes": "Release notes",
  "updater.panel.unsavedChanges": "Unsaved changes",
  "updater.panel.willBeSaved.one": "This drawing will be saved before restarting:",
  "updater.panel.willBeSaved.other": "These {count} drawings will be saved before restarting:",
  "updater.panel.neverSaved.one": "This drawing has never been saved and has no file to save to:",
  "updater.panel.neverSaved.other": "These drawings have never been saved and have no file to save to:",
  "updater.panel.giveAName.one": "Cancel, give it a name with {command}, then restart from here or from the status bar. The downloaded update is not lost by waiting.",
  "updater.panel.giveAName.other": "Cancel, give them a name with {command}, then restart from here or from the status bar. The downloaded update is not lost by waiting.",
  "updater.panel.willReopen": "Drawings that are open now will reopen after the update.",
  "updater.panel.progressOf": "{done} of {total}",
  "updater.panel.progressSoFar": "{done} so far",
  "updater.panel.keepWorking": "you can close this and keep working; progress stays in the status bar.",
  "updater.panel.cancel": "Cancel",
  "updater.panel.restartAndDiscard": "Restart and discard",
  "updater.panel.saving": "Saving…",
  "updater.panel.saveAllAndRestart": "Save all and restart",
  "updater.panel.willCloseAndReopen": "Draft will close and reopen.",
  "updater.panel.nothingInstalls": "Nothing installs until you say so.",
  "updater.panel.later": "Later",
  "updater.panel.installAndRestart": "Install and restart",
  "updater.panel.downloadingButton": "Downloading…",
  "updater.panel.restartNow": "Restart now",
  "updater.settings.lastChecked": "Last checked",
  "updater.settings.status": "Status",
  "updater.settings.notYetThisSession": "not yet this session",
  "updater.settings.updateChannel": "Update channel",
  "updater.settings.channelBeta": "Beta",
  "updater.settings.channelNote": "— a build follows the channel it was made on. Switching to release updates arrives with the release feed.",
  "updater.settings.cannotUpdate": "This build is running outside the desktop app and cannot update itself.",
  "updater.reopened.one": "Reopened the drawing you had open before the update.",
  "updater.reopened.other": "Reopened the {count} drawings you had open before the update.",
  /* ── Paper space's Sheet panel, and MVIEW's presets (added 2026-10-06) ─── */
  "panel.sheet.label": "Sheet",
  "panel.sheet.purpose": "The sheet's viewports, their layers, and how the sheet prints",
  "cmd.panel.sheet.title": "Sheet",
  "layout.prompt.arrangement": "Enter viewport arrangement <{current}>",
  "layout.prompt.viewportArea": "Specify first corner of the area <{fit}>, or",
  "layout.refuse.marginsLeaveNothing": "The margins of \"{name}\" leave no room on the sheet for a viewport.",
  "layout.echo.viewportsCreated.one": "{count} viewport created, fitted to the drawing. Use {vpscale} to set an exact scale.",
  "layout.echo.viewportsCreated.other": "{count} viewports created, each fitted to the drawing. Use {vpscale} to set an exact scale.",
  "layout.echo.viewport3dAdded": "Added a 3D isometric viewport on the sheet. Select a viewport to toggle 3D/Plan, or use {vpview} for other angles.",
  "layout.validate.colorOrByLayer": "A color, like {example}, or {bylayer} for the layer's own.",
  "prop.viewportLocked": "Locked",
  "prop.viewportOn": "On",
  "sheetPanel.notOnSheet": "Model space has no paper and no viewports. Choose a sheet tab, or {layout} New makes one.",
  "sheetPanel.section.viewports": "Viewports",
  "sheetPanel.aria.create": "Add viewports",
  "sheetPanel.create.placeholder": "Add…",
  "sheetPanel.create.fit": "One, filling the sheet",
  "sheetPanel.create.twoVertical": "Two, side by side",
  "sheetPanel.create.twoHorizontal": "Two, one above the other",
  "sheetPanel.create.threeRight": "Three, the large one on the right",
  "sheetPanel.create.threeLeft": "Three, the large one on the left",
  "sheetPanel.create.threeAbove": "Three, the large one above",
  "sheetPanel.create.threeBelow": "Three, the large one below",
  "sheetPanel.create.threeHorizontal": "Three, stacked",
  "sheetPanel.create.threeVertical": "Three, side by side",
  "sheetPanel.create.four": "Four, two by two",
  "sheetPanel.noViewports": "This sheet has no viewports yet. Add one above, or with {mview}.",
  "sheetPanel.col.viewport": "Viewport",
  "sheetPanel.col.scale": "Scale",
  "sheetPanel.col.locked": "Locked",
  "sheetPanel.col.on": "On",
  "sheetPanel.viewportName": "Viewport {n}",
  "sheetPanel.tag.clipped": "clipped",
  "sheetPanel.aria.scaleOf": "Scale of viewport {n}",
  "sheetPanel.scale.custom": "Custom…",
  "sheetPanel.aria.lockedOf": "Viewport {n} locked",
  "sheetPanel.aria.onOf": "Viewport {n} on",
  "sheetPanel.scale.customFor": "Scale for viewport {n}",
  "sheetPanel.aria.customScale": "Custom scale",
  "sheetPanel.refuse.scale": "\"{text}\" is not a scale. Type one like {examples}.",
  "sheetPanel.aria.viewOf": "View in viewport {n}",
  "sheetPanel.view.plan": "Plan",
  "sheetPanel.view.own": "A named view's angles",
  "sheetPanel.tip.clip": "{vpclip}: then pick a closed shape on the sheet to clip this viewport to",
  "sheetPanel.action.clip": "Clip…",
  "sheetPanel.action.unclip": "Unclip",
  "sheetPanel.aria.delete": "Delete viewport {n}",
  "sheetPanel.action.delete": "Delete",
  "sheetPanel.section.layers": "Layers",
  "sheetPanel.section.layersOf": "Layers in viewport {n}",
  "sheetPanel.tip.resetLayers": "{vplayer}: this viewport shows the drawing's own layers again",
  "sheetPanel.action.resetLayers": "Reset all",
  "sheetPanel.chooseViewport": "Choose a viewport above to override its layers.",
  "sheetPanel.col.layer": "Layer",
  "sheetPanel.col.frozenHere": "Frozen",
  "sheetPanel.col.color": "Color",
  "sheetPanel.col.lineweight": "Lineweight",
  "sheetPanel.tip.overridden": "Overridden in this viewport",
  "sheetPanel.aria.frozenHere": "{name} frozen in this viewport",
  "sheetPanel.aria.colorOf": "Color of {name} in this viewport",
  "sheetPanel.tip.layerColor": "The layer's own color, {color}",
  "sheetPanel.aria.clearColor": "Clear the color override on {name}",
  "sheetPanel.tip.clearColor": "Back to the layer's color",
  "sheetPanel.aria.lineweightOf": "Lineweight of {name} in this viewport",
  "sheetPanel.byLayer": "By layer",
  "sheetPanel.lineweight.byLayer": "By layer ({mm} mm)",
  "sheetPanel.section.print": "Print setup",
  "sheetPanel.section.printOf": "Printing \"{name}\"",
  "sheetPanel.print.paper": "Paper",
  "sheetPanel.print.ownPaper": "Its own size",
  "sheetPanel.print.orientation": "Orientation",
  "sheetPanel.print.portrait": "Portrait",
  "sheetPanel.print.landscape": "Landscape",
  "sheetPanel.action.plot": "Plot…",
  "sheetPanel.print.preset": "Preset",
  "sheetPanel.print.presetDefault": "The default, {name}",
  "sheetPanel.print.presetBuiltin": "None — the built-in settings",
  "sheetPanel.print.presetOwn": "This sheet's own settings",
  "sheetPanel.print.ink": "Ink",
  "sheetPanel.print.inkColor": "Color",
  "sheetPanel.print.inkGray": "Gray",
  "sheetPanel.print.inkMono": "Black and white",
  "sheetPanel.print.lineweights": "Lineweights",
  "sheetPanel.aria.plotLineweights": "Plot lineweights",
  "sheetPanel.print.margins": "Margins",
  "sheetPanel.aria.marginTop": "Top margin",
  "sheetPanel.aria.marginRight": "Right margin",
  "sheetPanel.aria.marginBottom": "Bottom margin",
  "sheetPanel.aria.marginLeft": "Left margin",
  "sheetPanel.footer": "Every change here is a command — {commands} — so undo takes it back and the command line says what it did.",
  /* ── PUBLISH (added 2026-10-06) ─────────────────────────────────────────── */
  "cmd.layout.publish.title": "Publish",
  "menuItem.layout.publish": "Publish…",
  "publish.title": "Publish — {name}",
  "publish.titleModified": "Publish — {name} (not saved)",
  "publish.defaultName": "New list",
  "publish.format.label": "Publish lists",
  "publish.open.title": "Open a publish list",
  "publish.list.label": "List",
  "publish.list.aria": "Publish list",
  "publish.list.unsaved": "{name} (not saved)",
  "publish.name.label": "Name",
  "publish.action.new": "New",
  "publish.action.open": "Open…",
  "publish.action.save": "Save",
  "publish.action.saveAs": "Save As…",
  "publish.action.delete": "Delete",
  "publish.action.confirm": "Yes",
  "publish.action.cancel": "No",
  "publish.action.browse": "Browse…",
  "publish.action.publish": "Publish",
  "publish.ask.discard": "\"{name}\" has changes that are not saved. Drop them?",
  "publish.ask.delete": "Delete the list \"{name}\" from {path}? The drawings it names are not touched.",
  "publish.empty": "No sheets yet. Add the sheets of this drawing, or of other drawings, below.",
  "publish.col.on": "On",
  "publish.col.drawing": "Drawing",
  "publish.col.sheet": "Sheet",
  "publish.col.setup": "Plots under",
  "publish.aria.onOf": "Publish {sheet}",
  "publish.aria.up": "Move {sheet} up",
  "publish.aria.down": "Move {sheet} down",
  "publish.aria.remove": "Remove {sheet} from the list",
  "publish.reading": "Reading…",
  "publish.setup.own": "This sheet's own settings",
  "publish.setup.preset": "The preset {name}",
  "publish.setup.default": "The default, {name}",
  "publish.setup.builtin": "The built-in settings",
  "publish.result.wroteTo": "Written to {path}",
  "publish.result.done": "Published",
  "publish.add.aria": "Add sheets from this drawing",
  "publish.add.fromThis": "Add from this drawing…",
  "publish.add.allSheets": "Every sheet",
  "publish.add.fromOthers": "Add from other drawings…",
  "publish.add.saveFirst": "Save this drawing first: a list names a drawing by its file.",
  "publish.settings.label": "Settings",
  "publish.settings.each": "Each sheet's own setup",
  "publish.settings.preset": "This preset for all: {name}",
  "publish.warn.unsavedRow": "This drawing has unsaved changes. The saved file is published; those changes are NOT included.",
  "publish.output.browserPrint": "Publish opens this browser's print dialog on the one combined PDF. The printer, copies and tray are chosen there — Draft cannot set them. Choose actual size there: fitting to the page changes the printed scale.",
  "publish.where.browserDialog": "this browser's print dialog",
  "publish.settings.presetFrom": "This preset for all: {name} (from {drawing})",
  "publish.settings.presetSaved": "This preset for all: {name} (as saved in this list)",
  "publish.output.label": "Output",
  "publish.output.combined": "One PDF",
  "publish.output.perSheet": "One PDF per sheet",
  "publish.output.printer": "Printer",
  "publish.output.file": "File",
  "publish.output.folder": "Folder",
  "publish.output.folderTitle": "Folder for the sheets' PDFs",
  "publish.output.besideList": "Next to the list file",
  "publish.output.printerName": "Printer",
  "publish.output.choosePrinter": "Choose a printer",
  "publish.output.copies": "Copies",
  "publish.output.tray": "Tray",
  "publish.output.trayDefault": "The printer's default",
  "publish.progress": "Plotting {done} of {total}: {sheet}",
  "publish.prompt.listFile": "Publish list file to publish",
  "publish.refuse.cannotReadList": "Could not read the list {path}: {error}",
  "publish.refuse.notAList": "{path} is not a publish list.",
  "publish.refuse.newerList": "{path} was saved by a newer version (list format {saved}; this one reads up to {supported}).",
  "publish.refuse.noPrinter": "Choose a printer to publish to.",
  "publish.refuse.noOutput": "Choose where the PDF goes, or save the list so it can go beside it.",
  "publish.refuse.nothingOn": "No sheet in the list is on.",
  "publish.skip.noDrawing": "The drawing {path} is not there.",
  "publish.skip.unreadable": "The drawing {path} could not be read: {error}",
  "publish.skip.noSheet": "The sheet \"{sheet}\" is no longer in {path}.",
  "publish.fail.compose": "It could not be plotted: {error}",
  "publish.fail.write": "Could not write {path}: {error}",
  "publish.fail.delete": "Could not delete {path}: {error}",
  "publish.note.unsavedTab": "{path} is open with changes that are not saved. The SAVED file was published: those changes are NOT included.",
  "publish.echo.saved": "Saved the list \"{name}\" to {path}.",
  "publish.echo.none": "Nothing in \"{name}\" was published.",
  "publish.echo.sheetMissed": "Not published — {sheet}: {reason}",
  "publish.echo.missedAppendix": " ⚠ {missed}",
  "publish.echo.spoolerAppendix": " {reply}",
  "publish.echo.wrote.one": "Published {count} sheet of \"{name}\" to {where}.",
  "publish.echo.wrote.other": "Published {count} sheets of \"{name}\" to {where}.",
  "publish.echo.sent.one": "Sent {count} sheet of \"{name}\" to {where}.",
  "publish.echo.sent.other": "Sent {count} sheets of \"{name}\" to {where}.",
  "publish.count.missed.one": "{count} sheet was not published; each is named above.",
  "publish.count.missed.other": "{count} sheets were not published; each is named above.",
  "publish.count.on.one": "{count} of {total} sheets on.",
  "publish.count.on.other": "{count} of {total} sheets on.",
  /* ── The Language setting itself ──────────────────────────────────────── */
  "settings.language.label": "Language",
  "settings.language.hint": "The language the app speaks. Commands you type are unaffected.",
  "settings.markerColor.label": "Marker color",
  "settings.markerColor.hint":
    "The snap marker and its aperture. Left unset it follows the theme.",
  "settings.gripColor.label": "Grip color",
  "settings.gripColor.hint":
    "The grab points on a selected object. Left unset it follows the theme.",
  "settings.gripSizePx.label": "Grip size",
  "settings.gripSizePx.hint": "Size of selected object grab points in screen pixels.",
  "settings.gripHotColor.label": "Hot grip color",
  "settings.gripHotColor.hint": "The grip a click has made active. Left unset it follows the theme.",
  "settings.gripHoverColor.label": "Grip hover outline",
  "settings.gripHoverColor.hint":
    "The ring around the grip under the cursor. Left unset it follows the theme.",
  "boot.error.title": "Amalgative Draft could not start",
  "boot.error.body":
    "An unexpected error stopped the application from loading. Reloading usually clears a post-update issue.",
  "boot.error.reload": "Reload",
  "propBar.opt.loadSystemFonts": "Load system fonts…",
  "propBar.opt.loadFontFile": "Load font file…",
  "cmd.modify.geoconstraint.title": "Geometric Constraint",
  "cmd.modify.dimconstraint.title": "Dimensional Constraint",
  "system.refuse.constraintUnsolvable":
    "2D constraints could not be solved at those values (conflicting: {ids}).",
  "system.flexTest.constraint": "2D constraints failed at {sample} (conflicting: {ids}).",
  "constraint.refuse.conflict": "Constraint conflicts with existing constraints ({ids}).",
  "constraint.refuse.unsupportedEntity": "That object cannot be constrained.",
  "constraint.refuse.requiresLine": "Select a line.",
  "constraint.refuse.requiresConcentric": "Select a circle, arc, or ellipse.",
  "constraint.refuse.requiresCircleOrArc": "Select a circle or arc.",
  "constraint.prompt.geoMode": "Geometric constraint <Coincident>",
  "constraint.prompt.dimMode": "Dimensional constraint <Distance>",
  "constraint.prompt.firstPoint": "Select first point",
  "constraint.prompt.secondPoint": "Select second point",
  "constraint.prompt.point": "Select point",
  "constraint.prompt.firstLine": "Select first line",
  "constraint.prompt.secondLine": "Select second line",
  "constraint.prompt.line": "Select line",
  "constraint.prompt.firstObject": "Select first object",
  "constraint.prompt.secondObject": "Select second object",
  "constraint.prompt.symmetryAxis": "Select symmetry axis line",
  "constraint.prompt.radiusObject": "Select circle or arc",
  "constraint.prompt.removeId": "Constraint ID to remove",
  "constraint.prompt.editId": "Dimensional constraint ID to edit",
  "constraint.prompt.labelId": "Dimensional constraint ID to label",
  "constraint.prompt.labelParameter": "Parameter name to bind",
  "constraint.prompt.dimValue": "Enter value <{current}>",
  "constraint.prompt.angleValue": "Enter angle in degrees <{current}>",
  "constraint.validate.geoMode": "Choose a geometric constraint mode or List/Remove/Clear.",
  "constraint.validate.dimMode": "Choose a dimensional constraint mode or Edit/Label/List/Remove.",
  "constraint.validate.notFound": "No constraint with that ID.",
  "constraint.validate.positive": "Value must be greater than zero.",
  "constraint.validate.finite": "Enter a finite number.",
  "constraint.validate.unknownParameter": "No parameter with that name or ID.",
  "constraint.validate.numericParameter":
    "Only numeric parameters can drive a dimensional constraint.",
  "constraint.echo.none": "No constraints in this drawing.",
  "constraint.echo.applied": "Applied {id} ({count} total, {dof} DOF).",
  "constraint.echo.removed": "Removed constraint {id}.",
  "constraint.echo.cleared": "All constraints cleared.",
  "constraint.echo.labelled": "Bound constraint {id} to parameter {name}.",
  "constraint.echo.summary.one": "{count} constraint ({dof} DOF):",
  "constraint.echo.summary.other": "{count} constraints ({dof} DOF):",
  "constraint.echo.geoRow": "{id}: {kind}",
  "constraint.echo.dimRow": "{id}: {kind} = {value}",
  "constraint.echo.dimParamRow": "{id}: {kind} = {value} [{param}]",
  "cmd.draw3d.surfextrude.title": "Surface Extrude",
  "cmd.draw3d.surfrevolve.title": "Surface Revolve",
  "cmd.draw3d.surfloft.title": "Surface Loft",
  "cmd.draw3d.surfsweep.title": "Surface Sweep",
  "cmd.draw3d.surfpatch.title": "Surface Patch",
  "cmd.draw3d.surfoffset.title": "Surface Offset",
  "cmd.draw3d.thicken.title": "Thicken",
  "cmd.draw3d.surfsculpt.title": "Surface Sculpt",
  "graph.refuse.surfCurve": "Surface node input could not be converted to a NURBS curve: {why}.",
  "graph.refuse.surfBuild": "Surface construction failed: {why}.",
  "graph.refuse.surfPatchCount": "Surface patch expects 2 or 4 boundary curves (got {count}).",
  "graph.refuse.surfThicken": "Surface thicken failed: {why}.",
  "surface.prompt.selectCurves": "Select curves",
  "surface.prompt.extrudeHeight": "Specify extrusion height",
  "surface.prompt.axisStart": "Specify start point of axis",
  "surface.prompt.axisEnd": "Specify endpoint of axis",
  "surface.prompt.revolveAngle": "Specify angle of revolution",
  "surface.prompt.selectLoftSections": "Select section curves to loft",
  "surface.prompt.selectSweepCurves": "Select profile and rail curves",
  "surface.prompt.selectRail": "Select rail curve",
  "surface.prompt.selectPatchEdges": "Select 2 or 4 boundary curves",
  "surface.prompt.selectSurfaces": "Select surfaces",
  "surface.prompt.offsetDistance": "Specify offset distance",
  "surface.prompt.thickness": "Specify thickness",
  "surface.validate.nonZero": "Value must be non-zero and finite.",
  "surface.refuse.needCurve": "Select at least one curve.",
  "surface.refuse.zeroAxis": "Revolution axis points cannot be coincident.",
  "surface.refuse.needTwoCurves": "Select at least two curves.",
  "surface.refuse.patchEdgeCount": "Surface patch requires 2 or 4 boundary curves (selected {count}).",
  "surface.refuse.needSurface": "Select at least one surface.",
  "surface.refuse.notNurbsFace": "Selected surface face does not carry exact NURBS data.",
  "surface.refuse.needTwoSurfaces": "Select at least two surfaces to sculpt into a solid.",
  "surface.refuse.notWatertight": "Surfaces do not form a watertight solid: {why}.",
  "surface.refuse.buildFailed": "Surface operation failed: {why}.",
  "surface.echo.created.one": "Created {count} NURBS surface.",
  "surface.echo.created.other": "Created {count} NURBS surfaces.",
  "surface.echo.solidCreated.one": "Created {count} solid.",
  "surface.echo.solidCreated.other": "Created {count} solids.",
  "cmd.draw3d.surfintersect.title": "Surface Intersect",
  "cmd.draw3d.surftrim.title": "Surface Trim",
  "graph.refuse.surfIntersect": "Surface intersection failed: {why}.",
  "graph.refuse.surfTrim": "Surface trim failed: {why}.",
  "surface.prompt.selectTwoSurfaces": "Select two surfaces",
  "surface.prompt.selectTrimTarget": "Select surface to trim",
  "surface.prompt.selectTrimCutter": "Select cutting surface",
  "surface.prompt.trimSide": "Keep side",
  "surface.kw.first": "First",
  "surface.kw.second": "Second",
  "surface.refuse.noIntersection": "Selected surfaces do not intersect.",
  "surface.refuse.trimFailed": "Surface trim failed: {why}.",
  "surface.echo.curvesCreated.one": "Created {count} intersection curve.",
  "surface.echo.curvesCreated.other": "Created {count} intersection curves.",
  "cmd.draw3d.surfsplit.title": "Surface Split",
  "cmd.draw3d.surfnetwork.title": "Surface Network",
  "cmd.draw3d.surfcvedit.title": "Surface CV Edit",
  "surface.prompt.selectSplitTarget": "Select surface to split",
  "surface.prompt.selectNetworkU": "Select U-direction curves",
  "surface.prompt.selectNetworkV": "Select V-direction curves",
  "surface.prompt.selectCvSurface": "Select surface to edit control vertex",
  "surface.prompt.cvIndex": "Enter control vertex index u,v (0..{maxU}, 0..{maxV})",
  "surface.prompt.cvDelta": "Enter displacement dx,dy,dz",
  "surface.refuse.splitFailed": "Surface split failed: {why}.",
  "surface.refuse.needTwoUCurves": "Select at least two U-direction curves.",
  "surface.refuse.needTwoVCurves": "Select at least two V-direction curves.",
  "surface.refuse.invalidCvIndex": "Enter valid integer indices u,v within 0..{maxU}, 0..{maxV}.",
  "surface.refuse.invalidDelta": "Enter 2 or 3 finite numbers separated by commas.",
  "surface.echo.cvGrid": "Surface control vertex grid: {nu} x {nv}.",
  "surface.echo.cvUpdated": "Moved control vertex ({u}, {v}).",
  "surface.prompt.cvMoveTo": "Specify new position for control vertex ({u}, {v})",
  "cmd.modify.gccoincident.title": "Coincident",
  "cmd.modify.gchorizontal.title": "Horizontal",
  "cmd.modify.gcvertical.title": "Vertical",
  "cmd.modify.gcperpendicular.title": "Perpendicular",
  "cmd.modify.gcparallel.title": "Parallel",
  "cmd.modify.gctangent.title": "Tangent",
  "cmd.modify.gcequal.title": "Equal",
  "cmd.modify.gcfix.title": "Fix",
  "cmd.modify.dcdistance.title": "Distance Constraint",
  "cmd.modify.dcradius.title": "Radius Constraint",
  "cmd.modify.dcangle.title": "Angle Constraint",
  "cmd.modify.autoconstrain.title": "Auto Constrain",
  "constraint.prompt.autoSelect": "Select 2D objects to auto-constrain",
  "constraint.echo.autoNone": "No new constraints inferred.",
  "constraint.echo.autoAdded.one": "Added {count} constraint ({dof} DOF).",
  "constraint.echo.autoAdded.other": "Added {count} constraints ({dof} DOF).",
  "cmd.draw3d.surfrebuild.title": "Surface Rebuild",
  "cmd.draw3d.surfextractiso.title": "Extract Isocurve",
  "cmd.draw3d.surfuntrim.title": "Surface Untrim",
  "cmd.draw3d.surfblend.title": "Surface Blend",
  "surface.prompt.selectRebuildSurface": "Select surface to rebuild",
  "surface.echo.rebuildCurrent": "Current NURBS surface: degree {degU}×{degV}, {nu}×{nv} CVs",
  "surface.prompt.rebuildDegrees": "Enter U,V degrees (1-7)",
  "surface.refuse.invalidRebuildDegrees": "Enter two integer degrees between 1 and 7 (e.g. 3,3).",
  "surface.prompt.rebuildCounts": "Enter U,V control vertex counts (min {minU},{minV})",
  "surface.refuse.invalidRebuildCounts": "Control vertex counts must be integers >= {minU},{minV} and <= 64.",
  "surface.echo.rebuilt": "Surface rebuilt to degree {degU}×{degV}, {nu}×{nv} CVs.",
  "surface.prompt.selectIsoSurface": "Select surface to extract isocurve from",
  "surface.prompt.isoDirection": "Isocurve direction",
  "surface.prompt.isoParam": "Normalized parameter (0-1)",
  "surface.refuse.invalidIsoParam": "Parameter must be between 0 and 1.",
  "surface.prompt.selectUntrimSurface": "Select trimmed surface to untrim",
  "surface.echo.untrimmed": "Surface restored to full untrimmed domain.",
  "surface.prompt.blendContinuity": "Blend continuity",
  "surface.refuse.blendFailed": "Surface blend failed: {why}.",
  "properties.surface.faces": "Faces",
  "properties.surface.degree": "Degree (U, V)",
  "properties.surface.controlGrid": "Control grid",
  "properties.surface.trimmed": "Trimmed",
  "properties.surface.trimmedYes": "Yes",
  "properties.surface.trimmedNo": "No",
  "cmd.draw3d.shell.title": "Shell",
  "cmd.draw3d.draftface.title": "Draft Face",
  "cmd.draw3d.surfloftguide.title": "Guided Surface Loft",
  "shell.prompt.selectSolid": "Select solid to shell",
  "shell.refuse.needSolid": "Select a 3D solid to shell.",
  "shell.prompt.thickness": "Specify shell wall thickness",
  "shell.validate.positive": "Wall thickness must be positive.",
  "shell.prompt.openFace": "Specify faces to remove",
  "shell.refuse.failed": "Shell failed: {why}.",
  "shell.echo.created": "Shelled solid with wall thickness {thickness}.",
  "draftFace.prompt.selectSolid": "Select solid to draft",
  "draftFace.refuse.needSolid": "Select a 3D solid or face to draft.",
  "draftFace.prompt.pullAxis": "Specify pull direction axis",
  "draftFace.prompt.angle": "Specify draft angle in degrees",
  "draftFace.validate.angle": "Enter a non-zero draft angle strictly less than 85 degrees.",
  "draftFace.refuse.failed": "Draft face failed: {why}.",
  "draftFace.echo.applied": "Drafted faces by {angle} deg.",
  "surface.prompt.loftGuideMode": "Loft constraint mode",
  "surface.prompt.selectGuides": "Select guide curves",
  "surface.prompt.selectCenterline": "Select centerline curve",
  "cmd.draw3d.subdbox.title": "SubD Box",
  "cmd.draw3d.subdedit.title": "SubD Edit",
  "cmd.draw3d.subdtonurbs.title": "SubD to NURBS",
  "cmd.draw3d.featuretree.title": "Feature Tree",
  "cmd.draw3d.viewbase.title": "Associative View",
  "cmd.draw3d.sectionview.title": "Section View",
  "cmd.draw3d.detailview.title": "Detail View",
  "subd.prompt.selectSubd": "Select SubD object",
  "subd.refuse.needSubd": "Select a SubD surface object.",
  "subd.prompt.firstCorner": "Specify first corner of SubD box or",
  "subd.prompt.selectSolid": "Select 3D solid to convert to SubD",
  "subd.refuse.needSolid": "Select a 3D solid to convert to SubD.",
  "subd.refuse.buildFailed": "Could not build SubD cage from that solid.",
  "subd.echo.created": "Created SubD object.",
  "subd.prompt.length": "Specify length",
  "subd.prompt.width": "Specify width",
  "subd.prompt.height": "Specify height",
  "subd.prompt.action": "SubD edit option",
  "subd.refuse.editFailed": "SubD edit failed: {why}.",
  "subd.echo.subdivided": "Subdivided control cage ({faces} faces).",
  "subd.prompt.creaseEdge": "Specify edge (vA,vB) or All",
  "subd.refuse.invalidEdge": "Enter two vertex indices separated by a comma, or All.",
  "subd.prompt.creaseWeight": "Specify crease sharpness (0-1)",
  "subd.validate.creaseWeight": "Crease sharpness must be between 0 and 1.",
  "subd.echo.creased": "Applied crease weight {weight}.",
  "subd.prompt.vertexIndex": "Specify cage vertex index (0-{max})",
  "subd.validate.vertexIndex": "Enter a valid integer vertex index.",
  "subd.prompt.moveDelta": "Specify displacement dx,dy,dz",
  "subd.prompt.vertexMoveTo": "Move SubD cage vertex {index} to:",
  "subd.refuse.invalidDelta": "Enter displacement as dx,dy,dz.",
  "subd.echo.vertexMoved": "Moved SubD cage vertex {index}.",
  "subd.prompt.bridgeFaces": "Specify two face indices (fA,fB) from 0-{max}",
  "subd.refuse.invalidFacePair": "Enter two face indices separated by a comma.",
  "subd.prompt.bridgeSegments": "Specify bridge segments (1-8)",
  "subd.validate.bridgeSegments": "Enter an integer segment count between 1 and 8.",
  "subd.echo.bridged": "Bridged SubD faces ({faces} total faces).",
  "subd.prompt.level": "Specify subdivision display level (0-4)",
  "subd.validate.level": "SubD display level must be an integer between 0 and 4.",
  "subd.echo.levelSet": "SubD display level set to {level}.",
  "subd.echo.convertedNurbs.one": "Converted SubD to {count} NURBS patch.",
  "subd.echo.convertedNurbs.other": "Converted SubD to {count} NURBS patches.",
  "featureTree.echo.node": "{indent}{id} [{kind}] ({params})",
  "featureTree.refuse.empty": "This drawing has no 3D features or constrained sketches.",
  "featureTree.prompt.action": "Feature tree option",
  "featureTree.refuse.constraintFailed": "Constraint solver could not converge.",
  "featureTree.echo.regenerated": "Regenerated {updated} constrained sketch entities and refreshed {views} views.",
  "featureTree.prompt.featureId": "Specify feature ID",
  "featureTree.refuse.notFound": "Feature '{id}' not found.",
  "featureTree.refuse.noSources": "That feature has no editable source sketches.",
  "featureTree.echo.sourceOpened": "Opened source geometry for '{id}'. Use SOURCECLOSE when finished.",
  "featureTree.refuse.notSolid": "Only 3D solids expose editable feature parameters here.",
  "featureTree.refuse.noEditableParams": "That solid has no numeric parameters to edit.",
  "featureTree.prompt.paramName": "Specify parameter ({available})",
  "featureTree.prompt.paramValue": "Specify new value for {name}",
  "featureTree.refuse.invalidParamValue": "Invalid parameter name or value for that solid.",
  "featureTree.echo.paramUpdated": "Updated '{id}' {name} to {value}.",
  "assocView.prompt.direction": "Specify view orientation",
  "assocView.refuse.empty": "No visible 3D geometry to project into that view.",
  "assocView.prompt.scale": "Specify view scale",
  "assocView.echo.placed": "Placed associative view '{name}' ({count} entities).",
  "assocView.prompt.sectionMode": "Specify section plane mode",
  "assocView.prompt.sectionElevation": "Specify section cut elevation",
  "assocView.prompt.detailCenter": "Specify detail circle center in projected view",
  "assocView.prompt.detailRadius": "Specify detail circle radius",
  "assocView.prompt.detailScale": "Specify detail view magnification scale",
  "cmd.draw.bomschedule.title": "BOM Schedule",
  "cmd.modify.tablecsv.title": "Table CSV",
  "cmd.annotate.mleaderstyle.title": "Multileader Style",
  "cmd.layout.sheetset.title": "Sheet Set",
  "trim.prompt.selectBoundarySet": "Select cutting edges (Enter for all)",
  "extend.prompt.selectBoundarySet": "Select boundary edges (Enter for all)",
  "extend.prompt.fenceNext": "Specify next fence point, or Enter to extend",
  "extend.echo.fenceNothing": "The fence crossed nothing that could be extended.",
  "extend.echo.fenceExtended.one": "{count} object extended along the fence.",
  "extend.echo.fenceExtended.other": "{count} objects extended along the fence.",
  "trim.echo.boundarySelected.one": "{count} boundary edge selected.",
  "trim.echo.boundarySelected.other": "{count} boundary edges selected.",
  "trim.echo.quickMode": "Using all visible objects as boundaries.",
  "bom.prompt.insert": "Specify BOM schedule insertion point",
  "bom.echo.created.one": "Inserted BOM schedule totaling {count} block instance.",
  "bom.echo.created.other": "Inserted BOM schedule totaling {count} block instances.",
  "tablecsv.prompt.mode": "Specify table CSV mode",
  "tablecsv.prompt.selectTable": "Select a table to export as CSV",
  "tablecsv.prompt.insert": "Specify CSV table insertion point",
  "tablecsv.prompt.csvData": "Paste or type CSV rows",
  "tablecsv.refuse.invalidMode": "Unknown mode. Choose Import or Export.",
  "tablecsv.refuse.noTable": "Select a table entity to export.",
  "tablecsv.echo.exported": "Exported {rows}x{cols} table as CSV.",
  "tablecsv.echo.imported.one": "Imported table with {count} CSV row.",
  "tablecsv.echo.imported.other": "Imported table with {count} CSV rows.",
  "mleaderstyle.echo.status": "Multileader style '{name}': arrow {arrow}, arrow size {arrowSize}, text height {textHeight}, landing {landing}.",
  "mleaderstyle.echo.presetApplied": "Applied multileader preset '{name}'.",
  "mleaderstyle.echo.applied.one": "Updated {count} leader.",
  "mleaderstyle.echo.applied.other": "Updated {count} leaders.",
  "mleaderstyle.prompt.option": "Enter multileader style option",
  "mleaderstyle.prompt.preset": "Choose multileader preset",
  "mleaderstyle.prompt.arrow": "Choose arrowhead kind",
  "mleaderstyle.prompt.arrowSize": "Specify arrow size <{current}>",
  "mleaderstyle.prompt.textHeight": "Specify text height <{current}>",
  "mleaderstyle.prompt.landing": "Specify landing length <{current}>",
  "mleaderstyle.prompt.selectLeaders": "Select leaders to apply active style",
  "mleaderstyle.refuse.unknownPreset": "Unknown preset. Choose Standard, Architectural, or Callout.",
  "mleaderstyle.refuse.unknownArrow": "Unknown arrowhead kind.",
  "mleaderstyle.refuse.positive": "Value must be greater than zero.",
  "mleaderstyle.refuse.nonNegative": "Landing length cannot be negative.",
  "mleaderstyle.refuse.noLeaders": "Select at least one leader to update.",
  "mleaderstyle.refuse.unknownOption": "Unknown multileader style option.",
  "sheetset.prompt.option": "Enter sheet set option",
  "sheetset.prompt.newName": "Specify new sheet name <{suggested}>",
  "sheetset.prompt.prefix": "Specify sheet number prefix <A->",
  "sheetset.prompt.startNumber": "Specify starting sheet number <101>",
  "sheetset.prompt.project": "Specify project name (Enter to keep existing)",
  "sheetset.prompt.revision": "Specify revision label (Enter to keep existing)",
  "sheetset.prompt.insertIndex": "Specify sheet index insertion point",
  "sheetset.echo.count.one": "Sheet set contains {count} sheet.",
  "sheetset.echo.count.other": "Sheet set contains {count} sheets.",
  "sheetset.echo.added": "Added sheet '{name}'.",
  "sheetset.echo.renumbered.one": "Renumbered {count} sheet.",
  "sheetset.echo.renumbered.other": "Renumbered {count} sheets.",
  "sheetset.echo.synced": "Synchronized {fields} text fields and {blocks} title blocks.",
  "sheetset.echo.indexCreated.one": "Inserted sheet index covering {count} sheet.",
  "sheetset.echo.indexCreated.other": "Inserted sheet index covering {count} sheets.",
  "sheetset.refuse.nonNegativeInt": "Enter a whole number greater than or equal to 0.",
  "sheetset.refuse.unknownOption": "Unknown sheet set option.",
  "cmd.file.igesout.title": "IGES Export",
  "cmd.file.threemfout.title": "3MF Export",
  "cmd.view.lighting.title": "3D Lighting",
  "menuItem.view.lighting": "3D Lighting…",
  "convert.format.iges": "IGES CAD file",
  "convert.format.threeMf": "3MF 3D model",
  "convert.evidence.igesHeader": "IGES 80-column section header",
  "convert.evidence.threeMfArchive": "3MF OPC package (3dmodel.model)",
  "fileImport.use.igesLabel": "IGES import",
  "fileImport.use.threeMfLabel": "3MF import",
  "fileImport.refuse.notIges": "Could not read '{file}' as an IGES 5.3 file.",
  "fileImport.refuse.igesEmpty": "'{file}' contains no supported IGES geometry.",
  "fileImport.echo.igesImported.one": "Imported {count} IGES entity from '{file}'.",
  "fileImport.echo.igesImported.other": "Imported {count} IGES entities from '{file}'.",
  "fileImport.refuse.not3mf": "Could not read '{file}' as a 3MF model archive.",
  "fileImport.refuse.threeMfCorruptZip": "3MF archive '{file}' is corrupted or incomplete.",
  "fileImport.refuse.threeMfEmpty": "3MF archive '{file}' contains no mesh bodies.",
  "export.refuse.noIgesGeometry": "No visible curves or surfaces to export as IGES.",
  "export.echo.igesWritten.one": "Exported {count} entity to IGES.",
  "export.echo.igesWritten.other": "Exported {count} entities to IGES.",
  "lighting.echo.status": "3D lighting preset '{preset}': PBR {pbr}, shadows {shadows}, sun {azimuth} deg / {elevation} deg, exposure {exposure}.",
  "lighting.state.on": "on",
  "lighting.state.off": "off",
  "lighting.prompt.option": "Specify lighting option",
  "lighting.prompt.preset": "Choose lighting preset",
  "lighting.prompt.sunAzimuth": "Specify sun azimuth angle in degrees <{current}>",
  "lighting.prompt.sunElevation": "Specify sun elevation angle in degrees (5 to 90) <{current}>",
  "lighting.prompt.exposure": "Specify tone mapping exposure (0.2 to 3.0) <{current}>",
  "lighting.refuse.elevationRange": "Sun elevation must be between 5 and 90 degrees.",
  "lighting.refuse.exposureRange": "Exposure must be between 0.2 and 3.0.",
  "lighting.refuse.unknownPreset": "Unknown preset. Choose Draft, Studio, Daylight, Warm, or Night.",
  "lighting.refuse.unknownOption": "Unknown lighting option.",
  "lighting.prompt.projection": "Choose 3D projection mode",
  "lighting.prompt.fov": "Specify perspective field of view in degrees (15 to 90) <{current}>",
  "lighting.refuse.fovRange": "Field of view must be between 15 and 90 degrees.",
  "lighting.prompt.clip": "Configure live 3D section clipping plane",
  "lighting.prompt.clipOffset": "Specify section plane offset <{current}>",
  "lighting.echo.viewMode": "Projection: {projection} ({fov} deg), section clip: {clip}.",
  "cmd.file.audit.title": "Audit",
  "cmd.file.recover.title": "Recover",
  "cmd.block.designcenter.title": "DesignCenter",
  "cmd.annotate.spell.title": "Spell Check",
  "cmd.annotate.tolerance.title": "Geometric Tolerance",
  "audit.prompt.fixErrors": "Fix any errors detected?",
  "audit.echo.clean": "Audit complete: 0 errors found ({checked} objects checked).",
  "audit.echo.finding": "[{location}] {detail}",
  "audit.echo.more": "...and {count} additional findings.",
  "audit.echo.summary": "Audit complete: {errors} errors found, {fixed} fixed ({checked} objects checked).",
  "recover.use.pickLabel": "Select drawing to recover",
  "recover.refuse.unreadable": "Could not recover readable drawing data from {path}.",
  "recover.refuse.readFailed": "Could not read {path}: {error}",
  "recover.echo.done": "Recovered {objects} from {path} ({errors} audit errors found, {fixed} fixed, {skipped} unreadable records skipped).",
  "dc.title": "DesignCenter",
  "dc.button.openFile": "Open File…",
  "dc.button.close": "Close",
  "dc.button.import": "Import",
  "dc.button.importAll": "Import All",
  "dc.section.sources": "Sources",
  "dc.section.categories": "Categories",
  "dc.placeholder.filter": "Filter items…",
  "dc.empty.noSources": "No other open drawings",
  "dc.empty.noItems": "No items in this category",
  "dc.empty.pickFileHint": "Open another drawing or click Open File…",
  "dc.kind.blocks": "Blocks",
  "dc.kind.layers": "Layers",
  "dc.kind.textStyles": "Text Styles",
  "dc.kind.dimStyles": "Dimension Styles",
  "dc.kind.tableStyles": "Table Styles",
  "dc.kind.materials": "Materials",
  "dc.kind.layouts": "Layouts",
  "dc.prompt.sourceOpenOrFile": "Enter open drawing name ({names}) or press Enter to browse",
  "dc.use.pickSource": "Select source drawing",
  "dc.refuse.unreadableFile": "Could not read {path}.",
  "dc.prompt.category": "Choose category to import",
  "dc.echo.emptyCategory": "No {category} found in source drawing.",
  "dc.echo.available": "Available {category}: {names}",
  "dc.prompt.itemName": "Enter item name to import",
  "dc.refuse.itemNotFound": "Item \"{name}\" not found in source drawing.",
  "dc.echo.imported": "Imported {name} ({category}).",
  "dc.echo.skipped": "Skipped {name}: {reason}.",
  "dc.echo.importedBatch": "Imported {count} items.",
  "dc.reason.alreadyExists": "already exists",
  "spell.echo.noText": "No checkable text objects found in scope.",
  "spell.echo.noSuggestions": "(none)",
  "spell.echo.misspelled": "[{label}] Unknown word \"{word}\" in: {context}",
  "spell.echo.suggestions": "Suggestions: {list}",
  "spell.prompt.action": "Enter replacement, suggestion number, or Ignore/IgnoreAll/Change/ChangeAll/Stop",
  "spell.prompt.replacement": "Enter replacement text",
  "spell.echo.completeClean": "Spell check complete: no spelling issues found across {checked} text items.",
  "spell.echo.completeFixed": "Spell check complete: {fixed} of {issues} issues replaced across {checked} text items.",
  "tol.prompt.symbol": "Select geometric characteristic symbol",
  "tol.prompt.value": "Enter tolerance value (prefix D or Ø for diameter zone) <0.05>",
  "tol.prompt.modifier": "Select material condition modifier",
  "tol.prompt.datums": "Enter datum letters separated by spaces (e.g. A B(M) C) or Enter for none",
  "tol.prompt.location": "Specify feature control frame insertion location",
  "tol.echo.created": "Created feature control frame {name}.",
  "panel.collab.label": "Collaboration",
  "panel.collab.purpose": "Manage server sign-in, live drawing sharing and Draft Spaces",
  "cmd.panel.collab.title": "Collaboration",
  "settings.group.collaboration": "Collaboration",
  "settings.group.aiPlugins": "AI & Plugins",
  "settings.sub.filesAndExport": "Files & Export",
  "settings.sub.serverAccount": "Server & Account",
  "settings.sub.sharingSpaces": "Sharing & Spaces",
  "settings.sub.aiAssistant": "AI Assistant",
  "settings.sub.plugins": "Plugins",
  "drawing.baseUnit.label": "Insertion base unit",
  "drawing.baseUnit.hint": "Unit assumed when inserting scaled blocks into this drawing. Stored with the drawing, not with your preferences.",
  "drawing.lengthType.label": "Length format",
  "drawing.lengthType.hint": "How lengths read and are entered in this drawing. Stored with the drawing, not with your preferences.",
  "drawing.angleType.label": "Angle format",
  "drawing.angleType.hint": "How angles read and are entered in this drawing. Stored with the drawing, not with your preferences.",
  "settings.angleType.degrees": "Degrees",
  "settings.angleType.dms": "DMS",
  "settings.angleType.radians": "Radians",
  "settings.angleType.grads": "Grads",
  "settings.angleType.surveyor": "Surveyor",
  "drawing.textSingleLine.label": "Single-line text by default",
  "drawing.textSingleLine.hint": "Start TEXT in single-line mode rather than multiline paragraphs.",
  "drawing.templatesFolder.label": "Templates folder",
  "drawing.templatesFolder.hint": "Folder where new-drawing templates live. Leave empty for the shipped templates folder.",
  "drawing.dxfVersion.label": "DXF export version",
  "drawing.dxfVersion.hint": "Release written by EXPORT DXF. R2000 preserves true colors, lineweights and modern entities; R12 maximizes legacy compatibility.",
  "settings.dxfVersion.r2000": "R2000",
  "settings.dxfVersion.r12": "R12",
  "drawing.camKerf.label": "CAM kerf allowance",
  "drawing.camKerf.hint": "Default cutting kerf compensation width used when exporting profiles.",
  "interface.propBarShowAll.label": "Expand all Properties bar groups",
  "interface.propBarShowAll.hint": "Show every property category on the Properties bar even when nothing is selected.",
  "interface.sheetPanelAuto.label": "Auto-open Sheet panel on layouts",
  "interface.sheetPanelAuto.hint": "Automatically open the Sheet panel when switching to a paper-space layout tab.",
  "interface.ribbonShowLabels.label": "Show button names",
  "interface.ribbonShowLabels.hint": "Show text captions below ribbon icons or compact buttons to icons only.",
  "interface.ribbonMinimized.label": "Minimize ribbon to tabs",
  "interface.ribbonMinimized.hint": "Keep only ribbon tab headings visible until clicked.",
  "3d.trimAcrossPlanes.label": "Trim across 3D planes",
  "3d.trimAcrossPlanes.hint": "PROJMODE — allow TRIM and EXTEND to cut against edges projected into the active plane.",
  "settings.collabServerUrl.label": "Default server URL",
  "settings.collabServerUrl.hint": "Base URL for Amalgative Server sign-in, live rooms, and Draft Spaces.",
  "settings.collabDisplayName.label": "Default author name",
  "settings.collabDisplayName.hint": "Name proposed when joining unauthenticated local sessions without an account.",
  "settings.collabAutoCheckpoint.label": "Auto-upload checkpoints",
  "settings.collabAutoCheckpoint.hint": "Automatically push compacted snapshots when collaborating inside a Draft Space.",
  "settings.collabShowCursors.label": "Show collaborator cursors",
  "settings.collabShowCursors.hint": "Display live peer selection and cursor presence indicators while sharing.",
  "settings.action.style.label": "Text styles…",
  "settings.action.style.hint": "Manage fonts, widths and fixed heights for text in this drawing.",
  "settings.action.dimstyle.label": "Dimension styles…",
  "settings.action.dimstyle.hint": "Configure arrowheads, tolerances and text placement for dimensions.",
  "settings.action.ltscale.label": "Linetype scale…",
  "settings.action.ltscale.hint": "Adjust the global dash scale factor stored with this drawing.",
  "settings.action.elev.label": "Drawing elevation…",
  "settings.action.elev.hint": "Set default Z elevation for new 2D objects in this drawing.",
  "settings.action.limits.label": "Grid limits…",
  "settings.action.limits.hint": "Set lower-left and upper-right drawing boundary limits.",
  "settings.action.settingsreload.label": "Reload settings file…",
  "settings.action.settingsreload.hint": "Reload settings.json from disk and merge changes now.",
  "settings.action.wsreset.label": "Reset workspace layout…",
  "settings.action.wsreset.hint": "Restore docked panels to the shipped default arrangement.",
  "settings.action.macro.label": "Command macros…",
  "settings.action.macro.hint": "Save and replay recorded sequences of command-line inputs.",
  "settings.action.serverauth.label": "Server sign in & sessions…",
  "settings.action.serverauth.hint": "Authenticate with email OTP, OIDC, or browser sign-in and manage active device sessions.",
  "settings.action.collabpanel.label": "Collaboration panel…",
  "settings.action.collabpanel.hint": "Open the Collaboration panel for account status, live sharing and Draft Spaces.",
  "settings.action.draftspace.label": "Draft Spaces…",
  "settings.action.draftspace.hint": "Create or join project spaces, open rooms, invite members and sync shared assets.",
  "settings.action.share.label": "Share current drawing…",
  "settings.action.share.hint": "Connect the active drawing to a live collaboration room.",
  "settings.action.vcompact.label": "Compact history…",
  "settings.action.vcompact.hint": "Write a compacted snapshot checkpoint for the active branch.",
  "settings.action.aikey.label": "AI API keys…",
  "settings.action.aikey.hint": "Configure cloud or local model API credentials for the Assistant.",
  "settings.action.aiaccess.label": "Drawing read access…",
  "settings.action.aiaccess.hint": "Approve or revoke external AI bridge and plugin access for the open drawing.",
  "settings.action.assistant.label": "Open AI Assistant…",
  "settings.action.assistant.hint": "Check provider readiness or ask the Assistant directly.",
  "settings.action.plugins.label": "Manage plugins…",
  "settings.action.plugins.hint": "Scan the plugin folder and manage per-plugin consent approvals.",
  "collabPanel.error": "Collaboration error: {detail}",
  "collabPanel.section.account": "Server & Account",
  "collabPanel.section.liveShare": "Live Sharing",
  "collabPanel.section.spaces": "Draft Spaces",
  "collabPanel.section.preferences": "Preferences",
  "collabPanel.label.serverUrl": "Server URL",
  "collabPanel.label.displayName": "Display name",
  "collabPanel.label.spaceDrawings": "Space drawings",
  "collabPanel.label.spaceAssets": "Space assets & XREFs",
  "collabPanel.placeholder.displayName": "drafter",
  "collabPanel.button.save": "Save",
  "collabPanel.button.serverAuth": "Account / Auth…",
  "collabPanel.button.browserSignIn": "Browser Sign In",
  "collabPanel.button.sessions": "Sessions",
  "collabPanel.button.signOutOthers": "Sign Out Others",
  "collabPanel.button.signOut": "Sign Out",
  "collabPanel.button.share": "Share / Join…",
  "collabPanel.button.unshare": "Leave Room",
  "collabPanel.button.compact": "Compact Checkpoint",
  "collabPanel.button.manageSpace": "Draft Space…",
  "collabPanel.button.refresh": "Refresh",
  "collabPanel.button.leaveSpace": "Leave Space",
  "collabPanel.button.openRoom": "Open",
  "collabPanel.button.openSettings": "Collaboration Settings…",
  "collabPanel.status.signedIn": "Signed in as {identity} ({provider})",
  "collabPanel.status.signedOut": "Not signed in to this server.",
  "collabPanel.status.sharing": "Sharing room {room} (branch {branch}, seq {head})",
  "collabPanel.status.notSharing": "This drawing is not currently connected to a live room.",
  "collabPanel.status.noSpace": "Not connected to a Draft Space.",
  "collabPanel.status.spaceActive": "{title} ({role}, {mode})",
  "collabPanel.status.spaceCode": "Join code: {code}",
  "collabPanel.status.noAssets": "No uploaded assets in this space.",
  "cmd.view.render.title": "Render",
  "cmd.view.rtbench.title": "RT Benchmark",
  "settings.action.rtbench.label": "Run RT Benchmark",
  "settings.action.rtbench.hint": "Measure path-tracing backend capability and throughput (ms/spp, M rays/s).",
  "menuItem.view.render": "Render…",
  "view.render.prompt.resolution": "Render resolution",
  "view.render.echo.need3d": "Open a 3D viewport before running RENDER.",
  "view.render.echo.failed": "Render capture failed.",
  "view.render.echo.saved": "Rendered {width}×{height} image to {file}.",
  "materialsPanel.btn.preset": "Preset",
  "materialsPanel.texture.slot": "Channel",
  "materialsPanel.texture.attachImage": "Image…",
  "materialsPanel.texture.attachShader": "Shader",
  "materialsPanel.texture.shaderLabel": "Shader: {kind}",
  "materialsPanel.texture.embeddedImage": "Embedded image",
  "materialsPanel.texture.tooLarge": "Image exceeds the 4 MB embed limit.",
  "materialsPanel.texture.enabled": "enabled",
  "materialsPanel.texture.mapping": "Texture UV mapping and blend",
  "materialsPanel.texture.remove": "Remove texture",
  "materialsPanel.texture.repeatU": "Repeat U",
  "materialsPanel.texture.repeatV": "Repeat V",
  "materialsPanel.texture.offsetU": "Offset U",
  "materialsPanel.texture.offsetV": "Offset V",
  "materialsPanel.texture.rotation": "Rotation",
  "materialsPanel.texture.blend": "Blend",
  "material.echo.textureAttached": "Attached {source} to {name} ({slot}).",
  "material.echo.textureRemoved": "Removed {slot} map from {name}.",
  "cmd.system.refplane.title": "Reference Plane",
  "compparam.kind.area": "an area",
  "compparam.kind.volume": "a volume",
  "compparam.kind.material": "a material",
  "compparam.kind.choice": "a choice list",
  "compparam.kind.systemReference": "a system reference",
  "system.prompt.paramChoices": "Choice options (comma-separated)",
  "system.validate.choice": "Enter one of: {choices}.",
  "system.validate.number": "Enter a finite number.",
  "refplane.echo.none": "This system has no reference planes.",
  "refplane.echo.row": "  {name}  normal ({nx}, {ny}, {nz})  offset {offset}",
  "refplane.echo.rowBound": "  {name}  normal ({nx}, {ny}, {nz})  offset {offset}  ({param})",
  "refplane.echo.added": "Added reference plane {name} ({orientation}, offset {offset}).",
  "refplane.echo.originsAdded.one": "Added {count} origin reference plane ({names}).",
  "refplane.echo.originsAdded.other": "Added {count} origin reference planes ({names}).",
  "refplane.echo.originsAllPresent": "Origin reference planes (XY, XZ, YZ) already exist.",
  "refplane.echo.removed": "Removed reference plane {name}.",
  "refplane.prompt.action": "Reference plane action",
  "refplane.prompt.name": "Plane name",
  "refplane.prompt.orientation": "Plane orientation",
  "refplane.prompt.offset": "Plane offset <0>",
  "refplane.prompt.bindParam": "Drive offset from numeric parameter (or None)",
  "refplane.prompt.removeWhich": "Reference plane to remove",
  "refplane.validate.action": "Enter Add, Face, Origins, Activate, World, or Remove.",
  "refplane.validate.nameEmpty": "Plane name cannot be empty.",
  "refplane.validate.nameTaken": "A reference plane called \"{name}\" already exists.",
  "refplane.validate.orientation": "Enter XY, XZ, or YZ.",
  "refplane.validate.param": "No numeric parameter called \"{text}\". Type a numeric parameter name or None.",
  "refplane.validate.notFound": "No reference plane called \"{text}\".",
  "refplane.prompt.activateWhich": "Reference plane to activate",
  "refplane.prompt.origin": "Origin coordinates (x,y,z) <0,0,0>",
  "refplane.prompt.normal": "Plane normal vector (nx,ny,nz) <0,0,1>",
  "refplane.validate.vec3": "Enter three numbers formatted as x,y,z.",
  "refplane.validate.zeroNormal": "Plane normal vector cannot be zero length.",
  "refplane.echo.activated": "Activated reference plane {name} as current workplane.",
  "refplane.echo.world": "Reset active workplane to World UCS.",
  "refplane.echo.faceAdded": "Added face-aligned reference plane {name}.",
  "parametersPanel.refPlanes.header": "Reference planes ({n})",
  "parametersPanel.refPlanes.bound": "← {param}",
  "parametersPanel.refPlanes.activate": "Activate",
  "parametersPanel.refPlanes.active": "Active",
  "collabPanel.section.peers": "Active peers ({count})",
  "collabPanel.status.noPeers": "No other peers currently in this room.",
  "collabPanel.status.peersOffline": "Start or join a live share to see connected peers.",
  "collabPanel.peer.selectedCount.one": "{count} selected",
  "collabPanel.peer.selectedCount.other": "{count} selected",
  "collabPanel.section.serverInfo": "Server & cloud status",
  "collabPanel.server.checking": "Checking server capabilities…",
  "collabPanel.server.unreachable": "Server info unavailable",
  "collabPanel.server.version": "Server {version}",
  "collabPanel.server.cloudEnabled": "Cloud tier: {provider}",
  "collabPanel.server.selfHosted": "Self-hosted / Apache-2.0 open core",
  "collabPanel.server.roleMapping": "OIDC role mapping",
  "collabPanel.server.largeBlobs": "Cloud large-blob offload",
  "collabPanel.server.projectHub": "Project Hub & @mentions",
  "collabPanel.button.checkServer": "Check server",
  "lighting.prompt.shadowSoftness": "Shadow softness radius (1–8) <{current}>",
  "lighting.refuse.shadowSoftnessRange": "Shadow softness must be between 1 and 8.",
  "lighting.prompt.bookmark": "Camera bookmark action",
  "lighting.prompt.bookmarkName": "Bookmark name",
  "lighting.validate.bookmarkEmpty": "Bookmark name cannot be empty.",
  "lighting.echo.bookmarkSaved": "Saved camera bookmark \"{name}\".",
  "lighting.echo.bookmarkApplied": "Recalled camera bookmark \"{name}\".",
  "lighting.echo.bookmarkRemoved": "Removed camera bookmark \"{name}\".",
  "lighting.echo.bookmarkMissing": "No camera bookmark named \"{name}\".",
  "lighting.echo.bookmarkNone": "No camera bookmarks saved for this drawing.",
  "lighting.echo.envBg": "Environment background: {state}.",
  "view.render.prompt.style": "Render style",
  "materialsPanel.preview.aria": "Live PBR material preview",
  "amdr.refuse.andMore": "{items} and {count} more",
  "amdr.refuse.problemsList": "{count} problems — {details}.",
  "inquiry.list.header": "{type}  layer {layer}  color {color}  linetype {linetype}  lineweight {lineweight}",
  "inquiry.list.flagOn": "{label} on",
  "inquiry.list.flagOff": "{label} off",
  "version.ago.justNow": "just now",
  "version.ago.minutes": "{count} min ago",
  "version.ago.hours": "{count} h ago",
  "version.ago.days": "{count} d ago",
  "layout.plot.jobSheets": "{name} — {count} sheets",
  "layout.plot.jobSheet": "{name} — {sheet}",
  "transmittal.manifest.title": "Transmittal for: {title}",
  "collabPanel.server.cloudDefault": "Cloud",
  "cmd.settings.gripstyle.title": "Grip Style",
  "cmd.settings.gripwidth.title": "Grip Line Width",
  "settings.gripStyle.label": "Grip style",
  "settings.gripStyle.hint": "Draw selected object grab points as hollow outlines or filled shapes.",
  "settings.gripStyle.opt.hollow": "Hollow",
  "settings.gripStyle.opt.filled": "Filled",
  "settings.gripLineWidthPx.label": "Grip line width",
  "settings.gripLineWidthPx.hint": "Stroke thickness of grip outlines in screen pixels.",
  "gripStyle.prompt.pick": "Grip style <{current}>",
  "gripStyle.set": "Grip style set to {style}.",
  "gripWidth.prompt.pick": "Grip line width (1–4 px) <{current}>",
  "gripWidth.validate.range": "Grip line width must be between 1 and 4 px.",
  "gripWidth.set": "Grip line width set to {width} px.",
  "cmd.layout.papersize.title": "Custom Paper Sizes",
  "settings.sub.paperSizes": "Paper sizes",
  "settings.action.papersize.label": "Custom paper sizes (command line)…",
  "settings.action.papersize.hint": "Add, list, or remove custom paper stocks via PAPERSIZE.",
  "paperSize.prompt.action": "Custom paper sizes",
  "paperSize.prompt.name": "Paper size name",
  "paperSize.prompt.removeName": "Name of custom paper size to remove",
  "paperSize.prompt.width": "Paper width",
  "paperSize.prompt.height": "Paper height",
  "paperSize.prompt.unit": "Unit",
  "paperSize.validate.nameRequired": "Enter a paper size name.",
  "paperSize.validate.builtin": "That name matches a built-in paper size.",
  "paperSize.validate.positiveNumber": "Enter a positive number.",
  "paperSize.echo.none": "No custom paper sizes defined.",
  "paperSize.echo.entry": "{name}: {width} × {height} {unit}",
  "paperSize.echo.added": "Custom paper size '{name}' ({width} × {height} {unit}) added.",
  "paperSize.echo.removed": "Custom paper size '{name}' removed.",
  "paperSize.echo.notFound": "Custom paper size '{name}' not found.",
  "paperSize.unit.in": "in",
  "paperSize.unit.mm": "mm",
  "paperSize.unit.inches": "Inches",
  "paperSize.unit.millimeters": "Millimeters",
  "paperSize.ui.description": "Define custom sheet and plot paper stocks saved with your application settings.",
  "paperSize.ui.namePlaceholder": "e.g. ARCH-D+",
  "paperSize.ui.nameLabel": "Custom paper name",
  "paperSize.ui.widthPlaceholder": "Width",
  "paperSize.ui.widthLabel": "Custom paper width",
  "paperSize.ui.heightPlaceholder": "Height",
  "paperSize.ui.heightLabel": "Custom paper height",
  "paperSize.ui.unitLabel": "Custom paper unit",
  "paperSize.ui.add": "Add paper size",
  "paperSize.ui.remove": "Remove",
  "cmd.settings.materialsFolder.title": "Materials Folder",
  "drawing.materialsFolder.label": "Materials folder",
  "drawing.materialsFolder.hint": "Folder of preset material files (.ammat.json / .json) shown in the Materials panel library.",
  "materialsFolder.dialog.title": "Choose preset materials folder",
  "materialsFolder.echo.current": "Preset materials folder: {folder}",
  "materialsFolder.echo.unset": "No preset materials folder is set.",
  "materialsFolder.echo.set": "Preset materials folder set to {folder}.",
  "materialsPanel.library.heading": "Library",
  "materialsPanel.library.chooseFolder": "Folder…",
  "materialsPanel.library.refresh": "Refresh",
  "materialsPanel.library.unset": "Set a preset materials folder in Settings or click Folder… to load saved materials.",
  "materialsPanel.library.empty": "No .ammat.json or .json material files found in folder.",
  "materialsPanel.library.loading": "Loading material library…",
  "materialsPanel.library.use": "Add",
  "materialsPanel.library.imported": "Material '{name}' added from library.",
  "materialsPanel.library.saved": "Saved material '{name}' to {path}.",
  "materialsPanel.btn.saveToLibrary": "Save to library",
  "materialsPanel.tip.saveToLibrary": "Save this material as a preset file in your materials library folder.",
  "material.menu.saveToLibrary": "Save '{name}' to library",
  "underlaysPanel.drop.unsupported": "Drop a PDF or image file ({extensions}).",
  "xrefsPanel.drop.unsupported": "Drop a supported drawing/reference file ({extensions}).",
  "3d.view3dNavMode.label": "3D navigation widget",
  "3d.view3dNavMode.hint": "Show the preset view list, the 3D ViewCube gizmo, or both in 3D viewports (right-click the control to swap).",
  "3d.navMode.list": "View list",
  "3d.navMode.cube": "3D ViewCube",
  "3d.navMode.both": "Both",
  "view3d.nav.menuLabel": "Navigation control",
  "group.Output.suite": "Redline & Suite",
  "plot.btn.sendRedline": "Send to Redline…",
  "plot.tip.sendRedline": "Publish this sheet or set directly to an Amalgative Redline Plan Room or Huddle.",
  "publishRedline.refuse.noLayouts": "This drawing has no paper-space sheets to publish.",
  "publishRedline.prompt.destination": "Publish to Redline",
  "publishRedline.prompt.planroomCode": "Enter Redline Plan Room code",
  "publishRedline.prompt.huddleCode": "Enter Redline Huddle code",
  "publishRedline.refuse.missingCode": "A Plan Room or Huddle code is required.",
  "publishRedline.prompt.folder": "Plan Room folder path",
  "publishRedline.prompt.share": "Create external share link?",
  "publishRedline.prompt.scope": "Sheets to publish",
  "publishRedline.echo.published.one": "Published {count} PDF to Redline ({target}).",
  "publishRedline.echo.published.other": "Published {count} PDFs to Redline ({target}).",
  "publishRedline.echo.unchanged": "  {name}: unchanged at v{version}.",
  "publishRedline.echo.itemShare": "  {name}: v{version} — share: {url}",
  "publishRedline.echo.item": "  {name}: v{version}.",
  "publishRedline.echo.handoff": "Open in Redline: {url}",
  "publishRedline.refuse.failed": "Could not publish to Redline: {error}",
  "publishRedline.ui.showSection": "Redline destination…",
  "publishRedline.ui.hideSection": "Hide Redline destination",
  "publishRedline.ui.destination": "Redline target",
  "publishRedline.ui.destPlanroom": "Plan Room",
  "publishRedline.ui.destHuddle": "Huddle",
  "publishRedline.ui.code": "Room / Huddle code",
  "publishRedline.ui.shareLabel": "Share link",
  "publishRedline.ui.shareHint": "Generate an external viewer link (/s/token)",
  "publishRedline.ui.sendBtn": "Publish to Redline",
  "pullRedline.prompt.source": "Pull review PDF from",
  "pullRedline.prompt.docId": "Huddle document ID (blank for Sheet-1)",
  "pullRedline.prompt.fileName": "Plan Room file name or ID (blank for latest)",
  "pullRedline.refuse.emptyPlanroom": "Plan Room {code} contains no PDF files.",
  "pullRedline.refuse.failed": "Could not pull PDF from Redline: {error}",
  "pullRedline.prompt.insert": "Specify insertion point for review underlay",
  "pullRedline.echo.attached": "Attached reviewed PDF '{file}' (page {page}) on locked layer {layer}.",
  "importMarkups.prompt.source": "Import markups from",
  "importMarkups.prompt.setId": "Enter Plan Room markup set ID",
  "importMarkups.refuse.failed": "Could not import Redline markups: {error}",
  "importMarkups.prompt.pathOrBrowse": "Enter XFDF or markup JSON path, or",
  "importMarkups.pick.title": "Import Redline Markups (XFDF / JSON)",
  "importMarkups.pick.label": "Redline markup files",
  "importMarkups.echo.empty": "No convertible markups found.",
  "importMarkups.echo.imported.one": "Imported {count} markup entity onto layer {layer}.",
  "importMarkups.echo.imported.other": "Imported {count} markup entities onto layer {layer}.",
  "seqSync.prompt.mode": "Sequence sync mode",
  "seqSync.refuse.invalidMode": "Choose PushTable, PullTable, or PullParams.",
  "seqSync.prompt.roomId": "Enter Sequence room ID",
  "seqSync.prompt.sheetId": "Enter Sequence sheet ID",
  "seqSync.refuse.missingTarget": "Both a Sequence room ID and sheet ID are required.",
  "seqSync.echo.nothingToPush": "No matching rows/columns to push to Sequence.",
  "seqSync.echo.pushed.one": "Pushed {count} cell to Sequence sheet '{sheetId}'.",
  "seqSync.echo.pushed.other": "Pushed {count} cells to Sequence sheet '{sheetId}'.",
  "seqSync.refuse.noSystem": "The current drawing has no parametric system to update.",
  "seqSync.echo.paramsPulled.one": "Updated {count} parameter from Sequence sheet '{sheetId}'.",
  "seqSync.echo.paramsPulled.other": "Updated {count} parameters from Sequence sheet '{sheetId}'.",
  "seqSync.echo.tablePulled": "Inserted linked Sequence table '{sheetId}' ({rows}x{cols}).",
  "seqSync.refuse.failed": "Sequence sync failed: {error}",
  "settings.linkedPlanroomCode.label": "Linked Redline Plan Room",
  "settings.linkedPlanroomCode.hint": "Default Plan Room code used by PUBLISHREDLINE and PULLREDLINE.",
  "settings.linkedPlanroomFolder.label": "Linked Plan Room folder",
  "settings.linkedPlanroomFolder.hint": "Default target folder when publishing sheets to Redline.",
  "settings.linkedSequenceRoomId.label": "Linked Sequence room ID",
  "settings.linkedSequenceRoomId.hint": "Default Sequence room ID synchronized by SEQSYNC and TABLEUPDATE.",
  "settings.linkedSequenceSheetId.label": "Linked Sequence sheet ID",
  "settings.linkedSequenceSheetId.hint": "Default Sequence sheet ID synchronized by SEQSYNC and TABLEUPDATE.",
  "collabPanel.section.linkedSuite": "Linked Project (Redline & Sequence)",
  "collabPanel.label.planroomCode": "Plan Room",
  "collabPanel.placeholder.planroomCode": "Plan Room or Huddle code",
  "collabPanel.label.planroomFolder": "Folder",
  "collabPanel.label.sequenceRoom": "Seq Room",
  "collabPanel.placeholder.sequenceRoom": "Sequence room ID",
  "collabPanel.label.sequenceSheet": "Seq Sheet",
  "collabPanel.placeholder.sequenceSheet": "Sequence sheet ID",
  "collabPanel.button.publishRedline": "Publish to Redline",
  "collabPanel.button.pullRedline": "Pull Review PDF",
  "collabPanel.button.importMarkups": "Import Markups",
  "collabPanel.button.seqSync": "Sync Sequence",
  "collabPanel.button.openRedline": "Open in Redline",
  "settings.showConstraintBadges.label": "Show 2D constraint badges",
  "settings.showConstraintBadges.hint": "Display geometric and parametric dimensional constraint badges directly on 2D geometry.",
  "constraintBar.prompt.on": "2D constraint badges: ON — Enter switches to OFF, or",
  "constraintBar.prompt.off": "2D constraint badges: OFF — Enter switches to ON, or",
  "constraintBar.echo.on": "2D constraint badges on.",
  "constraintBar.echo.off": "2D constraint badges off.",
  "tableUpdate.refuse.failed": "Could not update linked table: {error}",
  "tableUpdate.prompt.csvOrBrowse": "Paste updated CSV rows, or",
  "tableUpdate.pick.title": "Select CSV File for Table Update",
  "tableUpdate.pick.label": "CSV files",
  "tableUpdate.echo.noneUpdated": "No linked tables needed updating.",
  "tableUpdate.echo.updated.one": "Updated {count} schedule table and recalculated formulas.",
  "tableUpdate.echo.updated.other": "Updated {count} schedule tables and recalculated formulas.",
  "3d.lightingPreset.label": "3D lighting & IBL preset",
  "3d.lightingPreset.hint": "Default PBR environment and key/fill lighting preset for 3D viewports.",
  "3d.lighting.draft": "Draft",
  "3d.lighting.studio": "Studio",
  "3d.lighting.daylight": "Daylight",
  "3d.lighting.warm": "Warm",
  "3d.lighting.night": "Night",
  "3d.lighting.overcast": "Overcast",
  "3d.lighting.showroom": "Showroom",
  "3d.autoUpdateAssocViews.label": "Auto-update section & detail views",
  "3d.autoUpdateAssocViews.hint": "Automatically regenerate associative 2D projection, section, and detail views when 3D solids change.",
  "view3d.aria.lightingPreset": "3D lighting and IBL preset",
  "view3d.tip.lightingPreset": "Switch PBR lighting and IBL environment preset",
  "viewsPanel.btn.saveNew": "+ Save View",
  "viewsPanel.tip.saveNew": "Save the current 2D or 3D camera, visual style, and lighting as a named bookmark.",
  "viewsPanel.aria.saveName": "Saved view name",
  "viewsPanel.placeholder.saveName": "View name…",
  "viewsPanel.btn.saveConfirm": "Save",
  "viewsPanel.aria.update": "Update view {name} to current camera",
  "viewsPanel.tip.update": "Overwrite {name} with the current camera and style",
  "assocView.echo.none": "No associative 2D views to update.",
  "assocView.echo.updated.one": "Updated {count} associative 2D view.",
  "assocView.echo.updated.other": "Updated {count} associative 2D views.",
  "cmd.draw3d.viewupdate.title": "Update Associative Views",
  "cmd.annotate.tableupdate.title": "Update Linked Tables",
  "cmd.settings.constraintbadges.title": "Constraint Badges",
  "cmd.layout.publishRedline.title": "Publish to Redline",
  "cmd.underlay.pullRedline.title": "Pull Redline Review PDF",
  "cmd.underlay.importMarkups.title": "Import Redline Markups",
  "cmd.annotate.seqsync.title": "Sequence Sync",
  "publishRedline.ui.folderPlaceholder": "Issued",
  "publishRedline.note.default": "Published from Amalgative Draft",
  "publishRedline.refuse.httpStatus": "Redline request failed ({status})",
  "seqSync.refuse.httpStatus": "Sequence MCP failed ({status})",
  "views.defaultName": "View {n}",
  "cmd.settings.langpack.title": "Language Pack",
  "settings.action.langpack.label": "Language packs…",
  "settings.action.langpack.hint": "Export a CSV template, load a community or custom CSV/JSON translation pack, or revert to built-in strings.",
  "langPack.prompt.action": "Language pack for {language}",
  "langPack.echo.exported": "Exported translation template for {language} ({count} keys) to {path}.",
  "langPack.echo.imported": "Loaded {accepted} translations for {language} from {path}.",
  "langPack.echo.importProblems": "Rejected {count} invalid entries in {path}; first problem on {key}: {detail}",
  "langPack.echo.importEmpty": "No translations found to load in {path}.",
  "langPack.echo.cleared": "Cleared custom language pack for {language}.",
  "langPack.echo.noneStored": "No custom language pack stored for {language}.",
  "langPack.echo.statusActive.one": "Custom language pack active for {language}: {count} overridden key.",
  "langPack.echo.statusActive.other": "Custom language pack active for {language}: {count} overridden keys.",
  "langPack.refuse.read": "Could not read language pack file: {detail}",
  "cmd.cam.gcodeout.title": "G-Code Export",
  "fileDialog.format.camGcode": "CAM G-code (.nc)",
  "gcode.prompt.cutDepth": "Total cut depth <{size}>",
  "gcode.prompt.stepDown": "Depth per pass <{size}>",
  "gcode.prompt.feedRate": "Cut feed rate <{rate}>",
  "gcode.prompt.tabs": "Holding tabs per outer contour, 0 for none <{count}>",
  "gcode.validate.positive": "Enter a positive number.",
  "gcode.validate.tabs": "Enter a whole number 0 or greater.",
  "gcode.passes.one": "{count} pass",
  "gcode.passes.other": "{count} passes",
  "gcode.tabs.one": "{count} tab",
  "gcode.tabs.other": "{count} tabs",
  "gcode.echo.written": "Wrote G-code to {path}: {passes}, {tabs}, {lines} lines.",
  "gcode.echo.unitAssumed": "Drawing is unitless — G-code written in millimeters (G21).",
  "convert.skp.zipWrapped": "SKP 2021+ ZIP archive ({version}, {entries} stored entries). Export as .3dm, .obj, .stl, .glb, or .dxf to import 3D geometry.",
  "publishRedline.ui.revision": "Revision v{rev}",
  "collabPanel.sync.linked": "Linked: {target}",
  "collabPanel.sync.unlinked": "No Plan Room or Sequence sheet linked yet.",
  "settings.sub.language": "Language",
  "interface.defaultUnitSystem.label": "Default drawing units",
  "interface.defaultUnitSystem.hint": "Auto uses Architectural inches for US English and Metric millimeters for every other language.",
  "settings.unitSystem.auto": "Auto (Metric outside US)",
  "settings.unitSystem.imperial": "Imperial (Architectural, in)",
  "settings.unitSystem.metric": "Metric (Decimal, mm)",
  "cmd.settings.unitsystem.title": "Unit System",
  "unitSystem.prompt.which": "Default unit system ({current} -> {resolved})",
  "unitSystem.echo.set": "Default drawing units: {pref} ({resolved}).",
  "cmd.settings.setup.title": "First-Run Setup",
  "settings.action.setup.label": "First-run setup…",
  "settings.action.setup.hint": "Open the welcome picker to configure language, units, theme, and command surface defaults.",
  "firstBoot.title": "Welcome to Amalgative Draft",
  "firstBoot.subtitle": "Choose your preferred language and initial workspace defaults. You can change any of these later in Settings.",
  "firstBoot.unitsResolved.imperial": "New drawings start in Imperial (Architectural, inches).",
  "firstBoot.unitsResolved.metric": "New drawings start in Metric (Decimal, millimeters).",
  "firstBoot.surface.label": "Command surface",
  "firstBoot.surface.ribbon": "Ribbon",
  "firstBoot.surface.toolbars": "Toolbars",
  "firstBoot.surface.both": "Ribbon & Toolbars",
  "firstBoot.btn.skip": "Use defaults",
  "firstBoot.btn.start": "Start Drafting",
  "firstBoot.echo.opened": "Opened First-Run Setup.",
  "settings.langPack.title": "Language packs & custom overlays",
  "settings.langPack.hint": "Inspect built-in language coverage, export a translation template (CSV), or load and clear custom JSON or CSV packs.",
  "settings.langPack.targetLabel": "Target language",
  "settings.langPack.statusBuiltIn": "Built-in coverage: {translated}/{total} ({pct}%)",
  "settings.langPack.statusCustom.one": "{count} custom override active",
  "settings.langPack.statusCustom.other": "{count} custom overrides active",
  "settings.langPack.statusNoCustom": "No custom overrides loaded",
  "settings.langPack.exportCsv": "Export CSV",
  "settings.langPack.importPack": "Import CSV/JSON",
  "settings.langPack.clearCustom": "Clear overrides",
  "settings.langPack.feedback.exported": "Exported {count} entries to {path}.",
  "settings.langPack.feedback.imported": "Applied {accepted} custom overrides from {path}.",
  "settings.langPack.feedback.cleared": "Cleared custom overrides for {language}.",
  "settings.langPack.feedback.failed": "Language pack operation failed: {detail}",
  "cmd.cam.pocketout.title": "Pocket G-Code Export",
  "cmd.cam.preview.title": "CAM Toolpath Preview",
  "cam.pocket.prompt.toolDiameter": "Specify tool diameter <{size}>",
  "cam.pocket.validate.diameter": "Tool diameter must be positive.",
  "cam.pocket.prompt.stepover": "Specify stepover percentage (10-95) <{pct}>",
  "cam.pocket.validate.stepover": "Stepover must be between 10 and 95 percent.",
  "cam.pocket.prompt.direction": "Specify pocket cut direction <{dir}>",
  "cam.pocket.kw.insideOut": "Inside-out",
  "cam.pocket.kw.outsideIn": "Outside-in",
  "cam.pocket.refuse.empty": "No closed pocket contours fit the tool diameter and clearance constraints.",
  "cam.pocket.echo.skippedOpen.one": "Skipped {count} open contour (pockets require closed boundaries).",
  "cam.pocket.echo.skippedOpen.other": "Skipped {count} open contours (pockets require closed boundaries).",
  "cam.pocket.echo.written": "Wrote pocket G-code to {path}: {rings}, {passes}, {lines} lines.",
  "cam.pocket.rings.one": "{count} ring",
  "cam.pocket.rings.other": "{count} rings",
  "cam.preview.prompt.mode": "Specify toolpath preview mode <{mode}>",
  "cam.preview.kw.profile": "Profile",
  "cam.preview.kw.pocket": "Pocket",
  "cam.preview.kw.clear": "Clear",
  "cam.preview.echo.cleared": "CAM toolpath preview cleared.",
  "cam.preview.echo.shown": "CAM preview: {paths}, {rapids} rapid moves.",
  "cam.preview.paths.one": "{count} cutting path",
  "cam.preview.paths.other": "{count} cutting paths",
  "collabPanel.section.suiteActivity": "Suite activity",
  "suiteActivity.empty": "No Redline or Sequence suite activity recorded yet.",
  "suiteActivity.allRead": "All caught up",
  "suiteActivity.markRead": "Mark all read",
  "suiteActivity.clear": "Clear",
  "suiteActivity.unread.one": "{count} unread",
  "suiteActivity.unread.other": "{count} unread",
  "seqSync.preview.paramHeader": "Parameter sync preview for {sheetId}: {added} unmatched, {changed} would change, {unchanged} unchanged.",
  "seqSync.preview.paramLine": "  {name}: {current} -> {next}",
  "seqSync.preview.tableHeader": "Table sync preview for {sheetId}: {added} added rows, {changed} changed cells, {unchanged} unchanged cells.",
  "seqSync.preview.noTableOrSystem": "Select a linked table or open a drawing with system parameters to preview changes.",
  "cmd.cam.drillout.title": "Drill G-Code Export",
  "cmd.settings.campost.title": "CAM Post-Processor",
  "cmd.settings.camtool.title": "CAM Tool Library",
  "cam.drill.prompt.select": "Select circles or points to drill",
  "cam.drill.refuse.empty": "No valid circles or point entities selected for drilling.",
  "cam.drill.prompt.peckDepth": "Specify peck depth (0 for single-pass) <{size}>",
  "cam.drill.validate.peck": "Peck depth must be 0 or greater.",
  "cam.drill.holes.one": "{count} hole",
  "cam.drill.holes.other": "{count} holes",
  "cam.drill.echo.written": "Exported drill G-code ({post}): {holes} ({lines} lines) to {path}",
  "cam.preview.kw.drill": "Drill",
  "cam.post.prompt.select": "Select CAM post-processor <{current}>",
  "cam.post.refuse.unknown": "Unknown G-code post-processor. Choose GRBL, LinuxCNC, Mach3, FANUC, or Laser.",
  "cam.post.echo.set": "CAM post-processor set to {name} (.{ext}).",
  "cam.tools.prompt.action": "CAM tool library option",
  "cam.tools.prompt.name": "Tool preset name",
  "cam.tools.echo.count.one": "{count} CAM tool preset configured:",
  "cam.tools.echo.count.other": "{count} CAM tool presets configured:",
  "cam.tools.echo.item": "  {name}: diameter {dia}, stepover {stepover}%, feed {feed}",
  "cam.tools.echo.reset": "CAM tool library reset to defaults.",
  "cam.tools.refuse.notFound": "No CAM tool preset matching \"{name}\" was found.",
  "cam.tools.echo.removed": "Removed CAM tool preset \"{name}\".",
  "cam.tools.echo.saved": "Saved CAM tool preset \"{name}\" ({dia}).",
  "cam.tools.validate.name": "Enter a cutter name.",
  "cam.tools.ui.title": "Tool library",
  "cam.tools.ui.reset": "Reset defaults",
  "cam.tools.ui.hint": "Reusable end-mill, V-bit, drill, and laser presets for POCKETOUT and DRILLOUT.",
  "cam.tools.ui.namePlaceholder": "6 mm 2F Flat",
  "cam.tools.ui.nameLabel": "Tool name",
  "cam.tools.ui.diaLabel": "Diameter",
  "cam.tools.ui.feedLabel": "Feed rate",
  "cam.tools.ui.add": "Add",
  "cam.tools.ui.remove": "Remove",
  "cam.tools.ui.empty": "No custom tool presets defined.",
  "settings.sub.cam": "CAM",
  "drawing.camPost.label": "G-code post-processor",
  "drawing.camPost.hint": "Controller dialect (GRBL, LinuxCNC, Mach3, FANUC ISO, or Laser/Plasma) used by CAM G-code exports.",
  "settings.action.camtool.label": "CAM tool library (command line)…",
  "settings.action.camtool.hint": "List, add, remove, or reset reusable cutter presets via CAMTOOL.",
  "suiteActivity.collab.pushHeading": "Room sync ({branch})",
  "suiteActivity.collab.pushDetail.one": "{count} peer delta merged into {branch} ({room})",
  "suiteActivity.collab.pushDetail.other": "{count} peer deltas merged into {branch} ({room})",
  "suiteActivity.collab.branchHeading": "Branch {branch}",
  "suiteActivity.collab.branchDetail": "{author} created {branch} from {from}",
  "suiteActivity.collab.peerFallback": "Peer",
  "suiteActivity.collab.mentionHeading": "Mention from {from}",
  "collabPanel.seqPreview.button": "Preview Sync",
  "collabPanel.seqPreview.loading": "Checking…",
  "collabPanel.seqPreview.heading": "Preview: {sheet}",
  "collabPanel.seqPreview.dismiss": "Dismiss",
  "collabPanel.seqPreview.tableSummary": "Table: {addedRows} added rows, {changedCells} changed cells, {unchangedCells} unchanged",
  "collabPanel.seqPreview.paramSummary": "Parameters: {changed} changed, {unchanged} unchanged, {unmatched} unmatched",
  "collabPanel.seqPreview.paramLine": "{name}: {current} -> {next}",
  "ifcBrowser.prompt.selectQuery": "Storey, class, or element query to select",
  "ifcBrowser.prompt.isolateQuery": "Storey, class, or element query to isolate",
  "ifcBrowser.echo.selected.one": "Selected {count} IFC entity matching \"{query}\".",
  "ifcBrowser.echo.selected.other": "Selected {count} IFC entities matching \"{query}\".",
  "ifcBrowser.echo.isolated.one": "Isolated {count} IFC entity matching \"{query}\".",
  "ifcBrowser.echo.isolated.other": "Isolated {count} IFC entities matching \"{query}\".",
  "ifcBrowser.echo.reset.one": "Restored visibility for {count} entity.",
  "ifcBrowser.echo.reset.other": "Restored visibility for {count} entities.",
  "view.render.echo.noBookmarks": "No camera bookmarks saved in this drawing for batch rendering.",
  "view.render.echo.batchSaved.one": "Rendered {count} bookmarked view ({width}×{height}) to PNG.",
  "view.render.echo.batchSaved.other": "Rendered {count} bookmarked views ({width}×{height}) to PNG.",
  "dwgExport.degraded.tableExploded.one": "{count} table was exploded to lines and text in the DWG — edits will not reflow the grid",
  "dwgExport.degraded.tableExploded.other": "{count} tables were exploded to lines and text in the DWG — edits will not reflow the grid",
  "dwgExport.degraded.dimensionLeader.one": "{count} leader was written as lines, arrowhead, and text in the DWG",
  "dwgExport.degraded.dimensionLeader.other": "{count} leaders were written as lines, arrowheads, and text in the DWG",
  "dwgExport.degraded.dimensionExploded.one":
    "{count} dimension (arc length, jogged radius, center mark, or center line) was exported as lines, arcs, and text",
  "dwgExport.degraded.dimensionExploded.other":
    "{count} dimensions (arc lengths, jogged radii, center marks, or center lines) were exported as lines, arcs, and text",
  "toolbar.name.cam": "CAM toolbar",
  "group.CAM.toolpaths": "Toolpaths",
  "group.CAM.prepnesting": "Prep & Nesting",
  "workspace.mode.drafting": "2D Drafting",
  "workspace.mode.drafting.short": "2D",
  "workspace.mode.drafting.desc": "Plans, sections, dimensions, and 2D construction documentation (.amdr).",
  "workspace.mode.modeling3d": "3D & Parametric",
  "workspace.mode.modeling3d.short": "3D",
  "workspace.mode.modeling3d.desc": "Solids, NURBS surfaces, constraints, and parametric node graphs (.amdr).",
  "workspace.mode.bim": "Architecture / BIM",
  "workspace.mode.bim.short": "BIM",
  "workspace.mode.bim.desc": "Parametric building models, levels, walls, schedules, and IFC (.ambd).",
  "workspace.mode.cam": "CAM & Fabrication",
  "workspace.mode.cam.short": "CAM",
  "workspace.mode.cam.desc": "Profile checks, nesting, pockets, drilling, SVG, and G-code (.amdr).",
  "workspace.mode.sheets": "Sheets & Publishing",
  "workspace.mode.sheets.short": "Sheets",
  "workspace.mode.sheets.desc": "Layouts, titleblocks, sheet sets, PDF plots, and Redline publishing.",
  "workspace.mode.render": "Visualization & Render",
  "workspace.mode.render.short": "Render",
  "workspace.mode.render.desc": "3D lighting, materials, camera views, and rendered turntable output.",
  "workspace.mode.incompatible": "Not available for .{ext} documents",
  "start.workflowsHeading": "Start a workflow",
  "start.comingSoon": "Next milestone",
  "start.newFormat": "Creates .{ext}",
  "shell.aria.workspaceModes": "Workflow modes",
  "ribbon.menu.showAllTabs": "Show all workspace tabs",
  "interface.showAllRibbonTabs.label": "All workspace tabs",
  "interface.showAllRibbonTabs.hint": "Show every ribbon tab at once instead of filtering tabs to the active workflow mode.",
  "cmd.view.workspacemode.title": "Workflow Mode",
  "menuItem.view.workspacemode": "Workflow Mode…",
  "workmode.prompt.pick": "Workflow mode ({modes})",
  "workmode.echo.changed": "Workflow mode: {name}.",
  "workmode.refuse.unknown": "Unknown workflow mode \"{name}\".",
  "workmode.refuse.unavailable": "{name} is not available yet.",
  "workmode.refuse.incompatible": "{name} does not apply to .{ext} documents.",
  // ⚠ Command TITLES are not in the catalogue yet — no command is migrated, and
  // a key with no consumer is a second place to be wrong. They arrive with the
  // slice that migrates commands.
  "cmd.file.newBim.title": "New Building Model",
  "fileDialog.format.ambd": "Amalgative Building Model (.ambd)",
  "bim.tab.label": "{label} (BIM)",
  "bim.sidebar.aria": "BIM Workspace",
  "bim.tab.views": "Views",
  "bim.tab.inspector": "Inspector",
  "bim.tab.issues": "Issues",
  "bim.tab.schedule4d": "4D Schedule",
  "bim.inspector.heading": "BIM Element",
  "bim.inspector.empty": "Select a BIM element to inspect its properties.",
  "bim.inspector.count": "Count",
  "bim.inspector.category": "Category",
  "bim.inspector.type": "Element Type",
  "bim.inspector.level": "Level",
  "bim.inspector.detach": "Detach from BIM element",
  "bim.issues.none": "No open BIM issues.",
  "bim.issues.mute": "Mute",
  "bim.issues.unmute": "Unmute",
  "bim.views.heading": "Views",
  "bim.views.newPlan": "+ Plan View",
  "bim.views.new3d": "+ 3D View",
  "bim.sheets.heading": "Sheets",
  "bim.sheets.none": "No BIM sheets yet.",
  "bim.schedule4d.import": "Import .amsts Schedule…",
  "bim.schedule4d.empty": "Load a Sequence schedule status (.amsts) file to scrub 4D progress.",
  "bim.schedule4d.colourUnknown": "Color unscheduled elements",
  "bim.schedule4d.clear": "Clear Schedule",
  "bim.echo.newModel": "New BIM building model ready.",
  "bim.echo.levelCreated": "Level \"{name}\" at {elevation} (above: {above}).",
  "bim.echo.gridCreated": "Grid line {name} created.",
  "bim.echo.wallsDrawn.one": "{count} wall drawn.",
  "bim.echo.wallsDrawn.other": "{count} walls drawn.",
  "bim.echo.typeCreated": "Wall type \"{name}\" created.",
  "bim.echo.elementPlaced": "{name} placed.",
  "bim.echo.flipped.one": "{count} opening flipped.",
  "bim.echo.flipped.other": "{count} openings flipped.",
  "bim.echo.joinChanged": "Wall join set to {style}.",
  "bim.echo.viewCreated": "BIM view \"{name}\" created.",
  "bim.echo.sheetCreated": "BIM sheet {number} created.",
  "bim.echo.viewPlaced": "Placed \"{view}\" on sheet {sheet}.",
  "bim.echo.publishedPreview": "Sheet {number} plotted ({kb} KB).",
  "bim.echo.publishedSaved": "Sheet {number} published to {path}.",
  "bim.echo.phaseCreated": "Phase \"{name}\" added.",
  "bim.echo.demolished.one": "Marked {count} element demolished in {phase}.",
  "bim.echo.demolished.other": "Marked {count} elements demolished in {phase}.",
  "bim.echo.takeoffSummary": "Quantity takeoff: {count} links ({bytes} bytes).",
  "bim.echo.elementsErased.one": "{count} BIM element erased.",
  "bim.echo.elementsErased.other": "{count} BIM elements erased.",
  "bim.prompt.levelName": "Level name",
  "bim.prompt.elevation": "Level elevation",
  "bim.prompt.startPoint": "Start point",
  "bim.prompt.endPoint": "End point",
  "bim.prompt.wallStart": "Wall start point",
  "bim.prompt.nextPoint": "Next point",
  "bim.prompt.nextPointFinish": "Next point (Enter when done)",
  "bim.prompt.typeName": "Wall type name",
  "bim.prompt.thickness": "Wall thickness",
  "bim.prompt.pickHostWall": "Pick a point on a host wall",
  "bim.prompt.pickJunction": "Pick near a wall junction",
  "bim.prompt.roomPoint": "Pick room interior point",
  "bim.prompt.roomName": "Room name",
  "bim.prompt.height": "Mass height",
  "bim.prompt.columnPoint": "Pick column placement point",
  "bim.prompt.viewName": "View name",
  "bim.prompt.sheetNumber": "Sheet number",
  "bim.prompt.phaseName": "Phase name",
  "bim.refuse.notBimDocument": "This command requires a BIM building model (.ambd) — start one with {command}.",
  "bim.refuse.saveNeedsAmbd": "\"{path}\" does not use .{extension} for a BIM model.",
  "bim.refuse.drawingIsNotBim": "This drawing is not a BIM model — use {command} to create one instead of saving to \"{path}\".",
  "bim.refuse.noLevel": "No level exists yet — run {command} first.",
  "bim.refuse.emptyName": "Name cannot be empty.",
  "bim.refuse.duplicateLevel": "A level named \"{name}\" already exists.",
  "bim.refuse.zeroLength": "Two distinct points are required.",
  "bim.refuse.noHostWall": "Draw a wall first before placing an opening.",
  "bim.refuse.noJunction": "No wall junction found near that point.",
  "bim.refuse.needSheetAndView": "Create at least one sheet and one view first.",
  "bim.refuse.noSheet": "No BIM sheet exists yet — run {command} first.",
  "bim.refuse.publishFailed": "Could not plot BIM sheet.",
  "bim.refuse.noPhase": "No construction phase exists yet.",
  "bim.infer.onFace": "on wall face",
  "bim.infer.extension": "extension of wall",
  "bim.infer.alignedToEnd": "aligned to wall end",
  "bim.schedule.total": "Total",
  "bim.plural.openErrors.one": "{count} open error",
  "bim.plural.openErrors.other": "{count} open errors",
  "bim.plural.hostedCount.one": "{count} {category}",
  "bim.plural.hostedCount.other": "{count} {category}s",
  "bim.echo.typeInstancesUpdated.one": "\"{name}\" changed — {count} instance updated.",
  "bim.echo.typeInstancesUpdated.other": "\"{name}\" changed — {count} instances updated.",
  "bim.refuse.massFaceCount.one": "Mass \"{id}\" has {count} face, so there is no face {index}.",
  "bim.refuse.massFaceCount.other": "Mass \"{id}\" has {count} faces, so there is no face {index}.",
  "bim.refuse.columnMissingGrids.one": "Column {id} stands on grid {grids}, which no longer exists. A structural column is hosted at a grid intersection, so it has nowhere to be.",
  "bim.refuse.columnMissingGrids.other": "Column {id} stands on grids {grids}, which no longer exist. A structural column is hosted at a grid intersection, so it has nowhere to be.",
  "bim.publish.lostThings.one": "Publishing sheet {sheet} lost {count} thing: {items}",
  "bim.publish.lostThings.other": "Publishing sheet {sheet} lost {count} things: {items}",
  "bim.plural.sheets.one": "{count} sheet",
  "bim.plural.sheets.other": "{count} sheets",
  "bim.publish.scheduleOverflow.one": "Sheet {sheet}: \"{view}\" has {count} more line than the {sheets} it is placed on can hold — place it again to spill onto more sheets",
  "bim.publish.scheduleOverflow.other": "Sheet {sheet}: \"{view}\" has {count} more lines than the {sheets} it is placed on can hold — place it again to spill onto more sheets",
  "toolbar.name.bim": "BIM toolbar",
  "group.BIM.datum": "Datum",
  "group.BIM.wallsopenings": "Walls & Openings",
  "group.BIM.floorsroofs": "Floors & Roofs",
  "group.BIM.circulationmassing": "Circulation & Massing",
  "group.BIM.structure": "Structure",
  "group.BIM.viewscallouts": "Views & Callouts",
  "group.BIM.sheetstags": "Sheets & Tags",
  "group.BIM.phasingcoordination": "Phasing & Coordination",
  "group.BIM.ifcexchange": "IFC Exchange",
  "ribbon.bimSub.aria": "BIM ribbon categories",
  "ribbon.bimSub.build": "Build",
  "ribbon.bimSub.spacesStructure": "Spaces & Structure",
  "ribbon.bimSub.documentation": "Documentation",
  "ribbon.bimSub.coordSpecs": "Coord & Specs",
  "ribbon.bimSub.allMenus": "All Menus",
  "cmd.bim.level.title": "BIM Level",
  "cmd.bim.grid.title": "Structural Grid",
  "cmd.bim.wall.title": "Wall",
  "cmd.bim.wallType.title": "Wall Type",
  "cmd.bim.door.title": "Door",
  "cmd.bim.window.title": "Window",
  "cmd.bim.opening.title": "Wall Opening",
  "cmd.bim.flip.title": "Flip Swing",
  "cmd.bim.join.title": "Wall Join",
  "cmd.bim.floor.title": "Floor",
  "cmd.bim.roof.title": "Roof",
  "cmd.bim.ceiling.title": "Ceiling",
  "cmd.bim.room.title": "Room",
  "cmd.bim.stair.title": "Stair",
  "cmd.bim.ramp.title": "Ramp",
  "cmd.bim.railing.title": "Railing",
  "cmd.bim.curtainWall.title": "Curtain Wall",
  "cmd.bim.mass.title": "Mass",
  "cmd.bim.column.title": "Structural Column",
  "cmd.bim.beam.title": "Structural Beam",
  "cmd.bim.brace.title": "Structural Brace",
  "cmd.bim.foundation.title": "Foundation",
  "cmd.bim.beamSystem.title": "Beam System",
  "cmd.bim.structural.title": "Toggle Structural",
  "cmd.bim.view.title": "BIM View",
  "cmd.bim.sheet.title": "BIM Sheet",
  "cmd.bim.place.title": "Place View on Sheet",
  "cmd.bim.publish.title": "Publish BIM Sheets",
  "cmd.bim.phase.title": "BIM Phase",
  "cmd.bim.demolish.title": "Demolish Elements",
  "cmd.bim.takeoff.title": "Quantity Takeoff",
  "bim.prompt.braceStart": "Specify brace start point:",
  "bim.prompt.braceEnd": "Specify brace end point:",
  "bim.prompt.foundationKind": "Foundation kind [Pad/Strip/Slab] <Pad>:",
  "bim.prompt.beamSpacing": "Specify joist spacing:",
  "bim.echo.structuralToggled.one": "Toggled structural flag on {count} element.",
  "bim.echo.structuralToggled.other": "Toggled structural flag on {count} elements.",
  "bim.refuse.noStructuralTarget": "Select at least one wall, floor, or roof element to toggle its structural flag.",
  "cmd.bim.section.title": "BIM Section",
  "cmd.bim.elevation.title": "BIM Elevation",
  "cmd.bim.clash.title": "Clash Check",
  "cmd.bim.ifcOut.title": "Export IFC4",
  "cmd.bim.ifcIn.title": "Import IFC",
  "cmd.bim.dwgSheet.title": "Export Sheet DWG",
  "bim.views.newSection": "+ Section",
  "bim.views.newElevation": "+ Elevation",
  "bim.issues.clashCheck": "Run Clash Check",
  "bim.issues.clearClashes": "Clear",
  "bim.issues.clashesHeading": "Clashes",
  "bim.refuse.ifcExportEmpty": "No BIM elements with 3D geometry could be exported to IFC4.",
  "bim.dialog.ifcFormat": "IFC Building Model",
  "bim.dialog.exportIfc": "Export IFC4 Building Model",
  "bim.dialog.importIfc": "Import IFC Building Model",
  "bim.dialog.exportSheetCad": "Export BIM Sheet to DWG/DXF",
  "bim.echo.ifcExported.one": "Exported {count} BIM element to IFC4: {path}",
  "bim.echo.ifcExported.other": "Exported {count} BIM elements to IFC4: {path}",
  "bim.echo.ifcImported.one": "Imported {count} BIM element from {schema}.",
  "bim.echo.ifcImported.other": "Imported {count} BIM elements from {schema}.",
  "bim.prompt.sectionStart": "Specify section line start point:",
  "bim.prompt.sectionEnd": "Specify section line end point:",
  "bim.prompt.elevationDir": "Elevation direction [North/South/East/West] <South>:",
  "bim.echo.clashesFound.one": "Clash check complete: {count} clash found.",
  "bim.echo.clashesFound.other": "Clash check complete: {count} clashes found.",
  "bim.prompt.sheetCadFormat": "Export format [DWG/DXF] <DWG>:",
  "bim.echo.sheetCadSaved": "Exported sheet {number} ({format}) to {path}",
  "bim.ifc.lossNoSolid": "Element {id} ({category}) had no exportable 3D solid for IFC4.",
  "bim.ifc.lossNoHost": "Opening {id} ({category}) could not resolve host wall for IFC4.",
  "bim.ifc.refuseZip": "Archive could not be extracted ({reason}).",
  "bim.ifc.refuseInvalid": "Invalid IFC STEP payload.",
  "bim.ifc.lossNoImportSolid": "IFC {ifcType} \"{name}\" had no 3D solid to import.",
  "bim.ifc.lossDetached.one": "{count} unmapped IFC geometry entity imported as authored CAD geometry.",
  "bim.ifc.lossDetached.other": "{count} unmapped IFC geometry entities imported as authored CAD geometry.",
  "bim.ifc.lossElementRefused": "IFC {ifcType} \"{name}\": {reason}",
  "bim.view.defaultElevationName": "{dir} Elevation {n}",
  "bim.clash.summary": "{catA} ({idA}) clashes with {catB} ({idB}) — {volume} cm³",
  "bim.refuse.sheetDwgFailed": "Sheet {number} could not be written to DWG.",
  "bim.section.levelLabel": "{name} ({elevation} mm)",
  "cmd.bim.specInit.title": "Init Project Spec",
  "cmd.bim.specAssign.title": "Assign Spec Item",
  "cmd.bim.keynote.title": "BIM Keynote",
  "cmd.bim.specAudit.title": "Spec Audit",
  "cmd.bim.specOut.title": "Export Spec (.amspec)",
  "cmd.bim.specIn.title": "Import Spec (.amspec)",
  "cmd.bim.specPdf.title": "Export Spec Manual PDF",
  "group.BIM.specs": "Specs",
  "bim.tab.specs": "Specs",
  "bim.tab.schedules": "Schedules",
  "bim.schedule.category.doors": "Doors",
  "bim.schedule.category.windows": "Windows",
  "bim.schedule.category.rooms": "Rooms",
  "bim.schedule.category.walls": "Walls",
  "bim.schedule.category.structure": "Columns & Beams",
  "bim.schedule.itemize": "Itemize every instance",
  "bim.schedule.placeOnDrawing": "Place on Drawing",
  "bim.schedule.exportCsv": "Export CSV",
  "bim.schedule.empty": "No elements in this category.",
  "bim.schedule.placed": "Placed schedule table on drawing.",
  "bim.schedule.col.area": "Area",
  "titleblock.button": "Titleblock…",
  "titleblock.modalTitle": "Titleblock Template Editor",
  "titleblock.layout": "Template Layout",
  "titleblock.layout.right": "Right Strip",
  "titleblock.layout.bottom": "Bottom Strip",
  "titleblock.projectName": "Project Name",
  "titleblock.projectNumber": "Project Number",
  "titleblock.sheetNumber": "Sheet Number",
  "titleblock.sheetTitle": "Sheet Title",
  "titleblock.clientName": "Client",
  "titleblock.scale": "Scale",
  "titleblock.drawnBy": "Drawn By",
  "titleblock.issueDate": "Issue Date",
  "titleblock.apply": "Apply to Sheet",
  "titleblock.cancel": "Cancel",
  "titleblock.applied": "Updated sheet titleblock.",
  "bim.inspector.spec": "Spec Section",
  "bim.inspector.specNone": "Unassigned",
  "bim.issues.specAudit": "Audit Specs",
  "bim.issues.specHeading": "Specification Audit",
  "bim.refuse.noActiveView": "No active BIM view is set. Create or switch to a BIM view first.",
  "bim.spec.takeoffCsvHeader": "Division,Code,Title,Quantity,Length (m),Area (m2),Volume (m3)",
  "bim.spec.audit.orphanedType": "Element type \"{typeName}\" references missing or inactive spec item \"{specId}\".",
  "bim.spec.audit.orphanedLayer": "Layer \"{material}\" on \"{typeName}\" references missing or inactive spec item \"{specId}\".",
  "bim.spec.audit.unassignedType": "Element type \"{typeName}\" ({count} placed) has no linked specification section.",
  "bim.spec.audit.unassignedMaterial": "Material \"{material}\" has no linked specification section.",
  "bim.spec.audit.unusedSpec": "Spec section {code} ({title}) is active in the manual but unused in the model.",
  "bim.spec.refuse.invalidJson": "Specification file is not valid JSON.",
  "bim.spec.refuse.invalidFormat": "File does not match the .amspec v1 schema.",
  "bim.spec.refuse.noSpec": "No project specification is loaded. Run {command} to seed or import an .amspec file.",
  "bim.spec.refuse.noSelection": "Select at least one BIM element first.",
  "bim.spec.refuse.codeNotFound": "Specification section \"{code}\" was not found in this project.",
  "bim.spec.prompt.codeToAssign": "Enter specification code or ID to assign (leave blank to clear):",
  "bim.spec.prompt.exportKind": "Export kind [AMSPEC/Manifest/TakeoffCSV] <AMSPEC>:",
  "bim.spec.echo.alreadySeeded.one": "Project specification already contains {count} section.",
  "bim.spec.echo.alreadySeeded.other": "Project specification already contains {count} sections.",
  "bim.spec.echo.seeded.one": "Seeded starter CSI specification with {count} section.",
  "bim.spec.echo.seeded.other": "Seeded starter CSI specification with {count} sections.",
  "bim.spec.echo.assigned": "Assigned specification {code} ({title}) to selected element type.",
  "bim.spec.echo.cleared": "Cleared specification assignment from selected element type.",
  "bim.spec.echo.keynotesPlaced.one": "Placed {count} live keynote tag in the active view.",
  "bim.spec.echo.keynotesPlaced.other": "Placed {count} live keynote tags in the active view.",
  "bim.spec.echo.auditComplete.one": "Specification audit complete: {count} finding.",
  "bim.spec.echo.auditComplete.other": "Specification audit complete: {count} findings.",
  "bim.spec.echo.exported": "Saved specification output to {path}",
  "bim.spec.echo.imported.one": "Imported project specification with {count} section.",
  "bim.spec.echo.imported.other": "Imported project specification with {count} sections.",
  "bim.spec.dialog.amspecFormat": "Amalgative Project Spec (.amspec)",
  "bim.spec.dialog.manifestFormat": "Amalgative Spec Manifest (.json)",
  "bim.spec.dialog.csvFormat": "Comma-Separated Values (.csv)",
  "bim.spec.dialog.exportAmspec": "Export Project Specification (.amspec)",
  "bim.spec.dialog.importAmspec": "Import Project Specification (.amspec)",
  "bim.spec.dialog.exportManifest": "Export BIM Spec Manifest",
  "bim.spec.dialog.exportCsv": "Export CSI Spec Quantity Takeoff (CSV)",
  "bim.spec.pdf.manualHeading": "PROJECT MANUAL",
  "bim.spec.pdf.untitledProject": "Untitled Project",
  "bim.spec.pdf.projectNumber": "Project No.: {number}",
  "bim.spec.pdf.issueLabel": "Issue / Phase: {label}",
  "bim.spec.pdf.sectionCount.one": "{count} active specification section",
  "bim.spec.pdf.sectionCount.other": "{count} active specification sections",
  "bim.spec.pdf.sectionWord": "SECTION",
  "bim.spec.pdf.part1": "PART 1 - GENERAL",
  "bim.spec.pdf.part2": "PART 2 - PRODUCTS",
  "bim.spec.pdf.part3": "PART 3 - EXECUTION",
  "bim.spec.pdf.tocHeading": "TABLE OF CONTENTS",
  "bim.spec.pdf.pageOf": "Page {page} of {total}",
  "bim.spec.field.code": "Section Code",
  "bim.spec.field.title": "Section Title",
  "bim.spec.field.keynote": "Keynote",
  "bim.spec.field.status": "Status",
  "bim.spec.field.mode": "Authoring Mode",
  "bim.spec.field.outlineNotes": "Outline Specification Notes",
  "bim.spec.field.manufacturer": "Manufacturer",
  "bim.spec.field.product": "Product",
  "bim.spec.field.fireRating": "Fire Rating",
  "bim.spec.field.finish": "Finish",
  "bim.spec.field.submittals": "Submittals",
  "bim.spec.status.active": "Active",
  "bim.spec.status.excluded": "Excluded",
  "bim.spec.status.superseded": "Superseded",
  "bim.spec.mode.outline": "Outline Spec",
  "bim.spec.mode.threePart": "3-Part Clauses",
  "bim.spec.ui.seedStarter": "Seed CSI",
  "bim.spec.ui.addSection": "+ Section",
  "bim.spec.ui.importBtn": "Import",
  "bim.spec.ui.exportBtn": "Export",
  "bim.spec.ui.pdfBtn": "Manual PDF",
  "bim.spec.ui.empty": "No specification loaded. Seed the CSI starter library or import an .amspec file.",
  "bim.spec.ui.searchPlaceholder": "Filter sections or keynotes...",
  "bim.spec.ui.showExcluded": "Show excluded",
  "bim.spec.ui.assignSelected": "Assign to Selected Element",
  "bim.spec.ui.newSectionTitle": "New Specification Section",
  /* ── Workspace-scoped Activity Bar & dockable BIM / CAM / Render panels ─ */
  "panel.bim.label": "BIM",
  "panel.bim.purpose": "Architectural, structural, views, issues, specifications, and 4D schedule",
  "cmd.panel.bim.title": "BIM",
  "bim.panel.loading": "Loading BIM workspace…",
  "panel.cam.label": "CAM",
  "panel.cam.purpose": "Post-processor, cutter library, and 2D/2.5D machining operations",
  "cmd.panel.cam.title": "CAM",
  "panel.render.label": "Render",
  "panel.render.purpose": "3D visual styles, PBR lighting environments, and rendering tools",
  "cmd.panel.render.title": "Render",
  "activityBar.showAllPanels": "Show all panels",
  "camPanel.section.post": "Post-processor",
  "camPanel.section.tools": "Cutter library",
  "camPanel.manageTools": "Manage…",
  "camPanel.noTools": "No cutters configured yet.",
  "camPanel.toolSummary": "Ø{diameter} · ΔZ {stepdown} · F{feed}",
  "camPanel.section.operations": "Machining & profiles",
  "camPanel.act.check": "Profile Check",
  "camPanel.act.preview": "Toolpath Preview",
  "camPanel.act.dxf": "Profile DXF",
  "camPanel.act.svg": "Profile SVG",
  "camPanel.act.gcode": "CNC G-Code",
  "camPanel.act.pocket": "Pocket Clear",
  "camPanel.act.drill": "Drill Cycles",
  "camPanel.act.nest": "2D Nest",
  "renderPanel.section.visualStyle": "Visual style",
  "renderPanel.section.lighting": "Lighting & IBL",
  "renderPanel.preset.draft": "Draft",
  "renderPanel.preset.studio": "Studio",
  "renderPanel.preset.daylight": "Daylight",
  "renderPanel.preset.warm": "Warm",
  "renderPanel.preset.night": "Night",
  "renderPanel.preset.overcast": "Overcast",
  "renderPanel.preset.showroom": "Showroom",
  "renderPanel.section.actions": "Visualization",
  "renderPanel.act.render": "Render Image",
  "renderPanel.act.lighting": "Lighting Settings",
  "renderPanel.act.materials": "Materials Panel",
  "renderPanel.act.views": "Camera Views",
  "renderPanel.act.vports": "Four-Up Viewports",
  "bim.gesture.refuse.openingMissing": "Opening element no longer exists.",
  "bim.gesture.refuse.openingHost": "That opening has no valid straight host wall.",
  "bim.gesture.refuse.boundaryMissing": "That element has no boundary vertex to drag.",
  "bim.gesture.refuse.vertexOutOfRange": "Boundary vertex index is out of range.",
  "bim.gesture.refuse.boundaryCollapsed": "Moving that vertex further collapses the boundary area.",
  "bim.gesture.refuse.memberKind": "That element is not a linear structural member.",
  "bim.gesture.refuse.memberNoEnds": "That structural member has no resolved endpoints to drag.",
  "bim.gesture.refuse.memberZeroLength": "A structural member cannot have zero length.",
  "bim.gesture.label.offset": "offset {from} -> {to}",
  "bim.gesture.label.moveVertex": "move vertex Δ{delta} ({x}, {y})",
  "bim.gesture.label.memberLength": "{category} length {from} -> {to}",
  "bim.gesture.refuse.arcMissing": "That curved wall no longer exists.",
  "bim.gesture.refuse.arcCollapsed": "A curved wall cannot collapse to zero sweep angle.",
  "bim.gesture.refuse.roomMissing": "That room has no tag anchor to drag.",
  "bim.gesture.label.arcLength": "arc length {from} -> {to}",
  "bim.gesture.label.arcRadius": "arc radius {from} -> {to}",
  "bim.gesture.label.roomTag": "tag offset ({x}, {y})",
  "bim.inspector.flipHand": "Flip Hand",
  "bim.inspector.flipSwing": "Flip Swing",
  "bim.inspector.attachRoof": "Attach Roof",
  "bim.inspector.attachRoofNone": "None",
  "bim.inspector.roofItem": "Roof",
  "bim.inspector.resetRoomTag": "Reset Tag Position",
  "bim.roof.shapeHeading": "Roof Shape",
  "bim.roof.preset.hip": "Hip",
  "bim.roof.preset.gable": "Gable",
  "bim.roof.preset.shed": "Shed",
  "bim.roof.preset.flat": "Flat",
  "bim.roof.addFascia": "Add Fascia",
  "bim.roof.addGutter": "Add Gutter",
  "bim.roof.refuse.noRoof": "No roof exists in this model.",
  "bim.roof.refuse.noWalls": "Select one or more walls to attach to a roof.",
  "bim.roof.echo.attached": "Walls attached to roof: {count}.",
  "bim.roof.echo.detached": "Walls detached from roof: {count}.",
  "bim.roof.prompt.trimKind": "Trim kind [fascia/soffit/gutter]:",
  "bim.roof.echo.trimAdded": "Roof trim edges added ({kind}): {count}.",
  "cmd.bim.attachRoof.title": "Attach Wall to Roof",
  "cmd.bim.detachRoof.title": "Detach Wall from Roof",
  "cmd.bim.roofTrim.title": "Roof Trim",
  "bim.tab.families": "Families",
  "bim.families.heading": "Family Library",
  "bim.families.filterLabel": "Filter by discipline",
  "bim.families.discipline.all": "All Disciplines",
  "bim.families.discipline.plumbing": "Plumbing",
  "bim.families.discipline.casework": "Casework",
  "bim.families.discipline.furniture": "Furniture",
  "bim.families.discipline.lighting": "Lighting",
  "bim.families.discipline.equipment": "Equipment",
  "bim.families.placedSummary": "Placed components: {count}",
  "bim.families.place": "Place",
  "bim.families.placeAction": "Place Component",
  "bim.families.promptFamily": "Family ID to place:",
  "bim.families.rotate90": "Rotate 90°",
  "cmd.bim.component.title": "Component",
  "cmd.bim.callout.title": "BIM Callout",
  "cmd.bim.legend.title": "BIM Legend",
  "bim.callout.promptCorner1": "First corner of callout region:",
  "bim.callout.promptCorner2": "Opposite corner of callout region:",
  "bim.callout.defaultName": "Callout",
  "bim.callout.created": "Created callout view {name}.",
  "bim.legend.promptKind": "Legend kind [openings/walls]:",
  "bim.legend.empty": "No matching elements in the model to generate a legend.",
  "bim.legend.created": "Generated legend ({count} entities).",
  "bim.cd.heading": "CD Callouts & Legends",
  "bim.cd.callout": "Callout",
  "bim.cd.openingLegend": "Door/Win Leg.",
  "bim.cd.wallLegend": "Wall Leg.",
  "cmd.bim.designOption.title": "Design Options",
  "bim.inspector.phaseCreated": "Phase Created",
  "bim.inspector.phaseDemolished": "Phase Demo.",
  "bim.inspector.phaseNone": "None",
  "bim.inspector.designOption": "Design Option",
  "bim.phasing.heading": "Renovation Phasing",
  "bim.phasing.namePlaceholder": "Phase name...",
  "bim.phasing.defaultName": "Phase",
  "bim.phasing.add": "Add",
  "bim.phasing.viewPhase": "View Phase",
  "bim.phasing.phaseFilter": "Phase Filter",
  "bim.options.heading": "Design Options",
  "bim.options.setPlaceholder": "Option set name...",
  "bim.options.defaultSetName": "Option Set",
  "bim.options.addSet": "Add Set",
  "bim.options.optionA": "Option A",
  "bim.options.optionB": "Option B",
  "bim.options.primaryTag": "Primary",
  "bim.options.acceptPrimary": "Accept Primary",
  "bim.options.mainModel": "Main Model",
  "bim.options.promptSetName": "Design option set name:",
  "bim.options.created": "Created design option set {name}.",
  "bim.families.refuseUnknown": "Unknown family \"{id}\"",
  "bim.families.refuseNoLevel": "No level exists to place component on.",
  "bim.legend.openingTitle": "DOOR & WINDOW LEGEND",
  "bim.legend.wallTitle": "WALL ASSEMBLY LEGEND",
  "bim.view.refuseCalloutLevel": "A callout cuts a level and \"{name}\" names none.",
  "bim.view.refuseCalloutCrop": "A callout needs a crop box and \"{name}\" has none.",
  "renderPanel.turntable.frames": "Turntable Frames",
  "renderPanel.sectionBox.presetTop": "Top Half",
  "renderPanel.sectionBox.presetFront": "Front Cut",
  "renderPanel.sectionBox.presetPlan": "Plan Slice",
  "renderPanel.sectionBox.presetRight": "Right Cut",
  "camPanel.op.duplicate": "Duplicate Operation",
  "camPanel.toolsExport": "Export Tools",
  "camPanel.toolsImport": "Import Tools",
  "camPanel.toolsExported": "Exported tools: {count}.",
  "camPanel.toolsImported": "Imported tools (+{added}, ~{updated}).",
  "camPanel.toolsImportInvalid": "Could not read tool library JSON.",
  "bim.schedule4d.progress": "4D Progress",
  "bim.schedule4d.pill.complete": "Complete",
  "bim.schedule4d.pill.inProgress": "In Progress",
  "bim.schedule4d.pill.notStarted": "Not Started",
  "bim.schedule4d.pill.unknown": "Unknown",
  "bim.schedule4d.jumpStart": "Start",
  "bim.schedule4d.jumpData": "Data",
  "bim.schedule4d.jumpEnd": "End",
  "bim.schedule4d.speed": "Playback Speed",
  "bim.spec.reconcile.title": "Review Record .amspec Changes",
  "bim.spec.reconcile.kind.added": "Added",
  "bim.spec.reconcile.kind.updated": "Updated",
  "bim.spec.reconcile.kind.superseded": "Superseded",
  "bim.spec.reconcile.kind.protected": "Protected",
  "bim.spec.reconcile.kind.preserved": "Preserved",
  "bim.spec.reconcile.kind.unchanged": "Unchanged",
  "bim.spec.reconcile.selectAll": "Select All",
  "bim.spec.reconcile.selectNone": "Select None",
  "bim.spec.reconcile.noChanges": "No differences found between current and incoming spec.",
  "bim.spec.reconcile.cancel": "Cancel",
  "bim.spec.reconcile.apply": "Apply Selected",
  "redlineOverlay.heading": "Redline Review",
  "redlineOverlay.show": "Show",
  "redlineOverlay.hide": "Hide",
  "redlineOverlay.summary": "Open: {open} · Resolved: {resolved}",
  "redlineOverlay.empty": "No Redline markups loaded yet.",
  "redlineOverlay.focus": "Focus",
  "redlineOverlay.resolve": "Resolve",
  "redlineOverlay.reopen": "Reopen",
  "bim.material.wallGypsum": "BIM Gypsum Plaster",
  "bim.material.roofSlate": "BIM Slate Roof",
  "bim.material.studyMass": "BIM Study Mass",
  "bim.inspector.param.width": "Width",
  "bim.inspector.param.height": "Height",
  "bim.inspector.param.depth": "Depth",
  "bim.inspector.param.thickness": "Thickness",
  "bim.inspector.param.sillHeight": "Sill Height",
  "bim.inspector.param.rise": "Rise",
  "bim.inspector.param.treadDepth": "Tread Depth",
  "bim.inspector.param.offset": "Offset",
  "bim.inspector.param.slope": "Slope",
  "bim.inspector.param.overhang": "Overhang",
  "bim.inspector.structural": "Structural",
  "bim.inspector.structuralAlways": "Always structural",
  "bim.inspector.structuralToggle": "Structural element",
  "bim.spec.ui.handoffZip": "Hand Off to Record (.zip)",
  "bim.spec.ui.handoffDone": "Saved Record handoff package: {fileName}",
  "bim.spec.ui.reconcileBtn": "Reconcile Record .amspec",
  "bim.spec.ui.reconcileDone": "Reconciled: +{added}, ~{updated}, superseded {superseded}, kept {preserved}",
  "bim.schedule4d.status.complete": "4D: Complete",
  "bim.schedule4d.status.inProgress": "4D: In Progress",
  "bim.schedule4d.status.notStarted": "4D: Not Started",
  "bim.schedule4d.status.unknown": "4D: Unscheduled",
  "bim.schedule4d.exportTakeoff": "Export CSI Takeoff (.amqty)",
  "bim.schedule4d.takeoffDone": "Saved CSI takeoff: {fileName}",
  "bim.schedule4d.play": "Play",
  "bim.schedule4d.pause": "Pause",
  "bim.schedule4d.scrubTimeline": "4D schedule timeline scrubber",
  "bim.views.levelCutHeading": "3D Level Cut",
  "bim.views.levelCutLevel": "Cut Level",
  "bim.views.levelCutOff": "Off (Full 3D)",
  "bim.views.levelCutOffset": "Cut height above level",
  "bim.views.levelCutFlip": "Flip cut side",
  "bim.views.levelCutClear": "Clear",
  "bim.views.sendToRenderStudio": "Render Studio",
  "bim.views.scale": "Scale",
  "bim.sheets.newSheet": "+ New Sheet",
  "bim.sheets.defaultTitle": "Sheet",
  "bim.sheets.placeActiveView": "+ Place Active View",
  "bim.sheets.alreadyPlaced": "Active view already placed on sheet {number}",
  "bim.sheets.removeViewport": "Remove viewport",
  "bim.sheets.redlineCodePlaceholder": "Redline Plan Room code…",
  "bim.sheets.sendToRedline": "Send to Redline",
  "bim.sheets.redlineSending": "Sending…",
  "bim.sheets.redlineNeedCode": "Enter a Redline Plan Room code first.",
  "bim.sheets.redlineDone": "Published {number} to Redline ({count} file).",
  "bim.sheets.redlineFailed": "Failed to publish sheet to Redline.",
  "bim.spec.handoff.untitled": "Untitled",
  "bim.spec.handoff.readme": "AMALGATIVE RECORD HANDOFF PACKAGE\nProject: {projectName} ({projectNumber})\nClassification: {classification}\nSpec Sections: {specCount}\nAssigned in BIM: {assignedCount}\nUnassigned Types: {unassignedTypes}\nUnassigned Materials: {unassignedMaterials}\nUnused Sections: {unusedSpec}\nOrphaned References: {orphanedRefs}\nFindings: {findingsCount}\n\nIncluded files:\n- spec.amspec.json\n- manifest.json\n- quantities.amqty.json",
  "bim.spec.ui.placeLegend": "Keynote Legend",
  "bim.spec.ui.legendPlaced": "Placed Keynote Legend ({count} items).",
  "interface.workspaceAutoViewport.label": "Auto-frame workspace viewport",
  "interface.workspaceAutoViewport.hint": "Switch 2D/3D panes and zoom to extents automatically when changing workspace mode",
  "workspace.mode.launchBimHint": "Open or create a Building Information Model (.ambd)",
  "status.workspace.persp": "Perspective",
  "status.workspace.ortho": "Ortho",
  "status.workspace.objects.one": "{count} object",
  "status.workspace.objects.other": "{count} objects",
  "propPanel.overview.heading": "Drawing Overview",
  "propPanel.overview.workspace": "Workspace",
  "propPanel.overview.space": "Space",
  "propPanel.overview.modelSpace": "Model",
  "propPanel.overview.units": "Units",
  "propPanel.overview.objects": "Objects",
  "renderPanel.section.sunShadows": "Sun & Shadows",
  "renderPanel.toggle.shadows": "Cast Shadows",
  "renderPanel.toggle.groundPlane": "Ground Shadow Catcher",
  "renderPanel.toggle.envBg": "Environment Backdrop",
  "renderPanel.slider.azimuth": "Sun Azimuth (°)",
  "renderPanel.slider.elevation": "Sun Elevation (°)",
  "renderPanel.slider.exposure": "Exposure",
  "renderPanel.slider.shadowSoftness": "Shadow Softness",
  "renderPanel.slider.iblIntensity": "IBL Intensity",
  "renderPanel.section.cameraClip": "Camera & Section Clip",
  "renderPanel.camera.projection": "Projection",
  "renderPanel.camera.ortho": "Orthographic",
  "renderPanel.camera.persp": "Perspective",
  "renderPanel.camera.fov": "Field of View (°)",
  "renderPanel.clip.axis": "Section Clip",
  "renderPanel.clip.off": "Off",
  "renderPanel.clip.flip": "Flip",
  "renderPanel.section.bookmarks": "Camera Bookmarks",
  "renderPanel.bookmark.placeholder": "View bookmark name…",
  "renderPanel.bookmark.save": "Save",
  "renderPanel.bookmark.delete": "Delete",
  "renderPanel.bookmark.defaultName": "Camera View",
  "camPanel.section.stock": "Stock Setup",
  "camPanel.stock.width": "Width (X)",
  "camPanel.stock.height": "Length (Y)",
  "camPanel.stock.thickness": "Thickness (Z)",
  "camPanel.stock.origin": "Work Origin",
  "camPanel.stock.originBottomLeft": "Origin: Bottom-Left",
  "camPanel.stock.originCenter": "Origin: Center",
  "camPanel.section.stack": "Operations Stack",
  "camPanel.summary": "{ops} ops · ~{mins} min",
  "camPanel.op.kind.profile": "Profile",
  "camPanel.op.kind.pocket": "Pocket",
  "camPanel.op.kind.drill": "Drill",
  "camPanel.op.depth": "Cut Depth",
  "camPanel.op.stepover": "Stepover %",
  "camPanel.op.tabs": "Tabs",
  "camPanel.op.remove": "Remove operation",
  "start.sample.bimStudio.title": "Canal Library (BIM)",
  "start.sample.bimStudio.desc": "Waterfront concrete & steel BIM pavilion with exposed girders, ramp, courtyard, rooms, CSI spec & A101 sheet",
  "start.sample.pavilion3d.title": "Canal Library (3D & Render)",
  "start.sample.pavilion3d.desc": "Waterfront concrete & steel library featuring PBR materials, daylight shadows & camera bookmarks",
  "start.sample.cncPlate.title": "Mounting Plate (CAM)",
  "start.sample.cncPlate.desc": "2.5D profile, pocket, and drill operations with ready stock & cutter setup",
  "settings.bimDefaultPoche.label": "Default BIM cut pochè",
  "settings.bimDefaultPoche.hint": "Initial cut fill style assigned to new BIM projects (overridable per project, view, and print).",
  "bim.views.newRcp": "+ RCP",
  "bim.views.poche.none": "None",
  "bim.views.poche.solid": "Solid",
  "bim.views.poche.hatch": "Hatch",
  "bim.views.poche.projectDefault": "Project default",
  "bim.views.poche.viewDefault": "View default",
  "bim.views.poche.projectLabel": "Project pochè",
  "bim.views.poche.viewLabel": "Cut pochè",
  "bim.views.poche.printLabel": "Print pochè",
  "bim.views.planCutHeading": "Plan Cut & Display",
  "bim.views.templateLabel": "Template",
  "bim.views.templateNone": "Custom",
  "bim.views.template.schematicPoche": "Schematic pochè",
  "bim.views.template.permitPlan": "Permit plan",
  "bim.views.template.detailedPlan": "Detailed plan",
  "bim.views.template.rcp": "Reflected ceiling",
  "bim.views.template.structuralPlan": "Structural plan",
  "bim.views.detailLabel": "Detail",
  "bim.views.detail.coarse": "Coarse",
  "bim.views.detail.medium": "Medium",
  "bim.views.detail.fine": "Fine",
  "bim.views.underlayLabel": "Trace underlay",
  "bim.views.underlayOff": "Off",
  "bim.views.rangeTop": "Top",
  "bim.views.rangeCut": "Cut",
  "bim.views.rangeBottom": "Bottom",
  "bim.views.rangeDepth": "Depth",
  "cmd.bim.dim.title": "BIM Dimension",
  "cmd.bim.tagAll.title": "Tag All",
  "bim.dim.needPlan": "Open a plan or RCP view to place BIM dimensions.",
  "bim.dim.promptMode": "Dimension mode (Chain, Grid, Face, EQ)",
  "bim.dim.created": "Created {count} BIM dimensions.",
  "bim.dim.needTwoWalls": "Select two parallel walls first.",
  "bim.dim.needParallelWalls": "Selected walls must be parallel.",
  "bim.dim.noChain": "No dimension chain found in this view.",
  "bim.dim.equalized": "Equalized {count} items.",
  "bim.dim.chainBtn": "+ Chain",
  "bim.dim.eqBtn": "EQ",
  "bim.tagAll.promptCategory": "Category (All, Door, Window, Room, Wall, Column, Beam)",
  "bim.tagAll.created": "Placed {count} tags.",
  "bim.tagAll.categoryLabel": "Tag category",
  "bim.tagAll.cat.all": "All",
  "bim.tagAll.cat.door": "Doors",
  "bim.tagAll.cat.window": "Windows",
  "bim.tagAll.cat.room": "Rooms",
  "bim.tagAll.cat.wall": "Walls",
  "bim.tagAll.cat.column": "Columns",
  "bim.tagAll.btn": "Tag All",
  "bim.listening.heading": "Listening dimensions",
  "bim.listening.wallLength": "Length",
  "bim.listening.wallToWall": "Clear dist",
  "bim.listening.fromStart": "From start",
  "bim.listening.fromEnd": "From end",
  "bim.revisions.heading": "Revisions",
  "bim.revisions.add": "+ Rev",
  "bim.revisions.issue": "Issue",
  "bim.sheets.publishSet": "Publish Set (PDF)",
  "bim.sheets.publishSetDone": "Published {count} bookmarked sheets.",
  "titleblock.sourceLabel": "Source",
  "titleblock.sourcePreset": "JSON preset (.amtb)",
  "titleblock.sourceBlock": "CAD block",
  "titleblock.blockLabel": "Block",
  "titleblock.presetLabel": "Preset",
  "titleblock.presetCustom": "Custom",
  "titleblock.presetSave": "Save .amtb",
  "titleblock.presetSaved": "Saved titleblock preset.",
  "titleblock.presetImport": "Import .amtb",
  "titleblock.presetImported": "Imported titleblock preset.",
  "titleblock.presetImportError": "Could not read titleblock preset.",
  "titleblock.revisionSchedule": "Include revision schedule",
  "renderPanel.section.studioRender": "Studio Render",
  "renderPanel.render.resolution": "Resolution",
  "renderPanel.render.style": "Render style",
  "renderPanel.style.pbr": "PBR",
  "renderPanel.style.clay": "Clay",
  "renderPanel.style.technical": "Technical",
  "renderPanel.style.transparent": "Transparent",
  "renderPanel.render.now": "Render Now",
  "renderPanel.render.busy": "Rendering…",
  "renderPanel.render.batch": "Batch Views",
  "renderPanel.render.turntable": "Turntable (8×)",
  "renderPanel.section.amren": "Look Presets (.amren)",
  "renderPanel.amren.none": "Select preset",
  "renderPanel.amren.save": "Save .amren",
  "renderPanel.amren.import": "Import .amren",
  "renderPanel.amren.imported": "Imported render preset.",
  "renderPanel.amren.importError": "Could not read render preset.",
  "renderPanel.presetSaved": "Saved render preset.",
  "renderPanel.section.skyTone": "Sky, Tone & Solar Study",
  "renderPanel.sky.label": "Sky mode",
  "renderPanel.sky.solid": "Solid",
  "renderPanel.sky.studioIbl": "Studio IBL",
  "renderPanel.sky.physicalSky": "Physical sky",
  "renderPanel.tone.label": "Tone mapping",
  "renderPanel.tone.aces": "ACES Filmic",
  "renderPanel.tone.neutral": "Neutral",
  "renderPanel.tone.reinhard": "Reinhard",
  "renderPanel.tone.none": "None",
  "renderPanel.solar.enable": "Solar study",
  "renderPanel.solar.latitude": "Latitude (°)",
  "renderPanel.solar.summer": "Summer",
  "renderPanel.solar.equinox": "Equinox",
  "renderPanel.solar.winter": "Winter",
  "renderPanel.solar.time": "Time of day",
  "renderPanel.fog.enable": "Atmospheric fog",
  "renderPanel.fog.density": "Fog density",
  "renderPanel.camera.twoPoint": "2-point perspective",
  "renderPanel.camera.aspect": "Aspect frame",
  "renderPanel.aspect.viewport": "Viewport",
  "renderPanel.camera.guide": "Guide",
  "renderPanel.guide.none": "No guide",
  "renderPanel.guide.thirds": "Thirds",
  "renderPanel.guide.golden": "Golden",
  "renderPreview.title": "Render Preview",
  "renderPreview.download": "Download PNG",
  "renderPreview.close": "Close",
  "camPanel.section.studio": "CAM Studio",
  "camPanel.studio.simulate": "Simulate (2D Kerf)",
  "camPanel.studio.exportStack": "Export Stack G-code",
  "camPanel.exportStackDone": "Exported {ops} operations ({lines} lines).",
  "camPanel.validate.ok": "All pre-flight checks passed.",
  "camPanel.validate.noOps": "No enabled operations (using default profile).",
  "camPanel.validate.noGeometry": "No cuttable 2D geometry found.",
  "camPanel.validate.cutExceedsStock": "Cut depth exceeds stock thickness.",
  "camPanel.validate.missingTool": "Assigned tool is missing.",
  "camPanel.validate.plungeGtFeed": "Plunge feed exceeds cut feed.",
  "camPanel.validate.stepdownGtDiameter": "Step-down exceeds 1.5x tool diameter.",
  "camPanel.validate.toolWiderThanStock": "Tool diameter exceeds stock size.",
  "camPanel.section.feeds": "Material & Feeds/Speeds",
  "camPanel.feeds.material": "Stock material",
  "camPanel.feeds.apply": "Apply to Tool",
  "camPanel.feedsApplied": "Updated active tool feeds and speeds.",
  "camPanel.mat.plywood": "Plywood",
  "camPanel.mat.hardwood": "Hardwood",
  "camPanel.mat.mdf": "MDF",
  "camPanel.mat.acrylic": "Acrylic",
  "camPanel.mat.aluminum6061": "Aluminum 6061",
  "camPanel.mat.mildSteel": "Mild Steel",
  "camPanel.op.moveUp": "Move up",
  "camPanel.op.moveDown": "Move down",
  "camPanel.op.tool": "Tool",
  "camSim.title": "2D Milled-Kerf Simulator",
  "camSim.exportGcode": "Export G-code",
  "camSim.close": "Close",
  "camSim.pass": "Pass",
  "camSim.depth": "Stock",
  "camSim.play": "Play",
  "camSim.pause": "Pause",
  "camSim.reset": "Reset",
  "camSim.speed": "Speed",
  "camSim.scrub": "Simulation progress",
  "titleblock.zoneGrid": "Zone grid (A-D / 1-6)",
  "titleblock.northArrow": "North arrow",
  "titleblock.scaleBar": "Graphic scale bar",
  "sheetPanel.org.section": "Sheet Set Organizer",
  "sheetPanel.org.insertIndex": "Sheet Index",
  "sheetPanel.org.indexInserted": "Sheet index inserted.",
  "sheetPanel.org.addVpTitle": "Add Title",
  "sheetPanel.org.vpTitleAdded": "Viewport title updated.",
  "sheetPanel.org.moveUp": "Move sheet up",
  "sheetPanel.org.moveDown": "Move sheet down",
  "sheetPanel.org.duplicate": "Copy",
  "sheetPanel.org.prefix": "Sheet prefix",
  "sheetPanel.org.startNum": "Start number",
  "sheetPanel.org.renumber": "Renumber",
  "renderPanel.sectionBox.enable": "3D Section Box",
  "renderPanel.sectionBox.reset": "Reset Box",
  "renderPanel.sectionBox.caps": "Cut caps",
  "renderPanel.sectionBox.minX": "Min X",
  "renderPanel.sectionBox.maxX": "Max X",
  "renderPanel.sectionBox.minY": "Min Y",
  "renderPanel.sectionBox.maxY": "Max Y",
  "renderPanel.sectionBox.minZ": "Min Z",
  "renderPanel.sectionBox.maxZ": "Max Z",
  "renderPanel.env.section": "Environment & AO",
  "renderPanel.env.importHdri": "Import HDRI / Image",
  "renderPanel.env.clearHdri": "Clear",
  "renderPanel.env.rotation": "Environment rotation",
  "renderPanel.env.backdrop": "Backdrop mode",
  "renderPanel.env.backdropTheme": "Theme backdrop",
  "renderPanel.env.backdropSky": "Sky / HDRI backdrop",
  "renderPanel.env.backdropSolid": "Solid color backdrop",
  "renderPanel.env.backdropGradient": "Gradient backdrop",
  "renderPanel.env.colorBottom": "Bottom",
  "renderPanel.env.colorTop": "Top",
  "renderPanel.ao.enable": "Contact AO (SSAO)",
  "renderPanel.ao.intensity": "AO intensity",
  "camPanel.studio.dogbone": "Dogbone",
  "camPanel.studio.tbone": "T-Bone",
  "camPanel.studio.setupSheet": "Setup Sheet (PDF)",
  "camPanel.dogboneDone": "Added {count} corner overcuts.",
  "camPanel.dogboneNone": "Select a closed polyline with concave corners.",
  "camPanel.setupSheetDone": "Shop Setup Sheet PDF generated.",
  "camPanel.op.binding": "Geometry binding",
  "camPanel.op.bindAll": "All entities",
  "camPanel.op.bindSel": "Selected",
  "camPanel.op.plunge": "Plunge mode",
  "camPanel.op.plungeStraight": "Straight",
  "camPanel.op.plungeRamp": "Ramp",
  "camPanel.op.plungeHelical": "Helical",
  "camPanel.op.cutSide": "Cut side",
  "camPanel.op.sideOutside": "Outside",
  "camPanel.op.sideInside": "Inside",
  "camPanel.op.sideOn": "On line",
  "camPanel.op.direction": "Cut direction",
  "camPanel.op.dirClimb": "Climb",
  "camPanel.op.dirConv": "Conventional",
  "camPanel.op.stockToLeave": "Stock to leave",
  "camSim.view2d": "2D Kerf",
  "camSim.view3d": "3D Stock",
  "camSim.toolInspect": "Inspect",
  "camSim.toolTab": "+/- Tab",
  "camSim.toolStart": "Set Start",
  "camSim.showInView3d": "Show in View3D",
  "dwgExport.degraded.surfaceMesh.one": "{count} surface was written as a polyface mesh — the DWG keeps its triangles, not the exact surface definition",
  "dwgExport.degraded.surfaceMesh.other": "{count} surfaces were written as polyface meshes — the DWG keeps their triangles, not the exact surface definitions",
  "dwgExport.degraded.surfaceEmpty.one": "{count} surface had no faces to write, and was not written",
  "dwgExport.degraded.surfaceEmpty.other": "{count} surfaces had no faces to write, and were not written",
  "dwgExport.degraded.surfaceTooLarge.one": "{count} surface has more corners or faces than one polyface mesh can hold, and was not written — save as DXF to keep it as faces",
  "dwgExport.degraded.surfaceTooLarge.other": "{count} surfaces have more corners or faces than one polyface mesh can hold, and were not written — save as DXF to keep them as faces",
  "bim.presets.label": "Assembly preset",
  "bim.presets.addBtn": "Add Preset",
  "bim.presets.inserted": "Inserted {name}.",
  "bim.presets.extMasonry": "Ext. Insulated Masonry (350 mm)",
  "bim.presets.fire2hr": "2-Hr Fire Partition (180 mm)",
  "bim.presets.intTimber": "Int. Timber Partition (125 mm)",
  "bim.presets.storefrontDoor": "Entry Storefront Door",
  "bim.presets.casementWindow": "Casement Window",
  "bim.presets.steelW10": "Steel W10 Column",
  "bim.presets.padFooting": "Concrete Pad Footing",
  "workspace.mode.coordination": "Coordination & Clash",
  "workspace.mode.coordination.short": "Coord",
  "workspace.mode.coordination.desc": "Cross-discipline clash detection, markers, and BCF/CSV issue reports.",
  "workspace.mode.millwork": "Millwork & Shop",
  "workspace.mode.millwork.short": "Millwork",
  "workspace.mode.millwork.desc": "Parametric cabinet assemblies, nested cut lists, and CAM handoff.",
  "workspace.mode.site": "Site & Civil",
  "workspace.mode.site.short": "Site",
  "workspace.mode.site.desc": "Survey CSV import, contour generation, grading pads, and cut/fill volumes.",
  "workspace.mode.mep": "Systems / MEP",
  "workspace.mode.mep.short": "MEP",
  "workspace.mode.mep.desc": "HVAC, plumbing, electrical, and fire routing with structural clearance checks.",
  "panel.coordination.label": "Coordination",
  "panel.coordination.purpose": "Cross-discipline clash detection, markers, and BCF/CSV exports",
  "cmd.panel.coordination.title": "Coordination",
  "panel.millwork.label": "Millwork",
  "panel.millwork.purpose": "Parametric cabinetry, nested cut lists, and CAM sheet handoff",
  "cmd.panel.millwork.title": "Millwork",
  "panel.site.label": "Site",
  "panel.site.purpose": "Topography contours, grading pads, cut/fill earthwork, and setbacks",
  "cmd.panel.site.title": "Site",
  "panel.mep.label": "MEP",
  "panel.mep.purpose": "3D duct and pipe routing, clearance checks, and CSV schedules",
  "cmd.panel.mep.title": "MEP",
  "coordination.title": "Coordination & Clash Review",
  "coordination.desc": "Check 3D solids across disciplines and place viewport markers.",
  "coordination.clearanceLabel": "Clearance (mm)",
  "coordination.includeSame": "Include same discipline",
  "coordination.runCheck": "Run Check",
  "coordination.placeMarkers": "Place Markers",
  "coordination.clearMarkers": "Clear",
  "coordination.exportBcf": "Export BCF JSON",
  "coordination.exportCsv": "Export CSV",
  "coordination.summary": "Clashes found: {count}",
  "coordination.markersApplied": "Clash markers updated.",
  "coordination.markersCleared": "Clash markers cleared.",
  "coordination.severity.hard": "Hard Clash",
  "coordination.severity.clearance": "Clearance",
  "millwork.title": "Millwork & Shop Drawings",
  "millwork.desc": "Generate parametric cabinets, flat cut lists, and send sheets to CAM.",
  "millwork.presetLabel": "Cabinet preset",
  "millwork.sheetW": "Sheet W (mm)",
  "millwork.sheetH": "Sheet H (mm)",
  "millwork.overcutLabel": "Corner overcut",
  "millwork.overcut.none": "None",
  "millwork.overcut.dogbone": "Dogbone",
  "millwork.overcut.tbone": "T-Bone",
  "millwork.insert3d": "Insert 3D",
  "millwork.nestBtn": "Nest Cut List",
  "millwork.sendToCam": "Send to CAM",
  "millwork.exportCsv": "Export CSV",
  "millwork.inserted3d": "3D cabinet assembly inserted.",
  "millwork.nestedDone": "Flat cut list generated.",
  "millwork.nestedSummary": "Sheets nested: {sheets}",
  "millwork.cutListHeading": "Cut list",
  "site.title": "Site & Civil Grading",
  "site.desc": "Import survey XYZ points to generate contours and pad cut/fill.",
  "site.csvLabel": "Survey CSV (x,y,z[,label])",
  "site.intervalLabel": "Interval (m)",
  "site.padElevLabel": "Pad Elev (m)",
  "site.generateBtn": "Generate Contours & Pad",
  "site.needPoints": "Enter at least 3 valid survey points.",
  "site.topoGenerated": "Site contours and pad updated.",
  "site.topoSummary": "Generated {count} contour segments.",
  "site.cutLabel": "Cut (m³)",
  "site.fillLabel": "Fill (m³)",
  "site.netLabel": "Net (m³)",
  "site.areaLabel": "Area (m²)",
  "mep.title": "Systems / MEP Routing",
  "mep.desc": "Place 3D duct/pipe runs, check structural clearances, and export schedules.",
  "mep.systemLabel": "System",
  "mep.sizeLabel": "Size (mm)",
  "mep.elevLabel": "Elevation (mm)",
  "mep.addRunBtn": "Add Run",
  "mep.exportCsv": "Export CSV",
  "mep.runAdded": "MEP run added.",
  "mep.clearanceSummary": "Clearance conflicts: {count}",
  "mep.sys.supplyAir": "Supply Air",
  "mep.sys.returnAir": "Return Air",
  "mep.sys.hotWater": "Hot Water",
  "mep.sys.coldWater": "Cold Water",
  "mep.sys.sanitary": "Sanitary",
  "mep.sys.electrical": "Electrical",
  "mep.sys.fireProtection": "Fire Protection",
  "bim.views.roomScheme.label": "Room fill",
  "bim.views.roomScheme.none": "None",
  "bim.views.roomScheme.byName": "By Name",
  "bim.views.roomScheme.byDepartment": "By Department",
  "bim.views.roomScheme.byArea": "By Area",
  "bim.views.roomScheme.placeLegend": "Legend",
  "bim.views.roomScheme.legendTitle": "ROOM LEGEND",
  "bim.schedule.locate": "Select and zoom to element",
  "bim.presets.curvedWall": "Curved Masonry Wall (R3600)",
  "bim.presets.lStair": "L-Shape Timber Stair",
  "coordination.status.open": "Open",
  "coordination.status.reviewed": "Reviewed",
  "coordination.status.resolved": "Resolved",
  "coordination.status.approved": "Approved",
  "coordination.importBcf": "Import BCF",
  "coordination.importedCount": "Imported {count} clash topics.",
  "coordination.importError": "Could not parse BCF JSON.",
  "coordination.filterLabel": "Filter by status",
  "coordination.filter.all": "All statuses",
  "coordination.locate": "Locate",
  "millwork.widthLabel": "W (mm)",
  "millwork.depthLabel": "D (mm)",
  "millwork.heightLabel": "H (mm)",
  "millwork.shelvesLabel": "Shelves",
  "millwork.doorsLabel": "Doors",
  "millwork.drawersLabel": "Drawers",
  "millwork.elevationBtn": "Elevation",
  "millwork.elevationInserted": "Shop elevation inserted.",
  "millwork.bom.hinges": "Hinges",
  "millwork.bom.slides": "Slides",
  "millwork.bom.pulls": "Pulls",
  "millwork.bom.pins": "Pins",
  "millwork.bom.edgeBand": "Edge band",
  "site.mesh3dLabel": "3D Terrain",
  "site.setbacksLabel": "Setbacks",
  "site.setbackFront": "Front",
  "site.setbackBack": "Back",
  "site.setbackLeft": "Left",
  "site.setbackRight": "Right",
  "site.maxSlopeLabel": "Max slope",
  "site.avgSlopeLabel": "Avg slope",
  "mep.flowLabel": "Flow (L/s)",
  "mep.slopeLabel": "Slope (%)",
  "mep.autoSizeBtn": "Auto-Size",
  "mep.sizedSummary": "Sized {size} mm @ {vel} m/s",
  "mep.pressureLabel": "Pressure drop",
  "mep.clearBtn": "Clear",
  "mep.cleared": "MEP runs cleared.",
  "mep.fittingsLabel": "fittings",
  "renderPanel.style.clayInk": "Clay + Ink",
  "renderPanel.style.whiteCard": "White Card",
  "renderPanel.render.supersample": "Supersample",
  "renderPanel.section.sceneLights": "Scene Lights",
  "renderPanel.light.point": "Point",
  "renderPanel.light.spot": "Spot",
  "renderPanel.light.area": "Area",
  "renderPanel.light.intensity": "Intensity",
  "renderPanel.light.remove": "Remove light",
  "camPanel.op.kind.vcarve": "V-Carve",
  "camPanel.op.kind.chamfer": "Chamfer",
  "camPanel.op.vBitAngle": "V-Bit (°)",
  "camPanel.op.chamferWidth": "Width (mm)",
  "camPanel.op.pickSelected": "Pick Selected",
  "camPanel.op.leadIn": "Lead-in",
  "camPanel.op.leadNone": "Direct",
  "camPanel.op.leadTangent": "Tangent",
  "camPanel.op.leadArc": "Arc",
  "camSim.viewSplit": "Split 2D+3D",
  "start.sample.coordClash.title": "Coordination Clash Bay",
  "start.sample.coordClash.desc": "Steel bay with intersecting HVAC ducts, piping, wall, and live clash markers.",
  "start.sample.millworkKitchen.title": "Millwork Cabinet Run",
  "start.sample.millworkKitchen.desc": "3D base, drawer bank & upper cabinets paired with a 2D shop elevation.",
  "start.sample.siteGrading.title": "Site Grading & Topo",
  "start.sample.siteGrading.desc": "Survey contours, 3D terrain mesh, building pad cut/fill, and setback envelope.",
  "start.sample.mepRiser.title": "MEP Routing Corridor",
  "start.sample.mepRiser.desc": "3D supply duct, cold water, and sloped sanitary runs with elbow fittings.",
  "draftSpace.echo.quotaExceeded": "Upload rejected — server storage quota exceeded: {detail}",
  "collabPanel.server.resumableUploads": "Resumable uploads",
  "collabPanel.server.copyConnectUri": "Copy pairing link",
  "collabPanel.server.connectCopied": "Pairing link copied",
  "collabPanel.server.pairPlaceholder": "amalgative://connect?url=…",
  "collabPanel.server.pairApply": "Pair",
  "collabPanel.server.pairInvalid": "Enter a valid amalgative://connect?url=… pairing link.",
  "collabPanel.section.cloudHub": "Cloud Hub",
  "collabPanel.cloud.signInRequired": "Sign in to browse Cloud projects and live @mentions.",
  "collabPanel.cloud.loading": "Loading Cloud workspace…",
  "collabPanel.cloud.refresh": "Refresh",
  "collabPanel.cloud.projectsHeading": "Projects",
  "collabPanel.cloud.noProjects": "No linked Cloud projects for this account.",
  "collabPanel.cloud.noLinks": "No linked resources yet.",
  "collabPanel.cloud.mentionsHeading": "Mentions ({count})",
  "collabPanel.cloud.noMentions": "No unread @mentions.",
  "collabPanel.cloud.markRead": "Mark read",
  "collabPanel.cloud.liveConnected": "Live",
  "collabPanel.cloud.error": "Cloud request failed: {detail}",
  "launch.echo.pairedServer": "Paired Amalgative Server: {url}",
  "collabPanel.server.scanLan": "Scan LAN",
  "collabPanel.server.scanningLan": "Scanning LAN…",
  "collabPanel.server.lanNone": "No Amalgative Servers found on the local network.",
  "collabPanel.server.lanUse": "Use",
  "launch.echo.openedResource": "Opened {kind} link: {id}",
  "collabPanel.cloud.openLink": "Open",
  "bim.inspector.directEdit": "Direct Edit",
  "bim.edit.splitWall": "Split Wall",
  "bim.edit.trimCorner": "Trim Corner",
  "bim.edit.align": "Align",
  "bim.edit.matchProps": "Match Props",
  "bim.params.heading": "Project Parameters",
  "bim.params.add": "+ Param",
  "bim.params.export": "Export",
  "bim.params.import": "Import",
  "bim.params.exported": "Exported parameters: {count}.",
  "bim.params.imported": "Imported parameters (+{added}, ~{updated}).",
  "bim.params.importInvalid": "Could not read .amparam JSON file.",
  "bim.params.namePlaceholder": "Parameter name",
  "bim.params.binding": "Binding",
  "bim.params.bindingInstance": "Instance",
  "bim.params.bindingType": "Type",
  "bim.params.create": "Create Parameter",
  "bim.schedule.filterPlaceholder": "Filter rows…",
  "bim.views.levelsHeading": "Levels (mm)",
  "bim.views.levelElevation": "Elevation for {name}",
  "bim.envelope.heading": "Wall Envelope",
  "bim.envelope.wrapping": "Wrapping",
  "bim.envelope.wrapNone": "None",
  "bim.envelope.wrapInserts": "Inserts",
  "bim.envelope.wrapEnds": "Ends",
  "bim.envelope.wrapBoth": "Both",
  "bim.envelope.stackedApply": "Apply Stacked Wainscot",
  "bim.envelope.stackedClear": "Clear Stacked Wall",
  "bim.envelope.profiles": "Sweeps & Reveals",
  "bim.envelope.addProfile": "Add",
  "bim.envelope.removeProfile": "Remove",
  "bim.envelope.preset.baseboard": "Baseboard",
  "bim.envelope.preset.cornice": "Cornice",
  "bim.envelope.preset.stringcourse": "Stringcourse",
  "bim.envelope.preset.parapetCap": "Parapet Cap",
  "bim.envelope.preset.revealGroove": "Reveal Groove",
  "bim.slabSlope.heading": "Slab Slope & Drain",
  "bim.slabSlope.arrow2": "2% Slope Arrow",
  "bim.slabSlope.drain": "Center Drain (-50 mm)",
  "bim.slabSlope.clear": "Flat / Clear",
  "bim.slabSlope.activeArrow": "Slope arrow: {percent}%",
  "bim.slabSlope.activeDrain": "Drain points: {count}",
  "bim.interiorElev.create": "4-Way Interior Elevations",
  "bim.amfam.heading": "Custom Families (.amfam)",
  "bim.amfam.new": "+ Family",
  "bim.amfam.namePlaceholder": "Family name",
  "bim.amfam.create": "Create Family",
  "bim.amfam.export": "Export .amfam",
  "bim.amfam.import": "Import .amfam",
  "bim.amfam.exported": "Exported families: {count}.",
  "bim.amfam.imported": "Imported families: {count}.",
  "bim.amfam.importInvalid": "Could not read .amfam JSON file.",
  "bim.amfam.delete": "Delete",
  "bim.viewTemplates.save": "Save Template",
  "bim.viewTemplates.applyAll": "Apply to Plans",
  "bim.viewTemplates.namePlaceholder": "Template name",
  "bim.viewTemplates.applied": "Template applied to views: {count}.",
  "bim.ruleFilters.heading": "Rule Filters",
  "bim.ruleFilters.paramPlaceholder": "Parameter",
  "bim.ruleFilters.valuePlaceholder": "Value",
  "bim.ruleFilters.add": "Add Rule",
  "bim.spot.elevation": "+ Spot Elev",
  "bim.spot.coordinate": "+ Spot Coord",
  "bim.spot.slope": "+ Spot Slope",
  "bim.revisions.addCloud": "Add Cloud",
  "bim.revisions.cloudsSummary": "Clouds: {count}",
  "bim.coords.heading": "Shared Coordinates",
  "bim.coords.trueNorth": "True North (°)",
  "bim.coords.crs": "CRS",
  "bim.coords.orientation": "Orientation",
  "bim.coords.projectNorth": "Project North",
  "bim.coords.trueNorthLabel": "True North",
  "bim.federation.heading": "Linked Models",
  "bim.federation.add": "+ Link Model",
  "bim.federation.namePlaceholder": "Link name",
  "bim.federation.visible": "Visible",
  "bim.federation.halftone": "Halftone",
  "bim.federation.remove": "Remove",
  "bim.federation.empty": "No linked models.",
  "bim.areaPlan.preset": "Area Plan (G/R/N)",
  "bim.areaPlan.net": "Net (m²)",
  "bim.areaPlan.rentable": "Rentable (m²)",
  "bim.areaPlan.gross": "Gross (m²)",
  "bim.cobie.export": "Export COBie",
  "bim.cobie.exported": "Exported COBie handover CSV.",
  "bim.cobie.exportZip": "COBie ZIP",
  "bim.cobie.exportedZip": "Exported COBie 7-sheet ZIP ({warnings} warnings).",
  "bim.bcf3.export": "Export BCF 3.0",
  "bim.bcf3.exported": "Exported BCF 3.0 topics: {count}.",
  "bim.bcf3.heading": "BCF 3.0",
  "bim.bcf3.import": "Import BCF",
  "bim.bcf3.importPlaceholder": "Paste BCF 3.0 JSON…",
  "bim.bcf3.imported": "Imported {count} BCF 3.0 topics.",
  "bim.bcf3.importFailed": "BCF import failed: {error}",
  "bim.bcf3.pushServer": "Push BCF",
  "bim.bcf3.pushed": "Synced {count} BCF 3.0 topics.",
  "bim.bcf3.focusCamera": "Focus 3D",
  "bim.bcf3.topicsHeading": "BCF 3.0 Topics",
  "settings.sub.viewportColors": "Viewport & Colors",
  "vpColors.themeDefault": "Theme",
  "vpColors.reset": "Reset",
  "vpColors.intro": "Leave a color on Theme to follow Dark, Light, or OLED defaults automatically.",
  "vpColors.resetAll": "Reset All",
  "vpColors.group.surfaces": "Viewports & Sheets",
  "vpColors.bg2d": "2D Canvas Background",
  "vpColors.bg3d": "3D Viewport Background",
  "vpColors.sheetBackdrop": "Sheets Backdrop",
  "vpColors.group.gridAxes": "Grid & Axis Lines",
  "vpColors.gridMinor": "Minor Grid",
  "vpColors.gridMajor": "Major Grid",
  "vpColors.axisX": "X Axis Line",
  "vpColors.axisY": "Y Axis Line",
  "vpColors.axisZ": "Z Axis Line",
  "vpColors.group.arrows": "XYZ Arrows / Gizmo",
  "vpColors.triadX": "X Arrow",
  "vpColors.triadY": "Y Arrow",
  "vpColors.triadZ": "Z Arrow",
  "vpColors.group.shadeBg": "3D Background by Shade Mode",
  "sunDialog.title": "Sun, Moon & Visual Settings",
  "sunDialog.openButton": "Sun & Visual…",
  "sunDialog.close": "Close",
  "sunDialog.section.visual": "Visual Style & Lighting",
  "sunDialog.visualStyle": "Visual Style",
  "sunDialog.lightingPreset": "Lighting Preset",
  "sunDialog.shadows": "Cast Shadows",
  "sunDialog.ao": "Ambient Occlusion",
  "sunDialog.section.sun": "Sun Position",
  "sunDialog.section.moon": "Moon Position",
  "sunDialog.sunAzimuth": "Sun Azimuth",
  "sunDialog.sunElevation": "Sun Elevation",
  "sunDialog.moonAzimuth": "Moon Azimuth",
  "sunDialog.moonElevation": "Moon Elevation",
  "sunDialog.section.locationTime": "Location & Time of Year",
  "sunDialog.useSolarStudy": "Use geographic solar position",
  "sunDialog.location": "Location",
  "sunDialog.customLocation": "Custom",
  "sunDialog.latitude": "Latitude (°)",
  "sunDialog.month": "Month",
  "sunDialog.day": "Day",
  "sunDialog.northOffset": "True North Offset",
  "sunDialog.section.backdrop": "Backdrop & Sky",
  "sunDialog.backdropMode": "Backdrop",
  "sunDialog.skyMode": "Sky",
  "vpMenu.sunVisual": "Sun, Moon & Visual Settings…",
  "vpMenu.visualStyle": "Visual Style",
  "vpMenu.projection": "Projection",
  "vpMenu.orthographic": "Orthographic",
  "vpMenu.perspective": "Perspective",
  "vpMenu.presetViews": "Camera Views",
  "vpMenu.zoomExtents": "Zoom Extents",
  "vpMenu.toggleGrid": "Toggle Grid",
  "vpMenu.toggleGrid3d": "Toggle 3D Grid",
  "vpMenu.toggleAxes": "Toggle Axes",
  "vpMenu.viewportColors": "Viewport Colors…",
  "start.examplesButton": "Examples…",
  "start.examplesModalTitle": "Example Projects",
  "menu.window.panelsHeader": "Panels",
  "menu.window.workspacesHeader": "Workspaces",
  "ribbon.context.hatch": "Hatch",
  "ribbon.context.text": "Text",
  "ribbon.context.dimension": "Dimension",
  "ribbon.context.solid": "3D Solid",
  "ribbon.context.viewport": "Viewport",
  "ribbon.context.block": "Block",
  "ribbon.context.selection": "Selection",
  "settings.sub.dimStyles": "Dimension Styles",
  "dialog.commandLine": "Command Line…",
  "dialog.close": "Close",
  "dialog.new": "New",
  "dialog.setCurrent": "Set Current",
  "dialog.current": "Current",
  "dimStyle.title": "Dimension Styles",
  "dimStyle.noDrawing": "Open a drawing to view and edit its dimension styles.",
  "dimStyle.style": "Style",
  "dimStyle.section.lines": "Lines",
  "dimStyle.section.arrows": "Symbols & Arrows",
  "dimStyle.section.text": "Text",
  "dimStyle.section.units": "Units & Scale",
  "dimStyle.extensionOffset": "Extension offset",
  "dimStyle.extensionOvershoot": "Extension overshoot",
  "dimStyle.arrow": "Arrowhead",
  "dimStyle.arrow.closedFilled": "Closed filled",
  "dimStyle.arrow.open": "Open",
  "dimStyle.arrow.tick": "Architectural tick",
  "dimStyle.arrow.dot": "Dot",
  "dimStyle.arrow.none": "None",
  "dimStyle.arrowSize": "Arrow size",
  "dimStyle.centerMarkSize": "Center mark",
  "dimStyle.textStyle": "Text style",
  "dimStyle.textHeight": "Text height",
  "dimStyle.textPlacement": "Vertical placement",
  "dimStyle.textPlacement.above": "Above",
  "dimStyle.textPlacement.centered": "Centered",
  "dimStyle.textHorizontal": "Horizontal placement",
  "dimStyle.textHorizontal.centered": "Centered",
  "dimStyle.textHorizontal.atFirst": "At first line",
  "dimStyle.textHorizontal.atSecond": "At second line",
  "dimStyle.textGap": "Text gap",
  "dimStyle.linearHorizontal": "Keep linear text horizontal",
  "dimStyle.angularHorizontal": "Keep angular text horizontal",
  "dimStyle.decimalPlaces": "Decimal places",
  "dimStyle.drawingDefault": "Default",
  "dimStyle.prefix": "Prefix",
  "dimStyle.suffix": "Suffix",
  "dimStyle.baselineSpacing": "Baseline spacing",
  "dimStyle.leaderLanding": "Leader landing",
  "dimStyle.fit": "Fit mode",
  "dimStyle.fit.bothOutside": "Both outside",
  "dimStyle.fit.textOutside": "Text outside",
  "dimStyle.fit.arrowsOutside": "Arrows outside",
  "textStyle.title": "Text Styles",
  "textStyle.style": "Style",
  "textStyle.font": "Font family",
  "textStyle.height": "Fixed height (0 = prompt)",
  "textStyle.widthFactor": "Width factor",
  "textStyle.obliqueAngle": "Oblique angle (°)",
  "textStyle.bold": "Bold",
  "textStyle.italic": "Italic",
  "textStyle.underline": "Underline",
  "textStyle.previewSample": "Amalgative Draft 123",
  "hatchDialog.title": "Hatch",
  "hatchDialog.pattern": "Pattern",
  "hatchDialog.scale": "Scale",
  "hatchDialog.angle": "Angle (°)",
  "hatchDialog.islandMode": "Island detection",
  "hatchDialog.island.normal": "Normal",
  "hatchDialog.island.outer": "Outer",
  "hatchDialog.island.ignore": "Ignore",
  "hatchDialog.applySelected": "Apply to Selected",
  "hatchDialog.pickRegion": "Pick Region…",
  "arrayDialog.title": "Array",
  "arrayDialog.rectangular": "Rectangular",
  "arrayDialog.polar": "Polar",
  "arrayDialog.columns": "Columns",
  "arrayDialog.rows": "Rows",
  "arrayDialog.colSpacing": "Column spacing",
  "arrayDialog.rowSpacing": "Row spacing",
  "arrayDialog.angle": "Grid angle (°)",
  "arrayDialog.centerX": "Center X",
  "arrayDialog.centerY": "Center Y",
  "arrayDialog.count": "Items",
  "arrayDialog.fillAngle": "Fill angle (°)",
  "arrayDialog.rotateItems": "Rotate items",
  "arrayDialog.noSelection": "Select objects to create an array, or use Command Line… to pick interactively.",
  "arrayDialog.nestedRefusal": "Arrays cannot be arrayed directly. Select non-array objects.",
  "arrayDialog.create": "Create Array",
  "arrayDialog.previewCount": "Total items: {count}",
  "settings.sub.externalEditor": "External Editor",
  "settings.externalCodeEditor.label": "External code editor",
  "settings.externalCodeEditor.hint": "Editor launched when opening a node graph (.graph.txt) outside Draft.",
  "settings.editor.system": "System default",
  "settings.editor.vscode": "VS Code",
  "settings.editor.cursor": "Cursor",
  "settings.editor.zed": "Zed",
  "settings.editor.sublime": "Sublime Text",
  "settings.editor.codium": "VSCodium",
  "settings.editor.custom": "Custom command",
  "settings.externalCodeEditorCustom.label": "Custom editor command",
  "settings.externalCodeEditorCustom.hint": "Command line used when Custom is selected. Use {file} to place the path, or leave it off to append.",
  "settings.action.nodewindow.label": "Node Graph Window…",
  "settings.action.nodewindow.hint": "Open the floating Node Graph editor with Graph, Split, and Code views.",
  "graphCode.copyLlm": "Copy LLM Guide",
  "graphCode.askAi": "Ask AI…",
  "graphCode.fixWithAi": "Fix with AI",
  "graphCode.askPrompt": "Update this node graph while preserving any [locked] nodes: ",
  "graphCode.fixPrompt": "Fix this .graph.txt parse error at line {line} ({detail}) and apply it with graph.nodeText:\n{code}",
  "graphCode.copied": "Copied!",
  "graphCode.openExternal": "Open in Editor",
  "graphCode.watching": "Watching file…",
  "graphCode.stopWatching": "Stop Watching",
  "graphCode.externalDesktopHint": "Live external editor launch requires the desktop app. Your .graph.txt file was downloaded instead.",
  "graphPane.view.split": "Split",
  "graphPane.view.code": "<> Code",
  "vpMenu.assignNodeGraph": "Assign to Node Graph…",
  "graphAssign.refuse.noneEligible": "No eligible objects selected (graph-generated objects cannot be assigned as pick inputs).",
  "graphAssign.echo.assigned": "Assigned selection ({count}) to node {node}.",
  "start.collabButton": "Collaboration / Server…",
  "start.collabModalTitle": "Collaboration & Server",
  "collabPanel.otp.emailPlaceholder": "Email for OTP sign-in",
  "collabPanel.otp.sendCode": "Send Code",
  "collabPanel.otp.codePlaceholder": "6-digit code",
  "collabPanel.otp.verify": "Verify",
  "collabPanel.space.titlePlaceholder": "New space title",
  "collabPanel.space.modeLabel": "Space access mode",
  "collabPanel.space.modeInvite": "Invite",
  "collabPanel.space.modeOpen": "Open",
  "collabPanel.space.create": "Create",
  "collabPanel.space.codePlaceholder": "Join code",
  "collabPanel.space.passwordPlaceholder": "Password",
  "collabPanel.space.join": "Join",
  "collabPanel.serviceDisabled": "{service} service is disabled on this server.",
  "collabPanel.space.mySpaces": "My Spaces",
  "collabPanel.space.loadMySpaces": "Load",
  "collabPanel.space.noMySpaces": "No accessible spaces yet.",
  "collabPanel.space.useSpace": "Use",
  "collabPanel.space.copyCode": "Copy Code",
  "collabPanel.space.drawingNamePlaceholder": "Drawing name",
  "collabPanel.space.addDrawing": "Add Drawing",
  "collabPanel.space.uploadCurrent": "Upload current drawing",
  "collabPanel.space.invitesHeading": "Collaborators & Invites",
  "collabPanel.space.inviteEmailPlaceholder": "Email address",
  "collabPanel.space.inviteRoleLabel": "Invite role",
  "collabPanel.space.roleEdit": "Editor",
  "collabPanel.space.roleView": "Viewer",
  "collabPanel.space.invite": "Invite",
  "collabPanel.space.removeInvite": "Remove",
  "bim.tab.worksets": "Worksets",
  "bim.workset.noModel": "Open a BIM model (.ambd) to manage worksets and zone ownership.",
  "bim.workset.createHeading": "Assign Area / Workset",
  "bim.workset.defaultName": "New Area",
  "bim.workset.namePlaceholder": "Area or workset name",
  "bim.workset.disciplineLabel": "Discipline",
  "bim.workset.ownerPlaceholder": "Assigned owner",
  "bim.workset.levelLabel": "Level scope",
  "bim.workset.allLevels": "All levels",
  "bim.workset.createButton": "Create Area",
  "bim.workset.empty": "No worksets defined yet. Create an area above to assign ownership.",
  "bim.workset.lockedBy": "Locked: {user}",
  "bim.workset.available": "Available",
  "bim.workset.elementCount": "{count} elements",
  "bim.workset.checkout": "Check Out",
  "bim.workset.release": "Release",
  "bim.workset.assignSelected": "Assign Selected",
  "bim.workset.selectArea": "Select Area",
  "bim.workset.remove": "Remove",
  "bim.workset.disc.architecture": "Architecture",
  "bim.workset.disc.structure": "Structure",
  "bim.workset.disc.mep": "MEP",
  "bim.workset.disc.interiors": "Interiors",
  "bim.workset.disc.site": "Site",
  "bim.workset.disc.sheets": "Sheets",
  "bim.workset.disc.coordination": "Coordination",
  "panel.specs.label": "Specifications",
  "panel.specs.purpose": "CSI MasterFormat spec book, keynote tables, and .amspec handoff",
  "cmd.panel.specs.title": "Specifications",
  "workspace.mode.specs": "Specifications",
  "workspace.mode.specs.short": "Specs",
  "workspace.mode.specs.desc": "CSI spec book, keynotes, and BIM specification linking",
  "specsPanel.metric.sections": "Sections",
  "specsPanel.metric.active": "Active",
  "specsPanel.metric.excluded": "Excluded",
  "specsPanel.metric.mode": "Mode",
  "specsPanel.addSection": "+ Section",
  "specsPanel.exportAmspec": "Export .amspec",
  "specsPanel.loadStarter": "Load CSI Starter",
  "specsPanel.importAmspec": "Import .amspec",
  "specsPanel.exportCsv": "Export CSV",
  "specsPanel.insertKeynotes": "Insert Keynote Table",
  "specsPanel.titlePlaceholder": "Section title",
  "specsPanel.keynotePlaceholder": "Keynote tag (optional)",
  "specsPanel.saveSection": "Save Section",
  "specsPanel.filterPlaceholder": "Filter code, title, keynote…",
  "specsPanel.divisionFilter": "CSI division filter",
  "specsPanel.allDivisions": "All divisions",
  "specsPanel.empty": "No specification sections yet. Load the CSI starter or add a section.",
  "specsPanel.statusActive": "Active",
  "specsPanel.statusExcluded": "Excluded",
  "specsPanel.notice.starterLoaded": "CSI starter loaded.",
  "specsPanel.notice.exported": "Specification exported.",
  "specsPanel.notice.imported": "Specification imported.",
  "specsPanel.notice.inserted": "Keynote table inserted.",
  "camPanel.mode.cnc": "CNC / Laser",
  "camPanel.mode.fdm": "3D Print (FDM)",
  "camPanel.metric.ops": "Ops",
  "camPanel.metric.status": "Status",
  "camPanel.metric.ready": "Ready",
  "camPanel.metric.issues": "Issues: {count}",
  "camPanel.fdm.metric.size": "Size",
  "camPanel.fdm.metric.layers": "Layers",
  "camPanel.fdm.metric.filament": "Filament",
  "camPanel.fdm.metric.bed": "Bed Fit",
  "camPanel.fdm.fitOk": "Fits",
  "camPanel.fdm.fitWarn": "Too Large",
  "camPanel.fdm.printer": "Printer Preset",
  "camPanel.fdm.material": "Material",
  "camPanel.fdm.nozzle": "Nozzle (mm)",
  "camPanel.fdm.layerHeight": "Layer (mm)",
  "camPanel.fdm.walls": "Walls",
  "camPanel.fdm.infill": "Infill (%)",
  "camPanel.fdm.speed": "Speed (mm/s)",
  "camPanel.fdm.nozzleTemp": "Nozzle (°C)",
  "camPanel.fdm.bedTemp": "Bed (°C)",
  "camPanel.fdm.supports": "Supports",
  "camPanel.fdm.brim": "Brim",
  "camPanel.fdm.exportGcode": "Slice & Export .gcode",
  "camPanel.fdm.export3mf": "Export .3MF",
  "camPanel.fdm.stlExport": "Export .STL",
  "camPanel.fdm.gcodeDone": "Exported {lines} G-code lines ({layers} layers).",
  "camPanel.fdm.warn.noGeometry": "No geometry detected for 3D printing.",
  "camPanel.fdm.warn.exceedsBed": "Part exceeds selected printer bed volume.",
  "camPanel.fdm.warn.layerTooThick": "Layer height exceeds 80% of nozzle diameter.",
  "sheetPanel.metric.paper": "Paper",
  "sheetPanel.metric.viewports": "Viewports",
  "sheetPanel.metric.locked": "Locked",
  "sheetPanel.action.printPreview": "Print Preview",
  "bim.metric.levels": "Levels",
  "bim.metric.elements": "Elements",
  "bim.metric.views": "Views",
  "bim.metric.worksets": "Worksets",
  "mep.metric.system": "System",
  "mep.metric.size": "Size",
  "mep.metric.runs": "Runs",
  "mep.metric.autoSize": "Auto-Size",
  "site.metric.interval": "Interval",
  "site.metric.cutFill": "Net Cut/Fill",
  "site.metric.maxSlope": "Max Slope",
  "site.metric.generate": "Generate Topo",
  "renderPanel.metric.style": "Style",
  "renderPanel.metric.preset": "Preset",
  "renderPanel.metric.lights": "Lights",
  "renderPanel.action.sunVisual": "Sun & Visuals…",
  "camPanel.fdm.infillPattern": "Infill Pattern",
  "camPanel.fdm.pattern.grid": "Grid",
  "camPanel.fdm.pattern.rectilinear": "Rectilinear",
  "camPanel.fdm.pattern.gyroid": "Gyroid",
  "camPanel.fdm.autoArrange": "Auto-Arrange Plate",
  "camPanel.fdm.slicePreview": "Slice & Preview",
  "camPanel.fdm.layerPreview": "Layer Preview",
  "camPanel.fdm.showIn3d": "Show in 3D Viewport",
  "camPanel.fdm.sliceDone": "Sliced {layers} layers ({moves} moves, ~{minutes} min).",
  "camPanel.fdm.legend.outer": "Outer",
  "camPanel.fdm.legend.inner": "Inner",
  "camPanel.fdm.legend.infill": "Infill",
  "camPanel.fdm.legend.support": "Support",
  "camPanel.fdm.legend.brim": "Brim",
  "camPanel.fdm.plateCount": "Parts on Plate",
  "camPanel.fdm.estTime": "Est. Time",
  "bim.workset.syncPush": "Sync Worksets to Space",
  "bim.workset.syncPull": "Pull Worksets",
  "bim.workset.syncPushed": "Worksets synced to Draft Space.",
  "bim.workset.syncPulled": "Merged {count} workset records.",
  "bim.workset.syncNone": "No worksets file found in this Draft Space.",
  "bim.workset.livePeer": "Live",
  "bim.workset.lockBanner": "Locked by {user} in workset \"{workset}\". Editing disabled.",
  "collabPanel.bimSetup.heading": "Space BIM & Sheet Setup",
  "collabPanel.bimSetup.newBim": "New BIM Model",
  "collabPanel.bimSetup.addSheet": "Add Sheet Layout",
  "collabPanel.bimSetup.openWorksets": "Assign Area / Worksets",
  "collabPanel.bimSetup.sheetAdded": "Added sheet layout {name}.",
  "collabPanel.bimSetup.bimCreated": "Created BIM model {name} in Draft Space.",
  "renderPanel.light.showGizmos": "Show 3D Light & Section Gizmos",
  "renderPanel.light.gizmoHint": "Drag light markers or section-box faces directly in 3D (Shift+drag moves Z).",
  "mep.metric.tees": "Tees",
  "mep.routeCanvasBtn": "Click-to-Route",
  "mep.routeSelectionBtn": "From Selection",
  "mep.routeBanner": "{count} waypoints placed — click to add, Enter or double-click to finish, Esc to cancel.",
  "mep.routeFinishBtn": "Finish Run",
  "mep.routeCancelBtn": "Cancel",
  "mep.routeNeedPoints": "Place at least 2 waypoints to finish a run.",
  "mep.routeNoSelection": "Select a polyline or connected lines to route from.",
  "mep.routeAddedSummary": "Routed run ({tees} tee junctions, {issues} clearance issues).",
  "site.drawPadBtn": "Draw Pad",
  "site.pickSpotBtn": "Pick Spot",
  "site.padFromSelBtn": "Pad from Selection",
  "site.drawPadHint": "Click two opposite corners on the canvas to place the grading pad (Esc to cancel).",
  "site.pickSpotHint": "Click anywhere on the canvas to add a spot elevation at {elev} m (Esc to stop).",
  "site.padNoSelection": "Select a closed polyline or circle to define the grading pad.",
  "millwork.metric.size": "Size",
  "millwork.metric.parts": "Parts",
  "millwork.metric.hardware": "Hardware",
  "millwork.placeCanvasBtn": "Place on Canvas",
  "millwork.placeCanvasHint": "Click to place cabinet ({deg}°). Press R to rotate 90°, Esc to exit.",
  "millwork.clearBtn": "Clear Placed",
  "sheetPanel.batch.heading": "Batch Issue & Titleblock",
  "sheetPanel.batch.applyTbAll": "Apply Titleblock to All",
  "sheetPanel.batch.revPlaceholder": "Rev 1",
  "sheetPanel.batch.notePlaceholder": "Issue note",
  "sheetPanel.batch.stampAll": "Stamp All",
  "sheetPanel.batch.tbApplied": "Applied titleblock to {count} sheets.",
  "sheetPanel.batch.revStamped": "Stamped revision on {count} sheets.",
  "bim.cd.autoDimWalls": "Auto-Dim Walls",
  "bim.cd.autoDimDone": "Added {dims} dimensions across {chains} chains.",
  "bim.cd.generateSet": "Generate CD Set",
  "bim.cd.setGenerated": "Generated {sheets} sheets, {views} views, {dims} dims, {tags} tags.",
  "bim.schedule.renumberMarks": "Auto-Number Marks",
  "bim.schedule.marksRenumbered": "Renumbered {count} marks.",
  "renderPanel.solar.play": "Play",
  "renderPanel.solar.pause": "Pause",
  "renderPanel.walkthrough.play": "Play Walkthrough",
  "renderPanel.walkthrough.stop": "Stop",
  "renderPanel.materials.heading": "Quick Material Swatches",
  "renderPanel.materials.selectFirst": "Select one or more objects first.",
  "renderPanel.materials.applied": "Applied {name} to {count} objects.",
  "camPanel.studio.stock3d": "3D Stock",
  "camPanel.studio.stock3dOn": "3D milled stock preview enabled in View3D.",
  "camSim.diag.removed": "Removed",
  "camSim.diag.peakMrr": "Peak MRR",
  "camSim.diag.collisionsCount": "{count} warnings",
  "camSim.diag.clean": "Clear",
  "camSim.collision.rapid": "Rapid collision",
  "camSim.collision.spoilboard": "Spoilboard gouge",
  "camSim.collision.holder": "Holder collision",
  "renderPanel.solar.export": "Export Study",
  "renderPanel.walkthrough.export": "Export Walkthrough",
  "renderPreview.play": "Play",
  "renderPreview.pause": "Pause",
  "renderPreview.downloadZip": "Download All (ZIP)",
  "renderPreview.exportWebm": "Export WebM",
  "renderPreview.zipDone": "Downloaded {count} frames as ZIP.",
  "renderPreview.exportFailed": "Export failed.",
  "renderPreview.webmDone": "Exported WebM video.",
  "renderPreview.webmUnsupported": "WebM recording is not supported in this environment.",
  "bim.tab.analysis": "Analysis",
  "bim.analysis.structuralHeading": "Structural Analytical",
  "bim.analysis.nodes": "Nodes",
  "bim.analysis.members": "Members",
  "bim.analysis.panels": "Panels",
  "bim.analysis.volume": "Volume",
  "bim.analysis.maxSpan": "Max Span",
  "bim.analysis.showWireframe": "Show Wireframe",
  "bim.analysis.hideWireframe": "Hide Wireframe",
  "bim.analysis.wireframeShown": "Emitted {count} analytical wireframe entities on S-ANALYTICAL.",
  "bim.analysis.wireframeHidden": "Removed analytical wireframe overlay.",
  "bim.analysis.exportJson": "Export JSON",
  "bim.analysis.exportSaf": "Export SAF CSV",
  "bim.analysis.warningsCount": "{count} structural warnings",
  "bim.analysis.energyHeading": "Daylight & HVAC Loads",
  "bim.analysis.locationReadout": "Latitude {lat}° · True North {north}°",
  "bim.analysis.totalArea": "Total Area",
  "bim.analysis.avgWwr": "Avg WWR",
  "bim.analysis.cooling": "Cooling Load",
  "bim.analysis.heating": "Heating Load",
  "bim.analysis.exportEnergyCsv": "Export Energy CSV",
  "bim.analysis.noRooms": "Add bounded rooms to compute daylight and HVAC loads.",
  "bim.families.searchPlaceholder": "Search families…",
  "bim.inspector.quickSelect": "Select by Category",
  "bim.inspector.batchCount": "{count} selected",
  "bim.inspector.zoomTo": "Zoom to Selection",
  "bim.inspector.selectSameType": "Select Same Type",
  "bim.views.activeLevel": "Active Level",
  "bim.views.rename": "Rename View",
  "bim.views.duplicate": "Duplicate View",
  "bim.views.delete": "Delete View",
  "bim.views.copySuffix": "Copy",
  "bim.spec.audit.assigned": "Assigned",
  "bim.spec.audit.unassigned": "Unassigned",
  "bim.spec.audit.orphans": "Orphans",
  "bim.spec.audit.unused": "Unused",
  "bim.spec.ui.autoAssign": "Auto-Assign",
  "bim.spec.ui.autoAssigned": "Auto-assigned {count} element types.",
  "bim.spec.ui.selectLinked": "Select Linked",
  "bim.spec.ui.takeoffCsv": "Takeoff CSV",
  "specEditor.metadataHeading": "Metadata & Submittals",
  "specEditor.fireRating": "Fire Rating",
  "specEditor.finish": "Finish",
  "specEditor.unitBasis": "Unit Basis (e.g. SF, LF, EA)",
  "specEditor.submittalPlaceholder": "Add submittal…",
  "specEditor.addSubmittal": "Add",
  "specEditor.removeSubmittal": "Remove submittal",
  "specEditor.duplicate": "Duplicate Section",
  "specEditor.delete": "Delete Section",
  "specEditor.projectHeader": "Project Header",
  "specEditor.projectName": "Project Name",
  "specEditor.projectNumber": "Project #",
  "specEditor.issueLabel": "Issue Label (e.g. CD 100%)",
  "specEditor.classification": "Classification",
  "mep.equipCsvBtn": "Equipment CSV",
  "mep.riserBtn": "Riser Diagram",
  "mep.riserEmitted": "Emitted riser diagram for {count} runs.",
  "mep.net.pressureDrop": "Pressure Drop",
  "mep.net.peakVel": "Peak Velocity",
  "mep.net.overVelocity": "{count} runs exceed velocity limits.",
  "site.drainageLabel": "Drainage arrows",
  "site.contourLabels": "Contour labels",
  "site.balanceBtn": "Auto-Balance",
  "site.balancedSummary": "Balanced cut/fill at pad elevation {elev} m.",
  "site.earthworkCsvBtn": "Earthwork CSV",
  "millwork.shopSheetBtn": "Shop Sheet",
  "millwork.shopSheetDone": "Inserted 2D millwork shop drawing sheet.",
  "millwork.bomCsvBtn": "Full BOM CSV",
  "millwork.bom.estCost": "Est. {sheets} sheets · ~${total}",
  "titleblock.firmLogo": "Firm Logo / Mark",
  "sheetPanel.org.syncIndex": "Sync Index",
  "sheetPanel.org.indexSynced": "Synced sheet index across {count} layouts.",
  "sheetPanel.batch.watermarkPlaceholder": "Watermark (e.g. PRELIMINARY)",
  "sheetPanel.batch.watermarkApply": "Watermark All",
  "sheetPanel.batch.watermarkApplied": "Applied watermark to {count} sheets.",
  "sheetPanel.batch.watermarkCleared": "Cleared watermarks on {count} sheets.",
  "bim.placement.aria": "BIM placement options",
  "bim.placement.type": "Type",
  "bim.placement.editTypes": "Edit Types…",
  "bim.placement.level": "Level",
  "bim.placement.height": "Height (mm)",
  "bim.placement.locationLine": "Location Line",
  "bim.placement.offset": "Offset",
  "bim.placement.chain": "Chain",
  "bim.placement.width": "Width (mm)",
  "bim.placement.sill": "Sill (mm)",
  "bim.placement.flip": "Flip (Space)",
  "bim.placement.flipHint": "Press Space to flip swing/hand during placement",
  "bim.placement.roofSlope": "Slope (°)",
  "bim.placement.align.wallCentre": "Wall Centerline",
  "bim.placement.align.coreCentre": "Core Centerline",
  "bim.placement.align.finishExt": "Finish Face: Exterior",
  "bim.placement.align.finishInt": "Finish Face: Interior",
  "bim.placement.align.coreExt": "Core Face: Exterior",
  "bim.placement.align.coreInt": "Core Face: Interior",
  "bim.placement.tool.wall": "Wall",
  "bim.placement.tool.door": "Door",
  "bim.placement.tool.window": "Window",
  "bim.placement.tool.opening": "Opening",
  "bim.placement.tool.column": "Column",
  "bim.placement.tool.beam": "Beam",
  "bim.placement.tool.floor": "Floor",
  "bim.placement.tool.roof": "Roof",
  "bim.assembly.modalTitle": "Type & Composite Assembly Manager",
  "bim.assembly.close": "Close",
  "bim.assembly.newType": "+ New Type",
  "bim.assembly.duplicate": "Duplicate",
  "bim.assembly.typeName": "Type Name",
  "bim.assembly.fireRating": "Fire Rating (hr)",
  "bim.assembly.loadPreset": "Preset:",
  "bim.assembly.totalThickness": "Total: {mm} mm",
  "bim.assembly.thermalSummary": "R {r} m²·K/W · U {u} W/m²·K",
  "bim.assembly.layersHeading": "Composite Layers (Exterior → Interior)",
  "bim.assembly.addLayer": "+ Add Layer",
  "bim.assembly.depth": "Depth (mm)",
  "bim.assembly.material": "Material",
  "bim.assembly.saveBtn": "Save Type",
  "bim.assembly.saveAction": "Save BIM Type Assembly",
  "bim.assembly.emptyCategory": "No types in this category yet. Click + New Type to create one.",
  "bim.familyEditor.openBtn": "Visual Editor…",
  "bim.familyEditor.modalTitle": "Visual Custom Family (.amfam) Editor",
  "bim.familyEditor.planPreview": "2D Plan Preview",
  "bim.familyEditor.isoPreview": "3D Isometric Preview",
  "bim.familyEditor.name": "Family Name",
  "bim.familyEditor.discipline": "Discipline",
  "bim.familyEditor.ifcClass": "IFC Class",
  "bim.familyEditor.solidsHeading": "3D Parametric Solids",
  "bim.familyEditor.addBox": "+ Box",
  "bim.familyEditor.addCylinder": "+ Cylinder",
  "bim.familyEditor.exportBtn": "Export .amfam",
  "bim.familyEditor.saveBtn": "Save Family",
  "bim.familyEditor.saveAction": "Save Custom BIM Family",
  "bim.gesture.refuse.missingElement": "The target BIM element or level no longer exists.",
  "bim.gesture.label.levelElevation": "{name}: {from} → {to} mm",
  "bim.gesture.label.elementHeight": "Height: {from} → {to} mm",
  "bim.gesture.label.sillHeight": "Sill: {from} → {to} mm",
  "bim.gesture.action.levelElev": "Adjust Level Elevation",
  "bim.gesture.action.elementHeight": "Adjust Element Height",
  "bim.viewport.selectedBadgeMulti": "{count} BIM elements selected",
  "bim.ctx.editType": "Edit Type Assembly…",
  "bim.ctx.flipSwing": "Flip Swing / Hand",
  "bim.ctx.selectSameType": "Select Same Type",
  "bim.ctx.copyToLevels": "Copy to Levels…",
  "bim.copyLevels.modalTitle": "Copy Aligned to Selected Levels",
  "bim.copyLevels.summary": "Copy {count} selected elements (including hosted openings) to:",
  "bim.copyLevels.confirmBtn": "Copy Elements",
  "bim.copyLevels.action": "Copy Elements to Levels",
  "bim.views.underlayNone": "None",
  "bim.wizard.openBtn": "Project Setup…",
  "bim.wizard.modalTitle": "New BIM Project Setup Wizard",
  "bim.wizard.stories": "Stories",
  "bim.wizard.floorHeight": "Floor-to-Floor (mm)",
  "bim.wizard.gridX": "Grid Bays X",
  "bim.wizard.gridY": "Grid Bays Y",
  "bim.wizard.gridSpacing": "Grid Spacing (mm)",
  "bim.wizard.pocheStyle": "Cut Pochè Style",
  "bim.wizard.pocheSolid": "Solid Pochè",
  "bim.wizard.pocheHatch": "Diagonal Hatch",
  "bim.wizard.starterKit": "Starter Assembly Kit",
  "bim.wizard.kitArch": "Architectural (Full)",
  "bim.wizard.kitStruct": "Structural",
  "bim.wizard.kitMinimal": "Minimal",
  "bim.wizard.trueNorth": "True North (°)",
  "bim.wizard.includeBasement": "Include Basement Level (B1)",
  "bim.wizard.applyBtn": "Apply Project Setup",
  "bim.wizard.applyAction": "Apply BIM Project Setup",
  "cmd.bim.trim.title": "Trim / Extend Walls",
  "cmd.bim.split.title": "Split Wall",
  "cmd.bim.align.title": "Align BIM Element",
  "cmd.bim.match.title": "Match BIM Properties",
  "cmd.bim.offset.title": "Offset Wall",
  "cmd.bim.mirror.title": "Mirror BIM Elements",
  "bim.modify.prompt.pickFirstWall": "Pick first wall to trim or extend",
  "bim.modify.prompt.pickSecondWall": "Pick second wall to form corner",
  "bim.modify.prompt.pickSplitPoint": "Pick point on wall to split",
  "bim.modify.prompt.pickAlignRef": "Pick reference wall or grid line",
  "bim.modify.prompt.pickAlignTarget": "Pick BIM element to align",
  "bim.modify.prompt.pickMatchSource": "Select source BIM element to match from",
  "bim.modify.prompt.pickMatchTargets": "Select target BIM elements to apply properties",
  "bim.modify.prompt.pickWallToOffset": "Pick wall to offset",
  "bim.modify.prompt.offsetDistance": "Offset distance (mm)",
  "bim.modify.prompt.pickOffsetSide": "Pick side to offset toward",
  "bim.modify.prompt.mirrorAxisStart": "First point of mirror axis",
  "bim.modify.prompt.mirrorAxisEnd": "Second point of mirror axis",
  "bim.modify.refuse.noWallNearPoint": "No wall found near picked point.",
  "bim.modify.refuse.noRefNearPoint": "No reference wall or grid found near picked point.",
  "bim.modify.refuse.noElementNearPoint": "No BIM element found near picked point.",
  "bim.modify.refuse.trimFailed": "Could not trim or extend those walls (walls may be parallel).",
  "bim.modify.refuse.splitFailed": "Could not split wall at that point.",
  "bim.modify.refuse.alignFailed": "Could not align that element to the reference.",
  "bim.modify.refuse.matchFailed": "Could not match properties to the selected elements.",
  "bim.modify.refuse.offsetFailed": "Could not offset that wall.",
  "bim.modify.refuse.mirrorFailed": "Could not mirror the selected BIM elements.",
  "bim.modify.echo.trimmed": "Trimmed walls to corner join.",
  "bim.modify.echo.split": "Split wall cleanly ({moved} hosted openings re-hosted).",
  "bim.modify.echo.aligned": "Aligned BIM element to reference.",
  "bim.modify.echo.matched": "Matched properties onto {count} BIM elements.",
  "bim.modify.echo.offsetDone": "Created parallel offset wall at {mm} mm.",
  "bim.modify.echo.mirrored": "Mirrored {count} BIM elements.",
  "bim.placement.tool.ceiling": "Ceiling",
  "bim.placement.tool.stair": "Stair",
  "bim.placement.tool.ramp": "Ramp",
  "bim.placement.tool.railing": "Railing",
  "bim.placement.tool.curtainWall": "Curtain Wall",
  "bim.placement.tool.component": "Component",
  "bim.placement.boundaryMode": "Boundary",
  "bim.placement.boundarySketch": "Sketch Loop",
  "bim.placement.boundaryPickWalls": "Pick Walls",
  "bim.placement.prompt.pickBoundaryWalls": "Select closed perimeter walls for slab boundary",
  "bim.placement.roofOverhang": "Overhang (mm)",
  "bim.placement.tread": "Tread (mm)",
  "bim.placement.curtainSpacing": "Grid (mm)",
  "bim.placement.rotate90": "Rotate {deg}° (Space)",
  "bim.wallElev.heading": "Wall Elevation Profile",
  "bim.wallElev.sloped": "Sloped",
  "bim.wallElev.gable": "Gable",
  "bim.wallElev.parapet": "Stepped Parapet",
  "bim.wallElev.reset": "Reset Flat",
  "bim.cw.heading": "Curtain Wall Grid & Panels",
  "bim.cw.addU": "+ Vertical Split (U)",
  "bim.cw.addV": "+ Horizontal Split (V)",
  "bim.cw.panelHint": "Click a cell to cycle Glazed / Spandrel / Louver / Solid / Empty",
  "bim.mep.coordHeading": "MEP-in-BIM Coordination",
  "bim.mep.inspectorHeading": "Hosted BIM MEP Run",
  "bim.mep.runsCount": "Hosted MEP Runs",
  "bim.mep.penetrations": "Unsleeved / Total Crossings",
  "bim.mep.addDuct": "+ Hosted Duct",
  "bim.mep.cutSleeves": "Cut Wall Sleeves",
  "bim.mep.addedNotice": "Placed hosted MEP duct run on active level.",
  "bim.mep.sleevesCreated": "Cut {count} wall penetration sleeves.",
  "bim.mep.system": "System",
  "bim.mep.elevation": "Elevation (mm)",
  "bim.mep.size": "Width / Dia (mm)",
  "bim.detail.heading": "2D Detail Overlays",
  "bim.detail.kind.detailLine": "Detail Line",
  "bim.detail.kind.filledRegion": "Filled Region",
  "bim.detail.kind.insulation": "Batt Insulation",
  "bim.detail.kind.breakLine": "Break Line",
  "bim.detail.kind.calloutNote": "Callout Note",
  "bim.detail.defaultNote": "DETAIL NOTE",
  "bim.detail.remove": "Remove",
  "bim.schedule.elevationsToggle": "Elevations",
  "bim.inspector.searchPlaceholder": "Search mark, name, type, level…",
  "bim.inspector.noMatches": "No matching elements.",
  "bim.inspector.isolateCategory": "Isolate Category",
  "bim.inspector.showAllCategories": "Show All Categories",
  "collabPanel.assets.upload": "Upload Asset…",
  "collabPanel.assets.uploading": "Uploading… {pct}%",
  "collabPanel.assets.cancel": "Cancel",
  "collabPanel.assets.download": "Download",
  "collabPanel.assets.quotaExceeded": "Storage quota exceeded on server (HTTP 413). Free space or raise AMED_MAX_STORAGE_MB.",
  "collabPanel.cloud.billing": "Billing",
  "collabPanel.cloud.newProjectPlaceholder": "New project name…",
  "collabPanel.cloud.createProject": "Create",
  "collabPanel.cloud.linkSpace": "Link Space",
  "redlineOverlay.sendAllBim": "Send All to BIM",
  "redlineOverlay.toBim": "→ BIM Issue",
  "redlineOverlay.promotedCount": "Promoted {count} markups to BIM Issues.",
  "graphRecipe.heading": "Starter recipes",
  "graphRecipe.button": "Recipes…",
  "graphRecipe.load": "Load",
  "graphRecipe.louverScreen.title": "Louver Screen",
  "graphRecipe.louverScreen.desc": "Parametric vertical array of facade louver slats.",
  "graphRecipe.roofTruss.title": "Roof Truss",
  "graphRecipe.roofTruss.desc": "King-post timber or steel truss outline.",
  "graphRecipe.stairStringer.title": "Stair Stringer",
  "graphRecipe.stairStringer.desc": "Stepped array of stair treads along a rise/run vector.",
  "graphRecipe.mountingPlate.title": "Mounting Plate",
  "graphRecipe.mountingPlate.desc": "Rectangular plate with arrayed corner mounting holes.",
  "graphRecipe.enclosureBox.title": "Enclosure Box",
  "graphRecipe.enclosureBox.desc": "Hollow 3D enclosure formed by boolean cavity subtraction.",
  "graphRecipe.radialRibs.title": "Radial Ribs",
  "graphRecipe.radialRibs.desc": "Polar-rotated ribs around a central datum.",
  "graphRecipe.attractorFacade.title": "Attractor Facade",
  "graphRecipe.attractorFacade.desc": "Subdivided panel grid scaled by an attractor point.",
  "graphCode.livePreview": "Live Preview",
  "camPanel.stock.fit": "Fit Stock",
  "camPanel.stock.fitted": "Stock fitted to {w} × {h} mm.",
  "camPanel.validate.fix": "Fix",
  "camPanel.preset.applied": "Job preset applied.",
  "camPanel.preset.signVcarve": "Sign V-Carve",
  "camPanel.preset.sheetThroughCut": "Sheet Cut",
  "camPanel.preset.aluminumPocketDrill": "Alu Pocket",
  "camPanel.fdm.quality.draft": "Draft",
  "camPanel.fdm.quality.standard": "Standard",
  "camPanel.fdm.quality.fine": "Fine",
  "camPanel.fdm.quality.strong": "Strong",
  "camPanel.fdm.play": "Play",
  "camPanel.fdm.pause": "Pause",
  "specEditor.fillTemplate": "Fill 3-Part",
  "specEditor.exportSubmittals": "Submittals CSV",
  "specEditor.csiPickerLabel": "CSI section preset",
  "specEditor.addPreset": "+ Preset",
  "specEditor.completeness": "{pct}% ready · {subs} submittals",
  "specEditor.filter.all": "All",
  "specEditor.filter.active": "Active",
  "specEditor.filter.excluded": "Excluded",
  "specEditor.filter.unassigned": "Unassigned",
  "bim.familyCanvas.badge": "Editing BIM Family",
  "bim.familyCanvas.layer2d": "2D Symbol",
  "bim.familyCanvas.layer3d": "3D Solids",
  "bim.familyCanvas.connectorKind": "Connector type",
  "bim.familyCanvas.addConnector": "+ Connector",
  "bim.familyCanvas.discard": "Discard",
  "bim.familyCanvas.saveReturn": "Save & Return",
  "bim.familyCanvas.newBtn": "New in Canvas…",
  "bim.familyCanvas.openBtn": "Open in Canvas…",
  "bim.familyCanvas.canvasShort": "Canvas",
  "bim.familyCanvas.editBtn": "Edit Family in Canvas",
  "bim.familyCanvas.saveSelectionBtn": "Save Selection as BIM Family…",
  "bim.familyCanvas.exportSelectionBtn": "Export as BIM Family (.amfam)…",
  "bim.sheetComposer.openBtn": "Sheet Canvas",
  "bim.sheetComposer.composeShort": "Compose",
  "bim.sheetComposer.title": "BIM Sheet Composer",
  "bim.sheetComposer.sheetNumber": "Sheet number",
  "bim.sheetComposer.sheetName": "Sheet title",
  "bim.sheetComposer.paperSize": "Paper size",
  "bim.sheetComposer.snapGrid": "Snap 10 mm",
  "bim.sheetComposer.autoArrange": "Auto-Arrange",
  "bim.sheetComposer.placeViewPlaceholder": "+ Place View…",
  "bim.sheetComposer.publishPdf": "Publish PDF",
  "bim.sheetComposer.published": "Published {number}.pdf",
  "bim.sheetComposer.selectedVp": "Selected Viewport",
  "bim.sheetComposer.unplacedViews": "Unplaced Views",
  "bim.sheetComposer.showTitle": "Show view title",
  "bim.sheetComposer.activateView": "Open View to Annotate",
  "bim.sheetComposer.missingFields": "Missing fields: {count}",
  "bim.sheetComposer.emptySheet": "Select a view to place on this sheet",
  "bim.sheetComposer.scale": "View scale",
  "bim.sheetComposer.detailLevel": "Detail level",
  "bim.sheetComposer.widthMm": "W (mm)",
  "bim.sheetComposer.heightMm": "H (mm)",
  "bim.sheetComposer.placeBtn": "Place",
  "bim.detail.promptStart": "Specify start point:",
  "bim.detail.promptNext": "Specify next point:",
  "bim.detail.promptCorner1": "Specify first corner:",
  "bim.detail.promptCorner2": "Specify opposite corner:",
  "bim.detail.promptEnd": "Specify end point:",
  "bim.detail.promptLeaderStart": "Specify arrow point:",
  "bim.detail.promptLeaderEnd": "Specify note position:",
  "bim.detail.promptNoteText": "Note text:",
  "bim.detail.added": "Added {kind} detail overlay.",
  "bim.detail.widthLabel": "Batt (mm)",
  "bim.detail.patternLabel": "Region fill",
  "bim.detail.pattern.hatch": "Hatch",
  "bim.detail.pattern.solid": "Solid",
  "bim.detail.pattern.mask": "Mask",
  "bim.detail.drawHint": "Click a tool below, then pick points in the active 2D view.",
  "blockEdit.banner.blockBadge": "Editing Block",
  "blockEdit.banner.componentBadge": "Editing Component",
  "blockEdit.banner.mode2d": "2D Canvas",
  "blockEdit.banner.modeGraph": "Node Graph",
  "blockEdit.banner.addParam": "+ Parameter",
  "blockEdit.banner.discard": "Discard",
  "blockEdit.banner.saveClose": "Save & Close",
  "blockEdit.ctx.edit": "Edit \"{name}\"…",
  "blockEdit.ctx.explode": "Explode",
  "blockEdit.ctx.resetParams": "Reset Parameters",
  "propPanel.block.group": "Block / Component",
  "propPanel.block.editDef": "Edit Definition",
  "propPanel.block.resetParams": "Reset Defaults",
  "blocksPanel.searchPlaceholder": "Filter blocks…",
  "blocksPanel.filter.all": "All",
  "blocksPanel.filter.blocks": "Blocks",
  "blocksPanel.filter.components": "Components",
  "blocksPanel.filter.xrefs": "Xrefs",
  "blocksPanel.noMatches": "No matching blocks.",
  "bim.cd.backRef": "See {index}/{sheet}",
  "bim.mep.resolveClashes": "Auto-Avoid Clashes",
  "bim.mep.clashesResolved": "Adjusted {adjusted} runs ({remaining} remaining).",
  "bim.familyCanvas.applySize": "Apply Size",
  "bim.familyCanvas.addType": "+ Type Size",
  "bim.familyCanvas.typesBadge": "{count} types",
  "bim.starter.toggle": "Starter Library",
  "bim.starter.heading": "Parametric Starter Library (.amfam)",
  "bim.starter.importBtn": "Import",
  "bim.starter.importCanvasBtn": "Import & Edit",
  "bim.starter.imported": "Imported {name}.",
  "bim.families.typeVariant": "Type variant",
  "bim.sheetTab.openBtn": "Open Tab",
  "bim.sheetTab.badge": "Live Sheet",
  "bim.sheetTab.refresh": "Refresh",
  "bim.sheetTab.backToModel": "Back to Model",
  "bim.sheets.exportDwgSet": "Export Set (DWG)",
  "bim.sheets.exportDwgSetDone": "Exported {count} sheets to DWG.",
  "bim.workset.autoSyncLocks": "Auto-sync locks",
  "bim.workset.conflictBadge": "Conflict",
  "bim.sheetComposer.redlinesToggle": "Redlines ({count})",
  "bim.sheetComposer.sheetRedlines": "Sheet Redlines",
  "bim.redline.promoteBtn": "Promote",
  "bim.schedule4d.linkSheet": "Link 4D to Sheet",
  "bim.schedule4d.linkedSheet": "Linked 4D phasing plan to sheet {sheet}.",
  "bim.views.cut3dActiveView": "Cut 3D by View",
  "bim.sheetTab.jumpView": "Jump to View…",
  "bim.detail.componentLabel": "2D detail component",
  "bim.detail.insertBtn": "Insert Detail",
  "bim.sheetComposer.specAlerts": "Spec Alerts: {count}",
  "bim.sheetComposer.importXfdf": "Import XFDF",
  "bim.sheetComposer.exportStatus": "Export Status",
  "bim.sheetComposer.redlineExported": "Exported redline status report.",
  "bim.sheetComposer.xfdfImported": "Imported {count} markups.",
  "bim.schedule4d.exportPackage": "Export 4D Package",
  "bim.schedule4d.packageExported": "Exported {fileName}.",
  "camPanel.verifyGcode.btn": "Verify G-Code",
  "camPanel.verifyGcode.pass": "OK · {count} moves verified.",
  "camPanel.verifyGcode.warn": "Warnings: {count} issues found.",
  "camPanel.verifyGcode.meta": "{arcs} arcs · ~{sec}s",
  "renderPanel.uv.scale": "UV Scale",
  "renderPanel.uv.rotation": "UV Rotation",
  "renderPanel.uv.materialKey": "Material name…",
  "renderPanel.uv.applyOverride": "Override",
  "renderPanel.uv.clearOverride": "Reset",
  "bim.sheetComposer.planroomCode": "Planroom code",
  "bim.sheetComposer.pullPlanroom": "Pull",
  "bim.sheetComposer.planroomPulled": "Pulled {count} markups.",
  "bim.schedule4d.pushSpace": "Push 4D to Space",
  "bim.schedule4d.pushedSpace": "Pushed {name} to Draft Space.",
  "bim.takeoff.preset": "Quantity Takeoff & Cost",
  "bim.takeoff.category": "Category",
  "bim.takeoff.count": "Count",
  "bim.takeoff.unit": "Unit",
  "bim.takeoff.quantity": "Qty",
  "bim.takeoff.unitRate": "Unit Rate",
  "bim.takeoff.totalCost": "Total",
  "bim.takeoff.grandTotal": "Grand Total: {total}",
  "bim.takeoff.exportCsv": "Takeoff CSV",
  "bim.takeoff.exported": "Exported quantity takeoff CSV.",
  "bim.views.newFramingPlan": "+ Framing Plan",
  "bim.familyCanvas.formulas": "Formulas",
  "bim.familyCanvas.applyFormulas": "Eval",
  "bim.familyCanvas.formulaError": "Formula error: {error}",
  "bim.sectionEdit.lateralTitle": "Lateral Shift (mm)",
  "bim.sectionEdit.shift": "Shift",
  "bim.sectionEdit.shifted": "Shifted {delta} mm (pos {pos} mm)",
  "bim.sectionEdit.refused": "Cannot shift: {reason}",
  "camPanel.fdm.packPlate": "Pack Plate",
  "camPanel.fdm.packSummaryFit": "Packed: {count} — {w} × {d} mm (fits bed)",
  "camPanel.fdm.packSummaryOverflow": "Packed: {count} — {w} × {d} mm (exceeds bed)",
  "settings.plugins.scan": "Scan Plugins",
  "settings.plugins.scanSummary": "{total} found ({accepted} ready, {pending} pending, {rejected} rejected)",
  "settings.plugins.scanProblem": "Plugin scan: {problem}",
  "bim.takeoff.ratePreset": "Rate tier",
  "bim.takeoff.tier.standard": "Standard (1.0×)",
  "bim.takeoff.tier.economy": "Economy (0.8×)",
  "bim.takeoff.tier.commercial": "Commercial (1.35×)",
  "bim.views.sectionNudge": "Section cut",
  "bim.views.sectionFlip": "Flip Cut",
  "bim.views.elevDirection": "Facing",
  "bim.views.submittalZip": "Submittal Package (.zip)",
  "bim.views.submittalZipDone": "Exported {fileName} ({files} files).",
  "bim.spec.ui.isolateMatches": "Isolate in View",
  "bim.spec.ui.isolatedCount": "Isolated: {count}.",
  "bim.sheetTab.vpScale": "Viewport scale",
  "camPanel.fdm.partOverrides": "Per-part overrides",
  "renderPanel.quickLooks": "Quick looks",
  "renderPanel.look.clayAo": "Clay + AO",
  "renderPanel.look.studioPbr": "Studio PBR",
  "renderPanel.look.ink": "Ink Line",
  "renderPanel.quickCameras": "Quick cameras",
  "renderPanel.cam.iso": "Iso",
  "renderPanel.cam.front": "Front",
  "renderPanel.cam.top": "Top",
  "renderPanel.cam.eye": "Eye-Level",
  "settings.plugins.approvedHeading": "Approved plugins ({count})",
  "settings.plugins.revoke": "Revoke",
  "sheetStudio.title": "Sheets Studio",
  "sheetStudio.viewGrid": "Grid View",
  "sheetStudio.viewSheet": "Sheet View",
  "sheetStudio.prev": "Previous sheet",
  "sheetStudio.next": "Next sheet",
  "sheetStudio.newSheet": "+ New Sheet",
  "sheetStudio.backToModel": "Model View",
  "sheetStudio.openPaperSpace": "2D Paper Space",
  "sheetStudio.publishPdf": "Publish PDF",
  "sheetStudio.autoArrange": "Auto-Arrange",
  "sheetStudio.emptySet": "No sheets yet — create your first sheet to start laying out views.",
  "sheetStudio.addViewsHeading": "Add Views & Cuts",
  "sheetStudio.placeOnSheet": "+ Place",
  "sheetStudio.placedBadge": "Placed",
  "sheetStudio.newSectionCut": "+ Section Cut",
  "sheetStudio.newElevation": "+ Elevation",
  "sheetStudio.addViewportHeading": "Add Model Viewports",
  "sheetStudio.addPlanVp": "+ Plan View",
  "sheetStudio.addFrontVp": "+ Front View",
  "sheetStudio.addRightVp": "+ Right View",
  "sheetStudio.addIsoVp": "+ 3D Isometric",
  "sheetStudio.selectedVpHeading": "Selected Viewport",
  "sheetStudio.removeVp": "Remove from Sheet",
  "sheetStudio.clickToExpand": "Click a sheet to expand & edit",
  "sheetStudio.viewportsCount": "{count} viewports",
  "specStudio.title": "Specifications Studio",
  "specStudio.backToModel": "Model View",
  "specStudio.sectionsHeading": "Specification Sections",
  "specStudio.materialsHeading": "Materials & Assemblies",
  "specStudio.drawingMaterials": "Drawing Materials",
  "specStudio.bimTypes": "BIM Types & Layers",
  "specStudio.noMaterials": "No materials in this drawing yet.",
  "specStudio.addQuickMaterial": "+ Add Material",
  "specStudio.assignSpec": "Assign Spec",
  "specStudio.clearSpec": "Clear",
  "specStudio.unassigned": "Unassigned",
  "specStudio.selectSectionPrompt": "Select a specification section on the left to edit and assign it to materials.",
  "sheetStudio.openStudio": "Sheets Studio",
  "sheetStudio.duplicate": "Duplicate",
  "sheetStudio.delete": "Delete",
  "sheetStudio.moveUp": "Move Up",
  "sheetStudio.moveDown": "Move Down",
  "sheetStudio.titleblockHeading": "Titleblock Fields",
  "sheetStudio.publishSet": "Publish Set PDF",
  "sheetStudio.addSchedule": "+ Schedule",
  "sheetStudio.addDetailCallout": "+ Detail Callout",
  "sheetStudio.detailScale": "Detail Scale",
  "sheetStudio.projectName": "Project Name",
  "sheetStudio.projectNumber": "Project Number",
  "sheetStudio.clientName": "Client",
  "sheetStudio.drawnBy": "Drawn By",
  "sheetStudio.checkedBy": "Checked By",
  "sheetStudio.issueDate": "Issue Date",
  "sheetStudio.vpScale": "Viewport Scale",
  "specStudio.openStudio": "Specs Studio",
  "specStudio.tabEditor": "Editor",
  "specStudio.tabAudit": "Audit",
  "specStudio.bulkAssign": "Bulk Assign",
  "specStudio.bulkAssigned": "Assigned active spec to {count} items.",
  "specStudio.importAmspec": "Import .amspec",
  "specStudio.exportAmspec": "Export .amspec",
  "specStudio.auditClean": "No specification issues found.",
  "specStudio.auditUnassignedTypes": "Unassigned BIM Types",
  "specStudio.auditUnassignedMaterials": "Unassigned Materials",
  "specStudio.auditOrphans": "Orphaned References",
  "schedulesStudio.title": "Schedules Studio",
  "schedulesStudio.openStudio": "Schedules Studio",
  "schedulesStudio.backToModel": "Model View",
  "schedulesStudio.placeOnSheet": "Place on Sheet",
  "schedulesStudio.renumberMarks": "Renumber Marks",
  "schedulesStudio.exportCsv": "Export CSV",
  "schedulesStudio.rowsCount": "{count} rows",
  "schedulesStudio.cadSummaryLayers": "Layers",
  "schedulesStudio.cadSummaryBlocks": "Blocks",
  "schedulesStudio.cadSummaryEntities": "Entities",
  "camStudio.title": "CAM & 3D Print Studio",
  "camStudio.modeFdm": "3D Print (FDM)",
  "camStudio.modeCnc": "CNC / Laser",
  "camStudio.backToModel": "Model View",
  "camStudio.slice": "Slice",
  "camStudio.packPlate": "Auto-Pack Plate",
  "camStudio.exportGcode": "Export G-Code",
  "camStudio.export3mf": "Export 3MF",
  "camStudio.setupSheetPdf": "Setup Sheet PDF",
  "camStudio.layerScrub": "Layer {current} / {total}",
  "camStudio.addOp": "+ Operation",
  "camStudio.noOps": "No toolpath operations yet. Add an operation to preview.",
  "camStudio.buildPlateHeading": "Build Plate",
  "camStudio.metricsHeading": "Print & Job Metrics",
  "renderStudio.title": "Render Studio",
  "renderStudio.backToModel": "Model View",
  "renderStudio.capturePng": "Capture PNG",
  "renderStudio.bookmarksHeading": "Camera Bookmarks",
  "renderStudio.saveBookmark": "+ Save Camera",
  "renderStudio.environmentHeading": "Sun & Environment",
  "renderStudio.materialsHeading": "Materials",
  "renderStudio.assignSelected": "Assign",
  "renderStudio.noMaterials": "No materials yet. Add a preset below.",
  "bim.views.createDetailCallout": "+ Detail Callout",
  "bim.views.openSheetsStudio": "Open in Sheets",
  "bim.familyCanvas.split3d": "Split 2D + 3D",
  "blockEdit.banner.split3d": "Split 2D + 3D",
  "bim.families.viewList": "List",
  "bim.families.viewGrid": "Grid",
  "renderStudio.solarDates": "Solar Date",
  "renderStudio.turntable": "Turntable",
  "renderStudio.clickToAssign": "Click to Assign",
  "renderStudio.selectedCount": "{count} selected",
  "camStudio.toolpathPlayback": "Playback {pct}%",
  "camStudio.warningsHeading": "Warnings",
  "camStudio.partOverrides": "Part Overrides",
  "schedulesStudio.grouped": "Grouped",
  "schedulesStudio.itemized": "Itemized",
  "schedulesStudio.columns": "Columns",
  "schedulesStudio.totals": "Totals",
  "schedulesStudio.cobieCsv": "COBie CSV",
  "sheetStudio.revisionsHeading": "Revisions",
  "sheetStudio.cadTitleblock": "Titleblock",
  "sheetStudio.openSchedules": "Schedules Studio",
  "coordStudio.title": "Coordination & Clash Studio",
  "coordStudio.openStudio": "Coordination Studio",
  "coordStudio.runCheck": "Run Clash Check",
  "coordStudio.clearanceMm": "Clearance (mm)",
  "coordStudio.includeSame": "Same discipline",
  "coordStudio.placeMarkers": "Place Markers",
  "coordStudio.exportBcf": "Export BCF",
  "coordStudio.noClashes": "No clashes detected. Run a check to inspect intersections.",
  "siteStudio.title": "Site & Civil Studio",
  "siteStudio.openStudio": "Site Studio",
  "siteStudio.contourInterval": "Contour (m)",
  "siteStudio.padElevation": "Pad Elev (m)",
  "siteStudio.autoBalance": "Auto-Balance",
  "siteStudio.applyModel": "Apply to Model",
  "siteStudio.exportCsv": "Earthwork CSV",
  "siteStudio.surveyPoints": "Survey CSV",
  "siteStudio.setbacks": "Setbacks (mm)",
  "siteStudio.metricsHeading": "Earthwork & Slope",
  "siteStudio.layerContours": "Contours",
  "siteStudio.slopeHeatmap": "Slope Heatmap",
  "millworkStudio.title": "Millwork & Casework Studio",
  "millworkStudio.openStudio": "Millwork Studio",
  "millworkStudio.tabNesting": "Sheet Nesting",
  "millworkStudio.tabElevation": "Elevation & Parts",
  "millworkStudio.tabBom": "Hardware & Cost",
  "millworkStudio.sendToCam": "Send to CAM Studio",
  "millworkStudio.insertShopSheet": "Shop Drawing",
  "millworkStudio.sheetSize": "Sheet (mm)",
  "millworkStudio.utilization": "Yield {pct}%",
  "millworkStudio.sheetsCount": "{count} sheets",
  "millworkStudio.unplaced": "Unplaced: {count}",
  "mepStudio.title": "MEP Systems Studio",
  "mepStudio.openStudio": "MEP Studio",
  "mepStudio.tabRiser": "Riser Schematic",
  "mepStudio.tabRuns": "Runs & Sizing",
  "mepStudio.tabEquipment": "Equipment",
  "mepStudio.addSampleRun": "Add Sample Run",
  "mepStudio.checkClearances": "Check Clearances",
  "mepStudio.openCoordination": "Coordination Studio",
  "mepStudio.velocityWarning": "Over velocity: {count}",
  "mepStudio.emptyRuns": "Add a run or extract from selected lines to inspect sizing and riser diagrams.",
  "specStudio.coverageSummary": "Coverage: {assigned}/{total}",
  "specStudio.missingBadge": "Missing spec: {count}",
  "specStudio.openSchedules": "Schedules Studio",
  "camStudio.gcodePreview": "G-code Line {line}/{total}",
  "schedulesStudio.locateInModel": "Locate in Model",
  "specStudio.locateInModel": "Locate in Model",
  "millworkStudio.runHeading": "Cabinet Run",
  "millworkStudio.addToRun": "Add to Run",
  "millworkStudio.clearRun": "Clear Run",
  "millworkStudio.runCount": "{count} cabinets in run",
  "siteStudio.dragPadHint": "Drag pad to adjust cut/fill",
  "camStudio.play": "Play",
  "camStudio.pause": "Pause",
  "bim.viewTemplates.editBtn": "Edit Templates…",
  "bim.viewTemplates.modalTitle": "View Templates & Graphic Overrides",
  "bim.viewTemplates.categoryOverrides": "Category Overrides",
  "bim.viewTemplates.hidden": "Hidden",
  "bim.viewTemplates.halftone": "Halftone",
  "bim.viewTemplates.applySelected": "Apply to Selected Views",
  "bim.viewTemplates.deleteBtn": "Delete",
  "sheetsStudio.snapToMargins": "Snap to margins",
  "specStudio.highlightUnassigned": "Highlight Unassigned",
  "specStudio.assignSelected": "Assign to Selection",
  "specStudio.assignedSelected": "Assigned spec to {count} selected.",
  "specStudio.noneUnassigned": "All model elements have specs assigned.",
  "renderStudio.compareAb": "Compare A/B",
  "renderStudio.slotA": "Slot A",
  "renderStudio.slotB": "Slot B",
  "renderStudio.captureSlotA": "Capture A",
  "renderStudio.captureSlotB": "Capture B",
  "renderStudio.compareHint": "Capture Slot A and Slot B (or save bookmarks) to compare renders side-by-side.",
  "mepStudio.addFixture": "+ Fixture",
  "mepStudio.autoRoute": "Auto-Route",
  "mepStudio.fixturesCount": "{count} fixtures",
  "mepStudio.routedCount": "Auto-routed {count} MEP segments.",
  "millworkStudio.exportDxf": "Export DXF",
  "millworkStudio.dxfExported": "Exported nested cut-sheets DXF ({count} sheets).",
  "siteStudio.exportGeoJson": "GeoJSON",
  "siteStudio.exportLandXml": "LandXML",
  "siteStudio.exportedGeoJson": "Exported site contours & pad GeoJSON.",
  "siteStudio.exportedLandXml": "Exported graded surface LandXML.",
  "schedulesStudio.exportXlsx": "Export XLSX",
  "schedulesStudio.xlsxExported": "Exported multi-tab schedule workbook (.xlsx).",
  "specStudio.exportXlsx": "Export XLSX",
  "specStudio.xlsxExported": "Exported specification workbook (.xlsx).",
  "cmd.settings.performanceMode.title": "Performance Mode",
  "cmd.view.walkthrough.title": "Walkthrough",
  "perfMode.prompt": "Performance mode <{current}>",
  "perfMode.invalid": "Choose one of: {choices}.",
  "perfMode.set": "Performance mode set to {mode}.",
  "3d.performanceMode.label": "Performance mode",
  "3d.performanceMode.hint": "Balances pixel ratio, shadows, SSAO, and sub-pixel culling for low-power laptops or full workstation fidelity.",
  "3d.perfMode.auto": "Auto",
  "3d.perfMode.balanced": "Balanced",
  "3d.perfMode.lowPower": "Low-Power",
  "3d.perfMode.highQuality": "High Quality",
  "view3d.btn.walk": "Walk",
  "view3d.btn.exitWalk": "Exit Walk",
  "view3d.tip.walkthrough": "Interactive First-Person Walkthrough (WASD + Mouse / PlayStation & Xbox Gamepad)",
  "walkthrough.echo.toggled": "Toggled 3D first-person walkthrough (WASD + Mouse or Gamepad).",
  "walkthrough.hud.title": "Walkthrough",
  "walkthrough.hud.modeWalk": "Walk (G)",
  "walkthrough.hud.modeFly": "Fly (G)",
  "walkthrough.hud.collisionOn": "Collision: On",
  "walkthrough.hud.collisionOff": "Collision: Off",
  "walkthrough.hud.speed": "{speed} m/s",
  "walkthrough.hud.gamepad": "Controller: {name}",
  "walkthrough.hud.wasdHint": "WASD + Mouse / Connect Gamepad",
  "walkthrough.hud.exit": "Exit (Esc)",
  "walkthrough.echo.shotSaved": "Saved walkthrough camera \"{name}\".",
  "walkthrough.echo.pathSaved": "Saved {count} walkthrough keyframes as bookmarks.",
  "walkthrough.hud.shot": "+ Shot",
  "walkthrough.hud.record": "Record",
  "walkthrough.hud.stopRec": "Stop ({count})",
  "sheetStudio.stampAdded": "Added {kind} detail stamp.",
  "sheetStudio.stampBreakline": "+ Breakline",
  "sheetStudio.stampInsulation": "+ Insulation",
  "sheetStudio.stampSection": "+ Section",
  "sheetStudio.editDetailView": "Edit Detail View",
  "schedulesStudio.bulkFillLabel": "Bulk fill:",
  "schedulesStudio.bulkFillColumn": "Bulk fill column",
  "schedulesStudio.bulkFillValue": "Value for filtered rows",
  "schedulesStudio.bulkFillApply": "Apply to Filtered",
  "schedulesStudio.bulkFilled": "Updated {count} rows.",
  "collabPanel.worksets.heading": "BIM Area / Workset Assignments",
  "collabPanel.worksets.areaPlaceholder": "Zone or floor (e.g. L1)",
  "collabPanel.worksets.ownerPlaceholder": "Assignee",
  "collabPanel.worksets.assignBtn": "Assign",
  "collabPanel.worksets.statusOpen": "Open",
  "collabPanel.worksets.statusOut": "Checked Out",
  "collabPanel.worksets.statusReview": "In Review",
  "graphCode.validSummary": "Valid: {nodes} nodes, {wires} wires",
  "graphCode.errorDetail": "Line {line}: {detail}",
  "propPanel.openNodeGraph": "Open Graph / Code…",
  "view3d.perfBadge": "{fps} FPS · {calls} draws",
  "walkthrough.hud.play": "Play",
  "walkthrough.hud.stopPlay": "Stop",
  "walkthrough.hud.settings": "Settings",
  "walkthrough.echo.needBookmarks": "Record a path or save at least 2 camera bookmarks to play back.",
  "walkthrough.settings.speed": "Speed ({value}×)",
  "walkthrough.settings.sensitivity": "Look ({value}×)",
  "walkthrough.settings.invertY": "Invert Y look",
  "walkthrough.settings.legend": "Pad: L-Stick move · R-Stick look · L3 sprint · Circle Walk/Fly · Triangle Shot · L1/R1 Bookmarks",
  "view3d.btn.ao": "AO",
  "view3d.tip.ao": "Toggle ambient occlusion",
  "view3d.aria.shadowRes": "Shadow map resolution",
  "walkthrough.settings.deadzone": "Pad deadzone ({value})",
  "walkthrough.settings.rumble": "Controller rumble",
  "walkthrough.settings.playbackMode": "Playback",
  "walkthrough.settings.modeOnce": "Once",
  "walkthrough.settings.modeLoop": "Loop",
  "walkthrough.settings.modePingPong": "Ping-pong",
  "walkthrough.settings.keyframes": "Keyframes ({count})",
  "sheetStudio.stampPreview": "Stamp Preview",
  "sheetStudio.linkedIssues": "Clouds: {count}",
  "bim.bulk.heading": "Bulk Edit ({count} selected)",
  "bim.bulk.type": "Bulk type",
  "bim.bulk.level": "Bulk level",
  "bim.bulk.spec": "Bulk specification",
  "bim.bulk.assignSpec": "Assign spec…",
  "bim.bulk.flipHand": "Flip Hand",
  "bim.bulk.flipFacing": "Flip Facing",
  "sheetStudio.quickNumber": "No.",
  "sheetStudio.quickTitle": "Title",
  "sheetStudio.placeExistingView": "Place existing view…",
  "specStudio.schedCheckLabel": "Schedule spec check:",
  "specStudio.fillMissingBtn": "Fill",
  "specStudio.assignedCategory": "Assigned spec to {count} {category} elements.",
  "specStudio.addCustom": "+ Custom",
  "specStudio.exportMenu": "Export",
  "specStudio.tabLinked": "Linked ({count})",
  "specStudio.linkedEmpty": "No materials, BIM types, or wall layers are linked to this section yet.",
  "specStudio.armedPrefix": "Armed:",
  "specStudio.filterMaterials": "Filter materials & types…",
  "specStudio.filterAll": "All",
  "specStudio.filterUnassigned": "Unassigned",
  "specStudio.filterLinked": "Linked",
  "specStudio.dropHint": "Drag a section here or click Assign",
  "specStudio.emptyHint": "Start a CSI MasterFormat project manual from a starter set, import an .amspec file, or add a custom section.",
  "specStudio.prevSection": "Prev",
  "specStudio.nextSection": "Next",
  "specModal.openBtn": "+ Add Sections",
  "specModal.title": "Add Specification Sections",
  "specModal.tabCatalog": "Catalog",
  "specModal.tabCustom": "Custom",
  "specModal.tabGaps": "Model Gaps ({count})",
  "specModal.addedBadge": "In Manual",
  "specModal.addSelected": "Add Selected ({count})",
  "specModal.createAndLink": "Create & Link",
  "specModal.addToDiv": "Add section to division",
  "bim.levelsModal.title": "Levels & Datums",
  "bim.levelsModal.story": "Story",
  "bim.levelsModal.addPlan": "+ Plan",
  "bim.levelsModal.autoPlan": "Create floor plan",
  "bim.levelsModal.addBtn": "+ Add Level",
  "bim.createViewModal.title": "Create View",
  "bim.createViewModal.kind": "View Type",
  "bim.createViewModal.openAfter": "Open view after creating",
  "bim.createViewModal.createBtn": "Create",
  "bim.phasingModal.title": "Phasing & Design Options",
  "bim.phasingModal.phasesHeading": "Project Phases",
  "bim.phasingModal.demolishSelected": "Demolish Selected",
  "bim.phasingModal.addPhase": "+ Add Phase",
  "bim.phasingModal.optionsHeading": "Design Option Sets",
  "bim.phasingModal.optionSetName": "Option set name…",
  "bim.phasingModal.addOptionSet": "+ Add Set",
  "bim.phasingModal.acceptPrimary": "Accept Primary",
  "bim.exportModal.title": "Publish & IFC Exchange",
  "bim.exportModal.tabPublish": "Publish",
  "bim.exportModal.tabIfc": "IFC",
  "bim.exportModal.noSheets": "No sheets created yet.",
  "bim.exportModal.openSheetStudio": "Open Sheets Studio",
  "bim.exportModal.ifcHint": "Export or import open-BIM IFC4 / IFC4X3_ADD2 models with full level, type, and property fidelity.",
  "bim.exportModal.exportIfc": "Export IFC",
  "bim.exportModal.importIfc": "Import IFC",
  "bim.quickDialogs.newSheetTitle": "New Sheet & Place View",
  "bim.quickDialogs.noView": "Empty sheet",
  "bim.quickDialogs.tagAllTitle": "Tag All in Active View",
  "bim.quickDialogs.applyTags": "Tag Selected Categories",
  "bim.quickDialogs.specAssignTitle": "Assign Specification to Selection",
  "camStudio.slicing": "Slicing…",
  "camStudio.fdmEstimate": "{grams} g · ~{mins} min",
  "camStudio.staleToolpaths": "Geometry changed",
  "camStudio.refreshToolpaths": "Refresh",
  "camStudio.toolpathsRefreshed": "Toolpath status refreshed.",
  "sheetStudio.publishCdSet": "Publish CD Set",
  "sheetStudio.publishingCd": "CD {pct}",
  "sheetStudio.cdSetExported": "Exported CD set package ({count} files).",
  "sheetStudio.indexBadge": "{count} sheets · {views} views",
  "sheetStudio.unplacedViews": "Unplaced Views ({count})",
  "sheetStudio.placeBtn": "+ Place",
  "walkthrough.hud.export": "Export",
  "walkthrough.echo.framesExported": "Exported {count} walkthrough PNG frames.",
  "view3d.lowPowerHint.text": "Low FPS detected. Switch to Low-Power mode for smoother frames?",
  "view3d.lowPowerHint.enable": "Switch to Low-Power",
  "view3d.lowPowerHint.dismiss": "Dismiss",
  "schedulesStudio.filterNamePlaceholder": "Preset name…",
  "schedulesStudio.saveFilterBtn": "Save Filter",
  "schedulesStudio.filterSaved": "Saved filter preset \"{name}\".",
  "schedulesStudio.summaryTotal": "Total: {total}",
  "coordStudio.batchOwnerPlaceholder": "Assign filtered clashes to…",
  "coordStudio.batchAssignBtn": "Assign Owner",
  "coordStudio.batchAssigned": "Assigned {count} clashes to {owner}.",
  "bim.viewKind.plan": "Floor Plan",
  "bim.viewKind.rcp": "Reflected Ceiling Plan",
  "bim.viewKind.framing": "Framing Plan",
  "bim.viewKind.threeD": "3D View",
  "bim.viewKind.section": "Section",
  "bim.viewKind.elevation": "Elevation",
  "bim.viewKind.callout": "Detail / Callout",
  "bim.viewKind.legend": "Legend / Drafting View",
  "bim.createViewModal.placeOnSheet": "Place on sheet (optional)",
  "bim.gridOpt.auto": "Auto",
  "bim.gridOpt.start": "Start",
  "bim.gridOpt.end": "End",
  "bim.specAssign.selectionTab": "Selection",
  "bim.specAssign.categoryTab": "By Category",
  "bim.specAssign.applyCategory": "Assign to {category}: {count}",
  "bim.toolOptions.applyOffset": "Apply",
  "bim.wizard.projectName": "Project Name",
  "bim.wizard.projectNumber": "Project Number",
  "bim.wizard.floorHeightFt": "Floor-to-Floor (ft)",
  "bim.wizard.gridSpacingFt": "Grid Spacing (ft)",
  "bim.wizard.head.project": "Project",
  "bim.wizard.head.building": "Building & Grids",
  "renderStudio.pt.toggle": "Path Trace",
  "renderStudio.pt.samples": "Samples",
  "renderStudio.pt.bounces": "Bounces",
  "renderStudio.pt.denoise": "Denoise",
  "renderStudio.pt.pause": "Pause",
  "renderStudio.pt.resume": "Resume",
  "renderStudio.pt.resync": "Re-sync",
  "renderStudio.pt.hwRtBadge": "Hardware RT",
  "renderStudio.pt.gpuBadge": "GPU Path Trace",
  "renderStudio.pt.cpuBadge": "CPU Fallback",
  "renderStudio.pt.optixBadge": "OptiX AI",
  "renderStudio.pt.atrousBadge": "4-Pass À-Trous",
  "renderStudio.navHint": "Orbit: 2-finger / Right-drag / Alt+drag · Pan: Shift+swipe · Zoom: Pinch / Wheel",
  "renderStudio.exportUsd": "Export USD",
  "bim.issues.createBcf": "Create BCF Issue",
  "material.source.gltf": "glTF file",
  "material.source.usd": "USD file",
  "material.source.fbx": "FBX file",
  "material.source.mtlx": "MaterialX file",
  "convert.format.fbx": "FBX scene",
  "convert.evidence.fbxBinary": "Kaydara FBX binary header",
  "convert.evidence.fbxAscii": "FBX ASCII header",
  "fileImport.use.fbxLabel": "FBX import",
  "fileImport.refuse.notFbx": "{file} is not a valid FBX file.",
  "materialsPanel.btn.importPbr": "Import PBR / .mtlx",
  "materialsPanel.btn.shaderNodes": "Nodes",
  "materialsPanel.pbrImported": "PBR materials imported: {count}.",
  "shaderGraph.title": "Shader Nodes",
  "shaderGraph.templates": "Templates",
  "shaderGraph.addNode": "Add Node",
  "shaderGraph.apply": "Apply",
  "shaderGraph.deleteNode": "Delete node",
  "shaderGraph.preview": "Preview",
  "shaderGraph.inspector": "Node Inspector",
  "shaderGraph.disconnect": "Disconnect",
  "shaderGraph.node.output": "Principled BSDF",
  "shaderGraph.node.color": "Color",
  "shaderGraph.node.value": "Value",
  "shaderGraph.node.procedural": "Procedural",
  "shaderGraph.node.noise": "Noise",
  "shaderGraph.node.checker": "Checker",
  "shaderGraph.node.colorRamp": "Color Ramp",
  "shaderGraph.node.mixColor": "Mix Color",
  "shaderGraph.node.math": "Math",
  "materialsPanel.presets.heading": "Preset Swatches",
  "materialsPanel.presets.cat.all": "All",
  "materialsPanel.presets.cat.wood": "Wood",
  "materialsPanel.presets.cat.stone": "Stone",
  "materialsPanel.presets.cat.metal": "Metal",
  "materialsPanel.presets.cat.glass": "Glass",
  "materialsPanel.presets.cat.finish": "Finish",
  "materialsPanel.presets.savedHeading": "Saved Library",
  "renderStudio.envGallery.heading": "Environments",
  "renderStudio.envGallery.clearDaylight": "Clear Day",
  "renderStudio.envGallery.goldenHour": "Golden Hour",
  "renderStudio.envGallery.blueHour": "Blue Hour",
  "renderStudio.envGallery.overcastSoft": "Overcast",
  "renderStudio.envGallery.northLight": "North Light",
  "renderStudio.envGallery.studioWhite": "Studio",
  "renderStudio.envGallery.galleryShowroom": "Showroom",
  "renderStudio.envGallery.moonlitNight": "Moonlit",
  "renderStudio.envGallery.archInteriorDay": "Interior Day",
  "renderStudio.envGallery.archInteriorEvening": "Interior Eve",
  "renderStudio.pt.dofAperture": "Depth of Field",
  "renderStudio.pt.dofFocus": "Focus Scale",
  "renderStudio.hdr.load": "Load .hdr IBL",
  "renderStudio.hdr.clear": "Clear HDR",
  "renderStudio.turntableZip": "Turntable ZIP",
  "renderStudio.syncBimLights": "Sync BIM Lights",
  "renderStudio.pt.msPerSpp": "{ms} ms/spp",
  "renderStudio.pt.mraysPerSec": "{mrays} M rays/s",
  "renderStudio.pt.pickFocus": "Pick Focus",
  "renderStudio.pt.pickFocusActive": "Click Model…",
  "renderStudio.hdr.rotation": "HDR Rotation",
  "renderStudio.post.bloom": "Bloom",
  "renderStudio.batchBookmarks": "Bookmarks ZIP",
  "renderStudio.rtBench.run": "Benchmark",
  "renderStudio.rtBench.running": "Testing…",
  "renderStudio.mat.edit": "Edit",
  "renderStudio.mat.roughness": "Roughness",
  "renderStudio.mat.metallic": "Metallic",
  "renderStudio.mat.opacity": "Opacity",
  "renderStudio.mat.ior": "IOR",
  "cmd.file.usdout.title": "USD Export",
  "shaderGraph.op.mix": "Mix",
  "shaderGraph.op.multiply": "Multiply",
  "shaderGraph.op.add": "Add",
  "shaderGraph.op.sub": "Subtract",
  "shaderGraph.op.mul": "Multiply",
  "shaderGraph.op.invert": "Invert",
  "shaderGraph.op.power": "Power",
  "shaderGraph.op.clamp": "Clamp",
  "cmd.help.shortcuts.title": "Keyboard & Trackpad Shortcuts",
  "renderStudio.lights.heading": "Lights",
  "renderStudio.lights.point": "Point",
  "renderStudio.lights.spot": "Spot",
  "renderStudio.lights.area": "Area",
  "renderStudio.lights.place": "Click to Place Light",
  "renderStudio.lights.placeActive": "Click 3D Surface…",
  "renderStudio.lights.empty": "No local lights yet",
  "renderStudio.lights.intensity": "Intensity",
  "renderStudio.lights.cone": "Cone Angle",
  "renderStudio.lights.size": "Size",
  "renderStudio.mat.clearcoat": "Clearcoat",
  "renderStudio.sendToSheet": "Send to Sheet",
  "sheetStudio.addRenderedView": "+ Rendered View",
  "sheetStudio.renderedLabel": "Render",
  "sheetStudio.renderedViewDefaultName": "Perspective",
  "sheetStudio.renderedViewPlaced": "Placed rendered view on sheet {sheet}",
  "sheetStudio.renderedViewPlaceholder": "Placed 3D view placeholder on sheet {sheet}",
  "sheetStudio.scheduleRowsBadge": "{count} rows",
  "shortcuts.title": "Keyboard & Trackpad Shortcuts",
  "shortcuts.triggerTitle": "Keyboard & Trackpad Shortcuts (?)",
  "shortcuts.searchPlaceholder": "Filter shortcuts…",
  "shortcuts.close": "Close",
  "shortcuts.noResults": "No matching shortcuts",
  "shortcuts.group.nav3d": "3D & Trackpad Navigation",
  "shortcuts.group.draft2d": "2D Drafting & Snaps",
  "shortcuts.group.render": "Render Studio & Path Tracing",
  "shortcuts.group.bim": "BIM & Sheets",
  "shortcuts.group.general": "General & Workspace",
  "shortcuts.item.orbit3d": "Orbit 3D view",
  "shortcuts.item.pan3d": "Pan 3D view",
  "shortcuts.item.zoom3d": "Zoom at cursor",
  "shortcuts.item.altDrag3d": "Orbit / pan with drag",
  "shortcuts.item.rightDragOrbit": "Orbit with right-drag",
  "shortcuts.item.walkthrough": "Walkthrough movement",
  "shortcuts.item.drawBasic": "Line, polyline, circle",
  "shortcuts.item.modifyBasic": "Move, copy",
  "shortcuts.item.osnap": "Toggle object snap",
  "shortcuts.item.ortho": "Toggle ortho mode",
  "shortcuts.item.polar": "Toggle polar tracking",
  "shortcuts.item.panZoom2d": "Smooth pan & pinch zoom",
  "shortcuts.item.pathTrace": "Toggle progressive path tracing",
  "shortcuts.item.pickFocus": "Click-to-focus depth of field",
  "shortcuts.item.placeLight": "Click-to-place light on surface",
  "shortcuts.item.rtBench": "Run ray-tracing benchmark",
  "shortcuts.item.batchExport": "Batch render bookmarks to ZIP",
  "shortcuts.item.bimElements": "Wall, door, window, room",
  "shortcuts.item.sheetsView": "Switch to Sheets workspace",
  "shortcuts.item.renderedViewport": "Place rendered view on sheet",
  "shortcuts.item.publishPdf": "Publish sheet or set to PDF",
  "shortcuts.item.newOpen": "New / open drawing",
  "shortcuts.item.save": "Save drawing",
  "shortcuts.item.undoRedo": "Undo / redo",
  "shortcuts.item.openCheatSheet": "Toggle shortcuts cheat-sheet",
  "renderStudio.style.heading": "Stylization",
  "renderStudio.style.photoreal": "Photoreal",
  "renderStudio.style.clay": "Clay Maquette",
  "renderStudio.style.inkWash": "Ink & Wash",
  "renderStudio.style.penInk": "Pen & Ink",
  "renderStudio.style.noirInk": "Noir Ink",
  "renderStudio.style.cel": "Cel / Toon",
  "renderStudio.style.graphite": "Graphite",
  "renderStudio.style.marker": "Marker",
  "renderStudio.style.risograph": "Risograph",
  "renderStudio.style.watercolor": "Watercolor",
  "renderStudio.style.engraving": "Engraving",
  "renderStudio.style.stipple": "Stipple Ink",
  "renderStudio.style.charcoal": "Charcoal & Chalk",
  "renderStudio.style.woodblock": "Woodblock",
  "renderStudio.style.silkscreen": "Silkscreen",
  "renderStudio.style.oilImpasto": "Oil Impasto",
  "renderStudio.style.tiltShift": "Tilt-Shift",
  "renderStudio.style.solarHeatmap": "Solar Heatmap",
  "renderStudio.style.shadowCut": "Shadow Cut",
  "renderStudio.style.hatchPattern": "Hatch Overlay",
  "renderStudio.style.hatch.none": "None",
  "renderStudio.style.hatch.parallel": "Parallel 45°",
  "renderStudio.style.hatch.crossHatch": "Cross-Hatch",
  "renderStudio.style.hatch.contour": "Contour Hatch",
  "renderStudio.style.hatch.stipple": "Stipple",
  "renderStudio.style.chromaticAberration": "Chromatic Aberration",
  "renderStudio.style.parallax": "2.5D Parallax",
  "renderStudio.style.parallaxHint": "Move cursor over viewport to shift depth layers.",
  "renderStudio.style.contactSheet": "Contact Sheet",
  "renderStudio.style.parallaxZip": "Parallax ZIP",
  "renderStudio.compareLiveStyle": "Live Style A/B",
  "sheetStudio.renderedCropFill": "Fill",
  "sheetStudio.renderedCropFit": "Fit",
  "sheetStudio.renderedAspect169": "16:9",
  "renderStudio.style.blend": "Style Blend",
  "renderStudio.style.palette.heading": "Print Palette",
  "renderStudio.style.palette.classic": "Classic",
  "renderStudio.style.palette.bauhaus": "Bauhaus",
  "renderStudio.style.palette.cyanotype": "Blueprint Cyanotype",
  "renderStudio.style.palette.ochre": "Warm Ochre",
  "renderStudio.style.palette.terracottaTeal": "Terracotta & Teal",
  "renderStudio.style.parallaxWebm": "Parallax WebM",
  "renderStudio.style.batchToggle": "Batch Styles",
  "renderStudio.style.batchZip": "Export Styles ZIP",
  "renderStudio.turntableWebm": "Turntable WebM",
  "renderStudio.webmFallbackNotice": "WebM unavailable; exporting PNG ZIP instead.",
  "renderStudio.pocheColor": "Section Poché Color",
  "renderStudio.presets.heading": "Look Presets (.amren)",
  "renderStudio.presets.namePlaceholder": "Preset name...",
  "renderStudio.presets.save": "Save",
  "renderStudio.presets.import": "Import .amren",
  "renderStudio.presets.export": "Export .amren",
  "renderStudio.presets.empty": "No saved look presets yet.",
  "renderStudio.presets.saved": "Saved preset: {name}",
  "renderStudio.presets.applied": "Applied preset: {name}",
  "sheetStudio.renderedRefresh": "Refresh Render",
  "sheetStudio.renderedRefreshed": "Refreshed rendered view: {name}",
  "sheetStudio.autoSheetIndex": "Sheet {index} / {total}",
  "sheetStudio.autoRevCount": "{count} rev",
  "renderStudio.hdri.heading": "Procedural HDRIs",
  "renderStudio.hdri.studioSoftbox": "Studio Softbox",
  "renderStudio.hdri.museumSkylight": "Museum Skylight",
  "renderStudio.hdri.goldenCoast": "Golden Coast",
  "renderStudio.hdri.overcastCourtyard": "Overcast Courtyard",
  "renderStudio.hdri.twilight": "Twilight",
  "renderStudio.hdri.loaded": "Loaded HDRI: {name}",
  "renderStudio.lights.beam.wide": "Wide",
  "renderStudio.lights.beam.museum": "Museum",
  "renderStudio.lights.beam.downlight": "Downlight",
  "renderStudio.lights.beam.accent": "Accent",
  "renderStudio.lights.beam.graze": "Graze",
  "renderStudio.turntableGif": "Turntable GIF",
  "renderStudio.style.parallaxGif": "Parallax GIF",
  "renderStudio.queue.heading": "Render Queue",
  "renderStudio.queue.currentView": "Current View",
  "renderStudio.queue.add": "+ Queue",
  "renderStudio.queue.run": "Run ZIP",
  "renderStudio.queue.clear": "Clear",
  "renderStudio.queue.empty": "Queue views and styles for batch export.",
  "renderStudio.pt.highResNotice": "{res} path tracing automatically tiles exports to stay within GPU VRAM limits.",
  "sheetStudio.align.left": "Align L",
  "sheetStudio.align.centerX": "Center",
  "sheetStudio.align.top": "Align T",
  "sheetStudio.align.bottom": "Align B",
  "sheetStudio.align.distH": "Distribute H",
  "sheetStudio.align.matchScale": "Match Scale",
  "sheetStudio.addRev": "+ Rev",
  "sheetStudio.revAdded": "Added revision {rev} to sheet {sheet}",
  "renderPanel.openStudio": "Render Studio",
  "renderPanel.studioSyncHint": "Live lighting, style, and preset edits stay synced with Render Studio.",
  "renderStudio.queue.matrix": "Matrix",
  "renderStudio.queue.matrixHint": "Queue all camera bookmarks across selected styles",
  "sheetStudio.orientation.landscape": "Landscape",
  "sheetStudio.orientation.portrait": "Portrait",
  "sheetStudio.addRevActive": "Click view…",
  "renderPanel.modeCompact": "Compact",
  "renderPanel.modeFull": "Full",
  "renderStudio.recipe.competition": "Competition",
  "renderStudio.recipe.noirGraphic": "Noir Graphic",
  "renderStudio.recipe.watercolorConcept": "Watercolor",
  "renderStudio.recipe.midCenturyPoster": "Mid-Century",
  "renderStudio.recipe.daylightAudit": "Daylight Audit",
  "renderStudio.compareExportPng": "Export Split PNG",
  "sheetStudio.align.distV": "Distribute V",
  "sheetStudio.quickPdf": "Quick PDF",
  "sheetStudio.coverIndex": "Cover Index",
  "sheetStudio.coverIndexName": "Sheet Index",
  "sheetStudio.coverIndexCreated": "Created G000 Sheet Index cover sheet.",
  "renderStudio.style.outline": "Ink Outlines",
  "renderStudio.style.paperGrain": "Paper Grain",
  "renderStudio.style.depthMist": "Depth Mist",
  "renderStudio.style.colorGrade": "Color Grade",
  "renderStudio.style.grade.none": "None",
  "renderStudio.style.grade.archCool": "Arch Cool",
  "renderStudio.style.grade.kodakWarm": "Kodak Warm",
  "renderStudio.style.grade.highContrastMono": "High-Contrast Mono",
  "renderStudio.style.grade.pastelStudio": "Pastel Studio",
  "renderStudio.style.reset": "Reset",
  "cmd.material.shaderGraph.title": "Shader Graph",
  "cmd.graph.componentText.title": "Component Graph Text",
  "cmd.graph.bakeBim.title": "Bake Graph to BIM",
  "material.shaderGraph.prompt.name": "Material name",
  "material.shaderGraph.prompt.graph": "Shader graph (.shader.txt, JSON, or template id)",
  "material.shaderGraph.refuse.invalid": "Invalid shader graph: {reason}",
  "material.shaderGraph.refuse.locked": "Cannot modify locked shader nodes: {nodes}",
  "material.shaderGraph.echo.applied": "Updated shader graph for {name} ({nodes} nodes).",
  "material.shaderGraph.echo.created": "Created material {name} with shader graph ({nodes} nodes).",
  "shaderGraph.btn.askAi": "Ask AI…",
  "shaderGraph.btn.fromPhoto": "AI from Photo",
  "shaderGraph.askPrompt": "Edit the Shader Graph for material \"{name}\" using material.shaderGraph. Current graph:\n{code}",
  "shaderGraph.fromPhotoPrompt": "Create a procedural PBR Shader Graph for material \"{name}\" matching the attached photo using material.shaderGraph.",
  "shaderGraph.menu.lockAi": "Lock for AI",
  "shaderGraph.menu.unlockAi": "Unlock for AI",
  "shaderGraph.menu.group": "Set Group…",
  "shaderGraph.menu.ungroup": "Remove Group",
  "shaderGraph.group.prompt": "Group name for this shader node",
  "shaderGraph.fit": "Fit",
  "materialsPanel.badge.nodeGraph": "Shader Node Graph",
  "graphText.prompt.componentName": "Component name",
  "graphText.echo.componentApplied": "Updated component graph {name} ({count} nodes).",
  "graphBake.refuse.notBim": "Open or create a BIM (.ambd) model to bake parametric nodes.",
  "graphBake.refuse.empty": "No parametric BIM elements found in the current graph.",
  "graphBake.echo.baked": "Baked to BIM: {walls} walls, {floors} floors, {columns} columns, {beams} beams.",
  "graphRecipe.structuralBay.title": "Structural Bay",
  "graphRecipe.structuralBay.desc": "Column, beam, floor slab, and wall bay using BIM bridge nodes.",
  "graphPane.btn.aiRig": "AI Rig…",
  "graphPane.btn.bakeBim": "Bake BIM",
  "graphPane.options.heading": "Options",
  "graphPane.options.add": "+ Option",
  "graphPane.options.delete": "Delete option",
  "graphPane.aiRig.placeholder": "Describe a parametric rig (e.g. curved louvre canopy)...",
  "graphPane.aiRig.prompt": "Build a clean grouped parametric Node Graph using graph.nodeText with tuned number slider inputs for: {desc}",
  "graphPane.aiRig.send": "Ask AI",
  "graphPane.group.rename": "Rename Group…",
  "assistant.button.copyPrompt": "Copy prompt to input",
  "assistant.button.rerunPrompt": "Run prompt again",
  "assistant.button.visualCheck": "Visual Check",
  "assistant.visualCheck.prompt": "Inspect the attached viewport snapshot for visual errors, overlaps, proportions, or lighting issues, then propose fixes.",
  "assistant.diff.summary": "+{created} created · ~{modified} modified",
  "assistant.progress.label": "Round {round}/{max} · {phase}…",
  "assistant.skill.visualCritic.name": "Visual Critic",
  "assistant.skill.visualCritic.desc": "Capture the viewport, critique layout and proportions, and propose targeted fixes.",
  "assistant.skill.visualCritic.prompt": "Capture the viewport with inspectViewport:true and continue:true, critique geometry/layout/lighting against the brief, and propose fixes.",
  "assistant.skill.renderStylist.name": "AI Render Stylist",
  "assistant.skill.renderStylist.desc": "Tune shader graphs, lighting, and render stylization presets from a mood description.",
  "assistant.skill.renderStylist.prompt": "Inspect active materials and lighting, then refine PBR shader graphs via material.shaderGraph and suggest a matching render style preset.",
  "cmd.graph.parameterize.title": "Parameterize Selection",
  "graphBake.echo.bakedExtra": "Sync: {roofs} roofs, {curtainWalls} curtain walls, {rooms} rooms ({updated} updated, {removed} removed).",
  "graphRig.prompt.select": "Select objects to parameterize",
  "graphRig.refuse.noneEligible": "Select at least one plain line, circle, arc, or rectangle to parameterize.",
  "graphRig.echo.created": "Parameterized {count} objects into {nodes} graph nodes.",
  "vpMenu.parameterizeSelection": "Parameterize Selection",
  "paramHud.title": "Parametric Controls",
  "paramHud.btn.graph": "Graph",
  "graphPane.btn.liveBim": "Live BIM",
  "graphPane.options.compare": "Compare",
  "graphPane.options.optimize": "Optimize…",
  "graphPane.optimize.metric": "Metric",
  "graphPane.optimize.metric.floorArea": "Floor m²",
  "graphPane.optimize.metric.envelope": "Envelope m²",
  "graphPane.optimize.metric.ratio": "Env / Floor",
  "graphPane.optimize.metric.volume": "Volume m³",
  "graphPane.optimize.metric.entities": "Entities",
  "graphPane.optimize.metric.length": "Total length",
  "graphPane.optimize.mode": "Mode",
  "graphPane.optimize.mode.max": "Maximize",
  "graphPane.optimize.mode.min": "Minimize",
  "graphPane.optimize.mode.target": "Target",
  "graphPane.optimize.target": "Target value",
  "graphPane.optimize.solve": "Solve",
  "graphPane.optimize.done": "Saved {saved} options ({evals} evals)",
  "graphPane.compare.title": "Option Comparison",
  "graphPane.compare.copyCsv": "Copy CSV",
  "graphPane.compare.copied": "Copied CSV",
  "graphPane.compare.col.option": "Option",
  "graphPane.compare.col.entities": "Entities",
  "graphPane.compare.col.floor": "Floor m²",
  "graphPane.compare.col.env": "Env m²",
  "graphPane.compare.col.ratio": "Env/Flr",
  "graphPane.compare.col.delta": "Δ Floor",
  "shaderGraph.node.voronoi": "Voronoi",
  "shaderGraph.node.brick": "Brick",
  "shaderGraph.node.gradient": "Gradient",
  "shaderGraph.node.bumpNormal": "Bump / Normal",
  "shaderGraph.view.graph": "Graph",
  "shaderGraph.view.split": "Split",
  "shaderGraph.view.code": "<> Code",
  "shaderGraph.btn.exportMtlx": "Export .mtlx",
  "shaderGraph.export.done": "Exported {file}",
  "shaderGraph.code.valid": "Valid",
  "shaderGraph.code.apply": "Apply Code",
  "shaderGraph.code.aria": "Shader graph code (.shader.txt)",
  "cmd.bim.autoCd.title": "Auto CD Sheet Set",
  "bim.autoCd.echo.done": "Auto CD complete: {sheets} sheets, {views} views, {viewports} viewports, {dims} dims, {tags} tags.",
  "assistant.skill.cdAutoDrafter.name": "CD Auto-Drafter",
  "assistant.skill.cdAutoDrafter.desc": "Generate plans, elevations, sections, detail sheets, schedules, auto-dims, and tags, then visually verify.",
  "assistant.skill.cdAutoDrafter.prompt": "Inspect the BIM model, run bim.autoCd to generate and dimension/tag the CD sheet set, capture the viewport with inspectViewport:true to check layout overlaps, and offer bim.publish to export the PDF set.",
  "graphPane.optimize.metric.solar": "Solar kWh/m²",
  "graphPane.optimize.metric.daylight": "Daylight %",
  "graphPane.optimize.metric.carbon": "Carbon kg",
  "graphPane.compare.col.carbon": "CO₂ kg",
  "shaderGraph.node.triplanar": "Triplanar",
  "shaderGraph.node.edgeWear": "Edge Wear",
  "shaderGraph.node.aoDirt": "AO Dirt",
  "shaderGraph.node.heightBlend": "Height Blend",
  "shaderGraph.btn.live3d": "Live 3D",
  "graphRecipe.waffleFabrication.title": "Waffle Fabrication",
  "graphRecipe.waffleFabrication.desc": "Waffle rib slicer, sheet nesting pack, and laser-etch labels for CNC fabrication.",
  "cmd.view.sectionBox.title": "Section Box",
  "cmd.bim.traceWalls.title": "Trace Plan to BIM",
  "graphRecipe.siteMassing.title": "Site Massing Study",
  "graphRecipe.siteMassing.desc": "Lot setback envelope, tapered floor-plate stack, and embodied carbon.",
  "graphRecipe.structuralFrame.title": "Structural Frame FEA",
  "graphRecipe.structuralFrame.desc": "Parametric structural bay with stiffness analysis and live utilization heatmap.",
  "graphPane.optimize.metric.deflection": "Deflection (mm)",
  "graphPane.optimize.metric.utilization": "Utilization (%)",
  "graphPane.pareto.toggle": "Pareto",
  "graphPane.pareto.xAxis": "X-axis metric",
  "graphPane.pareto.xDir": "X-axis direction",
  "graphPane.pareto.yAxis": "Y-axis metric",
  "graphPane.pareto.yDir": "Y-axis direction",
  "graphPane.pareto.explore": "Explore",
  "graphPane.pareto.saveFrontier": "+ Save Frontier",
  "graphPane.pareto.chartAria": "Multi-objective Pareto trade-off scatter plot",
  "graphPane.pareto.summary": "{frontier} Pareto optimal of {total} evaluated",
  "graphPane.pareto.clickHint": "Click any dot to apply parameters",
  "renderPanel.sectionBox.presetIsoCutaway": "Iso Cutaway",
  "renderPanel.sectionBox.dollhouse": "Dollhouse",
  "sectionBox.prompt.option": "Section Box option",
  "sectionBox.echo.enabled": "3D Section Box enabled.",
  "sectionBox.echo.dollhouseOn": "3D Section Box Dollhouse auto-hide enabled.",
  "sectionBox.echo.disabled": "3D Section Box disabled.",
  "bim.trace.promptSelect": "Select 2D sketch lines, polylines, or arcs to trace into BIM",
  "bim.trace.refuse.noneEligible": "No eligible 2D curves selected to trace into BIM walls.",
  "bim.trace.echo.done": "Traced {walls} walls, {doors} doors, {windows} windows, and {rooms} rooms.",
  "assistant.skill.planToBim.name": "Plan-to-BIM",
  "assistant.skill.planToBim.desc": "Trace 2D sketch/DXF underlays or attached floor-plan images into native BIM walls, openings, and rooms.",
  "assistant.skill.planToBim.prompt": "Convert this floor plan into native BIM. If 2D sketch or DXF curves are present, run bim.traceWalls with continue:true. If an image or sketch is attached, inspect it with inspectViewport:true and author joined bim.wall, bim.door, bim.window, and bim.room elements, then offer bim.autoCd.",
} as const;

export type StringKey = keyof typeof CATALOG;
