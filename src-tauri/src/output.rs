//! Printing and export to PDF: src/main/document-output.ts.

use crate::{app::App, links::{kind, Kind}};

impl App {
    pub fn can_output(&self, doc: u32, pdf: bool) -> bool {
        let Some(path) = self.path(doc).filter(|_| self.can_find(doc)) else { return false };
        // Pictures, films and songs do not go to paper, and a PDF needs no export.
        match kind(path) {
            Kind::Image | Kind::AudioVideo => false,
            Kind::Pdf => !pdf,
            _ => true,
        }
    }

    pub fn output(&mut self, _doc: u32, _pdf: bool) {}
}
