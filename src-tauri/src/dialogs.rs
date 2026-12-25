//! Windows' own dialogs, the clipboard and other programs. Dialogs run on threads of their
//! own, so the app goes on behind them.

use crate::{app::{work, App}, links, text::CODE};
use rfd::FileDialog;
use std::{borrow::Cow, io::Write, path::Path};
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
        Foundation::HWND,
        UI::{Controls::*, Shell::*, WindowsAndMessaging::SW_SHOWNORMAL},
    },
};

/// The most pixels a copied picture may have (src/shared/picture.ts).
const MAX_PICTURE_PIXELS: u64 = 1 << 24;

#[derive(Clone, Copy, PartialEq)]
pub enum Sign {
    Question,
    Information,
    Error,
}

/// Windows' message box with buttons of its own names. The first button is the default;
/// none is for closing the box. Returns the button's place.
pub fn message_box(owner: Option<isize>, sign: Sign, message: &str, detail: &str, buttons: &[String]) -> Option<usize> {
    const FIRST: i32 = 100;
    let texts: Vec<HSTRING> = buttons.iter().map(HSTRING::from).collect();
    let buttons: Vec<TASKDIALOG_BUTTON> = (FIRST..)
        .zip(&texts)
        .map(|(id, text)| TASKDIALOG_BUTTON { nButtonID: id, pszButtonText: PCWSTR(text.as_ptr()) })
        .collect();
    let (message, detail) = (HSTRING::from(message), HSTRING::from(detail));
    let mut config = TASKDIALOGCONFIG {
        cbSize: size_of::<TASKDIALOGCONFIG>() as u32,
        hwndParent: HWND(owner.unwrap_or(0) as *mut _),
        dwFlags: TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW,
        pszWindowTitle: w!("Muni"),
        pszMainInstruction: PCWSTR(message.as_ptr()),
        pszContent: PCWSTR(detail.as_ptr()),
        nDefaultButton: FIRST,
        ..Default::default()
    };
    if buttons.is_empty() {
        config.dwCommonButtons = TDCBF_OK_BUTTON
    } else {
        config.cButtons = buttons.len() as u32;
        config.pButtons = buttons.as_ptr()
    }
    match sign {
        Sign::Question => {}
        Sign::Information => config.Anonymous1.pszMainIcon = TD_INFORMATION_ICON,
        Sign::Error => config.Anonymous1.pszMainIcon = TD_ERROR_ICON,
    }
    let mut pressed = 0;
    let shown = unsafe { TaskDialogIndirect(&config, Some(&mut pressed), None, None) };
    shown.ok().and_then(|()| usize::try_from(pressed - FIRST).ok())
}

/// Without WebView2 no window can show anything. Windows 11 has it; an old Windows 10 may not.
pub fn no_browser() {
    let t = |key: &str| crate::i18n::t(crate::i18n::system_language(), key, &[]);
    let buttons = [t("webview.get"), t("webview.close")];
    if message_box(None, Sign::Error, &t("webview.missing"), &t("webview.detail"), &buttons) == Some(0) {
        let page = w!("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
        unsafe { ShellExecuteW(None, w!("open"), page, None, None, SW_SHOWNORMAL) };
    }
}

/// Adds a file to the taskbar button's list of recent files.
pub fn add_to_windows_recent(path: &str) {
    let path = HSTRING::from(path);
    std::thread::spawn(move || unsafe {
        SHAddToRecentDocs(SHARD_PATHW.0 as u32, Some(path.as_ptr() as *const _))
    });
}

/// The size a PNG says it has, if it is one small enough to copy, before anything decodes it.
fn copyable_png(data: &[u8]) -> bool {
    let number = |at: usize| u32::from_be_bytes([data[at], data[at + 1], data[at + 2], data[at + 3]]);
    if data.len() < 24 || !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return false;
    }
    let pixels = u64::from(number(16)) * u64::from(number(20));
    // A PNG of noise is a little larger than its pixels.
    pixels > 0 && pixels <= MAX_PICTURE_PIXELS && data.len() as u64 <= MAX_PICTURE_PIXELS * 5
}

