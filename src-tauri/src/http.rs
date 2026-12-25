//! Fetches a file from the web through Windows, with the reader's proxy settings.

use std::{ffi::c_void, io};
use url::Url;
use windows::{
    core::{w, Error, HSTRING, PCWSTR},
    Win32::Networking::WinHttp::*,
};

/// What an error says when there is no connection.
pub const OFFLINE: &str = "offline";

struct Handle(*mut c_void);

impl Handle {
    fn new(handle: *mut c_void) -> Result<Self, String> {
        if handle.is_null() { Err(told(Error::from_thread())) } else { Ok(Self(handle)) }
    }
}
impl Drop for Handle {
    fn drop(&mut self) {
        let _ = unsafe { WinHttpCloseHandle(self.0) };
    }
}

fn told(error: Error) -> String {
    let offline = [ERROR_WINHTTP_NAME_NOT_RESOLVED, ERROR_WINHTTP_CANNOT_CONNECT, ERROR_WINHTTP_CONNECTION_ERROR, ERROR_WINHTTP_TIMEOUT];
    match offline.iter().any(|code| error.code() == windows::core::HRESULT::from_win32(*code)) {
        true => OFFLINE.into(),
        false => error.to_string(),
    }
}

/// Gives the parts of a file as they arrive. Follows redirects, but never from https to http.
pub fn get(address: &str, mut part: impl FnMut(&[u8]) -> io::Result<()>) -> Result<(), String> {
    let url = Url::parse(address).map_err(|error| error.to_string())?;
    let host = HSTRING::from(url.host_str().unwrap_or_default());
    let path = HSTRING::from(url.path());
    let flags = if url.scheme() == "https" { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) };
    unsafe {
        let session = WinHttpOpen(w!("Muni"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0);
        let session = Handle::new(session)?;
        let server = Handle::new(WinHttpConnect(session.0, &host, url.port_or_known_default().unwrap_or(443), 0))?;
        let request = WinHttpOpenRequest(server.0, w!("GET"), &path, PCWSTR::null(), PCWSTR::null(), std::ptr::null(), flags);
        let request = Handle::new(request)?;
        WinHttpSendRequest(request.0, None, None, 0, 0, 0).map_err(told)?;
        WinHttpReceiveResponse(request.0, std::ptr::null_mut()).map_err(told)?;
        let mut status = 0u32;
        let mut size = 4;
        let what = WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER;
        let into = Some(&mut status as *mut u32 as *mut c_void);
        WinHttpQueryHeaders(request.0, what, PCWSTR::null(), into, &mut size, std::ptr::null_mut()).map_err(told)?;
        if status != 200 {
            return Err(format!("HTTP {status}"));
        }
        let mut data = vec![0u8; 1 << 16];
        loop {
            let mut read = 0;
            WinHttpReadData(request.0, data.as_mut_ptr().cast(), data.len() as u32, &mut read).map_err(told)?;
            if read == 0 {
                return Ok(());
            }
            part(&data[..read as usize]).map_err(|error| error.to_string())?
        }
    }
}
