# Dutch (nl-NL) glossary

The terms the `nl-NL` overlay in `src/i18n/locales.ts` uses. It was written
before the overlay, so that about 5,200 strings would use one word for each
concept.

> ⚠ **This is an agent-drafted glossary for an agent-drafted translation.** No
> native speaker has reviewed either one. `nl-NL` is offered as a marked **preview** (decided
> 2026-10-02) until someone does, and **the reviewer should start here.** A term changed in this
> table is a change to every string that uses it, so an error here is the
> cheapest one to fix.

## Register and typography

| Rule | Choice |
|---|---|
| Form of address | Formal **u**. Prompts use the plain imperative (*Geef het eerste punt op*, *Selecteer objecten*), with no pronoun wherever the sentence allows it. |
| Capitalisation | **Sentence case** for titles, menus, buttons and tabs (*Blok uitlijnen*, not *Blok Uitlijnen*). Proper names, acronyms and typed command names are the exceptions. |
| Quotation marks | Curly double quotes around a name: “{name}”. |
| Dash between clauses | A spaced en dash: ` – `. |
| Colon, semicolon, `?`, `!` | Closed up against the word, as in English. There is no French-style space. |
| Ellipsis | `…`, as in the canonical. |
| Numbers inside a sentence | Exactly as the canonical writes them. A decimal is always a point (`0.785r`, `1.5`), because the command line reads a comma as a coordinate separator. |

## Never translated

- **Command names and aliases**: `LINE`, `BCLOSE`, `COMPPARAM`, `SAVE`, `QUIT` and the rest. They are what the drafter types.
- **Prompt keywords and option letters**: `Save`, `Show`, `Formula Clear`, `Yes`/`No`, `eXit`, `[Add/Remove/…]`, and phrases like *"or B to browse"*. A sentence can tell the drafter to type one: *Typ Yes of No.*
- **File formats and units**: DXF, DWG, STEP, IFC, PDF, SVG, STL, glTF, `.amdr`. The unit words are translated only where the canonical treats them as prose, as in `units.amount.*`.
- **Product names**: *Draft*, *Amalgative Draft*.

## Terms

