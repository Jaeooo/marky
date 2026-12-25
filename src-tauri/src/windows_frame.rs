//! Where a window opens and how big, as in src/main/window-size.ts, and what only Windows'
//! own functions can do to windows and pages.

use crate::{app::App, position::number, settings::write_file};
use serde_json::{json, Value};
use tauri::{Monitor, Webview, Window};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Share of the work area, then a floor and a ceiling so tiny and huge screens stay sensible.
type Preset = [(f64, f64); 3];
const SMALL: Preset = [(0.6, 0.7), (720., 520.), (1200., 860.)];
const MEDIUM: Preset = [(0.75, 0.85), (960., 640.), (1440., 1000.)];
const LARGE: Preset = [(0.9, 0.9), (960., 640.), (f64::INFINITY, f64::INFINITY)];

fn centered(area: Rect, width: f64, height: f64) -> Rect {
    let x = (area.x + (area.width - width) / 2.).round();
    Rect { x, y: (area.y + (area.height - height) / 2.).round(), width, height }
}

/// Enough of the window must land on some display to grab it again.
fn on_screen(rect: Rect, displays: &[Rect]) -> bool {
    displays.iter().any(|d| {
        let width = (rect.x + rect.width).min(d.x + d.width) - rect.x.max(d.x);
        let height = (rect.y + rect.height).min(d.y + d.height) - rect.y.max(d.y);
        width >= 100. && height >= 40.
    })
}

/// The saved bounds when remembering, else a share of the work area, centered; and whether
/// the window opens maximized.
fn window_bounds(mode: &str, area: Rect, displays: &[Rect], saved: Option<(Rect, bool)>) -> (Rect, bool) {
    if let Some(saved) = saved.filter(|(rect, _)| mode == "remember" && on_screen(*rect, displays)) {
        return saved;
    }
    let [share, min, max] = match mode {
        "small" => SMALL,
        "large" => LARGE,
        // Full opens maximized; un-maximizing lands on Medium.
        _ => MEDIUM,
    };
    let width = (area.width * share.0).clamp(min.0, max.0).min(area.width).round();
    let height = (area.height * share.1).clamp(min.1, max.1).min(area.height).round();
    (centered(area, width, height), mode == "full")
}

/// The home screen's compact size; the window grows to the setting once a file opens.
fn home_bounds(area: Rect) -> Rect {
    centered(area, area.width.min(1000.), area.height.min(740.))
}

/// Accepts only a well-formed saved window.
fn read_saved(value: &Value) -> Option<(Rect, bool)> {
    let at = |key: &str| value[key].as_f64();
    let rect = Rect { x: at("x")?, y: at("y")?, width: at("width")?, height: at("height")? };
    let sensible = rect.width >= 200. && rect.height >= 150.;
    sensible.then_some((rect, value["maximized"] == true))
}

/// A screen without its taskbar, in the units of the settings.
fn work_area(monitor: &Monitor) -> Rect {
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let at = area.position.to_logical::<f64>(scale);
    let size = area.size.to_logical::<f64>(scale);
    Rect { x: at.x, y: at.y, width: size.width, height: size.height }
}

impl App {
    fn setting_bounds(&self, area: Rect) -> (Rect, bool) {
        let monitors = self.tauri.available_monitors().unwrap_or_default();
        let displays: Vec<_> = monitors.iter().map(work_area).collect();
        let saved = std::fs::read(self.user_data.join("window-state.json")).ok();
        let saved = saved.and_then(|text| read_saved(&serde_json::from_slice(&text).ok()?));
        window_bounds(self.settings["windowSize"].as_str().unwrap_or(""), area, &displays, saved)
    }

    pub fn first_bounds(&self, with_file: bool) -> (Rect, bool) {
        let screen = self.tauri.primary_monitor().ok().flatten();
        let area = screen.as_ref().map(work_area);
        let area = area.unwrap_or(Rect { x: 0., y: 0., width: 1280., height: 720. });
        if with_file { self.setting_bounds(area) } else { (home_bounds(area), false) }
    }

    /// Remember the last window's size and place for the next one.
    pub fn save_window(&self, window: &Window, border: (f64, f64)) {
        let (Some(rect), Ok(scale)) = (normal_bounds(window), window.scale_factor()) else { return };
        let maximized = window.is_maximized().unwrap_or(false);
        let state = json!({
            "x": number((rect.x / scale).round()), "y": number((rect.y / scale).round()),
            "width": number(((rect.width - border.0) / scale).round()),
            "height": number(((rect.height - border.1) / scale).round()), "maximized": maximized
        });
        // Without it, the next window falls back to the size setting.
        let _ = write_file(&self.user_data.join("window-state.json"), &state.to_string());
    }

