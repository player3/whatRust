//! macOS application-menu entry, separate from the tray's context menu.
//! Keep Tauri's standard About/Services/Hide/Quit and Edit/Window menus.
use crate::i18n::tr;
use tauri::{
    menu::{Menu, MenuItemBuilder, MenuItemKind, PredefinedMenuItem},
    AppHandle,
};

const SETTINGS_ID: &str = "macos.app.settings";

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::default(app)?;
    let items = menu.items()?;
    let submenu = items
        .first()
        .and_then(MenuItemKind::as_submenu)
        .ok_or_else(|| std::io::Error::other("macOS application submenu is missing"))?;
    let settings = MenuItemBuilder::with_id(SETTINGS_ID, format!("{}…", tr("Configurações")))
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    // The first two items are About and a separator. Put Settings before Services.
    submenu.insert(&settings, 2)?;
    submenu.insert(&PredefinedMenuItem::separator(app)?, 3)?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == SETTINGS_ID {
            // Uses the same lock-aware path as the tray and --settings.
            crate::window::open_settings_window(app);
        }
    });
    Ok(())
}

pub fn refresh(app: &AppHandle) {
    let Some(menu) = app.menu() else {
        return;
    };
    let Ok(items) = menu.items() else {
        return;
    };
    let Some(submenu) = items.first().and_then(MenuItemKind::as_submenu) else {
        return;
    };
    if let Some(MenuItemKind::MenuItem(item)) = submenu.get(SETTINGS_ID) {
        let _ = item.set_text(format!("{}…", tr("Configurações")));
    }
}
