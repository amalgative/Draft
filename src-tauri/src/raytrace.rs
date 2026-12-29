use base64::Engine as _;
use bytemuck::{Pod, Zeroable};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, OnceLock};
use wgpu::util::DeviceExt;

const SHADER_PATHTRACE_WGSL: &str = include_str!("raytrace_shader.wgsl");

const SHADER_POST_WGSL: &str = r#"
struct RtUniforms {
  cam_pos_ortho: vec4<f32>,
  cam_right_fov_tan: vec4<f32>,
  cam_up_aspect: vec4<f32>,
  cam_fwd_ortho_hw: vec4<f32>,
  sun_dir_ortho_hh: vec4<f32>,
  sun_col_intensity: vec4<f32>,
  sky_zenith_sun_rad: vec4<f32>,
  sky_horizon_ibl: vec4<f32>,
  ground_exposure: vec4<f32>,
  clip_plane: vec4<f32>,
  frame0: vec4<u32>,
  frame1: vec4<u32>,
  frame2: vec4<u32>,
  atlas_info: vec4<u32>,
  scene_info: vec4<f32>,
  tile_info: vec4<u32>,
}

@group(0) @binding(0) var<uniform> params: RtUniforms;
@group(0) @binding(1) var<storage, read> src_hdr: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> g_albedo: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> g_norm_depth: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> dst_hdr: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> out_rgba: array<u32>;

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

fn kernel_weight(ox: i32, oy: i32) -> f32 {
  let ax = abs(ox);
  let ay = abs(oy);
  var wx = 0.0625;
  if (ax == 0) { wx = 0.375; }
  else if (ax == 1) { wx = 0.25; }
  var wy = 0.0625;
  if (ay == 0) { wy = 0.375; }
  else if (ay == 1) { wy = 0.25; }
  return wx * wy;
}

@compute @workgroup_size(8, 8, 1)
fn cs_denoise_step(@builtin(global_invocation_id) gid: vec3<u32>) {
  let width = i32(params.frame0.x);
  let height = i32(params.frame0.y);
  let px = i32(gid.x);
  let py = i32(gid.y);
  if (px >= width || py >= height) {
    return;
  }

  let step_sz = max(1i, i32(params.frame2.y));
  let sample_count = max(1u, params.frame2.z);
  let c_idx = u32(py * width + px);

  let c_sample = src_hdr[c_idx];
  let c_col = max(vec3<f32>(0.0), sanitize_vec3(c_sample.xyz));
  let c_alb_full = g_albedo[c_idx];
  let c_alb = clamp(sanitize_vec3(c_alb_full.xyz), vec3<f32>(0.0), vec3<f32>(1.0));
  let c_nd = g_norm_depth[c_idx];
  let c_n = sanitize_vec3(c_nd.xyz);
  let c_d = select(1e4, clamp(c_nd.w, 0.0, 1e4), is_finite_f32(c_nd.w));

  // Keep sky pixels 100% crisp (never blur sky into geometry silhouettes)
  if (c_alb_full.w < 0.5) {
    dst_hdr[c_idx] = vec4<f32>(c_col, 0.0);
    return;
  }

  let safe_alb = max(c_alb, vec3<f32>(0.05));
  let c_irr = c_col / safe_alb;
  let c_luma = dot(c_col, vec3<f32>(0.2126, 0.7152, 0.0722));
  let f_samples = f32(sample_count);
  var c_var = select(max(0.0, c_sample.w), max(0.0, c_sample.w - c_luma * c_luma), step_sz == 1i);
  if (step_sz == 1i && sample_count <= 1u) {
    c_var = max(c_var, 0.25 * (c_luma * c_luma + 0.05));
  }
  if (!is_finite_f32(c_var)) {
    c_var = 0.0;
  }

  let sigma_c = clamp(
    0.16 + 2.2 * sqrt(c_var / f_samples) / max(0.08, c_luma) + 0.55 / sqrt(f_samples),
    0.16,
    2.5,
  );
  let sigma_n = 0.18;
  let sigma_d = max(0.015, c_d * 0.06);
  let inv_c2 = 1.0 / (2.0 * sigma_c * sigma_c);
  let inv_n2 = 1.0 / (2.0 * sigma_n * sigma_n);
  let inv_d2 = 1.0 / (2.0 * sigma_d * sigma_d);

  var sum = vec3<f32>(0.0);
  var var_sum = 0.0;
  var w_sum = 0.0;

  for (var oy: i32 = -2; oy <= 2; oy = oy + 1) {
    for (var ox: i32 = -2; ox <= 2; ox = ox + 1) {
      let sx = clamp(px + ox * step_sz, 0, width - 1);
      let sy = clamp(py + oy * step_sz, 0, height - 1);
      let n_idx = u32(sy * width + sx);

      let nb_alb_full = g_albedo[n_idx];
      if (nb_alb_full.w < 0.5) {
        continue;
      }
      let nb_s = src_hdr[n_idx];
      let nb_col = max(vec3<f32>(0.0), sanitize_vec3(nb_s.xyz));
      let nb_alb = clamp(sanitize_vec3(nb_alb_full.xyz), vec3<f32>(0.0), vec3<f32>(1.0));
      let nb_safe_alb = max(nb_alb, vec3<f32>(0.05));
      let nb_irr = nb_col / nb_safe_alb;
      let nb_luma = dot(nb_col, vec3<f32>(0.2126, 0.7152, 0.0722));
      var nb_var = select(max(0.0, nb_s.w), max(0.0, nb_s.w - nb_luma * nb_luma), step_sz == 1i);
      if (!is_finite_f32(nb_var)) {
        nb_var = 0.0;
      }
      let nb_nd = g_norm_depth[n_idx];
      let nb_n = sanitize_vec3(nb_nd.xyz);
      let nb_d = select(1e4, clamp(nb_nd.w, 0.0, 1e4), is_finite_f32(nb_nd.w));

      let dc = nb_irr - c_irr;
      let da = nb_alb - c_alb;
      let dn = nb_n - c_n;
      let dd = nb_d - c_d;

      let wc = exp(-min(40.0, dot(dc, dc) * inv_c2));
      let wa = exp(-min(40.0, dot(da, da) * 20.0));
      let wn = exp(-min(40.0, dot(dn, dn) * inv_n2));
      let wd = exp(-min(40.0, (dd * dd) * inv_d2));

      let w = kernel_weight(ox, oy) * wc * wa * wn * wd;
      sum = sum + nb_irr * w;
      var_sum = var_sum + nb_var * w * w;
      w_sum = w_sum + w;
    }
  }

  let out_irr = select(c_irr, sum / w_sum, w_sum > 1e-5);
  let out_var = clamp(var_sum / max(1e-6, w_sum * w_sum), 0.0, 64.0);
  dst_hdr[c_idx] = vec4<f32>(out_irr * safe_alb, out_var);
}

