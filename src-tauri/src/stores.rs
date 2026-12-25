//! What the reader has saved, in the same files and forms as the Electron app: recent files,
//! bookmarks, highlights, covers, reading positions and open tabs. Entries stay JSON values,
//! as they go to the pages, once they have been checked.

use crate::{position::Position, settings::write_file};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

/// JavaScript's `length`: what the limits below count, and count alike in both apps.
pub fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// JavaScript's `slice(0, most)`, but never half a character.
pub fn cut(text: &str, most: usize) -> &str {
    let mut units = 0;
    let end = text.char_indices().find(|(_, c)| {
        units += c.len_utf16();
        units > most
    });
    end.map_or(text, |(at, _)| &text[..at])
}

pub fn name_of(path: &str) -> &str {
    path.rsplit(['\\', '/']).find(|part| !part.is_empty()).unwrap_or("")
}

pub fn read_json(file: &Path) -> Value {
    let Ok(text) = fs::read_to_string(file) else { return Value::Null };
    serde_json::from_str(&text).or_else(|_| serde_json::from_str(&whole_characters(&text))).unwrap_or(Value::Null)
}

/// JavaScript cuts texts anywhere and saves half a character as `\ud83d`, which no other JSON
/// reader takes: one such letter would lose the whole file.
fn whole_characters(json: &str) -> String {
    let unit = |at: usize| {
        let digits = json.get(at..at + 6)?.strip_prefix("\\u")?;
        u16::from_str_radix(digits, 16).ok()
    };
    let mut whole = String::with_capacity(json.len());
    let mut rest = 0;
    while let Some(at) = json[rest..].find('\\').map(|at| at + rest) {
        whole.push_str(&json[rest..at]);
        let low = |at| unit(at).is_some_and(|unit| (0xdc00..0xe000).contains(&unit));
        let (part, size) = match unit(at) {
            Some(0xd800..0xdc00) if low(at + 6) => (&json[at..at + 12], 12),
            Some(0xd800..0xe000) => ("\\ufffd", 6),
            _ => {
                let size = 1 + json[at + 1..].chars().next().map_or(0, char::len_utf8);
                (&json[at..at + size], size)
            }
        };
        whole.push_str(part);
        rest = at + size
    }
    whole + &json[rest..]
}

fn save(file: &Path, text: &str) -> bool {
    let written = write_file(file, text);
    if let Err(error) = &written {
        eprintln!("could not save {}: {error}", file.display())
    }
    written.is_ok()
}

fn exists(path: &Value) -> bool {
    path.as_str().is_some_and(|path| Path::new(path).exists())
}

fn some_text(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.is_empty())
}

// ─── recent files ───────────────────────────────────────────────────────────

const RECENT_LIMIT: usize = 15;

/// One history for every window. Pinned files never age out.
pub struct RecentFiles {
    file: PathBuf,
    entries: Vec<Value>,
}

impl RecentFiles {
    pub fn open(file: PathBuf) -> Self {
        let saved = read_json(&file);
        let mut seen = HashSet::new();
        let entries = saved.as_array().into_iter().flatten().filter_map(|entry| {
            let path = some_text(&entry["path"])?;
            entry["openedAt"].as_f64().filter(|at| *at >= 0.)?;
            seen.insert(path.to_owned()).then(|| {
                let name = entry["name"].as_str().unwrap_or(name_of(path));
                json!({ "path": path, "name": name, "openedAt": entry["openedAt"],
                        "pinned": entry["pinned"] == true })
            })
        });
        let mut store = RecentFiles { entries: entries.collect(), file };
        store.sort_and_limit();
        store
    }

    /// Without the files that are not there now: hidden, not forgotten, so an unplugged
    /// drive's files and pins come back with it.
    pub fn list(&self) -> Vec<Value> {
        self.entries.iter().filter(|entry| exists(&entry["path"])).cloned().collect()
    }

    /// Every remembered file, pinned ones first, also those not there now.
    pub fn paths(&self) -> Vec<String> {
        self.entries.iter().filter_map(|entry| entry["path"].as_str().map(str::to_owned)).collect()
    }

