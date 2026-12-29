//! Optional runtime NVIDIA OptiX 7.3 AI Denoiser (ABI 47).
//!
//! Dynamically loads the user's installed NVIDIA driver libraries
//! (`libcuda.so.1` + `libnvoptix.so.1` on Linux, `nvcuda.dll` + `nvoptix.dll`
//! on Windows) with zero proprietary SDK/DLL bundling and zero extra transitive
//! crates. Falls back cleanly to the WGSL À-Trous denoiser when unavailable.

#[cfg(any(target_os = "linux", target_os = "windows"))]
mod imp {
    use libloading::Library;
    use std::ffi::{c_char, c_int, c_uint, c_void};
    use std::mem::size_of;
    use std::ptr::{null, null_mut};

    const OPTIX_ABI_VERSION: c_int = 47;
    const OPTIX_TABLE_LEN: usize = 38;
    const OPTIX_DENOISER_MODEL_KIND_HDR: c_uint = 0x2342;
    const OPTIX_PIXEL_FORMAT_FLOAT4: c_uint = 0x2204;

    const SLOT_DEVICE_CONTEXT_CREATE: usize = 2;
    const SLOT_DEVICE_CONTEXT_DESTROY: usize = 3;
    const SLOT_DENOISER_CREATE: usize = 30;
    const SLOT_DENOISER_DESTROY: usize = 31;
    const SLOT_DENOISER_COMPUTE_MEM: usize = 32;
    const SLOT_DENOISER_SETUP: usize = 33;
    const SLOT_DENOISER_INVOKE: usize = 34;

    #[cfg(target_os = "linux")]
    const CUDA_LIB_NAME: &str = "libcuda.so.1";
    #[cfg(target_os = "linux")]
    const OPTIX_LIB_NAME: &str = "libnvoptix.so.1";

    #[cfg(target_os = "windows")]
    const CUDA_LIB_NAME: &str = "nvcuda.dll";
    #[cfg(target_os = "windows")]
    const OPTIX_LIB_NAME: &str = "nvoptix.dll";

    #[repr(C)]
    struct OptixDenoiserOptions {
        guide_albedo: c_uint,
        guide_normal: c_uint,
    }

    #[repr(C)]
    #[derive(Default)]
    struct OptixDenoiserSizes {
        state_size_in_bytes: usize,
        with_overlap_scratch_size_in_bytes: usize,
        without_overlap_scratch_size_in_bytes: usize,
        overlap_window_size_in_pixels: c_uint,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct OptixImage2D {
        data: u64,
        width: c_uint,
        height: c_uint,
        row_stride_in_bytes: c_uint,
        pixel_stride_in_bytes: c_uint,
        format: c_uint,
    }

    #[repr(C)]
    struct OptixDenoiserGuideLayer {
        albedo: OptixImage2D,
        normal: OptixImage2D,
        flow: OptixImage2D,
    }

    #[repr(C)]
    struct OptixDenoiserLayer {
        input: OptixImage2D,
        previous_output: OptixImage2D,
        output: OptixImage2D,
    }

    #[repr(C)]
    struct OptixDenoiserParams {
        denoise_alpha: c_uint,
        hdr_intensity: u64,
        blend_factor: f32,
        hdr_average_color: u64,
    }

    type FnCuInit = unsafe extern "C" fn(c_uint) -> c_int;
    type FnCuDeviceGet = unsafe extern "C" fn(*mut c_int, c_int) -> c_int;
    type FnCuCtxCreate = unsafe extern "C" fn(*mut *mut c_void, c_uint, c_int) -> c_int;
    type FnCuCtxSetCurrent = unsafe extern "C" fn(*mut c_void) -> c_int;
    type FnCuCtxDestroy = unsafe extern "C" fn(*mut c_void) -> c_int;
    type FnCuMemAlloc = unsafe extern "C" fn(*mut u64, usize) -> c_int;
    type FnCuMemFree = unsafe extern "C" fn(u64) -> c_int;
    type FnCuMemcpyHtoD = unsafe extern "C" fn(u64, *const c_void, usize) -> c_int;
    type FnCuMemcpyDtoH = unsafe extern "C" fn(*mut c_void, u64, usize) -> c_int;
    type FnCuStreamSynchronize = unsafe extern "C" fn(*mut c_void) -> c_int;

