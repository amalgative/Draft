# German (de-DE) glossary — for the reviewer

**Status: machine-drafted 2026-09-24, NOT reviewed by a native speaker.** The
`de-DE` overlay in `src/i18n/locales.ts` covers the whole catalogue and is offered as a marked
**preview** (decided 2026-10-02) until someone who drafts in German has read it;
promoting it is deleting its `previewBecause` line. This page is
what the draft was held to, so a reviewer can disagree with a *rule* once
rather than with its consequences five hundred times.

## Conventions

| Topic | Rule | Example |
|---|---|---|
| Address | Formal **Sie** in sentences addressed to the drafter. | *Wählen Sie zuerst eine Blockreferenz.* |
| Prompts | Terse **infinitive** form, as German CAD prompts are written. | *Ersten Punkt angeben* · *Objekte wählen* |
| Buttons and menu items | Infinitive or noun. | *Speichern* · *Öffnen…* · *Rückgängig* |
| Quotation marks | German low-high quotes around a substituted name. | *„{name}“ ist geöffnet.* |
| Dashes | A spaced en dash (Gedankenstrich) where English has a spaced em dash. | *Datei – Speichern* |
| Colon, question mark | No space before (unlike French). | *Layer: {name}* |
| Keyboard keys | **Strg**, **Umschalt**, **Alt**, **Esc**, **Eingabetaste** (in a tight prompt default: *Eingabe*), **Entf**. | *Strg+Eingabe beendet* |
| Capitalisation | Nouns capitalised as German requires; otherwise sentence case — English Title Case is not copied. | *Block ausrichten* |

## What is never translated

These are typed input or identity, and a translated keyword is a word the parser
rejects:

- **Command names and aliases** — `LINE`, `BCLOSE`, `COMPPARAM`, … stay upper-case English.
- **Option keywords** a prompt offers, wherever they appear: inside `[Add/Remove/eXit]`,
  inside a literal default such as `<Yes>`, and in prose that tells the drafter what to
  type — *Antworten Sie mit Yes oder No.* The capital letter inside a keyword (`eXit`)
  is its shortcut and stays.
- **Values the drafter types**: `ByLayer`, `ByBlock`, angle forms `45d30'`, `0.785r`, coordinates `2,3`.
- **Numbers keep the decimal point.** The comma is the coordinate separator on the
  command line, so `1,5` would be read as a point.
- **File-format names** (DXF, DWG, PDF, SVG, STEP, STL, glTF, IFC …) and the product name *Draft*.
- Anything inside backticks.

## Plurals

German has CLDR categories `one` (`i = 1 and v = 0`) and `other`. The catalogue's
`.one`/`.other` pairs cover it exactly; the default rule (`n === 1`) is correct and
`de-DE` declares none.

## Terms

