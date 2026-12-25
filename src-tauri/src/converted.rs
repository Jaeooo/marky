//! Office files, e-books and pictures Chromium cannot draw, turned into pages. The converters
//! are JavaScript and run in the document's page (src/tauri/converter.ts); files are read,
//! written and remembered here.

use crate::app::{work, App};
use serde_json::{json, Value};
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::SystemTime,
};

/// The message of an error about a file that needs a password, or another one.
pub const LOCKED: &str = "locked";

/// The error of a job whose page went away.
pub const CLOSED: &str = "The page was closed";

/// The one version of a file a page was made from.
type Version = (String, SystemTime, u64);

/// What a page answered: a value, and the file contents that `$bytes` in it stand for.
pub type Answer = Result<(Value, Vec<Vec<u8>>), String>;
type Then = Box<dyn FnOnce(&mut App, Answer) + Send>;

/// Jobs that a page has not finished.
#[derive(Default)]
pub struct Jobs {
    next: u64,
    waiting: Vec<(u64, u32, Then)>,
}

/// Why a file did not open.
#[derive(Debug)]
pub enum Failure {
    Disk(io::Error),
    Locked,
    /// About what is in the file.
    Contents,
}

/// All converted pages of this run.
fn root() -> PathBuf {
    std::env::temp_dir().join(format!("muni-preview-{}", std::process::id()))
}

/// Removes what earlier runs left, and at the end what this one made.
pub fn clear(own: bool) {
    if own {
        let _ = fs::remove_dir_all(root());
        return;
    }
    let old = fs::read_dir(std::env::temp_dir()).into_iter().flatten().flatten().filter(|entry| {
        let day = std::time::Duration::from_secs(24 * 3600);
        let age = entry.metadata().and_then(|file| file.modified()).ok();
        entry.file_name().to_string_lossy().starts_with("muni-preview-")
            // Another Muni may be running on a folder of its own.
            && age.and_then(|time| time.elapsed().ok()).is_some_and(|age| age > day)
    });
    for folder in old.collect::<Vec<_>>() {
        let _ = fs::remove_dir_all(folder.path());
    }
}

/// A name inside the page's folder: never one that leads out of it.
fn inside(folder: &Path, name: &str) -> Option<PathBuf> {
    let safe = |part: &str| !part.is_empty() && part != "." && part != ".." && !part.contains([':', '\\']);
    name.split('/').all(safe).then(|| name.split('/').fold(folder.to_owned(), |path, part| path.join(part)))
}

/// Writes the files of a page and returns where it is.
fn write(result: &Value, parts: &[Vec<u8>]) -> io::Result<String> {
    let folder = root().join(uuid::Uuid::new_v4().to_string());
    let invalid = || io::Error::from(io::ErrorKind::InvalidData);
    for file in result["files"].as_array().ok_or_else(invalid)? {
        let data = file["data"]["$bytes"].as_u64().and_then(|at| parts.get(at as usize));
        // As Electron did, a name that leads elsewhere is left out.
        let path = file["name"].as_str().and_then(|name| inside(&folder, name));
        let (Some(path), Some(data)) = (path, data) else { continue };
        fs::create_dir_all(path.parent().unwrap_or(&folder))?;
        fs::write(path, data)?
    }
    let target = result["target"].as_str().and_then(|name| inside(&folder, name)).ok_or_else(invalid)?;
    target.to_str().map(str::to_owned).ok_or_else(invalid)
}

fn read(path: &str) -> io::Result<(Version, Vec<u8>)> {
    let file = fs::metadata(path)?;
    let version = (path.to_owned(), file.modified()?, file.len());
    Ok((version, fs::read(path)?))
}

