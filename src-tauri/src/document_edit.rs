//! Changes to a document that an answer proposes: src/shared/edits.ts and src/main/document-edit.ts.

use crate::{links::{extension, MARKDOWN}, stores::cut, text::CODE};
use regex::{escape, Regex};
use serde_json::{json, Value};
use std::{
    fs,
    sync::{LazyLock, Mutex},
};

/// Whether answers can change this file: Markdown, plain text and source files.
pub fn is_editable(path: &str) -> bool {
    let extension = extension(path);
    MARKDOWN.contains(&extension.as_str()) || CODE.iter().any(|(name, _)| *name == extension)
}

const OPEN: &str = "<muni-edit>";
const CLOSE: &str = "</muni-edit>";
// Small models now and then leave out the <old> tag.
static EDIT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)^\s*(?:<old>)?\n?(.*?)\n?</old>\s*<new>\n?(.*?)\n?</new>\s*$").unwrap()
});

/// The complete edits in an answer's text, in order. No part reaches into another edit.
pub fn edits_of(text: &str) -> Vec<Value> {
    let bodies = text.split(OPEN).skip(1).filter_map(|part| Some(part.split_once(CLOSE)?.0));
    let edits = bodies.filter_map(|body| EDIT.captures(body));
    edits.map(|found| json!({ "old": &found[1], "new": &found[2], "applied": false })).collect()
}

const CONTEXT: usize = 60;

/// The last `most` units of a text, never half a character.
fn end_of(text: &str, most: usize) -> &str {
    let mut units = 0;
    let start = text.char_indices().rev().take_while(|(_, c)| {
        units += c.len_utf16();
        units <= most
    });
    start.last().map_or("", |(at, _)| &text[at..])
}

/// Makes an edit in a document's text, whose old part must be there exactly once. Gives the
/// new text and what undoes it, or the problem.
fn apply_edit(text: &str, edit: &Value) -> Result<(String, Value), &'static str> {
    let old = edit["old"].as_str().unwrap_or("");
    let (at, was) = if old.is_empty() {
        // Only an empty document has a place for text without anything to replace.
        if !text.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}').is_empty() {
            return Err("missing");
        }
        (0, text)
    } else {
        // The model writes \n; the file may have \r\n.
        let lines: Vec<_> = old.split('\n').map(|line| escape(line.strip_suffix('\r').unwrap_or(line))).collect();
        let place = Regex::new(&lines.join(r"\r?\n")).map_err(|_| "missing")?;
        let mut found = place.find_iter(text);
        let first = found.next().ok_or("missing")?;
        if found.next().is_some() {
            return Err("repeated");
        }
        (first.start(), first.as_str())
    };
    let written = edit["new"].as_str().unwrap_or("").replace("\r\n", "\n");
    let written = if text.contains("\r\n") { written.replace('\n', "\r\n") } else { written };
    let (before, after) = (&text[..at], &text[at + was.len()..]);
    let undo = json!({ "was": was, "written": written, "before": end_of(before, CONTEXT), "after": cut(after, CONTEXT) });
    Ok((format!("{before}{written}{after}"), undo))
}

/// Takes an edit back, unless its place has changed since.
fn undo_edit(text: &str, undo: &Value) -> Result<String, &'static str> {
    let part = |name: &str| undo[name].as_str().unwrap_or("");
    let only = |part: &str| text.find(part).filter(|at| !part.is_empty() && text.rfind(part) == Some(*at));
    let (before, written) = (part("before"), part("written"));
    let around = only(&format!("{before}{written}{}", part("after"))).map(|at| at + before.len());
    // The text beside it may be another edit's by now.
    let at = around.or_else(|| only(written)).ok_or("changed")?;
    Ok(format!("{}{}{}", &text[..at], part("was"), &text[at + written.len()..]))
}

/// One at a time: two quick clicks must not both start from the same text.
static TURN: Mutex<()> = Mutex::new(());

/// Applies edits to the file, or takes them back. Each edit then says how it went. The edits are
/// read when it is this one's turn, and given back in it.
pub fn change_document(path: &str, apply: bool, edits: impl FnOnce() -> Vec<Value>, back: impl FnOnce(Vec<Value>)) {
    let _turn = TURN.lock();
    let mut edits = edits();
    change(path, apply, &mut edits);
    back(edits)
}

