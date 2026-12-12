#!/usr/bin/env python3
"""
An INDEPENDENT writer for one question about DXF materials: what an ENTITY
naming the `Global` material means on a LAYER that names another.

Writes `fixtures/dxf-materials/ezdxf-global-entity-R2010.dxf` and, beside it,
`ezdxf-global-entity-R2010.json`: what ezdxf itself reads back from the written
file — each layer's material and each LINE's material by NAME, with the line's
start Y so a test can match lines without handles (Draft mints its own ids).

The drawing: layer `L` names `Glass`; on it, one LINE whose group 347 names
`Global` (y = 0) and one LINE with no 347 at all (y = 1).

Why it exists (2026-10-20): a review claimed the entity naming `Global` was
silently turned into ByLayer and so took the layer's Glass. Measured, it does
not: Draft's DXF reader keeps `Global` as that entity's OWN material, and only
a LAYER's `Global` lands absent. `src/io/dxfGlobalMaterial.test.ts` pins that.

Why ezdxf: Draft's reader is the thing under test, and a fixture written by
hand would carry the same reading of the format as the code reading it.

    python3 tools/ezdxfGlobalMaterialFixture.py
"""
import json
import os

import ezdxf

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "fixtures", "dxf-materials")
DXF = os.path.join(OUT, "ezdxf-global-entity-R2010.dxf")
JSON = os.path.join(OUT, "ezdxf-global-entity-R2010.json")

doc = ezdxf.new("R2010")
glass = doc.materials.new("Glass")
glob = doc.materials.get("Global")
layer = doc.layers.add("L")
layer.dxf.material_handle = glass.dxf.handle
msp = doc.modelspace()
named = msp.add_line((0, 0), (10, 0), dxfattribs={"layer": "L"})
named.dxf.material_handle = glob.dxf.handle
msp.add_line((0, 1), (10, 1), dxfattribs={"layer": "L"})
doc.saveas(DXF)

# The oracle: read back with ezdxf's OWN reader, by name.
back = ezdxf.readfile(DXF)
# ⚠ The collection iterates as (name, MATERIAL) pairs in ezdxf 1.4.4.
by_handle = {m.dxf.handle: m.dxf.name for _, m in back.materials}


def name_of(entity):
    h = entity.dxf.get("material_handle")
    return by_handle.get(h) if h else None


oracle = {
    "layers": {l.dxf.name: name_of(l) for l in back.layers if l.dxf.name == "L"},
    "lines": sorted(
        ({"y": e.dxf.start.y, "material": name_of(e)} for e in back.modelspace().query("LINE")),
        key=lambda r: r["y"],
    ),
}
with open(JSON, "w") as f:
    json.dump(oracle, f, indent=2, sort_keys=True)
    f.write("\n")
print(json.dumps(oracle))
