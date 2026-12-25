//! The sidebar's folder: its files, what changes in it, and the search below it.

use crate::{
    app::{after, post, work, App, Doc},
    converted::CLOSED,
    dir_watch::{DirWatch, Event},
    links::{self, extension, kind, Kind},
    text,
};
use serde_json::{json, Value};
use std::{
    cmp::Reverse,
    collections::BTreeSet,
    fs, io,
    path::{Path, PathBuf},
    sync::{Arc, Weak},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows::{core::PCSTR, Win32::Globalization::*};

const MAX_ENTRIES: usize = 2000;
const MAX_RESULTS: usize = 200;
const MAX_FILES: usize = 3000;
const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_DOCUMENT_BYTES: u64 = 100 * 1024 * 1024;
/// All texts of documents that are kept.
const MAX_TEXTS: usize = 100_000_000;
const SNIPPET_LENGTH: usize = 160;
/// Text before the match in a snippet from a document, which has no lines to begin at: the
/// match shows in a narrow sidebar.
const SNIPPET_LEAD: usize = 8;
/// A burst (git checkout, unzip) is told once it pauses this long,
const QUIET: Duration = Duration::from_millis(200);
/// or, while it goes on, this often.
const MAX_WAIT: Duration = Duration::from_secs(2);

/// Puts names in order, 2 before 10, by the library that Chromium has too: Windows comes with it.
pub struct Names(*mut UCollator);

impl Names {
    /// `exact`: capitals and accents count, after everything else.
    pub fn new(exact: bool) -> Self {
        let mut status = UErrorCode(0);
        let strength = if exact { UCOL_TERTIARY } else { UCOL_PRIMARY };
        unsafe {
            let names = ucol_open(PCSTR::null(), &mut status);
            ucol_setAttribute(names, UCOL_NUMERIC_COLLATION, UCOL_ON, &mut status);
            ucol_setStrength(names, strength);
            Self(names)
        }
    }

    /// Keys compare as the names do.
    pub fn key(&self, name: &str) -> Vec<u8> {
        let name: Vec<u16> = name.encode_utf16().collect();
        let get = |key: &mut [u8]| unsafe {
            let size = key.len() as i32;
            ucol_getSortKey(self.0, name.as_ptr(), name.len() as i32, key.as_mut_ptr(), size) as usize
        };
        let mut key = vec![0; name.len() * 4 + 16];
        let size = get(&mut key);
        if size > key.len() {
            key.resize(size, 0);
            get(&mut key);
        }
        key.truncate(size);
        key
    }
}

impl Drop for Names {
    fn drop(&mut self) {
        unsafe { ucol_close(self.0) }
    }
}

struct Entry {
    name: String,
    path: PathBuf,
    folder: bool,
}

/// What Muni shows of a folder: sub-folders and files it opens, but no hidden names and no links.
fn entries(folder: &Path) -> io::Result<Vec<Entry>> {
    let entries = fs::read_dir(folder)?.flatten().filter_map(|entry| {
        let name = entry.file_name().into_string().ok()?;
        let kind = entry.file_type().ok()?;
        let shown = if kind.is_dir() { name != "node_modules" } else { kind.is_file() && links::can_open(&name) };
        let entry = Entry { path: entry.path(), folder: kind.is_dir(), name };
        (shown && !entry.name.starts_with('.')).then_some(entry)
    });
    Ok(entries.collect())
}

/// One level of a folder: sub-folders first, then the files, by name or the latest change first.
fn list(folder: &str, by_date: bool) -> io::Result<Value> {
    let changed = |entry: &Entry| {
        // Gone since it was listed: the watch brings a new list.
        let time = fs::metadata(&entry.path).and_then(|file| file.modified()).ok()?;
        time.duration_since(UNIX_EPOCH).ok()
    };
    let mut shown: Vec<_> = entries(Path::new(folder))?
        .into_iter()
        .map(|entry| (by_date.then(|| changed(&entry).unwrap_or_default()), entry))
        .collect();
    let names = Names::new(false);
    shown.sort_by_cached_key(|(time, entry)| (!entry.folder, Reverse(*time), names.key(&entry.name)));
    let shown = shown.into_iter().take(MAX_ENTRIES).map(|(time, entry)| {
        let mut shown = json!({ "name": entry.name, "path": entry.path.to_str(), "directory": entry.folder });
        if let Some(time) = time {
            shown["modified"] = (time.as_secs_f64() * 1000.).into()
        }
        shown
    });
    Ok(shown.collect())
}

/// Tells when the folders one sidebar shows change on disk: the root and the expanded folders,
/// one level each.
///
/// An open watch below a folder keeps that folder from being renamed or moved, so expanded
/// folders are covered by one deep watch on the root: a single handle, with nothing read in
/// advance, whose events from folders not shown are dropped.
#[derive(Default)]
pub struct FolderWatch {
    root: String,
    shown: BTreeSet<String>,
    by_date: bool,
    /// Whether the next change will be noticed.
    watching: bool,
    /// Its number, and whether it is deep.
    watch: Option<(u32, bool, DirWatch)>,
    changed: BTreeSet<String>,
    /// When to tell what changed, and since when it has been changing.
    due: Option<(Instant, Instant)>,
}

impl FolderWatch {
    fn mark(&mut self, folder: Option<&Path>) -> bool {
        let Some(folder) = folder.and_then(Path::to_str).filter(|path| self.shown.contains(*path)) else {
            return false;
        };
        self.changed.insert(folder.to_owned());
        let now = Instant::now();
        let since = self.due.map_or(now, |(_, since)| since);
        let first = self.due.is_none();
        self.due = Some(((now + QUIET).min(since + MAX_WAIT), since));
        first
    }

    /// Whether something is now to be told that was not before.
    fn hear(&mut self, event: Event) -> bool {
        let mut first = false;
        let (name, contents) = match event {
            Event::Entry(name) => (name, false),
            Event::Contents(name) => (name, true),
            Event::Many | Event::Gone => {
                for folder in self.shown.clone() {
                    first |= self.mark(Some(Path::new(&folder)))
                }
                return first;
            }
        };
        let path = Path::new(&self.root).join(name);
        let hidden = path.file_name().is_some_and(|name| name.to_string_lossy().starts_with('.'));
        // Hidden entries aren't listed, and a file's new content only moves it in the date order.
        if hidden || (contents && !self.by_date) {
            return false;
        }
        let parent = path.parent();
        if !contents {
            // It may be another folder of that name now.
            first |= self.mark(Some(&path))
        }
        first |= self.mark(parent);
        // An entry added or removed is also a change of the folder, which may move up in its parent.
        if self.by_date {
            first |= self.mark(parent.and_then(Path::parent))
        }
        first
    }
}

/// A search goes on while its document keeps the other end: until the next search or its close.
pub type Search = Arc<()>;

/// The texts of documents, by path; the ones used longest ago first.
/// shortcut: in memory, so the first search after a start reads the folder again; keep them on
/// disk if that is too slow for large folders.
#[derive(Default)]
pub struct Texts(Vec<(String, Version, Pages)>);
type Version = (SystemTime, u64, Option<String>);
/// By page; none for a document that cannot be read.
type Pages = Arc<Vec<String>>;

impl Texts {
    fn get(&mut self, path: &str, version: &Version) -> Option<Pages> {
        let at = self.0.iter().position(|(own, of, _)| own == path && of == version)?;
        let entry = self.0.remove(at);
        self.0.push(entry);
        Some(self.0.last()?.2.clone())
    }
    fn put(&mut self, path: String, version: Version, pages: Pages) {
        self.0.retain(|(own, ..)| *own != path);
        self.0.push((path, version, pages));
        let size = |pages: &Pages| pages.iter().map(String::len).sum::<usize>();
        let mut total: usize = self.0.iter().map(|(.., pages)| size(pages)).sum();
        while total > MAX_TEXTS {
            total -= size(&self.0.remove(0).2)
        }
    }
}

struct Looking<'a> {
    root: &'a Path,
    needle: String,
    names: Names,
    search: &'a Weak<()>,
    seen: usize,
    matches: Vec<Value>,
    /// PDF, Office, HTML and e-book files, whose text takes longer.
    documents: Vec<String>,
}

