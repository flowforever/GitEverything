//! Build script for Tauri application.
fn main() {
    println!("cargo:rerun-if-env-changed=GE_FIXTURE_PEER_SHA256");
    if std::env::var_os("CARGO_FEATURE_NATIVE_COMPANION_FIXTURE").is_some() {
        assert_eq!(std::env::var("GITDESKTOP_REFACTOR_PREVIEW").as_deref(), Ok("1"));
        assert!(std::env::var_os("GITDESKTOP_FORK_STABLE").is_none());
        assert_eq!(std::env::var("CARGO_CFG_TARGET_OS").as_deref(), Ok("linux"));
    }
    println!("cargo:rerun-if-env-changed=GITDESKTOP_FORK_STABLE");
    println!("cargo:rerun-if-env-changed=GITDESKTOP_REFACTOR_PREVIEW");
    println!("cargo:rerun-if-env-changed=GITDESKTOP_REFACTOR_PREVIEW_V5");
    if std::env::var_os("GITDESKTOP_REFACTOR_PREVIEW_V5").is_some() {
        assert_eq!(std::env::var("GITDESKTOP_REFACTOR_PREVIEW_V5").as_deref(), Ok("1"));
        assert_eq!(std::env::var("GITDESKTOP_REFACTOR_PREVIEW").as_deref(), Ok("1"));
        assert!(std::env::var_os("GITDESKTOP_REFACTOR_PREVIEW_V4").is_none());
        assert!(std::env::var_os("CARGO_FEATURE_NATIVE_COMPANION_FIXTURE").is_none());
    }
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
    }
    tauri_build::build()
}
