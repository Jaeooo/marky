//! The user's own Claude Code and Codex: where they are, who is signed in, and running them.

use crate::app::wait;
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{self, BufRead, BufReader, Read, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

pub const CLAUDE: &str = "claude-code";
pub const CODEX: &str = "codex";

pub fn home() -> PathBuf {
    env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default()
}

/// The executable of a provider's CLI, or none when it isn't installed.
pub fn find_command(provider: &str) -> Option<PathBuf> {
    let name = if provider == CLAUDE { "claude" } else { provider };
    let path = env::var_os("PATH").unwrap_or_default();
    // Where installers put the CLIs when a GUI app's PATH may not include them.
    let npm = PathBuf::from(env::var_os("APPDATA").unwrap_or_default()).join("npm");
    find_in(env::split_paths(&path).chain([home().join(".local").join("bin"), npm]), name)
}

fn find_in(folders: impl Iterator<Item = PathBuf>, name: &str) -> Option<PathBuf> {
    folders
        .filter(|folder| !folder.as_os_str().is_empty())
        .flat_map(|folder| [folder.join(format!("{name}.exe")), folder.join(format!("{name}.cmd"))])
        .find(|file| file.exists())
}

/// The CLI with pipes and no window. npm installs a .cmd shim, which the standard library
/// starts through a shell; the arguments are fixed flags, and the user's text goes through stdin.
fn start(command: &Path, args: &[String], folder: Option<&Path>) -> io::Result<Child> {
    let mut start = Command::new(command);
    start.args(args).creation_flags(CREATE_NO_WINDOW.0);
    start.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    // The markers a parent Claude Code session sets change how a nested `claude` behaves when
    // Muni itself was started from one.
    for key in ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT"] {
        start.env_remove(key);
    }
    if let Some(folder) = folder {
        start.current_dir(folder);
    }
    start.spawn()
}

/// All that comes out of a stream, read on a thread of its own.
fn read_all(stream: Option<impl Read + Send + 'static>) -> thread::JoinHandle<String> {
    thread::spawn(move || {
        let mut data = Vec::new();
        let _ = stream.map(|mut stream| stream.read_to_end(&mut data));
        String::from_utf8_lossy(&data).into_owned()
    })
}

/// Ends a program and all it started: a CLI's shim runs it under cmd.exe.
fn end_tree(pid: u32) {
    let ended = Command::new("taskkill")
        .args(["/pid", &pid.to_string(), "/T", "/F"])
        .creation_flags(CREATE_NO_WINDOW.0)
        .output();
    if let Err(error) = ended {
        eprintln!("could not stop the model: {error}")
    }
}

/// What a question runs in, so that it can be stopped at any moment.
#[derive(Default)]
pub struct Running(Mutex<(bool, Option<u32>)>);

impl Running {
    pub fn stopped(&self) -> bool {
        self.0.lock().unwrap().0
    }

    /// Ends the run, or keeps it from starting.
    pub fn stop(&self) {
        let mut state = self.0.lock().unwrap();
        state.0 = true;
        if let Some(pid) = state.1 {
            thread::spawn(move || end_tree(pid));
        }
    }

    /// Runs a CLI to its end and gives each JSON line as it arrives; returns whether it ended
    /// well, and what it wrote to stderr.
    pub fn run(
        &self,
        command: &Path,
        args: &[String],
        folder: &Path,
        input: String,
        mut on_line: impl FnMut(Value),
    ) -> io::Result<(bool, String)> {
        let mut child = {
            let mut state = self.0.lock().unwrap();
            // Stopped while the document was being read.
            if state.0 {
                return Err(io::ErrorKind::Interrupted.into());
            }
            let child = start(command, args, Some(folder))?;
            state.1 = Some(child.id());
            child
        };
        let errors = read_all(child.stderr.take());
        // On a thread, as the CLI may answer before it has read everything.
        let stdin = child.stdin.take();
        thread::spawn(move || stdin.map(|mut stdin| stdin.write_all(input.as_bytes())));
        if let Some(out) = child.stdout.take() {
            for line in BufReader::new(out).split(b'\n').map_while(Result::ok) {
                if let Ok(event) = serde_json::from_slice(&line) {
                    on_line(event)
                }
            }
        }
        let errors = errors.join().unwrap_or_default();
        let ended = child.wait();
        self.0.lock().unwrap().1 = None;
        Ok((ended?.success(), errors))
    }
}

