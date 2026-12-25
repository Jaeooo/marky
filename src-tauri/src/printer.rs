//! Windows' print dialog, and printing a page as it was answered.

use crate::app::once;
use std::ffi::c_void;
use tauri::Webview;
use webview2_com::{Microsoft::Web::WebView2::Win32::*, PrintCompletedHandler};
use windows::{
    core::{Interface, HSTRING, PCWSTR},
    Win32::{
        Foundation::{GlobalFree, HGLOBAL, HWND},
        Graphics::Gdi::*,
        System::{Com::*, Memory::*},
        UI::Controls::Dialogs::*,
    },
};

/// What the reader chose.
#[derive(Debug, PartialEq)]
pub struct Printing {
    printer: String,
    copies: i32,
    collate: bool,
    color: bool,
    /// 1 for one side, 2 for turning at the long edge, 3 at the short one.
    sides: i16,
    /// The paper in inches as it lies: wider than high for landscape.
    paper: (f64, f64),
    /// `1-3,7`; empty for all.
    pages: String,
}

fn page_ranges(ranges: &[PRINTPAGERANGE]) -> String {
    let texts = ranges.iter().map(|range| format!("{}-{}", range.nFromPage, range.nToPage));
    texts.collect::<Vec<_>>().join(",")
}

/// The dialog's own memory, until it is read.
struct Memory(HGLOBAL);

impl Memory {
    unsafe fn read<T>(&self, read: impl FnOnce(*const c_void) -> T) -> Option<T> {
        let at = GlobalLock(self.0);
        let value = (!at.is_null()).then(|| read(at));
        let _ = GlobalUnlock(self.0);
        value
    }
}

impl Drop for Memory {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            let _ = unsafe { GlobalFree(Some(self.0)) };
        }
    }
}

/// None when the reader closed the dialog. Blocks: not for the window's own thread.
pub fn ask(owner: Option<isize>) -> Result<Option<Printing>, String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let mut ranges = [PRINTPAGERANGE { nFromPage: 1, nToPage: 1 }; 32];
        let mut dialog = PRINTDLGEXW {
            lStructSize: size_of::<PRINTDLGEXW>() as u32,
            hwndOwner: HWND(owner.unwrap_or(0) as *mut _),
            Flags: PD_RETURNDC
                | PD_USEDEVMODECOPIESANDCOLLATE
                | PD_NOSELECTION
                | PD_NOCURRENTPAGE
                | PD_HIDEPRINTTOFILE,
            nMaxPageRanges: ranges.len() as u32,
            lpPageRanges: ranges.as_mut_ptr(),
            nMinPage: 1,
            nMaxPage: 9999,
            nCopies: 1,
            nStartPage: START_PAGE_GENERAL,
            ..Default::default()
        };
        let shown = PrintDlgExW(&mut dialog);
        let (mode, names) = (Memory(dialog.hDevMode), Memory(dialog.hDevNames));
        let paper = {
            let size = |all, per_inch| {
                f64::from(GetDeviceCaps(Some(dialog.hDC), all)) / f64::from(GetDeviceCaps(Some(dialog.hDC), per_inch).max(1))
            };
            (size(PHYSICALWIDTH, LOGPIXELSX), size(PHYSICALHEIGHT, LOGPIXELSY))
        };
        if !dialog.hDC.is_invalid() {
            let _ = DeleteDC(dialog.hDC);
        }
        shown.map_err(|error| error.message())?;
        if dialog.dwResultAction != PD_RESULT_PRINT {
            return Ok(None);
        }
        let printer = names.read(|at| {
            let device = usize::from((*at.cast::<DEVNAMES>()).wDeviceOffset);
            PCWSTR(at.cast::<u16>().add(device)).to_string().unwrap_or_default()
        });
        let mode = mode.read(|at| *at.cast::<DEVMODEW>());
        let (Some(printer), Some(mode)) = (printer, mode) else { return Ok(None) };
        let some = dialog.Flags.contains(PD_PAGENUMS);
        Ok(Some(Printing {
            printer,
            copies: i32::from(mode.Anonymous1.Anonymous1.dmCopies.max(1)),
            collate: mode.dmCollate == DMCOLLATE_TRUE,
            color: mode.dmColor != DMCOLOR_MONOCHROME,
            sides: mode.dmDuplex.0,
            paper,
            pages: if some { page_ranges(&ranges[..dialog.nPageRanges as usize]) } else { String::new() },
        }))
    }
}

/// Tells what went wrong, or nothing.
pub fn print_to(page: &Webview, chosen: Printing, done: impl FnOnce(Option<String>) + Send + 'static) {
    let _ = page.with_webview(move |page| {
        let start = |done: Box<dyn FnOnce(Option<String>)>| -> windows::core::Result<()> {
            unsafe {
                let core = page.controller().CoreWebView2()?.cast::<ICoreWebView2_16>()?;
                let environment = page.environment().cast::<ICoreWebView2Environment6>()?;
                let settings = environment.CreatePrintSettings()?.cast::<ICoreWebView2PrintSettings2>()?;
                let (width, height) = chosen.paper;
                let turned = width > height;
                settings.SetOrientation(if turned {
                    COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
                } else {
                    COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
                })?;
                if width > 0. && height > 0. {
                    settings.SetPageWidth(width.min(height))?;
                    settings.SetPageHeight(width.max(height))?
                }
                settings.SetShouldPrintBackgrounds(true)?;
                settings.SetPrinterName(&HSTRING::from(&chosen.printer))?;
                settings.SetCopies(chosen.copies)?;
                settings.SetCollation(if chosen.collate {
                    COREWEBVIEW2_PRINT_COLLATION_COLLATED
                } else {
                    COREWEBVIEW2_PRINT_COLLATION_UNCOLLATED
                })?;
                settings.SetColorMode(if chosen.color {
                    COREWEBVIEW2_PRINT_COLOR_MODE_COLOR
                } else {
                    COREWEBVIEW2_PRINT_COLOR_MODE_GRAYSCALE
                })?;
                settings.SetDuplex(match chosen.sides {
                    2 => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_LONG_EDGE,
                    3 => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_SHORT_EDGE,
                    _ => COREWEBVIEW2_PRINT_DUPLEX_ONE_SIDED,
                })?;
                settings.SetPageRanges(&HSTRING::from(&chosen.pages))?;
                let finished = PrintCompletedHandler::create(Box::new(move |result, status| {
                    done(match (result, status) {
                        (Ok(()), COREWEBVIEW2_PRINT_STATUS_SUCCEEDED) => None,
                        (Err(error), _) => Some(error.message()),
                        (_, status) => Some(format!("{} ({})", chosen.printer, status.0)),
                    });
                    Ok(())
                }));
                core.Print(&settings, &finished)
            }
        };
        let (finished, failed) = once(done);
        if let Err(error) = start(Box::new(finished)) {
            failed(Some(error.message()))
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_ranges_are_written_as_the_browser_reads_them() {
        let range = |from, to| PRINTPAGERANGE { nFromPage: from, nToPage: to };
        assert_eq!(page_ranges(&[range(1, 3), range(7, 7)]), "1-3,7-7");
        assert_eq!(page_ranges(&[]), "")
    }
}