fn name_below(root: &Path, path: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().into_owned()
}

/// Counted as JavaScript does, which the length of a snippet was set for.
fn cut(text: &str, from: usize, length: usize) -> String {
    let units: Vec<u16> = text.encode_utf16().skip(from).take(length).collect();
    String::from_utf16_lossy(&units)
}

impl Looking<'_> {
    /// The first line of a text file with what is looked for.
    fn line(&self, path: &Path) -> Option<(usize, String)> {
        if fs::metadata(path).ok()?.len() > MAX_FILE_BYTES {
            return None;
        }
        let content = text::decode(&fs::read(path).ok()?);
        let mut lines = content.split('\n').enumerate();
        let (at, line) = lines.find(|(_, line)| line.to_lowercase().contains(&self.needle))?;
        Some((at + 1, cut(line.trim(), 0, SNIPPET_LENGTH)))
    }

    fn walk(&mut self, folder: &Path) {
        let mut entries = entries(folder).unwrap_or_default();
        entries.sort_by_cached_key(|entry| self.names.key(&entry.name));
        for Entry { name, path, folder } in entries {
            if self.matches.len() >= MAX_RESULTS || self.seen >= MAX_FILES || self.search.strong_count() == 0 {
                return;
            }
            if folder {
                self.walk(&path);
                continue;
            }
            self.seen += 1;
            let mut hit = None;
            // A notebook is text to the reader, but not in its file.
            let plain = kind(&name) == Kind::Text && extension(&name) != "ipynb";
            if plain {
                hit = self.line(&path)
            } else if !matches!(kind(&name), Kind::Image | Kind::AudioVideo) {
                self.documents.extend(path.to_str().map(str::to_owned))
            }
            if hit.is_some() || name.to_lowercase().contains(&self.needle) {
                let (line, snippet) = hit.unwrap_or_default();
                self.matches.push(json!({
                    "path": path.to_str(), "name": name_below(self.root, &path), "line": line, "snippet": snippet
                }))
            }
        }
    }
}

