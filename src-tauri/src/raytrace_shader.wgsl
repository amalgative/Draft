enable wgpu_ray_query;

struct RtUniforms {
  cam_pos_ortho: vec4<f32>,      // xyz = pos, w = is_ortho (1.0/0.0)
  cam_right_fov_tan: vec4<f32>,  // xyz = right, w = tan(fov * 0.5)
  cam_up_aspect: vec4<f32>,      // xyz = up, w = aspect
  cam_fwd_ortho_hw: vec4<f32>,   // xyz = forward, w = ortho_half_w
  sun_dir_ortho_hh: vec4<f32>,   // xyz = sun_dir, w = ortho_half_h
  sun_col_intensity: vec4<f32>,  // xyz = sun_color, w = sun_intensity
  sky_zenith_sun_rad: vec4<f32>, // xyz = sky_zenith, w = sun_angular_radius_rad
  sky_horizon_ibl: vec4<f32>,    // xyz = sky_horizon, w = ibl_intensity
  ground_exposure: vec4<f32>,    // xyz = ground_color, w = exposure
  clip_plane: vec4<f32>,         // xyz = normal, w = constant
  frame0: vec4<u32>,             // x=width, y=height, z=sample_index, w=max_bounces
  frame1: vec4<u32>,             // x=tone_mapping, y=shadows_enabled, z=clip_enabled, w=light_count
  frame2: vec4<u32>,             // x=mat_count, y=step_size, z=sample_count_denoise, w=tri_count
  atlas_info: vec4<u32>,         // x=tile_size, y=cols, z=rows, w=tile_count
  scene_info: vec4<f32>,         // x=scene_scale, y=dof_aperture, z=dof_focus_dist, w=env_rotation_rad
  tile_info: vec4<u32>,          // x=offset_x, y=offset_y, z=full_width, w=full_height
  section_box_min: vec4<f32>,    // xyz=min, w=enabled (1.0/0.0)
  section_box_max: vec4<f32>,    // xyz=max, w=bloom_intensity
  env_info: vec4<u32>,           // x=width, y=height, z=enabled, w=0
  style_params0: vec4<f32>,      // x=style_mode, y=outline_strength, z=paper_grain, w=depth_mist
  style_params1: vec4<f32>,      // x=color_grade, y=shadow_cut, z=hatch_pattern, w=chromatic_aberration
  style_params2: vec4<f32>,      // x=parallax_strength, y=parallax_offset_x, z=parallax_offset_y, w=print_palette
  style_params3: vec4<f32>,      // x=style_blend, y=0, z=0, w=0
  env_cdf_info: vec4<u32>,       // x=width, y=height, z=enabled, w=0
}

struct GpuVertexAttr {
  normal_pad: vec4<f32>,         // xyz=normal, w=u
  color_pad: vec4<f32>,          // xyz=color, w=v
}

struct GpuMaterial {
  albedo_roughness: vec4<f32>,
  emissive_metalness: vec4<f32>,
  trans_ior_opacity_pad: vec4<f32>,
  tex_info: vec4<f32>,           // x=albedo_idx, y=roughness_idx, z=bump_idx, w=0
  uv_xform: vec4<f32>,           // xy=repeat, zw=offset
  coat_info: vec4<f32>,          // x=clearcoat, y=clearcoat_roughness, z=emissive_idx, w=ao_idx
}

struct GpuLight {
  pos_kind: vec4<f32>,
  dir_radius: vec4<f32>,
  color_intensity: vec4<f32>,
  cone_pad: vec4<f32>,
  half_u_pad: vec4<f32>,
  half_v_pad: vec4<f32>,
}

const PI: f32 = 3.14159265359;
const INV_PI: f32 = 0.31830988618;

@group(0) @binding(0) var tlas: acceleration_structure;
@group(0) @binding(1) var<uniform> params: RtUniforms;
@group(0) @binding(2) var<storage, read> indices: array<u32>;
@group(0) @binding(3) var<storage, read> vattrs: array<GpuVertexAttr>;
@group(0) @binding(4) var<storage, read> tri_mats: array<u32>;
@group(0) @binding(5) var<storage, read> materials: array<GpuMaterial>;
@group(0) @binding(6) var<storage, read> lights: array<GpuLight>;
@group(0) @binding(7) var<storage, read_write> accum: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read_write> g_albedo: array<vec4<f32>>;
@group(0) @binding(9) var<storage, read_write> g_norm_depth: array<vec4<f32>>;
@group(0) @binding(10) var tex_atlas: texture_2d<f32>;
@group(0) @binding(11) var<storage, read> env_map: array<vec4<f32>>;
@group(0) @binding(12) var<storage, read> env_cdf: array<vec4<f32>>;

fn sample_atlas_bilinear(tile_idx: i32, uv: vec2<f32>, uv_xform: vec4<f32>) -> vec3<f32> {
  let tile_count = i32(params.atlas_info.w);
  let ts = i32(params.atlas_info.x);
  if (tile_idx < 0 || tile_idx >= tile_count || ts <= 1) {
    return vec3<f32>(1.0, 1.0, 1.0);
  }
  let cols = max(1i, i32(params.atlas_info.y));
  let tx = tile_idx - (tile_idx / cols) * cols;
  let ty = tile_idx / cols;

  let wrapped = fract(uv * uv_xform.xy + uv_xform.zw);
  let max_coord = f32(ts - 1i);
  let fx = clamp(wrapped.x * max_coord, 0.0, max_coord);
  let fy = clamp((1.0 - wrapped.y) * max_coord, 0.0, max_coord);

  let x0 = i32(floor(fx));
  let y0 = i32(floor(fy));
  let x1 = min(ts - 1i, x0 + 1i);
  let y1 = min(ts - 1i, y0 + 1i);
  let ax = fx - f32(x0);
  let ay = fy - f32(y0);

  let ox = tx * ts;
  let oy = ty * ts;
  let c00 = textureLoad(tex_atlas, vec2<i32>(ox + x0, oy + y0), 0).rgb;
  let c10 = textureLoad(tex_atlas, vec2<i32>(ox + x1, oy + y0), 0).rgb;
  let c01 = textureLoad(tex_atlas, vec2<i32>(ox + x0, oy + y1), 0).rgb;
  let c11 = textureLoad(tex_atlas, vec2<i32>(ox + x1, oy + y1), 0).rgb;
  let top = mix(c00, c10, ax);
  let bot = mix(c01, c11, ax);
  return mix(top, bot, ay);
}

