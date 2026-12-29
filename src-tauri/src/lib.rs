mod appmenu;
mod bundled_licences;
mod closeguard;
mod commands;
mod convert;
mod launch;
mod licensing;
mod mdns;
mod optix_denoiser;
mod raytrace;
mod recovery;
mod relaunch;
mod spell;
/// ⚠ VENDORED — see the banner in the file. Fix it in amalgative-support/updater.
mod updater;
/// ⚠⚠ VENDORED from `amalgative_editor` — see `src/ipc/printDrift.test.ts`.
mod print;

/// Turn off WebKitGTK's DMA-BUF renderer when the NVIDIA driver is loaded.
///
/// ✅ **VERIFIED ON REAL HARDWARE 2026-08-20** — the first time, on the developer's own
/// display. `WEBKIT_DISABLE_DMABUF_RENDERER=0` (forcing the broken path on) gave
/// a blank screen; unset, letting the detection below run, gave the full UI.
/// **Both halves**, so the fault is real here and this fixes it.
///
/// ⚠ **That screen was GRAY, not white** — and the driver was `610.57.04`, not the
/// `610.43.03` named below. The symptom is "the webview never paints"; the shade
/// it lands on is not the identifying feature and should not be used as one.
///
/// ⚠⚠ **Without this the app boots to a blank (white or gray) window on an
/// NVIDIA host.** The
/// native chrome appears, the web contents never composite, and the only thing on
/// stderr is `Failed to create GBM buffer of size 1280x800: Invalid argument`:
/// WebKit's DMA-BUF path cannot allocate GBM buffers against NVIDIA's driver.
/// Nothing in the app is wrong and nothing logs an error of its own, which is
/// what makes it read as "the build is broken".
///
/// ⚠ **The OPEN kernel module is affected too** — this was found against
/// `NVIDIA UNIX Open Kernel Module 610.43.03`, not the proprietary one. Both
/// create the paths below, which is why neither is singled out.
///
/// ⚠ **Set HERE rather than in a wrapper script or the bundled `.desktop`**,
/// because those each fix one way of starting the app: a wrapper is user-local
/// and a `.desktop` `Exec=env …` covers the menu but not the AppImage run from a
/// terminal. This runs before the webview exists, so every launch path is
/// covered by construction.
///
/// ⚠ **Gated on the driver, not applied unconditionally.** The DMA-BUF renderer
/// is a real optimisation everywhere it works — including on `nouveau`, which
/// does not create these paths — so disabling it for everyone would cost every
/// other user to fix this one. `/proc/driver/nvidia/version` is created only by
/// NVIDIA's own kernel modules, which is exactly the discriminator wanted.
///
/// ⚠ **An explicit setting always wins.** Someone debugging this — including the
/// clean-environment launch that has to happen before any GUI build is believed
/// — must be able to force the renderer back on with
/// `WEBKIT_DISABLE_DMABUF_RENDERER=0` and see the white window again.
#[cfg(target_os = "linux")]
fn disable_dmabuf_renderer_on_nvidia() {
    if nvidia_driver_present(std::path::Path::new("/")) && std::env::var_os(DMABUF_VAR).is_none() {
        std::env::set_var(DMABUF_VAR, "1");
    }
}

#[cfg(target_os = "linux")]
const DMABUF_VAR: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// Is NVIDIA's own kernel module loaded, judged from `root`?
///
/// ⚠ **Takes the filesystem root so it can be TESTED**, which is the whole reason
/// it is a function rather than two `.exists()` calls inline: the alternative is a
/// decision that can only be exercised on a machine that already has the hardware,
/// and this one has to be right on machines nobody here can run it on.
///
/// Both paths, because they fail in different directions: `/proc/driver/nvidia` is
/// absent when `procfs` is not mounted the way a container expects, and
/// `/sys/module/nvidia_drm` is the module that actually owns the GBM path. Neither
/// is created by `nouveau`, which renders through DMA-BUF perfectly well.
#[cfg(target_os = "linux")]
fn nvidia_driver_present(root: &std::path::Path) -> bool {
    root.join("proc/driver/nvidia/version").exists() || root.join("sys/module/nvidia_drm").exists()
}

/// Does this desktop ask GTK for a DARK theme, judged from `config_home`?
///
/// ⚠ **Takes the config directory so it can be TESTED**, rather than reading a
/// fixed path — otherwise the only way to find out the detection is wrong is for
/// somebody to get a white dialog.
///
/// `gtk-3.0/settings.ini` is GTK's OWN signal and what a desktop writes when its
/// dark mode is switched on — KDE writes it, and it is what an unbundled GTK app
/// reads. Deliberately not `gsettings`: that spawns a process at every launch to
/// learn something already sitting in a file.
#[cfg(target_os = "linux")]
fn prefers_dark_gtk(config_home: &std::path::Path) -> bool {
    let Ok(text) = std::fs::read_to_string(config_home.join("gtk-3.0/settings.ini")) else {
        return false;
    };
    text.lines().any(|line| {
        let l: String = line.chars().filter(|c| !c.is_whitespace()).collect();
        l == "gtk-application-prefer-dark-theme=true" || l == "gtk-application-prefer-dark-theme=1"
    })
}

