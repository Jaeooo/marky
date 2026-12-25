fn main() {
    println!("cargo:rerun-if-changed=../src/shared/locales");
    // Commands named here are refused to every page that capabilities/app.json does not list.
    let commands = tauri_build::AppManifest::new().commands(&["connect", "ipc"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).unwrap()
}
