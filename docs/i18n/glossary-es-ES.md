# Spanish (es-ES) glossary — for the reviewer

**Status: machine-drafted 2026-09-24, NOT reviewed by a native speaker.** The
`es-ES` overlay in `src/i18n/locales.ts` covers the whole catalogue and is offered as a marked
**preview** (decided 2026-10-02) until someone who drafts in Spanish (Spain) has read it;
promoting it is deleting its `previewBecause` line. This
page is what the draft was held to, so a reviewer can disagree with a *rule*
once rather than with its consequences five hundred times.

## Conventions

| Topic | Rule | Example |
|---|---|---|
| Address | **Usted**, as Spanish CAD software addresses the drafter. | *Designe primero una referencia a bloque.* |
| Prompts | Usted imperative, terse. | *Precise el primer punto* · *Designe objetos* |
| Buttons and menu items | Infinitive. | *Guardar* · *Abrir…* · *Deshacer* |
| Questions and exclamations | Opened with **¿** and **¡**. | *¿Alinear «{name}» con lo que tiene al lado?* |
| Quotation marks | Angle quotes around a substituted name. | *«{name}» está abierto.* |
| Dashes | A spaced em dash, as the English has it. | |
| Colon | No space before (unlike French). | *Capa: {name}* |
| Keyboard keys | **Ctrl**, **Mayús**, **Alt**, **Esc**, **Intro**, **Supr** — the labels on a Spanish keyboard. | *Ctrl+Intro termina* |
| Capitalisation | Sentence case; English Title Case is not copied. | *Alinear bloque* |

## What is never translated

These are typed input or identity, and a translated keyword is a word the parser
rejects:

- **Command names and aliases** — `LINE`, `BCLOSE`, `COMPPARAM`, … stay upper-case English.
- **Option keywords** a prompt offers, wherever they appear: inside `[Add/Remove/eXit]`,
  inside a literal default such as `<Yes>`, and in prose that tells the drafter what to
  type — *Responda Yes o No.* The capital letter inside a keyword (`eXit`) is its
  shortcut and stays.
- **Values the drafter types**: `ByLayer`, `ByBlock`, angle forms `45d30'`, `0.785r`, coordinates `2,3`.
- **Numbers keep the decimal point.** The comma is the coordinate separator on the
  command line, so `1,5` would be read as a point.
- **File-format names** (DXF, DWG, PDF, SVG, STEP, STL, glTF, IFC …) and the product name *Draft*.
- Anything inside backticks.

## Plurals — ⚠ one CLDR category has no slot

Current CLDR gives Spanish **three** categories: `one` (`n = 1`), `many`
(`e = 0 and i != 0 and i % 1000000 = 0 and v = 0`, or an exponent above 5) and
`other`. The catalogue holds only `.one`/`.other` and `LanguageDef.plural` returns
only those two, so `es-ES` declares no rule and takes the default `n === 1`. That
is exact for every count except whole multiples of a million, where CLDR's `many`
exists for *"1 millón **de** capas"*. Rendered with digits (*"1000000 capas"*) the
`other` form is what a Spanish reader expects, so nothing is wrong on screen — but
the gap is real, and closing it is the same work `pluralCoverage.test.ts`
describes for any language that needs a third category.

## Terms

