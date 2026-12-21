//! Build script for Tauri application.
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=native/finder-service.m");
        cc::Build::new()
            .file("native/finder-service.m")
            .flag("-fobjc-arc")
            .compile("ge_finder_service");
        println!("cargo:rustc-link-lib=framework=AppKit");
    }
    tauri_build::build()
}
