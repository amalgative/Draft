#!/usr/bin/env python3
"""
The committed SOURCES for `src/io/dxfMaterials.test.ts` — written by ezdxf
1.4.4 (MIT) and cut from the reference application's own bytes, never by
Draft.

- `fixtures/dxf-materials/ezdxf-materials-R2010.dxf` — materials stating every
  field Draft carries (colour overrides and factors, gloss, opacity, refraction
  index, reflectivity, channel flags, a description, all six maps with files,
  blends and mappers), and objects of every kind naming them: a LINE, CIRCLE,
  LWPOLYLINE, TEXT, an INSERT and a LINE inside its block, a MESH, two 3DFACEs,
  a 3DSOLID (the rotated box 30D58 from `fixtures/dxf-3d`), one ByBlock and one
  with none — each on its OWN layer, so a reader can match object to object
  without handles. One layer names a material that is not `Global`.
- `fixtures/dxf-materials/refapp-materials-R2018.dxf` — the reference
  application's THREE materials as it wrote them in the library model's
  `2018_Library_final_model.dxf` (AC1032), cut verbatim: the `ACAD_MATERIAL` dictionary, `ByBlock`, `ByLayer`,
  `Global`, `Global`'s extension dictionary and its four tiling XRECORDs, with
  one layer and one LINE so an importer has a drawing. The model's author
  allowed the library files as fixtures (relayed by the PM, 2026-09-24); they
  live under the private root's `library/` (see `src/testing/privateRoot.ts`).

Each gets `<name>.json`: `tools/ezdxfMaterialOracle.py`'s reading of it — the
expectation the guard compares Draft's export against.

⚠ The specular colour METHOD is left at its default in the ezdxf fixture:
ezdxf writes it as group 73 (the reference says 76), which is a record no
file from the reference application has. That application's witness has none
either; `dxfMaterials.test.ts` covers 76 with a record written in the
reference's order.

    python3 tools/ezdxfMaterialFixture.py
"""
import json
import os
import subprocess
import sys

import ezdxf
from ezdxf.lldxf.tagger import ascii_tags_loader
from ezdxf.math import Matrix44

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "fixtures", "dxf-materials")
SUBSET = os.path.join(HERE, "..", "fixtures", "dxf-3d", "library-subset-R2010.dxf")
PRIVATE_ROOT = os.environ.get("AMDR_PRIVATE_FIXTURES") or os.path.expanduser("~/Dev/Test files")
LIB = os.path.join(PRIVATE_ROOT, "library", "2018_Library_final_model.dxf")


def rgb(r, g, b):
    """An AcCmEntityColor true-colour word, SIGNED as the reference application writes it."""
    v = (0xC2 << 24) | (r << 16) | (g << 8) | b
    return v - (1 << 32)


