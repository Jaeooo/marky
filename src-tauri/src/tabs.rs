//! Windows and their tabs. A window holds the tab bar's page and one page for each tab below
//! it; only the active tab shows. Two tabs can be a pair: then both show, side by side.

use crate::{
    app::{post, App, Doc},
    ipc::{sender, Sender},
    links,
    navigation::Navigation,
    open_file::navigation_json,
    windows_frame,
};
use serde_json::{json, Value};
use tauri::{
    webview::{Color, NewWindowResponse, WebviewBuilder},
    window::WindowBuilder,
    LogicalPosition, LogicalSize, Rect, Theme, WebviewUrl, WindowEvent,
};

/// Tab bar height (TabBar.tsx h-10); the documents start below it.
pub const TAB_BAR_HEIGHT: f64 = 40.;

/// How a window's documents lie to its tab bar in focus mode (focus_mode.rs):
/// - tall: below it, but as tall as the window already, so they can draw that size first;
/// - over: from the window's top;
/// - under: the same, with the tab bar above them.
///
/// A moved page shows its last frame at the new place until it has drawn another, so a move
/// and a new size must not come together where that frame would not fit.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Cover {
    Tall,
    Over,
    Under,
}

pub struct Win {
    pub tabs: Vec<u32>,
    pub active: u32,
    /// Two tabs shown side by side whenever either is active: left, right.
    pub pair: Option<(u32, u32)>,
    /// How the documents lie to the tab bar in focus mode.
    pub cover: Option<Cover>,
    pub focus: Option<crate::focus_mode::Focus>,
    /// Counts the changes of focus mode, so an overtaken one stops.
    pub turn: u64,
    /// How much larger the window is than what is in it, in pixels, while not maximized.
    pub border: (f64, f64),
    /// Still at the home screen's compact size, waiting for its first file.
    pub home_sized: bool,
}

impl Win {
    /// The tabs on screen: the active one, or the pair it belongs to.
    pub fn shown(&self) -> Vec<u32> {
        match self.pair {
            Some((left, right)) if left == self.active || right == self.active => vec![left, right],
            _ => vec![self.active],
        }
    }
}

impl App {
    /// Returns the new window's first document.
    pub fn create_window(&mut self, file: Option<String>) -> u32 {
        let id = self.next_id();
        let (rect, maximized) = self.first_bounds(file.is_some());
        let window = WindowBuilder::new(&self.tauri, format!("win-{id}"))
            .title("Muni")
            .decorations(false)
            .theme(Some(self.window_theme()))
            .background_color(self.canvas())
            .position(rect.x, rect.y)
            .inner_size(rect.width, rect.height)
            .min_inner_size(480., 360.)
            .skip_taskbar(self.test.is_some())
            .visible(false)
            .build()
            .expect("a window");
        window.on_window_event(move |event| match event {
            WindowEvent::Resized(_) => post(move |app| {
                app.layout_tabs(id);
                app.sync_tabs(id)
            }),
            WindowEvent::ThemeChanged(_) => post(|app| app.apply_theme()),
            WindowEvent::CloseRequested { api, .. } => {
                // Saving its place asks the window, which must not wait for that here.
                api.prevent_close();
                post(move |app| app.close_window(id))
            }
            _ => {}
        });
        if self.test.is_some() {
            windows_frame::move_away(&window)
        }
        let border = windows_frame::border_of(&window);
        crate::win_menu::listen(&window, id);
        let (width, _) = self.content_size(id);
        self.add_page(id, format!("bar-{id}"), &["--tab-bar"], (0., 0., width, TAB_BAR_HEIGHT));
        let home_sized = file.is_none();
        self.wins.insert(id, Win {
            tabs: Vec::new(), active: 0, pair: None, cover: None, focus: None, turn: 0, border, home_sized,
        });
        let doc = self.add_tab(id, file, false);
        if maximized && self.test.is_none() {
            let _ = window.maximize();
        }
        if self.test.is_some() {
            windows_frame::show_without_focus(&window)
        } else {
            let _ = window.show();
            let _ = window.set_focus();
        }
        doc
    }