/// The first match in a document's text.
fn look_in(root: &Path, path: &str, pages: &[String], needle: &str) -> Option<Value> {
    pages.iter().enumerate().find_map(|(index, text)| {
        let lower = text.to_lowercase();
        let at = lower[..lower.find(needle)?].encode_utf16().count();
        let from = at.saturating_sub(SNIPPET_LEAD);
        let start = if from > 0 { "…" } else { "" };
        let mut found = json!({
            "path": path, "name": name_below(root, Path::new(path)), "line": 0,
            "snippet": format!("{start}{}", cut(text, from, SNIPPET_LENGTH))
        });
        if kind(path) == Kind::Pdf {
            found["page"] = (index + 1).into()
        }
        Some(found)
    })
}

/// A search through the documents of a folder, one after the other.
struct Reading {
    doc: u32,
    /// As the page asked, which knows the answers by it.
    asked: (String, String),
    root: String,
    needle: String,
    search: Weak<()>,
    documents: std::vec::IntoIter<String>,
    found: usize,
}

impl App {
    pub fn list_folder(&self, folder: &str, by_date: bool, then: impl FnOnce(&mut App, Value) + Send + 'static) {
        let folder = links::resolve(folder);
        // Gone or unreadable: null, and the sidebar tells the reader.
        work(move || list(&folder, by_date).unwrap_or_default(), then)
    }

