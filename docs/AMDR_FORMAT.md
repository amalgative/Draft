# The `.amdr` file format — container specification

**Version 1 of the container. Document format 3.**
Describes files written by Amalgative Draft 0.5.0 B1 and later.

---

## Licence and implementation grant

This document is dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

**Anyone may implement this format, in any software, for any purpose including
commercial use, royalty-free, with no obligation to attribute Amalgative or to
seek permission.** This grant covers the format described here. It does not
grant any right in Amalgative Draft itself, which is licensed separately under
the Apache License 2.0 (see `LICENSE` in its repository), nor in any Amalgative
trademark.

> The paragraph above is the operative one. The document licence covers this
> prose; the grant is what answers the question an implementer's counsel
> actually asks.

> 2026-10-10: the paragraph above said Draft itself "is proprietary". From
> 0.6.6 Draft is released under the Apache License 2.0, so that clause now
> names the licence. The grant for the format is unchanged.

---

## What is stable, and what is not

| Part | Status |
|---|---|
| The SQLite container — tables, columns, encodings, precedence | **Specified here. Stable.** |
| Layer records | **Specified here. Stable.** |
| The `doc` metadata blob's top-level keys | Enumerated here, **not yet specified in detail** |
| `entity.data` — the geometry payload | **Not specified. Unstable.** |

The container has been at version 1 since the format was introduced and no
change to it is planned. The *document* format is a separate number and is still
moving: it went 2 to 3 on 2026-09-05 when block-reference scale became per-axis.

**Do not build a product on `entity.data` yet.** It is legible — it is plain
JSON and you may read it — but its shape changes without a container bump, and
this document makes no promise about it. A second part covering the entity model
will follow once the document format settles at 1.0.

---

## The container

An `.amdr` file is an **SQLite 3 database**. There is no envelope, no header of
our own and no compression: `sqlite3 drawing.amdr .tables` works today, and any
SQLite binding in any language can open one.

The writer sets `PRAGMA journal_mode = WAL`. A reader need not set it, but
**WAL mode is recorded IN the file** — header bytes 18 and 19 are `2` in every
file Draft's desktop writes (unlike the other journal modes, WAL persists).
A reader that opens the bytes in memory rather than as a file (a browser
build, `sqlite3_deserialize`) has no WAL to consult, and should set those two
bytes to `1` on its copy first; the browser version of Draft does exactly that.
Files written by the browser version are in rollback mode (`1 1`); Draft's
desktop switches them to WAL the first time it opens them.

Be aware too that a drawing open in Draft may have `-wal` and `-shm` sidecar
files beside it, and copying the `.amdr` alone while it is open can miss
committed data. Copy all three, or copy while Draft is closed.

Tables not described here may exist in files written by later versions. **Ignore
tables and columns you do not recognise**; do not treat them as an error.

### `schema_version`

```sql
CREATE TABLE schema_version (version INTEGER NOT NULL);
```

One row. Currently `1`. This is the **container** version — the shape of the
tables in this document. It is not the document format version; see below.

### `document`

```sql
CREATE TABLE document (key TEXT PRIMARY KEY, value TEXT);
```

A key/value table holding exactly five keys. **The `value` encoding differs per
key, and this is the easiest thing in the format to get wrong:**

| key | encoding | example |
|---|---|---|
| `version` | decimal integer, as text | `3` |
| `handleSeq` | decimal integer, as text | `412` |
| `name` | raw text, **not** JSON-quoted | `Basement` |
| `activeLayerId` | raw text, **not** JSON-quoted | `0` |
| `doc` | a JSON **object**, as text | `{"layouts":[…],…}` |

`version` is the **document format version** — 3 at the time of writing. If the
key is absent, a reader should treat the file as document format 1.

**Since 0.6.6 one kind of file writes 4: a system definition** (`.amsys`, the
parametric part Amalgative Build places). It is the same container, read by the
same reader, with one more key in the `doc` blob (`system`). Every drawing still
writes 3. The 4 is there so that 0.6.5 and earlier **refuse** a system
definition ("saved by a newer version") rather than open it as a plain drawing
and save the definition away on its next SAVE. A reader that does not implement
systems may read a 4 as a drawing; it must not write one back under the same
name.

`handleSeq` is the drawing's entity-id high-water mark. A writer adding entities
must advance it past every id it mints, or a later session will mint a duplicate.

### `layer`

```sql
CREATE TABLE layer (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    color      TEXT NOT NULL,
    lineweight REAL NOT NULL,
    linetype   TEXT NOT NULL,
    on_        INTEGER NOT NULL,
    frozen     INTEGER NOT NULL,
    locked     INTEGER NOT NULL,
    plot       INTEGER NOT NULL
);
```