fn pcg_hash(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

fn rand01(rng: ptr<function, u32>) -> f32 {
  *rng = pcg_hash(*rng);
  return f32(*rng) / 4294967296.0;
}

fn is_finite_f32(v: f32) -> bool {
  return (v == v) && (abs(v) < 1e20);
}

fn sanitize_vec3(v: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    select(0.0, v.x, is_finite_f32(v.x)),
    select(0.0, v.y, is_finite_f32(v.y)),
    select(0.0, v.z, is_finite_f32(v.z)),
  );
}

fn clip_rejected(p: vec3<f32>) -> bool {
  if (params.frame1.z != 0u && dot(p, params.clip_plane.xyz) + params.clip_plane.w < 0.0) {
    return true;
  }
  if (params.section_box_min.w > 0.5) {
    let bmin = params.section_box_min.xyz;
    let bmax = params.section_box_max.xyz;
    if (p.x < bmin.x || p.y < bmin.y || p.z < bmin.z ||
        p.x > bmax.x || p.y > bmax.y || p.z > bmax.z) {
      return true;
    }
  }
  return false;
}

struct HitResult {
  hit: bool,
  t: f32,
  tri_idx: u32,
  bary: vec2<f32>,
}

fn trace_closest(ro: vec3<f32>, rd: vec3<f32>, t_min_init: f32, t_max: f32) -> HitResult {
  var res: HitResult;
  res.hit = false;
  res.t = t_max;
  res.tri_idx = 0u;
  res.bary = vec2<f32>(0.0, 0.0);

  if (params.frame2.w == 0u) {
    return res;
  }

  var t_min = t_min_init;
  for (var attempt: u32 = 0u; attempt < 4u; attempt = attempt + 1u) {
    if (t_min >= t_max) {
      break;
    }
    var rq: ray_query;
    let desc = RayDesc(
      RAY_FLAG_FORCE_OPAQUE,
      0xffu,
      t_min,
      t_max,
      ro,
      rd,
    );
    rayQueryInitialize(&rq, tlas, desc);
    while (rayQueryProceed(&rq)) {}
    let isect = rayQueryGetCommittedIntersection(&rq);
    if (isect.kind != RAY_QUERY_INTERSECTION_TRIANGLE) {
      break;
    }
    let hp = ro + rd * isect.t;
    if (clip_rejected(hp)) {
      t_min = isect.t + max(1e-4, isect.t * 1e-4);
      continue;
    }
    res.hit = true;
    res.t = isect.t;
    res.tri_idx = isect.primitive_index;
    res.bary = isect.barycentrics;
    break;
  }
  return res;
}

fn trace_shadow_transmittance(ro_init: vec3<f32>, rd: vec3<f32>, t_min: f32, t_max_init: f32) -> vec3<f32> {
  if (params.frame1.y == 0u) {
    return vec3<f32>(1.0, 1.0, 1.0);
  }
  let mat_count = max(1u, params.frame2.x);
  var trans = vec3<f32>(1.0, 1.0, 1.0);
  var cur_o = ro_init;
  var remaining = t_max_init;
  for (var skip: u32 = 0u; skip < 4u; skip = skip + 1u) {
    if (remaining <= t_min) {
      return trans;
    }
    let sh = trace_closest(cur_o, rd, t_min, remaining);
    if (!sh.hit) {
      return trans;
    }
    let mat_idx = min(tri_mats[sh.tri_idx], mat_count - 1u);
    let mat = materials[mat_idx];
    let tr = clamp(mat.trans_ior_opacity_pad.x, 0.0, 1.0);
    if (tr < 0.05) {
      return vec3<f32>(0.0, 0.0, 0.0);
    }
    let tint = mix(vec3<f32>(1.0, 1.0, 1.0), clamp(mat.albedo_roughness.xyz, vec3<f32>(0.0), vec3<f32>(1.0)), 0.65);
    trans = trans * tint * pow(tr, 0.78);
    if (max(trans.x, max(trans.y, trans.z)) < 0.01) {
      return vec3<f32>(0.0, 0.0, 0.0);
    }
    let adv = sh.t + max(t_min, sh.t * 1e-4);
    cur_o = cur_o + rd * adv;
    remaining = remaining - adv;
  }
  return trans;
}

fn sample_env_map_bilinear(rd: vec3<f32>) -> vec3<f32> {
  let w = max(1i, i32(params.env_info.x));
  let h = max(1i, i32(params.env_info.y));
  let rot = params.scene_info.w;
  let phi = atan2(rd.y, rd.x) + rot;
  let u = fract(0.5 - phi / (2.0 * PI));
  let v = clamp(acos(clamp(rd.z, -1.0, 1.0)) / PI, 0.0, 1.0);
  let fx = u * f32(w) - 0.5;
  let fy = v * f32(h - 1i);
  var x0 = i32(floor(fx));
  let y0 = clamp(i32(floor(fy)), 0i, h - 1i);
  var x1 = x0 + 1i;
  let y1 = min(h - 1i, y0 + 1i);
  let ax = fx - floor(fx);
  let ay = fy - floor(fy);
  x0 = ((x0 % w) + w) % w;
  x1 = ((x1 % w) + w) % w;
  let c00 = env_map[u32(y0 * w + x0)].xyz;
  let c10 = env_map[u32(y0 * w + x1)].xyz;
  let c01 = env_map[u32(y1 * w + x0)].xyz;
  let c11 = env_map[u32(y1 * w + x1)].xyz;
  return mix(mix(c00, c10, ax), mix(c01, c11, ax), ay);
}

fn env_cdf_pdf_for_dir(rd: vec3<f32>) -> f32 {
  if (params.env_cdf_info.z == 0u || params.env_info.z == 0u) {
    return 0.0;
  }
  let cw = max(2i, i32(params.env_cdf_info.x));
  let ch = max(2i, i32(params.env_cdf_info.y));
  let rot = params.scene_info.w;
  let phi = atan2(rd.y, rd.x) + rot;
  let u = fract(0.5 - phi / (2.0 * PI));
  let v = clamp(acos(clamp(rd.z, -1.0, 1.0)) / PI, 0.0, 1.0);
  let cx = clamp(i32(floor(u * f32(cw))), 0i, cw - 1i);
  let cy = clamp(i32(floor(v * f32(ch))), 0i, ch - 1i);
  let t = env_cdf[u32(cy * cw + cx)];
  let solid_angle = max(0.005, t.w) * (2.0 * PI * PI) / f32(cw * ch);
  return t.z / max(1e-6, solid_angle);
}

