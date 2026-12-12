# Brazilian Portuguese (pt-BR) glossary

The terms the `pt-BR` overlay in `src/i18n/locales.ts` uses. It was written
before the overlay, so that about 5,200 strings would use one word for each
concept.

> ⚠ **This is an agent-drafted glossary for an agent-drafted translation.** No
> native speaker has reviewed either one. `pt-BR` is offered as a marked **preview** (decided
> 2026-10-02) until someone does, and **the reviewer should start here.** A term changed in this
> table is a change to every string that uses it, so an error here is the
> cheapest one to fix.

## Register and typography

| Rule | Choice |
|---|---|
| Variant | **Brazilian**: *arquivo* rather than *ficheiro*, *tela* rather than *ecrã*, *salvar* rather than *guardar*. The plural rule in `locales.ts` is also Brazil's. |
| Form of address | Impersonal and polite. Prompts use the third-person imperative (*Especifique o primeiro ponto*, *Selecione objetos*, *Digite*). Where a pronoun is unavoidable it is *você*. |
| Capitalisation | **Sentence case** for titles, menus, buttons and tabs (*Alinhar bloco*, not *Alinhar Bloco*). Proper names, acronyms and typed command names are the exceptions. |
| Quotation marks | Curly double quotes around a name: “{name}”. |
| Dash between clauses | A spaced em dash (*travessão*): ` — `. |
| Colon, semicolon, `?`, `!` | Closed up against the word, as in English. |
| Ellipsis | `…`, as in the canonical. |
| Numbers inside a sentence | Exactly as the canonical writes them. A decimal is always a point (`0.785r`, `1.5`), because the command line reads a comma as a coordinate separator. |

## Never translated

- **Command names and aliases**: `LINE`, `BCLOSE`, `COMPPARAM`, `SAVE`, `QUIT` and the rest. They are what the drafter types.
- **Prompt keywords and option letters**: `Save`, `Show`, `Formula Clear`, `Yes`/`No`, `eXit`, `[Add/Remove/…]`, and phrases like *"or B to browse"*. A sentence can tell the drafter to type one: *Digite Yes ou No.*
- **File formats and units**: DXF, DWG, STEP, IFC, PDF, SVG, STL, glTF, `.amdr`. The unit words are translated only where the canonical treats them as prose, as in `units.amount.*`.
- **Product names**: *Draft*, *Amalgative Draft*.

## Terms

