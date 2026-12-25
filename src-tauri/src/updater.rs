//! New versions from the GitHub releases, by the same feed (latest.yml) and with the same
//! installer as the Electron app: src/main/updater.ts. The download runs in the background; the
//! new version is installed on quit, and the reader is asked whether to restart right away.

use crate::{app::{after, work, App}, dialogs::Sign, http};
use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha512};
use std::{
    env, fs, io,
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};

const RELEASES: &str = "https://github.com/Jaeooo/muni/releases";
const VERSION: &str = env!("CARGO_PKG_VERSION");

/// An installer that has arrived whole.
#[derive(Clone)]
struct Ready {
    installer: PathBuf,
    sha512: String,
    /// The reader wants the new version at once, not at the next start.
    restart: bool,
    /// Where a test wants to read what would run.
    test: Option<PathBuf>,
}

/// Runs when the app ends.
static READY: Mutex<Option<Ready>> = Mutex::new(None);

struct Release {
    version: String,
    file: String,
    sha512: String,
}

fn numbers(version: &str) -> Option<[u64; 3]> {
    let parts: Vec<_> = version.split('.').map(|part| part.parse().ok()).collect::<Option<_>>()?;
    parts.try_into().ok()
}

/// What electron-builder writes about the newest version, as far as it is needed.
fn read_feed(text: &str) -> Option<Release> {
    let value = |name: &str| {
        let line = text.lines().find_map(|line| line.strip_prefix(name)?.strip_prefix(':'))?;
        Some(line.trim().trim_matches(['\'', '"']).to_owned())
    };
    let release = Release { version: value("version")?, file: value("path")?, sha512: value("sha512")? };
    numbers(&release.version)?;
    // Both go into an address, and the file's name into a folder.
    let plain = release.file.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    (plain && release.file.ends_with(".exe") && !release.sha512.is_empty()).then_some(release)
}

fn hash_of(path: &Path) -> io::Result<String> {
    let mut hash = Sha512::new();
    io::copy(&mut fs::File::open(path)?, &mut hash)?;
    Ok(STANDARD.encode(hash.finalize()))
}

/// Downloads the installer, unless it is there from before, and checks it.
fn download(from: &str, release: &Release, folder: &Path) -> Result<PathBuf, String> {
    let installer = folder.join(&release.file);
    let whole = |path: &Path| hash_of(path).is_ok_and(|hash| hash == release.sha512);
    if whole(&installer) {
        return Ok(installer);
    }
    // Older ones are of no use any more.
    let _ = fs::remove_dir_all(folder);
    let disk = |error: io::Error| error.to_string();
    fs::create_dir_all(folder).map_err(disk)?;
    let part = folder.join("download.part");
    let mut file = fs::File::create(&part).map_err(disk)?;
    let address = format!("{from}/download/v{}/{}", release.version, release.file);
    http::get(&address, |data| file.write_all(data))?;
    drop(file);
    if !whole(&part) {
        return Err("sha512 checksum mismatch".into());
    }
    fs::rename(&part, &installer).map_err(disk)?;
    Ok(installer)
}

/// Starts the installer that waits, once the app has ended. The flags are electron-updater's.
pub fn install() {
    let Some(ready) = READY.lock().ok().and_then(|mut ready| ready.take()) else { return };
    // It has lain in a folder that other programs can write to.
    if hash_of(&ready.installer).ok().as_ref() != Some(&ready.sha512) {
        return eprintln!("the downloaded update has changed");
    }
    let flags = ["--updated", if ready.restart { "--force-run" } else { "/S" }];
    if let Some(note) = ready.test {
        let _ = fs::write(note, flags.join(" "));
        return;
    }
    if let Err(error) = Command::new(&ready.installer).args(flags).spawn() {
        eprintln!("could not start the update: {error}")
    }
}

/// Only a packaged Muni updates itself: scripts/package-tauri.cjs puts the licences beside it.
fn installed() -> bool {
    env::current_exe().is_ok_and(|exe| exe.with_file_name("resources").join("THIRD_PARTY_NOTICES.txt").exists())
}

impl App {
    /// A test's own releases, or none when updates are not checked here.
    fn releases(&self) -> Option<String> {
        match &self.test {
            Some(_) => env::var("MUNI_RELEASES").ok(),
            None => installed().then(|| RELEASES.to_owned()),
        }
    }

