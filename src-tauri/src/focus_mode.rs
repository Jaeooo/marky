//! Focus mode of a window: src/main/focus-mode.ts and window-edge.ts. Each document hides its
//! own bars and panels, and shows them over itself while the mouse is at the edge. The
//! documents also cover the tab bar, which is another page: a document draws the change first,
//! then it moves (`Cover` in tabs.rs).

use crate::{
    app::{after, App},
    ipc::{Reply, Sender},
    tabs::{Cover, TAB_BAR_HEIGHT},
};
use serde_json::{json, Value};
use std::collections::HashSet;

const TICK_MS: u64 = 80;
/// Longest wait for the documents to draw a change.
const DRAWN_MS: u64 = 400;
/// By then the documents cover the tab bar on screen too.
const COVERED_MS: u64 = 80;
/// The document's toolbar and the bar of a PDF or a picture.
const DOCUMENT_BARS: f64 = 74.;
/// The tab bar's menu, among the holders; the others are documents' ids.
pub const MENU: u32 = 0;

/// What the mouse at a window edge has brought back over the document.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Show {
    Nothing,
    Bars,
    Sidebar,
}

pub struct Focus {
    pub show: Show,
    watch: EdgeWatcher,
    /// What keeps things as they are: a document with a pressed button or a field in use, a menu.
    holders: HashSet<u32>,
    /// How far the sidebar reaches into the window.
    sidebar: f64,
    /// Documents that still have to draw the last change; none once it is done.
    waiting: Option<HashSet<u32>>,
    /// Tells this focus mode from a later one.
    number: u32,
}

/// The mouse is this close to an edge. It may be past it, on the window's own border.
const EDGE: f64 = 5.;
const BORDER: f64 = 8.;
/// The mouse may leave what shows by this much before it hides.
const SLACK: f64 = 24.;
/// Looks in a row before something shows, or hides.
const SHOW_AFTER: u32 = 2;
const HIDE_AFTER: u32 = 4;

/// Decides what the mouse at a window's edges brings up.
#[derive(Default)]
struct EdgeWatcher {
    shown: Option<Show>,
    looks: u32,
    /// Where the mouse was when this began does not count: it has to come to the edge.
    armed: bool,
}

impl EdgeWatcher {
    /// One look at the mouse: its place in the window (none while the window is not in front),
    /// the window's size, and how far the bars and the sidebar reach into it.
    fn look(&mut self, mouse: Option<(f64, f64)>, size: (f64, f64), bars: f64, sidebar: f64) -> Show {
        let shown = self.shown.unwrap_or(Show::Nothing);
        let within = |v: f64, most: f64| v >= -BORDER && v < most + BORDER;
        let mouse = mouse.filter(|(x, y)| within(*x, size.0) && within(*y, size.1));
        let edge = match mouse {
            Some((_, y)) if y < EDGE => Show::Bars,
            Some((x, _)) if x < EDGE => Show::Sidebar,
            _ => Show::Nothing,
        };
        self.armed |= edge == Show::Nothing;
        let over = mouse.is_some_and(|(x, y)| match shown {
            Show::Bars => y < bars + SLACK,
            Show::Sidebar => x < sidebar + SLACK,
            Show::Nothing => false,
        });
        let next = if edge == Show::Nothing && over { shown } else { edge };
        if next == shown || !self.armed {
            self.looks = 0
        } else {
            self.looks += 1;
            if self.looks >= if next == Show::Nothing { HIDE_AFTER } else { SHOW_AFTER } {
                self.looks = 0;
                self.shown = Some(next)
            }
        }
        self.shown.unwrap_or(Show::Nothing)
    }
}

impl App {
    pub fn in_focus_mode(&self, win: u32) -> bool {
        self.wins.get(&win).is_some_and(|w| w.focus.is_some())
    }

    /// A document is open or on its way.
    fn has_document(&self, doc: u32) -> bool {
        self.docs.get(&doc).is_some_and(|d| d.path.is_some() || d.pending.is_some() || d.nav.loading())
            && !self.settings_open(doc)
    }

    fn focus_state(&self, win: u32, doc: u32) -> Value {
        let Some(w) = self.wins.get(&win) else { return Value::Null };
        let show = w.focus.as_ref().map_or(Show::Nothing, |focus| focus.show);
        // Side by side, the window's left edge is the left document's.
        let hidden = show == Show::Sidebar && w.shown().get(1) == Some(&doc);
        let show = match show {
            Show::Bars => json!("bars"),
            Show::Sidebar if !hidden => json!("sidebar"),
            _ => Value::Null,
        };
        json!({ "on": w.focus.is_some(), "show": show })
    }