    /// The folders on screen, the root first; none to stop. Replaces the ones before. False
    /// when they cannot be watched.
    pub fn watch_folders(&mut self, doc: u32, folders: Vec<String>, by_date: bool) -> bool {
        let Some(d) = self.docs.get_mut(&doc) else { return false };
        let folders: Vec<_> = folders.iter().map(|path| links::resolve(path)).collect();
        let root = folders.first().cloned().unwrap_or_default();
        if d.folders.root != root {
            d.folders.watch = None
        }
        d.folders.root = root;
        d.folders.shown = folders.into_iter().collect();
        d.folders.by_date = by_date;
        self.open_folder_watch(doc);
        self.docs[&doc].folders.watching
    }

    fn open_folder_watch(&mut self, doc: u32) {
        let id = self.next_id();
        let Some(d) = self.docs.get_mut(&doc) else { return };
        let folders = &mut d.folders;
        folders.watching = true;
        if folders.shown.is_empty() {
            return folders.watch = None;
        }
        let deep = folders.shown.len() > 1;
        if folders.watch.as_ref().is_some_and(|(_, own, _)| *own == deep) {
            return;
        }
        let hear = move |event| post(move |app| app.folder_event(doc, id, event));
        // The new one first, so that no moment is unwatched.
        let watch = DirWatch::new(Path::new(&folders.root), deep, hear);
        folders.watching = watch.is_ok();
        folders.watch = watch.ok().map(|watch| (id, deep, watch))
    }