struct EnvSample {
  dir: vec3<f32>,
  pdf: f32,
}

fn sample_env_cdf(u1: f32, u2: f32) -> EnvSample {
  let cw = max(2i, i32(params.env_cdf_info.x));
  let ch = max(2i, i32(params.env_cdf_info.y));
  var lo_y = 0i;
  var hi_y = ch - 1i;
  for (var i: i32 = 0; i < 8; i = i + 1) {
    if (lo_y >= hi_y) { break; }
    let mid = (lo_y + hi_y) / 2i;
    if (env_cdf[u32(mid * cw)].y < u1) { lo_y = mid + 1i; }
    else { hi_y = mid; }
  }
  var lo_x = 0i;
  var hi_x = cw - 1i;
  for (var i: i32 = 0; i < 8; i = i + 1) {
    if (lo_x >= hi_x) { break; }
    let mid = (lo_x + hi_x) / 2i;
    if (env_cdf[u32(lo_y * cw + mid)].x < u2) { lo_x = mid + 1i; }
    else { hi_x = mid; }
  }
  let t = env_cdf[u32(lo_y * cw + lo_x)];
  let u = (f32(lo_x) + 0.5) / f32(cw);
  let v = (f32(lo_y) + 0.5) / f32(ch);
  let phi = (0.5 - u) * 2.0 * PI - params.scene_info.w;
  let theta = v * PI;
  let sin_t = sin(theta);
  let d = normalize(vec3<f32>(sin_t * cos(phi), sin_t * sin(phi), cos(theta)));
  let solid_angle = max(0.005, t.w) * (2.0 * PI * PI) / f32(cw * ch);
  var res: EnvSample;
  res.dir = d;
  res.pdf = t.z / max(1e-6, solid_angle);
  return res;
}

fn sample_sky(rd: vec3<f32>, allow_sun_disk: bool) -> vec3<f32> {
  if (params.env_info.z != 0u) {
    return sanitize_vec3(sample_env_map_bilinear(rd)) * max(0.0, params.sky_horizon_ibl.w);
  }
  let up = rd.z;
  let sky_horizon = params.sky_horizon_ibl.xyz;
  let sky_zenith = params.sky_zenith_sun_rad.xyz;
  let ground_col = params.ground_exposure.xyz;
  let sun_dir = params.sun_dir_ortho_hh.xyz;
  let sun_col = params.sun_col_intensity.xyz;
  let sun_int = params.sun_col_intensity.w;
  let sun_rad = max(0.005, params.sky_zenith_sun_rad.w);
  let ibl_int = max(0.0, params.sky_horizon_ibl.w);

  let sun_elev = clamp(sun_dir.z, 0.0, 1.0);
  let low_sun = pow(1.0 - sun_elev, 2.2);
  let warm_horizon = mix(sky_horizon, sun_col * 1.15, low_sun * 0.45);

  var col = warm_horizon;
  if (up >= 0.0) {
    let h_mix = pow(clamp(up, 0.0, 1.0), 0.44);
    let rayleigh_opt = exp(-up * 4.2);
    col = mix(warm_horizon, sky_zenith, h_mix);
    col = col + mix(sky_horizon, sun_col, 0.55 * low_sun) * (rayleigh_opt * 0.22);
    let band = exp(-up * 8.0);
    col = col + sun_col * (band * low_sun * 0.34);
  } else {
    col = mix(warm_horizon, ground_col, pow(clamp(-up, 0.0, 1.0), 0.42));
  }

  let mu = clamp(dot(rd, sun_dir), -1.0, 1.0);
  if (sun_int > 0.0) {
    let g = 0.78;
    let g2 = g * g;
    let denom = max(0.02, 1.0 + g2 - 2.0 * g * mu);
    let mie = (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
    col = col + sun_col * (min(mie, 1.6) * 0.14 * sun_int * smoothstep(-0.15, 0.2, rd.z + 0.15));
  }

  if (allow_sun_disk && sun_int > 0.0 && mu >= cos(sun_rad)) {
    col = col + sun_col * (sun_int * 3.5);
  }
  return col * ibl_int;
}

fn fresnel_schlick(cos_theta: f32, f0: vec3<f32>) -> vec3<f32> {
  return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - cos_theta, 0.0, 1.0), 5.0);
}

fn distribution_ggx(ndoth: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let denom = ndoth * ndoth * (a2 - 1.0) + 1.0;
  return a2 / max(1e-6, PI * denom * denom);
}

fn visibility_smith_ggx(ndotv: f32, ndotl: f32, alpha: f32) -> f32 {
  let a2 = alpha * alpha;
  let gv = ndotl * sqrt(ndotv * ndotv * (1.0 - a2) + a2);
  let gl = ndotv * sqrt(ndotl * ndotl * (1.0 - a2) + a2);
  return 0.5 / max(1e-5, gv + gl);
}

fn eval_direct_brdf(
  n: vec3<f32>,
  v: vec3<f32>,
  l: vec3<f32>,
  albedo: vec3<f32>,
  roughness: f32,
  metalness: f32,
  clearcoat: f32,
  clearcoat_roughness: f32,
) -> vec3<f32> {
  let ndotl = max(dot(n, l), 0.0);
  let ndotv = max(dot(n, v), 1e-4);
  if (ndotl <= 0.0) {
    return vec3<f32>(0.0);
  }
  let h = normalize(v + l);
  let ndoth = max(dot(n, h), 0.0);
  let vdoth = max(dot(v, h), 0.0);
  let alpha = max(0.002, roughness * roughness);
  let f0 = mix(vec3<f32>(0.04), albedo, metalness);
  let f = fresnel_schlick(vdoth, f0);
  let d = distribution_ggx(ndoth, alpha);
  let vis = visibility_smith_ggx(ndotv, ndotl, alpha);
  let spec = f * (d * vis);
  let kd = (vec3<f32>(1.0) - f) * (1.0 - metalness);
  let diff = kd * albedo * INV_PI;
  var base = diff + spec;
  if (clearcoat > 0.001) {
    let cc_alpha = max(0.002, clearcoat_roughness * clearcoat_roughness);
    let fc = clearcoat * fresnel_schlick(vdoth, vec3<f32>(0.04)).x;
    let d_cc = distribution_ggx(ndoth, cc_alpha);
    let vis_cc = visibility_smith_ggx(ndotv, ndotl, cc_alpha);
    base = base * (1.0 - fc) + vec3<f32>(fc * d_cc * vis_cc);
  }
  return base * ndotl;
}

