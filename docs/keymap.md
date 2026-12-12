# Amalgative Draft — Canonical Keymap

> **What this is.** The physical input layer: mouse buttons, drag gestures,
> function keys and modifier chords, mapped to command ids. It is the
> human-readable form of the shipped `keybindings.json` defaults (Draft's internal specification
> §11.1), and it carries a **wiring status** column so the difference between
> "specified" and "implemented" is visible in one place.
>
> **What this is not.** It is not the command reference. **Typed aliases —
> `L`, `CO`, `TR`, `DLI` — belong to Draft's internal specification §15** and are deliberately not
> repeated here; duplicating them is how the two docs would drift apart, and one
> of them would then be lying. Where this file and Draft's internal specification disagree about a
> binding, Draft's internal specification wins (doc hierarchy, the internal plan top).
>
> **Provenance.** Re-derived for CAD on 2026-07-25. Until then this file was the
> *editor's* keymap, forked verbatim and never reworked — it listed Arrow, Pen,
> Callout and PDF text-select tools and none of Draft's bindings. the internal plan §6
> flagged it ("good doc, wrong bindings"), and nothing broke only because
> Draft's internal specification §15 had quietly taken over the job.
>
> **Brought up to 0.6.6 on 2026-10-07**, against `src/commands/keybindings.ts`
> and the registry: the gestures 0.6.6 added or changed are in the tables below,
> marked *0.6.6*; the typed commands it added are listed by name at the end, and
> their aliases live in Draft's internal specification §15.7, for the reason above.

## The fork from the editor: bare letters are not hotkeys