- `on_` carries a trailing underscore because `ON` is a SQL keyword. The
  underscore is part of the column name.
- `on_`, `frozen`, `locked` and `plot` are booleans stored as `0` or `1`. Read
  any non-zero value as true.
- `lineweight` is in **millimetres**. `0.25` is the default.
- `linetype` is a linetype *name*, e.g. `Continuous`, `Hidden`, `Center`.
- `color` is either a CSS hex colour (`#ffffff`) or the literal sentinel
  **`ByBackground`**, which means "whatever reads against what is behind it" —
  dark on paper, light on a dark model canvas. It is Draft's equivalent of
  colour 7 in the colour index of conventional CAD programs. Files written
  before document format 2 have a literal colour where later files have this
  sentinel.

A writer that omits a field should use these defaults, which are what Draft
writes: `color` `#ffffff`, `lineweight` `0.25`, `linetype` `Continuous`, `on_`
`1`, `frozen` `0`, `locked` `0`, `plot` `1`.

### `entity`

```sql
CREATE TABLE entity (
    id       TEXT PRIMARY KEY,
    type     TEXT NOT NULL,
    layer_id TEXT NOT NULL,
    data     TEXT NOT NULL
);
CREATE INDEX entity_layer ON entity(layer_id);
```

`id`, `type` and `layer_id` are real columns so they can be indexed and queried
— a reader can list a drawing's contents, or load one layer, without parsing any
geometry.

**`data` is an opaque JSON object, as text.** It holds the entity's own fields
and nothing else; `id`, `type` and `layerId` live in the columns. It is stored
and returned verbatim and is **not covered by this specification** — see the
stability table above.

Note the column is `layer_id` but the corresponding JSON field, when a document
is assembled in memory, is `layerId`.

### The version log

Six tables record the drawing's history (Draft's §18). A reader that only wants
geometry may ignore all six; a writer that does not implement history should
leave them empty rather than absent.

```sql
CREATE TABLE version_delta (
    branch TEXT NOT NULL, seq INTEGER NOT NULL, label TEXT NOT NULL,
    time INTEGER NOT NULL, author TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (branch, seq));

CREATE TABLE version_branch (
    name TEXT PRIMARY KEY, from_branch TEXT, fork_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL, author TEXT NOT NULL);

CREATE TABLE version_head (
    id INTEGER PRIMARY KEY CHECK (id = 1), branch TEXT NOT NULL);

CREATE TABLE version_snapshot (
    branch TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL,
    PRIMARY KEY (branch, at));

CREATE TABLE version_mark (
    branch TEXT NOT NULL, at INTEGER NOT NULL, name TEXT NOT NULL,
    time INTEGER NOT NULL, author TEXT NOT NULL,
    PRIMARY KEY (branch, at, name));

CREATE TABLE version_shared (
    room TEXT NOT NULL, branch TEXT NOT NULL, n INTEGER NOT NULL,
    PRIMARY KEY (room, branch));
```

**`version_delta` and `version_snapshot` are append-only. Do not delete from
them.** They are not a cache: they *are* the drawing's history, and the step
somebody wants back on Thursday is exactly the one a size cap would have dropped.
`seq` is the client's append order, so re-sending a delta already stored is a
no-op under `INSERT OR IGNORE`.

`version_snapshot` is a *base* — the drawing's state at log position `at` — so
that state can be answered without folding the whole chain. It replaces on
conflict rather than appending, because two states at one position would be two
answers to one question. It never replaces the deltas.

`time` and `created_at` are Unix milliseconds. `data` and `state` are opaque
JSON, for the same reason as `entity.data`.

**Since 0.6.6 a delta can carry a seventh kind of named-table row, `material`**,
beside `layer`, `textStyle`, `dimStyle`, `layout`, `block` and `pageSetup`. It is
the one kind keyed by an ID rather than a name: the row's `name` holds the
material's id, and its human name is inside `value` with its other fields,
because material names repeat (one 3DM model holds five called `White`). No
table or column changed for it. 0.6.5 reads such a delta, keeps the rows and
applies none of them (measured against the released build; it treats `material`
as a kind it does not know).

---

## Reading a drawing

The minimum useful read is four statements:

```sql
SELECT value FROM document WHERE key = 'version';
SELECT id, name, color, lineweight, linetype, on_, frozen, locked, plot FROM layer;
SELECT id, type, layer_id, data FROM entity;
SELECT value FROM document WHERE key = 'doc';
```

### Precedence — the rule that matters