    type FnOptixQueryTable =
        unsafe extern "C" fn(c_int, c_uint, *const c_void, *const c_void, *mut *const c_void, usize) -> c_int;
    type FnOptixCtxCreate = unsafe extern "C" fn(*mut c_void, *const c_void, *mut *mut c_void) -> c_int;
    type FnOptixCtxDestroy = unsafe extern "C" fn(*mut c_void) -> c_int;
    type FnOptixDnCreate =
        unsafe extern "C" fn(*mut c_void, c_uint, *const OptixDenoiserOptions, *mut *mut c_void) -> c_int;
    type FnOptixDnDestroy = unsafe extern "C" fn(*mut c_void) -> c_int;
    type FnOptixDnComputeMem =
        unsafe extern "C" fn(*mut c_void, c_uint, c_uint, *mut OptixDenoiserSizes) -> c_int;
    type FnOptixDnSetup =
        unsafe extern "C" fn(*mut c_void, *mut c_void, c_uint, c_uint, u64, usize, u64, usize) -> c_int;
    type FnOptixDnInvoke = unsafe extern "C" fn(
        *mut c_void,
        *mut c_void,
        *const OptixDenoiserParams,
        u64,
        usize,
        *const OptixDenoiserGuideLayer,
        *const OptixDenoiserLayer,
        c_uint,
        c_uint,
        c_uint,
        u64,
        usize,
    ) -> c_int;

    unsafe fn load_sym<T: Copy>(lib: &Library, name: &[u8]) -> Option<T> {
        let sym = lib.get::<T>(name).ok()?;
        Some(*sym)
    }

    pub struct OptixDenoiser {
        cu_ctx: *mut c_void,
        optix_ctx: *mut c_void,
        denoiser: *mut c_void,
        // CUDA driver API function pointers
        cu_ctx_set_current: FnCuCtxSetCurrent,
        cu_ctx_destroy: FnCuCtxDestroy,
        cu_mem_alloc: FnCuMemAlloc,
        cu_mem_free: FnCuMemFree,
        cu_memcpy_htod: FnCuMemcpyHtoD,
        cu_memcpy_dtoh: FnCuMemcpyDtoH,
        cu_stream_sync: FnCuStreamSynchronize,
        // OptiX ABI 47 function pointers
        optix_ctx_destroy: FnOptixCtxDestroy,
        optix_dn_destroy: FnOptixDnDestroy,
        optix_dn_compute_mem: FnOptixDnComputeMem,
        optix_dn_setup: FnOptixDnSetup,
        optix_dn_invoke: FnOptixDnInvoke,
        // Cached device buffers sized for (alloc_w, alloc_h)
        alloc_w: u32,
        alloc_h: u32,
        state_ptr: u64,
        state_bytes: usize,
        scratch_ptr: u64,
        scratch_bytes: usize,
        in_ptr: u64,
        alb_ptr: u64,
        nrm_ptr: u64,
        out_ptr: u64,
        img_bytes: usize,
        // Keep dynamic libraries loaded until after Drop destroys contexts.
        _optix_lib: Library,
        _cuda_lib: Library,
    }

    // All access is serialized through a Mutex and binds cu_ctx on each call.
    unsafe impl Send for OptixDenoiser {}