| English | Portuguese (Brazil) | Note |
|---|---|---|
| drawing | desenho | |
| command | comando | |
| command line | linha de comando | |
| prompt | solicitação / prompt | |
| layer | camada | |
| current layer | camada atual | |
| block | bloco | |
| block reference | referência de bloco | |
| block definition | definição de bloco | |
| attribute | atributo | |
| component | componente | |
| parameter | parâmetro | |
| dimension (object) | cota | |
| dimensioning | cotagem | |
| dimension style | estilo de cota | |
| dimension line / extension line | linha de cota / linha de extensão | |
| arrowhead | seta | |
| leader | linha de chamada | *chamada* for short, as in a command title |
| hatch | hachura | *hachurar* (verb) |
| hatch pattern | padrão de hachura | |
| boundary | contorno | |
| viewport | viewport | *a viewport* |
| layout | layout | *o layout* |
| sheet | folha | |
| model space / paper space | espaço do modelo / espaço do papel | |
| plot / print | plotar / plotagem | *estilo de plotagem*, *tabela de estilos de plotagem* |
| polyline | polilinha | |
| line / arc / circle / ellipse | linha / arco / círculo / elipse | |
| spline | spline | |
| construction line / ray | linha de construção / semirreta | |
| revision cloud | nuvem de revisão | |
| region | região | |
| object snap | snap ao objeto | |
| snap point | ponto de snap | |
| snap marker | marcador de snap | |
| aperture | abertura | |
| endpoint / midpoint / center | extremidade / ponto médio / centro | |
| geometric center | centro geométrico | |
| quadrant / node / insertion | quadrante / nó / inserção | |
| intersection / apparent intersection | interseção / interseção aparente | |
| perpendicular / tangent / parallel | perpendicular / tangente / paralelo | |
| extension / nearest | extensão / mais próximo | |
| grip | alça | |
| selection / select | seleção / selecionar | |
| selection window / crossing | janela de seleção / seleção cruzada | |
| fence | cerca | ⚠ TRIM's fence is a cutting line and is **linha de corte**. The two are not one concept. |
| object / entity | objeto | |
| linetype / lineweight | tipo de linha / espessura de linha | |
| color | cor | ByLayer and ByBlock are typed values and stay as they are |
| text style | estilo de texto | |
| table / cell | tabela / célula | |
| field | campo | |
| xref (external reference) | referência externa (xref) | |
| underlay | referência subjacente (underlay) | |
| image | imagem | |
| trim / extend | aparar / estender | |
| offset | deslocamento paralelo | the command name OFFSET stays |
| fillet / chamfer | concordância / chanfro | |
| mirror / array | espelhar / matriz | |
| move / copy / rotate / scale / stretch | mover / copiar / rotacionar / escalar / esticar | *escala* is the noun |
| explode / join / break | explodir / unir / quebrar | |
| erase | apagar | |
| undo / redo | desfazer / refazer | |
| zoom / pan | zoom / pan (deslocar a vista) | |
| UCS | UCS (sistema de coordenadas do usuário) | |
| origin | origem | |
| solid / surface / mesh | sólido / superfície / malha | |
| extrude / revolve / sweep / loft | extrudar / revolucionar / varrer / loft | |
| union / subtract / intersect | união / subtração / interseção | |
| face / edge / vertex | face / aresta / vértice | |
| visual style | estilo visual | |
| wireframe / hidden / shaded / shaded with edges / x-ray | aramado / oculto / sombreado / sombreado com arestas / raio X | |
| ribbon / toolbar / panel / tab | faixa de opções / barra de ferramentas / painel / guia | |
| settings | configurações | |
| properties | propriedades | |
| units | unidades | |
| file / folder | arquivo / pasta | |
| save / open / import / export | salvar / abrir / importar / exportar | |
| recovery copy | cópia de recuperação | |
| update (software) | atualização | |
| graph / node / wire | grafo / nó / conexão | the §17 node graph |
| formula | fórmula | |
| template | modelo | *modelo de desenho* where it could be read as model space |

## Plurals

⚠⚠ **Zero is SINGULAR in Brazilian Portuguese**, as in French: CLDR's `one`
is `i = 0..1`, so *0 arquivo*, *1 arquivo*, *2 arquivos*. `locales.ts`
declares that rule for `pt-BR`. A `.one` string is therefore also the ZERO
string, and it must never write the number out as *1* or *um*.

⚠ **CLDR has a third category, `many`, that the catalogue cannot express.**
Since CLDR 42, Portuguese uses `many` for exact multiples of a million
(*1.000.000 **de** arquivos*). The `LanguageDef.plural` type returns only
`one | other`, and the catalogue holds only `.one` and `.other` keys. A count
of 1,000,000 therefore renders as `other`, without *de*. That is a small
grammatical slip, it is recorded here, and it is not hidden.

⚠ The `locales.ts` rule is `n === 0 || n === 1`. CLDR's `i = 0..1` also
covers 0.5 and 1.5, so the two differ only on a fractional count. Nobody has
checked whether any `tPlural` call can pass a fractional count.

## Added for 0.6.6 (2026-10-02, agent-drafted, NOT reviewed)

The 94 keys main gained after this draft was cut are translated, and the
draft was swept for work cards TR-1 to TR-4 (`WORK_CARDS_0.6.5.md` (removed 2026-10-27; in git history)). Terms
chosen for the new strings:

| English | Portuguese (Brazil) | Note |
|---|---|---|
| hot grip | alça ativa |  |
| grip hover outline | contorno da alça sob o cursor |  |
| gizmo handle | controle | ⚠ not *alça*, which is already GRIP here: the two meet in one prompt (`solidGrip.refuse.mirrorUpright`) |
| override (a text or dimension property) | substituir |  |
| text box (boxed TEXT) | caixa de texto |  |
| Space (the key) | barra de espaço |  |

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

