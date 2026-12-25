//! File kinds by their extension, and where a document's links lead.

use crate::{app::App, text::CODE};
use url::Url;

pub const MARKDOWN: &[&str] = &["md", "markdown", "mdown", "mkd", "mkdn", "mdx"];
/// Shown in Muni's image viewer.
pub const IMAGE: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "bmp", "ico", "apng", "svg",
];
pub const AUDIO_VIDEO: &[&str] = &[
    "mp4", "webm", "mov", "m4v", "ogv", "mp3", "wav", "ogg", "oga", "m4a", "aac", "flac", "opus",
];
/// Office files and e-books, shown as a page made from them.
pub const CONVERT: &[&str] = &[
    "docx", "docm", "doc", "odt", "rtf", "pptx", "pptm", "ppsx", "ppsm", "ppt", "pps", "hwp",
    "hwpx", "xlsx", "xls", "xlsm", "ods", "csv", "tsv", "epub", "tif", "tiff",
];

/// In lower case; empty when there is none.
pub fn extension(path: &str) -> String {
    let name = path.rsplit(['\\', '/']).next().unwrap_or("");
    name.rsplit_once('.').map(|(_, end)| end.to_lowercase()).unwrap_or_default()
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    /// Markdown, text and code.
    Text,
    Pdf,
    Html,
    Image,
    AudioVideo,
    Converted,
}

/// How a file is shown; anything unknown is read as text.
pub fn kind(path: &str) -> Kind {
    let extension = extension(path);
    let is = |list: &[&str]| list.contains(&extension.as_str());
    match extension.as_str() {
        "pdf" => Kind::Pdf,
        "html" | "htm" => Kind::Html,
        _ if is(IMAGE) => Kind::Image,
        _ if is(AUDIO_VIDEO) => Kind::AudioVideo,
        _ if is(CONVERT) => Kind::Converted,
        _ => Kind::Text,
    }
}

pub fn can_open(path: &str) -> bool {
    let extension = extension(path);
    kind(path) != Kind::Text
        || extension == "ipynb"
        || MARKDOWN.contains(&extension.as_str())
        || CODE.iter().any(|(name, _)| *name == extension)
}

/// An absolute path without "." and "..", as Node's `resolve` gives. Files are remembered by
/// it, so it must stay the same path: never the `\\?\` form of `canonicalize`.
pub fn resolve(path: &str) -> String {
    let full = std::path::absolute(path).map(|p| p.to_string_lossy().into_owned());
    let full = full.unwrap_or_else(|_| path.to_owned());
    let bare = full.trim_end_matches('\\');
    if bare.ends_with(':') { format!("{bare}\\") } else { bare.to_owned() }
}

pub fn file_url(path: &str) -> String {
    Url::from_file_path(path).map(Into::into).unwrap_or_default()
}

#[derive(Debug, PartialEq)]
pub enum Link {
    External(String),
    Document { path: String, hash: Option<String> },
    Unsupported,
}

/// Every `%` begins a byte, and the bytes are text: Node refuses other addresses.
fn well_formed(path: &str) -> bool {
    let bytes = path.as_bytes();
    let whole = (0..bytes.len()).filter(|&i| bytes[i] == b'%').all(|i| {
        bytes.get(i + 1..i + 3).is_some_and(|hex| hex.iter().all(u8::is_ascii_hexdigit))
    });
    let lower = path.to_lowercase();
    whole && !lower.contains("%2f") && !lower.contains("%5c")
}

/// Resolve against the source file, never the address of the app's own page.
pub fn resolve_link(path: &str, href: &str) -> Option<Link> {
    if href.trim().is_empty() {
        return None;
    }
    let url = Url::from_file_path(path).ok()?.join(href).ok()?;
    match url.scheme() {
        "http" | "https" | "mailto" => Some(Link::External(url.into())),
        "file" => {
            if !well_formed(url.path()) {
                return None;
            }
            let target = url.to_file_path().ok()?.to_str()?.to_owned();
            if !can_open(&target) {
                return Some(Link::Unsupported);
            }
            let hash = url.fragment().map(|fragment| format!("#{fragment}"));
            Some(Link::Document { path: target, hash })
        }
        _ => Some(Link::Unsupported),
    }
}

impl App {
    pub fn open_link(&mut self, doc: u32, href: &str) {
        let Some(path) = self.path(doc) else { return };
        match resolve_link(path, href) {
            Some(Link::External(url)) => self.open_external(&url),
            Some(Link::Document { path, hash }) => self.open(doc, path, hash, None, |_| ()),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOURCE: &str = "C:\\notes\\project\\README.md";
    fn document(href: &str) -> (String, Option<String>) {
        match resolve_link(SOURCE, href) {
            Some(Link::Document { path, hash }) => (path, hash),
            other => panic!("{href}: {other:?}"),
        }
    }

    #[test]
    fn relative_links_use_the_document_folder_and_keep_fragments() {
        let (path, hash) = document("./docs/사용%20가이드.md#읽기-설정");
        assert_eq!(path, "C:\\notes\\project\\docs\\사용 가이드.md");
        assert_eq!(hash.unwrap(), "#%EC%9D%BD%EA%B8%B0-%EC%84%A4%EC%A0%95");
        assert_eq!(document("../paper.PDF").0, "C:\\notes\\paper.PDF");
        assert_eq!(document("#title").0, SOURCE);
        assert_eq!(document("#").1.as_deref(), Some("#"));
        let target = "C:\\글 #1\\a%20b.md";
        assert_eq!(document(&file_url(target)).0, target);
        for end in ["md", "markdown", "mdx", "txt", "pdf", "html", "htm", "docx", "ipynb"] {
            document(&format!("./file.{end}"));
        }
    }

    #[test]
    fn only_web_and_mail_links_leave_and_unknown_ones_never_open() {
        for href in ["https://example.com/page", "http://example.com", "mailto:a@example.com"] {
            assert!(matches!(resolve_link(SOURCE, href), Some(Link::External(_))))
        }
        for href in ["javascript:alert(1)", "data:text/html,x", "ftp://example.com/x", "./app.exe"] {
            assert_eq!(resolve_link(SOURCE, href), Some(Link::Unsupported))
        }
        for href in ["http://[", "file:///bad%ZZ.md", "a%2Fb.md", " "] {
            assert_eq!(resolve_link(SOURCE, href), None)
        }
    }

    #[test]
    fn paths_become_absolute_and_stay_plain() {
        assert_eq!(resolve("C:\\a\\..\\b\\.\\c.md"), "C:\\b\\c.md");
        assert_eq!(resolve("C:/a/b/"), "C:\\a\\b");
        assert_eq!(resolve("C:\\"), "C:\\")
    }
}
