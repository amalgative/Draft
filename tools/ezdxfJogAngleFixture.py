#!/usr/bin/env python3
"""
An INDEPENDENT writer for `DIMJOGANG`, the jogged-radius angle (0.6.7, the
read half of `dimJogAngle.test.ts`).

Writes `fixtures/ezdxf-jogangle.dxf` and, beside it, `fixtures/ezdxf-jogangle.json`:
ezdxf's reading of each DIMSTYLE's `dimjogang` (group 50) and each DIMENSION's
`DSTYLE` override of it.

Why ezdxf: it declares `dimjogang` at group 50, an angle group, so its value is
in DEGREES (`dimGroupUnits.ts` has the sources), and it stores what it is given
without converting -- so the fixture says 45 and 60 in the file, not Draft's
radians.

    python3 tools/ezdxfJogAngleFixture.py
    python3 tools/ezdxfJogAngleFixture.py --read FILE   # ezdxf's reading only
"""
import json
import os
import sys

import ezdxf

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-jogangle.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-jogangle.json")


def reading(path):
    doc = ezdxf.readfile(path)
    styles = {d.dxf.name: d.dxf.get("dimjogang", None) for d in doc.dimstyles}
    dims = []
    for e in doc.modelspace().query("DIMENSION"):
        style = doc.dimstyles.get(e.dxf.dimstyle)
        dims.append({"style": e.dxf.dimstyle, "override": e.get_acad_dstyle(style)})
    return {"ezdxf": ezdxf.__version__, "styles": styles, "dimensions": dims}


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    print(json.dumps(reading(sys.argv[2]), sort_keys=True))
    sys.exit(0)

doc = ezdxf.new("R2010")
msp = doc.modelspace()
jog45 = doc.dimstyles.new("Jog45")
jog45.dxf.dimjogang = 45
jog60 = doc.dimstyles.new("Jog60")
jog60.dxf.dimjogang = 60
# One dimension at its style's 45, one overriding it to 30 through DSTYLE.
msp.add_linear_dim(base=(0, 2), p1=(0, 0), p2=(5, 0), dimstyle="Jog45").render()
msp.add_linear_dim(base=(0, 12), p1=(0, 10), p2=(5, 10), dimstyle="Jog45", override={"dimjogang": 30}).render()
doc.saveas(DXF)
with open(JSON, "w") as f:
    json.dump(reading(DXF), f, indent=1, sort_keys=True)
print("wrote", DXF, JSON)
