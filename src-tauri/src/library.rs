//! The pages' requests about what the reader has saved, and about the open file.

use crate::{
    app::{post, work, App},
    ipc::{Reply, Sender},
    links::{self, extension, kind, Kind, Link},
    position::{number, Position},
    stores::{changed_at, cut, length, name_of, read_cover, read_new_highlight, is_highlight_color},
    text,
};
use serde_json::{json, Value};
use std::{fs, time::{Duration, UNIX_EPOCH}};

fn page_of(value: &Value) -> Option<u64> {
    value.as_u64().filter(|page| *page > 0)
}

/// The path a page names, if it is the document open in it.
macro_rules! own_path {
    ($app:expr, $doc:expr, $value:expr) => {
        $value.as_str().filter(|path| $app.path($doc) == Some(*path)).map(str::to_owned)
    };
}

/// Whether a file keeps a reading position, and so takes bookmarks and highlights.
fn has_places(path: &str) -> bool {
    !matches!(kind(path), Kind::Image | Kind::AudioVideo)
}

impl App {
    /// False: the channel is not one of these, and the reply was not used.
    pub fn handle_library(
        &mut self,
        from: Sender,
        channel: &str,
        args: &[Value],
        reply: Reply,
    ) -> Option<Reply> {
        let null = Value::Null;
        let arg = |index: usize| args.get(index).unwrap_or(&null);
        let Sender::Doc(doc) = from else { return Some(reply) };
        let by_date = |index: usize| arg(index) == "date";
        match channel {
            "folder:pick" => self.pick_folder(doc, move |app, path| reply.ok(app, path.into())),
            "folder:list" => match arg(0).as_str() {
                Some(path) => self.list_folder(path, by_date(1), move |app, list| reply.ok(app, list)),
                None => reply.ok(self, json!([])),
            },
            "folder:watch" => {
                let paths = arg(0).as_array().and_then(|list| {
                    list.iter().map(|path| path.as_str().map(str::to_owned)).collect::<Option<Vec<_>>>()
                });
                let watching = paths.is_some_and(|paths| self.watch_folders(doc, paths, by_date(1)));
                reply.ok(self, watching.into())
            }
            "folder:search" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(query)) => {
                    self.search_folder(doc, path.into(), query.into(), move |app, found| reply.ok(app, found))
                }
                _ => reply.ok(self, json!({ "matches": [], "reading": false })),
            },
            "recent:list" => reply.ok(self, self.list_recent()),
            "recent:remove" => {
                if let Some(path) = arg(0).as_str() {
                    self.remove_recent(path)
                }
                reply.done(self)
            }
            "recent:set-pinned" => {
                if let (Some(path), Some(pinned)) = (arg(0).as_str(), arg(1).as_bool()) {
                    self.pin_recent(path, pinned)
                }
                reply.done(self)
            }
            "recent:clear" => {
                self.recent.clear();
                self.recent_changed();
                reply.done(self)
            }
            "covers:list" => {
                let covers = self.covers.clone();
                let paths: Vec<_> = self.recent.list().iter().filter_map(path_in).collect();
                work(move || covers.read(&paths), move |app, found| reply.ok(app, found))
            }
            "covers:wanted" => match own_path!(self, doc, arg(0)) {
                None => reply.ok(self, false.into()),
                Some(path) => {
                    let (covers, secret) = (self.covers.clone(), self.passwords.contains_key(&path));
                    work(
                        move || {
                            // It may have had no password when its cover was made.
                            if secret {
                                covers.remove(&path)
                            }
                            !secret && !covers.has(&path)
                        },
                        move |app, wanted| reply.ok(app, wanted.into()),
                    )
                }
            },
            "covers:save" => {
                if let (Some(path), Some(cover)) = (own_path!(self, doc, arg(0)), read_cover(arg(1))) {
                    self.save_cover(path, cover)
                }
            }
            "bookmarks:list" => reply.ok(self, self.bookmarks.list().into()),
            "bookmarks:here" => {
                let here = self.bookmark_here(doc, None);
                if let Some(d) = self.docs.get_mut(&doc) {
                    // What the page now knows; later changes go out from here.
                    d.bookmark_sent = Some(here)
                }
                reply.ok(self, here.into())
            }
            "bookmarks:toggle" => {
                let done = self.toggle_bookmark(doc, arg(0).as_str(), page_of(arg(1)));
                reply.ok(self, done)
            }
            "bookmarks:remove" => {
                if let Some(id) = arg(0).as_str() {
                    self.bookmarks.remove(id);
                    self.bookmarks_changed()
                }
                reply.done(self)
            }
            "bookmarks:open" => {
                let found = arg(0).as_str().and_then(|id| self.bookmarks.get(id));
                let place = found.and_then(|mark| Some((path_in(mark)?, Position::read(&mark["position"])?)));
                match place {
                    Some((path, position)) => {
                        // Opening restores the saved position, so the bookmark becomes it first.
                        self.set_position(&path, position.clone());
                        self.open(doc, path, None, Some(position), move |app| reply.done(app))
                    }
                    None => reply.done(self),
                }
            }
            "highlights:list" => {
                let list = arg(0).as_str().map(|path| self.list_highlights(path));
                reply.ok(self, list.unwrap_or_default().into())
            }
            "highlights:add" => {
                let path = self.path(doc).filter(|path| has_places(path)).map(str::to_owned);
                if let (Some(path), Some(fields)) = (path, read_new_highlight(arg(0))) {
                    if (kind(&path) == Kind::Pdf) == fields.get("page").is_some() {
                        self.highlights.add(&path, fields);
                        self.send_highlights(&path)
                    }
                }
                reply.done(self)
            }
            "highlights:color" => {
                if let (Some(path), Some(id), true) =
                    (self.path(doc).map(str::to_owned), arg(0).as_str(), is_highlight_color(arg(1)))
                {
                    self.highlights.set_color(&path, id, arg(1));
                    self.send_highlights(&path)
                }
                reply.done(self)
            }
            "highlights:remove" => {
                if let (Some(path), Some(id)) = (self.path(doc).map(str::to_owned), arg(0).as_str()) {
                    self.highlights.remove(&path, id);
                    self.send_highlights(&path)
                }
                reply.done(self)
            }
            "pdf:page-labels" => {
                if let Some(path) = own_path!(self, doc, arg(0)) {
                    self.set_page_labels(path, arg(1))
                }
            }
            "document:info" => match self.path(doc).map(str::to_owned) {
                Some(path) => {
                    let password = self.passwords.contains_key(&path);
                    work(move || file_info(&path, password), move |app, info| reply.ok(app, info))
                }
                None => reply.ok(self, Value::Null),
            },
            "document:show-in-folder" => {
                if let Some(path) = self.path(doc) {
                    self.show_in_folder(path)
                }
            }
            "document:preview-link" => match (self.path(doc), arg(0).as_str()) {
                (Some(path), Some(href)) => {
                    let (path, href) = (path.to_owned(), href.to_owned());
                    work(
                        move || link_preview(&path, &href),
                        move |app, text| reply.ok(app, text.into()),
                    )
                }
                _ => reply.ok(self, Value::Null),
            },
            "settings:reset" => self.reset_settings(doc, reply),
            _ => return Some(reply),
        }
        None
    }

    fn list_recent(&self) -> Value {
        let list = self.recent.list().into_iter().map(|mut entry| {
            let position = path_in(&entry).and_then(|path| self.positions.get(&path).cloned());
            if let Some((position, end)) = position.and_then(|p| Some((p.clone(), p.end?))) {
                let at = position.page.map_or(position.top, |page| page as f64);
                entry["place"] = json!({ "at": number(at), "end": number(end) })
            }
            entry
        });
        list.collect::<Vec<_>>().into()
    }

    /// The list is another: every page hears, and covers of files no longer on it go.
    fn recent_changed(&self) {
        let (covers, recent) = (self.covers.clone(), self.recent.paths());
        work(move || covers.tidy(&recent), |_, ()| ());
        self.broadcast("recent:updated", json!([self.list_recent()]))
    }

    pub fn remove_recent(&mut self, path: &str) {
        self.recent.remove(path);
        self.recent_changed()
    }
    pub fn pin_recent(&mut self, path: &str, pinned: bool) {
        self.recent.set_pinned(path, pinned);
        self.recent_changed()
    }
    pub fn add_recent(&mut self, path: &str) {
        self.recent.add(path);
        if self.test.is_none() {
            crate::dialogs::add_to_windows_recent(path)
        }
        self.recent_changed()
    }

    /// Keep what the home screen shows of a file, unless a password protects the file.
    pub fn save_cover(&mut self, path: String, cover: Value) {
        if self.passwords.contains_key(&path) {
            return;
        }
        let (covers, recent) = (self.covers.clone(), self.recent.paths());
        work(
            move || covers.save(&path, &cover, &recent),
            |app, kept| {
                if kept {
                    app.broadcast("recent:updated", json!([app.list_recent()]))
                }
            },
        )
    }

    /// Disk writes wait half a second, also during a continuous scroll.
    pub fn set_position(&mut self, path: &str, position: Position) {
        if self.positions.set(path, position) {
            std::thread::spawn(|| {
                std::thread::sleep(Duration::from_millis(500));
                post(|app| app.positions.flush())
            });
        }
    }

    /// The spot a bookmark would mark: where the reader is, or the top of `page`, a PDF page
    /// right-clicked, such as the other page of a spread.
    fn bookmark_spot(&self, path: &str, page: Option<u64>) -> Position {
        let position = self.positions.get(path).cloned().unwrap_or(Position::start(1., None));
        match page {
            Some(page) if position.page.is_some_and(|own| own != page) => {
                Position::start(position.zoom, Some(page))
            }
            _ => position,
        }
    }

    /// The bookmark of `page`, or else of the spot the reader is at. In a PDF spread the reader
    /// is at both pages on screen, so either one counts.
    fn bookmark_on_screen(&self, doc: u32, path: &str, page: Option<u64>) -> Option<&Value> {
        let own = self.bookmarks.at(path, &self.bookmark_spot(path, page));
        let view = self.docs.get(&doc).and_then(|d| d.view.as_ref());
        let spread = view.is_some_and(|view| view["pdfSpread"] == true);
        let reading = self.positions.get(path).and_then(|position| position.page);
        if let (None, None, Some(reading), true) = (own, page, reading, spread) {
            // The spread's left page is the odd one (PdfView's `start`).
            let partner = if reading % 2 == 1 { reading + 1 } else { reading - 1 };
            return self.bookmarks.at(path, &self.bookmark_spot(path, Some(partner)));
        }
        own
    }

    pub fn bookmark_here(&self, doc: u32, page: Option<u64>) -> bool {
        self.path(doc).is_some_and(|path| self.bookmark_on_screen(doc, path, page).is_some())
    }

    /// Tells a page whether its spot has a bookmark, when that has changed.
    pub fn sync_bookmark(&mut self, doc: u32) {
        let here = self.bookmark_here(doc, None);
        let Some(d) = self.docs.get_mut(&doc) else { return };
        if d.bookmark_sent.replace(here) != Some(here) {
            self.send(doc, "bookmark:here", json!([here]))
        }
    }

    fn bookmarks_changed(&mut self) {
        self.broadcast("bookmarks:updated", json!([self.bookmarks.list()]));
        for doc in self.docs.keys().copied().collect::<Vec<_>>() {
            self.sync_bookmark(doc)
        }
    }

    /// Bookmark this spot, or remove the bookmark already here.
    fn toggle_bookmark(&mut self, doc: u32, label: Option<&str>, page: Option<u64>) -> Value {
        let path = self.path(doc).filter(|path| has_places(path)).map(str::to_owned);
        let Some(path) = path.filter(|_| !self.settings_open(doc)) else { return false.into() };
        let existing = self.bookmark_on_screen(doc, &path, page);
        let existing = existing.and_then(|mark| mark["id"].as_str().map(str::to_owned));
        match &existing {
            Some(id) => self.bookmarks.remove(id),
            None => {
                let position = self.bookmark_spot(&path, page);
                let labels = self.page_labels.get(&path);
                let page_label = position.page.and_then(|page| labels?.get(page as usize - 1));
                // The section name belongs to where the reader is, not to another page.
                let reading = self.positions.get(&path).and_then(|own| own.page);
                let label = label.filter(|_| position.page == reading).unwrap_or("");
                self.bookmarks.add(&path, &position, label, page_label.map(String::as_str))
            }
        }
        self.bookmarks_changed();
        if existing.is_some() { "removed" } else { "added" }.into()
    }

    pub fn list_highlights(&self, path: &str) -> Vec<Value> {
        let labels = self.page_labels.get(path);
        let mut list = self.highlights.list(path);
        for item in &mut list {
            let page = item["page"].as_u64();
            let label = page.and_then(|page| labels?.get(page as usize - 1));
            if let Some(label) = label.filter(|label| !label.is_empty()) {
                item["pageLabel"] = label.as_str().into()
            }
        }
        list
    }

    fn send_highlights(&self, path: &str) {
        let update = json!({ "path": path, "list": self.list_highlights(path) });
        self.broadcast("highlights:updated", json!([update]))
    }

    /// The PDF's own names for its pages; anything but a list of texts means it has none.
    fn set_page_labels(&mut self, path: String, labels: &Value) {
        let names = labels.as_array().and_then(|list| {
            list.iter().map(|label| label.as_str().map(str::to_owned)).collect::<Option<Vec<_>>>()
        });
        let names = names.unwrap_or_default();
        let had = self.page_labels.remove(&path).is_some();
        if self.bookmarks.set_page_labels(&path, &names) {
            self.bookmarks_changed()
        }
        let any = !names.is_empty();
        if any {
            self.page_labels.insert(path.clone(), names);
        }
        if (had || any) && !self.highlights.list(&path).is_empty() {
            self.send_highlights(&path)
        }
    }

    fn reset_settings(&mut self, doc: u32, reply: Reply) {
        let Some(win) = self.docs.get(&doc).map(|d| d.win) else { return reply.done(self) };
        if !self.asking_reset.insert(win) {
            return reply.ok(self, Value::Null);
        }
        let buttons = [self.t("settings.reset.cancel"), self.t("settings.reset.action")];
        let (message, detail) = (self.t("settings.reset.confirm"), self.t("settings.reset.detail"));
        self.ask(Some(win), &message, &detail, &buttons, move |app, answer| {
            app.asking_reset.remove(&win);
            if answer != 1 || !app.wins.contains_key(&win) {
                return reply.ok(app, Value::Null);
            }
            match app.update_settings(&crate::settings::normalize(&Value::Null)) {
                // Saving must succeed before the pages forget anything of their own.
                Ok(()) => {
                    app.broadcast("settings:reset", json!([null]));
                    reply.ok(app, app.settings.clone())
                }
                Err(message) => reply.error(app, &message),
            }
        })
    }
}

