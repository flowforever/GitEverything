"""Read-only exact installer policy contract; not an Explorer/Finder run."""
import pathlib
import plistlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class ShellRegistrationContract(unittest.TestCase):
    def test_GE_CONTRACT_NAT001_only_exact_owned_single_folder_verb(self):
        path = ROOT / "src-tauri/windows/folder-menu.nsh"
        source = path.read_text(encoding="utf-8")
        lines = [line.strip() for line in source.splitlines() if line.strip()]
        # Exact interpreter-visible policy, including quotation of executable
        # and one directory argument. A general registry delete or mismatched
        # command is not the app's owned action.
        expected = [
            r'!define GE_FOLDER_VERB "Software\Classes\Directory\shell\GitEverything.OpenFolder"',
            r'''!define GE_FOLDER_COMMAND '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --open-folder $\"%1\.$\"' ''',
            "!macro NSIS_HOOK_POSTINSTALL",
            r'WriteRegStr SHCTX "${GE_FOLDER_VERB}" "MUIVerb" "Open in GitEverything"',
            r'''WriteRegStr SHCTX "${GE_FOLDER_VERB}" "Icon" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0' ''',
            r'WriteRegStr SHCTX "${GE_FOLDER_VERB}" "MultiSelectModel" "Single"',
            r'WriteRegStr SHCTX "${GE_FOLDER_VERB}\command" "" "${GE_FOLDER_COMMAND}"',
            "!macroend",
            "!macro NSIS_HOOK_POSTUNINSTALL",
            r'ReadRegStr $0 SHCTX "${GE_FOLDER_VERB}\command" ""',
            r'${If} $0 == "${GE_FOLDER_COMMAND}"',
            r'DeleteRegKey SHCTX "${GE_FOLDER_VERB}"',
            r"${EndIf}",
            "!macroend",
        ]
        self.assertEqual(lines, [line.strip() for line in expected])

    def test_GE_CONTRACT_NAT001_finder_only_one_folder_service(self):
        with (ROOT / "src-tauri/native/FinderInfo.plist").open("rb") as handle:
            manifest = plistlib.load(handle)
        self.assertEqual(manifest, {"NSServices": [{
            "NSMenuItem": {"default": "Open in GitEverything"},
            "NSMessage": "geOpenFolder",
            "NSPortName": "GitEverything",
            "NSRequiredContext": {"NSApplicationIdentifier": "com.apple.finder"},
            "NSSendFileTypes": ["public.folder"],
        }]})
        # The actual live AppKit call is separately a native test; here check
        # that the declared handler has all exact input guards before callback,
        # and stable-only registration before NSApp setter.
        handler = (ROOT / "src-tauri/native/finder-service.m").read_text()
        bounds = [
            "NSPasteboardURLReadingFileURLsOnlyKey: @YES",
            "urls.count != 1 || !url.isFileURL",
            "getResourceValue:&isDirectory forKey:NSURLIsDirectoryKey",
            "!isDirectory.boolValue",
            "if (folderHandler && path) folderHandler(path);",
            'isEqualToString:@"io.github.flowforever.gitdesktop"',
            "[NSApp setServicesProvider:service]",
        ]
        offsets = [handler.index(value) for value in bounds]
        self.assertEqual(offsets, sorted(set(offsets)))


if __name__ == "__main__":
    unittest.main(verbosity=2)