fn tone_map(x_in: vec3<f32>, mode: u32) -> vec3<f32> {
  let x = max(sanitize_vec3(x_in), vec3<f32>(0.0));
  if (mode == 0u) {
    return clamp(x, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  if (mode == 2u) {
    // Khronos Neutral tone mapping
    let start_compression = 0.8 - 0.04;
    let desaturation = 0.15;
    let peak_min = min(x.x, min(x.y, x.z));
    let offset = select(0.04, peak_min - 6.25 * peak_min * peak_min, peak_min < 0.08);
    var color = x - vec3<f32>(offset);
    let peak = max(color.x, max(color.y, color.z));
    if (peak < start_compression) {
      return clamp(color, vec3<f32>(0.0), vec3<f32>(1.0));
    }
    let d = 1.0 - start_compression;
    let new_peak = 1.0 - d * d / (peak + d - start_compression);
    color = color * (new_peak / max(1e-5, peak));
    let g = 1.0 - 1.0 / (desaturation * (peak - new_peak) + 1.0);
    return clamp(mix(color, vec3<f32>(new_peak), g), vec3<f32>(0.0), vec3<f32>(1.0));
  }
  // ACES Filmic
  return clamp(
    (x * (2.51 * x + vec3<f32>(0.03))) / (x * (2.43 * x + vec3<f32>(0.59)) + vec3<f32>(0.14)),
    vec3<f32>(0.0),
    vec3<f32>(1.0),
  );
}

fn linear_to_srgb(c: vec3<f32>) -> vec3<f32> {
  let clamped = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
  let lo = clamped * 12.92;
  let hi = 1.055 * pow(clamped, vec3<f32>(1.0 / 2.4)) - vec3<f32>(0.055);
  return mix(lo, hi, step(vec3<f32>(0.0031308), clamped));
}

@compute @workgroup_size(8, 8, 1)
fn cs_tonemap(@builtin(global_invocation_id) gid: vec3<u32>) {
  let width = params.frame0.x;
  let height = params.frame0.y;
  if (gid.x >= width || gid.y >= height) {
    return;
  }
  let idx = gid.y * width + gid.x;
  let exposure = max(0.05, params.ground_exposure.w);
  let mode = params.frame1.x;
  let srgb = linear_to_srgb(tone_map(src_hdr[idx].xyz * exposure, mode));
  let r = u32(clamp(round(srgb.x * 255.0), 0.0, 255.0));
  let g = u32(clamp(round(srgb.y * 255.0), 0.0, 255.0));
  let b = u32(clamp(round(srgb.z * 255.0), 0.0, 255.0));
  out_rgba[idx] = r | (g << 8u) | (b << 16u) | (255u << 24u);
}
"#;

const MAX_LIGHTS: usize = 16;

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct RtUniforms {
    cam_pos_ortho: [f32; 4],
    cam_right_fov_tan: [f32; 4],
    cam_up_aspect: [f32; 4],
    cam_fwd_ortho_hw: [f32; 4],
    sun_dir_ortho_hh: [f32; 4],
    sun_col_intensity: [f32; 4],
    sky_zenith_sun_rad: [f32; 4],
    sky_horizon_ibl: [f32; 4],
    ground_exposure: [f32; 4],
    clip_plane: [f32; 4],
    frame0: [u32; 4],
    frame1: [u32; 4],
    frame2: [u32; 4],
    atlas_info: [u32; 4],
    scene_info: [f32; 4],
    tile_info: [u32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct GpuVertexAttr {
    normal_pad: [f32; 4],
    color_pad: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct GpuMaterial {
    albedo_roughness: [f32; 4],
    emissive_metalness: [f32; 4],
    trans_ior_opacity_pad: [f32; 4],
    tex_info: [f32; 4],
    uv_xform: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct GpuLight {
    pos_kind: [f32; 4],
    dir_radius: [f32; 4],
    color_intensity: [f32; 4],
    cone_pad: [f32; 4],
    half_u_pad: [f32; 4],
    half_v_pad: [f32; 4],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtCapabilities {
    pub backend: String,
    pub adapter_name: String,
    pub hardware_rt: bool,
    pub vendor: String,
    pub denoiser: String,
}

fn default_neg_one() -> i32 {
    -1
}

fn default_uv_repeat() -> [f32; 2] {
    [1.0, 1.0]
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtTextureAtlasPayload {
    pub width: u32,
    pub height: u32,
    pub tile_size: u32,
    pub cols: u32,
    pub rows: u32,
    pub tile_count: u32,
    pub rgba_b64: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtMaterialPayload {
    pub albedo: [f32; 3],
    pub roughness: f32,
    pub metalness: f32,
    pub emissive: [f32; 3],
    pub transmission: f32,
    pub ior: f32,
    pub opacity: f32,
    #[serde(default = "default_neg_one")]
    pub albedo_tex_index: i32,
    #[serde(default = "default_neg_one")]
    pub roughness_tex_index: i32,
    #[serde(default = "default_neg_one")]
    pub bump_tex_index: i32,
    #[serde(default = "default_uv_repeat")]
    pub uv_repeat: [f32; 2],
    #[serde(default)]
    pub uv_offset: [f32; 2],
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtLightPayload {
    pub kind: String,
    pub position: [f32; 3],
    pub direction: [f32; 3],
    pub color: [f32; 3],
    pub intensity: f32,
    pub radius: f32,
    pub cos_outer: f32,
    pub cos_inner: f32,
    #[serde(default)]
    pub half_u: [f32; 3],
    #[serde(default)]
    pub half_v: [f32; 3],
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtCameraPayload {
    pub kind: String,
    pub position: [f32; 3],
    pub right: [f32; 3],
    pub up: [f32; 3],
    pub forward: [f32; 3],
    pub fov_rad: f32,
    pub aspect: f32,
    pub ortho_half_w: f32,
    pub ortho_half_h: f32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtEnvironmentPayload {
    pub sun_dir: [f32; 3],
    pub sun_color: [f32; 3],
    pub sun_intensity: f32,
    pub sun_angular_radius_rad: f32,
    pub sky_zenith: [f32; 3],
    pub sky_horizon: [f32; 3],
    pub ground_color: [f32; 3],
    pub ibl_intensity: f32,
    pub exposure: f32,
    pub tone_mapping: String,
    pub shadows_enabled: bool,
    pub clip_plane: Option<[f32; 4]>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtLoadScenePayload {
    pub width: u32,
    pub height: u32,
    pub positions_b64: String,
    pub normals_b64: String,
    pub colors_b64: String,
    #[serde(default)]
    pub uvs_b64: Option<String>,
    pub indices_b64: String,
    pub tri_mat_indices_b64: String,
    #[serde(default)]
    pub tex_atlas: Option<RtTextureAtlasPayload>,
    pub materials: Vec<RtMaterialPayload>,
    pub lights: Vec<RtLightPayload>,
    pub camera: RtCameraPayload,
    pub env: RtEnvironmentPayload,
    pub max_bounces: u32,
    pub denoise: bool,
    #[serde(default)]
    pub tile_offset_x: Option<u32>,
    #[serde(default)]
    pub tile_offset_y: Option<u32>,
    #[serde(default)]
    pub full_width: Option<u32>,
    #[serde(default)]
    pub full_height: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RtLoadSceneResult {
    pub width: u32,
    pub height: u32,
    pub triangle_count: u32,
    pub sample_count: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RtUpdateViewPayload {
    pub camera: Option<RtCameraPayload>,
    pub env: Option<RtEnvironmentPayload>,
    pub max_bounces: Option<u32>,
    pub denoise: Option<bool>,
    #[serde(default)]
    pub tile_offset_x: Option<u32>,
    #[serde(default)]
    pub tile_offset_y: Option<u32>,
    #[serde(default)]
    pub full_width: Option<u32>,
    #[serde(default)]
    pub full_height: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RtSessionStatus {
    pub sample_count: u32,
    pub width: u32,
    pub height: u32,
}

struct RtGpuContext {
    capabilities: RtCapabilities,
    device: Arc<wgpu::Device>,
    queue: Arc<wgpu::Queue>,
    optix: Option<Mutex<crate::optix_denoiser::OptixDenoiser>>,
    pt_bgl: wgpu::BindGroupLayout,
    pt_pipeline: wgpu::ComputePipeline,
    post_bgl: wgpu::BindGroupLayout,
    denoise_pipeline: wgpu::ComputePipeline,
    tonemap_pipeline: wgpu::ComputePipeline,
}

struct RtSession {
    width: u32,
    height: u32,
    tri_count: u32,
    mat_count: u32,
    light_count: u32,
    atlas_info: [u32; 4],
    scene_scale: f32,
    tile_info: [u32; 4],
    sample_count: u32,
    max_bounces: u32,
    denoise: bool,
    camera: RtCameraPayload,
    env: RtEnvironmentPayload,
    // Keep BLAS/TLAS & geometry buffers alive for the lifetime of the session
    _blas: wgpu::Blas,
    _tlas: wgpu::Tlas,
    _vertex_buf: wgpu::Buffer,
    _index_buf: wgpu::Buffer,
    _vattr_buf: wgpu::Buffer,
    _tri_mat_buf: wgpu::Buffer,
    _material_buf: wgpu::Buffer,
    _light_buf: wgpu::Buffer,
    _tex_atlas: wgpu::Texture,
    _tex_atlas_view: wgpu::TextureView,
    uniform_buf: wgpu::Buffer,
    accum_buf: wgpu::Buffer,
    g_albedo_buf: wgpu::Buffer,
    g_norm_depth_buf: wgpu::Buffer,
    denoise_a_buf: wgpu::Buffer,
    _denoise_b_buf: wgpu::Buffer,
    out_rgba_buf: wgpu::Buffer,
    readback_buf: wgpu::Buffer,
    optix_readback: Option<[wgpu::Buffer; 3]>,
    pt_bg: wgpu::BindGroup,
    denoise_step0_bg: wgpu::BindGroup,
    denoise_a_to_b_bg: wgpu::BindGroup,
    denoise_b_to_a_bg: wgpu::BindGroup,
    tonemap_raw_bg: wgpu::BindGroup,
    tonemap_denoised_bg: wgpu::BindGroup,
}

static GPU_CONTEXT: OnceLock<Mutex<Option<Result<Arc<RtGpuContext>, RtCapabilities>>>> =
    OnceLock::new();
static ACTIVE_SESSION: OnceLock<Mutex<Option<RtSession>>> = OnceLock::new();

fn session_slot() -> &'static Mutex<Option<RtSession>> {
    ACTIVE_SESSION.get_or_init(|| Mutex::new(None))
}

fn classify_vendor(pci_vendor: u32, name: &str) -> &'static str {
    match pci_vendor {
        0x10de => return "nvidia",
        0x1002 => return "amd",
        0x8086 => return "intel",
        0x106b => return "apple",
        _ => {}
    }
    let lower = name.to_lowercase();
    if lower.contains("nvidia")
        || lower.contains("geforce")
        || lower.contains("rtx")
        || lower.contains("quadro")
        || lower.contains("gtx")
    {
        "nvidia"
    } else if lower.contains("amd") || lower.contains("radeon") || lower.contains("rdna") {
        "amd"
    } else if lower.contains("intel") || lower.contains("arc ") || lower.contains("iris") {
        "intel"
    } else if lower.contains("apple")
        || lower.contains("m1")
        || lower.contains("m2")
        || lower.contains("m3")
        || lower.contains("m4")
    {
        "apple"
    } else {
        "unknown"
    }
}

fn decode_b64_f32(b64: &str) -> Result<Vec<f32>, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("base64 decode failed: {e}"))?;
    if bytes.len() % 4 != 0 {
        return Err(format!("float buffer byte length {} is not a multiple of 4", bytes.len()));
    }
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        out.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok(out)
}

fn decode_b64_u32(b64: &str) -> Result<Vec<u32>, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("base64 decode failed: {e}"))?;
    if bytes.len() % 4 != 0 {
        return Err(format!("u32 buffer byte length {} is not a multiple of 4", bytes.len()));
    }
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        out.push(u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok(out)
}

fn clamp_limits_for_rt(adapter_limits: &wgpu::Limits) -> wgpu::Limits {
    let min_as = wgpu::Limits::default().using_minimum_supported_acceleration_structure_values();
    let mut limits = wgpu::Limits::default();
    limits.max_blas_geometry_count = min_as
        .max_blas_geometry_count
        .min(adapter_limits.max_blas_geometry_count);
    limits.max_tlas_instance_count = min_as
        .max_tlas_instance_count
        .min(adapter_limits.max_tlas_instance_count);
    limits.max_blas_primitive_count = min_as
        .max_blas_primitive_count
        .min(adapter_limits.max_blas_primitive_count);
    limits.max_acceleration_structures_per_shader_stage = min_as
        .max_acceleration_structures_per_shader_stage
        .min(adapter_limits.max_acceleration_structures_per_shader_stage);
    limits.max_buffers_and_acceleration_structures_per_shader_stage = min_as
        .max_buffers_and_acceleration_structures_per_shader_stage
        .min(adapter_limits.max_buffers_and_acceleration_structures_per_shader_stage);
    limits.max_storage_buffers_per_shader_stage = 8u32
        .max(limits.max_storage_buffers_per_shader_stage)
        .min(adapter_limits.max_storage_buffers_per_shader_stage);
    limits.max_storage_buffer_binding_size = (256u64 * 1024 * 1024)
        .max(limits.max_storage_buffer_binding_size)
        .min(adapter_limits.max_storage_buffer_binding_size);
    limits.max_buffer_size = (256u64 * 1024 * 1024)
        .max(limits.max_buffer_size)
        .min(adapter_limits.max_buffer_size);
    limits
}

fn init_gpu_context() -> Result<Arc<RtGpuContext>, RtCapabilities> {
    let fallback = |name: &str, vendor: &str| RtCapabilities {
        backend: "webgl2-gpu".to_string(),
        adapter_name: name.to_string(),
        hardware_rt: false,
        vendor: vendor.to_string(),
        denoiser: "wgsl-atrous".to_string(),
    };

    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::VULKAN | wgpu::Backends::METAL,
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });

    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: None,
        force_fallback_adapter: false,
        apply_limit_buckets: false,
    }))
    .ok();

    let Some(adapter) = adapter else {
        return Err(fallback("No Vulkan/Metal GPU adapter", "unknown"));
    };

    let info = adapter.get_info();
    let vendor = classify_vendor(info.vendor, &info.name).to_string();

    let has_rt = adapter
        .features()
        .contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)
        && info.device_type != wgpu::DeviceType::Cpu;

    if !has_rt {
        return Err(fallback(&info.name, &vendor));
    }

    let required_limits = clamp_limits_for_rt(&adapter.limits());
    let desc = wgpu::DeviceDescriptor {
        label: Some("amdr-hw-rt-device"),
        required_features: wgpu::Features::EXPERIMENTAL_RAY_QUERY,
        required_limits,
        memory_hints: wgpu::MemoryHints::Performance,
        experimental_features: unsafe { wgpu::ExperimentalFeatures::enabled() },
        trace: wgpu::Trace::Off,
        default_queue: wgpu::QueueDescriptor::default(),
    };

    let Ok((device, queue)) = pollster::block_on(adapter.request_device(&desc)) else {
        return Err(fallback(&info.name, &vendor));
    };

    let pt_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("amdr-rt-pathtrace-wgsl"),
        source: wgpu::ShaderSource::Wgsl(SHADER_PATHTRACE_WGSL.into()),
    });

    let post_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("amdr-rt-post-wgsl"),
        source: wgpu::ShaderSource::Wgsl(SHADER_POST_WGSL.into()),
    });

    let storage_entry = |binding: u32, read_only: bool| wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    };

    let pt_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("amdr-rt-pt-bgl"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::AccelerationStructure {
                    vertex_return: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            storage_entry(2, true),
            storage_entry(3, true),
            storage_entry(4, true),
            storage_entry(5, true),
            storage_entry(6, true),
            storage_entry(7, false),
            storage_entry(8, false),
            storage_entry(9, false),
            wgpu::BindGroupLayoutEntry {
                binding: 10,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: false },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
        ],
    });

    let pt_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("amdr-rt-pt-layout"),
        bind_group_layouts: &[Some(&pt_bgl)],
        immediate_size: 0,
    });

    let pt_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("amdr-rt-pt-pipeline"),
        layout: Some(&pt_layout),
        module: &pt_shader,
        entry_point: Some("cs_pathtrace"),
        compilation_options: Default::default(),
        cache: None,
    });

    let post_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("amdr-rt-post-bgl"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            storage_entry(1, true),
            storage_entry(2, true),
            storage_entry(3, true),
            storage_entry(4, false),
            storage_entry(5, false),
        ],
    });

    let post_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("amdr-rt-post-layout"),
        bind_group_layouts: &[Some(&post_bgl)],
        immediate_size: 0,
    });

    let denoise_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("amdr-rt-denoise-pipeline"),
        layout: Some(&post_layout),
        module: &post_shader,
        entry_point: Some("cs_denoise_step"),
        compilation_options: Default::default(),
        cache: None,
    });

    let tonemap_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("amdr-rt-tonemap-pipeline"),
        layout: Some(&post_layout),
        module: &post_shader,
        entry_point: Some("cs_tonemap"),
        compilation_options: Default::default(),
        cache: None,
    });

    let optix = if vendor == "nvidia" {
        crate::optix_denoiser::OptixDenoiser::try_create().map(Mutex::new)
    } else {
        None
    };
    let denoiser_kind = if optix.is_some() {
        "optix-ai"
    } else {
        "wgsl-atrous"
    };

    Ok(Arc::new(RtGpuContext {
        capabilities: RtCapabilities {
            backend: "native-hw-rt".to_string(),
            adapter_name: info.name,
            hardware_rt: true,
            vendor,
            denoiser: denoiser_kind.to_string(),
        },
        device: Arc::new(device),
        queue: Arc::new(queue),
        optix,
        pt_bgl,
        pt_pipeline,
        post_bgl,
        denoise_pipeline,
        tonemap_pipeline,
    }))
}

