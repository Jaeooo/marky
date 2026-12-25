//! What Electron's `ipcMain` was: named messages from Muni's own pages, their replies, and
//! messages to them. Everything a page is sent goes through one channel, so replies and
//! events arrive in the order they were sent, file contents included.

use crate::app::{post, App};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use tauri::{
    ipc::{Channel, InvokeBody, InvokeResponseBody, Request},
    Webview,
};

/// Who sent a message: a document's page, a window's tab bar or an output.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Sender {
    Doc(u32),
    Bar(u32),
    /// The page that lays a document out for paper.
    Output(u32),
}

pub fn sender(label: &str) -> Option<Sender> {
    let (kind, id) = label.split_once('-')?;
    let id = id.parse().ok()?;
    match kind {
        "doc" => Some(Sender::Doc(id)),
        "bar" => Some(Sender::Bar(id)),
        "out" => Some(Sender::Output(id)),
        _ => None,
    }
}

/// A message, and the file contents that `$bytes` in it stand for.
struct Call {
    channel: String,
    args: Vec<Value>,
    reply: Option<u64>,
    parts: Vec<Vec<u8>>,
}

/// A message as the page's writeFrame makes it (src/tauri/electron.ts), or as plain JSON.
fn read_message(body: &InvokeBody) -> Option<(u64, Call)> {
    let (mut head, parts) = match body {
        InvokeBody::Json(message) => (message.clone(), Vec::new()),
        InvokeBody::Raw(frame) => {
            let number = |at: usize| Some(u32::from_le_bytes(frame.get(at..at + 4)?.try_into().ok()?));
            let head = 8 + number(0)? as usize;
            let mut at = head + number(4)? as usize;
            let sizes: Vec<usize> = serde_json::from_slice(frame.get(head..at)?).ok()?;
            let parts = sizes.into_iter().map(|size| {
                at += size;
                Some(frame.get(at - size..at)?.to_vec())
            });
            let parts = parts.collect::<Option<_>>()?;
            (serde_json::from_slice(frame.get(8..head)?).ok()?, parts)
        }
    };
    let Value::Array(args) = head["args"].take() else { return None };
    let channel = head["channel"].as_str()?.to_owned();
    Some((head["seq"].as_u64()?, Call { channel, args, reply: head["reply"].as_u64(), parts }))
}

/// A page that listens. Its messages carry numbers, as requests may overtake each other.
pub struct Page {
    out: Channel<InvokeResponseBody>,
    next: u64,
    early: BTreeMap<u64, Call>,
}

#[tauri::command]
pub fn connect(webview: Webview, channel: Channel<InvokeResponseBody>) {
    let label = webview.label().to_owned();
    post(move |app| {
        app.pages.insert(label, Page { out: channel, next: 0, early: BTreeMap::new() });
    })
}

#[tauri::command]
pub fn ipc(webview: Webview, request: Request<'_>) {
    let Some((seq, call)) = read_message(request.body()) else { return };
    let label = webview.label().to_owned();
    post(move |app| {
        let Some(from) = sender(&label) else { return };
        let Some(page) = app.pages.get_mut(&label) else { return };
        page.early.insert(seq, call);
        while let Some(call) = app.pages.get_mut(&label).and_then(|page| {
            let call = page.early.remove(&page.next)?;
            page.next += 1;
            Some(call)
        }) {
            let reply = Reply(call.reply.map(|id| (label.clone(), id)));
            app.handle(from, &call.channel, &call.args, reply, call.parts)
        }
    })
}

/// The answer an `invoke` waits for; nothing for a message that expects none.
#[must_use]
pub struct Reply(Option<(String, u64)>);

impl Reply {
    pub fn ok(self, app: &App, value: Value) {
        self.ok_with(app, value, &[])
    }
    /// With file contents, which `bytes(0)` and so on stand for in the value.
    pub fn ok_with(self, app: &App, value: Value, parts: &[Vec<u8>]) {
        if let Some((label, id)) = self.0 {
            app.deliver(&label, json!({ "reply": id, "value": value }), parts)
        }
    }
    /// `undefined`, which a page can tell from `null`.
    pub fn done(self, app: &App) {
        if let Some((label, id)) = self.0 {
            app.deliver(&label, json!({ "reply": id }), &[])
        }
    }
    pub fn error(self, app: &App, message: &str) {
        if let Some((label, id)) = self.0 {
            app.deliver(&label, json!({ "reply": id, "error": message }), &[])
        }
    }
}