    fn folder_event(&mut self, doc: u32, id: u32, event: Event) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        // From a watch that another one took the place of.
        if d.folders.watch.as_ref().is_none_or(|(own, ..)| *own != id) {
            return;
        }
        if event == Event::Gone {
            // Not opened again at once, as that could fail the same way for ever; showing the
            // folders again or coming back to the window does it.
            d.folders.watch = None;
            d.folders.watching = false
        }
        if d.folders.hear(event) {
            self.tell_folders(doc)
        }
    }

    /// Waits for the end of a burst, then tells the page what changed.
    fn tell_folders(&mut self, doc: u32) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        let Some((due, _)) = d.folders.due else { return };
        let left = due.saturating_duration_since(Instant::now());
        if !left.is_zero() {
            return after(left.as_millis() as u64 + 1, move |app| app.tell_folders(doc));
        }
        let folders = &mut d.folders;
        folders.due = None;
        let mut changed = std::mem::take(&mut folders.changed);
        changed.retain(|path| folders.shown.contains(path));
        let change = json!({ "dirs": changed, "watching": folders.watching });
        if !changed.is_empty() {
            self.send(doc, "folder:changed", json!([change]))
        }
    }

    /// Back from another program: look again, whatever the watches said. Some network drives
    /// never tell, and Windows says nothing when the root is moved.
    pub fn recheck_folders(&mut self, win: u32) {
        let shows = |d: &Doc| d.win == win && !d.folders.root.is_empty();
        let docs = self.docs.iter().filter(|(_, d)| shows(d)).map(|(id, _)| *id);
        for doc in docs.collect::<Vec<_>>() {
            let Some(d) = self.docs.get_mut(&doc) else { continue };
            d.folders.watch = None;
            self.open_folder_watch(doc);
            let Some(d) = self.docs.get_mut(&doc) else { continue };
            d.folders.changed = d.folders.shown.clone();
            // A burst that is being waited for keeps its own time.
            if d.folders.due.is_none() {
                let now = Instant::now();
                d.folders.due = Some((now, now));
                self.tell_folders(doc)
            }
        }
    }

    /// Searches below a folder without regard to capitals: the names of the files Muni opens
    /// and the text of Markdown and text files, one result for each file. The matches in other
    /// documents follow as they are read.
    /// shortcut: reads files one by one with no index, fine for a notes folder; build an index
    /// if folders reach tens of thousands of files.
    pub fn search_folder(
        &mut self,
        doc: u32,
        folder: String,
        query: String,
        then: impl FnOnce(&mut App, Value) + Send + 'static,
    ) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        d.search = Search::default();
        let search = Arc::downgrade(&d.search);
        let root = links::resolve(&folder);
        let needle = query.trim().to_lowercase();
        let mut reading = Reading {
            doc,
            // White space counts as a single space in the text of a document.
            needle: needle.split_whitespace().collect::<Vec<_>>().join(" "),
            asked: (folder, query),
            root: root.clone(),
            search: search.clone(),
            documents: Vec::new().into_iter(),
            found: 0,
        };
        let look = move || {
            let root = Path::new(&root);
            let names = Names::new(true);
            let mut looking =
                Looking { root, needle, names, search: &search, seen: 0, matches: Vec::new(), documents: Vec::new() };
            if !looking.needle.is_empty() {
                looking.walk(root)
            }
            (looking.matches, looking.documents)
        };
        work(look, move |app, (matches, documents)| {
            let goes_on = !documents.is_empty() && reading.search.strong_count() > 0;
            then(app, json!({ "matches": matches, "reading": goes_on }));
            if goes_on {
                reading.documents = documents.into_iter();
                app.search_next(reading)
            }
        })
    }

    fn search_update(&self, reading: &Reading, key: &str, value: Value) {
        let (folder, query) = &reading.asked;
        let mut update = json!({ "dir": folder, "query": query });
        update[key] = value;
        self.send(reading.doc, "folder:search-update", json!([update]))
    }

    fn search_next(&mut self, mut reading: Reading) {
        if reading.search.strong_count() == 0 {
            return;
        }
        let next = reading.documents.next().filter(|_| reading.found < MAX_RESULTS);
        let Some(path) = next else { return self.search_update(&reading, "done", true.into()) };
        self.document_text(reading.doc, path.clone(), move |_, pages| {
            work(
                move || {
                    let found = look_in(Path::new(&reading.root), &path, &pages, &reading.needle);
                    (reading, found)
                },
                |app, (mut reading, found)| {
                    if let Some(found) = found.filter(|_| reading.search.strong_count() > 0) {
                        reading.found += 1;
                        app.search_update(&reading, "match", found)
                    }
                    app.search_next(reading)
                },
            )
        })
    }

    /// A document's text by page, white space as single spaces; nothing when it cannot be read.
    fn document_text(&mut self, doc: u32, path: String, then: impl FnOnce(&mut App, Pages) + Send + 'static) {
        let file = path.clone();
        let look = move || {
            let file = fs::metadata(file).ok().filter(|file| file.len() <= MAX_DOCUMENT_BYTES)?;
            Some((file.modified().ok()?, file.len()))
        };
        work(look, move |app, file| {
            let Some((time, size)) = file else { return then(app, Pages::default()) };
            let password = app.passwords.get(&path).cloned();
            let version = (time, size, password.clone());
            if let Some(pages) = app.texts.get(&path, &version) {
                return then(app, pages);
            }
            let file = path.clone();
            work(move || fs::read(file), move |app, data| {
                let Ok(data) = data else { return then(app, Pages::default()) };
                let mut job = json!({ "read": path });
                if let Some(password) = password {
                    job["password"] = password.into()
                }
                app.ask_page(doc, job, data, move |app, answer| {
                    if let Err(error) = &answer {
                        eprintln!("could not read a file: {error}")
                    }
                    let closed = matches!(&answer, Err(error) if error == CLOSED);
                    let pages = answer.map(|(mut answer, _)| answer["pages"].take()).unwrap_or_default();
                    let pages: Vec<String> = serde_json::from_value(pages).unwrap_or_default();
                    let pages = Arc::new(pages);
                    if !closed {
                        app.texts.put(path, version, pages.clone())
                    }
                    then(app, pages)
                })
            })
        })
    }
}