impl App {
    /// Has a document's page do a job on a file's contents.
    pub fn ask_page(
        &mut self,
        doc: u32,
        job: Value,
        data: Vec<u8>,
        then: impl FnOnce(&mut App, Answer) + Send + 'static,
    ) {
        // Its page may be gone, while an answer still needs a text: any other can do it.
        let there = |doc: &u32| self.pages.contains_key(&format!("doc-{doc}"));
        let Some(doc) = Some(doc).filter(there).or_else(|| self.docs.keys().copied().find(there)) else {
            return then(self, Err(CLOSED.into()));
        };
        self.jobs.next += 1;
        let id = self.jobs.next;
        self.jobs.waiting.push((id, doc, Box::new(then)));
        self.send_with(doc, "convert:run", json!([id, job, crate::ipc::bytes(0)]), &[data])
    }

    pub fn job_done(&mut self, id: &Value, result: &Value, parts: Vec<Vec<u8>>) {
        let Some(at) = self.jobs.waiting.iter().position(|(own, ..)| *own == *id) else { return };
        let (.., then) = self.jobs.waiting.swap_remove(at);
        match result["error"].as_str() {
            Some(error) => then(self, Err(error.to_owned())),
            None => then(self, Ok((result.clone(), parts))),
        }
    }

    /// The page is gone, and its jobs with it.
    pub fn drop_jobs(&mut self, doc: u32) {
        let (gone, left): (Vec<_>, Vec<_>) =
            std::mem::take(&mut self.jobs.waiting).into_iter().partition(|(_, own, _)| *own == doc);
        self.jobs.waiting = left;
        for (.., then) in gone {
            then(self, Err(CLOSED.into()))
        }
    }

    /// The page or picture made of a file, made once for each version of it.
    pub fn converted_page(
        &mut self,
        doc: u32,
        path: String,
        then: impl FnOnce(&mut App, Result<String, Failure>) + Send + 'static,
    ) {
        work(
            {
                let path = path.clone();
                move || read(&path)
            },
            move |app, file| {
                let (version, data) = match file {
                    Ok(file) => file,
                    Err(error) => return then(app, Err(Failure::Disk(error))),
                };
                if let Some(page) = app.converted.get(&version).filter(|page| Path::new(page).exists()) {
                    let page = page.clone();
                    return then(app, Ok(page));
                }
                let slides = crate::links::extension(&path).starts_with("pp");
                let mut job = if slides { json!({ "slides": path }) } else { json!({ "path": path }) };
                if let Some(password) = app.passwords.get(&path) {
                    job["password"] = password.as_str().into()
                }
                app.ask_page(doc, job, data, move |app, answer| match answer {
                    Err(error) if error == LOCKED => then(app, Err(Failure::Locked)),
                    Err(error) => {
                        eprintln!("could not convert a file: {error}");
                        then(app, Err(Failure::Contents))
                    }
                    Ok((result, parts)) => work(
                        move || write(&result, &parts),
                        move |app, page| match page {
                            Ok(page) => {
                                app.converted.insert(version, page.clone());
                                then(app, Ok(page))
                            }
                            Err(error) => then(app, Err(Failure::Disk(error))),
                        },
                    ),
                })
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_writes_only_into_its_own_folder() {
        let bytes = |at: u64| json!({ "$bytes": at });
        let result = json!({ "target": "a/index.html", "files": [
            { "name": "a/index.html", "data": bytes(1) }, { "name": "../out.txt", "data": bytes(0) },
            { "name": "C:/x.txt", "data": bytes(0) }, { "name": "a\\b", "data": bytes(0) },
            { "name": "img/1.png", "data": bytes(0) }
        ]});
        let page = write(&result, &[vec![1], b"page".to_vec()]).unwrap();
        assert_eq!(fs::read(&page).unwrap(), b"page");
        let folder = Path::new(&page).parent().unwrap().parent().unwrap();
        assert_eq!(fs::read_dir(folder).unwrap().count(), 2);
        assert_eq!(fs::read(folder.join("img").join("1.png")).unwrap(), [1]);
        assert!(!root().join("out.txt").exists());
        assert!(write(&json!({ "target": "../a", "files": [] }), &[]).is_err());
        clear(true)
    }
}