The `doc` blob contains **everything except layers and entities**, and it
*also* still contains `version`, `name`, `handleSeq` and `activeLayerId`.
Those four are therefore duplicated: once as their own `document` rows, and
once inside the blob.

**The rows win.** Start from the blob, then overlay `version`, `name`,
`handleSeq`, `activeLayerId`, `layers` and `entities` from the tables. The tables
are what the indexes and partial loads exist for, and a blob written by a
different build must never override rows a reader has just read.

A file with no `doc` key at all is valid — it predates the blob — and reads as
the four scalars plus layers and entities.

### Layer fields beyond the nine columns — `layerExtras`

A layer can carry more than the `layer` table's nine columns — today
`transparency` (0 opaque to 1 invisible), `plotStyle` (a plot style name),
`parent` (the id of the layer it is nested under) and, **since 0.6.6**,
`material` (the id of a material in the drawing's `materials`, absent for the
default a DWG or DXF names `Global`). **Since 2026-09-23** a writer puts every
such field in the `doc` blob under `layerExtras`, keyed by layer id:

```json
"layerExtras": { "walls": { "transparency": 0.5, "plotStyle": "Screened", "parent": "0", "material": "acad:Concrete" } }
```

- A reader overlays the table's layers as before, then **merges each layer's
  extras into it — the columns win** over an extra of the same name — and does
  not pass `layerExtras` on as a document key.
- The key is written **only when some layer has such a field**, so a drawing
  whose layers are plain produces the same file as before it existed.
- ⚠ **Files written before 2026-09-23 lost these three fields** on save: the
  table had no column for them and `layers` is not kept in the blob. Such a file
  has nothing to recover; its layers read as opaque, top level, and plotting
  with the table default.
- A reader that ignores `layerExtras` — any earlier Draft — reads every layer's
  nine columns exactly as it always did.

### Top-level keys inside `doc`

Enumerated so an implementer knows what is there. Their contents are **not
specified in this part**:

`version`, `name`, `handleSeq`, `author` (optional), `activeLayerId`,
`currentElevation`, `currentThickness`, `currentColor`, `currentLinetype`,
`currentLineweight`, `currentPlotStyle` (0.6.6), `currentHatch`,
`currentTextStyle`, `currentDimStyle` (each optional, written only when it is
not the default), `textStyles`, `patterns` (optional), `units`, `dimStyles`,
`tableStyles`, `blocks`, `imageDefs`, `materials` (optional), `nodes` and
`wires` (optional, present only when the drawing has a parametric graph),
`layouts`, `plotStyleTables`, `defaultPlotStyleTable` (0.6.6, optional),
`pageSetups`, `activeSpace`, `annotationScale`, `ltscale`, `patternUnitScale`,
`gapTolerance`, `hatchConstruction`, `annoAllVisible` (each optional),
`gridLimits` (optional), `savedView` (0.6.6, optional), `lastPlotWindow` (0.6.6,
optional), `ucs`, `views`, `system` (0.6.6, a system definition only),
`workspace` (optional), and `layerExtras` (optional; described above — storage,
not a document field).

*(Re-derived 2026-10-07 from the reader's schema in `src/io/amdr.ts`. Until then
this list named 18 keys and missed 24, among them every `current…` setting,
`units`, `materials`, `ucs` and `views` — most of which 0.6.5 already wrote.)*

Optional keys are written **only when they have a value**, so a drawing that
uses none of them produces a file byte-identical to one written before those
fields existed.

---

## What 0.6.6 adds, and what 0.6.5 does with it

*Written 2026-10-07 for 0.6.6, which is not released yet, from the reader and
writer in `src/io/amdr.ts` and the entity types. "First written by" is the first
release whose files carry the field; every row below is 0.6.6. Where a row says
**measured**, an agent opened a file this build wrote in `git archive
v0.6.5-beta`; where it says **from the code**, it is read off 0.6.5's source and
nobody has opened the file in that build.*

No table and no column changed: everything below rides the `doc` blob or the
opaque `entity.data`. All of it is **optional, and absent means what every older
file meant**, so a file that uses none of it is byte-identical to what 0.6.5
writes for the same drawing.

### Fields in an entity's `data`

`entity.data` stays unspecified, but these three are named here because they
decide what an older reader draws. 0.6.5 stores every entity's JSON whole and
writes it back whole, so **none of the three is lost when 0.6.5 re-saves**.