const MAX_COPIES: usize = 200;
const MAX_COPIED_BYTES: u64 = 20 * 1024 * 1024;
const COPY_TIME: Duration = Duration::from_secs(60);

/// Copies the text of the documents below `root` into `dest`, one "<name>.txt" per file, so a
/// model can search them without access to the folder itself. Hidden files and links are left
/// out, and `avoid` is never entered: Muni's own copies, when they lie below the root. Copies of
/// unchanged files are kept from last time. Gives how many there are, and how many were left out.
/// shortcut: 200 files, 60 seconds; what is over is counted as left out, and the next question
/// copies more. Index in the background if folders outgrow that.
pub fn copy_text(
    root: &Path,
    dest: &Path,
    avoid: &Path,
    read: &dyn Fn(&str) -> Option<String>,
    stopped: &dyn Fn() -> bool,
) -> io::Result<(usize, usize)> {
    let deadline = Instant::now() + COPY_TIME;
    let mut copying = Copying { root, dest, avoid, read, stopped, deadline, names: Names::new(true), kept: BTreeSet::new(), left: 0 };
    fs::create_dir_all(dest)?;
    copying.walk(root);
    // Files deleted, renamed or no longer included since the last question.
    if !stopped() {
        copying.clean(dest)
    }
    Ok((copying.kept.len(), copying.left))
}

struct Copying<'a> {
    root: &'a Path,
    dest: &'a Path,
    avoid: &'a Path,
    read: &'a dyn Fn(&str) -> Option<String>,
    stopped: &'a dyn Fn() -> bool,
    deadline: Instant,
    names: Names,
    kept: BTreeSet<PathBuf>,
    left: usize,
}

impl Copying<'_> {
    fn walk(&mut self, folder: &Path) {
        let mut entries = entries(folder).unwrap_or_default();
        entries.sort_by_cached_key(|entry| self.names.key(&entry.name));
        for Entry { name, path, folder } in entries {
            if (self.stopped)() {
                return;
            }
            if folder {
                if path != self.avoid && Instant::now() < self.deadline {
                    self.walk(&path)
                }
            } else if !matches!(kind(&name), Kind::Image | Kind::AudioVideo) {
                let copy = if self.kept.len() < MAX_COPIES { self.copy(&path) } else { None };
                match copy {
                    Some(copy) => {
                        self.kept.insert(copy);
                    }
                    None => self.left += 1,
                }
            }
        }
    }

    fn copy(&self, path: &Path) -> Option<PathBuf> {
        let target = self.dest.join(format!("{}.txt", name_below(self.root, path)));
        // To the millisecond, as the Electron app set it.
        let changed = |path: &Path| {
            let time = fs::metadata(path).ok()?.modified().ok()?;
            Some((time, time.duration_since(UNIX_EPOCH).ok()?.as_millis()))
        };
        let (time, since) = changed(path)?;
        if changed(&target).is_none_or(|(_, own)| own != since) {
            if fs::metadata(path).ok()?.len() > MAX_COPIED_BYTES || Instant::now() > self.deadline {
                return None;
            }
            let text = (self.read)(path.to_str()?)?;
            fs::create_dir_all(target.parent()?).ok()?;
            fs::write(&target, text).ok()?;
            fs::File::options().write(true).open(&target).and_then(|file| file.set_modified(time)).ok()?
        }
        Some(target)
    }

    fn clean(&self, folder: &Path) {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                self.clean(&path)
            } else if !self.kept.contains(&path) {
                let _ = fs::remove_file(path);
            }
        }
    }
}

/// Most characters of a document a model is sent in one prompt (about 100k tokens).
const PROMPT_LIMIT: usize = 300_000;

