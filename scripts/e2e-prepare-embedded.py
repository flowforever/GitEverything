"""Test-only WebDriver instrumentation in a disposable hosted-CI worktree.
Never writes to the packaged application's checkout or shares its credentials.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tomllib

VERSION = "1.5.1"
PATHS = {
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
    "src-tauri/src/lib.rs",
    "src-tauri/capabilities/default.json",
}

def git(cwd, *args):
    return subprocess.check_output(["git", "-C", str(cwd), *args])

def write_text(path, text):
    path.write_text(text, encoding="utf-8", newline="\n")

def one(text, old, new):
    if text.count(old) != 1:
        raise RuntimeError("Expected exactly one instrumentation anchor: " + old)
    return text.replace(old, new, 1)

def macos_data_store_context(lib):
    # tauri-utils 2.10.1 codegen emits Vec<u8> for JSON dataStoreIdentifier,
    # but WindowConfig requires Option<[u8; 16]>. Keep the compile-time config
    # field unset and set exactly the same random test identity at runtime.
    return one(lib, "    let mut context = tauri::generate_context!();\n", """    let mut context = tauri::generate_context!();
    #[cfg(target_os = "macos")]
    {
        let hex = std::env::var("GE_NATIVE_WEBVIEW_ID")
            .expect("isolated WKWebView identity required");
        assert!(hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit()));
        let mut bytes = [0u8; 16];
        for (i, byte) in bytes.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16)
                .expect("valid WKWebView identity");
        }
        assert_ne!(bytes, [0u8; 16]);
        let windows = &mut context.config_mut().app.windows;
        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0].label, "main");
        assert!(windows[0].data_store_identifier.is_none());
        windows[0].data_store_identifier = Some(bytes);
        eprintln!("GE_NATIVE_WEBVIEW_ID_APPLIED={}", hex);
    }
