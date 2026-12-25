//! Windows' own dialogs. They run on threads of their own, so the app goes on behind them.

use crate::{app::{work, App}, links, text::CODE};
use rfd::{FileDialog, MessageDialog, MessageLevel};
use std::io::Write;

impl App {
    /// A test writes what the reader would see to a file, and nothing opens.
    fn noted(&self, kind: &str, text: &str) -> bool {
        let Some(folder) = &self.test else { return false };
        let file = std::fs::OpenOptions::new().create(true).append(true).open(folder.join("dialogs.txt"));
        if let Ok(mut file) = file {
            let _ = writeln!(file, "{kind}: {}", text.replace('\n', " | "));
        }
        true
    }

    pub fn error_box(&self, title: &str, text: &str) {
        if self.noted("error", &format!("{title}: {text}")) {
            return;
        }
        let (title, text) = (title.to_owned(), text.to_owned());
        std::thread::spawn(move || {
            MessageDialog::new().set_level(MessageLevel::Error).set_title(title).set_description(text).show()
        });
    }

    /// Hands an address to the browser or the mail program.
    pub fn open_external(&self, url: &str) {
        if self.noted("external", url) || !["http:", "https:", "mailto:"].iter().any(|s| url.starts_with(s)) {
            return;
        }
        use windows::{core::{w, HSTRING}, Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}};
        unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL) };
    }

    pub fn open_file_dialog(&mut self, doc: u32) {
        let Some(window) = self.docs.get(&doc).and_then(|d| self.window(d.win)) else { return };
        if self.noted("open", "") {
            return;
        }
        let code: Vec<&str> = CODE.iter().map(|(name, _)| *name).collect();
        let media = [links::IMAGE, links::AUDIO_VIDEO, &["tif", "tiff"]].concat();
        let mut office: Vec<&str> =
            links::CONVERT.iter().copied().filter(|name| !name.starts_with("tif")).collect();
        office.push("ipynb");
        let pages: &[&str] = &["html", "htm"];
        let all = [links::MARKDOWN, &code, &media, &office, pages, &["pdf"]].concat();
        // The dialog starts with the first: every document Muni opens.
        let dialog = FileDialog::new()
            .set_parent(&window)
            .add_filter(self.t("dialog.filters.documents"), &all)
            .add_filter(self.t("dialog.filters.markdown"), links::MARKDOWN)
            .add_filter(self.t("dialog.filters.pdf"), &["pdf"])
            .add_filter(self.t("dialog.filters.html"), pages)
            .add_filter(self.t("dialog.filters.code"), &code)
            .add_filter(self.t("dialog.filters.media"), &media)
            .add_filter(self.t("dialog.filters.office"), &office)
            .add_filter(self.t("dialog.filters.all"), &["*"]);
        work(
            move || dialog.pick_files(),
            move |app, picked| {
                let paths = picked.unwrap_or_default();
                let paths = paths.iter().filter_map(|path| path.to_str().map(str::to_owned));
                app.open_files(doc, paths.collect())
            },
        )
    }
}