    /// The height a window's documents are to have.
    fn document_height(&self, win: u32) -> f64 {
        let bar = if self.in_focus_mode(win) { 0. } else { TAB_BAR_HEIGHT };
        self.content_size(win).1 - bar
    }

    fn focus_changed(&mut self, win: u32) {
        if let Some(w) = self.wins.get(&win) {
            self.send_bar(win, "tabs:panel-edges", json!([self.bar_edges(w), null]))
        }
    }

    fn cover_tab_bar(&mut self, win: u32, cover: Option<Cover>) {
        let Some(w) = self.wins.get_mut(&win) else { return };
        if w.cover != cover {
            w.cover = cover;
            self.layout_tabs(win)
        }
    }

    fn update_focus(&mut self, win: u32, began: bool) {
        let Some(w) = self.wins.get_mut(&win) else { return };
        w.turn += 1;
        let (turn, active, tabs, shown) = (w.turn, w.active, w.tabs.clone(), w.shown());
        let show = w.focus.as_ref().map(|focus| focus.show);
        let height = self.document_height(win);
        for doc in tabs {
            let mut state = self.focus_state(win, doc);
            state["hint"] = (began && doc == active).into();
            self.send(doc, "focus:updated", json!([state, height, turn]))
        }
        if show.is_none() {
            self.cover_tab_bar(win, None)
        } else if began {
            self.cover_tab_bar(win, Some(Cover::Tall))
        }
        // The tab bar draws its row without panels while it is still covered.
        if matches!(show, None | Some(Show::Bars)) {
            self.focus_changed(win)
        }
        if let Some(focus) = self.wins.get_mut(&win).and_then(|w| w.focus.as_mut()) {
            focus.waiting = Some(shown.into_iter().collect());
            after(DRAWN_MS, move |app| app.focus_drawn(win, turn, None))
        }
    }

    /// A document has drawn change number `turn`; without one, the time to wait for it is over.
    fn focus_drawn(&mut self, win: u32, turn: u64, doc: Option<u32>) {
        let Some(w) = self.wins.get_mut(&win).filter(|w| w.turn == turn) else { return };
        let Some(focus) = &mut w.focus else { return };
        let Some(waiting) = &mut focus.waiting else { return };
        if let Some(doc) = doc {
            waiting.remove(&doc);
            if !waiting.is_empty() {
                return;
            }
        }
        focus.waiting = None;
        let bars = focus.show == Show::Bars;
        self.cover_tab_bar(win, Some(if bars { Cover::Under } else { Cover::Over }));
        if !bars {
            // And with its panels again once it is covered again.
            after(COVERED_MS, move |app| {
                if app.wins.get(&win).is_some_and(|w| w.turn == turn) {
                    app.focus_changed(win)
                }
            })
        }
    }

    /// The mouse in a window, or none while the window is not in front. It is looked at from
    /// here: the tab bar, a strip that drags the window and its border hide it from a page.
    pub fn mouse_in(&self, win: u32) -> Option<(f64, f64)> {
        if let Some(folder) = &self.test {
            let text = std::fs::read_to_string(folder.join("mouse.txt")).ok()?;
            let (x, y) = text.trim().split_once(' ')?;
            return Some((x.parse().ok()?, y.parse().ok()?));
        }
        let window = self.window(win).filter(crate::windows_frame::in_front)?;
        let (at, scale) = (window.inner_position().ok()?, window.scale_factor().ok()?);
        let mouse = self.tauri.cursor_position().ok()?;
        Some(((mouse.x - at.x as f64) / scale, (mouse.y - at.y as f64) / scale))
    }

    fn look_at_mouse(&mut self, win: u32, number: u32) {
        let Some(w) = self.wins.get(&win) else { return };
        if w.focus.as_ref().is_none_or(|focus| focus.number != number) {
            return;
        }
        after(TICK_MS, move |app| app.look_at_mouse(win, number));
        let shown = w.shown();
        let (mouse, size) = (self.mouse_in(win), self.content_size(win));
        let Some(focus) = self.wins.get_mut(&win).and_then(|w| w.focus.as_mut()) else { return };
        if focus.holders.contains(&MENU) || shown.iter().any(|doc| focus.holders.contains(doc)) {
            return;
        }
        let show = focus.watch.look(mouse, size, TAB_BAR_HEIGHT + DOCUMENT_BARS, focus.sidebar);
        if show != focus.show {
            focus.show = show;
            self.update_focus(win, false)
        }
    }

