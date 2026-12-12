//! The macOS menu bar — **rendered FROM the frontend's menu tree, never a copy of it.**
//!
//! ## ⚠⚠⚠ WHY THIS TAKES A TREE INSTEAD OF DECLARING ONE
//!
//! macOS puts an application's menus in the system bar. Until now Draft shipped
//! Tauri's STOCK default there — File / Edit / View / Window / Help, none of them
//! Draft's commands — while the real menus lived inside the window. **Two menu
//! bars, one of them hollow.**
//!
//! The obvious fix, writing the menus out again in Rust, is a defect this family
//! keeps rediscovering: two copies of one list disagree, and the copy that
//! advertises a shortcut doing nothing is the one nobody compares. A hand-written
//! native menu would be that failure with every label, every disabled rule and
//! every accelerator in it.
//!
//! ▶ So `src/ui/menu.ts`'s `menuBar()` stays the ONE definition and this module
//! RENDERS it. The frontend serialises the same tree it draws and calls
//! `set_app_menu`; a click emits the row's id back and the frontend runs it.
//! **Nothing here knows what "FILLET" means.**
//!
//! ⚠ **An id here is a Draft COMMAND ID**, not a label path — Draft's menu items
//! carry `command?: string` rather than a closure, so the same command appearing
//! in two menus is not an ambiguity, it is the same command. (Redline's
//! equivalent needs label paths and a de-duplicating counter because its rows
//! carry closures; Draft's design removes that machinery rather than porting it.)
//!
//! ⚠⚠ **THE PLATFORM GATE IS AT THE CALL SITE, not around this file.** Tauri's
//! menu API is cross-platform, and `generate_handler!` does not accept `#[cfg]`
//! on its entries — cfg-ing the module would mean cfg-ing the handler list, which
//! does not compile. So this builds everywhere and only macOS CALLS it
//! (`src/ui/nativeMenu.ts` checks the platform); Windows and Linux keep the
//! in-window bar, which is their convention anyway. The genuinely macOS-only rows
//! below — Hide Others, Show All — are cfg'd individually.

use serde::Deserialize;
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Wry};

/// One row, as the frontend serialises it. Recursive — menus nest.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NativeItem {
    /// Draft's command id, echoed back on click. ⚠ Empty for a separator or for a
    /// submenu parent, which have nothing to run.
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub accelerator: Option<String>,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub separator_before: bool,
    #[serde(default)]
    pub children: Vec<NativeItem>,
}

/// One top-level menu.
#[derive(Deserialize, Clone, Debug)]
pub struct NativeMenu {
    pub label: String,
    pub items: Vec<NativeItem>,
}

/// Build one submenu, recursing into children.
///
/// ⚠ NOT generic over `Runtime`, deliberately: `ipcSeam.test.ts` parses
/// `#[tauri::command]` signatures expecting `fn name(`, so a generic parameter
/// makes the command INVISIBLE to it — and an unparsed command is one nothing is
/// checked against, which reads as a pass.
fn build_submenu(
    app: &AppHandle,
    label: &str,
    items: &[NativeItem],
) -> tauri::Result<tauri::menu::Submenu<Wry>> {
    let mut b = SubmenuBuilder::new(app, label);
    for it in items {
        if it.separator_before {
            b = b.separator();
        }
        // A separator row carries nothing else.
        if it.id.is_empty() && it.label.is_empty() && it.children.is_empty() {
            continue;
        }
        if !it.children.is_empty() {
            let sub = build_submenu(app, &it.label, &it.children)?;
            b = b.item(&sub);
        } else {
            // ⚠ A malformed accelerator makes the WHOLE menu fail to build, taking
            // every other row with it. One bad string must cost only its own key,
            // so the accelerated form is attempted and the row falls back to an
            // unaccelerated one on refusal.
            // ⚠ Built fresh per branch rather than cloned — `MenuItemBuilder` is
            // not `Clone`.
            let base = || MenuItemBuilder::with_id(it.id.clone(), &it.label).enabled(it.enabled);
            let accelerated = it.accelerator.as_deref().and_then(|acc| {
                match base().accelerator(acc).build(app) {
                    Ok(mi) => Some(mi),
                    Err(e) => {
                        eprintln!("menu: ignoring accelerator {acc:?} on {:?}: {e}", it.label);
                        None
                    }
                }
            });
            let mi = match accelerated {
                Some(mi) => mi,
                None => base().build(app)?,
            };
            b = b.item(&mi);
        }
    }
    b.build()
}

/// Replace the application menu with `menus`.
///
/// ⚠ The first submenu is the APPLICATION menu, which macOS treats specially: it
/// always shows the app's name and is where About / Hide / Quit belong. It is
/// built here from predefined items rather than coming from the frontend, because
/// those are system behaviours rather than Draft's commands.
///
/// ⚠ Settings is the exception and is NOT special-cased: it carries Draft's real
/// `settings.settings` id and routes back through the same path as every other
/// row, so there is no second way to open it that could drift.
#[tauri::command]
pub fn set_app_menu(app: AppHandle, menus: Vec<NativeMenu>) -> Result<(), String> {
    let build = || -> tauri::Result<tauri::menu::Menu<Wry>> {
        let app_menu_b = SubmenuBuilder::new(&app, "Amalgative Draft")
            .item(&PredefinedMenuItem::about(&app, None, None)?)
            .separator()
            .item(
                &MenuItemBuilder::with_id("settings.settings", "Settings…")
                    .accelerator("CmdOrCtrl+,")
                    .build(&app)?,
            )
            .separator()
            .item(&PredefinedMenuItem::hide(&app, None)?);
        #[cfg(target_os = "macos")]
        let app_menu_b = app_menu_b
            .item(&PredefinedMenuItem::hide_others(&app, None)?)
            .item(&PredefinedMenuItem::show_all(&app, None)?);
        let app_menu = app_menu_b
            .separator()
            // ⚠⚠ The PREDEFINED quit, which is the system's own and does NOT pass
            // through `closeguard`. The window ✕ does. A drafter quitting from the
            // app menu with unsaved work is the same hazard the close guard exists
            // for — see the note in `nativeMenu.ts`; it is recorded rather than
            // silently accepted.
            .item(&PredefinedMenuItem::quit(&app, None)?)
            .build()?;

        let mut mb = MenuBuilder::new(&app).item(&app_menu);
        for m in &menus {
            let sub = build_submenu(&app, &m.label, &m.items)?;
            mb = mb.item(&sub);
        }
        mb.build()
    };

    let menu = build().map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}