fn sample_onb(n: vec3<f32>, local: vec3<f32>) -> vec3<f32> {
  let helper = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(n.z) < 0.999);
  let tangent = normalize(cross(helper, n));
  let bitangent = cross(n, tangent);
  return normalize(tangent * local.x + bitangent * local.y + n * local.z);
}

fn cosine_hemisphere(n: vec3<f32>, rng: ptr<function, u32>) -> vec3<f32> {
  let u1 = rand01(rng);
  let u2 = rand01(rng);
  let r = sqrt(u1);
  let phi = 6.2831853 * u2;
  return sample_onb(n, vec3<f32>(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - u1))));
}

fn sample_ggx_vndf(n: vec3<f32>, view_dir: vec3<f32>, alpha: f32, u1: f32, u2: f32) -> vec3<f32> {
  let helper = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(n.z) < 0.999);
  let t = normalize(cross(helper, n));
  let b = cross(n, t);
  let v_local = vec3<f32>(dot(view_dir, t), dot(view_dir, b), max(1e-4, dot(view_dir, n)));
  let vh = normalize(vec3<f32>(alpha * v_local.x, alpha * v_local.y, v_local.z));
  let phi = 6.2831853 * u2;
  let z = (1.0 - u1) * (1.0 + vh.z) - vh.z;
  let sin_t = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  let c = vec3<f32>(sin_t * cos(phi), sin_t * sin(phi), z);
  let nh = c + vh;
  let h_local = normalize(vec3<f32>(alpha * nh.x, alpha * nh.y, max(1e-5, nh.z)));
  return normalize(t * h_local.x + b * h_local.y + n * h_local.z);
}

fn sample_sun_disk(sun_dir: vec3<f32>, ang_rad: f32, u1: f32, u2: f32) -> vec3<f32> {
  let r = sqrt(clamp(u1, 0.0, 1.0)) * sin(max(0.0, ang_rad));
  let phi = 6.2831853 * u2;
  return sample_onb(sun_dir, vec3<f32>(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - r * r))));
}

