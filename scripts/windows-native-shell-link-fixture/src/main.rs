// Standalone validation only, no GitEverything product dependencies.
use std::path::PathBuf;

mod fixture {
    include!("windows_shell_link_fixture.rs");
}

fn main() {
    let args: Vec<_> = std::env::args_os().collect();
    assert_eq!(args.len(), 2);
    let root = PathBuf::from(&args[1]);
    assert!(root.is_absolute() && root.is_dir());
    for variant in ["full", "shortcut-only"] {
        let case = root.join(variant);
        std::fs::create_dir(&case).unwrap();
        let outside = case.join("outside");
        std::fs::create_dir(&outside).unwrap();
        let inside = case.join("x.{0AFACED1-E828-11D1-9187-B532F1E9575D}");
        std::fs::create_dir(&inside).unwrap();
        std::fs::write(inside.join("f"), b"inside").unwrap();
        std::fs::write(outside.join("f"), b"outside").unwrap();
        let link = inside.join("target.lnk");
        fixture::create_verified_directory_shortcut(&link, &outside);
        let saved = std::fs::read(&link).unwrap();
        // Same target cannot overwrite our already-owned fixture.
        assert!(std::panic::catch_unwind(|| {
            fixture::create_verified_directory_shortcut(&link, &outside);
        })
        .is_err());
        assert_eq!(std::fs::read(&link).unwrap(), saved);
        // A replacement has the same lexical/canonical location but a different
        // held Windows file identity. Prove it is rejected, then restore our fixture.
        let held = fixture::checked_directory(&outside);
        let renamed = case.join("outside-original");
        std::fs::rename(&outside, &renamed).unwrap();
        std::fs::create_dir(&outside).unwrap();
        assert!(std::panic::catch_unwind(|| {
            fixture::assert_same_directory(&held, &outside);
        })
        .is_err());
        drop(held);
        std::fs::remove_dir(&outside).unwrap();
        std::fs::rename(&renamed, &outside).unwrap();
        assert_eq!(std::fs::read(inside.join("f")).unwrap(), b"inside");
        assert_eq!(std::fs::read(outside.join("f")).unwrap(), b"outside");
    }
    println!("ge-native-shell-link-fixture-verified");
}
