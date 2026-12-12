# Real DXF solids from the library model — where they came from

Written by `tools/ezdxfLibrarySubset.py` (ezdxf 1.4.4, MIT) from the author's
own saves of a library model, made on 2026-09-24 for this work in the format
owner's own CAD program (called *the reference application* below); the author
allowed the library files as fixtures (relayed by the PM the same day). The
sources, 10–15 MB each, live under the private root's `library/`
(`src/testing/privateRoot.ts`) and are not committed.

| file | what it holds |
|---|---|
| `library-subset-R2010.dxf` | six ACIS records' SAT, as the reference application wrote it in `2010_Library_final_model.dxf` (AC1024) — joined the reference application's way (a group 3 is the FIRST 255 characters of a line, the group 1 after it the rest), decoded by ezdxf's `crypt.decode`, and handed back to ezdxf in lines of at most 255 characters split between tokens, so this file holds no group 3 |
| `library-subset-R2018.dxf` | the SAME six records' SAB, as the reference application wrote it in `2018_Library_final_model.dxf`'s `ACDSDATA` (AC1032), read by ezdxf's `Body.sab` |

The six, by source handle: `30D58` a rotated box; `312BC` a box whose transform
line runs past 255 characters; `30C98` a solid with a TRUE cone, which both
doors refuse by reason; `312CC` a column; `31394` a sphere; `30CB0` an extruded
surface. Each on its source layer, with that layer's colour.

What they settle, in `src/io/dxfSolidsSubset.test.ts`: the SAT file and the SAB
file — which share no reader up to `acisBrep.ts` — give the same bodies, body
for body. The whole model in all three DXF versions is checked against the
reference application's own DWG by `src/commands/file/dxfSolidsLibrary.test.ts`,
which skips where those source files are absent.