    pub fn close_window(&mut self, win: u32) {
        let Some(window) = self.window(win) else { return };
        // A window that never left the home screen would teach "remember" the home size.
        if let Some(w) = self.wins.get(&win).filter(|w| !w.home_sized) {
            self.save_window(&window, w.border)
        }
        for doc in self.wins.remove(&win).map(|w| w.tabs).unwrap_or_default() {
            self.forget_doc(doc)
        }
        self.pages.remove(&format!("bar-{win}"));
        self.positions.flush();
        let _ = window.destroy();
    }

    fn window_theme(&self) -> Theme {
        if self.dark { Theme::Dark } else { Theme::Light }
    }
    /// What shows before a page has drawn: `--color-canvas` of styles/tokens.css.
    fn canvas(&self) -> Color {
        if self.dark { Color(18, 18, 18, 255) } else { Color(255, 255, 255, 255) }
    }
    pub fn theme_window(&self, win: u32) {
        if let Some(window) = self.window(win) {
            let _ = window.set_theme(Some(self.window_theme()));
            let _ = window.set_background_color(Some(self.canvas()));
        }
    }

    /// One of Muni's own pages, or an opened one.
    pub fn page_builder(&self, label: String, page: &str, flags: &[&str], dark: bool) -> WebviewBuilder<tauri::Wry> {
        let mut argv = vec![format!("--app-locale={}", self.language)];
        argv.push(format!("--file-origin={}", crate::files::ORIGIN));
        if dark {
            argv.push("--app-dark".into())
        }
        argv.extend(flags.iter().map(|flag| flag.to_string()));
        // As the preload script reads them in Electron, before the page's first paint.
        let script = format!("window.__MUNI_ARGV__ = {}{}", json!(argv), self.carried);
        let own = |url: &url::Url| url.host_str() == Some("tauri.localhost");
        let from = label.clone();
        WebviewBuilder::new(label, WebviewUrl::App(page.into()))
            .use_https_scheme(true)
            .data_directory(self.user_data.join("webview"))
            .initialization_script(script)
            .background_color(self.canvas())
            .browser_accelerator_keys(false)
            .general_autofill_enabled(false)
            .zoom_hotkeys_enabled(false)
            .disable_drag_drop_handler()
            .focused(false)
            .on_navigation(own)
            .on_web_resource_request(crate::files::serve_page)
            .on_new_window(move |url, _| {
                if let Some(Sender::Doc(doc)) = sender(&from) {
                    post(move |app| app.open_link(doc, url.as_str()))
                }
                NewWindowResponse::Deny
            })
    }

    /// The tab bar or a document in a window.
    fn add_page(&self, win: u32, label: String, flags: &[&str], at: (f64, f64, f64, f64)) {
        let Some(window) = self.window(win) else { return };
        let page = self.page_builder(label, "index.html", flags, self.dark);
        let (x, y, width, height) = at;
        let made = window.add_child(page, LogicalPosition::new(x, y), LogicalSize::new(width, height));
        match made {
            Ok(webview) => {
                windows_frame::plain_page(&webview);
                if let Some(Sender::Doc(doc)) = sender(webview.label()) {
                    windows_frame::hear_dropped_files(&webview, move |paths| {
                        post(move |app| app.open_files(doc, paths))
                    })
                }
            }
            Err(error) => eprintln!("could not make a page: {error}"),
        }
    }

    fn new_doc(&mut self, win: u32, file: Option<String>, settings_tab: bool, asleep: bool) -> u32 {
        let id = self.next_id();
        let doc = Doc {
            win,
            nav: Navigation::default(),
            path: None,
            locked: false,
            page: None,
            pending: file,
            ready: false,
            pending_settings: settings_tab,
            settings_tab,
            asleep,
            view: None,
            edges: (0., 0.),
            chat_title: String::new(),
            bookmark_sent: None,
            side: None,
            watch: Default::default(),
            folders: Default::default(),
            search: Default::default(),
            second_view: false,
        };
        self.docs.insert(id, doc);
        id
    }

