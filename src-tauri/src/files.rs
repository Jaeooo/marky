//! Pictures a Markdown document shows from the disk. The app's pages are not `file:` pages,
//! so they ask for them here: https://munifile.localhost/ and then the file's address. Opened
//! HTML pages are on the app's own origin, so that it can read them, and may not run a script.

use crate::{ipc::{sender, Sender}, links::{extension, kind, Kind}};
use std::{
    borrow::Cow,
    fs::File,
    io::{Read, Seek, SeekFrom},
};
use tauri::{
    http::{header, HeaderValue, Request, Response, StatusCode},
    Runtime, UriSchemeContext, UriSchemeResponder,
};
use url::Url;

pub const ORIGIN: &str = "https://munifile.localhost/";

fn mime(path: &str) -> &'static str {
    match extension(path).as_str() {
        "png" | "apng" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "html" | "htm" => "text/html",
        "xhtml" => "application/xhtml+xml",
        "css" => "text/css",
        "txt" => "text/plain",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "ogv" => "video/ogg",
        // Chromium plays most of them, but not under their own name.
        "mov" => "video/mp4",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "flac" => "audio/flac",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    }
}

/// `/` and then what follows `file://`: a drive's path or a server's name.
fn file_of(path: &str) -> Option<String> {
    let url = Url::parse(&format!("file://{}", path.strip_prefix('/')?)).ok()?;
    url.to_file_path().ok()?.to_str().map(str::to_owned)
}

/// Nothing in an opened page runs or reaches the network; what it shows is on the disk.
const PAGE_POLICY: &str = "default-src 'self' data: blob: 'unsafe-inline'; script-src 'none'; \
    connect-src 'none'; object-src 'none'; form-action 'none'";
/// The most one answer holds of a film or a song: the player asks for the rest.
const PART: u64 = 4 << 20;

/// The part of a file of `length` bytes that a Range header asks for: its first byte and size.
fn range(header: &str, length: u64) -> Option<(u64, u64)> {
    let (from, to) = header.strip_prefix("bytes=")?.split_once('-')?;
    let (from, to) = match (from.parse::<u64>(), to.parse::<u64>()) {
        (Ok(from), Ok(to)) => (from, to.min(length.checked_sub(1)?)),
        (Ok(from), Err(_)) if to.is_empty() => (from, length.checked_sub(1)?),
        // The last bytes.
        (Err(_), Ok(last)) if from.is_empty() => (length.saturating_sub(last), length.checked_sub(1)?),
        _ => return None,
    };
    (from <= to).then(|| (from, (to - from + 1).min(PART)))
}

/// An address of a file written out in a page would leave the app: it stays on the page's side.
fn with_own_addresses(page: Vec<u8>) -> Vec<u8> {
    const STARTS: [&[u8]; 6] =
        [b"src=\"", b"src='", b"href=\"", b"href='", b"url(\"", b"url("];
    let mut out = Vec::with_capacity(page.len());
    let mut rest = &page[..];
    while let Some(at) = rest.windows(7).position(|part| part.eq_ignore_ascii_case(b"file://")) {
        out.extend(&rest[..at]);
        let own = STARTS.iter().any(|start| {
            out.len() >= start.len() && out[out.len() - start.len()..].eq_ignore_ascii_case(start)
        });
        out.extend(if own { &b"/page/"[..] } else { &rest[at..at + 7] });
        rest = &rest[at + 7..]
    }
    out.extend(rest);
    out
}

fn read_page(path: &str, asked: Option<&str>) -> std::io::Result<Response<Cow<'static, [u8]>>> {
    let mut file = File::open(path)?;
    let length = file.metadata()?.len();
    let mime = mime(path);
    let mut answer = Response::new(Cow::Borrowed(&[][..]));
    let headers = answer.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(PAGE_POLICY));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    let media = mime.starts_with("video/") || mime.starts_with("audio/");
    if media {
        headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    }
    let mut data = Vec::new();
    match asked.filter(|_| media).and_then(|asked| range(asked, length)) {
        Some((from, size)) => {
            let place = format!("bytes {from}-{}/{length}", from + size - 1);
            headers.extend(HeaderValue::from_str(&place).ok().map(|v| (header::CONTENT_RANGE, v)));
            *answer.status_mut() = StatusCode::PARTIAL_CONTENT;
            file.seek(SeekFrom::Start(from))?;
            file.take(size).read_to_end(&mut data)?;
        }
        None => {
            file.read_to_end(&mut data)?;
            if mime == "text/html" {
                data = with_own_addresses(data)
            }
        }
    }
    *answer.body_mut() = data.into();
    Ok(answer)
}