    pub fn end_focus_mode(&mut self, win: u32) {
        if self.wins.get_mut(&win).is_some_and(|w| w.focus.take().is_some()) {
            self.update_focus(win, false)
        }
    }

    pub fn toggle_focus_mode(&mut self, win: u32) {
        if self.in_focus_mode(win) {
            return self.end_focus_mode(win);
        }
        if !self.wins.get(&win).is_some_and(|w| self.has_document(w.active)) {
            return;
        }
        let number = self.next_id();
        let focus = Focus {
            show: Show::Nothing,
            watch: EdgeWatcher::default(),
            holders: HashSet::new(),
            sidebar: 0.,
            waiting: None,
            number,
        };
        if let Some(w) = self.wins.get_mut(&win) {
            w.focus = Some(focus)
        }
        after(TICK_MS, move |app| app.look_at_mouse(win, number));
        self.update_focus(win, true)
    }

    /// Focus mode ends where there is no document to read: the home screen and the settings.
    pub fn check_focus_mode(&mut self) {
        let over = |w: &crate::tabs::Win| w.focus.is_some() && !self.has_document(w.active);
        let ended: Vec<_> = self.wins.iter().filter(|(_, w)| over(w)).map(|(id, _)| *id).collect();
        for win in ended {
            self.end_focus_mode(win)
        }
    }

    /// A document that has just loaded: the window it is in may be in focus mode.
    pub fn send_focus_mode(&self, doc: u32) {
        let Some(win) = self.docs.get(&doc).map(|d| d.win) else { return };
        if self.in_focus_mode(win) {
            let args = json!([self.focus_state(win, doc), self.document_height(win), 0]);
            self.send(doc, "focus:updated", args)
        }
    }

    /// `holder` keeps what shows as it is, or no longer does.
    pub fn hold_focus_mode(&mut self, win: u32, holder: u32, hold: bool) {
        if let Some(focus) = self.wins.get_mut(&win).and_then(|w| w.focus.as_mut()) {
            if hold {
                focus.holders.insert(holder);
            } else {
                focus.holders.remove(&holder);
            }
        }
    }

    pub fn handle_focus(&mut self, from: Sender, channel: &str, args: &[Value], reply: Reply) -> Option<Reply> {
        let Sender::Doc(doc) = from else { return Some(reply) };
        let win = self.docs.get(&doc).map_or(0, |d| d.win);
        let arg = args.first().unwrap_or(&Value::Null);
        match channel {
            "focus:drawn" => {
                if let Some(turn) = arg.as_u64() {
                    self.focus_drawn(win, turn, Some(doc))
                }
            }
            "focus:end" => self.end_focus_mode(win),
            "focus:hold" => {
                if let Some(hold) = arg.as_bool() {
                    self.hold_focus_mode(win, doc, hold)
                }
            }
            "focus:sidebar" => {
                let shows = self.focus_state(win, doc)["show"] == "sidebar";
                let focus = self.wins.get_mut(&win).and_then(|w| w.focus.as_mut());
                if let (Some(focus), Some(width), true) = (focus, arg.as_f64(), shows) {
                    focus.sidebar = width
                }
            }
            _ => return Some(reply),
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_edges_bring_bars_and_sidebar_up_and_leaving_hides_them() {
        let mut watch = EdgeWatcher::default();
        let mut look = |x: f64, y: f64| watch.look(Some((x, y)), (1000., 800.), 114., 240.);
        // It began at the top, which does not count.
        for _ in 0..5 {
            assert_eq!(look(500., 0.), Show::Nothing)
        }
        look(500., 400.);
        assert_eq!(look(500., 2.), Show::Nothing);
        assert_eq!(look(500., 2.), Show::Bars);
        for _ in 0..6 {
            assert_eq!(look(500., 120.), Show::Bars)
        }
        for _ in 0..3 {
            assert_eq!(look(500., 400.), Show::Bars)
        }
        assert_eq!(look(500., 400.), Show::Nothing);
        look(-3., 400.);
        assert_eq!(look(-3., 400.), Show::Sidebar);
        // Far outside is not at the edge.
        for _ in 0..4 {
            look(-300., 400.);
        }
        assert_eq!(look(-300., 400.), Show::Nothing)
    }
}