    pub fn grow_window(&mut self, doc: u32) {
        if let Some(win) = self.docs.get(&doc).map(|d| d.win) {
            self.grow_home(win)
        }
    }

    /// The first file opened from the home screen grows the window to the size setting.
    pub fn grow_home(&mut self, win: u32) {
        let Some(w) = self.wins.get_mut(&win) else { return };
        if !std::mem::take(&mut w.home_sized) {
            return;
        }
        let Some(window) = self.window(win) else { return };
        if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
            return;
        }
        let screen = window.current_monitor().ok().flatten();
        let Some(area) = screen.as_ref().map(work_area) else { return };
        let (rect, maximized) = self.setting_bounds(area);
        let test = self.test.is_some();
        if maximized && !test {
            let _ = window.maximize();
            return;
        }
        let shift = if test { -9000. } else { 0. };
        let _ = window.set_position(tauri::LogicalPosition::new(rect.x + shift, rect.y));
        let _ = window.set_size(tauri::LogicalSize::new(rect.width, rect.height));
    }
}

/// Where the window is, or will be again when it is no longer maximized, in pixels.
fn normal_bounds(window: &Window) -> Option<Rect> {
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowPlacement, WINDOWPLACEMENT};
    let length = size_of::<WINDOWPLACEMENT>() as u32;
    let mut placement = WINDOWPLACEMENT { length, ..Default::default() };
    unsafe { GetWindowPlacement(window.hwnd().ok()?, &mut placement) }.ok()?;
    let r = placement.rcNormalPosition;
    let (width, height) = ((r.right - r.left) as f64, (r.bottom - r.top) as f64);
    Some(Rect { x: r.left as f64, y: r.top as f64, width, height })
}

/// Whether the window is the one in use. Its pages have windows of their own, so the window
/// itself often has no keys while they do.
pub fn in_front(window: &Window) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    window.hwnd().is_ok_and(|own| own == unsafe { GetForegroundWindow() })
}

/// A window is made by the size of what is in it, but Windows tells where its edges are.
pub fn border_of(window: &Window) -> (f64, f64) {
    match (window.outer_size(), window.inner_size()) {
        (Ok(outer), Ok(inner)) => (
            outer.width as f64 - inner.width as f64,
            outer.height as f64 - inner.height as f64,
        ),
        _ => (0., 0.),
    }
}

/// Off the screen. A place given to a new window counts only when it is on one.
pub fn move_away(window: &Window) {
    let _ = window.set_position(tauri::PhysicalPosition::new(-20000, 0));
}

pub fn show_without_focus(window: &Window) {
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_SHOWNOACTIVATE};
    if let Ok(hwnd) = window.hwnd() {
        let _ = unsafe { ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE) };
    }
}

/// Puts a page above the others of its window.
pub fn raise(webview: Option<Webview>) {
    use windows::Win32::UI::WindowsAndMessaging::*;
    let Some(webview) = webview else { return };
    let _ = webview.with_webview(|page| unsafe {
        let mut own = Default::default();
        if page.controller().ParentWindow(&mut own).is_ok() {
            let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
            let _ = SetWindowPos(own, Some(HWND_TOP), 0, 0, 0, 0, flags);
        }
    });
}

/// Has the browser do something to a page that has no function of its own.
pub fn devtools(webview: &Webview, method: &'static str, args: Value) {
    let _ = webview.with_webview(move |page| unsafe {
        let method = windows::core::HSTRING::from(method);
        let args = windows::core::HSTRING::from(args.to_string());
        if let Ok(core) = page.controller().CoreWebView2() {
            let _ = core.CallDevToolsProtocolMethod(&method, &args, None);
        }
    });
}

/// The same, and tells what came of it.
pub fn devtools_answer(
    webview: &Webview,
    method: &str,
    args: Value,
    then: impl FnOnce(Option<Value>) + Send + 'static,
) {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler as Handler;
    use windows::core::HSTRING;
    let (method, args) = (HSTRING::from(method), HSTRING::from(args.to_string()));
    let _ = webview.with_webview(move |page| unsafe {
        let (finished, failed) = crate::app::once(then);
        let handler = Handler::create(Box::new(move |result, answer| {
            finished(result.ok().and_then(|()| serde_json::from_str(&answer).ok()));
            Ok(())
        }));
        let core = page.controller().CoreWebView2();
        if core.and_then(|core| core.CallDevToolsProtocolMethod(&method, &args, &handler)).is_err() {
            failed(None)
        }
    });
}

