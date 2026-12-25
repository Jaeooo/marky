//! The app's state and the one thread that owns it. As in the Electron main process, every
//! change happens in order on a single thread; slow work runs elsewhere and posts its result
//! back. That thread may wait for the window thread, but the window thread never for it.

use crate::{ipc::Page, navigation::Navigation, position::Position, settings, tabs::Win};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap},
    path::PathBuf,
    sync::{mpsc, OnceLock},
    thread,
};
use tauri::{AppHandle, Manager, Webview, Window};

type Task = Box<dyn FnOnce(&mut App) + Send>;
static QUEUE: OnceLock<mpsc::Sender<Task>> = OnceLock::new();

/// Run something on the thread that owns the state, after all that was posted before it.
pub fn post(task: impl FnOnce(&mut App) + Send + 'static) {
    let _ = QUEUE.get().expect("the app has started").send(Box::new(task));
}

/// Do slow work on a thread of its own, then hand its result to the state's thread.
pub fn work<T: Send + 'static>(
    job: impl FnOnce() -> T + Send + 'static,
    then: impl FnOnce(&mut App, T) + Send + 'static,
) {
    thread::spawn(move || {
        let result = job();
        post(move |app| then(app, result))
    });
}

/// A document renderer and what the app knows about it.
pub struct Doc {
    pub win: u32,
    pub nav: Navigation,
    /// The open file.
    pub path: Option<String>,
    /// A file waiting for the page to listen.
    pub pending: Option<String>,
    pub ready: bool,
    pub pending_settings: bool,
    pub settings_tab: bool,
    /// Not opened yet since it was added: its page loads when the tab first shows.
    pub asleep: bool,
    /// What the page last said of its view: zoom, sidebar, settings.
    pub view: Option<Value>,
    pub edges: (f64, f64),
    pub chat_title: String,
    pub side: Option<&'static str>,
    /// Made only to show a document a second time beside itself.
    pub second_view: bool,
}

pub struct App {
    pub tauri: AppHandle,
    pub user_data: PathBuf,
    pub language: &'static str,
    pub settings: Value,
    pub dark: bool,
    pub docs: BTreeMap<u32, Doc>,
    pub wins: BTreeMap<u32, Win>,
    pub pages: HashMap<String, Page>,
    /// shortcut: kept in memory only, until the stores of stage 2.
    pub positions: HashMap<String, Position>,
    pub passwords: HashMap<String, String>,
    pub closed: Vec<String>,
    /// Off screen, with dialogs written to a file: for tests.
    pub test: Option<PathBuf>,
    next_id: u32,
}

impl App {
    pub fn next_id(&mut self) -> u32 {
        self.next_id += 1;
        self.next_id
    }
    pub fn window(&self, win: u32) -> Option<Window> {
        self.tauri.get_window(&format!("win-{win}"))
    }
    pub fn webview(&self, doc: u32) -> Option<Webview> {
        self.tauri.get_webview(&format!("doc-{doc}"))
    }
    pub fn t(&self, key: &str) -> String {
        crate::i18n::t(self.language, key, &[])
    }
    pub fn path(&self, doc: u32) -> Option<&str> {
        self.docs.get(&doc)?.path.as_deref()
    }
    pub fn settings_open(&self, doc: u32) -> bool {
        self.docs
            .get(&doc)
            .and_then(|d| d.view.as_ref())
            .is_some_and(|v| v["settingsOpen"] == true)
    }
    pub fn focused_window(&self) -> Option<u32> {
        self.wins
            .keys()
            .copied()
            .find(|&id| self.window(id).is_some_and(|w| w.is_focused().unwrap_or(false)))
    }
    pub fn focused_doc(&self) -> Option<u32> {
        Some(self.wins.get(&self.focused_window()?)?.active)
    }
    pub fn theme_state(&self) -> Value {
        json!({ "dark": self.dark, "mode": self.settings["theme"],
                "opacity": self.settings["opacity"], "paper": self.settings["paperTone"] })
    }
}

/// `--name=value` on the command line.
fn switch(name: &str) -> Option<String> {
    let start = format!("--{name}=");
    std::env::args().find_map(|arg| arg.strip_prefix(&start).map(str::to_owned))
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![crate::ipc::connect, crate::ipc::ipc])
        .register_asynchronous_uri_scheme_protocol("munifile", crate::files::serve)
        .setup(|app| {
            let tauri = app.handle().clone();
            // The Electron app keeps its own folder until this one can do all it does.
            let user_data = match switch("user-data-dir") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().data_dir()?.join("muni-rust"),
            };
            std::fs::create_dir_all(&user_data)?;
            let settings = settings::load(&user_data);
            let mut state = App {
                tauri,
                language: settings::language(&settings),
                dark: settings::dark(&settings),
                settings,
                user_data,
                docs: BTreeMap::new(),
                wins: BTreeMap::new(),
                pages: HashMap::new(),
                positions: HashMap::new(),
                passwords: HashMap::new(),
                closed: Vec::new(),
                test: std::env::var_os("MUNI_TEST").map(PathBuf::from),
                next_id: 0,
            };
            let (tx, rx) = mpsc::channel::<Task>();
            QUEUE.set(tx).ok().expect("started once");
            thread::spawn(move || {
                for task in rx {
                    task(&mut state)
                }
            });
            let files: Vec<String> = std::env::args()
                .skip(1)
                .filter(|arg| !arg.starts_with("--") && crate::links::can_open(arg))
                .map(|arg| crate::links::resolve(&arg))
                .collect();
            post(move |app| {
                let doc = app.create_window(files.last().cloned());
                let win = app.docs[&doc].win;
                for (index, path) in files.iter().enumerate().take(files.len().saturating_sub(1)) {
                    app.add_sleeping_tab(win, path.clone(), Some(index));
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Muni could not start")
}
