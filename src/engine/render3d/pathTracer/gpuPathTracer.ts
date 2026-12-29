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
import type {
  PathTraceCamera,
  PathTraceEnvironment,
  PathTraceSceneSnapshot,
  PathTraceTileRect,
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
  if (uHasClip == 0) return false;
  return dot(p, uClipPlane.xyz) + uClipPlane.w < 0.0;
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
    vec4 m0 = fetchTexel(uMatTex, matIdx * 4);
    vec4 m2 = fetchTexel(uMatTex, matIdx * 4 + 2);
    float tr = clamp(m2.x, 0.0, 1.0);
    if (tr < 0.05) {
      return vec3(0.0);
    }
    trans *= mix(vec3(1.0), m0.rgb, 0.35) * tr;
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

vec3 sampleSky(vec3 rd, bool allowSunDisk) {
  float up = rd.z;
  float sunElev = clamp(uSunDir.z, 0.0, 1.0);
  float lowSun = pow(1.0 - sunElev, 2.2);
  vec3 warmHorizon = mix(uSkyHorizon, uSunColor * 1.15, lowSun * 0.45);
  vec3 col;
  if (up >= 0.0) {
    float hMix = pow(clamp(up, 0.0, 1.0), 0.48);
    col = mix(warmHorizon, uSkyZenith, hMix);
    // Rayleigh-like atmospheric brightening near horizon
    float band = exp(-up * 7.5);
    col += uSunColor * (band * lowSun * 0.25);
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

vec3 evalDirectBrdf(vec3 n, vec3 v, vec3 l, vec3 albedo, float roughness, float metalness) {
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
  return (diff + spec) * ndotl;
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
    bool isFirstOpaque = true;
    float pathMaxRough = branch == 0 ? 0.0 : reflRough;

    for (int bounce = 0; bounce < 9; bounce++) {
      if (bounce > uMaxBounces) break;
      HitInfo hit;
      if (!intersectBvh(ro, rd, 1e-4, 1e30, false, hit)) {
        vec3 skyCol = throughput * sampleSky(rd, (branch == 0 && bounce == 0) || lastBounceSpecular);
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
    vec4 m0 = fetchTexel(uMatTex, matIdx * 4);
    vec4 m1 = fetchTexel(uMatTex, matIdx * 4 + 1);
    vec4 m2 = fetchTexel(uMatTex, matIdx * 4 + 2);
    vec4 m3 = fetchTexel(uMatTex, matIdx * 4 + 3);

    int albedoTexIdx = int(m2.w > -0.5 ? m2.w + 0.5 : -1.0);
    int roughTexIdx = int(m3.x > -0.5 ? m3.x + 0.5 : -1.0);
    int bumpTexIdx = int(m3.y > -0.5 ? m3.y + 0.5 : -1.0);
    vec2 uvRep = m3.zw;
    vec2 uvOff = vec2(0.0);

    vec3 albedo = m0.rgb * vCol;
    if (albedoTexIdx >= 0) {
      vec3 texCol = sampleAtlas(albedoTexIdx, hitUv, uvRep, uvOff);
      albedo *= pow(max(texCol, vec3(0.0)), vec3(2.2));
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

    // Soft sun disk NEE with uniform polar disk sampling (stratified R2 on first opaque hit)
    vec3 sunJit = sampleSunDisk(
      uSunDir,
      uSunAngularRadius,
      useStratified ? r2Sun.x : rand01(),
      useStratified ? r2Sun.y : rand01()
    );
    if (dot(n, sunJit) > 0.0 && uSunIntensity > 0.0) {
      vec3 shTrans = traceShadowTransmittance(hp + n * eps, sunJit, eps, 1e30);
      if (max(shTrans.r, max(shTrans.g, shTrans.b)) > 0.001) {
        vec3 brdf = evalDirectBrdf(n, viewDir, sunJit, albedo, effRoughness, metalness);
        vec3 contrib = throughput * brdf * uSunColor * shTrans * (uSunIntensity * PI);
        if (useStratified) directRad += contrib;
        else indirectRad += contrib;
      }
    }

    // Local point / spot / area lights NEE with GGX + Lambertian BRDF
    for (int i = 0; i < ${MAX_LOCAL_LIGHTS}; i++) {
      if (i >= uLightCount) break;
      vec4 lp = uLightPosKind[i];
      vec3 lightPos = lp.xyz;
      if (lp.w > 1.5) {
        float su = ((useStratified && i == 0) ? r2Area.x : rand01()) * 2.0 - 1.0;
        float sv = ((useStratified && i == 0) ? r2Area.y : rand01()) * 2.0 - 1.0;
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
        vec3 brdfL = evalDirectBrdf(n, viewDir, lDir, albedo, effRoughness, metalness);
        float att = (uLightColInt[i].w * spotAtt * PI) / (1.0 + d2 * 0.01);
        vec3 contribL = throughput * brdfL * uLightColInt[i].rgb * shTransL * att;
        if (useStratified) directRad += contribL;
        else indirectRad += contribL;
      }
    }

    // Importance-sampled GGX VNDF specular vs Fresnel-weighted Lambertian diffuse bounce
    float ndotv = max(dot(n, viewDir), 1e-4);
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
      pathMaxRough = max(pathMaxRough, 0.65);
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
uniform float uExposure;
uniform int uToneMapping;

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

void main() {
  vec3 col = max(vec3(0.0), texture(uHdrTex, vUv).rgb);
  if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
  fragColor = vec4(linearToSrgb(toneMap(col * uExposure)), 1.0);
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
    const matBuf = new Float32Array(this.matCount * 4 * 4);
    if (mats.length === 0) {
      matBuf[0] = 0.72; matBuf[1] = 0.72; matBuf[2] = 0.72; matBuf[3] = 0.65;
      matBuf[9] = 1.5; matBuf[10] = 1; matBuf[11] = -1;
      matBuf[12] = -1; matBuf[13] = -1; matBuf[14] = 1; matBuf[15] = 1;
    } else {
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i]!;
        const b = i * 16;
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
    this.matTex = createDataTex(gl, matBuf, this.matCount * 4);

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

    this.reset();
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

  updateCameraAndEnv(camera: PathTraceCamera, env: PathTraceEnvironment): void {
    this.snapshot = { ...this.snapshot, camera, env };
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
    gl.uniform1f(gl.getUniformLocation(this.tonemapProg, "uExposure"), env.exposure);
    const tm = env.toneMapping === "none" ? 0 : env.toneMapping === "neutral" ? 2 : 1;
    gl.uniform1i(gl.getUniformLocation(this.tonemapProg, "uToneMapping"), tm);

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
    for (const tex of [this.bvhTex, this.triPosTex, this.triNormTex, this.triColTex, this.matTex, this.texAtlasTex]) {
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