impl App {
    /// The document's text for a prompt, cut at PROMPT_LIMIT. PDFs mark each page as "[Page N]" so
    /// answers can cite pages. None for images, audio and video.
    pub fn prompt_text(
        &mut self,
        doc: u32,
        path: String,
        then: impl FnOnce(&mut App, Result<Option<String>, String>) + Send + 'static,
    ) {
        if matches!(kind(&path), Kind::Image | Kind::AudioVideo) {
            return then(self, Ok(None));
        }
        let limited = |text: String| match crate::stores::cut(&text, PROMPT_LIMIT) {
            all if all.len() == text.len() => text,
            part => format!("{part}\n[The rest of the document was cut off.]"),
        };
        let done = move |app: &mut App, text: Result<String, String>| then(app, text.map(|text| Some(limited(text))));
        match kind(&path) {
            Kind::Image | Kind::AudioVideo | Kind::Text => work(
                move || fs::read(path).map(|data| text::decode(&data)).map_err(|error| error.to_string()),
                done,
            ),
            Kind::Pdf | Kind::Html => self.page_text(doc, path, done),
            Kind::Converted => self.converted_page(doc, path, move |app, page| match page {
                Ok(page) => app.page_text(doc, page, done),
                Err(error) => done(app, Err(format!("{error:?}"))),
            }),
        }
    }

