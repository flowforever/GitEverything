// Source-only hosted Windows agent-progress relay qualification.
// The appended functions are byte-for-byte extracted from b722 agent_progress.rs.
// Only this stand-alone error type is a scaffold; it is not exercised by the positive test.
use std::path::Path;
use serde::{Deserialize, Serialize};
use serde_json::Value;
#[derive(Debug)]
enum AppError { InvalidArgument(String) }
type AppResult<T> = Result<T, AppError>;
const HOOK_ARG: &str = "giteverything-agent-progress-v1";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, Ord, PartialOrd, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Provider {
    Codex,
    Claude,
}

impl Provider {
    fn name(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
        }
    }

    fn subscription(self) -> &'static [(&'static str, Option<&'static str>)] {
        match self {
            Self::Codex => &[
                ("PreToolUse", Some("^apply_patch$|^Bash$")),
                ("PostToolUse", Some("^apply_patch$|^Bash$")),
                ("SessionEnd", None),
            ],
            Self::Claude => &[
                ("PreToolUse", Some("^(Edit|Write|Bash)$")),
                ("PostToolUse", Some("^(Edit|Write|Bash)$")),
                ("PostToolUseFailure", Some("^(Edit|Write|Bash)$")),
                ("PermissionDenied", Some("^(Edit|Write|Bash)$")),
                ("SessionEnd", None),
            ],
        }
    }
}

fn invalid(message: &str) -> AppError {
    AppError::InvalidArgument(message.into())
}

fn parse(data: &[u8]) -> AppResult<Value> {
    serde_json::from_slice(data)
        .map_err(|_| invalid("The hook settings are not valid JSON; no changes were saved."))
}

#[cfg(windows)]
fn windows_launcher_command(exe: &str, provider: Provider) -> String {
    use base64::Engine as _;

    let path = exe.replace('\'', "''");
    // No user or event strings enter the command. Pass the input bytes directly
    // to the existing bounded hook executable rather than rewriting JSON in PS.
    let script = format!(
        "$ErrorActionPreference='Stop';try{{\
         $info=New-Object System.Diagnostics.ProcessStartInfo;\
         $info.FileName='{path}';$info.Arguments='agent-progress {} {HOOK_ARG}';\
         $info.UseShellExecute=$false;$info.CreateNoWindow=$true;\
         $info.RedirectStandardInput=$true;\
         $child=[System.Diagnostics.Process]::Start($info);\
         try{{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}}\
         finally{{$child.StandardInput.Close()}};\
         $child.WaitForExit()}}catch{{}}",
        provider.name()
    );
    let utf16: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    format!(
        "powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand {}",
        base64::engine::general_purpose::STANDARD.encode(utf16)
    )
}

fn launcher_command(path: &Path, provider: Provider) -> AppResult<String> {
    let exe = path
        .to_str()
        .filter(|p| !p.contains(['\n', '\r']))
        .ok_or_else(|| invalid("The application path cannot be used for a hook command."))?;
    #[cfg(windows)]
    {
        Ok(windows_launcher_command(exe, provider))
    }
    // A static single-quoted shell word, never interpolating input from a tool.
    #[cfg(not(windows))]
    Ok(format!(
        "'{}' agent-progress {} {HOOK_ARG}",
        exe.replace('\'', "'\"'\"'"),
        provider.name()
    ))
}

fn hook_json_bytes(input: &[u8]) -> &[u8] {
    // Windows PowerShell's .NET Framework child pipe may prepend a UTF-8
    // preamble even when copying raw bytes to the underlying stream.
    input.strip_prefix(b"\xef\xbb\xbf").unwrap_or(input)
}

    fn windows_launcher_relays_exact_hook_input_to_a_child_process() {
        use std::io::Write as _;
        use std::process::{Command, Stdio};
        use std::time::{Duration, Instant};

        let sandbox = tempfile::tempdir().unwrap();
        let dir = sandbox.path().join("Judd's & tools");
        std::fs::create_dir(&dir).unwrap();
        let source = dir.join("relay.rs");
        let executable = dir.join("Hook receiver.exe");
        std::fs::write(
            &source,
            r#"
use std::io::Read;
fn main() -> std::io::Result<()> {
    let parent = std::env::current_exe()?.with_file_name("received.bin");
    let mut received = Vec::new();
    std::io::stdin().read_to_end(&mut received)?;
    std::fs::write(&parent, received)?;
    let args: Vec<_> = std::env::args().skip(1).collect();
    std::fs::write(parent.with_extension("args"), args.join("\n"))
}
"#,
        )
        .unwrap();
        let compiler = std::env::var_os("RUSTC").unwrap_or_else(|| "rustc".into());
        let build = Command::new(compiler)
            .arg(&source)
            .arg("-o")
            .arg(&executable)
            .output()
            .unwrap();
        assert!(
            build.status.success(),
            "fixture compile failed: {}",
            String::from_utf8_lossy(&build.stderr)
        );

        let command = launcher_command(&executable, Provider::Codex).unwrap();
        let mut args = command.split_ascii_whitespace();
        assert_eq!(args.next(), Some("powershell.exe"));
        let mut launcher = Command::new("powershell.exe")
            .args(args)
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        let event = "{\"tool_name\":\"apply_patch\",\"path\":\"测试.rs\"}\r\n".as_bytes();
        launcher.stdin.take().unwrap().write_all(event).unwrap();
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            if let Some(status) = launcher.try_wait().unwrap() {
                assert!(status.success(), "the PowerShell launcher failed");
                break;
            }
            if Instant::now() >= deadline {
                let _ = launcher.kill();
                let _ = launcher.wait();
                panic!("the hook relay did not close its child's input");
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        let received = std::fs::read(dir.join("received.bin")).unwrap();
        assert_eq!(hook_json_bytes(&received), event);
        assert_eq!(
            parse(hook_json_bytes(&received)).unwrap()["path"],
            "测试.rs"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("received.args")).unwrap(),
            format!("agent-progress\ncodex\n{HOOK_ARG}"),
        );
    }

fn main() {
    windows_launcher_relays_exact_hook_input_to_a_child_process();
    println!("ge-agent-progress-relay-verified");
}
