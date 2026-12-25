//! Text files as Markdown: decoding, and code and notebooks as fenced blocks.

use crate::links::extension;
use serde_json::Value;

/// A text file's content, whatever it was saved as: UTF-8, UTF-16 with its mark, or the
/// CP949 (EUC-KR) of older Korean Windows programs. Bytes that fit none are shown as "�".
pub fn decode(data: &[u8]) -> String {
    use encoding_rs::{EUC_KR, UTF_16BE, UTF_16LE, UTF_8};
    match data {
        [0xff, 0xfe, rest @ ..] => return UTF_16LE.decode_without_bom_handling(rest).0.into(),
        [0xfe, 0xff, rest @ ..] => return UTF_16BE.decode_without_bom_handling(rest).0.into(),
        _ => {}
    }
    let plain = data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(data);
    UTF_8
        .decode_without_bom_handling_and_without_replacement(plain)
        .or_else(|| EUC_KR.decode_without_bom_handling_and_without_replacement(data))
        .unwrap_or_else(|| UTF_8.decode_without_bom_handling(plain).0)
        .into()
}

/// Plain text and source files, shown as one highlighted block. The language is empty when
/// the extension is itself a name the highlighter knows.
pub const CODE: &[(&str, &str)] = &[
    ("txt", "text"), ("log", "log"), ("text", "text"), ("env", "dotenv"), ("ini", "ini"),
    ("cfg", "ini"), ("conf", "ini"), ("properties", "properties"), ("json", ""), ("jsonc", ""),
    ("json5", ""), ("yaml", ""), ("yml", ""), ("toml", ""), ("xml", ""), ("plist", "xml"),
    ("js", ""), ("mjs", "js"), ("cjs", "js"), ("jsx", ""), ("ts", ""), ("mts", "ts"),
    ("cts", "ts"), ("tsx", ""), ("vue", ""), ("svelte", ""), ("css", ""), ("scss", ""),
    ("sass", ""), ("less", ""), ("py", ""), ("rb", ""), ("php", ""), ("java", ""), ("kt", ""),
    ("kts", "kotlin"), ("swift", ""), ("go", ""), ("rs", ""), ("c", ""), ("h", "c"), ("cpp", ""),
    ("cc", "cpp"), ("hpp", "cpp"), ("cs", ""), ("m", "objective-c"), ("scala", ""), ("dart", ""),
    ("lua", ""), ("r", ""), ("pl", "perl"), ("sh", ""), ("bash", ""), ("zsh", ""), ("fish", ""),
    ("ps1", "powershell"), ("bat", ""), ("cmd", "bat"), ("sql", ""), ("graphql", ""),
    ("gql", "graphql"), ("proto", ""), ("tex", "latex"), ("diff", ""), ("patch", "diff"),
    ("dockerfile", ""), ("gradle", "groovy"), ("tf", "hcl"), ("nix", ""), ("zig", ""),
    ("ex", "elixir"), ("exs", "elixir"), ("erl", "erlang"), ("hs", "haskell"), ("clj", "clojure"),
    ("ml", "ocaml"), ("fs", "fsharp"), ("vb", ""), ("asm", ""), ("srt", "text"), ("vtt", "text"),
    ("rst", ""), ("adoc", "asciidoc"), ("org", ""),
];

fn language(extension: &str) -> Option<&'static str> {
    let (name, language) = CODE.iter().find(|(name, _)| *name == extension)?;
    Some(if language.is_empty() { name } else { language })
}

/// Shown as a block of code or text.
pub fn is_text(path: &str) -> bool {
    language(&extension(path)).is_some()
}

/// Source code, data and logs, shown with line numbers. Plain text is prose: it has none.
pub fn is_code(path: &str) -> bool {
    language(&extension(path)).is_some_and(|language| language != "text")
}

fn fenced(language: &str, content: &str) -> String {
    let longest = content.split(|c| c != '`').map(str::len).max().unwrap_or(0);
    let fence = "`".repeat((longest + 1).max(3));
    let content = content.strip_suffix('\n').unwrap_or(content);
    format!("{fence}{language}\n{content}\n{fence}\n")
}

/// Wraps a text file that is not Markdown as a code block; Markdown passes through.
pub fn as_markdown(path: &str, content: String) -> String {
    let extension = extension(path);
    if extension == "ipynb" {
        return notebook(&content);
    }
    match language(&extension) {
        Some(language) => fenced(language, &content),
        None => content,
    }
}

/// A notebook's text: one string, or a list of its lines.
fn joined(value: &Value) -> String {
    match value {
        Value::Array(lines) => lines.iter().filter_map(Value::as_str).collect(),
        _ => value.as_str().unwrap_or("").to_owned(),
    }
}