fn path_in(entry: &Value) -> Option<String> {
    entry["path"].as_str().map(str::to_owned)
}

fn document_kind(path: &str) -> &'static str {
    let extension = extension(path);
    match (kind(path), extension.as_str()) {
        (Kind::Pdf, _) => "pdf",
        (Kind::Image, _) | (_, "tif" | "tiff") => "image",
        (Kind::AudioVideo, _) => "media",
        (Kind::Html, _) => "html",
        (_, "doc" | "docx" | "docm" | "odt" | "rtf") => "word",
        (_, "ppt" | "pptx" | "pptm" | "pps" | "ppsx" | "ppsm") => "slides",
        (_, "hwp" | "hwpx") => "hangul",
        (_, "epub") => "ebook",
        (Kind::Converted, _) => "sheet",
        (_, "ipynb") => "notebook",
        (_, "txt" | "text" | "log") => "text",
        (_, extension) if links::MARKDOWN.contains(&extension) => "markdown",
        _ => "code",
    }
}

/// What the file system knows about a document; less for a file that is gone.
fn file_info(path: &str, password: bool) -> Value {
    let folder = std::path::Path::new(path).parent().map(|folder| folder.to_string_lossy());
    let mut info = json!({
        "path": path, "name": name_of(path), "folder": folder, "kind": document_kind(path),
        "extension": extension(path).to_uppercase(), "password": password
    });
    if let Ok(file) = fs::metadata(path) {
        info["size"] = file.len().into();
        // Some file systems do not keep it.
        let created = file.created().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok());
        if let Some(created) = created.filter(|time| !time.is_zero()) {
            info["created"] = (created.as_millis() as u64).into()
        }
        info["changed"] = changed_at(path).into()
    }
    info
}