| English | Dutch | Note |
|---|---|---|
| drawing | tekening | |
| command | opdracht | |
| command line | opdrachtregel | |
| prompt | prompt / vraag | |
| layer | laag | *de laag, lagen* |
| current layer | huidige laag | |
| block | blok | *het blok, blokken* |
| block reference | blokreferentie | |
| block definition | blokdefinitie | |
| attribute | attribuut | |
| component | component | *de component* |
| parameter | parameter | |
| dimension (object) | maat | *de maat, maten* |
| dimensioning | maatvoering | |
| dimension style | maatstijl | |
| dimension line / extension line | maatlijn / hulplijn | |
| arrowhead | pijlpunt | |
| leader | verwijslijn | |
| hatch | arcering | *arceren* (verb) |
| hatch pattern | arceerpatroon | |
| boundary | grens / contour | *grens* for a region's boundary, *contour* for a closed outline |
| viewport | viewport | *de viewport* |
| layout | layout | *de layout* |
| sheet | blad | |
| model space / paper space | modelruimte / papierruimte | |
| plot / print | plotten | *plotstijl*, *plotstijltabel* |
| polyline | polylijn | |
| line / arc / circle / ellipse | lijn / boog / cirkel / ellips | |
| spline | spline | |
| construction line / ray | constructielijn / straal | |
| revision cloud | revisiewolk | |
| region | regio | |
| object snap | objectsnap | *de objectsnap* |
| snap point | snappunt | |
| snap marker | snapmarkering | |
| aperture | apertuur | |
| endpoint / midpoint / center | eindpunt / middelpunt / centrum | ⚠ *middelpunt* is the MIDPOINT, so a circle's centre is *centrum* |
| geometric center | geometrisch centrum | |
| quadrant / node / insertion | kwadrant / knooppunt / invoegpunt | |
| intersection / apparent intersection | snijpunt / schijnbaar snijpunt | |
| perpendicular / tangent / parallel | loodrecht / raaklijn / parallel | |
| extension / nearest | verlengde / dichtstbijzijnde | |
| grip | grip | *de grip, grips* |
| selection / select | selectie / selecteren | |
| selection window / crossing | selectievenster / kruisende selectie | |
| fence | selectielijn | ⚠ TRIM's fence is a cutting line and is **snijlijn**. The two are not one concept. |
| object / entity | object | |
| linetype / lineweight | lijntype / lijndikte | |
| color | kleur | ByLayer and ByBlock are typed values and stay as they are |
| text style | tekststijl | |
| table / cell | tabel / cel | |
| field | veld | |
| xref (external reference) | externe referentie (xref) | |
| underlay | onderlegger | |
| image | afbeelding | |
| trim / extend | bijsnijden / verlengen | |
| offset | verschuiven | the command name OFFSET stays |
| fillet / chamfer | afronden / afschuinen | |
| mirror / array | spiegelen / reeks | |
| move / copy / rotate / scale / stretch | verplaatsen / kopiëren / roteren / schalen / rekken | |
| explode / join / break | exploderen / samenvoegen / breken | |
| erase | wissen | |
| undo / redo | ongedaan maken / opnieuw | |
| zoom / pan | zoomen / pannen | |
| UCS | UCS (gebruikerscoördinatenstelsel) | |
| origin | oorsprong | |
| solid / surface / mesh | volumemodel / oppervlak / mesh | |
| extrude / revolve / sweep / loft | extruderen / omwentelen / sweepen / loften | |
| union / subtract / intersect | vereniging / aftrekken / doorsnede | |
| face / edge / vertex | vlak / rand / hoekpunt | |
| visual style | visuele stijl | |
| wireframe / hidden / shaded / shaded with edges / x-ray | draadmodel / verborgen lijnen / schaduw / schaduw met randen / röntgen | ⚠ not *gearceerd*, which reads as *hatched* |
| ribbon / toolbar / panel / tab | lint / werkbalk / paneel / tabblad | |
| settings | instellingen | |
| properties | eigenschappen | |
| units | eenheden | |
| file / folder | bestand / map | |
| save / open / import / export | opslaan / openen / importeren / exporteren | |
| recovery copy | herstelkopie | |
| update (software) | update | |
| graph / node / wire | graaf / knooppunt / verbinding | the §17 node graph |
| formula | formule | |
| template | sjabloon | |

## Plurals

Dutch has two CLDR categories, `one` (exactly 1) and `other`. That is the
default rule in `locales.ts`, so `nl-NL` declares none. **Zero is plural**:
*0 objecten*.

## Added for 0.6.6 (2026-10-02, agent-drafted, NOT reviewed)

The 94 keys main gained after this draft was cut are translated, and the
draft was swept for work cards TR-1 to TR-4 (`WORK_CARDS_0.6.5.md` (removed 2026-10-27; in git history)). Terms
chosen for the new strings:

| English | Dutch | Note |
|---|---|---|
| hot grip | actieve grip |  |
| grip hover outline | omtrek van de grip onder de muisaanwijzer |  |
| gizmo handle | greep | ⚠ not *grip*: a grip and the gizmo's handle are two things in one prompt |
| override (a text or dimension property) | overschrijven |  |
| text box (boxed TEXT) | tekstvak |  |
| Space (the key) | spatiebalk |  |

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

Measured over 590 UI labels, 82 over 1.6×

