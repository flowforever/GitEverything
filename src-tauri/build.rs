//! Build script for Tauri application.
fn main() {
    // Bind the future native Notification profile qualifier to the same
    // build-time cold-start input as the UI, never a runtime VITE env value.
    // Unqualified values leave the existing startup unchanged and deny only
    // the future private profile candidate. Release cannot qualify cold mode.
    println!("cargo:rerun-if-env-changed=VITE_COLD_START");
    let notification_profile_mode = match std::env::var_os("VITE_COLD_START") {
        None => "normal",
        Some(value) if value == std::ffi::OsStr::new("1") => "cold",
        Some(_) => "unqualified",
    };
    println!("cargo:rustc-env=GE_NOTIFICATION_COMPILED_PROFILE_MODE={notification_profile_mode}");
    println!("cargo:rerun-if-env-changed=GE_FIXTURE_PEER_SHA256");
    if std::env::var_os("CARGO_FEATURE_NATIVE_COMPANION_FIXTURE").is_some() {
        assert_eq!(std::env::var("GITDESKTOP_REFACTOR_PREVIEW").as_deref(), Ok("1"));
        assert!(std::env::var_os("GITDESKTOP_FORK_STABLE").is_none());
        assert_eq!(std::env::var("CARGO_CFG_TARGET_OS").as_deref(), Ok("linux"));
    }
    println!("cargo:rerun-if-env-changed=GITDESKTOP_FORK_STABLE");
    println!("cargo:rerun-if-env-changed=GITDESKTOP_REFACTOR_PREVIEW");
    if std::env::var_os("GITDESKTOP_REFACTOR_PREVIEW").is_some() {
        assert_eq!(std::env::var("GITDESKTOP_REFACTOR_PREVIEW").as_deref(), Ok("1"));
        assert!(std::env::var_os("GITDESKTOP_FORK_STABLE").is_none(), "Preview cannot use stable identity");
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=native/finder-service.m");
        cc::Build::new()
            .file("native/finder-service.m")
            .flag("-fobjc-arc")
            .compile("ge_finder_service");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rerun-if-changed=native/opencode-peer.macos.c");
        cc::Build::new().file("native/opencode-peer.macos.c").compile("ge_opencode_peer");
        println!("cargo:rustc-link-lib=proc");
    }
    tauri_build::build()
}