fn change(path: &str, apply: bool, edits: &mut [Value]) {
    // Another encoding, such as EUC-KR, would be destroyed by saving it as UTF-8.
    let read = fs::read(path).map_err(|_| "unsaved").and_then(|data| String::from_utf8(data).map_err(|_| "encoding"));
    let mut text = match read {
        Ok(text) => text,
        Err(problem) => return edits.iter_mut().for_each(|edit| edit["problem"] = problem.into()),
    };
    let mut done = Vec::new();
    for edit in edits.iter_mut().filter(|edit| (edit["applied"] == true) != apply) {
        let changed = if apply {
            apply_edit(&text, edit).map(|(text, undo)| (text, Some(undo)))
        } else {
            undo_edit(&text, &edit["undo"]).map(|text| (text, None))
        };
        match changed {
            Ok((new, undo)) => {
                text = new;
                done.push((edit, undo))
            }
            Err(problem) => edit["problem"] = problem.into(),
        }
    }
    if done.is_empty() {
        return;
    }
    let saved = fs::write(path, text);
    if let Err(error) = &saved {
        eprintln!("could not save the document: {error}")
    }
    for (edit, undo) in done {
        let Some(edit) = edit.as_object_mut() else { continue };
        if saved.is_err() {
            edit.insert("problem".into(), "unsaved".into());
            continue;
        }
        edit.insert("applied".into(), apply.into());
        edit.remove("problem");
        match undo {
            Some(undo) => edit.insert("undo".into(), undo),
            None => edit.remove("undo"),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(before: &str, after: &str) -> String {
        format!("<muni-edit>\n<old>\n{before}\n</old>\n<new>\n{after}\n</new>\n</muni-edit>")
    }
    fn parts(text: &str) -> Vec<(String, String)> {
        let part = |edit: &Value, name: &str| edit[name].as_str().unwrap().to_owned();
        edits_of(text).iter().map(|edit| (part(edit, "old"), part(edit, "new"))).collect()
    }
    fn pair(old: &str, new: &str) -> (String, String) {
        (old.into(), new.into())
    }
    fn edit(old: &str, new: &str) -> Value {
        json!({ "old": old, "new": new, "applied": false })
    }

    #[test]
    fn only_whole_edits_are_taken_from_an_answer() {
        assert_eq!(parts(&format!("고쳤어요.\n\n{}\n\n끝", block("가\n나", "다"))), [pair("가\n나", "다")]);
        assert_eq!(parts(&block("지움", "")), [pair("지움", "")]);
        assert!(parts("글 <muni-edit>\n<old>\n가\n</old>").is_empty());
        assert_eq!(parts(&block("가", "나").replace("<old>\n", "")), [pair("가", "나")]);
        let split = format!("앞 <muni-edit>\n가\n</muni-edit> 뒤\n{}", block("다", "라"));
        assert_eq!(parts(&split), [pair("다", "라")]);
        assert_eq!(parts(&format!("<muni-edit>\n<old>\n가\n{}", block("다", "라"))), [pair("다", "라")]);
    }

    #[test]
    fn an_edit_keeps_line_endings_the_mark_and_dollar_signs_and_can_be_undone() {
        let text = "\u{feff}# 제목\r\n가격은 $5 (추정)\r\n둘째 줄\r\n끝\r\n";
        let (done, undo) = apply_edit(text, &edit("가격은 $5 (추정)\n둘째 줄", "$$x$$\n$& 줄\n셋")).unwrap();
        assert_eq!(done, "\u{feff}# 제목\r\n$$x$$\r\n$& 줄\r\n셋\r\n끝\r\n");
        assert_eq!(undo_edit(&done, &undo).unwrap(), text);
        // Elsewhere the file may have changed since; at the place itself it may not.
        assert_eq!(undo_edit(&format!("{done}더"), &undo).unwrap(), format!("{text}더"));
        assert_eq!(undo_edit(&done.replace('셋', "넷"), &undo), Err("changed"));
    }

    #[test]
    fn an_edit_whose_place_is_missing_or_unclear_changes_nothing() {
        let problem = |text: &str, old: &str| apply_edit(text, &edit(old, "라")).unwrap_err();
        assert_eq!(problem("가 나 가", "가"), "repeated");
        assert_eq!(problem("가 나", "다"), "missing");
        assert_eq!(problem("가 나", ""), "missing");
        assert_eq!(apply_edit("", &edit("", "라")).unwrap().0, "라");
        // A deletion is found again by the text around it.
        let (cut, undo) = apply_edit("하나 둘 셋", &edit(" 둘", "")).unwrap();
        assert_eq!(undo_edit(&cut, &undo).unwrap(), "하나 둘 셋");
    }

    #[test]
    fn a_file_is_changed_and_restored_byte_for_byte_and_never_when_it_is_not_utf_8() {
        let path = std::env::temp_dir().join(format!("muni-edit-{}.md", uuid::Uuid::new_v4()));
        let name = path.to_str().unwrap();
        let original = "\u{feff}# 가\r\n나\r\n다\r\n";
        fs::write(&path, original).unwrap();
        let mut edits = vec![edit("나", "너"), edit("다", "더")];
        change(name, true, &mut edits);
        assert_eq!(fs::read_to_string(&path).unwrap(), "\u{feff}# 가\r\n너\r\n더\r\n");
        change(name, false, &mut edits);
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
        assert_eq!(edits[0], edit("나", "너"));

        let korean = [0xb0, 0xa1, 0x0a, 0x61]; // EUC-KR
        fs::write(&path, korean).unwrap();
        let mut edits = [edit("a", "b")];
        change(name, true, &mut edits);
        assert_eq!(edits[0]["problem"], "encoding");
        assert_eq!(fs::read(&path).unwrap(), korean);
        fs::remove_file(&path).unwrap();

        let kinds = ["a.md", "a.TXT", "a.py", "a.ipynb", "a.html", "a.pdf", "a.docx", "md"].map(is_editable);
        assert_eq!(kinds, [true, true, true, false, false, false, false, false]);
    }
}