    /// The text of a PDF or an HTML page.
    fn page_text(
        &mut self,
        doc: u32,
        path: String,
        then: impl FnOnce(&mut App, Result<String, String>) + Send + 'static,
    ) {
        let mut job = json!({ "text": path });
        if let Some(password) = self.passwords.get(&path) {
            job["password"] = password.as_str().into()
        }
        work(move || fs::read(path), move |app, data| match data {
            Ok(data) => app.ask_page(doc, job, data, |app, answer| {
                then(app, answer.map(|(answer, _)| answer["pages"][0].as_str().unwrap_or("").to_owned()))
            }),
            Err(error) => then(app, Err(error.to_string())),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(files: &[(&str, &str)]) -> PathBuf {
        let root = std::env::temp_dir().join(format!("muni-folder-{}", uuid::Uuid::new_v4()));
        for (name, content) in files {
            let path = root.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, content).unwrap()
        }
        root
    }

    #[test]
    fn a_folder_lists_what_muni_opens_as_explorer_would() {
        let root = folder(&[
            ("글 10.md", ""), ("글 2.md", ""), ("B.txt", ""), ("a.pdf", ""), (".숨김.md", ""),
            ("프로그램.exe", ""), ("장 10/a.md", ""), ("장 9/a.md", ""), ("node_modules/a.md", ""),
        ]);
        let names = |by_date| {
            let list = list(root.to_str().unwrap(), by_date).unwrap();
            let names = list.as_array().unwrap().iter().map(|entry| entry["name"].as_str().unwrap().to_owned());
            names.collect::<Vec<_>>()
        };
        let mut sorted = names(false);
        assert_eq!(sorted[..2], ["장 9", "장 10"]);
        // Which script comes first is up to the reader's language.
        sorted.drain(..2);
        sorted.sort_by_key(|name| !name.starts_with('글'));
        assert_eq!(sorted, ["글 2.md", "글 10.md", "a.pdf", "B.txt"]);
        let old = fs::File::options().write(true).open(root.join("a.pdf")).unwrap();
        old.set_modified(UNIX_EPOCH + Duration::from_secs(9)).unwrap();
        assert_eq!(names(true).last().unwrap(), "a.pdf");
        assert!(list("C:\\no such folder", false).is_err());
        fs::remove_dir_all(root).unwrap()
    }

    #[test]
    fn a_search_finds_names_and_first_lines_and_leaves_documents_for_later() {
        let root = folder(&[
            ("a.md", "첫 줄\r\n  The Needle \r\nneedle"), ("needle.png", ""), ("b/c.pdf", ""), ("d.ipynb", "needle"),
        ]);
        let search = Search::default();
        let look = |search: &Weak<()>| {
            let mut looking = Looking {
                root: &root, needle: "needle".into(), names: Names::new(true), search, seen: 0,
                matches: Vec::new(), documents: Vec::new(),
            };
            looking.walk(&root);
            (looking.matches, looking.documents)
        };
        let (matches, documents) = look(&Arc::downgrade(&search));
        assert_eq!(matches.len(), 2);
        assert_eq!((&matches[0]["line"], &matches[0]["snippet"]), (&json!(2), &json!("The Needle")));
        assert_eq!((&matches[1]["name"], &matches[1]["line"]), (&json!("needle.png"), &json!(0)));
        assert_eq!(documents.len(), 2);
        assert!(look(&Weak::new()).0.is_empty());
        let pages = ["없음".to_owned(), "가나다라마바사아자 The NEEDLE is here".to_owned()];
        let found = look_in(&root, root.join("b\\c.pdf").to_str().unwrap(), &pages, "needle").unwrap();
        assert_eq!(found["snippet"], "…사아자 The NEEDLE is here");
        assert_eq!((&found["page"], &found["name"]), (&json!(2), &json!("b\\c.pdf")));
        fs::remove_dir_all(root).unwrap()
    }

    #[test]
    fn a_folders_documents_are_copied_as_text_without_hidden_files_or_anything_behind_a_link() {
        let base = folder(&[
            ("root/a.md", "a"), ("root/sub/b.md", "b"), ("root/c.exe", ""), ("root/d.png", ""), ("root/.secret.md", ""),
            ("root/.git/e.md", ""), ("root/own/f.md", ""), ("outside/g.md", ""),
        ]);
        let (root, dest) = (base.join("root"), base.join("dest"));
        let mut link = std::process::Command::new("cmd");
        link.args(["/c", "mklink", "/J"]).arg(root.join("link")).arg(base.join("outside"));
        assert!(link.output().unwrap().status.success());
        let reads = std::cell::Cell::new(0);
        let read = |path: &str| {
            reads.set(reads.get() + 1);
            fs::read_to_string(path).ok().map(|text| text.to_uppercase())
        };
        let copy = || copy_text(&root, &dest, &root.join("own"), &read, &|| false).unwrap();
        assert_eq!(copy(), (2, 0));
        assert_eq!(fs::read_to_string(dest.join("a.md.txt")).unwrap(), "A");
        assert_eq!(fs::read_to_string(dest.join("sub").join("b.md.txt")).unwrap(), "B");
        // Unchanged files are not read again; a deleted file's copy goes.
        fs::remove_file(root.join("a.md")).unwrap();
        assert_eq!((copy(), reads.get()), ((1, 0), 2));
        assert!(!dest.join("a.md.txt").exists());
        fs::remove_dir_all(base).unwrap()
    }

    #[test]
    fn only_changes_the_sidebar_shows_are_told() {
        let mut watch = FolderWatch { root: "C:\\a".into(), ..Default::default() };
        watch.shown = ["C:\\a".to_owned(), "C:\\a\\b".to_owned()].into();
        let mut changed = |by_date, event| {
            watch.by_date = by_date;
            watch.hear(event);
            std::mem::take(&mut watch.changed).into_iter().collect::<Vec<_>>()
        };
        let entry = |name: &str| Event::Entry(name.into());
        let contents = |name: &str| Event::Contents(name.into());
        assert_eq!(changed(false, entry("x.md")), ["C:\\a"]);
        assert_eq!(changed(false, entry("b")), ["C:\\a", "C:\\a\\b"]);
        assert_eq!(changed(false, entry("b\\x.md")), ["C:\\a\\b"]);
        assert_eq!(changed(true, entry("b\\x.md")), ["C:\\a", "C:\\a\\b"]);
        assert!(changed(false, entry("c\\x.md")).is_empty());
        assert!(changed(false, entry(".x")).is_empty());
        assert!(changed(false, contents("x.md")).is_empty());
        assert_eq!(changed(true, contents("x.md")), ["C:\\a"]);
        assert_eq!(changed(false, Event::Many).len(), 2)
    }
}