| field | on | what it holds | what 0.6.5 does with it |
|---|---|---|---|
| `tilt` | a `surface` (an open sheet from STEP, 3DM, DWG or DXF) | the surface's orientation in space as a unit quaternion `{x, y, z, w}`, applied after its plan `rotation`, about its base point — exactly a solid's `tilt`. Absent means upright, and a surface never turned out of the plan writes none | **Measured:** opens the file and says nothing; draws the surface upright (it never reads the field) and keeps it on re-save, and this build reopens that re-save with every edge where it was. A plan ROTATE done in 0.6.5 adds to `rotation` under the kept tilt, so it turns about the wrong axis |
| `roll` | a solid made by SWEEP with Alignment on (`primitive.kind: "sweep"`) | the bearing, in radians, of the drawn profile's axis that runs across the path, in the solid's own frame — what lets a regenerate read the profile the same way after ROTATE, MIRROR or a UCS turned in its plane. Absent means 0, which reads an older sweep exactly as before | **From the code:** draws the stored body as it is and keeps `roll` on re-save. It does not read it, so if the outline or path is edited there, 0.6.5's regenerate reads the section off the profile's own plane as it always did, and a turned or mirrored sweep comes back rolled |
| `rowFit` | a `table` | `"glyphs"`: the rows are sized by the real width of each cell's letters, in the cell's own text style. Absent: the older estimate (0.62 of the text height per character). New tables are born `"glyphs"`; an existing table becomes one the first time it is edited, and keeps its old rows until then | **From the code:** keeps the field on re-save, but sizes every table by the estimate, so a `"glyphs"` table's rows can differ there — a cell may wrap to one line more than its row holds, which is the overflow 0.6.6 fixed |

### Keys in the `doc` blob, and inside its rows

| key | where | what it holds | what 0.6.5 does with it |
|---|---|---|---|
| `currentPlotStyle` | `doc` | the plot style name new objects take (CPLOTSTYLE). Written only when it is not `ByLayer` | **From the code:** not in its schema, so dropped on open: new objects there take ByLayer, and its re-save loses the setting. Objects already drawn keep their own `plotStyle`, which 0.6.5 reads |
| `lastPlotWindow` | `doc` | `{minX, minY, maxX, maxY}` in model units — the last window plotted from model space, for PLOT's **Last**. Written only once there is one; a rectangle with no area reads as absent | **From the code:** dropped on open (0.6.5 cannot plot model space at all) and lost on re-save |
| `savedView` | `doc` | `{space, centre: {x, y}, halfHeight}` — the view the drawing was saved at, restored on OPEN. A file without it opens framed on its extents | **From the code:** dropped; 0.6.5 opens at its default view, as it opened every drawing |
| `defaultPlotStyleTable` | `doc` | the name of the drawing-wide pen table every sheet plots through unless it names its own (PLOTSTYLE Default) | **Measured:** dropped on open, lost on re-save; every table itself is kept |
| colour pen tables | `doc.plotStyleTables[]` | a CTB pen table, in the same array as the named tables: `{kind: "color", name, description?, pens: [{aci, color?, screening?, lineweight?, linetype?, plot?}]}`, `aci` 1–255, sparse (a pen that overrides nothing is not stored), `screening` 0–100, `lineweight` in millimetres. It has no `styles` field, on purpose | **Measured:** refused row by row, and said: OPEN reports *"1 plot style table could not be read and was dropped"*. A sheet naming it plots as drawn, and the table is gone after a re-save. (Writing `styles: []` would have made 0.6.5 read it silently as an empty named table.) |
| a sheet's pen table `""` | `doc.layouts[].plotStyleTable`, and a preset's `penTable` | the EMPTY name means "no pen table, on purpose" (PLOTSTYLE Set None, "Plot as drawn"), where an absent one means "follow the drawing's default" | **Measured:** an empty name finds no table, so 0.6.5 plots that sheet as drawn too |
| `ink`, `lineweights`, `printer`, `copies`, `tray`, `margins`, `penTable` | every page-setup row in `doc.pageSetups[]`, and a sheet's own `doc.layouts[].settings` | the plot preset's answers: `ink` is `"color"`, `"gray"` or `"mono"`; `lineweights` false plots every line at 0.09 mm; `printer` is the host's queue id; `copies` a whole number ≥ 1; `tray` the printer's own value; `penTable` a table name, or `""` for none. Absent means what a setup meant before each existed: colour (or whatever `monochrome` says), lineweights on, the default printer, one copy, the default tray, no margins, the drawing's default table | **Measured:** every setup opens; these seven are dropped, and lost on re-save. `monochrome` is still written, derived from the ink, so a GREY preset plots BLACK in 0.6.5; lineweights-off and margins are ignored |
| `margins` | as above | **the sheet's margins**: `{top, right, bottom, left}`, each ≥ 0, in the sheet's own paper units — a non-printing border the plot is cut to, drawn on the sheet as a dashed frame. Taken from the sheet's own `settings`, else its preset, else none. A malformed one is read as absent, whole, never half | **Measured:** ignored (the whole sheet prints) and lost on re-save |
| `default` | `doc.pageSetups[]` | `true` on the drawing's one Default preset, written only when true | **Measured:** dropped; this build reads 0.6.5's re-save back as presets with no default |
| `material` | `doc.layerExtras[id]` | the layer's material id (see `layerExtras` above) | **From the code:** dropped on open: the layer shows the default (`Global`), and its re-save loses it |
| `system` | `doc`, a system definition only | the `.amsys` record | never reaches 0.6.5: that file is format 4, which 0.6.5 refuses |

