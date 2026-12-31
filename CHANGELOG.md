# Changelog — Amalgative Draft

Written for **testers**, not for developers: what changed for you, not which
module moved. `Removed` is never skipped — it is what justifies a major bump.

Versions are `X.Y.Z` with a channel suffix: **B**eta, **RC**, **R**elease.
`0.5.0 B1` is beta build 1 of 0.5.0.

## Unreleased

### Added

### Changed

### Fixed

### Removed

---

## 0.9.47 — 2026-12-31
### Added

- **Architectural Build-Out & Custom Assembly Studio (Wave v15):** upgraded `WALLTYPE` (`BimAssemblyModal`) into a 10-category Build-Out Studio with STC acoustic ratings, live 2D/elevation SVG previews, and reusable `.ambuildout` Build-Out Packs (`Passive House Mass Timber`, `Commercial Steel & Curtain Wall`, `Traditional Brick & Colonial Millwork` + JSON export/import); added parametric Door operations (7 styles) and leaf glazings (5 styles), Window muntin grids, transoms, and sidelites, multi-layer/tray/coffered ceilings, stair construction styles (`closedStringer`, `openSteelMonoStringer`, `monolithicConcrete`) with automatic stairwell shaft cuts, full boxed eaves (`fascia` + `soffit` + `gutter`), and parapet coping in `ROOFGEN`.
- **Multi-Story `ELEVATOR`, `AUTOFOOTING` & `PENETRATIONS`:** added `ELEVATOR` (`PassengerADA`, `HospitalStretcher`, `Freight`, `Residential`) generating fire-rated hoistway cores, pit slabs, sliding landing doors, floor shaft cuts, and 3D cab/guide rails; `AUTOFOOTING` (`StripAndPad`, `SteppedTerrain`, `PileFoundation` 4-pile caps with driven piles, `MatSlab`); and `PENETRATIONS` (`FIRESTOP`) inserting sleeved openings with 3D UL firestop collars, damper tags, and Penetration Schedule.
- **Skylights/Dormers, Automated Room Fit-Out, Balconies & 1:10 Details (Wave v16):** added `SKYLIGHT`/`DORMER` (`FlatCurb`, `RidgeLight`, `PyramidDome`, `SunTunnel`, `GableDormer`, `ShedDormer`, `EyebrowDormer`); `ROOMFITOUT` (`FullFitout`, `CeilingsAndLights`, `WetCoreAndMillwork`) generating per-room suspended/tray ceilings, 3D recessed LED luminaires, and program-matched fixtures respecting 1100 mm door clearances; `BALCONY`/`CANOPY` (`GlassBalcony`, `PicketBalcony`, `EntryCanopy`); `AUTODETAIL` generating 4 native `1:10` construction detail views (Wall-to-Foundation, Boxed Eave, Window Sill, Parapet Coping) reading real model assemblies onto sheet `A501`; and inline per-instance build-out override `<Select>` controls in `BimElementInspector`.

### Changed

- **Low-E Architectural Glass & 21-Locale Parity:** upgraded `BIM_MATERIAL_IDS.glass` to reflective sky-slate Low-E glazing, added 7 new BIM commands with custom SVG icons in the Ribbon (`556` commands, `434` glyphs), and shipped full 21-locale translations (`10,763` keys).

### Fixed

- **Wall Veneer & Gable-Peak Cladding Continuity:** fixed `emitVeneer` and added 4 mm profiled exterior/interior finish skins for roof-attached walls so exterior masonry/cladding continues seamlessly up triangular gable peaks with zero diagonal extrusion artifacts.
- **Multi-Story `FLOORPLAN` & `ROOFGEN` Coordination:** fixed exterior perimeter wall winding in `FLOORPLAN` so exterior finish faces outward and ensured `ROOFGEN` skips elevator overrun and dormer walls when computing the main roof footprint.

### Removed

---

## 0.9.46 — 2026-12-31
### Added

- **Multi-Story `FLOORPLAN` v2 & Smart Roof Targeting:** `FLOORPLAN` now supports 1-to-N story buildings (`Office2Story`, `Office3Story`, `Apartment3Story`, plus live `Stories` tweaker) with connected BIM stair cores, concrete floor slabs, and exterior brick / interior gypsum PBR materials; `ROOFGEN` (`Gable`, `Hip`, `Shed`, `Flat`, `Butterfly`) automatically targets the highest wall-bearing story and generates matching eave fascia trims.
- **BIM Topography, Live Associative Sections & Upgraded `AUTOCD`:** added `TOPOSITE` (`Hillside`, `Terraced`, `Basin`, `Mound`) with cut/fill volumes, retaining walls, and 2D marching-squares contour lines; `AUTOSECTION` with opening glazing breaks and live associative sync; and `AUTOCD` generating `G000` (`Cover & Project Summary`) and `A100` (`Site & Landscape Plan`) alongside `A101+`, `A201`, `A301`, `A501`, and `A601`.
- **Render Studio Site Realism, Clean 3D Mode & Direct 3D Click Tools:** added `GROUNDSTYLE` (`Shadow`, `Grass`, `Plaza`, `Gravel`, `Waterfront`, `Studio`) with automatic atmospheric sky and `Clean 3D` presentation mode, direct 3D viewport tools (`Pick Probe`, `Pick Focus`, and undoable `Paint 3D` material brush), `PROBE3D` shadow-raycast photometry & UTCI microclimate readout, biome `SCATTER3D` (`BiomeParkland`, `BiomeStreetscape`, `BiomeCourtyard`, `BiomeAlpine`) with terrain Z-draping, and live `GenOpTweakerBar` controls.
- **Interactive Acoustic & 4D Crane Dashboards + AI Self-Critique:** added room-aware Sabine RT60 `BimAcousticDashboard` with target-band overlays and Web Audio WAV auralization, 4D crane assembly logistics sync in `BimSchedule4DPanel`, `SCENEAUDIT` auto-heal command, two new built-in assistant skills (`Visual Self-Critic`, `Project Architect Scaffold`), and MCP Bridge v4 (`draft_scene_audit`, `draft_surface_probe`).
- **GPU Instanced `BlockRefEntity` Batching:** repeated 3D block references (such as scattered trees and site entourage) now batch into GPU `InstancedMesh` draw calls, packing 10,000+ instances in under 50 ms.

### Changed

- **Ribbon, Context Menu & 21-Locale Parity:** surfaced `ROOFGEN`, `TOPOSITE`, `AUTOSECTION`, `GROUNDSTYLE`, `PROBE3D`, and `SCENEAUDIT` with custom SVG icons in the Ribbon and idle viewport context menu, with full 21-locale i18n coverage.

### Fixed

- **Roof Base Elevation & Wall-to-Roof Attachment:** fixed `emitRoof`, `emitExtrusionRoof`, and `emitTrim` to honor `baseOffset` above the host level and adjusted wall `attachedProfile` clearance so walls never protrude through sloped roofs and roofs never sink to ground level.
- **Shaded `BlockRefEntity` Wireframe Cages & Hillside Ground Clearance:** suppressed solid facet wireframe cages on shaded `BlockRefEntity` entourage in 3D presentation views and lowered the Render Studio ground plane below hillside topography when terrain dips below Z=0.

### Removed

---

## 0.9.45 — 2026-12-30
### Added

### Changed

### Fixed

- **`SCATTER3D` Automatic Building-Footprint Exclusion:** scattering trees, shrubs, benches, bollards, or scale figures across a whole site now automatically excludes existing buildings (merging connected BIM wall and corridor solids across door and window openings so rooms stay completely empty) with per-asset canopy/clearance buffers (`2.2 m` deciduous trees, `1.5 m` conifers, `0.7 m` shrubs, `1.0 m` benches, `0.45 m` bollards and people), while still scattering across ground/terrain surfaces and courtyards between separate buildings. Open-path scatter also skips points inside excluded building footprints.

### Removed

---

## 0.9.44 — 2026-12-30
### Changed

- **True 3D `SCATTER3D` Entourage Solids:** upgraded all 6 `SCATTER3D` asset kinds (`DeciduousTree`, `ConiferTree`, `Shrub`, `BollardLight`, `Bench`, `Person`) to emit real shaded and path-traceable 3D solids (trunks, multi-layer canopies, tapered conifer cones, glowing bollards, timber benches, and scale figures) alongside their 2D plan symbols.
- **Multi-Part 3D Tower Crane & Calibrated Lift Weights (`CRANEREACH`):** upgraded the 3D crane model with a slim mast, cathead apex, operator cab, guy cables, concrete counterweight, trolley, hoist drop cable, and hook block, and calibrated precast/panel/member pick weights so standard buildings evaluate realistically against `Tower45m` and `Mobile60m` load-at-radius charts.
- **True 3D BIM `ACOUSTICRAY` Oblique Ray Tubes & Seat Pucks:** upgraded `bim.acousticRay` to emit 3D pitched reflection prism tubes and 3D color-coded audience seat pucks alongside its 2D analysis curves, and added physically bounded ISO 3382-1 `C80` / `C50` / `G` diffuse-tail clamping so low-ceiling rooms never report unphysical values.
- **Centered `Hillside Site Grading` Starter Recipe:** positioned the graded building pad squarely inside the sculpted 3D TIN hillside terrain so cut and fill earthwork slopes frame symmetrically in 3D Shaded and Pareto views.

### Fixed

- **Release Publishing & CI Resilience:** added complete-platform idempotency (`AMDR_SKIP_IF_ALL_PUBLISHED=1`) and updater-feed semver downgrade protection in `tools/publish.mjs`, added Windows NSIS/WiX tool caching (`~/AppData/Local/tauri`) and 3× retry backoff for transient CDN `502`s in `.github/workflows/windows.yml`, and upgraded `actions/cache@v4` → `v5` across Linux, macOS, and Windows release workflows.

### Removed

---

## 0.9.43 — 2026-12-30
### Added

- **Keyframe Camera, Sun-Study & Section-Peel Animation Timeline (Render Studio):** added a collapsible **Timeline** strip in Render Studio (`Sun Study` 6 AM → 6 PM, `Section Peel` cutaway reveal, `360° Orbit`, `+ Key`, `Play`/`Pause`, and live scrubber) powered by Catmull-Rom / smoothstep interpolation across Shaded 3D, Path Tracing, and all 18 Stylization modes.
- **Generative Space-Planning Solver (`FLOORPLAN`) & Live IBC/ADA Code & Egress Checker (`CODECHECK`):** added `bim.layoutSolve` (`FLOORPLAN` / `SPACEPLAN` / `GENPLAN`) with Apartment 2BR, Office Suite, and Clinic presets emitting native BIM walls, ADA doors, daylight windows, and rooms with net-to-gross efficiency reporting; added `bim.codeCheck` (`CODECHECK` / `EGRESSCHECK` / `ADACHECK`) to audit IBC egress travel distances and ADA minimum door clear widths, paired with the 10th built-in **`Code & Egress Auditor`** AI skill.
- **2D/3D Visual Model Diff & Revision Tracker (`MODELDIFF` / `BIMDIFF`):** added `view.modelDiff` (`Snapshot`, `Compare`, `RevClouds`, `ExportCSV`, `Clear`) to highlight Added (green), Modified (amber), and Deleted (red) entities on dedicated diff layers, export Change Schedule CSVs, and drop automatic Revision Clouds around changed clusters.
- **Freeform Facade Rationalization & Diagrid Nodes (`74 → 78` Node Graph Nodes):** added `diagridPanel`, `quadPanelize`, `planarCheck` (3D out-of-plane twist/warp deviation in mm + color-coded heatmap), and `panelUnfold` (flat fabrication grid with seam tabs), plus the 12th starter recipe **`Diagrid Tower`** and **`Max Twist (mm)`** objective in the Optimizer & Pareto Explorer.
- **Single-File Offline Interactive 3D Client Presentation Export (`WEBEXPORT` / `PRESENT`):** added `file.webPresent` (`WEBEXPORT` / `PRESENT` / `CLIENTDECK`) to export a zero-CDN, self-contained `.html` client review deck with interactive 3D orbit/zoom/pan, live Section Z slider, camera bookmarks, and slides.
- **Whole-Building Energy (`EUI` / Peak HVAC) & CSI/UNIFORMAT Value-Engineering (`ENERGYAUDIT` / `COSTEST`):** added `bim.energyAudit` (`ENERGYAUDIT` / `COSTEST` / `VALUEENG`) to evaluate window-to-wall ratio (`%`), weighted envelope U-value, peak heating/cooling (`kW`), annual operational `EUI` (`kWh/m²·yr`) across 5 climate zones, and UNIFORMAT II (`A10–D30`) cost (`$`) + embodied carbon (`kgCO₂e`) with CSV export, paired with the 11th built-in **`Value Engineer`** AI skill.
- **GeoJSON / XYZ Site Context Import (`SITEIMPORT`) & Civil Terrain / Grading / Stormwater Nodes (`78 → 82` Node Graph Nodes):** added `file.siteImport` (`SITEIMPORT` / `GEOJSONIN` / `OSMIN`) to project WGS84 GeoJSON buildings, roads, parcels, contours, and XYZ/CSV survey points into metric 3D context layers; added `terrainMesh`, `gradePad` (`cutM3` / `fillM3` / `netCutFillM3`), `watershedFlow`, and `roadAlignment` nodes, the 13th starter recipe **`Hillside Site Grading`**, and **`Net Cut/Fill (m³)`** in the Optimizer & Pareto Explorer.
- **Obstacle-Avoiding 3D MEP Auto-Router, Engineering Sizing & Penetration Sleeves (`MEPROUTE`):** added `bim.mepRoute` (`MEPROUTE` / `MEPSIZE` / `MEPSLEEVES`) with airflow/flow-rate/sloped-sanitary sizing, bend-penalized 3D orthogonal A* pathfinding around columns and stairs, automatic MEP clash rerouting, and firestop wall penetration sleeves.
- **3D Room Acoustics (`RT60` / `STI`) & Flutter-Echo Ray Analyzer (`ACOUSTICCHECK`):** added `bim.acousticCheck` (`ACOUSTICCHECK` / `RT60` / `ROOMACOUSTICS`) computing 6-band (`125–4000 Hz`) Sabine & Eyring reverberation time (`RT60`), Speech Transmission Index (`STI`), parallel hard-wall flutter-echo risk rays, and recommended `m²` of NRC-0.85 acoustic treatment across 5 room target profiles.
- **Bidirectional Spreadsheet + Amalgative Sequence Parameter Link (`DATALINK` / `SEQBIM`) & Solibri-Class Model QA (`MODELQA`):** added `bim.dataLink` (`DATALINK` / `BIMLINK` / `SEQBIM`) for round-trip CSV and live **Amalgative Sequence** Remote MCP sheet parameter editing (`ExportCSV`, `ImportCSV`, `PushSequence`, `PreviewSequence`, `PullSequence`) with strict protection of geometry-owned quantities, plus `bim.modelQa` (`MODELQA` / `QACHECK` / `BIMQA`) auditing 6 BIM coordination rules with CSV export and one-click `PushSequence` punchlist publishing.
- **3D Point-Cloud Scan-to-BIM & As-Built Deviation Heatmap (`SCANTOBIM` / `ASBUILTDIFF`):** added `bim.scanToBim` (`SCANTOBIM` / `ASBUILTDIFF` / `PC2BIM`) to extract horizontal floor slabs/levels and vertical wall/column planes from 3D point clouds into native `.ambd` BIM elements and compute millimeter-level point-to-BIM deviation heatmaps (`ASBUILT_OK` / `ASBUILT_WARN` / `ASBUILT_FAIL`) with CSV export.
- **Automated Wood, Cold-Formed Steel & CLT Framing + Nested Cut-Lists (`BIMFRAME` / `CUTLIST`):** added `bim.frameAssembly` (`BIMFRAME` / `WALLFRAME` / `CUTLIST`) to auto-frame BIM walls, floors, and roofs with studs, plates, opening king/jack/header/sill/cripple members, joists, trusses, or CLT panels, paired with 1D First-Fit-Decreasing stock-length nesting, CSV cut-list export, and **Amalgative Sequence** push.
- **buildingSMART `IDS 1.0` XML Compliance Auditor (`IDSCHECK` / `IFCAUDIT`):** added `bim.idsCheck` (`IDSCHECK` / `IFCAUDIT` / `IDS`) to parse, generate, and validate standard `.ids` XML specifications (`entity`, `attribute`, `property`, `classification`, `material`, `partOf`) against BIM models with **BCF 3.0** export and **Amalgative Sequence** push, paired with the 12th built-in **`OpenBIM Gatekeeper`** AI skill.
- **Solar PV Array Layout, Net-Zero Yield (`SOLARPV`) & Renewable / Microclimate Nodes (`82 → 86` Node Graph Nodes):** added `bim.solarPv` (`SOLARPV` / `PVARRAY` / `PV`) with winter-solstice self-shading row spacing, MPPT string sizing, annual `MWh/yr` generation, **Net-Zero % coverage**, carbon offset, and ROI payback; added `pvArrayLayout`, `pvYieldAnnual`, `windRoseComfort`, and `utciThermalMap` nodes, the 14th starter recipe **`Net-Zero Solar Canopy`**, and **`PV Yield (MWh/yr)`** in the Optimizer & Pareto Explorer.
- **LM-63 `.ies` Photometric Lights, False-Color `Lux` / `UGR` Map (`IESLIGHT`) & `SCATTER3D` Entourage:** added `view.iesLight` (`IESLIGHT` / `LUXMAP` / `UGRCHECK`) with ANSI/IESNA LM-63 `.ies` parsing, spherical candela sampling, and workplane false-color illuminance (`lux`), uniformity, and Unified Glare Rating (`UGR`) overlays; added `draw3d.scatter` (`SCATTER3D` / `ENTOURAGE` / `SCATTER`) for non-overlapping Poisson-disk and path-station 3D entourage block instancing, plus atomic batch `sheet.upsertGrid` support in `sequenceClient.ts`.
- **3D Reinforced Concrete Rebar Detailing & Bar-Bending Schedules (`BIMREBAR` / `BARBEND`):** added `bim.rebar` (`BIMREBAR` / `BARBEND` / `REBAR`) to auto-detail columns, beams, floor slabs, and foundations with longitudinal bars, seismic `135°`-hook stirrups (`Shape 51`), concrete cover rules, reinforcement ratio (`kg/m³`), and ACI / BS 8666 Bar-Bending Schedule CSV & **Amalgative Sequence** push.
- **Automated NFPA 13 Fire-Sprinkler Grid & Hazen-Williams Hydraulics (`SPRINKLER` / `FIRECALC`):** added `bim.sprinkler` (`SPRINKLER` / `FIRECALC` / `NFPA13`) for Light, Ordinary 1/2, and Extra Hazard ceiling head layout, dry-spot coverage audits, branch/cross-main routing, and Hazen-Williams riser pressure-demand calculations (`L/min @ bar`).
- **3D Theater Acoustic Ray-Tracing (`ACOUSTICRAY`), Isovist / Sightline `C-Value` (`SIGHTLINE`) & Theater Bowl Nodes (`86 → 90` Node Graph Nodes):** added `bim.acousticRay` (`ACOUSTICRAY` / `RAYACOUSTICS` / `HALLRAY`) firing 3D Fibonacci-sphere specular + scattered acoustic rays across concert halls, drama theaters, opera houses, cinemas, and lecture halls to synthesize ISO 3382-1 `EDT`, `C80`, `D50`, `G`, `LF80` lateral envelopment, and slapback echo detection; added `view.sightline` (`SIGHTLINE` / `ISOVIST` / `CVALUE`), 4 spatial/acoustic nodes (`tierSeatingBowl`, `sightlineCheck`, `isovist2d`, `acousticRayTrace`), the 15th starter recipe **`Theater Sightline & Acoustic Bowl`**, and **`Acoustic Clarity C80 (dB)`** in the Optimizer & Pareto Explorer.
- **Structural Steel Connections, Prefab Spools & `DSTV (.nc1)` CNC Export (`STEELCONN` / `SPOOLOUT`):** added `bim.steelConn` (`STEELCONN` / `SPOOLOUT` / `DSTV`) for bolted fin-plate, end-plate, and base-plate joint detailing (`A325 M20` / `A490 M24`), bolt shear utilization `%`, prefab spool grouping, standard **DSTV `.nc1`** CNC export, and Sequence BOM push.
- **Operational Digital-Twin IoT Sensor Binding & OGC 3D Tiles 1.1 (`DIGITALTWIN` / `IOTBIND`):** added `bim.digitalTwin` (`DIGITALTWIN` / `IOTBIND` / `BMSLINK`) to bind JSON BMS/IoT telemetry (`°C`, `CO₂ ppm`, `RH %`, `kW`, occupancy) onto BIM rooms with 3D threshold anomaly overlays, export geo-referenced **3D Tiles 1.1 `tileset.json`**, and pair with the 13th built-in **`Theater & Digital-Twin Architect`** AI skill.
- **True 3D Generative Solids & Oblique 3D Rays:** upgraded `tierSeatingBowl`, `sightlineCheck`, `acousticRayTrace`, `pvArrayLayout`, `terrainMesh`, and `gradePad` (and their starter recipes) to emit shaded/path-traceable 3D solid bodies (curved stepped seating risers, angled overhead acoustic canopy, tilted solar PV panel arrays, sculpted TIN terrain heightfields, and 3D pitched ray prism tubes) alongside their 2D analysis curves.
- **In-App Theater Acoustic Auralization & WAV RIR Export (`AURALIZE` / `LISTENHALL` / `RIRWAV`):** added `bim.auralize` to synthesize 44.1 kHz stereo 16-bit PCM `.wav` Room Impulse Responses directly from 3D ray-traced theater seats (`FrontRow`, `MidHall`, `Balcony`, `SlapbackZone`) and play live Web Audio convolved `Speech`, `Chords`, and `Clap` previews.
- **4D Construction Crane Reach & Site Logistics Planner (`CRANEREACH` / `SITELAYOUT` / `CRANE`):** added `bim.craneReach` to place 3D tower or mobile cranes (`Tower45m`, `Mobile60m`) with reach rings and laydown zones, verify heavy BIM element picks against load-at-radius capacity curves, and export Lift Schedules to CSV or **Amalgative Sequence**.
- **Automated Multi-Discipline 3D Clash Resolver (`CLASHSOLVE` / `FIXCLASH`):** added `bim.clashSolve` to auto-resolve 3D MEP-vs-Structure/Wall clashes via headroom-checked duck-under Z-offset rerouting or firestopped penetration sleeves, exporting before/after **BCF 3.0** audit JSON or **Amalgative Sequence** grids.

### Changed

- **21-Locale Parity, Workflow UI Polish & Command Register:** wired localized descriptive node palette search and tooltips, shortened truncated `Visualize` ribbon titles (`IES / Lux Map`, `Sightline & Isovist`, `Scatter 3D`), added a 1-click **Analysis Overlays** toggle & clear bar in the BIM Inspector, expanded the catalogue from `10,469` to **`10,649` keys (`100.0%`, `0 missing`)** across all 21 locales, and updated `COMMAND_REGISTER` to **`543` commands / `1,076` aliases / `90` node types**.

### Fixed

- **Linux ARM64 (`aarch64`) Flatpak Bundling:** disabled redundant `eu-strip` debuginfo extraction (`strip: false`, `no-debuginfo: true`) in `tools/linux-extra-packages.mjs` and installed `elfutils` on `ubuntu-24.04-arm` in `.github/workflows/linux.yml` so both `x86_64` and `aarch64` Flatpak bundles build cleanly.

### Removed

---

## 0.9.42 — 2026-12-30
### Added

- **Urban / Site Massing Nodes & Multi-Objective Pareto Explorer (`66 → 70` Node Graph Nodes):** added `setbackEnvelope`, `floorPlateStack`, `viewConeCheck`, and `parkingGrid` plus the **`Site Massing Study`** starter recipe, and an interactive **`Pareto`** frontier scatter explorer in `GraphPane` (`X` / `Y` minimize/maximize objectives, live frontier dots, click-to-preview, and **`Save Frontier`** into Design Options).
- **3D Structural Frame FEA & Live Load-Path Utilization (`70 → 74` Node Graph Nodes):** added `supportPoint`, `pointLoad`, `frameAnalyze` (Euler-Bernoulli 3D beam-column solver with deflection, axial/bending stress, and utilization %), and `beamUtilization` (false-color heatmap curves + 3D structural tubes), plus the **`Structural Frame FEA`** starter recipe (`9 → 11` recipes) and `Defl mm` / `Util %` objectives in the Optimizer & Pareto explorer.
- **6-Face `SECTIONBOX`, Dollhouse Auto-Hide, Path-Traced Poché & 1-Click Isometric Cutaway:** added `SECTIONBOX` (`view.sectionBox`, aliases `3DCLIPBOX`/`CUTAWAY`) with presets (`Top`, `Front`, `Right`, `Plan`, `IsoCutaway`) and camera-aware **`Dollhouse`** auto-hide, solid backface poché shading on clipped path-traced rays, and one-click **Iso Cutaway** / **Dollhouse** controls in Render Studio and the Render panel.
- **2D Sketch / Underlay → Native BIM Auto-Trace (`BIMTRACE`) & `Plan-to-BIM` AI Skill:** added `BIMTRACE` (`bim.traceWalls`, aliases `TRACEWALLS`/`PLANTOBIM`) to pair double-line/centerline 2D walls, detect collinear door (swing arc) & window openings, snap L/T junctions, and generate closed BIM rooms, paired with the 9th built-in **`Plan-to-BIM`** AI skill.
- **Expanded Cross-Platform Release Matrix (Linux ARM64, Flatpak, Arch & Windows ARM64):** added native Linux ARM64 (`aarch64`) builds alongside x64 across all five Linux formats (`AppImage`, `.deb`, `.rpm`, single-file `.flatpak`, and Arch `.pkg.tar.zst`) with `linux-aarch64` updater feeds and `glibc <= 2.35` compatibility, plus native Windows ARM64 NSIS (`_arm64-setup.exe`) installers with `windows-aarch64` updater feeds.

### Changed

- **21-Locale Parity & Command Register:** expanded the catalogue from `10,439` to **`10,469` keys (`100.0%`, `0 missing`)** across all 21 locales and updated `COMMAND_REGISTER` to **`518` commands / `1,001` aliases / `74` node types**.

### Fixed

- **macOS `macos-15-intel` Headless DMG Bundling:** hardened `.github/workflows/macos.yml` with `--ci`, Cargo caching, and a deterministic `hdiutil` DMG fallback so headless Finder `bundle_dmg.sh` races cannot break Intel or Apple Silicon release cuts.

### Removed

---

## 0.9.41 — 2026-12-30
### Added

- **AI-Editable Material Shader Node Graph v2, Live 3D & MaterialX Export:** added `SHADERGRAPH` (`material.shaderGraph`) with full `.shader.txt` DSL editing, node groups, `[locked]` AI protection, `Graph | Split | <> Code` live editor, pan/zoom/bezier sockets, `Ask AI…`, `AI from Photo`, **`Live 3D`** non-destructive viewport streaming, **MaterialX 1.38 `.mtlx` + PBR PNG ZIP export** (round-trippable via drag-and-drop), and 8 new procedural nodes (`voronoi`, `brick`, `gradient`, `bumpNormal`, `triplanar`, `edgeWear`, `aoDirt`, `heightBlend` — `17` shader node kinds total).
- **Associative Parametric ↔ BIM Live Sync v2 (`53 → 66` Node Graph Nodes):** added `bimColumnFromPoint`, `bimBeamFromCurve`, `bimRoofFromCurve`, `bimCurtainWallFromCurve`, and `bimRoomFromCurve` alongside `GRAPHBAKEBIM` / `BAKEBIM` with idempotent in-place reconciliation (`__graphSource` preserving element IDs, types, hosted openings, and tags while pruning stale elements), a debounced **`Live BIM`** toggle, `Structural Bay` starter recipe, component-graph text editing (`COMPGRAPHTEXT`), and MCP Bridge v3 (`15 → 17` tools).
- **On-Canvas Parametric HUD, Point Gizmos & `PARAMETERIZE`:** added `PARAMETERIZE` / `PARAMRIG` (`graph.parameterize`) and right-click **`Parameterize Selection`** to convert plain lines, circles, arcs, and rectangles into live parametric rigs in one undo step, paired with purple diamond point gizmos on the 2D canvas and a responsive floating **`Parametric Controls`** HUD overlay across 2D and 3D viewports.
- **Goal-Seeking Optimizer, Option Compare Matrix & Environmental Analysis Nodes:** added `solarIrradiance` (with false-color heatmaps), `daylightFactor`, `shadowHours`, and `embodiedCarbonKg` (`ICE-v3` densities), plus the **Design Options** strip, deterministic Halton + coordinate-sweep **`Optimize…`** Goal-Seeker (respecting `[locked]` nodes), and **`Compare`** matrix table with `Floor m²`, `Env m²`, `Env/Flr`, `CO₂ kg`, `Δ Floor`, and **`Copy CSV`**.
- **Parametric Fabrication Unroll & CNC Nesting Bridge:** added `unrollSheet`, `ribContour` (interlocking X/Y waffle ribs), `labelEtch` (single-stroke vector engraving labels), and `nestingPack` (wired directly to `nestParts2d`), plus the 9th starter recipe **`Waffle Fabrication`**.
- **BIM Auto CD Sheet Set & Closed-Loop Visual Skills:** added `AUTOCD` (`bim.autoCd`, aliases `BIMAUTOCD`/`AUTOSHEETS`) to idempotently renumber doors/windows, generate plans/elevations/sections/detail callout (`A501`)/schedules sheets, auto-dimension walls/grids, and tag all elements, plus 3 new built-in AI skills (**`Visual Critic`**, **`AI Render Stylist`**, and **`CD Auto-Drafter`** — `5 → 8` total) and viewport snapshot self-critique.

### Changed

- **Node Graph, Assistant & Materials UI Polish:** added native non-passive wheel zoom, live output-count badges, ellipsis-clipped node param footers, wire-drop compatible quick-add, minimap, group colors + rename, `AI Rig…`, prompt history (`↑`/`↓`), collapsible diff cards with **`Visual Check`**, Copy/Rerun buttons, tightened narrow-dock composer sizing, `NG` material badges, and non-overlapping auto-placement in `Shader Nodes`.
- **21-Locale Parity & Command Register:** expanded the catalogue from `10,329` to **`10,439` keys (`100.0%`, `0 missing`)** across all 21 locales and updated `COMMAND_REGISTER` to **`516` commands / `995` aliases / `66` node types**.

### Fixed

- **Shader Graph & Parametric Fabrication Edge Cases:** widened all Shader Graph templates for clean socket clearance, ensured duplicate closing vertices from `profileLoop` do not suppress `labelEtch` engraving strokes, and added `ResizeObserver` narrow-pane clamping/hiding for `Parametric Controls`.

### Removed

---

## 0.9.40 — 2026-12-29
### Added

- **Stylization v3, Recipes & Print Palettes:** added *Style Blend (`0–100%`)* opacity slider to mix any stylization back into Photoreal without resetting path-traced samples, 5 custom print palettes (*Classic*, *Bauhaus*, *Blueprint Cyanotype*, *Warm Ochre*, *Terracotta & Teal*) for *Silkscreen* and *Risograph*, and 5 one-click stylization recipes (*Competition*, *Noir Graphic*, *Watercolor*, *Mid-Century*, *Daylight Audit*) across WebGL2, Native Rust `wgpu`, and CPU backends.
- **Full 2D HDRI CDF Importance Sampling & Procedural HDRI Library:** upgraded WebGL2 and WGSL path tracers to unbiased MIS environment next-event estimation using a 2D equirectangular importance CDF table; added 5 built-in procedural HDRIs (*Studio Softbox*, *Museum Skylight*, *Golden Coast*, *Overcast Courtyard*, *Twilight*) that light both real-time Shaded 3D (via live PMREM) and Path Trace, plus a draggable HDRI azimuth ring dial and 5 IES-style spot light beam profiles (*Wide*, *Museum*, *Downlight*, *Accent*, *Graze*).
- **Render Queue, Multi-Style Batch, WebM & GIF89a Exports:** added a persistent per-drawing **Render Queue** (drag-to-reorder, live completion thumbnails, and 1-click *Views × Styles* matrix enqueue), multi-style batch ZIP export, direct **Turntable / Parallax WebM** recording (with PNG ZIP fallback), zero-dependency looping **animated GIF89a** export, and **Export Split PNG** inside Compare A/B.
- **Render Studio Accordions, Inline `.amren` Browser & Compact Panel:** reorganized Render Studio's left rail into persisted collapsible accordions with an inline `.amren` preset browser (apply, save, export, delete, import), added an automatic `8K`/`16K` VRAM tiling notice, and added a **Compact / Full** toggle plus *Render Studio* quick-open action in the docked Render panel.
- **BIM Sheet Studio v2 & Custom Poché Color:** added **Refresh Render** on placed rendered sheet viewports, customizable 3D **Section Poché Color**, live titleblock auto-fields (`Sheet X / Y`, revision count, multi-scale summary), **Imperial `ft-in` ruler ticks & `1/4"` snapping**, persisted **Landscape / Portrait** sheet orientation, **Shift-click multi-viewport subset Align / Distribute H & V / Match Scale**, interactive click-to-place **`+ Rev`** clouds, **`G000` Cover Index** generator, and **Quick PDF** toolbar export.

### Changed

- **Path Tracer Sky & Glazing Quality:** enriched non-HDRI atmospheric sky with Rayleigh optical-depth limb brightening and warm twilight glow, and deepened colored glass shadow transmittance for architectural curtain walls and glazing.
- **Compact Laptop Layout:** tightened Render Studio's `CAMERA BOOKMARKS` header to stay single-line on narrow macOS windows.

### Fixed

- **Procedural HDRI Loader CORS:** prevented Three.js `RGBELoader` from attempting network fetches for `proc:*` HDRIs by building live `DataTexture` PMREMs directly in `setupLighting.ts`.

### Removed

---

## 0.9.39 — 2026-12-29
### Added

- **18-Mode Render Studio Stylization Engine & 8 Stackable Controls:** added a zero-sample-reset G-buffer stylization pipeline across WebGL2 GPU Path Tracing, Native Rust `wgpu` Hardware RT, and CPU fallback with *Photoreal*, *Clay Maquette*, *Ink & Wash*, *Pen & Ink*, *Noir Ink*, *Cel / Toon*, *Graphite*, *Marker*, *Risograph*, *Watercolor*, *Engraving*, *Stipple Ink*, *Charcoal & Chalk*, *Woodblock*, *Silkscreen*, *Oil Impasto*, *Tilt-Shift*, and *Solar Heatmap*, plus stackable *Ink Outlines*, *Paper Grain*, *Depth Mist*, *Color Grade*, *Shadow Cut*, *Hatch Overlay* (*Parallel 45°*, *Cross-Hatch*, *Contour Hatch*, *Stipple*), *Chromatic Aberration*, and interactive mouse-driven *2.5D Parallax*.
- **Stylization Exports & Look Persistence:** added 1-click *3×3 Style Contact Sheet* PNG export, 16-frame *2.5D Parallax Loop* ZIP export, and full stylization persistence in `.amren` look presets.
- **Live Style A/B Wipe, Composition Guides & 2-Point Path Tracer Camera:** upgraded Compare A/B with a draggable split divider and 1-click *Live Style A/B* (Photoreal vs. active style), added *Thirds* / *Golden* composition guide overlays in Render Studio, and wired 2-point vertical perspective directly into the Path Tracer camera.
- **Render Studio Lights, Clearcoat & Adaptive HDRI Path Tracing:** added a Lights outliner (`+ Point`, `+ Spot`, `+ Area`, *Click to Place Light*) with zero-BVH-rebuild updates, clearcoat/emissive/AO material support, adaptive convergence early-out sampling, and HDRI dominant-peak NEE importance sampling.
- **BIM Sheet, Section Poché & Family Editor Polish:** added rendered viewports on BIM sheets with *Fill / Fit* crop modes, *16:9* aspect snap, and 4-corner resize handles; added 3D section-cut poché fill for clip planes and section boxes; and added a live `mm` / `in` unit toggle in the BIM Family Editor.
- **Trackpad Navigation, DoF & Shortcuts Cheat-Sheet:** added 2D/3D trackpad orbit/pan/pinch navigation with sticky inertia, click-to-focus Depth of Field, bloom, HDR rotation, bookmark batch ZIP export, `RTBENCH`, compact laptop layout tuning, and a searchable `?` keyboard shortcuts cheat-sheet.

### Changed

- **Noir Ink & Risograph Quality:** hardened *Noir Ink* into a crisp binary black-and-white shadow cut blended with irradiance and staggered *Risograph* halftone dot screens.

### Fixed

- **Section Poché & Shader Math:** resolved a `syncSectionPoche` initialization order error in `View3D` and fixed reversed `smoothstep` ramps in stylized GPU/WGSL/CPU post-processing shaders.

### Removed

---

## 0.9.38 — 2026-12-29
### Added

- **8K & 16K Tiled Render Capture:** added `8K (7680×4320)` and `16K (15360×8640)` presets across Render Studio, the Render Panel, and the `RENDER` command, powered by overlapping tiled rendering with live tile progress, cancellation, and streaming PNG encoding.
- **Higher Path Trace Sample Presets:** added `512` and `1024` samples-per-pixel options in Render Studio.

### Changed

- **Path Tracer Image Quality & Denoising:** upgraded WebGL2, native hardware RT, and CPU path tracers with Principled GGX Cook-Torrance BRDF, GGX VNDF importance sampling, stratified R2 low-discrepancy sampling, physical atmospheric sky, path roughness regularization, split direct/indirect firefly clamping, HiDPI viewport resolution (up to 1600 px), and a 4-pass ping-pong variance-guided albedo-demodulated À-Trous denoiser.

### Fixed

- **Glass Shadows, Ground Slab & Water Noise:** excluded the invisible raster shadow-catcher plane from path tracing, added transparent sunlight transmittance through architectural glazing, eliminated reflection/transmission coin-flip noise and dark-albedo denoiser amplification on water via deterministic primary Fresnel splitting, and cleared coplanar water/bed faces in the Canal Library sample.

