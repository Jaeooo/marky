//! The texts of menus and dialogs, from the same files as the pages'.

use serde_json::Value;
use std::sync::LazyLock;

static TEXTS: LazyLock<[Value; 2]> = LazyLock::new(|| {
    [include_str!("../../src/shared/locales/en.json"), include_str!("../../src/shared/locales/ko.json")]
        .map(|text| serde_json::from_str(text).expect("a locale file"))
});

/// "ko" for a Korean Windows, else "en".
pub fn system_language() -> &'static str {
    // The low ten bits name the language, whatever the country.
    match unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() } & 0x3ff {
        0x12 => "ko",
        _ => "en",
    }
}

/// The text at a key such as "dialog.fileBusy", with its `{{name}}`s filled in.
pub fn t(language: &str, key: &str, values: &[(&str, &str)]) -> String {
    let pointer = format!("/{}", key.replace('.', "/"));
    let [en, ko] = &*TEXTS;
    let own = if language == "ko" { ko } else { en };
    let text = own.pointer(&pointer).or_else(|| en.pointer(&pointer)).and_then(Value::as_str);
    values.iter().fold(text.unwrap_or(key).to_owned(), |text, (name, value)| {
        text.replace(&format!("{{{{{name}}}}}"), value)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_are_found_and_filled_in() {
        assert_eq!(t("en", "no.such.key", &[]), "no.such.key");
        assert_ne!(t("ko", "dialog.fileNotFound", &[]), t("en", "dialog.fileNotFound", &[]));
        assert!(t("ko", "dialog.unexpected", &[("detail", "EIO")]).contains("EIO"))
    }
}
