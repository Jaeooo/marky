//! Reading a file and handing it to its document renderer.

use crate::{
    app::{work, App},
    converted::Failure,
    ipc::bytes,
    links::{self, kind, Kind},
    navigation::Target,
    position::Position,
    text,
};
use serde_json::{json, Value};
use std::{fs, io};

/// What a file gave its page, read away from the state's thread.
enum Loaded {
    Text(String),
    Pdf(Vec<u8>),
    Image(Vec<u8>, Vec<String>),
    Page,
    /// The page made of it, or that it waits for its password; `wrong`: it had one.
    Converted(String),
    Locked { wrong: bool },
}

/// The images in a file's folder, in Explorer's order, for previous and next.
fn sibling_images(path: &str) -> Vec<String> {
    let Some(folder) = std::path::Path::new(path).parent() else { return Vec::new() };
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut paths: Vec<_> = entries
        .filter_map(|entry| entry.path().to_str().map(str::to_owned))
        .filter(|path| kind(path) == Kind::Image)
        .collect();
    let names = crate::folder::Names::new(false);
    paths.sort_by_cached_key(|path| names.key(path));
    paths
}

fn load(path: &str) -> io::Result<Loaded> {
    // Windows says "access denied" for a folder; the reader should hear what it is.
    if fs::metadata(path)?.is_dir() {
        return Err(io::ErrorKind::IsADirectory.into());
    }
    Ok(match kind(path) {
        Kind::Text => Loaded::Text(text::as_markdown(path, text::decode(&fs::read(path)?))),
        Kind::Pdf => Loaded::Pdf(fs::read(path)?),
        Kind::Image => Loaded::Image(fs::read(path)?, sibling_images(path)),
        _ => Loaded::Page,
    })
}

/// Why reading a file failed, as a key of the locale files.
fn error_key(error: &io::Error) -> Option<&'static str> {
    Some(match (error.kind(), error.raw_os_error()) {
        (io::ErrorKind::NotFound, _) => "dialog.fileNotFound",
        (io::ErrorKind::PermissionDenied, _) => "dialog.noPermission",
        (io::ErrorKind::IsADirectory, _) => "dialog.notAFile",
        // Another program has it open for itself.
        (_, Some(32 | 33)) => "dialog.fileBusy",
        _ => return None,
    })
}

impl App {
    /// Open a file in a document now, or as soon as its page listens.
    pub fn open_in(&mut self, doc: u32, path: &str) {
        let path = links::resolve(path);
        match self.docs.get_mut(&doc) {
            Some(d) if !d.ready => d.pending = Some(path),
            Some(_) => self.open(doc, path, None, None, |_| ()),
            None => {}
        }
    }

    /// With a position it is a place to go to, even in the document already open.
    pub fn open(
        &mut self,
        doc: u32,
        path: String,
        hash: Option<String>,
        position: Option<Position>,
        then: impl FnOnce(&mut App) + Send + 'static,
    ) {
        let Some(d) = self.docs.get_mut(&doc) else { return then(self) };
        let generation = d.nav.start_open();
        let asked = position.is_some();
        // An empty tab is taken from here on, not only once the file has been read.
        if d.path.is_none() {
            d.pending = Some(path.clone())
        }
        self.navigation_changed(doc);
        let target = Target { path, hash, position };
        self.load(doc, generation, target.clone(), move |app, position| {
            app.no_longer_pending(doc, &target.path);
            let target = position.map(|position| Target { position, ..target });
            let Some(d) = app.docs.get_mut(&doc) else { return then(app) };
            if d.nav.finish_open(generation, target, asked) {
                app.navigation_changed(doc)
            }
            then(app)
        })
    }

