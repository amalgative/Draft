/**
 * Pure WebGL2 GPU Progressive Path Tracer + MRT Albedo-Demodulated À-Trous Denoiser.
 *
 * Uses zero external npm dependencies and zero Three.js internal shader chunks:
 * packs the flat SAH BVH, triangle/UV/material buffers, and RGBA8 texture atlas
 * into GPU textures; runs multi-bounce Principled GGX/Lambertian/Thin-Glass path
 * tracing with R2 low-discrepancy sampling, physical atmospheric sky, transparent
 * shadow transmittance, and ping-pong MRT HDR accumulation; finishes with an
 * albedo-demodulated, normal/albedo/depth-guided À-Trous denoiser and ACES /
 * Khronos Neutral tone mapping pass.
 */

import { BVH_NODE_STRIDE, buildFlatBvh, type FlatBvh } from "./bvh";
import {
  colorGradeIndex,
  hatchPatternIndex,
  printPaletteIndex,
  stylizationModeIndex,
} from "../stylization";
import {
  buildHdriImportanceTable,
  type PathTraceCamera,
  type PathTraceEnvCdf,
  type PathTraceEnvironment,
  type PathTraceLight,
  type PathTraceSceneSnapshot,
  type PathTraceTileRect,
} from "./sceneSnapshot";

const TEX_WIDTH = 2048;
const MAX_LOCAL_LIGHTS = 8;

