//! Each document's conversations with the models, one file per document, as in the Electron app.

use crate::{settings::write_file, stores::read_json};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};

/// One conversation. Muni keeps it, so it outlives the CLIs' own sessions: `messages`, the id of
/// the question being answered as `pending`, Claude Code's `sessionId`, which knows the messages
/// so far when `started`, and as `codex` Codex's session and a hash of the document it was sent.
/// Whoever answers holds on to it, also once it is deleted.
pub type Chat = Arc<Mutex<Value>>;

fn new_chat(saved: Value) -> Chat {
    let mut chat = json!({ "sessionId": new_session(), "started": false, "messages": [] });
    if let Value::Object(saved) = saved {
        chat.as_object_mut().unwrap().extend(saved)
    }
    chat["pending"] = Value::Null;
    Arc::new(Mutex::new(chat))
}

pub fn new_session() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn asked(chat: &Chat) -> bool {
    chat.lock().unwrap()["messages"].as_array().is_some_and(|messages| !messages.is_empty())
}

pub fn sha1(parts: &[&str]) -> String {
    let mut hash = Sha1::new();
    for part in parts {
        hash.update(part)
    }
    hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect()
}

/// What a path's files are called in the folder for the models.
pub fn path_id(path: &str) -> String {
    sha1(&[path])[..16].to_owned()
}

pub struct Chats {
    /// Holds the files and, for each document, a folder that a model may read.
    pub root: PathBuf,
    lists: HashMap<String, Vec<Chat>>,
}

impl Chats {
    pub fn new(root: PathBuf) -> Self {
        Self { root, lists: HashMap::new() }
    }

    /// Beside the document's folder, not in it: the model would search old answers as the document.
    fn file(&self, path: &str) -> PathBuf {
        self.root.join(format!("{}.json", path_id(path)))
    }

    /// The first is the one the document shows.
    pub fn list(&mut self, path: &str) -> &[Chat] {
        if !self.lists.contains_key(path) {
            let mut list = self.read(path);
            if list.is_empty() {
                list.push(new_chat(Value::Null))
            }
            self.lists.insert(path.to_owned(), list);
        }
        &self.lists[path]
    }

    /// Shows an earlier conversation, or a new one; the others stay in the list.
    pub fn open(&mut self, path: &str, chat: Option<Chat>) {
        let chat = chat.unwrap_or_else(|| new_chat(Value::Null));
        let rest = self.list(path).iter().filter(|other| !Arc::ptr_eq(other, &chat) && asked(other));
        let list = [chat.clone()].into_iter().chain(rest.cloned()).collect();
        self.lists.insert(path.to_owned(), list);
        self.save(path, &chat)
    }

    /// The questions being answered in any conversation.
    pub fn pending(&self) -> Vec<String> {
        let chats = self.lists.values().flatten();
        chats.filter_map(|chat| chat.lock().unwrap()["pending"].as_str().map(str::to_owned)).collect()
    }

    /// Saves the document's conversations, unless `chat` was deleted while its answer came.
    pub fn save(&self, path: &str, chat: &Chat) {
        let Some(list) = self.lists.get(path) else { return };
        let chats: Vec<_> = list.iter().filter(|chat| asked(chat)).map(|chat| chat.lock().unwrap().clone()).collect();
        if chats.is_empty() || !list.iter().any(|other| Arc::ptr_eq(other, chat)) {
            return;
        }
        let text = json!({ "path": path, "chats": chats }).to_string();
        let saved = fs::create_dir_all(&self.root).and_then(|()| write_file(&self.file(path), &text));
        if let Err(error) = saved {
            eprintln!("could not save the conversations: {error}")
        }
    }

    /// Forgets every conversation; the caller deletes the files.
    pub fn clear(&mut self) {
        self.lists.clear()
    }

    fn read(&self, path: &str) -> Vec<Chat> {
        let mut saved = read_json(&self.file(path));
        if saved["path"] != path {
            return Vec::new(); // Never asked about, or a damaged file.
        }
        // A file from when a document had a single conversation is that conversation.
        let chats = match saved["chats"].take() {
            Value::Array(chats) => chats,
            _ => vec![saved],
        };
        chats.into_iter().map(new_chat).filter(asked).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(chat: &Chat, text: &str) {
        let question = json!({ "role": "user", "text": text, "askedAt": 1 });
        chat.lock().unwrap()["messages"].as_array_mut().unwrap().push(question)
    }
    fn titles(chats: &mut Chats) -> Vec<String> {
        let title = |chat: &Chat| chat.lock().unwrap()["messages"][0]["text"].as_str().unwrap_or("").to_owned();
        chats.list("a.md").iter().map(title).collect()
    }

    #[test]
    fn a_new_chat_keeps_the_earlier_ones_across_restarts() {
        let root = std::env::temp_dir().join(format!("muni-chats-{}", new_session()));
        let start = || Chats::new(root.clone());
        let mut chats = start();
        let first = chats.list("a.md")[0].clone();
        ask(&first, "one");
        chats.save("a.md", &first);
        chats.open("a.md", None);
        chats.open("a.md", None); // An unused new chat is not kept.
        let second = chats.list("a.md")[0].clone();
        ask(&second, "two");
        chats.save("a.md", &second);
        assert_eq!(titles(&mut start()), ["two", "one"]);

        chats.open("a.md", Some(first.clone()));
        assert_eq!(titles(&mut start()), ["one", "two"]);

        // Deleted while an answer was coming: it does not come back.
        chats.clear();
        first.lock().unwrap()["messages"][0]["text"] = "changed".into();
        chats.save("a.md", &first);
        assert_eq!(titles(&mut start()), ["one", "two"]);

        // From when a document had one conversation, with half a character as JavaScript cuts it.
        let old = r#"{"path":"a.md","sessionId":"s","started":true,"messages":[{"role":"user","text":"old\ud83d"}]}"#;
        fs::write(start().file("a.md"), old).unwrap();
        assert_eq!(titles(&mut start()), ["old\u{fffd}"]);
        assert_eq!(start().list("a.md")[0].lock().unwrap()["sessionId"], "s");
        fs::remove_dir_all(root).unwrap()
    }

    #[test]
    fn a_path_has_the_id_it_had_in_electron() {
        assert_eq!(path_id("abc"), "a9993e364706816a")
    }
}