/// The pixels of a PNG, four bytes each.
fn decode_png(data: &[u8]) -> Option<(usize, usize, Vec<u8>)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(data));
    decoder.set_transformations(png::Transformations::ALPHA | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut pixels = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut pixels).ok()?;
    pixels.truncate(info.buffer_size());
    if info.color_type == png::ColorType::GrayscaleAlpha {
        pixels = pixels.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect()
    }
    Some((info.width as usize, info.height as usize, pixels))
}

impl App {
    /// A test writes what the reader would see to a file, and nothing opens.
    pub fn noted(&self, kind: &str, text: &str) -> bool {
        let Some(folder) = &self.test else { return false };
        let file = std::fs::OpenOptions::new().create(true).append(true).open(folder.join("dialogs.txt"));
        if let Ok(mut file) = file {
            let _ = writeln!(file, "{kind}: {}", text.replace('\n', " | "));
        }
        true
    }

    /// What a test wants to be answered: the item of a menu, then the file to save.
    fn test_answers(&self) -> String {
        let file = self.test.as_ref().map(|folder| folder.join("answer.txt"));
        let text = file.and_then(|file| std::fs::read_to_string(file).ok());
        text.unwrap_or_default().trim().to_owned()
    }
    pub fn test_answer(&self) -> String {
        self.test_answers().lines().next().unwrap_or_default().to_owned()
    }

    pub fn handle_of(&self, win: Option<u32>) -> Option<isize> {
        Some(self.window(win?)?.hwnd().ok()?.0 as isize)
    }

    pub fn error_box(&self, title: &str, text: &str) {
        self.info_box(Sign::Error, title, text)
    }

    /// Tells the reader something; the app goes on.
    pub fn info_box(&self, sign: Sign, title: &str, text: &str) {
        let kind = if sign == Sign::Error { "error" } else { "info" };
        if self.noted(kind, &format!("{title}: {text}")) {
            return;
        }
        let owner = self.handle_of(self.focused_window());
        let (title, text) = (title.to_owned(), text.to_owned());
        std::thread::spawn(move || message_box(owner, sign, &title, &text, &[]));
    }

    /// Asks the reader and goes on with the place of the button pressed; the first one is the
    /// safe answer, which closing the question means too.
    pub fn ask(
        &mut self,
        win: Option<u32>,
        message: &str,
        detail: &str,
        buttons: &[String],
        then: impl FnOnce(&mut App, usize) + Send + 'static,
    ) {
        if self.noted("ask", &format!("{message} {detail} [{}]", buttons.join("|"))) {
            let answer = self.test_answer().parse().unwrap_or(0);
            return then(self, answer);
        }
        let owner = self.handle_of(win);
        let (message, detail, buttons) = (message.to_owned(), detail.to_owned(), buttons.to_vec());
        work(move || message_box(owner, Sign::Question, &message, &detail, &buttons).unwrap_or(0), then)
    }

    /// Offers something of two buttons: the first one, the default, takes it. Closing does not.
    pub fn offer(&mut self, message: &str, detail: &str, buttons: &[String; 2], then: impl FnOnce(&mut App, bool) + Send + 'static) {
        if self.noted("ask", &format!("{message} {detail} [{}]", buttons.join("|"))) {
            let taken = self.test_answer() == "0";
            return then(self, taken);
        }
        let owner = self.handle_of(self.focused_window());
        let (message, detail, buttons) = (message.to_owned(), detail.to_owned(), buttons.to_vec());
        work(move || message_box(owner, Sign::Information, &message, &detail, &buttons), |app, place| then(app, place == Some(0)))
    }

