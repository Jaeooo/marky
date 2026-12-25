//! The application menu, which the tab bar's button opens and whose keys work everywhere, and
//! the menus of a right click: src/main/menu.ts and src/main/context-menu.ts on Windows.

use crate::{
    app::App,
    ipc::{Reply, Sender},
    links::{self, kind, Kind, Link},
    position::ZOOM_STEPS,
    stores::{is_highlight_color, HIGHLIGHT_COLORS},
    text::is_code,
    win_menu,
};
use serde_json::{json, Value};

type Run = Box<dyn FnOnce(&mut App) + Send>;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mark {
    None,
    Check(bool),
    Radio(bool),
}

pub enum Does {
    Run(Run),
    Open(Vec<Item>),
    Separator,
}

pub struct Item {
    pub label: String,
    /// As shown: "Ctrl+Shift+T".
    pub key: &'static str,
    /// Other keys that do the same.
    twins: &'static [&'static str],
    pub enabled: bool,
    visible: bool,
    pub mark: Mark,
    pub does: Does,
}

impl Item {
    fn new(label: String, does: Does) -> Self {
        let (key, twins) = ("", &[][..]);
        Item { label, key, twins, enabled: true, visible: true, mark: Mark::None, does }
    }
    fn key(self, key: &'static str) -> Self {
        Item { key, ..self }
    }
    fn on(self, enabled: bool) -> Self {
        Item { enabled, ..self }
    }
    fn mark(self, mark: Mark) -> Self {
        Item { mark, ..self }
    }
}

fn item(label: String, run: impl FnOnce(&mut App) + Send + 'static) -> Item {
    Item::new(label, Does::Run(Box::new(run)))
}
fn separator() -> Item {
    Item::new(String::new(), Does::Separator)
}

/// What shows: no separators at the ends or in a row, and no hidden items.
fn tidy(items: Vec<Item>) -> Vec<Item> {
    let mut shown: Vec<Item> = Vec::new();
    for mut item in items.into_iter().filter(|item| item.visible) {
        let split = |item: Option<&Item>| item.is_none_or(|i| matches!(i.does, Does::Separator));
        if matches!(item.does, Does::Separator) && split(shown.last()) {
            continue;
        }
        if let Does::Open(inner) = item.does {
            item.does = Does::Open(tidy(inner))
        }
        shown.push(item)
    }
    if shown.last().is_some_and(|item| matches!(item.does, Does::Separator)) {
        shown.pop();
    }
    shown
}

/// A menu as a line of text, for tests: "Copy, Print(off), --, View[Zoom in, …]".
fn outline(items: &[Item]) -> String {
    let words = items.iter().map(|item| {
        let mark = match item.mark {
            Mark::Check(true) | Mark::Radio(true) => "(on)",
            _ => "",
        };
        let off = if item.enabled { "" } else { "(off)" };
        match &item.does {
            Does::Separator => "--".into(),
            Does::Open(inner) => format!("{}{off}[{}]", item.label, outline(inner)),
            _ => format!("{}{mark}{off}", item.label),
        }
    });
    words.collect::<Vec<_>>().join(", ")
}

/// The enabled item that `wanted` is true for, submenus included.
fn find(items: Vec<Item>, wanted: &dyn Fn(&Item) -> bool) -> Option<Run> {
    for item in items {
        let hit = wanted(&item);
        match item.does {
            _ if !item.enabled => {}
            Does::Run(run) if hit => return Some(run),
            Does::Open(inner) => {
                if let Some(run) = find(inner, wanted) {
                    return Some(run);
                }
            }
            _ => {}
        }
    }
    None
}

/// What the menus ask about a document.
impl App {
    /// A document is open, and not behind the settings.
    pub fn can_find(&self, doc: u32) -> bool {
        self.path(doc).is_some() && !self.settings_open(doc)
    }
    fn is_pdf(&self, doc: u32) -> bool {
        self.can_find(doc) && self.path(doc).is_some_and(|path| kind(path) == Kind::Pdf)
    }
    fn is_ready(&self, doc: u32) -> bool {
        self.docs.get(&doc).is_some_and(|d| d.ready)
    }