Measured over 590 UI labels, 89 over 1.6×

| # | key | English | pt-BR | ratio |
|---|---|---|---|---|
| 1 | `cmd.xref.manage.title` | Xref | Referência externa | 4.50 |
| 2 | `panel.xrefs.label` | Xrefs | Referências externas | 4.00 |
| 3 | `cmd.panel.xrefs.title` | Xrefs | Referências externas | 4.00 |
| 4 | `cmd.modify.offset.title` | Offset | Deslocamento paralelo | 3.50 |
| 5 | `cmd.draw.ray.title` | Ray | Semirreta | 3.00 |
| 6 | `interface.showToolbars.label` | Toolbars | Barras de ferramentas | 2.63 |
| 7 | `cmd.underlay.attach.title` | Underlay | Referência subjacente | 2.63 |
| 8 | `cmd.settings.autosave.title` | Autosave | Salvamento automático | 2.63 |
| 9 | `cmd.settings.toolbar.title` | Toolbars | Barras de ferramentas | 2.63 |
| 10 | `cmd.xref.xclip.title` | Xclip | Recortar xref | 2.60 |
| 11 | `panel.underlays.label` | Underlays | Referências subjacentes | 2.56 |
| 12 | `cmd.panel.underlays.title` | Underlays | Referências subjacentes | 2.56 |
| 13 | `cmd.settings.ribbontools.title` | Ribbon Tools | Ferramentas da faixa de opções | 2.50 |
| 14 | `interface.showRibbon.label` | Ribbon | Faixa de opções | 2.50 |
| 15 | `cmd.settings.ribbon.title` | Ribbon | Faixa de opções | 2.50 |
| 16 | `cmd.edit.cutclip.title` | Cut to Clipboard | Recortar para a área de transferência | 2.31 |
| 17 | `cmd.settings.ribbonicons.title` | Ribbon Icon Size | Tamanho dos ícones da faixa de opções | 2.31 |
| 18 | `cmd.settings.severwarn.title` | Sever Warning | Aviso de ruptura do histórico | 2.23 |
| 19 | `cmd.graph.nodePick.title` | Node Pick | Selecionar para o nó | 2.22 |
| 20 | `cmd.layout.pagesetup.title` | Page Setup | Configuração de página | 2.20 |
| 21 | `menu.tools` | Tools | Ferramentas | 2.20 |
| 22 | `cmd.inquiry.id.title` | ID Point | Identificar ponto | 2.13 |
| 23 | `spaceTabs.menu.pageSetup` | Page setup… | Configuração de página… | 2.09 |
| 24 | `cmd.edit.copyclip.title` | Copy to Clipboard | Copiar para a área de transferência | 2.06 |
| 25 | `cmd.settings.savetime.title` | Autosave Interval | Intervalo de salvamento automático | 2.00 |
| 26 | `cmd.settings.cmdsuggest.title` | Autocomplete Rows | Linhas de preenchimento automático | 2.00 |
| 27 | `cmd.underlay.extract.title` | Underlay Extract | Extrair da referência subjacente | 2.00 |
| 28 | `interface.ribbonIconSize.label` | Icon size | Tamanho dos ícones | 2.00 |
| 29 | `cmd.settings.workspace.title` | Workspace | Espaço de trabalho | 2.00 |
| 30 | `drafting.isoplane.label` | Isoplane | Plano isométrico | 2.00 |

## Added for the 0.6.6 preview (2026-10-02, agent-drafted, NOT reviewed)

