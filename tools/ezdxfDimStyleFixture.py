#!/usr/bin/env python3
"""
An INDEPENDENT writer for DIMENSION STYLES in DXF — the DIMSTYLE table, a
child style, and per-dimension `DSTYLE` override xdata (0.6.7, the read half).

Writes `fixtures/ezdxf-dimstyles.dxf` and, beside it,
`fixtures/ezdxf-dimstyles.json`: what ezdxf itself reads back from the written
file with its own reader — every style's variables (its default where the
record omits one), the arrowhead blocks by NAME, and each dimension's style
name and override variables.

Why ezdxf: Draft's reader is the thing under test, and a fixture written by
hand would carry the same reading of the format as the code reading it. ezdxf
spells the arrowheads as BLOCK_RECORD handles (342–344) to blocks it names
`_OPEN`, `_DOT` …, omits every variable equal to its default, and writes an
override as `1001 ACAD` / `1000 DSTYLE` xdata — the three shapes
`dxfDimStyleTable` and `dxfDimStyleOverrides` have to get right.

    python3 tools/ezdxfDimStyleFixture.py
"""
import json
import os
import sys

import ezdxf

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-dimstyles.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-dimstyles.json")

VARS = [
    "dimscale", "dimasz", "dimexo", "dimdli", "dimexe", "dimtxt", "dimcen", "dimtsz", "dimgap",
    "dimtad", "dimjust", "dimtih", "dimtoh", "dimdec", "dimatfit", "dimclrd", "dimclre", "dimclrt",
    "dimlwd", "dimlwe", "dimtofl", "dimpost", "dimtol", "dimtp", "dimtm", "dimalt", "dimse1",
    "dimlfac", "dimsah", "dimrnd", "dimdle", "dimlunit", "dimzin", "dimtvp", "dimtix", "dimsoxd",
]


def value(style, name):
    v = style.dxf.get(name, None)
    if v is None:
        v = style.dxf.get_default(name)
    return v


def arrows(style):
    return {k: style.dxf.get(k, "") or "" for k in ("dimblk", "dimblk1", "dimblk2", "dimldrblk")}


def reading(path):
    """What ezdxf reads back from `path` — the oracle, and `--read`'s output."""
    back = ezdxf.readfile(path)
    styles = [{"name": s.dxf.name, "vars": {v: value(s, v) for v in VARS}, "arrows": arrows(s)} for s in back.dimstyles]
    dims = []
    for d in back.modelspace().query("DIMENSION"):
        dims.append({"style": d.dxf.dimstyle, "override": d.get_acad_dstyle(back.dimstyles.get(d.dxf.dimstyle))})
    return {"ezdxf": ezdxf.__version__, "styles": styles, "dimensions": dims}


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    # ⚠ The test's faithfulness check: ezdxf reads the COMMITTED file again.
    print(json.dumps(reading(sys.argv[2]), sort_keys=True, default=str))
    sys.exit(0)

doc = ezdxf.new("R2000")
msp = doc.modelspace()

# Everything a Draft style holds, set away from the defaults.
ticks = doc.dimstyles.new("Ticks")
ticks.dxf.dimtsz = 0.2
ticks.dxf.dimscale = 2.0
ticks.dxf.dimtxt = 0.25
ticks.dxf.dimgap = 0.1
ticks.dxf.dimexo = 0.05
ticks.dxf.dimexe = 0.15
ticks.dxf.dimdli = 0.5
ticks.dxf.dimcen = 0.1
ticks.dxf.dimtad = 1
ticks.dxf.dimjust = 1
ticks.dxf.dimtih = 0
ticks.dxf.dimtoh = 0
ticks.dxf.dimpost = "<> mm"
ticks.dxf.dimdec = 3
ticks.dxf.dimatfit = 1
ticks.dxf.dimclrd = 1
ticks.dxf.dimclre = 1
ticks.dxf.dimclrt = 3
ticks.dxf.dimlwd = 35
ticks.dxf.dimlwe = 35
ticks.dxf.dimtofl = 1
ticks.set_arrows(blk="ARCHTICK", ldrblk="ARCHTICK")

opened = doc.dimstyles.new("Open")
opened.set_arrows(blk="OPEN", ldrblk="OPEN")
opened.dxf.dimasz = 3.0
opened.dxf.dimtad = 0
opened.dxf.dimjust = 2
opened.dxf.dimtih = 1
opened.dxf.dimtoh = 1
opened.dxf.dimpost = "R<>"
opened.dxf.dimatfit = 2
opened.dxf.dimtofl = 1

# Everything a Draft style CANNOT hold.
lossy = doc.dimstyles.new("Lossy")
lossy.dxf.dimtol = 1
lossy.dxf.dimtp = 0.1
lossy.dxf.dimtm = 0.1
lossy.dxf.dimalt = 1
lossy.dxf.dimse1 = 1
lossy.dxf.dimgap = -0.1
lossy.dxf.dimcen = -0.2
lossy.dxf.dimtad = 2
lossy.dxf.dimjust = 3
lossy.dxf.dimscale = 0.0
lossy.dxf.dimtih = 0
lossy.dxf.dimtoh = 1
lossy.dxf.dimclrd = 1
lossy.dxf.dimclre = 5
lossy.dxf.dimlfac = 2.0
lossy.dxf.dimtofl = 0
lossy.set_arrows(blk1="DOT", blk2="OPEN")
lossy.dxf.dimsah = 1

# A child: Ticks for ANGULAR dimensions, text centred.
child = doc.dimstyles.duplicate_entry("Ticks", "Ticks$2")
child.dxf.dimtad = 0

d1 = msp.add_linear_dim(base=(0, 5), p1=(0, 0), p2=(10, 0), dimstyle="Ticks")
d1.render()
d2 = msp.add_linear_dim(
    base=(0, 15),
    p1=(0, 10),
    p2=(10, 10),
    dimstyle="Ticks",
    override={"dimtxt": 0.5, "dimclrt": 5, "dimtol": 1},
)
d2.render()
d3 = msp.add_linear_dim(base=(0, 25), p1=(0, 20), p2=(10, 20), dimstyle="Open", override={"dimtad": 1, "dimdec": 1})
d3.render()
d4 = msp.add_linear_dim(base=(0, 35), p1=(0, 30), p2=(10, 30), dimstyle="Lossy")
d4.render()
d5 = msp.add_linear_dim(base=(0, 45), p1=(0, 40), p2=(10, 40), dimstyle="Standard")
d5.render()
doc.saveas(DXF)

with open(JSON, "w") as f:
    json.dump(reading(DXF), f, indent=1, sort_keys=True, default=str)
print("wrote", DXF, JSON)
