//! What the app does in messages of its windows. A menu, one of Windows' own, runs a loop
//! on the window's thread until it is closed; called from tauri's event handler it would hold
//! up everything else that is to happen on that thread.

use crate::{
    app::{post, App},
    menu::{Does, Item, Mark},
};
use tauri::Window;
use windows::{
    core::{s, w, HSTRING, PCSTR},
    Win32::{
        Foundation::{HANDLE, HWND, LPARAM, LRESULT, POINT, WPARAM},
        Graphics::Gdi::ClientToScreen,
        System::LibraryLoader::{GetProcAddress, LoadLibraryW},
        UI::{
            Input::KeyboardAndMouse::SetFocus,
            Shell::{DefSubclassProc, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    },
};

type Run = Box<dyn FnOnce(&mut App) + Send>;

struct Request {
    items: Vec<Item>,
    /// In the window, in pixels; none for the mouse.
    at: Option<(i32, i32)>,
    dark: bool,
    then: Box<dyn FnOnce(&mut App, Option<Run>) + Send>,
}

const SHOW: u32 = WM_APP + 77;

/// Hears a new window's messages. tauri tells of the focus of its pages as if it were the
/// window's, so the app would answer its own calls without end.
pub fn listen(window: &Window, win: u32) {
    let own = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(hwnd) = own.hwnd() {
            let _ = unsafe { SetWindowSubclass(hwnd, Some(on_message), 77, win as usize) };
        }
    });
}

/// `then` gets what the reader chose, once the menu is closed.
pub fn show(
    window: &Window,
    dark: bool,
    items: Vec<Item>,
    at: Option<(f64, f64)>,
    then: impl FnOnce(&mut App, Option<Run>) + Send + 'static,
) {
    let scale = window.scale_factor().unwrap_or(1.);
    let at = at.map(|(x, y)| ((x * scale).round() as i32, (y * scale).round() as i32));
    let request = Box::new(Request { items, at, dark, then: Box::new(then) });
    let own = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = own.hwnd() else { return };
        unsafe {
            let request = Box::into_raw(request);
            if PostMessageW(Some(hwnd), SHOW, WPARAM(0), LPARAM(request as isize)).is_err() {
                drop(Box::from_raw(request))
            }
        }
    });
}

extern "system" fn on_message(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _: usize,
    win: usize,
) -> LRESULT {
    if message == WM_ACTIVATE {
        let how = (wparam.0 & 0xffff) as u32;
        if how != WA_INACTIVE {
            post(move |app| app.window_focused(win as u32, how == WA_CLICKACTIVE))
        }
    }
    if message != SHOW {
        return unsafe { DefSubclassProc(hwnd, message, wparam, lparam) };
    }
    // Only `show` sends this message, with a request that is then this function's.
    let Request { items, at: place, dark, then } = *unsafe { Box::from_raw(lparam.0 as *mut Request) };
    let mut runs = Vec::new();
    let chosen = unsafe {
        color_menus(dark);
        match fill(items, &mut runs) {
            Ok(menu) => {
                let mut at = POINT::default();
                match place {
                    Some((x, y)) => {
                        at = POINT { x, y };
                        let _ = ClientToScreen(hwnd, &mut at);
                    }
                    None => {
                        let _ = GetCursorPos(&mut at);
                    }
                }
                hold_keys(hwnd);
                let flags = TPM_RETURNCMD | TPM_RIGHTBUTTON;
                let chosen = TrackPopupMenuEx(menu, flags.0, at.x, at.y, hwnd, None);
                let _ = DestroyMenu(menu);
                chosen.0 as usize
            }
            Err(error) => {
                eprintln!("could not show a menu: {error}");
                0
            }
        }
    };
    let run = (chosen > 0 && chosen <= runs.len()).then(|| runs.swap_remove(chosen - 1));
    post(move |app| then(app, run));
    LRESULT(0)
}

/// The keys go to the menu only while a window of this thread has them, and the pages' windows
/// are the browser's. The main window would hand them on to its pages at once, so an empty one
/// in it takes them.
unsafe fn hold_keys(hwnd: HWND) {
    let name = w!("MuniKeys");
    let mut holder = HWND(GetPropW(hwnd, name).0);
    if holder.is_invalid() {
        let style = WS_CHILD | WS_VISIBLE;
        let made = CreateWindowExW(
            Default::default(), w!("STATIC"), None, style, 0, 0, 0, 0, Some(hwnd), None, None, None,
        );
        let Ok(made) = made else { return };
        let _ = SetPropW(hwnd, name, Some(HANDLE(made.0)));
        holder = made
    }
    let _ = SetFocus(Some(holder));
}

/// Each item that does something is numbered by its place in `runs`, from 1.
unsafe fn fill(items: Vec<Item>, runs: &mut Vec<Run>) -> windows::core::Result<HMENU> {
    let menu = CreatePopupMenu()?;
    for item in items {
        if let Does::Separator = item.does {
            AppendMenuW(menu, MF_SEPARATOR, 0, None)?;
            continue;
        }
        let mut flags = if item.enabled { MF_STRING } else { MF_STRING | MF_GRAYED };
        if matches!(item.mark, Mark::Check(true) | Mark::Radio(true)) {
            flags |= MF_CHECKED
        }
        let key = if item.key.is_empty() { String::new() } else { format!("\t{}", item.key) };
        let text = HSTRING::from(item.label + &key);
        let id = match item.does {
            Does::Open(inner) => {
                flags |= MF_POPUP;
                fill(inner, runs)?.0 as usize
            }
            Does::Run(run) => {
                runs.push(run);
                runs.len()
            }
            Does::Separator => 0,
        };
        AppendMenuW(menu, flags, id, &text)?;
        if let Mark::Radio(_) = item.mark {
            let info = MENUITEMINFOW {
                cbSize: size_of::<MENUITEMINFOW>() as u32,
                fMask: MIIM_FTYPE,
                fType: MFT_RADIOCHECK,
                ..Default::default()
            };
            let last = GetMenuItemCount(Some(menu)) - 1;
            SetMenuItemInfoW(menu, last as u32, true, &info)?
        }
    }
    Ok(menu)
}

/// Menus in the app's own theme, not in Windows'. The functions have numbers only, and every
/// program with dark menus uses them; without them menus stay light.
unsafe fn color_menus(dark: bool) {
    let Ok(library) = LoadLibraryW(w!("uxtheme.dll")) else { return };
    let numbered = |number: usize| GetProcAddress(library, PCSTR(number as *const u8));
    // Absent before Windows 10 1903, where 135 is another function.
    if GetProcAddress(library, s!("OpenThemeData")).is_none() {
        return;
    }
    if let (Some(prefer), Some(flush)) = (numbered(135), numbered(136)) {
        let prefer: extern "system" fn(i32) -> i32 = std::mem::transmute(prefer);
        let flush: extern "system" fn() = std::mem::transmute(flush);
        const FORCE_DARK: i32 = 2;
        const FORCE_LIGHT: i32 = 3;
        prefer(if dark { FORCE_DARK } else { FORCE_LIGHT });
        flush()
    }
}