### Fields this version REMOVES or repairs when it opens a file

Nothing here changes what a reader must accept; it is what Draft's own reader
does to files earlier builds wrote.

- **A solid's stray `normal` is dropped, quietly.** Earlier builds wrote one onto
  a solid made or copied on a tilted UCS; a solid is placed by `at`, `elevation`
  and `tilt` alone, and nothing reads it. Not reported, and the drawing is not
  marked changed; the next save simply does not write it. A surface's `normal`
  is kept.
- **A layout viewport's `normal` and `elevation` are dropped, quietly**, for the
  same reason: a viewport always lies flat on its sheet, and no writer or plotter
  reads either. Earlier builds stamped them on (MVIEW on a tilted UCS or with ELEV
  set, MOVE upward, ROTATE out of the sheet), which hid the viewport's grips and
  showed a false Elevation. Not reported and not marked changed.
- **Three kinds of solid are REBUILT**, counted, said on the command line, and
  the drawing opens with unsaved changes (every save question says why), so
  saving keeps the repair:
  - a FILLET whose stored body does not sit on the solid it was made from (a
    filleted wedge moved, a filleted revolution stood on end, a rotated one's
    plan turned twice, a tilted one stood upright) — re-run from that solid and
    its stored radius;
  - a solid an earlier build stood UPRIGHT from an outline on a tilted plane
    (EXTRUDE, REVOLVE, SWEEP, LOFT, PRESSPULL) — rebuilt on the outline's plane,
    and a fillet or chamfer still sitting on it moves with it;
  - a REVOLVE stored flipped end for end along its axis (profile to the right of
    the axis) — rebuilt by today's rule, and its fillets with it.

  The repair runs in the reader, so a recovery copy, an XREF, a block library and
  a template get it too. Solids that were already right are never touched.
  **What 0.6.5 does with a repaired file, from the code:** a rebuilt solid is
  stored in fields 0.6.5 already reads (`at`, `elevation`, `tilt`, the cached
  section and mesh), so it draws the repaired body. An edit there that
  regenerates the solid from its outline uses 0.6.5's own builder — the one that
  made the defect — and this version repairs it again on the next open.

### Why the document format is still 3

The rule (the comments on `SCHEMA_VERSION` in `src/io/amdr.ts` give the
working): a bump is spent only when an older reader would **misread a field
into nonsense** or **lose data it cannot warn about in a way only a refusal
prevents**, because bumping is one-way — every older build then refuses every
newer file. 2 → 3 (2026-09-05) was such a case: an older build would have read a
per-axis block scale as a number and drawn nothing.

Nothing above meets it. Every new field is optional; no older reader computes on
one; and where 0.6.5 loses something it either says so (the colour pen table) or
does the nearest thing it can (a grey preset plots black, a tilted surface
stands upright). Refusing the file in 0.6.5 would be a new harm to every drafter
who opens a 0.6.6 drawing there, to prevent a loss they can undo by reopening it
here. The one change that does meet the rule — a system definition, which 0.6.5
would open, own and save without its definition — has its own number, 4, carried
only by that file.

---

## Writing a drawing

If you write `.amdr` files that Draft must open:

1. Set `document['version']` to the highest document format you actually
   produce. **Draft refuses to open a file whose version exceeds what that build
   reads** — it will not attempt a partial load. Claiming a version you do not
   implement makes your files unopenable in older Draft builds for no gain.
2. Advance `handleSeq` past every entity id you mint.
3. Keep the four duplicated scalars consistent between their rows and the blob.
   Draft's reader takes the rows, but another implementation reading the blob is
   entitled to expect agreement.
4. Leave tables you do not implement empty. Do not drop them.

---

## Reporting a problem with this document

If something here is wrong, ambiguous, or silent about a case you hit, that is a
defect in the specification and worth reporting, whether or not it is also a
defect in Draft.