| English | Spanish | Note |
|---|---|---|
| drawing | dibujo | |
| layer | capa | |
| block / block reference | bloque / referencia a bloque | |
| component (parametric block) | componente | |
| dimension (object) | cota | the measured value is *medida*; to dimension: *acotar* |
| dimension style | estilo de cota | |
| hatch / hatch pattern | sombreado / patrón de sombreado | |
| viewport | ventana gráfica | |
| layout | presentación | the paper-space tab |
| sheet | hoja | |
| model space / paper space | espacio modelo / espacio papel | |
| polyline | polilínea | |
| object snap (snap) | referencia a objetos | snap marker: *marcador de referencia*; aperture: *apertura* |
| grid snap | forzado de cursor | |
| grip | pinzamiento | |
| command line | línea de comandos | |
| command | comando | |
| prompt | solicitud | |
| ribbon | cinta de opciones | |
| panel (docked) | panel | |
| pane (the 3D pane) | área | *el área 3D* |
| tab | ficha | a drawing tab: *pestaña* |
| object / entity | objeto | |
| selection / select | selección / designar | *seleccionar* for a list item or a menu |
| specify (a point) | precisar | |
| linetype / lineweight | tipo de línea / grosor de línea | |
| text style / font | estilo de texto / fuente | |
| multiline text | texto de líneas múltiples | |
| leader | directriz | |
| attribute | atributo | |
| insertion point / base point | punto de inserción / punto base | |
| origin | origen | |
| UCS / WCS | UCS / WCS | kept: `UCS` is also the command a drafter types, and one name for both is clearer than SCP beside it |
| external reference (xref) | referencia externa | |
| underlay | calco subyacente | |
| plot / plot style | trazar / estilo de trazado | |
| print | imprimir | |
| scale (ratio) / scale (command) | escala / escalar | |
| annotative | anotativo | |
| view / named view | vista / vista guardada | |
| visual style | estilo visual | |
| wireframe / shaded / hidden | estructura alámbrica / sombreado / oculto | |
| solid / surface / mesh / region | sólido / superficie / malla / región | |
| vertex / edge / face | vértice / arista / cara | |
| extrude / revolve / sweep / loft | extruir / revolucionar / barrer / solevar | |
| fillet / chamfer | empalme / chaflán | |
| trim / extend / offset | recortar / alargar / desfase | |
| array / mirror / rotate | matriz / simetría / girar | |
| move / copy / stretch / explode | desplazar / copiar / estirar / descomponer | |
| erase | borrar | |
| line / construction line | línea / línea auxiliar | |
| arc / circle / ellipse / spline | arco / círculo / elipse / spline | |
| rectangle / polygon | rectángulo / polígono | |
| endpoint / midpoint / center | punto final / punto medio / centro | snap labels |
| quadrant / intersection / extension | cuadrante / intersección / extensión | snap labels |
| perpendicular / tangent / nearest | perpendicular / tangente / cercano | snap labels |
| window / crossing / fence (selection) | ventana / captura / borde | display only |
| zoom / pan | zoom / encuadre | |
| ortho / polar tracking | orto / rastreo polar | |
| template | plantilla | |
| library / symbol / package | biblioteca / símbolo / paquete | |
| graph / node | grafo / nodo | the component graph |
| branch / version | rama / versión | version history |
| profile | perfil | a closed shape to extrude |
| parameter / formula | parámetro / fórmula | |
| undo / redo | deshacer / rehacer | |
| settings | configuración | |
| default | valor por defecto | |
| recovery / autosave | recuperación / guardado automático | |
| licence | licencia | |

## Also settled while drafting

Terms the table above did not cover, chosen during the draft and used throughout
— listed so a reviewer can overturn each in one place.

| English | Spanish | Note |
|---|---|---|
| freeze / thaw (a layer) | inutilizar / reutilizar | |
| plug-in | complemento | |
| AI (assistant, access) | IA | |
| overlay / attachment (xref mode) | superposición / enlace | |
| clash check | comprobación de interferencias | |
| taper | inclinación | |
| thickness | altura de objeto | the two DWG-export messages that said *espesor* follow the table since 0.6.6 |
| kerf (laser) | ancho de corte | |
| isoplane | isoplano | |
| SW/SE/NE/NW isometric | Isométrica SO / SE / NE / NO | display only; the parser reads the canonical names |

## Added for 0.6.6 (2026-10-02, agent-drafted, NOT reviewed)

The 94 keys main gained after this draft was cut are translated, and the
draft was swept for work cards TR-1 to TR-4 (`WORK_CARDS_0.6.5.md` (removed 2026-10-27; in git history)). Terms
chosen for the new strings:

| English | Spanish | Note |
|---|---|---|
| hot grip | pinzamiento activo |  |
| grip hover outline | contorno del pinzamiento bajo el cursor |  |
| gizmo handle | asa | ⚠ not *pinzamiento*: a grip and the gizmo's handle are two things in one prompt |
| override (a text or dimension property) | modificar | as in *modificaciones* of xref layers |
| text box (boxed TEXT) | cuadro de texto |  |
| Space (the key) | barra espaciadora |  |
| plot preview / file preview | vista preliminar / vista previa | ⚠ one English word, two concepts: the plot's preview against a file thumbnail |
| per cent | *50 %*, with a space | RAE; the draft had both forms until 0.6.6 |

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

Measured over 590 UI labels, 110 over 1.6×

| # | key | English | es-ES | ratio |
|---|---|---|---|---|
| 1 | `cmd.draw3d.box.title` | Box | Prisma rectangular | 6.00 |
| 2 | `cmd.xref.xclip.title` | Xclip | Delimitar referencia externa | 5.60 |
| 3 | `cmd.xref.manage.title` | Xref | Referencia externa | 4.50 |
| 4 | `panel.xrefs.label` | Xrefs | Referencias externas | 4.00 |
| 5 | `cmd.panel.xrefs.title` | Xrefs | Referencias externas | 4.00 |
| 6 | `interface.showRibbon.label` | Ribbon | Cinta de opciones | 2.83 |
| 7 | `cmd.settings.ribbon.title` | Ribbon | Cinta de opciones | 2.83 |
| 8 | `interface.showToolbars.label` | Toolbars | Barras de herramientas | 2.75 |
| 9 | `cmd.settings.toolbar.title` | Toolbars | Barras de herramientas | 2.75 |
| 10 | `cmd.view.pan.title` | Pan | Encuadre | 2.67 |
| 11 | `cmd.settings.gripcolor.title` | Grip Color | Color de los pinzamientos | 2.50 |
| 12 | `settings.gripColor.label` | Grip color | Color de los pinzamientos | 2.50 |
| 13 | `cmd.inquiry.id.title` | ID Point | Coordenadas de punto | 2.50 |
| 14 | `menu.tools` | Tools | Herramientas | 2.40 |
| 15 | `cmd.settings.autosave.title` | Autosave | Guardado automático | 2.38 |
| 16 | `cmd.layout.plotPreview.title` | Plot Preview | Vista preliminar del trazado | 2.33 |
| 17 | `cmd.layer.rename.title` | Rename | Cambiar nombre | 2.33 |
| 18 | `cmd.settings.visretain.title` | Xref Layer Overrides | Modificaciones de capa de referencias externas | 2.30 |
| 19 | `assistant.button.keep` | Keep | Conservar | 2.25 |
| 20 | `cmd.modify.move.title` | Move | Desplazar | 2.25 |
| 21 | `menuItem.layout.plotPreview` | Plot Preview… | Vista preliminar del trazado… | 2.23 |
| 22 | `settings.gripHoverColor.label` | Grip hover outline | Contorno del pinzamiento bajo el cursor | 2.17 |
| 23 | `updater.panel.title.updates` | Updates | Actualizaciones | 2.14 |
| 24 | `layer.menu.rename` | Rename {name}… | Cambiar nombre de {name}… | 2.10 |
| 25 | `cmd.settings.cmdopacity.title` | Command Line Fade | Atenuación de la línea de comandos | 2.00 |
| 26 | `menuItem.settings.wsreset` | Reset Workspace | Restablecer espacio de trabajo | 2.00 |
| 27 | `cmd.settings.wsreset.title` | Reset Workspace | Restablecer espacio de trabajo | 2.00 |
| 28 | `settings.gripHotColor.label` | Hot grip color | Color del pinzamiento activo | 2.00 |
| 29 | `cmd.settings.ribbontools.title` | Ribbon Tools | Herramientas de la cinta | 2.00 |
| 30 | `panel.underlays.label` | Underlays | Calcos subyacentes | 2.00 |