/// Follow the desktop's dark preference for GTK's own windows — the file dialogs.
///
/// ⚠⚠ **The AppImage's bundled AppRun hook gets this wrong, and it is not our
/// code.** `linuxdeploy-plugin-gtk.sh` picks the variant with
/// `gsettings get org.gnome.desktop.interface gtk-theme | grep -qi dark` — it
/// tests the theme's NAME for the substring "dark". A desktop in dark mode
/// reports `gtk-theme 'Adwaita'` and `color-scheme 'prefer-dark'`; the name says
/// nothing, so the hook picks `light` and `export`s it. **An explicit
/// `GTK_THEME` beats `settings.ini`**, so the bundle actively overrides the
/// user's own GTK configuration and Open/Save come up white against a dark app.
/// Reported from the Linux build with a screenshot of a white file chooser.
///
/// ⚠ **Only the hook's GUESS is corrected.** If the variant is already dark, or
/// the drafter set `APPIMAGE_GTK_THEME` (the hook's documented override) or a
/// `GTK_THEME` of their own whose variant is not `:light`, nothing here touches
/// it. The theme NAME is kept and only the variant changes, so this stays a
/// correction rather than a second opinion about which theme to use.
///
/// ⚠ **The DESKTOP is followed, not Draft's own theme**, and that is deliberate:
/// this styles the FILE DIALOG, which is a system window. Someone on a light
/// desktop should get a light file chooser even while Draft is dark, because
/// every other Open dialog they meet that day will be light.
#[cfg(target_os = "linux")]
fn follow_desktop_gtk_theme() {
    if std::env::var_os("APPIMAGE_GTK_THEME").is_some() {
        return;
    }
    let Some(config_home) = std::env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".config")))
    else {
        return;
    };
    if !prefers_dark_gtk(&config_home) {
        return;
    }
    let current = std::env::var("GTK_THEME").unwrap_or_default();
    if !current.is_empty() && !current.ends_with(":light") {
        return;
    }
    let base = match current.split(':').next() {
        Some(name) if !name.is_empty() => name.to_string(),
        _ => "Adwaita".to_string(),
    };
    std::env::set_var("GTK_THEME", format!("{base}:dark"));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before the builder: the variable is read when the webview is created, and
    // this is the last moment that is certain to be ahead of it.
    #[cfg(target_os = "linux")]
    disable_dmabuf_renderer_on_nvidia();
    // Likewise ahead of GTK reading its theme.
    #[cfg(target_os = "linux")]
    follow_desktop_gtk_theme();

    // ⚠ Read BEFORE the builder: the single-instance plugin's setup ends a second
    // launch, and a first launch's files must already be queued when the page asks.
    let launched = launch::from_this_process();

    tauri::Builder::default()
        /*
         * ⚠⚠ FIRST, as the plugin's documentation requires: a second launch is
         * stopped during this plugin's setup, before any other plugin or the
         * window starts, and its argv and working directory arrive here in the
         * FIRST process instead (`launch.rs`). Linux finds the first process on
         * the D-Bus session bus; with no session bus it starts a second Draft,
         * as before the plugin.
         */
        .plugin(tauri_plugin_single_instance::init(launch::second_instance))
        .manage(launch::Pending::new(launched))
        // ⚠⚠ The close guard — see `closeguard.rs` for why RUST decides it and
        // the JS `onCloseRequested` does not.
        /*
         * ⚠⚠ The native menu's ONLY job is to say WHICH row was chosen. The action
         * lives in the frontend, which owns the tree that built this menu — see
         * `appmenu.rs`. Nothing here maps an id to behaviour, so the two cannot
         * disagree about what a row does.
         *
         * ⚠ The id IS a Draft command id, so the frontend runs it through the
         * registry exactly as the in-window menu does.
         */
        .on_menu_event(|app, event| {
            use tauri::Emitter;
            let _ = app.emit("native-menu", event.id().0.clone());
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !closeguard::may_close_now() {
                    api.prevent_close();
                    // ⚠ Best effort, deliberately NOT on the safety path: if
                    // this never arrives the window still refuses and QUIT still
                    // works. It only supplies the sentence.
                    use tauri::Emitter;
                    let _ = window.emit("draft://close-refused", ());
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        // ⚠⚠ `relaunch()` lives here, and the UPDATER needs it on Linux. The
        // updater plugin's `install()` exits the process only on WINDOWS (its
        // `std::process::exit(0)` sits in the ShellExecuteW branch); the
        // AppImage path writes the new file and RETURNS, so without this the
        // app went on running the old version after promising a restart.
        .plugin(tauri_plugin_process::init())
        // ⚠ Desktop only. The updater plugin does not build for mobile targets,
        // and `updates.md` §4's matrix has no mobile row — the platforms that
        // self-update are the three desktop ones.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let win_cfg = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "missing main window config"))?;
            tauri::WebviewWindowBuilder::from_config(app.handle(), &win_cfg)?
                .on_web_resource_request(|_req, resp| {
                    resp.headers_mut().insert(
                        tauri::http::header::CACHE_CONTROL,
                        tauri::http::HeaderValue::from_static("no-store"),
                    );
                })
                .build()?;
            Ok(())
        })
        /*
         * ⚠ `appmenu::set_app_menu` is registered unconditionally, and the PLATFORM
         * GATE IS AT THE CALL SITE in `src/ui/nativeMenu.ts` — Windows and Linux
         * never invoke it. The macro does not accept a cfg attribute on its
         * entries, so gating it here is not an option.
         *
         * ⛔⛔ THIS COMMENT LIVES OUTSIDE THE MACRO, AND AVOIDS TWO TOKENS ON
         * PURPOSE. The seam guards locate the handler list by its opening text and
         * then read to the first closing bracket, so inside the macro any `]` -
         * a cfg attribute spelled out, say - truncates the scan and the guard
         * reads ZERO commands. Twice while writing this: first the attribute, then
         * this very note, which quoted the opening text and so became what the
         * scanner anchored on, making the macro name itself look like a command.
         * A comment describing a scanner's fragility is still input to it.
         */
        .invoke_handler(tauri::generate_handler![
            appmenu::set_app_menu,
            commands::amdr_open,
            commands::amdr_write,
            commands::amdr_read,
            commands::amdr_append_versions,
            commands::amdr_read_versions,
            commands::ambd_open,
            commands::ambd_write,
            commands::ambd_read,
            commands::settings_load,
            commands::settings_save,
            commands::settings_backup_load,
            commands::settings_backup_save,
            commands::settings_quarantine,
            licensing::license_load,
            licensing::license_save,
            licensing::license_path,
            licensing::license_os_user,
            licensing::license_quit,
            licensing::license_open_external,
            bundled_licences::bundled_licences,
            commands::keybindings_load,
            commands::keybindings_save,
            commands::config_paths,
            commands::reveal_path,
            closeguard::set_unsaved,
            closeguard::allow_next_close,
            spell::set_spell_checking,
            commands::secrets_load,
            commands::secrets_save,
            commands::profiles_load,
            commands::profiles_save,
            commands::recent_load,
            commands::recent_save,
            commands::plugin_consent_load,
            commands::plugin_consent_save,
            commands::read_text_file,
            commands::write_text_file,
            commands::write_file_bytes,
            commands::print_staging_path,
            commands::graph_staging_path,
            commands::open_in_external_editor,
            commands::font_for,
            commands::fonts_available,
            print::printers_list,
            print::print_spool,
            print::printer_input_slots,
            print::printer_default_input_slot,
            print::printer_imageable_areas,
            commands::list_dir,
            commands::user_places,
            updater::install_source,
            commands::canonical_path,
            commands::path_exists,
            commands::parent_dir,
            commands::make_dir,
            commands::templates_dir_ensure,
            commands::is_dir,
            commands::rename_path,
            commands::delete_path,
            commands::create_file,
            commands::amdr_version_summary,
            convert::read_file_base64,
            recovery::recovery_begin,
            recovery::recovery_write,
            recovery::recovery_delete,
            recovery::recovery_list,
            recovery::recovery_discard,
            launch::launch_files_take,
            mdns::discover_lan_servers,
            raytrace::rt_capabilities,
            raytrace::rt_load_scene,
            raytrace::rt_render_step,
            raytrace::rt_update_view,
            raytrace::rt_dispose,
            relaunch::relaunch_macos_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        /*
         * ⚠⚠ `RunEvent::Exit` IS THE CLEAN EXIT, and it is what deletes this
         * run's recovery copies (`recovery.rs`). Every clean way out reaches it:
         * the last window closing, `QUIT`, the licence refusal's `exit`, and the
         * updater's `request_restart`. A crash, a kill or a power cut does not —
         * which is the whole of how the next launch tells one from the other.
         */
        .run(|app, event| {
            /*
             * ⚠ macOS hands Finder's files over as URLs on this event — a
             * double-click and Open With, whether Draft was running or not — and
             * never as argv. They join the same queue the command line fills.
             */
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                launch::hand_over(app, launch::paths_of_urls(urls));
            }
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            if let tauri::RunEvent::Exit = event {
                recovery::end_session();
            }
        });
}

#[cfg(all(test, target_os = "linux"))]
mod nvidia_detection_tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    /// ⚠ **The point of these is that they run on a machine WITHOUT an NVIDIA
    /// card.** The white window this guards against only reproduces on hardware
    /// most of CI does not have, so the decision is tested against a fake root
    /// rather than against the host — otherwise the only way to find out the
    /// detection is wrong is for someone to get a blank app.
    fn root(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("amdr-nvidia-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).expect("temp root");
        p
    }

    fn touch(root: &PathBuf, rel: &str) {
        let full = root.join(rel);
        fs::create_dir_all(full.parent().unwrap()).expect("parent");
        fs::write(&full, "x").expect("touch");
    }

    #[test]
    fn a_host_with_no_nvidia_module_is_left_alone() {
        // Every other GPU, and `nouveau` in particular: it creates neither path
        // and its DMA-BUF renderer works, so it must keep the optimisation.
        let r = root("none");
        assert!(!nvidia_driver_present(&r));
        let _ = fs::remove_dir_all(&r);
    }

    #[test]
    fn the_proc_entry_is_enough() {
        let r = root("proc");
        touch(&r, "proc/driver/nvidia/version");
        assert!(nvidia_driver_present(&r));
        let _ = fs::remove_dir_all(&r);
    }

    #[test]
    fn the_drm_module_alone_is_enough() {
        // Checked separately because a container can be missing the `procfs`
        // entry while the module owning the GBM path is very much loaded.
        let r = root("drm");
        touch(&r, "sys/module/nvidia_drm/uevent");
        assert!(nvidia_driver_present(&r));
        let _ = fs::remove_dir_all(&r);
    }

    #[test]
    fn a_sibling_module_is_not_mistaken_for_it() {
        // `nvidiafb`, `nvidia_uvm` and friends live alongside; the match is on
        // the whole path segment, not on a prefix.
        let r = root("sibling");
        touch(&r, "sys/module/nvidiafb/uevent");
        assert!(!nvidia_driver_present(&r));
        let _ = fs::remove_dir_all(&r);
    }
}

#[cfg(all(test, target_os = "linux"))]
mod gtk_theme_tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    /// ⚠ Tested against a FAKE config dir, because the bug only shows on a
    /// desktop in dark mode inside an AppImage — a combination CI does not have.
    fn cfg(tag: &str, ini: Option<&str>) -> PathBuf {
        let p = std::env::temp_dir().join(format!("amdr-gtk-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("gtk-3.0")).expect("temp config");
        if let Some(body) = ini {
            fs::write(p.join("gtk-3.0/settings.ini"), body).expect("ini");
        }
        p
    }

    #[test]
    fn reads_the_dark_preference_a_desktop_actually_writes() {
        // Exactly the file KDE wrote on the machine this was reported from.
        let p = cfg(
            "dark",
            Some("[Settings]\ngtk-application-prefer-dark-theme=true\ngtk-button-images=true\n"),
        );
        assert!(prefers_dark_gtk(&p));
        let _ = fs::remove_dir_all(&p);
    }

    #[test]
    fn accepts_the_numeric_spelling_too() {
        let p = cfg("one", Some("[Settings]\ngtk-application-prefer-dark-theme=1\n"));
        assert!(prefers_dark_gtk(&p));
        let _ = fs::remove_dir_all(&p);
    }

    #[test]
    fn tolerates_the_spaces_a_hand_edited_file_has() {
        let p = cfg("spaced", Some("[Settings]\ngtk-application-prefer-dark-theme = true\n"));
        assert!(prefers_dark_gtk(&p));
        let _ = fs::remove_dir_all(&p);
    }

    #[test]
    fn a_light_desktop_is_left_alone() {
        // ⚠ The half that matters as much: a light desktop must keep a light
        // file chooser, because every other Open dialog it shows will be light.
        let p = cfg("light", Some("[Settings]\ngtk-application-prefer-dark-theme=false\n"));
        assert!(!prefers_dark_gtk(&p));
        let _ = fs::remove_dir_all(&p);
    }

    #[test]
    fn no_settings_file_at_all_is_not_a_dark_desktop() {
        let p = cfg("none", None);
        assert!(!prefers_dark_gtk(&p));
        let _ = fs::remove_dir_all(&p);
    }

    #[test]
    fn a_similarly_named_key_is_not_mistaken_for_it() {
        // `gtk-application-prefer-dark-theme-foo` and a commented-out line must
        // not count; the match is on the whole key, not a prefix.
        let p = cfg(
            "near",
            Some("[Settings]\n#gtk-application-prefer-dark-theme=true\ngtk-application-prefer-dark-theme-x=true\n"),
        );
        assert!(!prefers_dark_gtk(&p));
        let _ = fs::remove_dir_all(&p);
    }
}