    impl OptixDenoiser {
        pub fn try_create() -> Option<Self> {
            unsafe {
                let cuda_lib = Library::new(CUDA_LIB_NAME).ok()?;
                let optix_lib = Library::new(OPTIX_LIB_NAME).ok()?;

                let cu_init: FnCuInit = load_sym(&cuda_lib, b"cuInit\0")?;
                let cu_device_get: FnCuDeviceGet = load_sym(&cuda_lib, b"cuDeviceGet\0")?;
                let cu_ctx_create: FnCuCtxCreate = load_sym(&cuda_lib, b"cuCtxCreate_v2\0")?;
                let cu_ctx_set_current: FnCuCtxSetCurrent =
                    load_sym(&cuda_lib, b"cuCtxSetCurrent\0")?;
                let cu_ctx_destroy: FnCuCtxDestroy = load_sym(&cuda_lib, b"cuCtxDestroy_v2\0")?;
                let cu_mem_alloc: FnCuMemAlloc = load_sym(&cuda_lib, b"cuMemAlloc_v2\0")?;
                let cu_mem_free: FnCuMemFree = load_sym(&cuda_lib, b"cuMemFree_v2\0")?;
                let cu_memcpy_htod: FnCuMemcpyHtoD = load_sym(&cuda_lib, b"cuMemcpyHtoD_v2\0")?;
                let cu_memcpy_dtoh: FnCuMemcpyDtoH = load_sym(&cuda_lib, b"cuMemcpyDtoH_v2\0")?;
                let cu_stream_sync: FnCuStreamSynchronize =
                    load_sym(&cuda_lib, b"cuStreamSynchronize\0")?;

                let query_table: FnOptixQueryTable =
                    load_sym(&optix_lib, b"optixQueryFunctionTable\0")?;

                if cu_init(0) != 0 {
                    return None;
                }
                let mut dev: c_int = 0;
                if cu_device_get(&mut dev, 0) != 0 {
                    return None;
                }
                let mut cu_ctx: *mut c_void = null_mut();
                if cu_ctx_create(&mut cu_ctx, 0, dev) != 0 || cu_ctx.is_null() {
                    return None;
                }

                let mut table: [*const c_void; OPTIX_TABLE_LEN] = [null(); OPTIX_TABLE_LEN];
                let q_rc = query_table(
                    OPTIX_ABI_VERSION,
                    0,
                    null(),
                    null(),
                    table.as_mut_ptr(),
                    OPTIX_TABLE_LEN * size_of::<*const c_void>(),
                );
                if q_rc != 0
                    || table[SLOT_DEVICE_CONTEXT_CREATE].is_null()
                    || table[SLOT_DEVICE_CONTEXT_DESTROY].is_null()
                    || table[SLOT_DENOISER_CREATE].is_null()
                    || table[SLOT_DENOISER_DESTROY].is_null()
                    || table[SLOT_DENOISER_COMPUTE_MEM].is_null()
                    || table[SLOT_DENOISER_SETUP].is_null()
                    || table[SLOT_DENOISER_INVOKE].is_null()
                {
                    let _ = cu_ctx_destroy(cu_ctx);
                    return None;
                }

                let optix_ctx_create: FnOptixCtxCreate =
                    std::mem::transmute(table[SLOT_DEVICE_CONTEXT_CREATE]);
                let optix_ctx_destroy: FnOptixCtxDestroy =
                    std::mem::transmute(table[SLOT_DEVICE_CONTEXT_DESTROY]);
                let optix_dn_create: FnOptixDnCreate =
                    std::mem::transmute(table[SLOT_DENOISER_CREATE]);
                let optix_dn_destroy: FnOptixDnDestroy =
                    std::mem::transmute(table[SLOT_DENOISER_DESTROY]);
                let optix_dn_compute_mem: FnOptixDnComputeMem =
                    std::mem::transmute(table[SLOT_DENOISER_COMPUTE_MEM]);
                let optix_dn_setup: FnOptixDnSetup =
                    std::mem::transmute(table[SLOT_DENOISER_SETUP]);
                let optix_dn_invoke: FnOptixDnInvoke =
                    std::mem::transmute(table[SLOT_DENOISER_INVOKE]);

                let mut optix_ctx: *mut c_void = null_mut();
                if optix_ctx_create(cu_ctx, null(), &mut optix_ctx) != 0 || optix_ctx.is_null() {
                    let _ = cu_ctx_destroy(cu_ctx);
                    return None;
                }

                let opts = OptixDenoiserOptions {
                    guide_albedo: 1,
                    guide_normal: 1,
                };
                let mut denoiser: *mut c_void = null_mut();
                if optix_dn_create(optix_ctx, OPTIX_DENOISER_MODEL_KIND_HDR, &opts, &mut denoiser)
                    != 0
                    || denoiser.is_null()
                {
                    let _ = optix_ctx_destroy(optix_ctx);
                    let _ = cu_ctx_destroy(cu_ctx);
                    return None;
                }

                let _ = null::<c_char>();

                Some(Self {
                    cu_ctx,
                    optix_ctx,
                    denoiser,
                    cu_ctx_set_current,
                    cu_ctx_destroy,
                    cu_mem_alloc,
                    cu_mem_free,
                    cu_memcpy_htod,
                    cu_memcpy_dtoh,
                    cu_stream_sync,
                    optix_ctx_destroy,
                    optix_dn_destroy,
                    optix_dn_compute_mem,
                    optix_dn_setup,
                    optix_dn_invoke,
                    alloc_w: 0,
                    alloc_h: 0,
                    state_ptr: 0,
                    state_bytes: 0,
                    scratch_ptr: 0,
                    scratch_bytes: 0,
                    in_ptr: 0,
                    alb_ptr: 0,
                    nrm_ptr: 0,
                    out_ptr: 0,
                    img_bytes: 0,
                    _optix_lib: optix_lib,
                    _cuda_lib: cuda_lib,
                })
            }
        }