fn get_gpu_context() -> Result<Arc<RtGpuContext>, RtCapabilities> {
    let slot = GPU_CONTEXT.get_or_init(|| Mutex::new(None));
    let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(cached) = guard.as_ref() {
        return cached.clone();
    }
    let result = init_gpu_context();
    *guard = Some(result.clone());
    result
}

fn build_uniforms(
    session: &RtSession,
    sample_index: u32,
    step_size: u32,
    sample_count_denoise: u32,
) -> RtUniforms {
    let cam = &session.camera;
    let env = &session.env;
    let is_ortho = if cam.kind == "orthographic" { 1.0 } else { 0.0 };
    let fov_tan = (cam.fov_rad.clamp(0.05, std::f32::consts::PI - 0.05) * 0.5).tan();
    let tone_mapping = match env.tone_mapping.as_str() {
        "none" => 0u32,
        "neutral" => 2u32,
        _ => 1u32,
    };
    let (clip_plane, clip_enabled) = match env.clip_plane {
        Some(c) => (c, 1u32),
        None => ([0.0; 4], 0u32),
    };

    RtUniforms {
        cam_pos_ortho: [cam.position[0], cam.position[1], cam.position[2], is_ortho],
        cam_right_fov_tan: [cam.right[0], cam.right[1], cam.right[2], fov_tan],
        cam_up_aspect: [cam.up[0], cam.up[1], cam.up[2], cam.aspect.max(0.1)],
        cam_fwd_ortho_hw: [
            cam.forward[0],
            cam.forward[1],
            cam.forward[2],
            cam.ortho_half_w.max(1e-3),
        ],
        sun_dir_ortho_hh: [
            env.sun_dir[0],
            env.sun_dir[1],
            env.sun_dir[2],
            cam.ortho_half_h.max(1e-3),
        ],
        sun_col_intensity: [
            env.sun_color[0],
            env.sun_color[1],
            env.sun_color[2],
            env.sun_intensity.max(0.0),
        ],
        sky_zenith_sun_rad: [
            env.sky_zenith[0],
            env.sky_zenith[1],
            env.sky_zenith[2],
            env.sun_angular_radius_rad.max(0.005),
        ],
        sky_horizon_ibl: [
            env.sky_horizon[0],
            env.sky_horizon[1],
            env.sky_horizon[2],
            env.ibl_intensity.max(0.0),
        ],
        ground_exposure: [
            env.ground_color[0],
            env.ground_color[1],
            env.ground_color[2],
            env.exposure.max(0.05),
        ],
        clip_plane,
        frame0: [
            session.width,
            session.height,
            sample_index,
            session.max_bounces.clamp(1, 8),
        ],
        frame1: [
            tone_mapping,
            if env.shadows_enabled { 1 } else { 0 },
            clip_enabled,
            session.light_count,
        ],
        frame2: [
            session.mat_count,
            step_size.max(1),
            sample_count_denoise.max(1),
            session.tri_count,
        ],
        atlas_info: session.atlas_info,
        scene_info: [session.scene_scale.max(1.0), 0.0, 0.0, 0.0],
        tile_info: session.tile_info,
    }
}

fn make_post_bg(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    label: &str,
    uniform_buf: &wgpu::Buffer,
    src_hdr: &wgpu::Buffer,
    g_albedo: &wgpu::Buffer,
    g_norm_depth: &wgpu::Buffer,
    dst_hdr: &wgpu::Buffer,
    out_rgba: &wgpu::Buffer,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: src_hdr.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: g_albedo.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: g_norm_depth.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: dst_hdr.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: out_rgba.as_entire_binding(),
            },
        ],
    })
}

#[tauri::command]
pub fn rt_capabilities() -> RtCapabilities {
    match get_gpu_context() {
        Ok(ctx) => ctx.capabilities.clone(),
        Err(caps) => caps,
    }
}