const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = pos;
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
`;

const PATHTRACE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
layout(location = 0) out vec4 outAccum;
layout(location = 1) out vec4 outAlbedo;
layout(location = 2) out vec4 outNormDepth;

uniform sampler2D uPrevAccum;
uniform sampler2D uPrevAlbedo;
uniform sampler2D uPrevNormDepth;
uniform sampler2D uBvhTex;
uniform sampler2D uTriPosTex;
uniform sampler2D uTriNormTex;
uniform sampler2D uTriColTex;
uniform sampler2D uMatTex;
uniform sampler2D uTexAtlas;
uniform ivec4 uTexAtlasInfo;

uniform vec2 uResolution;
uniform vec4 uTileInfo;
uniform int uSampleIndex;
uniform int uMaxBounces;
uniform int uNodeCount;
uniform int uMatCount;
uniform int uTexWidth;
uniform float uSceneScale;

uniform int uCamOrtho;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamForward;
uniform float uCamTanHalfFov;
uniform float uCamAspect;
uniform vec2 uCamOrthoHalf;
uniform float uCamAperture;
uniform float uCamFocusDist;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uSunAngularRadius;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundColor;
uniform float uIblIntensity;
uniform int uShadowsEnabled;
uniform int uHasClip;
uniform vec4 uClipPlane;
uniform int uHasSectionBox;
uniform vec3 uSectionBoxMin;
uniform vec3 uSectionBoxMax;
uniform sampler2D uEnvMapTex;
uniform int uHasEnvMap;
uniform ivec2 uEnvMapSize;
uniform float uEnvRotation;
uniform sampler2D uEnvCdfTex;
uniform int uHasEnvCdf;
uniform ivec2 uEnvCdfSize;

uniform int uLightCount;
uniform vec4 uLightPosKind[${MAX_LOCAL_LIGHTS}];
uniform vec4 uLightDirCosOut[${MAX_LOCAL_LIGHTS}];
uniform vec4 uLightColInt[${MAX_LOCAL_LIGHTS}];
uniform float uLightCosIn[${MAX_LOCAL_LIGHTS}];
uniform vec4 uLightHalfU[${MAX_LOCAL_LIGHTS}];
uniform vec4 uLightHalfV[${MAX_LOCAL_LIGHTS}];

const float PI = 3.14159265359;
const float INV_PI = 0.31830988618;

uint rngState;
uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
float rand01() {
  rngState = pcgHash(rngState);
  return float(rngState) / 4294967296.0;
}

vec4 fetchTexel(sampler2D tex, int idx) {
  int y = idx / uTexWidth;
  int x = idx - y * uTexWidth;
  return texelFetch(tex, ivec2(x, y), 0);
}

bool clipRejected(vec3 p) {
  if (uHasClip != 0 && dot(p, uClipPlane.xyz) + uClipPlane.w < 0.0) return true;
  if (uHasSectionBox != 0) {
    if (p.x < uSectionBoxMin.x || p.y < uSectionBoxMin.y || p.z < uSectionBoxMin.z ||
        p.x > uSectionBoxMax.x || p.y > uSectionBoxMax.y || p.z > uSectionBoxMax.z) {
      return true;
    }
  }
  return false;
}

float slabDist(vec3 bMin, vec3 bMax, vec3 ro, vec3 invDir, float tMin, float tMax) {
  vec3 t1 = (bMin - ro) * invDir;
  vec3 t2 = (bMax - ro) * invDir;
  vec3 tNear = min(t1, t2);
  vec3 tFar = max(t1, t2);
  float t0 = max(max(tNear.x, tNear.y), tNear.z);
  float tf = min(min(tFar.x, tFar.y), tFar.z);
  if (tf >= max(t0, tMin) && t0 <= tMax) {
    return t0 < tMin ? tMin : t0;
  }
  return 1e30;
}

struct HitInfo {
  float t;
  int triIdx;
  float u;
  float v;
};

bool intersectBvh(vec3 ro, vec3 rd, float tMin, float tMax, bool anyHit, out HitInfo outHit) {
  outHit.t = tMax;
  outHit.triIdx = -1;
  outHit.u = 0.0;
  outHit.v = 0.0;
  if (uNodeCount <= 0) return false;

  vec3 invDir = vec3(
    abs(rd.x) > 1e-12 ? 1.0 / rd.x : (rd.x >= 0.0 ? 1e12 : -1e12),
    abs(rd.y) > 1e-12 ? 1.0 / rd.y : (rd.y >= 0.0 ? 1e12 : -1e12),
    abs(rd.z) > 1e-12 ? 1.0 / rd.z : (rd.z >= 0.0 ? 1e12 : -1e12)
  );

  vec4 r0 = fetchTexel(uBvhTex, 0);
  vec4 r1 = fetchTexel(uBvhTex, 1);
  if (slabDist(r0.xyz, r1.xyz, ro, invDir, tMin, tMax) >= 1e29) return false;

  int stack[64];
  int sp = 0;
  stack[sp++] = 0;

  while (sp > 0) {
    int nodeIdx = stack[--sp];
    vec4 n0 = fetchTexel(uBvhTex, nodeIdx * 2);
    vec4 n1 = fetchTexel(uBvhTex, nodeIdx * 2 + 1);
    int first = int(n0.w + 0.5);
    int triCount = int(n1.w + 0.5);

    if (triCount > 0) {
      for (int k = 0; k < triCount; k++) {
        int ti = first + k;
        vec3 v0 = fetchTexel(uTriPosTex, ti * 3).xyz;
        vec3 v1 = fetchTexel(uTriPosTex, ti * 3 + 1).xyz;
        vec3 v2 = fetchTexel(uTriPosTex, ti * 3 + 2).xyz;
        vec3 e1 = v1 - v0;
        vec3 e2 = v2 - v0;
        vec3 h = cross(rd, e2);
        float det = dot(e1, h);
        if (abs(det) < 1e-9) continue;
        float invDet = 1.0 / det;
        vec3 s = ro - v0;
        float u = invDet * dot(s, h);
        if (u < 0.0 || u > 1.0) continue;
        vec3 q = cross(s, e1);
        float v = invDet * dot(rd, q);
        if (v < 0.0 || u + v > 1.0) continue;
        float t = invDet * dot(e2, q);
        if (t >= tMin && t < outHit.t) {
          if (uHasClip != 0 && clipRejected(ro + rd * t)) continue;
          outHit.t = t;
          outHit.triIdx = ti;
          outHit.u = u;
          outHit.v = v;
          if (anyHit) return true;
        }
      }
      continue;
    }

    int leftIdx = first;
    int rightIdx = first + 1;
    vec4 l0 = fetchTexel(uBvhTex, leftIdx * 2);
    vec4 l1 = fetchTexel(uBvhTex, leftIdx * 2 + 1);
    vec4 ri0 = fetchTexel(uBvhTex, rightIdx * 2);
    vec4 ri1 = fetchTexel(uBvhTex, rightIdx * 2 + 1);
    float dL = slabDist(l0.xyz, l1.xyz, ro, invDir, tMin, outHit.t);
    float dR = slabDist(ri0.xyz, ri1.xyz, ro, invDir, tMin, outHit.t);
    if (dL < 1e29 && dR < 1e29) {
      if (dL < dR) {
        if (sp < 62) { stack[sp++] = rightIdx; stack[sp++] = leftIdx; }
      } else {
        if (sp < 62) { stack[sp++] = leftIdx; stack[sp++] = rightIdx; }
      }
    } else if (dL < 1e29) {
      if (sp < 63) stack[sp++] = leftIdx;
    } else if (dR < 1e29) {
      if (sp < 63) stack[sp++] = rightIdx;
    }
  }

  return outHit.triIdx >= 0;
}

vec3 sampleAtlas(int tileIdx, vec2 uv, vec2 rep, vec2 off) {
  if (tileIdx < 0 || tileIdx >= uTexAtlasInfo.w || uTexAtlasInfo.x <= 1) return vec3(1.0);
  float ts = float(uTexAtlasInfo.x);
  int cols = max(1, uTexAtlasInfo.y);
  int rows = max(1, uTexAtlasInfo.z);
  int tx = tileIdx - (tileIdx / cols) * cols;
  int ty = tileIdx / cols;
  vec2 f = fract(uv * rep + off);
  float halfPx = 0.5 / ts;
  float fu = clamp(f.x, halfPx, 1.0 - halfPx);
  float fv = clamp(1.0 - f.y, halfPx, 1.0 - halfPx);
  vec2 auv = (vec2(float(tx), float(ty)) + vec2(fu, fv)) / vec2(float(cols), float(rows));
  return texture(uTexAtlas, auv).rgb;
}

vec3 traceShadowTransmittance(vec3 ro, vec3 rd, float tMin, float tMax) {
  if (uShadowsEnabled == 0) return vec3(1.0);
  vec3 trans = vec3(1.0);
  vec3 curO = ro;
  float remaining = tMax;
  for (int skip = 0; skip < 4; skip++) {
    HitInfo sh;
    if (!intersectBvh(curO, rd, tMin, remaining, false, sh)) {
      return trans;
    }
    vec4 n0Data = fetchTexel(uTriNormTex, sh.triIdx * 3);
    int matIdx = clamp(int(n0Data.w + 0.5), 0, max(0, uMatCount - 1));
    vec4 m0 = fetchTexel(uMatTex, matIdx * 5);
    vec4 m2 = fetchTexel(uMatTex, matIdx * 5 + 2);
    float tr = clamp(m2.x, 0.0, 1.0);
    if (tr < 0.05) {
      return vec3(0.0);
    }
    vec3 glassTint = mix(vec3(1.0), clamp(m0.rgb, 0.0, 1.0), 0.65);
    trans *= glassTint * pow(tr, 0.78);
    if (max(trans.r, max(trans.g, trans.b)) < 0.01) {
      return vec3(0.0);
    }
    float stepAdv = max(tMin, sh.t * 1e-4) + sh.t;
    curO = curO + rd * stepAdv;
    remaining -= stepAdv;
    if (remaining <= tMin) return trans;
  }
  return trans;
}

vec3 sampleEnvMapBilinear(vec3 rd) {
  int w = max(1, uEnvMapSize.x);
  int h = max(1, uEnvMapSize.y);
  float phi = atan(rd.y, rd.x) + uEnvRotation;
  float u = fract(0.5 - phi / (2.0 * PI));
  float v = clamp(acos(clamp(rd.z, -1.0, 1.0)) / PI, 0.0, 1.0);
  float fx = u * float(w) - 0.5;
  float fy = v * float(h - 1);
  int x0 = int(floor(fx));
  int y0 = clamp(int(floor(fy)), 0, h - 1);
  int x1 = x0 + 1;
  int y1 = min(h - 1, y0 + 1);
  float ax = fx - floor(fx);
  float ay = fy - floor(fy);
  x0 = ((x0 % w) + w) % w;
  x1 = ((x1 % w) + w) % w;
  vec3 c00 = texelFetch(uEnvMapTex, ivec2(x0, y0), 0).rgb;
  vec3 c10 = texelFetch(uEnvMapTex, ivec2(x1, y0), 0).rgb;
  vec3 c01 = texelFetch(uEnvMapTex, ivec2(x0, y1), 0).rgb;
  vec3 c11 = texelFetch(uEnvMapTex, ivec2(x1, y1), 0).rgb;
  return mix(mix(c00, c10, ax), mix(c01, c11, ax), ay);
}

float envCdfPdfForDir(vec3 rd) {
  if (uHasEnvCdf == 0 || uHasEnvMap == 0) return 0.0;
  int cw = max(2, uEnvCdfSize.x);
  int ch = max(2, uEnvCdfSize.y);
  float phi = atan(rd.y, rd.x) + uEnvRotation;
  float u = fract(0.5 - phi / (2.0 * PI));
  float v = clamp(acos(clamp(rd.z, -1.0, 1.0)) / PI, 0.0, 1.0);
  int cx = clamp(int(floor(u * float(cw))), 0, cw - 1);
  int cy = clamp(int(floor(v * float(ch))), 0, ch - 1);
  vec4 t = texelFetch(uEnvCdfTex, ivec2(cx, cy), 0);
  float cellW = t.z;
  float sinT = max(0.005, t.w);
  float solidAngle = sinT * (2.0 * PI * PI) / float(cw * ch);
  return cellW / max(1e-6, solidAngle);
}

void sampleEnvCdf(float u1, float u2, out vec3 outDir, out float outPdf) {
  int cw = max(2, uEnvCdfSize.x);
  int ch = max(2, uEnvCdfSize.y);
  // Binary search marginal CDF along rows (stored in .g)
  int loY = 0;
  int hiY = ch - 1;
  for (int i = 0; i < 8; i++) {
    if (loY >= hiY) break;
    int mid = (loY + hiY) >> 1;
    if (texelFetch(uEnvCdfTex, ivec2(0, mid), 0).g < u1) loY = mid + 1;
    else hiY = mid;
  }
  // Binary search conditional CDF along selected row (stored in .r)
  int loX = 0;
  int hiX = cw - 1;
  for (int i = 0; i < 8; i++) {
    if (loX >= hiX) break;
    int mid = (loX + hiX) >> 1;
    if (texelFetch(uEnvCdfTex, ivec2(mid, loY), 0).r < u2) loX = mid + 1;
    else hiX = mid;
  }
  vec4 t = texelFetch(uEnvCdfTex, ivec2(loX, loY), 0);
  float u = (float(loX) + 0.5) / float(cw);
  float v = (float(loY) + 0.5) / float(ch);
  float phi = (0.5 - u) * 2.0 * PI - uEnvRotation;
  float theta = v * PI;
  float sinT = sin(theta);
  outDir = normalize(vec3(sinT * cos(phi), sinT * sin(phi), cos(theta)));
  float solidAngle = max(0.005, t.w) * (2.0 * PI * PI) / float(cw * ch);
  outPdf = t.z / max(1e-6, solidAngle);
}

vec3 sampleSky(vec3 rd, bool allowSunDisk) {
  if (uHasEnvMap != 0) {
    return sampleEnvMapBilinear(rd) * max(0.0, uIblIntensity);
  }
  float up = rd.z;
  float sunElev = clamp(uSunDir.z, 0.0, 1.0);
  float lowSun = pow(1.0 - sunElev, 2.2);
  vec3 warmHorizon = mix(uSkyHorizon, uSunColor * 1.15, lowSun * 0.45);
  vec3 col;
  if (up >= 0.0) {
    float hMix = pow(clamp(up, 0.0, 1.0), 0.44);
    float rayleighOpt = exp(-up * 4.2);
    col = mix(warmHorizon, uSkyZenith, hMix);
    // Atmospheric Rayleigh horizon limb brightening & twilight warmth
    col += mix(uSkyHorizon, uSunColor, 0.55 * lowSun) * (rayleighOpt * 0.22);
    float band = exp(-up * 8.0);
    col += uSunColor * (band * lowSun * 0.34);
  } else {
    col = mix(warmHorizon, uGroundColor, pow(clamp(-up, 0.0, 1.0), 0.42));
  }

  // Henyey-Greenstein Mie solar aureole
  float mu = clamp(dot(rd, uSunDir), -1.0, 1.0);
  if (uSunIntensity > 0.0) {
    float g = 0.78;
    float g2 = g * g;
    float denom = max(0.02, 1.0 + g2 - 2.0 * g * mu);
    float mie = (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
    col += uSunColor * (min(mie, 1.6) * 0.14 * uSunIntensity * smoothstep(-0.15, 0.2, rd.z + 0.15));
  }

  // Direct solar disk (suppressed on diffuse secondary bounces where NEE already sampled the sun)
  if (allowSunDisk && uSunIntensity > 0.0) {
    float sunCos = cos(max(0.005, uSunAngularRadius));
    if (mu >= sunCos) {
      col += uSunColor * (uSunIntensity * 3.5);
    }
  }
  return col * max(0.0, uIblIntensity);
}

vec3 fresnelSchlick(float cosTheta, vec3 f0) {
  return f0 + (1.0 - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

float distributionGgx(float ndoth, float alpha) {
  float a2 = alpha * alpha;
  float denom = ndoth * ndoth * (a2 - 1.0) + 1.0;
  return a2 / max(1e-6, PI * denom * denom);
}

float visibilitySmithGgx(float ndotv, float ndotl, float alpha) {
  float a2 = alpha * alpha;
  float gv = ndotl * sqrt(ndotv * ndotv * (1.0 - a2) + a2);
  float gl = ndotv * sqrt(ndotl * ndotl * (1.0 - a2) + a2);
  return 0.5 / max(1e-5, gv + gl);
}

vec3 evalDirectBrdf(
  vec3 n,
  vec3 v,
  vec3 l,
  vec3 albedo,
  float roughness,
  float metalness,
  float clearcoat,
  float clearcoatRoughness
) {
  float ndotl = max(dot(n, l), 0.0);
  float ndotv = max(dot(n, v), 1e-4);
  if (ndotl <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float ndoth = max(dot(n, h), 0.0);
  float vdoth = max(dot(v, h), 0.0);
  float alpha = max(0.002, roughness * roughness);
  vec3 f0 = mix(vec3(0.04), albedo, metalness);
  vec3 f = fresnelSchlick(vdoth, f0);
  float d = distributionGgx(ndoth, alpha);
  float vis = visibilitySmithGgx(ndotv, ndotl, alpha);
  vec3 spec = f * (d * vis);
  vec3 kd = (vec3(1.0) - f) * (1.0 - metalness);
  vec3 diff = kd * albedo * INV_PI;
  vec3 base = diff + spec;
  if (clearcoat > 0.001) {
    float ccAlpha = max(0.002, clearcoatRoughness * clearcoatRoughness);
    float fc = clearcoat * fresnelSchlick(vdoth, vec3(0.04)).r;
    float dCc = distributionGgx(ndoth, ccAlpha);
    float visCc = visibilitySmithGgx(ndotv, ndotl, ccAlpha);
    base = base * (1.0 - fc) + vec3(fc * dCc * visCc);
  }
  return base * ndotl;
}

vec3 sampleOnb(vec3 n, vec3 local) {
  vec3 helper = abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 tangent = normalize(cross(helper, n));
  vec3 bitangent = cross(n, tangent);
  return normalize(tangent * local.x + bitangent * local.y + n * local.z);
}

vec3 cosineHemisphere(vec3 n) {
  float u1 = rand01();
  float u2 = rand01();
  float r = sqrt(u1);
  float phi = 6.2831853 * u2;
  return sampleOnb(n, vec3(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - u1))));
}

vec3 sampleGgxVndf(vec3 n, vec3 viewDir, float alpha, float u1, float u2) {
  vec3 helper = abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(helper, n));
  vec3 b = cross(n, t);
  vec3 vLocal = vec3(dot(viewDir, t), dot(viewDir, b), max(1e-4, dot(viewDir, n)));
  vec3 vh = normalize(vec3(alpha * vLocal.x, alpha * vLocal.y, vLocal.z));
  float phi = 6.2831853 * u2;
  float z = (1.0 - u1) * (1.0 + vh.z) - vh.z;
  float sinT = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  vec3 c = vec3(sinT * cos(phi), sinT * sin(phi), z);
  vec3 nh = c + vh;
  vec3 hLocal = normalize(vec3(alpha * nh.x, alpha * nh.y, max(1e-5, nh.z)));
  return normalize(t * hLocal.x + b * hLocal.y + n * hLocal.z);
}

vec3 sampleSunDisk(vec3 sunDir, float angRad, float u1, float u2) {
  float r = sqrt(clamp(u1, 0.0, 1.0)) * sin(max(0.0, angRad));
  float phi = 6.2831853 * u2;
  return sampleOnb(sunDir, vec3(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - r * r))));
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 fullPx = ivec2(int(uTileInfo.x) + px.x, int(uTileInfo.y) + px.y);
  uint baseHash = pcgHash(uint(fullPx.x) * 1973u + uint(fullPx.y) * 9277u + 911u);
  rngState = pcgHash(baseHash ^ (uint(uSampleIndex + 1) * 26699u));

  // Adaptive convergence early-out: keep already-converged pixels verbatim on 3 of 4 frames
  if (uSampleIndex >= 16 && ((uint(uSampleIndex) + baseHash) & 3u) != 0u) {
    vec4 prevA = texelFetch(uPrevAccum, px, 0);
    float prevL = dot(prevA.rgb, vec3(0.2126, 0.7152, 0.0722));
    float prevVar = max(0.0, prevA.a - prevL * prevL);
    float relSe = sqrt(prevVar / max(1.0, float(uSampleIndex))) / max(0.08, prevL);
    if (relSe < 0.012) {
      outAccum = prevA;
      outAlbedo = texelFetch(uPrevAlbedo, px, 0);
      outNormDepth = texelFetch(uPrevNormDepth, px, 0);
      return;
    }
  }

  // Independent per-pixel Cranley-Patterson shifts for stratified R2 sequences (bounce 0)
  uint h1 = pcgHash(baseHash ^ 0x9e3779b9u);
  uint h2 = pcgHash(baseHash ^ 0x85ebca6bu);
  uint h3 = pcgHash(baseHash ^ 0xc2b2ae35u);
  float sIdx = float(uSampleIndex + 1);
  vec2 r2Jit = fract(vec2(0.7548776662, 0.5698402909) * sIdx + vec2(float(baseHash & 0xffffu), float(baseHash >> 16u)) / 65536.0);
  vec2 r2Sun = fract(vec2(0.6180339887, 0.3247179572) * sIdx + vec2(float(h1 & 0xffffu), float(h1 >> 16u)) / 65536.0);
  vec2 r2Brdf = fract(vec2(0.8191725134, 0.6710436067) * sIdx + vec2(float(h2 & 0xffffu), float(h2 >> 16u)) / 65536.0);
  vec2 r2Area = fract(vec2(0.8566748839, 0.7338918566) * sIdx + vec2(float(h3 & 0xffffu), float(h3 >> 16u)) / 65536.0);

  vec2 jitter = r2Jit - 0.5;
  vec2 ndc = ((vec2(fullPx) + 0.5 + jitter) / max(vec2(1.0), uTileInfo.zw)) * 2.0 - 1.0;

  vec3 ro;
  vec3 rd;
  if (uCamOrtho != 0) {
    ro = uCamPos + uCamRight * (ndc.x * uCamOrthoHalf.x) + uCamUp * (ndc.y * uCamOrthoHalf.y);
    rd = normalize(uCamForward);
  } else {
    ro = uCamPos;
    rd = normalize(uCamForward + uCamRight * (ndc.x * uCamTanHalfFov * uCamAspect) + uCamUp * (ndc.y * uCamTanHalfFov));
    if (uCamAperture > 1e-6 && uCamFocusDist > 1e-4) {
      float fwdDot = max(1e-4, dot(rd, uCamForward));
      vec3 focusPt = ro + rd * (uCamFocusDist / fwdDot);
      float lr = sqrt(rand01()) * uCamAperture;
      float lphi = 6.2831853 * rand01();
      ro += uCamRight * (lr * cos(lphi)) + uCamUp * (lr * sin(lphi));
      rd = normalize(focusPt - ro);
    }
  }

  vec3 directRad = vec3(0.0);
  vec3 indirectRad = vec3(0.0);
  vec3 primaryAlbedo = vec3(1.0);
  vec3 primaryNormal = vec3(0.0, 0.0, 1.0);
  float primaryDepth = 1e4;
  float primaryHit = 0.0;
  float invScale = 1.0 / max(1.0, uSceneScale);

  vec3 camRo = ro;
  vec3 camRd = rd;
  bool hasReflBranch = false;
  vec3 reflRo = vec3(0.0);
  vec3 reflRd = vec3(0.0);
  vec3 reflThr = vec3(0.0);
  float reflRough = 0.0;

  for (int branch = 0; branch < 2; branch++) {
    if (branch == 1 && !hasReflBranch) break;
    vec3 throughput = branch == 0 ? vec3(1.0) : reflThr;
    ro = branch == 0 ? camRo : reflRo;
    rd = branch == 0 ? camRd : reflRd;
    bool lastBounceSpecular = branch == 0;
    float lastDiffusePdf = 0.0;
    bool isFirstOpaque = true;
    float pathMaxRough = branch == 0 ? 0.0 : reflRough;

    for (int bounce = 0; bounce < 9; bounce++) {
      if (bounce > uMaxBounces) break;
      HitInfo hit;
      if (!intersectBvh(ro, rd, 1e-4, 1e30, false, hit)) {
        vec3 skyCol = throughput * sampleSky(rd, (branch == 0 && bounce == 0) || lastBounceSpecular);
        if (uHasEnvCdf != 0 && uHasEnvMap != 0 && !lastBounceSpecular && lastDiffusePdf > 0.0) {
          float envPdfMiss = envCdfPdfForDir(rd);
          float p2 = lastDiffusePdf * lastDiffusePdf;
          float e2 = envPdfMiss * envPdfMiss;
          skyCol *= p2 / max(1e-8, p2 + e2);
        }
        if (branch == 0 && bounce == 0) {
          directRad += skyCol;
          primaryAlbedo = vec3(1.0);
          primaryNormal = -rd;
          primaryDepth = 1e4;
          primaryHit = 0.0;
        } else if (isFirstOpaque) {
          directRad += skyCol;
        } else {
          indirectRad += skyCol;
        }
        break;
      }

    float w0 = 1.0 - hit.u - hit.v;
    vec4 n0Data = fetchTexel(uTriNormTex, hit.triIdx * 3);
    vec3 n1 = fetchTexel(uTriNormTex, hit.triIdx * 3 + 1).xyz;
    vec3 n2 = fetchTexel(uTriNormTex, hit.triIdx * 3 + 2).xyz;
    vec3 n = normalize(n0Data.xyz * w0 + n1 * hit.u + n2 * hit.v);
    bool frontFace = dot(n, rd) < 0.0;
    if (!frontFace) n = -n;

    vec4 p0 = fetchTexel(uTriPosTex, hit.triIdx * 3);
    vec4 p1 = fetchTexel(uTriPosTex, hit.triIdx * 3 + 1);
    vec4 p2 = fetchTexel(uTriPosTex, hit.triIdx * 3 + 2);
    vec4 c0Data = fetchTexel(uTriColTex, hit.triIdx * 3);
    vec4 c1Data = fetchTexel(uTriColTex, hit.triIdx * 3 + 1);
    vec4 c2Data = fetchTexel(uTriColTex, hit.triIdx * 3 + 2);
    vec3 vCol = c0Data.rgb * w0 + c1Data.rgb * hit.u + c2Data.rgb * hit.v;
    vec2 hitUv = vec2(p0.w, c0Data.w) * w0 + vec2(p1.w, c1Data.w) * hit.u + vec2(p2.w, c2Data.w) * hit.v;

    int matIdx = clamp(int(n0Data.w + 0.5), 0, max(0, uMatCount - 1));
    vec4 m0 = fetchTexel(uMatTex, matIdx * 5);
    vec4 m1 = fetchTexel(uMatTex, matIdx * 5 + 1);
    vec4 m2 = fetchTexel(uMatTex, matIdx * 5 + 2);
    vec4 m3 = fetchTexel(uMatTex, matIdx * 5 + 3);
    vec4 m4 = fetchTexel(uMatTex, matIdx * 5 + 4);

    int albedoTexIdx = int(m2.w > -0.5 ? m2.w + 0.5 : -1.0);
    int roughTexIdx = int(m3.x > -0.5 ? m3.x + 0.5 : -1.0);
    int bumpTexIdx = int(m3.y > -0.5 ? m3.y + 0.5 : -1.0);
    float clearcoat = clamp(m4.x, 0.0, 1.0);
    float ccRough = clamp(m4.y, 0.04, 1.0);
    int emissiveTexIdx = int(m4.z > -0.5 ? m4.z + 0.5 : -1.0);
    int aoTexIdx = int(m4.w > -0.5 ? m4.w + 0.5 : -1.0);
    vec2 uvRep = m3.zw;
    vec2 uvOff = vec2(0.0);

    vec3 albedo = m0.rgb * vCol;
    if (albedoTexIdx >= 0) {
      vec3 texCol = sampleAtlas(albedoTexIdx, hitUv, uvRep, uvOff);
      albedo *= pow(max(texCol, vec3(0.0)), vec3(2.2));
    }
    if (aoTexIdx >= 0) {
      float aoVal = sampleAtlas(aoTexIdx, hitUv, uvRep, uvOff).r;
      albedo *= mix(1.0, aoVal, 0.85);
    }
    float roughness = clamp(m0.w, 0.04, 1.0);
    if (roughTexIdx >= 0) {
      roughness = clamp(roughness * sampleAtlas(roughTexIdx, hitUv, uvRep, uvOff).g, 0.04, 1.0);
    }
    if (bumpTexIdx >= 0 && uTexAtlasInfo.x > 1) {
      float du = 1.0 / max(8.0, float(uTexAtlasInfo.x));
      float h0 = sampleAtlas(bumpTexIdx, hitUv, uvRep, uvOff).r;
      float hU = sampleAtlas(bumpTexIdx, hitUv + vec2(du, 0.0), uvRep, uvOff).r;
      float hV = sampleAtlas(bumpTexIdx, hitUv + vec2(0.0, du), uvRep, uvOff).r;
      vec3 helper = abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
      vec3 tangent = normalize(cross(helper, n));
      vec3 bitangent = cross(n, tangent);
      n = normalize(n + tangent * ((h0 - hU) * 0.7) + bitangent * ((h0 - hV) * 0.7));
    }
    vec3 emissive = m1.rgb;
    if (emissiveTexIdx >= 0) {
      vec3 emTex = pow(max(sampleAtlas(emissiveTexIdx, hitUv, uvRep, uvOff), vec3(0.0)), vec3(2.2));
      if (emissive.r + emissive.g + emissive.b < 1e-4) emissive = emTex;
      else emissive *= emTex;
    }
    float metalness = clamp(m1.w, 0.0, 1.0);
    float transmission = clamp(m2.x, 0.0, 1.0);
    float ior = max(1.01, m2.y);

    // Path roughness regularization curbs indirect caustic / glossy fireflies
    float effRoughness = (bounce > 0 || branch == 1) ? max(roughness, pathMaxRough * 0.65) : roughness;
    float alpha = max(0.002, effRoughness * effRoughness);

    if (branch == 0 && bounce == 0) {
      // Use neutral guide albedo for transmissive water/glass so À-Trous never amplifies dark tint noise
      primaryAlbedo = transmission > 0.05
        ? mix(vec3(1.0), clamp(albedo, vec3(0.0), vec3(1.0)), 0.25)
        : clamp(albedo, vec3(0.0), vec3(1.0));
      primaryNormal = n;
      primaryDepth = clamp(hit.t * invScale, 0.0, 1e4);
      primaryHit = 1.0;
      directRad += throughput * emissive;
    } else if (isFirstOpaque) {
      directRad += throughput * emissive;
    } else {
      indirectRad += throughput * emissive;
    }

    vec3 hp = ro + rd * hit.t;
    vec3 viewDir = -rd;
    float eps = max(1e-3, hit.t * 1e-4);

    // Thin-walled architectural glass / water with deterministic primary Fresnel split & back-face pass-through
    if (transmission > 0.05) {
      if (!frontFace) {
        ro = hp + rd * max(1e-3, hit.t * 1e-5);
        continue;
      }
      float cosI = clamp(dot(n, viewDir), 0.0, 1.0);
      float f0s = (ior - 1.0) / (ior + 1.0);
      f0s *= f0s;
      float fresnel = f0s + (1.0 - f0s) * pow(1.0 - cosI, 5.0);
      if (branch == 0 && bounce == 0) {
        // Direct dielectric GGX sun glint (smooth & firefly-free)
        vec3 sunJitG = sampleSunDisk(uSunDir, uSunAngularRadius, r2Sun.x, r2Sun.y);
        float ndotlG = max(dot(n, sunJitG), 0.0);
        if (ndotlG > 0.0 && uSunIntensity > 0.0) {
          vec3 shG = traceShadowTransmittance(hp + n * eps, sunJitG, eps, 1e30);
          if (max(shG.r, max(shG.g, shG.b)) > 0.001) {
            vec3 hG = normalize(viewDir + sunJitG);
            float ndothG = max(dot(n, hG), 0.0);
            float ndotvG = max(dot(n, viewDir), 1e-4);
            float dG = distributionGgx(ndothG, alpha);
            float vG = visibilitySmithGgx(ndotvG, ndotlG, alpha);
            directRad += throughput * vec3(fresnel * dG * vG * ndotlG) * uSunColor * shG * (uSunIntensity * PI);
          }
        }
        // Queue deterministic reflection branch
        hasReflBranch = true;
        vec3 hR = sampleGgxVndf(n, viewDir, alpha, r2Brdf.x, r2Brdf.y);
        vec3 wiR = reflect(-viewDir, hR);
        if (dot(n, wiR) <= 0.0) wiR = reflect(-viewDir, n);
        reflRo = hp + n * eps;
        reflRd = normalize(wiR);
        reflThr = throughput * fresnel;
        reflRough = effRoughness;
        // Continue branch 0 along transmitted ray
        vec3 jittered = rd;
        if (effRoughness > 0.08) {
          jittered = normalize(rd + (cosineHemisphere(rd) - rd) * (alpha * 0.5));
        }
        rd = jittered;
        ro = hp - n * eps;
        throughput *= (1.0 - fresnel) * mix(vec3(1.0), albedo, 0.45);
        lastBounceSpecular = false;
        continue;
      }
      if (rand01() < fresnel) {
        vec3 h = sampleGgxVndf(n, viewDir, alpha, rand01(), rand01());
        vec3 wi = reflect(-viewDir, h);
        if (dot(n, wi) <= 0.0) wi = reflect(-viewDir, n);
        rd = normalize(wi);
        ro = hp + n * eps;
        pathMaxRough = max(pathMaxRough, effRoughness);
      } else {
        vec3 jittered = rd;
        if (effRoughness > 0.08) {
          jittered = normalize(rd + (cosineHemisphere(rd) - rd) * (alpha * 0.5));
        }
        rd = jittered;
        ro = hp - n * eps;
        throughput *= mix(vec3(1.0), albedo, 0.45);
      }
      lastBounceSpecular = true;
      continue;
    }

    bool useStratified = isFirstOpaque;
    isFirstOpaque = false;

    // Unbiased 2D HDRI CDF importance sampling NEE (with MIS) when an HDRI is active;
    // otherwise fall back to soft polar sun disk NEE.
    if (uHasEnvCdf != 0 && uHasEnvMap != 0 && uIblIntensity > 0.0) {
      vec3 envDir;
      float envPdf;
      sampleEnvCdf(
        useStratified ? r2Sun.x : rand01(),
        useStratified ? r2Sun.y : rand01(),
        envDir,
        envPdf
      );
      float ndotlE = dot(n, envDir);
      if (ndotlE > 0.0 && envPdf > 1e-5) {
        vec3 shTransE = traceShadowTransmittance(hp + n * eps, envDir, eps, 1e30);
        if (max(shTransE.r, max(shTransE.g, shTransE.b)) > 0.001) {
          vec3 brdfE = evalDirectBrdf(n, viewDir, envDir, albedo, effRoughness, metalness, clearcoat, ccRough);
          vec3 f0E = mix(vec3(0.04), albedo, metalness);
          float fLumaE = dot(fresnelSchlick(max(dot(n, viewDir), 1e-4), f0E), vec3(0.2126, 0.7152, 0.0722));
          float pSpecE = clamp(mix(fLumaE, 1.0, metalness), 0.08, 0.95);
          float brdfPdfE = max(1e-5, (1.0 - pSpecE) * ndotlE * INV_PI);
          float e2 = envPdf * envPdf;
          float misW = e2 / max(1e-8, e2 + brdfPdfE * brdfPdfE);
          vec3 envRad = sampleEnvMapBilinear(envDir) * max(0.0, uIblIntensity);
          vec3 contribE = throughput * brdfE * envRad * shTransE * (misW / envPdf);
          if (useStratified) directRad += contribE;
          else indirectRad += contribE;
        }
      }
    } else {
      vec3 sunJit = sampleSunDisk(
        uSunDir,
        uSunAngularRadius,
        useStratified ? r2Sun.x : rand01(),
        useStratified ? r2Sun.y : rand01()
      );
      if (dot(n, sunJit) > 0.0 && uSunIntensity > 0.0) {
        vec3 shTrans = traceShadowTransmittance(hp + n * eps, sunJit, eps, 1e30);
        if (max(shTrans.r, max(shTrans.g, shTrans.b)) > 0.001) {
          vec3 brdf = evalDirectBrdf(n, viewDir, sunJit, albedo, effRoughness, metalness, clearcoat, ccRough);
          vec3 contrib = throughput * brdf * uSunColor * shTrans * (uSunIntensity * PI);
          if (useStratified) directRad += contrib;
          else indirectRad += contrib;
        }
      }
    }

    // Local point / spot / area lights NEE with GGX + Lambertian BRDF
    for (int i = 0; i < ${MAX_LOCAL_LIGHTS}; i++) {
      if (i >= uLightCount) break;
      vec4 lp = uLightPosKind[i];
      vec3 lightPos = lp.xyz;
      if (lp.w > 1.5) {
        float su = (useStratified ? fract(r2Area.x + float(i) * 0.381966) : rand01()) * 2.0 - 1.0;
        float sv = (useStratified ? fract(r2Area.y + float(i) * 0.618034) : rand01()) * 2.0 - 1.0;
        lightPos += uLightHalfU[i].xyz * su + uLightHalfV[i].xyz * sv;
      }
      vec3 toL = lightPos - hp;
      float d2 = max(1e-2, dot(toL, toL));
      float d = sqrt(d2);
      vec3 lDir = toL / d;
      if (dot(n, lDir) <= 0.0) continue;
      float spotAtt = 1.0;
      if (lp.w > 1.5) {
        float cosLight = dot(-lDir, uLightDirCosOut[i].xyz);
        if (cosLight <= 0.001) continue;
        spotAtt = cosLight;
      } else if (lp.w > 0.5) {
        float c = dot(-lDir, uLightDirCosOut[i].xyz);
        float cOut = uLightDirCosOut[i].w;
        if (c < cOut) continue;
        spotAtt = clamp((c - cOut) / max(1e-4, uLightCosIn[i] - cOut), 0.0, 1.0);
      }
      vec3 shTransL = traceShadowTransmittance(hp + n * eps, lDir, eps, max(eps, d - eps));
      if (max(shTransL.r, max(shTransL.g, shTransL.b)) > 0.001) {
        vec3 brdfL = evalDirectBrdf(n, viewDir, lDir, albedo, effRoughness, metalness, clearcoat, ccRough);
        float att = (uLightColInt[i].w * spotAtt * PI) / (1.0 + d2 * 0.01);
        vec3 contribL = throughput * brdfL * uLightColInt[i].rgb * shTransL * att;
        if (useStratified) directRad += contribL;
        else indirectRad += contribL;
      }
    }

    // Importance-sampled Clearcoat / GGX VNDF specular vs Fresnel-weighted Lambertian diffuse bounce
    float ndotv = max(dot(n, viewDir), 1e-4);
    float fcView = clearcoat > 0.001 ? clearcoat * fresnelSchlick(ndotv, vec3(0.04)).r : 0.0;
    float pCoat = fcView * 0.5;
    if (pCoat > 0.001 && rand01() < pCoat) {
      float ccAlpha = max(0.002, ccRough * ccRough);
      float vu1 = useStratified ? r2Brdf.x : rand01();
      float vu2 = useStratified ? r2Brdf.y : rand01();
      vec3 hC = sampleGgxVndf(n, viewDir, ccAlpha, vu1, vu2);
      vec3 wiC = reflect(-viewDir, hC);
      float ndotlC = dot(n, wiC);
      if (ndotlC <= 0.0) break;
      float vdothC = max(dot(viewDir, hC), 1e-4);
      float fcH = clearcoat * fresnelSchlick(vdothC, vec3(0.04)).r;
      float a2c = ccAlpha * ccAlpha;
      float svc = sqrt(ndotv * ndotv * (1.0 - a2c) + a2c);
      float slc = sqrt(ndotlC * ndotlC * (1.0 - a2c) + a2c);
      float g2c = (ndotlC * (ndotv + svc)) / max(1e-5, ndotlC * svc + ndotv * slc);
      throughput *= vec3(min((fcH * g2c) / max(0.05, pCoat), 4.0));
      rd = normalize(wiC);
      lastBounceSpecular = true;
      pathMaxRough = max(pathMaxRough, ccRough);
    } else {
      if (pCoat > 0.001) {
        throughput *= (1.0 - fcView) / max(0.05, 1.0 - pCoat);
      }
    vec3 f0 = mix(vec3(0.04), albedo, metalness);
    vec3 fView = fresnelSchlick(ndotv, f0);
    float fLuma = dot(fView, vec3(0.2126, 0.7152, 0.0722));
    float pSpec = clamp(mix(fLuma, 1.0, metalness), 0.08, 0.95);

    if (rand01() < pSpec) {
      float vu1 = useStratified ? r2Brdf.x : rand01();
      float vu2 = useStratified ? r2Brdf.y : rand01();
      vec3 h = sampleGgxVndf(n, viewDir, alpha, vu1, vu2);
      vec3 wi = reflect(-viewDir, h);
      float ndotl = dot(n, wi);
      if (ndotl <= 0.0) break;
      float vdoth = max(dot(viewDir, h), 1e-4);
      vec3 f = fresnelSchlick(vdoth, f0);
      float a2 = alpha * alpha;
      float sv = sqrt(ndotv * ndotv * (1.0 - a2) + a2);
      float sl = sqrt(ndotl * ndotl * (1.0 - a2) + a2);
      float g2OverG1 = (ndotl * (ndotv + sv)) / max(1e-5, ndotl * sv + ndotv * sl);
      vec3 weight = f * (g2OverG1 / max(0.05, pSpec));
      throughput *= min(weight, vec3(4.0));
      rd = normalize(wi);
      lastBounceSpecular = true;
      pathMaxRough = max(pathMaxRough, effRoughness);
    } else {
      float du1 = useStratified ? r2Brdf.x : rand01();
      float du2 = useStratified ? r2Brdf.y : rand01();
      float dr = sqrt(du1);
      float dphi = 6.2831853 * du2;
      rd = sampleOnb(n, vec3(dr * cos(dphi), dr * sin(dphi), sqrt(max(0.0, 1.0 - du1))));
      vec3 kd = (vec3(1.0) - fView) * (1.0 - metalness);
      throughput *= (kd * albedo) / max(0.05, 1.0 - pSpec);
      lastBounceSpecular = false;
      lastDiffusePdf = max(1e-5, (1.0 - pSpec) * max(0.0, dot(n, rd)) * INV_PI);
      pathMaxRough = max(pathMaxRough, 0.65);
    }
    }
    ro = hp + n * eps;

    if (bounce >= 2) {
      float p = clamp(max(throughput.r, max(throughput.g, throughput.b)), 0.05, 0.95);
      if (rand01() > p) break;
      throughput /= p;
    }
  }
  }

  // Split firefly clamp keeps direct sun/highlights crisp while taming indirect spikes
  vec3 radiance = clamp(directRad, vec3(0.0), vec3(32.0)) + clamp(indirectRad, vec3(0.0), vec3(8.0));

  vec4 prev = uSampleIndex > 0 ? texelFetch(uPrevAccum, px, 0) : vec4(0.0);
  float w = 1.0 / float(uSampleIndex + 1);
  vec3 accum = mix(prev.rgb, radiance, w);
  float luma = dot(radiance, vec3(0.2126, 0.7152, 0.0722));
  float luma2 = min(1024.0, luma * luma);
  float m2 = uSampleIndex > 0 ? mix(prev.a, luma2, w) : luma2;
  outAccum = vec4(accum, m2);

  if (uSampleIndex == 0) {
    outAlbedo = vec4(primaryAlbedo, primaryHit);
    outNormDepth = vec4(primaryNormal, primaryDepth);
  } else if (uSampleIndex < 4) {
    vec4 prevAlb = texelFetch(uPrevAlbedo, px, 0);
    vec4 prevNd = texelFetch(uPrevNormDepth, px, 0);
    outAlbedo = vec4(mix(prevAlb.rgb, primaryAlbedo, w), max(prevAlb.a, primaryHit));
    vec3 blendN = mix(prevNd.xyz, primaryNormal, w);
    float bnLen = length(blendN);
    outNormDepth = vec4(bnLen > 1e-4 ? blendN / bnLen : primaryNormal, mix(prevNd.w, primaryDepth, w));
  } else {
    outAlbedo = texelFetch(uPrevAlbedo, px, 0);
    outNormDepth = texelFetch(uPrevNormDepth, px, 0);
  }
}
`;

