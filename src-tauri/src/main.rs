#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent;
mod agent_cli;
mod app;
mod carry_over;
mod chats;
mod converted;
mod dialogs;
mod dir_watch;
mod document_edit;
mod file_watch;
mod files;
mod focus_mode;
mod folder;
mod http;
mod i18n;
mod instance;
mod ipc;
mod library;
mod links;
mod menu;
mod navigation;
mod open_file;
mod output;
mod position;
mod printer;
mod settings;
mod stores;
mod tabs;
mod text;
mod theme_sweep;
mod updater;
mod win_menu;
mod windows_frame;

fn main() {
    app::run()
}
