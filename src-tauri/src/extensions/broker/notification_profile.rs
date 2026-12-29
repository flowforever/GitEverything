//! Read-only native profile candidate for the future Notification Core route.
//!
//! This deliberately does not create directories, read the old inbox, open a
//! credential store, or mint a production inbox/storage/window authority.
//! Existing normal and cold-start UI behavior is unchanged. An actual native
//! integration must latch this candidate before the first WebView consumer,
//! verify an independently protected held root identity and durable storage
//! issuer, and register the exact native owner/window lifecycle. No Tauri
//! command is registered for this private candidate.
//!
//! Current launcher contract: the primary cold-start PowerShell script sets
//! VITE_COLD_START=1 before building the debug Tauri executable. Sibling
//! instances launch that executable with GD_INSTANCE_ID. The latter is a
//! runtime DEV-only identifier, not proof of the compiled cold mode. The
//! compile-time flag below is pinned by build.rs re-run registration.

use std::{ffi::OsStr, path::{Path, PathBuf}};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode { Normal, Cold }
#[derive(Debug, Clone, PartialEq, Eq)]
enum Namespace { Normal, Cold(Option<String>) }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Error { BuildMode, Instance, Identifier, Root, MismatchedRenderer }
type Result<T> = std::result::Result<T, Error>;

fn compiled_mode(raw: &str, debug: bool) -> Result<Mode> {
    match raw {
        "normal" => Ok(Mode::Normal),
        "cold" if debug => Ok(Mode::Cold),
        // No runtime override can turn a normal/release binary into cold.
        _ => Err(Error::BuildMode),
    }
}

fn namespace(mode: Mode, id: Option<&OsStr>) -> Result<Namespace> {
    match (mode, id) {
        (Mode::Normal, None) => Ok(Namespace::Normal),
        (Mode::Normal, Some(_)) => Err(Error::Instance),
        (Mode::Cold, None) => Ok(Namespace::Cold(None)),
        (Mode::Cold, Some(raw)) => {
            // The existing debug launcher canonicalizes surrounding whitespace
            // once; distinguish absent from invalid instead of falling back to
            // the shared namespace when an id was provided but malformed.
            let id = raw.to_str().ok_or(Error::Instance)?.trim();
            if id.is_empty() || id.len() > 32 || !id.bytes().all(|b|
                b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
                return Err(Error::Instance);
            }
            Ok(Namespace::Cold(Some(id.to_owned())))
        }
    }
}

/// Passive candidate only: a path is NOT a retained native root identity.
/// A secure durable writer must independently anchor and hold it, verify
/// owner/ACL/no-reparse and profile exclusivity throughout commit, then mint
/// its protected issuer. No source method constructs that authority here.
#[derive(Debug, PartialEq, Eq)]
struct Candidate {
    app_identifier: String,
    canonical_root: PathBuf,
    namespace: Namespace,
}
impl Candidate {
    fn derive(mode: Mode, instance: Option<&OsStr>, config_identifier: &str,
        compiled_identifier: &str, native_root: &Path) -> Result<Self> {
        if config_identifier != compiled_identifier || compiled_identifier.is_empty() {
            return Err(Error::Identifier);
        }
        if !native_root.is_absolute() || native_root.file_name() != Some(OsStr::new(compiled_identifier)) {
            return Err(Error::Root);
        }
        let namespace = namespace(mode, instance)?;
        // This path came only from Tauri's app_data_dir (or a fixed synthetic
        // test). Never create a missing profile or follow a leaf symlink.
        let meta = std::fs::symlink_metadata(native_root).map_err(|_| Error::Root)?;
        if !meta.is_dir() || meta.file_type().is_symlink() { return Err(Error::Root); }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 { return Err(Error::Root); }
        }
        let canonical = std::fs::canonicalize(native_root).map_err(|_| Error::Root)?;
        #[cfg(windows)]
        let exact = dunce::simplified(&canonical) == dunce::simplified(native_root);
        #[cfg(not(windows))]
        let exact = canonical == native_root;
        if !exact || canonical.file_name() != Some(OsStr::new(compiled_identifier)) {
            return Err(Error::Root);
        }
        Ok(Self { app_identifier: compiled_identifier.to_owned(), canonical_root: canonical, namespace })
    }

    // The exact old Tauri Store basename, for a future separately reviewed
    // legacy import. This returns no arbitrary filesystem path and does not
    // load or migrate the original. New durable CAS may use its own protected
    // native namespace only after it can verify byte/metadata preservation.
    fn legacy_name(&self) -> String {
        match &self.namespace {
            Namespace::Normal => "notifications.json".to_owned(),
            Namespace::Cold(None) => "coldstart-notifications.json".to_owned(),
            Namespace::Cold(Some(id)) => format!("coldstart-{id}-notifications.json"),
        }
    }

    // Future trusted internal renderer handshake is a consistency check,
    // never a profile selector or storage authority.
    fn check_renderer(&self, cold: bool, instance: Option<&str>) -> Result<()> {
        let matches = match &self.namespace {
            Namespace::Normal => !cold && instance.is_none(),
            Namespace::Cold(id) => cold && instance == id.as_deref(),
        };
        if matches { Ok(()) } else { Err(Error::MismatchedRenderer) }
    }
}