| English | German | Note |
|---|---|---|
| drawing | Zeichnung | |
| layer | Layer (der) | plural *Layer* |
| block / block reference | Block / Blockreferenz | |
| component (parametric block) | Komponente | |
| dimension (object) | Bemaßung | the measured value is *Maß* |
| dimension style | Bemaßungsstil | |
| hatch / hatch pattern | Schraffur / Schraffurmuster | |
| viewport | Ansichtsfenster | |
| layout | Layout | the paper-space tab |
| sheet | Blatt | the page a layout describes |
| model space / paper space | Modellbereich / Papierbereich | |
| polyline | Polylinie | |
| object snap (snap) | Objektfang | snap marker: *Fangmarkierung*; aperture: *Fangöffnung* |
| grid snap | Fang | |
| grip | Griff | |
| command line | Befehlszeile | |
| command | Befehl | |
| prompt | Eingabeaufforderung | |
| ribbon | Multifunktionsleiste | |
| panel (docked) | Palette | *Layer-Palette* |
| pane (the 3D pane) | Bereich | *3D-Bereich* |
| tab | Registerkarte | a drawing tab: *Tab* |
| object / entity | Objekt | |
| selection / select | Auswahl / wählen | |
| specify (a point) | angeben | |
| linetype / lineweight | Linientyp / Linienstärke | |
| text style / font | Textstil / Schriftart | |
| multiline text | Absatztext | |
| leader | Führungslinie | |
| attribute | Attribut | |
| insertion point / base point | Einfügepunkt / Basispunkt | |
| origin | Ursprung | |
| UCS / WCS | UCS / WCS | kept: `UCS` is also the command a drafter types, and one name for both is clearer than BKS beside it |
| external reference (xref) | externe Referenz (Xref) | |
| underlay | Unterlage | |
| plot / plot style | plotten / Plotstil | |
| print | drucken | |
| scale (ratio) / scale (command) | Maßstab / skalieren | |
| annotative | beschriftungsabhängig | |
| viewport / view / named view | Ansichtsfenster / Ansicht / benannte Ansicht | |
| visual style | visueller Stil | |
| wireframe / shaded / hidden | Drahtmodell / schattiert / verdeckt | |
| solid / surface / mesh / region | Volumenkörper / Fläche / Netz / Region | |
| vertex / edge / face | Scheitelpunkt / Kante / Fläche | |
| extrude / revolve / sweep / loft | extrudieren / rotieren / sweepen / Loft | |
| elevation / thickness | Erhebung / Objekthöhe | |
| fillet / chamfer | abrunden / fasen | |
| trim / extend / offset | stutzen / dehnen / versetzen | |
| array / mirror / rotate | Reihe / spiegeln / drehen | |
| move / copy / stretch / explode | verschieben / kopieren / strecken / auflösen | |
| erase | löschen | |
| line / construction line | Linie / Konstruktionslinie | |
| arc / circle / ellipse / spline | Bogen / Kreis / Ellipse / Spline | |
| rectangle / polygon | Rechteck / Polygon | |
| endpoint / midpoint / center | Endpunkt / Mittelpunkt / Zentrum | snap labels |
| quadrant / intersection / extension | Quadrant / Schnittpunkt / Verlängerung | snap labels |
| perpendicular / tangent / nearest | Lot / Tangente / Nächster | snap labels |
| window / crossing / fence (selection) | Fenster / Kreuzen / Zaun | display only |
| zoom / pan | Zoom / Pan | |
| ortho / polar tracking | Ortho / Polarfang | |
| template | Vorlage | |
| library / symbol / package | Bibliothek / Symbol / Paket | |
| graph / node | Graph / Knoten | the component graph |
| branch / version | Zweig / Version | version history |
| profile | Profil | a closed shape to extrude |
| parameter / formula | Parameter / Formel | |
| undo / redo | Rückgängig / Wiederherstellen | |
| settings | Einstellungen | |
| default | Vorgabe | *<Vorgabe>*, *Standardwert* in prose |
| recovery / autosave | Wiederherstellung / automatische Speicherung | |
| licence | Lizenz | |

## Also settled while drafting

Terms the table above did not cover, chosen during the draft and used throughout
— listed so a reviewer can overturn each in one place.

| English | German | Note |
|---|---|---|
| freeze / thaw (a layer) | frieren / tauen | |
| plug-in | Plug-in | |
| AI (assistant, access) | KI | |
| overlay / attachment (xref mode) | Überlagerung / Zuordnung | |
| clash check | Kollisionsprüfung | |
| taper | Verjüngung | |
| slice | kappen | |
| kerf (laser) | Schnittbreite | |
| isoplane | Isoebene | |
| SW/SE/NE/NW isometric | Isometrisch SW / SO / NO / NW | display only; the parser reads the canonical names |

⚠ **Ribbon buttons are 58 px wide and clip a word that does not fit.** German
compounds (*Bogenlängenbemaßung*, *Ansichtsfenstermaßstab*) are the worst case
of the five languages; they were NOT shortened or hyphenated artificially,
because a command title is also what menus and echoes show. The clipping is
measured and reported with the draft; the remedy (CSS `hyphens: auto` with a
`lang` attribute, or a short ribbon label) is a design decision, not a
translation one.

## Added for 0.6.6 (2026-10-02, agent-drafted, NOT reviewed)

The 94 keys main gained after this draft was cut are translated, and the
draft was swept for work cards TR-1 to TR-4 (`WORK_CARDS_0.6.5.md` (removed 2026-10-27; in git history)). Terms
chosen for the new strings:

| English | German | Note |
|---|---|---|
| hot grip | aktiver Griff |  |
| grip hover outline | Umrandung des überfahrenen Griffs | *überfahren* is the draft's word for hover throughout |
| gizmo handle | Anfasser | ⚠ not *Griff*: a grip and the gizmo's handle are two things in one prompt |
| override (a text or dimension property) | überschreiben |  |
| text box (boxed TEXT) | Textrahmen |  |
| Space (the key) | Leertaste |  |
| per cent | *50 %*, with a space | DIN 5008; the draft had both forms until 0.6.6 |

Two rules the sweep enforced, both because the parser reads the text:

- **`ON` and `OFF` stay English in a toggle prompt.** The session appends
  `[ON/OFf]` after it, so a translated state names words the prompt is not
  offering.