/// A short command's end and output (stdout and stderr), or none when it can't run.
fn capture(command: &Path, args: &[&str]) -> Option<(bool, String)> {
    let args: Vec<_> = args.iter().map(|arg| arg.to_string()).collect();
    let mut child = start(command, &args, None).ok()?;
    drop(child.stdin.take());
    // Both streams: `codex login status` writes to stderr.
    let (out, errors) = (read_all(child.stdout.take()), read_all(child.stderr.take()));
    let deadline = Instant::now() + Duration::from_secs(15);
    let ended = loop {
        match child.try_wait().ok()? {
            Some(status) => break status.success(),
            None if Instant::now() > deadline => {
                end_tree(child.id());
                break false;
            }
            None => thread::sleep(Duration::from_millis(30)),
        }
    };
    Some((ended, out.join().unwrap_or_default() + &errors.join().unwrap_or_default()))
}

/// Deletes a conversation's session from the user's Codex history.
pub fn delete_codex_session(id: &str) {
    if let (Some(command), Ok(id)) = (find_command(CODEX), uuid::Uuid::try_parse(id)) {
        capture(&command, &["delete", "--force", &id.to_string()]);
    }
}

fn claude_status(out: &str) -> Option<Value> {
    // The JSON object, apart from any warning on stderr.
    let auth: Value = serde_json::from_str(out.get(out.find('{')?..=out.rfind('}')?)?).ok()?;
    let mut status = json!({ "signedIn": auth["loggedIn"] == true });
    if let Some(email) = auth["email"].as_str().filter(|email| !email.is_empty()) {
        let plan = auth["subscriptionType"].as_str().filter(|plan| !plan.is_empty());
        status["account"] = (email.to_owned() + &plan.map(|plan| format!(" ({plan})")).unwrap_or_default()).into()
    }
    Some(status)
}

fn codex_status(ended: bool, out: &str) -> Value {
    // Prints e.g. "Logged in using ChatGPT", and exits non-zero when signed out.
    if !ended || !out.to_lowercase().contains("logged in") {
        return json!({ "signedIn": false });
    }
    let (out, start) = (out.trim(), "logged in using");
    let named = out.get(..start.len()).is_some_and(|begin| begin.eq_ignore_ascii_case(start));
    json!({ "signedIn": true, "account": if named { out[start.len()..].trim_start() } else { out } })
}

fn status(provider: &str) -> Value {
    let command = find_command(provider);
    let mut status = match &command {
        None => json!({ "signedIn": false }),
        Some(command) if provider == CLAUDE => {
            let out = capture(command, &["auth", "status", "--json"]).unwrap_or_default().1;
            claude_status(&out).unwrap_or_else(|| json!({ "signedIn": false }))
        }
        Some(command) => {
            let (ended, out) = capture(command, &["login", "status"]).unwrap_or_default();
            codex_status(ended, &out)
        }
    };
    status["provider"] = provider.into();
    status["installed"] = command.is_some().into();
    status
}

/// Whether each CLI is installed and signed in, and as whom.
pub fn statuses() -> Value {
    let claude = thread::spawn(|| status(CLAUDE));
    let codex = status(CODEX);
    json!([claude.join().unwrap_or_default(), codex])
}

/// A picker value's parts, or none when it isn't one. The name goes on a command line, so only
/// characters no shell or option parser reads specially are let through.
pub fn parse_model(value: &str) -> Option<(&'static str, &str)> {
    let (provider, model) = value.split_once(':')?;
    let provider = [CLAUDE, CODEX].into_iter().find(|own| *own == provider)?;
    let safe = model.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c));
    (safe && !model.starts_with('-')).then_some((provider, model))
}

