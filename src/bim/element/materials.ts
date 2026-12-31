import { t } from "../../i18n/t";
import type { Drawing } from "../../engine/scene/drawing";
import { ON_MATERIAL_DEFAULTS, type Material, type MaterialColor } from "../../engine/scene/material";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import { floorLayers } from "./floor";
import { LAYERS_PARAMETER, readLayers } from "./wallType";

export const BIM_MAT_PREFIX = "bim-mat:" as const;

export const BIM_MATERIAL_IDS = {
  wallGypsum: "bim-mat:wall-gypsum",
  wallMasonry: "bim-mat:wall-masonry",
  concrete: "bim-mat:concrete",
  steel: "bim-mat:steel",
  wood: "bim-mat:wood",
  glass: "bim-mat:glass",
  roof: "bim-mat:roof",
  mass: "bim-mat:mass",
} as const;

export const BIM_4D_MATERIAL_IDS = {
  complete: "bim-mat:4d-complete",
  inProgress: "bim-mat:4d-in-progress",
  notStarted: "bim-mat:4d-not-started",
  unknown: "bim-mat:4d-unknown",
} as const;

export function scheduleStatusMaterialId(status: string): string | null {
  switch (status) {
    case "complete":
      return BIM_4D_MATERIAL_IDS.complete;
    case "inProgress":
      return BIM_4D_MATERIAL_IDS.inProgress;
    case "notStarted":
      return BIM_4D_MATERIAL_IDS.notStarted;
    case "unknown":
      return BIM_4D_MATERIAL_IDS.unknown;
    default:
      return null;
  }
}

const c = (r: number, g: number, b: number): MaterialColor => ({ r, g, b, a: 1 });

function customBimMaterial(
  id: string,
  name: string,
  diffuse: MaterialColor,
  metallic: number,
  roughness: number,
  transparency = 0,
): Material {
  const opacity = 1 - transparency;
  return {
    ...ON_MATERIAL_DEFAULTS,
    id,
    name,
    diffuse,
    ambient: c(diffuse.r * 0.28, diffuse.g * 0.28, diffuse.b * 0.28),
    specular: c(0.6, 0.6, 0.6),
    shine: Math.round((1 - roughness) * 255),
    transparency,
    reflectivity: metallic,
    indexOfRefraction: transparency > 0.2 ? 1.48 : 1.5,
    pbr: {
      baseColor: diffuse,
      metallic,
      roughness,
      specular: 0.45,
      specularTint: 0,
      subsurface: 0,
      subsurfaceScatteringColor: c(1, 1, 1),
      subsurfaceScatteringRadius: 0,
      anisotropic: 0,
      anisotropicRotation: 0,
      sheen: 0,
      sheenTint: 0.5,
      clearcoat: 0,
      clearcoatRoughness: 0.2,
      opacity,
      opacityIor: 1.5,
      opacityRoughness: roughness,
      emission: c(0, 0, 0),
    },
    textures: [],
    source: "draft",
  };
}

function buildBimMaterial(id: string): Material | null {
  switch (id) {
    case BIM_MATERIAL_IDS.wallGypsum:
      return customBimMaterial(id, t("bim.material.wallGypsum"), c(0.92, 0.91, 0.87), 0, 0.85);
    case BIM_MATERIAL_IDS.wallMasonry:
      return makePresetMaterial("Brick", id);
    case BIM_MATERIAL_IDS.concrete: {
      const m = makePresetMaterial("Concrete", id);
      const col = c(0.81, 0.79, 0.75);
      return {
        ...m,
        diffuse: col,
        pbr: m.pbr ? { ...m.pbr, baseColor: col, roughness: 0.78 } : undefined,
      };
    }
    case BIM_MATERIAL_IDS.steel: {
      const m = makePresetMaterial("BrushedSteel", id);
      const col = c(0.24, 0.28, 0.33);
      return {
        ...m,
        diffuse: col,
        specular: c(0.45, 0.48, 0.52),
        pbr: m.pbr ? { ...m.pbr, baseColor: col, metallic: 0.65, roughness: 0.38 } : undefined,
      };
    }
    case BIM_MATERIAL_IDS.wood:
      return makePresetMaterial("OakWood", id);
    case BIM_MATERIAL_IDS.glass: {
      const m = makePresetMaterial("Glass", id);
      const tint = c(0.24, 0.46, 0.64);
      return {
        ...m,
        diffuse: tint,
        specular: c(0.85, 0.92, 0.98),
        transparency: 0.56,
        pbr: m.pbr
          ? {
              ...m.pbr,
              baseColor: tint,
              metallic: 0.15,
              roughness: 0.06,
              clearcoat: 1.0,
              opacity: 0.44,
            }
          : undefined,
      };
    }
    case BIM_MATERIAL_IDS.roof:
      return customBimMaterial(id, t("bim.material.roofSlate"), c(0.29, 0.33, 0.36), 0.05, 0.78);
    case BIM_MATERIAL_IDS.mass:
      return customBimMaterial(id, t("bim.material.studyMass"), c(0.61, 0.53, 1.0), 0, 0.6, 0.55);
    case BIM_4D_MATERIAL_IDS.complete:
      return customBimMaterial(id, t("bim.schedule4d.status.complete"), c(0.18, 0.49, 0.2), 0.05, 0.65);
    case BIM_4D_MATERIAL_IDS.inProgress:
      return customBimMaterial(id, t("bim.schedule4d.status.inProgress"), c(0.88, 0.55, 0.0), 0.05, 0.55);
    case BIM_4D_MATERIAL_IDS.notStarted:
      return customBimMaterial(id, t("bim.schedule4d.status.notStarted"), c(0.23, 0.44, 0.69), 0, 0.7, 0.55);
    case BIM_4D_MATERIAL_IDS.unknown:
      return customBimMaterial(id, t("bim.schedule4d.status.unknown"), c(0.6, 0.6, 0.6), 0, 0.75, 0.35);
    default:
      return null;
  }
}

