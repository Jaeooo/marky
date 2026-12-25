//! A light or dark change, animated once for the whole window: a picture of the old look lies
//! over the window while its pages draw the new one, then sweeps away from the left.

use crate::{
    app::{after, post, App},
    ipc::Sender,
};
use std::{collections::HashSet, sync::mpsc, time::{Duration, Instant}};
use windows::{
    core::w,
    Win32::{
        Foundation::{COLORREF, HWND, POINT, RECT, SIZE},
        Graphics::{Dwm::DwmFlush, Gdi::*},
        Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS},
        UI::WindowsAndMessaging::*,
    },
};

/// Keep in step with --duration-theme and --ease-ui in tokens.css.
const DURATION: f64 = 0.4;
/// How long to wait for the pages to draw the new theme before uncovering anyway.
const PAINT_TIMEOUT_MS: u64 = 1000;
/// Longest wait for the picture; the theme then changes without the sweep.
const SHOW_TIMEOUT: Duration = Duration::from_millis(250);

pub struct Sweep {
    /// Tells it from a later one of the same window.
    number: u32,
    /// Pages that have not drawn the new theme yet.
    waiting: HashSet<String>,
    /// Starts the sweep; dropped, it takes the picture away at once.
    go: mpsc::Sender<()>,
}

impl App {
    /// Covers a window with a picture of itself before the theme is sent. It just switches when
    /// it does not show, when Windows' animations are off, or while it still sweeps.
    pub fn cover_for_theme(&mut self, win: u32) {
        if self.sweeps.remove(&win).is_some() {
            return;
        }
        let (Some(window), Some(w)) = (self.window(win), self.wins.get(&win)) else { return };
        let shown = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(true);
        if !shown || !animations_on() {
            return;
        }
        let Ok(hwnd) = window.hwnd().map(|hwnd| hwnd.0 as isize) else { return };
        let round = if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
            0
        } else {
            (8. * window.scale_factor().unwrap_or(1.)).round() as i32
        };
        let mut waiting: HashSet<String> = w.shown().iter().map(|doc| format!("doc-{doc}")).collect();
        waiting.insert(format!("bar-{win}"));
        waiting.retain(|label| self.pages.contains_key(label));
        let number = self.next_id();
        let (go, started) = mpsc::channel();
        let (ready, is_ready) = mpsc::channel();
        std::thread::spawn(move || {
            if let Some(cover) = Cover::over(HWND(hwnd as *mut _), round) {
                let _ = ready.send(());
                cover.wait_and_sweep(started)
            }
            post(move |app| {
                if app.sweeps.get(&win).is_some_and(|sweep| sweep.number == number) {
                    app.sweeps.remove(&win);
                }
            })
        });
        if is_ready.recv_timeout(SHOW_TIMEOUT).is_ok() {
            self.sweeps.insert(win, Sweep { number, waiting, go });
            after(PAINT_TIMEOUT_MS, move |app| {
                if let Some(sweep) = app.sweeps.get(&win).filter(|sweep| sweep.number == number) {
                    let _ = sweep.go.send(());
                }
            })
        }
    }

    /// A page reports that it has drawn the new theme.
    pub fn theme_painted(&mut self, from: Sender) {
        let (win, label) = match from {
            Sender::Bar(win) => (win, format!("bar-{win}")),
            Sender::Doc(doc) => match self.docs.get(&doc) {
                Some(d) => (d.win, format!("doc-{doc}")),
                None => return,
            },
            Sender::Output(_) => return,
        };
        let Some(sweep) = self.sweeps.get_mut(&win) else { return };
        if sweep.waiting.remove(&label) && sweep.waiting.is_empty() {
            let _ = sweep.go.send(());
        }
    }
}

fn animations_on() -> bool {
    let mut on = windows::core::BOOL(1);
    let on_at = Some(&mut on as *mut _ as *mut _);
    let _ = unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, on_at, Default::default()) };
    on.as_bool()
}

/// The picture of a window, in a window of its own right above it.
struct Cover {
    hwnd: HWND,
    picture: HDC,
    bitmap: HBITMAP,
    at: POINT,
    size: SIZE,
}