/// The models Codex offers this account, from the catalog it keeps; its own default without one.
fn codex_models(home: &Path) -> Vec<Value> {
    let catalog = fs::read(home.join("models_cache.json")).ok().and_then(|data| serde_json::from_slice(&data).ok());
    let catalog: Value = catalog.unwrap_or_default();
    let listed = catalog["models"].as_array().into_iter().flatten().filter(|model| model["visibility"] == "list");
    let models = listed.filter_map(|model| {
        let slug = model["slug"].as_str()?;
        let value = format!("codex:{slug}");
        parse_model(&value)?;
        Some(json!({ "value": value, "provider": CODEX, "name": model["display_name"].as_str().unwrap_or(slug) }))
    });
    let models: Vec<_> = models.collect();
    if models.is_empty() { vec![json!({ "value": "codex:", "provider": CODEX, "name": "Codex" })] } else { models }
}

/// Every model of the CLIs installed here.
pub fn available_models() -> Value {
    let mut models = Vec::new();
    if find_command(CLAUDE).is_some() {
        // Claude Code's aliases, each for the newest model of its family.
        for name in ["Opus", "Sonnet", "Haiku", "Fable"] {
            let value = format!("{CLAUDE}:{}", name.to_lowercase());
            models.push(json!({ "value": value, "provider": CLAUDE, "name": name }))
        }
    }
    if find_command(CODEX).is_some() {
        let folder = env::var_os("CODEX_HOME").map(PathBuf::from);
        models.extend(codex_models(&folder.unwrap_or_else(|| home().join(".codex"))))
    }
    models.into()
}

/// A document's text for a prompt, asked for from a thread of its own; none for a picture, audio
/// or video.
pub fn read_text(doc: u32, path: &str) -> Result<Option<String>, String> {
    let path = path.to_owned();
    let text = wait(move |app, tell| {
        app.prompt_text(doc, path, move |_, text| {
            let _ = tell.send(text);
        })
    });
    text.unwrap_or_else(|| Err("Muni is closing".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> PathBuf {
        let folder = env::temp_dir().join(format!("muni-cli-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn a_cli_is_found_in_the_first_folder_that_has_it() {
        let folder = folder();
        fs::write(folder.join("fakecli.cmd"), "").unwrap();
        let find = |name| find_in([PathBuf::new(), "nowhere".into(), folder.clone()].into_iter(), name);
        assert_eq!(find("fakecli"), Some(folder.join("fakecli.cmd")));
        assert_eq!(find("no-such-cli"), None);
        fs::remove_dir_all(&folder).unwrap()
    }

    #[test]
    fn a_picker_value_names_a_known_provider_and_a_safe_model() {
        assert_eq!(parse_model("codex:gpt-5.6-luna"), Some((CODEX, "gpt-5.6-luna")));
        assert_eq!(parse_model("codex:"), Some((CODEX, "")));
        for bad in ["other:opus", "codex", "codex:a&calc", "codex:--yolo", "codex:a b", "codex:a\n"] {
            assert_eq!(parse_model(bad), None)
        }
    }

    #[test]
    fn codex_offers_its_listed_models_or_its_default() {
        let folder = folder();
        let values = || codex_models(&folder).iter().map(|model| model["value"].clone()).collect::<Vec<_>>();
        assert_eq!(values(), ["codex:"]);
        let models = json!({ "models": [
            { "slug": "gpt-a", "display_name": "GPT-A", "visibility": "list" },
            { "slug": "gpt-b", "visibility": "hide" }
        ]});
        fs::write(folder.join("models_cache.json"), models.to_string()).unwrap();
        assert_eq!(values(), ["codex:gpt-a"]);
        fs::remove_dir_all(&folder).unwrap()
    }

    #[test]
    fn the_account_is_read_from_what_the_clis_print() {
        let claude = claude_status("{\"loggedIn\":true,\"email\":\"a@b.c\",\"subscriptionType\":\"max\"}\nwarning").unwrap();
        assert_eq!(claude, json!({ "signedIn": true, "account": "a@b.c (max)" }));
        assert_eq!(claude_status("no"), None);
        assert_eq!(codex_status(true, "Logged in using ChatGPT\n"), json!({ "signedIn": true, "account": "ChatGPT" }));
        assert_eq!(codex_status(false, "Not logged in"), json!({ "signedIn": false }));
    }

    #[test]
    fn a_stopped_question_starts_nothing() {
        let running = Running::default();
        running.stop();
        let ran = running.run(Path::new("no-such.exe"), &[], Path::new("."), String::new(), |_| ());
        assert_eq!(ran.unwrap_err().kind(), io::ErrorKind::Interrupted)
    }
}