| # | key | English | nl-NL | ratio |
|---|---|---|---|---|
| 1 | `cmd.edit.undo.title` | Undo | Ongedaan maken | 3.50 |
| 2 | `cmd.graph.nodePick.title` | Node Pick | Objecten voor knooppunt kiezen | 3.33 |
| 3 | `cmd.xref.xclip.title` | Xclip | Xref uitsnijden | 3.00 |
| 4 | `cmd.modify.join.title` | Join | Samenvoegen | 2.75 |
| 5 | `cmd.modify.move.title` | Move | Verplaatsen | 2.75 |
| 6 | `cmd.inquiry.area.title` | Area | Oppervlakte | 2.75 |
| 7 | `cmd.modify.trim.title` | Trim | Bijsnijden | 2.50 |
| 8 | `cmd.graph.nodeAdd.title` | Node Add | Knooppunt toevoegen | 2.38 |
| 9 | `cmd.graph.nodeSet.title` | Node Set | Knooppunt instellen | 2.38 |
| 10 | `cmd.settings.autosave.title` | Autosave | Automatisch opslaan | 2.38 |
| 11 | `cmd.graph.nodeMove.title` | Node Move | Knooppunt verplaatsen | 2.33 |
| 12 | `cmd.graph.nodeList.title` | Node List | Knooppunten weergeven | 2.33 |
| 13 | `snap.nearest.label` | Nearest | Dichtstbijzijnde | 2.29 |
| 14 | `cmd.inquiry.id.title` | ID Point | Punt identificeren | 2.25 |
| 15 | `snap.node.label` | Node | Knooppunt | 2.25 |
| 16 | `menuItem.file.quit` | Quit | Afsluiten | 2.25 |
| 17 | `cmd.view.hide.title` | Hide | Verbergen | 2.25 |
| 18 | `cmd.file.quit.title` | Quit | Afsluiten | 2.25 |
| 19 | `cmd.layer.rename.title` | Rename | Naam wijzigen | 2.17 |
| 20 | `layer.menu.rename` | Rename {name}… | Naam van {name} wijzigen… | 2.10 |
| 21 | `cmd.settings.severwarn.title` | Sever Warning | Waarschuwing bij verbreken | 2.00 |
| 22 | `cmd.graph.nodePromote.title` | Node Promote | Promoveren tot component | 2.00 |
| 23 | `cmd.draw3d.solidedit.title` | Solid Edit | Volumemodel bewerken | 2.00 |
| 24 | `menuItem.view.pane3d` | 3D Pane | 3D-deelvenster | 2.00 |
| 25 | `cmd.modify.move3d.title` | 3D Move | 3D verplaatsen | 2.00 |
| 26 | `cmd.group.ungroup.title` | Ungroup | Groep opheffen | 2.00 |
| 27 | `cmd.draw3d.union.title` | Union | Vereniging | 2.00 |
| 28 | `assistant.button.keep` | Keep | Behouden | 2.00 |
| 29 | `menu.edit` | Edit | Bewerken | 2.00 |
| 30 | `cmd.modify.copy.title` | Copy | Kopiëren | 2.00 |

## Added for the 0.6.6 preview (2026-10-02, agent-drafted, NOT reviewed)