    pub fn add(&mut self, path: &str) {
        let pinned = self.entries.iter().any(|e| e["path"] == path && e["pinned"] == true);
        self.entries.retain(|entry| entry["path"] != path);
        let entry =
            json!({ "path": path, "name": name_of(path), "openedAt": now(), "pinned": pinned });
        self.entries.insert(0, entry);
        self.save()
    }

    pub fn set_pinned(&mut self, path: &str, pinned: bool) {
        let entry = self.entries.iter_mut().find(|entry| entry["path"] == path);
        if let Some(entry) = entry.filter(|entry| entry["pinned"] != pinned) {
            entry["pinned"] = pinned.into();
            self.save()
        }
    }

    pub fn remove(&mut self, path: &str) {
        self.entries.retain(|entry| entry["path"] != path);
        self.save()
    }

    pub fn clear(&mut self) {
        self.entries.retain(|entry| entry["pinned"] == true);
        self.save()
    }

    fn sort_and_limit(&mut self) {
        let at = |entry: &Value| entry["openedAt"].as_f64().unwrap_or(0.);
        self.entries.sort_by(|a, b| {
            let pins = (b["pinned"] == true).cmp(&(a["pinned"] == true));
            pins.then(at(b).total_cmp(&at(a)))
        });
        let mut unpinned = 0;
        self.entries.retain(|entry| {
            unpinned += usize::from(entry["pinned"] != true);
            entry["pinned"] == true || unpinned <= RECENT_LIMIT
        })
    }

    fn save(&mut self) {
        self.sort_and_limit();
        save(&self.file, &serde_json::to_string_pretty(&self.entries).unwrap_or_default());
    }
}

// ─── bookmarks ──────────────────────────────────────────────────────────────

const BOOKMARK_LIMIT: usize = 500;

/// Whether two positions are one spot for a bookmark: the same PDF page, or in text within
/// about two lines, compared at zoom 1 so that zooming keeps the match.
fn same_spot(a: &Position, b: &Position) -> bool {
    if a.page.is_some() || b.page.is_some() {
        return a.page == b.page;
    }
    (a.top / a.zoom - b.top / b.zoom).abs() < 48.
}

fn read_bookmark(value: &Value) -> Option<Value> {
    value["createdAt"].as_f64()?;
    let mut entry = json!({
        "id": some_text(&value["id"])?, "path": some_text(&value["path"])?,
        "label": cut(value["label"].as_str().unwrap_or(""), 200),
        "position": Position::read(&value["position"])?.json()
    });
    if let Some(label) = some_text(&value["pageLabel"]) {
        entry["pageLabel"] = cut(label, 200).into()
    }
    entry["createdAt"] = value["createdAt"].clone();
    Some(entry)
}

/// One list of bookmarks for every window, newest first.
pub struct Bookmarks {
    file: PathBuf,
    entries: Vec<Value>,
}

impl Bookmarks {
    pub fn open(file: PathBuf) -> Self {
        let saved = read_json(&file);
        let mut seen = HashSet::new();
        let entries = saved.as_array().into_iter().flatten().filter_map(read_bookmark);
        let entries = entries.filter(|entry| seen.insert(entry["id"].to_string()));
        Bookmarks { entries: entries.take(BOOKMARK_LIMIT).collect(), file }
    }

    /// Without those of files that are not there now.
    pub fn list(&self) -> Vec<Value> {
        self.entries.iter().filter(|entry| exists(&entry["path"])).cloned().collect()
    }

    pub fn add(&mut self, path: &str, position: &Position, label: &str, page_label: Option<&str>) {
        let mut entry = json!({ "id": uuid::Uuid::new_v4().to_string(), "path": path,
                                "label": cut(label, 200), "position": position.json() });
        if let Some(label) = page_label.filter(|label| !label.is_empty()) {
            entry["pageLabel"] = label.into()
        }
        entry["createdAt"] = now().into();
        self.entries.insert(0, entry);
        self.entries.truncate(BOOKMARK_LIMIT);
        self.save()
    }

    /// The bookmark at this spot of this file. It does not look at the disk: every scroll asks.
    pub fn at(&self, path: &str, position: &Position) -> Option<&Value> {
        self.entries.iter().find(|entry| {
            entry["path"] == path
                && Position::read(&entry["position"]).is_some_and(|own| same_spot(&own, position))
        })
    }