@compute @workgroup_size(8, 8, 1)
fn cs_pathtrace(@builtin(global_invocation_id) gid: vec3<u32>) {
  let width = params.frame0.x;
  let height = params.frame0.y;
  if (gid.x >= width || gid.y >= height) {
    return;
  }

  let sample_index = params.frame0.z;
  let max_bounces = min(8u, params.frame0.w);
  let light_count = min(16u, params.frame1.w);
  let mat_count = max(1u, params.frame2.x);
  let inv_scale = 1.0 / max(1.0, params.scene_info.x);
  let idx = gid.y * width + gid.x;

  let full_x = params.tile_info.x + gid.x;
  let full_y = params.tile_info.y + gid.y;
  let full_w = max(1u, params.tile_info.z);
  let full_h = max(1u, params.tile_info.w);

  let base_hash = pcg_hash(full_x * 1973u + full_y * 9277u + 911u);
  var rng = pcg_hash(base_hash ^ ((sample_index + 1u) * 26699u));

  // Adaptive convergence early-out: skip tracing converged pixels on 3 of 4 frames
  if (sample_index >= 16u && ((sample_index + base_hash) & 3u) != 0u) {
    let prev_a = accum[idx];
    let prev_l = dot(sanitize_vec3(prev_a.xyz), vec3<f32>(0.2126, 0.7152, 0.0722));
    let prev_m2 = select(prev_l * prev_l, clamp(prev_a.w, 0.0, 1024.0), is_finite_f32(prev_a.w));
    let prev_var = max(0.0, prev_m2 - prev_l * prev_l);
    let rel_se = sqrt(prev_var / max(1.0, f32(sample_index))) / max(0.08, prev_l);
    if (rel_se < 0.012) {
      return;
    }
  }

  // Independent per-pixel Cranley-Patterson shifts for stratified R2 sequences (bounce 0)
  let h1 = pcg_hash(base_hash ^ 0x9e3779b9u);
  let h2 = pcg_hash(base_hash ^ 0x85ebca6bu);
  let h3 = pcg_hash(base_hash ^ 0xc2b2ae35u);
  let s_idx = f32(sample_index + 1u);
  let r2_jit = fract(vec2<f32>(0.7548776662, 0.5698402909) * s_idx + vec2<f32>(f32(base_hash & 0xffffu), f32(base_hash >> 16u)) / 65536.0);
  let r2_sun = fract(vec2<f32>(0.6180339887, 0.3247179572) * s_idx + vec2<f32>(f32(h1 & 0xffffu), f32(h1 >> 16u)) / 65536.0);
  let r2_brdf = fract(vec2<f32>(0.8191725134, 0.6710436067) * s_idx + vec2<f32>(f32(h2 & 0xffffu), f32(h2 >> 16u)) / 65536.0);
  let r2_area = fract(vec2<f32>(0.8566748839, 0.7338918566) * s_idx + vec2<f32>(f32(h3 & 0xffffu), f32(h3 >> 16u)) / 65536.0);

  let jx = r2_jit.x - 0.5;
  let jy = r2_jit.y - 0.5;
  // Top-down pixel row mapping matches HTML <canvas> ImageData with zero vertical flip.
  let ndc_x = 2.0 * (f32(full_x) + 0.5 + jx) / f32(full_w) - 1.0;
  let ndc_y = 1.0 - 2.0 * (f32(full_y) + 0.5 + jy) / f32(full_h);

  let cam_pos = params.cam_pos_ortho.xyz;
  let cam_right = params.cam_right_fov_tan.xyz;
  let cam_up = params.cam_up_aspect.xyz;
  let cam_fwd = params.cam_fwd_ortho_hw.xyz;

  var ro = cam_pos;
  var rd = normalize(cam_fwd);
  if (params.cam_pos_ortho.w > 0.5) {
    ro = cam_pos + cam_right * (ndc_x * params.cam_fwd_ortho_hw.w) + cam_up * (ndc_y * params.sun_dir_ortho_hh.w);
    rd = normalize(cam_fwd);
  } else {
    let fov_tan = params.cam_right_fov_tan.w;
    let aspect = params.cam_up_aspect.w;
    rd = normalize(cam_fwd + cam_right * (ndc_x * fov_tan * aspect) + cam_up * (ndc_y * fov_tan));
    let aperture = params.scene_info.y;
    let focus_dist = params.scene_info.z;
    if (aperture > 1e-6 && focus_dist > 1e-4) {
      let fwd_dot = max(1e-4, dot(rd, cam_fwd));
      let focus_pt = ro + rd * (focus_dist / fwd_dot);
      let lr = sqrt(rand01(&rng)) * aperture;
      let lphi = 6.2831853 * rand01(&rng);
      ro = ro + cam_right * (lr * cos(lphi)) + cam_up * (lr * sin(lphi));
      rd = normalize(focus_pt - ro);
    }
  }

  let sun_dir = params.sun_dir_ortho_hh.xyz;
  let sun_col = params.sun_col_intensity.xyz;
  let sun_int = params.sun_col_intensity.w;
  let sun_ang_rad = max(0.005, params.sky_zenith_sun_rad.w);

  var direct_rad = vec3<f32>(0.0);
  var indirect_rad = vec3<f32>(0.0);
  var primary_albedo = vec3<f32>(1.0);
  var primary_normal = vec3<f32>(0.0, 0.0, 1.0);
  var primary_depth = 1e4;
  var primary_hit = 0.0;

  let cam_ro = ro;
  let cam_rd = rd;
  var has_refl_branch = false;
  var refl_ro = vec3<f32>(0.0);
  var refl_rd = vec3<f32>(0.0);
  var refl_thr = vec3<f32>(0.0);
  var refl_rough = 0.0;

  for (var branch: u32 = 0u; branch < 2u; branch = branch + 1u) {
    if (branch == 1u && !has_refl_branch) {
      break;
    }
    var throughput = select(refl_thr, vec3<f32>(1.0), branch == 0u);
    ro = select(refl_ro, cam_ro, branch == 0u);
    rd = select(refl_rd, cam_rd, branch == 0u);
    var last_bounce_spec = branch == 0u;
    var last_diffuse_pdf = 0.0;
    var is_first_opaque = true;
    var path_max_rough = select(refl_rough, 0.0, branch == 0u);

    for (var bounce: u32 = 0u; bounce <= 8u; bounce = bounce + 1u) {
      if (bounce > max_bounces) {
        break;
      }

      let hit = trace_closest(ro, rd, 1e-4, 1e20);
      if (!hit.hit) {
        var sky_col = throughput * sample_sky(rd, (branch == 0u && bounce == 0u) || last_bounce_spec);
        if (params.env_cdf_info.z != 0u && params.env_info.z != 0u && !last_bounce_spec && last_diffuse_pdf > 0.0) {
          let env_pdf_miss = env_cdf_pdf_for_dir(rd);
          let p2 = last_diffuse_pdf * last_diffuse_pdf;
          let e2 = env_pdf_miss * env_pdf_miss;
          sky_col = sky_col * (p2 / max(1e-8, p2 + e2));
        }
        if (branch == 0u && bounce == 0u) {
          direct_rad = direct_rad + sky_col;
          primary_albedo = vec3<f32>(1.0);
          primary_normal = -rd;
          primary_depth = 1e4;
          primary_hit = 0.0;
        } else if (is_first_opaque) {
          direct_rad = direct_rad + sky_col;
        } else {
          indirect_rad = indirect_rad + sky_col;
        }
        break;
      }

    let ti = hit.tri_idx;
    let i0 = indices[ti * 3u];
    let i1 = indices[ti * 3u + 1u];
    let i2 = indices[ti * 3u + 2u];
    let bu = hit.bary.x;
    let bv = hit.bary.y;
    let bw = 1.0 - bu - bv;

    let va0 = vattrs[i0];
    let va1 = vattrs[i1];
    let va2 = vattrs[i2];

    var n = va0.normal_pad.xyz * bw + va1.normal_pad.xyz * bu + va2.normal_pad.xyz * bv;
    let n_len = length(n);
    n = select(vec3<f32>(0.0, 0.0, 1.0), n / max(1e-6, n_len), n_len > 1e-6);
    let front_face = dot(n, rd) < 0.0;
    if (!front_face) {
      n = -n;
    }

    let vcol = va0.color_pad.xyz * bw + va1.color_pad.xyz * bu + va2.color_pad.xyz * bv;
    let hit_uv = vec2<f32>(va0.normal_pad.w, va0.color_pad.w) * bw
      + vec2<f32>(va1.normal_pad.w, va1.color_pad.w) * bu
      + vec2<f32>(va2.normal_pad.w, va2.color_pad.w) * bv;
    let mat_idx = min(tri_mats[ti], mat_count - 1u);
    let mat = materials[mat_idx];

    let albedo_tex_idx = i32(select(-1.0, mat.tex_info.x + 0.5, mat.tex_info.x > -0.5));
    let rough_tex_idx = i32(select(-1.0, mat.tex_info.y + 0.5, mat.tex_info.y > -0.5));
    let bump_tex_idx = i32(select(-1.0, mat.tex_info.z + 0.5, mat.tex_info.z > -0.5));
    let clearcoat = clamp(mat.coat_info.x, 0.0, 1.0);
    let cc_rough = clamp(mat.coat_info.y, 0.04, 1.0);
    let emissive_tex_idx = i32(select(-1.0, mat.coat_info.z + 0.5, mat.coat_info.z > -0.5));
    let ao_tex_idx = i32(select(-1.0, mat.coat_info.w + 0.5, mat.coat_info.w > -0.5));

    var albedo = max(vec3<f32>(0.0), mat.albedo_roughness.xyz * vcol);
    if (albedo_tex_idx >= 0) {
      let tex_col = sample_atlas_bilinear(albedo_tex_idx, hit_uv, mat.uv_xform);
      albedo = albedo * pow(max(tex_col, vec3<f32>(0.0)), vec3<f32>(2.2));
    }
    if (ao_tex_idx >= 0) {
      let ao_val = sample_atlas_bilinear(ao_tex_idx, hit_uv, mat.uv_xform).x;
      albedo = albedo * mix(1.0, ao_val, 0.85);
    }
    var roughness = clamp(mat.albedo_roughness.w, 0.04, 1.0);
    if (rough_tex_idx >= 0) {
      let rs = sample_atlas_bilinear(rough_tex_idx, hit_uv, mat.uv_xform);
      roughness = clamp(roughness * rs.y, 0.04, 1.0);
    }
    if (bump_tex_idx >= 0 && params.atlas_info.x > 1u) {
      let du = 1.0 / max(8.0, f32(params.atlas_info.x));
      let h0 = sample_atlas_bilinear(bump_tex_idx, hit_uv, mat.uv_xform).x;
      let hu = sample_atlas_bilinear(bump_tex_idx, hit_uv + vec2<f32>(du, 0.0), mat.uv_xform).x;
      let hv = sample_atlas_bilinear(bump_tex_idx, hit_uv + vec2<f32>(0.0, du), mat.uv_xform).x;
      let helper = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(n.z) < 0.999);
      let tangent = normalize(cross(helper, n));
      let bitangent = cross(n, tangent);
      n = normalize(n + tangent * ((h0 - hu) * 0.7) + bitangent * ((h0 - hv) * 0.7));
    }
    var emissive = max(vec3<f32>(0.0), mat.emissive_metalness.xyz);
    if (emissive_tex_idx >= 0) {
      let em_tex = pow(max(sample_atlas_bilinear(emissive_tex_idx, hit_uv, mat.uv_xform), vec3<f32>(0.0)), vec3<f32>(2.2));
      if (emissive.x + emissive.y + emissive.z < 1e-4) {
        emissive = em_tex;
      } else {
        emissive = emissive * em_tex;
      }
    }
    let metalness = clamp(mat.emissive_metalness.w, 0.0, 1.0);
    let transmission = clamp(mat.trans_ior_opacity_pad.x, 0.0, 1.0);
    let ior = max(1.01, mat.trans_ior_opacity_pad.y);
    let eff_roughness = select(roughness, max(roughness, path_max_rough * 0.65), bounce > 0u || branch == 1u);
    let alpha = max(0.002, eff_roughness * eff_roughness);

    if (branch == 0u && bounce == 0u) {
      let clamped_alb = clamp(albedo, vec3<f32>(0.0), vec3<f32>(1.0));
      primary_albedo = select(clamped_alb, mix(vec3<f32>(1.0), clamped_alb, 0.25), transmission > 0.05);
      primary_normal = n;
      primary_depth = clamp(hit.t * inv_scale, 0.0, 1e4);
      primary_hit = 1.0;
      direct_rad = direct_rad + throughput * emissive;
    } else if (is_first_opaque) {
      direct_rad = direct_rad + throughput * emissive;
    } else {
      indirect_rad = indirect_rad + throughput * emissive;
    }

    let hp = ro + rd * hit.t;
    let view_dir = -rd;
    let eps = max(1e-3, hit.t * 1e-4);

    // Thin-walled architectural glass / water with deterministic primary Fresnel split & back-face pass-through
    if (transmission > 0.05) {
      if (!front_face) {
        ro = hp + rd * max(1e-3, hit.t * 1e-5);
        continue;
      }
      let cos_i = clamp(dot(n, view_dir), 0.0, 1.0);
      let f0_s_base = (ior - 1.0) / (ior + 1.0);
      let f0_s = f0_s_base * f0_s_base;
      let fresnel = f0_s + (1.0 - f0_s) * pow(1.0 - cos_i, 5.0);
      if (branch == 0u && bounce == 0u) {
        let sun_jit_g = sample_sun_disk(sun_dir, sun_ang_rad, r2_sun.x, r2_sun.y);
        let ndotl_g = max(dot(n, sun_jit_g), 0.0);
        if (ndotl_g > 0.0 && sun_int > 0.0) {
          let sh_g = trace_shadow_transmittance(hp + n * eps, sun_jit_g, eps, 1e20);
          if (max(sh_g.x, max(sh_g.y, sh_g.z)) > 0.001) {
            let h_g = normalize(view_dir + sun_jit_g);
            let ndoth_g = max(dot(n, h_g), 0.0);
            let ndotv_g = max(dot(n, view_dir), 1e-4);
            let d_g = distribution_ggx(ndoth_g, alpha);
            let v_g = visibility_smith_ggx(ndotv_g, ndotl_g, alpha);
            direct_rad = direct_rad + throughput * vec3<f32>(fresnel * d_g * v_g * ndotl_g) * sun_col * sh_g * (sun_int * PI);
          }
        }
        has_refl_branch = true;
        let h_r = sample_ggx_vndf(n, view_dir, alpha, r2_brdf.x, r2_brdf.y);
        var wi_r = reflect(-view_dir, h_r);
        if (dot(n, wi_r) <= 0.0) {
          wi_r = reflect(-view_dir, n);
        }
        refl_ro = hp + n * eps;
        refl_rd = normalize(wi_r);
        refl_thr = throughput * fresnel;
        refl_rough = eff_roughness;
        var jittered = rd;
        if (eff_roughness > 0.08) {
          jittered = normalize(rd + (cosine_hemisphere(rd, &rng) - rd) * (alpha * 0.5));
        }
        rd = jittered;
        ro = hp - n * eps;
        throughput = throughput * (1.0 - fresnel) * mix(vec3<f32>(1.0), albedo, 0.45);
        last_bounce_spec = false;
        continue;
      }
      if (rand01(&rng) < fresnel) {
        let vu1 = rand01(&rng);
        let vu2 = rand01(&rng);
        let h = sample_ggx_vndf(n, view_dir, alpha, vu1, vu2);
        var wi = reflect(-view_dir, h);
        if (dot(n, wi) <= 0.0) {
          wi = reflect(-view_dir, n);
        }
        rd = normalize(wi);
        ro = hp + n * eps;
        path_max_rough = max(path_max_rough, eff_roughness);
      } else {
        var jittered = rd;
        if (eff_roughness > 0.08) {
          jittered = normalize(rd + (cosine_hemisphere(rd, &rng) - rd) * (alpha * 0.5));
        }
        rd = jittered;
        ro = hp - n * eps;
        throughput = throughput * mix(vec3<f32>(1.0), albedo, 0.45);
      }
      last_bounce_spec = true;
      continue;
    }

    let use_stratified = is_first_opaque;
    is_first_opaque = false;

    // Unbiased 2D HDRI CDF importance sampling NEE (with MIS) when an HDRI is active;
    // otherwise fall back to soft polar sun disk NEE.
    if (params.env_cdf_info.z != 0u && params.env_info.z != 0u && params.sky_horizon_ibl.w > 0.0) {
      let eu1 = select(rand01(&rng), r2_sun.x, use_stratified);
      let eu2 = select(rand01(&rng), r2_sun.y, use_stratified);
      let es = sample_env_cdf(eu1, eu2);
      let ndotl_e = dot(n, es.dir);
      if (ndotl_e > 0.0 && es.pdf > 1e-5) {
        let sh_trans_e = trace_shadow_transmittance(hp + n * eps, es.dir, eps, 1e20);
        if (max(sh_trans_e.x, max(sh_trans_e.y, sh_trans_e.z)) > 0.001) {
          let brdf_e = eval_direct_brdf(n, view_dir, es.dir, albedo, eff_roughness, metalness, clearcoat, cc_rough);
          let f0_e = mix(vec3<f32>(0.04), albedo, metalness);
          let f_luma_e = dot(fresnel_schlick(max(dot(n, view_dir), 1e-4), f0_e), vec3<f32>(0.2126, 0.7152, 0.0722));
          let p_spec_e = clamp(mix(f_luma_e, 1.0, metalness), 0.08, 0.95);
          let brdf_pdf_e = max(1e-5, (1.0 - p_spec_e) * ndotl_e * INV_PI);
          let e2 = es.pdf * es.pdf;
          let mis_w = e2 / max(1e-8, e2 + brdf_pdf_e * brdf_pdf_e);
          let env_rad = sanitize_vec3(sample_env_map_bilinear(es.dir)) * max(0.0, params.sky_horizon_ibl.w);
          let contrib_e = throughput * brdf_e * env_rad * sh_trans_e * (mis_w / es.pdf);
          if (use_stratified) {
            direct_rad = direct_rad + contrib_e;
          } else {
            indirect_rad = indirect_rad + contrib_e;
          }
        }
      }
    } else {
      let su1 = select(rand01(&rng), r2_sun.x, use_stratified);
      let su2 = select(rand01(&rng), r2_sun.y, use_stratified);
      let sun_jit = sample_sun_disk(sun_dir, sun_ang_rad, su1, su2);
      if (dot(n, sun_jit) > 0.0 && sun_int > 0.0) {
        let sh_trans = trace_shadow_transmittance(hp + n * eps, sun_jit, eps, 1e20);
        if (max(sh_trans.x, max(sh_trans.y, sh_trans.z)) > 0.001) {
          let brdf = eval_direct_brdf(n, view_dir, sun_jit, albedo, eff_roughness, metalness, clearcoat, cc_rough);
          let contrib = throughput * brdf * sun_col * sh_trans * (sun_int * PI);
          if (use_stratified) {
            direct_rad = direct_rad + contrib;
          } else {
            indirect_rad = indirect_rad + contrib;
          }
        }
      }
    }

    // Local point/spot/area lights NEE (up to 16) with full GGX + Lambertian BRDF
    for (var li: u32 = 0u; li < light_count; li = li + 1u) {
      let lt = lights[li];
      var light_pos = lt.pos_kind.xyz;
      if (lt.pos_kind.w > 1.5) {
        let au1 = select(rand01(&rng), fract(r2_area.x + f32(li) * 0.381966), use_stratified);
        let au2 = select(rand01(&rng), fract(r2_area.y + f32(li) * 0.618034), use_stratified);
        let su = au1 * 2.0 - 1.0;
        let sv = au2 * 2.0 - 1.0;
        light_pos = light_pos + lt.half_u_pad.xyz * su + lt.half_v_pad.xyz * sv;
      }
      let to_l = light_pos - hp;
      let d2 = max(1e-2, dot(to_l, to_l));
      let d = sqrt(d2);
      let l_dir = to_l / d;
      if (dot(n, l_dir) <= 0.0) {
        continue;
      }
      var spot_att = 1.0;
      if (lt.pos_kind.w > 1.5) {
        let cos_light = dot(-l_dir, lt.dir_radius.xyz);
        if (cos_light <= 0.001) {
          continue;
        }
        spot_att = cos_light;
      } else if (lt.pos_kind.w > 0.5) {
        let c = dot(-l_dir, lt.dir_radius.xyz);
        let c_out = lt.cone_pad.x;
        if (c < c_out) {
          continue;
        }
        spot_att = clamp((c - c_out) / max(1e-4, lt.cone_pad.y - c_out), 0.0, 1.0);
      }
      let sh_trans_l = trace_shadow_transmittance(hp + n * eps, l_dir, eps, max(eps, d - eps));
      if (max(sh_trans_l.x, max(sh_trans_l.y, sh_trans_l.z)) > 0.001) {
        let brdf_l = eval_direct_brdf(n, view_dir, l_dir, albedo, eff_roughness, metalness, clearcoat, cc_rough);
        let att = (lt.color_intensity.w * spot_att * PI) / (1.0 + d2 * 0.01);
        let contrib_l = throughput * brdf_l * lt.color_intensity.xyz * sh_trans_l * att;
        if (use_stratified) {
          direct_rad = direct_rad + contrib_l;
        } else {
          indirect_rad = indirect_rad + contrib_l;
        }
      }
    }

    // Importance-sampled Clearcoat / GGX VNDF specular vs Fresnel-weighted Lambertian diffuse bounce
    let ndotv = max(dot(n, view_dir), 1e-4);
    let fc_view = select(0.0, clearcoat * fresnel_schlick(ndotv, vec3<f32>(0.04)).x, clearcoat > 0.001);
    let p_coat = fc_view * 0.5;
    if (p_coat > 0.001 && rand01(&rng) < p_coat) {
      let cc_alpha = max(0.002, cc_rough * cc_rough);
      let vu1 = select(rand01(&rng), r2_brdf.x, use_stratified);
      let vu2 = select(rand01(&rng), r2_brdf.y, use_stratified);
      let h_c = sample_ggx_vndf(n, view_dir, cc_alpha, vu1, vu2);
      let wi_c = reflect(-view_dir, h_c);
      let ndotl_c = dot(n, wi_c);
      if (ndotl_c <= 0.0) {
        break;
      }
      let vdoth_c = max(dot(view_dir, h_c), 1e-4);
      let fc_h = clearcoat * fresnel_schlick(vdoth_c, vec3<f32>(0.04)).x;
      let a2c = cc_alpha * cc_alpha;
      let svc = sqrt(ndotv * ndotv * (1.0 - a2c) + a2c);
      let slc = sqrt(ndotl_c * ndotl_c * (1.0 - a2c) + a2c);
      let g2c = (ndotl_c * (ndotv + svc)) / max(1e-5, ndotl_c * svc + ndotv * slc);
      throughput = throughput * vec3<f32>(min((fc_h * g2c) / max(0.05, p_coat), 4.0));
      rd = normalize(wi_c);
      last_bounce_spec = true;
      path_max_rough = max(path_max_rough, cc_rough);
    } else {
      if (p_coat > 0.001) {
        throughput = throughput * ((1.0 - fc_view) / max(0.05, 1.0 - p_coat));
      }
      let f0 = mix(vec3<f32>(0.04), albedo, metalness);
      let f_view = fresnel_schlick(ndotv, f0);
      let f_luma = dot(f_view, vec3<f32>(0.2126, 0.7152, 0.0722));
      let p_spec = clamp(mix(f_luma, 1.0, metalness), 0.08, 0.95);

      if (rand01(&rng) < p_spec) {
        let vu1 = select(rand01(&rng), r2_brdf.x, use_stratified);
        let vu2 = select(rand01(&rng), r2_brdf.y, use_stratified);
        let h = sample_ggx_vndf(n, view_dir, alpha, vu1, vu2);
        let wi = reflect(-view_dir, h);
        let ndotl = dot(n, wi);
        if (ndotl <= 0.0) {
          break;
        }
        let vdoth = max(dot(view_dir, h), 1e-4);
        let f = fresnel_schlick(vdoth, f0);
        let a2 = alpha * alpha;
        let sv = sqrt(ndotv * ndotv * (1.0 - a2) + a2);
        let sl = sqrt(ndotl * ndotl * (1.0 - a2) + a2);
        let g2_over_g1 = (ndotl * (ndotv + sv)) / max(1e-5, ndotl * sv + ndotv * sl);
        let weight = f * (g2_over_g1 / max(0.05, p_spec));
        throughput = throughput * min(weight, vec3<f32>(4.0));
        rd = normalize(wi);
        last_bounce_spec = true;
        path_max_rough = max(path_max_rough, eff_roughness);
      } else {
        let du1 = select(rand01(&rng), r2_brdf.x, use_stratified);
        let du2 = select(rand01(&rng), r2_brdf.y, use_stratified);
        let dr = sqrt(du1);
        let dphi = 6.2831853 * du2;
        rd = sample_onb(n, vec3<f32>(dr * cos(dphi), dr * sin(dphi), sqrt(max(0.0, 1.0 - du1))));
        let kd = (vec3<f32>(1.0) - f_view) * (1.0 - metalness);
        throughput = throughput * (kd * albedo) / max(0.05, 1.0 - p_spec);
        last_bounce_spec = false;
        last_diffuse_pdf = max(1e-5, (1.0 - p_spec) * max(0.0, dot(n, rd)) * INV_PI);
        path_max_rough = max(path_max_rough, 0.65);
      }
    }
    ro = hp + n * eps;

    if (bounce >= 2u) {
      let p = clamp(max(throughput.x, max(throughput.y, throughput.z)), 0.05, 0.95);
      if (rand01(&rng) > p) {
        break;
      }
      throughput = throughput / p;
    }
  }
  }

  let safe_direct = clamp(sanitize_vec3(direct_rad), vec3<f32>(0.0), vec3<f32>(32.0));
  let safe_indirect = clamp(sanitize_vec3(indirect_rad), vec3<f32>(0.0), vec3<f32>(8.0));
  let safe_rad = safe_direct + safe_indirect;
  let safe_depth = select(1e4, clamp(primary_depth, 0.0, 1e4), is_finite_f32(primary_depth));
  let luma = dot(safe_rad, vec3<f32>(0.2126, 0.7152, 0.0722));
  let luma2 = min(1024.0, luma * luma);

  if (sample_index == 0u) {
    accum[idx] = vec4<f32>(safe_rad, luma2);
    g_albedo[idx] = vec4<f32>(clamp(sanitize_vec3(primary_albedo), vec3<f32>(0.0), vec3<f32>(1.0)), primary_hit);
    g_norm_depth[idx] = vec4<f32>(sanitize_vec3(primary_normal), safe_depth);
  } else {
    let w = 1.0 / f32(sample_index + 1u);
    let prev = accum[idx];
    let prev_rgb = sanitize_vec3(prev.xyz);
    let prev_m2 = select(luma2, clamp(prev.w, 0.0, 1024.0), is_finite_f32(prev.w));
    accum[idx] = vec4<f32>(mix(prev_rgb, safe_rad, w), mix(prev_m2, luma2, w));
    if (sample_index < 4u) {
      let pa_full = g_albedo[idx];
      let pa = sanitize_vec3(pa_full.xyz);
      g_albedo[idx] = vec4<f32>(
        mix(pa, clamp(sanitize_vec3(primary_albedo), vec3<f32>(0.0), vec3<f32>(1.0)), w),
        max(pa_full.w, primary_hit),
      );
      let pn = g_norm_depth[idx];
      let pn_d = select(safe_depth, clamp(pn.w, 0.0, 1e4), is_finite_f32(pn.w));
      let pn_n = mix(sanitize_vec3(pn.xyz), sanitize_vec3(primary_normal), w);
      let pn_len = length(pn_n);
      let norm_out = select(sanitize_vec3(primary_normal), pn_n / pn_len, pn_len > 1e-4);
      g_norm_depth[idx] = vec4<f32>(norm_out, mix(pn_d, safe_depth, w));
    }
  }
}