def ezdxf_fixture():
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 4
    msp = doc.modelspace()

    oak = doc.materials.new("Oak")
    d = oak.dxf
    d.description = "Quarter-sawn, oiled"
    d.ambient_color_method = 1
    d.ambient_color_factor = 0.25
    d.ambient_color_value = rgb(40, 30, 20)
    d.diffuse_color_method = 1
    d.diffuse_color_factor = 0.8
    d.diffuse_color_value = rgb(150, 111, 51)
    d.diffuse_map_blend_factor = 0.6
    d.diffuse_map_source = 1
    d.diffuse_map_file_name = "C:\\maps\\oak.jpg"
    d.diffuse_map_projection_method = 2
    d.diffuse_map_tiling_method = 2
    d.diffuse_map_auto_transform_method = 2
    oak.diffuse_mapper_matrix = Matrix44([0.5, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, 1, 0, 3.5, -2.0, 0, 1])
    d.specular_gloss_factor = 0.35
    d.specular_color_factor = 0.4
    d.specular_map_blend_factor = 0.5
    d.specular_map_file_name = "spec.png"
    d.reflection_map_blend_factor = 0.2
    d.reflection_map_file_name = "sky.hdr"
    d.reflection_map_projection_method = 4
    d.opacity = 0.75
    d.opacity_map_file_name = "cutout.png"
    d.opacity_map_tiling_method = 3
    d.bump_map_blend_factor = 0.9
    d.bump_map_file_name = "grain.png"
    oak.bump_mapper_matrix = Matrix44([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    d.refraction_index = 1.33
    d.refraction_map_file_name = "ripple.png"
    d.refraction_map_blend_factor = 0.15
    d.reflectivity = 0.3
    d.channel_flags = 47

    glass = doc.materials.new("Glass")
    g = glass.dxf
    g.diffuse_color_method = 1
    g.diffuse_color_value = rgb(200, 230, 255)
    g.opacity = 0.1
    g.refraction_index = 1.52

    global_ = doc.materials.get("Global")
    global_.diffuse_mapper_matrix = Matrix44([0.0208000000566244, 0, 0, 0, 0, 0.0208000000566244, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

    for name in ("line", "circle", "lwpoly", "text", "insert", "inblock", "mesh", "faces", "solid", "byblock", "plain"):
        doc.layers.add(name)
    doc.layers.add("layer-mat").dxf.material_handle = glass.dxf.handle

    msp.add_line((0, 0), (10, 0), dxfattribs={"layer": "line", "material_handle": oak.dxf.handle})
    msp.add_circle((5, 5), 2, dxfattribs={"layer": "circle", "material_handle": glass.dxf.handle})
    msp.add_lwpolyline([(0, 0), (4, 0), (4, 3)], dxfattribs={"layer": "lwpoly", "material_handle": doc.materials.get("ByBlock").dxf.handle})
    msp.add_text("oak", dxfattribs={"layer": "text", "material_handle": oak.dxf.handle, "height": 2.5})
    blk = doc.blocks.new("PANEL")
    blk.add_line((0, 0), (1, 1), dxfattribs={"layer": "inblock", "material_handle": glass.dxf.handle})
    msp.add_blockref("PANEL", (20, 0), dxfattribs={"layer": "insert", "material_handle": oak.dxf.handle})
    mesh = msp.add_mesh(dxfattribs={"layer": "mesh", "material_handle": glass.dxf.handle})
    with mesh.edit_data() as md:
        md.vertices = [(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)]
        md.faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    for tri in (((30, 0, 0), (31, 0, 0), (30, 1, 0)), ((31, 0, 0), (31, 1, 0), (30, 1, 0))):
        msp.add_3dface(list(tri), dxfattribs={"layer": "faces", "material_handle": oak.dxf.handle})
    subset = ezdxf.readfile(SUBSET)
    box = next(e for e in subset.modelspace() if e.dxftype() == "3DSOLID")
    solid = msp.add_3dsolid(dxfattribs={"layer": "solid", "material_handle": oak.dxf.handle})
    solid.sat = box.sat
    msp.add_line((0, 5), (5, 5), dxfattribs={"layer": "byblock", "material_handle": doc.materials.get("ByBlock").dxf.handle})
    msp.add_line((0, 9), (5, 9), dxfattribs={"layer": "plain"})
    return doc


def refapp_fixture():
    """The reference application's three materials and their dictionaries, cut VERBATIM."""
    with open(LIB, encoding="utf-8", errors="strict") as f:
        tags = list(ascii_tags_loader(f))
    records, cur = [], None
    for code, value in tags:
        if code == 0:
            cur = [(code, value)]
            records.append(cur)
        elif cur is not None:
            cur.append((code, value))
    by_handle = {}
    for r in records:
        for c, v in r[1:]:
            if c == 5:
                by_handle[v] = r
                break
    keep = ["72", "97", "96", "98", "110", "111", "112", "113", "114"]
    lines = []

    def emit(code, value):
        lines.append(str(code).rjust(3))
        lines.append(str(value))

    # ⚠ The HEADER, the root dictionary and the drawing around the records are
    # NOT the reference application's — a reader needs a version, a seed and a
    # root to find the material dictionary from, and that is all they give it.
    # The nine records after them are the reference application's bytes.
    for code, value in [(0, "SECTION"), (2, "HEADER"), (9, "$ACADVER"), (1, "AC1032"),
                        (9, "$HANDSEED"), (5, "200"), (0, "ENDSEC"),
                        (0, "SECTION"), (2, "TABLES"), (0, "TABLE"), (2, "LAYER"), (70, 1),
                        (0, "LAYER"), (2, "0"), (70, 0), (62, 7), (6, "Continuous"), (347, "98"),
                        (0, "ENDTAB"), (0, "ENDSEC"), (0, "SECTION"), (2, "ENTITIES"),
                        (0, "LINE"), (8, "0"), (10, 0.0), (20, 0.0), (30, 0.0), (11, 1.0), (21, 1.0), (31, 0.0),
                        (0, "ENDSEC"), (0, "SECTION"), (2, "OBJECTS"),
                        (0, "DICTIONARY"), (5, "C"), (330, "0"), (100, "AcDbDictionary"), (281, 1),
                        (3, "ACAD_MATERIAL"), (350, "72")]:
        emit(code, value)
    for h in keep:
        for code, value in by_handle[h]:
            emit(code, value)
    emit(0, "ENDSEC")
    emit(0, "EOF")
    return "\r\n".join(lines) + "\r\n"


def oracle(path):
    out = subprocess.run([sys.executable, os.path.join(HERE, "ezdxfMaterialOracle.py"), path],
                         check=True, capture_output=True, text=True).stdout
    with open(path[:-4] + ".json", "w") as f:
        f.write(out)


def main():
    os.makedirs(OUT, exist_ok=True)
    a = os.path.join(OUT, "ezdxf-materials-R2010.dxf")
    ezdxf_fixture().saveas(a)
    oracle(a)
    b = os.path.join(OUT, "refapp-materials-R2018.dxf")
    with open(b, "w", newline="") as f:
        f.write(refapp_fixture())
    oracle(b)
    print("wrote", a, b)


if __name__ == "__main__":
    main()