    /// Hands an address to the browser or the mail program.
    pub fn open_external(&self, url: &str) {
        let known = ["http:", "https:", "mailto:"].iter().any(|scheme| url.starts_with(scheme));
        if !known || self.noted("external", url) {
            return;
        }
        unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL) };
    }

    pub fn show_in_folder(&self, path: &str) {
        if self.noted("folder", path) {
            return;
        }
        use std::os::windows::process::CommandExt;
        // Explorer reads its own quotes, and no path has one in it.
        let shown = std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{path}\"")).spawn();
        if let Err(error) = shown {
            eprintln!("could not show a file in its folder: {error}")
        }
    }

    pub fn copy_text(&self, text: &str) {
        if !self.noted("copy", text) {
            let _ = arboard::Clipboard::new().and_then(|mut board| board.set_text(text));
        }
    }

    pub fn copy_html(&self, html: &str, text: &str) {
        if !self.noted("copy", text) {
            let _ = arboard::Clipboard::new().and_then(|mut board| board.set_html(html, Some(text)));
        }
    }

    /// Puts a PNG on the clipboard as a picture.
    pub fn copy_picture(&self, png: &[u8]) -> bool {
        let pixels = copyable_png(png).then(|| decode_png(png)).flatten();
        let Some((width, height, bytes)) = pixels else { return false };
        let picture = arboard::ImageData { width, height, bytes: Cow::Owned(bytes) };
        if self.noted("copy", &format!("picture {width}x{height}")) {
            return true;
        }
        arboard::Clipboard::new().and_then(|mut board| board.set_image(picture)).is_ok()
    }

    pub fn open_file_dialog(&mut self, doc: u32) {
        let Some(window) = self.docs.get(&doc).and_then(|d| self.window(d.win)) else { return };
        if self.noted("open", "files") {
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

    /// Where to save a file, with the name of `path` to begin with; none when the reader gave up.
    pub fn save_dialog(
        &mut self,
        win: u32,
        title: &str,
        path: &Path,
        then: impl FnOnce(&mut App, Option<String>) + Send + 'static,
    ) {
        if self.noted("save", &path.to_string_lossy()) {
            let answer = self.test_answers().lines().last().map(str::to_owned);
            return then(self, answer);
        }
        let (Some(window), Some(folder), Some(name)) = (self.window(win), path.parent(), path.file_name()) else {
            return then(self, None);
        };
        let extension = path.extension().unwrap_or_default().to_string_lossy();
        let dialog = FileDialog::new()
            .set_parent(&window)
            .set_title(title)
            .set_directory(folder)
            .set_file_name(name.to_string_lossy())
            .add_filter(extension.to_uppercase(), &[&*extension]);
        work(move || dialog.save_file().and_then(|path| path.to_str().map(str::to_owned)), then)
    }

    /// The folder for the sidebar; none when the reader picked none.
    pub fn pick_folder(&mut self, doc: u32, then: impl FnOnce(&mut App, Option<String>) + Send + 'static) {
        let Some(window) = self.docs.get(&doc).and_then(|d| self.window(d.win)) else {
            return then(self, None);
        };
        if self.noted("open", "folder") {
            let answer = Some(self.test_answer()).filter(|path| !path.is_empty());
            return then(self, answer);
        }
        let dialog = FileDialog::new().set_parent(&window);
        let text = |path: &Path| path.to_str().map(links::resolve);
        work(move || dialog.pick_folder().and_then(|path| text(&path)), then)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32, color: png::ColorType, data: &[u8]) -> Vec<u8> {
        let mut file = Vec::new();
        let mut encoder = png::Encoder::new(&mut file, width, height);
        encoder.set_color(color);
        encoder.write_header().unwrap().write_image_data(data).unwrap();
        file
    }

    #[test]
    fn only_a_png_of_a_sensible_size_is_copied() {
        let good = png(2, 1, png::ColorType::Rgb, &[1, 2, 3, 4, 5, 6]);
        assert!(copyable_png(&good));
        assert_eq!(decode_png(&good), Some((2, 1, vec![1, 2, 3, 255, 4, 5, 6, 255])));
        let gray = png(1, 1, png::ColorType::Grayscale, &[9]);
        assert_eq!(decode_png(&gray), Some((1, 1, vec![9, 9, 9, 255])));
        let mut huge = good.clone();
        huge[16..24].copy_from_slice(&[0, 1, 0, 0, 0, 1, 0, 0]);
        let mut empty = good.clone();
        empty[16..20].fill(0);
        assert!(!copyable_png(&huge) && !copyable_png(&empty));
        assert!(!copyable_png(b"GIF89a") && !copyable_png(&good[..20]))
    }
}
