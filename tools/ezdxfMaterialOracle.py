#!/usr/bin/env python3
"""
What an INDEPENDENT reader says a DXF's materials are — ezdxf 1.4.4 (MIT).

Prints JSON: every MATERIAL by name, each entity's material by the NAME its
group 347 resolves to, and each layer's. Used two ways by
`src/io/dxfMaterials.test.ts`:

- once, by hand, over each committed SOURCE fixture — the output is committed
  beside it as `<fixture>.json`, the expectation the guard compares against;
- live, over what Draft EXPORTED, when python3 and ezdxf are on the machine.

⚠⚠ **What ezdxf models, and what it does not — read before trusting a field.**
ezdxf reads `AcDbMaterial` through a code -> attribute map in which repeated
codes are assigned in order of appearance. That is right for every field below
EXCEPT the specular colour METHOD: ezdxf lists it as group 73 where the DXF
reference says 76, so ezdxf never sees it. It is read here from ezdxf's own raw
tag stream (`ascii_tags_loader`), as the first 76 after the 44 gloss — still
ezdxf's tokenizer, not Draft's reader. The normal map, which shares the diffuse
map's codes, is not asked for: Draft reports it rather than carrying it.

    python3 tools/ezdxfMaterialOracle.py <file.dxf>
"""
import json
import sys

import ezdxf
from ezdxf import recover
from ezdxf.lldxf.tagger import ascii_tags_loader

ATTRS = [
    "description",
    "ambient_color_method", "ambient_color_factor", "ambient_color_value",
    "diffuse_color_method", "diffuse_color_factor", "diffuse_color_value",
    "diffuse_map_blend_factor", "diffuse_map_source", "diffuse_map_file_name",
    "diffuse_map_projection_method", "diffuse_map_tiling_method", "diffuse_map_auto_transform_method",
    "specular_gloss_factor", "specular_color_factor", "specular_color_value",
    "specular_map_blend_factor", "specular_map_source", "specular_map_file_name",
    "specular_map_projection_method", "specular_map_tiling_method", "specular_map_auto_transform_method",
    "reflection_map_blend_factor", "reflection_map_source", "reflection_map_file_name",
    "reflection_map_projection_method", "reflection_map_tiling_method", "reflection_map_auto_transform_method",
    "opacity", "opacity_map_blend_factor", "opacity_map_source", "opacity_map_file_name",
    "opacity_map_projection_method", "opacity_map_tiling_method", "opacity_map_auto_transform_method",
    "bump_map_blend_factor", "bump_map_source", "bump_map_file_name",
    "bump_map_projection_method", "bump_map_tiling_method", "bump_map_auto_transform_method",
    "refraction_index", "refraction_map_blend_factor", "refraction_map_source", "refraction_map_file_name",
    "refraction_map_projection_method", "refraction_map_tiling_method", "refraction_map_auto_transform_method",
    "reflectivity", "channel_flags",
]
MATRICES = {
    "diffuse": "diffuse_mapper_matrix",
    "specular": "specular_mapper_matrix",
    "reflection": "reflexion_mapper_matrix",
    "opacity": "opacity_mapper_matrix",
    "bump": "bump_mapper_matrix",
    "refraction": "refraction_mapper_matrix",
}
IDENTITY = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]


def specular_methods(path):
    """handle -> the specular colour method (group 76 after 44), from the raw tags."""
    out = {}
    with open(path, encoding="utf-8", errors="replace") as f:
        tags = list(ascii_tags_loader(f))
    i = 0
    while i < len(tags):
        if tags[i] == (0, "MATERIAL"):
            handle, body = None, False
            i += 1
            while i < len(tags) and tags[i][0] != 0:
                c, v = tags[i]
                if c == 5 and handle is None:
                    handle = v.upper()
                elif c == 100 and v == "AcDbMaterial":
                    body = True
                elif body and c == 76 and handle not in out:
                    out[handle] = int(v)
                i += 1
            continue
        i += 1
    return out


def main():
    path = sys.argv[1]
    try:
        doc = ezdxf.readfile(path)
    except Exception:  # a minimal witness has no HEADER; recover reads it the same
        doc, _ = recover.readfile(path)
    spec76 = specular_methods(path)

    materials = {}
    name_of = {}
    for m in doc.objects.query("MATERIAL"):
        name = m.dxf.get("name")
        name_of[m.dxf.handle.upper()] = name
        # ⚠ An omitted code and a stated default are the same material: a writer
        # may do either, and the reference application omits nearly everything.
        # ezdxf's own default for each attribute decides — never Draft's.
        entry = {a: m.dxf.get(a, m.dxf.get_default(a)) for a in ATTRS}
        entry["specular_color_method"] = spec76.get(m.dxf.handle.upper(), 0)
        entry["matrices"] = {}
        for channel, attr in MATRICES.items():
            mat = getattr(m, attr)
            # ⚠ None and the identity mean the same mapper: a writer may omit it.
            entry["matrices"][channel] = IDENTITY if mat is None else [float(v) for v in mat]
        materials[name] = entry

    def material_of(e):
        h = e.dxf.get("material_handle")
        return name_of.get(h.upper()) if h else None

    entities = []
    for e in doc.modelspace():
        entities.append({"space": "model", "type": e.dxftype(), "layer": e.dxf.get("layer"), "material": material_of(e)})
    for b in doc.blocks:
        if b.name.lower().startswith("*model") or b.name.lower().startswith("*paper"):
            continue
        for e in b:
            entities.append({"space": b.name, "type": e.dxftype(), "layer": e.dxf.get("layer"), "material": material_of(e)})
    layers = {l.dxf.name: material_of(l) for l in doc.layers}
    print(json.dumps({"materials": materials, "entities": entities, "layers": layers}, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