    /// Shows a menu at a place in the window, or at the mouse.
    fn pop_up(
        &mut self,
        win: u32,
        items: Vec<Item>,
        at: Option<(f64, f64)>,
        then: impl FnOnce(&mut App) + Send + 'static,
    ) {
        let items = tidy(items);
        if self.noted("menu", &outline(&items)) {
            let wanted = self.test_answer();
            let run = find(items, &|item| !wanted.is_empty() && item.label == wanted);
            then(self);
            if let Some(run) = run {
                run(self)
            }
            return;
        }
        let Some(window) = self.window(win) else { return then(self) };
        win_menu::show(&window, self.dark, items, at, move |app, run| {
            then(app);
            if let Some(w) = app.wins.get(&win) {
                app.focus_doc(w.active)
            }
            if let Some(run) = run {
                run(app)
            }
        })
    }

    /// The application menu for a window's open document.
    fn app_menu(&self, win: u32) -> Vec<Item> {
        let t = |key: &str| self.t(key);
        let doc = self.wins.get(&win).map_or(0, |w| w.active);
        let send = move |channel: &'static str, args: Value| {
            move |app: &mut App| app.send(doc, channel, args)
        };
        // For a page that has begun to listen.
        let ask = move |channel: &'static str, args: Value| {
            move |app: &mut App| {
                if app.is_ready(doc) {
                    app.send(doc, channel, args)
                }
            }
        };
        // Not in the menu, or without a key in it, but their keys work.
        let hidden = |item: Item| Item { visible: false, ..item };
        let open = self.can_find(doc);
        let pdf = self.is_pdf(doc);
        let code = open && self.path(doc).is_some_and(is_code);
        let (back, forward) = match self.docs.get(&doc) {
            Some(d) if !self.settings_open(doc) => d.nav.state(),
            _ => (false, false),
        };
        let mut file = vec![
            item(t("settings.menu"), |app| app.open_settings()),
            hidden(item(t("settings.menu"), |app| app.open_settings()).key("Ctrl+,")),
            separator(),
            item(t("menu.newTab"), move |app| {
                app.add_tab(win, None, false);
            })
            .key("Ctrl+T"),
            item(t("menu.reopenClosed"), move |app| app.reopen_closed(doc)).key("Ctrl+Shift+T"),
            item(t("menu.nextTab"), move |app| app.switch_tab(win, 1)).key("Ctrl+Tab"),
            item(t("menu.previousTab"), move |app| app.switch_tab(win, -1)).key("Ctrl+Shift+Tab"),
        ];
        const NUMBERS: [&str; 9] = [
            "Ctrl+1", "Ctrl+2", "Ctrl+3", "Ctrl+4", "Ctrl+5", "Ctrl+6", "Ctrl+7", "Ctrl+8", "Ctrl+9",
        ];
        for (index, key) in NUMBERS.into_iter().enumerate() {
            file.push(hidden(item(String::new(), move |app| app.go_to_tab(win, index)).key(key)))
        }
        file.extend([
            item(t("menu.newWindow"), |app| {
                app.create_window(None);
            })
            .key("Ctrl+N"),
            item(t("menu.open"), move |app| app.open_file_dialog(doc)).key("Ctrl+O"),
            item(t("menu.addBookmark"), ask("bookmark:add-request", json!([]))).key("Ctrl+D"),
            item(t("menu.highlight"), ask("highlight:request", json!(["add"]))).key("Ctrl+Shift+H"),
            item(t("menu.openFolder"), ask("folder:pick-request", json!([]))),
            item(t("quickOpen.title"), ask("recent:quick-open", json!([]))).key("Ctrl+K"),
            separator(),
            item(t("output.print"), move |app| app.output(doc, false))
                .key("Ctrl+P")
                .on(self.can_output(doc, false)),
            item(t("output.exportPdf"), move |app| app.output(doc, true))
                .on(self.can_output(doc, true)),
            item(t("menu.documentInfo"), send("document:info-request", json!([])))
                .key("Ctrl+I")
                .on(open),
            separator(),
            item(t("menu.close"), move |app| app.close_or_home(doc)).key("Ctrl+W"),
            separator(),
            item(t("menu.exit"), |app| app.quit()),
        ]);
        let edit = |label: &str, key, command: &'static str| {
            item(t(label), move |app: &mut App| app.edit(doc, command)).key(key)
        };
        let edit = vec![
            edit("menu.cut", "Ctrl+X", "cut"),
            edit("menu.copy", "Ctrl+C", "copy"),
            edit("menu.paste", "Ctrl+V", "paste"),
            edit("menu.selectAll", "Ctrl+A", "selectAll"),
            item(t("context.copyRegion"), move |app| {
                // Esc has to reach the document.
                app.focus_doc(doc);
                app.send(doc, "pdf:copy-region", json!([]))
            })
            .on(pdf),
            separator(),
            item(t("search.title"), send("document:find", json!([]))).key("Ctrl+F").on(open),
        ];
        let theme = ["system", "light", "dark"].map(|mode| {
            item(t(&format!("menu.themeMode.{mode}")), move |app| app.set_theme(mode))
                .mark(Mark::Radio(self.settings["theme"] == mode))
        });
        let zoom = |label: &str, action: &str| item(t(label), send("document:zoom", json!([action])));
        let view = vec![
            item(t("navigation.back"), move |app| app.navigate(doc, true)).key("Ctrl+[").on(back),
            item(t("navigation.forward"), move |app| app.navigate(doc, false))
                .key("Ctrl+]")
                .on(forward),
            item(t("goToLine.menu"), send("document:go-to-line", json!([]))).key("Ctrl+G").on(code),
            separator(),
            item(t("menu.toggleSidebar"), send("sidebar:toggle", json!([]))).key("Ctrl+B"),
            item(t("menu.toggleAgent"), send("agent:toggle", json!([]))).key("Ctrl+E"),
            item(t("menu.split"), move |app| app.toggle_split(win, None)).key("Ctrl+\\"),
            item(t("menu.toggleTheme"), |app| app.toggle_theme()).key("Ctrl+Shift+L"),
            Item::new(t("menu.theme"), Does::Open(theme.into())),
            separator(),
            zoom("viewer.zoomReset", "reset").key("Ctrl+0"),
            // Plus needs Shift on most keyboards, so Ctrl+= and the number pad's zoom in too.
            Item { twins: &["Ctrl+=", "Ctrl+Num+"], ..zoom("viewer.zoomIn", "in").key("Ctrl++") },
            zoom("viewer.zoomOut", "out").key("Ctrl+-"),
            item(t("menu.rotatePdf"), send("pdf:rotate", json!([90]))).key("Ctrl+Shift+R").on(pdf),
            separator(),
            item(t("menu.focusMode"), move |app| app.toggle_focus_mode(win))
                .key("Ctrl+Shift+F")
                .on(open)
                .mark(Mark::Check(self.in_focus_mode(win))),
            item(t("menu.fullscreen"), move |app| app.toggle_fullscreen(win)).key("F11"),
        ];
        let window = vec![
            item(t("menu.minimize"), move |app| app.tab_command(win, "minimize")),
            // Windows' own key, shown here for reference.
            item(t("menu.closeWindow"), move |app| app.close_window(win)).key("Alt+F4"),
        ];
        let help = vec![item(t("menu.checkForUpdates"), |app| app.check_for_updates(true))];
        [("file", file), ("edit", edit), ("view", view), ("window", window), ("help", help)]
            .map(|(name, items)| Item::new(t(&format!("menu.{name}")), Does::Open(items)))
            .into()
    }

    /// A key that the page did not use itself: src/tauri/keys.ts.
    fn menu_key(&mut self, win: u32, key: &str) {
        // The page does these with its own selection; in the menu they are for the mouse.
        if ["Ctrl+X", "Ctrl+C", "Ctrl+V", "Ctrl+A"].contains(&key) {
            return;
        }
        let menu = self.app_menu(win);
        if let Some(run) = find(menu, &|item| item.key == key || item.twins.contains(&key)) {
            run(self)
        }
    }

    fn recent_menu(&mut self, win: u32, doc: u32, path: &str) {
        let entry = self.recent.list().into_iter().find(|entry| entry["path"] == path);
        let Some(pinned) = entry.map(|entry| entry["pinned"] == true) else { return };
        let t = |key: &str| self.t(key);
        let owned = || path.to_owned();
        let (open, pin, remove) = (owned(), owned(), owned());
        let mut items = vec![
            item(t("context.open"), move |app| app.open_in(doc, &open)),
            item(t(if pinned { "context.unpinRecent" } else { "context.pinRecent" }), move |app| {
                app.pin_recent(&pin, !pinned)
            }),
            separator(),
        ];
        items.extend(self.file_items(path));
        items.extend([
            separator(),
            item(t("context.removeRecent"), move |app| app.remove_recent(&remove)),
        ]);
        self.pop_up(win, items, None, |_| ())
    }

    fn file_items(&self, path: &str) -> [Item; 2] {
        let (shown, copied) = (path.to_owned(), path.to_owned());
        [
            item(self.t("context.showInFolder"), move |app| app.show_in_folder(&shown)),
            item(self.t("context.copyPath"), move |app| app.copy_text(&copied)),
        ]
    }

    fn tab_menu(&mut self, win: u32, doc: u32) {
        let w = &self.wins[&win];
        let (active, paired) = (w.active, w.shown().len() == 2 && w.shown().contains(&doc));
        let can_split = [doc, active]
            .iter()
            .all(|one| self.doc_path(*one).is_some() && !self.settings_open(*one));
        let split = match (paired, doc == active) {
            (true, _) => "tabs.unsplit",
            (false, true) => "menu.split",
            (false, false) => "tabs.splitWith",
        };
        let items = vec![
            item(self.t(split), move |app| app.toggle_split(win, Some(doc))).on(paired || can_split),
            separator(),
            item(self.t("tabs.close"), move |app| app.close_or_home(doc)),
        ];
        self.pop_up(win, items, None, |_| ())
    }

    /// Where a link of the open document leads: its address, and what opens it.
    fn menu_link(&self, doc: u32, path: &str, href: &str) -> Option<(String, Option<Run>)> {
        let absolute = url::Url::from_file_path(path).ok()?.join(href).ok()?;
        match links::resolve_link(path, href)? {
            Link::External(url) => {
                let opened = url.clone();
                Some((url, Some(Box::new(move |app: &mut App| app.open_external(&opened)))))
            }
            Link::Document { path, hash } => {
                let mut bare = absolute.clone();
                bare.set_fragment(None);
                // An Office file or e-book shows a page made from it, with a path of its own.
                let here = self.docs.get(&doc).and_then(|d| d.page.as_deref()) == Some(bare.as_str());
                let run: Run = match hash {
                    Some(hash) if here => {
                        Box::new(move |app| app.send(doc, "page:follow", json!([hash])))
                    }
                    hash => Box::new(move |app| app.open(doc, path, hash, None, |_| ())),
                };
                Some((absolute.into(), Some(run)))
            }
            Link::Unsupported => Some((absolute.into(), None)),
        }
    }

    fn document_menu(&mut self, win: u32, doc: u32, request: &Value) {
        let Some(selected) = request["selectionText"].as_str().map(str::to_owned) else { return };
        let Some(path) = self.path(doc).map(str::to_owned) else { return };
        if self.settings_open(doc) {
            return;
        }
        let t = |key: &str| self.t(key);
        let send = move |channel: &'static str, args: Value| {
            move |app: &mut App| app.send(doc, channel, args)
        };
        let copy = |text: String| move |app: &mut App| app.copy_text(&text);
        let kind = kind(&path);
        // Pictures, films and songs keep no place, and do not go to paper.
        let is_document = !matches!(kind, Kind::Image | Kind::AudioVideo);
        let pdf = kind == Kind::Pdf && request["pdfSpread"].is_boolean();
        let page = request["pdfPage"].as_u64();
        let mut items = Vec::new();

        let clean = request["cleanText"].as_str().filter(|text| !text.is_empty());
        if !selected.is_empty() {
            let first = self.settings["pdfCleanCopy"] == true;
            let plain = clean.filter(|_| first).unwrap_or(&selected).to_owned();
            items.push(item(t("context.copy"), copy(plain)).key("Ctrl+C"));
            if let Some(clean) = clean.filter(|clean| *clean != selected.trim()) {
                items.push(if first {
                    item(t("context.copyLines"), copy(selected.clone()))
                } else {
                    item(t("context.copyParagraphs"), copy(clean.to_owned()))
                })
            }
            let quote = crate::stores::cut(selected.trim(), AGENT_QUOTE_LIMIT);
            items.push(item(t("context.ask"), send("agent:subject", json!([{ "text": quote }]))))
        } else if let (true, Some(page)) = (pdf && is_document, page) {
            let label = self.page_labels.get(&path).and_then(|names| names.get(page as usize - 1));
            let name = match label.filter(|label| !label.is_empty()) {
                Some(label) if *label != page.to_string() => format!("{label} ({page})"),
                _ => page.to_string(),
            };
            // In a menu, a single & would mark the next letter instead of showing.
            let name = name.replace('&', "&&");
            let label = crate::i18n::t(self.language, "context.askPage", &[("page", &name)]);
            items.push(item(label, send("agent:subject", json!([{ "page": page }]))))
        }
        if pdf {
            items.push(item(t("context.copyRegion"), send("pdf:copy-region", json!([]))))
        }
        let highlight = &request["highlight"];
        if is_document && is_highlight_color(&highlight["color"]) {
            let (add, remove) = (highlight["canAdd"] == true, highlight["canRemove"] == true);
            if add {
                items.push(item(t("context.highlight"), send("highlight:request", json!(["add"]))))
            }
            if add || remove {
                let colors = HIGHLIGHT_COLORS.map(|color| {
                    item(
                        t(&format!("viewer.highlightColors.{color}")),
                        send("highlight:request", json!(["color", color])),
                    )
                    .mark(Mark::Radio(highlight["color"] == color))
                });
                items.push(Item::new(t("context.highlightColor"), Does::Open(colors.into())))
            }
            if remove {
                let run = send("highlight:request", json!(["remove"]));
                items.push(item(t("context.removeHighlight"), run))
            }
        }
        let table = &request["table"];
        if let (Some(html), Some(text)) = (table["html"].as_str(), table["text"].as_str()) {
            let (html, text) = (html.to_owned(), text.to_owned());
            items.push(item(t("context.copyTable"), move |app| app.copy_html(&html, &text)))
        }
        items.push(
            item(t("context.selectAll"), move |app| {
                let framed = app.docs.get(&doc).is_some_and(|d| d.page.is_some());
                let channel = if framed { "page:select-all" } else { "document:select-all" };
                app.send(doc, channel, json!([]))
            })
            .key("Ctrl+A"),
        );
        items.push(separator());
        if is_document {
            let here = self.bookmark_here(doc, page);
            let label = if here { "viewer.removeBookmark" } else { "viewer.addBookmarkHere" };
            let args = page.map_or(json!([]), |page| json!([page]));
            items.push(item(t(label), send("bookmark:add-request", args)).key("Ctrl+D"));
            items.push(separator())
        }

        // How the document is shown: one submenu.
        let mut shown = Vec::new();
        if pdf {
            items.push(item(t("context.zoomArea"), send("pdf:zoom-area", json!(["here"]))));
            if request["pdfZoomed"] == true {
                let run = send("pdf:zoom-area", json!(["back"]));
                items.push(item(t("context.zoomAreaBack"), run).key("Esc"))
            }
            items.push(separator());
            let continuous = request["pdfContinuous"] != false;
            let spread = request["pdfSpread"] == true;
            shown.extend([
                item(t("context.continuous"), send("pdf:continuous", json!([!continuous])))
                    .mark(Mark::Check(continuous)),
                item(t("context.twoPages"), send("pdf:spread", json!([!spread])))
                    .mark(Mark::Check(spread)),
                separator(),
                item(t("context.rotateRight"), send("pdf:rotate", json!([90]))).key("Ctrl+Shift+R"),
                item(t("context.rotateLeft"), send("pdf:rotate", json!([270]))),
                separator(),
            ])
        }
        let folds = &request["folds"];
        if let (Some(fold), Some(unfold)) = (folds["canFold"].as_bool(), folds["canUnfold"].as_bool())
        {
            shown.extend([
                item(t("context.foldAll"), send("sections:fold-all", json!([true]))).on(fold),
                item(t("context.unfoldAll"), send("sections:fold-all", json!([false]))).on(unfold),
                separator(),
            ])
        }
        let href = request["href"].as_str().filter(|href| !href.is_empty());
        if let Some((url, open)) = href.and_then(|href| self.menu_link(doc, &path, href)) {
            let can_open = open.is_some();
            let open = item(t("context.openLink"), move |app| {
                if let Some(open) = open {
                    open(app)
                }
            });
            items.extend([
                open.on(can_open),
                item(t("context.copyLink"), copy(url)),
                separator(),
            ])
        }
        items.extend(self.file_items(&path));
        let run = send("document:info-request", json!([]));
        items.push(item(t("menu.documentInfo"), run).key("Ctrl+I"));
        items.push(separator());

        let view = self.docs.get(&doc).and_then(|d| d.view.clone()).unwrap_or_default();
        let now = view["zoom"].as_f64().unwrap_or(1.);
        let zoom = |label: &str, action: &str| item(t(label), send("document:zoom", json!([action])));
        let last = ZOOM_STEPS[ZOOM_STEPS.len() - 1];
        shown.extend([
            zoom("viewer.zoomIn", "in").key("Ctrl++").on(now < last),
            zoom("viewer.zoomOut", "out").key("Ctrl+-").on(now > ZOOM_STEPS[0]),
            zoom("viewer.zoomReset", "reset")
                .key("Ctrl+0")
                .on(Some(now) != self.settings["defaultZoom"].as_f64()),
            separator(),
            item(t("menu.focusMode"), move |app| app.toggle_focus_mode(win))
                .key("Ctrl+Shift+F")
                .mark(Mark::Check(self.in_focus_mode(win))),
        ]);
        if kind != Kind::Pdf && view["hasHeadings"] == true {
            shown.push(
                item(t("context.tableOfContents"), send("sidebar:toggle", json!([])))
                    .key("Ctrl+B")
                    .mark(Mark::Check(view["sidebarOpen"] == true)),
            )
        }
        items.push(Item::new(t("menu.view"), Does::Open(shown)));
        if is_document {
            let on = self.can_output(doc, false);
            items.push(separator());
            let print = item(t("output.print"), move |app| app.output(doc, false));
            items.push(print.key("Ctrl+P").on(on));
            // A PDF needs no export.
            if !pdf {
                items.push(item(t("output.exportPdf"), move |app| app.output(doc, true)).on(on))
            }
        }
        items.extend([
            separator(),
            item(t("context.closeDocument"), move |app| app.close_or_home(doc)).key("Ctrl+W"),
        ]);
        self.pop_up(win, items, None, |_| ())
    }

    pub fn handle_menus(
        &mut self,
        from: Sender,
        channel: &str,
        args: &[Value],
        reply: Reply,
    ) -> Option<Reply> {
        let null = Value::Null;
        let arg = |index: usize| args.get(index).unwrap_or(&null);
        match (from, channel) {
            (Sender::Doc(doc), "menu:key") => {
                if let (Some(d), Some(key)) = (self.docs.get(&doc), arg(0).as_str()) {
                    self.menu_key(d.win, key)
                }
            }
            (Sender::Bar(win), "menu:key") => {
                if let Some(key) = arg(0).as_str() {
                    self.menu_key(win, key)
                }
            }
            (Sender::Doc(doc), "context-menu:show") => {
                let Some(win) = self.docs.get(&doc).map(|d| d.win) else { return None };
                match (arg(0)["type"].as_str(), arg(0)["path"].as_str()) {
                    (Some("document"), _) => self.document_menu(win, doc, arg(0)),
                    (Some("recent"), Some(path)) => self.recent_menu(win, doc, path),
                    _ => {}
                }
            }
            (Sender::Bar(win), "tabs:context") => {
                if let Some(doc) = self.tab_by_id(win, arg(0)) {
                    self.tab_menu(win, doc)
                }
            }
            (Sender::Bar(win), "tabs:menu") => {
                if let (Some(x), Some(y)) = (arg(0).as_f64(), arg(1).as_f64()) {
                    self.hold_focus_mode(win, crate::focus_mode::MENU, true);
                    let menu = self.app_menu(win);
                    self.pop_up(win, menu, Some((x, y)), move |app| {
                        app.hold_focus_mode(win, crate::focus_mode::MENU, false)
                    })
                }
            }
            _ => return Some(reply),
        }
        None
    }
}