/// The text, as Markdown, of the file a link leads to: all of it when the link names a
/// heading, else its beginning. None for anything but a small Markdown or text file.
fn link_preview(path: &str, href: &str) -> Option<String> {
    let Some(Link::Document { path: target, hash }) = links::resolve_link(path, href) else {
        return None;
    };
    let markdown = links::MARKDOWN.contains(&extension(&target).as_str());
    if !markdown && !text::is_text(&target) {
        return None;
    }
    // Resting the mouse on file://server/share/a.md must not make Windows sign in there.
    let server = |path: &str| url::Url::from_file_path(path).ok()?.host_str().map(str::to_owned);
    if server(&target) != server(path) {
        return None;
    }
    let file = fs::metadata(&target).ok()?;
    if !file.is_file() || file.len() > 512 * 1024 {
        return None;
    }
    let content = text::decode(&fs::read(&target).ok()?);
    let whole = hash.is_some() && markdown;
    // Finding a heading takes the whole text through the parser: up to about 0.5 s for this.
    if whole && length(&content) > 60_000 {
        return None;
    }
    let shown = if whole { content } else { cut(&content, 20_000).to_owned() };
    Some(text::as_markdown(&target, shown))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_of_file_has_its_name() {
        for (path, kind) in [
            ("a.PDF", "pdf"), ("a.tif", "image"), ("a.png", "image"), ("a.mp3", "media"),
            ("a.docm", "word"), ("a.rtf", "word"), ("a.ppsx", "slides"), ("a.hwpx", "hangul"),
            ("a.epub", "ebook"), ("a.csv", "sheet"), ("a.htm", "html"), ("a.ipynb", "notebook"),
            ("a.mdx", "markdown"), ("a.log", "text"), ("a.rs", "code"),
        ] {
            assert_eq!(document_kind(path), kind, "{path}")
        }
    }

    #[test]
    fn a_link_shows_the_beginning_of_a_text_or_all_of_it_for_a_heading() {
        let folder = std::env::temp_dir().join(format!("muni-link-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        let source = folder.join("a.md");
        let source = source.to_str().unwrap();
        fs::write(folder.join("b.md"), format!("# b\n{}", "x".repeat(30_000))).unwrap();
        fs::write(folder.join("long.md"), "x".repeat(70_000)).unwrap();
        fs::write(folder.join("c.txt"), "c").unwrap();
        fs::write(folder.join("d.csv"), "d").unwrap();
        assert_eq!(link_preview(source, "b.md").unwrap().len(), 20_000);
        assert_eq!(link_preview(source, "b.md#b").unwrap().len(), 30_004);
        assert_eq!(link_preview(source, "long.md#x"), None);
        assert_eq!(link_preview(source, "c.txt").unwrap(), "```text\nc\n```\n");
        for href in ["d.csv", "none.md", "https://example.com/a.md", "file://server/share/a.md"] {
            assert_eq!(link_preview(source, href), None)
        }
        fs::remove_dir_all(folder).unwrap()
    }
}