/// Stands in a message for the bytes at this place in its list.
pub fn bytes(index: usize) -> Value {
    json!({ "$bytes": index })
}

impl App {
    fn deliver(&self, label: &str, message: Value, parts: &[Vec<u8>]) {
        // A page that is not there yet misses messages, as it did in Electron.
        let Some(page) = self.pages.get(label) else { return };
        let body = if parts.is_empty() {
            InvokeResponseBody::Json(message.to_string())
        } else {
            let mut message = message;
            message["sizes"] = parts.iter().map(Vec::len).collect::<Vec<_>>().into();
            let head = message.to_string();
            let size = 4 + head.len() + parts.iter().map(Vec::len).sum::<usize>();
            let mut frame = Vec::with_capacity(size);
            frame.extend((head.len() as u32).to_le_bytes());
            frame.extend(head.as_bytes());
            for part in parts {
                frame.extend(part)
            }
            InvokeResponseBody::Raw(frame)
        };
        let _ = page.out.send(body);
    }

    /// Send a document's page a message; `args` is a list.
    pub fn send(&self, doc: u32, channel: &str, args: Value) {
        self.send_with(doc, channel, args, &[])
    }
    /// The same with file contents, which `bytes(0)` and so on stand for in `args`.
    pub fn send_with(&self, doc: u32, channel: &str, args: Value, parts: &[Vec<u8>]) {
        self.deliver(&format!("doc-{doc}"), json!({ "channel": channel, "args": args }), parts)
    }
    pub fn send_bar(&self, win: u32, channel: &str, args: Value) {
        self.deliver(&format!("bar-{win}"), json!({ "channel": channel, "args": args }), &[])
    }
    /// To every document and tab bar.
    pub fn broadcast(&self, channel: &str, args: Value) {
        for label in self.pages.keys() {
            self.deliver(label, json!({ "channel": channel, "args": args }), &[])
        }
    }