### Removed

---

## 0.9.37 — 2026-12-29
### Added

- **Hardware-Accelerated Path Tracing & Texture Sampling:** progressive in-app Path Tracing across native Rust `wgpu` hardware RT (Vulkan `VK_KHR_ray_query` on NVIDIA RTX, AMD RDNA, and Intel Arc; Metal Ray Tracing on Apple Silicon), WebGL2 GPU BVH fallback, and CPU fallback, with runtime NVIDIA OptiX AI denoising (falling back cleanly to À-Trous edge-preserving denoising), rectangular area light sampling, offline high-resolution path-traced PNG capture, and 2D albedo/roughness/bump texture-atlas + UV sampling.
- **OpenUSD Support:** import `.usd`, `.usda`, `.usdc`, and `.usdz` scenes (including embedded PBR materials) and export 3D scenes as instanced, chunk-streamed `.usda` files.
- **Materials, 3D Import & Node-Graph Shader Editor:** expanded built-in PBR library to 20 presets (14 procedural textures), added FBX (`.fbx`) import and drag-and-drop PBR `.zip` / texture pack & MaterialX (`.mtlx`) import, upgraded glTF/USD/FBX PBR texture extraction, and added an interactive **Shader Nodes** editor with draggable nodes, live preview sphere, and PNG baking.
- **Render Studio Galleries:** added a categorized visual **Preset Swatches** grid (previewing all 20 built-in presets and saved library materials) and an 8-look **Environments** sky & lighting preset gallery for one-click architectural moods.

### Changed

- **BIM Usability & Imperial Support (Passes 1–3):** unit-aware starter types, grid generator, roof trim pills, family editor units, ARCH/ANSI sheet scales, level/grid rename & delete, Imperial inline level elevations, section cut-line nudges, detail callouts, schedules, and analysis readouts, plus 2D/3D clash focus, one-click **Create BCF Issue**, and a **Coordination Studio** jump button.
- **Walkthrough & 3D Studio Polish:** added low-power walkthrough mode toggle, orbit/light auto-resync for Path Trace, and A/B raster comparison captures.
- **21-Locale Parity:** added translations across all 20 localized overlays for all new rendering, material, shader-graph, OpenUSD, FBX, and BIM strings.

### Fixed

### Removed

---

## 0.9.36 — 2026-12-28
### Added

### Changed

- **Compact macOS Header Layout:** when macOS draws the native menu bar (or the in-window menu bar is hidden and the activity bar is not at Top) with a top-docked ribbon, the workspace mode dropdown now moves down into the ribbon tab row so the empty top strip collapses and frees vertical screen space.

### Fixed

### Removed

---

## 0.9.35 — 2026-12-28
### Added

### Changed

- **macOS Release CI:** cross-compile Apple Silicon (`aarch64`) bundles on `macos-15-intel` alongside `x64` to avoid GitHub hosted macOS arm64 runner capacity timeouts.

### Fixed

- **Workspace Switcher BIM Launch on Start Screen:** picking **BIM** from the top-right workspace mode dropdown when no drawing is open now opens the **New Building Model** startup dialog instead of silently doing nothing.

### Removed

---

## 0.9.34 — 2026-12-28
### Added

- **Startup Dialogs Across All Project Surfaces:**
  - **`NewBimDialog` (`.ambd`):** launching BIM from the Start Screen, File menu, or Workspace Switcher now opens a dedicated startup dialog matching `NewFileDialog` for project name/number, length format & base unit (respecting user locale/unit-system defaults instead of hardcoding metric), story count, floor-to-floor height (`ft`/`mm` live toggle), structural grid counts & spacing, pochè style, starter kit, true north, and basement option.
  - **`NewSystemDialog` (`.amsys`):** `File → New System Definition` now opens a startup dialog with live name/category validation and unit selection while keeping headless CLI prompting intact.
  - **`NewFileDialog` Mode Badge:** displays the target workspace mode (`CAM`, `3D Modeling`, `Sheets`, `Render`, `Specs`, etc.) when starting non-drafting `.amdr` workflows and clears pending mode on Cancel.
  - **In-Project `Project Setup…` Sync:** updated `NewBimWizardModal` with Project Name, Project Number, Length Format, Base Unit, and dynamic `ft`/`mm` floor/grid inputs initialized from the active model.

### Changed

- **21-Locale Parity:** added `6` keys for BIM project setup fields (`9,960` → **`9,966` catalogue keys**, `0` missing across all 21 locales).

### Fixed

- **BIM Default Units:** fixed `initNewBimDocument` so new BIM models inherit the chosen startup-dialog units (or user locale/unit-system preference) instead of always defaulting to millimeters.

### Removed

---

## 0.9.33 — 2026-12-28
### Added

- **Themed `<Select>` Parity Across BIM UIs:** replaced all 20 remaining native `<select>` dropdowns across `BimPlacementBar`, `BimAssemblyModal`, `BimFamilyEditorModal`, `NewBimWizardModal`, `AddSpecSectionsModal`, `BimCreateViewModal`, `BimQuickDialogs`, `BimToolOptionsBar`, and `BimElementInspector` with Draft's themeable `<Select>` component, and extended `nativeSelect.test.ts` to cover `src/bim/`.
- **Inline BIM Workflow & Dialog-First Upgrades:**
  - **`BimToolOptionsBar`:** per-document remembered options, `Space` shortcut to toggle Mirror **Copy** or cycle Grid Bubbles, one-click **`Apply`** button for Offset distance, and inline mode pills (`Chain`, `Grid`, `Wall`, `EQ`) for `bim.dim`.
  - **`BimCreateViewModal` & `BimSheetCreateModal`:** optional **Place on sheet** picker when creating a view, and a **`Place View on Sheet`** tab (`bim.place`) for placing unplaced views onto existing sheets with auto-arrange.
  - **`BimSpecAssignModal`:** **`Selection` | `By Category`** tabs for bulk-assigning a specification section across all types in a BIM category.
  - **`BimLevelsModal`:** inline level **rename** and clickable **Story** toggle backed by `ElementModel.updateLevel`.
  - **`Demolish Selected`:** routed `bim.demolish` through the Phasing modal and added **`Demolish Selected`** directly to the BIM right-click context menu when phases exist.
- **Sheet Drag-Reorder & Inline Rename:** drag-and-drop sheet reordering (swapping sheet numbers in issue order for BIM sheets and reordering CAD layouts) in both `BimViewsPanel` and `SheetWorkspaceViewport` (left rail and grid cards), plus double-click inline sheet number/name rename on the Sheets Studio left rail.

### Changed

- **21-Locale Parity:** added `16` keys for BIM view kinds, grid options, spec assignment modes, place-on-sheet, and offset apply (`9,944` → **`9,960` catalogue keys**, `0` missing across all 21 locales).

### Fixed

### Removed

---

## 0.9.32 — 2026-12-26
### Added

- **Specs Studio v3 Workflow:** redesigned [SpecWorkspaceViewport](src/ui/viewports/SpecWorkspaceViewport.tsx) with drag-and-drop material assignment, a dedicated **`Linked`** tab, quick filter chips, a consolidated export menu, `/` search focus, and `Ctrl/Cmd+Shift+N` shortcut to add sections.
- **Multi-Select Add Spec Sections Modal (40 CSI Presets):** expanded the CSI clause template library from 24 to **40 presets** across divisions `00`–`33` with a new multi-select **`+ Add Sections`** modal, inline **`+`** division triggers, custom section entry, and a **Model Gaps** tab flagging unassigned scene materials.
- **Dialog-First BIM Managers & Quick Launchers:** added dedicated interactive modals for **Levels & Datums**, **Create View**, **Phasing & Design Options**, **Publish & IFC Exchange**, **New Sheet & Place View** (with A0–A4 paper size, duplicate sheet number guard, and optional open in Sheets Studio), **Tag All**, and **Assign Spec**, plus quick manager launch buttons across `BimViewsPanel`, `BimElementInspector`, `SheetWorkspaceViewport`, `SchedulesWorkspaceViewport`, and `BimSchedulesPanel`.
- **Interactive BIM Tool Options Bar & Right-Click Context Menu:** upgraded `BimToolOptionsBar` with a one-click **Modify tool switcher** (`Trim`, `Split`, `Align`, `Match`, `Offset`, `Mirror`), contextual quick-manager buttons, `Esc` cancel, and **live inline options** (Offset distance presets & input, Mirror Copy toggle, Grid numbering sequence & Start/End bubble toggles). Extended both 2D and 3D BIM canvas right-click menus with **`Create Similar`**, **`Assign Spec`**, and **`Tag All`**, and added a schedule category picker (`Door` / `Window` / `Room` / `Wall` / `Column`) when placing schedules directly from Sheets Studio.

### Changed

- **Dialog-First Ribbon & Menu Routing:** routed non-placement BIM commands from UI chrome through their interactive modals or dedicated studio viewports while keeping typed command-line invocation unchanged.
- **21-Locale Parity:** added `52` keys across Spec Studio v3 and BIM dialog-first workflows → **`9,944` catalogue keys** (`0` missing across all 21 locales).

### Fixed

- **Spec Material Locate Action:** fixed `locate-mat` inside Spec Studio to check `entity.material` instead of a nonexistent `materialId` field.
- **BIM Inspector `Create Similar` & `session` Prop:** destructured `session` in `BimElementInspector` and read `element.level` cleanly when launching placement commands.

### Removed

---

## 0.9.31 — 2026-12-26
### Added

- **3D AO & Shadow Resolution Controls:** compact **`AO`** toggle button and **`512px / 1024px / 2048px`** shadow map resolution selector directly in the 3D viewport HUD alongside the lighting preset picker.
- **Walkthrough Keyframes Editor & Controller Tuning:** reorder (`↑` / `↓`), delete (`×`), and set per-stop durations inside the Walkthrough **`Settings`** popover, plus **`Once` / `Loop` / `Ping-pong`** playback modes, analog stick **deadzone** slider (`0.04`–`0.35`), and optional **controller rumble** toggle.
- **Sheet Studio Revision Cloud Count & Stamp Preview:** revision bar now displays linked revision cloud counts for the active sheet alongside a one-click **`Stamp Preview`** overlay rendering a drafting approval/revision stamp directly over the live sheet canvas.

### Changed

- **21-Locale Parity:** added `12` keys for Wave 24 → **`9,892` catalogue keys** (`0` missing across all 21 locales).

### Fixed

- **Orthographic 1×1×1 Skybox Cube Guard:** added `isSkyboxBackgroundTexture` and `guardOrthographicBackground` guards before rendering in both `View3D` and offscreen capture (`capture3d`), and synced stale global lighting rig state across mounted background 3D panes so Three.js's internal unit skybox cube can never appear in orthographic views.
- **Z-Up Skybox Alignment & Dynamic Shadow Frustum:** rotated Three.js equirectangular/PMREM skybox and environment maps to match Draft's Z-up world (`Rx(π/2) · Ry(azimuth)`), and fitted directional shadow camera extents to actual scene bounds with a `1024×1024` default map instead of Three.js's default `[-5, 5]` / `512×512` frustum.
- **macOS Release CI Runner Split:** moved [macos.yml](.github/workflows/macos.yml) to native per-arch runner pools (`aarch64` → `macos-26`, `x64` → `macos-15-intel`) to avoid the 15-minute runner queue timeout hit on `macos-15`.

### Removed

---

## 0.9.30 — 2026-12-26
### Added

- **Walkthrough 3.0 Playback, Minimap & Frame Export:** smoothstep spline playback (`Play` / `Stop`) over recorded paths or camera bookmarks with shortest-angle azimuth wrapping, a **`Settings`** popover (speed, look sensitivity, Invert-Y, and PlayStation/Xbox controller legend), a `112×112` corner SVG floor-plan minimap with open **clash highlights**, and **`Export`** to capture walkthrough keyframes as a PNG ZIP archive.
- **Unified Full CD Set Publishing (`Publish CD Set`):** one-click construction-documents ZIP bundler combining the multi-sheet PDF set, CSI Project Manual PDF, Quantity Takeoff, Sheet Index, Elements Summary, Submittal Log, `.amspec.json`, and Door/Window/Room/Wall schedule CSVs with cooperative progress reporting.
- **Studio Usability Polish (Waves 20 & 23):** BIM multi-select **`Bulk Edit`** card (`type`, `level`, `spec`, **`Flip Hand`**, **`Flip Facing`**) plus single-opening inline flip buttons on the 3D selection badge; Sheets inline **Quick Titleblock Bar**, **`Place existing view…`**, collapsible **Unplaced Views** drawer, and Sheet Index badge; Specs **`Schedule spec check`** chips with one-click **`Fill`**; Schedules **Saved Filter Presets** per drawing and Takeoff summary total; Coordination **Batch Assign Owner** synced with Collab Worksets; and CAM **`Slicing…`**, filament/time estimate, and CNC **`Geometry changed`** stale-toolpath pill.
- **Low-Power Telemetry & Auto-Hint:** throttled `FPS · draws` badge when using non-`auto` performance profiles or Walkthrough, plus a dismissible sustained low-FPS prompt offering a one-click switch to Low-Power mode.

### Changed

- **End-to-End Off-Thread IO & Draw-Call Merging:** wired workerized `mergeDxfAsync`, `importDwgAsync`, and `exportDwgAsync` (`>= 250` entities) directly into `IMPORT` / `OPEN` / `EXPORT` doors, and merged Low-Power PBR solid + surface meshes per material in 3D viewports.
- **21-Locale Parity:** added `45` keys across Waves 18–23 → **`9,880` catalogue keys** (`0` missing across all 21 locales).

### Fixed

- **macOS Release CI Resilience:** pinned [macos.yml](.github/workflows/macos.yml) to `macos-15` with `timeout-minutes: 45` to prevent premature `aarch64` runner queue cancellations.

### Removed

---

## 0.9.29 — 2026-12-26
### Added

- **Interactive 3D Walkthrough 2.0 (`WALKTHROUGH` / `WALK`):** first-person 3D walkthrough supporting **WASD + Mouse** and **PlayStation DualSense/DualShock 4 & Xbox Gamepads**, sliding wall collision, automatic stair/ramp step-up and floor tracking, clickable BIM level-jump buttons, **`+ Shot`** camera bookmarking (or PlayStation Triangle), and **`Record` / `Stop`** deduplicated path keyframe capture.
- **Adaptive & Low-Power Performance Mode (`PERFMODE` / `LOWPOWER`):** balances pixel ratio, shadows, SSAO, curve tessellation, and sub-pixel culling across `auto`, `balanced`, `lowPower`, and `highQuality` presets for low-power laptops and workstations alike.
- **Workerized Compute & DWG/DXF Off-Thread IO:** dedicated ES compute worker for FDM 3D slicing plus async off-thread DWG/DXF import and DWG export with safe handle remapping.
- **BIM Production Depth:** detail callout stamps (**`+ Breakline`**, **`+ Insulation`**, **`+ Section`**) and **`Edit Detail View`** in Sheets Studio, **Bulk Fill** across filtered rows in Schedules Studio, and persisted **BIM Area / Workset Assignments** in the Collaboration panel.
- **Node Graph Diagnostics & Live Properties Sliders:** parse badge reports exact node/wire counts or the first error line and detail; `Copy LLM Guide` includes unsaved editor text when dirty; node-generated entities show live editable numeric parameter controls and **`Open Graph / Code…`** in the Properties panel.

### Changed

- **Performance & Rendering Speedups:** 9.2× faster FDM slicer, fast `.amdr` bulk R-tree loading, 2D line batching and debounced offscreen pan bitmap blitting on large drawings, 3D static world-space shadow map caching, lower instancing threshold, and 2× coarser curve tessellation in Low-Power mode.
- **Cold-Boot Bundle Diet:** lazy-split 49 heavyweight commands, 12 secondary panels, and FDM defaults, trimming main entry bundle `dist/assets/index-*.js` by **`~566 kB` raw** (`3,280.41 kB → 2,714.56 kB`, `836.90 kB` gzip).
- **Commands & 21-Locale Parity:** registry now holds **`508` commands** (`977` aliases, `88` settings commands, `149` setting rows) and **`9,835` catalogue keys** (`0` missing across all 21 locales).

### Fixed

- **3D Walkthrough & HUD Polish:** gated `view3d:walkthrough` to the active document pane, switched walkthrough HUD controls to defined high-contrast theme tokens, and aligned `perfMode.prompt` and compute-worker errors with Draft's prompt and `failureText` conventions.

### Removed

- Retired unused `graphCode.validNodes` and `graphCode.errorLine` catalogue keys in favor of `graphCode.validSummary` and `graphCode.errorDetail`.

---

## 0.9.28 — 2026-12-24
### Added

- **Full 9-Studio On-Disk Persistence (`.amdr`/`.ambd` + Rust):** all 9 specialty Studios (Sheets, Specs, Schedules, CAM & 3D Print, Render, Coordination, Site & Civil, Millwork & Casework, and MEP Systems) now persist their state inside saved drawing and building-model files, including Site grading pad bounds and Millwork cabinet runs.
- **Cross-Studio 3D Focus Sync:** added one-click **`Locate in Model`** in Schedules and Specs Studios, 3D camera focusing on clash triage in Coordination Studio, and clickable `Runs & Sizing` rows in MEP Studio.
- **Interactive Studio Upgrades:** added Millwork multi-cabinet run builder (`Add to Run` / `Clear Run`, combined nesting/BOM/cost/elevation), Site draggable & resizable grading pad, CAM CNC **`Play / Pause`** (`1× / 2× / 4×`) animation controls, MEP **`+ Fixture`** / click-to-place / **`Auto-Route`**, Sheets **`Snap to margins`** guides & drag scale/size HUD, Specs **`Assign to Selection`** & **`Highlight Unassigned`**, Render bookmark thumbnails & **`Compare A/B`** split slider, and a split **`3D`** preview toggle in MEP Studio.
- **BIM View Template & Graphic Overrides Editor Modal:** added **`Edit Templates…`** in the BIM Views tab (always visible regardless of active view type) to create, edit, delete, and batch-apply custom view templates with per-category Hidden/Halftone overrides.
- **Studio Export Pipelines:** added nested cut-sheet **DXF** export (`SHEET_1..N`, `CUT_PARTS`, `TEXT_LABELS`, `GRAIN`) in Millwork Studio, **GeoJSON** & **LandXML 1.2** surface/pad exports in Site Studio, and zero-dependency multi-tab **`.xlsx`** workbook exports in Schedules and Specs Studios.

### Changed

- **Cold-Boot Bundle Split:** reduced main entry bundle (`dist/assets/index-*.js`) by **`~1.10 MB` raw** (`4,377.65 kB → 3,280.41 kB`, `1,013.18 kB` gzip) and trimmed BIM loader chunk (`95.67 kB → 60.67 kB`) via vendor chunk splitting and dynamic `await import(...)` across DXF/DWG/mesh/IFC/transmittal importers and studio exporters.
- **Unified Studio Side Panels & 21-Locale Parity:** unified specialty studio panels cleanly with workspace views and updated the catalogue to **`9,788` keys** (`+41` since `0.9.27`) with `0` missing across all 21 locales.

### Fixed

- **Modal Stacking & Escape Handling:** portaled all 9 `.titleblock-modal-backdrop` modals onto `document.body` with consistent `Escape` close support, eliminating `.ribbon-grip` occlusion on modal header close buttons (verified in both Dark and Light themes).

### Removed

---

## 0.9.27 — 2026-12-24
### Added

- **Per-Drawing Studio State Persistence:** switching between **Model View** and **MEP**, **Coordination**, **Site & Civil**, or **Millwork** Studios now preserves each drawing's studio inputs, runs, clash triage statuses, survey CSV, pad elevation, setbacks, cabinet presets, sheet sizes, tabs, and overlay toggles via a reactive per-drawing store (`workspaceStudiosStore`) with safe JSON serialize/hydrate helpers.
- **Split `3D` Previews in Site & Millwork Studios:** added optional lazy-loaded **`3D`** preview toggle buttons inside both **Site & Civil Studio** and **Millwork & Casework Studio** so terrain pads and cabinets can be inspected in 3D alongside their contour and sheet-nesting SVGs.

### Changed

- **Light Mode Contrast Across Studios:** improved stroke and badge contrast for Site minor contours and drainage arrows, CAM rapid/support toolpaths, Specifications coverage badges, and MEP velocity warnings in Light Mode, verified alongside `de-DE` and Arabic (`ar-SA`) RTL layouts.

### Fixed

### Removed

---

## 0.9.26 — 2026-12-24
### Added

- **Dedicated Coordination & Clash Studio, Site & Civil Studio, Millwork & Casework Studio, and MEP Systems Studio:** completed dedicated full-canvas studio viewports for all remaining specialty workspaces (9 total alongside Sheets, Specs, Schedules, CAM & 3D Print, and Render). **Coordination Studio** pairs a live 3D PBR canvas with discipline-pair summaries, interactive clash triage, status cycling, viewport markers, and BCF/CSV exports. **Site & Civil Studio** adds Survey CSV import, `F`/`B`/`L`/`R` setbacks, interactive SVG contour/pad/drainage previews, a **Slope Heatmap** overlay toggle, **`Auto-Balance`**, **`Apply to Model`**, and Earthwork CSV export. **Millwork & Casework Studio** adds interactive multi-sheet SVG **Sheet Nesting** with live yield %, parametric **Elevation & Parts**, **Hardware & Cost** BOM breakdowns, **Shop Drawing** insertion, and one-click **`Send to CAM Studio`**. **MEP Systems Studio** adds an interactive **Riser Schematic** SVG, **Runs & Sizing** table with velocity warnings, **Equipment** schedule CSV export, **`Auto-Size`**, structural clearance checks, and one-click **`Coordination Studio`** handoff.
- **Wave 12 Studio Deepening & Cross-Studio Links:** added **Solar Date Presets** (`Summer`/`Equinox`/`Winter`), `0–360°` **Turntable**, and **Click to Assign** material mode in Render Studio; inline **CNC toolpath playback scrubber** with synced **G-code line preview**, **FDM warnings**, and per-object `infillPct` overrides in CAM Studio; **Grouped/Itemized** toggle, **Columns** toggles, **Totals** row, **COBie CSV**, and **Sheets Studio** jump in Schedules Studio; **BIM Revisions** strip, **CAD Titleblock** modal button, and **Schedules Studio** jump in Sheets Studio; and a live **spec coverage badge** (`Coverage: X/Y · Missing spec: N`) plus **Schedules Studio** jump in Specifications Studio.

### Changed

- **21-Locale Parity:** updated the catalogue to `9,747` keys (`+60` since `0.9.25`: `+34` Wave 12/Coordination/Site and `+26` Millwork/MEP/cross-studio polish) with `0` missing across all 21 locales.
- **Single-Row Studio Toolbars at `1280×800`:** tightened Coordination and Millwork studio toolbars to stay on a single row with unclipped selectors and right-aligned unit labels (`25 mm`).

### Fixed

- **Millwork Sheet Nesting Yield %:** fixed percentage scaling in Millwork Studio (`nest.utilization` is already `0–100`, eliminating the `100×` readout inflation).
- **Coordination Studio Horizontal Fit:** added `minWidth: 0, overflow: "hidden"` on split containers so the right `Properties | Coordination` sidebar remains completely unclipped at `1280×800`.

### Removed

---

## 0.9.25 — 2026-12-24
### Added

- **Dedicated Sheets Studio & Specifications Studio:** replaced the default 2D drawing canvas, Corner 3D pip, and bottom tabs when switching to **Sheets** or **Specs** mode. **Sheets Studio** adds a **Grid View** of live SVG sheet thumbnails, an interactive **Sheet View** with 10 mm-snapped drag/resize & scale controls (BIM and CAD), left-rail **Duplicate** / **Move Up / Down** / **Delete**, a collapsible **BIM Titleblock Fields** editor, **`+ Section Cut`**, **`+ Elevation`**, **`+ Schedule`**, **`+ Detail Callout`** (with `1:10` / `1:20` scale picker), **Auto-Arrange**, single-sheet **Publish PDF**, **Publish Set PDF**, and **`2D Paper Space` / `Model View`** exits. **Specifications Studio** adds a 3-column MasterFormat view with collapsible CSI divisions, **`Editor` | `Audit`** tabs, **`Bulk Assign`**, **`.amspec` Import / Export**, **Record Handoff (.zip)**, and shared reactive CAD material-to-spec links (`cadSpecStore`). Added **Sheets Studio** / **Specs Studio** shortcut buttons inside the sidebar panels.
- **Dedicated Schedules, CAM & 3D Print, and Render Studios:** added full-canvas **Schedules Studio** (sortable/searchable Door, Window, Room, Wall, Structure, Area Plan, and Quantity Takeoff spreadsheet with inline double-click model edits, **`Renumber Marks`**, **`Place on Sheet`**, CSV export, and CAD Layers/Blocks/Entities fallback), dual-mode **CAM & 3D Print Studio** (FDM printer/material/quality presets, infill, supports, SVG build plate with packed footprints, mid-slice layer-scrub slider, **`Auto-Pack Plate`**, **`Slice`**, G-code/`.3mf` export + CNC stock/operation stack, toolpath preview, validation summary, G-code & Setup Sheet PDF export), and **Render Studio** (live PBR `<View3D />` canvas flanked by collapsible **Camera Bookmarks / Sun & Environment** and **Materials** rails, Look preset pills, visual style/resolution selectors, and PNG capture).
- **BIM Detail Callout Flow & Split 2D/3D Previews:** added a one-click **Callout → Detail View → Sheet** workflow (`createDetailCalloutAndPlaceOnSheet`) creating scaled detail views from selection or bounds, auto-arranging onto a detail sheet (`A501`), syncing live callout markers, and resolving parent sheet back-references. Added **`Split 2D + 3D`** preview buttons in the Family Canvas & Block Edit banners (plus a live evaluated `W×D×H` formula pill) and a **`List` / `Grid`** visual preview card toggle in BIM Families.

### Changed

- **21-Locale Parity:** updated the catalogue to `9,687` keys (`+104` since `0.9.24`: `+37` for Sheets & Specs Studios and `+67` for Wave 2 studios, detail callouts, and split previews) with `0` missing across all 21 locales.
- **Auto-Full-Width Studio Switching:** entering any studio mode automatically closes the split 3D pane so the studio receives the full canvas width.

### Fixed

- **3D Orthographic Skybox Cube & Light Mode Badge:** eliminated Three.js's `1×1×1` orthographic skybox cube artifact and respected the theme backdrop in Daylight/Warm; switched the selected 3D BIM badge to theme-aware `--hud-bg` / `--hud-text` / `--hud-shadow` tokens.
- **Studio Ergonomics & Mode Sync:** synced the top-right workspace selector back to `BIM` / `Drafting` when clicking **`Model View`** from any studio; fixed CNC `W`/`H` input overflow inside the left rail; landed FDM **`Slice`** on the mid-layer for immediate preview; widened the Render Studio resolution picker so `FullHD (1920×1080)` fits unclipped; and auto-arranged newly placed BIM viewports inside the sheet border with zero overlap.

### Removed

---

## 0.9.24 — 2026-12-24
### Added

- **BIM Quantity Takeoff, Cost Tiers & Submittal Package (Waves 10–11):** added a **Quantity Takeoff & Cost** schedule preset with editable per-category unit rates, **Standard (1.0×)** / **Economy (0.8×)** / **Commercial (1.35×)** cost-tier presets, live grand total, and **Takeoff CSV** export; added **Submittal Package (.zip)** bundling `manifest.json`, `quantity-takeoff.csv`, `sheets-index.csv`, `elements-summary.csv`, and (when present) `spec-book.amspec.json` + `submittal-log.csv`.
- **Structural Framing Plans, Parametric `.amfam` Formulas & Live Elevation/Section Editing (Waves 10–11):** added **+ Framing Plan** in BIM Views with beam/column/grid tags; added **Formulas** (`D=` / `H=` safe recursive-descent expressions with **Eval** and error readouts) in the Family Canvas Editor, persisted in both `.amfam` and `.ambd` files; added **Lateral Shift (mm)** (`-50`, `+50`, custom delta) in the BIM Inspector for section/elevation views while preserving selection across projected regenerations; added **Section cut** nudge/flip controls and **Facing** (`N`/`S`/`E`/`W`) pills in BIM Views; added **Isolate in View** in BIM Specs; and added **Viewport scale** on Live Sheet Tabs.
- **FDM Multi-Part Build-Plate Packer, Render Quick Looks & Plugin Diagnostics (Waves 10–11):** added **Pack Plate** with fit/overflow footprint readouts and **Per-part overrides** (infill `%` and layer height `mm`) on the CAM 3D Print (FDM) tab; added **Quick looks** (**Clay + AO**, **Studio PBR**, **Ink Line**) and **Quick cameras** (**Iso**, **Front**, **Top**, **Eye-Level**) in Render Studio; and added **Scan Plugins** diagnostics plus inline approved-plugin **Revoke** controls in Settings → AI & Plugins → Plugins.
- **Amalgative Server v0.2.17 Service Toggles & My Spaces Picker:** handled live `GET /info` `services` flags and HTTP `503` service-disabled errors with clear notices, and added a **My Spaces** picker (`GET /me/spaces`) inside the Collaboration panel.

### Changed

- **Faster Startup & Complete 21-Locale Parity:** lazy-loaded `CamPanel`, `RenderPanel`, `GraphPane`, `CollabPanel`, `AssistantPanel`, and `DesignCenterDialog` to keep startup lean; updated the catalogue to `9,583` keys (`+53` since `0.9.23`) with `0` missing across all 21 locales.

### Fixed

- **Canal Library Freeze, Ribbon Duplication, Units & Banner Ergonomics (Phase 10A):** batched entity swaps and sample BIM loads (`1,170 → <15` notifications) and coalesced `View3D` sync via `requestAnimationFrame`; defaulted `NEWBIM` to decimal millimeters with unique level names; removed the duplicate BIM ribbon bar; docked floating banners cleanly above the bottom strip; improved light-mode contrast on Live Sheet Tabs; and deduplicated the duplicate inspector and G-code status lines.
- **Live QA Sidebar & Toolbar Polish:** wrapped BIM Schedules, Views, and Specs toolbars so buttons never occlude dropdowns at `1280×800`; constrained `.uisel` dropdowns (`max-width: 100%`, `min-width: 0`) to eliminate overlap with adjacent **Add Preset** / **+ Preset** buttons; and kept **Scan Plugins** on a single line.

### Removed

---

## 0.9.23 — 2026-12-23
### Added

- **Open-BIM Round-Trip — BCF 3.0, COBie 7-Sheet ZIP & IFC4 MEP Ports (Wave 9):** added **Import BCF**, **Push BCF**, and **Focus 3D** camera viewpoints (`view3d:focusCamera`) inside the BIM Issues panel plus `fetchBcf3TopicsFromServer` and `cameraTargetFromBcf3Viewpoint`; added `auditCobieReadiness` and a deterministic 7-sheet **COBie ZIP** bundle (`Facility.csv`–`Attribute.csv` + `audit.json`) inside the BIM Schedules panel; and upgraded IFC4 MEP export/import with `SectionProfile` (`CIRCLE`/`RECTANGLE`), `SlopePct`, `NominalSizeMm`, `IFCDISTRIBUTIONPORT`, `IFCRELCONNECTSPORTTOELEMENT`, and `IFCRELCONNECTSPORTS` (25 mm tolerance).
- **Expanded 3D BIM Handles & Live Sheet Tab Annotation Sync (Wave 9):** added `wallEnd`, `columnHeight`, `beamEnd`, and `slabElevation` 3D handles with level-snap metadata, single-undo-step coalescing during pointer drag, and live drag readout pills in `View3D`; and added `syncSheetTabAnnotationsToHost` to persist inline titleblock edits (`sheetNumber`/`sheetName`) and newly drafted paper-space notes/lines from Live Sheet Tabs back to the host `.ambd` sheet.
- **CAM `G2`/`G3` Arc Backplot, Per-Material UV Overrides & Aimable Spotlights (Wave 9):** upgraded `gcodeBackplot.ts` with `G2`/`G3` CW/CCW arc and helical Z discretization (`I`/`J`/`R`), cycle-time estimates, arc counts in `CamPanel`, and red dashed issue-span overlays in `CamSimulatorModal`; added per-material UV scale/rotation overrides (`uvOverrides`, `setMaterialUvOverride`, `clearMaterialUvOverride`) in `RenderPanel` and `View3D`; and added draggable amber 3D spotlight target handles in `View3D`.
- **Inbound `amalgative://open` Deep-Link Router (Wave 9):** added `src/net/deepLinkRouter.ts` buffering and resolving `draft_space`, `planroom`, `huddle`, and `sequence_room` deep links via `"deeplink:open"` and `?open=` query parameters across `App.tsx` and `CollabPanel.tsx`.

### Changed

- **Complete 21-Locale Parity & Command Register:** `506` registered commands (`970` aliases) and `9,530` catalogue keys (`+14` since `0.9.22`) with `0` missing across all 21 locales.

### Fixed

### Removed

---

## 0.9.22 — 2026-12-23
### Added

- **Multi-View Sheet PDF, Direct Grips & MEP Auto-Routing (Wave 6):** `buildMultiViewPlotDrawing` isolates every non-schedule view across sheets onto its own `vp-view:<viewId>` layer with frozen `layerOverrides`, computed `target` framing, live callout/section/elevation back-references (`See {index}/{sheet}`), and optional titleblock preset geometry; added direct `linearEnd` grips for `curtainWall`, `stair`, and `railing` (plus polyline `railing` vertices); and added orthogonal MEP auto-routing (`autoRouteBimMepRun`) and elevation clash avoidance (**Auto-Avoid Clashes** in the BIM Analysis panel).
- **Parametric `.amfam` Family Types, Canvas Stretch & 12-Family Starter Library (Wave 6):** named `types` variants on custom `.amfam` definitions with `scaleCustomFamilyToVariant` and variant selection on family cards; live `W`/`D`/`H` parametric stretch, **Apply Size**, **+ Type Size**, and variant badges inside `BimFamilyEditBanner`; and a curated 12-family multi-part starter library across plumbing, casework, furniture, lighting, and equipment with **Import** and **Import & Edit**.
- **Back-References, Live BIM Sheet Tabs, Batch DWG Set Export & Workset/4D/Redline Integration (Wave 6):** automatic parent-plan back-referencing on callouts, sections, and elevations; Live BIM Sheet tabs in the main workspace tab bar (`BimSheetTabBanner`) with Refresh, Compose, Publish PDF, and Back to Model; multi-sheet DWG/DXF set export (`exportBimSheetSetToCad`); collaborator workset presence chips, conflict badges, and **Auto-sync locks**; Redline markup overlay pins and Resolve/Reopen/Promote actions inside Sheet Composer; and Sequence 4D schedule-to-sheet linking (`S4D-01`).
- **3D BIM Grips, 2D Detail Components, Suite Round-Trip & CAM/Render Polish (Wave 7):** pure 3D BIM manipulation handles (`bim3dGrips.ts`) with level snapping and **Cut 3D by View** section-box sync; auto-syncing Live Sheet Tabs with inline sheet number/name inputs and **Jump to View…**; curated 10-part **2D Detail Component Library** (steel W12×26, timber studs/plates, CMU, J-bolt, flashing, insulation, gypsum, metal stud, rebar) placed as view-owned `detailLine` overlays; Redline XFDF/JSON import, paper-space pin mapping, resolution status export, and Sheet Composer **Spec Alerts** badge; Sequence **4D Package** export; CAM modal `G0`/`G1` **Verify G-Code** backplot checker (out-of-bounds, spoilboard through-cut, rapid gouge); Render **UV Scale** / **UV Rotation** sliders and spotlight cone geometry; and BIM incremental regen cache telemetry (`hits`, `misses`, `lastDurationMs`, `elementCount`).
- **Live Runtime Wiring & IFC4 MEP Interop (Wave 8):** live `View3D` rendering and dragging of 3D BIM handles, dashed amber spotlight cones, and live PBR UV scale/rotation application; direct paper-space viewport move/resize sync from Live Sheet Tabs back to the host `.ambd` sheet; one-click **Pull** Planroom markups inside Sheet Composer and **Push 4D to Space** inside the 4D panel; and IFC4 export/import round-tripping for `IFCDUCTSEGMENT`, `IFCPIPESEGMENT`, and `IFCCABLECARRIERSEGMENT` (`Pset_AmalgativeMep`) plus `.amfam` `FamilyTypeId` / `FamilyTypeName` metadata.

### Changed

- **Complete 21-Locale Parity & Command Register:** `506` registered commands (`970` aliases) and `9,516` catalogue keys (`+46` since `0.9.21`) with `0` missing across all 21 locales.

### Fixed

### Removed

---

## 0.9.21 — 2026-12-23
### Added

- **BIM Family Canvas Editor (`.amfam`):** dedicated `BEDIT`-style 2D/3D canvas edit tab with `REF-PLANES`, `2D-SYMBOLIC`, `3D-SOLIDS`, and `CONNECTORS` layers, floating `BimFamilyEditBanner` (inline metadata, layer pills, `+ Connector`, 2D/3D toggle, `.amfam` export, Discard, and Save & Return that regenerates all placed instances), plus right-click **Save Selection as BIM Family…** (BIM) and **Export as BIM Family (`.amfam`)…** (2D/3D CAD).
- **Visual BIM Sheet Composer & Interactive 2D Detail Drafting:** full-screen SVG paper-space `BimSheetComposerModal` with draggable/resizable viewports (`widthMm`/`heightMm` persisted in `.ambd` and honored in PDF/DWG export), 10 mm grid snap, non-overlapping **Auto-Arrange**, live miniature plan/overlay/schedule previews, titleblock & revision table previews, and inline scale/detail controls; plus interactive click-to-draw 2D detail overlay commands (`detailLine`, `filledRegion`, `insulation`, `breakLine`, `calloutNote`) with live `GhostBuffer` previews and inline overlay editing in the Views panel.
- **CAD Block (`BEDIT`/`BCLOSE`) & Parametric Component UX:** floating `BlockEditBanner` with Block/Component badge, live host reference count, `2D Canvas` / `Node Graph` mode pills, `+ Parameter`, `Discard`, and `Save & Close`; double-click `BEDIT` on canvas `blockref`s; 2D & 3D right-click **Edit / Explode / Reset Parameters**; `PropertiesPanel` **Edit Definition** & **Reset Defaults**; and `BlocksPanel` live search, `All` / `Blocks` / `Components` / `Xrefs` filter pills, and `+ New Component` toolbar action.
- **BIM, Collaboration, Node Graph, CAM & Specifications Usability (Wave 5):** incremental per-level `BimRegenCache`, graphical Door/Window elevation schedules, Inspector quick model search & category isolate, enriched Canal Library sample, resumable Draft Space asset uploads with HTTP 413 quota UX, Cloud Project Hub org-owner create/link/billing controls, deduplicated Redline → BIM Issue promotion, 6 Node Graph parametric starter recipes with live preview, CAM Fit Stock / inline quick-fix validation / job presets / FDM quality pills & layer playback, and 24 CSI MasterFormat 3-part clause templates with submittal chips, completeness readout, and Submittals CSV.