#[tauri::command]
pub fn rt_load_scene(payload: RtLoadScenePayload) -> Result<RtLoadSceneResult, String> {
    let ctx = get_gpu_context().map_err(|_| "hardware ray tracing is unavailable on this GPU".to_string())?;
    let width = payload.width.clamp(16, 4096);
    let height = payload.height.clamp(16, 4096);

    let mut positions = decode_b64_f32(&payload.positions_b64)?;
    let mut normals = decode_b64_f32(&payload.normals_b64)?;
    let mut colors = decode_b64_f32(&payload.colors_b64)?;
    let uvs = match payload.uvs_b64.as_deref() {
        Some(s) if !s.trim().is_empty() => decode_b64_f32(s)?,
        _ => Vec::new(),
    };
    let mut indices = decode_b64_u32(&payload.indices_b64)?;
    let mut tri_mats = decode_b64_u32(&payload.tri_mat_indices_b64)?;

    if positions.len() % 3 != 0 {
        return Err("positions length must be a multiple of 3".to_string());
    }
    let vert_count = positions.len() / 3;
    if normals.len() != positions.len() {
        return Err("normals length must match positions length".to_string());
    }
    if colors.len() != positions.len() {
        return Err("colors length must match positions length".to_string());
    }
    if indices.len() % 3 != 0 {
        return Err("indices length must be a multiple of 3".to_string());
    }
    let mut tri_count = (indices.len() / 3) as u32;
    if tri_count > 0 && tri_mats.len() != tri_count as usize {
        return Err("triMatIndices length must match triangle count".to_string());
    }

    // Ensure valid non-empty buffers & BLAS even for an empty sky-only scene.
    let real_tri_count = tri_count;
    if real_tri_count == 0 || vert_count == 0 {
        positions = vec![0.0, 0.0, -100000.0, 0.001, 0.0, -100000.0, 0.0, 0.001, -100000.0];
        normals = vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
        colors = vec![1.0; 9];
        indices = vec![0, 1, 2];
        tri_mats = vec![0];
        tri_count = 1;
    }

    let safe_vert_count = (positions.len() / 3) as u32;
    let mut bmin = [f32::INFINITY; 3];
    let mut bmax = [f32::NEG_INFINITY; 3];
    for vi in 0..(safe_vert_count as usize) {
        let px = positions[vi * 3];
        let py = positions[vi * 3 + 1];
        let pz = positions[vi * 3 + 2];
        bmin[0] = bmin[0].min(px);
        bmin[1] = bmin[1].min(py);
        bmin[2] = bmin[2].min(pz);
        bmax[0] = bmax[0].max(px);
        bmax[1] = bmax[1].max(py);
        bmax[2] = bmax[2].max(pz);
    }
    let scene_scale = if bmin[0] <= bmax[0] {
        let dx = bmax[0] - bmin[0];
        let dy = bmax[1] - bmin[1];
        let dz = bmax[2] - bmin[2];
        (dx * dx + dy * dy + dz * dz).sqrt().max(1.0)
    } else {
        1.0
    };
    for &idx in &indices {
        if idx >= safe_vert_count {
            return Err(format!("triangle index {idx} out of bounds for {safe_vert_count} vertices"));
        }
    }

    let mut vattrs = Vec::with_capacity(safe_vert_count as usize);
    for vi in 0..(safe_vert_count as usize) {
        let u = uvs.get(vi * 2).copied().unwrap_or(0.0);
        let v = uvs.get(vi * 2 + 1).copied().unwrap_or(0.0);
        vattrs.push(GpuVertexAttr {
            normal_pad: [normals[vi * 3], normals[vi * 3 + 1], normals[vi * 3 + 2], u],
            color_pad: [colors[vi * 3], colors[vi * 3 + 1], colors[vi * 3 + 2], v],
        });
    }

    let mut mats: Vec<GpuMaterial> = payload
        .materials
        .iter()
        .map(|m| GpuMaterial {
            albedo_roughness: [m.albedo[0], m.albedo[1], m.albedo[2], m.roughness],
            emissive_metalness: [m.emissive[0], m.emissive[1], m.emissive[2], m.metalness],
            trans_ior_opacity_pad: [m.transmission, m.ior, m.opacity, 0.0],
            tex_info: [
                m.albedo_tex_index as f32,
                m.roughness_tex_index as f32,
                m.bump_tex_index as f32,
                0.0,
            ],
            uv_xform: [m.uv_repeat[0], m.uv_repeat[1], m.uv_offset[0], m.uv_offset[1]],
        })
        .collect();
    if mats.is_empty() {
        mats.push(GpuMaterial {
            albedo_roughness: [0.72, 0.72, 0.72, 0.6],
            emissive_metalness: [0.0, 0.0, 0.0, 0.0],
            trans_ior_opacity_pad: [0.0, 1.5, 1.0, 0.0],
            tex_info: [-1.0, -1.0, -1.0, 0.0],
            uv_xform: [1.0, 1.0, 0.0, 0.0],
        });
    }

    let mut lights = vec![GpuLight::zeroed(); MAX_LIGHTS];
    let light_count = payload.lights.len().min(MAX_LIGHTS);
    for (i, l) in payload.lights.iter().take(light_count).enumerate() {
        lights[i] = GpuLight {
            pos_kind: [
                l.position[0],
                l.position[1],
                l.position[2],
                match l.kind.as_str() {
                    "spot" => 1.0,
                    "area" => 2.0,
                    _ => 0.0,
                },
            ],
            dir_radius: [l.direction[0], l.direction[1], l.direction[2], l.radius],
            color_intensity: [l.color[0], l.color[1], l.color[2], l.intensity],
            cone_pad: [l.cos_outer, l.cos_inner, 0.0, 0.0],
            half_u_pad: [l.half_u[0], l.half_u[1], l.half_u[2], 0.0],
            half_v_pad: [l.half_v[0], l.half_v[1], l.half_v[2], 0.0],
        };
    }

    let device = &ctx.device;
    let queue = &ctx.queue;

    let vertex_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("amdr-rt-vertices"),
        contents: bytemuck::cast_slice(&positions),
        usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::BLAS_INPUT,
    });
    let index_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("amdr-rt-indices"),
        contents: bytemuck::cast_slice(&indices),
        usage: wgpu::BufferUsages::INDEX
            | wgpu::BufferUsages::STORAGE
            | wgpu::BufferUsages::BLAS_INPUT,
    });
    let vattr_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("amdr-rt-vattrs"),
        contents: bytemuck::cast_slice(&vattrs),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let tri_mat_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("amdr-rt-tri-mats"),
        contents: bytemuck::cast_slice(&tri_mats),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let material_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("amdr-rt-materials"),
        contents: bytemuck::cast_slice(&mats),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let light_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("amdr-rt-lights"),
        contents: bytemuck::cast_slice(&lights),
        usage: wgpu::BufferUsages::STORAGE,
    });

    let (atlas_w, atlas_h, atlas_info, atlas_bytes) = if let Some(ref ta) = payload.tex_atlas {
        let w = ta.width.max(1);
        let h = ta.height.max(1);
        let expected = (w as usize) * (h as usize) * 4;
        if let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(ta.rgba_b64.trim()) {
            if decoded.len() == expected && ta.tile_count > 0 && ta.tile_size > 0 {
                (w, h, [ta.tile_size, ta.cols.max(1), ta.rows.max(1), ta.tile_count], decoded)
            } else {
                (1, 1, [1, 1, 1, 0], vec![255u8, 255, 255, 255])
            }
        } else {
            (1, 1, [1, 1, 1, 0], vec![255u8, 255, 255, 255])
        }
    } else {
        (1, 1, [1, 1, 1, 0], vec![255u8, 255, 255, 255])
    };

    let tex_atlas = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("amdr-rt-tex-atlas"),
        size: wgpu::Extent3d {
            width: atlas_w,
            height: atlas_h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &tex_atlas,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &atlas_bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(atlas_w * 4),
            rows_per_image: Some(atlas_h),
        },
        wgpu::Extent3d {
            width: atlas_w,
            height: atlas_h,
            depth_or_array_layers: 1,
        },
    );
    let tex_atlas_view = tex_atlas.create_view(&wgpu::TextureViewDescriptor::default());

    let size_desc = wgpu::BlasTriangleGeometrySizeDescriptor {
        vertex_format: wgpu::VertexFormat::Float32x3,
        vertex_count: safe_vert_count,
        index_format: Some(wgpu::IndexFormat::Uint32),
        index_count: Some(tri_count * 3),
        flags: wgpu::AccelerationStructureGeometryFlags::OPAQUE,
    };

    let blas = device.create_blas(
        &wgpu::CreateBlasDescriptor {
            label: Some("amdr-rt-blas"),
            flags: wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE,
            update_mode: wgpu::AccelerationStructureUpdateMode::Build,
        },
        wgpu::BlasGeometrySizeDescriptors::Triangles {
            descriptors: vec![size_desc.clone()],
        },
    );

    let mut tlas = device.create_tlas(&wgpu::CreateTlasDescriptor {
        label: Some("amdr-rt-tlas"),
        max_instances: 1,
        flags: wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE,
        update_mode: wgpu::AccelerationStructureUpdateMode::Build,
    });
    tlas[0] = Some(wgpu::TlasInstance::new(
        &blas,
        [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        0,
        0xff,
        0,
        wgpu::AccelerationStructureInstanceFlags::FORCE_OPAQUE,
    ));

    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("amdr-rt-as-build"),
    });
    let blas_entry = wgpu::BlasBuildEntry {
        blas: &blas,
        geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
            size: &size_desc,
            vertex_buffer: &vertex_buf,
            first_vertex: 0,
            vertex_stride: 12,
            index_buffer: Some(&index_buf),
            first_index: Some(0),
            transform_buffer: None,
            transform_buffer_offset: None,
        }]),
    };
    encoder.build_acceleration_structures(std::iter::once(&blas_entry), std::iter::once(&tlas));
    queue.submit([encoder.finish()]);

    let pixel_count = (width as u64) * (height as u64);
    let hdr_bytes = pixel_count * 16;
    let rgba_bytes = pixel_count * 4;

    let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-uniforms"),
        size: std::mem::size_of::<RtUniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let accum_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-accum"),
        size: hdr_bytes,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let g_albedo_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-g-albedo"),
        size: hdr_bytes,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let g_norm_depth_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-g-norm-depth"),
        size: hdr_bytes,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let denoise_a_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-denoise-a"),
        size: hdr_bytes,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let denoise_b_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-denoise-b"),
        size: hdr_bytes,
        usage: wgpu::BufferUsages::STORAGE,
        mapped_at_creation: false,
    });
    let out_rgba_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-out-rgba"),
        size: rgba_bytes,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let readback_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("amdr-rt-readback"),
        size: rgba_bytes,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let optix_readback = if ctx.optix.is_some() {
        Some([
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("amdr-rt-optix-color-rb"),
                size: hdr_bytes,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            }),
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("amdr-rt-optix-albedo-rb"),
                size: hdr_bytes,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            }),
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("amdr-rt-optix-normal-rb"),
                size: hdr_bytes,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            }),
        ])
    } else {
        None
    };

    let pt_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("amdr-rt-pt-bg"),
        layout: &ctx.pt_bgl,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: tlas.as_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: uniform_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: index_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: vattr_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: tri_mat_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: material_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 6,
                resource: light_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 7,
                resource: accum_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 8,
                resource: g_albedo_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 9,
                resource: g_norm_depth_buf.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 10,
                resource: wgpu::BindingResource::TextureView(&tex_atlas_view),
            },
        ],
    });

    // Ping-pong sequence for 4-pass À-Trous filter:
    //   step 1: accum     -> denoise_b
    //   step 2: denoise_b -> denoise_a
    //   step 4: denoise_a -> denoise_b
    //   step 8: denoise_b -> denoise_a
    //   tonemap: denoise_a -> out_rgba (or accum -> out_rgba when denoise OFF)
    let denoise_step0_bg = make_post_bg(
        device,
        &ctx.post_bgl,
        "amdr-rt-denoise-step0-bg",
        &uniform_buf,
        &accum_buf,
        &g_albedo_buf,
        &g_norm_depth_buf,
        &denoise_b_buf,
        &out_rgba_buf,
    );
    let denoise_a_to_b_bg = make_post_bg(
        device,
        &ctx.post_bgl,
        "amdr-rt-denoise-a-to-b-bg",
        &uniform_buf,
        &denoise_a_buf,
        &g_albedo_buf,
        &g_norm_depth_buf,
        &denoise_b_buf,
        &out_rgba_buf,
    );
    let denoise_b_to_a_bg = make_post_bg(
        device,
        &ctx.post_bgl,
        "amdr-rt-denoise-b-to-a-bg",
        &uniform_buf,
        &denoise_b_buf,
        &g_albedo_buf,
        &g_norm_depth_buf,
        &denoise_a_buf,
        &out_rgba_buf,
    );
    let tonemap_raw_bg = make_post_bg(
        device,
        &ctx.post_bgl,
        "amdr-rt-tonemap-raw-bg",
        &uniform_buf,
        &accum_buf,
        &g_albedo_buf,
        &g_norm_depth_buf,
        &denoise_a_buf,
        &out_rgba_buf,
    );
    let tonemap_denoised_bg = make_post_bg(
        device,
        &ctx.post_bgl,
        "amdr-rt-tonemap-denoised-bg",
        &uniform_buf,
        &denoise_a_buf,
        &g_albedo_buf,
        &g_norm_depth_buf,
        &denoise_b_buf,
        &out_rgba_buf,
    );

    let tile_info = [
        payload.tile_offset_x.unwrap_or(0),
        payload.tile_offset_y.unwrap_or(0),
        payload.full_width.unwrap_or(width).max(1),
        payload.full_height.unwrap_or(height).max(1),
    ];

    let session = RtSession {
        width,
        height,
        tri_count: real_tri_count,
        mat_count: mats.len() as u32,
        light_count: light_count as u32,
        atlas_info,
        scene_scale,
        tile_info,
        sample_count: 0,
        max_bounces: payload.max_bounces.clamp(1, 8),
        denoise: payload.denoise,
        camera: payload.camera,
        env: payload.env,
        _blas: blas,
        _tlas: tlas,
        _vertex_buf: vertex_buf,
        _index_buf: index_buf,
        _vattr_buf: vattr_buf,
        _tri_mat_buf: tri_mat_buf,
        _material_buf: material_buf,
        _light_buf: light_buf,
        _tex_atlas: tex_atlas,
        _tex_atlas_view: tex_atlas_view,
        uniform_buf,
        accum_buf,
        g_albedo_buf,
        g_norm_depth_buf,
        denoise_a_buf,
        _denoise_b_buf: denoise_b_buf,
        out_rgba_buf,
        readback_buf,
        optix_readback,
        pt_bg,
        denoise_step0_bg,
        denoise_a_to_b_bg,
        denoise_b_to_a_bg,
        tonemap_raw_bg,
        tonemap_denoised_bg,
    };

    let mut guard = session_slot().lock().unwrap_or_else(|e| e.into_inner());
    *guard = Some(session);

    Ok(RtLoadSceneResult {
        width,
        height,
        triangle_count: real_tri_count,
        sample_count: 0,
    })
}