/// The library for HEIC photos, which stays a file of its own that a reader may replace.
fn heif_library() -> Option<Response<Cow<'static, [u8]>>> {
    let file = std::env::current_exe().ok()?.with_file_name("resources").join("libheif.mjs");
    let answer = Response::builder().header(header::CONTENT_TYPE, "text/javascript");
    answer.body(std::fs::read(file).ok()?.into()).ok()
}

/// Answers https://tauri.localhost/page/ and then a file's address, in place of the app's files.
pub fn serve_page(request: Request<Vec<u8>>, response: &mut Response<Cow<'static, [u8]>>) {
    if request.uri().path() == "/libheif.mjs" {
        if let Some(library) = heif_library() {
            *response = library
        }
        return;
    }
    let Some(path) = request.uri().path().strip_prefix("/page") else { return };
    let asked = request.headers().get(header::RANGE).and_then(|value| value.to_str().ok());
    let page = file_of(path).and_then(|path| read_page(&path, asked).ok());
    *response = page.unwrap_or_else(|| {
        let mut missing = Response::new(Cow::Borrowed(&[][..]));
        *missing.status_mut() = StatusCode::NOT_FOUND;
        missing
    })
}

pub fn serve<R: Runtime>(
    context: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let asked_by_document = matches!(sender(context.webview_label()), Some(Sender::Doc(_)));
    let path = file_of(request.uri().path()).filter(|path| kind(path) == Kind::Image);
    std::thread::spawn(move || {
        let read = path.filter(|_| asked_by_document).and_then(|path| {
            let data = std::fs::read(&path).ok()?;
            Response::builder()
                .header("Content-Type", mime(&path))
                // A picture may change on disk while its document stays open.
                .header("Cache-Control", "no-store")
                .header("X-Content-Type-Options", "nosniff")
                .body(data)
                .ok()
        });
        let missing = || Response::builder().status(404).body(Vec::new()).expect("a plain answer");
        responder.respond(read.unwrap_or_else(missing))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_lead_to_drives_and_servers() {
        assert_eq!(file_of("//C:/%EA%B8%80%20a/b%23.png").unwrap(), "C:\\글 a\\b#.png");
        assert_eq!(file_of("/server/share/b.png").unwrap(), "\\\\server\\share\\b.png");
        assert_eq!(file_of("/"), None)
    }

    #[test]
    fn a_player_gets_the_part_it_asks_for() {
        assert_eq!(range("bytes=0-", 100), Some((0, 100)));
        assert_eq!(range("bytes=10-19", 100), Some((10, 10)));
        assert_eq!(range("bytes=90-500", 100), Some((90, 10)));
        assert_eq!(range("bytes=-5", 100), Some((95, 5)));
        assert_eq!(range("bytes=0-", 1 << 30), Some((0, PART)));
        for bad in ["bytes=100-", "bytes=5-2", "bytes=x-", "items=0-"] {
            assert_eq!(range(bad, 100), None, "{bad}")
        }
        assert_eq!(range("bytes=0-", 0), None)
    }

    #[test]
    fn addresses_of_files_in_a_page_stay_with_it() {
        let page = b"<img src=\"file:///C:/a.png\"> file:///C:/b <a href='FILE://s/c'>".to_vec();
        let own = String::from_utf8(with_own_addresses(page)).unwrap();
        assert_eq!(own, "<img src=\"/page//C:/a.png\"> file:///C:/b <a href='/page/s/c'>")
    }
}