    /// Load the app into a tab.
    fn load_doc(&mut self, doc: u32) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        d.asleep = false;
        let (win, settings_tab) = (d.win, d.settings_tab);
        let flags: &[_] = if settings_tab { &["--tabbed", "--settings-tab"] } else { &["--tabbed"] };
        self.add_page(win, format!("doc-{doc}"), flags, self.bounds_of(win, doc))
    }

    pub fn add_tab(&mut self, win: u32, file: Option<String>, settings_tab: bool) -> u32 {
        let doc = self.new_doc(win, file, settings_tab, false);
        if let Some(w) = self.wins.get_mut(&win) {
            w.tabs.push(doc);
            if w.active == 0 {
                w.active = doc
            }
        }
        self.load_doc(doc);
        self.activate_tab(doc);
        doc
    }

    /// Add a tab behind the active one. It costs next to nothing until it is opened.
    pub fn add_sleeping_tab(&mut self, win: u32, file: String, index: Option<usize>) -> u32 {
        let doc = self.new_doc(win, Some(file), false, true);
        if let Some(w) = self.wins.get_mut(&win) {
            w.tabs.insert(index.unwrap_or(w.tabs.len()).min(w.tabs.len()), doc)
        }
        self.sync_tabs(win);
        doc
    }

    pub fn activate_tab(&mut self, doc: u32) {
        let Some(win) = self.docs.get(&doc).map(|d| d.win) else { return };
        let Some(w) = self.wins.get_mut(&win) else { return };
        w.active = doc;
        for shown in w.shown() {
            if self.docs.get(&shown).is_some_and(|d| d.asleep) {
                self.load_doc(shown)
            }
        }
        self.layout_tabs(win);
        self.focus_doc(doc);
        self.sync_tabs(win);
        self.check_focus_mode()
    }

    /// Give a document the keys, if its window has them.
    pub fn focus_doc(&self, doc: u32) {
        let Some(d) = self.docs.get(&doc) else { return };
        let focused = self.window(d.win).is_some_and(|w| windows_frame::in_front(&w));
        if let (true, Some(page)) = (focused, self.webview(doc)) {
            let _ = page.set_focus();
        }
    }

    /// Windows hands the keys to the window itself on Alt+Tab; the open tab gets them. A click
    /// in a document gives them to that document by itself.
    pub fn window_focused(&mut self, win: u32, clicked: bool) {
        self.recheck_folders(win);
        if clicked && self.mouse_in(win).is_some_and(|(_, y)| y >= TAB_BAR_HEIGHT) {
            return;
        }
        if let Some(w) = self.wins.get(&win) {
            self.focus_doc(w.active)
        }
    }

    /// A pane beside the active one took the keys, by a click in it: it is the active tab now.
    pub fn pane_focused(&mut self, doc: u32) {
        let Some(win) = self.docs.get(&doc).map(|d| d.win) else { return };
        let Some(w) = self.wins.get_mut(&win) else { return };
        if w.active != doc && w.shown().contains(&doc) {
            w.active = doc;
            self.sync_tabs(win)
        }
    }

    /// Show two tabs of a window side by side, in place of any pair it had.
    pub fn pair_tabs(&mut self, left: u32, right: u32) {
        let win = |doc: u32| self.docs.get(&doc).map(|d| d.win);
        let (Some(win), true) = (win(left), win(left) == win(right) && left != right) else { return };
        self.unpair_tabs(win);
        if let Some(w) = self.wins.get_mut(&win) {
            w.pair = Some((left, right))
        }
        self.set_side(left, Some("left"));
        self.set_side(right, Some("right"));
        self.activate_tab(right)
    }

    /// The pair's tabs are on their own again; the active one stays on screen.
    pub fn unpair_tabs(&mut self, win: u32) {
        let Some(w) = self.wins.get_mut(&win) else { return };
        let Some((left, right)) = w.pair.take() else { return };
        let active = w.active;
        self.set_side(left, None);
        self.set_side(right, None);
        self.activate_tab(active)
    }

    fn set_side(&mut self, doc: u32, side: Option<&'static str>) {
        if let Some(d) = self.docs.get_mut(&doc) {
            d.side = side;
            self.send(doc, "tabs:pane", json!([side]))
        }
    }

    fn forget_doc(&mut self, doc: u32) {
        self.drop_output(doc);
        self.docs.remove(&doc);
        self.pages.remove(&format!("doc-{doc}"));
        self.drop_jobs(doc)
    }

    /// Close a tab; the window goes with its last one.
    pub fn close_tab(&mut self, doc: u32) {
        let Some(win) = self.docs.get(&doc).map(|d| d.win) else { return };
        let Some(w) = self.wins.get_mut(&win) else { return };
        if w.tabs.len() == 1 {
            return self.close_window(win);
        }
        let Some(index) = w.tabs.iter().position(|tab| *tab == doc) else { return };
        w.tabs.remove(index);
        // The other half of a pair takes the whole window.
        if let Some((left, right)) = w.pair.filter(|(left, right)| *left == doc || *right == doc) {
            if w.active == doc {
                w.active = if left == doc { right } else { left }
            }
            self.unpair_tabs(win)
        }
        let Some(w) = self.wins.get(&win) else { return };
        let next = (w.active == doc).then(|| w.tabs[index.min(w.tabs.len() - 1)]);
        match next {
            Some(next) => self.activate_tab(next),
            None => self.sync_tabs(win),
        }
        let page = self.webview(doc);
        self.forget_doc(doc);
        if let Some(page) = page {
            let _ = page.close();
        }
    }

    /// Ctrl+W and a tab's close button: a tab among others closes; the last one goes back to
    /// the home screen first, and closes the window from there.
    pub fn close_or_home(&mut self, doc: u32) {
        if self.settings_open(doc) {
            return self.send(doc, "settings:close", json!([]));
        }
        let Some(d) = self.docs.get_mut(&doc) else { return };
        let (win, open) = (d.win, d.path.is_some() || d.pending.is_some());
        if let Some(path) = d.path.clone().or(d.pending.clone()) {
            self.closed.push(path);
            if self.closed.len() > 20 {
                self.closed.remove(0);
            }
        }
        let alone = self.wins.get(&win).is_none_or(|w| w.tabs.len() < 2);
        if !alone || !open {
            return self.close_tab(doc);
        }
        if let Some(d) = self.docs.get_mut(&doc) {
            d.nav.clear();
            d.path = None;
            d.pending = None
        }
        self.navigation_changed(doc);
        self.send(doc, "file:closed", json!([]));
        self.check_focus_mode()
    }

    pub fn tab_by_id(&self, win: u32, id: &Value) -> Option<u32> {
        let id = id.as_u64()? as u32;
        self.wins.get(&win)?.tabs.iter().copied().find(|tab| *tab == id)
    }

    pub fn content_size(&self, win: u32) -> (f64, f64) {
        let size = self.window(win).and_then(|window| {
            let size = window.inner_size().ok()?;
            Some(size.to_logical::<f64>(window.scale_factor().ok()?))
        });
        size.map_or((0., 0.), |size| (size.width, size.height))
    }

    fn bounds_of(&self, win: u32, doc: u32) -> (f64, f64, f64, f64) {
        let (width, height) = self.content_size(win);
        let half = (width / 2.).round();
        let (x, width) = match self.wins.get(&win).and_then(|w| w.pair) {
            Some((left, _)) if left == doc => (0., half),
            Some((_, right)) if right == doc => (half, width - half),
            _ => (0., width),
        };
        let cover = self.wins.get(&win).and_then(|w| w.cover);
        let top = if matches!(cover, Some(Cover::Over | Cover::Under)) { 0. } else { TAB_BAR_HEIGHT };
        let less = if cover.is_some() { 0. } else { TAB_BAR_HEIGHT };
        (x, top, width, (height - less).max(0.))
    }

    pub fn layout_tabs(&self, win: u32) {
        let Some(w) = self.wins.get(&win) else { return };
        let (width, height) = self.content_size(win);
        // A minimized window has no size; its pages keep the one they had.
        if width == 0. || height == 0. {
            return;
        }
        let place = |label: String, (x, y, width, height): (f64, f64, f64, f64)| {
            if let Some(page) = tauri::Manager::get_webview(&self.tauri, &label) {
                let _ = page.set_bounds(Rect {
                    position: LogicalPosition::new(x, y).into(),
                    size: LogicalSize::new(width, height).into(),
                });
            }
        };
        place(format!("bar-{win}"), (0., 0., width, TAB_BAR_HEIGHT));
        let shown = w.shown();
        // Where they overlap: the tab bar, or the documents, on top.
        if w.cover == Some(Cover::Under) {
            windows_frame::raise(tauri::Manager::get_webview(&self.tauri, &format!("bar-{win}")))
        }
        for doc in &shown {
            place(format!("doc-{doc}"), self.bounds_of(win, *doc));
            if let Some(page) = self.webview(*doc) {
                let _ = page.show();
                if w.cover == Some(Cover::Over) {
                    windows_frame::raise(Some(page))
                }
            }
        }
        for doc in w.tabs.iter().filter(|doc| !shown.contains(doc)) {
            if let Some(page) = self.webview(*doc) {
                let _ = page.hide();
            }
        }
    }

    /// Whose Ask panel is under the tab bar's right end, where its title is.
    pub fn chat_doc(&self, win: &Win) -> u32 {
        win.shown().last().copied().unwrap_or(win.active)
    }

    /// What the tab bar lines up with: the open document's card, or with two side by side
    /// from the left one's to the right one's.
    pub fn bar_edges(&self, win: &Win) -> Value {
        // The bars lie over the document, so there are no panels to line up with.
        if win.focus.as_ref().is_some_and(|focus| focus.show == crate::focus_mode::Show::Bars) {
            return json!({ "left": 0, "right": 0 });
        }
        let shown = win.shown();
        let edges = |doc: Option<&u32>| {
            doc.and_then(|doc| self.docs.get(doc)).map_or((0., 0.), |d| d.edges)
        };
        json!({ "left": edges(shown.first()).0, "right": edges(shown.last()).1 })
    }

    /// Send a window's tab bar its tabs, the active tab's history, and the maximized state.
    pub fn sync_tabs(&mut self, win: u32) {
        let (Some(w), Some(window)) = (self.wins.get(&win), self.window(win)) else { return };
        let Some(active) = self.docs.get(&w.active) else { return };
        let tabs: Vec<_> = w
            .tabs
            .iter()
            .filter_map(|id| Some((id, self.docs.get(id)?)))
            .map(|(id, d)| {
                let path = d.path.as_ref().or(d.pending.as_ref());
                json!({ "id": id, "path": path, "settings": self.settings_open(*id) })
            })
            .collect();
        let history = if self.settings_open(w.active) { (false, false) } else { active.nav.state() };
        let title = self.docs.get(&self.chat_doc(w)).map_or("", |d| &d.chat_title);
        let state = json!({
            "tabs": tabs, "activeId": w.active, "shownIds": w.shown(),
            "maximized": window.is_maximized().unwrap_or(false),
            "navigation": navigation_json(history),
            "edges": self.bar_edges(w), "chatTitle": title
        });
        self.send_bar(win, "tabs:updated", json!([state]));
        self.save_open_tabs()
    }

    /// The files in the tabs of all windows, for the next start.
    fn save_open_tabs(&mut self) {
        let mut paths = Vec::new();
        let mut front = -1;
        for w in self.wins.values() {
            for tab in &w.tabs {
                let Some(path) = self.doc_path(*tab) else { continue };
                if front < 0 && *tab == w.active {
                    front = paths.len() as i64
                }
                paths.push(path)
            }
        }
        if let Some(tabs) = &mut self.open_tabs {
            tabs.save(&paths, front)
        }
    }

    pub fn set_edges(&mut self, doc: u32, edges: &Value, started_at: &Value) {
        let (Some(left), Some(right)) = (edges["left"].as_f64(), edges["right"].as_f64()) else {
            return;
        };
        if !started_at.is_null() && !started_at.is_number() {
            return;
        }
        let Some(d) = self.docs.get_mut(&doc) else { return };
        d.edges = (left, right);
        let win = d.win;
        if let Some(w) = self.wins.get(&win).filter(|w| w.shown().contains(&doc)) {
            self.send_bar(win, "tabs:panel-edges", json!([self.bar_edges(w), started_at]))
        }
    }

    pub fn set_view(&mut self, doc: u32, state: &Value) {
        let flags = ["hasHeadings", "hasFolder", "sidebarOpen", "settingsOpen", "pdfSpread"];
        let zoom = state["zoom"].as_f64();
        if !flags.iter().all(|flag| state[flag].is_boolean())
            || !zoom.is_some_and(|zoom| crate::position::ZOOM_STEPS.contains(&zoom))
        {
            return;
        }
        if let Some(d) = self.docs.get_mut(&doc) {
            d.view = Some(state.clone());
            let win = d.win;
            self.sync_bookmark(doc);
            self.sync_tabs(win);
            self.check_focus_mode()
        }
    }

    /// The page listens now; what was queued for it goes out.
    pub fn page_ready(&mut self, doc: u32) {
        let Some(d) = self.docs.get_mut(&doc) else { return };
        d.ready = true;
        let (pending, side) = (d.pending.take(), d.side);
        let settings = std::mem::take(&mut d.pending_settings).then_some(d.settings_tab);
        // Also covers a page that reloads, or a language change while it was loading.
        self.send(doc, "locale:updated", json!([self.language]));
        if side.is_some() {
            self.send(doc, "tabs:pane", json!([side]))
        }
        if let Some(path) = pending {
            self.open_in(doc, &path)
        }
        self.send_focus_mode(doc);
        self.navigation_changed(doc);
        if let Some(dedicated) = settings {
            self.send(doc, "settings:open", json!([dedicated]))
        }
    }

    /// Settings get a tab of their own, or the one that already has them.
    pub fn open_settings(&mut self) {
        let Some(win) = self.focused_window().or_else(|| self.wins.keys().next().copied()) else {
            return;
        };
        self.end_focus_mode(win);
        let open = self.wins[&win].tabs.iter().copied().find(|tab| self.settings_open(*tab));
        match open {
            Some(tab) => self.activate_tab(tab),
            None => {
                // First, so that no resize shows while the tab is there.
                self.grow_home(win);
                self.add_tab(win, None, true);
            }
        }
    }

    pub fn tab_command(&mut self, win: u32, command: &str) {
        let (Some(window), Some(doc)) = (self.window(win), self.wins.get(&win).map(|w| w.active))
        else {
            return;
        };
        let ready = self.docs.get(&doc).is_some_and(|d| d.ready);
        match command {
            "new-tab" => {
                self.add_tab(win, None, false);
                return;
            }
            "settings" => return self.open_settings(),
            "split" => return self.toggle_split(win, None),
            "minimize" => {
                let _ = window.minimize();
                return;
            }
            "close" => return self.close_window(win),
            "back" => self.navigate(doc, true),
            "forward" => self.navigate(doc, false),
            "sidebar" => self.send(doc, "sidebar:toggle", json!([])),
            "agent" => self.send(doc, "agent:toggle", json!([])),
            "open-folder" if ready => self.send(doc, "folder:pick-request", json!([])),
            "quick-open" if ready => self.send(doc, "recent:quick-open", json!([])),
            "theme" => self.toggle_theme(),
            "maximize" => {
                let _ = match window.is_maximized() {
                    Ok(true) => window.unmaximize(),
                    _ => window.maximize(),
                };
            }
            _ => return,
        }
        // A click on the bar took the keys; the document gets them back.
        self.focus_doc(doc)
    }

    /// Two documents side by side: the open one with `other`, or with a second view of itself.
    /// Side by side already, it ends that instead, unless `other` is a third tab.
    pub fn toggle_split(&mut self, win: u32, other: Option<u32>) {
        let Some(w) = self.wins.get(&win) else { return };
        let doc = w.active;
        if let &[left, right] = &w.shown()[..] {
            if other.is_none_or(|other| other == left || other == right) {
                let copy = self.docs.get(&right).is_some_and(|d| d.second_view)
                    && self.doc_path(right) == self.doc_path(left);
                if copy {
                    self.activate_tab(left)
                }
                self.unpair_tabs(win);
                if copy {
                    self.close_tab(right)
                } else if let Some(d) = self.docs.get_mut(&right) {
                    d.second_view = false
                }
                return;
            }
        }
        if let Some(other) = other.filter(|other| *other != doc) {
            return self.pair_tabs(doc, other);
        }
        let place = self.wins[&win].tabs.iter().position(|tab| *tab == doc).unwrap_or(0) + 1;
        let Some(path) = self.doc_path(doc).filter(|_| !self.settings_open(doc)) else { return };
        let copy = self.add_sleeping_tab(win, path, Some(place));
        if let Some(d) = self.docs.get_mut(&copy) {
            d.second_view = true
        }
        self.pair_tabs(doc, copy)
    }

    /// What Windows itself does with a selection, for the mouse: the keys go to the page.
    pub fn edit(&self, doc: u32, command: &str) {
        self.focus_doc(doc);
        if let Some(page) = self.webview(doc) {
            let event = json!({ "type": "keyDown", "key": "", "commands": [command] });
            windows_frame::devtools(&page, "Input.dispatchKeyEvent", event)
        }
    }

    /// The document a tab shows, or will once it is opened.
    pub fn doc_path(&self, doc: u32) -> Option<String> {
        let d = self.docs.get(&doc)?;
        d.path.clone().or_else(|| d.pending.clone())
    }

    /// A file from another program: in an empty tab, else in one of its own.
    pub fn open_external_file(&mut self, path: &str) {
        let path = links::resolve(path);
        let empty = |doc: &u32| self.doc_path(*doc).is_none();
        let doc = self
            .focused_doc()
            .filter(empty)
            .or_else(|| self.docs.keys().copied().find(empty));
        let doc = match doc {
            Some(doc) => {
                self.open_in(doc, &path);
                self.activate_tab(doc);
                doc
            }
            None => match self.focused_window().or_else(|| self.wins.keys().next().copied()) {
                Some(win) => self.add_tab(win, Some(path), false),
                None => self.create_window(Some(path)),
            },
        };
        self.bring_forward(self.docs[&doc].win)
    }

    /// Ctrl+Tab and Ctrl+Shift+Tab: the next or previous tab, wrapping around.
    pub fn switch_tab(&mut self, win: u32, step: i64) {
        let Some(w) = self.wins.get(&win).filter(|w| w.tabs.len() > 1) else { return };
        let at = w.tabs.iter().position(|tab| *tab == w.active).unwrap_or(0) as i64;
        self.activate_tab(w.tabs[(at + step).rem_euclid(w.tabs.len() as i64) as usize])
    }

    /// Ctrl+1 to 8 pick that tab; Ctrl+9 the last, as in browsers.
    pub fn go_to_tab(&mut self, win: u32, index: usize) {
        let Some(w) = self.wins.get(&win) else { return };
        let tab = if index == 8 { w.tabs.last() } else { w.tabs.get(index) };
        if let Some(tab) = tab.copied() {
            self.activate_tab(tab)
        }
    }

    pub fn reopen_closed(&mut self, doc: u32) {
        let Some(path) = self.closed.pop() else { return };
        let Some(d) = self.docs.get(&doc) else { return };
        // An empty tab takes it; otherwise it gets one of its own.
        if d.path.is_none() && d.pending.is_none() && d.ready {
            self.open_in(doc, &path)
        } else {
            self.add_tab(d.win, Some(path), false);
        }
    }

    pub fn toggle_fullscreen(&self, win: u32) {
        if let Some(window) = self.window(win) {
            let _ = window.set_fullscreen(!window.is_fullscreen().unwrap_or(false));
        }
    }

    pub fn bring_forward(&self, win: u32) {
        if let Some(window) = self.window(win).filter(|_| self.test.is_none()) {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}
