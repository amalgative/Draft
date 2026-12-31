import type { LanguageOverlay } from "../localeMeta";

export const OVERLAY: LanguageOverlay = {
    "propBar.tip.toggle.object": "Colour, linetype, lineweight and plot style. Lit while they show. Click to show or hide them",
    "plot.followsDefaultTable": "Follows the drawing's default: colours and weights come from \"{name}\".",
    "layout.warn.ctbPenFeatures.other": "{count} pens use a virtual pen, dithering, greyscale or a line end, join or fill style, which Draft does not plot.",
    "layout.warn.ctbPenFeatures.one": "{count} pen uses a virtual pen, dithering, greyscale or a line end, join or fill style, which Draft does not plot.",
    "layout.validate.penIndex": "A colour index is a whole number from 1 to 255.",
    "layout.refuse.noColorTables": "This drawing has no colour tables — make one with {command}, or import a .ctb.",
    "layout.refuse.ctbIsStb": "That is a named plot style table (.stb), not a colour-dependent one (.ctb).",
    "layout.prompt.penIndex": "Colour index to set, 1 to 255",
    "layout.echo.ctbExported": "Colour table \"{name}\" written to {path}.",
    "layout.echo.colorTableCreated": "Colour table \"{name}\" created. Use {pen} to say what each colour plots as.",
    "layout.echo.colorTable": "Colour table \"{name}\" — {count} pens override something; every other colour plots as drawn.",
    "layout.ctb.pickLabel": "Colour-dependent pen table (.ctb)",
    "layout.plot.clause.gray": "grey",
    "plot.ink.mono.hint": "Every colour plots black. Masks and images are left as they are.",
    "plot.ink.gray.hint": "Every colour plots as its own shade of grey, so colours stay told apart. Masks and images are left as they are.",
    "plot.ink.color.hint": "Every colour plots as it is drawn.",
    "plot.ink.gray": "Grey",
    "plot.ink.color": "Colour",
    "plotModel.setupOnPaper.gray": "{paper}, {scale}, grey.",
    "plotModel.setupSheetOwnSize.gray": "{sheetLabel} at its own size, grey.",
    "plotModel.setupMakesSheet.gray": "Makes {sheetLabel} {paperName}, grey.",
    "modelPlot.setupOnto.gray": "Onto {paper}, at the scale chosen here, grey.",
    "modelPlot.setupOwnPaper.gray": "On the paper chosen here, grey.",
    "snap.center.label": "Centre",
    "layer.col.color": "Colour",
    /**
     * ⚠⚠ **This label is DISPLAY only — the prompt keyword is canonical.**
     *
     * `snap.*.label` used to be both, and translating it made British offer
     * *"Centre"* and then refuse `Center`. Two repairs were tried and the
     * survivor is the simple one: **a prompt keyword is typed input, so it never
     * translates** (`osnapTypesCommand`'s `keywordFor`), while the echo and the
     * settings panel show this.
     *
     * ⚠ The guard was blind to the whole thing: it asserted the CANONICAL label
     * is `Center`, which stayed true while British rendered otherwise. **A
     * canonical-only check cannot see an overlay.**
     */
    "snap.center.hint":
      "The centre of a circle, arc or ellipse — a point that is not on the curve itself.",
    "snap.insert.hint":
      "Where a block reference or a piece of text is anchored, which is rarely its visual centre.",
    // ⚠ DISPLAY only, exactly like `snap.center.label` above: `keywordFor` reads
    // the canonical en-US label, so a British drafter still types
    // `Geometric center` at the prompt and this is only what they READ.
    "snap.gcenter.label": "Geometric centre",
    "snapColor.theme": "Snap marker colour follows the theme.",
    "snapColor.set": "Snap marker colour: {color}.",
    "gripColor.prompt.pick": "Grip colour <{current}>",
    "gripColor.prompt.pickTheme": "Grip colour <follows the theme>",
    "gripHot.prompt.pick": "Hot grip colour <{current}>",
    "gripHot.prompt.pickTheme": "Hot grip colour <follows the theme>",
    "gripHover.prompt.pick": "Grip hover outline colour <{current}>",
    "gripHover.prompt.pickTheme": "Grip hover outline colour <follows the theme>",
    "gripColor.theme": "Grip colour follows the theme.",
    "gripColor.set": "Grip colour: {color}.",
    "gripHot.theme": "Hot grip colour follows the theme.",
    "gripHot.set": "Hot grip colour: {color}.",
    "gripHover.theme": "Grip hover outline colour follows the theme.",
    "gripHover.set": "Grip hover outline colour: {color}.",
    "gripColor.validate.color": "Enter a colour such as #00a2ff, or Reset to follow the theme.",
    "settings.gripColor.label": "Grip colour",
    "settings.gripHotColor.label": "Hot grip colour",
    /**
     * ⚠⚠ The FILE CHOOSER's four favourites strings. The portable component was
     * British and was EXEMPT from `canonicalIsUS` — `ui/common` is on its SKIP
     * list. Now that the words come from the host they are neither: canonical is
     * US, and this is where the British spelling lives.
     */
    "chooser.favorites": "Favourites",
    "chooser.removeNamedFromFavorites": "Remove {path} from favourites",
    "chooser.addToFavorites": "Add to favourites",
    "chooser.removeFromFavorites": "Remove from favourites",
    "chooser.addThisFolderToFavorites": "Add this folder to favourites",
    "chooser.removeThisFolderFromFavorites": "Remove this folder from favourites",
    "settings.markerColor.label": "Marker colour",
    "materialsPanel.col.swatch": "Diffuse colour",
    "materialsPanel.section.colors": "Colours",
    "material.field.transparent": "Transparent colour",
    "material.pbr.baseColor": "Base colour",
    "material.pbr.subsurfaceColor": "Subsurface colour",
    "material.slot.pbrSubsurfaceScattering": "Scattering colour map",
    "material.slot.specular": "Specular colour map",
    /**
     * ⚠⚠ **`Licence` — and the canonical is `License`, US, as of 2026-08-28.**
     * The vendored module spelled it British while Draft's own menu entry read
     * *"End User License Agreement…"*: two spellings of one thing, two clicks
     * apart. US won on its merits — the agreement's own title is *"BETA TEST
     * LICENSE AGREEMENT"* and the licensor is an Oregon company — and the
     * British spelling lives here, which is what an overlay is for.
     */
    "license.agreementAria": "Licence agreement",
    "license.filterPlaceholder": "Filter by name or licence…",
    "license.eulaTitle": "End User Licence Agreement",
    "cmd.help.eula.title": "Licence",
    "menuItem.help.eula": "Licence…",
    "license.agreementHeading": "Licence agreement",
    "license.saveFormatLabel": "Licence agreement",
    "help.echo.license": "The licence Draft is released under.",
    "license.licenseHeading": "Licence",
    "license.contributionsNote":
      "If you would like to support development, contributions are welcome — and are a gift: they grant no licence, no entitlement and no claim on any future release.",
    "license.agreementSubtitle":
      "{display} (released {releasedOn}) · Beta licence agreement, text revised {effectiveDate}",
    "license.agreementSubtitleUnreleased":
      "{display} · Beta licence agreement, text revised {effectiveDate}",
    "license.iHaveRead": "I have read and agree to the {product} Beta Licence Agreement",
    "license.declineBody":
      "You have not agreed to the licence agreement, so {product} cannot run. Nothing has been saved and nothing has been sent anywhere.",
    "license.freeOfCharge":
      "{product} is in beta and is provided free of charge. No licence key is required, and none is issued.",
    "license.noticesIntro.one":
      "{product} is built on {count} open-source component. Their licences require that these notices travel with the software, and they are reproduced here in full.",
    "license.noticesIntro.other":
      "{product} is built on {count} open-source components. Their licences require that these notices travel with the software, and they are reproduced here in full.",
    "license.open.licenceTitle": "Licence",
    "license.open.licenceLabel": "Licence",
    "license.open.withoutWarranty":
      "{product} is open-source software, provided without warranty of any kind. The licence sets out the terms in full.",
    "license.open.readTheLicence": "Read the licence",
    "license.open.readTheLicenceEllipsis": "Read the licence…",
    "license.open.saveLicenceCopy": "Save a copy of the licence…",
    "license.saveLicenceFormatLabel": "Licence text",
    /**
     * ⚠⚠ **Three of the plot dialog's own words, British while they were
     * LITERALS in a gated portable file and so on no guard's list.** Keying
     * them handed them to `canonicalIsUS`, which refused one of the three on
     * the first run — and could not see the other two, see below.
     */
    "plot.centringDecidesOffset": "Centring decides the offset. Turn off \"Center the plot\" to set it.",
    "plot.centredOnPaper": "Centred on the paper — the offset is worked out for you.",
    "plot.coloursFromTable": "Colours and weights come from \u201c{name}\u201d rather than from the drawing.",
    /**
     * ⚠⚠ **This sentence was British in `FilterPanel.tsx` and nothing could
     * see it.** A literal in a component is on no guard's list; keying it
     * handed it to `canonicalIsUS`, which refused it on the first run.
     * **Migrating a string GAINS it guards that never saw it** — the canonical
     * half is US now and the British spelling lives here.
     */
    "filter.empty.before":
      "Nothing to filter yet. A selection filter narrows what picking and windowing pick up — by object type, layer or colour — without hiding anything or changing what commands can reach.",
    /**
     * ⚠⚠ These three were CANONICAL British until 2026-08-27 and had no entry
     * here at all — `canonicalIsUS` could not see them, because its `metres`
     * alternative was a standalone word and *millimetres* is a suffix. The
     * canonical is US now and the British spelling lives where it belongs.
     */
    "dim.validate.lineweight": "A lineweight is a width in millimetres, or {byLayer}.",
    "style.validate.weightWord": "A lineweight is a width in millimetres, or {byLayer}.",
    "prop.validate.lineweight": "A lineweight is a width in millimetres, or ByLayer.",
    // ⚠ No entry for `settings.markerColor.hint`: that sentence contains no
    // word that differs, so canonical serves it. The guard rejects a copy.
    // 2026-09-29, the bar's dimension text placements — §8.3's own word.
    "propBar.opt.dimV.centered": "Centred",
    "propBar.opt.dimH.centered": "Centred",
    "gradient.prompt.color1": "Enter first gradient colour <#1e40af>",
    "gradient.prompt.color2": "Enter second gradient colour <#93c5fd>",
    "gradient.validate.color": "Enter a #rrggbb hex colour or standard colour name (red, green, blue, yellow, cyan, magenta, white, black, gray).",
    "drawing.dxfVersion.hint": "Release written by EXPORT DXF. R2000 preserves true colours, lineweights and modern entities; R12 maximises legacy compatibility.",
    "interface.ribbonMinimized.label": "Minimise ribbon to tabs",
    "gcode.echo.unitAssumed": "Drawing is unitless — G-code written in millimetres (G21).",
    "interface.defaultUnitSystem.hint": "Auto uses Architectural inches for US English and Metric millimetres for every other language.",
    "firstBoot.unitsResolved.metric": "New drawings start in Metric (Decimal, millimetres).",
    "dwgExport.degraded.dimensionExploded.one":
      "{count} dimension (arc length, jogged radius, centre mark, or centre line) was exported as lines, arcs, and text",
    "dwgExport.degraded.dimensionExploded.other":
      "{count} dimensions (arc lengths, jogged radii, centre marks, or centre lines) were exported as lines, arcs, and text",
    "workspace.mode.render": "Visualisation & Render",
  "bim.schedule4d.colourUnknown": "Colour unscheduled elements",
  "camPanel.stock.originCenter": "Origin: Centre",
  "dimStyle.centerMarkSize": "Centre mark",
  "dimStyle.textPlacement.centered": "Centred",
  "dimStyle.textHorizontal.centered": "Centred",
  "arrayDialog.centerX": "Centre X",
  "arrayDialog.centerY": "Centre Y",
  "renderStudio.style.colorGrade": "Colour Grade",
  "renderStudio.pocheColor": "Section Poché Colour",
  "sheetStudio.align.centerX": "Centre",
  "bim.acoustic.heading": "Octave-Band RT60 & Auraliser",
  "bim.acoustic.playing": "Playing auralised {stimulus} preview.",
  "bim.elevator.echo": "Generated {preset} elevator core ({stories} storeys, {doors} sliding hoistway doors).",
};
