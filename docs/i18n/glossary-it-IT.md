# Italian (it-IT) glossary — for the reviewer

**Status: machine-drafted 2026-09-24, NOT reviewed by a native speaker.** The
`it-IT` overlay in `src/i18n/locales.ts` covers the whole catalogue and is offered as a marked
**preview** (decided 2026-10-02) until someone who drafts in Italian has read it;
promoting it is deleting its `previewBecause` line. This page is
what the draft was held to, so a reviewer can disagree with a *rule* once
rather than with its consequences five hundred times.

## Conventions

| Topic | Rule | Example |
|---|---|---|
| Address | Impersonal **infinitive** for instructions, as Italian CAD software writes them; *Lei* only where a sentence cannot avoid a person. | *Selezionare prima un riferimento di blocco.* |
| Prompts | Infinitive, terse. | *Specificare il primo punto* · *Selezionare gli oggetti* |
| Buttons and menu items | Imperative, as Italian applications label commands. | *Salva* · *Apri…* · *Annulla* |
| Quotation marks | Angle quotes around a substituted name. | *«{name}» è aperto.* |
| Dashes | A spaced em dash, as the English has it. | |
| Colon, question mark | No space before (unlike French). | *Layer: {name}* |
| Keyboard keys | **Ctrl**, **Maiusc**, **Alt**, **Esc**, **Invio**, **Canc** — the labels on an Italian keyboard. | *Ctrl+Invio termina* |
| Capitalisation | Sentence case; English Title Case is not copied. | *Allinea blocco* |

## What is never translated

These are typed input or identity, and a translated keyword is a word the parser
rejects:

- **Command names and aliases** — `LINE`, `BCLOSE`, `COMPPARAM`, … stay upper-case English.
- **Option keywords** a prompt offers, wherever they appear: inside `[Add/Remove/eXit]`,
  inside a literal default such as `<Yes>`, and in prose that tells the drafter what to
  type — *Rispondere Yes o No.* The capital letter inside a keyword (`eXit`) is its
  shortcut and stays.
- **Values the drafter types**: `ByLayer`, `ByBlock`, angle forms `45d30'`, `0.785r`, coordinates `2,3`.
- **Numbers keep the decimal point.** The comma is the coordinate separator on the
  command line, so `1,5` would be read as a point.
- **File-format names** (DXF, DWG, PDF, SVG, STEP, STL, glTF, IFC …) and the product name *Draft*.
- Anything inside backticks.

## Plurals — ⚠ one CLDR category has no slot

Current CLDR gives Italian **three** categories: `one` (`i = 1 and v = 0`), `many`
(`e = 0 and i != 0 and i % 1000000 = 0 and v = 0`, or an exponent above 5) and
`other`. The catalogue holds only `.one`/`.other` and `LanguageDef.plural` returns
only those two, so `it-IT` declares no rule and takes the default `n === 1`. That
is exact for every count except whole multiples of a million, where CLDR's `many`
exists for *"1 milione **di** layer"*. Rendered with digits the `other` form is
what an Italian reader expects, so nothing is wrong on screen — but the gap is
real, and closing it is the same work `pluralCoverage.test.ts` describes for any
language that needs a third category.

## Terms