""")

def windows_runtime_profile_context(lib):
    # The reusable instrumented executable never embeds a consumer's path.
    # Before any plugin initializes, enforce disposable host/run identity.
    return one(lib, "    let mut context = tauri::generate_context!();\n", r"""    let mut context = tauri::generate_context!();
    #[cfg(target_os = "windows")]
    {
        use std::path::PathBuf;
        use tauri::utils::config::AppDirectoriesOverride;
        let owned = |name: &str| PathBuf::from(std::env::var_os(name).expect("fixture path required"));
        assert_eq!(std::env::var("GITHUB_ACTIONS").as_deref(), Ok("true"));
        assert_eq!(std::env::var("RUNNER_ENVIRONMENT").as_deref(), Ok("github-hosted"));
        let temp = std::fs::canonicalize(owned("RUNNER_TEMP")).expect("runner temp");
        let dir = std::fs::canonicalize(owned("GE_NATIVE_DIR")).expect("fixture root");
        let leaf = dir.file_name().and_then(|n| n.to_str()).expect("fixture root name");
        let suffix = leaf.strip_prefix("ge-native-e2e-").expect("isolated fixture prefix");
        assert!(suffix.len() == 32 && suffix.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(dir.parent(), Some(temp.as_path()));
        let profile = std::fs::canonicalize(owned("GE_NATIVE_PROFILE")).expect("fixture profile");
        let settings = std::fs::canonicalize(owned("GD_SETTINGS_DIR")).expect("fixture settings profile");
        assert_eq!(profile, dir.join("profile"));
        assert_eq!(settings, profile);
        assert!(std::fs::read_dir(&profile).expect("fixture profile read").next().is_none());
        assert_eq!(owned("WEBVIEW2_USER_DATA_FOLDER"), owned("GE_NATIVE_DIR").join("webview2"));
        assert!(!owned("WEBVIEW2_USER_DATA_FOLDER").exists());
        assert!(context.config().app.app_directories_override.is_none());
        context.config_mut().app.app_directories_override = Some(AppDirectoriesOverride::Root(profile.clone()));
        eprintln!("GE_NATIVE_RUNTIME_PROFILE_APPLIED={}", profile.display());
    }
""")


def reusable_windows():
    mode = os.environ.get("GE_WIN_NATIVE_BUILD_ONCE", "")
    if mode not in ("", "true"):
        raise RuntimeError("Invalid Windows build-once mode")
    if mode and os.environ.get("RUNNER_OS") != "Windows":
        raise RuntimeError("Windows build-once overlay on wrong platform")
    return mode == "true"


RUNTIME = '''        // Test-overlay-only runtime app directory. No production checkout changes.
        assert_eq!(std::env::var("GITHUB_ACTIONS").as_deref(), Ok("true"));
        assert_eq!(std::env::var("RUNNER_OS").as_deref(), Ok("macOS"));
        assert_eq!(std::env::var("GE_MAC_RUNTIME_REUSE_PILOT").as_deref(), Ok("true"));
        let root = std::path::PathBuf::from(std::env::var("GE_NATIVE_DIR").expect("fixture root"));
        let temporary = std::path::PathBuf::from(std::env::var("RUNNER_TEMP").expect("runner temp"));
        let profile = std::path::PathBuf::from(std::env::var("GE_NATIVE_PROFILE").expect("fixture profile"));
        let name = root.file_name().and_then(|n| n.to_str()).expect("fixture name");
        assert!(name.starts_with("ge-native-mac.") && name.len() == 20 &&
            name["ge-native-mac.".len()..].bytes().all(|b| b.is_ascii_alphanumeric()));
        assert_eq!(root.canonicalize().expect("fixture root exists"), root);
        assert_eq!(root.parent().expect("fixture parent"), temporary.canonicalize().expect("runner temp").as_path());
        assert_eq!(profile, root.join("profile"));
        assert_eq!(profile.canonicalize().expect("fixture profile exists"), profile);
        assert!(profile.is_dir());
        assert_eq!(std::env::current_exe().expect("fixture executable").canonicalize().expect("exact executable"),
                   root.join("gitdesktop"));
        assert_eq!(std::env::var_os("GD_SETTINGS_DIR").map(std::path::PathBuf::from), Some(profile.clone()));
        for key in ["HOME", "CFFIXED_USER_HOME"] {
            assert_eq!(std::env::var_os(key).map(std::path::PathBuf::from), Some(root.join("home")));
        }
        {
            use std::os::unix::fs::{MetadataExt, PermissionsExt};
            let owner = std::fs::metadata(root.join("gitdesktop")).expect("fixture binary").uid();
            for dir in [&root, &profile] {
                let m = std::fs::symlink_metadata(dir).expect("owned fixture directory");
                assert!(m.is_dir() && m.uid() == owner && m.permissions().mode() & 0o077 == 0);
            }
        }
        assert!(context.config().app.app_directories_override.is_none());
        context.config_mut().app.app_directories_override =
            Some(tauri::utils::config::AppDirectoriesOverride::Root(profile.clone()));
        eprintln!("GE_NATIVE_RUNTIME_PROFILE_APPLIED={}", profile.display());
'''


def reusable_mac():
    mode=os.environ.get("GE_MAC_RUNTIME_REUSE_PILOT", "")
    if mode not in ("", "true") or (mode and os.environ.get("RUNNER_OS") != "macOS"):
        raise RuntimeError("Invalid Mac runtime profile mode")
    return mode=="true"

def expected_contents(source):
    cargo = git(source, "show", "HEAD:src-tauri/Cargo.toml").decode()
    lib = git(source, "show", "HEAD:src-tauri/src/lib.rs").decode()
    cap = git(source, "show", "HEAD:src-tauri/capabilities/default.json").decode()
    if os.environ.get("RUNNER_OS") == "macOS":
        lib = macos_data_store_context(lib)
        if reusable_mac():
            anchor='        let hex = std::env::var("GE_NATIVE_WEBVIEW_ID")'
            lib=one(lib,anchor,RUNTIME+anchor)
    if reusable_windows():
        lib = windows_runtime_profile_context(lib)
    return {
        "src-tauri/Cargo.toml": one(cargo, "[dependencies]\n",
            '[dependencies]\ntauri-plugin-wdio-webdriver = "=' + VERSION + '"\n'),
        "src-tauri/src/lib.rs": one(lib,
            "    builder\n        .plugin(tauri_plugin_clipboard_manager::init())",
            "    builder\n        .plugin(tauri_plugin_wdio_webdriver::init())\n        .plugin(tauri_plugin_clipboard_manager::init())"),
        "src-tauri/capabilities/default.json": one(cap, '    "core:default",\n',
            '    "core:default",\n    "wdio-webdriver:default",\n'),
    }

def overlay_paths(original, root):
    changed = git(root, "diff", "--name-only", "--no-renames", "HEAD").decode().splitlines()
    if set(changed) - PATHS:
        raise RuntimeError("Unexpected tracked overlay paths: " + repr(changed))
    if git(original, "diff", "--name-only", "HEAD"):
        raise RuntimeError("Original source checkout was modified")
    if git(root, "rev-parse", "HEAD") != git(original, "rev-parse", "HEAD"):
        raise RuntimeError("Overlay source mismatch")
    return changed

def package_keys(lock):
    return {(p["name"], p["version"], p.get("source"), p.get("checksum"))
            for p in lock["package"]}

def verify_lock(original_lock, new_lock):
    old_keys, new_keys = package_keys(original_lock), package_keys(new_lock)
    if old_keys - new_keys:
        raise RuntimeError("Instrumentation replaced existing dependencies: " + repr(old_keys - new_keys))
    plugins = [p for p in new_keys if p[0] == "tauri-plugin-wdio-webdriver"]
    if len(plugins) != 1 or plugins[0][1] != VERSION or not plugins[0][3]:
        raise RuntimeError("Pinned embedded driver package/checksum missing")
    return [dict(name=p[0], version=p[1], source=p[2], checksum=p[3])
            for p in sorted(new_keys - old_keys, key=str)]

def main():
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_OS") not in ("Windows", "macOS"):
        raise RuntimeError("Only for disposable desktop CI")
    phase, root_arg, out_arg = sys.argv[1:]
    source = Path.cwd().resolve()
    root = Path(root_arg).resolve()
    tmp = Path(os.environ["RUNNER_TEMP"]).resolve()
    out = Path(out_arg).resolve()
    if source == root or tmp not in root.parents or source in root.parents or tmp not in out.parents:
        raise RuntimeError("Invalid private overlay location")
    if git(source, "rev-parse", "HEAD").decode().strip() != os.environ["GITHUB_SHA"]:
        raise RuntimeError("Source SHA mismatch")
    overlay_paths(source, root)
    if phase == "prepare":
        if git(root, "status", "--porcelain", "--untracked-files=no"):
            raise RuntimeError("Overlay must start clean")
        for name, contents in expected_contents(source).items():
            write_text(root / name, contents)
        overlay_paths(source, root)
    elif phase == "verify":
        changed = overlay_paths(source, root)
        if set(changed) != PATHS:
            raise RuntimeError("Incomplete or unexpected instrumentation")
        for name, contents in expected_contents(source).items():
            if (root / name).read_text(encoding="utf-8") != contents:
                raise RuntimeError("Unexpected non-WebDriver instrumentation in " + name)
        old_lock = tomllib.loads(git(source, "show", "HEAD:src-tauri/Cargo.lock").decode())
        new_lock = tomllib.loads((root / "src-tauri/Cargo.lock").read_text(encoding="utf-8"))
        added = verify_lock(old_lock, new_lock)
        diff = git(root, "diff", "--binary", "HEAD")
        out.mkdir(parents=True, exist_ok=True)
        (out / "test-instrumentation.patch").write_bytes(diff)
        report = {
            "sourceSha": os.environ["GITHUB_SHA"],
            "sourceTree": git(source, "rev-parse", "HEAD^{tree}").decode().strip(),
            "driver": "tauri-plugin-wdio-webdriver",
            "version": VERSION,
            "instrumented": True,
            "existingPackageIdentitiesUnchanged": True,
            "addedPackages": added,
            "changedPaths": sorted(changed),
            "patchSha256": hashlib.sha256(diff).hexdigest(),
            "scope": "test-only overlay; not the signed application binary",
            "runtimeMacDataStoreIdentity": os.environ.get("RUNNER_OS") == "macOS"
        }
        write_text(out / "test-instrumentation.json", json.dumps(report, indent=2) + "\n")
    else:
        raise RuntimeError("Unknown overlay phase")

if __name__ == "__main__":
    main()
