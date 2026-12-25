//! Printing and export to PDF. Text and PDF files are laid out for paper by a page of their
//! own in a window off the screen (src/renderer/src/output); an HTML page, Office file or
//! e-book goes to paper as it is.

use crate::{
    app::{after, post, work, App},
    ipc::{bytes, Reply},
    links::{self, kind, Kind},
    printer::{self, print_to, Printing},
    text,
    windows_frame::{devtools_answer, move_away, show_without_focus},
};
use serde_json::{json, Value};
use std::{fs, io, path::Path};
use tauri::{
    webview::PageLoadEvent,
    window::{Color, ProgressBarState, ProgressBarStatus, WindowBuilder},
    LogicalPosition, LogicalSize, Manager, Webview,
};

/// For a long PDF the time counts from its latest pages.
const DEADLINE_MS: u64 = 30_000;
/// A4 in inches, as Electron has it.
const PAPER: (f64, f64) = (8.27, 11.7);

/// One window has one at a time.
pub struct Output {
    id: u32,
    /// The document on screen that is being output.
    doc: u32,
    /// Where the PDF goes; none for paper.
    file: Option<String>,
    /// What its page is to lay out.
    document: Value,
    data: Vec<Vec<u8>>,
    /// Counts what the page says, so an old deadline knows that it is over.
    turn: u32,
    /// The page is laid out, or needs no more time.
    ready: bool,
}

enum Failure {
    Cancelled,
    Text(String),
}

fn write_error_key(error: &io::Error) -> Option<&'static str> {
    Some(match (error.kind(), error.raw_os_error()) {
        (io::ErrorKind::NotFound, _) => "dialog.folderMissing",
        (io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem, _) => "dialog.noWritePermission",
        (io::ErrorKind::StorageFull, _) => "dialog.diskFull",
        (_, Some(32 | 33)) => "dialog.fileBusy",
        _ => return None,
    })
}

impl App {
    pub fn can_output(&self, doc: u32, pdf: bool) -> bool {
        let Some(path) = self.path(doc).filter(|_| self.can_find(doc)) else { return false };
        let d = &self.docs[&doc];
        // One at a time in a window, and nothing of a file that waits for its password.
        if d.locked || self.outputs.contains_key(&d.win) {
            return false;
        }
        // Pictures, films and songs do not go to paper, and a PDF needs no export.
        match kind(path) {
            Kind::Image | Kind::AudioVideo => false,
            Kind::Pdf => !pdf,
            _ => true,
        }
    }

    pub fn output(&mut self, doc: u32, pdf: bool) {
        if !self.can_output(doc, pdf) {
            return;
        }
        let (win, id) = (self.docs[&doc].win, self.next_id());
        let path = self.path(doc).unwrap_or_default().to_owned();
        let output = Output {
            id, doc, file: None, document: Value::Null, data: Vec::new(), turn: 0, ready: false,
        };
        self.outputs.insert(win, output);
        if !pdf {
            return self.lay_out(win, id, path);
        }
        let name = Path::new(&path).with_extension("pdf");
        self.save_dialog(win, &self.t("output.exportPdf"), &name, move |app, file| {
            let Some(output) = app.outputs.get_mut(&win).filter(|output| output.id == id) else { return };
            let Some(file) = file else { return app.end_output(win, id, Err(Failure::Cancelled)) };
            output.file = Some(if links::extension(&file) == "pdf" { file } else { file + ".pdf" });
            app.lay_out(win, id, path)
        })
    }