    fn no_longer_pending(&mut self, doc: u32, path: &str) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        if d.pending.as_deref() == Some(path) {
            d.pending = None;
            let win = d.win;
            self.sync_tabs(win)
        }
    }

    pub fn navigate(&mut self, doc: u32, back: bool) {
        if self.settings_open(doc) {
            return;
        }
        let Some(d) = self.docs.get_mut(&doc) else { return };
        let Some((generation, target, commit)) = d.nav.start_move(back) else { return };
        self.navigation_changed(doc);
        self.load(doc, generation, target.clone(), move |app, position| {
            let target = position.map(|position| Target { position, ..target });
            let Some(d) = app.docs.get_mut(&doc) else { return };
            if d.nav.finish(generation, target, commit) {
                app.navigation_changed(doc)
            }
        })
    }

    /// Reads a file and shows it, unless a newer open took its place meanwhile. `then` gets
    /// the position it opened at, or nothing when it did not open.
    fn load(
        &mut self,
        doc: u32,
        generation: u64,
        target: Target,
        then: impl FnOnce(&mut App, Option<Option<Position>>) + Send + 'static,
    ) {
        let kind = kind(&target.path);
        // A place in the PDF already on screen: no need to read it again.
        if let (Kind::Pdf, Some(position)) = (kind, &target.position) {
            if self.path(doc) == Some(&target.path) {
                let to = json!({ "path": target.path, "position": position.json() });
                self.send(doc, "pdf:go", json!([to]));
                return then(self, Some(Some(position.clone())));
            }
        }
        // A place in the page already on screen, likewise.
        if let (Kind::Html | Kind::Converted, Some(position)) = (kind, &target.position) {
            if self.path(doc) == Some(&target.path) && !self.docs[&doc].locked {
                let to = json!({ "path": target.path, "position": position.json() });
                self.send(doc, "page:go", json!([to]));
                return then(self, Some(Some(position.clone())));
            }
        }
        let path = target.path.clone();
        let finish = move |app: &mut App, loaded: Result<Loaded, Failure>| {
            if !app.docs.get(&doc).is_some_and(|d| d.nav.is_current(generation)) {
                return then(app, None);
            }
            match loaded {
                Ok(loaded) => {
                    let position = app.show(doc, &target, loaded);
                    then(app, Some(position))
                }
                Err(failure) => {
                    let reason = match failure {
                        Failure::Disk(error) => app.read_error(&error),
                        _ => app.t("dialog.convertFailed"),
                    };
                    let text = format!("{reason}\n\n{}", target.path);
                    app.error_box(&app.t("dialog.openFailedTitle"), &text);
                    then(app, None)
                }
            }
        };
        let photo = matches!(links::extension(&path).as_str(), "heic" | "heif");
        if kind != Kind::Converted && !photo {
            return work(move || load(&path), move |app, loaded| {
                finish(app, loaded.map_err(Failure::Disk))
            });
        }
        self.converted_page(doc, path.clone(), move |app, page| match page {
            Ok(page) if photo => work(
                move || Ok(Loaded::Image(fs::read(page)?, sibling_images(&path))),
                move |app, loaded: io::Result<_>| finish(app, loaded.map_err(Failure::Disk)),
            ),
            Ok(page) => finish(app, Ok(Loaded::Converted(page))),
            Err(failure) => {
                // Whatever went wrong, the next try asks for the password again.
                let wrong = app.passwords.remove(&path).is_some();
                match failure {
                    Failure::Locked if !photo => finish(app, Ok(Loaded::Locked { wrong })),
                    failure => finish(app, Err(failure)),
                }
            }
        })
    }

    pub fn read_error(&self, error: &io::Error) -> String {
        match error_key(error) {
            Some(key) => self.t(key),
            None => {
                let detail = error.to_string();
                crate::i18n::t(self.language, "dialog.unexpected", &[("detail", &detail)])
            }
        }
    }

    fn show(&mut self, doc: u32, target: &Target, loaded: Loaded) -> Option<Position> {
        let path = &target.path;
        let arrived = target.position.is_some();
        let saved = target.position.clone().or_else(|| self.positions.get(path).cloned());
        let zoom = self.settings["defaultZoom"].as_f64().unwrap_or(1.);
        let position = match &loaded {
            Loaded::Text(_) => Some(saved.unwrap_or(Position::start(zoom, None))),
            Loaded::Pdf(_) => Some(saved.unwrap_or(Position::start(zoom, Some(1)))),
            Loaded::Page | Loaded::Converted(_) | Loaded::Locked { .. } => saved,
            Loaded::Image(..) => None,
        };
        let at = position.as_ref().map(Position::json);
        if let Some(d) = self.docs.get_mut(&doc) {
            d.path = Some(path.clone());
            d.locked = matches!(loaded, Loaded::Locked { .. });
            d.page = match &loaded {
                Loaded::Page => Some(links::file_url(path)),
                Loaded::Converted(page) => Some(links::file_url(page)),
                _ => None,
            }
        }
        self.watch_file(doc);
        match loaded {
            Loaded::Text(content) => {
                let mut file = json!({
                    "path": path, "content": content, "code": text::is_code(path),
                    "baseUrl": links::file_url(path), "position": at, "arrived": arrived
                });
                // A new link goes to its fragment; back and forward restore the visit's place.
                if let (Some(hash), false) = (&target.hash, arrived) {
                    file["hash"] = hash.as_str().into()
                }
                self.send(doc, "file:opened", json!([file]))
            }
            Loaded::Pdf(data) => {
                let mut file = json!({ "path": path, "data": bytes(0), "position": at, "arrived": arrived });
                if let Some(password) = self.passwords.get(path) {
                    file["password"] = password.as_str().into()
                }
                self.send_with(doc, "file:opened-pdf", json!([file]), &[data])
            }
            Loaded::Image(data, siblings) => {
                let image = json!({ "data": bytes(0), "siblings": siblings });
                let file = json!({ "path": path, "url": links::file_url(path), "image": image });
                self.send_with(doc, "file:opened-html", json!([file]), &[data])
            }
            loaded => {
                let page = if let Loaded::Converted(page) = &loaded { page } else { path };
                let hash = target.hash.as_deref().unwrap_or("");
                let mut file = json!({ "path": path, "url": links::file_url(page) + hash });
                if let Loaded::Locked { wrong } = loaded {
                    file["locked"] = json!({ "wrong": wrong })
                }
                // A link to a place in the page goes there, not to where it was left.
                if target.hash.is_none() {
                    file["position"] = at.unwrap_or_default()
                }
                self.send(doc, "file:opened-html", json!([file]))
            }
        }
        self.add_recent(path);
        self.grow_window(doc);
        let win = self.docs[&doc].win;
        self.sync_tabs(win);
        position
    }

    pub fn navigation_changed(&mut self, doc: u32) {
        let Some(d) = self.docs.get(&doc) else { return };
        let win = d.win;
        self.send(doc, "navigation:updated", json!([navigation_json(d.nav.state())]));
        self.sync_tabs(win)
    }

    pub fn save_position(&mut self, doc: u32, path: &str, position: Position) {
        let kind = kind(path);
        if self.path(doc) != Some(path) || matches!(kind, Kind::Image | Kind::AudioVideo) {
            return;
        }
        if position.page.is_some() != (kind == Kind::Pdf) {
            return;
        }
        if let Some(d) = self.docs.get_mut(&doc) {
            d.nav.update_position(path, &position)
        }
        self.set_position(path, position);
        self.sync_bookmark(doc)
    }

    /// Files picked or dropped together: the first opens here, the others in tabs.
    pub fn open_files(&mut self, doc: u32, paths: Vec<String>) {
        // Among several, only what Muni can open: a folder's worth may hold anything.
        let known: Vec<_> = paths.iter().filter(|path| links::can_open(path)).cloned().collect();
        let chosen: Vec<_> =
            if known.is_empty() { paths.into_iter().take(1).collect() } else { known };
        let mut chosen = chosen.into_iter().map(|path: String| links::resolve(&path));
        let (Some(first), Some(win)) = (chosen.next(), self.docs.get(&doc).map(|d| d.win)) else {
            return;
        };
        self.open(doc, first, None, None, |_| ());
        for path in chosen {
            self.add_sleeping_tab(win, path, None);
        }
    }
}

pub fn navigation_json((back, forward): (bool, bool)) -> Value {
    json!({ "canGoBack": back, "canGoForward": forward })
}
