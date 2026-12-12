#!/usr/bin/env python3
"""
A SMALL, REAL subset of the library model as DXF — the committed fixture for
`src/io/dxfSolidsSubset.test.ts`.

Writes, with ezdxf 1.4.4 (MIT):

- `fixtures/dxf-3d/library-subset-R2010.dxf` — each chosen solid's SAT,
  as the reference application wrote it in `2010_Library_final_model.dxf`, in
  group 1 lines;
- `fixtures/dxf-3d/library-subset-R2018.dxf` — the SAME solids' SAB, as
  the reference application wrote it in `2018_Library_final_model.dxf`'s
  ACDSDATA section;

each on its source layer, with the layer's colour, in the source's order.
The model's author allowed the library files as fixtures (relayed by the PM,
2026-09-24); the sources are 10-15 MB each and live under the private root's
`library/` (`$AMDR_PRIVATE_FIXTURES`, else `~/Dev/Test files`; see
`src/testing/privateRoot.ts`).

⚠⚠ **The SAT lines are joined by the reference application's rule, not
ezdxf's.** The reference application writes a line longer than 255 characters
as a group 3 (the first 255) then a group 1 (the rest) — measured, 370 of them
in the R2010 file. ezdxf 1.4.4's reader appends a group 3 to the group 1 BEFORE
it, which on handle 312BC puts a line break inside a number. So this script
reads the source's raw tags itself, joins them the reference application's way,
decodes with ezdxf's `crypt.decode` (its cipher, not Draft's), and hands ezdxf
lines of at most 255 characters — split between tokens, which SAT treats as
whitespace — so ezdxf never writes a group 3 and neither convention is
exercised by this fixture. `dxfSolidsSubset.test.ts` holds the reference
application's group-3 layout separately, with 312BC's own tags.

    python3 tools/ezdxfLibrarySubset.py
"""
import os

import ezdxf
from ezdxf.lldxf.tagger import ascii_tags_loader
from ezdxf.tools import crypt

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "fixtures", "dxf-3d")
PRIVATE_ROOT = os.environ.get("AMDR_PRIVATE_FIXTURES") or os.path.expanduser("~/Dev/Test files")
LIB = os.path.join(PRIVATE_ROOT, "library") + os.sep

# The rotated box (30D58), the solid whose transform runs past 255 characters
# (312BC), a TRUE cone both doors refuse (30C98), and — found below — the first
# column, the first sphere and the first extruded surface.
FIXED = ["30D58", "312BC", "30C98"]


def raw_sat(path):
    """handle -> (type, layer, SAT text) for every ACIS record, joined the reference
    application's way."""
    out = {}
    with open(path, encoding="utf-8", errors="strict") as f:
        tags = list(ascii_tags_loader(f))
    i = 0
    while i < len(tags):
        code, value = tags[i]
        if code == 0 and value in ("3DSOLID", "EXTRUDEDSURFACE"):
            kind, handle, layer, inside, lines, pending = value, "", "0", False, [], ""
            i += 1
            while i < len(tags) and tags[i][0] != 0:
                c, v = tags[i]
                if c == 5:
                    handle = v
                elif c == 8:
                    layer = v
                elif c == 100:
                    inside = v == "AcDbModelerGeometry"
                elif inside and c == 3:
                    pending += v
                elif inside and c == 1:
                    lines.append(pending + v)
                    pending = ""
                i += 1
            out[handle] = (kind, layer, "\n".join(crypt.decode(lines)))
            continue
        i += 1
    return out


def short_lines(text):
    """
    SAT lines of at most 255 characters, broken between tokens.

    ⚠ A counted string (`@7 unknown`) is ONE token — the count, one space, then
    that many characters — so it is never broken; a first version broke after
    `@7` and the true cone's model was refused as damaged.
    """
    out = []
    for line in text.split("\n"):
        if len(line) <= 255:
            out.append(line)
            continue
        tokens, i = [], 0
        while i < len(line):
            if line[i] == " ":
                i += 1
                continue
            j = line.find(" ", i)
            j = len(line) if j < 0 else j
            word = line[i:j]
            if word.startswith("@") and word[1:].isdigit():
                j = j + 1 + int(word[1:])
                word = line[i:j]
            tokens.append(word)
            i = j
        chunk = ""
        for t in tokens:
            if chunk and len(chunk) + 1 + len(t) > 255:
                out.append(chunk)
                chunk = t
            else:
                chunk = f"{chunk} {t}" if chunk else t
        out.append(chunk)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    sat = raw_sat(LIB + "2010_Library_final_model.dxf")
    picks = list(FIXED)
    for want in ("cone-surface", "sphere-surface"):
        for h, (kind, _, text) in sat.items():
            if kind == "3DSOLID" and want in text and h not in picks and h not in ("30CA4",):
                picks.append(h)
                break
    picks.append(next(h for h, (kind, _, _) in sat.items() if kind == "EXTRUDEDSURFACE"))

    src18 = ezdxf.readfile(LIB + "2018_Library_final_model.dxf")
    for version, name in (("R2010", "R2010"), ("R2018", "R2018")):
        doc = ezdxf.new(version)
        doc.header["$INSUNITS"] = 1
        msp = doc.modelspace()
        for h in picks:
            kind, layer, text = sat[h]
            if layer not in doc.layers:
                doc.layers.add(layer, color=src18.layers.get(layer).dxf.color)
            add = msp.add_3dsolid if kind == "3DSOLID" else msp.add_extruded_surface
            e = add(dxfattribs={"layer": layer})
            if version == "R2010":
                e.sat = short_lines(text)
            else:
                e.sab = src18.entitydb[h].sab
        doc.saveas(os.path.join(OUT, f"library-subset-{name}.dxf"))
    print("picked", picks)


if __name__ == "__main__":
    main()
