// Standalone validation only, no GitEverything product dependencies.
use std::path::PathBuf;

mod fixture {
    include!("windows_shell_link_fixture.rs");
}

fn main() {
    let args: Vec<_> = std::env::args_os().collect();
    if args.len() == 3 {
        let link = PathBuf::from(&args[1]);
        let target = PathBuf::from(&args[2]);
        let temp = std::env::temp_dir();
        assert!(temp.is_absolute() && link.is_absolute() && target.is_absolute());
        let folder = link.parent().unwrap();
        let repo = folder.parent().unwrap();
        assert_eq!(link.file_name().unwrap(), "target.lnk");
        assert_eq!(folder.file_name().unwrap(), "x.{0AFACED1-E828-11D1-9187-B532F1E9575D}");
        assert!(repo.file_name().unwrap().to_str().unwrap().starts_with("gd-rewrite-discard-shell-folder-"));
        assert_eq!(repo.parent().unwrap(), temp.as_path());
        assert_eq!(target.parent().unwrap(), temp.as_path());
        assert_ne!(repo, target.as_path());
        let target_name = target.file_name().unwrap().to_str().unwrap();
        assert!(target_name.starts_with(".tmp") && target_name.len() > 4);
        assert!(target_name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.'));
        let temp_held = fixture::checked_directory(&temp);
        let repo_held = fixture::checked_directory(repo);
        assert_eq!(std::fs::read(folder.join("f")).unwrap(), b"inside");
        assert_eq!(std::fs::read(target.join("f")).unwrap(), b"outside");
        fixture::create_verified_directory_shortcut(&link, &target);
        fixture::assert_same_directory(&temp_held, &temp);
        fixture::assert_same_directory(&repo_held, repo);
        assert_eq!(std::fs::read(folder.join("f")).unwrap(), b"inside");
        assert_eq!(std::fs::read(target.join("f")).unwrap(), b"outside");
        println!("ge-native-shell-link-fixture-verified");
        return;
    }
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