        unsafe fn free_buffers(&mut self) {
            for ptr in [
                &mut self.state_ptr,
                &mut self.scratch_ptr,
                &mut self.in_ptr,
                &mut self.alb_ptr,
                &mut self.nrm_ptr,
                &mut self.out_ptr,
            ] {
                if *ptr != 0 {
                    let _ = (self.cu_mem_free)(*ptr);
                    *ptr = 0;
                }
            }
            self.alloc_w = 0;
            self.alloc_h = 0;
            self.state_bytes = 0;
            self.scratch_bytes = 0;
            self.img_bytes = 0;
        }

        unsafe fn ensure_buffers(&mut self, width: u32, height: u32) -> Result<(), String> {
            if self.alloc_w == width && self.alloc_h == height && self.state_ptr != 0 {
                return Ok(());
            }
            self.free_buffers();

            let mut sizes = OptixDenoiserSizes::default();
            let rc = (self.optix_dn_compute_mem)(self.denoiser, width, height, &mut sizes);
            if rc != 0 {
                return Err(format!("optixDenoiserComputeMemoryResources failed ({rc})"));
            }

            let state_bytes = sizes.state_size_in_bytes.max(1);
            let scratch_bytes = sizes.without_overlap_scratch_size_in_bytes.max(1);
            let img_bytes = (width as usize)
                .checked_mul(height as usize)
                .and_then(|p| p.checked_mul(16))
                .ok_or_else(|| "OptiX buffer size overflow".to_string())?;

            let cu_mem_alloc = self.cu_mem_alloc;
            let alloc = |bytes: usize, label: &str| -> Result<u64, String> {
                let mut ptr: u64 = 0;
                let rc = cu_mem_alloc(&mut ptr, bytes);
                if rc != 0 || ptr == 0 {
                    return Err(format!("cuMemAlloc_v2 failed for {label} ({rc})"));
                }
                Ok(ptr)
            };

            self.state_ptr = alloc(state_bytes, "state")?;
            self.scratch_ptr = alloc(scratch_bytes, "scratch").inspect_err(|_| {
                let _ = self.free_buffers();
            })?;
            self.in_ptr = alloc(img_bytes, "input").inspect_err(|_| {
                let _ = self.free_buffers();
            })?;
            self.alb_ptr = alloc(img_bytes, "albedo").inspect_err(|_| {
                let _ = self.free_buffers();
            })?;
            self.nrm_ptr = alloc(img_bytes, "normal").inspect_err(|_| {
                let _ = self.free_buffers();
            })?;
            self.out_ptr = alloc(img_bytes, "output").inspect_err(|_| {
                let _ = self.free_buffers();
            })?;

            let rc_setup = (self.optix_dn_setup)(
                self.denoiser,
                null_mut(),
                width,
                height,
                self.state_ptr,
                state_bytes,
                self.scratch_ptr,
                scratch_bytes,
            );
            if rc_setup != 0 {
                self.free_buffers();
                return Err(format!("optixDenoiserSetup failed ({rc_setup})"));
            }

            self.alloc_w = width;
            self.alloc_h = height;
            self.state_bytes = state_bytes;
            self.scratch_bytes = scratch_bytes;
            self.img_bytes = img_bytes;
            Ok(())
        }