The 229 keys main gained after the last sync (materials, system definitions
and `.amsys`, DWG dimensions, ZOOM's All/Center/Object, file import) and 5
re-worded keys (`plot.centringDecidesOffset`, `plotModel.doesNotFit`,
`zoom.prompt.scaleFactor`, `dwgExport.degraded.dimensionKind.*`) were
translated. Terms chosen for the new concepts:

| English | Dutch | Note |
|---|---|---|
| material | materiaal | *het materiaal, materialen*; already in the 3DM import strings |
| Materials panel | paneel Materialen | the panel's name is its label, *Materialen* |
| assign (a material) | toewijzen | |
| texture / texture map | textuur / textuur | ⚠ never *map*, which is a folder here. A slot is *{X}textuur* or *Textuur voor {x}* |
| channel | kanaal | |
| repeat / offset / rotation (texture) | herhaling / verschuiving / rotatie | as in the existing 3DM texture strings; *tiling* is *herhaling* too |
| diffuse / ambient / specular | diffuus / omgeving / speculair | |
| emission | emissie | |
| reflection / reflectivity | reflectie / reflectiviteit | |
| refraction / index of refraction | breking / brekingsindex | |
| shine (0–255) / gloss | glans | *Reflectieglans*, *Brekingsglans* |
| sheen | satijnglans | kept apart from *glans* |
| roughness | ruwheid | |
| metallic | metaalachtig | |
| clear coat | blanke lak | |
| opacity | opaciteit | |
| subsurface / scattering | subsurface / verstrooiing | |
| anisotropy | anisotropie | |
| bump map | reliëftextuur | |
| displacement map | verplaatsingstextuur | |
| ambient occlusion | omgevingsocclusie | |
| physically based | fysiek gebaseerd | |
| lighting (ignore lighting) | belichting | |
| shading (what the 3D pane draws) | schaduwweergave | |
| system definition | systeemdefinitie | *de definitie*, so *ze/haar* |
| category | categorie | |
| reference plane / reference line | referentievlak / referentielijn | |
| nested system | genest systeem | |
| representation | representatie | |
| host record | hostrecord | |
| ordinate dimension | coördinaatmaat | follows `cmd.annotate.dimordinate.title` |
| datum (of an ordinate dimension) | nulpunt | |
| jogged radius / arc length / center mark / center line | verspringende straalmaat / booglengtemaat / centrummarkering / hartlijn | follows the existing command titles |
| magnification (ZOOM Center) | vergroting | `nX` stays as typed |
| extent (ZOOM Object) | omvang | as in *Zoomen op omvang* |

*Build* (the sibling product) stays *Build*, like *Draft*. It is not the
software *build* that the license strings mean.

Uncertain — for the reviewer:

- **Subsurface** was left as a loanword (*Subsurfacekleur*, *Subsurfacestraal*). The alternative is *ondergrondse verstrooiing*, which is accurate but long, and I am not sure any Dutch renderer uses it.
- **Satijnglans** for *sheen*. The alternatives are *fluweelglans*, or the loanword *sheen*. Plain *glans* is already used for shine and gloss.
- **Metaalachtig** for *metallic*, and the awkward *Textuur voor metaalachtig*. The alternatives are *metalliciteit* (a noun, which suits the map better) or *Metallic* as a loanword.
- **Opaciteit** for *opacity*. The alternative is *dekking*, which image editors use but which could read as *coverage*.
- **Reliëftextuur** for *bump map*. The alternative is the loanword *bumpmap*, which is probably more common among Dutch 3D users, but *map* collides with *map* = folder.
- **Verplaatsingstextuur** for *displacement map*. The alternative is the loanword *displacementtextuur*.
- **Omgevingsocclusie** for *ambient occlusion*. Dutch users may expect the English term.
- **Omgeving** for the *Ambient* colour field and *Omgevingstextuur* for *Environment map*: two concepts share one Dutch stem. The alternatives are *Omgevingskleur* for the field, or *Reflectieomgeving* for the map.
- **Speculair** for *specular*. The alternative is *spiegelend*.
- **Nulpunt** for an ordinate dimension's *datum*. The alternatives are *referentiepunt* and *oorsprong*. `dim.echo.ordinateX` already says *UCS-oorsprong*.
- **Representatie** for a system's *representation*. The alternative is *weergave*, but *weergave* already means a named view.
- **Brekingsglans** for *refraction gloss*. The alternative is *refractieglans*, which pairs better with *Reflectieglans*.

### The preview mark (2026-10-02)

The chooser lists this language as a **preview** with a mark in its own words,
and choosing it puts one line on the command line saying it is machine-drafted
and asking for reports (`language.label.preview`, `language.echo.preview`).

| English | nl-NL | Note |
|---|---|---|
| preview (of a language not yet reviewed) | voorlopige versie | Not *voorbeeld* (the plot preview) and not *proefversie*, which reads as a time-limited trial licence. Alternative: the loanword *preview*, or *bèta*. |

Uncertain — for the reviewer: whether a drafter reads *voorlopige versie* as "not finished
yet", which is the only thing the mark has to say.
