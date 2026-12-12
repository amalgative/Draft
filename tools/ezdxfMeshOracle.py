#!/usr/bin/env python3
"""
DXF MESHES written, and measured, by an INDEPENDENT implementation (spec.md
§13.2) — the fixture for `src/io/dxfMeshEzdxf.test.ts`.

Writes `fixtures/ezdxf-meshes.dxf` with ezdxf 1.4.4 (MIT) and, beside it,
`fixtures/ezdxf-meshes.json`: what ezdxf's OWN mesh tools say each object is —
triangle count, bounding box, whether the surface closes, and the volume it
encloses. Draft reads the same bytes through `dxfImport.ts` / `dxfMesh.ts`.

⚠⚠ **What each side measures, so the agreement is not over-read.** The DXF is
ezdxf's writer, not Draft's, so the group codes, the polyface's face records,
the polygon mesh's vertex order and the MESH's face list are laid out by other
people's reading of the format. The expected numbers come from ezdxf's
`MeshBuilder` / `MeshDiagnose` over ezdxf's own reading of those entities
(`MeshBuilder.from_polyface`, `from_mesh`), never from Draft's output. ⚠ The one
thing NOT independent is the 3DFACE JOINING: ezdxf has no such rule, so the
oracle for a run of faces is the shape they were written from — a box's
volume is its dimensions multiplied.

    python3 tools/ezdxfMeshOracle.py
"""
import json
import os

import ezdxf
from ezdxf.render import MeshBuilder, MeshVertexMerger, forms

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-meshes.dxf")
OUT_JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-meshes.json")