function mapMaterialKeyword(raw: string): string | null {
  const s = raw.toLowerCase();
  if (/glass|glaz|curtain/.test(s)) return BIM_MATERIAL_IDS.glass;
  if (/wood|timber|oak|cedar|pine|mahogany|door/.test(s)) return BIM_MATERIAL_IDS.wood;
  if (/steel|metal|iron|alum/.test(s)) return BIM_MATERIAL_IDS.steel;
  if (/brick|masonry|terracotta/.test(s)) return BIM_MATERIAL_IDS.wallMasonry;
  if (/concrete|cmu|slab|footing|foundation|stone/.test(s)) return BIM_MATERIAL_IDS.concrete;
  if (/gypsum|drywall|plaster|gwb|stucco/.test(s)) return BIM_MATERIAL_IDS.wallGypsum;
  if (/roof|slate|shingle/.test(s)) return BIM_MATERIAL_IDS.roof;
  return null;
}

/** Map a free-text material name or `bim-mat:*` token to a deterministic BIM PBR material ID. */
export function resolveMaterialToken(raw: string): string | null {
  if (raw.startsWith(BIM_MAT_PREFIX)) return raw;
  return mapMaterialKeyword(raw);
}

/** Resolve deterministic PBR material ID for a BIM element from its layer, type, or category. */
export function resolveBimMaterialId(model: ElementModel, element: Element): string {
  const type = model.type(element.typeId);
  const direct = element.parameters.material ?? type?.values.material;
  if (typeof direct === "string" && direct.trim()) {
    const matched = mapMaterialKeyword(direct);
    if (matched) return matched;
  }

  if (element.category === "floor") {
    for (const layer of floorLayers(model, element)) {
      const matched = mapMaterialKeyword(layer.material);
      if (matched) return matched;
    }
  } else {
    const rawLayers = element.parameters[LAYERS_PARAMETER] ?? type?.values[LAYERS_PARAMETER];
    if (rawLayers !== undefined) {
      for (const layer of readLayers(rawLayers).layers) {
        const matched = mapMaterialKeyword(layer.material);
        if (matched) return matched;
      }
    }
  }

  if (type?.name) {
    const byTypeName = mapMaterialKeyword(type.name);
    if (byTypeName) return byTypeName;
  }

  switch (element.category) {
    case "wall":
    case "ceiling":
      return BIM_MATERIAL_IDS.wallGypsum;
    case "floor":
    case "foundation":
      return BIM_MATERIAL_IDS.concrete;
    case "roof":
    case "roofTrim":
      return BIM_MATERIAL_IDS.roof;
    case "column":
    case "beam":
    case "brace":
    case "railing":
      return BIM_MATERIAL_IDS.steel;
    case "door":
    case "stair":
    case "ramp":
      return BIM_MATERIAL_IDS.wood;
    case "window":
    case "curtainWall":
      return BIM_MATERIAL_IDS.glass;
    case "mass":
      return BIM_MATERIAL_IDS.mass;
    default:
      return BIM_MATERIAL_IDS.wallGypsum;
  }
}

/** Register any missing `bim-mat:*` PBR materials onto `drawing` without clobbering edits. */
export function ensureBimMaterialsOnDrawing(
  drawing: Drawing,
  usedMaterialIds: ReadonlySet<string>,
): void {
  for (const id of usedMaterialIds) {
    if (!id.startsWith(BIM_MAT_PREFIX)) continue;
    if (drawing.material(id)) continue;
    const built = buildBimMaterial(id);
    if (built) drawing.setMaterial(built);
  }
}
