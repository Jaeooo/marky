//! The settings file and the theme and language it chooses, as in src/shared/settings.ts.

use crate::{app::App, i18n, position::{number, ZOOM_STEPS}};
use serde_json::{json, Map, Value};
use std::{fs, path::Path};

/// Settings that are one of a few words: name, words, default.
const CHOICES: [(&str, &[&str], &str); 10] = [
    ("language", &["system", "ko", "en"], "system"),
    ("theme", &["system", "light", "dark", "clear"], "system"),
    ("readingProgress", &["off", "percent", "time"], "time"),
    ("clearAppearance", &["system", "light", "dark"], "system"),
    ("paperTone", &["white", "warm", "gray"], "white"),
    ("readingWidth", &["narrow", "standard", "wide"], "standard"),
    ("lineSpacing", &["compact", "standard", "relaxed"], "standard"),
    ("readingFont", &["sans", "serif"], "sans"),
    ("textAlignment", &["left", "justify"], "left"),
    ("windowSize", &["remember", "small", "medium", "large", "full"], "remember"),
];
/// The order in which the file lists them.
const ORDER: [&str; 13] = [
    "language", "theme", "opacity", "defaultZoom", "readingProgress", "clearAppearance",
    "paperTone", "readingWidth", "lineSpacing", "pdfCleanCopy", "readingFont", "textAlignment",
    "windowSize",
];

/// Whether a page may set `name` to `value`.
fn accepts(name: &str, value: &Value) -> bool {
    match name {
        "opacity" => value.is_number(),
        "defaultZoom" => value.as_f64().is_some_and(|zoom| ZOOM_STEPS.contains(&zoom)),
        "pdfCleanCopy" => value.is_boolean(),
        _ => CHOICES.iter().any(|(choice, words, _)| {
            *choice == name && value.as_str().is_some_and(|word| words.contains(&word))
        }),
    }
}

fn default(name: &str) -> Value {
    match name {
        "opacity" => json!(0.8),
        "defaultZoom" => json!(1),
        "pdfCleanCopy" => json!(true),
        _ => CHOICES.iter().find(|(choice, ..)| *choice == name).map(|(_, _, word)| *word).into(),
    }
}

/// Every setting, with the default where the saved one is missing or makes no sense.
pub fn normalize(saved: &Value) -> Value {
    let mut all: Map<String, Value> = ORDER
        .iter()
        .map(|name| {
            let value = saved.get(name).filter(|value| accepts(name, value)).cloned();
            (name.to_string(), value.unwrap_or_else(|| default(name)))
        })
        .collect();
    let opacity = all["opacity"].as_f64().unwrap_or(0.8);
    all["opacity"] = number(((opacity * 100.).round() / 100.).clamp(0.2, 1.));
    all["defaultZoom"] = number(all["defaultZoom"].as_f64().unwrap_or(1.));
    // Windows shows its tabs over the window and has no clear theme; its own light or dark stands in.
    if all["theme"] == "clear" {
        all["theme"] = all["clearAppearance"].clone()
    }
    Value::Object(all)
}

pub fn load(user_data: &Path) -> Value {
    let file = user_data.join("settings.json");
    let read = fs::read(&file).ok();
    match read.as_deref().map(serde_json::from_slice) {
        Some(Ok(saved)) => normalize(&saved),
        // A damaged file is set aside, so the next save does not destroy what could be recovered.
        Some(Err(_)) => {
            let _ = fs::copy(&file, user_data.join("settings.json.damaged"));
            normalize(&Value::Null)
        }
        None => normalize(&Value::Null),
    }
}

/// Written beside and renamed over, so a crash never leaves half a file.
pub fn write_file(file: &Path, text: &str) -> std::io::Result<()> {
    let mut beside = file.as_os_str().to_owned();
    beside.push(".tmp");
    fs::write(&beside, text)?;
    fs::rename(&beside, file)
}

pub fn language(settings: &Value) -> &'static str {
    match settings["language"].as_str() {
        Some("ko") => "ko",
        Some("en") => "en",
        _ => i18n::system_language(),
    }
}

