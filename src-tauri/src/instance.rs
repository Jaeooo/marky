//! One Muni for each folder of saved data, as with Electron's lock. A second start hands its
//! files to the first and ends.

use crate::{app::{post, App}, chats::sha1};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::HSTRING,
    Win32::{
        Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE},
        System::Threading::{CreateEventW, SetEvent, WaitForSingleObject, INFINITE},
        UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY},
    },
};

/// How long the first Muni has to take what it is handed. One that is closing never does.
const TAKEN: Duration = Duration::from_secs(4);

/// Windows' event that a running Muni has: that it is there tells the others, and it is how
/// they knock.
pub struct Lock {
    event: isize,
    folder: PathBuf,
}

fn event_of(user_data: &Path) -> (HANDLE, bool) {
    let name = format!("Local\\Muni-{}", sha1(&[&user_data.to_string_lossy().to_lowercase()]));
    unsafe {
        let event = CreateEventW(None, false, false, &HSTRING::from(name)).unwrap_or_default();
        (event, GetLastError() == ERROR_ALREADY_EXISTS)
    }
}

/// Knocks at the Muni that runs; whether it has taken the files.
fn hand_over(event: HANDLE, folder: &Path, files: &[String]) -> bool {
    let paper = folder.join(format!("{}.json", uuid::Uuid::new_v4()));
    let written = fs::create_dir_all(folder).and_then(|()| crate::settings::write_file(&paper, &json!(files).to_string()));
    if written.is_err() {
        return false;
    }
    unsafe {
        // Windows lets only the program in front bring another one there.
        let _ = AllowSetForegroundWindow(ASFW_ANY);
        let _ = SetEvent(event);
    }
    let end = Instant::now() + TAKEN;
    while Instant::now() < end && paper.exists() {
        thread::sleep(Duration::from_millis(20))
    }
    // What is gone was taken, also at the last moment.
    fs::remove_file(&paper).is_err()
}

/// The lock, or none when another Muni has taken the files.
pub fn lock(user_data: &Path, files: &[String]) -> Option<Lock> {
    let folder = user_data.join("opening");
    let (mut event, mut there) = event_of(user_data);
    if there {
        let taken = hand_over(event, &folder, files);
        let _ = unsafe { CloseHandle(event) };
        if taken {
            return None;
        }
        // It was closing, and is gone by now, or it hangs: two at once would spoil the data.
        (event, there) = event_of(user_data)
    }
    (!there).then(|| Lock { event: event.0 as isize, folder })
}

impl Lock {
    /// Opens what later starts bring, for as long as this Muni runs.
    pub fn listen(self) {
        thread::spawn(move || {
            while unsafe { WaitForSingleObject(HANDLE(self.event as *mut _), INFINITE) }.0 == 0 {
                for paper in fs::read_dir(&self.folder).into_iter().flatten().flatten() {
                    let path = paper.path();
                    // Half-written ones have another ending.
                    if path.extension().is_none_or(|end| end != "json") {
                        continue;
                    }
                    let files: Value = fs::read(&path).ok().and_then(|data| serde_json::from_slice(&data).ok()).unwrap_or_default();
                    // Gone means taken. One that gave up waiting has removed it: it opens the files.
                    if fs::remove_file(&path).is_ok() {
                        post(move |app| app.started_again(files))
                    }
                }
            }
        });
    }
}

impl App {
    fn started_again(&mut self, files: Value) {
        let files: Vec<_> = files.as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        for file in &files {
            self.open_external_file(file)
        }
        if let (true, Some(win)) = (files.is_empty(), self.wins.keys().next()) {
            self.bring_forward(*win)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_start_hands_over_its_files_and_a_closing_muni_is_waited_for() {
        let data = std::env::temp_dir().join(format!("muni-lock-{}", uuid::Uuid::new_v4()));
        let first = lock(&data, &[]).unwrap();
        let folder = first.folder.clone();
        let taker = thread::spawn(move || loop {
            if let Some(paper) = fs::read_dir(&folder).into_iter().flatten().flatten().find(|one| one.path().extension().is_some_and(|end| end == "json")) {
                let text = fs::read_to_string(paper.path()).unwrap();
                fs::remove_file(paper.path()).unwrap();
                return text;
            }
        });
        assert!(lock(&data, &["C:\\글.md".into()]).is_none());
        assert_eq!(taker.join().unwrap(), "[\"C:\\\\글.md\"]");
        // Another folder is another Muni.
        assert!(lock(&data.join("other"), &[]).is_some());
        let event = first.event;
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(200));
            let _ = unsafe { CloseHandle(HANDLE(event as *mut _)) };
        });
        assert!(lock(&data, &[]).is_some());
        fs::remove_dir_all(data).unwrap()
    }
}