    /// The page that goes to paper, in a window that nobody sees.
    fn lay_out(&mut self, win: u32, id: u32, path: String) {
        let Some(output) = self.outputs.get(&win) else { return };
        if matches!(kind(&path), Kind::Html | Kind::Converted) {
            // Its page may be gone by now, as the save dialog was open.
            let page = self.docs.get(&output.doc).and_then(|d| d.page.clone());
            let Some(page) = page else { return self.end_output(win, id, Err(Failure::Cancelled)) };
            return self.output_page(win, id, Some(page));
        }
        let read = {
            let path = path.clone();
            move || fs::read(path)
        };
        work(read, move |app, data| {
            let data = match data {
                Ok(data) => data,
                Err(error) => {
                    let text = app.read_error(&error);
                    return app.end_output(win, id, Err(Failure::Text(text)));
                }
            };
            let mut document = json!({ "title": Path::new(&path).file_name().and_then(|name| name.to_str()) });
            let mut parts = Vec::new();
            if kind(&path) == Kind::Pdf {
                document["data"] = bytes(0);
                parts.push(data);
                if let Some(password) = app.passwords.get(&path) {
                    document["password"] = password.as_str().into()
                }
            } else {
                document["source"] = text::as_markdown(&path, text::decode(&data)).into();
                document["baseUrl"] = links::file_url(&path).into();
                for style in ["lineSpacing", "readingFont", "textAlignment"] {
                    document[style] = app.settings[style].clone()
                }
            }
            let Some(output) = app.outputs.get_mut(&win).filter(|output| output.id == id) else { return };
            (output.document, output.data) = (document, parts);
            app.output_page(win, id, None)
        })
    }

    fn output_page(&mut self, win: u32, id: u32, page: Option<String>) {
        let Some(owner) = self.window(win) else { return };
        let window = WindowBuilder::new(&self.tauri, format!("win-{id}"))
            .decorations(false)
            .background_color(Color(255, 255, 255, 255))
            .inner_size(794., 1123.)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .parent(&owner)
            .and_then(|window| window.build());
        let Ok(window) = window else {
            return self.end_output(win, id, Err(Failure::Text(self.t("output.prepareFailed"))));
        };
        let builder = match page {
            None => self.page_builder(format!("out-{id}"), "index.html", &["--document-output"], false),
            Some(page) => {
                // By a name that may not reach the app.
                let page = page.replacen("file://", "/page/", 1);
                self.page_builder(format!("paper-{id}"), &page, &[], false).disable_javascript().on_page_load(move |_, load| {
                    if load.event() == PageLoadEvent::Finished {
                        post(move |app| app.output_ready(id, None))
                    }
                })
            }
        };
        let made = window.add_child(builder, LogicalPosition::new(0., 0.), LogicalSize::new(794., 1123.));
        if made.is_err() {
            return self.end_output(win, id, Err(Failure::Text(self.t("output.prepareFailed"))));
        }
        // A browser draws nothing in a window that is not shown.
        move_away(&window);
        show_without_focus(&window);
        self.output_deadline(win, id)
    }

    fn output_deadline(&mut self, win: u32, id: u32) {
        let Some(output) = self.outputs.get_mut(&win).filter(|output| output.id == id) else { return };
        output.turn += 1;
        let turn = output.turn;
        after(DEADLINE_MS, move |app| {
            let late = |output: &&Output| output.id == id && output.turn == turn && !output.ready;
            if app.outputs.get(&win).filter(late).is_some() {
                let text = app.t("output.prepareTimedOut");
                app.end_output(win, id, Err(Failure::Text(text)))
            }
        })
    }

    fn output_of(&self, id: u32) -> Option<u32> {
        self.outputs.iter().find(|(_, output)| output.id == id).map(|(win, _)| *win)
    }

    /// The output's own page asks for its document.
    pub fn output_document(&mut self, id: u32, reply: Reply) {
        let output = self.output_of(id).and_then(|win| self.outputs.get_mut(&win));
        let Some(output) = output else { return reply.error(self, "Invalid output document sender") };
        let (document, data) = (output.document.take(), std::mem::take(&mut output.data));
        reply.ok_with(self, document, &data)
    }

    /// Pages ready so far.
    pub fn output_progress(&mut self, id: u32, done: &Value, total: &Value) {
        let (Some(win), Some(done), Some(total)) = (self.output_of(id), done.as_u64(), total.as_u64()) else {
            return;
        };
        self.output_deadline(win, id);
        self.show_output_progress(win, Some((done, total)))
    }

    fn show_output_progress(&self, win: u32, progress: Option<(u64, u64)>) {
        if let Some(window) = self.window(win) {
            let percent = progress.map(|(done, total)| done * 100 / total.max(1));
            let status = if percent.is_some() { ProgressBarStatus::Normal } else { ProgressBarStatus::None };
            let _ = window.set_progress_bar(ProgressBarState { status: Some(status), progress: percent });
        }
        let Some(output) = self.outputs.get(&win) else { return };
        let progress = progress.map(|(done, total)| json!({ "done": done, "total": total }));
        self.send(output.doc, "output:progress", json!([progress]))
    }