fn dispatch_compute(
    encoder: &mut wgpu::CommandEncoder,
    pipeline: &wgpu::ComputePipeline,
    bg: &wgpu::BindGroup,
    width: u32,
    height: u32,
    label: &str,
) {
    let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
        label: Some(label),
        timestamp_writes: None,
    });
    pass.set_pipeline(pipeline);
    pass.set_bind_group(0, bg, &[]);
    pass.dispatch_workgroups(width.div_ceil(8), height.div_ceil(8), 1);
}

#[tauri::command]
pub fn rt_render_step(samples: Option<u32>) -> Result<tauri::ipc::Response, String> {
    let ctx = get_gpu_context().map_err(|_| "hardware ray tracing is unavailable".to_string())?;
    let mut guard = session_slot().lock().unwrap_or_else(|e| e.into_inner());
    let session = guard
        .as_mut()
        .ok_or_else(|| "no active ray tracing scene".to_string())?;

    let batch = samples.unwrap_or(1).clamp(1, 8);
    let device = &ctx.device;
    let queue = &ctx.queue;
    let width = session.width;
    let height = session.height;

    // Submit each sample's uniform update + path-trace dispatch sequentially so
    // each pass sees its own unique sample_index RNG seed without stalling the GPU.
    for _ in 0..batch {
        let u = build_uniforms(session, session.sample_count, 1, session.sample_count + 1);
        queue.write_buffer(&session.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("amdr-rt-pt-step"),
        });
        dispatch_compute(
            &mut enc,
            &ctx.pt_pipeline,
            &session.pt_bg,
            width,
            height,
            "cs_pathtrace",
        );
        queue.submit([enc.finish()]);
        session.sample_count += 1;
    }

    let sample_count = session.sample_count;

    if session.denoise {
        let mut used_optix = false;
        if let (Some(optix_mutex), Some(rbs)) = (&ctx.optix, &session.optix_readback) {
            let hdr_bytes = (width as u64) * (height as u64) * 16;
            let mut copy_enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("amdr-rt-optix-copy"),
            });
            copy_enc.copy_buffer_to_buffer(&session.accum_buf, 0, &rbs[0], 0, hdr_bytes);
            copy_enc.copy_buffer_to_buffer(&session.g_albedo_buf, 0, &rbs[1], 0, hdr_bytes);
            copy_enc.copy_buffer_to_buffer(&session.g_norm_depth_buf, 0, &rbs[2], 0, hdr_bytes);
            queue.submit([copy_enc.finish()]);

            let s0 = rbs[0].slice(..hdr_bytes);
            let s1 = rbs[1].slice(..hdr_bytes);
            let s2 = rbs[2].slice(..hdr_bytes);
            let (tx0, rx0) = std::sync::mpsc::channel();
            let (tx1, rx1) = std::sync::mpsc::channel();
            let (tx2, rx2) = std::sync::mpsc::channel();
            s0.map_async(wgpu::MapMode::Read, move |r| {
                let _ = tx0.send(r);
            });
            s1.map_async(wgpu::MapMode::Read, move |r| {
                let _ = tx1.send(r);
            });
            s2.map_async(wgpu::MapMode::Read, move |r| {
                let _ = tx2.send(r);
            });
            let _ = device.poll(wgpu::PollType::wait_indefinitely());

            if rx0.recv().is_ok_and(|r| r.is_ok())
                && rx1.recv().is_ok_and(|r| r.is_ok())
                && rx2.recv().is_ok_and(|r| r.is_ok())
            {
                if let (Ok(v0), Ok(v1), Ok(v2)) = (
                    s0.get_mapped_range(),
                    s1.get_mapped_range(),
                    s2.get_mapped_range(),
                ) {
                    let color_f32: &[f32] = bytemuck::cast_slice(&v0);
                    let albedo_f32: &[f32] = bytemuck::cast_slice(&v1);
                    let normal_f32: &[f32] = bytemuck::cast_slice(&v2);
                    let mut dn = optix_mutex.lock().unwrap_or_else(|e| e.into_inner());
                    if let Ok(denoised) =
                        dn.denoise_rgba_f32(width, height, color_f32, albedo_f32, normal_f32)
                    {
                        queue.write_buffer(
                            &session.denoise_a_buf,
                            0,
                            bytemuck::cast_slice(&denoised),
                        );
                        used_optix = true;
                    }
                }
            }
            for rb in rbs {
                rb.unmap();
            }
        }

        if !used_optix {
            for (step_sz, bg) in [
                (1u32, &session.denoise_step0_bg),
                (2u32, &session.denoise_b_to_a_bg),
                (4u32, &session.denoise_a_to_b_bg),
                (8u32, &session.denoise_b_to_a_bg),
            ] {
                let u =
                    build_uniforms(session, sample_count.saturating_sub(1), step_sz, sample_count);
                queue.write_buffer(&session.uniform_buf, 0, bytemuck::bytes_of(&u));
                let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("amdr-rt-denoise-step"),
                });
                dispatch_compute(
                    &mut enc,
                    &ctx.denoise_pipeline,
                    bg,
                    width,
                    height,
                    "cs_denoise_step",
                );
                queue.submit([enc.finish()]);
            }
        }
    }

    let u_tm = build_uniforms(session, sample_count.saturating_sub(1), 1, sample_count);
    queue.write_buffer(&session.uniform_buf, 0, bytemuck::bytes_of(&u_tm));
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("amdr-rt-tonemap-copy"),
    });
    let tm_bg = if session.denoise {
        &session.tonemap_denoised_bg
    } else {
        &session.tonemap_raw_bg
    };
    dispatch_compute(
        &mut enc,
        &ctx.tonemap_pipeline,
        tm_bg,
        width,
        height,
        "cs_tonemap",
    );
    let rgba_bytes = (width as u64) * (height as u64) * 4;
    enc.copy_buffer_to_buffer(&session.out_rgba_buf, 0, &session.readback_buf, 0, rgba_bytes);
    queue.submit([enc.finish()]);

    let slice = session.readback_buf.slice(..rgba_bytes);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |res| {
        let _ = tx.send(res);
    });
    let _ = device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv()
        .map_err(|e| format!("GPU readback channel failed: {e}"))?
        .map_err(|e| format!("GPU buffer map failed: {e}"))?;

    let data = slice
        .get_mapped_range()
        .map_err(|e| format!("GPU map range failed: {e}"))?
        .to_vec();
    session.readback_buf.unmap();

    Ok(tauri::ipc::Response::new(data))
}

