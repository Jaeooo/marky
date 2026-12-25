//! Shows an open file's new contents when another program saves it.

use crate::{
    app::{after, post, work, App},
    dir_watch::DirWatch,
    ipc::bytes,
    links::{kind, Kind},
    text,
};
use serde_json::json;
use std::{fs, io, path::Path, thread::sleep, time::Duration, time::SystemTime};

/// How long a deleted file may stay gone before the reader is told (save-by-rename comes back).
const MISSING_GRACE_MS: u64 = 1500;

/// The watch of the file a document shows.
#[derive(Default)]
pub struct FileWatch {
    /// Of its folder: a file replaced by another of its name is still the open one.
    folder: Option<DirWatch>,
    reading: bool,
    /// It changed again while it was read.
    again: bool,
}

fn version(path: &str) -> Option<(SystemTime, u64)> {
    let file = fs::metadata(path).ok()?;
    Some((file.modified().ok()?, file.len()))
}

/// Programs empty a file and then write it. Read in between, all its text would be gone, so
/// the size has to hold for a moment; a log written to all the time is read after five. Copy
/// tools such as scp write a PDF in chunks, with longer pauses.
fn settle(path: &str, pdf: bool) -> io::Result<()> {
    let (step, needed, most) = if pdf { (100, 10, usize::MAX) } else { (60, 1, 5) };
    let mut size = fs::metadata(path)?.len();
    let mut held = 0;
    for _ in 0..most {
        sleep(Duration::from_millis(step));
        let now = fs::metadata(path)?.len();
        held = if now == size { held + 1 } else { 0 };
        size = now;
        if held == needed {
            break;
        }
    }
    Ok(())
}

/// A finished PDF ends with `%%EOF`; readers accept it anywhere in the last 1024 bytes.
fn is_complete_pdf(data: &[u8]) -> bool {
    data[data.len().saturating_sub(1024)..].windows(5).any(|part| part == b"%%EOF")
}

impl App {
    /// Watch the file this document shows now, instead of the one before.
    pub fn watch_file(&mut self, doc: u32) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        d.watch = FileWatch::default();
        let Some(path) = d.path.clone() else { return };
        if matches!(kind(&path), Kind::Image | Kind::AudioVideo) {
            return;
        }
        let Some(folder) = Path::new(&path).parent().map(Path::to_owned) else { return };
        let mut last = version(&path);
        let watch = DirWatch::new(&folder, false, move |_| {
            // Whatever happened in the folder, the file itself tells whether it was this one.
            let now = version(&path);
            if now != last {
                last = now;
                let path = path.clone();
                post(move |app| app.file_changed(doc, path, now.is_some()))
            }
        });
        d.watch.folder = watch.ok()
    }

    fn file_changed(&mut self, doc: u32, path: String, there: bool) {
        if self.path(doc) != Some(&path) {
            return;
        }
        if !there {
            // Deleted or moved away: the reader keeps the last copy, with a note that it is gone.
            return after(MISSING_GRACE_MS, move |app| {
                if app.path(doc) == Some(&path) && !Path::new(&path).exists() {
                    app.send(doc, "file:missing", json!([true]))
                }
            });
        }
        let Some(d) = self.docs.get_mut(&doc) else { return };
        if d.watch.reading {
            d.watch.again = true;
            return;
        }
        d.watch.reading = true;
        self.send(doc, "file:missing", json!([false]));
        let kind = kind(&path);
        let read = {
            let path = path.clone();
            move || {
                settle(&path, kind == Kind::Pdf)?;
                if matches!(kind, Kind::Text | Kind::Pdf) { fs::read(&path) } else { Ok(Vec::new()) }
            }
        };
        work(read, move |app, data: io::Result<Vec<u8>>| {
            if app.path(doc) != Some(&path) {
                return;
            }
            let Some(d) = app.docs.get_mut(&doc) else { return };
            d.watch.reading = false;
            if std::mem::take(&mut d.watch.again) {
                return app.file_changed(doc, path, true);
            }
            // Briefly not to be read during a save: the next event brings it.
            let Ok(data) = data else { return };
            match kind {
                Kind::Pdf if is_complete_pdf(&data) => {
                    let file = json!({ "path": path, "data": bytes(0) });
                    app.send_with(doc, "file:changed-pdf", json!([file]), &[data])
                }
                // A write that stalled is still partial: the next event brings the rest.
                Kind::Pdf => {}
                Kind::Html => app.send(doc, "page:reload", json!([path])),
                // A converted file gets a new page; opening it again restores the spot.
                Kind::Converted => app.open(doc, path, None, None, |_| ()),
                _ => {
                    let content = text::as_markdown(&path, text::decode(&data));
                    app.send(doc, "file:changed", json!([{ "path": path, "content": content }]))
                }
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pdf_is_whole_when_it_ends_as_one() {
        assert!(is_complete_pdf(b"%PDF %%EOF\n"));
        assert!(!is_complete_pdf(&[b"%%EOF".as_slice(), &[0; 1024]].concat()));
        assert!(!is_complete_pdf(b""))
    }
}
