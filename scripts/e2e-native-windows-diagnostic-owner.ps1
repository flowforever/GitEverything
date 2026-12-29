# Test-only private fixture owner setup. The hosted elevated token can default
# newly created files to BUILTIN Administrators; the diagnostic oracle requires
# the actual individual user. Select only the existing TokenUser in this
# dedicated disposable PowerShell process and restore it on exit.
# No privileges, groups, token DACL, existing filesystem ACL or account changes.
function Assert-HostedDiagnosticOwnerScope {
  if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REPOSITORY -cne 'flowforever/GitEverything' -or $env:GITHUB_WORKFLOW_REF -cne 'flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/e2e-native-functional-frozen-windows-retry' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen-windows-retry' -or $env:GE_FROZEN_DESKTOP_SCENARIO -cnotin @('desktop-diagnostics','desktop-diagnostics-export','desktop-app-profile-batch') -or !$env:RUNNER_TEMP) {throw 'Exact disposable hosted Windows diagnostic lane required'}
  if ($env:GE_FROZEN_DESKTOP_SCENARIO -ceq 'desktop-app-profile-batch' -and $env:GE_APP_PROFILE_MODE -cnotin @('missing','empty','mixed','damage')) {throw 'Exact isolated old-profile mode required'}
  foreach ($key in @('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_TOKEN','GLAB_TOKEN')) {
    if (Test-Path -LiteralPath ('Env:'+$key)) {throw 'Credential environment forbidden in diagnostic owner scope'}
  }
}
function Initialize-HostedDiagnosticOwnerApi {
  Assert-HostedDiagnosticOwnerScope
  if ('HostedDiagnosticOwner' -as [type]) {return}
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class HostedDiagnosticOwner {
  const uint TOKEN_QUERY=0x0008, TOKEN_ADJUST_DEFAULT=0x0080;
  const int TokenUser=1, TokenOwner=4;
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int cls,IntPtr buffer,uint len,out uint actual);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool SetTokenInformation(IntPtr token,int cls,IntPtr buffer,uint len);
  [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes {
    public int Length; public IntPtr Descriptor; [MarshalAs(UnmanagedType.Bool)] public bool InheritHandle;
  }
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string s,uint revision,out IntPtr descriptor,out uint size);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)] static extern bool CreateDirectoryW(string path,ref SecurityAttributes attrs);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr ptr);
  static void Require(bool ok,string msg) {if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error(),msg);}
  static IntPtr Open() {IntPtr t;Require(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY|TOKEN_ADJUST_DEFAULT,out t),"Open own process token");return t;}
  static string Sid(IntPtr token,int cls) {
    uint n;
    bool first=GetTokenInformation(token,cls,IntPtr.Zero,0,out n);
    Require(!first && Marshal.GetLastWin32Error()==122 && n>0 && n<=65536,"size exact process token SID");
    IntPtr b=Marshal.AllocHGlobal((int)n);
    try {uint actual;Require(GetTokenInformation(token,cls,b,n,out actual)&&actual<=n,"read exact process token SID");return new SecurityIdentifier(Marshal.ReadIntPtr(b)).Value;}
    finally {Marshal.FreeHGlobal(b);}
  }
  static void SetOwner(IntPtr token,string sid) {
    var value=new SecurityIdentifier(sid);byte[] bytes=new byte[value.BinaryLength];value.GetBinaryForm(bytes,0);
    IntPtr b=Marshal.AllocHGlobal(bytes.Length),owner=Marshal.AllocHGlobal(IntPtr.Size);
    try {Marshal.Copy(bytes,0,b,bytes.Length);Marshal.WriteIntPtr(owner,b);Require(SetTokenInformation(token,TokenOwner,owner,(uint)IntPtr.Size),"select own default owner");}
    finally {Marshal.FreeHGlobal(owner);Marshal.FreeHGlobal(b);}
  }
  public static string Enter(string expectedUser) {
    IntPtr t=Open();
    try {
      string user=Sid(t,TokenUser),previous=Sid(t,TokenOwner);
      if(user!=expectedUser || (previous!=user && previous!="S-1-5-32-544"))throw new InvalidOperationException("Unexpected own token user or original default owner");
      if(previous!=user) SetOwner(t,user);
      if(Sid(t,TokenUser)!=user || Sid(t,TokenOwner)!=user)throw new InvalidOperationException("Own default owner change not confirmed");
      return previous;
    } finally {CloseHandle(t);}
  }
  public static void Restore(string expectedUser,string previous) {
    IntPtr t=Open();
    try {
      if(Sid(t,TokenUser)!=expectedUser || Sid(t,TokenOwner)!=expectedUser || (previous!=expectedUser && previous!="S-1-5-32-544"))throw new InvalidOperationException("Unexpected exact token restore state");
      if(previous!=expectedUser) SetOwner(t,previous);
      if(Sid(t,TokenOwner)!=previous)throw new InvalidOperationException("Original default owner not restored");
    } finally {CloseHandle(t);}
  }
  // Atomic CREATE_NEW directory with protected inherited DACL. This does
  // not edit existing directories (CreateDirectoryW fails if already exists).
  public static void CreateRoot(string path,string expectedUser) {
    IntPtr t=Open();
    try {if(Sid(t,TokenUser)!=expectedUser || Sid(t,TokenOwner)!=expectedUser)throw new InvalidOperationException("Wrong own token for root");}
    finally {CloseHandle(t);}
    string sddl="O:"+expectedUser+"D:P(A;OICI;FA;;;"+expectedUser+")(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)";
    IntPtr descriptor;uint bytes;
    Require(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl,1,out descriptor,out bytes),"exact private root security descriptor");
    try {
      var a=new SecurityAttributes{Length=Marshal.SizeOf(typeof(SecurityAttributes)),Descriptor=descriptor,InheritHandle=false};
      Require(CreateDirectoryW(path,ref a),"create NEW protected diagnostic root");
    } finally {LocalFree(descriptor);}
  }
}
'@
}
function Enter-HostedDiagnosticOwner {
  Initialize-HostedDiagnosticOwnerApi
  $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $previous=[HostedDiagnosticOwner]::Enter($sid)
  return @{sid=$sid;previous=$previous;pid=$PID}
}
function Restore-HostedDiagnosticOwner($proof) {
  Assert-HostedDiagnosticOwnerScope
  if ($proof.pid -ne $PID -or $proof.sid -cne [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {throw 'Wrong owner proof process'}
  [HostedDiagnosticOwner]::Restore($proof.sid,$proof.previous)
}
function New-HostedDiagnosticPrivateRoot([string]$root,$proof) {
  Assert-HostedDiagnosticOwnerScope
  if ($proof.pid -ne $PID -or $proof.sid -cne [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {throw 'Wrong owner proof process'}
  $parent=(Get-Item -LiteralPath $env:RUNNER_TEMP -ErrorAction Stop)
  if (!$parent.PSIsContainer -or ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Redirected hosted runner temp'}
  $full=[IO.Path]::GetFullPath($root)
  if ($full -ine $root -or [IO.Path]::GetDirectoryName($full) -ine $parent.FullName -or [IO.Path]::GetFileName($full) -cnotmatch '^ge-native-(?:e2e-|diag-ut-)[a-f0-9]{32}$' -or (Test-Path -LiteralPath $full)) {throw 'Fresh direct private diagnostic fixture root required'}
  [HostedDiagnosticOwner]::CreateRoot($full,$proof.sid)
}