    /// Quiet check a few seconds after launch, so it never delays the first window.
    pub fn start_updates(&mut self) {
        if self.releases().is_some() {
            after(4000, |app| app.check_for_updates(false))
        }
    }

    /// `from_menu` decides whether what comes of it is shown.
    pub fn check_for_updates(&mut self, from_menu: bool) {
        let Some(from) = self.releases() else {
            return self.info_box(Sign::Information, &self.t("updater.devTitle"), &self.t("updater.devDetail"));
        };
        if self.checking_updates {
            return;
        }
        self.checking_updates = true;
        let feed = format!("{from}/latest/download/latest.yml");
        let get = move || {
            let mut text = Vec::new();
            http::get(&feed, |data| text.write_all(data))?;
            read_feed(&String::from_utf8_lossy(&text)).ok_or("latest.yml is not a release".to_owned())
        };
        work(get, move |app, release| {
            app.checking_updates = false;
            match release {
                Err(error) => app.update_failed(from_menu, &error),
                Ok(release) if numbers(&release.version) > numbers(VERSION) => app.get_update(from, release, from_menu),
                Ok(release) if from_menu => {
                    let title = app.t("updater.upToDateTitle");
                    app.info_box(Sign::Information, &title, &format!("Muni {}", release.version))
                }
                Ok(_) => (),
            }
        })
    }

    fn update_text(&self, key: &str, version: &str) -> String {
        crate::i18n::t(self.language, key, &[("name", "Muni"), ("version", version)])
    }

    fn update_failed(&self, from_menu: bool, error: &str) {
        eprintln!("could not update: {error}");
        if from_menu {
            let detail = if error == http::OFFLINE {
                self.t("updater.offline")
            } else {
                crate::i18n::t(self.language, "dialog.unexpected", &[("detail", error)])
            };
            self.info_box(Sign::Error, &self.t("updater.errorTitle"), &detail)
        }
    }

    fn get_update(&mut self, from: String, release: Release, from_menu: bool) {
        if from_menu {
            let title = self.update_text("updater.downloadingTitle", &release.version);
            self.info_box(Sign::Information, &title, &self.t("updater.downloadingDetail"))
        }
        // Still one at a time while it downloads.
        self.checking_updates = true;
        let folder = match &self.test {
            Some(folder) => folder.join("update"),
            None => PathBuf::from(env::var_os("LOCALAPPDATA").unwrap_or_default()).join("muni-updater"),
        };
        let get = move || download(&from, &release, &folder).map(|installer| (release, installer));
        work(get, move |app, done| {
            app.checking_updates = false;
            match done {
                Ok((release, installer)) => app.update_ready(release, installer),
                Err(error) => app.update_failed(from_menu, &error),
            }
        })
    }

    fn update_ready(&mut self, release: Release, installer: PathBuf) {
        let test = self.test.as_ref().map(|folder| folder.join("installer.txt"));
        let ready = Ready { installer, sha512: release.sha512, restart: false, test };
        *READY.lock().unwrap() = Some(ready);
        let title = self.update_text("updater.readyTitle", &release.version);
        let buttons = ["updater.restartNow", "updater.later"].map(|key| self.t(key));
        self.offer(&title, &self.t("updater.readyDetail"), &buttons, |app, now| {
            if now {
                if let Some(ready) = READY.lock().unwrap().as_mut() {
                    ready.restart = true
                }
                app.quit()
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_feed_of_a_real_release_is_read_and_a_strange_one_is_not() {
        let feed = "version: 0.3.0\nfiles:\n  - url: Muni-Setup-0.3.0.exe\n    sha512: other==\n    size: 116596856\n\
                    path: Muni-Setup-0.3.0.exe\nsha512: L6soxZ==\nreleaseDate: '2026-12-25T10:30:53.901Z'\n";
        let release = read_feed(feed).unwrap();
        assert_eq!((release.version.as_str(), release.sha512.as_str()), ("0.3.0", "L6soxZ=="));
        assert_eq!(release.file, "Muni-Setup-0.3.0.exe");
        for (from, to) in [("path: Muni", "path: ../Muni"), ("0.3.0\nfiles", "0.3.0/..\nfiles"), (".exe\nsha", ".bat\nsha")] {
            assert!(read_feed(&feed.replace(from, to)).is_none())
        }
        assert!(read_feed("Not Found").is_none());
        assert!(numbers("0.10.0") > numbers("0.9.9"));
        assert_eq!(numbers("1.0.0-beta"), None)
    }
}
