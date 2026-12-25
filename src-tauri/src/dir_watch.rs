//! Hears from Windows what changes in a folder.

use std::{
    fs::{File, OpenOptions},
    io,
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::Path,
    sync::Arc,
    thread,
};
use windows::Win32::{
    Foundation::{HANDLE, WAIT_OBJECT_0},
    Storage::FileSystem::*,
    System::{Threading::*, IO::*},
};

#[derive(Debug, PartialEq)]
pub enum Event {
    /// Something came, went or got another name.
    Entry(String),
    /// A file has new contents.
    Contents(String),
    /// More happened than Windows could keep.
    Many,
    /// The folder was deleted or its drive went away. The last event.
    Gone,
}

/// Until it is dropped.
pub struct DirWatch(Arc<OwnedHandle>);

impl Drop for DirWatch {
    fn drop(&mut self) {
        let _ = unsafe { SetEvent(handle(&*self.0)) };
    }
}

fn handle(of: &impl AsRawHandle) -> HANDLE {
    HANDLE(of.as_raw_handle())
}

fn event() -> io::Result<OwnedHandle> {
    Ok(unsafe { OwnedHandle::from_raw_handle(CreateEventW(None, true, false, None)?.0) })
}

/// Windows writes to `buffer` and `state` while it waits, so they stay where they are.
struct Reading {
    folder: File,
    deep: bool,
    done: OwnedHandle,
    buffer: Box<[u32]>,
    state: Box<OVERLAPPED>,
}

// The pointers in `state` are Windows' own.
unsafe impl Send for Reading {}

impl Reading {
    fn begin(&mut self) -> io::Result<()> {
        let what = FILE_NOTIFY_CHANGE_FILE_NAME
            | FILE_NOTIFY_CHANGE_DIR_NAME
            | FILE_NOTIFY_CHANGE_SIZE
            | FILE_NOTIFY_CHANGE_LAST_WRITE
            | FILE_NOTIFY_CHANGE_CREATION;
        *self.state = OVERLAPPED { hEvent: handle(&self.done), ..Default::default() };
        let (buffer, size) = (self.buffer.as_mut_ptr().cast(), size_of_val(&*self.buffer) as u32);
        let folder = handle(&self.folder);
        unsafe {
            Ok(ReadDirectoryChangesW(folder, buffer, size, self.deep, what, None, Some(&mut *self.state), None)?)
        }
    }

    /// What was read, or none when the folder is gone.
    fn events(&mut self) -> Option<Vec<Event>> {
        let mut size = 0;
        unsafe { GetOverlappedResult(handle(&self.folder), &*self.state, &mut size, false) }.ok()?;
        if size == 0 {
            return Some(vec![Event::Many]);
        }
        let mut events = Vec::new();
        let mut at = 0;
        loop {
            // The next one's distance, what happened, the length of the name and the name.
            let [next, action, length] = self.buffer[at..at + 3] else { return Some(events) };
            let name = self.buffer[at + 3..].iter().flat_map(|two| [*two as u16, (*two >> 16) as u16]);
            let name: Vec<u16> = name.take(length as usize / 2).collect();
            let name = String::from_utf16_lossy(&name);
            let changed = action == FILE_ACTION_MODIFIED.0;
            events.push(if changed { Event::Contents(name) } else { Event::Entry(name) });
            if next == 0 {
                return Some(events);
            }
            at += next as usize / 4
        }
    }

    fn run(mut self, stop: &OwnedHandle, mut tell: impl FnMut(Event)) {
        loop {
            let waiting = [handle(stop), handle(&self.done)];
            if unsafe { WaitForMultipleObjects(&waiting, false, INFINITE) }.0 != WAIT_OBJECT_0.0 + 1 {
                let mut size = 0;
                unsafe {
                    let _ = CancelIoEx(handle(&self.folder), Some(&*self.state));
                    // Windows is done with the buffer only then.
                    let _ = GetOverlappedResult(handle(&self.folder), &*self.state, &mut size, true);
                }
                return;
            }
            let Some(events) = self.events() else { return tell(Event::Gone) };
            // First, so that nothing is missed while these are told.
            let goes_on = self.begin();
            events.into_iter().for_each(&mut tell);
            if goes_on.is_err() {
                return tell(Event::Gone);
            }
        }
    }
}

impl DirWatch {
    /// `deep`: with everything below. Names are told as they are below `folder`.
    pub fn new(folder: &Path, deep: bool, tell: impl FnMut(Event) + Send + 'static) -> io::Result<Self> {
        let file = OpenOptions::new()
            .access_mode(FILE_LIST_DIRECTORY.0)
            .share_mode((FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE).0)
            .custom_flags((FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED).0)
            .open(folder)?;
        let mut reading = Reading {
            folder: file,
            deep,
            done: event()?,
            // 64 KB, the most a network drive takes.
            buffer: vec![0; 16 * 1024].into(),
            state: Box::default(),
        };
        let stop = Arc::new(event()?);
        reading.begin()?;
        let own = stop.clone();
        thread::spawn(move || reading.run(&own, tell));
        Ok(Self(stop))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, sync::mpsc, time::Duration};

    #[test]
    fn a_folder_tells_what_changes_in_it_until_it_is_gone() {
        let root = std::env::temp_dir().join(format!("muni-watch-{}", uuid::Uuid::new_v4()));
        let (folder, below) = (root.join("폴더"), root.join("폴더").join("안"));
        fs::create_dir_all(&below).unwrap();
        let (tx, rx) = mpsc::channel();
        let hear = |deep| {
            let tx = tx.clone();
            DirWatch::new(&folder, deep, move |event| tx.send(event).unwrap()).unwrap()
        };
        let next = || rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let shallow = hear(false);
        fs::write(folder.join("새 글.md"), "a").unwrap();
        assert_eq!(next(), Event::Entry("새 글.md".into()));
        assert_eq!(next(), Event::Contents("새 글.md".into()));
        drop(shallow);
        thread::sleep(Duration::from_millis(100));
        while rx.try_recv().is_ok() {}
        fs::write(below.join("b"), "").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
        let _deep = hear(true);
        fs::remove_file(below.join("b")).unwrap();
        assert_eq!(next(), Event::Entry("안\\b".into()));
        fs::remove_dir_all(&folder).unwrap();
        while next() != Event::Gone {}
        assert!(DirWatch::new(&folder, false, |_| ()).is_err());
        fs::remove_dir_all(&root).unwrap()
    }
}
