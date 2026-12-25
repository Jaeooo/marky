//! Pictures a Markdown document shows from the disk. The app's pages are not `file:` pages,
//! so they ask for them here: https://munifile.localhost/ and then the file's address.

use crate::{ipc::{sender, Sender}, links::{extension, kind, Kind}};
use tauri::{http::{Request, Response}, Runtime, UriSchemeContext, UriSchemeResponder};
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
        _ => "application/octet-stream",
    }
}

/// `/` and then what follows `file://`: a drive's path or a server's name.
fn file_of(path: &str) -> Option<String> {
    let url = Url::parse(&format!("file://{}", path.strip_prefix('/')?)).ok()?;
    url.to_file_path().ok()?.to_str().map(str::to_owned)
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
}