        pub fn denoise_rgba_f32(
            &mut self,
            width: u32,
            height: u32,
            color: &[f32],
            albedo: &[f32],
            normal: &[f32],
        ) -> Result<Vec<f32>, String> {
            let expected = (width as usize)
                .checked_mul(height as usize)
                .and_then(|p| p.checked_mul(4))
                .ok_or_else(|| "image dimensions overflow".to_string())?;
            if color.len() != expected || albedo.len() != expected || normal.len() != expected {
                return Err(format!(
                    "expected {expected} floats per buffer, got color={}, albedo={}, normal={}",
                    color.len(),
                    albedo.len(),
                    normal.len()
                ));
            }
            if width == 0 || height == 0 {
                return Err("image dimensions must be non-zero".to_string());
            }

            // Sanitize inputs to avoid NaN/Inf propagating through Tensor Core convolutions.
            let mut safe_color = Vec::with_capacity(expected);
            let mut safe_albedo = Vec::with_capacity(expected);
            let mut safe_normal = Vec::with_capacity(expected);
            for i in 0..expected {
                let c = color[i];
                safe_color.push(if c.is_finite() { c.clamp(0.0, 64.0) } else { 0.0 });
                let a = albedo[i];
                safe_albedo.push(if a.is_finite() { a.clamp(0.0, 1.0) } else { 0.0 });
                let n = normal[i];
                safe_normal.push(if n.is_finite() { n.clamp(-1.0, 1.0) } else { 0.0 });
            }

            unsafe {
                let rc_ctx = (self.cu_ctx_set_current)(self.cu_ctx);
                if rc_ctx != 0 {
                    return Err(format!("cuCtxSetCurrent failed ({rc_ctx})"));
                }
                self.ensure_buffers(width, height)?;

                let bytes = self.img_bytes;
                for (dst, src, label) in [
                    (self.in_ptr, safe_color.as_ptr(), "color"),
                    (self.alb_ptr, safe_albedo.as_ptr(), "albedo"),
                    (self.nrm_ptr, safe_normal.as_ptr(), "normal"),
                ] {
                    let rc = (self.cu_memcpy_htod)(dst, src as *const c_void, bytes);
                    if rc != 0 {
                        return Err(format!("cuMemcpyHtoD_v2 failed for {label} ({rc})"));
                    }
                }

                let mk_img = |data: u64| OptixImage2D {
                    data,
                    width,
                    height,
                    row_stride_in_bytes: width * 16,
                    pixel_stride_in_bytes: 16,
                    format: OPTIX_PIXEL_FORMAT_FLOAT4,
                };

                let guide = OptixDenoiserGuideLayer {
                    albedo: mk_img(self.alb_ptr),
                    normal: mk_img(self.nrm_ptr),
                    flow: OptixImage2D::default(),
                };
                let layer = OptixDenoiserLayer {
                    input: mk_img(self.in_ptr),
                    previous_output: OptixImage2D::default(),
                    output: mk_img(self.out_ptr),
                };
                let params = OptixDenoiserParams {
                    denoise_alpha: 0,
                    hdr_intensity: 0,
                    blend_factor: 0.0,
                    hdr_average_color: 0,
                };

                let rc_inv = (self.optix_dn_invoke)(
                    self.denoiser,
                    null_mut(),
                    &params,
                    self.state_ptr,
                    self.state_bytes,
                    &guide,
                    &layer,
                    1,
                    0,
                    0,
                    self.scratch_ptr,
                    self.scratch_bytes,
                );
                if rc_inv != 0 {
                    return Err(format!("optixDenoiserInvoke failed ({rc_inv})"));
                }

                let rc_sync = (self.cu_stream_sync)(null_mut());
                if rc_sync != 0 {
                    return Err(format!("cuStreamSynchronize failed ({rc_sync})"));
                }

                let mut out = vec![0.0f32; expected];
                let rc_dtoh =
                    (self.cu_memcpy_dtoh)(out.as_mut_ptr() as *mut c_void, self.out_ptr, bytes);
                if rc_dtoh != 0 {
                    return Err(format!("cuMemcpyDtoH_v2 failed ({rc_dtoh})"));
                }

                for (i, v) in out.iter_mut().enumerate() {
                    if i % 4 == 3 {
                        *v = 1.0;
                    } else if v.is_finite() {
                        *v = v.clamp(0.0, 64.0);
                    } else {
                        *v = 0.0;
                    }
                }
                Ok(out)
            }
        }
    }