def box_faces(lo, hi):
    """The twelve triangles of a box, wound outward — as Draft's export writes a solid."""
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
         (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    quads = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    tris = []
    for a, b, c, d in quads:
        tris.append((v[a], v[b], v[c]))
        tris.append((v[a], v[c], v[d]))
    return tris


def measure(builder: MeshBuilder) -> dict:
    """ezdxf's own account of a mesh: triangles after its fan, box, closed, volume."""
    tri = MeshVertexMerger()
    for face in builder.tessellation(max_vertex_count=3):
        tri.add_face(face)
    diag = tri.diagnose()
    # ⚠ The box from the VERTICES the faces use, not `diag.bbox`, which read
    # y = -0.0556 on a mesh whose every vertex has y >= 0.
    used = [tri.vertices[i] for f in tri.faces for i in f]
    return {
        "triangles": len(tri.faces),
        "min": [min(v.x for v in used), min(v.y for v in used), min(v.z for v in used)],
        "max": [max(v.x for v in used), max(v.y for v in used), max(v.z for v in used)],
        "area": diag.surface_area(),
        "closed": diag.is_closed_surface,
        "volume": diag.volume() if diag.is_closed_surface else None,
    }


def polymesh_builder(pm) -> MeshBuilder:
    """
    A polygon mesh's cells, honouring its CLOSED flags.

    ⚠ Not `MeshBuilder.from_polyface`: ezdxf 1.4.4's builder walks m_count - 1
    by n_count - 1 cells whatever the flags say, so a tube closed in N comes
    back with its last column of cells missing. The flags themselves are read
    through ezdxf's own `is_m_closed` / `is_n_closed` (70 & 1, 70 & 32), and the
    vertices through its `get_mesh_vertex_cache`.
    """
    v = pm.get_mesh_vertex_cache()
    m_count, n_count = pm.dxf.m_count, pm.dxf.n_count
    rows = m_count if pm.is_m_closed else m_count - 1
    cols = n_count if pm.is_n_closed else n_count - 1
    b = MeshBuilder()
    for m in range(rows):
        for n in range(cols):
            m1, n1 = (m + 1) % m_count, (n + 1) % n_count
            b.add_face((v[m, n], v[m, n1], v[m1, n1], v[m1, n]))
    return b


def build():
    doc = ezdxf.new("R2018")
    doc.layers.add("FACES", color=1)
    doc.layers.add("MESHES", color=5)
    msp = doc.modelspace()
    expected = {}

    # 1. A 1 x 2 x 3 box as twelve 3DFACEs on layer FACES — Draft's own export's
    #    shape for a solid. One closed body, volume 6.
    for t in box_faces((0, 0, 0), (1, 2, 3)):
        msp.add_3dface([t[0], t[1], t[2], t[2]], dxfattribs={"layer": "FACES"})
    expected["box"] = {"layer": "FACES", "triangles": 12, "min": [0, 0, 0], "max": [1, 2, 3], "closed": True, "volume": 6.0}

    # 2. A LINE between runs, then two boxes back to back on one layer: one run,
    #    two connected pieces, so two bodies.
    msp.add_line((0, 0), (1, 1))
    for t in box_faces((10, 0, 0), (11, 1, 1)) + box_faces((20, 0, 0), (22, 2, 2)):
        msp.add_3dface([t[0], t[1], t[2], t[2]], dxfattribs={"layer": "FACES"})
    expected["twoBoxes"] = [
        {"triangles": 12, "min": [10, 0, 0], "max": [11, 1, 1], "closed": True, "volume": 1.0},
        {"triangles": 12, "min": [20, 0, 0], "max": [22, 2, 2], "closed": True, "volume": 8.0},
    ]

    # 3. One lone quad 3DFACE, own colour (ACI 3 = green), edge 2 invisible.
    msp.add_3dface([(0, 10, 0), (4, 10, 0), (4, 14, 1), (0, 14, 1)],
                   dxfattribs={"layer": "FACES", "color": 3, "invisible_edges": 2})
    expected["quad"] = {"triangles": 2, "min": [0, 10, 0], "max": [4, 14, 1], "closed": False, "hidden": True, "color": "#00ff00"}

    # 4. A polyface: a closed cube of six quads, via ezdxf's own cube form.
    cube = forms.cube().scale_uniform(2).translate(50, 0, 1)
    pf = msp.add_polyface(dxfattribs={"layer": "MESHES"})
    pf.append_faces(cube.faces_as_vertices())
    pf.optimize()
    expected["polyface"] = {"layer": "MESHES", **measure(MeshBuilder.from_polyface(pf))}

    # 5. A polygon mesh, 3 x 4, open both ways, curved along M only.
    #    ⚠ Every CELL is planar (z depends on m alone), so its area does not
    #    depend on which diagonal splits it: a saddle's does, and ezdxf's
    #    tessellation and Draft's fan chose different diagonals — two correct
    #    answers the oracle could not tell apart.
    pm = msp.add_polymesh((3, 4), dxfattribs={"layer": "MESHES"})
    for m in range(3):
        for n in range(4):
            pm.set_mesh_vertex((m, n), (60 + m, n, 0.25 * m * m))
    expected["polymesh"] = {"layer": "MESHES", **measure(polymesh_builder(pm))}

    # 6. A polygon mesh closed in N (70 & 32): a square tube of 2 rows x 4 columns.
    tube = msp.add_polymesh((2, 4), dxfattribs={"layer": "MESHES"})
    ring = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for m in range(2):
        for n, (x, y) in enumerate(ring):
            tube.set_mesh_vertex((m, n), (70 + x, y, 3 * m))
    tube.dxf.flags = tube.dxf.flags | 32
    expected["tube"] = {"layer": "MESHES", **measure(polymesh_builder(tube))}

    # 7. A MESH: a cube cage, level 0, colour by layer. And the same cage with a
    #    smoothing level of 2, which the reference application displays smoothed.
    cage = forms.cube().scale_uniform(3).translate(80, 0, 1.5)
    m0 = msp.add_mesh(dxfattribs={"layer": "MESHES"})
    with m0.edit_data() as d:
        d.vertices = list(cage.vertices)
        d.faces = [tuple(f) for f in cage.faces]
    expected["mesh"] = {"layer": "MESHES", **measure(MeshBuilder.from_mesh(m0))}
    m2 = msp.add_mesh(dxfattribs={"layer": "MESHES"})
    with m2.edit_data() as d:
        d.vertices = list(cage.translate(10, 0, 0).vertices)
        d.faces = [tuple(f) for f in cage.faces]
    m2.dxf.subdivision_levels = 2
    expected["smoothed"] = {"layer": "MESHES", "level": 2, **measure(MeshBuilder.from_mesh(m2))}

    doc.saveas(OUT_DXF)
    with open(OUT_JSON, "w") as f:
        json.dump({"ezdxf": ezdxf.__version__, "expected": expected}, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    build()
