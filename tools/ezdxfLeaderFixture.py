#!/usr/bin/env python3
"""
An INDEPENDENT writer for LEADERs and MULTILEADERs and the styles they draw in
(0.6.7, the read half of `leaderStyles.test.ts`).

Writes `fixtures/ezdxf-leaders.dxf` and, beside it, `fixtures/ezdxf-leaders.json`:
what ezdxf itself reads back -- each LEADER's dimension style and `DSTYLE`
override variables, and each MULTILEADER's arrowhead block, leader-line colour
and lineweight, text colour and text style.

Why ezdxf: a LEADER names its DIMSTYLE in group 3 and is overridden by `DSTYLE`
xdata exactly as a DIMENSION is; a MULTILEADER states what it draws in groups
342 (an arrowhead BLOCK_RECORD handle), 91/92 (raw colours) and 171. A fixture
written by hand would carry the same reading as the code under test.

    python3 tools/ezdxfLeaderFixture.py
    python3 tools/ezdxfLeaderFixture.py --read FILE   # ezdxf's reading only
"""
import json
import os
import sys

import ezdxf
from ezdxf.math import Vec2
from ezdxf.render import mleader

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-leaders.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-leaders.json")


def block_name(doc, handle):
    if not handle or handle == "0":
        return ""
    e = doc.entitydb.get(handle)
    return e.dxf.name if e is not None else ""


def block_name_style(doc, handle):
    if not handle or handle == "0":
        return ""
    e = doc.entitydb.get(handle)
    return e.dxf.name if e is not None else ""


def reading(path):
    doc = ezdxf.readfile(path)
    msp = doc.modelspace()
    leaders = []
    for e in msp.query("LEADER"):
        style = doc.dimstyles.get(e.dxf.dimstyle)
        leaders.append({"style": e.dxf.dimstyle, "override": e.get_acad_dstyle(style) if hasattr(e, "get_acad_dstyle") else {}})
    mleaders = []
    for e in msp.query("MULTILEADER"):
        mleaders.append({
            "arrow": block_name(doc, e.dxf.get("arrow_head_handle", None)),
            "lineColor": e.dxf.get("leader_line_color", None),
            "textColor": e.dxf.get("text_color", None),
            "lineweight": e.dxf.get("leader_lineweight", None),
            # ⛔ The note's text STYLE, group 343, by name (0.6.7).
            "textStyle": block_name_style(doc, e.dxf.get("text_style_handle", None)),
        })
    return {"ezdxf": ezdxf.__version__, "leaders": leaders, "mleaders": mleaders}


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    print(json.dumps(reading(sys.argv[2]), sort_keys=True, default=str))
    sys.exit(0)

doc = ezdxf.new("R2010", setup=True)
msp = doc.modelspace()
ticks = doc.dimstyles.new("Ticks")
ticks.dxf.dimasz = 0.25
ticks.dxf.dimtxt = 0.2
ticks.set_arrows(blk="ARCHTICK", ldrblk="DOT")

# Two LEADERs: one in its style alone, one overridden.
msp.add_leader([(0, 0), (4, 3), (6, 3)], dimstyle="Ticks")
msp.add_leader([(10, 0), (14, 3), (16, 3)], dimstyle="Ticks", override={"dimasz": 0.5, "dimclrd": 1})

# Two MULTILEADERs, each with its own drawn properties.
for x, arrow, color, weight in ((20, "OPEN", 1, 35), (30, "DOT", 5, 50)):
    b = msp.add_multileader_mtext("Standard")
    b.set_content("NOTE")
    b.set_arrow_properties(name=arrow, size=0.3)
    b.set_leader_properties(color=color, lineweight=weight)
    b.add_leader_line(mleader.ConnectionSide.left, [Vec2(x, 0)])
    b.build(insert=Vec2(x + 4, 3))

doc.saveas(DXF)
with open(JSON, "w") as f:
    json.dump(reading(DXF), f, indent=1, sort_keys=True, default=str)
print("wrote", DXF, JSON)