    impl Drop for OptixDenoiser {
        fn drop(&mut self) {
            unsafe {
                let _ = (self.cu_ctx_set_current)(self.cu_ctx);
                self.free_buffers();
                if !self.denoiser.is_null() {
                    let _ = (self.optix_dn_destroy)(self.denoiser);
                    self.denoiser = null_mut();
                }
                if !self.optix_ctx.is_null() {
                    let _ = (self.optix_ctx_destroy)(self.optix_ctx);
                    self.optix_ctx = null_mut();
                }
                if !self.cu_ctx.is_null() {
                    let _ = (self.cu_ctx_destroy)(self.cu_ctx);
                    self.cu_ctx = null_mut();
                }
            }
        }
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
mod imp {
    pub struct OptixDenoiser;

    impl OptixDenoiser {
        pub fn try_create() -> Option<Self> {
            None
        }

        pub fn denoise_rgba_f32(
            &mut self,
            _width: u32,
            _height: u32,
            _color: &[f32],
            _albedo: &[f32],
            _normal: &[f32],
        ) -> Result<Vec<f32>, String> {
            Err("NVIDIA OptiX AI denoiser is unavailable on this platform".to_string())
        }
    }
}

pub use imp::OptixDenoiser;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_never_panics() {
        let dn = OptixDenoiser::try_create();
        drop(dn);
    }

    #[test]
    fn optix_ai_denoise_smooths_noise_when_available() {
        let Some(mut dn) = OptixDenoiser::try_create() else {
            eprintln!("skipping OptiX AI denoiser test: driver library unavailable");
            return;
        };

        let w = 64u32;
        let h = 64u32;
        let px = (w * h) as usize;
        let mut color = vec![0.0f32; px * 4];
        let mut albedo = vec![0.0f32; px * 4];
        let mut normal = vec![0.0f32; px * 4];

        let mut seed: u32 = 0x1234_5678;
        let mut next_f32 = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            (seed as f32) / (u32::MAX as f32)
        };

        for y in 0..h {
            for x in 0..w {
                let i = ((y * w + x) * 4) as usize;
                let noise = next_f32();
                // Unstructured Monte Carlo-style HDR noise around mean 0.50
                let v = 0.1 + 0.8 * noise;
                color[i] = v;
                color[i + 1] = v * 0.5;
                color[i + 2] = 0.2;
                color[i + 3] = 1.0;

                albedo[i] = 0.7;
                albedo[i + 1] = 0.4;
                albedo[i + 2] = 0.2;
                albedo[i + 3] = 1.0;

                normal[i] = 0.0;
                normal[i + 1] = 0.0;
                normal[i + 2] = 1.0;
                normal[i + 3] = 0.0;
            }
        }

        let out = dn
            .denoise_rgba_f32(w, h, &color, &albedo, &normal)
            .expect("OptiX AI denoise should succeed");
        assert_eq!(out.len(), px * 4);
        assert!(out.iter().all(|v| v.is_finite()));

        // Measure red-channel std-dev in the interior (16..48) before vs after OptiX AI denoising.
        let stats = |buf: &[f32]| {
            let mut vals = Vec::new();
            for y in 16..48 {
                for x in 16..48 {
                    vals.push(buf[((y * w + x) * 4) as usize]);
                }
            }
            let mean = vals.iter().sum::<f32>() / vals.len() as f32;
            let var = vals.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / vals.len() as f32;
            (mean, var.sqrt())
        };
        let (in_mean, in_std) = stats(&color);
        let (out_mean, out_std) = stats(&out);
        eprintln!(
            "OptiX AI MC denoise: in_mean={in_mean:.3} in_std={in_std:.3} -> out_mean={out_mean:.3} out_std={out_std:.3}"
        );
        assert!(
            out_std < in_std * 0.65,
            "expected AI denoiser to significantly reduce MC noise variance (in_std={in_std:.3}, out_std={out_std:.3})"
        );
        assert!(
            (out_mean - in_mean).abs() < 0.15,
            "expected denoised mean near input mean (in={in_mean:.3}, out={out_mean:.3})"
        );
    }
}
