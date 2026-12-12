#!/usr/bin/env python3
"""
ezdxf's reading of a DXF's dimension styles, dimension overrides and arrowhead
blocks (0.6.7, the oracle for `dimStyleWrite.test.ts`): what Draft's DXF
writer wrote, as an independent reader understands it.

    python3 tools/ezdxfDimStyleRead.py FILE

Prints one JSON object:

- `audit`: how many errors ezdxf's auditor found;
- `dimstyles`: per DIMSTYLE, its arrowhead blocks (`dimblk`, `dimldrblk`, the
  340), `dimtsz`, `dimasz`, `dimdec`, `dimjogang` (group 50, degrees);
  340), `dimtsz`, `dimasz`, `dimdec`, and the number format an inches-only
  style changes (fix/098): `dimlunit`, `dimfrac`, `dimzin`, `dimpost`, and
  `dimlfac`, which a metric style's own unit is (fix/105);
- `dimensions`: each model-space DIMENSION's style and its `DSTYLE` override
  variables (`get_acad_dstyle`, handles resolved to names);
- `blocks`: each `_`-prefixed BLOCK's entities, and `reference`: the same
  arrowheads as ezdxf itself draws them (`ARROWS.create_block`), so the two
  can be compared entity by entity.
"""
import json
import sys

import ezdxf
from ezdxf import recover
from ezdxf.render.arrows import ARROWS


def entities(block):
    out = []
    for e in block:
        d = {"type": e.dxftype(), "color": e.dxf.get("color", 256), "linetype": str(e.dxf.get("linetype", "BYLAYER")).upper()}
        if e.dxftype() == "LINE":
            d["start"] = [round(c, 9) for c in e.dxf.start][:2]
            d["end"] = [round(c, 9) for c in e.dxf.end][:2]
        elif e.dxftype() == "LWPOLYLINE":
            d["closed"] = bool(e.closed)
            d["width"] = round(e.dxf.get("const_width", 0), 9)
            d["points"] = [[round(float(x), 9), round(float(y), 9), round(float(b), 9)] for x, y, b in e.get_points("xyb")]
        out.append(d)
    return out


def reading(path):
    _, auditor = recover.readfile(path)
    doc = ezdxf.readfile(path)
    dimstyles = {}
    for ds in doc.dimstyles:
        d = ds.dxf
        dimstyles[d.name] = {
            "dimblk": d.get("dimblk", ""),
            "dimldrblk": d.get("dimldrblk", ""),
            "dimtxsty": d.get("dimtxsty", ""),
            "dimtsz": d.get("dimtsz", 0),
            "dimasz": d.get("dimasz", 0),
            "dimdec": d.get("dimdec", 4),
            "dimjogang": d.get("dimjogang", None),
            # fix/098: the number format, which an inches-only style changes.
            "dimlunit": d.get("dimlunit", 2),
            "dimfrac": d.get("dimfrac", 0),
            "dimzin": d.get("dimzin", 0),
            "dimpost": d.get("dimpost", ""),
            # fix/105: a metric style's own unit is its linear factor.
            "dimlfac": d.get("dimlfac", 1.0),
        }
    dimensions = []
    for e in doc.modelspace().query("DIMENSION"):
        style = doc.dimstyles.get(e.dxf.dimstyle)
        dimensions.append({"style": e.dxf.dimstyle, "override": e.get_acad_dstyle(style)})
    blocks = {b.name: entities(b) for b in doc.blocks if b.name.startswith("_")}
    ref = ezdxf.new("R2000")
    reference = {}
    for name in ("OPEN", "DOT", "NONE", "ARCHTICK"):
        reference[ARROWS.create_block(ref.blocks, name)] = None
    reference = {name: entities(ref.blocks.get(name)) for name in reference}
    return {
        "ezdxf": ezdxf.__version__,
        "audit": len(auditor.errors),
        "dimstyles": dimstyles,
        "dimensions": dimensions,
        "blocks": blocks,
        "reference": reference,
    }


print(json.dumps(reading(sys.argv[1]), sort_keys=True, default=str))
