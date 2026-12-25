//! What the pages kept in the browser of the Electron app: the folder, the widths of the
//! sidebars, the chosen model. It is read once, for the first start of this app.

use serde_json::{Map, Value};
use std::{fs, path::Path};

/// Chromium keeps a text as its letters' bytes when they all fit in one, else as UTF-16.
fn text(data: &[u8]) -> Option<String> {
    match data.split_first()? {
        (1, letters) => Some(letters.iter().map(|byte| char::from(*byte)).collect()),
        (0, units) => {
            let units: Vec<_> = units.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
            Some(String::from_utf16_lossy(&units))
        }
        _ => None,
    }
}

fn read(user_data: &Path) -> Option<Map<String, Value>> {
    // A copy: opening it may write, and going back to the Electron app must stay possible.
    let copy = std::env::temp_dir().join(format!("muni-pages-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&copy).ok()?;
    for file in fs::read_dir(user_data.join("Local Storage").join("leveldb")).into_iter().flatten().flatten() {
        if file.file_name() != "LOCK" {
            let _ = fs::copy(file.path(), copy.join(file.file_name()));
        }
    }
    let read = || {
        let options = rusty_leveldb::Options { create_if_missing: false, ..Default::default() };
        let mut saved = rusty_leveldb::DB::open(&copy, options).ok()?;
        let mut entries = saved.new_iter().ok()?;
        let mut kept = Map::new();
        while let Some((key, value)) = rusty_leveldb::LdbIterator::next(&mut entries) {
            if let Some(key) = key.strip_prefix(b"_file://\0") {
                kept.extend(text(key).zip(text(&value).map(Value::String)))
            }
        }
        Some(kept)
    };
    let kept = read();
    let _ = fs::remove_dir_all(copy);
    kept.filter(|kept| !kept.is_empty())
}

/// A script that puts them into this app's pages before anything there runs; empty when this
/// is not the first start or there is nothing.
pub fn script(user_data: &Path) -> String {
    if user_data.join("webview").exists() {
        return String::new();
    }
    read(user_data).map_or(String::new(), |kept| {
        format!(";if (!localStorage.length) for (const [k, v] of Object.entries({})) localStorage.setItem(k, v)", Value::Object(kept))
    })
}
