#!/usr/bin/env python3
"""
An INDEPENDENT writer of polyline WIDTHS (fix/093, the oracle for
`dxfPolylineWidth.test.ts`).

Writes `fixtures/ezdxf-polyline-widths.dxf` and, beside it,
`fixtures/ezdxf-polyline-widths.json`: for each polyline, keyed by its LAYER
(one case per layer), what ezdxf itself reads back -- the record type, the
closed flag, an LWPOLYLINE's constant width (group 43), a POLYLINE's default
widths (header 40 / 41), and every vertex's own start and end width (`null`
where the VERTEX states none) -- and `expect`: the width the case is built to
have, written here by hand, or "taper" where it has none.

Why ezdxf: an LWPOLYLINE carries 43 and per-vertex 40 / 41 in one record, a
POLYLINE its defaults on the header and its own widths on each VERTEX; a
fixture written by hand would carry the same reading as the code under test.

    python3 tools/ezdxfPolylineWidthFixture.py
    python3 tools/ezdxfPolylineWidthFixture.py --read FILE   # ezdxf's reading only
"""
import json
import os
import sys

import ezdxf

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-polyline-widths.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-polyline-widths.json")


def r(v):
    return None if v is None else round(float(v), 9)


def reading(path):
    doc = ezdxf.readfile(path)
    out = {}
    for e in doc.modelspace():
        t = e.dxftype()
        if t == "LWPOLYLINE":
            out[e.dxf.layer] = {
                "type": t,
                "closed": bool(e.closed),
                "constWidth": r(e.dxf.get("const_width", 0)),
                "vertexWidths": [[r(s), r(w)] for _, _, s, w, _ in e.get_points("xyseb")],
            }
        elif t == "POLYLINE":
            out[e.dxf.layer] = {
                "type": t,
                "closed": bool(e.is_closed),
                "defaults": [r(e.dxf.get("default_start_width", 0)), r(e.dxf.get("default_end_width", 0))],
                "vertexWidths": [[r(v.dxf.get("start_width", None)), r(v.dxf.get("end_width", None))] for v in e.vertices],
            }
    return {"ezdxf": ezdxf.__version__, "polylines": out}


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    print(json.dumps(reading(sys.argv[2]), sort_keys=True))
    sys.exit(0)

doc = ezdxf.new("R2000")
msp = doc.modelspace()
EXPECT = {}


def case(name, expect):
    doc.layers.add(name)
    EXPECT[name] = expect
    return {"layer": name}


SQUARE = [(0, 0), (10, 0), (10, 10), (0, 10)]
# An LWPOLYLINE's constant width, group 43.
p = msp.add_lwpolyline(SQUARE, dxfattribs={**case("LW_CONSTANT", 0.5), "const_width": 0.5})
# The same width on every vertex, 40 / 41 — a constant width spelled per vertex.
msp.add_lwpolyline([(x, y + 20, 0.3, 0.3) for x, y in SQUARE], format="xyse", close=True, dxfattribs=case("LW_UNIFORM", 0.3))
# A taper: 0 at the start, 1 at the end.
msp.add_lwpolyline([(0, 40, 0, 1), (10, 40, 1, 0), (20, 40, 0, 0)], format="xyse", dxfattribs=case("LW_TAPER", "taper"))
# 43 set AND per-vertex widths that differ: "43 is not used if variable width is set".
msp.add_lwpolyline([(0, 60, 0.2, 0.2), (10, 60, 0.4, 0.4), (20, 60, 0, 0)], format="xyse",
                   dxfattribs={**case("LW_CONST_AND_VARYING", "taper"), "const_width": 0.7})
# An open polyline's LAST vertex starts no segment: its widths are not looked at.
msp.add_lwpolyline([(0, 80, 0.25, 0.25), (10, 80, 0.25, 0.25), (20, 80, 3, 3)], format="xyse",
                   dxfattribs=case("LW_OPEN_LAST_IGNORED", 0.25))
# ...but a CLOSED one's last vertex starts the closing segment.
msp.add_lwpolyline([(0, 100, 0.25, 0.25), (10, 100, 0.25, 0.25), (10, 110, 3, 3)], format="xyse", close=True,
                   dxfattribs=case("LW_CLOSED_LAST_COUNTS", "taper"))
# A bulged one with a constant width: the arc keeps its width.
msp.add_lwpolyline([(0, 120, 0, 0, 0.5), (10, 120, 0, 0, 0)], format="xyseb",
                   dxfattribs={**case("LW_BULGE_CONSTANT", 0.6), "const_width": 0.6})
# No width at all.
msp.add_lwpolyline([(0, 140), (10, 140)], dxfattribs=case("LW_NONE", 0))

# Old-style POLYLINE: the header's defaults, no vertex widths.
pl = msp.add_polyline2d([(0, 200), (10, 200), (10, 210)], dxfattribs=case("PL_DEFAULT", 0.4))
pl.dxf.default_start_width = 0.4
pl.dxf.default_end_width = 0.4
# Every vertex its own equal widths, the header none.
msp.add_polyline2d([(0, 220, 0.2, 0.2), (10, 220, 0.2, 0.2), (10, 230, 0.2, 0.2)], format="xyse",
                   dxfattribs=case("PL_VERTEX_UNIFORM", 0.2))
# The header's default, one vertex overriding it with a different width.
pl = msp.add_polyline2d([(0, 240), (10, 240), (10, 250)], dxfattribs=case("PL_DEFAULT_OVERRIDDEN", "taper"))
pl.dxf.default_start_width = 0.4
pl.dxf.default_end_width = 0.4
pl.vertices[1].dxf.start_width = 1.0
pl.vertices[1].dxf.end_width = 1.0
# A tapering default: start and end differ on every segment.
pl = msp.add_polyline2d([(0, 260), (10, 260)], dxfattribs=case("PL_DEFAULT_TAPER", "taper"))
pl.dxf.default_start_width = 0.0
pl.dxf.default_end_width = 0.8

doc.saveas(DXF)
read = reading(DXF)
for name, expect in EXPECT.items():
    read["polylines"][name]["expect"] = expect
with open(JSON, "w") as f:
    json.dump(read, f, indent=1, sort_keys=True)
    f.write("\n")
print("wrote", DXF, JSON, len(EXPECT), "cases")