### Changed

- **Complete 21-Locale Parity & Command Register:** `506` registered commands (`970` aliases) and `9,470` catalogue keys (`+134` since `0.9.20`) with `0` missing across all 21 locales.

### Fixed

- `IFCCURTAINWALL` export in `src/bim/io/ifcExport.ts` now exports curtain walls cleanly instead of filtering only plain walls.

### Removed

---

## 0.9.20 — 2026-12-22
### Added

- **Workspace Depth Parity (MEP, Site, Millwork & Sheets):** MEP network pressure-drop & peak-velocity analysis with over-velocity warnings, clickable structural clearance clashes (zoom-to-clash), 2D **Riser Diagram** generation, and **Equipment CSV** export; Site **Auto-Balance** cut/fill pad elevation solver, downhill **Drainage Arrows**, **Contour Labels**, and **Earthwork CSV**; Millwork material/hardware cost estimation, **Full BOM CSV**, full 2D **Shop Drawing Sheet** (Elevation + Section + Plan + Cut-List), and automatic `profile` CAM op creation on **Send to CAM**; Sheets framed firm-monogram titleblock badge, **Sync Sheet Index**, and undoable **Batch Watermark** across all layouts.
- **Live BIM Placement Options Bar & Ghost Previews:** floating Options Bar (`BimPlacementBar`) and translucent 2D ghost previews across Wall, Door, Window, Opening, Column, Beam, Floor, Roof, Ceiling (live `m²` area + associative **Pick-Walls** boundary mode), Stair (risers + Blondel code check), Ramp, Railing, Curtain Wall, and rotatable Component (`Space` flips swing/hand or rotates 90°).
- **Visual BIM Type/Assembly & Custom Family Modals:** dialog-first **Type & Composite Assembly Manager** (`WALLTYPE` / **Edit Types…**) with multi-layer skin table, live scaled SVG cross-section preview, automatic ISO 6946 **R/U thermal values**, and type duplication; plus **Visual Custom Family (`.amfam`) Editor** with side-by-side 2D Plan + 3D Isometric SVG previews and multi-part box/cylinder builder.
- **Direct On-Canvas BIM Editing & 3D Context:** clickable on-canvas temporary listening dimensions (inline mm input), interactive vertical **Level** datum & **Element Height / Sill** grips inside Section and Elevation views, and a 3D BIM selection HUD badge plus right-click BIM context actions (**Edit Type Assembly…**, **Flip Swing / Hand**, **Select Same Type**, **Copy to Levels…**) in both 2D and 3D viewports.
- **Presentation-Grade 3D Architectural Fidelity:** 4-sided 3D window frames with protruding exterior sill lip, center mullions, and horizontal transoms; 3-sided 3D door casing frames, metal threshold strip, face-offset leaf, and exterior/interior lever handles; and distinct exterior/interior PBR finish veneers on multi-layer composite walls.
- **Interactive Canvas BIM Modify Commands:** 6 new `.ambd` modify commands wired into the BIM Ribbon (`Build → Walls & Openings`), cascading menus, SVG icons, and shortcuts — `BIMTRIM` (`WTRIM`), `BIMSPLIT` (`WSPLIT`), `BIMALIGN` (`BALIGN`), `BIMMATCH` (`BMATCH`), `BIMOFFSET` (`WOFFSET`), and `BIMMIRROR` (`BMIRROR`).
- **BIM 4.0 Architectural Depth & Multi-Storey Tools:** **New BIM Project Setup Wizard** (stories, optional basement `B1`, orthogonal grids, pochè, True North, starter assembly kit, initial views), **Copy Aligned to Selected Levels** (re-hosting openings cleanly), quick Plan **Underlay Ghost Level** picker, **Wall Elevation Profiles** (`Sloped`, `Gable`, `Stepped Parapet`), interactive **Curtain Wall Grid & Panel overrides** (`Glazed`, `Spandrel`, `Louver` 3D blades, `Solid`, `Empty`), and **Native MEP-in-BIM Hosting** with automatic wall-penetration crossing detection and 1-click **Cut Wall Sleeves**.

### Changed

- **Complete 21-Locale Parity & Command Register:** `506` registered commands (`970` aliases) and `9,336` catalogue keys (`+179`) with `0` missing across all 21 locales.

### Fixed

### Removed

---

## 0.9.19 — 2026-12-22
### Added

- **3D CAM Subtractive Stock Diagnostics:** conical V-bit carving in the stock heightmap simulator, volume removal (`cm³` and `%`) and peak MRR (`cm³/min`) metrics, rapid-collision, spoilboard-gouge, and tool-holder clearance detection, live 3D cutter/shank/collet holder + toolpath + collision cross overlays in View3D, clickable warning pills and 2D collision rings in `CamSimulatorModal`, and a quick **3D Stock** toggle in the CAM panel.
- **Walkthrough & Solar Study Export:** capture and export multi-frame camera walkthroughs (16 frames) and hourly solar studies (`06:00`–`18:00`) directly from `RenderPanel`, with **Play/Pause** looping, **Download All (ZIP)**, and **Export WebM** inside `RenderPreviewModal`.
- **BIM Structural Analytical Wireframe:** extract 3D joint nodes (25 mm snap), 1D members (`column`, `beam`, `brace`), and 2D panels (`wall`, `floor`, `foundation`) with BFS load-path warnings (`disconnected_member`, `missing_foundation`, `long_span`), JSON/SAF CSV exports, and toggleable `S-ANALYTICAL` wireframe overlays.
- **Room Daylight & HVAC Load Analysis:** room-by-room WWR, daylight ratio and rating, envelope U-value, summer solar gain, cooling (kW / BTU/h / RT) and heating load estimates driven by project latitude and True North rotation, with CSV export inside the new **Analysis** tab.
- **IFC4 / IFC4X3_ADD2 Multi-Storey Benchmark:** automated round-trip benchmark suite verifying levels, hosted doors/windows, spaces, CRS/georeferencing, and `Pset_*Common` properties across both `IFC4` and `IFC4X3_ADD2`.
- **Specifications Polish & Shared Editor:** new CSI auto-matching engine (**Auto-Assign**), live coverage/audit summary bar, **Takeoff CSV**, **Select Linked**, **Project Header** editor (`name`, `number`, `issueLabel`, `classification`), standalone **Export Project Manual PDF**, and shared `SpecItemEditor` with Outline / 3-Part CSI clauses, structured metadata, submittals tags, Duplicate, and Delete across both BIM and CAD panels.

### Changed

- **BIM Workspace Polish:** upgraded the BIM sidebar to a crisp 3-column tab grid with the new **Analysis** tab and live count badges (selected elements, open issues, structural warnings); added **Active Level** switching, view type badges, inline **Rename**, **Duplicate**, and **Delete** in Views; added a **Quick Model Browser** by category, **Type Switcher**, **Zoom to Selection**, **Select Same Type**, and batch multi-select badge in Inspector; and added search plus 32×32 inline SVG plan thumbnails in Families.
- **Complete 21-Locale Parity:** `9,157` catalogue keys (`+73`) with `0` missing across all 21 locales.

### Fixed

### Removed

---

## 0.9.18 — 2026-12-22
### Added

- **Real 3D Print (FDM) Slicer & Layer Preview:** exact Z-slicing polygon slicer with concentric walls, grid/rectilinear/gyroid infill patterns, overhang supports, auto-arrange, and interactive View3D layer preview inside the CAM workspace.
- **Live 3D Multiplayer & Server-Synced BIM Worksets:** live 3D peer cursors and selection boxes in View3D, server-backed BIM workset sync with checkout lock banners and disabled inspectors for locked elements, and shared Draft Space BIM/Sheet setup actions.
- **Deep Canvas Interaction Across Workspaces:** draggable 3D light markers and 6 section-box face handles in Render; click-to-route sloped MEP runs with auto tees and route-from-selection; Draw Pad, Pick Spot, and Pad from Selection in Site; interactive rotated cabinet placement (`R` rotates 90°) in Millwork; and batch titleblock application and revision stamping across all layouts in Sheets.
- **BIM CD Automation:** one-click **Auto-Dim Walls**, idempotent **Generate CD Set** (plans `A101+`, cardinal elevations `A201`, section `A301`, schedules `A601`, auto-dim and tags), and **Auto-Number Marks** for door/window schedules.
- **Render & Presentation Upgrades:** **Solar Study Play/Pause** time-lapse in both `SunVisualDialog` and `RenderPanel`, **Walkthrough** camera keyframe playback (`4s`/`8s`/`12s` + live scrubber) across 2+ bookmarks, and one-click **Quick Material Swatches** applying PBR presets undoably to selected objects.
- **Dimension Style Font & Typography Controls:** full **Font family** (populated from common, style, and installed OS/local fonts), **Width factor**, **Oblique angle**, and **Bold/Italic/Underline** controls in `DimStyleEditor` with live SVG preview, plus the same live font list in `TextStyleDialog`.

### Changed

- **BIM Ribbon & Menu Sub-Categories:** split the BIM ribbon into categorized panels (`Build`, `Spaces & Structure`, `Documentation`, `Coord & Specs`, `All Menus`) and cascaded `Commands → BIM` into 10 nested submenus.
- **Unified Dialog-First Modals:** `DIMSTYLE`, `STYLE`, `HATCH`, `ARRAY`, and `LIGHTING` now open their modal dialogs first from the CLI, toolbars, settings, menus, and ribbon (with a one-shot **Command Line…** fallback and macro replay still taking the CLI route).
- **Complete 21-Locale Parity:** `9,084` catalogue keys with `0` missing across all 21 locales.

### Fixed

- **3D ViewCube & HUD Contrast:** added dedicated theme tokens so the 3D ViewCube, Home button, and `Shaded`/`Daylight` HUD pickers stay crisp and high-contrast in both Light and Dark themes.
- **Paper Space 3D Toggle:** clicking the 3D button or running `3D` while in Paper Space now toggles or adds a 3D isometric viewport on the sheet instead of replacing Paper Space with a full-pane 3D view; switching to a Sheet tab from 3D exits full-pane 3D cleanly.
- **CLI Command History:** pressing `ArrowUp` / `ArrowDown` now walks through the entire current and previous-session command history (skipping blanks and consecutive duplicates) instead of stopping after one command.

### Removed

---

## 0.9.17 — 2026-12-22
### Added

- **Viewport Colors, Light Mode & Sun/Moon Dialog (Wave 1):** customizable 2D/3D viewport background, per-shade-mode background overrides, grid, X/Y/Z axis line & arrow colors, and sheet backdrop color in **Settings → Appearance**; automatic Light Mode canvas/ink contrast; dialog-first **Sun/Moon & Visual Settings** with geographic location, date/time solar/lunar positioning, and shadowless lighting; dedicated 2D and 3D viewport right-click menus; and a cleaner Start Screen with an **Examples…** modal.
- **Workspace Chrome & Dialog-First Commands (Wave 2):** **Window** menu split into **Panels** and **Workspaces**; compact workspace switcher dropdown (`WorkspaceModeBar`); mode-scoped Current bar visibility; contextual Ribbon selection strip; dialog-first **Dimension Styles**, **Text Styles**, **Hatch**, and **Array** modals; and **Settings → Drawing → Dimension Styles**.
- **Node Graph Code View, External Editor & Object Assignment (Wave 3):** `Graph | Split | <> Code` view toggle in the Node Graph editor; **Settings → Interface → External Editor** with desktop `.graph.txt` launch and live round-trip sync; one-click **Copy LLM Guide**; and right-click **Assign to Node Graph…** on 2D and 3D selections.
- **Standalone Collaboration & BIM Worksets (Wave 4):** open **Collaboration / Server…** directly from the Start Screen without an open drawing; inline Email OTP sign-in, Draft Space create/join/copy code, create/upload drawings, and collaborator invites inside the Collaboration panel; and **BIM Worksets / Zone Ownership** with checkout locks persisted in `.ambd` models.
- **Specifications Workspace, 3D Print (FDM) & Workspace KPI Headers (Wave 5):** dedicated **Specifications** workspace & panel supporting both BIM-linked and standalone `.amdr` CSI spec books (`.amspec`/CSV/keynote tables); **3D Print (FDM)** mode tab inside CAM with printer/material presets, bed fit, filament/layer estimates, Marlin `.gcode` export, and `.3MF`/`.STL` export; unified KPI & quick-action headers across Sheets, BIM, CAM, MEP, Site, Render, and Specifications; and complete translations across all 21 locales (`8,999` catalogue keys, `0` missing).

### Changed

- **Start Screen cleanup:** removed the legacy 2D Studio Plan default card in favor of the dedicated **Examples…** modal.

### Fixed

### Removed

---

## 0.9.16 — 2026-12-19
### Added

- **Desktop & Amalgative Server v0.2.13 / Cloud v0.1.0:** native `amalgative://connect`, `amalgative://open`, and `amalgative-draft://open` deep-link routing; pure-Rust LAN mDNS server discovery (**Scan LAN** in the Collaboration panel on desktop); and one-click **Open** buttons for linked Cloud Project Hub resources.
- **BIM 3.0 Phase A (Parameters, Direct Edit & Live Views):** portable `.amparam` custom project parameters, Direct Edit toolkit (Split, Trim/Extend, Align, Match Properties), live clickable section and elevation views, editable Levels, and filterable/sortable Schedules.
- **BIM 3.0 Phase B (Architectural Assembly Depth):** composite layer-priority T/X wall joins, free-end wall wrapping, sloped slabs with slope arrows and drain shape points, stacked walls with horizontal sweeps/reveals, curved arc-wall room enclosure, and 4-way interior room elevations with crop-box filtering.
- **BIM 3.0 Phase C (Custom Families, Templates & Documentation):** `.amfam` custom parametric families (create, export, import, place), rule-based view filters, reusable custom View Templates with Apply All, auto-updating Spot Annotations (Elevation, Coordinate, Slope), and revision cloud-to-sheet linking.
- **BIM 3.0 Phase D (Federation, Coordinates & Open-BIM Pro):** shared coordinates (Survey/Project Base Point, True North rotation, CRS) with IFC4 `IFCPROJECTEDCRS`/`IFCMAPCONVERSION` round-trip, federated `.ambd`/`.ifc` model links with halftone overlay and cross-model clash detection, Gross/Rentable/Net Area Plans with program variance, COBie 2.4 export, and BCF 3.0 export/import/Server sync.
- **Translations:** complete native translations for all new BIM 3.0 and Server/LAN discovery strings across all 18 preview locales and `fr-FR` (8,698 catalogue keys, 0 missing across all 21 locales).

### Changed

### Fixed

- **BIM Views panel layout & module initialization:** fixed a circular-import TDZ crash (`LINK_DISCIPLINES`) when loading the lazy BIM workspace bundle, and fixed horizontal overflow in the **Shared Coordinates** (`True North` / `CRS`) and **Rule-Based View Filters** rows inside the 280px docked panel.

### Removed

---

## 0.9.15 — 2026-12-19
### Added

- **Render Studio & CAM depth (Track 2):** one-click **Section Box presets** (`Top Half`, `Front Cut`, `Plan Slice`, `Right Cut`) and selectable **turntable frame count** (`4` / `8` / `12`) in the Render panel; portable `.amtools.json` tool library **Export/Import** and **Duplicate Operation** (`+`) controls in the CAM panel.
- **Cross-suite workflow studio (Track 3):** Sequence 4D segmented progress bar, clickable status count pills, transport buttons (`Start`, `-7d`, `Play/Pause`, `+7d`, `Data`, `End`), and playback speed selector (`0.5×`–`4×`) in the 4D Schedule panel; visual field-level diff & selective reconcile modal for Record `.amspec` imports; and an in-viewport **Redline Review** overlay mounted in the Sheets panel to focus, resolve/reopen, and toggle visibility of imported markups.
- **Amalgative Server v0.2.12 & Cloud client integrations:** resumable chunked Draft Space XREF/asset uploads (`POST /uploads`, `PATCH /uploads/:id` with `X-Upload-Offset` and automatic `409 expectedOffset` recovery, `POST /uploads/:id/commit`, and legacy `PUT /assets` fallback on older servers), clear `413` storage quota error reporting (`AMED_MAX_STORAGE_MB`), one-click `amalgative://connect` pairing link copy/apply in the Collaboration panel (plus `?connect=` startup URL handling), and a live **Cloud Hub** section showing org projects, linked resources, and fetch-based SSE `@mention` notifications with mark-as-read.
- **Real-world file QA (Track 4):** verified CAD (`DWG`/`DXF`), library, `STEP`, `SVG`, `Mesh` (`STL`/`OBJ`), `AI`, and `PDF` importers against real test corpora with zero importer crashes.
- **Translations:** complete native translations for all 59 new Tracks 2–3 and Server `v0.2.12`/Cloud strings across all 18 preview locales (8,603 catalogue keys, 0 missing across all 21 locales).

### Changed

### Fixed

### Removed

---

## 0.9.14 — 2026-12-19
### Added

- **BIM 2.0 direct grips & roofs (Track 1 Phase 1):** direct canvas grips for curved arc walls (`arcEnd`, `arcRadius`) and draggable room tags with leader lines (`roomTag`), arc-hosted door/window/opening placement and sliding, pitched roof presets (`Hip`, `Gable`, `Shed`, `Flat`), wall-to-roof attachment (`ATTACHROOF`, `DETACHROOF`), roof trim across all eave edges (`ROOFTRIM` / `FASCIA` / `GUTTER`), and door/window flip controls in the BIM Element Inspector.
- **Parametric family library (Track 1 Phase 2):** 16 built-in architectural components across 5 disciplines (`plumbing`, `casework`, `furniture`, `lighting`, `equipment`) via `COMPONENT` / `CM` and the new **Families** sidebar tab, emitting 2D plan symbols and 3D solids with scheduling, editable dimensions, and 90° rotation.
- **Live CD callouts, markers & auto legends (Track 1 Phase 3):** cropped enlarged `callout` views (`BIMCALLOUT`, default 1:20 fine detail) with live sheet-number marker bubbles (`cd:markers`) for callouts, sections, and elevations, plus auto-generated Door/Window and Wall Assembly graphical legends (`BIMLEGEND`).
- **Design options, phasing UI & IFC4 import parity (Track 1 Phase 4):** non-destructive design option sets (`DESIGNOPTION`) with `.ambd` persistence and **Accept Primary** promotion, Renovation Phasing & Design Option controls in the Views and Inspector panels, and IFC4 export/import parity reconstructing hosted `IFCDOOR`/`IFCWINDOW` elements via `IFCRELVOIDSELEMENT`/`IFCRELFILLSELEMENT` along with `Pset_*Common` properties (`FireRating`, `IsExternal`, `ThermalTransmittance`, `AcousticRating`).
- **Translations:** complete native translations for all 84 new Track 1 BIM 2.0 strings across all 18 preview locales (8,544 catalogue keys, 0 missing across all 21 locales).

### Changed

### Fixed

### Removed

---

## 0.9.13 — 2026-12-19
### Added

- **BIM architectural depth (Phase 1):** curved arc walls and arc-hosted openings, floor/roof slab openings and cross-level shafts, curtain wall doors/windows, L-shaped and U-shaped stairs with landings, room color fill schemes, and schedule click-to-locate.
- **Plug-in workspace depth (Phase 2):** Coordination BCF import/export, clash status tracking, discipline grouping, and zoom-to-clash locate; Millwork drawer presets, hardware BOM, and 2D cabinet elevation generation; Site 3D topo surface mesh, slope analysis, and setback envelopes; MEP auto-sizing, pressure drop calculation, and elbow/tee fittings.
- **Performance, Render 3.0 & CAM 3.0 (Phase 3):** instanced 3D mesh batching, incremental BIM regeneration cache, async non-blocking imports, point/spot/area 3D lights, Clay and Clay+Ink looks, 2× supersampled renders, CAM V-carve/chamfer/lead-in/out/ramping, and split 2D/3D simulation.
- **Samples & translations (Phase 4):** 4 new Start Screen sample projects (`Coordination Clash Bay`, `Millwork Cabinet Run`, `Site Grading & Topo`, `MEP Routing Corridor`) and native translations across all 18 preview locales.
- **Hardening & interop (Phase 5):** dynamic updater entitlement headers and perpetual-fallback eligibility guard, IFC4 export support for arc-hosted wall openings, floor/roof slab holes, and cross-level shafts, plus cross-suite E2E contract tests and recovery/interop fuzzing.

### Changed

### Fixed

- Right-dock panel horizontal input clipping in the Millwork, Site, and MEP workspaces.
- Stale `Start` tab title when switching languages live.
- RTL bidi ordering on `.amdr`/`.ambd` Start Screen badges.
- Welcome Wizard unit selector truncation and WebGL-unavailable fallback padding.

### Removed

---

## 0.9.12 — 2026-12-19
### Added

- **4 plug-in workspaces** (`Coordination & Clash`, `Millwork & Shop`, `Site & Civil`, and `Systems / MEP`), bringing Amalgative Draft to 10 built-in workflow modes with lazy-loaded panels, dedicated key contexts, and pure engines:
  - **Coordination:** cross-discipline 3D clash & clearance checks, viewport markers, and BCF-lite JSON / CSV export.
  - **Millwork:** parametric cabinet presets, 3D cabinet solids, nested flat cut lists with optional dogbone/T-bone reliefs, CSV export, and direct **Send to CAM**.
  - **Site / Civil:** survey CSV import, IDW elevation grid, marching-squares contours, grading pad cut/fill volumes, and setback envelope calculation.
  - **Systems / MEP:** 3D extruded HVAC/plumbing/electrical/fire runs, run-length/slope analysis, structural clearance checks, and CSV schedules.
- **BIM Documentation & Assemblies:** View Range editor with Reflected Ceiling Plans (`RCP`), cut/projection/beyond/overhead/underlay, Trace Underlay, view templates, project/view/print Cut Pochè precedence (`none` / solid / hatch), associative dimension chains (`BIMDIM`), shaped category tags (`TAGALL`), listening dimensions, 7 starter architectural & structural assembly presets, level datum triangles with live section/elevation projection signatures, and 3D stair risers/stringers & steel railing materials.
- **Sheets & Titleblocks Studio:** `.amtb` JSON titleblock presets alongside CAD block titleblocks, auto revision schedules, Zone Grid, North Arrow, Graphic Scale Bar, Sheet Set Organizer with undoable reorder/duplicate/batch-rename, Sheet Index, paper snap guides, and PDF `/Outlines` bookmarks.
- **Render Studio 2.0:** physical sky dome, solar study, ACES tone mapping, atmospheric fog, 2-point perspective, `.amren` presets, preview lightbox modal, interactive 6-face 3D Section Box with stencil cut caps, custom HDRI/image env map, backdrop modes, Contact AO (SSAO), and drag-and-drop material swatches onto 3D geometry.
- **CAM Studio 2.0:** 2D milled-kerf simulator with live Z-pass DRO, feeds/speeds calculator, pre-flight validator, dogbone/T-bone corner overcuts, ramp/helical plunge, custom tab placement, grain-locked multi-sheet nesting, PDF/HTML setup sheets, and **2.5D/3D stock heightmap simulation** (with orbit preview in the simulator modal and live 3D stock mesh in View3D).
- **DWG Surface Export:** standalone `surface` entities now export to DWG as polyface meshes (zero unsupported entities on mixed CAD/3D models).

### Changed

- Updated `Amalgative Build` archive notice to note all 10 Draft workspaces and verified `.amspec` zero-drift handoff with `Amalgative Record`.

### Fixed

- Stress-test hardening: finite mesh-fallback bounds for imported solids & block references, faster compressed DWG export, and `AcDbLayout` limits fallback for DXF layouts whose `AcDbPlotSettings` paper size is `0×0`.

### Removed

---

## 0.9.11 — 2026-12-18
### Added

- Interactive **BIM Schedules** tab (`BimSchedulesPanel`) in the BIM sidebar for live element, door, window, and room schedules with CSV export.
- Visual **Titleblock Editor** modal (`TitleblockEditorModal`) accessible from the Sheet panel to edit border style, zone grid, titleblock fields, and paper layout with live preview.
- Crease-angle smooth shading for curved 3D solids (spheres, cones, cylinders, tori, sweeps, lofts, revolves) while preserving crisp planar faces on boxes, caps, and architectural extrusions.

### Changed

- Overhauled the **Node Graph** panel with a structured node-palette rail (`GraphRail`), dedicated top toolbar (`GraphToolbar`), zoom/pan auto-layout helpers (`graphLayout.ts`), and responsive inspector polish.
- Rebuilt the built-in **Canal Branch Library** BIM (`.ambd`) and 3D/Render sample models to match the 1:1 CAD architectural layout (18 structural grids `A–M` / `1–5`, open `L0` colonnade with bent South ramp and oak stair, `60 m × 20 m` elevated `L1` reading deck with perimeter concrete baffles and corner-tucked doors, exposed `L2` roof girders, and landscaped waterfront hardscape with trees, planters, guardrail, bollards, benches, and golden-hour daylight).

### Fixed

- Fixed Start Screen header flex alignment, sample project initial view auto-framing, BIM `sync.ts` deep-equality change detection, and BIM Views panel active-view switching.

### Removed

---

## 0.9.10 — 2026-12-18
### Added

### Changed

- Rebuilt both the built-in **BIM (`.ambd`)** and **3D / PBR** sample projects as faithful, brick-free **Canal Branch Library** models (board-formed concrete walls & floating precast facade baffles, exposed overhead N–S structural steel roof girders, flat architectural roofs, folded south entry ramp, L-shaped SE gallery wing, and 45° diagonal teal canal waterfront).
- Cleaned up the BIM sidebar (removed redundant quick-command strip), aligned `BimSpecPanel` into 2-column action grids with dynamic Keynote Legend placement, stacked `RenderPanel` Sun & Shadows toggles with aligned Camera Bookmarks input, and added header dividers + clipped text labels in the Node Graph (`GraphPane`).
- Upgraded PBR procedural texture UVs to scale automatically by drawing base unit (`mm`, `cm`, `m`, `in`, `ft`, BIM) with mipmapped linear anisotropic filtering, higher ground shadow opacity, and automatic `GRID3D` suppression over Render sky backdrops.

### Fixed

- Closed emitted extrusion loops in `solve.ts` (`closeExtrusionLoop`) so BIM roofs, curtain wall panels, floor slabs, and triangular hip/gable faces emit all side and cap faces cleanly without dropping vertices.
- Updated `MaterialsPanel` object counts to include ByLayer-inherited entities without altering `Drawing.materialUsage()`.
- Fixed CAM pocket toolpath island clearance (`ringClearsHoles`) so rectangular pocket rings do not slice across interior circular holes/bosses.
- Scoped BIM wall joining and room bounding per level and added planar T-junction/crossing splitting in `enclosure.ts` so stacked multi-level models solve with zero false join or room-enclosure errors.

### Removed

---

## 0.9.9 — 2026-12-17
### Added

- Multi-workspace viewport auto-alignment (`workspaceAutoViewport`), clickable Status Bar workspace mode chip, and Properties Panel Drawing Overview when nothing is selected.
- Full **Render** lighting studio panel (`RENDERPANEL` — visual style, IBL/lighting presets, live sun azimuth/elevation, exposure, shadow softness, IBL intensity, camera projection/FOV, section clip plane, saved camera bookmarks) and View3D ground shadow catcher.
- Persistent **CAM** workspace panel (`CAMPANEL` — stock size/origin, active tool selection, persistent profile/pocket/drill operations stack with time estimates).
- Four localized Start Screen **Sample Projects** across all 21 locales (2D Floor Plan, Modern Timber & Steel Courtyard Pavilion 3D, 3-Level Civic Pavilion BIM `.ambd` with specs & keynotes, and CNC Bracket CAM).
- BIM 3D stairs, ramps, room tags, level-cut plane filtering, expanded BIM Element Inspector / Views / 4D Schedule panels, architectural BIM keynote leaders & Keynote Legend generator, **Amalgative Record** construction handoff packaging, and upgraded seamless procedural PBR textures with element-type material mapping.

### Changed

- Redesigned the **Collaboration** panel (`COLLABPANEL`) with compact `24px` buttons aligned into clean edge-to-edge 1-, 2-, and 3-column grids, matched input + `Save` rows, and restrained tinted-accent primary actions.
- Aligned `README.md` with Amalgative Redline and Sequence and moved detailed packaging, fixture, and gate instructions into `CONTRIBUTING.md`.

### Fixed

- Replaced the stale `MaterialsPanel` not-drawn notice across all 21 locales and decluttered the BIM workspace sidebar with taller 3-part specification clause editors.
- Raised Node heap limit (`NODE_OPTIONS=--max-old-space-size=6144`) in CI workflows so TypeScript checking and production builds run reliably.

### Removed

---

## 0.9.8 — 2026-12-17
### Added

- **Blender-Style Multi-Workspace Workflow & Start Screen Launcher (`WORKMODE`):**
  - Added six selectable workflow modes on the Start Screen and shell bar (**2D Drafting**, **3D & Parametric**, **Architecture / BIM** `.ambd`, **CAM & Fabrication**, **Sheets & Publishing**, and **Visualization & Rendering**) with clean side-by-side `.amdr` and `.ambd` document tabs, mode-specific ribbon tabs/toolbars, and isolated keymap/command scoping.
- **Architecture / BIM Workspace (`NEWBIM`, `.ambd` SQLite Persistence):**
  - Built a full `.ambd` BIM modeling layer with compound walls, hosted doors and windows (including 3D leaf, glazing, and sill solids), floors/slabs, roofs, ceilings, columns, beams, braces, foundations, beam systems, levels, structural grids, associative BIM sections and elevations (`BIMSECTION`, `BIMELEVATION`), clash detection routed into Issues (`BIMCLASH`), deterministic BIM 3D PBR materials, direct canvas grips (wall endpoints, opening slide, slab/roof boundary vertices, and beam/brace endpoints), pure-TS IFC4 STEP export/import (`IFCOUT`, `IFCIN`), and BIM DWG sheet export (`BIMDWGOUT`).
- **Design-Phase Specification Builder (`.amspec`), Keynotes & Project Manual:**
  - Added the interactive **Specs** tab inside the BIM panel backed by a vendored `.amspec` contract, an original CSI MasterFormat starter library (`SPECINIT`), a 3-Part Clause editor, live BIM keynotes (`KEYNOTE`, `KEYNOTEUPDATE`), spec/model coverage audit (`SPECAUDIT`), deterministic Project Manual PDF export (`SPECMANUAL`), and Spec Manifest export (`SPECMANIFEST`) for Amalgative Record construction handoff.
- **Workspace-Scoped Panels & Dockable `BIM`, `CAM`, and `Render` Panels (`BIMPANEL`, `CAMPANEL`, `RENDERPANEL`):**
  - Added dockable **BIM**, **CAM**, and **Render** panels, workspace-scoped **Activity Bar** filtering with a right-click **Show all panels** toggle, and remembered per-mode panel layouts across workflow switches.

### Changed

- Filtered the **Activity Bar** (`RailSlot` and side rail) to show panels matching the active workspace mode by default and remember open panel arrangements per workspace mode.

### Fixed

- Fixed Spec Builder sidebar input widths so fields do not overflow at narrow dock widths.
- Fixed `subscribeBimState` and dock layout synchronization so opening or switching to a `.amdr` drawing while the **BIM** panel is open never converts the `.amdr` tab into `.ambd`.

### Removed

---

## 0.9.7 — 2026-12-17
### Added

- **Full 21-Locale Expansion & Boot-Up Start Screen Language Picker:**
  - Added 9 lazy-loaded preview locales (`zh-TW` Traditional Chinese, `pl-PL` Polish, `sv-SE` Swedish, `nb-NO` Norwegian Bokmål, `da-DK` Danish, `tr-TR` Turkish, `vi-VN` Vietnamese, `hi-IN` Hindi with Devanagari font stack, and `he-IL` Hebrew with RTL layout mirroring and Hebrew font stack), bringing Draft to 21 locales and full 20-language parity across all 7,553 UI keys.
  - Added a top-right language picker directly on the boot-up **Start Screen**, updating active UI language and automatic metric/imperial drawing defaults immediately on selection.
- **Compressed BIM (`.ifczip`) Import:**
  - Added ZIP decompression support for `.ifczip` archives (matching ZIP magic bytes and extracting the contained `.ifc` payload cleanly into `readIfcBodies` and `IFCBROWSER`).
- **360° Turntable Rendering (`RENDER Turntable`):**
  - Added a `Turntable` mode to `RENDER` that captures 8 evenly spaced 45° frames (`000deg`–`315deg`) around the active 3D view at the selected resolution and style preset.

### Changed

- **DWG 2018 Dimension Coverage & RTL Layout Polish:**
  - `EXPORT DWG` now writes arc length, jogged radius, center mark, and center line dimensions as exploded lines, arcs, and text (reported cleanly via `dimensionExploded`) instead of skipping them.
  - Polished RTL CSS direction and alignment rules for `[data-start-language-bar]`, `.modal-body.settings-body`, and `.uisel` selects under Arabic (`ar-SA`) and Hebrew (`he-IL`).

### Fixed

### Removed

---

## 0.9.6 — 2026-12-16
### Added

- **Arabic RTL & 100% Asian Language Coverage (`ar-SA`, `ja-JP`, `zh-CN`, `ko-KR`):**
  - Completed 100% translation coverage across Japanese (`ja-JP`), Simplified Chinese (`zh-CN`), Korean (`ko-KR`), and right-to-left Arabic (`ar-SA`, `dir="rtl"`, `data-script="arabic"` with Noto Sans Arabic typography and RTL ribbon, command line, status bar, panel header, and modal rules).
  - Added an inline **Language Pack Manager** inside **Settings ▸ Interface ▸ Language** to inspect built-in key coverage, export CSV templates, and import or clear custom translation packs.
- **2.5D CAM Post-Processors, Tool Library, Pocket Clearing & Drilling:**
  - Added concentric 2.5D pocket clearing G-code export (`POCKETOUT` / `POCKET`) with island hole clearance checks and arc bulge preservation, plus canvas CAM toolpath preview (`CAMPREVIEW` / `TOOLPATHPREVIEW` for `Profile`, `Pocket`, and `Drill` paths).
  - Added spot and peck drilling G-code export (`DRILLOUT` / `DRILL` / `PECKDRILL`) with canned `G81`/`G83` cycles and expanded peck plunge loops.
  - Added five controller post-processor presets (`GRBL`, `LinuxCNC`, `Mach3`, `FANUC ISO`, `Laser/Plasma`) and a reusable cutter library in **Settings ▸ Drawing ▸ CAM** (`CAMPOST`, `CAMTOOL`), alongside 8-heuristic MaxRects `NEST2D`.
- **Live Collaboration Suite Activity & `SEQSYNC Preview`:**
  - Added a persistent **Suite activity** feed in the **Collaboration** panel recording Redline publishes/pulls/markups, Sequence syncs, live peer pushes/branches, and `@mention` notifications with 30 s coalescing and catch-up replay suppression.
  - Added non-mutating `SEQSYNC Preview` dry-run diffs and an inline **Preview Sync** card in the **Collaboration** panel.
- **BIM, DWG & 3D Rendering Upgrades:**
  - Added `Select`, `Isolate`, and `Reset` modes to `IFCBROWSER` mapped to imported IFC entities.
  - Added exploded table (grid lines and text) and leader annotation export to DWG output.
  - Added matte `Clay`, flat `Technical`, and multi-view `Batch` camera bookmark PNG rendering modes to `RENDER`.

### Changed

- Split all 10 translation overlays and `@pdf-lib/fontkit` into lazy async Vite chunks, cutting the initial web JS bundle size while preserving full offline font embedding and translation support.

### Fixed

- Fixed release packaging to restore generated version metadata cleanly after production builds and removed mixed static/dynamic module import warnings on `publishList` and `meshImport`.

### Removed

---

## 0.9.5 — 2026-12-16
### Added

- **Language expansion, First-Boot Setup Picker & Metric defaults (`SETUP`, `UNITSYSTEM`, `LANGPACK`):**
  - Added a dedicated **Settings ▸ Interface ▸ Language** section hosting the **Language** picker, **Default drawing units** (`Auto` / `Imperial` / `Metric`), **Language packs…**, and **First-run setup…**.
  - Added a clean-profile **First-Boot Setup Picker** (`SETUP` / `FIRSTBOOT`) for initial language, unit system, theme, command surface, and 3D projection arrangement.
  - Choosing any language other than US English (`en-US`) while **Default drawing units** is set to `Auto` now defaults new blank drawings to **Metric** (`Decimal`, millimeters) and `First-angle` 3D projection, while US English keeps **Imperial** (`Architectural`, inches).
  - Added preview localizations and terminology glossaries for Japanese (`ja-JP`), Simplified Chinese (`zh-CN`), and Korean (`ko-KR`) with CJK/Hangul UI font fallbacks, CLDR plural rules, document `lang`/`dir` attributes, and IME composition guards across command line, canvas, and 3D view.
  - Added custom CSV/JSON translation overlay export, import, and reset (`LANGPACK`).