#[tauri::command]
pub fn rt_update_view(payload: RtUpdateViewPayload) -> Result<RtSessionStatus, String> {
    let mut guard = session_slot().lock().unwrap_or_else(|e| e.into_inner());
    let session = guard
        .as_mut()
        .ok_or_else(|| "no active ray tracing scene".to_string())?;

    let mut reset = false;
    if let Some(cam) = payload.camera {
        session.camera = cam;
        reset = true;
    }
    if let Some(env) = payload.env {
        session.env = env;
        reset = true;
    }
    if let Some(mb) = payload.max_bounces {
        let clamped = mb.clamp(1, 8);
        if clamped != session.max_bounces {
            session.max_bounces = clamped;
            reset = true;
        }
    }
    if let Some(denoise) = payload.denoise {
        session.denoise = denoise;
    }
    if payload.tile_offset_x.is_some()
        || payload.tile_offset_y.is_some()
        || payload.full_width.is_some()
        || payload.full_height.is_some()
    {
        let next_tile = [
            payload.tile_offset_x.unwrap_or(0),
            payload.tile_offset_y.unwrap_or(0),
            payload.full_width.unwrap_or(session.width).max(1),
            payload.full_height.unwrap_or(session.height).max(1),
        ];
        if next_tile != session.tile_info {
            session.tile_info = next_tile;
            reset = true;
        }
    }
    if reset {
        session.sample_count = 0;
    }

    Ok(RtSessionStatus {
        sample_count: session.sample_count,
        width: session.width,
        height: session.height,
    })
}