/// Passive startup probe, not invoked in existing product startup and not
/// exposed to any renderer or plugin. The future native owner must call once
/// before admitting a window, latch the returned candidate, and never re-read
/// environment or accept a renderer path/profile selector after that.
fn startup_candidate(app: &tauri::AppHandle) -> Result<Candidate> {
    use tauri::Manager;
    let mode = compiled_mode(env!("GE_NOTIFICATION_COMPILED_PROFILE_MODE"), cfg!(debug_assertions))?;
    let instance = std::env::var_os("GD_INSTANCE_ID");
    let root = app.path().app_data_dir().map_err(|_| Error::Root)?;
    Candidate::derive(mode, instance.as_deref(), app.config().identifier.as_str(),
        crate::app_identity::APP_IDENTIFIER, &root)
}

#[cfg(test)]
mod tests {
    use super::*;
    const APP: &str = "io.github.flowforever.gitdesktop";
    fn root() -> (tempfile::TempDir, PathBuf) {
        let temp = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(temp.path()).unwrap().join(APP);
        std::fs::create_dir(&root).unwrap();
        (temp, root)
    }

    #[test]
    fn notification_profile_cold_is_exact_build_time_debug_only() {
        assert_eq!(compiled_mode("normal", true), Ok(Mode::Normal));
        assert_eq!(compiled_mode("normal", false), Ok(Mode::Normal));
        assert_eq!(compiled_mode("cold", true), Ok(Mode::Cold));
        assert_eq!(compiled_mode("cold", false), Err(Error::BuildMode));
        assert_eq!(compiled_mode("unqualified", true), Err(Error::BuildMode));
        assert_eq!(compiled_mode("1", true), Err(Error::BuildMode));
    }

    #[test]
    fn notification_profile_native_names_exact_and_renderer_cannot_select_another() {
        let (_temp, root) = root();
        let normal = Candidate::derive(Mode::Normal,None,APP,APP,&root).unwrap();
        assert_eq!(normal.legacy_name(),"notifications.json");
        assert_eq!(normal.check_renderer(false,None),Ok(()));
        assert_eq!(normal.check_renderer(true,None),Err(Error::MismatchedRenderer));
        let primary = Candidate::derive(Mode::Cold,None,APP,APP,&root).unwrap();
        assert_eq!(primary.legacy_name(),"coldstart-notifications.json");
        assert_eq!(primary.check_renderer(true,None),Ok(()));
        assert_eq!(primary.check_renderer(false,None),Err(Error::MismatchedRenderer));
        let sibling = Candidate::derive(Mode::Cold,Some(OsStr::new(" fixture-2 ")),APP,APP,&root).unwrap();
        assert_eq!(sibling.legacy_name(),"coldstart-fixture-2-notifications.json");
        assert_eq!(sibling.check_renderer(true,Some("fixture-2")),Ok(()));
        assert_eq!(sibling.check_renderer(true,None),Err(Error::MismatchedRenderer));
        assert_eq!(sibling.check_renderer(true,Some("fixture-3")),Err(Error::MismatchedRenderer));
        assert_eq!(sibling.check_renderer(false,Some("fixture-2")),Err(Error::MismatchedRenderer));
    }

    #[test]
    fn notification_profile_absent_and_invalid_runtime_id_are_never_conflated() {
        let (_temp, root) = root();
        let overlong = "x".repeat(33);
        for id in ["", " ", "../foreign", "foreign/path", "A", "has.dot", "has space", overlong.as_str()] {
            assert_eq!(Candidate::derive(Mode::Cold,Some(OsStr::new(id)),APP,APP,&root), Err(Error::Instance));
        }
        assert_eq!(Candidate::derive(Mode::Normal,Some(OsStr::new("fixture")),APP,APP,&root),Err(Error::Instance));
        assert_eq!(Candidate::derive(Mode::Normal,Some(OsStr::new("")),APP,APP,&root),Err(Error::Instance));
    }

    #[test]
    fn notification_profile_config_and_root_must_match_native_identifier() {
        let (_temp, root) = root();
        assert_eq!(Candidate::derive(Mode::Normal,None,"foreign.app",APP,&root),Err(Error::Identifier));
        assert_eq!(Candidate::derive(Mode::Normal,None,APP,"foreign.app",&root),Err(Error::Identifier));
        assert_eq!(Candidate::derive(Mode::Normal,None,APP,APP,Path::new(APP)),Err(Error::Root));
        assert_eq!(Candidate::derive(Mode::Normal,None,APP,APP,&root.join("missing")),Err(Error::Root));
        assert!(root.read_dir().unwrap().next().is_none()); // no file creation
    }

    #[cfg(unix)]
    #[test]
    fn notification_profile_redirected_native_directory_never_qualifies() {
        let (temp, root) = root();
        let foreign = temp.path().join("redirect");
        std::fs::create_dir(&foreign).unwrap();
        let alias = foreign.join(APP);
        std::os::unix::fs::symlink(&root,&alias).unwrap();
        assert_eq!(Candidate::derive(Mode::Normal,None,APP,APP,&alias),Err(Error::Root));
    }
}