- **Ribbon visibility toggle:**
  - Added ribbon show/hide controls across **Settings ▸ Interface ▸ Ribbon**, **Window ▸ Ribbon** (web and native macOS menu), and ribbon right-click **Hide ribbon**.
- **2D CAM G-code export, holding tabs & Suite polish (`GCODEOUT`):**
  - Added 2.5D CNC G-code export (`GCODEOUT` / `GCODE` / `CNCOUT`) supporting multi-pass Z step-downs, exact `G2`/`G3` circular arcs, holding tabs (`applyHoldingTabs`), and ramped lead-ins.
  - Added synchronous 2021+ `.skp` (`FF FE FF 0E` + ZIP container) header detection, persistent Redline publish revision counters (`redlineRevision`), and a live Suite Sync status strip in the **Collaboration** panel.

### Changed

### Fixed

- Fixed remaining English prose leaks across the French (`fr-FR`), German (`de-DE`), Spanish (`es-ES`), Italian (`it-IT`), Dutch (`nl-NL`), and Brazilian Portuguese (`pt-BR`) UI strings.

### Removed

---

## 0.9.4 — 2026-12-16
### Added

- **Nine ribbon tabs & matching toolbars, grips, paper sizes, materials library & drop insertion:**
  - Split the ribbon and toolbars into 9 domain categories (`Draw`, `Modify`, `Annotate`, `Structure`, `Model`, `Surfaces`, `Parametric`, `Output`, `Visualize`) including **Output ▸ Redline & Suite**.
  - Added hollow selection grips by default with configurable outline stroke thickness (`GRIPSTYLE`, `GRIPWIDTH`).
  - Added custom architectural, engineering, and metric sheet size management (`PAPERSIZE`, **Settings ▸ Drawing ▸ Paper sizes**) across Plot, Plot Preview, and Sheet setup.
  - Added configurable local preset materials library folder (`MATERIALSFOLDER`) with a collapsible **Library** section and **Save to library** actions in **Materials**.
  - Updated `UNDERLAY` and `XREF` to default directly to file browsing and accept drag-and-drop onto panels or canvas with live footprint previews.
  - Added right-click swapping on the top-right 3D navigation widget between **View list**, **3D ViewCube**, and **Both**.
- **Suite Integrations (Amalgative Redline & Amalgative Sequence):**
  - Added direct publishing of calibrated PDFs (`Creator="Amalgative Draft"`, `amalgative:draft-meta=v1` sheet/unit metadata) to Redline Plan Rooms and Huddles via `PUBLISHREDLINE`, **Publish** (`Redline destination…` + persisted `.amdpub` targets + optional `/s/:token` share link), and Plot Preview **Send to Redline…**.
  - Added Redline review round-trip via `PULLREDLINE` (locked, faded, non-plotting `REDLINE-REVIEW` underlay layer) and `IMPORTMARKUPS` (XFDF XML and Redline JSON onto `REDLINE-MARKUPS`).
  - Added `SEQSYNC` (`PushTable`, `PullTable`, `PullParams`) and **Linked Project (Redline & Sequence)** controls in **Collaboration** and **Settings ▸ Collaboration**.
- **Parametric & Block Polish:**
  - Added on-canvas 2D geometric/dimensional constraint badges (`CONSTRAINTBAR`, collision stacking, accent tinting for parameter-bound dimensions), hover/hot guide axes and `<label> = <value>` pill callouts on parametric block grips, and `TABLEUPDATE` live CSV/Sequence schedule refreshes preserving `=` formulas.
- **3D & Visualization Polish:**
  - Added `Overcast` and `Showroom` PBR/IBL lighting presets powered by multi-panel PMREM domes and `shadowNormalBias`, an inline Lighting/IBL selector in `View3D`, **Views** panel `+ Save View` / `↻` camera bookmarks preserving active lighting presets, and `VIEWUPDATE` / `autoUpdateAssocViews` automatic associative section/detail view refresh.

### Changed

### Fixed

### Removed

---

## 0.9.3 — 2026-12-16
### Added

- **3D Reference Plane visuals & workplane snapping:** Added live translucent 3D reference plane rendering in `View3D` with workplane activation and snapping from `REFPLANE` and the **Parameters** panel.
- **Live multi-user presence & Server v0.2.5 readiness:** Added live peer cursor and selection overlays, peer roster and follow-peer controls in the **Collaboration** panel, optional `GET /info` `capabilities.cloud` detection, and HTTP 302/307 redirect handling for Draft Space asset downloads.
- **PBR Materials & `RENDER` polish:** Added soft shadow radius (`LIGHTING` `ShadowSoftness`), toggleable IBL environment backdrop (`EnvBg`), named 3D camera bookmarks (`Bookmark`), an interactive 3D PBR preview sphere in **Materials**, and `RENDER` lighting style overrides.
- **Interop parity closure (`.3dm`, AP214 STEP, IFC 3D, DXF/DWG):** `.3dm` export now writes open NURBS surfaces as triangle meshes (`surfaceMesh`), `STEPOUT` writes AP214 `COLOUR_RGB` and `STYLED_ITEM` presentation assignments for colored or material-assigned B-rep solids and surfaces, plus verified IFC `include3D` solid/mesh import and DXF R2000 / DWG parity round-trip coverage.

### Changed

- Split the Vite production bundle into separate `vendor-three` and `vendor-react` chunks, extracted `View3D` lighting/IBL setup into a dedicated controller, and migrated 12 additional drafter-facing strings across all 7 locales (`7,167` catalogue keys, `100%` coverage; uncounted census lowered `175 → 167`).

### Fixed

### Removed

---

## 0.9.2 — 2026-12-16
### Added

- Added `GRIPSIZE` and `SNAPSIZE` (`AUTOSNAPSIZE`) commands plus matching Settings panel sliders/inputs under **Drafting ▸ Object Snaps** (`Snap marker size`, 5–28 px) and **Drawing ▸ Appearance** (`Grip size`, 4–24 px) to scale 2D grips/hit-targets, 3D solid/CV/SubD grip handles, and 2D/3D object-snap markers.
- **Settings Menu Overhaul & Collaboration Panel (`COLLABPANEL` / `COLLAB`):**
  - Added dockable **Collaboration** panel (`COLLABPANEL` / `COLLAB`) surfacing `SERVERAUTH` sign-in / browser SSO / active session management, live `SHARE` / `UNSHARE` rooms, `DRAFTSPACE` project spaces, `VCOMPACT` checkpoints, and collaboration preferences.
  - Added **Collaboration** and **AI & Plugins** Settings categories plus **Drawing ▸ Files & Export**, expanded **Precision**, **Text & Dimensions**, **Ribbon**, **Show & hide**, **Layout**, and **3D ▸ Editing**, and reorganized misplaced rows out of **Interface ▸ Mouse**.
- **Interactive PBR Material Textures, Procedural Shaders & `RENDER`:**
  - Expanded PBR presets to 10 (`+ Marble`, `CeramicTile`, `Fabric`) and added an interactive **Texture maps** editor in **Materials** (`MATERIALS`) supporting image DataURL embeds (`<= 4 MB`), 9 deterministic procedural shaders (`wood`, `concrete`, `brick`, `brushed`, `checker`, `marble`, `tile`, `fabric`, `noise`) with paired bump/roughness maps, channel selector, enable toggle, UV repeat/offset/rotation, blend controls, and undoable removal.
  - Wired multi-map PBR shading (`diffuse`, `bump`, `roughness`, `opacity`, `emissive`, `ao` on `uv2`) in `View3D` and added `RENDER` (`RENDER3D`, `RENDERIMAGE`) to export Hi-Res PNG captures (`HD`, `FullHD`, `QHD`, `4K`) from the active 3D viewport.
- **Expanded `.amsys` Parameter Kinds & 3D Reference Planes (`REFPLANE` / `RPLANE`):**
  - Expanded parameter kinds from 6 to 11 (`+ area`, `volume`, `material`, `choice` with enumerated options sampled in `FLEXTEST` and `<select>` dropdowns in **Parameters**, and `system-reference`).
  - Added `REFPLANE` (`RPLANE`) and `framework.reference_planes` history support for orthogonal origin datum planes (`Origins` -> `XY`, `XZ`, `YZ`) and parameter-driven offset planes shown live in the **Parameters** panel.
- **Sandboxed Web Worker Plugin Host (`PLUGINS`):** Wired `PLUGINS` to execute accepted `.js`/`.mjs` folder plugins inside isolated Web Workers (`usePluginHost`) with static security preflight (`auditPluginSource`) and hash-pinned first-read consent (`pluginConsentStore`).

### Changed

- Changed default object grip handle colours to complementary amber/yellow-orange (`#f59e0b` dark/oled, `#d97706` light) so grab points stand out clearly against Draft Purple accents and selections.
- **Graduated `SHARE` Live Collaboration (`draft.collab`):** Graduated `SHARE` and `UNSHARE` from preview to shipped across all build channels.
- **Expanded 3D Solid Filleting & Chamfering (`FILLETSOLID` / `CHAMFERSOLID`):** Extended mesh-backed solid beveling across lofts, sweeps, tapered and sheared extrusions, boolean results, chained fillets/chamfers, and closed imported meshes via spatial vertex welding and T-junction face splitting, with Ctrl+click single-edge selection in 3D.
- **DWG 2018, `.3dm` & IFC Round-Trip Fidelity:** Added DWG 2018 per-entity ACI/truecolor/`ByBlock`/lineweight and layer lineweight fidelity, `.3dm` exact rational NURBS elliptical arcs and degree-3 fit-point curves, and expanded IFC 2D profiles plus full 3D solid mesh import.
- **Command Register Rev 215:** Reached 417 commands, 799 aliases, 15 shipped panels, and 7,116 i18n keys (100% across all 8 locales).

### Fixed

- Resolved floating promise handlers across action buttons in **Collaboration** panel (`CollabPanel`).

### Removed

---

## 0.9.1 — 2026-12-16
### Added

- **Amalgative Server v0.2.1 collaboration (`DRAFTSPACE` / `SERVERAUTH`):**
  - Added `DRAFTSPACE` (`dspace`) to create or join project spaces, manage member invites (`view`/`edit`/`manage`), create and open drawing rooms, push/pull `VCOMPACT` checkpoints, and upload/download content-addressed XREF/asset blobs with `ETag` / `304` caching.
  - Added `SERVERAUTH` (`collabauth`) to sign in via Email OTP or OIDC SSO (`GET /auth/config`) and persist per-server `ams_...` tokens for vouched attribution in `SHARE`.
  - Wired `VCOMPACT` to persist checkpoints via `PUT /draft-spaces/:id/drawings/:drawingId/checkpoint` when compacting during an active Draft Space session.
  - Updated the WebSocket `hello` handshake to identify `product: "draft"` and `productSchemaVersion` and stop retrying on fatal server errors.
  - Added Amalgative Server v0.2.4 compatibility: Email OTP challenge normalization (`expiresInSec` + `expiresAt`), `SERVERAUTH` `Browser` (`/login?app_redirect=amalgative-draft://auth` handoff), `Sessions` (`GET /auth/sessions`), `SignOutOthers` (`POST /auth/logout-others`), and fast-reconnect handling for graceful server shutdown (`1001 server_shutdown`).

### Changed

### Fixed

### Removed

---

## 0.9.0 — 2026-12-15
### Added

- **Final 5 classic CAD commands (0 remaining in Command Register).** Added `AUDIT` (7-point drawing integrity check and atomic repair), `RECOVER` (lenient recovery of damaged `.amdr`, `.amsys`, `.bak`, `.dxf`, and `.dwg` files into a new unsaved tab), `DESIGNCENTER` (`ADCENTER`/`DC` browser to inspect and import blocks, layers, styles, materials, and layouts from open tabs or external files), `SPELL` (`SP` drawing-wide spell checker with Levenshtein suggestions and `ChangeAll`), and `TOLERANCE` (`TOL`/`GDT`/`FCF` ASME Y14.5 GD&T feature control frame blocks with DXF `%%v` codec).
- **3D PBR shading, auto-UVs, textures & `MATERIALPRESET`.** `View3D` Shaded mode now renders per-material PBR `MeshStandardMaterial` surfaces (base color, roughness, metalness, opacity, emissive, box-projection auto-UVs, deterministic procedural maps for wood/concrete/brick/brushed metal/checker, and image/URL texture loading with clipping plane inheritance). Added `MATERIALPRESET` (`MATPRESET`) with 7 one-click presets (`OakWood`, `Concrete`, `Brick`, `BrushedSteel`, `Copper`, `Glass`, `Checker`).
- **Gradient `HATCH` & `GRADIENT` (`GD`).** Added `HatchGradient` fills supporting `Linear`, `Cylinder`, `InvCylinder`, `Spherical`, `Hemispherical`, and `Curved` styles across the 2D canvas, Plot Preview canvas, clipped vector PDF plotting, `.amdr` round-trip, transforms (`ROTATE`/`MIRROR`), `HATCHEDIT`, and `SOLID` fallback in DXF export.

### Changed

- **Command Register Rev 210.** Reached 410 commands, 785 aliases, 6,864 catalog keys (100% overlay parity), and 0 absent commands.

### Fixed

### Removed

---

## 0.8.0 — 2026-12-15
### Added

- **3D PBR environment lighting, Perspective camera, live section clipping & material carry.** Added procedural IBL environment maps via `PMREMGenerator` for PBR 3D shading, toggleable Perspective projection with configurable FOV and live X/Y/Z/Offset/Flip section clipping planes inside `View3D`, `LIGHTING`, and persisted `NamedView` state, plus full material carry across `WBLOCK` and `COPYCLIP`/`PASTECLIP`.
- **AI Assistant cloud providers & per-drawing consent.** Added OpenAI (`gpt-5.2`) and Google Gemini (`gemini-2.5-pro`) cloud providers alongside Claude and local Ollama, a persisted local-first provider chooser (`Local` / `Claude` / `OpenAI` / `Gemini`), per-drawing `.amdr` cloud consent controls in the `Assistant` panel, and structured semantic drawing context summaries sent with questions.
- **Drafting ergonomics, live SubD cage grips & SVG text fidelity.** Added `OTRACK` (`F11`) single-ray and two-ray intersection snap tracking, `DYNINPUT` (`F12`) Dynamic Input cursor HUD, interactive 3D SubD control-cage vertex grips and crease highlights in `View3D`, and full rotation and `dominant-baseline` alignment fidelity when importing SVG `<text>` elements.
- **Web parity, PWA manifest & Chromium folder access.** Added Anthropic direct-browser CORS support for web AI queries, an installable PWA `manifest.webmanifest`, Chromium multi-format `EXPORT` save pickers (`File System Access API`), and persistent Chromium directory handles (`fsadir:`) for folder-based Plugins and XREFs.
- **Collaboration, version compaction & CAM follow-ons.** Added `VCOMPACT` (`COMPACTHISTORY`) snapshot compaction, incremental delta saves, collaborative ID-range request protocol (`idRange`), deterministic 2D sheet nesting via `NEST2D` (`SHEETNEST`), and CAM text-to-outline polyline conversion via `TXTOUTLINE` (`TEXTOUTLINE`, `TXTEXP`).

### Changed

- **`TRIM` cutting-edge-first flow & crossing selection.** `TRIM` now prompts to select cutting edges first (press Enter for all visible edges), supports empty-space click-drag crossing boxes and the unambiguous `C` (`Crossing`) shortcut, and carries matching Shift-to-Extend inversion.

### Fixed

- Resolved `View3D` lighting initialization order (`occlude`/`xray` TDZ before `applyLightingRig`), `DrawingView` Dynamic Input HUD `--bg-panel` theme token, `HELP` grouping for `version.*` commands, clean separation of system-prompt drawing context in Assistant requests, and pluralised i18n forms across CAM and version echoes.

### Removed

---

## 0.7.0 — 2026-12-15
### Added

- **Broad 3D, BIM & CAD format interoperability.** Added native zero-dependency import and export for ASCII/binary **PLY** (`PLYOUT` / `PLY`), binary **glTF 2.0 / GLB** (`GLBOUT` / `GLTFOUT` / `GLB`), **IGES 5.3** curves/B-splines/NURBS surfaces (`IGESOUT` / `IGES` / `IGS`), and OPC/ZIP **3MF** manufacturing models (`3MFOUT` / `3MF`), plus **DWF / DWFx** (`*.fpage` / `*.w2d`) import — all integrated into `IMPORT`, `IMPORTINTO`, `EXPORT`, `SAVEAS`, `IDENTIFY`, and `XREF`.
- **Direct PDF vector import, IFC spatial browser & ACIS SAT export.** Added `PDFIMPORT` (`PDFIN`) to extract editable PDF vector geometry directly into drawings, `IFCBROWSER` (`IFCINFO`, `BIMPROPS`) to browse IFC spatial hierarchies and Pset properties, and ACIS SAT 700 manifold B-rep export (`SATOUT` / `SAT`, plus optional R2000 DXF `3DSOLID` export).
- **Advanced 3D solid, NURBS, SubD & associative drawing views.** Added thin-wall `SHELL` (`SOLIDSHELL`), pull-axis `DRAFTFACE` (`TAPERFACE`), guide-curve and centerline `SURFLOFTGUIDE` (`LOFTGUIDE`), true G2 curvature-continuous `SURFBLEND`, Catmull-Clark SubD modeling & NURBS conversion (`SUBDBOX`, `SUBDEDIT`, `SUBDTONURBS`), parametric `FEATURETREE` dependency regeneration, and live associative orthographic/section/detail 2D views (`VIEWBASE`, `SECTIONVIEW`, `DETAILVIEW`) with curved HLR circle/arc reconstruction.
- **Drafting, formula tables, BOM & sheet production.** Added classic explicit `Cutting` / `Boundary` edge selection in `TRIM` / `EXTEND` and `EXTEND` `Fence` mode, live spreadsheet formulas in Tables (`SUM`, `AVERAGE`/`AVG`, `COUNT`, `MIN`, `MAX`, `ROUND`), block/attribute `BOMSCHEDULE`, RFC 4180 `TABLECSV` import/export, `MLEADERSTYLE` presets & leader overrides, and `SHEETSET` multi-sheet numbering, cross-sheet title-block/field sync, and Sheet Index tables.
- **Realistic 3D PBR lighting & plugin security audit.** Added physically based `MeshStandardMaterial` shading, hemisphere/sun/fill lighting, real-time shadows, tone-mapping exposure, and `Draft` / `Studio` / `Daylight` / `Warm` / `Night` presets via `LIGHTING` (`SUN`, `RENDERENV`) and `View → 3D Lighting…`; hardened the plugin sandbox (`BroadcastChannel`, `WebTransport`, `RTCPeerConnection`, `RTCDataChannel`) and added declarative `plugin.json` manifest validation + static source preflight auditing.

### Changed

### Fixed

### Removed

---

## 0.6.14 — 2026-12-15
### Added

**Multi-format external references (XREFs).** `XREF` Attach, Overlay, Reload, `XCLIP`, and `VISRETAIN` now accept `.dwg`, `.dxf`, `.3dm`, `.ai`, `.svg`, `.ifc`, `.step`/`.stp`, `.stl`, and `.obj` alongside native `.amdr` files, with an updated reference file picker offering an all-supported filter and per-format rows.

### Changed

**Architectural default length format for new drawings.** New blank drawings created from the Start Screen, `File → New…`, or `NEW` now default to Architectural format (inches), while choosing a metric base unit (`mm`, `cm`, `m`) in the New File dialog automatically switches the length format to Decimal.

### Fixed

### Removed

---

## 0.6.13 — 2026-12-15
### Added

**Ribbon overflow bring-forward & pinning.** Added persisted ordering for ribbon categories and individual tools (`Bring <tool> forward` / `Send <tool> back`, `Bring the <panel> panel forward` / `Send the <panel> panel back`, `Reset ribbon order` on right-click, plus a one-click `⇤` promote button beside overflowed panel titles inside `»`). Promoted tools sit in a compact front `Pinned` panel without duplicating buttons in their original group.

**Image underlays.** `UNDERLAY` now accepts raster images (`PNG`, `JPG`, `JPEG`, `WebP`, `GIF`, `BMP`) alongside `PDF` files across desktop and web, skipping the page prompt, opening directly into the underlay fade/clip/mirror/plot pipeline, and appearing in the `Underlays` panel.

### Changed

**Draft purple default accent.** Switched the default theme accent, selection, and grip colors across the `dark`, `oled` (`#a78bfa`), and `light` (`#7c3aed`) presets from blue to WCAG AA-compliant Draft purple.

### Fixed

**Full-width wrapping ribbon overflow (`»`).** Fixed top- and bottom-docked `»` overflow flyouts extending past the left edge of the window; overflow flyouts now span the full window width, wrap both panels and wide button groups (such as `Surfaces`) across rows, and scroll vertically within viewport bounds so every button remains accessible.

### Removed

---

## 0.6.12 — 2026-12-15
### Added

**2D geometric & dimensional constraint solver and parametric blocks.** Added `GEOCONSTRAINT`, `DIMCONSTRAINT`, `AUTOCONSTRAIN`, and 11 one-click constraint ribbon/toolbar buttons with live constrained grip dragging, automatic constraint pruning on erase, a `2D Constraints` section in the `Parameters` panel, and parametric block/component integration (`BLOCK`, `BEDIT`, `COMPPARAM`, `COMPEDIT`, `COMPSTATE`).

**Freeform NURBS surface modeling & B-rep editing.** Added 17 NURBS surface commands (`SURFEXTRUDE`, `SURFREVOLVE`, `SURFSWEEP`, `SURFLOFT`, `SURFPATCH`, `SURFNETWORK`, `SURFBLEND`, `SURFOFFSET`, `THICKEN`, `SURFSCULPT`, `SURFINTERSECT`, `SURFTRIM`, `SURFSPLIT`, `SURFCVEDIT`, `SURFREBUILD`, `SURFEXTRACTISO`, `SURFUNTRIM`), direct 3D CV grip editing, read-only NURBS surface properties, and NURBS surface nodes plus 3D solid nodes and `PARAM Edit` in the Node Graph.

**Full B-rep STEP export.** `STEPOUT` now exports exact NURBS B-rep surfaces and solids alongside analytic geometry.

**Ribbon button names toggle, scrollable menus & Intel macOS builds.** Added a persisted `Button names` (`On` / `Off`) toggle to the ribbon right-click menu, viewport-clamped scrollable dropdown and submenu lists, and automated Intel (`x64`) macOS release builds alongside Apple Silicon (`aarch64`).

### Changed

**Organized modeling menus, ribbon & toolbars.** Grouped all 17 NURBS surface commands into a dedicated `Surfaces` section across `Commands -> Model`, the `Model` ribbon tab, and the `Model` toolbar; added `Constraints` to the `Modify` toolbar; moved `Toolbars` to the top of the `Window` dropdown; and locked ribbon button label height to a static two-line box so switching tabs never shifts the canvas.

### Fixed

**3D modeling, Node Graph & UI fixes.** Fixed `3DMOUT` (`rhino3dm` ES module loading), enabled `3DROTATE` and 3D gizmo anchors on smooth `FILLETSOLID` solids, added 3D interior picking for `SOURCE`, fixed `NODEADD` and Node Graph palette buttons for camelCase node types (`surfExtrude`, `surfLoft`, `solidMove`, `collectCurves`, etc.), updated `SURFTRIM` and `SURFSPLIT` to replace the source surface in place without overlapping z-fighting, wrapped long command prompts (`NODEADD`) cleanly inside the command bar, focused `Create` by default in the New File dialog, and hoisted `2D Constraints` above the compact `NEWSYSTEM` notice in the `Parameters` panel.

### Removed

---

## 0.6.11 — 2026-12-13
### Added

### Changed

### Fixed

**macOS build of the post-update relauncher.** Fixed a missing `tauri::Manager` trait import in the macOS-only LaunchServices relaunch path so Apple Silicon builds compile and publish through GitHub Actions.

### Removed

---

## 0.6.10 — 2026-12-13
### Added

### Changed

**Automated unsigned macOS releases on GitHub.** Apple Silicon macOS `.dmg` installers and in-app updater packages now build and publish directly through GitHub Actions alongside Linux and Windows (signed macOS builds are distributed separately via the Mac App Store).

### Fixed

### Removed

---

## 0.6.9 — 2026-12-13
### Added

**Load font files in any web browser.** The Properties bar font menu now offers *Load font file…* on `draft.amalgative.com` so Firefox, Safari, Chrome, and Edge users can load local `.ttf`, `.otf`, `.woff`, or `.woff2` fonts directly, and uploaded `.ttf`/`.otf` fonts embed automatically when exporting PDFs.

### Changed

**Further startup bundle slimming.** PDF underlay extraction and STL/OBJ mesh exporters now load on demand instead of at startup.

### Fixed

### Removed

---

## 0.6.8 — 2026-12-13
### Added

**Load system fonts in Chrome and Edge on the web.** The Properties bar font menu now offers *Load system fonts…* on supported Chromium browsers so you can use your locally installed fonts on `draft.amalgative.com` after granting permission.

**Linux AppStream desktop metadata.** Linux packages now ship AppStream metainfo so software centers display Draft's description, license, and supported file types.

### Changed

**Faster startup and lighter web load.** Languages, PDF/CAD import and export engines, and heavy dialogs now load on demand, shrinking the initial JavaScript download by over 60% (from 7.8 MB to 3.0 MB).

### Fixed

**macOS blank white screen after an in-app update.** Disabled WebView caching of bundled app assets, switched macOS post-update restart to relaunch the `.app` bundle cleanly via LaunchServices (`open -n`) after exit, and added a startup error screen with a Reload button so a boot failure never leaves an empty white window.

### Removed

---

## 0.6.7 — 2026-12-13
### Added

### Changed

### Fixed

**Installer and update feed fixes.** Fixed Windows installer packaging line endings, Linux AppImage permission packaging, and updated the GitHub Releases update feed paths for the public release.

### Removed

---

## 0.6.6 — 2026-12-12
### Added

**Choose the theme.** Dark (as before), Light, OLED (true black) or System, which
follows your desktop's light or dark setting and changes with it. Pick it in
Settings › Interface › Theme or type THEME. The drawing itself stays dark in every
theme. Several places that were hard to read in Light — the command line's
keywords and numbers, the About box, the shortcut names in menus, the status bar's
zoom, and the 3D view's preset buttons — now read clearly in every theme.

**Put the activity bar where you want it.** The rail of panel buttons can sit on
the left (as before) or the right of the window, or as a row in the middle of the
menu bar (top) or the status bar (bottom). Choose it from the rail's right-click
menu (Position), Settings › Interface, or by typing ACTIVITYBAR and then Left,
Right, Top or Bottom. When the window is too narrow for the whole row, the
buttons that don't fit move behind a » at its end. With the menu bar hidden, a
top rail keeps a thin bar of its own.

**Show each toolbar's name.** A new Toolbar names switch — in any toolbar's
right-click menu and in Settings › Interface — shows each docked toolbar's name
next to its grip: beside it along the top or bottom, under it down a side. Down
a side the name shows once the toolbar has enough columns for the whole name
(it never wraps or squeezes); hover the grip to see the name any time. Floating
toolbars already show their names in their title strip.

**One size for all toolbar icons.** Changing the icon size on any toolbar —
from its right-click menu, a floating group's menu, Shift-dragging its edge, or
the new Toolbar icon size setting in Settings › Interface — now changes every
toolbar at once, docked or floating. If your toolbars had different sizes, they
all take the largest of the ones you had showing. The ribbon and the properties
bar keep their own sizes.

**Right-click the panels.** Right-click a panel's tab, the empty part of a row
of panel tabs, or anywhere in a panel, and you get one menu: whatever that spot
already offered comes first, unchanged (a layer's own menu on a layer, the
panel's commands on its tab), then the panel's rows — Close, Close the others in
its group, Close the whole group, move it Left, Right, Bottom or Floating (the
current place is lit), Return to its default place — then every panel, Closed or
Open, and Reset Workspace. A text box keeps its own
Cut / Copy / Paste menu.

**Right-click anywhere in a floating window.** Empty space anywhere in the node
graph window, the Publish window or the corner 3D view now opens the window's
menu, as its title strip does. Where something inside already had a right-click
menu of its own, that menu keeps its items and gains the window's after them.

**Toolbars follow their neighbours.** Set the number of rows (or columns, down
a side) on one docked toolbar and every toolbar docked to the same edge changes
with it; Settings › Interface now has one Rows/Columns setting per edge. A
toolbar you move to another edge takes that edge's rows. Turn a toolbar on from
another toolbar's right-click menu and it appears right beside that one —
docked next to it, or inside its floating group. Drag a floating toolbar onto
another floating toolbar to join them into one floating group with one title
strip: they move together and share their rows, and a marker shows where it
will go. Pull one back out by its own grip, or close the whole group with the ×.
Toolbars also come in two larger sizes, X-Large and XX-Large. The grips at the
start of the ribbon, the properties bar and the toolbars now line up exactly.

**Right-click the activity bar and the floating windows.** The rail of panel
buttons now has a right-click menu of its own: turn the rail off, or choose
where it sits. Right-click a panel's button to open or close that
panel from the same menu; the node graph's button also offers its floating
window there, as before. The floating windows — the node graph window, Publish,
and the corner 3D view — have a menu on their title strip: move the contents
somewhere else (the node graph into this pane or the docked panel; the 3D view
into this pane), reset the window's position and size, or close it. Each of
these menus offers only its own surface's options; the toolbars are turned on
and off from the toolbars, the ribbon and the properties bar. Right-clicking inside a window still gives that window's
own menu.

**Toolbars can float.** Drag a toolbar's grip and let go over the drawing,
away from the window's edges, and it becomes a small floating palette right
there — or right-click it and choose Dock ▸ **Floating**, or pick Floating as
its position in Settings › Interface. Drag the palette's title strip to move it;
drag it to an edge of the window to dock it again, where the marker shows.
The × on the strip turns that toolbar off. Several can float at once, and
clicking one brings it to the front. Floating toolbars stay over the drawing —
never over the ribbon, the properties bar or the command line — keep their
rows and size, and stay on screen when the window gets smaller. Press Escape
during a drag to cancel. The ribbon and the properties bar still always dock.

**Toolbars sit side by side, and can be several rows deep.** Toolbars docked to
the same edge now share one strip — side by side along the top or bottom, one
above another down a side — and move to a second strip only when they do not
fit. Drag a toolbar's grip along its edge, or onto another one, to drop it
exactly where you want among the others; a marker shows where it will land.
Each toolbar can lay its buttons out in 1 to 4 rows (or columns, down a side):
right-click it and choose Rows or Columns, set it in Settings › Interface, or
drag the toolbar's edge that faces the drawing — hold Shift while dragging to
change its size instead, as on the ribbon.

**Ask the Assistant from the command line: start the line with a backtick.**
Type `` ` `` followed by your question — `` `how do I hatch this? `` — and press
Enter. The Assistant panel opens and the question is asked exactly as if you
had typed it into the panel: the same model, the same per-drawing permission,
and nothing in your drawing changes until you choose Keep. A backtick on its
own opens the panel and puts the cursor in its question box. If the Assistant
cannot answer yet (no model running, no key, no permission), the command line
says why — the same lines `ASSISTANT` gives — and your question waits in the
panel's box, so it is not lost. The panel now lists what you have asked about
the drawing. The backtick works at the `Command:` prompt; while a command is
asking you something, a backtick is just a character for it. Up recalls the
line like any other, and `HELP` mentions it. On keyboards where the backtick is
a dead key, press it and then Space.

**A toolbar for every ribbon tab, each where you want it.** Besides Draw and
Modify there are now Annotate (dimensions), Structure (layers and groups) and
Model (primitives, solids from profiles, booleans) toolbars. Turn each on or off
on its own from Window ▸ Toolbars, by right-clicking any toolbar, the ribbon or
the properties bar, in Settings › Interface, or with `TOOLBAR Annotate` (then ON
or OFf; `TOOLBAR 1` and `0` still show and hide them all). Dock each to its own
edge by dragging its grip, or from its right-click menu or Settings, and make
each Small, Medium or Large. Several on one edge stack; the drawing area shrinks
to make room. If you had the toolbars on before, Draw and Modify are still there.

**Move the ribbon and the properties bar by dragging, and size them.** Each
bar has a dotted grip at its start: drag it to an edge of the window — the
edge it will dock to lights up — and let go to dock the bar there (let go in
the middle, or press Escape, and nothing moves; bars never float). The
properties bar now comes in **Small**, **Medium** and **Large**: drag its edge
that faces the drawing, or choose from its new right-click menu, Settings ›
Interface or PROPBARSIZE. The ribbon's icon size follows the same drag with
Shift held. **Right-click the properties bar** for its Dock, Size and Show all
choices and an on/off for each of its groups.

**A dimension has grips for each of its parts.** Select a linear or aligned
dimension and it shows five grips: the two points it measures, the two ends of
the dimension line, and the text. Drag either end of the line to move the line
nearer or further (the other end comes with it); drag the text along the line
to slide it, or off the line to take the line with it, and past an extension
line the dimension line is drawn out to reach it. Angular dimensions grip their
two legs, vertex, arc and text; radius and diameter dimensions the arrowhead on
the curve and the text; ordinate dimensions the feature, the leader end and the
text. A moved label stays where you put it when the dimension is moved, rotated
or scaled, and is kept in a DXF or DWG file.

**Your own precision for new drawings.** Settings › Drawing › New drawings (or
UNITS, NewDefaults) sets how precise each kind of NEW drawing starts:
millimetre, centimetre and metre drawings start at 0, 1 and 3 decimal places
(a 1200 mm dimension reads 1200, not 1200.0000), architectural and fractional
drawings at the smallest fraction you choose (1/2 down to 1/128; 1/16 as
before), engineering and decimal-inch drawings at the decimal places you choose
(4 as before). Drawings you already have, and templates, keep their own.

**Dimensions in millimetres, centimetres or metres.** In a metric drawing, a
dimension style can now print its lengths in a unit of its own: a 1200 mm
length reads 120 in centimetres or 1.2 in metres. Choose it with DIMSTYLE
(Units), with the dropdown beside the dimension style on the properties bar (for
selected dimensions), or in the Properties palette. The default is the drawing's
own unit, so existing drawings do not change. No unit symbol is added: put
" cm" in the style's suffix if you want one. DXF and DWG files keep the choice.

**Dimensions without zero feet.** In a feet-and-inches drawing, a dimension
style can now show a length under a foot as `6"` instead of `0'-6"`: switch off
"Zero feet" on the properties bar (for selected dimensions), in the Properties
palette, or answer No in DIMSTYLE (Units). On is the default, as before. The
feet-and-inches dimension styles in drawings from other CAD programs usually
hide zero feet; they now open that way instead of reporting a lost setting.

**Dimensions in inches only.** In a feet-and-inches drawing, a dimension style
can now print its lengths as feet and inches (`5'-6 1/2"`, as before) or inches
only (`66 1/2"`). Choose it with DIMSTYLE (Units), or for selected dimensions
with the new dropdown beside the dimension style on the properties bar, or in the
Properties palette. It is offered only in architectural and engineering
drawings. DXF and DWG files keep it both ways: the inch styles in drawings from
other CAD programs now open as inches only instead of being reported as a lost
setting.

**CHAMFERSOLID bevels round edges.** The rims of cylinders, cones and revolved
solids can now be chamfered: click anywhere on a rim, choose the cap or the side as
the base surface, and Loop takes the whole rim. The chamfer follows its source like
any other (change the cylinder's height or radius and it is remade), survives
MIRROR and reopening, and a revolution's inside rim is refused with a sentence. Draft
is open source from this release, and so is the geometry kernel it uses: this is
the kernel's first new ability to reach Draft through its public release.

**Opening a DXF or DWG keeps its dimension styles.** Until now every imported
dimension took Draft's default style, whatever the file said. Each dimension
style in the file now comes in as a Draft dimension style — its sizes (times
its overall scale), arrowheads, text placement and direction, colours,
lineweights, decimal places, prefix and suffix, and fit — and each dimension
uses its own style, keeping the changes the file made to that style for that
dimension alone. A style's own settings for one kind of dimension (radius,
angular and so on) come in as that kind's settings. What Draft's styles cannot
hold, such as tolerances, alternate units, boxed text or a different arrow at
each end, is listed in one sentence when the file opens, naming each setting
and how many styles and dimensions used it. If your drawing already has a
style of the same name, yours is kept and its dimensions use it, and you are
told when the two differ; the one exception is a `Standard` style still exactly
as Draft ships it and used by nothing, such as the one in IMPORT's new tab,
which the file's replaces. Leaders take their file's dimension style too, and
a DXF multileader keeps its own arrowhead, line colour, lineweight and note
colour (a DWG multileader still takes these from its style). DWG files from
2000 to 2018 are read.

**Opening a DXF or DWG keeps its text styles.** Each text style in the file
comes in with its height, width, slant and font, and texts, notes, attribute
definitions and dimension styles keep naming it. A font Draft cannot draw, such
as a CAD shape font (`.shx`), is drawn in the nearest kind of face — plain,
serif or fixed-width — and the open says which fonts were replaced and how
often. Text set vertical, backwards or upside down, and an Asian big font, are
listed as not kept. A style your drawing already has by that name is kept, as
with dimension styles.

**Opening a DWG keeps angular, radius, diameter and ordinate dimensions.**
Until now only linear and aligned dimensions came in from a DWG; the others
were left out and listed in the open's report. They now come in as dimensions
you can edit, exactly as the same drawing saved as DXF does. ⚠ No DWG with an
angular dimension made by another program has been tried yet: if one imports
wrongly, please send the file.

**A filleted or chamfered solid follows the solid it was made from.**
FILLETSOLID and CHAMFERSOLID keep the solid they started from, and SOURCE opens
it for editing, but until now an edit made there changed nothing you could see.
Now the fillet or chamfer is made again on the edited solid, with the same
radius or distances on the same edges; one you moved or turned on its own stays
where you put it. When the radius or distances no longer fit, or the edit added
or removed a side so that Draft cannot be sure which edges you chose, the last
shape is kept and SOURCECLOSE says which happened. One edit it cannot tell
apart: adding a side in one place and removing one somewhere else can move a
chamfer to another edge. A chamfer saved by an earlier build keeps its shape
until you chamfer it again, and SOURCE says so. MIRROR keeps a chamfer on the
same edges of the mirrored solid.

**Double-clicking a drawing opens it.** Opening a file from the file manager,
Open With, or `amalgative-draft plan.amdr` on the command line now opens the
file: a `.amdr` drawing or `.amsys` system definition in its own tab, a `.amdt`
template as a new drawing started from it, and a DWG, DXF or any other format
Draft reads as IMPORT does, in a new tab. Several files open one after another.
A file Draft does not read is refused on the command line with a sentence. If
Draft is already running, the file opens in that window instead of starting a
second Draft. Until now Open With started an empty Draft. (macOS and Windows use
the same route for the files their file associations hand over.)

**The Sheet panel's Add… list pictures each arrangement.** Beside the words
for each of the ten choices is a small drawing of the sheet with the windows
that choice makes, laid out on the sheet's own paper and margins, so a tall
sheet shows tall windows. The drawing comes from the same layout MVIEW uses
to place the windows, so it always matches what the choice makes. Typing a
letter no longer jumps to an item in this list.

**BOX, CYLINDER and CONE take the other ways of describing them.** At BOX's
first prompt, `Center` makes the point the middle of the box, so half of it
lies below the construction plane, and the corner you give next is one corner
of its footprint; the height you give is the whole height. At the second
prompt, `Cube` asks for one length and makes every side that length, and
`Length` asks for the length along the UCS's X, the width along its Y, and
then the height. At CYLINDER's and CONE's first prompt, `3P` and `2P` describe
the base circle by three points on it or by the two ends of a diameter, as
CIRCLE does. `Ttr` makes it tangent to two lines, arcs or circles at a radius
you give, previewed as you move the cursor. Outside BOX's `Center` the base still sits on the construction plane,
and a zero length or a Ttr radius with no tangent circle is refused with a
reason.

**WEDGE takes BOX's `Center`, `Cube` and `Length`**, and slopes down from the
first corner as before: about a `Center` it slopes down towards the corner you
give. **CIRCLE takes `Ttr`** at its first prompt, beside `2Point` and `3Point`:
pick two lines, arcs or circles and give a radius, and the circle of that radius
tangent to both is drawn on the side you picked, previewed as you move the
cursor.

**Help ▸ Open an Issue on GitHub…** opens a new issue on Draft's public GitHub
repository in your browser, with Draft's version and platform already filled
in, the same as the button in Help ▸ About. It sits after Report an Issue… and
Request a Feature…, which still send private email. GitHub issues are public,
so keep project names, schedules and drawings to email. Typed: `GITHUB`.

**The ribbon's size and position are on the ribbon.** Right-click anywhere on
the ribbon (a button, a panel, the empty strip or the tab row) and the menu now
offers **Icon size** (Small, Medium, Large) and **Dock** (Top, Bottom, Left,
Right), with the current choice lit. Settings ▸ Interface ▸ Ribbon shows the
same choices side by side instead of in dropdowns. Typed: `RIBBONICONS` and
`RIBBONDOCK`, as before.

**Stack more buttons in a side-docked ribbon, as some 3D modellers do.** Docked
left or right, the ribbon has a handle on the edge facing the drawing. Drag it
toward the drawing to add a column of buttons, or back to remove one. It snaps
to whole columns, and panels that went into the `»` come back out as the ribbon
widens. **Double-click the handle** (or choose *Fit every panel* from the
right-click menu) to pick the narrowest width that shows every panel. The same
handle works docked top or bottom, where it adds **rows**. The width is
remembered for each side separately. The drawing always keeps at least 320 × 200
px: a ribbon widened on a big screen is narrower on a small one and returns to
its full width on the big screen. With the keyboard, focus the handle and use
the arrow keys; Enter fits.

**A minimised ribbon stays minimised.** Collapsing the ribbon to its tabs (the
arrow at the end of the tab row, clicking the open tab, or *Collapse ribbon* on
the right-click menu) is now remembered between sessions.

**The properties bar is a quick bar now — two rows that follow what you are
doing.** The bar under the menu starts COLLAPSED to the four things you always
want to see: the current **layer**, **text style**, **plot style** and
**hatch pattern**. Its second row fills in with what the moment needs:
- **Start a command** and its settings appear: TEXT shows font, height,
  justification, B / I / U and Single line; a dimension command shows the
  dimension style and its text settings; HATCH shows the hatch scale and
  islands; LINE, CIRCLE and the other drawing commands show colour, linetype
  and lineweight.
- **Select something** and the controls for it appear: colour, linetype and
  lineweight for anything, plus the text block for a text, the dimension
  block for a dimension, and the hatch controls for a hatch.
- **Select hatches and the hatch controls change them**: pick a pattern from
  the pictures, a scale or an island mode and every selected hatch takes it,
  one Undo per change. With nothing selected they set the next hatch, as
  before.
- **The bar is always two rows tall**, so the drawing never jumps when a
  command starts or a selection changes. When the second row has more than
  fits the window, the rest is behind a **»** button at its end.
- **Show all** (the switch at the right of the first row) keeps every control
  on the bar whatever you are doing. It is remembered.
- The second row's group names (**Object**, **Text**, **Dimension**, **Hatch
  options**) still collapse their group when clicked, which makes room for
  what was behind **»**. The first row never collapses — the layer is always
  in view.