/// Without the colours of a terminal.
fn without_ansi(text: &str) -> String {
    let mut parts = text.split("\u{1b}[");
    let mut plain = parts.next().unwrap_or("").to_owned();
    for part in parts {
        let end = part.find(|c: char| !c.is_ascii_digit() && c != ';');
        match end.filter(|&end| part[end..].starts_with('m')) {
            Some(end) => plain += &part[end + 1..],
            None => plain = plain + "\u{1b}[" + part,
        }
    }
    plain
}

/// Jupyter notebook: Markdown cells as they are, code cells and text outputs as code blocks,
/// pictures in place.
fn notebook(content: &str) -> String {
    let Ok(book) = serde_json::from_str::<Value>(content) else {
        return fenced("json", content);
    };
    let language = book["metadata"]["kernelspec"]["language"].as_str().unwrap_or("python");
    let output = |out: &Value| -> String {
        match out["output_type"].as_str() {
            Some("stream") => return fenced("text", &joined(&out["text"])),
            Some("error") => {
                let lines = out["traceback"].as_array().into_iter().flatten();
                let lines: Vec<_> = lines.filter_map(Value::as_str).collect();
                return fenced("text", &without_ansi(&lines.join("\n")));
            }
            _ => {}
        }
        let data = &out["data"];
        for kind in ["image/png", "image/jpeg", "image/gif"] {
            let picture = joined(&data[kind]);
            if !picture.is_empty() {
                let picture: String = picture.split_whitespace().collect();
                return format!("![](data:{kind};base64,{picture})");
            }
        }
        let plain = joined(&data["text/plain"]);
        if plain.is_empty() { plain } else { fenced("text", &plain) }
    };
    let cell = |cell: &Value| -> String {
        let source = joined(&cell["source"]);
        match cell["cell_type"].as_str() {
            Some("markdown") => source,
            Some("code") => {
                let outputs = cell["outputs"].as_array().into_iter().flatten().map(output);
                let parts: Vec<_> = [fenced(language, &source)].into_iter().chain(outputs).collect();
                parts.join("\n")
            }
            _ => fenced("text", &source),
        }
    };
    let cells: Vec<_> = book["cells"].as_array().into_iter().flatten().map(cell).collect();
    cells.join("\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_read_in_the_encoding_it_was_saved_in() {
        let utf16 = |mark: [u8; 2], unit: fn(u16) -> [u8; 2]| -> Vec<u8> {
            mark.into_iter().chain("한글".encode_utf16().flat_map(unit)).collect()
        };
        assert_eq!(decode("한글 abc".as_bytes()), "한글 abc");
        assert_eq!(decode("\u{feff}한글".as_bytes()), "한글");
        assert_eq!(decode(&utf16([0xff, 0xfe], u16::to_le_bytes)), "한글");
        assert_eq!(decode(&utf16([0xfe, 0xff], u16::to_be_bytes)), "한글");
        assert_eq!(decode(&[0xc7, 0xd1, 0xb1, 0xdb]), "한글");
        // A syllable only CP949 has.
        assert_eq!(decode(&[0x8c, 0x63]), "똠");
        assert_eq!(decode(&[0x61, 0xff, 0xff]), "a\u{fffd}\u{fffd}");
        assert_eq!(decode(b""), "")
    }

    #[test]
    fn code_is_fenced_and_markdown_is_not() {
        assert_eq!(as_markdown("a.md", "# x".into()), "# x");
        assert_eq!(as_markdown("a.PY", "x = 1\n".into()), "```py\nx = 1\n```\n");
        assert_eq!(as_markdown("a.txt", "a ```` b".into()), "`````text\na ```` b\n`````\n");
        assert!(is_code("a.json") && !is_code("a.txt") && !is_code("a.md"))
    }

    #[test]
    fn a_notebook_shows_its_cells_and_outputs() {
        let book = r##"{"metadata":{"kernelspec":{"language":"julia"}},"cells":[
            {"cell_type":"markdown","source":["# T\n","text"]},
            {"cell_type":"code","source":"1+1","outputs":[
                {"output_type":"stream","text":["2\n"]},
                {"output_type":"error","traceback":["\u001b[0;31mbad\u001b[0m"]},
                {"output_type":"display_data","data":{"image/png":"aGk=\n"}},
                {"output_type":"execute_result","data":{"text/plain":"2"}}]}]}"##;
        assert_eq!(
            as_markdown("a.ipynb", book.into()),
            "# T\ntext\n\n```julia\n1+1\n```\n\n```text\n2\n```\n\n```text\nbad\n```\n\n\
             ![](data:image/png;base64,aGk=)\n```text\n2\n```\n"
        );
        assert_eq!(as_markdown("a.ipynb", "{".into()), "```json\n{\n```\n")
    }
}