The editor binds bare letters to tools — `L` activates the line tool. **Draft
does not, and cannot.** A bare printable keystroke on the canvas is captured
transparently into the command line (Draft's internal specification §10.1), where it is matched
against command names and aliases. `L` draws a line because `l` is LINE's
*alias*, not because a key handler fires.

This is not a stylistic preference. It is what makes `L`, `LINE`, `10,5`,
`@10<45` and a keyword letter all arrive through one input path, and it is why
the editor's entire bare-letter table had to go rather than be renamed.

The same path carries the line prefixes: `?` is HELP, `=` starts a
calculation, and **a leading backtick asks the Assistant** —
`` `how do I hatch this? `` (Draft's internal specification §10.1, *2026-10-31*).
The backtick is a printable key like any other, so it is not bound here; on a
layout where it is a dead key, press it and then Space.

**Consequence for this file:** the only keys it can own are the ones that must
*not* reach the command line — modifier chords, function keys, Esc, Delete, and
the mouse.

## Modifier philosophy

| Modifier | Purpose |
|---|---|
| **bare printable key** | Goes to the command line. Never bound here |
| **Ctrl** (Linux/Win) · **Cmd** (macOS) | File and edit operations |
| **Function keys** | Drafting-mode toggles — the Tier 1 set every drafter already knows |
| **Shift** | Momentary override (ortho), and remove-from-selection |
| **Esc** | Cancel the running command, then clear the selection |

Draft's internal specification §11.1's `when` clauses are what let one key mean two things, and they
are BUILT: `Delete` is ERASE only `when selection && !commandActive && !typing`,
so the same key still deletes a character in the command line. Esc is the one
branch still written by hand in `App.tsx` — `session.cancel()` has no command id,
because dispatching it would mean starting a command while another runs.

## Mouse

| Gesture | Action | Command / § | Wired |
|---|---|---|---|
| LMB click | Pick / answer a point request | §1.1, §3.1 | ✅ |
| LMB drag ↦ right | Window selection | §3.1 | ✅ |
| LMB drag ↤ left | Crossing selection | §3.1 | ✅ |
| Shift + LMB | Remove from selection | §3.2 | ✅ |
| LMB drag on a hot grip | Grip edit | §6.11 | ✅ |
| **MMB drag** | **Pan** — transparent | §2.1 | ✅ |
| **Wheel** | **Zoom**, cursor-anchored | §2.2 | ✅ |
| **MMB double-click** | **Zoom Extents** | §2.2 | ✅ routed through the `view.zoomExtents` registry command, so the gesture and typed `ZE` share one path and one log echo |
| **RMB** | **A context menu for the surface under the cursor** — on the canvas: Enter and the running command's keywords mid-command, the selection commands when something is selected, Repeat when idle | §4.6 | ✅ per surface since 2026-08-19 (see below). *This row still said "a setting, default Enter" until 2026-10-07, while the note under the table recorded that setting's removal* |
| Shift + RMB | Object-snap override menu | §2.5 | ✅ checked before the canvas menu, so it is independent of it |
| Shift + MMB drag | Orbit (3D) | §16.5 | ✅ constrained; Ctrl as well is free orbit, which rolls |
| **Ctrl + LMB (3D)** | **Sub-select a face, edge or vertex** — repeated clicks cycle | §16.13 | ✅ `SOLIDEDIT` edits what it finds |
| Ctrl + LMB (3D), finding no subobject | Add to selection | §3.1 | ✅ the fall-through, so a line or empty space behaves as it always did |
| LMB drag on a gizmo handle (3D) | Move / Rotate / Scale the selection, or the sub-selected subobject | §16.13 | ✅ |
| Space (3D, with a selection) | Cycle the gizmo's mode | §6.11, §16.13 | ✅ the same gesture a hot grip uses |
| LMB on a solid's grip (3D) | Make it hot and show the GRIP GIZMO at it — its natural constraint armed | §16.9, §16.13 | ✅ |
| LMB on a grip gizmo handle (3D) | Arm that constraint — an axis, a plane, or the free centre; it holds until changed. A drag from the handle answers in one gesture | §16.13 | ✅ |
| **Enter** / **Space** on an empty line, grip hot | Cycle the grip's edit mode (§6.11's Stretch → Move → Rotate → Scale → Mirror, or §16.9's face modes) | §6.11, §16.13 | ✅ |
| **Tab**, grip hot (3D) | Flip the grip gizmo's frame: the face's own ↔ the world/UCS | §16.13 | ✅ owner's ruling, 2026-09-30. **Tab** because it is not printable (so §10.1 does not send it to the command line), no F-key is free of a drafting toggle, and it is unbound while a grip is hot — Ctrl+Tab keeps switching documents |
| LMB click on a grip, held still | Heats the grip; only a real drag stretches it | §6.11 | ✅ *0.6.6* — a click a few pixels off the grip's centre used to be read as a short drag and moved it |
| LMB drag from a grip near another selected object's grip | Takes the grip NEAREST the cursor; only grips at exactly the same point move together | §6.11 | ✅ *0.6.6* — every grip within 8 px used to join the drag, welding ends that were never joined |
| **Esc** while dragging a window or crossing | Abandons the window; nothing is selected | §3.1 | ✅ *0.6.6*. A drag the system interrupts (a menu or another window taking the mouse) is abandoned the same way, grip drags included, with nothing edited |
| LMB again on the same spot | Steps only to an object lying EXACTLY on the one you have (a duplicate, a shorter line along a longer one); the cycle starts over once the selection changes | §3.1 | ✅ *0.6.6* (by ruling) — it used to step to any crossing or nearby line, and to survive Esc |
| LMB on the canvas while a text is being edited | Finishes the edit, as the prompt says | §8.2 | ✅ *0.6.6* — the click had been swallowed since 08-19 |
| LMB in the **2D pane** (four-panel view, or with the corner 3D view open) | Makes it the active viewport, with the blue border a 3D pane gets | §16.18 | ✅ *0.6.6*. The framed pane is the one VIEW Save records and PLOT's "Current viewport" prints |
| LMB drag, during real-time ZOOM (**Enter** at ZOOM's first prompt) | Up zooms in, down zooms out, about the middle of the view; **Enter** keeps the view, **Esc** goes back to where it started | §2.2 | ✅ *0.6.6*. One mouse-wheel spin or one MMB drag counts as one step for ZOOM **Previous** |
| LMB on an edge (3D), when a command asks for one (CHAMFERSOLID) | Takes the nearest edge within the pick box, wherever along it you click; it lights up under the cursor first. An object snap still wins where one fires. Behind the solid it is pickable only in Wireframe and X-Ray, where it is drawn | §16.13 | ✅ *0.6.6* — the same 6 px as Ctrl+LMB |
| **RMB** on the ribbon (a button, a panel, the empty strip or the tab row) | Its menu: **Icon size** (Small / Medium / Large), **Dock** (Top / Bottom / Left / Right), *Fit every panel*, *Collapse ribbon* | §11.3b | ✅ *0.6.6* — before, only `RIBBONICONS` and `RIBBONDOCK` reached these |
| LMB drag on the ribbon's edge handle | Adds or removes a whole column of buttons (docked left or right) or a row (top or bottom); remembered per side | §11.3b | ✅ *0.6.6*. **Double-click** the handle fits: the narrowest size that shows every panel |

`3DROTATE` (`3R`) is the gizmo's rotate mode reached from the KEYBOARD, which is
what §16.13 lists it for: the same origin and the same frame, with the axis and
the angle typed instead of measured off a drag.

**Ctrl+LMB means two different things in the two panes, and that is §16.13's
choice rather than a drift.** In the 2D pane it ADDS to the selection; in the 3D
pane it sub-selects, because §16.13 names Ctrl by name and one modifier cannot
mean both things about the same body. It still adds in the 3D pane wherever
there is no subobject to find, and a marquee selects several solids there.

**RMB used to be the one binding in this file that no section of Draft's internal specification asked
for** — `DrawingView.tsx` cancelled the active command, while §4.2 specified only
Esc for that. It became §4.6: a three-valued setting (Enter / Cancel / Menu)
defaulting to **Enter**.

⚠⚠ **That setting is GONE as of 2026-08-19 — by ruling, right-click is
answered per SURFACE.** Defaulting to Enter meant the canvas replied to
right-click with nothing a drafter could SEE, while every panel beside it opened
a real menu: *"right click should be panel specific. currently there is
nothing."* The canvas now builds its own menu — Enter and the running command's
keywords mid-command, the selection commands when something is selected, Repeat
when idle after a command, and nothing at all when there is nothing to say.

⚠ **Enter did not lose anything**: it is the menu's FIRST item whenever a
command is running, so ending a step without the keyboard is right-click, click.
The `RIGHTCLICK` command (alias `SHORTCUTMENU`) and the status bar's three mode
entries went with the setting.

## Function keys

The Tier 1 toggle set (Draft's internal specification §15.1). These must never reach the command
line, which is why they are the one keyboard group this file fully owns.

| Key | Toggles | Wired |
|---|---|---|
| F1 | — | ⛔ **deliberately unbound** — decided 2026-09-23: F1-for-help is far too annoying. Type `HELP` for the command reference. |
| F2 | Expanded command history | ❌ |
| **F3** | Object snap (OSNAP) | ✅ |
| **F5** | Isoplane (§2.3): cycles isometric Left → Top → Right → **Off**, and from Off turns it on at Left. No prompt; type `ISOPLANE` to choose one (`settings.isoplanenext`) | ✅ |
| **F6** | Dynamic UCS (§16.3): while a draw command asks for a point, hovering a planar face of a solid aligns the construction plane to it for that command (`settings.dynucs`) | ✅ |
| **F7** | Grid display | ✅ |
| **F8** | Ortho | ✅ |
| **F9** | Grid snap | ✅ |
| **F10** | Polar tracking | ✅ |
| F11 | Object snap tracking | ❌ not built |
| F12 | Dynamic input | ❌ not built |

**Shift is a momentary ortho override** (§2.4): held, it inverts the current
state for as long as it is down. It is not a toggle and does not appear above.
✅ wired.

## Modifier chords

| Chord (Linux/Win · macOS) | Command id | Wired |
|---|---|---|
| `Ctrl+Z` · `Cmd+Z` | `edit.undo` | ✅ |
| `Ctrl+Shift+Z` · `Cmd+Shift+Z` | `edit.redo` | ✅ |
| `Ctrl+Y` · `Cmd+Y` | `edit.redo` | ✅ — kept on macOS too; harmless, and one branch fewer |
| `Ctrl+S` · `Cmd+S` | `file.save` | ✅ |
| `Ctrl+Shift+S` · `Cmd+Shift+S` | `file.saveAs` | ✅ |
| `Ctrl+O` · `Cmd+O` | `file.open` | ✅ |
| `Ctrl+P` · `Cmd+P` | `layout.plot` | ✅ |
| `Ctrl+A` · `Cmd+A` | Select all | ❌ no command exists |
| `Ctrl+C` / `Ctrl+V` | Copy / paste to clipboard | ❌ **not bound** — but the commands exist: `COPYCLIP` and `PASTECLIP` (§6.15, built 2026-08-30), so `KEYBIND` can bind both today. *(This row said "no clipboard yet" until 2026-10-07.)* Note `CO` is COPY the *modify* command (§15.3) — a different thing, and the collision is worth remembering |

## Bare keys that do not reach the command line

| Key | Action | Wired |
|---|---|---|
| **Esc** | Cancel the running command; clear the selection when idle (§4.2, §3.2) | ✅ |
| **Enter** / **Space** | Complete the step, or auto-repeat the last command on an empty prompt (§4.2, §4.4) | ✅ |
| **Delete** / **Backspace** | Noun-verb ERASE of the current selection (§6.1). Suppressed while the command line holds text | ✅ |
| **↑ / ↓** | Cycle the input buffer (§10.4) | ✅ |
| **Tab** / **Shift+Tab** with a dialog open | Cycle that dialog's own controls; they no longer walk out behind it into the ribbon and the command line. Closing it puts the keyboard back where it was | ✅ *0.6.6* — every Draft dialog (Help's License… included) and the file chooser. ⚠ *2026-10-18:* this said "and the licence screen" too; 0.6.6 has no licence screen at start-up |
| **Arrow keys** / **Enter**, the ribbon's edge handle focused | The arrow toward the drawing adds a column (or row), the one away removes one; Enter fits every panel | ✅ *0.6.6* |

## Where these live, and where they are going

**The KEYBOARD bindings are DATA now** (the internal plan §3.12), in
[`src/commands/keybindings.ts`](../src/commands/keybindings.ts): shipped defaults
merged with the drafter's own file, `when` clauses, deterministic conflict
resolution, and `KEYBIND` to change one. `DEFAULT_KEYBINDINGS` is this file's
table in executable form, and a test asserts every row of it names a registered
command and a legal chord — so the two can no longer drift silently.

The MOUSE gestures in [`src/ui/DrawingView.tsx`](../src/ui/DrawingView.tsx) are
still code, and stay that way for now: a drag is not a chord, and §11.1's file
format has nothing to say about one.

## Known gaps, in priority order

1. **F11 (object snap tracking)** and **F12 (dynamic input)** are unwired because
   neither feature exists — these are roadmap items, not missing bindings.
2. **`Ctrl+A`, `Ctrl+C`, `Ctrl+V`** — no select-all command; the clipboard
   commands (`COPYCLIP`, `PASTECLIP`) exist and are only unbound.
3. ~~**The keybinding registry itself** (§11.1)~~ — **built**. `Ctrl+A` and the
   clipboard chords are now one settings line each away, and are only waiting on
   the commands behind them.

*Cleared on 2026-07-25, each verified in the running app rather than only by
build: MMB double-click → Zoom Extents, `Ctrl+P` → PLOT, RMB (from an
unspecified hardcoded Cancel to §4.6's three-valued setting), and Shift+RMB's
snap override menu.*

## Typed commands added in 0.6.6 — where they are documented

Not bindings, so not this file's table: they are listed here so that a reader
who came for "what changed" finds them, and their aliases are in Draft's internal specification §15.7,
which `alias15.test.ts` checks against the registry. Measured 2026-10-07 by
comparing the registry of `v0.6.5-beta` with this tree's: **328 → 342 commands,
626 → 642 aliases**. ⚠ 2026-10-13: `GITHUB` (Help ▸ Open an Issue on GitHub…)
added one of each, **343 commands, 643 aliases**, re-counted from the registry.
⚠ Later the same day Support Development… lost the donation service's company
name as an alias: **343 commands, 642 aliases**, re-counted from the registry.

- New: `PUBLISH`, `CPLOTSTYLE`, `SHEETPANEL`, `IMPORTINTO`, `CHAMFERSOLID`
  (`CHAMFER3D`), `MATERIALS` (`MATERIALSPANEL`), `MATERIALASSIGN`, `NEWSYSTEM`,
  `SYSPROPS` (`SYSTEMPROPS`), `PARAM`, `FLEX`, `NAMEDCONFIG`, `FLEXTEST`,
  `PARAMETERSPANEL`, `GITHUB`.
- Changed: **`PUBLISH` is no longer an alias of `PLOT`** — it is its own
  command, the batch window. `PLOT` keeps `PRINT`.
- Changed: **Help ▸ Support Development… no longer answers to the donation
  service's name** — another company's product name. Type `SUPPORT` or
  `DONATE`; the page it opens is the same.
- New OPTIONS on existing commands, not new names: `ZOOM` `Previous`, `nXP`,
  `nX`, `All`, `Center`, `Object` and real-time (`O` is Object; `OU` is Out);
  `MVIEW` `Fit`, `2`, `3`, `4`; `PAGESETUP` `Ink`, `Lineweights`, `Margins`,
  `Default`, `Apply`; `PLOTSTYLE` `Color`, `Pen`, `Default`, `Import`, `Export`,
  `Set None`, `Set Inherit`; `VPLAYER Color ByLayer`; and model-space `PLOT`'s
  `Window/Last/Extents/Display/View/All4/Pane`.
