# Windows hosted synthetic fixture: create private DACL atomically. Never alter
# a pre-existing path, account/token privilege, parent ACL or OS security.
param([Parameter(Mandatory=$true)][ValidateSet('Create','Verify')][string]$Phase)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REPOSITORY -cne 'flowforever/GitEverything' -or
    $env:GITHUB_REPOSITORY_ID -cne '1460836179' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
    $env:GITHUB_REF -cne 'refs/heads/test/plugin-platform-v1.1-compile' -or $env:PROFILE -cne 'refactor-baseline' -or
    $env:PLATFORM -cne 'windows' -or $env:TARGET -cne 'x86_64-pc-windows-msvc') { throw 'wrong fixture host' }
if ($env:RUNNER_TEMP -notmatch '^[A-Za-z]:\\[^\\]' -or $env:RUNNER_TEMP -match '(^|\\)\.\.?($|\\)') { throw 'wrong runner temp' }
$root = [IO.Path]::GetFullPath($env:RUNNER_TEMP)
if ($root -cne $env:RUNNER_TEMP) { throw 'noncanonical runner temp' }
# Inspect every actual ancestor, no junction or reparse point, no network path.
$node = Get-Item -LiteralPath $root -Force
while ($null -ne $node) {
    if (-not $node.PSIsContainer -or ($node.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'redirected runner directory' }
    $node = $node.Parent
}
$name = 'ge-worktree-reference-producer-proof'
$path = [IO.Path]::Combine($root,$name)
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$sid = $identity.User
if ($null -eq $sid) { throw 'no exact token user SID' }
$inherit = [Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit
$none = [Security.AccessControl.PropagationFlags]::None
$rights = [Security.AccessControl.FileSystemRights]::FullControl
$allow = [Security.AccessControl.AccessControlType]::Allow
# Win32 exclusive creation, with an exact self-relative security descriptor.
# CreateDirectoryW returns ERROR_ALREADY_EXISTS instead of reopening an
# existing leaf. No ACL change or other mutation is performed on that path.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GePrivateDirectory {
    [StructLayout(LayoutKind.Sequential)]
    private struct SECURITY_ATTRIBUTES {
        public int length;
        public IntPtr descriptor;
        public int inheritHandle;
    }
    [DllImport("kernel32.dll", EntryPoint="CreateDirectoryW", SetLastError=true, CharSet=CharSet.Unicode, ExactSpelling=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateDirectory(string path, ref SECURITY_ATTRIBUTES attributes);
    public static int CreateExclusive(string path, byte[] descriptor) {
        if (descriptor == null || descriptor.Length < 20 || descriptor.Length > 4096)
            throw new ArgumentException("invalid security descriptor");
        IntPtr mem = Marshal.AllocHGlobal(descriptor.Length);
        try {
            Marshal.Copy(descriptor,0,mem,descriptor.Length);
            SECURITY_ATTRIBUTES attributes = new SECURITY_ATTRIBUTES();
            attributes.length = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES));
            attributes.descriptor = mem;
            attributes.inheritHandle = 0;
            if (CreateDirectory(path,ref attributes)) return 0;
            int code = Marshal.GetLastWin32Error();
            return code == 0 ? -1 : code;
        } finally { Marshal.FreeHGlobal(mem); }
    }
}
'@
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetOwner($sid)
$acl.SetAccessRuleProtection($true,$false)
$rule = [Security.AccessControl.FileSystemAccessRule]::new($sid,$rights,$inherit,$none,$allow)
$acl.AddAccessRule($rule)
$descriptor = $acl.GetSecurityDescriptorBinaryForm()
if ($Phase -ceq 'Create') {
    if (@([IO.Directory]::EnumerateFileSystemEntries($root) | Where-Object { [IO.Path]::GetFileName($_) -ieq $name }).Count -ne 0) { throw 'proof directory already exists' }
    $code = [GePrivateDirectory]::CreateExclusive($path,$descriptor)
    if ($code -ne 0) { throw ("exclusive proof directory creation failed: " + $code) }
}
$leaf = Get-Item -LiteralPath $path -Force
if (-not $leaf.PSIsContainer -or ($leaf.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $leaf.FullName -cne $path) { throw 'proof directory identity differs' }
# Real native existing-path negative on the exact synthetic leaf. 183 is
# ERROR_ALREADY_EXISTS; no reopen or mutation is allowed (and recheck follows).
if ([GePrivateDirectory]::CreateExclusive($path,$descriptor) -ne 183) { throw 'existing proof path was not refused' }
$actual = Get-Acl -LiteralPath $path
$rules = @($actual.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
if ($actual.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sid.Value -or
    -not $actual.AreAccessRulesProtected -or -not $actual.AreAccessRulesCanonical -or $rules.Count -ne 1) { throw 'proof owner or protected canonical DACL differs' }
$r = $rules[0]
if ($r.IdentityReference.Value -cne $sid.Value -or $r.IsInherited -or $r.AccessControlType -ne $allow -or
    $r.FileSystemRights -ne $rights -or $r.InheritanceFlags -ne $inherit -or $r.PropagationFlags -ne $none) { throw 'proof exact owner-only DACL differs' }
[ordered]@{schemaVersion=1;tokenUserSid=$sid.Value;ownerSid=$actual.GetOwner([Security.Principal.SecurityIdentifier]).Value;
    protectedDacl=$true;canonicalDacl=$true;ownerFullControl=$true;onlyOneRule=$true;childInheritance=$true;noReparse=$true;existingPathRefused=$true;syntheticOnly=$true} | ConvertTo-Json -Compress