const DENOISE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSrcHdr;
uniform sampler2D uAlbedoTex;
uniform sampler2D uNormDepthTex;
uniform vec2 uResolution;
uniform int uStepSize;
uniform int uSampleCount;

float kernelWeight(int ox, int oy) {
  int ax = abs(ox);
  int ay = abs(oy);
  float wx = ax == 0 ? 0.375 : (ax == 1 ? 0.25 : 0.0625);
  float wy = ay == 0 ? 0.375 : (ay == 1 ? 0.25 : 0.0625);
  return wx * wy;
}

void main() {
  vec2 texel = 1.0 / max(vec2(1.0), uResolution);
  vec4 center = texture(uSrcHdr, vUv);
  vec4 centerAlb = texture(uAlbedoTex, vUv);
  vec3 col = max(vec3(0.0), center.rgb);
  if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);

  // Skip sky pixels completely so horizon silhouettes stay crisp
  if (centerAlb.a < 0.5) {
    fragColor = vec4(col, 0.0);
    return;
  }

  vec4 centerNd = texture(uNormDepthTex, vUv);
  vec3 centerN = centerNd.xyz;
  float centerDepth = clamp(centerNd.w, 0.0, 1e4);
  if (isnan(centerDepth) || isinf(centerDepth)) centerDepth = 1e4;

  vec3 safeAlb = max(centerAlb.rgb, vec3(0.05));
  vec3 centerIrr = col / safeAlb;
  float cLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float fSamples = max(1.0, float(uSampleCount));
  float cVar = uStepSize == 1
    ? max(0.0, center.a - cLuma * cLuma)
    : max(0.0, center.a);
  if (uStepSize == 1 && uSampleCount <= 1) {
    cVar = max(cVar, 0.25 * (cLuma * cLuma + 0.05));
  }
  if (isnan(cVar) || isinf(cVar)) cVar = 0.0;

  float sigmaIrr = clamp(
    0.16 + 2.2 * sqrt(cVar / fSamples) / max(0.08, cLuma) + 0.55 / sqrt(fSamples),
    0.16,
    2.5
  );
  float sigmaN = 0.18;
  float sigmaD = max(0.015, centerDepth * 0.06);
  float invIrr2 = 1.0 / (2.0 * sigmaIrr * sigmaIrr);
  float invN2 = 1.0 / (2.0 * sigmaN * sigmaN);
  float invD2 = 1.0 / (2.0 * sigmaD * sigmaD);
  float stepSz = float(max(1, uStepSize));

  vec3 sum = vec3(0.0);
  float varSum = 0.0;
  float wSum = 0.0;

  for (int oy = -2; oy <= 2; oy++) {
    for (int ox = -2; ox <= 2; ox++) {
      vec2 uv = clamp(vUv + vec2(float(ox), float(oy)) * texel * stepSz, vec2(0.0), vec2(1.0));
      vec4 nbAlb = texture(uAlbedoTex, uv);
      if (nbAlb.a < 0.5) continue;
      vec4 nb = texture(uSrcHdr, uv);
      vec4 nbNd = texture(uNormDepthTex, uv);
      if (any(isnan(nb.rgb)) || any(isinf(nb.rgb)) || isnan(nbNd.w) || isinf(nbNd.w)) continue;

      vec3 nbCol = max(vec3(0.0), nb.rgb);
      vec3 nbSafeAlb = max(nbAlb.rgb, vec3(0.05));
      vec3 nbIrr = nbCol / nbSafeAlb;
      float nbLuma = dot(nbCol, vec3(0.2126, 0.7152, 0.0722));
      float nbVar = uStepSize == 1
        ? max(0.0, nb.a - nbLuma * nbLuma)
        : max(0.0, nb.a);
      if (isnan(nbVar) || isinf(nbVar)) nbVar = 0.0;

      vec3 dIrr = nbIrr - centerIrr;
      vec3 dAlb = nbAlb.rgb - centerAlb.rgb;
      vec3 dN = nbNd.xyz - centerN;
      float dD = clamp(nbNd.w, 0.0, 1e4) - centerDepth;

      float kw = kernelWeight(ox, oy);
      float w = kw
        * exp(-min(40.0, dot(dIrr, dIrr) * invIrr2))
        * exp(-min(40.0, dot(dAlb, dAlb) * 20.0))
        * exp(-min(40.0, dot(dN, dN) * invN2))
        * exp(-min(40.0, (dD * dD) * invD2));
      sum += nbIrr * w;
      varSum += nbVar * w * w;
      wSum += w;
    }
  }

  vec3 outIrr = wSum > 1e-5 ? sum / wSum : centerIrr;
  float outVar = clamp(varSum / max(1e-6, wSum * wSum), 0.0, 64.0);
  fragColor = vec4(outIrr * safeAlb, outVar);
}
`;

const TONEMAP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uHdrTex;
uniform sampler2D uAlbedoTex;
uniform sampler2D uNormDepthTex;
uniform vec3 uSkyHorizon;
uniform float uExposure;
uniform int uToneMapping;
uniform float uBloomIntensity;
uniform vec2 uTexelSize;
uniform vec2 uResolution;
uniform int uStyleMode;
uniform float uOutlineStrength;
uniform float uPaperGrain;
uniform float uDepthMist;
uniform int uColorGrade;
uniform float uShadowCut;
uniform int uHatchPattern;
uniform float uChromaticAberration;
uniform float uParallaxStrength;
uniform vec2 uParallaxOffset;
uniform float uStyleBlend;
uniform int uPrintPalette;

vec3 printPaletteColor(int pal, int slot) {
  if (pal == 1) { // Bauhaus
    if (slot == 0) return vec3(0.08, 0.09, 0.11);
    if (slot == 1) return vec3(0.82, 0.16, 0.18);
    if (slot == 2) return vec3(0.14, 0.36, 0.72);
    return vec3(0.95, 0.84, 0.24);
  }
  if (pal == 2) { // Blueprint Cyanotype
    if (slot == 0) return vec3(0.04, 0.11, 0.27);
    if (slot == 1) return vec3(0.11, 0.30, 0.58);
    if (slot == 2) return vec3(0.38, 0.60, 0.80);
    return vec3(0.94, 0.97, 0.99);
  }
  if (pal == 3) { // Warm Ochre
    if (slot == 0) return vec3(0.18, 0.10, 0.06);
    if (slot == 1) return vec3(0.58, 0.26, 0.12);
    if (slot == 2) return vec3(0.86, 0.64, 0.24);
    return vec3(0.98, 0.95, 0.86);
  }
  if (pal == 4) { // Terracotta & Teal
    if (slot == 0) return vec3(0.06, 0.22, 0.28);
    if (slot == 1) return vec3(0.78, 0.32, 0.20);
    if (slot == 2) return vec3(0.22, 0.58, 0.56);
    return vec3(0.96, 0.93, 0.87);
  }
  // Classic
  if (slot == 0) return vec3(0.05, 0.09, 0.17);
  if (slot == 1) return vec3(0.82, 0.24, 0.17);
  if (slot == 2) return vec3(0.93, 0.69, 0.24);
  return vec3(0.97, 0.94, 0.86);
}

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float computeGbufferEdge(vec2 uv, vec2 texel, vec3 centerN, float centerD, float centerHit) {
  float maxDiffN = 0.0;
  float maxDiffD = 0.0;
  float sil = 0.0;
  vec2 dirs[4];
  dirs[0] = vec2(1.0, 0.0);
  dirs[1] = vec2(-1.0, 0.0);
  dirs[2] = vec2(0.0, 1.0);
  dirs[3] = vec2(0.0, -1.0);
  for (int i = 0; i < 4; i++) {
    vec2 nuv = clamp(uv + dirs[i] * texel, vec2(0.0), vec2(1.0));
    float nHit = texture(uAlbedoTex, nuv).a;
    if (abs(nHit - centerHit) > 0.5) {
      sil = 1.0;
      continue;
    }
    if (centerHit < 0.5) continue;
    vec4 nbNd = texture(uNormDepthTex, nuv);
    vec3 dnVec = abs(nbNd.xyz - centerN);
    float dn = dnVec.x + dnVec.y + dnVec.z;
    maxDiffN = max(maxDiffN, dn);
    float dd = abs(nbNd.w - centerD) / max(0.05, centerD);
    maxDiffD = max(maxDiffD, dd);
  }
  float eN = smoothstep(0.28, 0.72, maxDiffN);
  float eD = smoothstep(0.06, 0.22, maxDiffD);
  return clamp(max(sil, max(eN, eD)), 0.0, 1.0);
}

vec3 applyColorGrade(vec3 c, int grade) {
  if (grade == 1) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return clamp(mix(vec3(l), c, 0.84) * vec3(0.96, 0.99, 1.05) + vec3(0.0, 0.0, 0.02), 0.0, 1.0);
  }
  if (grade == 2) {
    return clamp(pow(clamp(c, 0.0, 1.0), vec3(0.95, 0.98, 1.05)) * vec3(1.06, 1.01, 0.91) + vec3(0.015, 0.005, 0.0), 0.0, 1.0);
  }
  if (grade == 3) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return vec3(clamp((l - 0.5) * 1.32 + 0.5, 0.0, 1.0));
  }
  if (grade == 4) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return clamp(mix(vec3(l), c, 0.65) * vec3(0.88, 0.87, 0.88) + vec3(0.11, 0.11, 0.12), 0.0, 1.0);
  }
  return clamp(c, 0.0, 1.0);
}

vec3 toneMap(vec3 x) {
  x = max(x, vec3(0.0));
  if (uToneMapping == 0) return clamp(x, 0.0, 1.0);
  if (uToneMapping == 2) {
    // Khronos Neutral tone mapping
    float startComp = 0.8 - 0.04;
    float desat = 0.15;
    float peakMin = min(x.x, min(x.y, x.z));
    float offset = peakMin < 0.08 ? peakMin - 6.25 * peakMin * peakMin : 0.04;
    vec3 color = x - vec3(offset);
    float peak = max(color.x, max(color.y, color.z));
    if (peak < startComp) return clamp(color, 0.0, 1.0);
    float d = 1.0 - startComp;
    float newPeak = 1.0 - d * d / (peak + d - startComp);
    color *= newPeak / max(1e-5, peak);
    float g = 1.0 - 1.0 / (desat * (peak - newPeak) + 1.0);
    return clamp(mix(color, vec3(newPeak), g), 0.0, 1.0);
  }
  // ACES Filmic approximation (Narkowicz)
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

vec3 sampleHdrClamped(vec2 uv) {
  vec3 c = max(vec3(0.0), texture(uHdrTex, clamp(uv, vec2(0.0), vec2(1.0))).rgb);
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
  return c;
}

vec3 sampleSrgbHdr(vec2 uv) {
  return linearToSrgb(toneMap(sampleHdrClamped(uv) * uExposure));
}

vec3 kuwaharaSrgb(vec2 uv, vec2 texel) {
  float bestVar = 1e9;
  vec3 bestMean = vec3(0.0);
  for (int q = 0; q < 4; q++) {
    int x0 = (q == 1 || q == 3) ? 0 : -2;
    int y0 = (q >= 2) ? 0 : -2;
    vec3 sum = vec3(0.0);
    float sumL = 0.0;
    float sumL2 = 0.0;
    for (int dy = 0; dy <= 2; dy++) {
      for (int dx = 0; dx <= 2; dx++) {
        vec2 suv = clamp(uv + vec2(float(x0 + dx), float(y0 + dy)) * texel, vec2(0.0), vec2(1.0));
        vec3 sc = sampleSrgbHdr(suv);
        float l = dot(sc, vec3(0.2126, 0.7152, 0.0722));
        sum += sc;
        sumL += l;
        sumL2 += l * l;
      }
    }
    vec3 mean = sum / 9.0;
    float meanL = sumL / 9.0;
    float variance = max(0.0, sumL2 / 9.0 - meanL * meanL);
    if (variance < bestVar) {
      bestVar = variance;
      bestMean = mean;
    }
  }
  return bestMean;
}

vec3 solarRamp(float t) {
  float x = clamp(t, 0.0, 1.0);
  if (x < 0.2) return mix(vec3(0.08, 0.06, 0.28), vec3(0.14, 0.26, 0.62), x / 0.2);
  if (x < 0.42) return mix(vec3(0.14, 0.26, 0.62), vec3(0.12, 0.74, 0.76), (x - 0.2) / 0.22);
  if (x < 0.64) return mix(vec3(0.12, 0.74, 0.76), vec3(0.58, 0.86, 0.30), (x - 0.42) / 0.22);
  if (x < 0.84) return mix(vec3(0.58, 0.86, 0.30), vec3(0.96, 0.48, 0.12), (x - 0.64) / 0.20);
  return mix(vec3(0.96, 0.48, 0.12), vec3(1.0, 0.96, 0.74), (x - 0.84) / 0.16);
}

vec3 applyHatchOverlay(vec3 srgb, vec2 px, vec3 centerN, float luma, float shadowCut, int pattern, bool darkBg) {
  if (pattern <= 0) return srgb;
  vec3 inkCol = darkBg ? vec3(0.92, 0.90, 0.86) : vec3(0.08, 0.08, 0.10);
  float mask = 0.0;
  float dark = clamp(1.0 - luma / max(0.2, shadowCut + 0.36), 0.0, 1.0);
  if (pattern == 1) {
    float s = abs(sin((px.x + px.y) * 0.62));
    if (luma < shadowCut + 0.30) mask = smoothstep(0.68, 0.92, s) * dark * 0.82;
  } else if (pattern == 2) {
    float s1 = abs(sin((px.x + px.y) * 0.60));
    float s2 = abs(sin((px.x - px.y) * 0.60));
    if (luma < shadowCut + 0.32) mask = max(mask, smoothstep(0.66, 0.90, s1) * dark * 0.78);
    if (luma < shadowCut + 0.06) mask = max(mask, smoothstep(0.68, 0.92, s2) * clamp(1.0 - luma / max(0.12, shadowCut + 0.06), 0.0, 1.0) * 0.88);
  } else if (pattern == 3) {
    float ang = atan(centerN.y, centerN.x) + 0.72;
    float c1 = px.x * cos(ang) + px.y * sin(ang);
    float c2 = -px.x * sin(ang) + px.y * cos(ang);
    float s1 = abs(sin(c1 * 0.72));
    float s2 = abs(sin(c2 * 0.68));
    if (luma < shadowCut + 0.30) mask = max(mask, smoothstep(0.62, 0.88, s1) * dark * 0.85);
    if (luma < shadowCut + 0.02) mask = max(mask, smoothstep(0.68, 0.92, s2) * clamp(1.0 - luma / max(0.12, shadowCut + 0.02), 0.0, 1.0) * 0.88);
  } else if (pattern == 4) {
    vec2 cell = floor(px / 4.0);
    vec2 f = fract(px / 4.0) - 0.5;
    vec2 j = vec2(hash21(cell) - 0.5, hash21(cell.yx + vec2(17.3, 9.1)) - 0.5) * 0.45;
    float dist = length(f - j);
    if (dist < dark * 0.48 && dark > 0.08) mask = 0.86;
  }
  return mix(srgb, inkCol, mask);
}

void main() {
  vec2 sampleUv = vUv;
  if (uParallaxStrength > 0.001) {
    vec2 pOff = uParallaxOffset;
    if (length(pOff) < 0.001) pOff = vec2(0.72, -0.24);
    vec2 maxShift = vec2(pOff.x, -pOff.y) * uParallaxStrength * 0.032;
    float bestNear = 0.0;
    for (int i = 1; i <= 4; i++) {
      float s = float(i) * 0.25;
      vec2 quv = clamp(vUv - maxShift * (s - 0.35), vec2(0.0), vec2(1.0));
      float qHit = texture(uAlbedoTex, quv).a;
      float qD = clamp(texture(uNormDepthTex, quv).w, 0.0, 1e4);
      float nearF = qHit > 0.5 ? 1.0 / (1.0 + qD * 0.08) : 0.0;
      bestNear = max(bestNear, nearF);
    }
    sampleUv = clamp(vUv - maxShift * (bestNear - 0.32), vec2(0.0), vec2(1.0));
  }

  vec3 col;
  if (uChromaticAberration > 0.001) {
    vec2 rad = sampleUv - vec2(0.5);
    float r2 = dot(rad, rad);
    vec2 caShift = rad * (0.010 + 0.036 * r2) * uChromaticAberration;
    col = vec3(
      sampleHdrClamped(sampleUv + caShift).r,
      sampleHdrClamped(sampleUv).g,
      sampleHdrClamped(sampleUv - caShift).b
    );
  } else {
    col = sampleHdrClamped(sampleUv);
  }
  if (uBloomIntensity > 0.001) {
    vec3 glow = vec3(0.0);
    float wSum = 0.0;
    vec2 offs[8];
    offs[0] = vec2(3.0, 0.0);
    offs[1] = vec2(-3.0, 0.0);
    offs[2] = vec2(0.0, 3.0);
    offs[3] = vec2(0.0, -3.0);
    offs[4] = vec2(5.0, 5.0);
    offs[5] = vec2(-5.0, 5.0);
    offs[6] = vec2(5.0, -5.0);
    offs[7] = vec2(-5.0, -5.0);
    for (int i = 0; i < 8; i++) {
      vec3 s = sampleHdrClamped(sampleUv + offs[i] * uTexelSize);
      float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
      float k = smoothstep(0.85, 2.2, l);
      float w = i < 4 ? 1.0 : 0.7;
      glow += s * (k * w);
      wSum += w;
    }
    col += (glow / max(1.0, wSum)) * (uBloomIntensity * 0.55);
  }
  vec3 srgb = linearToSrgb(toneMap(col * uExposure));
  vec3 baseSrgb = srgb;

  bool needStyle = uStyleMode != 0 || uOutlineStrength > 0.001 || uPaperGrain > 0.001 || uDepthMist > 0.001 || uColorGrade != 0 || uHatchPattern != 0 || uChromaticAberration > 0.001 || uParallaxStrength > 0.001 || abs(uShadowCut - 0.46) > 0.005;
  if (needStyle) {
    vec4 albData = texture(uAlbedoTex, sampleUv);
    vec4 ndData = texture(uNormDepthTex, sampleUv);
    float hit = albData.a;
    vec3 safeAlb = max(clamp(albData.rgb, 0.0, 1.0), vec3(0.05));
    vec3 centerN = ndData.xyz;
    float centerD = clamp(ndData.w, 0.0, 1e4);
    vec3 irr = (col * uExposure) / safeAlb;
    float irrLuma = dot(irr, vec3(0.2126, 0.7152, 0.0722));
    float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
    vec2 px = sampleUv * uResolution;
    float pyTop = 1.0 - sampleUv.y;
    float shadowCut = clamp(uShadowCut, 0.05, 0.95);
    float edge = (uStyleMode >= 2 || uOutlineStrength > 0.001 || uChromaticAberration > 0.001)
      ? computeGbufferEdge(sampleUv, uTexelSize, centerN, centerD, hit)
      : 0.0;

    if (uStyleMode == 1) {
      // Clay Maquette (warm plaster/foamcore + real GI)
      if (hit > 0.5) {
        vec3 clayLin = (irr * vec3(0.84, 0.81, 0.76)) / (vec3(1.0) + irr * 0.35);
        vec3 claySrgb = linearToSrgb(clamp(clayLin, 0.0, 1.0));
        float cl = dot(claySrgb, vec3(0.2126, 0.7152, 0.0722));
        srgb = mix(claySrgb, vec3(cl), 0.2);
      } else {
        srgb = mix(vec3(0.88, 0.90, 0.93), vec3(0.78, 0.81, 0.85), pyTop);
      }
    } else if (uStyleMode == 2) {
      // Ink & Wash / Watercolor
      float gran = valueNoise(px * 0.045) * 0.14 - 0.07;
      float tooth = valueNoise(px * 0.28) * 0.08 - 0.04;
      if (hit > 0.5) {
        srgb = mix(vec3(luma), srgb, 0.62) * (vec3(0.98, 0.96, 0.91) + (gran + tooth)) + vec3(0.04, 0.03, 0.01);
        srgb = mix(srgb, vec3(0.15, 0.12, 0.10), edge * 0.85);
      } else {
        srgb = mix(vec3(0.95, 0.93, 0.88), vec3(0.87, 0.87, 0.89), pyTop) + (gran + tooth) * 0.4;
      }
    } else if (uStyleMode == 3) {
      // Pen & Ink
      float h1 = sin((px.x + px.y) * 0.9) > 0.55 ? 0.14 : 0.0;
      float shadowTone = hit > 0.5 ? (luma < 0.35 ? 0.24 + h1 : (luma < 0.62 ? 0.08 : 0.0)) : 0.0;
      srgb = vec3(0.97, 0.96, 0.92) - vec3(shadowTone, shadowTone, shadowTone * 0.95);
      srgb = mix(srgb, vec3(0.09, 0.10, 0.12), edge * 0.95);
    } else if (uStyleMode == 4) {
      // Noir Ink (harsh binary black-and-white graphic-novel shadow cut driven by uShadowCut)
      if (hit > 0.5) {
        float shadowSig = mix(luma, clamp(irrLuma * 0.52, 0.0, 1.0), 0.45);
        float cutLo = clamp(shadowCut - 0.009, 0.02, 0.96);
        float cutHi = clamp(shadowCut + 0.009, 0.04, 0.98);
        float litMask = smoothstep(cutLo, cutHi, shadowSig);
        float tone = mix(0.02, 0.98, litMask);
        if (litMask > 0.5) {
          float inkMask = smoothstep(0.24, 0.34, edge);
          tone = mix(tone, 0.02, inkMask);
        } else {
          float reliefMask = smoothstep(0.55, 0.66, edge);
          tone = mix(tone, 0.94, reliefMask);
        }
        srgb = vec3(tone, tone * 0.995, tone * 0.985);
      } else {
        float skyInk = smoothstep(0.24, 0.36, edge);
        srgb = mix(vec3(0.98, 0.975, 0.96), vec3(0.02, 0.02, 0.03), skyInk);
      }
    } else if (uStyleMode == 5) {
      // Cel / Ligne Claire
      if (hit > 0.5) {
        float band = max(0.22, floor(clamp(irrLuma * 0.55, 0.0, 1.0) * 4.0 + 0.35) / 4.0);
        vec3 celCol = linearToSrgb(clamp(safeAlb * band * 1.18, 0.0, 1.0));
        float cl = dot(celCol, vec3(0.2126, 0.7152, 0.0722));
        srgb = mix(vec3(cl), celCol, 1.18);
        srgb = mix(srgb, vec3(0.10, 0.11, 0.14), edge * 0.9);
      }
    } else if (uStyleMode == 6) {
      // Graphite Cross-Hatch
      float tooth = valueNoise(px * 0.4) * 0.09 - 0.045;
      if (hit > 0.5) {
        float ink1 = smoothstep(0.42, 0.72, abs(sin((px.x * 0.72 + px.y * 0.72) * 0.75)));
        float ink2 = smoothstep(0.45, 0.75, abs(sin((px.x * 0.72 - px.y * 0.72) * 0.75)));
        float shade = 0.94 + tooth - (1.0 - clamp(luma, 0.0, 1.0)) * 0.36;
        if (luma < 0.65) shade -= (1.0 - luma / 0.65) * ink1 * 0.28;
        if (luma < 0.38) shade -= (1.0 - luma / 0.38) * ink2 * 0.32;
        shade = mix(shade, 0.14, edge * 0.85);
        srgb = vec3(shade, shade * 0.99, shade * 0.96);
      } else {
        float sky = mix(0.95, 0.86, pyTop) + tooth * 0.5;
        srgb = vec3(sky, sky * 0.99, sky * 0.96);
      }
    } else if (uStyleMode == 7) {
      // Copic Marker
      if (hit > 0.5) {
        float q = floor(clamp(luma, 0.0, 1.0) * 5.0 + 0.3) / 5.0;
        float warm = smoothstep(0.55, 0.9, q);
        float cool = 1.0 - smoothstep(0.15, 0.5, q);
        vec3 tint = vec3(1.0 + warm * 0.05 - cool * 0.12, 1.0 - cool * 0.06, 1.0 - warm * 0.06 + cool * 0.08);
        srgb = mix(vec3(luma), srgb, 0.78) * (0.94 + q * 0.18) * tint;
        srgb = mix(srgb, vec3(0.14, 0.15, 0.19), edge * 0.88);
      } else {
        srgb = mix(vec3(0.96, 0.91, 0.84), vec3(0.87, 0.89, 0.92), pyTop);
      }
    } else if (uStyleMode == 8) {
      // Risograph 2-Color Halftone (staggered custom palette screens)
      vec2 cell = (mod(px, 6.0) + 0.5) / 6.0 - 0.5;
      float dist = length(cell);
      vec2 cCell = fract((px + vec2(3.0, 2.0)) / 6.0) - 0.5;
      float cDist = length(cCell);
      float dark = 1.0 - clamp(luma, 0.0, 1.0);
      float inkA = (hit > 0.5 && dist < dark * 0.62) ? 0.92 : 0.0;
      float inkB = (hit > 0.5 && cDist < smoothstep(0.10, 0.85, dark) * 0.58) ? 0.88 : 0.0;
      vec3 cPaper = uPrintPalette == 0 ? vec3(0.96, 0.94, 0.89) : printPaletteColor(uPrintPalette, 3);
      vec3 cB = uPrintPalette == 0 ? vec3(0.89, 0.34, 0.24) : printPaletteColor(uPrintPalette, 1);
      vec3 cA = uPrintPalette == 0 ? vec3(0.07, 0.34, 0.44) : printPaletteColor(uPrintPalette, 0);
      srgb = cPaper;
      srgb = mix(srgb, cB, inkB);
      srgb = mix(srgb, cA, clamp(inkA + edge * 0.9, 0.0, 1.0));
    } else if (uStyleMode == 9) {
      // True Watercolor (Kuwahara brush wash + wet-edge pigment rims + ultramarine shadows)
      float bloom = valueNoise(px * 0.025) * 0.16 - 0.08;
      float tooth = valueNoise(px * 0.24) * 0.09 - 0.045;
      if (hit > 0.5) {
        vec3 k = kuwaharaSrgb(sampleUv, uTexelSize);
        float kl = dot(k, vec3(0.2126, 0.7152, 0.0722));
        float washLift = smoothstep(0.76, 0.98, kl);
        float coolShadow = 1.0 - smoothstep(0.06, 0.42, kl);
        vec3 wc = mix(vec3(kl), k, 1.32) * (1.0 + bloom * 0.7 + tooth);
        wc = mix(wc, wc * vec3(0.72, 0.76, 0.96) + vec3(0.08, 0.10, 0.24), coolShadow * 0.65);
        wc = mix(wc, vec3(0.98, 0.955, 0.90), washLift * 0.82);
        float rim = smoothstep(0.18, 0.72, edge) * 0.48;
        srgb = wc * (1.0 - rim) + clamp(wc * vec3(0.42, 0.40, 0.56) + vec3(0.0, 0.0, 0.06), 0.0, 1.0) * rim;
      } else {
        float skyBloom = valueNoise(px * 0.018 + vec2(7.1, 0.0)) * 0.12;
        srgb = mix(vec3(0.97, 0.95, 0.91), vec3(0.76, 0.84, 0.93), pyTop)
          + vec3(bloom * 0.45, bloom * 0.40, skyBloom * 0.55) + tooth * 0.35;
      }
    } else if (uStyleMode == 10) {
      // Copperplate Engraving (surface-normal-aligned burin hatching)
      float paper = valueNoise(px * 0.32) * 0.04 - 0.02;
      if (hit > 0.5) {
        float ang = atan(centerN.y, centerN.x) + 0.55;
        float u1 = px.x * cos(ang) + px.y * sin(ang);
        float u2 = -px.x * sin(ang) + px.y * cos(ang);
        float l1 = smoothstep(0.55, 0.86, abs(sin(u1 * 0.78)));
        float l2 = smoothstep(0.58, 0.88, abs(sin(u2 * 0.74)));
        float l3 = smoothstep(0.62, 0.90, abs(sin((px.x * 0.7 + px.y * 0.7) * 0.85)));
        float ink = 0.0;
        if (luma < shadowCut + 0.34) ink = max(ink, l1 * clamp(1.0 - luma / (shadowCut + 0.34), 0.0, 1.0) * 0.82);
        if (luma < shadowCut + 0.06) ink = max(ink, l2 * clamp(1.0 - luma / max(0.12, shadowCut + 0.06), 0.0, 1.0) * 0.88);
        if (luma < max(0.14, shadowCut - 0.20)) ink = max(ink, l3 * 0.95);
        ink = max(ink, edge * 0.96);
        srgb = mix(vec3(0.96, 0.94, 0.89) + paper, vec3(0.09, 0.08, 0.07), ink);
      } else {
        float skyRule = smoothstep(0.72, 0.92, abs(sin(px.y * 0.72))) * (1.0 - pyTop) * 0.22;
        srgb = mix(vec3(0.97, 0.95, 0.90) + paper, vec3(0.22, 0.21, 0.19), skyRule);
      }
    } else if (uStyleMode == 11) {
      // Stipple Ink (jittered micro-grid dot density)
      srgb = vec3(0.975, 0.962, 0.935);
      if (hit > 0.5) {
        vec2 cell = floor(px / 3.0);
        vec2 f = fract(px / 3.0) - 0.5;
        vec2 j = vec2(hash21(cell * vec2(1.7, 2.3)) - 0.5, hash21(cell.yx * vec2(3.1, 1.3) + vec2(11.7, 5.9)) - 0.5) * 0.55;
        float dDot = length(f - j);
        float dark = clamp(1.0 - mix(luma, clamp(irrLuma * 0.55, 0.0, 1.0), 0.35), 0.0, 1.0);
        float dotOn = (dDot < dark * 0.56) ? smoothstep(0.06, 0.22, dark) : 0.0;
        float ink = min(1.0, max(dotOn * 0.94, smoothstep(0.28, 0.56, edge) * 0.96));
        srgb = mix(srgb, vec3(0.06, 0.06, 0.08), ink);
      } else {
        srgb = mix(srgb, vec3(0.06, 0.06, 0.08), smoothstep(0.28, 0.52, edge) * 0.9);
      }
    } else if (uStyleMode == 12) {
      // Charcoal & White Chalk on Toned Kraft Paper
      float grain = (valueNoise(px * 0.35) - 0.5) * 0.14 + (hash21(px * 0.8) - 0.5) * 0.07;
      vec3 baseCol = vec3(0.58, 0.54, 0.49) + vec3(grain, grain * 0.96, grain * 0.90);
      if (hit > 0.5) {
        float sig = mix(luma, clamp(irrLuma * 0.55, 0.0, 1.0), 0.35);
        float charMask = 1.0 - smoothstep(max(0.06, shadowCut - 0.22), shadowCut + 0.08, sig);
        float chalkMask = smoothstep(shadowCut + 0.16, min(0.98, shadowCut + 0.42), sig);
        float edgeChalk = smoothstep(0.24, 0.58, edge) * smoothstep(shadowCut - 0.04, shadowCut + 0.28, sig);
        float edgeChar = smoothstep(0.24, 0.58, edge) * (1.0 - edgeChalk);
        srgb = mix(baseCol, vec3(0.06, 0.055, 0.055), charMask * 0.94);
        srgb = mix(srgb, vec3(0.97, 0.96, 0.92), min(1.0, chalkMask * 0.92 + edgeChalk * 0.72));
        srgb = mix(srgb, vec3(0.05, 0.045, 0.045), edgeChar * 0.82);
      } else {
        srgb = mix(baseCol + vec3(0.04, 0.04, 0.05), baseCol - vec3(0.08, 0.08, 0.06), pyTop);
      }
    } else if (uStyleMode == 13) {
      // Woodblock / Ukiyo-e Print (5 mineral pigments + woodgrain + sumi keylines)
      float wood = (valueNoise(px * vec2(0.025, 0.24)) - 0.5) * 0.08;
      if (hit > 0.5) {
        float sig = clamp(mix(luma, clamp(irrLuma * 0.52, 0.0, 1.0), 0.35), 0.0, 1.0);
        vec3 pig = vec3(0.95, 0.91, 0.82);
        if (sig < 0.22) pig = vec3(0.09, 0.16, 0.29);
        else if (sig < 0.42) pig = vec3(0.16, 0.29, 0.46);
        else if (sig < 0.62) pig = vec3(0.80, 0.30, 0.21);
        else if (sig < 0.80) pig = vec3(0.86, 0.67, 0.34);
        srgb = mix(pig, safeAlb * 0.55 + pig * 0.45, 0.26) + wood;
        srgb = mix(srgb, vec3(0.05, 0.05, 0.07), smoothstep(0.20, 0.45, edge) * 0.96);
      } else {
        float skyBand = smoothstep(0.18, 0.55, 1.0 - pyTop);
        srgb = mix(vec3(0.95, 0.91, 0.81), vec3(0.17, 0.30, 0.48), skyBand) + wood * 0.6;
      }
    } else if (uStyleMode == 14) {
      // 4-Color Silkscreen Poster (crisp binary cut driven by uShadowCut + custom palette)
      vec3 p0 = printPaletteColor(uPrintPalette, 0);
      vec3 p1 = printPaletteColor(uPrintPalette, 1);
      vec3 p2 = printPaletteColor(uPrintPalette, 2);
      vec3 p3 = printPaletteColor(uPrintPalette, 3);
      if (hit > 0.5) {
        float sig = clamp(mix(luma, clamp(irrLuma * 0.52, 0.0, 1.0), 0.42), 0.0, 1.0);
        float c0 = max(0.06, shadowCut - 0.18);
        float c1 = shadowCut;
        float c2 = min(0.94, shadowCut + 0.22);
        if (sig < c0) srgb = p0;
        else if (sig < c1) srgb = p1;
        else if (sig < c2) srgb = p2;
        else srgb = p3;
        srgb = mix(srgb, p0, smoothstep(0.24, 0.36, edge));
      } else {
        srgb = mix(p3, p0, smoothstep(0.24, 0.36, edge));
      }
    } else if (uStyleMode == 15) {
      // Oil Impasto / Palette Knife (Kuwahara brush wash + broken knife dabs + paint-edge relief + linen weave)
      vec3 k = kuwaharaSrgb(sampleUv, uTexelSize);
      float kl = dot(k, vec3(0.2126, 0.7152, 0.0722));
      float b1 = valueNoise(vec2(px.x * 0.09 + px.y * 0.04, -px.x * 0.04 + px.y * 0.22));
      float b2 = valueNoise(vec2((px.x + 2.5) * 0.09 + (px.y - 2.5) * 0.04, -(px.x + 2.5) * 0.04 + (px.y - 2.5) * 0.22));
      float knifeBump = (b1 - b2) * (hit > 0.5 ? 0.28 : 0.07);
      float edgeThick = clamp((luma - kl) * 0.65, -0.09, 0.11) * (hit > 0.5 ? 1.0 : 0.2);
      float weave = (valueNoise(px * 0.65) - 0.5) * 0.028;
      float impasto = knifeBump + edgeThick + weave;
      float sat = hit > 0.5 ? 1.38 : 1.16;
      srgb = clamp(mix(vec3(kl), k, sat) * vec3(1.04, 1.01, 0.96) + vec3(impasto * 1.05, impasto * 0.98, impasto * 0.85), 0.0, 1.0);
    } else if (uStyleMode == 16) {
      // Tilt-Shift Miniature (narrower focal band + 13-tap creamy bokeh + miniature vibrancy)
      float blurFactor = smoothstep(0.07, 0.36, abs(pyTop - 0.55));
      float rad = blurFactor * 7.5;
      if (rad > 0.5) {
        vec3 acc = sampleSrgbHdr(sampleUv);
        acc += sampleSrgbHdr(sampleUv + vec2(0.5 * rad, 0.0) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(-0.5 * rad, 0.0) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(0.0, 0.5 * rad) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(0.0, -0.5 * rad) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(rad, 0.0) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(-rad, 0.0) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(0.0, rad) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(0.0, -rad) * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(0.7, 0.7) * rad * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(-0.7, 0.7) * rad * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(0.7, -0.7) * rad * uTexelSize);
        acc += sampleSrgbHdr(sampleUv + vec2(-0.7, -0.7) * rad * uTexelSize);
        srgb = acc / 13.0;
      }
      float tl = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
      srgb = clamp((mix(vec3(tl), srgb, 1.38) - 0.5) * 1.12 + 0.5, 0.0, 1.0);
    } else if (uStyleMode == 17) {
      // Solar / Irradiance Heatmap
      if (hit > 0.5) {
        float val = clamp(log2(1.0 + irrLuma * 2.2) / 2.2, 0.0, 1.0);
        srgb = solarRamp(val);
        float fracB = fract(val * 10.0);
        float iso = 1.0 - smoothstep(0.015, 0.06, min(fracB, 1.0 - fracB));
        srgb = mix(srgb, vec3(0.06, 0.07, 0.14), iso * 0.65);
        srgb = mix(srgb, vec3(0.04, 0.05, 0.10), edge * 0.72);
      } else {
        srgb = mix(vec3(0.11, 0.12, 0.24), vec3(0.05, 0.05, 0.13), pyTop);
      }
    }

    if (uHatchPattern > 0 && hit > 0.5) {
      bool darkBg = uStyleMode == 4 && dot(srgb, vec3(0.3333)) < 0.2;
      srgb = applyHatchOverlay(srgb, px, centerN, luma, shadowCut, uHatchPattern, darkBg);
    }

    if (uChromaticAberration > 0.001 && uStyleMode != 0 && edge > 0.12) {
      float side = sampleUv.x >= 0.5 ? 1.0 : -1.0;
      float fringe = edge * uChromaticAberration * 0.55;
      srgb.r = clamp(srgb.r + (side > 0.0 ? fringe * 0.65 : -fringe * 0.25), 0.0, 1.0);
      srgb.b = clamp(srgb.b + (side < 0.0 ? fringe * 0.75 : -fringe * 0.25), 0.0, 1.0);
    }

    if (uDepthMist > 0.001 && hit > 0.5) {
      float mist = clamp(1.0 - exp(-centerD * uDepthMist * 1.4), 0.0, 1.0);
      vec3 horSrgb = linearToSrgb(clamp(uSkyHorizon * uExposure, 0.0, 1.0));
      srgb = mix(srgb, horSrgb, mist);
    }

    if (uOutlineStrength > 0.001) {
      bool useLight = uStyleMode == 4 && dot(srgb, vec3(0.3333)) < 0.15;
      vec3 oCol = useLight ? vec3(0.88, 0.87, 0.85) : vec3(0.05, 0.05, 0.06);
      srgb = mix(srgb, oCol, edge * uOutlineStrength);
    }

    if (uColorGrade > 0) {
      srgb = applyColorGrade(srgb, uColorGrade);
    }

    if (uPaperGrain > 0.001) {
      float g1 = hash21(px * 0.91 + vec2(17.3, 31.7)) - 0.5;
      float g2 = valueNoise(px * 0.22) - 0.5;
      float grain = (g1 * 0.65 + g2 * 0.55) * 0.16 * uPaperGrain;
      float vig = 1.0 - uPaperGrain * 0.22 * smoothstep(0.32, 0.92, length(vUv - 0.5) * 1.4);
      srgb = srgb * vig + grain;
    }

    srgb = mix(baseSrgb, srgb, clamp(uStyleBlend, 0.0, 1.0));
  }

  fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || "unknown error";
    console.warn("[PathTracer] shader compile failed:", info);
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || "unknown error";
    console.warn("[PathTracer] program link failed:", info);
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createDataTex(
  gl: WebGL2RenderingContext,
  data: Float32Array,
  texelCount: number,
): WebGLTexture | null {
  const height = Math.max(1, Math.ceil(texelCount / TEX_WIDTH));
  const total = TEX_WIDTH * height * 4;
  const padded = data.length === total ? data : new Float32Array(total);
  if (padded !== data) padded.set(data.subarray(0, Math.min(data.length, total)));

  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TEX_WIDTH, height, 0, gl.RGBA, gl.FLOAT, padded);
  return tex;
}

interface MrtAccumTarget {
  tex: WebGLTexture;
  albedoTex: WebGLTexture;
  normDepthTex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function createMrtTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  useHalf: boolean,
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const internalFormat = useHalf ? gl.RGBA16F : gl.RGBA32F;
  const type = useHalf ? gl.HALF_FLOAT : gl.FLOAT;
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
  return tex;
}

function disposeAccumTarget(gl: WebGL2RenderingContext, t: MrtAccumTarget): void {
  gl.deleteTexture(t.tex);
  gl.deleteTexture(t.albedoTex);
  gl.deleteTexture(t.normDepthTex);
  gl.deleteFramebuffer(t.fbo);
}

function createAccumTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  useHalf: boolean,
): MrtAccumTarget | null {
  const tex = createMrtTexture(gl, width, height, useHalf);
  const albedoTex = createMrtTexture(gl, width, height, useHalf);
  const normDepthTex = createMrtTexture(gl, width, height, useHalf);
  const fbo = gl.createFramebuffer();
  if (!tex || !albedoTex || !normDepthTex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (albedoTex) gl.deleteTexture(albedoTex);
    if (normDepthTex) gl.deleteTexture(normDepthTex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, albedoTex, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, normDepthTex, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(tex);
    gl.deleteTexture(albedoTex);
    gl.deleteTexture(normDepthTex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  return { tex, albedoTex, normDepthTex, fbo };
}

interface SingleHdrTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function createSingleHdrTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  useHalf: boolean,
): SingleHdrTarget | null {
  const tex = createMrtTexture(gl, width, height, useHalf);
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  return { tex, fbo };
}

function disposeSingleHdrTarget(gl: WebGL2RenderingContext, t: SingleHdrTarget): void {
  gl.deleteTexture(t.tex);
  gl.deleteFramebuffer(t.fbo);
}

export interface GpuPathTraceConfig {
  readonly maxBounces: number;
  readonly denoise: boolean;
}

export class GpuPathTracer {
  readonly width: number;
  readonly height: number;
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private ptProg: WebGLProgram;
  private denoiseProg: WebGLProgram;
  private tonemapProg: WebGLProgram;
  private vao: WebGLVertexArrayObject | null;
  private bvhTex: WebGLTexture | null = null;
  private triPosTex: WebGLTexture | null = null;
  private triNormTex: WebGLTexture | null = null;
  private triColTex: WebGLTexture | null = null;
  private matTex: WebGLTexture | null = null;
  private texAtlasTex: WebGLTexture | null = null;
  private envMapTex: WebGLTexture | null = null;
  private envMapUploaded: PathTraceSceneSnapshot["env"]["envMap"] = undefined;
  private envMapW = 1;
  private envMapH = 1;
  private envCdfTex: WebGLTexture | null = null;
  private envCdfUploaded: PathTraceEnvCdf | null = null;
  private envCdfW = 1;
  private envCdfH = 1;
  private accumA: MrtAccumTarget;
  private accumB: MrtAccumTarget;
  private denoiseA: SingleHdrTarget;
  private denoiseB: SingleHdrTarget;
  private snapshot: PathTraceSceneSnapshot;
  private tile: PathTraceTileRect | null = null;
  private nodeCount = 0;
  private matCount = 0;
  private sceneScale = 100;
  private _sampleCount = 0;
  private config: GpuPathTraceConfig;
  private disposed = false;

  static create(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    snapshot: PathTraceSceneSnapshot,
    options?: { bvh?: FlatBvh; config?: Partial<GpuPathTraceConfig> },
  ): GpuPathTracer | null {
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false });
    } catch {
      return null;
    }
    if (!gl) return null;

    const extFloat = gl.getExtension("EXT_color_buffer_float");
    const extHalf = extFloat ? null : gl.getExtension("EXT_color_buffer_half_float");
    if (!extFloat && !extHalf) return null;
    const useHalf = !extFloat;

    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    canvas.width = w;
    canvas.height = h;

    const ptProg = linkProgram(gl, FULLSCREEN_VS, PATHTRACE_FS);
    const denoiseProg = linkProgram(gl, FULLSCREEN_VS, DENOISE_FS);
    const tonemapProg = linkProgram(gl, FULLSCREEN_VS, TONEMAP_FS);
    if (!ptProg || !denoiseProg || !tonemapProg) {
      if (ptProg) gl.deleteProgram(ptProg);
      if (denoiseProg) gl.deleteProgram(denoiseProg);
      if (tonemapProg) gl.deleteProgram(tonemapProg);
      return null;
    }

    const accumA = createAccumTarget(gl, w, h, useHalf);
    const accumB = createAccumTarget(gl, w, h, useHalf);
    const denoiseA = createSingleHdrTarget(gl, w, h, useHalf);
    const denoiseB = createSingleHdrTarget(gl, w, h, useHalf);
    if (!accumA || !accumB || !denoiseA || !denoiseB) {
      if (accumA) disposeAccumTarget(gl, accumA);
      if (accumB) disposeAccumTarget(gl, accumB);
      if (denoiseA) disposeSingleHdrTarget(gl, denoiseA);
      if (denoiseB) disposeSingleHdrTarget(gl, denoiseB);
      gl.deleteProgram(ptProg);
      gl.deleteProgram(denoiseProg);
      gl.deleteProgram(tonemapProg);
      return null;
    }

    const bvh = options?.bvh ?? buildFlatBvh(snapshot.positions, snapshot.indices);
    return new GpuPathTracer(
      gl,
      canvas,
      w,
      h,
      ptProg,
      denoiseProg,
      tonemapProg,
      accumA,
      accumB,
      denoiseA,
      denoiseB,
      snapshot,
      bvh,
      options?.config,
    );
  }

  private constructor(
    gl: WebGL2RenderingContext,
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    ptProg: WebGLProgram,
    denoiseProg: WebGLProgram,
    tonemapProg: WebGLProgram,
    accumA: MrtAccumTarget,
    accumB: MrtAccumTarget,
    denoiseA: SingleHdrTarget,
    denoiseB: SingleHdrTarget,
    snapshot: PathTraceSceneSnapshot,
    bvh: FlatBvh,
    config?: Partial<GpuPathTraceConfig>,
  ) {
    this.gl = gl;
    this.canvas = canvas;
    this.width = width;
    this.height = height;
    this.ptProg = ptProg;
    this.denoiseProg = denoiseProg;
    this.tonemapProg = tonemapProg;
    this.accumA = accumA;
    this.accumB = accumB;
    this.denoiseA = denoiseA;
    this.denoiseB = denoiseB;
    this.vao = gl.createVertexArray();
    this.snapshot = snapshot;
    this.config = {
      maxBounces: config?.maxBounces ?? 4,
      denoise: config?.denoise ?? true,
    };
    this.uploadScene(snapshot, bvh);
  }

  get sampleCount(): number {
    return this._sampleCount;
  }

  uploadScene(snapshot: PathTraceSceneSnapshot, bvh?: FlatBvh): void {
    const gl = this.gl;
    this.snapshot = snapshot;
    const built = bvh ?? buildFlatBvh(snapshot.positions, snapshot.indices);
    this.nodeCount = built.nodeCount;
    const bmin = snapshot.bounds.min;
    const bmax = snapshot.bounds.max;
    this.sceneScale = Math.max(
      1,
      Math.hypot(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]),
    );

    const triCount = built.triCount;
    const posBuf = new Float32Array(Math.max(1, triCount * 3) * 4);
    const normBuf = new Float32Array(Math.max(1, triCount * 3) * 4);
    const colBuf = new Float32Array(Math.max(1, triCount * 3) * 4);

    for (let t = 0; t < triCount; t++) {
      const origTri = built.triOrder[t]!;
      const matIdx = snapshot.triMatIndices[origTri] ?? 0;
      for (let v = 0; v < 3; v++) {
        const vertIdx = snapshot.indices[origTri * 3 + v]!;
        const vi = vertIdx * 3;
        const uvi = vertIdx * 2;
        const dst = (t * 3 + v) * 4;
        posBuf[dst] = snapshot.positions[vi]!;
        posBuf[dst + 1] = snapshot.positions[vi + 1]!;
        posBuf[dst + 2] = snapshot.positions[vi + 2]!;
        posBuf[dst + 3] = snapshot.uvs[uvi] ?? 0;
        normBuf[dst] = snapshot.normals[vi]!;
        normBuf[dst + 1] = snapshot.normals[vi + 1]!;
        normBuf[dst + 2] = snapshot.normals[vi + 2]!;
        normBuf[dst + 3] = v === 0 ? matIdx : 0;
        colBuf[dst] = snapshot.colors[vi]!;
        colBuf[dst + 1] = snapshot.colors[vi + 1]!;
        colBuf[dst + 2] = snapshot.colors[vi + 2]!;
        colBuf[dst + 3] = snapshot.uvs[uvi + 1] ?? 0;
      }
    }

    const mats = snapshot.materials.length > 0 ? snapshot.materials : [];
    this.matCount = Math.max(1, mats.length);
    const matBuf = new Float32Array(this.matCount * 5 * 4);
    if (mats.length === 0) {
      matBuf[0] = 0.72; matBuf[1] = 0.72; matBuf[2] = 0.72; matBuf[3] = 0.65;
      matBuf[9] = 1.5; matBuf[10] = 1; matBuf[11] = -1;
      matBuf[12] = -1; matBuf[13] = -1; matBuf[14] = 1; matBuf[15] = 1;
      matBuf[16] = 0; matBuf[17] = 0.1; matBuf[18] = -1; matBuf[19] = -1;
    } else {
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i]!;
        const b = i * 20;
        matBuf[b] = m.albedo[0];
        matBuf[b + 1] = m.albedo[1];
        matBuf[b + 2] = m.albedo[2];
        matBuf[b + 3] = m.roughness;
        matBuf[b + 4] = m.emissive[0];
        matBuf[b + 5] = m.emissive[1];
        matBuf[b + 6] = m.emissive[2];
        matBuf[b + 7] = m.metalness;
        matBuf[b + 8] = m.transmission;
        matBuf[b + 9] = m.ior;
        matBuf[b + 10] = m.opacity;
        matBuf[b + 11] = m.albedoTexIndex;
        matBuf[b + 12] = m.roughnessTexIndex;
        matBuf[b + 13] = m.bumpTexIndex;
        matBuf[b + 14] = m.uvRepeat[0];
        matBuf[b + 15] = m.uvRepeat[1];
        matBuf[b + 16] = m.clearcoat ?? 0;
        matBuf[b + 17] = m.clearcoatRoughness ?? 0.1;
        matBuf[b + 18] = m.emissiveTexIndex ?? -1;
        matBuf[b + 19] = m.aoTexIndex ?? -1;
      }
    }

    if (this.bvhTex) gl.deleteTexture(this.bvhTex);
    if (this.triPosTex) gl.deleteTexture(this.triPosTex);
    if (this.triNormTex) gl.deleteTexture(this.triNormTex);
    if (this.triColTex) gl.deleteTexture(this.triColTex);
    if (this.matTex) gl.deleteTexture(this.matTex);
    if (this.texAtlasTex) gl.deleteTexture(this.texAtlasTex);

    const bvhTexels = Math.max(2, built.nodeCount * 2);
    const bvhData = built.nodes.length >= BVH_NODE_STRIDE ? built.nodes : new Float32Array(BVH_NODE_STRIDE);
    this.bvhTex = createDataTex(gl, bvhData, bvhTexels);
    this.triPosTex = createDataTex(gl, posBuf, Math.max(3, triCount * 3));
    this.triNormTex = createDataTex(gl, normBuf, Math.max(3, triCount * 3));
    this.triColTex = createDataTex(gl, colBuf, Math.max(3, triCount * 3));
    this.matTex = createDataTex(gl, matBuf, this.matCount * 5);

    const atlas = snapshot.texAtlas;
    const atlasTex = gl.createTexture();
    if (atlasTex) {
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        Math.max(1, atlas.width),
        Math.max(1, atlas.height),
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        atlas.data,
      );
    }
    this.texAtlasTex = atlasTex;
    this.syncEnvMapTexture(snapshot.env.envMap);

    this.reset();
  }

  private syncEnvMapTexture(envMap: PathTraceSceneSnapshot["env"]["envMap"]): void {
    const gl = this.gl;
    if (this.envMapTex && this.envMapUploaded === envMap) return;
    if (this.envMapTex) {
      gl.deleteTexture(this.envMapTex);
      this.envMapTex = null;
    }
    const tex = gl.createTexture();
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (envMap && envMap.width > 0 && envMap.height > 0 && envMap.data.length >= envMap.width * envMap.height * 4) {
      this.envMapW = envMap.width;
      this.envMapH = envMap.height;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, envMap.width, envMap.height, 0, gl.RGBA, gl.FLOAT, envMap.data);
    } else {
      this.envMapW = 1;
      this.envMapH = 1;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array([0, 0, 0, 1]));
    }
    this.envMapTex = tex;
    this.envMapUploaded = envMap;

    const cdf = envMap ? buildHdriImportanceTable(envMap) : null;
    if (!this.envCdfTex || this.envCdfUploaded !== cdf) {
      if (this.envCdfTex) {
        gl.deleteTexture(this.envCdfTex);
        this.envCdfTex = null;
      }
      const cdfTex = gl.createTexture();
      if (cdfTex) {
        gl.bindTexture(gl.TEXTURE_2D, cdfTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (cdf) {
          this.envCdfW = cdf.width;
          this.envCdfH = cdf.height;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cdf.width, cdf.height, 0, gl.RGBA, gl.FLOAT, cdf.data);
        } else {
          this.envCdfW = 1;
          this.envCdfH = 1;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array([1, 1, 0, 1]));
        }
        this.envCdfTex = cdfTex;
        this.envCdfUploaded = cdf;
      }
    }
  }

  reset(): void {
    this._sampleCount = 0;
  }

  setConfig(patch: Partial<GpuPathTraceConfig>): void {
    const prevBounces = this.config.maxBounces;
    this.config = { ...this.config, ...patch };
    if (patch.maxBounces !== undefined && patch.maxBounces !== prevBounces) {
      this.reset();
    } else {
      this.renderDisplay();
    }
  }

  updateCameraAndEnv(
    camera: PathTraceCamera,
    env: PathTraceEnvironment,
    lights?: readonly PathTraceLight[],
  ): void {
    this.snapshot = {
      ...this.snapshot,
      camera,
      env,
      ...(lights !== undefined ? { lights } : {}),
    };
    this.syncEnvMapTexture(env.envMap);
    this.reset();
  }

  /** Update post-process / stylization uniforms and repaint immediately without resetting samples. */
  updatePostProcess(env: PathTraceEnvironment): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, env };
    this.renderDisplay();
  }

  /**
   * Update material parameters in-place without rebuilding BVH, triangle buffers, or texture atlas.
   */
  updateMaterials(materials: readonly PathTraceSceneSnapshot["materials"][number][]): void {
    if (this.disposed || materials.length === 0) return;
    const gl = this.gl;
    this.snapshot = { ...this.snapshot, materials };
    this.matCount = Math.max(1, materials.length);
    const matBuf = new Float32Array(this.matCount * 5 * 4);
    for (let i = 0; i < materials.length; i++) {
      const m = materials[i]!;
      const b = i * 20;
      matBuf[b] = m.albedo[0];
      matBuf[b + 1] = m.albedo[1];
      matBuf[b + 2] = m.albedo[2];
      matBuf[b + 3] = m.roughness;
      matBuf[b + 4] = m.emissive[0];
      matBuf[b + 5] = m.emissive[1];
      matBuf[b + 6] = m.emissive[2];
      matBuf[b + 7] = m.metalness;
      matBuf[b + 8] = m.transmission;
      matBuf[b + 9] = m.ior;
      matBuf[b + 10] = m.opacity;
      matBuf[b + 11] = m.albedoTexIndex;
      matBuf[b + 12] = m.roughnessTexIndex;
      matBuf[b + 13] = m.bumpTexIndex;
      matBuf[b + 14] = m.uvRepeat[0];
      matBuf[b + 15] = m.uvRepeat[1];
      matBuf[b + 16] = m.clearcoat ?? 0;
      matBuf[b + 17] = m.clearcoatRoughness ?? 0.1;
      matBuf[b + 18] = m.emissiveTexIndex ?? -1;
      matBuf[b + 19] = m.aoTexIndex ?? -1;
    }
    if (this.matTex) gl.deleteTexture(this.matTex);
    this.matTex = createDataTex(gl, matBuf, this.matCount * 5);
    this.reset();
  }

  setTileRect(tile: PathTraceTileRect | null): void {
    this.tile = tile;
    this.reset();
  }

  stepSample(): void {
    if (this.disposed) return;
    const gl = this.gl;
    const { snapshot, config } = this;
    const { camera, env, lights } = snapshot;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accumB.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.ptProg);

    const bindTex = (unit: number, tex: WebGLTexture | null, name: string) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(gl.getUniformLocation(this.ptProg, name), unit);
    };
    bindTex(0, this.accumA.tex, "uPrevAccum");
    bindTex(1, this.bvhTex, "uBvhTex");
    bindTex(2, this.triPosTex, "uTriPosTex");
    bindTex(3, this.triNormTex, "uTriNormTex");
    bindTex(4, this.triColTex, "uTriColTex");
    bindTex(5, this.matTex, "uMatTex");
    bindTex(6, this.texAtlasTex, "uTexAtlas");
    bindTex(7, this.accumA.albedoTex, "uPrevAlbedo");
    bindTex(8, this.accumA.normDepthTex, "uPrevNormDepth");
    bindTex(9, this.envMapTex, "uEnvMapTex");
    bindTex(10, this.envCdfTex, "uEnvCdfTex");
    gl.uniform4i(
      gl.getUniformLocation(this.ptProg, "uTexAtlasInfo"),
      snapshot.texAtlas.tileSize,
      snapshot.texAtlas.cols,
      snapshot.texAtlas.rows,
      snapshot.texAtlas.tileCount,
    );

    gl.uniform2f(gl.getUniformLocation(this.ptProg, "uResolution"), this.width, this.height);
    if (this.tile) {
      const fullBottomY = this.tile.fullHeight - this.tile.offsetY - this.height;
      gl.uniform4f(
        gl.getUniformLocation(this.ptProg, "uTileInfo"),
        this.tile.offsetX,
        fullBottomY,
        this.tile.fullWidth,
        this.tile.fullHeight,
      );
    } else {
      gl.uniform4f(
        gl.getUniformLocation(this.ptProg, "uTileInfo"),
        0,
        0,
        this.width,
        this.height,
      );
    }
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uSampleIndex"), this._sampleCount);
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uMaxBounces"), config.maxBounces);
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uNodeCount"), this.nodeCount);
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uMatCount"), this.matCount);
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uTexWidth"), TEX_WIDTH);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uSceneScale"), this.sceneScale);

    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uCamOrtho"), camera.kind === "orthographic" ? 1 : 0);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uCamPos"), camera.position);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uCamRight"), camera.right);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uCamUp"), camera.up);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uCamForward"), camera.forward);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uCamTanHalfFov"), Math.tan(camera.fovRad * 0.5));
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uCamAspect"), camera.aspect);
    gl.uniform2f(gl.getUniformLocation(this.ptProg, "uCamOrthoHalf"), camera.orthoHalfW, camera.orthoHalfH);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uCamAperture"), camera.apertureRadius ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uCamFocusDist"), camera.focusDistance ?? 10);

    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uSunDir"), env.sunDir);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uSunColor"), env.sunColor);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uSunIntensity"), env.sunIntensity);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uSunAngularRadius"), env.sunAngularRadiusRad);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uSkyZenith"), env.skyZenith);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uSkyHorizon"), env.skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uGroundColor"), env.groundColor);
    gl.uniform1f(gl.getUniformLocation(this.ptProg, "uIblIntensity"), env.iblIntensity);
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uShadowsEnabled"), env.shadowsEnabled ? 1 : 0);
    if (env.clipPlane) {
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasClip"), 1);
      gl.uniform4fv(gl.getUniformLocation(this.ptProg, "uClipPlane"), env.clipPlane);
    } else {
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasClip"), 0);
    }
    if (env.sectionBox) {
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasSectionBox"), 1);
      gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uSectionBoxMin"), env.sectionBox.min);
      gl.uniform3fv(gl.getUniformLocation(this.ptProg, "uSectionBoxMax"), env.sectionBox.max);
    } else {
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasSectionBox"), 0);
    }
    if (env.envMap && this.envMapTex) {
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasEnvMap"), 1);
      gl.uniform2i(gl.getUniformLocation(this.ptProg, "uEnvMapSize"), this.envMapW, this.envMapH);
      gl.uniform1f(gl.getUniformLocation(this.ptProg, "uEnvRotation"), env.envMap.rotationRad ?? 0);
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasEnvCdf"), this.envCdfUploaded ? 1 : 0);
      gl.uniform2i(gl.getUniformLocation(this.ptProg, "uEnvCdfSize"), this.envCdfW, this.envCdfH);
    } else {
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasEnvMap"), 0);
      gl.uniform2i(gl.getUniformLocation(this.ptProg, "uEnvMapSize"), 1, 1);
      gl.uniform1f(gl.getUniformLocation(this.ptProg, "uEnvRotation"), 0);
      gl.uniform1i(gl.getUniformLocation(this.ptProg, "uHasEnvCdf"), 0);
      gl.uniform2i(gl.getUniformLocation(this.ptProg, "uEnvCdfSize"), 1, 1);
    }

    const lCount = Math.min(MAX_LOCAL_LIGHTS, lights.length);
    gl.uniform1i(gl.getUniformLocation(this.ptProg, "uLightCount"), lCount);
    const posArr = new Float32Array(MAX_LOCAL_LIGHTS * 4);
    const dirArr = new Float32Array(MAX_LOCAL_LIGHTS * 4);
    const colArr = new Float32Array(MAX_LOCAL_LIGHTS * 4);
    const cosArr = new Float32Array(MAX_LOCAL_LIGHTS);
    const halfUArr = new Float32Array(MAX_LOCAL_LIGHTS * 4);
    const halfVArr = new Float32Array(MAX_LOCAL_LIGHTS * 4);
    for (let i = 0; i < lCount; i++) {
      const l = lights[i]!;
      posArr[i * 4] = l.position[0];
      posArr[i * 4 + 1] = l.position[1];
      posArr[i * 4 + 2] = l.position[2];
      posArr[i * 4 + 3] = l.kind === "area" ? 2 : l.kind === "spot" ? 1 : 0;
      dirArr[i * 4] = l.direction[0];
      dirArr[i * 4 + 1] = l.direction[1];
      dirArr[i * 4 + 2] = l.direction[2];
      dirArr[i * 4 + 3] = l.cosOuter;
      colArr[i * 4] = l.color[0];
      colArr[i * 4 + 1] = l.color[1];
      colArr[i * 4 + 2] = l.color[2];
      colArr[i * 4 + 3] = l.intensity;
      cosArr[i] = l.cosInner;
      halfUArr[i * 4] = l.halfU[0];
      halfUArr[i * 4 + 1] = l.halfU[1];
      halfUArr[i * 4 + 2] = l.halfU[2];
      halfVArr[i * 4] = l.halfV[0];
      halfVArr[i * 4 + 1] = l.halfV[1];
      halfVArr[i * 4 + 2] = l.halfV[2];
    }
    gl.uniform4fv(gl.getUniformLocation(this.ptProg, "uLightPosKind"), posArr);
    gl.uniform4fv(gl.getUniformLocation(this.ptProg, "uLightDirCosOut"), dirArr);
    gl.uniform4fv(gl.getUniformLocation(this.ptProg, "uLightColInt"), colArr);
    gl.uniform1fv(gl.getUniformLocation(this.ptProg, "uLightCosIn"), cosArr);
    gl.uniform4fv(gl.getUniformLocation(this.ptProg, "uLightHalfU"), halfUArr);
    gl.uniform4fv(gl.getUniformLocation(this.ptProg, "uLightHalfV"), halfVArr);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    // Swap ping-pong accumulation buffers
    const tmp = this.accumA;
    this.accumA = this.accumB;
    this.accumB = tmp;
    this._sampleCount += 1;

    this.renderDisplay();
  }

  renderDisplay(): void {
    if (this.disposed) return;
    const gl = this.gl;
    const { env } = this.snapshot;

    let finalHdrTex: WebGLTexture = this.accumA.tex;
    if (this.config.denoise && this._sampleCount > 0) {
      // True 4-pass ping-pong À-Trous filter (step 1, 2, 4, 8):
      // accumA -> denoiseA (1) -> denoiseB (2) -> denoiseA (4) -> denoiseB (8)
      gl.useProgram(this.denoiseProg);
      gl.viewport(0, 0, this.width, this.height);
      gl.uniform2f(gl.getUniformLocation(this.denoiseProg, "uResolution"), this.width, this.height);
      gl.uniform1i(gl.getUniformLocation(this.denoiseProg, "uSampleCount"), this._sampleCount);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.accumA.albedoTex);
      gl.uniform1i(gl.getUniformLocation(this.denoiseProg, "uAlbedoTex"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.accumA.normDepthTex);
      gl.uniform1i(gl.getUniformLocation(this.denoiseProg, "uNormDepthTex"), 2);
      gl.bindVertexArray(this.vao);

      const passes: readonly [number, WebGLTexture, WebGLFramebuffer][] = [
        [1, this.accumA.tex, this.denoiseA.fbo],
        [2, this.denoiseA.tex, this.denoiseB.fbo],
        [4, this.denoiseB.tex, this.denoiseA.fbo],
        [8, this.denoiseA.tex, this.denoiseB.fbo],
      ];
      const uSrcLoc = gl.getUniformLocation(this.denoiseProg, "uSrcHdr");
      const uStepLoc = gl.getUniformLocation(this.denoiseProg, "uStepSize");
      for (const [stepSz, srcTex, dstFbo] of passes) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform1i(uSrcLoc, 0);
        gl.uniform1i(uStepLoc, stepSz);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindVertexArray(null);
      finalHdrTex = this.denoiseB.tex;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.tonemapProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, finalHdrTex);
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uHdrTex"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.accumA.albedoTex);
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uAlbedoTex"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.accumA.normDepthTex);
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uNormDepthTex"), 2);
    gl.uniform3fv(gl.getUniformLocation(this.tonemapProg, "uSkyHorizon"), env.skyHorizon);
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uExposure"), env.exposure);
    const tm = env.toneMapping === "none" ? 0 : env.toneMapping === "neutral" ? 2 : 1;
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uToneMapping"), tm);
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uBloomIntensity"), env.bloomIntensity ?? 0);
    gl.uniform2f(
      gl.getUniformLocation(this.tonemapProg, "uTexelSize"),
      1 / Math.max(1, this.width),
      1 / Math.max(1, this.height),
    );
    gl.uniform2f(gl.getUniformLocation(this.tonemapProg, "uResolution"), this.width, this.height);
    const st = env.stylization;
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uStyleMode"), stylizationModeIndex(st?.mode));
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uOutlineStrength"), st?.outlineStrength ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uPaperGrain"), st?.paperGrain ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uDepthMist"), st?.depthMist ?? 0);
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uColorGrade"), colorGradeIndex(st?.colorGrade));
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uShadowCut"), st?.shadowCut ?? 0.46);
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uHatchPattern"), hatchPatternIndex(st?.hatchPattern));
    gl.uniform1f(
      gl.getUniformLocation(this.tonemapProg, "uChromaticAberration"),
      st?.chromaticAberration ?? 0,
    );
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uParallaxStrength"), st?.parallaxStrength ?? 0);
    gl.uniform2f(
      gl.getUniformLocation(this.tonemapProg, "uParallaxOffset"),
      st?.parallaxOffsetX ?? 0,
      st?.parallaxOffsetY ?? 0,
    );
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uStyleBlend"), st?.styleBlend ?? 1);
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uPrintPalette"), printPaletteIndex(st?.printPalette));

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  readPixelsRgba(): Uint8Array {
    const gl = this.gl;
    const w = this.width;
    const h = this.height;
    const rowBytes = w * 4;
    const raw = new Uint8Array(rowBytes * h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    // Flip vertically from WebGL bottom-up origin to top-down PNG row order.
    const out = new Uint8Array(raw.byteLength);
    for (let y = 0; y < h; y++) {
      const srcOff = (h - 1 - y) * rowBytes;
      out.set(raw.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
    }
    return out;
  }

  captureDataUrl(): string | null {
    try {
      return this.canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  async capturePng(): Promise<Uint8Array | null> {
    if (typeof this.canvas.toBlob !== "function") return null;
    return new Promise((resolve) => {
      try {
        this.canvas.toBlob((blob) => {
          if (!blob) return resolve(null);
          void blob
            .arrayBuffer()
            .then((ab) => resolve(new Uint8Array(ab)))
            .catch(() => resolve(null));
        }, "image/png");
      } catch {
        resolve(null);
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    for (const tex of [this.bvhTex, this.triPosTex, this.triNormTex, this.triColTex, this.matTex, this.texAtlasTex, this.envMapTex, this.envCdfTex]) {
      if (tex) gl.deleteTexture(tex);
    }
    disposeAccumTarget(gl, this.accumA);
    disposeAccumTarget(gl, this.accumB);
    disposeSingleHdrTarget(gl, this.denoiseA);
    disposeSingleHdrTarget(gl, this.denoiseB);
    if (this.vao) gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.ptProg);
    gl.deleteProgram(this.denoiseProg);
    gl.deleteProgram(this.tonemapProg);
  }
}
