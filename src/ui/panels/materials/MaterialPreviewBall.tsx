import { useEffect, useRef } from "react";
import type { Material } from "../../../engine/scene/material";
import { materialColorHex } from "../../../engine/scene/materialEdit";
import {
  generateProceduralTextureData,
  isProceduralTexturePath,
} from "../../../engine/render3d/pbrMaterials";
import { t } from "../../../i18n/t";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [180, 180, 190];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

/**
 * Live 2D-canvas shaded PBR material preview sphere reflecting diffuse colour,
 * procedural diffuse texture + bump perturbation, roughness specular lobe,
 * metallic reflection tint, opacity/Fresnel rim, and emissive glow.
 */
export function MaterialPreviewBall({ material, size = 36 }: { material: Material; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof ImageData === "undefined") return;

    const w = size;
    const h = size;
    const img = ctx.createImageData(w, h);
    const px = img.data;

    const [dr, dg, db] = hexToRgb(materialColorHex(material.diffuse));
    const [er, eg, eb] = hexToRgb(materialColorHex(material.pbr?.emission ?? material.emission));
    const roughness = material.pbr
      ? Math.max(0.05, Math.min(1, material.pbr.roughness))
      : Math.max(0.08, Math.min(0.95, 1 - (material.shine / 255) * 0.75));
    const metallic = material.pbr
      ? Math.max(0, Math.min(1, material.pbr.metallic))
      : Math.max(0, Math.min(1, material.reflectivity));
    const opacity = material.pbr
      ? Math.max(0.1, Math.min(1, material.pbr.opacity))
      : Math.max(0.1, Math.min(1, 1 - material.transparency));

    const diffuseTex = material.textures.find((tx) => tx.enabled && tx.slot === "diffuse");
    const procKind = diffuseTex ? isProceduralTexturePath(diffuseTex.path) : null;
    const texSize = 32;
    const procData = procKind ? generateProceduralTextureData(procKind, texSize) : null;
    const blend = diffuseTex ? Math.max(0, Math.min(1, diffuseTex.blend ?? 1)) : 0;

    // Light vector & view vector
    const lx = -0.48;
    const ly = -0.52;
    const lz = 0.706;
    const hx = -0.26;
    const hy = -0.29;
    const hz = 0.92;
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const r = Math.max(4, w * 0.44);
    const shininess = Math.pow(1 - roughness, 2) * 96 + 4;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / r;
        const dy = (y - cy) / r;
        const d2 = dx * dx + dy * dy;
        const idx = (y * w + x) * 4;
        if (d2 > 1) {
          // Subtle checker behind translucent spheres inside sphere silhouette only
          px[idx] = 0;
          px[idx + 1] = 0;
          px[idx + 2] = 0;
          px[idx + 3] = 0;
          continue;
        }
        const dz = Math.sqrt(Math.max(0, 1 - d2));
        let tr = dr;
        let tg = dg;
        let tb = db;
        let nx = dx;
        let ny = dy;
        let nz = dz;

        if (procData) {
          const u = ((Math.atan2(dx, dz) / (2 * Math.PI) + 0.5) * (diffuseTex?.repeat.u ?? 1)) % 1;
          const v = ((0.5 - dy * 0.5) * (diffuseTex?.repeat.v ?? 1)) % 1;
          const tx = Math.floor(((u < 0 ? u + 1 : u) * texSize)) % texSize;
          const ty = Math.floor(((v < 0 ? v + 1 : v) * texSize)) % texSize;
          const ti = (ty * texSize + tx) * 4;
          tr = Math.round(dr * (1 - blend) + procData.diffuse[ti]! * blend);
          tg = Math.round(dg * (1 - blend) + procData.diffuse[ti + 1]! * blend);
          tb = Math.round(db * (1 - blend) + procData.diffuse[ti + 2]! * blend);
          const bump = (procData.bump[ti]! - 128) / 255;
          nx += bump * 0.35;
          ny += bump * 0.35;
          const nlen = Math.hypot(nx, ny, nz) || 1;
          nx /= nlen;
          ny /= nlen;
          nz /= nlen;
        }

        const ndotl = Math.max(0.08, nx * lx + ny * ly + nz * lz);
        const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
        const spec = Math.pow(ndoth, shininess) * (0.35 + metallic * 0.75) * (1.05 - roughness * 0.65);
        const fresnel = Math.pow(1 - dz, 2.5) * (0.25 + (1 - opacity) * 0.55);

        const diffWeight = (1 - metallic * 0.65) * (0.22 + ndotl * 0.78);
        const specR = 255 * (1 - metallic) + tr * metallic;
        const specG = 255 * (1 - metallic) + tg * metallic;
        const specB = 255 * (1 - metallic) + tb * metallic;

        const outR = tr * diffWeight + specR * spec + er * 0.35 + fresnel * 180;
        const outG = tg * diffWeight + specG * spec + eg * 0.35 + fresnel * 180;
        const outB = tb * diffWeight + specB * spec + eb * 0.35 + fresnel * 210;

        const edgeAa = Math.min(1, (1 - Math.sqrt(d2)) * r * 1.1);
        px[idx] = Math.max(0, Math.min(255, Math.round(outR)));
        px[idx + 1] = Math.max(0, Math.min(255, Math.round(outG)));
        px[idx + 2] = Math.max(0, Math.min(255, Math.round(outB)));
        px[idx + 3] = Math.round(255 * Math.min(1, opacity + fresnel * 0.5) * edgeAa);
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [material, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      data-pbr-preview={material.id}
      aria-label={t("materialsPanel.preview.aria")}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        flex: "none",
        background: "radial-gradient(circle at 35% 30%, #2b303a 0%, #14161a 100%)",
        border: "1px solid var(--border)",
      }}
    />
  );
}