The 229 keys main gained after the last sync (materials, system definitions
and `.amsys`, DWG dimensions, ZOOM's All/Center/Object, file import) and 5
re-worded keys (`plot.centringDecidesOffset`, `plotModel.doesNotFit`,
`zoom.prompt.scaleFactor`, `dwgExport.degraded.dimensionKind.one/.other`)
were translated. Terms chosen for the new concepts:

| English | Portuguese | Note |
|---|---|---|
| material | material | *atribuir* a material (assign), *remover* it from a selection (clear) |
| Materials panel | painel Materiais | |
| source (of a material) | origem | *Criado no Draft*, *Arquivo DXF*, *Não registrada* |
| diffuse / ambient / specular / emission / reflection | difusa / ambiente / especular / emissão / reflexão | adjectives agree with *cor* |
| shine (0–255) | brilho | |
| gloss / glossiness (of a reflection) | nitidez | kept apart from *brilho*, which is SHINE |
| reflectivity / refraction index | refletividade / índice de refração | |
| physically based (PBR) | baseado em física | |
| base color / metallic / roughness | cor base / metálico / rugosidade | |
| specular tint / sheen / sheen tint | tonalidade especular / lustro / tonalidade do lustro | |
| clear coat | verniz | |
| subsurface / scattering | subsuperfície / dispersão | |
| anisotropy | anisotropia | |
| opacity | opacidade | |
| texture / texture map / map (slot) | textura / mapa de textura / mapa | *Mapa de relevo* (bump), *Mapa de normais*, *Mapa de oclusão de ambiente* |
| displacement map | mapa de deslocamento | ⚠ *deslocamento* is also OFFSET (plot offset, texture offset); context separates them |
| tiling / repeat (texture) | repetição | as `fileImport.echo.threeDmTextureMapping` already had it |
| channel (texture) | canal | |
| self-illumination / translucence | autoiluminação / translucidez | |
| system definition | definição de sistema | *.amsys*; the tab reads *{label} (sistema)* |
| category (of a system) | categoria | stored as typed; Build reads it |
| reference plane / reference line | plano de referência / linha de referência | |
| nested system | sistema aninhado | as *referência aninhada* |
| representation | representação | |
| host record | registro de hospedeiro | |
| live link (a reference) | vínculo ativo | |
| zoom to (objects, extents) | enquadrar | as the existing `zoom.refuse.empty` |
| magnification | ampliação | `nX` stays as typed |
| ordinate dimension / datum | cota ordenada / ponto de referência | |
| jogged radius / leader (in the DWG list) | raio com dobra / linha de chamada | as `cmd.annotate.dimjogged.title` |
| written (to an export file) | gravado | as the existing `dwgExport.*` and `export.threeDm.*` |

Uncertain — for the reviewer:

- **nitidez** for reflection/refraction *gloss* — considered *glossiness* kept in English (common in Brazilian rendering tutorials) and *brilho da reflexão* (rejected: *brilho* is SHINE here).
- **lustro** for *sheen* — considered keeping *sheen* in English, or *brilho acetinado*.
- **verniz** for *clear coat* — considered *camada transparente* or keeping *clearcoat*.
- **tonalidade** for *tint* — considered *matiz* or *tinta*.
- **subsuperfície** for *subsurface* — considered *subsuperficial* (adjective) or *SSS*.
- **dispersão** for *scattering* — considered *espalhamento*.
- **mapa de oclusão de ambiente** — considered *oclusão ambiental*.
- **mapa de deslocamento** for *displacement map* — collides in wording with OFFSET (*deslocamento*); considered *mapa de displacement*.
- **mapa metálico** for *metallic map* — considered *mapa de metalicidade*.
- **registro de hospedeiro** for the system's *host record* — considered *registro do host*.
- **ponto de referência** for an ordinate dimension's *datum* — considered *origem da cota* or *datum*.
- **(desativado)** after a texture file name — masculine because it agrees with *mapa*; *(desativada)* if a reader takes it as the *textura*.

### The preview mark (2026-10-02)

The chooser lists this language as a **preview** with a mark in its own words,
and choosing it puts one line on the command line saying it is machine-drafted
and asking for reports (`language.label.preview`, `language.echo.preview`).

| English | pt-BR | Note |
|---|---|---|
| preview (of a language not yet reviewed) | versão preliminar | Set off with a spaced em dash rather than brackets, because the endonym *Português (Brasil)* already has a pair. Alternative: *prévia*, *beta*. |

Uncertain — for the reviewer: whether a drafter reads *versão preliminar* as "not finished
yet", which is the only thing the mark has to say.