    pub fn get(&self, id: &str) -> Option<&Value> {
        self.entries.iter().find(|entry| entry["id"] == id && exists(&entry["path"]))
    }

    pub fn remove(&mut self, id: &str) {
        self.entries.retain(|entry| entry["id"] != id);
        self.save()
    }

    /// Take over the page names a PDF has now. True when a bookmark changed.
    pub fn set_page_labels(&mut self, path: &str, labels: &[String]) -> bool {
        let mut changed = false;
        for entry in self.entries.iter_mut().filter(|entry| entry["path"] == path) {
            let Some(page) = entry["position"]["page"].as_u64() else { continue };
            let label = labels.get(page as usize - 1).filter(|label| !label.is_empty());
            if entry.get("pageLabel").and_then(Value::as_str) == label.map(String::as_str) {
                continue;
            }
            match label {
                Some(label) => entry["pageLabel"] = label.as_str().into(),
                None => {
                    entry.as_object_mut().and_then(|entry| entry.shift_remove("pageLabel"));
                }
            }
            changed = true
        }
        if changed {
            self.save()
        }
        changed
    }

    fn save(&self) {
        save(&self.file, &json!(self.entries).to_string());
    }
}

// ─── highlights ─────────────────────────────────────────────────────────────

const PER_FILE_LIMIT: usize = 500;

pub const HIGHLIGHT_COLORS: [&str; 4] = ["yellow", "green", "blue", "pink"];
pub fn is_highlight_color(value: &Value) -> bool {
    value.as_str().is_some_and(|color| HIGHLIGHT_COLORS.contains(&color))
}

/// What a page may ask to be highlighted, without anything else it sent.
pub fn read_new_highlight(value: &Value) -> Option<Value> {
    let text = value["text"].as_str()?;
    let (prefix, suffix) = (value["prefix"].as_str()?, value["suffix"].as_str()?);
    if text.trim().is_empty() || length(text) > 10_000 || length(prefix) > 32 || length(suffix) > 32 {
        return None;
    }
    let mut fields = json!({ "text": text, "prefix": prefix, "suffix": suffix });
    if let Some(page) = value["page"].as_u64().filter(|page| *page > 0) {
        fields["page"] = page.into()
    }
    if let Some(start) = value["start"].as_u64() {
        fields["start"] = start.into()
    }
    // Yellow, the only color there was at first, is not written down.
    if is_highlight_color(&value["color"]) && value["color"] != "yellow" {
        fields["color"] = value["color"].clone()
    }
    Some(fields)
}

fn read_highlight(value: &Value) -> Option<Value> {
    let mut fields = read_new_highlight(value)?;
    value["createdAt"].as_f64()?;
    fields["id"] = some_text(&value["id"])?.into();
    fields["createdAt"] = value["createdAt"].clone();
    Some(fields)
}

/// The highlights of every document, by file path.
pub struct Highlights {
    file: PathBuf,
    by_path: Map<String, Value>,
}

impl Highlights {
    pub fn open(file: PathBuf) -> Self {
        let mut by_path = Map::new();
        for (path, items) in read_json(&file).as_object().into_iter().flatten() {
            let items = items.as_array().into_iter().flatten();
            let mut list: Vec<_> = items.filter_map(read_highlight).collect();
            list.drain(..list.len().saturating_sub(PER_FILE_LIMIT));
            if !list.is_empty() {
                by_path.insert(path.clone(), list.into());
            }
        }
        Highlights { file, by_path }
    }

    pub fn list(&self, path: &str) -> Vec<Value> {
        self.by_path.get(path).and_then(Value::as_array).cloned().unwrap_or_default()
    }

    /// `fields` come from `read_new_highlight`.
    pub fn add(&mut self, path: &str, mut fields: Value) {
        fields["id"] = uuid::Uuid::new_v4().to_string().into();
        fields["createdAt"] = now().into();
        let mut list = self.list(path);
        list.push(fields);
        list.drain(..list.len().saturating_sub(PER_FILE_LIMIT));
        self.put(path, list)
    }