#[tauri::command]
pub fn rt_dispose() -> Result<(), String> {
    let mut guard = session_slot().lock().unwrap_or_else(|e| e.into_inner());
    *guard = None;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode_f32(vals: &[f32]) -> String {
        let mut bytes = Vec::with_capacity(vals.len() * 4);
        for v in vals {
            bytes.extend_from_slice(&v.to_le_bytes());
        }
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    fn encode_u32(vals: &[u32]) -> String {
        let mut bytes = Vec::with_capacity(vals.len() * 4);
        for v in vals {
            bytes.extend_from_slice(&v.to_le_bytes());
        }
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    #[test]
    fn vendor_classification_covers_all_gpu_vendors() {
        assert_eq!(classify_vendor(0x10de, "Unknown"), "nvidia");
        assert_eq!(classify_vendor(0x1002, "Unknown"), "amd");
        assert_eq!(classify_vendor(0x8086, "Unknown"), "intel");
        assert_eq!(classify_vendor(0x106b, "Unknown"), "apple");
        assert_eq!(classify_vendor(0, "NVIDIA GeForce RTX 5090"), "nvidia");
        assert_eq!(classify_vendor(0, "AMD Radeon RX 7900 XTX"), "amd");
        assert_eq!(classify_vendor(0, "Intel Arc B580"), "intel");
        assert_eq!(classify_vendor(0, "Apple M4 Max"), "apple");
        assert_eq!(classify_vendor(0x10005, "llvmpipe"), "unknown");
    }

    #[test]
    fn capabilities_probe_is_safe() {
        let caps = rt_capabilities();
        assert!(caps.backend == "native-hw-rt" || caps.backend == "webgl2-gpu");
        assert!(!caps.adapter_name.is_empty());
        assert!(matches!(
            caps.vendor.as_str(),
            "nvidia" | "amd" | "intel" | "apple" | "unknown"
        ));
        assert!(caps.denoiser == "optix-ai" || caps.denoiser == "wgsl-atrous");
    }

    #[test]
    fn base64_typed_decode_rejects_misaligned_and_decodes_valid() {
        let fvals = [1.5f32, -2.25, 0.0, 42.0];
        assert_eq!(decode_b64_f32(&encode_f32(&fvals)).unwrap(), fvals);
        let uvals = [0u32, 1, 42, u32::MAX];
        assert_eq!(decode_b64_u32(&encode_u32(&uvals)).unwrap(), uvals);
        let bad = base64::engine::general_purpose::STANDARD.encode([1u8, 2, 3]);
        assert!(decode_b64_f32(&bad).is_err());
        assert!(decode_b64_u32(&bad).is_err());
    }

    #[test]
    fn hardware_rt_renders_lit_scene_when_supported() {
        let caps = rt_capabilities();
        if !caps.hardware_rt {
            eprintln!("skipping HW RT render test: {} ({})", caps.adapter_name, caps.backend);
            return;
        }
        eprintln!(
            "running HW RT render test on: {} ({}, denoiser={})",
            caps.adapter_name, caps.vendor, caps.denoiser
        );

        // Quad centered at origin facing +Y toward camera at (0, 6, 0).
        let positions: Vec<f32> = vec![
            -2.0, 0.0, -2.0,
             2.0, 0.0, -2.0,
             2.0, 0.0,  2.0,
            -2.0, 0.0,  2.0,
        ];
        let normals: Vec<f32> = vec![
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
        ];
        let colors: Vec<f32> = vec![1.0; 12];
        let indices: Vec<u32> = vec![0, 1, 2, 0, 2, 3];
        let tri_mats: Vec<u32> = vec![0, 0];

        let res = rt_load_scene(RtLoadScenePayload {
            width: 64,
            height: 64,
            positions_b64: encode_f32(&positions),
            normals_b64: encode_f32(&normals),
            colors_b64: encode_f32(&colors),
            uvs_b64: None,
            indices_b64: encode_u32(&indices),
            tri_mat_indices_b64: encode_u32(&tri_mats),
            tex_atlas: None,
            materials: vec![RtMaterialPayload {
                albedo: [0.85, 0.35, 0.25],
                roughness: 0.65,
                metalness: 0.0,
                emissive: [0.0, 0.0, 0.0],
                transmission: 0.0,
                ior: 1.5,
                opacity: 1.0,
                albedo_tex_index: -1,
                roughness_tex_index: -1,
                bump_tex_index: -1,
                uv_repeat: [1.0, 1.0],
                uv_offset: [0.0, 0.0],
            }],
            lights: vec![],
            camera: RtCameraPayload {
                kind: "perspective".to_string(),
                position: [0.0, 6.0, 0.0],
                right: [-1.0, 0.0, 0.0],
                up: [0.0, 0.0, 1.0],
                forward: [0.0, -1.0, 0.0],
                fov_rad: 0.9,
                aspect: 1.0,
                ortho_half_w: 1.0,
                ortho_half_h: 1.0,
            },
            env: RtEnvironmentPayload {
                sun_dir: [0.3, 0.85, 0.43],
                sun_color: [1.0, 0.98, 0.92],
                sun_intensity: 2.5,
                sun_angular_radius_rad: 0.03,
                sky_zenith: [0.2, 0.45, 0.9],
                sky_horizon: [0.75, 0.85, 0.95],
                ground_color: [0.25, 0.22, 0.2],
                ibl_intensity: 1.0,
                exposure: 1.0,
                tone_mapping: "aces".to_string(),
                shadows_enabled: true,
                clip_plane: None,
            },
            max_bounces: 3,
            denoise: true,
            tile_offset_x: None,
            tile_offset_y: None,
            full_width: None,
            full_height: None,
        })
        .expect("rt_load_scene should succeed");

        assert_eq!(res.width, 64);
        assert_eq!(res.height, 64);
        assert_eq!(res.triangle_count, 2);

        use tauri::ipc::IpcResponse as _;
        let resp_denoised = rt_render_step(Some(4)).expect("denoised step");
        let bytes_denoised = match resp_denoised.body().expect("response body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b,
            _ => panic!("expected raw binary IPC response"),
        };
        assert_eq!(bytes_denoised.len(), 64 * 64 * 4);

        let center_idx = (32 * 64 + 32) * 4;
        let corner_idx = 0;
        let center_px = &bytes_denoised[center_idx..center_idx + 4];
        let corner_px = &bytes_denoised[corner_idx..corner_idx + 4];
        assert_eq!(center_px[3], 255);
        assert_eq!(corner_px[3], 255);
        assert!(
            center_px[0] > 40,
            "lit reddish quad center should be bright, got {center_px:?}"
        );
        assert_ne!(
            &center_px[..3],
            &corner_px[..3],
            "quad center {center_px:?} should differ from sky corner {corner_px:?}"
        );

        let status = rt_update_view(RtUpdateViewPayload {
            camera: None,
            env: None,
            max_bounces: None,
            denoise: Some(false),
            tile_offset_x: None,
            tile_offset_y: None,
            full_width: None,
            full_height: None,
        })
        .expect("rt_update_view");
        assert_eq!(status.sample_count, 4);

        let resp_raw = rt_render_step(Some(1)).expect("raw step");
        let bytes_raw = match resp_raw.body().expect("response body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b,
            _ => panic!("expected raw binary IPC response"),
        };
        assert_eq!(bytes_raw.len(), 64 * 64 * 4);

        rt_dispose().expect("rt_dispose");
    }

    #[test]
    fn hardware_rt_area_light_illuminates_facing_surface() {
        let caps = rt_capabilities();
        if !caps.hardware_rt {
            eprintln!("skipping HW RT area light test: {} ({})", caps.adapter_name, caps.backend);
            return;
        }

        let positions: Vec<f32> = vec![
            -2.0, 0.0, -2.0,
             2.0, 0.0, -2.0,
             2.0, 0.0,  2.0,
            -2.0, 0.0,  2.0,
        ];
        let normals: Vec<f32> = vec![
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
        ];
        let colors: Vec<f32> = vec![1.0; 12];
        let indices: Vec<u32> = vec![0, 1, 2, 0, 2, 3];
        let tri_mats: Vec<u32> = vec![0, 0];

        let run_case = |dir: [f32; 3]| -> [u8; 4] {
            rt_load_scene(RtLoadScenePayload {
                width: 32,
                height: 32,
                positions_b64: encode_f32(&positions),
                normals_b64: encode_f32(&normals),
                colors_b64: encode_f32(&colors),
                uvs_b64: None,
                indices_b64: encode_u32(&indices),
                tri_mat_indices_b64: encode_u32(&tri_mats),
                tex_atlas: None,
                materials: vec![RtMaterialPayload {
                    albedo: [0.9, 0.9, 0.9],
                    roughness: 0.7,
                    metalness: 0.0,
                    emissive: [0.0, 0.0, 0.0],
                    transmission: 0.0,
                    ior: 1.5,
                    opacity: 1.0,
                    albedo_tex_index: -1,
                    roughness_tex_index: -1,
                    bump_tex_index: -1,
                    uv_repeat: [1.0, 1.0],
                    uv_offset: [0.0, 0.0],
                }],
                lights: vec![RtLightPayload {
                    kind: "area".to_string(),
                    position: [0.0, 3.0, 0.0],
                    direction: dir,
                    color: [1.0, 0.95, 0.85],
                    intensity: 8.0,
                    radius: 0.5,
                    cos_outer: 0.0,
                    cos_inner: 0.0,
                    half_u: [1.0, 0.0, 0.0],
                    half_v: [0.0, 0.0, 0.5],
                }],
                camera: RtCameraPayload {
                    kind: "perspective".to_string(),
                    position: [0.0, 6.0, 0.0],
                    right: [-1.0, 0.0, 0.0],
                    up: [0.0, 0.0, 1.0],
                    forward: [0.0, -1.0, 0.0],
                    fov_rad: 0.9,
                    aspect: 1.0,
                    ortho_half_w: 1.0,
                    ortho_half_h: 1.0,
                },
                env: RtEnvironmentPayload {
                    sun_dir: [0.0, 1.0, 0.0],
                    sun_color: [1.0, 1.0, 1.0],
                    sun_intensity: 0.0,
                    sun_angular_radius_rad: 0.03,
                    sky_zenith: [0.0, 0.0, 0.0],
                    sky_horizon: [0.0, 0.0, 0.0],
                    ground_color: [0.0, 0.0, 0.0],
                    ibl_intensity: 0.0,
                    exposure: 1.0,
                    tone_mapping: "aces".to_string(),
                    shadows_enabled: true,
                    clip_plane: None,
                },
                max_bounces: 2,
                denoise: false,
                tile_offset_x: None,
                tile_offset_y: None,
                full_width: None,
                full_height: None,
            })
            .expect("rt_load_scene area light");

            use tauri::ipc::IpcResponse as _;
            let resp = rt_render_step(Some(4)).expect("rt_render_step area light");
            let bytes = match resp.body().expect("response body") {
                tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
                _ => panic!("expected raw binary IPC response"),
            };
            rt_dispose().expect("rt_dispose area light");
            let idx = (16 * 32 + 16) * 4;
            [bytes[idx], bytes[idx + 1], bytes[idx + 2], bytes[idx + 3]]
        };

        let lit = run_case([0.0, -1.0, 0.0]);
        let away = run_case([0.0, 1.0, 0.0]);
        assert!(lit[0] > 40, "quad facing area light should be bright, got {lit:?}");
        assert!(away[0] < 10, "quad behind one-sided area light should be dark, got {away:?}");
    }

    #[test]
    fn hardware_rt_samples_2d_albedo_texture_atlas() {
        let caps = rt_capabilities();
        if !caps.hardware_rt {
            eprintln!("skipping HW RT texture atlas test: {} ({})", caps.adapter_name, caps.backend);
            return;
        }

        // Quad facing +Y toward camera at (0, 6, 0).
        // Camera right = (-1, 0, 0), so screen left is +X and screen right is -X.
        // Assign U=0 to +X (screen left) and U=1 to -X (screen right) so left half samples red and right half blue.
        let positions: Vec<f32> = vec![
            -2.0, 0.0, -2.0,
             2.0, 0.0, -2.0,
             2.0, 0.0,  2.0,
            -2.0, 0.0,  2.0,
        ];
        let normals: Vec<f32> = vec![
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 1.0, 0.0,
        ];
        let colors: Vec<f32> = vec![1.0; 12];
        let uvs: Vec<f32> = vec![
            1.0, 0.0,
            0.0, 0.0,
            0.0, 1.0,
            1.0, 1.0,
        ];
        let indices: Vec<u32> = vec![0, 1, 2, 0, 2, 3];
        let tri_mats: Vec<u32> = vec![0, 0];

        // 4x4 RGBA8 tile: columns 0..2 = pure red, columns 2..4 = pure blue.
        let mut rgba = Vec::with_capacity(4 * 4 * 4);
        for _y in 0..4 {
            for x in 0..4 {
                if x < 2 {
                    rgba.extend_from_slice(&[255, 0, 0, 255]);
                } else {
                    rgba.extend_from_slice(&[0, 0, 255, 255]);
                }
            }
        }

        rt_load_scene(RtLoadScenePayload {
            width: 64,
            height: 64,
            positions_b64: encode_f32(&positions),
            normals_b64: encode_f32(&normals),
            colors_b64: encode_f32(&colors),
            uvs_b64: Some(encode_f32(&uvs)),
            indices_b64: encode_u32(&indices),
            tri_mat_indices_b64: encode_u32(&tri_mats),
            tex_atlas: Some(RtTextureAtlasPayload {
                width: 4,
                height: 4,
                tile_size: 4,
                cols: 1,
                rows: 1,
                tile_count: 1,
                rgba_b64: base64::engine::general_purpose::STANDARD.encode(&rgba),
            }),
            materials: vec![RtMaterialPayload {
                albedo: [1.0, 1.0, 1.0],
                roughness: 0.9,
                metalness: 0.0,
                emissive: [0.0, 0.0, 0.0],
                transmission: 0.0,
                ior: 1.5,
                opacity: 1.0,
                albedo_tex_index: 0,
                roughness_tex_index: -1,
                bump_tex_index: -1,
                uv_repeat: [1.0, 1.0],
                uv_offset: [0.0, 0.0],
            }],
            lights: vec![],
            camera: RtCameraPayload {
                kind: "perspective".to_string(),
                position: [0.0, 6.0, 0.0],
                right: [-1.0, 0.0, 0.0],
                up: [0.0, 0.0, 1.0],
                forward: [0.0, -1.0, 0.0],
                fov_rad: 0.9,
                aspect: 1.0,
                ortho_half_w: 1.0,
                ortho_half_h: 1.0,
            },
            env: RtEnvironmentPayload {
                sun_dir: [0.0, 1.0, 0.0],
                sun_color: [1.0, 1.0, 1.0],
                sun_intensity: 2.5,
                sun_angular_radius_rad: 0.02,
                sky_zenith: [0.1, 0.1, 0.1],
                sky_horizon: [0.1, 0.1, 0.1],
                ground_color: [0.05, 0.05, 0.05],
                ibl_intensity: 0.2,
                exposure: 1.0,
                tone_mapping: "aces".to_string(),
                shadows_enabled: false,
                clip_plane: None,
            },
            max_bounces: 1,
            denoise: false,
            tile_offset_x: None,
            tile_offset_y: None,
            full_width: None,
            full_height: None,
        })
        .expect("rt_load_scene textured");

        use tauri::ipc::IpcResponse as _;
        let resp = rt_render_step(Some(2)).expect("rt_render_step textured");
        let bytes = match resp.body().expect("response body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
            _ => panic!("expected raw binary IPC response"),
        };
        rt_dispose().expect("rt_dispose textured");

        let left_idx = (32 * 64 + 20) * 4;
        let right_idx = (32 * 64 + 44) * 4;
        let left_px = &bytes[left_idx..left_idx + 4];
        let right_px = &bytes[right_idx..right_idx + 4];
        assert!(
            left_px[0] > left_px[2] + 60,
            "left half should sample red texels, got {left_px:?}"
        );
        assert!(
            right_px[2] > right_px[0] + 60,
            "right half should sample blue texels, got {right_px:?}"
        );
    }

    #[test]
    fn hardware_rt_transmits_sunlight_through_glass_and_handles_mm_scale() {
        let caps = rt_capabilities();
        if !caps.hardware_rt {
            eprintln!("skipping HW RT glass/mm test: {} ({})", caps.adapter_name, caps.backend);
            return;
        }

        // Millimeter-scale architectural test (camera at y = 30,000 mm, well beyond old 5000 clamp).
        let run_with_pane = |transmission: f32| -> [u8; 4] {
            let positions: Vec<f32> = vec![
                // Diffuse white wall at y = 0 facing +Y
                -8000.0, 0.0, -8000.0,
                 8000.0, 0.0, -8000.0,
                 8000.0, 0.0,  8000.0,
                -8000.0, 0.0,  8000.0,
                // Pane at y = 5000 between wall and sun
                -8000.0, 5000.0, -8000.0,
                 8000.0, 5000.0, -8000.0,
                 8000.0, 5000.0,  8000.0,
                -8000.0, 5000.0,  8000.0,
            ];
            let normals: Vec<f32> = vec![
                0.0, 1.0, 0.0,  0.0, 1.0, 0.0,  0.0, 1.0, 0.0,  0.0, 1.0, 0.0,
                0.0, 1.0, 0.0,  0.0, 1.0, 0.0,  0.0, 1.0, 0.0,  0.0, 1.0, 0.0,
            ];
            let colors: Vec<f32> = vec![1.0; 24];
            let indices: Vec<u32> = vec![0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
            let tri_mats: Vec<u32> = vec![0, 0, 1, 1];

            rt_load_scene(RtLoadScenePayload {
                width: 32,
                height: 32,
                positions_b64: encode_f32(&positions),
                normals_b64: encode_f32(&normals),
                colors_b64: encode_f32(&colors),
                uvs_b64: None,
                indices_b64: encode_u32(&indices),
                tri_mat_indices_b64: encode_u32(&tri_mats),
                tex_atlas: None,
                materials: vec![
                    RtMaterialPayload {
                        albedo: [0.9, 0.9, 0.9],
                        roughness: 0.85,
                        metalness: 0.0,
                        emissive: [0.0, 0.0, 0.0],
                        transmission: 0.0,
                        ior: 1.5,
                        opacity: 1.0,
                        albedo_tex_index: -1,
                        roughness_tex_index: -1,
                        bump_tex_index: -1,
                        uv_repeat: [1.0, 1.0],
                        uv_offset: [0.0, 0.0],
                    },
                    RtMaterialPayload {
                        albedo: [0.95, 0.98, 1.0],
                        roughness: 0.05,
                        metalness: 0.0,
                        emissive: [0.0, 0.0, 0.0],
                        transmission,
                        ior: 1.5,
                        opacity: 1.0 - transmission,
                        albedo_tex_index: -1,
                        roughness_tex_index: -1,
                        bump_tex_index: -1,
                        uv_repeat: [1.0, 1.0],
                        uv_offset: [0.0, 0.0],
                    },
                ],
                lights: vec![],
                camera: RtCameraPayload {
                    kind: "perspective".to_string(),
                    position: [0.0, 30000.0, 0.0],
                    right: [-1.0, 0.0, 0.0],
                    up: [0.0, 0.0, 1.0],
                    forward: [0.0, -1.0, 0.0],
                    fov_rad: 0.9,
                    aspect: 1.0,
                    ortho_half_w: 1.0,
                    ortho_half_h: 1.0,
                },
                env: RtEnvironmentPayload {
                    sun_dir: [0.0, 1.0, 0.0],
                    sun_color: [1.0, 1.0, 1.0],
                    sun_intensity: 3.0,
                    sun_angular_radius_rad: 0.02,
                    sky_zenith: [0.02, 0.02, 0.04],
                    sky_horizon: [0.02, 0.02, 0.04],
                    ground_color: [0.01, 0.01, 0.01],
                    ibl_intensity: 0.05,
                    exposure: 1.0,
                    tone_mapping: "aces".to_string(),
                    shadows_enabled: true,
                    clip_plane: None,
                },
                max_bounces: 3,
                denoise: true,
                tile_offset_x: None,
                tile_offset_y: None,
                full_width: None,
                full_height: None,
            })
            .expect("rt_load_scene glass/mm");

            use tauri::ipc::IpcResponse as _;
            let resp = rt_render_step(Some(4)).expect("rt_render_step glass/mm");
            let bytes = match resp.body().expect("response body") {
                tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
                _ => panic!("expected raw binary IPC response"),
            };
            rt_dispose().expect("rt_dispose glass/mm");
            let idx = (16 * 32 + 16) * 4;
            [bytes[idx], bytes[idx + 1], bytes[idx + 2], bytes[idx + 3]]
        };

        // Shoot directly behind a glass pane vs opaque pane — check center wall brightness
        // Note: camera looks through the pane; with transmission=0.9, transmitted sun illuminates the wall behind.
        let through_glass = run_with_pane(0.9);
        assert!(
            through_glass[0] > 50,
            "wall behind transmissive glass at 30,000 mm should receive transmitted sunlight, got {through_glass:?}"
        );
    }

    #[test]
    #[ignore = "requires a GPU with hardware ray tracing (Vulkan VK_KHR_ray_query / Metal RT)"]
    fn tiled_subwindow_matches_full_frame_on_gpu() {
        let caps = rt_capabilities();
        assert!(caps.hardware_rt, "expected hardware RT GPU");

        let positions: Vec<f32> = vec![
            -2.0, 0.0, -2.0,
             2.0, 0.0, -2.0,
             2.0, 0.0,  2.0,
            -2.0, 0.0,  2.0,
        ];
        let normals: Vec<f32> = vec![0.0, 1.0, 0.0].repeat(4);
        let colors: Vec<f32> = vec![1.0; 12];
        let indices: Vec<u32> = vec![0, 1, 2, 0, 2, 3];
        let tri_mats: Vec<u32> = vec![0, 0];

        let make_payload = |w: u32, h: u32, ox: Option<u32>, oy: Option<u32>, fw: Option<u32>, fh: Option<u32>, denoise: bool| RtLoadScenePayload {
            width: w,
            height: h,
            positions_b64: encode_f32(&positions),
            normals_b64: encode_f32(&normals),
            colors_b64: encode_f32(&colors),
            uvs_b64: None,
            indices_b64: encode_u32(&indices),
            tri_mat_indices_b64: encode_u32(&tri_mats),
            tex_atlas: None,
            materials: vec![RtMaterialPayload {
                albedo: [0.8, 0.35, 0.25],
                roughness: 0.45,
                metalness: 0.1,
                emissive: [0.0, 0.0, 0.0],
                transmission: 0.0,
                ior: 1.5,
                opacity: 1.0,
                albedo_tex_index: -1,
                roughness_tex_index: -1,
                bump_tex_index: -1,
                uv_repeat: [1.0, 1.0],
                uv_offset: [0.0, 0.0],
            }],
            lights: vec![],
            camera: RtCameraPayload {
                kind: "perspective".to_string(),
                position: [0.0, 6.0, 0.0],
                right: [-1.0, 0.0, 0.0],
                up: [0.0, 0.0, 1.0],
                forward: [0.0, -1.0, 0.0],
                fov_rad: 0.9,
                aspect: 1.0,
                ortho_half_w: 1.0,
                ortho_half_h: 1.0,
            },
            env: RtEnvironmentPayload {
                sun_dir: [0.3, 0.9, 0.3],
                sun_color: [1.0, 0.95, 0.88],
                sun_intensity: 2.5,
                sun_angular_radius_rad: 0.02,
                sky_zenith: [0.2, 0.4, 0.8],
                sky_horizon: [0.7, 0.8, 0.95],
                ground_color: [0.1, 0.1, 0.1],
                ibl_intensity: 0.4,
                exposure: 1.0,
                tone_mapping: "aces".to_string(),
                shadows_enabled: true,
                clip_plane: None,
            },
            max_bounces: 2,
            denoise,
            tile_offset_x: ox,
            tile_offset_y: oy,
            full_width: fw,
            full_height: fh,
        };

        use tauri::ipc::IpcResponse as _;
        rt_load_scene(make_payload(64, 64, None, None, None, None, false)).expect("full load");
        let full_resp = rt_render_step(Some(4)).expect("full step");
        let full_bytes = match full_resp.body().expect("full body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
            _ => panic!("expected raw binary"),
        };
        rt_dispose().expect("full dispose");

        // Render bottom-right 32×32 tile at offset (32, 32) inside 64×64 frame.
        rt_load_scene(make_payload(32, 32, Some(32), Some(32), Some(64), Some(64), false)).expect("tile load");
        let tile_resp = rt_render_step(Some(4)).expect("tile step");
        let tile_bytes = match tile_resp.body().expect("tile body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
            _ => panic!("expected raw binary"),
        };
        rt_dispose().expect("tile dispose");

        let mut max_diff = 0i32;
        for y in 0..32usize {
            for x in 0..32usize {
                let fi = ((32 + y) * 64 + (32 + x)) * 4;
                let ti = (y * 32 + x) * 4;
                for c in 0..3 {
                    let d = (full_bytes[fi + c] as i32 - tile_bytes[ti + c] as i32).abs();
                    if d > max_diff {
                        max_diff = d;
                    }
                }
            }
        }
        assert_eq!(
            max_diff, 0,
            "raw tiled pixels should match full frame bit-for-bit (max_diff={max_diff})"
        );

        // Also verify denoised tile (with apron margin) matches full frame closely.
        rt_load_scene(make_payload(64, 64, None, None, None, None, true)).expect("full dn load");
        let full_dn_resp = rt_render_step(Some(4)).expect("full dn step");
        let full_dn_bytes = match full_dn_resp.body().expect("full dn body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
            _ => panic!("expected raw binary"),
        };
        rt_dispose().expect("full dn dispose");

        rt_load_scene(make_payload(48, 48, Some(16), Some(16), Some(64), Some(64), true)).expect("tile dn load");
        let tile_dn_resp = rt_render_step(Some(4)).expect("tile dn step");
        let tile_dn_bytes = match tile_dn_resp.body().expect("tile dn body") {
            tauri::ipc::InvokeResponseBody::Raw(b) => b.clone(),
            _ => panic!("expected raw binary"),
        };
        rt_dispose().expect("tile dn dispose");

        let mut max_dn_diff = 0i32;
        for y in 16..48usize {
            for x in 16..48usize {
                let fi = ((16 + y) * 64 + (16 + x)) * 4;
                let ti = (y * 48 + x) * 4;
                for c in 0..3 {
                    let d = (full_dn_bytes[fi + c] as i32 - tile_dn_bytes[ti + c] as i32).abs();
                    if d > max_dn_diff {
                        max_dn_diff = d;
                    }
                }
            }
        }
        eprintln!("tiled RT verification: raw max_diff={max_diff}, denoised (16px apron) max_diff={max_dn_diff}");
        // Global AI denoisers (OptiX) compute full-frame exposure/context so small deltas can occur;
        // WGSL À-Trous is strictly local. Verify close visual match across the tile interior.
        let tol = if caps.denoiser == "optix-ai" { 24 } else { 4 };
        assert!(
            max_dn_diff <= tol,
            "interior denoised tile pixels should match full frame closely (max_dn_diff={max_dn_diff}, tol={tol})"
        );
    }
}