/// Tells the paths of files dropped on a page: src/tauri/keys.ts sends the files.
pub fn hear_dropped_files(webview: &Webview, mut tell: impl FnMut(Vec<String>) + Send + 'static) {
    use webview2_com::{take_pwstr, Microsoft::Web::WebView2::Win32::*, WebMessageReceivedEventHandler};
    use windows::core::{Interface, PWSTR};
    let _ = webview.with_webview(move |page| unsafe {
        let hear = WebMessageReceivedEventHandler::create(Box::new(move |_, message| {
            // The app's other messages come without files.
            let Some(message) = message else { return Ok(()) };
            let files = message.cast::<ICoreWebView2WebMessageReceivedEventArgs2>()?.AdditionalObjects();
            let Ok(files) = files else { return Ok(()) };
            let (mut count, mut paths) = (0, Vec::new());
            files.Count(&mut count)?;
            for index in 0..count {
                let Ok(file) = files.GetValueAtIndex(index)?.cast::<ICoreWebView2File>() else { continue };
                let mut path = PWSTR::null();
                file.Path(&mut path)?;
                paths.push(take_pwstr(path))
            }
            if !paths.is_empty() {
                tell(paths)
            }
            Ok(())
        }));
        if let Ok(core) = page.controller().CoreWebView2() {
            let _ = core.add_WebMessageReceived(&hear, &mut 0);
        }
    });
}

/// Leaves out what a browser adds to a page: its own menu, the address in the corner, and
/// swiping or pinching to other sizes and pages.
pub fn plain_page(webview: &Webview) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use windows::core::Interface;
    let _ = webview.with_webview(|page| {
        let plain = || -> windows::core::Result<()> {
            unsafe {
                let settings = page.controller().CoreWebView2()?.Settings()?;
                settings.SetAreDefaultContextMenusEnabled(false)?;
                settings.SetIsStatusBarEnabled(false)?;
                settings.cast::<ICoreWebView2Settings5>()?.SetIsPinchZoomEnabled(false)?;
                settings.cast::<ICoreWebView2Settings6>()?.SetIsSwipeNavigationEnabled(false)
            }
        };
        if let Err(error) = plain() {
            eprintln!("could not set a page up: {error}")
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect { x, y, width, height }
    }
    const LAPTOP: Rect = rect(0., 0., 1707., 1067.);
    const QHD: Rect = rect(0., 0., 2560., 1400.);
    const TINY: Rect = rect(0., 0., 800., 560.);

    #[test]
    fn presets_take_a_share_of_the_work_area() {
        let size = |mode, area| window_bounds(mode, area, &[area], None).0;
        assert_eq!(size("medium", LAPTOP), rect(214., 80., 1280., 907.));
        assert_eq!((size("medium", QHD).width, size("medium", QHD).height), (1440., 1000.));
        assert_eq!(size("large", QHD).width, 2304.);
        assert_eq!(window_bounds("full", LAPTOP, &[LAPTOP], None), (size("medium", LAPTOP), true));
        assert_eq!((size("medium", TINY).width, size("medium", TINY).height), (800., 560.));
        assert_eq!(home_bounds(LAPTOP), rect(354., 164., 1000., 740.));
        assert_eq!(home_bounds(TINY), TINY)
    }

    #[test]
    fn a_remembered_window_must_be_on_a_screen() {
        let saved = |x| Some((rect(x, 50., 1000., 700.), true));
        let bounds = |mode, saved| window_bounds(mode, LAPTOP, &[LAPTOP], saved);
        let medium = bounds("medium", None);
        assert_eq!(bounds("remember", saved(100.)), saved(100.).unwrap());
        assert_eq!(bounds("remember", saved(5000.)), medium);
        assert_eq!(bounds("remember", None), medium);
        assert!(!bounds("small", saved(100.)).1)
    }

    #[test]
    fn a_damaged_window_file_is_ignored() {
        let good = json!({ "x": 1, "y": 2, "width": 800, "height": 600 });
        assert_eq!(read_saved(&good), Some((rect(1., 2., 800., 600.), false)));
        for bad in [
            json!(null),
            json!("x"),
            json!({ "x": 1, "y": 2, "width": "a", "height": 600 }),
            json!({ "x": 0, "y": 0, "width": 10, "height": 10 }),
        ] {
            assert_eq!(read_saved(&bad), None)
        }
    }
}