## Added for the 0.6.6 preview (2026-10-02, agent-drafted, NOT reviewed)

The 229 keys main gained after the last sync (materials, system definitions /
`.amsys`, DWG dimensions, ZOOM's All/Center/Object, file import) and 5 keys whose
English was re-worded were translated. Terms chosen for the new concepts:

| English | Spanish | Note |
|---|---|---|
| material | material | *materiales*; to assign one: *asignar* |
| material settings | ajustes | as in the existing 3DM import messages (*ajustes básicos*) |
| physically based (PBR) | basado en la física | section label *Basado en la física* |
| system definition | definición de sistema | `.amsys`; *Definición de sistema de Amalgative* as the format row |
| nested system / representation | sistema anidado / representación | |
| reference plane / reference line | plano de referencia / línea de referencia | |
| (texture) map | mapa | *mapa de relieve*, *mapa de normales*, *mapas de textura* |
| texture | textura | |
| diffuse / ambient / specular | difuso / ambiental / especular | |
| emission | emisión | |
| reflection / reflectivity | reflexión / reflectividad | the phenomenon, not *reflejo* |
| refraction index | índice de refracción | |
| shine (0–255) | brillo | |
| gloss / glossiness (of reflections) | nitidez | kept apart from *brillo* (shine) |
| roughness | rugosidad | |
| metallic | metálico | |
| sheen | lustre | |
| clear coat | barniz | |
| tint | tinte | |
| subsurface | subsuperficie / subsuperficial | adjective form in compounds: *color subsuperficial* |
| anisotropy | anisotropía | |
| opacity / transparency | opacidad / transparencia | |
| scattering | dispersión | |
| ambient occlusion / displacement / environment map | oclusión ambiental / desplazamiento / mapa de entorno | |
| channel | canal | |
| magnification (ZOOM) | aumento | `nX` stays as typed |
| ordinate dimension | cota de coordenadas | as `cmd.annotate.dimordinate.title` already had it |
| jogged radius | cota de radio con recodo | as `DIMJOGGED`'s title |
| datum (ordinate) | origen | |
| swatch column (Diffuse color) | color difuso | |
| source (where a material came from) | origen | *No registrado* when unknown |

Uncertain — for the reviewer:

- **barniz** for *clear coat* — the alternative was *capa transparente*, which some renderers' Spanish menus use.
- **lustre** for *sheen* — alternative *brillo satinado*; *brillo* alone was taken by *shine*.
- **nitidez** for *gloss* / *glossiness* of reflections — alternatives *satinado* or *brillo*; the latter would collide with *shine*.
- **procedimentales** (*mapas procedimentales*) — alternative *procedurales*, which is commoner in 3D jargon but not in the RAE.
- **subsuperficie / subsuperficial** — alternative *dispersión subsuperficial* for the whole effect.
- **ambiental** for *ambient* (colour) — alternative *ambiente*.
- **registro de anfitrión** for the system's opaque *host* record — alternative to leave *host* untranslated.
- **mapa** for a texture map slot — the French draft says *texture*; Spanish CAD menus use *mapa de relieve*, so *mapa* was kept throughout.
- **(sin especificar)** for a system property shown as *(none)* — chosen because one form must serve masculine and feminine fields; alternative *(ninguno)*.
- **designado** in the Materials panel's tooltips (*objeto designado*) — following the glossary's *designar* for objects in the drawing, though the buttons say *Asignar a la selección*; alternative *seleccionado*.

### The preview mark (2026-10-02)

The chooser lists this language as a **preview** with a mark in its own words,
and choosing it puts one line on the command line saying it is machine-drafted
and asking for reports (`language.label.preview`, `language.echo.preview`).

| English | es-ES | Note |
|---|---|---|
| preview (of a language not yet reviewed) | versión preliminar | *vista preliminar* / *vista previa* are the plot and file previews; this is a pre-release. Alternative: *beta*, *vista previa*. |

Uncertain — for the reviewer: whether a drafter reads *versión preliminar* as "not finished
yet", which is the only thing the mark has to say.