- While TEXT is asking for its first point, flipping **Single line** switches
  the text you are placing, not just the next one.
- Docked left or right, the bar is one column as before: the four always-on
  settings first, then the rest.

**A current plot style.** The new **Plot style** dropdown on the bar sets the
plot style new objects are drawn with (the conventional CPLOTSTYLE), or, with
something selected, changes theirs. It lists the styles in your drawing's
plot style tables; with none it is greyed out and tells you how to make one
(`PLOTSTYLE` New, then Style). ByLayer, the default, changes nothing about
how anything plots. It is saved with the drawing. Typed: **`CPLOTSTYLE`**
(Structure ▸ Appearance) asks for a style name or ByLayer, and refuses a name
none of your tables holds.

**The plot preview is live, exact and big.** The picture in the Plot dialog —
from a sheet and from model space — now redraws by itself as you change any
setting: paper, scale, offset, ink, lineweights, margins, pen table, stamp,
window, or the drawing underneath. There is no refresh step. It is **the plot
file itself**: the same PDF that the PDF… button saves and Print sends to the
printer, drawn on screen, so grey and black-and-white ink, lineweights off, the
margins and the pen table look exactly as they will print. While a change is
being worked out you see a quick drawing first and the bar says *Updating the
preview…*; once the plot file is on screen it says so. The dialog is larger,
the wheel zooms about the cursor, **Actual size** shows the paper at its
printed size (the bar says how big the picture is, as a percentage of the
print), and zooming in redraws sharp rather than blowing up a picture. Turn on
**Large preview** to give the picture the whole window; your settings are still
there when you turn it off.

**Plot from model space.** PLOT now does what you mean in model space: it plots
the model, from its own version of the dialog (no sheet to pick). Choose what to
plot:
- **Window** — pick two corners on the drawing (the dialog steps aside while you
  do). The window is kept **in the drawing**, so **Last window** plots it again
  next time, even after you save and reopen.
- **Extents** — everything that will plot.
- **Display** — what the 2D view shows.
- **Current viewport** — the pane you last clicked in.
- In the four-panel view (`VPORTS 4`), **One pane**, or **All four** on one
  page, laid out as on screen.

Plot onto any paper, **fitted** or at a **scale** you pick or type (`1:48`,
`1/4"=1'-0"`). A fitted plot tells you the exact scale it came out at, before
anything is written. Only what you can see plots: layers that are off, frozen
or set not to plot stay off the paper. The plot presets, Default included, work
here too — ink (colour, grey or black and white), lineweights on or off, pen
table, margins, printer, copies and tray — and you can save new ones from here.
A scale too big for the paper is refused with both sizes rather than cropped.
Typed: `PLOT` in model space asks `Window/Last/Extents/Display/View/All4/Pane`,
the paper, the scale and the ink. PLOT on a sheet is unchanged.

**PAGESETUP Apply** puts the sheet you are on under a named plot preset (or
`None`), as the Sheet panel's preset row does — one Undo takes it back.

**The 2D pane can be the active viewport.** In the four-panel view (or with
the corner 3D view open), clicking the 2D pane now gives it the blue
active-viewport border, as clicking a 3D pane always has. The framed pane is
the one VIEW Save records and the one a model plot's "Current viewport"
prints, so there is no longer a hidden choice between them.

**All four prints as your panes are split.** If you have dragged the
four-panel view's dividers, PLOT's "All four panes" lays the page out the same
way, rather than in equal quarters.

**Plot presets read correctly in model space.** A preset is described as what
it does there — "Onto ARCH-B, at the scale chosen here" — rather than in
terms of resizing a sheet.

**PUBLISH — batch plotting from saved lists.** File ▸ Publish… (or type
`PUBLISH`) opens a window where you build a list of sheets to issue together,
from this drawing and from other drawings, without opening them:
- A dropdown at the top holds your publish lists. New, Open…, Save, Save As…
  and Delete work on the list; a list is its own small file (`.amdpub`) that
  you can reopen, copy to the next job, or hand to a colleague. Drawings in it
  are remembered relative to the list file, so moving the whole project folder
  keeps it working.
- Each sheet is a row with an on/off toggle, the drawing it comes from, and the
  plot setup it will use. Move rows up or down to set the order; remove the
  ones you do not want.
- **Settings:** each sheet plots under its own setup (its own settings, its
  preset, or the drawing's default), or choose one preset for every sheet. When
  two drawings in the list have a preset of the same name, each is offered
  separately with the drawing it comes from.
- **Output:** one combined PDF, one PDF per sheet (named after the sheet), or a
  printer (with copies and tray). A combined PDF keeps the list's order across
  drawings. In the web version, Printer opens the browser's own print dialog on
  the combined PDF, and the printer, copies and tray are chosen there.
- **Saved files are what publish.** A drawing that is open with unsaved changes
  is published as it was last saved; its rows say so before you publish, and
  the report says the changes were not included. Save first to include them.
- A drawing or sheet the list cannot find is shown in red before you publish.
  When you publish, every sheet that could not be plotted is named with the
  reason, and the rest still go out.

Typing `PUBLISH` in a script or macro asks for a list file instead of opening
the window, and publishes it as saved.

**A Sheet panel for paper space.** Choose a sheet tab and the Sheet panel opens
beside the drawing; go back to model space and it gets out of the way. Close it
on a sheet and it stays closed until you open it again (Window ▸ Sheet, the rail,
or `SHEETPANEL`). It has three parts:
- **Viewports** — every window on the sheet, with its scale, lock and on/off.
  Add one window that fills the sheet, or two, three or four in the conventional
  arrangements. Pick a scale from the standard list (architectural first on an
  inch drawing, metric first on a metric one) or type your own; set the view
  (Plan, Front, SW…, or a named view); clip, unclip or delete. Clicking a row
  selects that viewport in the drawing, and selecting one in the drawing marks
  its row.
- **Layers** for the chosen viewport — freeze a layer in that window only, or
  give it its own colour or lineweight there; a button puts the window back to
  the drawing's layers. You no longer have to double-click into the viewport
  first.
- **Print setup** for the sheet — its plot preset, ink (colour, grey or black
  and white), lineweights on or off, margins, paper size, orientation and pen
  table (the same three pen-table choices as the PLOT dialog), with PLOT one
  click away. A sheet naming no preset shows the drawing's
  default by name; changing ink, lineweights or margins here makes them the
  sheet's own, and the preset row says so.

Everything the panel does is the same command you could type (MVIEW, VPSCALE,
VPLOCK, VPLAYER, VPCLIP, VPVIEW, PAGESETUP, PLOTSTYLE) — choosing a preset is
the PLOT dialog's own apply step — so Undo takes each change back in one step.

**MVIEW Fit, 2, 3 and 4.** MVIEW now offers the conventional presets: `Fit`
makes one window filling the sheet; `2`, `3` and `4` make two, three or four
windows in the arrangement you choose (Horizontal, Vertical, and for three,
which side the large one is on), over the sheet inside its margins or an area
you pick. Each window is fitted to the drawing, and the whole set is one Undo.

**Viewports have Properties.** Select a viewport and Properties shows its scale,
lock, on/off, centre and size, and you can change them there. Moving or resizing
a clipped viewport moves or stretches its clipping shape with it.

**VPLAYER Color takes `ByLayer`** to take a viewport's colour override off a
layer — the only way to clear it on a layer whose own colour is not a plain
colour value (layer 0 among them).
**Plot presets, with a Default.** A page setup is now a full plot preset: as
well as paper, scale and area it remembers the ink, whether lineweights plot,
the printer, copies, paper tray, the sheet's margins and its pen table. Mark one
**Default** ("Make this the default" in the PLOT dialog, or PAGESETUP Default):
a new sheet starts from it, and PLOT opens on it. The first preset you save
becomes the default.
- **Colour, Grey or Monochrome.** The monochrome switch became a three-way
  choice. Grey plots every colour as its own shade of grey, so a red line and a
  blue line still look different on paper; printing in grey also asks the
  printer for greyscale. PLOT at the command line takes Gray too.
- **Lineweights on or off.** Off plots every line at the thinnest weight
  (0.09 mm), whatever its layer or pen table says.
- **Margins.** A sheet can keep a non-printing border, shown on the sheet as a
  dashed frame. Anything past it is cut at the border, and PLOT says how many
  objects reach past it. Set them in the Sheet panel or with PAGESETUP Margins
  (one size, or top,right,bottom,left).
- PAGESETUP Ink and Lineweights set those answers for the current sheet from
  the command line; U undoes each.

**Colour pen tables (.ctb).** Beside named plot style tables, a table can now
map each colour of the standard CAD colour index to a pen: plotted colour,
screening and lineweight. PLOTSTYLE Color makes one (empty, or every pen black),
Pen edits a colour's pen, and Import / Export read and write .ctb files in the
conventional CAD format. What a .ctb holds that Draft cannot plot — the
conventional numbered linetypes, virtual pens, dithering —
is listed when you import it. PLOTSTYLE Default sets a drawing-wide pen table
that every sheet plots through unless it names its own; PLOTSTYLE Set None makes
one sheet plot as drawn regardless, and Set Inherit hands it back to the default.
The PLOT dialog's pen-table list offers the same two: **Plot as drawn (no
table)** and **Follow the drawing's default**, where it had one "None". A preset
saved from a sheet with no pen table remembers "no table", so applying it to
another sheet takes that sheet's table off (one U puts it back).
- Files: everything here is saved in the drawing. 0.6.5 opens such a file; it
  plots a grey preset in black, ignores lineweights-off, margins and the default
  pen table, says it dropped any colour pen table, and forgets all of these if
  it saves the file.

**Surfaces can be turned in 3D.** A surface — an open sheet imported from STEP,
3DM, DWG or DXF — can now be rotated about any axis and stays where you put it.
ROTATE on a tilted UCS, ROTATE3D, 3DROTATE, ALIGN and the 3D gizmo all turn a
surface out of the plan, and MIRROR reflects one in any plane, exactly as they
do a solid. Before this a surface could only face a direction in plan: ROTATE on
a tilted UCS turned its outline flat on the plan instead, and ROTATE3D, ALIGN and
3DROTATE refused it as "2D geometry".
- A surface's height (set by 3DMOVE, or the Elevation property) is now honoured
  everywhere: it was ignored in DXF and drawn wrong in the 3D pane.
- Surfaces are now shaded in the 3D pane's shaded styles; before, only their
  outline was drawn.
- In the 3D pane a surface's edges are drawn where they are in space, and all of
  them: a raised, sloped or curved sheet was drawn flat at its height, missing
  one edge of every face, and picked and snapped there.
- DXF export writes each surface where it is — turned, raised and tilted. Before,
  a surface's rotation and height were lost in every DXF.
- UCS Object on a tilted surface or solid puts the UCS on it; before, it gave
  the flat plan at the object's bearing.
- A crossing window over the last edge of a surface's face, and NEAREST snap on
  it, now find it.
- Files: a surface that is not tilted is saved exactly as before, so older files
  open unchanged. A file with a tilted surface still opens in 0.6.5, which draws
  that surface upright and keeps its tilt when it saves; turning it in 0.6.5
  turns it about the wrong axis, so do that in this version.

**CHAMFERSOLID bevels the edges of a solid.** Type CHAMFERSOLID (or CHAMFER3D),
or use **Chamfer Solid** beside Fillet Solid on the Model tab. Pick an edge —
Ctrl+click it in the 3D pane first, or click anywhere along it in the 3D pane at
the prompt (the edge under the cursor lights up before you click), or type a
point on it such as `20,0,20`. The edge's two faces are offered as
the **base surface** one at a time, outlined: **Next** shows the other, **OK**
or Enter keeps it. Then the **base surface distance**, measured across that
face, and the **other surface distance**, measured across the other one; both
remember what you used last, and are the same two distances 2D CHAMFER uses.
Then pick more edges of the base surface, or choose **Loop** to take all of
them, and press Enter. The bevelled body replaces the solid in one step, so one
Undo brings the original back.
- Boxes, wedges, pyramids (with or without a top) and straight extrusions with
  a profile that never turns inward are bevelled exactly.
- Refused, with the reason, before you are asked for anything: cylinders,
  cones, revolutions, sweeps, lofts and tapered extrusions (not yet); spheres
  and tori (no edges); bodies made by UNION, SUBTRACT, FILLET, CHAMFERSOLID or
  imported from a file (meshes); and an extrusion whose profile turns inward.
- An edge that is not on the base surface, or distances that would cut a whole
  face away, are refused when you give them and you are asked again.
- Picking an edge in the 3D pane works as it does in other CAD programs: the
  nearest edge within the pick box is taken, wherever along it you click. An
  object snap still wins where one fires, so clicking near a corner means that
  corner. In Hidden and the shaded styles an edge hidden behind the solid cannot
  be picked through it; in Wireframe and X-Ray, where it is drawn, it can.
- CHAMFER on two lines is unchanged.

**German, Spanish, Italian, Dutch and Brazilian Portuguese, as previews.** The
language chooser in Settings and at LANGUAGE now offers Deutsch, Español,
Italiano, Nederlands and Português (Brasil), each marked as a preview in its own
words, for example **Deutsch (Vorabversion)**. They were drafted by machine and
no native speaker has reviewed them yet, and a few newer messages may still
appear in English. Choosing one says so once on the command line, and asks you
to report anything that reads wrong (type REPORT). Draft never switches to a
preview on its own: a computer set to German still starts in English until you
choose German. The license texts in Help (License… and About) are offered only
in English and French, so with a preview chosen they appear in English. Commands
you type stay English in every language.

**A new version is offered as a blue button on the start screen.** With no
drawing open, an update now shows as **Update to 0.6.6** (for example) beneath
New drawing and Open a drawing. It opens the same update window as the notice
in the status bar, which stays for when a drawing is open. While it downloads it shows
the version and how far along it is (**Downloading 0.6.6… 40%**), then
**Restart to update**.

**ZOOM has All, Center, Object and `2X`.** At ZOOM's prompt:
- **`2X`** doubles the current zoom and **`0.5X`** halves it. A plain `2` still
  sets the zoom outright, as before.
- **All** shows everything in the drawing together with the rectangle set by
  `LIMITS`, whether LIMITS is on or off. On a sheet it shows the whole sheet.
- **Center** asks for a centre point, then a height to show (a plain number)
  or a zoom factor such as `2X`.
- **Object** zooms to the objects you select, or to what is already selected.

All of them still refuse in the 3D view, as ZOOM always has.

**ZOOM goes back to the previous view.** At ZOOM's prompt, **Previous** (or
`P`) returns to the view before your last zoom or pan, and again, back through
up to ten views. Model space and each sheet keep their own list, and so does
each viewport you have double-clicked into. A spin of the mouse wheel, or one
drag with the middle button, counts as one change. With nothing to go back to,
ZOOM says so.

**ZOOM sets a viewport's scale with `nXP`.** Double-click into a viewport on a
sheet, then at ZOOM's prompt type a scale followed by `XP`: `1/48xp` sets the
viewport to 1:48 (a quarter inch to the foot), and `2xp` to 2:1, keeping the
same point in the middle. Outside a viewport, or in a locked one, ZOOM says why
it cannot.

**Press Enter at ZOOM's prompt for real-time zoom.** Then drag with the left
button: up zooms in and down zooms out, about the middle of the view. Press
Enter to keep the view, or Esc to go back to where you started. (Enter at that
prompt used to end ZOOM without doing anything, and a saved macro that does so
still does.)

**Opening a DXF keeps angular, radius, diameter and ordinate dimensions.**
Until now only linear and aligned dimensions came in from a DXF, and the others
were left out and listed in the open's report. They now come in as dimensions
you can edit. A radius or diameter dimension placed outside its circle may come
in with its label moved slightly along its leader. Angular dimensions drawn
from two lines (rather than from a vertex and two points) come in too; see
Fixed. ⚠ No file with these kinds from the format owner's own CAD program
(called the reference application below) has been tried yet: if one imports
wrongly, please send the file.

**Saving as DWG keeps your sheets.** Until now a DWG from Draft held model
space only, and its report said sheets were not written. Now, when any sheet
has something on it, every sheet goes into the DWG as a layout tab, in order,
with its name, its paper size and everything drawn on it, including its
viewports: each window keeps its position, its size, the part of the model it
shows, its scale, and whether it is locked or switched off. Opened in Draft
again, the sheets come back as they were. Left out, and listed in the save's
report: a viewport with a boundary that is not a rectangle, one showing a 3D
view, and one with layer settings of its own; and a sheet's page setup, plot
settings and plot style table, so the plotter, scale and plot style must be
chosen again in the other program. A drawing whose only sheet is the empty
`Sheet 1` it started with saves exactly as before. ⚠ The reference application
has not opened one of these yet: if `AUDIT` names a layout or a viewport, or a
sheet shows the wrong paper, please send the file.

**Saving as DWG keeps your 3D solids, as meshes.** Until now every solid was
left out of a DWG and listed. Each now goes in as a polyface mesh with the same
faces Draft draws, on its layer, inside blocks too: the shape arrives, but as
faces, so the other program cannot edit it or measure its volume as a solid.
The save's report says how many went in this way. A solid with more than 32,767
corners or faces is left out and listed (save as DXF to keep it as faces).
Opened in Draft again, each comes back as a mesh body. ⚠ The reference
application has not opened one yet: if a solid is missing or looks wrong there,
please send the file.

**Saving as DWG keeps aligned, angular, radius, diameter and ordinate
dimensions.** Until now only linear dimensions went into a DWG, and every other
kind was left out and listed in the save's report. These five now go in looking
as they do in Draft. ⚠ The reference application has not opened one yet, so
treat them as a beta within the beta: if its `AUDIT` names a dimension, please
send the file. An ordinate dimension below or left of its origin shows its minus
sign until the reference application redraws it, then shows the distance without
the sign; the save's report says so. Arc length and jogged radius dimensions,
leaders, center marks and center lines are still left out, and the report still
lists them.

**A Materials panel.** The materials a drawing carries — from a 3DM model, or
made by you — now have a panel of their own: open it from the rail or the
Window menu, or type `MATERIALS`. Each material shows a colour chip, its name,
where it came from, and how many objects use it. You can make a new one, rename,
duplicate, and delete one (a material still in use is not deleted — the panel
says how many objects use it, so you can move them to another first). Select a
material to edit its colours, shine, transparency, reflectivity, refraction
indexes and the rest, with the physically based settings shown for a material
that has them; texture maps are listed by file name. **Assign to selection**
gives the selected solids, surfaces and regions that material, and **Clear from
selection** takes it off. Every change is one undo step and is saved with the
drawing. Materials are still not drawn — shading follows layer and object
colour as before — so a change here shows in the panel and in exported files,
not on screen.

**A Material row in the Properties palette.** Select a solid, surface or region
in a drawing that has materials and the palette shows its material — or None —
and lets you pick another.

**MATERIALASSIGN.** Type `MATERIALASSIGN`, select objects and type a material's
name to assign it, or `None` to take it off. Objects that cannot carry a
material are skipped and counted. If several materials share the name you typed,
you are asked to choose one in the Materials panel instead.

**Material changes are part of the drawing's version history.** Making,
editing, renaming and deleting a material in the Materials panel is now recorded
like a layer change: `VDIFF` lists it, `VRESTORE` puts it back, `VMERGE` merges
it, and a shared drawing sends it to the other drafters. Each material is
followed by itself, not by its name, so two materials both called `White` stay
two materials: two people editing different ones do not get a conflict, and
renaming one while someone else recolours it keeps both changes. `VDIFF` names a
material as the Materials panel does — `White [2]` when two share a name.
Materials that arrive with an imported file are not recorded until you first
edit them, as with an import's layers. A drawing from this version still opens
in 0.6.5, which keeps the material history and leaves it alone.

**`VDIFF` lists layer, style, sheet, block and page setup changes too.**
Comparing with a version used to report only objects, so a version where you had
only frozen a layer or changed a text style said **No changes.** It now counts
them (**2 changes to named objects**) and lists each one by name.

**Materials in DXF and DWG files come in, and go back out to DXF.** Opening or
importing a DXF or DWG keeps its materials — they appear in the Materials panel
marked as coming from that file — and a DXF keeps which material each object
uses. Saving as DXF writes them back, and a material made in a 3DM file or in
Draft goes out to DXF too. What isn't carried is said, not dropped: on import,
any settings Draft does not read yet (procedural and normal maps, advanced
settings); on a DXF save, a material's
physically based settings, emission and reflection colours and texture
placement, which a DXF file cannot hold. Not yet: objects in a DWG arrive
without their own material, and materials in DWG files from 2000 and 2004 are
not read. Saving as DWG: see the next entry.

**Saving as DWG keeps materials.** A drawing's materials now go into the DWG,
with the three every DWG has (ByLayer, ByBlock and Global), so a material that
came in from a DWG or DXF file goes back out. A material goes in whole or not
at all: one with colours of its own — every material made in the Materials
panel or brought from a 3DM model has them — an image file, a description, a
reflectivity, or a texture projection other than planar is left out, and the
save's report says how many and what stopped them; save as DXF to keep those.
An object's own material is not written yet: it goes out with its layer's, and
the report counts it. A drawing with no materials saves exactly as before.
⚠ The reference application has not opened one yet; if its `AUDIT` names a
material, please send the file.

**Saving as 3DM works for a drawing that holds only materials.** It used to be
refused with "Nothing to export". It now writes a 3DM holding just the
drawing's material library, with no objects, and says so: **Exported 2
materials to 3DM — the drawing has no objects, so the file holds only its
material library.** A drawing with neither objects nor materials is still
refused.

**Layers carry a material.** In a DWG or DXF file a layer can name a material
that every object on it uses unless the object names its own. Draft layers now
hold one too. Opening or importing a DWG (2007 or later) or a DXF keeps each
layer's material, where before it was reported as lost; saving as DXF or DWG
writes it back. The Layers panel has a **Mat** column, shown when the drawing
has materials, to see and change a layer's material (None means the default,
which a DWG or DXF names Global), and in the Properties palette an object
without a material of its own now reads **ByLayer** with its layer's material,
for example **ByLayer (Glass)**. A material that a layer uses cannot be deleted
until the layer is given another. On a DWG save a layer's material goes in only
when that material does (see above); otherwise the layer gets Global and the
report says how many. A 3DM save carries layer materials too (see Fixed).
Materials are still not drawn, so this shows in the panels and in the files you
save, not on screen.

**System definitions (`.amsys`) are a second kind of document.** A system
definition is the parametric part Amalgative Build will place as an element
type. It opens in an ordinary tab with the ordinary undo and save, and its
geometry is ordinary Draft geometry. **NEWSYSTEM** (File > New System
Definition) asks for a name and a category and opens one in a new tab; the tab
reads **Frame (system)** so it cannot be mistaken for a drawing of the same name.
**SAVE** writes it as `.amsys`, and **OPEN** opens one and says what it is: its
category, its version and how many parameters it has. **SYSPROPS** (File >
System Properties) lists what the system holds and changes its name, category,
author or description; each change undoes like any other. The parameter panel
and flexing come later. For now a system holds what Build or a later Draft
writes into it and keeps all of it.

A system definition is saved only as `.amsys`. A drawing cannot be saved under
that name, and a system cannot be saved as `.amdr` or as a template. A file
whose name says the wrong kind still opens, and SAVE then asks where to keep
it. XREF will not reference a system definition, because only Build places a
system live. Draft 0.6.5 and earlier refuse to open a `.amsys` rather than
open it and lose its definition on the next save.