| English | Italian | Note |
|---|---|---|
| drawing | disegno | |
| layer | layer (il) | invariable plural: *i layer* |
| block / block reference | blocco / riferimento di blocco | |
| component (parametric block) | componente | |
| dimension (object) | quota | to dimension: *quotare*; the measured value is *misura* |
| dimension style | stile di quota | |
| hatch / hatch pattern | tratteggio / modello di tratteggio | |
| viewport | finestra | *finestra mobile* where it must be told from a window |
| layout | layout | the paper-space tab |
| sheet | foglio | |
| model space / paper space | spazio modello / spazio carta | |
| polyline | polilinea | |
| object snap (snap) | snap ad oggetto (snap) | snap marker: *marcatore di snap*; aperture: *apertura* |
| grid snap | snap alla griglia | |
| grip | grip | |
| command line | riga di comando | |
| command | comando | |
| prompt | richiesta | |
| ribbon | barra multifunzione | |
| panel (docked) | pannello | |
| pane (the 3D pane) | riquadro | *riquadro 3D* |
| tab | scheda | |
| object / entity | oggetto | |
| selection / select | selezione / selezionare | |
| specify (a point) | specificare | |
| linetype / lineweight | tipo di linea / spessore di linea | |
| text style / font | stile di testo / carattere | |
| multiline text | testo multilinea | |
| leader | direttrice | |
| attribute | attributo | |
| insertion point / base point | punto di inserimento / punto base | |
| origin | origine | |
| UCS / WCS | UCS / WCS | kept as Italian drafters use them |
| external reference (xref) | riferimento esterno | |
| underlay | sottoposto | |
| plot / plot style | stampa / stile di stampa | |
| print | stampare | |
| scale (ratio) / scale (command) | scala / scalare | |
| annotative | annotativo | |
| view / named view | vista / vista con nome | |
| visual style | stile di visualizzazione | |
| wireframe / shaded / hidden | wireframe / ombreggiato / nascosto | |
| solid / surface / mesh / region | solido / superficie / mesh / regione | |
| vertex / edge / face | vertice / spigolo / faccia | |
| extrude / revolve / sweep / loft | estrudere / rivoluzione / sweep / loft | |
| fillet / chamfer | raccordo / cima | |
| trim / extend / offset | tagliare / estendere / offset | |
| array / mirror / rotate | serie / specchio / ruotare | |
| move / copy / stretch / explode | spostare / copiare / stirare / esplodere | |
| erase | cancellare | |
| line / construction line | linea / linea di costruzione | |
| arc / circle / ellipse / spline | arco / cerchio / ellisse / spline | |
| rectangle / polygon | rettangolo / poligono | |
| endpoint / midpoint / center | finale / punto medio / centro | snap labels |
| quadrant / intersection / extension | quadrante / intersezione / estensione | snap labels |
| perpendicular / tangent / nearest | perpendicolare / tangente / vicino | snap labels |
| window / crossing / fence (selection) | finestra / interseca / intercetta | display only |
| zoom / pan | zoom / pan | |
| ortho / polar tracking | orto / puntamento polare | |
| template | modello | *file modello* where it must be told from a 3D model |
| library / symbol / package | libreria / simbolo / pacchetto | |
| graph / node | grafo / nodo | the component graph |
| branch / version | ramo / versione | version history |
| profile | profilo | a closed shape to extrude |
| parameter / formula | parametro / formula | |
| undo / redo | annulla / ripeti | |
| settings | impostazioni | |
| default | predefinito | *valore predefinito* |
| recovery / autosave | ripristino / salvataggio automatico | |
| licence | licenza | |

## Also settled while drafting

Terms the table above did not cover, chosen during the draft and used throughout
— listed so a reviewer can overturn each in one place.

| English | Italian | Note |
|---|---|---|
| freeze / thaw (a layer) | congelare / scongelare | |
| plug-in | plug-in | |
| AI (assistant, access) | IA | |
| overlay / attachment (xref mode) | sovrapposizione / collegamento | |
| clash check | verifica delle collisioni | |
| taper | rastremazione | |
| kerf (laser) | larghezza di taglio | |
| isoplane | isopiano | |
| plot vs print | *stampa* for both | ⚠ one Italian word for two English ones; messages that must tell them apart say *invio alla stampante* for print |
| SW/SE/NE/NW isometric | Isometrica SO / SE / NE / NO | display only; the parser reads the canonical names |

## Added for 0.6.6 (2026-10-02, agent-drafted, NOT reviewed)

The 94 keys main gained after this draft was cut are translated, and the
draft was swept for work cards TR-1 to TR-4 (`WORK_CARDS_0.6.5.md` (removed 2026-10-27; in git history)). Terms
chosen for the new strings:

| English | Italian | Note |
|---|---|---|
| hot grip | grip attivo |  |
| grip hover outline | contorno del grip sotto il cursore |  |
| gizmo handle | maniglia | ⚠ not *grip*: a grip and the gizmo's handle are two things in one prompt |
| override (a text or dimension property) | sostituire | as in *sostituzioni* of xref layers |
| text box (boxed TEXT) | riquadro di testo |  |
| Space (the key) | barra spaziatrice |  |
| per cent | *50%*, closed up |  |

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

Measured over 590 UI labels, 80 over 1.6×

| # | key | English | it-IT | ratio |
|---|---|---|---|---|
| 1 | `cmd.xref.xclip.title` | Xclip | Ritaglia riferimento esterno | 5.60 |
| 2 | `cmd.draw3d.box.title` | Box | Parallelepipedo | 5.00 |
| 3 | `cmd.xref.manage.title` | Xref | Riferimento esterno | 4.75 |
| 4 | `panel.xrefs.label` | Xrefs | Riferimenti esterni | 3.80 |
| 5 | `cmd.panel.xrefs.title` | Xrefs | Riferimenti esterni | 3.80 |
| 6 | `interface.showRibbon.label` | Ribbon | Barra multifunzione | 3.17 |
| 7 | `cmd.settings.ribbon.title` | Ribbon | Barra multifunzione | 3.17 |
| 8 | `cmd.draw.ray.title` | Ray | Semiretta | 3.00 |
| 9 | `cmd.settings.autosave.title` | Autosave | Salvataggio automatico | 2.75 |
| 10 | `interface.showToolbars.label` | Toolbars | Barre degli strumenti | 2.63 |
| 11 | `cmd.settings.toolbar.title` | Toolbars | Barre degli strumenti | 2.63 |
| 12 | `interface.ribbonDock.label` | Dock | Ancoraggio | 2.50 |
| 13 | `menu.view` | View | Visualizza | 2.50 |
| 14 | `cmd.settings.ribbontools.title` | Ribbon Tools | Strumenti barra multifunzione | 2.42 |
| 15 | `cmd.settings.ribbonicons.title` | Ribbon Icon Size | Dimensione icone barra multifunzione | 2.25 |
| 16 | `interface.commandLineFontSize.label` | Font size | Dimensione carattere | 2.22 |
| 17 | `cmd.settings.isoplanenext.title` | Next Isoplane | Piano isometrico successivo | 2.08 |
| 18 | `cmd.settings.ribbonalign.title` | Ribbon Alignment | Allineamento barra multifunzione | 2.00 |
| 19 | `cmd.view.visualStyle.title` | Visual Style | Stile di visualizzazione | 2.00 |
| 20 | `drawing.pointSize.value.label` | Point size | Dimensione del punto | 2.00 |
| 21 | `cmd.inquiry.id.title` | ID Point | Coordinate punto | 2.00 |
| 22 | `cmd.settings.isoplane.title` | Isoplane | Piano isometrico | 2.00 |
| 23 | `cmd.file.saveAs.title` | Save As | Salva con nome | 2.00 |
| 24 | `cmd.annotate.hatch.title` | Hatch | Tratteggio | 2.00 |
| 25 | `assistant.button.keep` | Keep | Mantieni | 2.00 |
| 26 | `menu.edit` | Edit | Modifica | 2.00 |
| 27 | `cmd.view.hide.title` | Hide | Nascondi | 2.00 |
| 28 | `cmd.annotate.mask.title` | Mask | Maschera | 2.00 |
| 29 | `interface.suggestionRows.label` | Autocomplete rows | Righe di completamento automatico | 1.94 |
| 30 | `cmd.settings.savetime.title` | Autosave Interval | Intervallo salvataggio automatico | 1.94 |

## Added for the 0.6.6 preview (2026-10-02, agent-drafted, NOT reviewed)