    pub fn set_color(&mut self, path: &str, id: &str, color: &Value) {
        let mut list = self.list(path);
        let Some(item) = list.iter_mut().find(|item| item["id"] == id) else { return };
        item["color"] = color.clone();
        if let Some(kept) = read_highlight(item) {
            *item = kept
        }
        self.put(path, list)
    }

    pub fn remove(&mut self, path: &str, id: &str) {
        let mut list = self.list(path);
        list.retain(|item| item["id"] != id);
        self.put(path, list)
    }

    fn put(&mut self, path: &str, list: Vec<Value>) {
        if list.is_empty() {
            self.by_path.shift_remove(path);
        } else {
            self.by_path.insert(path.to_owned(), list.into());
        }
        save(&self.file, &json!(self.by_path).to_string());
    }
}

// ─── covers ─────────────────────────────────────────────────────────────────

/// Pins never age out of the recent files, so their covers need a bound of their own.
const COVER_LIMIT: usize = 60;

/// Accepts only a small, well-formed cover: it goes to disk and from there to every window.
pub fn read_cover(value: &Value) -> Option<Value> {
    if let Some(picture) = value.as_str() {
        let data = ["data:image/webp;base64,", "data:image/png;base64,"]
            .iter()
            .find_map(|start| picture.strip_prefix(start))?;
        let digits = data.trim_end_matches('=');
        let plain = |c: u8| c.is_ascii_alphanumeric() || c == b'+' || c == b'/';
        let good = picture.len() <= 100_000 && !digits.is_empty() && digits.bytes().all(plain);
        return good.then(|| value.clone());
    }
    let lines = value.as_array().filter(|lines| !lines.is_empty())?;
    let line = |line: &Value| {
        let kind = line["kind"].as_str()?;
        let known = ["title", "heading", "text", "code"].contains(&kind);
        let text = cut(line["text"].as_str()?, 160);
        known.then(|| json!({ "kind": kind, "text": text }))
    };
    lines.iter().take(14).map(line).collect::<Option<Vec<_>>>().map(Value::from)
}

/// Small covers of the recent files, one file each, named by the document's path and the time
/// it was last changed. These read and write the disk: never on the state's thread.
#[derive(Clone)]
pub struct Covers(pub PathBuf);

/// Writes and deletions run one after another, so none sees another's half-done work.
static COVERS: Mutex<()> = Mutex::new(());

fn cover_id(path: &str) -> String {
    let hash = Sha256::digest(path.as_bytes());
    hash.iter().take(16).map(|byte| format!("{byte:02x}")).collect()
}

/// The time a file was last changed, in milliseconds.
pub fn changed_at(path: &str) -> Option<u64> {
    let time = fs::metadata(path).ok()?.modified().ok()?;
    time.duration_since(UNIX_EPOCH).ok().map(|time| time.as_millis() as u64)
}

impl Covers {
    fn name(path: &str) -> Option<String> {
        Some(format!("{}-{}.json", cover_id(path), changed_at(path)?))
    }

    pub fn has(&self, path: &str) -> bool {
        Self::name(path).is_some_and(|name| self.0.join(name).exists())
    }

    /// `recent`: the files that may have a cover, most important first. False: it has none.
    pub fn save(&self, path: &str, cover: &Value, recent: &[String]) -> bool {
        let _turn = COVERS.lock();
        let Some(name) = Self::name(path) else { return false };
        if !recent.iter().take(COVER_LIMIT).any(|one| one == path) {
            return false;
        }
        let _ = fs::create_dir_all(&self.0);
        if !save(&self.0.join(&name), &cover.to_string()) {
            return false;
        }
        let id = cover_id(path);
        self.clean(|file| file.starts_with(&id) && file != name);
        true
    }

    pub fn remove(&self, path: &str) {
        let _turn = COVERS.lock();
        let id = cover_id(path);
        self.clean(|file| file.starts_with(&id))
    }

    /// Delete what belongs to no recent file any more.
    pub fn tidy(&self, recent: &[String]) {
        let _turn = COVERS.lock();
        let allowed: HashSet<_> = recent.iter().take(COVER_LIMIT).map(|path| cover_id(path)).collect();
        self.clean(|file| {
            !file.get(..32).is_some_and(|id| allowed.contains(id)) || file.ends_with(".tmp")
        })
    }