pub fn dark(settings: &Value) -> bool {
    match settings["theme"].as_str() {
        Some("dark") => true,
        Some("light") => false,
        _ => system_dark(),
    }
}

fn system_dark() -> bool {
    use windows::{core::w, Win32::System::Registry::*};
    let mut light = 1u32;
    let mut size = 4u32;
    let key = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");
    unsafe {
        let _ = RegGetValueW(
            HKEY_CURRENT_USER,
            key,
            w!("AppsUseLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut light as *mut u32 as *mut _),
            Some(&mut size),
        );
    }
    light == 0
}

impl App {
    /// Saves first, so a page can report that it failed.
    pub fn update_settings(&mut self, patch: &Value) -> Result<(), String> {
        let fields = patch.as_object().filter(|fields| fields.iter().all(|(k, v)| accepts(k, v)));
        let fields = fields.ok_or("Invalid settings update")?;
        let mut next = self.settings.clone();
        for (name, value) in fields {
            next[name] = value.clone()
        }
        let next = normalize(&next);
        let text = serde_json::to_string_pretty(&next).expect("settings are plain values");
        write_file(&self.user_data.join("settings.json"), &text).map_err(|e| e.to_string())?;
        let previous = std::mem::replace(&mut self.settings, next);
        if self.settings["language"] != previous["language"] {
            self.language = language(&self.settings);
            self.broadcast("locale:updated", json!([self.language]))
        }
        self.apply_theme();
        self.broadcast("settings:updated", json!([self.settings]));
        Ok(())
    }

    /// Tells the pages and the windows of a theme that differs from the last one.
    pub fn apply_theme(&mut self) {
        let before = self.theme_state();
        self.dark = dark(&self.settings);
        let state = self.theme_state();
        if before == state {
            return;
        }
        let flip = before["dark"] != state["dark"];
        if flip {
            // The tab bar and the documents are pages that draw at their own times, so one
            // picture of the old look covers them until all have drawn the new one.
            for win in self.wins.keys().copied().collect::<Vec<_>>() {
                self.cover_for_theme(win)
            }
        }
        self.broadcast("theme:updated", json!([state]));
        if flip {
            for win in self.wins.keys() {
                self.theme_window(*win)
            }
        }
    }

    pub fn toggle_theme(&mut self) {
        self.set_theme(if self.dark { "light" } else { "dark" })
    }

    pub fn set_theme(&mut self, theme: &str) {
        if let Err(detail) = self.update_settings(&json!({ "theme": theme })) {
            let text = i18n::t(self.language, "dialog.unexpected", &[("detail", &detail)]);
            self.error_box(&self.t("settings.saveFailed"), &text)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_and_senseless_settings_get_defaults() {
        let all = normalize(&json!({ "theme": "dark", "opacity": 0.8512, "defaultZoom": 1.3,
                                     "language": 5, "pdfCleanCopy": false, "other": 1 }));
        assert_eq!(all["theme"], "dark");
        assert_eq!(all["opacity"], 0.85);
        assert_eq!(all["defaultZoom"], 1);
        assert_eq!(all["language"], "system");
        assert_eq!(all["pdfCleanCopy"], false);
        assert!(all.as_object().unwrap().keys().eq(ORDER.iter()));
        assert_eq!(normalize(&json!({ "opacity": 9 }))["opacity"], 1);
        assert_eq!(normalize(&json!({ "opacity": 0 }))["opacity"], 0.2);
        assert_eq!(normalize(&json!("x")), normalize(&Value::Null))
    }

    #[test]
    fn the_clear_theme_falls_back_to_its_appearance() {
        let all = normalize(&json!({ "theme": "clear", "clearAppearance": "dark" }));
        assert_eq!(all["theme"], "dark")
    }

    #[test]
    fn only_known_settings_with_known_values_are_accepted() {
        assert!(accepts("windowSize", &json!("full")));
        assert!(accepts("defaultZoom", &json!(1.25)));
        for (name, value) in [("windowSize", json!("huge")), ("nope", json!(1)), ("opacity", json!("1"))] {
            assert!(!accepts(name, &value))
        }
    }
}
