#!/usr/bin/env python3
"""
An INDEPENDENT writer for §7.7's groups in DXF (review 3.18, the read half).

Writes `fixtures/ezdxf-groups.dxf` and, beside it, `fixtures/ezdxf-groups.json`:
what ezdxf itself says each group holds, read back from the written file with
its own reader, as member handles with each member's type and first point
(Draft mints its own ids, so a test matches members by geometry).

Why ezdxf: Draft's reader is the thing under test, and a fixture written by
hand would carry the same reading of the format as the code reading it. ezdxf
files a group's NAME as its key in the `ACAD_GROUP` dictionary and an unnamed
one as `*A1`, which is the shape `dxfGroupTable` has to get right.

The drawing: `Doors` (two lines), one UNNAMED group (a circle), `Stairs` (a
line, and the first door line AGAIN — an object in two groups), and one line in
no group.

    python3 tools/ezdxfGroupFixture.py
"""
import json
import os

import ezdxf

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-groups.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-groups.json")

doc = ezdxf.new("R2000")
msp = doc.modelspace()
a = msp.add_line((0, 0), (10, 0))
b = msp.add_line((0, 5), (10, 5))
c = msp.add_circle((20, 0), 3)
d = msp.add_line((30, 0), (40, 0))
msp.add_line((50, 0), (60, 0))
doc.groups.new("Doors", description="the doors").extend([a, b])
doc.groups.new().extend([c])
doc.groups.new("Stairs").extend([d, a])
doc.saveas(DXF)

back = ezdxf.readfile(DXF)


def first_point(e):
    p = e.dxf.start if e.dxftype() == "LINE" else e.dxf.center
    return {"x": p.x, "y": p.y}


out = {
    "ezdxf": ezdxf.__version__,
    "groups": [
        {
            "name": name,
            "members": [{"handle": e.dxf.handle, "type": e.dxftype(), **first_point(e)} for e in group],
        }
        for name, group in back.groups
    ],
}
with open(JSON, "w") as f:
    json.dump(out, f, indent=2)
    f.write("\n")
print(json.dumps(out, indent=2))