    pub fn cancel_output(&mut self, doc: u32) {
        let of = |(_, output): &(&u32, &Output)| output.doc == doc && !output.ready;
        if let Some((win, id)) = self.outputs.iter().find(of).map(|(win, output)| (*win, output.id)) {
            self.end_output(win, id, Err(Failure::Cancelled))
        }
    }

    /// Its page is as it goes to paper, or cannot be: `error` is a text or its key.
    pub fn output_ready(&mut self, id: u32, error: Option<&str>) {
        let Some(win) = self.output_of(id) else { return };
        if let Some(error) = error {
            let known = matches!(error, "output.printForbidden" | "output.pdfLocked");
            let text = if known {
                self.t(error)
            } else {
                crate::i18n::t(self.language, "dialog.unexpected", &[("detail", error)])
            };
            return self.end_output(win, id, Err(Failure::Text(text)));
        }
        self.show_output_progress(win, None);
        let page = ["out", "paper"].iter().find_map(|kind| self.tauri.get_webview(&format!("{kind}-{id}")));
        let (Some(output), Some(page)) = (self.outputs.get_mut(&win), page) else { return };
        output.ready = true;
        match output.file.clone() {
            Some(file) => self.write_pdf(win, id, page, file),
            None => self.print(win, id, page),
        }
    }

    fn write_pdf(&mut self, win: u32, id: u32, page: Webview, file: String) {
        // Slides name the size of their paper; other pages leave it to this one.
        let args = json!({
            "paperWidth": PAPER.0, "paperHeight": PAPER.1, "printBackground": true, "preferCSSPageSize": true
        });
        devtools_answer(&page, "Page.printToPDF", args, move |answer| {
            let write = move || {
                use base64::Engine;
                let answer = answer.ok_or_else(|| io::Error::other("Page.printToPDF"))?;
                let data = answer["data"].as_str().unwrap_or_default();
                let data = base64::engine::general_purpose::STANDARD.decode(data).map_err(io::Error::other)?;
                fs::write(file, data)
            };
            work(write, move |app, written: io::Result<()>| {
                let done = written.map_err(|error| {
                    let text = match write_error_key(&error) {
                        Some(key) => app.t(key),
                        None => app.read_error(&error),
                    };
                    Failure::Text(text)
                });
                app.end_output(win, id, done)
            })
        })
    }

    fn print(&mut self, win: u32, id: u32, page: Webview) {
        if self.noted("print", page.url().map(String::from).unwrap_or_default().as_str()) {
            return self.end_output(win, id, Ok(()));
        }
        let owner = self.handle_of(Some(win));
        work(move || printer::ask(owner), move |app, chosen: Result<Option<Printing>, String>| {
            let failed = |app: &App, detail: &str| {
                let text = crate::i18n::t(app.language, "dialog.unexpected", &[("detail", detail)]);
                Err(Failure::Text(text))
            };
            match chosen {
                Ok(Some(chosen)) => print_to(&page, chosen, move |error| {
                    post(move |app| {
                        let done = error.map_or(Ok(()), |error| failed(app, &error));
                        app.end_output(win, id, done)
                    })
                }),
                Ok(None) => app.end_output(win, id, Err(Failure::Cancelled)),
                Err(error) => {
                    let done = failed(app, &error);
                    app.end_output(win, id, done)
                }
            }
        })
    }

    fn end_output(&mut self, win: u32, id: u32, done: Result<(), Failure>) {
        if self.outputs.get(&win).is_none_or(|output| output.id != id) {
            return;
        }
        self.show_output_progress(win, None);
        self.outputs.remove(&win);
        self.pages.remove(&format!("out-{id}"));
        if let Some(window) = self.window(id) {
            let _ = window.destroy();
        }
        if let Err(Failure::Text(text)) = done {
            self.error_box(&self.t("output.failedTitle"), &text)
        }
    }

    /// The document it came from is gone.
    pub fn drop_output(&mut self, doc: u32) {
        let of = self.outputs.iter().find(|(_, output)| output.doc == doc);
        if let Some((win, id)) = of.map(|(win, output)| (*win, output.id)) {
            self.end_output(win, id, Err(Failure::Cancelled))
        }
    }
}