- **A string literal in the graph language is written in straight quotes**
  (`"text"`), whatever this language's quotation marks are. The parser reads
  only `"`; it is typed syntax, not prose.

### Long labels — the 30 that grow most (TR-4)

UI labels only (keys with a `button`, `label`, `title`, `menu`, `menuItem` or
`tab` segment), as a ratio of characters to the English, `{placeholders}`
counted as two. Only a label over 1.6× and with an equally natural shorter
form was shortened; a standard term was left alone even when long. The
reviewer is the person to say which of these a drafter would shorten.

Measured over 590 UI labels, 100 over 1.6×

| # | key | English | de-DE | ratio |
|---|---|---|---|---|
| 1 | `cmd.edit.redo.title` | Redo | Wiederherstellen | 4.00 |
| 2 | `panel.xrefs.label` | Xrefs | Externe Referenzen | 3.60 |
| 3 | `cmd.panel.xrefs.title` | Xrefs | Externe Referenzen | 3.60 |
| 4 | `interface.showRibbon.label` | Ribbon | Multifunktionsleiste | 3.33 |
| 5 | `cmd.settings.ribbon.title` | Ribbon | Multifunktionsleiste | 3.33 |
| 6 | `cmd.xref.xclip.title` | Xclip | Xref zuschneiden | 3.20 |
| 7 | `cmd.settings.autosave.title` | Autosave | Automatische Speicherung | 3.00 |
| 8 | `cmd.group.ungroup.title` | Ungroup | Gruppierung aufheben | 2.86 |
| 9 | `cmd.settings.ribbontools.title` | Ribbon Tools | Werkzeuge der Multifunktionsleiste | 2.83 |
| 10 | `interface.ribbonDock.label` | Dock | Verankerung | 2.75 |
| 11 | `cmd.modify.move.title` | Move | Verschieben | 2.75 |
| 12 | `menu.edit` | Edit | Bearbeiten | 2.50 |
| 13 | `cmd.view.plan.title` | Plan | Draufsicht | 2.50 |
| 14 | `cmd.edit.undo.title` | Undo | Rückgängig | 2.50 |
| 15 | `cmd.draw3d.solidedit.title` | Solid Edit | Volumenkörper bearbeiten | 2.40 |
| 16 | `cmd.settings.ribbonalign.title` | Ribbon Alignment | Ausrichtung der Multifunktionsleiste | 2.25 |
| 17 | `cmd.settings.ribbonicons.title` | Ribbon Icon Size | Symbolgröße der Multifunktionsleiste | 2.25 |
| 18 | `cmd.modify.join.title` | Join | Verbinden | 2.25 |
| 19 | `cmd.view.hide.title` | Hide | Verdecken | 2.25 |
| 20 | `cmd.file.save.title` | Save | Speichern | 2.25 |
| 21 | `cmd.inquiry.list.title` | List | Auflisten | 2.25 |
| 22 | `cmd.settings.ribbondock.title` | Ribbon Position | Position der Multifunktionsleiste | 2.20 |
| 23 | `cmd.draw3d.union.title` | Union | Vereinigung | 2.20 |
| 24 | `cmd.annotate.leader.title` | Leader | Führungslinie | 2.17 |
| 25 | `cmd.file.saveAs.title` | Save As | Speichern unter | 2.14 |
| 26 | `cmd.graph.nodeAdd.title` | Node Add | Knoten hinzufügen | 2.13 |
| 27 | `cmd.graph.nodeSet.title` | Node Set | Knoten einstellen | 2.13 |
| 28 | `recovery.dialog.title` | Recover unsaved work | Nicht gespeicherte Arbeit wiederherstellen | 2.10 |
| 29 | `cmd.annotate.annotative.title` | Annotative | Beschriftungsabhängig | 2.10 |
| 30 | `cmd.layout.vpclip.title` | Clip Viewport | Ansichtsfenster zuschneiden | 2.08 |

## Added for the 0.6.6 preview (2026-10-02, agent-drafted, NOT reviewed)