    /// The covers of these files, by path; a file without one is left out.
    pub fn read(&self, paths: &[String]) -> Value {
        let files: HashSet<_> = self.files().collect();
        let mut covers = Map::new();
        for path in paths {
            let Some(name) = Self::name(path) else { continue };
            if files.contains(&name) {
                if let Some(cover) = read_cover(&read_json(&self.0.join(&name))) {
                    covers.insert(path.clone(), cover);
                }
            } else if files.iter().any(|file| file.starts_with(&name[..32])) {
                // The document has changed since: its old cover is of no use.
                self.remove(path)
            }
        }
        covers.into()
    }

    fn files(&self) -> impl Iterator<Item = String> {
        let entries = fs::read_dir(&self.0).into_iter().flatten().flatten();
        entries.filter_map(|entry| entry.file_name().into_string().ok())
    }

    fn clean(&self, unwanted: impl Fn(&str) -> bool) {
        for file in self.files().filter(|file| unwanted(file)) {
            let _ = fs::remove_file(self.0.join(file));
        }
    }
}

// ─── reading positions and open tabs ────────────────────────────────────────

const POSITION_LIMIT: usize = 500;

/// Where the reader left each file, the one read last at the end.
pub struct ReadingPositions {
    file: PathBuf,
    entries: Vec<(String, Position)>,
    dirty: bool,
}

impl ReadingPositions {
    pub fn open(file: PathBuf) -> Self {
        let saved = read_json(&file);
        let list = saved["entries"].as_array().filter(|_| saved["version"] == 1);
        let list = list.map_or(&[][..], |list| &list[list.len().saturating_sub(POSITION_LIMIT)..]);
        let mut store = ReadingPositions { file, entries: Vec::new(), dirty: false };
        for entry in list {
            if let (Some(path), Some(position)) =
                (entry["path"].as_str(), Position::read(&entry["position"]))
            {
                store.put(path, position)
            }
        }
        store
    }

    pub fn get(&self, path: &str) -> Option<&Position> {
        self.entries.iter().rev().find(|(own, _)| own == path).map(|(_, position)| position)
    }

    fn put(&mut self, path: &str, position: Position) {
        self.entries.retain(|(own, _)| own != path);
        self.entries.push((path.to_owned(), position));
        if self.entries.len() > POSITION_LIMIT {
            self.entries.remove(0);
        }
    }

    /// True when a write is due: the first change since the last one.
    pub fn set(&mut self, path: &str, position: Position) -> bool {
        self.put(path, position);
        !std::mem::replace(&mut self.dirty, true)
    }

    pub fn flush(&mut self) {
        if !self.dirty {
            return;
        }
        let entries = self.entries.iter();
        let entries = entries.map(|(path, at)| json!({ "path": path, "position": at.json() }));
        let all = json!({ "version": 1, "entries": entries.collect::<Vec<_>>() });
        self.dirty = !save(&self.file, &all.to_string())
    }
}

/// The files open in tabs, so the next start opens them again.
pub struct OpenTabs {
    file: PathBuf,
    written: String,
}

impl OpenTabs {
    pub fn open(file: PathBuf) -> Self {
        OpenTabs { file, written: String::new() }
    }

    /// The tabs of the last run whose files still exist, and which of them was in front.
    pub fn read(&self) -> (Vec<String>, usize) {
        let saved = read_json(&self.file);
        let all = saved["paths"].as_array().cloned().unwrap_or_default();
        let front = saved["active"].as_u64().and_then(|at| all.get(at as usize));
        let paths = all.iter().filter(|path| exists(path)).filter_map(Value::as_str);
        let paths: Vec<_> = paths.map(str::to_owned).collect();
        let active = paths.iter().position(|path| front.is_some_and(|front| front == path));
        (paths, active.unwrap_or(0))
    }