    fn handle(
        &mut self,
        from: Sender,
        channel: &str,
        args: &[Value],
        reply: Reply,
        parts: Vec<Vec<u8>>,
    ) {
        let null = Value::Null;
        let arg = |index: usize| args.get(index).unwrap_or(&null);
        match (from, channel) {
            (from, "theme:painted") => self.theme_painted(from),
            (_, "theme:get") => reply.ok(self, self.theme_state()),
            (_, "theme:toggle") => {
                self.toggle_theme();
                reply.ok(self, self.theme_state())
            }
            (Sender::Doc(_), "settings:get") => reply.ok(self, self.settings.clone()),
            (Sender::Doc(_), "settings:update") => match self.update_settings(arg(0)) {
                Ok(()) => reply.ok(self, self.settings.clone()),
                Err(message) => reply.error(self, &message),
            },
            (Sender::Doc(doc), "renderer:ready") => {
                self.page_ready(doc);
                reply.done(self)
            }
            (Sender::Doc(doc), "file:open" | "recent:open") => match arg(0).as_str() {
                Some(path) => {
                    let path = crate::links::resolve(path);
                    self.open(doc, path, None, None, move |app| reply.done(app))
                }
                None => reply.done(self),
            },
            (Sender::Doc(doc), "files:open") => {
                let paths = arg(0).as_array().into_iter().flatten();
                let paths = paths.filter_map(Value::as_str).filter(|path| !path.is_empty());
                self.open_files(doc, paths.map(str::to_owned).collect())
            }
            (Sender::Doc(doc), "dialog:open") => {
                self.open_file_dialog(doc);
                reply.done(self)
            }
            (Sender::Doc(doc), "pdf:password") => {
                if let (Some(path), Some(password)) = (arg(0).as_str(), arg(1).as_str()) {
                    if self.path(doc) == Some(path) {
                        self.passwords.insert(path.into(), password.into());
                    }
                }
            }
            (Sender::Doc(doc), "document:open-link") => {
                if let (Some(href), false) = (arg(0).as_str(), self.settings_open(doc)) {
                    self.open_link(doc, href)
                }
                reply.done(self)
            }
            (Sender::Doc(doc), "navigation:jump") => {
                if let (Some(path), Some(from)) =
                    (arg(0).as_str(), crate::position::Position::read(arg(1)))
                {
                    if self.path(doc) == Some(path) {
                        if let Some(d) = self.docs.get_mut(&doc) {
                            d.nav.jump(path, from);
                        }
                        self.navigation_changed(doc)
                    }
                }
            }
            (Sender::Doc(doc), "navigation:move") => {
                if let Some(back) = direction(arg(0)) {
                    self.navigate(doc, back)
                }
                reply.done(self)
            }
            (Sender::Doc(doc), "reading:save") => {
                if let (Some(path), Some(position)) =
                    (arg(0).as_str(), crate::position::Position::read(arg(1)))
                {
                    self.save_position(doc, path, position)
                }
            }
            (Sender::Doc(doc), "document:view-state") => self.set_view(doc, arg(0)),
            (Sender::Doc(doc), "document:panel-edges") => self.set_edges(doc, arg(0), arg(1)),
            (Sender::Doc(doc), "document:chat-title") => {
                if let (Some(title), Some(d)) = (arg(0).as_str(), self.docs.get_mut(&doc)) {
                    if d.chat_title != title {
                        d.chat_title = title.chars().take(200).collect();
                        let win = d.win;
                        self.sync_tabs(win)
                    }
                }
            }
            (Sender::Doc(_), "convert:done") => self.job_done(arg(0), arg(1), parts),
            (Sender::Doc(_), "picture:copy") => {
                let copied = parts.first().is_some_and(|png| self.copy_picture(png));
                reply.ok(self, copied.into())
            }
            (Sender::Doc(doc), "document:unlock") => {
                if let (Some(path), Some(password)) = (arg(0).as_str(), arg(1).as_str()) {
                    if self.path(doc) == Some(path) {
                        self.passwords.insert(path.into(), password.into());
                        self.open(doc, path.into(), None, None, |_| ())
                    }
                }
            }
            (Sender::Doc(doc), "page:focused") => self.pane_focused(doc),
            (Sender::Doc(doc), "window:grow") => self.grow_window(doc),
            (Sender::Doc(_), "settings:request") => self.open_settings(),
            (Sender::Doc(doc), "tabs:close-self") => self.close_tab(doc),
            (Sender::Doc(doc), "output:cancel") => self.cancel_output(doc),
            (Sender::Output(id), "output:document") => self.output_document(id, reply),
            (Sender::Output(id), "output:progress") => self.output_progress(id, arg(0), arg(1)),
            (Sender::Output(id), "output:ready") => self.output_ready(id, arg(0).as_str()),
            (Sender::Bar(win), "tabs:ready") => self.sync_tabs(win),
            (Sender::Bar(win), "tabs:activate") => {
                if let Some(doc) = self.tab_by_id(win, arg(0)) {
                    self.activate_tab(doc)
                }
            }
            (Sender::Bar(win), "tabs:close") => {
                if let Some(doc) = self.tab_by_id(win, arg(0)) {
                    self.close_or_home(doc)
                }
            }
            (Sender::Bar(win), "tabs:command") => {
                self.tab_command(win, arg(0).as_str().unwrap_or(""))
            }
            // A call nobody answers must fail where it is made.
            _ => {
                let Some(reply) = self.handle_library(from, channel, args, reply) else { return };
                let Some(reply) = self.handle_menus(from, channel, args, reply) else { return };
                let Some(reply) = self.handle_focus(from, channel, args, reply) else { return };
                let Some(reply) = self.handle_agent(from, channel, args, reply) else { return };
                if cfg!(debug_assertions) || self.test.is_some() {
                    eprintln!("no handler: {channel} from {from:?}");
                }
                reply.error(self, &format!("No handler registered for '{channel}'"))
            }
        }
    }
}

/// Whether a direction goes back; none when it is no direction.
fn direction(value: &Value) -> Option<bool> {
    match value.as_str() {
        Some("back") => Some(true),
        Some("forward") => Some(false),
        _ => None,
    }
}