The 229 keys main gained after the last sync (materials, system definitions /
`.amsys`, DWG dimensions, ZOOM's All/Center/Object, file import) and 5 re-worded
keys (`plot.centringDecidesOffset`, `plotModel.doesNotFit`,
`zoom.prompt.scaleFactor`, `dwgExport.degraded.dimensionKind.one/.other`) were
translated. Terms chosen for the new concepts:

| English | German | Note |
|---|---|---|
| material / materials | Material / Materialien | as the 3DM import strings already had |
| Materials panel | Materialien-Palette | *panel* = *Palette*, as *Layer-Palette* |
| assign (a material) | zuweisen | |
| source (of a material) | Herkunft | *Quelle* is already the source of a solid or an array |
| diffuse / ambient / specular | Diffus / Umgebung / Glanzlicht | colour fields |
| emission / reflection / reflectivity | Emission / Reflexion / Reflexionsgrad | |
| shine (0–255) | Glanz | |
| reflection gloss / refraction gloss | Reflexionsschärfe / Brechungsschärfe | *Schärfe* keeps *Glanz* for shine alone |
| refraction index | Brechungsindex | |
| physically based (PBR) | physikalisch basiert | |
| base colour / metallic / roughness | Basisfarbe / Metallisch / Rauheit | |
| sheen / clear coat | Schimmer / Klarlack | |
| tint (specular, sheen) | Tönung | |
| anisotropy | Anisotropie | |
| subsurface | Subsurface | kept as the loanword |
| opacity | Deckkraft | |
| texture map (slot) | …-Textur | *Bump-Textur*, *Rauheits-Textur* |
| ambient occlusion | Umgebungsverdeckung | |
| tiling / tiled | Kachelung / gekachelt | |
| system definition | Systemdefinition | the `.amsys` document |
| system (one) | System | the tab suffix *(System)* |
| reference plane / reference line | Referenzebene / Referenzlinie | |
| nested system | verschachteltes System | as *verschachtelte Referenz* |
| representation | Darstellung | |
| category | Kategorie | |
| ordinate dimension | Koordinatenbemaßung | as `cmd.annotate.dimordinate.title` |
| datum (of an ordinate dimension) | Bezugspunkt | |
| jogged radius | verkürzte Radiusbemaßung | as `cmd.annotate.dimjogged.title` |
| magnification (ZOOM Center) | Vergrößerung | `nX` stays as typed |
| License agreement (save chooser) | Lizenzvertrag | as `license.agreementAria` |

`{field}` in the system prompts is a keyword (Name, Category, …) and stays
English, so the German reads *Das Feld {field} ist …* rather than declining it.

Uncertain — for the reviewer:

- **Glanzlicht** for *specular* — alternatives *Spiegelung* or *Glanzfarbe*; *Spiegelung* would collide with *Reflexion*.
- **Reflexionsschärfe / Brechungsschärfe** for *reflection / refraction gloss* — alternative *Reflexionsglanz / Brechungsglanz*, which a renderer user may expect.
- **Schimmer** for *sheen* — alternative *Glanz* (taken by *shine*) or the loanword *Sheen*.
- **Klarlack** for *clear coat* — alternative *Beschichtung* or *Lackschicht*.
- **Subsurface** kept English — alternative *Volumenstreuung* / *Streuung unter der Oberfläche*.
- **Deckkraft** for *opacity*, and the literal *Brechungsindex der Deckkraft* / *Rauheit der Deckkraft* — alternative *Opazität*; a reviewer may prefer *Transmission*.
- **…-Textur** for every *map* — alternative the loanword *…-Map* (*Bump-Map*, *Normal-Map*), common among German 3D users; *Metallisch-Textur* and *Normalen-Texturen* read the most awkwardly.
- **Displacement-Textur** — alternative *Verschiebungs-Textur*.
- **Umgebung** for *ambient* beside **Umgebungs-Textur** for *environment map* — two concepts on one word; alternative *Umgebungsfarbe* for ambient.
- **Darstellung** for a system's *representation* — it is also *appearance* in Settings; alternative *Repräsentation* or *Darstellungsvariante*.
- **Bezugspunkt** for *datum* — alternative *Nullpunkt* or *Ursprung*.
- **Live-Verknüpfung** / *live platzieren* (`xrefLoad.problem.systemDefinition`) — alternative *aktive Verknüpfung*.
- **Zu änderndes Feld** for the prompt *Change which field* — alternative *Welches Feld ändern*.

### The preview mark (2026-10-02)

The chooser lists this language as a **preview** with a mark in its own words,
and choosing it puts one line on the command line saying it is machine-drafted
and asking for reports (`language.label.preview`, `language.echo.preview`).

| English | de-DE | Note |
|---|---|---|
| preview (of a language not yet reviewed) | Vorabversion | *Vorschau* is the plot preview's word; a language that is not finished yet is a pre-release, so it gets the pre-release word. Alternative: *Vorschau*, *Beta*. |

Uncertain — for the reviewer: whether a drafter reads *Vorabversion* as "not finished
yet", which is the only thing the mark has to say.