    /// `active`: -1 when the tab in front shows no file.
    pub fn save(&mut self, paths: &[String], active: i64) {
        let text = json!({ "paths": paths, "active": active }).to_string();
        if text != self.written && save(&self.file, &text) {
            self.written = text
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A folder of its own with some files in it, gone afterwards.
    struct Folder(PathBuf);
    impl Folder {
        fn new() -> Self {
            let folder = std::env::temp_dir().join(format!("muni-stores-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&folder).unwrap();
            Folder(folder)
        }
        fn file(&self, name: &str) -> String {
            let path = self.0.join(name);
            fs::write(&path, "x").unwrap();
            path.to_str().unwrap().to_owned()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn paths(list: &[Value]) -> Vec<&str> {
        list.iter().map(|entry| entry["path"].as_str().unwrap()).collect()
    }
    fn at(top: f64, page: Option<u64>) -> Position {
        Position { top, ..Position::start(1., page) }
    }

    #[test]
    fn limits_count_as_javascript_does() {
        assert_eq!((length("한a"), length("😀")), (2, 2));
        assert_eq!(cut("한글abc", 3), "한글a");
        assert_eq!(cut("a😀b", 2), "a");
        assert_eq!(cut("ab", 5), "ab")
    }

    #[test]
    fn recent_files_keep_pins_dates_and_hidden_files() {
        let folder = Folder::new();
        let files: Vec<_> = (0..20).map(|i| folder.file(&format!("{i}.md"))).collect();
        let store = folder.0.join("recent.json");
        let old = json!([{ "path": files[1], "name": "1.md", "openedAt": 200 },
                         { "path": files[0], "openedAt": 100 }, { "path": files[0], "openedAt": 5 },
                         { "path": "", "openedAt": 1 }, { "path": "x", "openedAt": -1 }, null]);
        fs::write(&store, old.to_string()).unwrap();
        let mut recent = RecentFiles::open(store.clone());
        assert_eq!(
            recent.list(),
            [json!({ "path": files[1], "name": "1.md", "openedAt": 200, "pinned": false }),
             json!({ "path": files[0], "name": "0.md", "openedAt": 100, "pinned": false })]
        );
        recent.set_pinned(&files[0], true);
        for file in &files {
            recent.add(file)
        }
        let mut again = RecentFiles::open(store);
        assert_eq!(again.list().len(), 16);
        assert_eq!(paths(&again.list())[0], files[0]);
        fs::remove_file(&files[0]).unwrap();
        assert_eq!((again.list().len(), again.paths().len()), (15, 16));
        again.clear();
        assert_eq!(again.paths(), [files[0].clone()])
    }

    #[test]
    fn bookmarks_mark_a_page_or_about_two_lines() {
        let folder = Folder::new();
        let (text, pdf) = (folder.file("a.md"), folder.file("b.pdf"));
        let store = folder.0.join("bookmarks.json");
        let mut marks = Bookmarks::open(store.clone());
        marks.add(&text, &at(1000., None), &"가".repeat(300), None);
        marks.add(&pdf, &at(5., Some(3)), "", Some("iii"));
        assert!(marks.at(&text, &at(1047., None)).is_some());
        assert!(marks.at(&text, &Position { zoom: 2., ..at(2050., None) }).is_some());
        assert!(marks.at(&text, &at(1048., None)).is_none());
        assert!(marks.at(&pdf, &at(900., Some(3))).is_some() && marks.at(&pdf, &at(5., Some(4))).is_none());
        assert!(!marks.set_page_labels(&pdf, &["i".into(), "ii".into(), "iii".into()]));
        assert!(marks.set_page_labels(&pdf, &[]));
        let mut again = Bookmarks::open(store);
        assert_eq!(again.list(), marks.list());
        assert_eq!(paths(&again.list()), [pdf.as_str(), &text]);
        assert_eq!(again.list()[1]["label"].as_str().unwrap().chars().count(), 200);
        assert!(again.list()[0].get("pageLabel").is_none());
        let id = again.list()[0]["id"].as_str().unwrap().to_owned();
        fs::remove_file(&pdf).unwrap();
        assert!(again.get(&id).is_none());
        again.remove(&id);
        assert_eq!(again.list().len(), 1)
    }

    #[test]
    fn highlights_are_checked_and_kept_by_file() {
        let folder = Folder::new();
        let store = folder.0.join("highlights.json");
        let mut all = Highlights::open(store.clone());
        let new = |color: &str| {
            json!({ "text": "글", "prefix": "", "suffix": "b", "page": 2, "start": 7, "color": color, "x": 1 })
        };
        let kept = read_new_highlight(&new("yellow")).unwrap();
        assert_eq!(kept, json!({ "text": "글", "prefix": "", "suffix": "b", "page": 2, "start": 7 }));
        for bad in [
            json!({ "text": " ", "prefix": "", "suffix": "" }),
            json!({ "text": "a", "prefix": "x".repeat(33), "suffix": "" }),
            json!({ "text": "a".repeat(10_001), "prefix": "", "suffix": "" }),
            json!({ "text": "a", "prefix": "" }),
        ] {
            assert_eq!(read_new_highlight(&bad), None)
        }
        all.add("a.pdf", read_new_highlight(&new("blue")).unwrap());
        all.add("a.pdf", kept);
        let id = all.list("a.pdf")[0]["id"].as_str().unwrap().to_owned();
        all.set_color("a.pdf", &id, &json!("yellow"));
        assert!(all.list("a.pdf")[0].get("color").is_none());
        assert_eq!(Highlights::open(store.clone()).list("a.pdf"), all.list("a.pdf"));
        for item in all.list("a.pdf") {
            all.remove("a.pdf", item["id"].as_str().unwrap())
        }
        assert_eq!(fs::read_to_string(store).unwrap(), "{}")
    }

    #[test]
    fn covers_belong_to_a_version_of_a_recent_file() {
        let folder = Folder::new();
        let (file, other) = (folder.file("a.md"), folder.file("b.md"));
        let covers = Covers(folder.0.join("covers"));
        let recent = [file.clone()];
        let cover = json!([{ "kind": "title", "text": "가" }]);
        assert!(!covers.save(&other, &cover, &recent));
        assert!(covers.save(&file, &cover, &recent) && covers.has(&file));
        assert_eq!(covers.read(&recent), json!({ file.clone(): cover }));
        let later = SystemTime::now() + std::time::Duration::from_secs(9);
        fs::File::options().write(true).open(&file).unwrap().set_modified(later).unwrap();
        assert!(!covers.has(&file));
        assert_eq!(covers.read(&recent), json!({}));
        assert_eq!(covers.files().count(), 0);
        covers.save(&file, &cover, &recent);
        covers.tidy(&[]);
        assert_eq!(covers.files().count(), 0)
    }

    #[test]
    fn only_small_well_formed_covers_are_kept() {
        assert!(read_cover(&json!("data:image/webp;base64,aGk=")).is_some());
        for bad in [
            json!("data:image/svg+xml;base64,aGk="),
            json!("data:image/png;base64,a\"b"),
            json!("data:image/png;base64,"),
            json!([]),
            json!([{ "kind": "x", "text": "" }]),
            json!([{ "kind": "text" }]),
        ] {
            assert_eq!(read_cover(&bad), None)
        }
        let long: Vec<_> = (0..20).map(|_| json!({ "kind": "text", "text": "a".repeat(200) })).collect();
        let kept = read_cover(&long.into()).unwrap();
        assert_eq!((kept.as_array().unwrap().len(), kept[0]["text"].as_str().unwrap().len()), (14, 160))
    }

    #[test]
    fn positions_and_tabs_survive_a_restart() {
        let folder = Folder::new();
        let store = folder.0.join("reading-positions.json");
        let mut all = ReadingPositions::open(store.clone());
        for i in 0..502 {
            assert_eq!(all.set(&format!("{i}.md"), at(i as f64, None)), i == 0)
        }
        all.set("3.md", at(9., None));
        all.flush();
        let again = ReadingPositions::open(store.clone());
        assert_eq!((again.entries.len(), again.get("3.md")), (500, Some(&at(9., None))));
        assert_eq!(again.get("1.md"), None);
        fs::write(&store, "{").unwrap();
        assert!(ReadingPositions::open(store).entries.is_empty());

        let (a, b) = (folder.file("a.md"), folder.file("b.md"));
        let mut tabs = OpenTabs::open(folder.0.join("open-tabs.json"));
        assert_eq!(tabs.read(), (vec![], 0));
        tabs.save(&[a.clone(), "gone.md".into(), b.clone()], 2);
        assert_eq!(tabs.read(), (vec![a.clone(), b.clone()], 1));
        tabs.save(&[a.clone(), b.clone()], -1);
        assert_eq!(tabs.read(), (vec![a, b], 0))
    }
}
