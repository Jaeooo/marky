#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod converted;
mod dialogs;
mod files;
mod i18n;
mod ipc;
mod library;
mod links;
mod navigation;
mod open_file;
mod position;
mod settings;
mod stores;
mod tabs;
mod text;
mod windows_frame;

fn main() {
    app::run()
}
