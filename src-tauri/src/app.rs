//! The app's state and the one thread that owns it. As in the Electron main process, every
//! change happens in order on a single thread; slow work runs elsewhere and posts its result
//! back. That thread may wait for the window thread, but the window thread never for it.

use crate::{agent_cli::Running, chats::Chats, converted::Jobs, windows_frame::in_front, ipc::Page, navigation::Navigation, settings, stores::*, tabs::Win};
use serde_json::{json, Value};
use std::{
    cell::Cell,
    rc::Rc,
    collections::{BTreeMap, HashMap, HashSet},
    path::PathBuf,
    sync::{mpsc, Arc, OnceLock},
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

/// Runs something on the state's thread and waits for what it tells; nothing when the app ends
/// first or it never tells. Only from a thread of its own, never from that one or the window's.
pub fn wait<T: Send + 'static>(task: impl FnOnce(&mut App, mpsc::Sender<T>) + Send + 'static) -> Option<T> {
    let (tell, told) = mpsc::channel();
    post(move |app| task(app, tell));
    told.recv().ok()
}

/// Two ends of a call, for one that answers itself or fails to start: the first to come counts.
pub fn once<T, F: FnOnce(T)>(then: F) -> (impl FnOnce(T), impl FnOnce(T)) {
    let one = Rc::new(Cell::new(Some(then)));
    fn tell<T, F: FnOnce(T)>(of: Rc<Cell<Option<F>>>) -> impl FnOnce(T) {
        move |value| {
            if let Some(then) = of.take() {
                then(value)
            }
        }
    }
    (tell(one.clone()), tell(one))
}

/// Later, on the thread that owns the state.
pub fn after(ms: u64, task: impl FnOnce(&mut App) + Send + 'static) {
    work(move || thread::sleep(std::time::Duration::from_millis(ms)), |app, ()| task(app))
}

/// A document renderer and what the app knows about it.
pub struct Doc {
    pub win: u32,
    pub nav: Navigation,
    /// The open file.
    pub path: Option<String>,
    /// The address of the page in its frame, for a document shown as one.
    pub page: Option<String>,
    /// It waits for its password, so nothing of it shows.
    pub locked: bool,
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
    /// What the page last heard about a bookmark at its spot.
    pub bookmark_sent: Option<bool>,
    pub side: Option<&'static str>,
    pub watch: crate::file_watch::FileWatch,
    pub folders: crate::folder::FolderWatch,
    pub search: crate::folder::Search,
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
    pub recent: RecentFiles,
    pub covers: Covers,
    pub bookmarks: Bookmarks,
    pub highlights: Highlights,
    pub positions: ReadingPositions,
    /// Set once this start has read the tabs of the last one.
    pub open_tabs: Option<OpenTabs>,
    /// The page names of PDFs opened in this run; none for a PDF that only counts.
    pub page_labels: HashMap<String, Vec<String>>,
    /// Windows with the question about resetting the settings open.
    pub asking_reset: HashSet<u32>,
    /// Of PDF, Office and Hangul files, so each is asked for once. In memory only.
    pub passwords: HashMap<String, String>,
    pub jobs: Jobs,
    /// Pages made of files, by the version they were made from.
    pub converted: HashMap<(String, std::time::SystemTime, u64), String>,
    pub texts: crate::folder::Texts,
    pub closed: Vec<String>,
    pub chats: Chats,
    /// The questions being answered, by their ids.
    pub answering: HashMap<String, Arc<Running>>,
    /// Claude's limits as last reported; the same for every conversation.
    pub claude_plan: Value,
    pub checking_updates: bool,
    /// Puts what the Electron app's pages kept into the pages; for the first start.
    pub carried: String,
    /// What goes to paper or into a PDF, by the window it was asked for in.
    pub outputs: HashMap<u32, crate::output::Output>,
    /// Windows whose old look lies over them until their pages have drawn the new theme.
    pub sweeps: HashMap<u32, crate::theme_sweep::Sweep>,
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
            .find(|&id| self.window(id).is_some_and(|w| in_front(&w)))
            // Off screen, no window has the keys.
            .or_else(|| self.wins.keys().next().copied().filter(|_| self.test.is_some()))
    }
    pub fn focused_doc(&self) -> Option<u32> {
        Some(self.wins.get(&self.focused_window()?)?.active)
    }
    pub fn quit(&mut self) {
        for win in self.wins.keys().copied().collect::<Vec<_>>() {
            self.close_window(win)
        }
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
    if tauri::webview_version().is_err() {
        return crate::dialogs::no_browser();
    }
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![crate::ipc::connect, crate::ipc::ipc])
        .register_asynchronous_uri_scheme_protocol("munifile", crate::files::serve)
        .setup(|app| {
            let tauri = app.handle().clone();
            let user_data = match switch("user-data-dir") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().data_dir()?.join("marky"),
            };
            std::fs::create_dir_all(&user_data)?;
            let files: Vec<String> = std::env::args()
                .skip(1)
                .filter(|arg| !arg.starts_with("--") && crate::links::can_open(arg))
                .map(|arg| crate::links::resolve(&arg))
                .collect();
            let Some(lock) = crate::instance::lock(&user_data, &files) else { std::process::exit(0) };
            let settings = settings::load(&user_data);
            let mut state = App {
                tauri,
                language: settings::language(&settings),
                dark: settings::dark(&settings),
                settings,
                recent: RecentFiles::open(user_data.join("recent.json")),
                covers: Covers(user_data.join("covers")),
                bookmarks: Bookmarks::open(user_data.join("bookmarks.json")),
                highlights: Highlights::open(user_data.join("highlights.json")),
                positions: ReadingPositions::open(user_data.join("reading-positions.json")),
                open_tabs: None,
                page_labels: HashMap::new(),
                asking_reset: HashSet::new(),
                chats: Chats::new(user_data.join("agent")),
                answering: HashMap::new(),
                claude_plan: Value::Null,
                checking_updates: false,
                carried: crate::carry_over::script(&user_data),
                user_data,
                docs: BTreeMap::new(),
                wins: BTreeMap::new(),
                pages: HashMap::new(),
                passwords: HashMap::new(),
                jobs: Jobs::default(),
                converted: HashMap::new(),
                texts: Default::default(),
                closed: Vec::new(),
                outputs: HashMap::new(),
                sweeps: HashMap::new(),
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
            thread::spawn(|| crate::converted::clear(false));
            post(move |app| {
                let tabs = OpenTabs::open(app.user_data.join("open-tabs.json"));
                let (mut paths, mut active) = tabs.read();
                for file in &files {
                    if !paths.contains(file) {
                        paths.push(file.clone())
                    }
                }
                if let Some(last) = files.last() {
                    active = paths.iter().position(|path| path == last).unwrap_or(0)
                }
                let doc = app.create_window(paths.get(active).cloned());
                let win = app.docs[&doc].win;
                for (index, path) in paths.into_iter().enumerate().filter(|(index, _)| *index != active) {
                    app.add_sleeping_tab(win, path, Some(index));
                }
                app.open_tabs = Some(tabs);
                app.start_updates()
            });
            lock.listen();
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Muni could not start")
        .run(|_, event| {
            if let tauri::RunEvent::Exit = event {
                crate::converted::clear(true);
                crate::updater::install()
            }
        })
}
