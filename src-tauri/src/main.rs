#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod dialogs;
mod files;
mod i18n;
mod ipc;
mod links;
mod navigation;
mod open_file;
mod position;
mod settings;
mod tabs;
mod text;
mod windows_frame;

fn main() {
    app::run()
}