/// The longest quotation a question takes: src/shared/agent.ts.
pub const AGENT_QUOTE_LIMIT: usize = 8000;

#[cfg(test)]
mod tests {
    use super::*;

    fn named(label: &str) -> Item {
        item(label.into(), |_| ())
    }

    #[test]
    fn a_menu_has_no_stray_separators() {
        let inner = Item::new("More".into(), Does::Open(vec![separator(), named("x"), separator()]));
        let hidden = Item { visible: false, ..named("no") };
        let items = vec![
            separator(),
            named("a").on(false),
            separator(),
            hidden,
            separator(),
            inner,
            named("b").mark(Mark::Check(true)),
            separator(),
        ];
        assert_eq!(outline(&tidy(items)), "a(off), --, More[x], b(on)")
    }

    #[test]
    fn a_key_finds_its_item_unless_it_is_off() {
        let menu = |on| {
            let zoom = Item { twins: &["Ctrl+="], ..named("in").key("Ctrl++") };
            vec![Item::new("View".into(), Does::Open(vec![named("no"), zoom.on(on)]))]
        };
        let by = |key: &'static str| move |item: &Item| item.key == key || item.twins.contains(&key);
        assert!(find(menu(true), &by("Ctrl++")).is_some());
        assert!(find(menu(true), &by("Ctrl+=")).is_some());
        assert!(find(menu(true), &by("Ctrl+Q")).is_none());
        assert!(find(menu(false), &by("Ctrl++")).is_none())
    }
}