**A system definition flexes.** A system's parameter can now drive a value in
the drawing's node graph, and changing the parameter redraws what the graph
makes. The **Parameters** panel (Window > Parameters, marked as a preview)
lists each parameter with its kind, whether it is a type or an instance
parameter, its default, its range and its current value, and a value typed
there redraws the system at once. A value outside the range, or one the
system cannot be drawn at, is refused: the box goes back and the reason shows
under it. A parameter worked out by a formula shows its value and formula and
cannot be typed over. **FLEX** does the same at the command line (FLEX, then a
parameter's name, then a value), so anything the panel does can be scripted.
Each change undoes as one step. NODESET refuses a graph input that a
parameter drives, and names the parameter. **PARAM** adds a parameter: the
node-graph value it drives (or None, for a value only a formula reads), its
name, its kind, an optional range, its default and whether it is a type or an
instance parameter. PARAM Remove takes one away, and is refused while a
formula reads it. Changing an existing parameter in place is not there yet:
remove it and add it again.

**FLEXTEST tries a system across its ranges.** It draws the system at its
defaults, then moves one parameter at a time to its minimum, its maximum and
three values between (Samples changes how many), turns each Yes/No both ways,
and runs every named configuration. It names the setting at which the system
cannot be drawn, draws nothing, or makes a solid that is not a closed body, and
reports a formula that cannot be worked out, a parameter nothing uses, and any
setting that takes longer than half a second to draw (Threshold changes that).
It changes nothing in the drawing. **NAMEDCONFIG** saves the current values
under a name for FLEXTEST to run, and deletes one. Reference planes are not in
this build yet, so a parameter can drive only the node graph for now, and
FLEXTEST says that it did not check constraints or reference planes.

**Groups come in from a DXF.** A DXF's groups (R13 and later; R12 has none)
now arrive as groups, so picking one member picks them all, as in a drawing
grouped with GROUP. An unnamed group is given a name such as `Group1`. When you
import into a drawing that already has a group of the same name, the incoming
group is renamed to the next free number, for example **Doors** becomes
**Doors (2)** and then **Doors (3)**, and the import says which groups were
renamed and to what. Your drawing's own groups are not changed. Draft keeps an
object in one group only, so an object the file has in several stays in the
first and the import says how many objects that happened to.

### Changed

**Right-click menus show only what you clicked on.** Right-clicking the ribbon
now shows ribbon options only, and right-clicking the properties bar shows the
bar's options only — they no longer list the toolbars. Right-click any toolbar
(its blank space, its grip or a button) or a floating toolbar's title strip for
the toolbar options, including turning each toolbar on or off. With no toolbar
showing, turn one on from Window ▸ Toolbars, Settings › Interface, or the
TOOLBAR command.

**What a command has picked is highlighted in the selection colour.** Objects
picked at a "Select objects" prompt (MOVE, COPY, ERASE and every other
command) were drawn in a faint grey; they now look exactly as a selection made
before the command does, in the 2D view, on sheets and in the 3D view. The only
difference left is that a running command shows no grips. On a sheet's white
paper the dark theme's blue is drawn with a thin dark edge, so it stands out
there too.

**The Materials panel shows the list, or one material.** Click a material (or
press Enter on it) to open it in the panel, and **Back** to return to the list;
the material you last opened stays marked there, and the list's Duplicate and
Delete act on it. To rename, double-click the name at the top of the open
material. Its Colors, Surface, Physically based and Texture maps sections fold,
and the panel's note comes first in each view. The panel shares the small top
dock area with Layers, where the old single scroll left the editor a thin
strip. Which sections you folded is remembered for you, not saved in the
drawing.

**The Sheet panel's Viewports, Layer overrides and Print setup sections fold**,
remembered for you as the Materials panel's are. Add… and Reset stay beside the
heading, so you can still add viewports while the list is folded.

**Materials panel edits and the Sheet panel's preset are said on the command
line**, as a typed command's are — for example `Material "Oak" created.`
Choosing a preset in the Sheet panel now runs PAGESETUP Apply.

**The command history keeps each question as you read it.** An answered prompt
used to be logged without its choices, so the history read "Specify next point
or" and stopped. It now reads as the prompt did, for example "Specify next
point or [Close/Undo]:", in your language's punctuation.

**Viewports made by MVIEW Fit stay inside the sheet's dashed line.** On a sheet
with no margins, MVIEW Fit (the Sheet panel's "One, filling the sheet") and the
2, 3 and 4 arrangements used to fill the whole paper, so the viewport's frame
sat on the paper's edge, where no printer prints. They now fill the area
inside the dashed line the sheet shows, a quarter inch in (6.35 mm on a metric
drawing), which is also the area a plot's Fit to paper uses. A sheet with
margins is unchanged. Where a margin is narrower than that quarter inch on
some side, the dashed line and the viewports use the quarter inch on that
side. The icons in the Sheet panel's Add… list follow.

**The Linux `.deb` and `.rpm` say what they need.** Both now declare the glibc
their program needs, so on a distribution too old to run it they are refused
at install with the package manager's own message, instead of installing and
then failing to start. Released packages need Debian 12, Ubuntu 22.04 or
later (glibc 2.35). Both recommend `xdg-utils` (Show in Folder) and
`cups-client` (printing). The files are named `amalgative-draft_…` without a
space, the icon theme gets a real 256 and 512 pixel icon, the `.deb` has a
Section, and the package description is wrapped to fit a terminal. The licence
files in the `.deb` and `.rpm` no longer describe the AppImage's bundled
libraries, which those packages do not carry; the `.rpm` keeps them under
`/usr/share/licenses/amalgative-draft/` and removes that folder when it is
uninstalled, where it used to leave an empty folder behind.

**Draft is open source, under the Apache License 2.0.** The source tree now
carries the licence (`LICENSE`), Draft's attribution notice (`NOTICE`) and a
short `README.md` on what Draft is and how to build it. Amalgative and
Amalgative Draft remain trademarks of Amalgative LLC and are not covered by the
licence. Help ▸ About names the licence and leads to its text, and Help ▸
License… shows it (Help ▸ Licence… in British English). About also offers **Open an Issue on GitHub…** after the two
support emails; GitHub issues are public, so use email for anything private.
The Linux packages state `Apache-2.0` and carry the licence and `NOTICE`.

**Help ▸ Acknowledgements credits ezdxf.** Draft's table of the standard CAD
colour index is generated from ezdxf (MIT), so ezdxf 1.4.4 and its licence now
appear in the list. Type `ezdxf` in the filter to find it.

**"Fit to paper" fills your printer's real printable area.** When you print,
Draft now asks the printer how close to the edge it can print on the chosen
paper and fits the plot to that, instead of assuming a quarter inch all round.
On a printer that prints closer to the edge, a fitted plot comes out a little
bigger, and the scale shown is the scale you get. A line under the printer in
the PLOT dialog says which border is in use. Saving a PDF still keeps the
quarter-inch border (a PDF has no printer), and when the PDF would come out at
a different scale the same line tells you what it is. If the printer cannot
say, Draft uses a quarter inch and tells you so ("Printer margins unknown for
…, using 0.25 inches", naming the printer). This applies to PLOT in model space, to a sheet
fitted onto another paper, to printing several sheets at once, and to PUBLISH
to a printer. A plot preset's own margins still come first. Works with CUPS
printers on Linux and macOS; on Windows the printer is asked through Windows'
own printer settings, which has not yet been tried on a Windows machine.

**VS, HIDE and the visual style button refuse while the 2D pane is active.**
With the 2D pane framed as the active viewport and a 3D pane open beside it,
VS used to change whichever 3D pane you had clicked last, not the one you were
looking at. It now says "Click a 3D pane first: the 2D pane has no visual
style" and changes nothing; HIDE and the visual style button in the status bar
do the same. VIEW Restore into the 2D pane restores the view and leaves every
3D pane's style alone. With no 3D pane open, VS still sets the style the next
3D pane opens with.

**PLOT "All four" turns the paper to match your panes.** When the four panes
together are taller than they are wide, All four now plots on portrait paper
instead of always landscape. Choosing Landscape or Portrait yourself still
wins.

**PUBLISH no longer opens the PLOT dialog.** It used to be another name for
PLOT; it is now the batch window under Added. PLOT and PRINT are unchanged.

**A typed rotation turns exactly what you type, on any UCS.** ROTATE 90 on a
UCS turned 30° used to turn 120°, because every typed angle had the UCS's own
angle added. Now 90 is 90, as in other CAD programs. The same goes for 3DROTATE,
ROTATE3D, ARRAY's and ARRAYEDIT's fill angle, EXTRUDE's taper, SWEEP's twist,
SOLIDEDIT's face rotation, and UCS X, Y and Z. A picked rotation angle is
measured from the UCS's X axis, so moving the cursor along that axis turns
nothing. Angles that name a direction (TEXT's and INSERT's rotation, a hatch
angle, XLINE's angle) still read in the UCS, and their `<0>` now means the UCS's
X too: pressing Enter at TEXT's rotation, or inserting a block without Rotate,
on a turned UCS used to lay it along the world's X instead, and a rectangular
ARRAY's rows ran along the world's X too; they follow the UCS now. Pressing
Enter at UCS Z's `<0>` used to reset the UCS's angle; now it leaves the UCS as
it was.

**A copy keeps its source's colour, linetype and lineweight, ByLayer included.**
With a current colour set, COPY, PASTE, MIRROR, and ROTATE or SCALE with Copy
used to give a ByLayer object's copy the current colour. Now a copy is the same
as its source, as in other CAD programs. Anything you draw new still takes the
current colour, linetype and lineweight.

**Import opens each file in its own tab, named after the file.** Importing a
second file used to merge it into the first, in a tab still called Drawing1.
Now every Import opens a new tab named after the file you chose, such as
**ground floor** for `ground floor.dwg`, so you can have several imported
files open at once. Save As and Export offer that name too. Save still asks
where to put the drawing, so your DWG or DXF is never overwritten. Dropping a
file on the window works the same way. A file Draft cannot read no longer
leaves an empty tab behind, at the start screen either.

To merge a file into the drawing you are working on, as Import used to, use
the new **Import into Drawing** (type IMPORTINTO), under Import in the File
menu. It reads every format Import does and needs a drawing open. DXFIN, DWGIN
and SVGIN still merge into the open drawing, as before.

**HELP lists every command under the same heading as the menu and the
ribbon.** Mask, Edit Table and Edit Table Cell are under Draw in the Commands
menu and on the Draw tab, but HELP listed Mask under Annotate and the two table
commands under Modify. HELP now lists all three under Draw. Nothing moves on
the menu or the ribbon.

**A drawing reopens where you left it.** Saving a drawing now also saves the
view you were looking at, and opening it, from Open, the recent list or a
recovered copy, puts that view back, as other CAD programs do. If you saved
while on a sheet, it reopens on that sheet at that view. Drawings saved by an
earlier version, and recovered copies of them, open zoomed to show the whole
drawing, as imported drawings do, so nothing opens looking empty. A new blank
drawing still starts at the origin. Panning and zooming alone is not a change:
closing a drawing you only looked at does not ask you to save it, so save it
yourself if you want the new view kept.

**At ZOOM's prompt, `O` now means Object, as it does in other CAD programs.**
With Object added, `O` used to mean Out; type `OU` for Out.

**3D solids in DWG and DXF files open faster.** Each solid used to be read and
turned into triangles twice; it is now done once. On a library building of 839
solids, the solids took about 40% less time to read, and they come in exactly
as before, down to every triangle.

**More curved 3D solids in DWG and DXF files come in.** A curved wall or a
tube, whose inside face curves round a hole, used to be left out with "their
surfaces are of a kind Draft does not read yet"; it now comes in. On the same
library building that brings all 839 solids in, where 837 came in before.
Cones, rings (tori) and columns cut at a slant now come in as their true
shape, smoothed like every other curved solid. Draft checks each one against
the points stored in the file, and still leaves a solid out, and says so, when
those points do not fit. Solids with freeform (spline) surfaces are still left
out, and you are told how many.

**Dimensions in a saved DWG are written the way the reference application writes
them.** Three details it used to correct when it saved a DWG from Draft are now
written its way: each dimension's hidden block is numbered as it numbers them
(`*D2`, `*D3` and so on), every part of a dimension takes its transparency from
the dimension, and a filled arrowhead takes its lineweight from the layer.
Nothing changes on screen or on paper.

### Fixed

**The status bar fits a narrow window.** When the window is too narrow for every
toggle (SNAP, GRID, ORTHO and the rest), the ones that don't fit move behind a »
just before the settings gear, which now always stays visible; the coordinates
keep their room. With the activity bar in the status bar, both share the space.

**Toolbars docked to the side no longer cover the drawing when they wrap.**
With more toolbars down the left or right edge than fit in one column, the
extra columns used to draw over the drawing; now the side strip widens to hold
them and the drawing moves over.

**The corner 3D view always fits.** In a short drawing area — 1280×800 with the
toolbar rows showing — the corner 3D window's title strip ran off the top, out
of reach with its menu, close button and resize corner. The window now stays
inside the drawing area, drawing its view cube and view buttons smaller when it
has to, and goes back to the size you chose when there is room again.

**One tooltip on the activity bar.** Hovering a panel button could show two
hints at once, Draft's own and the system's beneath it. Only Draft's shows now.

**Right-clicking a bar's grip no longer offers Back / Forward / Reload.** The
dotted grip at the start of the ribbon, the properties bar and each toolbar
showed the web view's own menu, whose Back could throw away the session. It now
opens that bar's menu, the same as right-clicking anywhere else on the bar.

**Floating windows follow the light theme.** The node graph window, the
Publish window and the corner 3D view stayed dark in the light theme, with dark
title text on a dark strip — barely readable — and in the node graph window the
palette's buttons and the nodes were dark on dark too. They now use the same
colours as the docked panels in every theme. The Model / sheet tabs under the
drawing, the start screen, the Mask icon and the box you type text into on the
drawing were fixed the same way.

**A suggestion from the Assistant runs, and waits for Keep or Discard.** Every
proposal was refused with *"Draft would not run that (command-refused)"*,
because it was started while `ASSISTANT` was still finishing. It now starts
once the command has returned.

**A question typed into the Assistant panel reaches the model.** With a local
model running, the panel's question could be dropped and the command line then
asked *"What would you like help with?"* again; the question is now handed to
the command directly.

**The ribbon docked to the left or right lays out as a tidy column.** Its tabs
are a list, one per row, instead of wrapping into uneven rows; the dotted grip
for dragging it to another edge is visible at the top beside the collapse
arrow, which now points the right way on the right-hand dock. Buttons line up
in the columns you chose (the last one no longer sits between two), group names
wrap instead of being shortened, and the » for panels that do not fit is a full
row. A flyout tall enough to scroll keeps all its columns.

**Long button names on the ribbon no longer run into each other or off its
edge**, wherever it is docked. In German, *Konstruktionslinie* ran into *Strahl*
across the top, and with small icons several names ran together; a name that
would touch its neighbour, a group's divider or the ribbon's edge now wraps
inside its button. Names that fit, and English, look exactly as before.

**The settings gear at the right of the status bar is easier to see.** It was
a text symbol that drew only about 9 pixels wide whatever size it was set to;
it is now a drawn gear about 16 pixels across, a little larger to click, and
the status bar is the same height.

**Show all on the properties bar works every time.** Hiding one group with its
button now turns Show all off (it stayed on), and turning Show all on opens all
four groups again, however many you hid — it only did that the first time.
Show all is on exactly when every group is showing, so opening the last hidden
group by hand turns it on too, and turning it off returns each group to what
the current command and selection need and to the groups you turned on.

**The properties bar is one row again, and its group names are buttons.** The
bar had two rows: the first named Layer, Text style, Plot style and Hatch, and
the second named Object, Text, Dimension and Hatch options in the same faint
lettering — it read as two copies of one bar, and only the lower names did
anything when clicked. Now there is one row: **Current** (or how many objects
are selected), then four buttons, **Layer**, **Text**, **Dimension** and
**Hatch**, each beside the current value it governs (the layer, text style,
dimension style and hatch pattern), and **Show all** at the end. A button is
outlined, and lit in the accent colour while its group's controls are showing
beside it. Click one to show or hide them — colour, linetype, lineweight and
plot style under Layer — even with nothing selected and no command running; a
command or a selection still opens the groups it needs. **Show all** lights all
four. The current **dimension style** is now always on the bar, beside the
Dimension button. When the window is too narrow, the rest of the row is behind
**»** at its end.

**With nothing selected, the properties bar sets the text and dimension
settings for what you draw next.** Font, width factor and oblique angle set the
next text (they were greyed out until a text was selected), and the dimension
units, zero feet, text style, text height and text placement set the next
dimensions, over their style, without changing the style (DIMSTYLE still edits
the style). Choosing the style's own value goes back to following the style,
and choosing another current dimension style starts from that style's own
settings. A text's rotation is still asked by TEXT as you place it, and a
dimension's override text is still set on a selected dimension.

**A hatch made by clicking inside an area keeps following its area after you
move it.** A copied room's hatch filled the original room instead of the copy,
and after MOVE, ROTATE, SCALE, MIRROR, ALIGN, a grip move or EXPLODE, pushing a
wall of the room out no longer grew its hatch. Each of these now carries the
point you clicked along with the hatch.

**A copied hatch fills the copy.** Copying a hatched room with COPY, MIRROR
(keeping the original) or copy and paste put the copy's hatch back on the
original room; it now fills the copied room and follows its walls. A hatch
copied without its walls keeps its shape and stops following the original walls.
EXPLODE does the same for a hatch inside a block, and says when a hatch could not
keep its boundary. A copied dimension measures the copied line, not the original.

**STRETCH stretches everything you selected by the window you dragged.**
Drag a crossing window over the right half of several objects and type `S`:
they all stretch by that window. Until now STRETCH ignored a selection made
before the command and asked again, and an Enter there did nothing. If you
drag more than one window, the last one decides which points move, as in other
CAD programs; the earlier ones only add objects, and the command line now says
how many selected objects had no points inside the last window and so were not
stretched. A crossing polygon (`CP`) works, where it was refused; and a point
picked with a click no longer moves when it is outside the window. A dimension
stretches by its own
points, so one whose end is in the window measures the new length, and a
picture moves with the window when its corner is inside it. A selection made
without a window, by clicking or `ALL`, is set aside with a sentence and you are
asked for a crossing window. The whole stretch is one undo.

**JOIN joins every connected set in the selection at once.** Select several
rectangles drawn with LINE and JOIN them together: each becomes its own closed
polyline, in one step that one undo reverses. Until now only one shape was
joined and the rest were left as lines without a word. The command line says
how many objects were made, how many selected objects were left as they were,
and where three or more curves meet at one point (JOIN does not choose which
two to link there, so each run stops at that point). Each joined object now
keeps the colour, linetype, lineweight and elevation of the first line selected
in it, where before only its layer was kept.

**A selected dimension lights up itself, not a box round it.** Its lines,
arrowheads and number are drawn in the selection colour, as a selected line is,
for every kind of dimension and leader, in the drawing and on sheets.

**Typing at a hot grip works.** With a grip hot, typing `@10,0` (or `@10<45`,
`200,50`, or a distance along the cursor) and pressing Enter moves it there in
Stretch and Move, `90` turns it in Rotate, `0.5` scales it in Scale, and a
point finishes Mirror, read exactly as MOVE, ROTATE, SCALE and MIRROR read
them, from the hot grip. It was answered "Unknown command". A command name typed
at a hot grip still runs that command, and one Undo takes the edit back.

**Linear and quick dimensions extend straight out when placed near either picked point.**
After clicking two points, placing a linear dimension close to the second point
used to flip sideways until you moved past half the span, and Ortho/Polar
tracked from the first point instead of the second. Placement now tracks outward
from the second point, keeps horizontal and vertical spans on their axis, and
Quick Dimension keeps every segment on the run's axis.

**3D solid grip gizmo repaints when switching grip modes.** Changing a solid's
grip mode now immediately redraws the gizmo instead of waiting for the next
pointer move.

**A DXF from before 2007 with an accented letter, `°` or `±` in it opens.**
The desktop app refused any such file whole, with "Could not read …: Type
error", if it held a single character outside plain ASCII. A file from before
2007 is now read in the code page it names (Western European when it names
none). A 2007 or later DXF that is not the UTF-8 the format requires is refused
with a sentence that says so.

**A failure Draft did not expect is said in a sentence, not in the program's
internal words.** Messages such as "Type error" no longer reach you from
IMPORT, OPEN, any command, recovery, reloading a reference, printing, PUBLISH
lists, the plot window or the file chooser; you get Draft's own sentence in
your language, and the detail goes to the developer console.

**Long notes in a DXF come in whole and in order.** A note (MTEXT) of more
than 250 characters came in as its end, then its beginning, with the middle
missing. A multi-line attribute came in as its first line and its last part.
Both now come in as written.

**Tabs and line breaks in DXF text come in as themselves.** A DXF writes them
as `^I` and `^J`, and they showed that way, where the same drawing's DWG showed
a tab. They are now read as the characters, in texts, notes, attributes,
dimension text and multileader notes, and Draft's own DXFs write them the way
the format does, so a `^` you typed reads back as you typed it.

**A turned note in a DXF keeps its angle, and aligned attributes keep their
place.** A note whose direction the file gives as a vector, as the reference
application writes them, came in level; it now runs along that vector. An
attribute aligned at its top or middle came in aligned at its baseline, a
little out of place; it now keeps its alignment. Draft's own DXFs wrote
attributes the same wrong way, so other programs read them as
baseline-aligned; they now write the alignment where the format puts it.

**Saving as DXF writes every dimension style.** It wrote one empty `Standard`
style and named it on every dimension, so another program — and Draft itself,
now that it reads styles — saw each dimension in the format's default style,
with tiny text. Every style now goes out with all its settings, each dimension
names its own, and its own changes to that style are written as the format's
per-dimension overrides, in DXF and in DWG, rather than only drawn. In a DXF,
arrowheads that need a block in the file (open, dot, none and architectural
tick) are written with their blocks; a style with ticks goes to DWG as ticks
rather than filled arrows. Decimal places are written from your drawing's units,
where DXF used Draft's defaults, and a style set to follow the drawing's
precision still follows it when Draft opens the file again (marked in data of
Draft's own, which other programs ignore).

**Draft's own DXF and DWG files no longer report lost dimension settings when
opened again.** Every DXF Draft wrote reported the angle precision and the jog
angle of its dimension styles as lost, and every DWG the angle precision. They
are now reported only when Draft really cannot hold them.

**FILLETSOLID no longer says "The largest that does is NaN."** For a wedge,
pyramid, extrusion or revolution Draft works out no largest radius, and the
refusal quoted one anyway. It now says only that the radius you asked for does
not fit, and quotes a largest radius only where Draft worked one out. Refusals
from FILLETSOLID and CHAMFERSOLID, the warning that an edit turns a solid into a
mesh, and INTERFERE's list of clashes now name the kind of solid in your
language: they
said "A extrusion cannot be filleted yet" in every language, and listed a clash
as "boolean 12".

**A prompt shows once on the command line.** Every prompt still open appeared
twice, once in the history and once on the line you type on — most visibly
ZOOM's real-time instruction.

**After Escape, the history shows the question you cancelled.** It was logged,
but the history did not scroll to it, so it sat out of sight below the last
line you could see.

**New drawings are numbered from Drawing1 again.** On a new installation the
first new drawing was Drawing9, and on every later start Drawing5, because
setting up the shipped templates used up numbers. IMPORT, OPEN, a failed
IMPORT, VOPEN, BEDIT and NEWSYSTEM each used one up too, though their tabs are
named after the file, block or system. Only an untitled drawing takes a number
now. An imported drawing is named after its file underneath as well, and saving
it as `.amdr` writes that name into it.

**The Sheet and Materials panels fit their dock without scrolling sideways.**
The Sheet panel's print settings, viewport list and long layer names pushed it
wider than the dock; the scale now shortens with "…" (the whole scale is in its
tooltip) and names wrap. A long material name with no spaces now wraps in the
Materials list instead of widening it.

**Each open drawing keeps its own units.** Units were one setting for the whole
window: opening a drawing set them to its own, and switching tabs never set them
back. So after opening a millimetre drawing beside an inch one, the inch drawing's
tab showed lengths in millimetres, saving it wrote millimetres into its file, and
PUBLISH plotted its sheets in millimetres — an inch sheet came out 25.4 times too
small, with its dimensions in the other drawing's format. Switching tabs now brings
that drawing's units back, a drawing you switch away from keeps its own, and
PUBLISH plots each drawing, open or not, in its own units. A drawing PUBLISH reads
from its file (one with unsaved changes in its tab) also printed its dimensions as
bare numbers, `5` for five inches; they now read as they do on screen.

**A 3DM model's layers keep their materials.** Importing a 3DM file brought in
its materials and each object's own one, but every layer's material was reported
as lost ("Draft layers do not carry one yet") although Draft layers have carried
one since materials arrived, so every object taking its material from its layer
arrived with none. Each layer now arrives with its material — the same one the
Materials panel shows, with its colours, shine, transparency, physically based
settings and texture files — the Layers panel's Mat column shows it, and an
object without a material of its own reads **ByLayer** with it in the Properties
palette. Two things are still said when they happen: a layer that names a
material the file does not hold or that could not be read arrives without one,
and an object set to the 3DM default material on a layer that has a material
takes the layer's, since a Draft object has no default of its own. Saving as 3DM
now writes each layer's material too, so a model comes back out with its layers'
materials; only a layer naming a material the drawing no longer has is saved
without one, and the save says how many.

**Show in Folder says what is missing.** On a Linux system without `xdg-open`
it said only "No such file or directory (os error 2)". It now says that
`xdg-open` is not installed, that it comes with the `xdg-utils` package, and
which folder to open by hand.

**A template that does not load leaves no empty tab.** NEW FROM TEMPLATE on a
damaged template said so and left a blank `DrawingN` tab behind; it now closes
it, as OPEN does.

**A viewport's frame shows on the sheet, and a selected viewport is
outlined.** A viewport's frame was drawn as a thin grey smear that merged with
the paper's edge or the dashed printable-area line, so a window filling the
sheet seemed to have no frame and nothing showed where to click it. The frame
is now a solid line just inside the window, drawn over the dashed line and
over what the window shows. A selected viewport showed its grips and no
outline; it is now outlined like anything else selected. Click the frame to
select a viewport, drag a corner grip to resize it about the opposite corner,
and drag the centre grip to move it.

**Nothing in the docked panels paints over an open menu any more.** A panel
that could scroll drew its scrollbar across any dropdown, tooltip or menu
opened over it, such as the line through the Sheet panel's Add… list.
Scrollbars are now drawn in the theme's colours and stay under whatever is
opened on top of them. The dividers between docked panels could also take the
pointer from a menu-bar menu that opened over them; they no longer do.

**An aligned dimension in a DXF or DWG now opens as aligned, with its own
number.** A dimension measured along its two points at a slant came in as a
horizontal or vertical one and measured along that axis instead, so a 50 could
read as 40 (with a DWG the 50 stayed on screen until the first edit changed
it). It now opens as an aligned dimension. A dimension measured along some
other slant, which Draft's dimensions cannot hold, opens as the nearest aligned
dimension with the file's number and dimension line, one extension line
starting at a different point, and the open says how many. **Angular
dimensions drawn from two lines in a DXF now open too** (until now they were
left out and listed): the vertex is where the lines cross, and the angle is the
one the dimension's arc is in. Angular dimensions in DXF files saved by Draft
0.6.5 and earlier are still left out and listed, because the point that chose
their angle was not saved.

**A 3DM model's layers keep their colour, and hidden and locked layers stay
hidden and locked.** Every layer of an imported 3DM model arrived white, on and
unlocked, so a layer hidden in the model drew in Draft and plotted. Each layer
now brings its colour (black becomes the colour that reads against the
background, as layer 0 does), whether it is on, whether it is locked, its print
width as the lineweight, "do not print" as not plotted, and its linetype by
name. Nested layers keep their parent, so a child of a hidden or locked layer
is hidden or locked, and turning the parent back on shows the child as it was
in the model. A layer name used under two parents arrives as its full path, for
example `Floor 2::Doors`, so the two do not merge. A linetype Draft does not have
draws solid and is reported, and so is a layer whose print colour differs from
its display colour, since a Draft layer has one colour. A layer frozen in Draft
and saved as 3DM still comes back off rather than frozen, since the format has
no frozen state; the save already says so.

**A broken `.ai` is refused with a sentence, not the PDF reader's error.**
Importing an `.ai` that was empty, cut short, protected by a password, or not a
PDF-based `.ai` at all (another kind of file with the name changed) showed the
PDF reader's own message, such as *"Invalid PDF structure."* Each case now says
what is wrong with the file and what to do: copy it again, check it is the file
you meant, or re-save it from the editor that wrote it, without a password or in
the PDF-compatible form.

**The zoom readout shows the tab you switched to, even when it is showing 3D.**
With two drawings open, switching to one whose view was in 3D left the status
bar's zoom (for example *7.75×*) at the value of the tab you had just left. It
now shows that drawing's own 2D zoom, as its 2D view was last left, or *—* if
the drawing has not been shown in 2D yet.

**A DXF hatch whose boundary includes an elliptical arc now imports.** The
elliptical edge was skipped, so a hatch bounded by an ellipse and a line was
reported as *"Not imported: HATCH"*, and a boundary with enough other edges
imported with a straight side where the curve should be, covering the wrong
area with nothing said. Elliptical edges, full or partial, clockwise or
counter-clockwise, now follow their curve to within 0.05 drawing units, the same
as circular arc edges.

**A DWG no longer distorts hatches with clockwise arcs.** Draft's own DWG reader ignored which way round a hatch's arc edges ran,
so every hatch with a clockwise arc in its boundary came in with the wrong
shape: in one plan, a wall hatch of about 267 square units arrived as 171. Arc
and elliptical edges are now read the same way on both the DXF and DWG routes.

**Hatches with a spline in their boundary now follow the spline, from DXF and
DWG alike.** A DXF hatch with a spline edge was left out and reported as *"Not
imported: HATCH"*. A DWG was worse: Draft's own reader drew the side straight through the spline's control points, which lie off the curve,
so the hatch covered the wrong area and nothing said so (about 27% too much on
a quarter circle). Both now follow the curve to within 0.05 drawing units, the
same as arc and elliptical edges, including rational splines (exact arcs stored
as splines) and splines stored only as the points they pass through. A spline
edge whose data does not describe a curve leaves the hatch out and counts it as
damaged instead of filling the wrong area.

**The four shipped templates are there from the very first start.** On a new
install, the first start said *"could not write: Architectural (imperial),
Architectural (metric), Engineering (imperial), Engineering (metric)"* and
created no templates; they only appeared on the second start. Draft now creates
its settings folder and the templates folder inside it when they are missing. A
templates folder you chose yourself in Settings is still never created along
with missing folders above it. Shipped templates created on a new install are
now also recognised as Draft's own, so a later version can update them; before,
they were treated as templates you had edited and left unchanged for good.

**The Linux AppImage now credits the system libraries it carries.** The
AppImage bundles about 165 libraries from the distribution it was built on
(GTK, WebKitGTK, cairo, gdk-pixbuf, libgcrypt and more, many under the LGPL),
and until now no AppImage included their licences. Each one's licence files are
now inside it under `usr/share/licenses/amalgative-draft-bundled/`, with
`INDEX.tsv` (which package every library came from, and the source package it
was built from) and `SOURCE-OFFER.txt` (where the distribution publishes that
source, with a written offer as the fallback). Run from the AppImage, Help ▸
Acknowledgements lists these packages too, each with its full licence text. The
`.deb`, `.rpm` and Windows builds are unchanged: they use the system's own
libraries.

**The Linux AppImage also credits the program that opens it.** Every AppImage
starts with a small program, the AppImage runtime, which mounts the rest of the
file. It contains libfuse (LGPL), squashfuse, zstd, zlib, musl and mimalloc, and
it hands over to AppImageKit's AppRun (`AppRun.wrapped`). Their licences are now
in the same `usr/share/licenses/amalgative-draft-bundled/` directory, listed in
`INDEX.tsv`, and Help ▸ Acknowledgements shows them. `SOURCE-OFFER.txt` names the
exact runtime build and where its source is, including the libfuse release and
the change the runtime makes to it.

**Every entry in Help ▸ Acknowledgements shows its licence text.** Sixty of the
561 entries showed only a name and a licence: eight because Draft did not read
licence files named like `LICENSE_MIT`, which the Tauri packages use, and 52
because the package itself includes no licence file. Each now shows its text,
and where the text came from somewhere other than the package, the entry says
where. The entry for `webview2-com-sys` also carries the licence of the WebView2
SDK files it includes, which the Windows build of Draft contains.

**Help ▸ Acknowledgements shows a component's NOTICE file as well as its
licence.** Apache-2.0 requires that a NOTICE file included with a component be
passed on with it. Draft read only the first licence or NOTICE file it found, so
a component that included both showed its licence and not its NOTICE. Each entry
now shows both, the NOTICE after the licence under its own heading, and a
component that includes only a NOTICE can still be given its licence text. No
component in Draft's current list includes a NOTICE file, so no entry changes
yet.

**Zoom Extents and Plot ▸ Extents now include text as it is drawn.** A word
too long for its text box draws past the box, and both used to frame the box, so
the plot cut the word off at the edge of the paper. They now frame the letters
themselves, wherever the text runs and whatever its rotation, justification,
text style (width factor, oblique, bold) or annotation scale. The same fix covers:
- a **dimension's text** placed outside the extension lines, including on a
  vertical dimension, a leader's note of several lines, and an arrowhead that
  points in from outside;
- a **table** cell whose word is longer than its column;
- text and dimensions **inside a block**. A dimension in a block was framed by
  its two measured points only, so its number could be cut off.

Zoom Object, the plot report's count of objects past the margins, and Page
Setup's count of objects off a smaller sheet measure the same way. A text with
a single long word in a narrow box no longer frames, or picks, empty lines below
itself.

**Clicking any letter of a text selects it**, including letters that run past
its text box. Clicking the empty space beside a short line, or below a word that
did not wrap, still selects nothing. This works in the text's own style and for
text inside a block.

**Table rows fit their text.** A new table now sizes each row from the real
width of its letters, in the cell's own text style. Before, the width was an
estimate, and a cell whose words each filled the column could draw one line more
than its row held, so the last line hung over the row below. **Tables in drawings
you already have keep their row heights when opened**, so nothing in an existing
drawing moves. A table is re-measured the first time you edit it: its cells,
rows, columns, merges, cell overrides, a column or row grip, its title or header
row, or **Fit**. Undo restores the old row heights. **TABLEDIT Fit** and
extracting attributes to a table now size columns by the real letter widths too,
so a fitted line of capitals stays on one line.

**Dialogs keep the keyboard inside them.** With a dialog open (the file
chooser, Settings, Plot, the model plot dialog, New drawing, Unsaved changes,
Recovery, Updates, and Help's About, License and Acknowledgements),
Tab and Shift+Tab now cycle through that dialog's own controls instead of
walking out behind it into the ribbon and the command line. Closing a dialog
puts the keyboard back where it was before the dialog opened, such as the Plot
button, or on the command line when that is gone. A file chooser opened from
another dialog keeps Tab for itself until it closes. Screen readers now
announce these as dialogs, by their titles.

**Help ▸ License… ▸ Save a copy shows its file chooser.** The chooser opened
hidden behind the dialog, so nothing seemed to happen while the keys you typed
went into its name field. It now opens in front, keeps Tab to itself, and
Escape closes only the chooser, leaving the licence open. *(Corrected
2026-10-18: this entry named the menu item by its old name, End User License
Agreement…, and two more fixes here were to the licence screen at first start,
which 0.6.6 no longer shows; see Removed.)*

**The ribbon's "»" and collapsed panels open again when it is docked left or
right.** Their flyouts opened hidden behind the drawing, so the overflowed tools
could not be reached. They now open beside the ribbon, level with the button
that opened them, and stay on screen. Docked at the bottom, they open upward
instead of covering the command line.

**Ribbon hints open toward the drawing**, whichever side the ribbon is docked
on, and no longer cover the buttons next to the one you are pointing at.

**Clicking and grip editing are dependable again.** Six separate faults made a
click or a grip drag sometimes do nothing, and sometimes do something you did
not ask for:
- **A click near the edge of a grip moved it.** A click a few pixels off the
  grip's centre was taken as a short drag, so the grip jumped to the cursor
  instead of turning hot. Any still click on a grip now heats it; only a real
  drag stretches.
- **A drag the system interrupted never ended.** If a grip drag lost the mouse
  (a menu or another window taking it, or switching windows mid-drag), the
  grip kept following the cursor and clicks on empty space did nothing until
  you pressed Esc. An interrupted drag is now abandoned, with nothing edited,
  and so is an interrupted selection window rather than selecting where it was
  left. Esc also abandons a selection window you are dragging.
- **Two nearby grips: the wrong one was grabbed, and both moved.** With two
  selected objects whose grips were within a few pixels of each other, the
  drag took the grip of whichever object was selected first and dragged the
  other along, joining two ends that were never joined. The grip nearest the
  cursor is now the one you get, and only grips at exactly the same point (a
  real shared corner) move together.
- **Real-time zoom could get stuck.** If a ZOOM in real-time mode ended while
  another drawing tab was in front, its own tab stayed in the mode: every left
  click there zoomed. The mode now ends with its command, whichever tab is in
  front.
- **Clicking away from text you were editing did not finish it.** The click
  was swallowed and the editor stayed open. It now finishes the edit, as the
  prompt says.
- **Clicking the same spot again after Esc picked the wrong object.** Where
  objects overlap, a repeat click cycles through them; that cycle survived Esc,
  so the next click there selected the object under the one you had just had.
  A cycle now starts over once the selection has changed.
- **A second click near a crossing selected the other line.** Clicking the
  same spot again now steps only to an object lying exactly on the one you
  have: a duplicate line, a shorter line lying along a longer one, or the
  shared stretch of two overlapping lines. Where lines merely cross or run
  close together, the second click keeps the one you clicked, since you can
  click a few pixels along to pick the other.

**No command turns a layout viewport off its sheet.** ROTATE and MIRROR on a
tilted UCS (a Copy too), ALIGN tipping a selection up and 3D Rotate about the
gizmo's X or Y all turned a layout viewport out of the plane of the sheet, which
nothing can draw or plot. They now refuse the whole selection and say why, as
Rotate About an Axis already did, all with the same sentence. Turning a viewport
within the sheet works as before.

**A layout viewport stays on its sheet when you make it or move it.**
- **Making one.** MVIEW (two corners, Fit, 2, 3 or 4, and so the Sheet panel's
  create menu) and LAYOUT Fit gave the new viewport the current elevation
  (ELEV, or a UCS whose origin is above the sheet) and, with a tilted UCS, the
  tilted plane. It now always lies flat on the sheet. With a tilted UCS, MVIEW's
  window also landed away from the corners you clicked, and its rubber band with
  it; both now follow the cursor.
- **Moving one.** MOVE and COPY with a tilted UCS, 3D Move and ALIGN upward,
  PASTE with ELEV set or a tilted UCS, and SCALE about a base point above the
  sheet lifted the viewport off the sheet. The viewport now moves across the
  sheet exactly as far as you see it move, and any part of the move straight up
  or down is ignored for it (only for it: a line selected with it still rises).
  Nothing changes on the sheet or on paper, since a sheet is only ever seen from
  above.
- **Opening an older drawing.** A viewport an earlier build lifted or tilted is
  put back on its sheet when the drawing opens, without a message: it looks and
  plots the same, and a tilted one gets its grips back.

**3D Move and 3D Rotate count only what you selected.** Moving one solid made
by EXTRUDE or SWEEP reported "Moved 2 objects", because its hidden profile,
which moves with it, was counted too. Rotate About an Axis counted the profile
whenever the solid's sources were open for editing. 3D Rotate also centred its
turn on the solid and its hidden profile together, so a swept solid whose
profile was drawn somewhere else turned about a point away from the gizmo. And
dragging a solid with the gizmo in the 3D pane left its profile behind, so the
next edit that rebuilt the solid put it back where it was. The profile now moves
with it.

**ROTATE3D turns 2D objects too.** Rotate About an Axis skipped every line,
arc, polyline, text, hatch and other 2D object with "only solids and surfaces
hold a 3D orientation". It now turns them about any axis it can name, onto the
plane the turn names, exactly as ROTATE about a tilted UCS and ALIGN do. A solid
made by EXTRUDE also turned without its profile, so the next edit that
regenerated it rebuilt the body somewhere else; the profile now turns with it.
The one refusal left is a layout viewport turned off the sheet, and it says so.
The prompt reads "Select objects to rotate".

**ALIGN turns 2D objects out of their plane.** An alignment that tipped lines,
circles, text or other 2D objects up off the plan (or 3DROTATE about X or Y, or
a gizmo turn) was refused with "only solids and surfaces can hold a 3D
orientation", and the solids in the same selection did not move either. The 2D
objects now go onto the plane the alignment names, as ROTATE about a tilted UCS
already put them. A solid made by EXTRUDE could not be tipped by ALIGN at all,
for the same reason; it can now.

**TEXT's box follows a turned UCS.** On a UCS turned within the plan (UCS Z
30, say), the box TEXT asks for was dragged square to the world: its width was
measured along the world's X and the text read along world East. The box is now
square to the UCS, as in other CAD programs — its width runs along the UCS's X
and the text reads along it. Single-line text and an unturned UCS are unchanged.

**Undo after a table edit takes the edit back, not the table.** Undo after
TABLEDIT (Merge, Unmerge, Fit, Cell, inserting or deleting a row or column) or
TABLECELL deleted the whole table. And with a current elevation, thickness,
colour, linetype or lineweight set, the edited table took them, as if it had
just been drawn (on a tilted UCS it also moved onto that plane). A table edit
now changes only what you edited, and Undo restores the table as it was.

**FILLET's arc and CHAMFER's line match the first object you pick.** In No trim
mode the new arc or line took the current colour, linetype and lineweight (over
a ByLayer object's), and the current elevation and thickness. In Trim mode
with an arc in the corner, the new arc or line was put at elevation 0 whatever
the corner's elevation. Both now take the first object's layer, colour, linetype,
lineweight, transparency, elevation and thickness, as in other CAD programs.

**Properties gets room under Layers.** The default arrangement split the
right-hand column evenly, so Properties and History had about 230 px on a
1436 × 771 screen; they now get 55% of the column, and at least 280 px when
there is room, with Layers keeping the rest. And a command line set to many
lines (16 or 30, say) took most of a short window and squeezed Layers and
Properties to a sliver: the command line now never takes more than a quarter of
the window's height, showing fewer lines on a short window and all of them
again on a taller one. Your chosen number of lines is kept.

**A metric sheet's dashed printable-area frame is a quarter inch in.** On a
sheet in millimetres the dashed frame that shows where a printer stops was drawn
a quarter of a millimetre inside the paper's edge — in effect on the edge — so
it did not show the border a printer cannot print in. It is now 6.35 mm in,
the same quarter inch "Fit to paper" keeps clear. Inch sheets are unchanged.

**Save As saves to a full path typed in the name field.** Typing a whole path
such as `/home/me/jobs/plans.amdr` (or `D:\jobs\plans.amdr`, or a
`\\server\share\…` path) and pressing Enter tacked it onto the end of the folder
on screen, and the save failed with "unable to open database file". A full path
now saves where it says; a name, or a path like `sub/plans`, still saves inside
the folder on screen. The extension is still added for you, and saving over an
existing file still asks first.

**A file chooser opened from the Publish window appears in front of it.** The
PDF chooser opened by Publish (and its Browse…, Open… and Save As…) appeared
behind the Publish window, with only its name field and buttons showing. Every
dialog and file chooser now comes up in front of the Publish window and the node
graph window.

**"Fit to paper" no longer prints to the very edge of the paper.** A fitted
plot filled the paper edge to edge, so the outer lines landed where a printer
cannot print and came out cut off. A fit now stays inside the printable area:
the plot preset's margins if it has them, otherwise a quarter-inch border all
round (6.35 mm on a metric drawing). The scale shown is the scale you get. This
applies to model-space plots and to a sheet fitted onto another paper size.

**The PLOT dialog no longer works away endlessly when a sheet plots onto a
different paper.** Choosing another paper size kept the dialog redrawing
itself without stopping, which could make it sluggish.

**3DMOVE, ALIGN, ROTATE3D and SOLIDEDIT work on a tilted UCS.** They read the
points you gave as if the UCS were the World UCS, so on a tilted UCS 3DMOVE
`0,0` to `6,-3,2` moved things 6 along the world's X instead of the UCS's, and
ROTATE3D turned about the wrong point. ROTATE3D's X, Y and Z are now the UCS's
axes, as in other CAD programs; they were the world's.

**ROTATE's Reference option applies the difference you asked for.** With a
reference line at 30°, typing a new angle of 60 turned the objects 90° rather
than 30°. Picking the new angle was already right.

**An elliptical arc's typed start and end angles are measured from the major
axis.** On an ellipse whose major axis was not horizontal, a typed start angle
of 0 began the arc partway round instead of at the end of the axis. Picking was
already right.

**OFFSET keeps the object's elevation.** With ELEV set, an offset of something
at another height moved to the ELEV height. It now stays at its source's
height and plane, with its source's colour, linetype and lineweight.

**Drawings saved by earlier versions no longer carry a leftover setting on
solids.** Solids made on a tilted UCS by an earlier version kept a record of that
UCS that nothing used. It is now removed when the drawing opens. Nothing you can
see changes, and the drawing does not count as changed.

**FILLETSOLID and CHAMFERSOLID work on solids made by EXTRUDE.** Drawing a
RECTANGLE, extruding it 12 and filleting it at 1 used to answer "This solid has
no size in at least one direction" and round nothing, and that happened to
every solid EXTRUDE or PRESSPULL made. CHAMFERSOLID offered an extra side with
no width at the corner where the outline started, and then refused any
distance on the edges near it as cutting a whole face away. Now an extruded
rectangle, closed polyline, circle or region fillets and chamfers to the
expected volume, and its sides are the four you drew. Extruded solids in
drawings you already have were never changed by the refusal, so they fillet
and chamfer now as they are.

**A solid made from an outline on a tilted plane stands on that plane.** Draw
an outline with the UCS tilted — on a roof pitched at 30°, say — and EXTRUDE,
REVOLVE, SWEEP, LOFT or PRESSPULL used to build the solid standing straight up
from the ground, somewhere else in plan. Now it rises from the outline, along
the roof's slope, wherever the UCS is when you run the command. Editing the
outline later reshapes the solid where it is, and MOVE, ROTATE, MIRROR, SCALE
and COPY carry both together as they do in plan.
- SWEEP's path, LOFT's cross-sections and EXTRUDE's **Path** can be picked by
  typing a point on them while the UCS is tilted; before, the point was looked
  for in the wrong place and "No object at that point" came back.
- LOFT now refuses cross-sections that are not on parallel planes, and says so,
  instead of building a body from them that matched neither.
- A point typed or snapped at EXTRUDE's or PRESSPULL's height prompt (`6,5,5`)
  makes the solid that tall. It came out short by the height of the UCS origin
  above the ground — on a UCS moved up to Z 4, typing a top at Z 5 made a solid
  1 tall.
- **Drawings saved by earlier builds are repaired when you open them.** A
  solid an earlier version stood upright from an outline on a tilted plane is
  rebuilt on that plane, from its outline, and the command line says how many.
  A fillet or chamfer made on such a solid moves with it. The drawing then
  opens with unsaved changes, and every save question says why; save it to
  keep the repair. Solids that were already right are never touched.
- SWEEP (with Alignment on) keeps the swept shape the way you drew it on a UCS
  turned within its plane; it used to come out turned by the UCS's angle.
- A SWEEP rotated or mirrored together with its outline and path stays right
  when the outline is edited afterwards; it used to come back turned by the
  rotation, or the wrong way round after a mirror.

**REVOLVE builds the solid through the outline you drew, whichever side of the
axis it is on.** With the outline on the right of the axis — REVOLVE **Y** on
an outline to the right of the Y axis, or an axis picked from top to bottom —
the solid came out flipped end for end along the axis, so it did not pass
through its own outline. The same thing happened to any revolved solid
mirrored together with its outline, as soon as the outline was edited.
Revolved solids that an earlier version flipped this way are rebuilt when you
open the drawing, from their outline, and the command line says how many; the
drawing then opens with unsaved changes, and every save question says why.
Revolved solids that were already right are never touched.

**FILLETSOLID rounds solids made by REVOLVE.** It refused every one with "This
solid has no size in at least one direction" — the same fault EXTRUDE's solids
had, fixed for them earlier. A revolved rectangle now fillets to the expected
volume.

**On a UCS turned within its plane, shapes made from two corners line up with
it.** With the UCS rotated (UCS Z 30, say), BOX, WEDGE and RECTANGLE drew their
sides along the drawing's own axes instead of the UCS's — a BOX from `1,2` to
`5,4` came out 4.3 by 4.1 instead of 4 by 2, set square to the world — and so
did a rectangular REVCLOUD. PYRAMID's base was turned against the UCS too. All
of them now follow the UCS's X and Y. Also on such a UCS: a taper typed at
EXTRUDE's **Taper** prompt or a twist at SWEEP's **Twist** is the angle you
typed (5 used to taper by 35 on a UCS turned 30°), and REVOLVE's **X** and **Y**
turn about the UCS's own X and Y axes, as other CAD programs' do.

**FILLETSOLID rounds a solid built downward.** A negative height — EXTRUDE
`-12`, or BOX, CYLINDER, CONE or PYRAMID with a negative height — builds the
solid down from the plane you drew on, and FILLETSOLID refused every one with
"This solid has no size in at least one direction". Now it rounds them exactly
as it rounds the same solid built upward, and offers the same largest radius.
CHAMFERSOLID already bevelled them correctly, and still does.

**Typing a file name in Draft's own file chooser opens it.** In OPEN, IMPORT
and every other chooser that opens a file, typing `doors.dxf` in the name
field and pressing **Open** or Enter used to do nothing at all, with no
message; only clicking a row worked. Now the name you type is what opens, even
if a different row is selected:
- a name in the folder you are looking at opens that file;
- a full path (`/home/you/import/doors.dxf`) or a path from the current
  folder (`sub/doors.dxf`, `../import/doors.dxf`) opens that file;
- a folder name or path takes you to that folder;
- a name that is not there says **No file called doors.dxf here** in the
  chooser, and a path that is not there says so too.

The location bar at the top follows the same rule: a path typed there without
a leading `/` (`sub`, `../import`) now starts from the folder you are looking
at. It used to start from the folder Draft itself was started in, which is not
the one on screen.

On Windows both fields take Windows paths: `D:\jobs`, `D:/jobs`, or `D:` alone
for the drive; a network path `\\server\share\jobs`; `\jobs` for the top of
the current drive; and `..\import` with either kind of slash. `..` stops at
the top of a drive or share.

**Draft's file chooser on Windows.**
- It opens in your user folder, with Desktop, Documents, Downloads and
  Pictures down the side. It used to show no places at all and could open at
  the top of the drive instead.
- A file you save, a folder you make with **+ Folder**, and a file you make or
  rename from the right-click menu are named with `\` like the rest of the
  folder, rather than `C:\Users\you/plan.amdr`.
- Files, folders, favorites and recent files are shown by their names, not
  their whole paths, and **Rename** is no longer offered for a file whose name
  you have not changed.

**Renaming a file with the Rename button in the chooser shows the new name at
once.** The list used to go on showing the old name until you moved to
another folder and back.

A typed file opens even when the **Files of type** list would hide it, as it
would through **All files**: IMPORT hands a file it does not recognise to
IDENTIFY. Saving is unchanged.

**The file chooser's "Nothing here matching …" line is translated.** It was
the last English left in the chooser, and showed in English whatever language
Draft was set to.

**MIRROR gives the mirror image of every solid.** A filleted solid, a solid
made by CHAMFERSOLID and a solid imported from a file used to come out of
MIRROR turned round rather than reflected, so an L-shaped one kept its L
facing the same way. A pyramid with an odd number of sides came out a tenth of
a turn off. Now all of them come out as the true mirror image, with the
original kept or erased. MIRROR on a tilted UCS now reflects a solid in the
tilted mirror plane too; before, it landed in the wrong place. A solid
mirrored by an earlier build is not repaired when the drawing opens.

**On a tilted UCS, solids go where they should, and copies stay where you put
them.**
- ROTATE on a tilted UCS turns a solid about the tilted axis. Before, every
  kind of solid came out in the wrong place.
- COPY, PASTE, MIRROR keeping the source, and ROTATE and SCALE with **Copy** no
  longer move the copies. With ELEV at 10, a copy of something at height 0
  used to land at height 10; with the UCS tilted, a copy of a flat line was
  moved onto the tilted plane. SECTION's outlines, INTERFERE's solids, the
  result of UNION, SUBTRACT or INTERSECT on regions, and a face pulled off a
  solid with **Extrude face** had the same fault and are fixed too.
- PASTE puts what it pastes at the point you pick on the UCS, at the current
  elevation. Before, on a tilted UCS, the point was read as if the UCS were
  the plan.
- BOX, WEDGE, CYLINDER, CONE, PYRAMID, SPHERE and TORUS on a tilted UCS are
  created on it, with their height along the UCS Z. Before, they stood
  upright on the plan.
- MIRROR on a surface (a sheet imported from a STEP or 3DM file) gives its
  mirror image. Before, it came out turned round.
- SCALE on a UCS whose origin is not at the world origin's height scales about
  the base point you pick. Before, it scaled about a point off the UCS's
  plane, so everything scaled also moved up or down.
- A solid that an earlier build created or copied on a tilted UCS carries a
  hidden plane setting, which made MOVE, SCALE and ROTATE put it in the wrong
  place afterwards and hid its grips in plan. That setting is now ignored, so
  such solids move correctly. What an earlier build already put in the wrong
  place (a solid created or rotated on a tilted UCS, a copy lifted to the
  current elevation) is not moved back when the drawing opens.

**CHAMFERSOLID shows the base surface in the 3D view.** When it asked "Enter
surface selection option", the face being offered was outlined in the 2D view
but not in the 3D view, and moving the mouse did not bring it back; the edges
already chosen were not drawn at "Select an edge or [Loop]" either, until the
mouse moved. Now the outline is drawn in the 3D view as soon as the question
is asked, **Next** moves it to the other face at once, and the chosen edges
and the bevel preview are there before you touch the mouse.

**With several drawings open, a zoom changes only the one you are looking at.**
Every open tab used to take every ZOOM, PAN and named view, including the
tabs behind the one in front. So after importing two files, going back to the
first could show an empty view, and the zoom shown in the status bar could be
the other tab's (or `0×`). If you then saved that drawing, it reopened on the
empty view. Now the tabs behind stay where you left them, the status bar shows
the zoom of the tab in front as soon as you switch, and a grip left selected
in another tab no longer takes your Enter or Esc.

**A filleted solid stays where the solid was.** A filleted wedge used to move by
half its length and half its width; a filleted revolution stood up on end
instead of lying on its side; a filleted solid that had been rotated drew its
plan outline turned by twice the angle; and a tilted solid came back upright.
All four now keep the source's position, rotation, elevation and tilt.
A drawing saved with any of these is repaired when it opens: the filleted
solid is rebuilt from the solid it was made from, the command line says how
many were rebuilt, and the drawing opens with unsaved changes so that saving
keeps the repair. The save question says why.

**The same for the 3D view.** With several drawings open in 3D, VIEW Front (or
any preset), a named view, PLAN and ORBIT Level turned the 3D views and corner
views of every open drawing, not just the one in front. Now they turn only the
drawing you typed them in, and still turn every 3D view of that drawing.
Also fixed: if you had last clicked the 3D view of a drawing in another tab,
VIEW Save stored that drawing's camera in the drawing in front (and so in its
file), and PLAN, ORBIT Level, UCS View, FLATSHOT and VS worked from, or
restyled, the other drawing's view. They now use the drawing you typed them in.

**In a shared drawing, a layer, style or sheet another drafter deletes now goes
from yours too.** When you had nothing unsent, their deletion was received and
recorded but the layer stayed in your drawing.

**A merge conflict about a style names it in words.** It said `textStyle` or
`dimStyle`; it now says **text style** or **dimension style** (in French,
**style de texte**), and a material conflict says the material's name.

**Draft's icon is the "AD" mark everywhere.** On Linux the window, dock and
taskbar showed a plain purple "A". Small sizes on Windows and macOS showed it
too, and now show the "AD" as well.

**The 3D view hides layers that are off or frozen, inside blocks too.** A
block's parts on a layer you had turned off or frozen vanished from the plan
but still showed, shaded, in the 3D view. They are now hidden there as well,
and come back when the layer is turned on, without reopening the view. A
selected block no longer shows its hidden parts either, and you can no longer
click a part you cannot see in the 3D view.

**PDF plots no longer warn about their fonts.** A plot whose text used an
OpenType font, such as Nimbus Sans, which is what the Standard style uses on
Fedora, labelled that font as the wrong type. Some PDF viewers and checkers
warned about a "mismatch between font type and embedded font file". The font is
now labelled correctly. The text looked the same before and after.

**The command log no longer colours digits inside words as numbers.** In the
font list that STYLE prints for `?`, names such as C059, D050000L and P052 had
their digits coloured as if they were values. Only a number that stands on its
own is coloured now, so words such as 3D and 14px stay plain. A number that is a
separate word of a name, such as the 2 in Noto Sans Symbols 2, is still
coloured.

**DXF exports of dimensions now place their points where other programs
expect them.** Saving as DXF 2000 wrote several kinds of dimension with their
points in the wrong places, so another program reading the file could measure
something different from what Draft showed:
- a **vertical** linear dimension was saved as a horizontal one;
- an **angular** dimension was saved as the wrong kind of angular dimension,
  and one whose sides were picked clockwise could read as the rest of the
  circle (270° instead of 90°);
- a **diameter** dimension read as half its size;
- an **ordinate** dimension had its feature and its origin swapped, so it
  measured 0, and lost whether it was an X or a Y ordinate;
- linear, aligned and radius dimensions had a point off the dimension line or
  away from the arrowhead.

The picture in the file was always Draft's, so these only showed once a
program re-measured or redrew the dimension. Older DXF exports keep the old
points: save them again from Draft.

**Saving a copy of the licence names its file type in your language.** The
file window that "Save a copy…" opens named the file type in English in every
language. Help ▸ License… ▸ Save a copy now saves the licence as plain text and
calls it "License text", "Licence text" in British English and "Texte de
licence" in French; the preview languages show it in English. *(Corrected
2026-10-18: this entry described the licence agreement screen, which 0.6.6 no
longer shows.)*

**Applying a page setup to a sheet is in the drawing's version history.**
Choosing a named page setup for a sheet, or applying the plot dialog's settings
to it, could be undone with U but was never recorded as a version. Going back to
an earlier version with VRESTORE left the sheet issuing under the later page
setup, and VDIFF and a shared drawing never saw the change. It is now recorded
like the sheet's paper size and plot style.

**Going back past a sheet's paper size or plot style no longer clears how it
issues.** Restoring an earlier version with VRESTORE, from before you changed a
sheet's paper size or its plot style table, also cleared the page setup the
sheet issued under and the plot settings applied to it — and the paper size
change took the plot style table with it. Only the field you changed goes back
now.

**A mask no longer goes out of a DXF as a filled hatch.** A mask hides what is
under it, but saving as DXF wrote it as an ordinary hatch: one made with MASK
arrived hatched, and one that came from a file arrived as a solid fill, covering
what it should have revealed as paper. Opening that DXF again in Draft brought
it back as a fill too. A DXF export now leaves masks out, as DWG export already
does, and says so: what a mask hides will show in the exported file.

**Enter at a typed window's corner no longer ends the command.** Typing `W` or
`C` at Select objects and then pressing Enter at "Specify first corner" (or at
the opposite corner) ended the whole command without a word, as if you had
picked nothing. It now drops only the window, says that a window needs two
corners, and asks you to select objects again — as a polygon or fence with too
few points already did.

**ROTATE3D turns about a sloping axis when you give one.** The axis's two
points lost their heights: typing `0,0,0` and then `10,0,10` turned the solid
about the flat line beneath that axis, and a vertical axis typed as two points
(`0,0,0` then `0,0,10`) was refused because "the two points are the same". Each
point now keeps the Z you type or pick in the 3D pane; a point typed without one
is on the current elevation, as before. The same goes for SOLIDEDIT's Rotate.

**Saving as DXF or DWG now says that groups are not kept.** Groups made with
GROUP came apart when a drawing was saved as DXF or DWG: their objects went out
one by one, ungrouped, and the save listed every other loss but that one. The
save now says so, and DWG says how many groups. The objects themselves are
written as before; save as `.amdr` to keep the groups.

### Removed

**Draft no longer looks for, or runs, a DWG converter program.** IMPORT, DWGIN,
a `.dwt` template and IDENTIFY always read a DWG with Draft's own reader. Until
now, every DWG door first looked on your computer for an optional
converter program and ran it if it was there; none was ever published, so for
almost everyone nothing changes. Draft never runs another program to open a
file. **A binary DXF that reaches the DWG door now opens** — one named `.dwg`,
or one IMPORT recognised by its contents — where it used to be refused unless
that converter was installed.

**The licence agreement at first start, and the beta expiry.** Draft opens
straight to your drawing: there is nothing to accept, and a build no longer
stops working after 120 days or warns that it will.

**PLOT's "no sheets yet — make one?" question.** With model-space plotting,
PLOT never needs a sheet to exist, so the question could no longer appear.

**Help ▸ Support Development… no longer answers to the donation service's
name.** Type `SUPPORT` or `DONATE`; it opens the same donation page, and says
"Opening the donation page" as it does.

**Test data cut from real clients' drawings is no longer in the source.** Nothing
changes in the app. For the open-source release, the 38 test files extracted from
real jobs' drawings moved to a private folder outside the repository, and the
names, address and contact details that appeared in the source were replaced with
invented ones. The tests that read those files still run where the folder is (set
`AMDR_PRIVATE_FIXTURES`, or keep it at `~/Dev/Test files`); everywhere else they
skip and say why. See `fixtures/dwg/PROVENANCE.md`. The one 2007-format DWG the
tests read moved there too, so a copy of the source without that folder has no
2007 drawing to test the 2007 reader against.

---

## 0.6.5-beta — 2026-10-01
### Added

**A mover at the grip.** Click a solid's grip in the 3D view and the move tool
appears right at the grip. Click one of its arrows to move only along that
direction, one of its squares to stay in that plane, or its centre to move
freely; the choice holds until you click another, and you can also drag
straight from a handle. The grip starts out moving the way it always did (a face
along its face, a corner in its plane). Tab switches the tool between the face's
own directions and the drawing's. Enter or Space changes what the grip does —
Stretch, Move, Rotate, Scale and Mirror for a corner, radius or height grip — and
the tool shows rings to rotate about or boxes to scale with. Typed values and
snaps follow the direction you chose.

**Solids have grips you can pull.** Select a box and every face gets an arrow:
drag one to push or pull that face, and the opposite face stays put; the top
corners change length and width together. An extrusion's top grip changes its
height and keeps its outline; a cylinder, cone or pyramid has a radius grip and a
height grip. Any other solid — the result of a union or a subtraction, a fillet,
an imported body — has a grip on each large flat face that pushes or pulls it.
The solid previews as you drag, typing a distance works while the grip is hot,
and snapping to another object sets the distance. On a face grip, Space (or
Enter) switches between Push/Pull, Extrude face (a new solid from that face),
Move face, Rotate face, Taper and Offset. Side grips, corners and radii show in
the plan view too.

**Change a text's font from the properties bar.** Select text and the bar now
shows everything about it: text style, **font**, height, justification, bold,
italic, underline, width factor, oblique angle and rotation. Values that come
from the text style say "By style"; a value you have changed on the text is
marked with a coloured edge, and choosing the style's own value again puts it
back under the style. Several texts that disagree show **Varies**, and a change
applies to all of them.

**Select a dimension and the bar shows its text too** — text style, font,
text height, where the text sits (above or centred on the line; centred or at
either end along it) and the dimension's own text, where `<>` stands for the
measurement.

**Set a 3D height by clicking, and watch the solid grow as you move.** At
EXTRUDE's height prompt — and BOX, WEDGE, CYLINDER, CONE, PYRAMID and
PRESS/PULL's — the solid now previews live and follows the pointer, in the 3D
view and the plan. In the 3D view the pointer slides straight up from the
profile, and snapping to a point on another object (the corner of the next
wall's top, say) sets the height to exactly that level. In the plan, a click
sets the height to its distance from the middle of the profile. Typing a number
still works and still wins. What you commit is exactly what the preview showed.

**REVOLVE previews the solid while you place its axis**, so you can see which
side of the profile the axis is on before you click.

**Push a face and watch it move.** SOLID EDIT's Push and Offset, and PRESS/PULL
on a selected face, now show the pushed body and the face's direction as you
move the pointer; in the 3D view the pointer slides along the face's direction,
and a click sets the distance. SOLID EDIT's Rotate shows the turned body too.

**SWEEP, LOFT and FILLET SOLID preview before you commit.** Hover a path and
SWEEP shows the swept solid; LOFT shows the solid through the sections so far
and the one under the pointer; FILLET SOLID shows the rounded body as you move
the radius. These take real computing, so they catch up just behind the pointer
rather than holding it up, and what you commit is what the preview showed.

**Grips have their own colours.** Settings ▸ Drawing ▸ Appearance has a row each
for a grip, a hot (active) grip and the outline a grip shows under the pointer,
and the `GRIPCOLOR` command sets the same (Hot, Hover, Reset). Left empty, they
follow the theme. Before, grips always took the accent colour, so changing the
accent changed every grip.

### Changed

**Side panels open at their narrowest width**, and remember the width you drag
them to. Properties, Layers, the node graph and the list panels each open at
their own minimum; drag one wider and it opens at that width from then on, even
after a restart. Resizing the window no longer stretches them. `WSRESET` forgets
the widths.

**The command line starts at four lines.** Change it in Settings, or drag it:
whichever you did last is kept.

**The licence agreement's subtitle now says which date is which**: "0.6.4 B
(released …) · Beta license agreement, text revised 2026-09-14". The old
"revised …" date read as the app's own release date.

**Objects you pick inside a command are shown greyed out**, in the plan and in
the 3D view, so they read differently from a selection you have made and not
used yet.

**MATCH PROPERTIES uses one selected object as the source.** Select the object
whose look you want, run MATCHPROP, and pick what should match it. (With
several objects selected, you still pick the source and the selection is what
gets matched.)

**TEXT now draws a box.** Pick two corners and type: the text wraps to the
box's width. Want one line at a point, as before? Type `Single` at the first
prompt, or turn on **Single line** on the properties bar; `Box` switches back.
A boxed text saves to DXF and DWG as MTEXT, a single line as TEXT.

**UNION, INTERSECT, FILLET SOLID and INTERFERE use what you have already
selected.** Select the solids, then run the command — it no longer asks you to
pick them again. INTERFERE still asks for its optional second set. SUBTRACT
still asks for both sets in order, on purpose: which body is cut from which
matters too much to guess from a selection.

### Fixed

**A filleted or rounded solid no longer disappears in the Wireframe style.** Its
rounded faces meet without a sharp edge, so there was no line to draw. Wireframe
now also draws each solid's outline as seen from where you are looking, and
redraws it as you orbit.

**A plot respects a font's licence.** Some fonts are marked by their makers as
not to be copied into documents. Draft still lists and draws them, but a plot no
longer puts them in the PDF: that text prints in a standard PDF font, and the
plot tells you which font and why ("does not permit embedding"). A font that
may only be embedded whole is embedded whole.

**A plot no longer says it used a standard font when it embedded yours.** It
said "Plotted with a standard PDF face in place of: …" for a font it had in fact
put in the PDF. When it does fall back, it now names the font rather than the
style's whole font list.

**Draft now uses the fonts installed on a Mac or PC.** Typing `?` at STYLE's
font prompt and the font list on the properties bar now show every font on the
computer — before, both were empty on macOS and Windows. And a plot now embeds
the font the screen shows (Helvetica Neue for the Standard style on a Mac)
instead of printing in a standard PDF look-alike. The system's hidden fonts
(the ones whose names start with a dot) are never offered. A plot no longer
says a font was replaced by itself.

**Pulling a face by clicking no longer prints a 14-digit distance.** The
message shows the distance the way lengths are shown everywhere else.

**Bold, italic and underline chosen on the properties bar with nothing selected
now apply to the next text.** They were remembered and then ignored.

**Picking in the 3D view in the middle of a command no longer strands you.**
After picking a profile for EXTRUDE in the 3D view, Enter and Space did
nothing, so the command could not continue without typing. They work now.

**No move gizmo or grips on objects you pick inside a command.** A profile
picked for EXTRUDE sprouted the 3D move gizmo (or grips, in the plan), and a
click on it at the height prompt started moving or stretching the very outline
being extruded, and Space switched the gizmo to ROTATE instead of finishing the
step. Grips and the gizmo now appear only when no command is running.

### Removed

---

## 0.6.4-beta — 2026-09-24
### Added

**DWG drawings saved in the 2000, 2004 and 2007 formats open.** A DWG older
than 2010 used to be turned away with "re-save it as a 2010 or newer DWG" —
and a 2007 one, for a while before that, was told it might be damaged, which
it was not. Draft now reads these drawings itself: linework, hatches, layers
with their colours and linetypes, blocks and sheets, and their 3D solids and
surfaces. The author's own library model, saved as 2000, 2004 and 2007, comes in
identical to the same model saved as a 2018 DWG, solids and all. Please try
your own older drawings.

**DXF files bring their 3D solids and surfaces.** A DXF's 3D model used to be
left out — every solid and surface was named as not supported. They now come in
exactly as they do from a DWG: in place, shaded in their layer's colour or
their own, each face keeping its exact surface, from DXF files of every version
the reference application writes solids into (2000 to 2018). Flat faces,
cylinders and spheres come in; a solid with another kind of surface — a cone, a
torus, a spline roof — is not imported yet, and the import tells you how many
were left out and why. Tested on a whole library building saved as DXF three
ways: every solid the DWG brings in, the DXF brings in too, in the same place.

**DXF files bring their 3D meshes.** 3D faces, polyface and polygon meshes,
and mesh objects used to be left out of a DXF import — a polyface mesh was
named as not supported, and a 3D face was not read at all. They now come in as
mesh bodies, in place and in their own colour or their layer's. 3D faces that
share corners come in joined as one body, so a solid Draft exported to DXF
(which writes it as 3D faces) comes back as one closed solid instead of a pile
of triangles; the import tells you how many faces were joined. A smoothed mesh
comes in as the coarser mesh its smooth surface is made from, and the import
says so. Please try your own 3D DXF files.

**DWG files bring their 3D solids and surfaces.** Until now a DWG's 3D model
was left behind — a building drawn in 3D arrived as its flat linework only. Its
solids and surfaces now come in too, in place on the plan, shaded in the 3D
view in their layer's colour, or their own if they have one — and a block's
solids in the colours of their own layers, as they already drew in plan.
Each face keeps its exact surface. Boxes, extrusions, columns, spheres and
anything else made of flat faces, cylinders and spheres come in; a solid with
another kind of surface — a spline roof, a torus, a cone — is not imported yet,
and the import tells you how many were left out and why. Solids in DWG files
saved in 2000, 2004 and 2007 are read too. Please try your own 3D DWG models.

**ZOOM Window.** `ZOOM` then `W` asks for two corners, shows the rectangle as
you move, and fits what it encloses to the view — all of it, centred. You can
also skip the `W`: click (or type) a corner straight at ZOOM's first prompt and
it starts a window, while a plain number is still a scale factor. Object snaps
and typed coordinates work for both corners, including `@x,y` from the first.
It works in model space, on a sheet, and inside a viewport you have activated.
Until now `W` was refused as "not a number". A rectangle with no area is refused
with a sentence. One change you may notice: with a drawing's pane switched to
3D, `ZOOM` and `ZE` now say they only move the 2D pane, where before they asked
their question and then did nothing — the wheel zooms the 3D pane.

**3DM models bring their solids and surfaces.** Until now IMPORT of a 3DM file
brought only its curves and points — every Brep, extrusion and surface was
refused, which is most of a real model. A closed one now arrives as a solid and
an open one as a surface, each face keeping its exact surface, and each object
keeping its material. Where the file stores a mesh for every face, that mesh is
what you see, and the import tells you how close it sits to the exact surfaces;
otherwise Draft meshes the faces itself. A body Draft cannot place is named with
the reason — for now, a sphere-like face from a file saved without its meshes.
One thing to know: exporting back to 3DM writes a solid as a mesh and does not
write a surface. Please try your own 3DM models.

**If Draft crashes, your unsaved work can come back.** While a drawing has
unsaved changes, the desktop app now keeps a recovery copy of it every 10
minutes, in its own data folder — your drawing's file is never touched. If
Draft closes without exiting properly (a crash, a power cut, a killed process),
the next launch lists what it kept and lets you Restore, Discard or decide
Later for each drawing. A restored drawing opens unsaved and saves back to its
own file, unless that file was saved after the copy was made, in which case
SAVE asks where to put it. Saving or closing a drawing normally removes its
copy. Settings ▸ Drawing ▸ Recovery turns this off (`AUTOSAVE`) or changes the
minutes (`SAVETIME`) — in the browser version too. Please try it by
force-quitting Draft with unsaved work open, and tell us what the offer looked
like when you started it again.

**The browser version opens your files.** At draft.amalgative.com, IMPORT,
DWGIN, IDENTIFY, NEW FROM TEMPLATE (with a `.dwt`), UNDERLAY and the other
importers now open your browser's own file picker, and you can also drop files
onto the window. DWG, 3DM, DXF (including binary DXF), STL (including binary
STL), SVG, OBJ, STEP, IFC and `.ai` all come in, where before most of them said
they needed the desktop app. Two limits to know: a file you chose is forgotten
when you reload the page, so an underlay attached from one shows its outline
until you choose the file again; and the browser version still cannot open
Draft's own `.amdr` or `.amdt` files, or PACKAGE a drawing. Please try the DWG
and 3DM files you use most.

**The browser version keeps your work if the tab closes.** If you close or
reload the page with unsaved changes, the browser now asks first. And while a
drawing has unsaved changes, a recovery copy of it is kept in your browser
every ten minutes (or as often as Settings ▸ Drawing ▸ Recovery says), and
whenever you switch away from the tab; the next time you open Draft there, it
lists them — Restore, Discard or Later — naming each drawing and when it was
last saved. Two Draft tabs opened together are not both offered the same copy. A
restored drawing opens unsaved, so SAVE asks where to put it and nothing is
overwritten. A drawing you saved with the browser version before this update
is offered the same way, once.

**Saving now keeps a layer's transparency, plot style and nesting.** A
drawing saved and reopened — in the desktop app or the browser — used to come
back with every layer fully opaque, plotting with the default style, and no
longer nested under its parent layer. All three are kept now. Drawings saved
before this update have already lost them and will need them set again; files
saved now still open in older versions of Draft, which simply ignore the three.

**The browser version opens and saves real `.amdr` drawing files.** OPEN
takes a drawing saved by the desktop app, and SAVE downloads a `.amdr` the
desktop app opens — the same file format, history included. The first OPEN or
SAVE in a visit downloads the part of Draft that reads these files (about half
a megabyte), so it can take a moment longer than the rest.

**In Chrome and Edge, the browser version saves back to your file.** OPEN
now uses the browser's own open dialog, and SAVE writes back into the file you
opened — no new copy in your downloads. The browser asks once per visit before
Draft may change a file; allow it, or the drawing stays unsaved and says so.
SAVE AS picks a new file with the browser's save dialog; the old one stays
where it was, because a browser cannot rename or delete files (Draft tells you
so when it happens). Open Recent and the start screen's recent list reopen
these files after a reload, asking permission again. Opening a file that is
already open switches to its tab instead of opening it twice. Dropping a
`.amdr` on the window now OPENS it (it used to be merged into the drawing you
had open); other files are still imported. In Firefox and Safari nothing
changes: OPEN uploads and SAVE downloads a new copy, and the first save of a
visit says so. Command-line messages now name the file (`Saved to Plan.amdr`)
instead of printing an internal code. Please try opening, saving and reopening
a drawing in Chrome, and tell us what the permission prompts looked like.

**The browser version can PRINT.** Print in the plot dialog opens your
browser's own print dialog on the same PDF that PDF… writes. Your printer,
paper tray and number of copies are chosen in that dialog — Draft cannot set
them from a web page, so the plot dialog shows no controls for them. ⚠ Choose
"Actual size" (100 %) there: a browser may otherwise fit the page to the
paper, and the print will not measure to scale. If the browser will not print
from the page, the PDF opens in a new tab or downloads instead, and the
message says which.

**Downloads from the browser version are named and labelled properly.** An
export from a drawing called `Plan` now downloads as `Plan.dxf` (or `.dwg`,
`.stl`, …) rather than `dev-preview.amdr.dxf`, and each file says what kind it
is, so your computer offers to open a DWG with a CAD program instead of a PDF
viewer. EXPORT in the browser writes a DXF; for another format, type its
command — DWGOUT, STLOUT, OBJOUT, 3DMOUT, STEPOUT.

**The AI bridge is switched off in the browser version.** MCPBRIDGE and its
Settings box now say why: a web page must not connect to programs on your
computer. The Assistant panel still works there. The desktop app is unchanged.

**A component's parameters can be named, hidden and given a range — and the
Properties palette edits them.** Select a placed component and type `COMPPARAM`
to call a parameter "Width" instead of `n4.value`, hide one that is only
wiring, show one that was hidden, or limit a number to, say, 24 to 48. INSERT
and COMPEDIT then ask only for the shown parameters, by their names, and refuse
a value outside the range. With one component selected, the Properties palette
has a **Parameters** group with a box for each shown number (a switch for a
Yes/No), which changes that one instance; a value outside the range is refused
there too, and the palette says why under the box, in the same words INSERT
uses. Components you already have show their **number** parameters and hide
the rest until you show them — please check that a component you rely on still
asks for what you expect. A parameter nobody has named is shown as what it is
wired to, such as `radius (n1)`.

**A component can declare exactly the parameters it has — and say what each
number is.** Until now every input of every node in a component was one of its
parameters. `COMPPARAM` now has **Remove**, which stops a parameter being one
(placed components that had their own value for it lose that value, and the
command line says how many; UNDO brings them back), and **Add**, which declares
a node input as a parameter with a name, a kind, a default and a range. Once you
have used either, the component's list is yours: closing the block editor no
longer turns a new node into a parameter — it tells you the node is there, and
`COMPPARAM Add` declares it. **Kind** says what a number is: a **Length** is
asked and shown in your drawing's units (type `3'6"`), an **Angle** takes
`45d30'` and shows in your angle format, and an **Integer** refuses 2.5 at a
prompt and in the Properties palette, and rounds on a grip. Components you
already have are unchanged: every node input is still a parameter, and nothing
changes until you use Add or Remove on one.

**A component's parameter can be worked out from its other parameters.**
`COMPPARAM` now has **Formula**: pick Width, type `Opening + 2*Frame`, and every
placed door works its width out from its own opening and frame. Name the other
parameters as you see them (`[Door width]` in brackets when a name has a
space); a length's formula is in your drawing's units and may use `'` and `"`,
and an angle's is in degrees. A name that is not a parameter, one that is not a
number, and a formula that goes round in a circle are refused with the names —
`Width → Opening → Width`. A parameter a formula sets is no longer asked by
INSERT or COMPEDIT, shows in the Properties palette as a reading with its
formula, and has no grip — the command line says what sets it instead. Placed
components that had their own value for it lose that value, and the command
line says how many; UNDO brings them back. `Formula` then `Clear` makes it
typeable again, at the value it had. Renaming a parameter does not break a
formula that uses it, and `COMPPARAM` now warns about a parameter nothing uses —
no wire and no formula — which is usually a leftover.

**An IFC file whose text contains an escape Draft could not decode now says so.**
Some IFC files write special characters as escape sequences; where Draft cannot
turn one back into the character, the text keeps the escape itself — `\S\` and
the like — and until now nothing told you. Draft reports how many text values
are affected, as an error, because a wrong piece of text looks like data and is
easy to quote without noticing.

**Saving as DWG now keeps your text.** Until now every piece of text was left
out of a DWG, and the save said so. Text now goes out as native DWG text, in its
own text style, on its own layer, at its height and angle: notes anchored top,
middle or bottom arrive as one multiline text with their line breaks and wrap
width; text anchored on its baseline arrives as single-line text. Where
something cannot travel, the save tells you — a baseline-anchored note of
several lines is split into one text per line (anchor it top, middle or bottom
to keep it whole), and a wrap width on baseline text, some inline formatting,
fields, background masks and attribute definitions are each named. ⚠ No copy
of the reference application has yet opened a Draft DWG with text in it; please
report anything that looks misplaced, mis-sized or in the wrong font.

**Saving as DWG now keeps your blocks.** Until now every block reference was
left out of a DWG, so a drawing built from symbols lost all of them. Each block
now goes out as a block of the same name, with its base point and contents, and
each placement as a block reference at its point, angle, scale and layer —
blocks inside blocks included. A component goes out as ordinary blocks showing
what each placement currently draws, one per set of values in use, and can no
longer be retuned from the file. The save names what does not travel:
references to other files, clipping boundaries
(the reference arrives whole), a block name with a character a DWG name cannot
hold (it is renamed), and objects on layer 0 inside a block placed on another
layer — in the DWG those take the placement's layer colour, where Draft keeps
layer 0's. The reference application's 2027 release has opened one: the check
found no errors, and both placements listed at the right point, scale and angle.

**Saving as DWG now keeps ellipses, splines and hatches.** Until now all three
were left out of a DWG and named as missing. Ellipses and elliptical arcs go out
exactly. A spline goes out as exactly the curve Draft draws; one you drew
through points arrives as a control-point spline, so whoever opens the file
edits it by its control points, and the save says so. Hatches go out with their
pattern, angle, scale, origin and islands, a solid fill as a solid fill, and a
pattern your drawing defines itself travels with it. The save names what does
not travel: a hatch's link to its boundary (it keeps its shape and stops
following the boundary), masks (not written — what they hide will show), a solid
fill's own colour, and a pattern the drawing does not define (written as the
solid fill Draft draws for it). The reference application's 2027 release has
opened one: the check found no errors, both ellipses and the spline listed as
written, and both hatch areas came out right, the island left empty.

**Saving as DWG now keeps attributes.** Until now a block's attribute
definitions were left out of a DWG, and every placement lost the values typed
into it — a room tag arrived as an empty rectangle and a title block as a frame
with no fields — and the save said so. Each attribute definition now goes out
as one, with its tag, default value, style, size, angle and alignment, and
whether it is invisible, constant, verify or preset; and each placement
carries its own values, placed where Draft draws them, so they can be edited
and extracted in the program that opens the file. A constant attribute travels
with its block rather than with each placement. The save names what does not
travel: an attribute value of more than one line keeps only its first.
The reference application's 2027 release has opened one: the check found no
errors and the values showed on both placements, but editing them and the
invisible one have not been checked there yet; please report a value that is
missing, misplaced or shown twice, an invisible one that shows, or a placement
the reference application says has no attributes to edit.

**Saving as DWG now keeps linear dimensions and your dimension styles.** Until
now every dimension was left out of a DWG, and the save said so. A linear
dimension — horizontal or vertical — now goes out as a real dimension: the two
points it measures, where its line sits, its measurement and any text you typed
over it, drawn exactly as Draft draws it, so it reads the same and can still be
stretched, edited and restyled in the program that opens the file. Every
dimension style in the drawing goes out too — its arrow size, text height and
gap, extension lines, where the text sits, its colours and line widths, its
prefix and suffix, and the number format your units give it — and becomes the
current style there. The save names what does not travel: aligned, angular,
radius, diameter, ordinate and the other kinds of dimension (not written yet,
one kind at a time to come); a dimension's link to the geometry it measures (it
keeps its picture and number and stops following); a dimension's own settings
on top of its style, a background mask behind its text, and annotative scaling;
and, in a style, arrowheads other than closed filled ones, different text
directions for angular and linear dimensions, variations by type, and a line
width the file cannot hold. The reference application's 2027 release has opened
one: the check found no errors, the style arrived with no overrides, both
dimensions listed as written, and stretching one redrew it at the new length
with the same text. Its arrowheads now match the reference application's
proportions too (below). Please report one that is missing, measures the wrong
number, or moves its text when you edit it.

**Importing a 3DM model now keeps its materials.** Draft does not show
materials yet, but it now keeps every material in a `.3dm` — colours, shine,
transparency, reflection, the physically-based settings and the file paths of any
textures — saves them in your drawing, and writes them back when you export to
3DM, each object keeping its own. Anything a material carried that Draft cannot
keep yet (a link to a render material of the CAD program whose native format
3DM is, a layer's material, how a texture wraps) is listed after the import
rather than dropped quietly. A model Draft cannot read any geometry from now
also says it left its materials behind.

**PROFILECHECK tells you whether a selection will cut on a laser, before you
export it.** Type PROFILECHECK, or find it on the ribbon's Modify tab under
CAM, and select the outlines. It says how many closed shapes are parts and how
many are holes in them, which ones run the wrong way round (parts should run anticlockwise, holes clockwise), and every outline
that does not close, with the size of its gap and where both ends are. It also
reports lines or arcs lying on top of each other, paths that cross, and circles
drawn as short straight segments, which a laser cuts as visible flats. It looks
inside block references. It does not look at text, dimensions, hatches, 3D
objects or anything drawn on another plane, and it lists which of those it
skipped. It changes nothing in the drawing.

**PROFILEOUT writes a DXF for laser software from the outlines you select.**
Type PROFILEOUT, or find it beside PROFILECHECK under CAM, select the outlines
and press Enter at the gap prompt. Block references are broken up, text,
dimensions and hatches are left out (and listed), lines and arcs that meet end to
end become one closed outline with the arcs kept as true arcs, parts run
anticlockwise and holes clockwise, and the drawing's unit is written. Small gaps
are closed in the file only — never in your drawing — up to the size the prompt
offers (a ten-thousandth of the drawing's extent) or any size you type; every gap
it closes is listed with its size and where. A gap bigger than that is written
open and listed. It refuses, and says where, when a laser would cut the wrong
thing without complaint: an outline that crosses itself, or two outlines that
touch, cross or share an edge. EXPORT has a new **Laser profiles**
row that does the same for everything visible in the drawing. The DXF version
follows DXFVERSION.

**PROFILEOUT now allows for the laser's kerf, so parts come out the size you
drew.** After the gap prompt, PROFILEOUT asks for the kerf — the width the beam
burns away, in your drawing's unit. Outlines of parts are moved outward by half
of it and holes inward by half, so a 100 × 50 plate cut with a 0.2 kerf is
written as a 100.2 × 50.2 outline and measures 100 × 50 when it falls out; a
Ø20 hole is written at radius 9.9. Arcs and circles stay true arcs, outside
corners are rounded by half the kerf (which is what a round beam cuts anyway),
and open lines such as score or etch lines are cut on the line, not moved. It
refuses, and says where and how wide, when a slot, notch or hole is narrower than
the kerf, and when two outlines would run into each other once moved. The kerf
you type is remembered, and EXPORT's **Laser profiles** row uses it; every
export says which kerf it used. A kerf of 0 (the default) writes exactly what it
wrote before. Please measure a cut part if you can.

**PROFILESVG writes the same laser cut as an SVG.** Type PROFILESVG, or find it
beside PROFILEOUT under CAM; it asks the same two questions and writes the same
outlines — healed, cut once, the right way round and allowed for the kerf — as
an SVG file at its real size: a 100 × 50 mm plate is a file 100 mm × 50 mm wide,
and an inch drawing is written in inches. Arcs stay true arcs. Each layer is a
group drawn in the layer's colour, so your laser software can give CUT and ETCH
layers their own settings. A drawing with no unit is written as millimeters, and
the export says so. EXPORT has a matching **Laser profiles (SVG)** row.

**The laser export cuts every line once.** A line drawn twice, two lines that
overlap, a line drawn over a part's edge or a whole outline drawn twice would
have been cut twice — and a duplicate outline was refused. Now the second copy
is left out of the file (never out of your drawing) and each one is listed with
its length and where. Two outlines that share an edge are still refused, because
cutting that edge once would leave one of them without an inside.

**Ellipses and splines go to the laser as smooth arcs.** They used to be written
as many short straight segments. Now each is written as arcs that meet without a
corner, within a hundred-thousandth of the drawing's extent of the curve you
drew, so the kerf offsets them smoothly too. The export says how many arcs, and
within what.

### Changed

**Arrowheads now match the reference application's proportions.** A closed
filled arrowhead — the default — is as long as your style's arrow size and a
third of that wide: half as wide as before, the shape the reference application
draws. It is the same on screen, on paper, and in the DXF and DWG files you
save, so a dimension the reference application redraws now looks like the ones
it has not touched. The dimension line now stops at the back of each arrowhead
instead of running under it to the tip, so a heavy line no longer shows beside
the slimmer point. Open arrowheads, dots and architectural ticks are unchanged.

**New application icon.** The Draft "AD" mark in the dock, the Start menu and
the installer, and a simplified "A" at the smallest sizes — taskbar, window title
and file lists — where the full mark is too small to read.

**STEP import is about a third faster.** Draft was reading and meshing every
STEP file one more time than it needed to. FreeCAD's `linkrods.step` now
imports in about 4.6 seconds instead of 6.7 on our test machine. Everything the
import places and tells you is unchanged. Files that import nothing — a body
held back because some of its faces could not be built — take as long as
before.

**Freeform (B-spline) faces in STEP parts are drawn with far fewer triangles, at the same accuracy** — one of Draft's test parts went from 1,352 to 188.

### Fixed

**A block in the 3D view draws in its own colours.** The 3D view painted
everything inside a block the block's own colour, so a block of steel and glass
shaded one flat grey while the plan showed it steel and glass. Each part now
shades and outlines in the colour it draws in plan: its layer's, its own, or —
set to ByBlock — the block's.

**Some DWG layers opened white, or were left off the plot.** A layer given its
own lineweight in the reference application could lose its colour when a DWG was
opened: its objects drew white or grey instead of the layer's colour — yellow
trees and a yellow façade hatch in an elevation came in white and grey. Other
layers in the same drawing kept their colour but were marked as not plotting, so
they were missing from every plot and PDF. Layers now open with the colour and
plot setting the reference application saved. A DWG already opened and saved as
an `.amdr` keeps what it was given then; open the DWG again to get the right
colours. This was in 0.6.3.

**A hatch plotted with the wrong spacing when the drawing defines its own
pattern.** If a drawing carries its own version of a pattern that Draft also
ships — a `NET` from the reference application, for example — the screen drew
the drawing's pattern but plots and PDFs used Draft's, so a fine hatch plotted
as a few widely spaced lines. Plots now use the drawing's pattern, as the screen
does. This was in 0.6.3.

**A 2007 drawing was reported as possibly damaged.** Opening or importing a DWG
saved in the 2007–2009 format said the file "may be damaged" and suggested a
converter. The file was fine: Draft does not read that format, and it offers no
converter. It now says which format the drawing is in and that Draft reads DWG
from the 2010 format onward, and asks you to re-save it from the program that
wrote it as a 2010 or newer DWG, or as a DXF. A 2004–2006 drawing Draft cannot
read gets the same message, and the message for older drawings no longer claims
Draft reads the 2004 format. A 2010 or newer DWG that will not read still says
it may be damaged, and now suggests a DXF re-save instead of a converter. This
was in 0.6.3.

**A plot stamp set on a page setup came back empty after reopening.** A stamp
turned on in the Plot dialog — the drawing name, sheet, date and the rest — was
saved in the file, both on a named page setup and on a sheet's own "Apply to
Layout" settings, but was left behind when the drawing was opened again, so a
"check print" setup plotted with no stamp and the next save lost it for good.
It now comes back exactly as you set it. A stamp already lost that way was
saved over and has to be set again; a file that was only opened, never saved
again, still has it. This was in 0.6.3.

**What you draw by hand inside a component now shows in every copy of it.** A
line (or any other object) drawn in a component's block editor beside what its
graph makes was saved into the component but left out of every placed copy — on
screen, when exploded, and in a copy with its own values exported to DXF or
DWG — while the component's own DXF block kept it. Every copy now draws it,
whatever its parameters; it stays where you drew it, since only the graph's
geometry follows Width and the others. Please check a component you built with
extra lines in it.

**EXPLODE counts what it made correctly.** It said "exploded into 1 objects",
and in French miscounted what it skipped as well.

**HATCH by pick point fills an island inside an island.** Picking inside a
square that held a circle, with a smaller square inside the circle, found the
circle as an island but not the square inside it — so the Normal style, which
should fill the inner square again, left it empty, and the hatch said "1
island". Selecting the same three shapes worked. A pick point now finds every
shape nested inside, however deep, and the island style decides what is
filled: Normal fills the inner square, Outer leaves it empty, Ignore fills
everything. The hatch keeps this when a wall moves, and DXF and DWG files carry
the inner square too. This was in 0.6.3.

**A clipped block no longer blames R12 on a DXF R2000 export.** Exporting a
drawing with a clipped block or reference (XCLIP) said the clip was dropped
because "R12 has no SPATIAL_FILTER" — on every export, R2000 included. The
reason it gives now is the true one: Draft does not write the clipping boundary
at any DXF version, so the whole reference goes out, and saving as another
version will not change that.

**A DXF's dimensions keep their arrowheads.** Every arrowhead of a dimension
exported to DXF was written as a small filled triangle, whatever its style
said — so architectural ticks, open arrows and dots all arrived as solid
triangles, and a style with no arrowheads arrived with them. Each is now the
shape Draft draws: a tick as a slash, an open arrow as two strokes, a dot as a
filled dot, and none as nothing. A DXF and a DWG of the same drawing now draw
their dimensions from one list.

**Attribute definitions from a DWG sit where they were placed and show their
default.** A centred or right-aligned attribute definition read from a DWG was
placed where the reference application had computed the left end of its text —
off by half its width or more — and showed its prompt where it should have shown
its default value. A DXF of the same drawing had both right. Both are fixed, and
a DWG and its DXF now bring in exactly the same texts. And a block whose attribute
definitions share a name — a title block's revision rows — kept each row's own
value from a DWG only when the file listed the block before its placements; it
now does whatever the order, which Draft's own DWGs need.

**Exports and SAVE AS offer the name on the tab.** A drawing opened from
`Site plan.amdr` whose drawing had been created as `Drawing1` offered
`Drawing1.dwg` to DWGOUT — and `Drawing1` to every other export, PLOT's PDF,
PACKAGE and SAVE AS — because the default came from the name stored inside
the file rather than the file's own name. They now offer `Site plan`, in the
desktop app and the browser alike.

**Error messages no longer say "Error:" twice.** A failed save read "Save
failed: Error: …", the program's own label for the failure inside your
sentence; it now gives just the reason. The same for every other command that
quotes one.

**The startup message no longer tells you to press F1.** It said "press F1",
and F1 did nothing. It now says to type HELP, which lists every command, or
explains one when you type its name. F1 is deliberately left unbound.

**PLUGINS no longer says your plugins loaded.** It reported "3 plugins loaded"
for a folder of scripts that Draft had only listed — this version does not run
plugins at all. It now says how many it found, and that none of them runs yet.
The Plugin folder setting's description said the same untrue thing, and that
the folder was read when Draft starts; it is read only when you run PLUGINS.

**The save chooser is titled in your language.** Exporting a DXF, a CSV, a
ZIP or laser profiles — and saving a drawing — opened a chooser titled in
English ("Save DXF") whatever language Draft was set to. It is translated now,
and so is the "Amalgative drawing" format name inside it.

**Show in Folder explains itself in your language in the browser.** Where
there is no file manager to open, it answered with an English fragment
whatever language Draft was set to. It now says, in a full translated sentence,
that Show in Folder needs the desktop app.

**Hatches with islands draw the region their island style says, and hatch
patterns stay where they were placed.** Four things were wrong, none of them
reported. A hatch whose islands were listed before its boundary, or which
covered several separate areas, was drawn inside out or partly missing — 40 of
the 42 multi-area hatches in one of the test drawings. A solid fill ignored its
island style on screen and on the plot, cutting holes the saved file did not.
A hatch's pattern origin was dropped when saving DXF and when opening DXF or
DWG, so patterns came back shifted by up to one spacing — in the test drawings,
115 of 142 patterned hatches have an origin away from zero. And saving DXF
wrote a solid fill in its layer's colour instead of its own fill colour, and
turned a pattern the drawing does not define into a solid fill without a word;
the fill colour is now written, and the pattern is named in the export
message. Please check hatches in your own drawings, especially ones with
islands.

**A hatch saved as DWG keeps its island style in programs that read it from
the boundaries.** Saving as DWG marked every boundary of a hatch — islands
included — as an outer boundary. A program that applies the Outer or Ignore
island style by those marks then drew the hatch as Normal: an Ignore hatch
with holes in it, for instance. Each boundary is now marked by how it is
nested, the way the reference application's own drawings mark it and the way
saving as DXF already did. Hatches with the Normal style, and hatches without
islands, draw exactly as before.

**Renaming a layer or a style now renames it on every sheet, not only the one
on screen.** RENAME of a layer, a text style or a dimension style used to change
only the objects in the space you were looking at: renamed from the model, a
sheet's objects stayed on a layer that no longer existed; renamed from a sheet,
the model's text kept a style that no longer existed and quietly drew as
Standard. Every space is renamed now, and UNDO puts each object back where it
was.

**XREF Detach now detaches the reference from the whole drawing.** With the
reference placed both in the model and on a sheet, Detach removed only the
copies in the space you were in, kept the reference itself — and said it had
detached it. It now removes every copy on every sheet along with the reference,
and UNDO puts each back on its own sheet. If the reference is placed inside
another block, Detach now refuses, names that block, and changes nothing;
before, it removed the copies in the drawing, kept the reference, and still
said it had detached it.

**ATTEXT's "all" now reads model space, whichever tab is showing, and says so.**
Pressing Enter at ATTEXT's selection prompt read only the tab on screen, so
from a sheet it extracted the title block and none of the doors. It now reads
model space and says that is what it read; references on a sheet are extracted
by selecting them. ATTEXT is also no longer greyed out on an empty sheet when
the model has blocks with attributes.

**The annotation scale's message now counts every sheet.** Changing the
annotation scale resizes annotative objects everywhere, but the message counted
only those in the tab on screen.

**Closing a block edit while its sheet tab was showing no longer empties the
block.** The block editor's tab has a sheet like any drawing; running BCLOSE
with that sheet on screen saved the sheet's contents — usually nothing — as the
block, at every insertion. The block's own geometry is saved now whichever tab
is showing.

**BCLOSE is now in the drawing's version history.** Saving a block edit changed
the block everywhere it is placed but left no entry in VERSIONS, so VDIFF could
not see it and a merge with another branch could quietly keep the old block.

**Two block-editor tabs no longer bring back a component value you removed.**
With a wall block that places a door open in one tab and the door open in
another, deleting one of the door's parameters removed its value from the door
in the wall — until the wall's tab closed and wrote its old copy back. The
value now stays removed, while anything you changed in the wall's tab is kept.

**Importing a drawing file as a block takes its model, whichever tab it was
saved on.** A symbol file saved with a sheet open came in as that sheet's
contents — typically the title block — instead of the symbol.

**SHARE's warning about objects drawn before sharing now counts the whole
drawing.** Shared with an empty sheet on screen, it counted nothing and said
nothing, though every object in the model was just as much at risk.

**3DM models arrive at their real size, and 3DM files Draft writes say their
units.** IMPORT of a 3DM file used to take the model's numbers as they were, so
a model drawn in millimetres landed in an inch drawing 25.4 times too big. Now
everything it brings — curves, points, solids and surfaces — is converted into
your drawing's units, and the command line says what the model was drawn in and
what it became. A model that states no unit, or uses custom units, arrives
unchanged and says so. The other way round, every 3DM file Draft wrote claimed
to be in millimetres whatever your drawing was in, so an inch drawing opened in
other 3D software 25.4 times too small; the file now states your drawing's
units. Please try a millimetre model in an inch drawing, and send one back.

**Draft reads its own 3DM files back, solids included.** 3DMOUT writes each
solid as a mesh, and IMPORT of a 3DM file refused every mesh — so a drawing of
solids sent out to 3DM and brought back arrived empty, with "Not imported:
Mesh". A mesh in a 3DM file, Draft's or anyone's, now arrives as a mesh body on
its own layer, with its own material, in your drawing's units, and the command
line says how many triangles came. A mesh that does not close arrives as a
surface with no volume and is named as one; normals, colours and texture
coordinates stored on a mesh are not kept, and that is said too. 3DMOUT also
writes a mesh's corners at full precision now — it used to round them, so a
solid 12 metres from the origin came back half a micrometre off. Please try
exporting a drawing of solids to 3DM and importing it again.

**Unit messages on import say what happened.** A 3DM model drawn in the same
units as your drawing used to be reported as "converted" to them; it now says
it arrived at its own size. And the STEP and IFC messages wrote units with a
capital letter in the middle of a sentence ("drawn in Millimeters"), unlike the
3DM one; all three now write them in lower case, in French too.

**Outlines with small rounded corners are no longer refused as crossing
themselves.** PROFILECHECK, PROFILEOUT and REGION could report a rectangle with
small fillets — 0.1 on a 10 × 10 square, for example — as "crossing itself" at
a corner where a straight edge runs smoothly into an arc, depending on the exact
size and angle. Such outlines are now accepted; real crossings are still found.

**A block stretched more one way than the other now draws at its real shape.**
A block inserted twice as wide as it is tall — a stretched title block, a
scaled detail, many blocks from the reference application's files — was drawn
twice as big both ways: a circle inside it stayed a circle where the reference
application draws an ellipse, and text came out twice as tall instead of twice
as wide. The screen, the plot, snapping, picking, EXPLODE and the laser profile
check now all use the stretched shape: circles and arcs become ellipses, text is
widened, and a curved polyline segment becomes an elliptical arc. The file Draft
saved was always right; it was Draft's own picture of it that was wrong. The
import message saying such blocks "arrived the wrong shape" is gone, because
they no longer do. A few things can only be approximated under a stretch — a
hatch pattern's lines, a region's curved edges, tables and arrays inside the
block — and the laser export still refuses a block holding a curved region
rather than cut its facets.

**Objects on layer 0 inside a block now take the block's layer, as in other CAD
programs.** A door block drawn on layer 0 and inserted on a red layer drew in
layer 0's colour instead of red — which, in most DWG and DXF drawings, was most of
every block. It now draws, plots and exports in the reference's layer colour,
linetype and lineweight, and shows or hides with that layer. Parts of a block on
a layer you have turned off or frozen are now hidden too; before, they still
showed.

**Parts of a block set to "ByBlock" now take the colour of the block they are
in.** Colour, lineweight and linetype set to ByBlock in a DWG or DXF were read as
"ByLayer", so those parts drew in their own layer's colour rather than the
block reference's. Inside a block within a block, a ByBlock part now takes the
inner block's colour, not the outer one's. Block references read from a DWG
also keep their own colour, lineweight and linetype, which they lost before.
DXF files Draft writes now keep ByBlock lineweight and linetype as well. The
DWG export message about layer-0 objects "taking the reference's layer in the
DWG file" is gone, because Draft now draws them the same way.

**Changing a component in the block editor now changes the components you have
placed.** Until now, a number changed inside a component's graph — a door's
width from 36 to 50, say — made no difference once you closed the block editor:
every door went on drawing 36. And a component started with `COMPNEW` had no
parameters at all, so INSERT and COMPEDIT asked nothing and COMPEDIT called it
an ordinary block. Closing the block editor now brings the parameters up to date
with the graph: a changed value becomes the new default, and every placed
component that you never gave its own value follows it (ones you did keep
theirs); a number you added appears as a new parameter; names, hidden
parameters and ranges you set with COMPPARAM are kept. If you **deleted** a node
whose parameter some placed components had their own value for, those values
are removed with it and the command line says how many — UNDO brings them back.
If a new value falls outside a range you set, both are kept and you are warned.

**Pressing Enter at a component's Yes/No question no longer cancels.** When
INSERT or COMPEDIT asked a Yes/No parameter you had shown — `Swing <Yes>` —
pressing Enter to keep Yes threw away the whole command. Enter now keeps the
answer shown.

**Opening a drawing no longer loses its images.** Since 0.6.0, a drawing with
raster images in it — photos, scans, logos brought in from a DXF — opened with
every image shown as an empty frame, and saving it afterwards wrote the file
without them, so the pictures were gone for good from that copy. The file you
saved before opening was complete; it was opening that lost them, and nothing
said so. Images now come back when you open the drawing. If you opened and
re-saved such a drawing in an earlier beta, that copy has lost them: open an
older copy, or import the original DXF again.

**The reference application's AUDIT no longer finds two errors in every DWG Draft
writes.** AUDIT reported the `ByBlock` and `ByLayer` linetypes as having the
wrong names. The names were right; the linetype table listed the two in the
opposite order to the one the reference application uses to tell them apart, so
it took each for the other. Files open as before; AUDIT should now report no
errors. If you saved a Draft DWG from the reference application, the swap may
have been carried into that copy.

**Saving a drawing now keeps three settings it used to drop.** The hatch gap
tolerance (`HPGAPTOL`), whether construction lines bound a hatch (`HPXLINE`),
and whether annotative objects show at scales they do not support
(`ANNOALLVISIBLE`) belong to the drawing, but none was written to the file, so
every save and reopen put them back to their defaults without saying so — after
reopening, a hatch picked inside the same small gap found no boundary, and
annotative labels you had hidden came back. They are saved with the drawing
now. A drawing saved before this opens with the defaults, as it always has; set
them again once and save.

**Importing a STEP file now tells you when a body is less accurate than it
should be.** Draft asks for curved faces to be drawn within 0.05 mm of their
true surface. Where a body could not be drawn that closely, it was placed with
nothing said. The import now says how many bodies (or which one, when the file
names it), how far off they are and what was aimed for, in your drawing's
units. The body is still placed and usable; only its triangles are coarser than
asked. A very small rounded corner — a 0.15 mm fillet on an electronic part,
for example — is one cause.

**Saving as DWG now tells you when an object's own lineweight or linetype is
replaced by its layer's.** Draft's DWG writer gives every object its layer's
colour, linetype and lineweight. It already said so for colour; for linetype and
lineweight it said nothing, so a line you had made thicker or dashed arrived
plain in the reference application without warning. Nothing about the file
changes — you are now told what it does.

**Hidden objects stay hidden in a DWG, and an object's own transparency goes
with it.** Every object you had hidden arrived visible in a saved DWG, and every
object's own transparency was dropped, both with nothing said. Both are now
written into the file. An object's thickness, and an object raised off or tilted
out of the XY plane, still cannot be written to a DWG — they arrive flat — and
the save now says so instead of saying nothing.

**Saving as DXF keeps underlining and wrap widths, and names the formatting it
cannot keep.** Underlined words inside a text now arrive underlined, in DXF and
in DWG alike. A one-line note anchored top, middle or bottom keeps its wrap
width. Where the file cannot carry something, the save now tells you: a wrap
width on baseline-anchored text or in R12, bold or italic set without a font, and
underlining set on a text style.

**Correction to the 0.6.3 notes below.** They said lineweights "arrive intact"
in the reference application. What was checked is that a layer left at the
default lineweight arrives as the default. A lineweight you set yourself — on a
layer or on an object — is not written; Draft tells you when that happens.

**More STEP parts import whole.** Draft now uses geometry kernel 0.0.2, which
reads three shapes it used to get wrong: a full circle that does not start at
its zero point, a cone past its tip, and a spindle torus. A part whose faces
were refused for those reasons was left out entirely, because Draft never
places half a solid. One of Draft's own test parts, a NIST reference model,
went from importing nothing to importing all six faces.

**STEP import says what it leaves out, and names an impossible number.** A STEP
file can carry curves, points or surfaces outside its solids — a wireframe, or
construction geometry. Draft does not import those yet, and until now it left
them out without a word; it now tells you they were in the file and were not
imported. A file holding a number too large to be a real measurement (such as
`1.E400`) is now refused with a sentence saying exactly that — before, such a
file could import with nonsense coordinates. Small rounded corners that were
drawn slightly coarser than asked now meet the accuracy, and curved faces are
drawn with fewer triangles at the same accuracy.

**FILLET on a solid now names every shape it can round.** When it declined a
solid it listed five kinds that work; wedges and pyramids work too, and now
appear. The French message also told you to *dismiss* the solids
a mesh was built from ("congédiez") rather than fillet them.

### Removed

---

## 0.6.3-beta — 2026-09-22
### Added

**Draft writes DWG.** `DWGOUT` saves the drawing as a `.dwg` — the format owner's
own format, written natively, with no converter to install. A file Draft wrote was
opened in the reference application (its 2027 release) on 2026-09-19.

⚠ **Lines, circles, arcs, points and polylines only**, plus your layers with
their colour, lock, freeze and plot settings. Everything else is **refused and
named** rather than approximated — it is not converted badly, it is not there,
and saving tells you exactly what it left behind. Use `.dxf` for a drawing this
cannot carry.

⚠ **A polyline with curved segments comes out as separate lines and arcs.** It
keeps its shape; it stops being one object. That is counted and reported too.

✅ **Verified in the reference application's 2027 release on 2026-09-20**, not
just against our own reader: the file opens with no error, and the geometry,
layer colours, **frozen layers**, lineweights, plot style and unit format all
arrive intact. (Whether locked layers arrive locked is still being confirmed.)

**Reading more file formats.** Draft now opens:

- **AI files (`.ai`)** — a modern `.ai` is a PDF inside, and Draft reads it as
  one. ⚠ Most of a typical `.ai` is artwork rather than geometry, and Draft
  names what it could not bring in.
- **Binary DXF** — the compact form of DXF, read directly.
- **STL and OBJ** — mesh files, as meshes.
- **IFC** — a building model arrives as its plan, and Draft names everything it
  left behind rather than quietly dropping it.
- **SVG text** — `<text>` in an imported SVG arrives as Draft text you can edit,
  in a text style you choose, rather than as unselectable outlines.

**Draft writes STEP and `.3dm`.** `STEPOUT` for STEP, and a `.3dm` writer for
the 3DM format. 3DM also carries layer colour, visibility and lock now, and
reports what it could not carry.

**Text styles remember a font STACK, not one font name.** A style storing a bare
name opens wrong on a machine that lacks that font. The font prompt now lists
what **this** machine actually has instead of asking you to type a name, and a
font your machine lacks is **named** when a drawing wants it rather than
silently swapped.

**Construction lines can bound a hatch** — `HPXLINE`, in the Format menu.

⚠ **It ships OFF, and that is not the more correct setting.** Conventional CAD
programs do treat a construction line as a boundary. It is off because
construction lines are scaffolding, and a hatch that fills a region you never
drew is worse than one that refuses. Turn it on per drawing.

**FILLET works on wedges and pyramids.**

**The properties bar docks to any edge** — `PROPBARDOCK`.

**Lineweight shows in the 3D pane**, and **transparency now reaches all three**
of the screen, the printed sheet and the exported file, rather than only the
screen.

**The command-line transcript can be copied** — right-click for Copy and Copy
all.

### Changed

**Borders and the light theme meet WCAG contrast.** Every theme preset's
contrast is now pinned, and the seven places where a border alone identifies a
control meet WCAG 1.4.11's 3:1.

**Packaging.** The `.deb` and `.rpm` carry a copyright file and a real `.amdr`
file association, verified in a built package rather than asserted.

### Fixed

**DWG files Draft wrote were refused by the reference application over two
missing bytes.** Every `.dwg` Draft produced ended one byte short of what the
format requires.

**Every DWG Draft wrote declared its units as inches**, whatever the drawing
was set to — so a millimetre drawing opened as inches elsewhere. Likewise every
DXF left declaring no unit at all.

**And every DWG asked the reference application to show coordinates in feet and
inches**, whatever length format you had set. A decimal drawing — which is
Draft's default — opened reading `0'-0 11/32"`. Your length and angle format,
and their precision, now go into the file: decimal, scientific, engineering,
architectural or fractional, as you set them.

**Blocks in a DWG also claimed to be in inches** regardless of the drawing,
which is what decides how a block rescales when it is inserted somewhere
else.

**Opening a Draft DWG reported "Could not open plot style dictionary."** The
file declared named plot styles and shipped no table to use.

**Every entity in a Draft DWG carried a 0.00 mm lineweight nobody chose** — a
hairline override on every line, instead of "use the layer's".

**A DWG's external references reported the wrong state**, reading "unresolved"
from a flag that means "not loaded", and a reference's overlay mode was taken
from the wrong place.

**A text style could name a font file that exists on no machine.**

**Every layer in an imported DXF arrived plottable**, including the ones marked
not to plot — so a sheet printed layers the drawing said to leave out.

**A mesh in a DXF imported as a single line through its vertex cloud**, and
said nothing.

**The commonest reason a DXF is rejected had no guard** — only a comment
describing it.

**The DOTS linetype was drawn at twice the conventional spacing.**

**Exporting `.3dm` died on any drawing with a filleted outline.**

**Two silent wrong answers in geometry**: a crossing that could not be reached,
and a tie that nothing decided.

### Removed

**The two third-party DWG converters are gone entirely.** Draft reads DWG with
its own reader, and writes DWG itself. Nothing external to install, and Draft no
longer advertises converters it does not use — including a refusal message that
still told drafters to install one Draft had already removed.

---

## 0.6.2-beta — 2026-09-15
### Added

**macOS.** Draft runs on Apple silicon, signed and notarised, and its menus are
in the **system menu bar** where a Mac expects them — File, Edit, View and the
rest, with the same commands and the same keys as every other platform. It is
one set of menus rendered in two places, not two menus that could disagree.

### Changed

**The licence agreement now says exactly what an update check sends, and you
will be asked to accept it once more.** Section 8 previously said the check
discloses *"the product and version you are running … how the Software was
installed"*. **It never sent any of that.** The request carries the product, its
update channel, your operating system and processor type, the name and version
of the software library that makes the request, and — as any internet request
does — your IP address. Nothing else, and nothing about your drawings.

⚠ The same section used to end *"With them off, the Software makes no outbound
network requests at all."* That was not quite true and has gone: turning
automatic checks off deliberately leaves **Help ▸ Check for Updates** working,
so Draft still asks when *you* ask it to. Automatic checks run when Draft starts
and every four hours, and the switch is in **Settings ▸ Updates**.

### Fixed

### Removed

---

## 0.6.1-beta — 2026-09-14
### Added

### Changed

**The licence agreement is identified by its revision date, not by a version
number.** Its heading now reads simply *Version: Beta*, and the agreement
carries the date it was last revised. **You will be asked to accept it once
more.** No clause changed — acceptance is recorded against the exact text, so
any edit at all means re-consent, and this one was a single line.

**Help ▸ About shows the build date as well as the release date**, when the two
differ. A build made after a release was cut used to show only the release date,
which said nothing about which build you actually had.

### Fixed

**Escape closes the Help dialogs.** About, Acknowledgements and the agreement
could only be dismissed with the mouse.

**A build could show tomorrow's date.** Build dates were stamped in UTC, so for
the last seven hours of every Pacific day a build was dated a day ahead — on the
download page as well as in About. Dates are now stamped in one fixed timezone,
so the same build reads the same everywhere.

**Updates: a release candidate or a final release was never offered to anyone
running a beta.** Each build checks one update feed, and a new build was only
ever announced on its own channel — so an RC published after your beta was
invisible to it, and the check reported you were up to date. A beta install is
now offered RC and release builds as they arrive. It is never walked backwards:
a release install is not offered a beta.

### Removed

---

## 0.6.0-beta.1 — 2026-09-15
### Added

**Typing.** The command line, with aliases, keyword prompts and autocomplete —
an exact alias outranks a longer one, so `L` is LINE. Command history, `COPYHIST`
and `HISTORY`; `MACRO` records a run of typed input and replays it; the input
buffer survives a restart. The line is resizable, dockable and floatable, and
both of its lists are settings. `.x`/`.y`/`.z` point filters, and coordinate
input in three dimensions.

**Drawing.** Line, polyline, rectangle, polygon, circle, arc, ellipse, spline,
point, construction line and ray. `DIVIDE` and `MEASURE`.

**Editing.** Move, copy, rotate, scale, mirror, stretch, array, trim, extend,
offset, fillet, chamfer, break, join, lengthen, align, `MATCHPROP`, `GROUP` and
`OOPS`. Fillet and chamfer work against arcs, and `FILLET Polyline` turns every
corner at once. Offset mitres a polyline's corners and handles ellipses and
splines. Arrays are associative — `ARRAYEDIT` changes the parameters afterwards,
and parameter grips change a count or a spacing by dragging.

**Grips.** Grip editing with mode cycling and multi-grip drag; span grips, so a
rectangle's side push/pulls and keeps its form; a shared corner moves both of its
lines; and Ortho and Polar apply during a grip edit.

**Selecting.** Window and crossing, typed or picked, plus `Fence`, `WPolygon`,
`CPolygon`, `ALL`, `Last` and `Previous`. Selection filters: `SELECTSIMILAR`,
`QSELECT`, and a filter panel saying what can be picked.

**Drafting aids.** Object snap with every type — endpoint, midpoint,
intersection, apparent intersection, centre, quadrant, tangent, perpendicular,
node, insertion, extension and nearest — with endpoint acquisition, a
Shift+right-click override menu, and a pick aperture. Ortho, polar tracking,
isometric drafting with its own grid and `ISOPLANE`, a grid with limits, and axis
lines that are separate from the lattice.

**Layers.** Nested layers, where a parent hides its children. Colour, linetype,
lineweight, on/off, freeze, lock and plot, set from the panel or the command.
Rename. `LTSCALE` lives on the drawing, so a template can carry it.

**Text, dimensions and tables.** Text and text styles, in-place editing where
Enter means a line break, and a background mask. Linear, aligned, angular,
radial, diameter and ordinate dimensions with associativity, dimension styles
with all their fields, sub-styles, per-entity overrides, and leaders. Tables,
where a cell is genuinely a text, a double-click opens it and merged cells span.
Annotative scaling — one model, two sheet scales — with a scale list that speaks
your own measurement system.

**Hatching.** Patterns, island modes, associativity, `HATCHEDIT`, and hatching by
picking a point inside a boundary.

**Blocks and references.** Definitions, references and nesting; `PURGE`;
`WBLOCK`; a Blocks panel; and the block editor — `BEDIT` opens a definition in
its own tab and `BCLOSE` writes it back, which is also how a block is redefined.
Attributes are a text with a tag, with the four attribute modes, `ATTEDIT`, and
extraction to a table or a CSV. External references with `XCLIP`.

**Sheets and plotting.** Model space, layouts, viewports and sheet tabs that
rename, delete and set up the page — and deleting a sheet is undoable. Paper
space has its own origin marker, a sheet looks like paper, and `PAGESETUP`
changes a size that used to be a one-way door. Per-viewport cameras, layer
overrides, VP Freeze, `MVIEW On/Off`, `VPLOCK`, non-rectangular viewports, and
`VPORTS` four-up. Plot to PDF at true paper size, plot a window of the sheet, a
visual plot preview, a plot report, and plot styles.

**Three dimensions.** A 3D pane with elevation, thickness, preset views, free
orbit, a ViewCube, a cursor-anchored zoom and its own grid. Solids — box,
cylinder, cone, pyramid, wedge, sphere and torus — plus `EXTRUDE` (with taper,
direction and path), `REVOLVE`, `SWEEP` (base point, scale and twist), `LOFT` and
`PRESSPULL`, which follows the bounded areas of a plan. Booleans, `SLICE`,
`SECTION`, `INTERFERE` clash detection and `FLATSHOT`. Picking is a ray; snapping
comes from a solid's parameters rather than its mesh; there is a rubber band, a
3D gizmo, subobject selection, `3DROTATE`, `ROTATE3D`, `3DMOVE` and per-pane
visual styles.

**Files.** The native `.amdr` format, which drops unreadable ROWS rather than
refusing the file. DXF read and write, including splines, ellipses and
attributes; SVG in; STL and OBJ out; and DWG read through an external converter
Draft detects but does not bundle.

**Version history.** A durable per-drawing log that survives a reopen, with
periodic snapshots; commands to name, compare and restore a version; branches
(`VBRANCH`, `VBRANCHES`, `VCHECKOUT`, `VMERGE`); a merge engine that works per
entity and per property and merges the name tables by name; and a diff that is
DRAWN rather than listed.

**The interface.** A menu bar, ribbon with overflow flyouts, hiding and docking,
toolbars, an activity bar, a properties bar, a Properties palette that edits a
solid's or an array's parameters, an undo History panel, Views, Blocks, Xrefs and
Layers panels, and tool palettes you drag to reorder. Workspaces, per-drawing
saved window layouts, and hover hints. Buttons grey out rather than lying about
what they can do, and every unfinished panel is hidden from beta builds.

**Right-click answers wherever you click it**, with a menu specific to that
surface — the drawing (including the running command's own keywords, Enter
first), a document tab, a panel and its tab, the Model and Sheet tabs, the
ribbon, the 3D view, the file chooser, and each toggle on the status bar. In a
text field you still get the system's Cut/Copy/Paste.

**Your setup.** `settings.json` and `keybindings.json`, a key cascade, a settings
panel generated from one table, `ZOOMSPEED`, and four shipped templates —
architectural and engineering, imperial and metric — whose annotation is sized in
plotted units, so changing a template's scale cannot leave its text behind.

**Asking before losing work.** Closing a drawing's tab, closing the window and
quitting all check first and name what would be lost. `CLOSE` and `QUIT` are the
deliberate ways to discard something you meant to discard.

**Licence, help and updates.** A first-run licence gate, Settings ▸ Licence with
an expiry warning that survives a restart, a Help menu with the agreement,
acknowledgements and a way to report, an update indicator in the status bar, an
update panel, and Help ▸ Check for Updates. Updating saves what it can and brings
your drawings back. ⚠ Self-updating works for the Windows installer and the
AppImage. The `.deb` and `.rpm` are owned by your package manager and are
deliberately never updated over — update those the way you installed them.

### Changed

Nothing. There is no earlier build to have changed from. The `.amdr` format did
reach version 2 during development, but no drawing written by version 1 ever left
this repository.

### Fixed

Nothing you could have met. Several hundred of the commits above are defects
found and fixed before this build existed — a plotted circle that was a
dodecagon, a title block that plotted mirrored, a save path that dropped most of
the drawing — and they are in the git log rather than here, because a changelog
listing fixes to code nobody ever ran is a record of our work rather than of your
experience. From the next build on, this section is the one that matters.

### Removed

Nothing. Kept as a heading rather than dropped, because an empty `Removed` on a
first release is a fact and a missing one is an oversight.

---