impl Cover {
    /// `round`: the radius of the window's corners, which the picture must leave out.
    fn over(owner: HWND, round: i32) -> Option<Cover> {
        unsafe {
            let (mut at, mut client) = (POINT::default(), RECT::default());
            GetClientRect(owner, &mut client).ok()?;
            ClientToScreen(owner, &mut at).ok().ok()?;
            let size = SIZE { cx: client.right, cy: client.bottom };
            if size.cx < 1 || size.cy < 1 {
                return None;
            }
            let header = BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size.cx,
                biHeight: -size.cy,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            };
            let info = BITMAPINFO { bmiHeader: header, ..Default::default() };
            let mut bits = std::ptr::null_mut();
            let bitmap = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0).ok()?;
            let picture = CreateCompatibleDC(None);
            SelectObject(picture, bitmap.into());
            let mut cover = Cover { hwnd: HWND::default(), picture, bitmap, at, size };
            // The client area, with what the browser's processes have drawn in it.
            const CLIENT_AND_CONTENT: PRINT_WINDOW_FLAGS = PRINT_WINDOW_FLAGS(3);
            if !PrintWindow(owner, picture, CLIENT_AND_CONTENT).as_bool() {
                return None;
            }
            let _ = GdiFlush();
            let pixels = std::slice::from_raw_parts_mut(
                bits as *mut u32,
                size.cx as usize * size.cy as usize,
            );
            for (at, pixel) in pixels.iter_mut().enumerate() {
                let (x, y) = (at as i32 % size.cx, at as i32 / size.cx);
                // Distance into the nearest corner's square, from the middle of its circle.
                let far = |v: i32, most: i32| (round - v).max(v - (most - 1 - round)).max(0);
                let (dx, dy) = (far(x, size.cx), far(y, size.cy));
                *pixel = if dx * dx + dy * dy > round * round { 0 } else { *pixel | 0xff00_0000 }
            }
            cover.hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                w!("STATIC"),
                None,
                WS_POPUP,
                at.x,
                at.y,
                size.cx,
                size.cy,
                Some(owner),
                None,
                None,
                None,
            )
            .ok()?;
            cover.draw(0)?;
            let _ = ShowWindow(cover.hwnd, SW_SHOWNOACTIVATE);
            let _ = DwmFlush();
            Some(cover)
        }
    }

    /// The picture without `gone` pixels at its left.
    fn draw(&self, gone: i32) -> Option<()> {
        let at = POINT { x: self.at.x + gone, y: self.at.y };
        let size = SIZE { cx: self.size.cx - gone, cy: self.size.cy };
        let from = POINT { x: gone, y: 0 };
        let blend = BLENDFUNCTION {
            BlendOp: AC_SRC_OVER as u8,
            SourceConstantAlpha: 255,
            AlphaFormat: AC_SRC_ALPHA as u8,
            ..Default::default()
        };
        let (at, size, from) = (Some(&at as _), Some(&size as _), Some(&from as _));
        let none = COLORREF(0);
        let blend = Some(&blend as _);
        unsafe {
            UpdateLayeredWindow(self.hwnd, None, at, size, Some(self.picture), from, none, blend, ULW_ALPHA)
        }
        .ok()
    }

    fn wait_and_sweep(self, started: mpsc::Receiver<()>) {
        loop {
            answer_windows();
            match started.recv_timeout(Duration::from_millis(5)) {
                Ok(()) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
        let start = Instant::now();
        loop {
            let time = start.elapsed().as_secs_f64() / DURATION;
            let gone = (ease(time) * self.size.cx as f64).round() as i32;
            // A newer change of theme drops the sender: it shows at once.
            let stopped = matches!(started.try_recv(), Err(mpsc::TryRecvError::Disconnected));
            if time >= 1. || gone >= self.size.cx || stopped || self.draw(gone).is_none() {
                return;
            }
            answer_windows();
            let _ = unsafe { DwmFlush() };
        }
    }
}

impl Drop for Cover {
    fn drop(&mut self) {
        unsafe {
            if !self.hwnd.is_invalid() {
                let _ = DestroyWindow(self.hwnd);
            }
            let _ = DeleteDC(self.picture);
            let _ = DeleteObject(self.bitmap.into());
        }
    }
}

/// Windows waits for each window to answer its messages.
fn answer_windows() {
    let mut message = MSG::default();
    unsafe {
        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
            DispatchMessageW(&message);
        }
    }
}

/// `cubic-bezier(0.2, 0, 0, 1)` at a time from 0 to 1.
fn ease(time: f64) -> f64 {
    let curve = |a: f64, b: f64, t: f64| {
        let u = 1. - t;
        3. * u * u * t * a + 3. * u * t * t * b + t * t * t
    };
    let (mut low, mut high) = (0., 1.);
    for _ in 0..30 {
        let middle = (low + high) / 2.;
        if curve(0.2, 0., middle) < time { low = middle } else { high = middle }
    }
    curve(0., 1., low)
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_sweep_begins_and_ends_with_the_window_and_is_fast_at_first() {
        assert!(super::ease(0.) < 1e-6 && super::ease(1.) > 1. - 1e-6);
        assert!(super::ease(0.5) > 0.8);
        assert!((1..100).all(|i| super::ease(i as f64 / 100.) >= super::ease((i - 1) as f64 / 100.)))
    }
}