The 229 keys main gained after the last sync (materials, system definitions and
`.amsys`, DWG dimensions, ZOOM's All/Center/Object, file import) and 5 keys whose
English was re-worded were translated. Terms chosen for the new concepts:

| English | Italian | Note |
|---|---|---|
| material | materiale | *i materiali*; to assign: *assegnare* |
| Materials panel | pannello Materiali | |
| source (where a material came from) | origine | *Creato in Draft*, *Non registrata* |
| texture / texture map | texture (la, invariable) / mappa texture | slots read *Mappa di …*: *Mappa di rilievo*, *Mappa diffusa* |
| channel (of a material) | canale | |
| diffuse / ambient / specular | diffuso / ambiente / speculare | colour fields |
| emission | emissione | |
| reflection / reflectivity | riflessione / riflettività | |
| refraction index (IOR) | indice di rifrazione | |
| shine (0–255) | brillantezza | ⚠ kept apart from *sheen* and *gloss* |
| gloss / glossiness | lucidità | |
| sheen | lucentezza | |
| physically based | basato sulla fisica | section heading and loss list |
| base color | colore base | |
| metallic | metallico | the map: *mappa di metallicità* |
| roughness | rugosità | |
| specular tint | tinta speculare | |
| subsurface / scattering | sottosuperficie / dispersione | *dispersione*, not *diffusione*, so it is not read as *diffuse* |
| anisotropy | anisotropia | |
| clear coat | vernice trasparente | |
| opacity | opacità | |
| bump map / displacement map | mappa di rilievo / mappa di spostamento | |
| normal map | mappa delle normali | |
| ambient occlusion | occlusione ambientale | |
| self-illumination / translucence | autoilluminazione / traslucenza | |
| system definition | definizione di sistema | `.amsys`; *Build* is the product and stays |
| reference plane / reference line | piano di riferimento / linea di riferimento | |
| nested system | sistema nidificato | as *layer nidificato* |
| representation | rappresentazione | |
| category | categoria | the value is opaque, shown in « » |
| live link (a reference) | collegamento attivo | |
| host record | record host | |
| ordinate dimension | quota coordinata | matches `cmd.annotate.dimordinate.title` |
| datum (of an ordinate) | origine | as `dim.echo.ordinateX` |
| jogged radius | quota di raggio con spezzata | |
| magnification (ZOOM Center) | ingrandimento | `nX` stays as typed |

Uncertain — for the reviewer:

- **roughness** — *rugosità*; *ruvidità* is the alternative some 3D software uses.
- **sheen** — *lucentezza*; *velatura* was the alternative, or leaving *sheen* in English as many Italian renderer users do.
- **shine (0–255)** — *brillantezza*; *lucentezza* is the more natural word, but it is taken by *sheen*.
- **gloss (reflection/refraction)** — *lucidità*; Italian renderer users often say *glossiness*.
- **clear coat** — *vernice trasparente*; *rivestimento trasparente* or *clearcoat* were the alternatives.
- **subsurface** — *sottosuperficie*; *subsurface* in English, or *sottosuperficiale* as an adjective, were the alternatives.
- **scattering** — *dispersione*; *scattering* in English was the alternative.
- **displacement map** — *mappa di spostamento*; *mappa di displacement* is common among Italian 3D users.
- **bump map** — *mappa di rilievo*; *bump map* in English was the alternative.
- **metallic map** — *mappa di metallicità*; *mappa metallica* was the alternative.
- **environment map** — *mappa di ambiente*; *mappa d'ambiente* was the alternative.
- **live link** — *collegamento attivo*; *collegamento dinamico* was the alternative.
- **host record** — *record host*; *record dell'host* was the alternative.
- **(none)** in system properties — *(nessuno)*, masculine for every field, including *Descrizione*; *(vuoto)* was the alternative.

### The preview mark (2026-10-02)

The chooser lists this language as a **preview** with a mark in its own words,
and choosing it puts one line on the command line saying it is machine-drafted
and asking for reports (`language.label.preview`, `language.echo.preview`).

| English | it-IT | Note |
|---|---|---|
| preview (of a language not yet reviewed) | versione preliminare | *anteprima* is the plot preview; this is a pre-release. Alternative: *anteprima*, *beta*. |

Uncertain — for the reviewer: whether a drafter reads *versione preliminare* as "not finished
yet", which is the only thing the mark has to say.
