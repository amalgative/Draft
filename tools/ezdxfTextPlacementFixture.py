#!/usr/bin/env python3
"""
An INDEPENDENT writer for where a DXF text sits and which way it runs (0.6.7,
the read half of `textPlacement.test.ts`).

Writes `fixtures/ezdxf-textplacement.dxf` and, beside it,
`fixtures/ezdxf-textplacement.json`: what ezdxf itself reads back -- each
MTEXT's rotation (`get_rotation()`: its group 11 X-axis vector when it has one,
else group 50), and each TEXT's and ATTDEF's alignment and the point it is
placed by (`get_placement()`).

Why ezdxf: an MTEXT's group 11 is a DIRECTION, and the reference application
writes it instead of 50; an ATTDEF's vertical alignment is group 74, in its own
subclass, where a TEXT's is 73. A fixture written by hand would carry the same
reading as the code under test.

    python3 tools/ezdxfTextPlacementFixture.py
    python3 tools/ezdxfTextPlacementFixture.py --read FILE   # ezdxf's reading only
"""
import json
import math
import os
import sys

import ezdxf
from ezdxf.enums import TextEntityAlignment

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-textplacement.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-textplacement.json")


def reading(path):
    doc = ezdxf.readfile(path)
    mtexts = [{"text": e.text, "rotation": e.get_rotation()} for e in doc.modelspace().query("MTEXT")]
    texts = []
    for layout in doc.blocks:  # model space is a block too
        for e in layout:
            if e.dxftype() in ("TEXT", "ATTDEF"):
                align, p1, p2 = e.get_placement()
                at = p2 if align not in (TextEntityAlignment.LEFT,) and p2 is not None else p1
                texts.append({
                    "type": e.dxftype(),
                    "text": e.dxf.text,
                    "tag": e.dxf.tag if e.dxftype() == "ATTDEF" else "",
                    "halign": e.dxf.get("halign", 0),
                    "valign": e.dxf.get("valign", 0),
                    "at": [round(at.x, 9), round(at.y, 9)],
                    "rotation": e.dxf.get("rotation", 0),
                })
    return {"ezdxf": ezdxf.__version__, "mtexts": mtexts, "texts": texts}


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    print(json.dumps(reading(sys.argv[2]), sort_keys=True))
    sys.exit(0)

doc = ezdxf.new("R2018")
msp = doc.modelspace()
# MTEXT direction: a vector straight up and none of 50; a turned one; and 50 alone.
up = msp.add_mtext("UP", dxfattribs={"insert": (0, 0)})
up.dxf.text_direction = (0, 1, 0)
slant = msp.add_mtext("SLANT", dxfattribs={"insert": (10, 0)})
slant.dxf.text_direction = (math.cos(-0.5893674789196585), math.sin(-0.5893674789196585), 0)
turned = msp.add_mtext("BY FIFTY", dxfattribs={"insert": (20, 0), "rotation": 30})

# TEXT and ATTDEF, each aligned top, middle and bottom: placed by the alignment point.
block = doc.blocks.new("TAG")
for i, (align, name) in enumerate(
    [
        (TextEntityAlignment.TOP_CENTER, "TOP"),
        (TextEntityAlignment.MIDDLE_RIGHT, "MIDDLE"),
        (TextEntityAlignment.BOTTOM_LEFT, "BOTTOM"),
    ]
):
    t = msp.add_text(name, dxfattribs={"height": 1, "insert": (0, 10 + i)})
    t.set_placement((5, 10 + i * 3), align=align)
    a = block.add_attdef(name, (0, i), "V", dxfattribs={"height": 1})
    a.set_placement((5, i * 3), align=align)

doc.saveas(DXF)
with open(JSON, "w") as f:
    json.dump(reading(DXF), f, indent=1, sort_keys=True)
print("wrote", DXF, JSON)
