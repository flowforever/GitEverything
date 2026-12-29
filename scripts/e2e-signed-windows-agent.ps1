# Exact actual signed native Agent session; one closed synthetic executable.
$agentOracle=Join-Path $PSScriptRoot 'e2e-signed-windows-agent.py'
$agentFixtureSource=Join-Path (Split-Path $PSScriptRoot) 'test\e2e\native\fixtures\signed-windows-agent-fixture.cs'
$firstPrompt='FIXTURE_AGENT_START Inspect the private checkout without editing.'
$nextPrompt='FIXTURE_AGENT_CONTINUE Resume the exact prior session without editing.'
$agentThread='fixture-isolated-agent-thread'
$agentBin=Join-Path $root 'agent-bin\codex.exe';$agentJournal=Join-Path $root 'agent-journal'
$agentHome=Join-Path $root 'agent-home';$agentRun=$null
function Agent-Oracle([string[]]$argList){
  $raw=& python -B $agentOracle @argList;if($LASTEXITCODE){throw 'Exact independent Agent oracle failed'};return (($raw -join "`n")|ConvertFrom-Json -AsHashtable)
}
function Agent-KnownFolderCategory([string]$value,[string]$original,[string]$synthetic){
  if([string]::IsNullOrWhiteSpace($value)){return 'unavailable'}
  if($value -ieq $original){return 'original-exact'}
  if($value -ieq $synthetic){return 'synthetic-exact'}
  return 'other'
}
function Agent-StartupFolders {
  if(!$agentMode -or !$script:agentOriginalFolders){throw 'Exact Agent startup diagnostic scope unavailable'}
  $original=$script:agentOriginalFolders
  return @{
    roamingKnown=(Agent-KnownFolderCategory ([Environment]::GetFolderPath('ApplicationData')) $original.roaming (Join-Path $agentHome 'AppData\Roaming'))
    localKnown=(Agent-KnownFolderCategory ([Environment]::GetFolderPath('LocalApplicationData')) $original.local (Join-Path $agentHome 'AppData\Local'))
    userKnown=(Agent-KnownFolderCategory ([Environment]::GetFolderPath('UserProfile')) $original.user $agentHome)
    roamingEnv=(Agent-KnownFolderCategory $env:APPDATA $original.roaming (Join-Path $agentHome 'AppData\Roaming'))
    localEnv=(Agent-KnownFolderCategory $env:LOCALAPPDATA $original.local (Join-Path $agentHome 'AppData\Local'))
    userEnv=(Agent-KnownFolderCategory $env:USERPROFILE $original.user $agentHome)
    exactOwnedRoamingProfile=(Test-Path -LiteralPath $profile -PathType Container)
    originalLocalProfilePresent=(Test-Path -LiteralPath (Join-Path $original.local 'io.github.flowforever.gitdesktop') -PathType Container)
    syntheticLocalProfilePresent=(Test-Path -LiteralPath (Join-Path $agentHome 'AppData\Local\io.github.flowforever.gitdesktop') -PathType Container)
  }
}
function Agent-StartupExit($process,[string]$stage){
  if(!$agentMode -or $stage -cnotin @('exited-before-window','window-timeout')){throw 'Wrong Agent launch diagnostic stage'}
  if(![Object]::ReferenceEquals($process,$script:app) -or $null -eq $script:agentStartupHandle -or $script:agentStartupHandle.IsInvalid -or $script:agentStartupHandle.IsClosed -or ![Object]::ReferenceEquals($process.SafeHandle,$script:agentStartupHandle)){throw "Exact original held Agent launch handle unavailable"}
  $process.Refresh();$exited=$process.HasExited
  if($exited -ne ($stage -ceq 'exited-before-window')){throw 'Owned launch exit evidence changed'}
  $code=if($exited){[int64]$process.ExitCode}else{$null}
  Restart-Emit 'agent-startup-failure.json' @{stage=$stage;exitCode=$code;processExited=$exited;startupFolders=(Agent-StartupFolders);noProviderLaunchClaim=$true;noBusinessAction=$true;baselineAdmission=$false}
}
function Agent-AssertHostedHome {
  if(!$agentMode -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted'){throw 'Exact disposable hosted Agent home required'}
  $homeRoot=$script:agentOriginalFolders.user
  if([string]::IsNullOrWhiteSpace($homeRoot) -or $env:USERPROFILE -ine $homeRoot -or ([IO.Path]::GetFullPath($homeRoot) -ine $homeRoot) -or (!(Test-Path -LiteralPath $homeRoot -PathType Container)) -or ((Get-Item -LiteralPath $homeRoot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Original exact safe hosted user home unavailable'}
  if($env:HOME -and $env:HOME -ine $homeRoot){throw 'Original hosted HOME differs; no alternate fallback'}
  # Only presence of finite known provider/config/credential paths is checked;
  # never read user dir contents, nor remove/alter a preexisting path.
  foreach($relative in @('.codex','.claude','.opencode','.copilot','.agents','.local\share\opencode','.config\opencode','.config\gh','.config\glab-cli','.git-credentials','.netrc','_netrc','.ssh')){
    $parts=$relative.Split('\');$parent=$homeRoot;$missingParent=$false
    for($i=0;$i -lt $parts.Count-1;$i++){
      $parent=Join-Path $parent $parts[$i]
      if(!(Test-Path -LiteralPath $parent -ErrorAction Stop)){
        if(Get-Item -LiteralPath $parent -Force -ErrorAction SilentlyContinue){throw 'Redirected hosted provider ancestor refused'}
        $missingParent=$true;break
      }
      $entry=Get-Item -LiteralPath $parent -Force -ErrorAction Stop
      if(!$entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Redirected hosted provider ancestor refused'}
    }
    if(!$missingParent){
      $candidate=Join-Path $parent $parts[-1]
      if((Test-Path -LiteralPath $candidate -ErrorAction Stop) -or (Get-Item -LiteralPath $candidate -Force -ErrorAction SilentlyContinue)){throw 'Preexisting hosted provider/account configuration refused'}
    }
  }
  foreach($name in @('CODEX_HOME','CLAUDE_CONFIG_DIR','OPENCODE_CONFIG_DIR','OPENCODE_CONFIG','OPENCODE_TEST_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME')){
    if([Environment]::GetEnvironmentVariable($name,'Process')){throw 'Existing alternate provider/config environment refused'}
  }
  if($env:GH_CONFIG_DIR -cne (Join-Path $root 'gh-config') -or $env:GLAB_CONFIG_DIR -cne (Join-Path $root 'glab-config')){throw 'Exact separate private Forge config paths unavailable'}
  foreach($private in @($env:GH_CONFIG_DIR,$env:GLAB_CONFIG_DIR)){
    $entry=Get-Item -LiteralPath $private -Force -ErrorAction Stop
    if(!$entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -or @(Get-ChildItem -LiteralPath $private -Force -ErrorAction Stop|Select-Object -First 1).Count){throw 'Exact private empty Forge config unavailable'}
  }
  if($env:GIT_CONFIG_NOSYSTEM -cne '1' -or $env:GIT_ALLOW_PROTOCOL -cne 'file' -or $env:GIT_CONFIG_GLOBAL -ine (Join-Path $root 'gitconfig')){throw 'Exact private Git restriction unavailable'}
  return @{privateProviderLocationsAbsent=$true;originalUserProfilePreserved=$true;privateForgeConfigEmpty=$true;fileOnlyGit=$true}
}
function Agent-Prepare {
  if(!$agentMode -or $env:GE_WIN_MATRIX_SCENARIO -cne 'core-agent-session' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-signed-windows-core-matrix'){throw 'Wrong native Agent lane'}
  # Capture the exact original Windows roaming profile before redirecting
  # HOME/USERPROFILE for the closed synthetic CLI. The child may otherwise
  # resolve a different known folder. No alternate profile fallback.
  $originalProfileRoot=[Environment]::GetFolderPath('ApplicationData')
  $script:agentOriginalFolders=@{roaming=$originalProfileRoot;local=[Environment]::GetFolderPath('LocalApplicationData');user=[Environment]::GetFolderPath('UserProfile')}
  foreach($key in @("roaming","local","user")){if([string]::IsNullOrWhiteSpace($script:agentOriginalFolders[$key])){throw "Original Agent known-folder category unavailable"}}
  if([string]::IsNullOrWhiteSpace($originalProfileRoot) -or [string]::IsNullOrWhiteSpace($env:APPDATA)){throw 'Original Agent roaming profile identity unavailable'}
  if([IO.Path]::GetFullPath($originalProfileRoot) -ine $originalProfileRoot -or [IO.Path]::GetFullPath($env:APPDATA) -ine $originalProfileRoot -or [IO.Path]::GetDirectoryName($profile) -ine $originalProfileRoot -or [IO.Path]::GetFileName($profile) -cne 'io.github.flowforever.gitdesktop'){throw 'Original Agent roaming profile root disagreement'}
  if(!(Test-Path -LiteralPath $originalProfileRoot -PathType Container) -or ((Get-Item -LiteralPath $originalProfileRoot).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Original Agent roaming profile root not plain'}
  $homeProof=Agent-AssertHostedHome
  foreach($p in @($agentHome,$agentJournal,(Split-Path $agentBin))){New-Item -ItemType Directory -Path $p|Out-Null}
  $csc=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  $assembly=Join-Path (Split-Path $csc) 'System.Web.Extensions.dll'
  foreach($p in @($csc,$assembly,$agentFixtureSource)){if(!(Test-Path -LiteralPath $p -PathType Leaf) -or ((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Exact closed fixture compiler/source unavailable'}}
  if((Get-AuthenticodeSignature -LiteralPath $csc).Status -ne 'Valid'){throw 'Exact system fixture compiler not trusted'}
  & $csc /nologo /target:exe /platform:x64 /optimize+ "/out:$agentBin" "/reference:$assembly" $agentFixtureSource
  if($LASTEXITCODE -or !(Test-Path -LiteralPath $agentBin -PathType Leaf)){throw 'Closed fixture compile failed'}
  $script:agentBinSha=(Get-FileHash -LiteralPath $agentBin -Algorithm SHA256).Hash.ToLowerInvariant()
  $script:agentSourceSha=(Get-FileHash -LiteralPath $agentFixtureSource -Algorithm SHA256).Hash.ToLowerInvariant()
  $script:agentOldEnv=@{}
  foreach($n in @('PATH','PATHEXT','HOME','USERPROFILE','CODEX_HOME','GE_AGENT_FIXTURE_ROOT','GE_AGENT_FIXTURE_PROFILE','GE_AGENT_FIXTURE_PROFILE_ROOT','GE_AGENT_FIXTURE_ORIGINAL_HOME','GE_AGENT_SYNTHETIC_ONLY')){$script:agentOldEnv[$n]=[Environment]::GetEnvironmentVariable($n,'Process')}
  $env:PATH=(Split-Path $agentBin)+';'+$env:PATH
  $env:PATHEXT='.COM;.EXE;.BAT;.CMD'
  # Keep native known folder resolution exactly the seeded original profile.
  $env:CODEX_HOME=Join-Path $agentHome '.codex';New-Item -ItemType Directory -Path $env:CODEX_HOME|Out-Null
  $env:GE_AGENT_FIXTURE_ORIGINAL_HOME=$script:agentOriginalFolders.user
  $env:GE_AGENT_FIXTURE_ROOT=$root;$env:GE_AGENT_FIXTURE_PROFILE=$profile;$env:GE_AGENT_FIXTURE_PROFILE_ROOT=$originalProfileRoot;$env:GE_AGENT_SYNTHETIC_ONLY='1'
  foreach($n in @('OPENAI_API_KEY','OPENAI_BASE_URL','ANTHROPIC_API_KEY','AZURE_OPENAI_API_KEY','CODEX_API_KEY','CODEX_AUTH_TOKEN','OPENAI_ORG_ID','OPENAI_PROJECT_ID','GH_TOKEN','GITHUB_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','SSH_AUTH_SOCK')){Remove-Item -LiteralPath ('Env:'+$n) -ErrorAction SilentlyContinue}
  $found=Get-Command codex.exe -CommandType Application
  if($found.Source -ine $agentBin){throw 'Closed synthetic CLI is not first process PATH executable'}
  if((Test-Path -LiteralPath (Join-Path $profile 'sessions')) -or (Test-Path -LiteralPath (Join-Path $profile 'worktrees'))){throw 'Preexisting Agent session or worktree'}
  $s=Get-Content -Raw -LiteralPath (Join-Path $profile 'settings.json')|ConvertFrom-Json -AsHashtable
  $s.settings.defaultAgent='codex';$s.settings.agentDefaults=@{codex=@{model='fixture-model';effort='low'}};$s.settings.agentIsolation='worktree';$s.settings.hideAi=$false
  $s|ConvertTo-Json -Depth 12|Set-Content -LiteralPath (Join-Path $profile 'settings.json') -Encoding utf8NoBOM
  if([Environment]::GetFolderPath('ApplicationData') -ine $originalProfileRoot -or [Environment]::GetFolderPath('UserProfile') -ine $script:agentOriginalFolders.user -or $env:USERPROFILE -ine $script:agentOriginalFolders.user){throw 'Native roaming profile split persists; do not launch app'}
  $selfRaw=& $agentBin --fixture-self-test;if($LASTEXITCODE){throw 'Compiled closed fixture self-test failed'}
  $self=($selfRaw -join [char]10)|ConvertFrom-Json -AsHashtable
  if($self.scope -cne 'closed-compiled-fixture-only' -or !$self.fixtureSelfTest -or !$self.noSession -or !$self.noNetwork -or @(Get-ChildItem -LiteralPath $agentJournal).Count -or (Get-FileHash -LiteralPath $agentBin -Algorithm SHA256).Hash.ToLowerInvariant() -cne $agentBinSha){throw 'Compiled synthetic fixture self-test changed state'}
  $script:agentBefore=Agent-Oracle @('snapshot',$repo)
  Restart-Emit 'agent-seed.json' @{snapshot=$agentBefore;fixtureExeSha256=$agentBinSha;fixtureSourceSha256=$agentSourceSha;compiledSelfTest=$self;hostedHomePreflight=$homeProof;fixtureCompilerSha256=(Get-FileHash -LiteralPath $csc -Algorithm SHA256).Hash.ToLowerInvariant();syntheticOnly=$true;productBuild=$false;noRealAccount=$true;noExternalProvider=$true}
}
function Agent-RestoreEnv {if($script:agentOldEnv){foreach($n in $script:agentOldEnv.Keys){[Environment]::SetEnvironmentVariable($n,$script:agentOldEnv[$n],'Process')}}}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ExactAgentArguments {
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CommandLineToArgvW(string s,out int n);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
 public static string[] Parse(string s){int n;IntPtr p=CommandLineToArgvW(s,out n);if(p==IntPtr.Zero||n<1||n>64)throw new InvalidOperationException("invalid native argv");try{var r=new string[n];for(int i=0;i<n;i++)r[i]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(p,IntPtr.Size*i));return r;}finally{LocalFree(p);}}
}
'@
function Agent-Control($e,[bool]$enabled=$true){
  $rect=Verify-Window;$owners=Own-ProcessIds;$c=$e.Current;$b=$c.BoundingRectangle;$rid=@($e.GetRuntimeId())
  $nums=@($b.Left,$b.Top,$b.Right,$b.Bottom);if($c.ProcessId -notin $owners -or $c.IsOffscreen -or ($enabled -and !$c.IsEnabled) -or !$rid.Count -or $rid.Count -gt 32 -or @($nums|Where-Object {[double]::IsNaN($_) -or [double]::IsInfinity($_)}).Count -or $b.Width -le 0 -or $b.Height -le 0 -or $b.Left -lt $rect.Left -or $b.Top -lt $rect.Top -or $b.Right -gt $rect.Right -or $b.Bottom -gt $rect.Bottom){throw 'Exact Agent native control not visible/owned'}
  return @{name=$c.Name;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;runtimeId=$rid;bounds=$nums;enabled=$c.IsEnabled;pid=$app.Id;window=$app.MainWindowHandle.ToInt64();automationId=$c.AutomationId;windowBounds=@($rect.Left,$rect.Top,$rect.Right,$rect.Bottom);visible=(!$c.IsOffscreen);ownedPids=@($owners|Sort-Object -Unique)}
}
function Agent-RunIdentity {
  $app.Refresh()
  $held=$script:agentStartupHandle
  if($null -eq $held -or $held.IsInvalid -or $held.IsClosed -or ![Object]::ReferenceEquals($app.SafeHandle,$held) -or $app.HasExited -or $app.Id -ne $agentRun.pid -or $app.StartTime.ToUniversalTime().ToString('o') -cne $agentRun.start -or $app.MainWindowHandle.ToInt64() -ne $agentRun.window -or $app.Path -ine $agentRun.exe){throw 'Exact original held Agent run identity changed'}
  $null=Verify-Window
  return @{pid=$app.Id;start=$agentRun.start;window=$app.MainWindowHandle.ToInt64();heldOriginal=$true}
}
function Agent-RepoObservation {
  $e=Restart-Exact $script:agentRepoTab @('ControlType.TabItem') $true
  $w=Agent-Control $e;$p=$null
  if($w.automationId -cne $script:agentRepoTab -or !$e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p) -or !([Windows.Automation.SelectionItemPattern]$p).Current.IsSelected){throw 'Exact selected repository identity changed during observation'}
  return @{element=$e;scope=@{control=$w;selected=$true}}
}
function Agent-RepoScope {return (Agent-RepoObservation).scope}
function Agent-CompareIdentity($before,$after,$beforeElement,$afterElement){
  $sameRuntime=(@($before.runtimeId) -join ',') -ceq (@($after.runtimeId) -join ',')
  $sameNative=[Windows.Automation.Automation]::Compare($beforeElement,$afterElement)
  $sameRoute=$before.name -ceq $after.name -and $before.role -ceq $after.role -and $before.automationId -ceq $after.automationId
  $sameOwner=$before.pid -eq $after.pid -and $before.window -eq $after.window -and $before.uiaPid -eq $after.uiaPid -and $before.uiaPid -in $before.ownedPids -and $after.uiaPid -in $after.ownedPids -and $before.pid -in $before.ownedPids -and $after.pid -in $after.ownedPids
  $sameBounds=(@($before.bounds) -join ',') -ceq (@($after.bounds) -join ',')
  $geometry=$before.visible -and $after.visible -and $before.enabled -and $after.enabled
  return @{sameNativeControl=$sameNative;sameRuntime=$sameRuntime;sameRoute=$sameRoute;sameOwner=$sameOwner;sameBounds=$sameBounds;currentGeometry=$geometry;identityExact=($sameNative -and $sameRuntime -and $sameRoute -and $sameOwner -and $geometry)}
}
function Agent-Action([string]$label,[string[]]$roles,[string]$phase,[bool]$menu=$false){
  Restart-OnlyPrimary $agentRun ('agent-'+$phase)
  $repoObservation=Agent-RepoObservation;$repoScope=$repoObservation.scope;$runBefore=Agent-RunIdentity
  $a=Find-VisibleExact $label $roles;$before=Agent-Control $a
  $b=Find-VisibleExact $label $roles;$after=Agent-Control $b
  $tools=($phase -ceq 'tools' -and $label -ceq 'Repository tools' -and !$menu)
  if($tools){$initialCompare=Agent-CompareIdentity $before $after $a $b;if(!$initialCompare.identityExact -or !$initialCompare.sameBounds){throw 'Exact Agent tools before disclosure changed'}}elseif((Restart-GitKey $before) -cne (Restart-GitKey $after)){throw 'Exact Agent target changed'}
  $menuAncestor=$null
  if($menu){
    $walker=[Windows.Automation.TreeWalker]::RawViewWalker;$parent=$b;$found=$false;$owners=Own-ProcessIds
    for($i=0;$i -lt 40;$i++){ $parent=$walker.GetParent($parent);if(!$parent){break};$c=$parent.Current;if($c.ProcessId -notin $owners){throw 'Foreign menu ancestor'};if($c.ControlType.ProgrammaticName -ceq 'ControlType.Menu' -and $c.Name -ceq 'Repository tools'){$menuAncestor=Agent-Control $parent $false;$found=$true;break}}
    if(!$found){throw 'Exact source-owned Repository tools menu absent'}
  }
  $p=$null;$beforeState=$null;$afterState=$null;$operation='InvokePattern'
  $identityProof=$null;$repoAfter=$null
  if($tools){
    if(!$b.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ExpandCollapsePattern]$p).Current.ExpandCollapseState.ToString() -cne 'Collapsed'){throw 'Exact collapsed Repository tools unavailable'}
    $beforeState='Collapsed';$null=Agent-RunIdentity;([Windows.Automation.ExpandCollapsePattern]$p).Expand()
    $observations=@();$after=$null;$state='Unavailable';$q=$null
    try{
      for($i=0;$i -lt 6;$i++){
        if($i){Start-Sleep -Milliseconds 250}
        $runAfter=Agent-RunIdentity
        $expanded=Find-VisibleExact $label $roles;$after=Agent-Control $expanded;$q=$null
        $toolCompare=Agent-CompareIdentity $before $after $a $expanded
        $afterRepoObservation=Agent-RepoObservation;$repoAfter=$afterRepoObservation.scope
        $repoCompare=Agent-CompareIdentity $repoScope.control $repoAfter.control $repoObservation.element $afterRepoObservation.element
        $sameRun=($runBefore.pid -eq $runAfter.pid -and $runBefore.start -ceq $runAfter.start -and $runBefore.window -eq $runAfter.window -and $runBefore.heldOriginal -and $runAfter.heldOriginal)
        $hasPattern=$expanded.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$q)
        $state=if($hasPattern){([Windows.Automation.ExpandCollapsePattern]$q).Current.ExpandCollapseState.ToString()}else{'Unavailable'}
        if($state -cnotin @('Collapsed','Expanded','PartiallyExpanded','LeafNode','Unavailable')){throw 'Unexpected native disclosure state'}
        $identityProof=@{runBefore=$runBefore;runAfter=$runAfter;sameRun=$sameRun;tools=$toolCompare;repo=$repoCompare}
        $observations+=@{index=$i;state=$state;identity=$identityProof}
        if(!$sameRun -or !$toolCompare.identityExact -or !$toolCompare.sameBounds -or !$repoCompare.identityExact -or !$hasPattern -or $state -notin @('Collapsed','Expanded')){break}
        if($state -ceq 'Expanded'){break}
      }
    }finally{Restart-Emit 'agent-tools-expansion-diagnostic.json' @{once=$true;observations=$observations;baselineAdmission=$false;noSessionAction=$true}}
    if(!$sameRun -or !$toolCompare.identityExact -or !$toolCompare.sameBounds -or !$repoCompare.identityExact -or $state -cne 'Expanded'){throw 'Exact native Repository tools failed same-control expansion'}
    $afterState='Expanded';$operation='ExpandCollapsePattern'
  }else{
    if(!$b.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){throw 'Exact Agent UIA Invoke unavailable'}
    $null=Verify-Window;([Windows.Automation.InvokePattern]$p).Invoke()
  }
  Restart-Emit ('agent-'+$phase+'-action.json') @{before=$before;after=$after;operation=$operation;beforeState=$beforeState;afterState=$afterState;once=$true;noFallback=$true;repositoryToolsMenu=$menu;menuAncestor=$menuAncestor;repoScope=$repoScope;identityProof=$identityProof;repoAfter=$repoAfter}
}
function Agent-Input([string]$label,[string]$value,[string]$phase){
  if($value -cnotin @($firstPrompt,$nextPrompt)){throw 'Only exact synthetic prompt input'}
  $runBefore=Agent-RunIdentity;$repoBefore=Agent-RepoObservation;$repoScope=$repoBefore.scope
  $a=Find-VisibleExact $label @('ControlType.Edit');$before=Agent-Control $a;$p=$null
  if($before.uiaPid -notin $agentRun.webviewDescendantIds -or !$a.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ValuePattern]$p).Current.IsReadOnly -or ([Windows.Automation.ValuePattern]$p).Current.Value -cne ''){throw 'Exact writable empty native composer absent'}
  $null=Agent-RunIdentity;$a.SetFocus()
  $observations=@();$focusProof=$null;$focusWitness=$null;$repoAfterFocus=$null;$focusElement=$null
  try{
    for($i=0;$i -lt 6;$i++){
      if($i){Start-Sleep -Milliseconds 250}
      $runAfter=Agent-RunIdentity
      $b=Find-VisibleExact $label @('ControlType.Edit');$focusWitness=Agent-Control $b
      $focused=[Windows.Automation.AutomationElement]::FocusedElement
      $compareFocus=($null -ne $focused -and [Windows.Automation.Automation]::Compare($focused,$b))
      $keyboardFocus=($compareFocus -and $b.Current.HasKeyboardFocus -and $focused.Current.HasKeyboardFocus)
      $identity=Agent-CompareIdentity $before $focusWitness $a $b
      $originalOwner=$focusWitness.uiaPid -in $agentRun.webviewDescendantIds -and $before.uiaPid -in $agentRun.webviewDescendantIds
      $r=Agent-RepoObservation;$repoAfterFocus=$r.scope
      $repoIdentity=Agent-CompareIdentity $repoScope.control $repoAfterFocus.control $repoBefore.element $r.element
      $repoOriginalOwner=$repoScope.control.uiaPid -in $agentRun.webviewDescendantIds -and $repoAfterFocus.control.uiaPid -in $agentRun.webviewDescendantIds
      $q=$null;$hasValue=$b.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$q)
      $writable=$hasValue -and !([Windows.Automation.ValuePattern]$q).Current.IsReadOnly
      $empty=$writable -and ([Windows.Automation.ValuePattern]$q).Current.Value -ceq ''
      $sameRun=($runBefore.pid -eq $runAfter.pid -and $runBefore.start -ceq $runAfter.start -and $runBefore.window -eq $runAfter.window -and $runBefore.heldOriginal -and $runAfter.heldOriginal)
      $focusProof=@{runBefore=$runBefore;runAfter=$runAfter;sameRun=$sameRun;composer=$identity;repo=$repoIdentity;originalOwner=$originalOwner;repoOriginalOwner=$repoOriginalOwner;nativeFocusCompare=$compareFocus;keyboardFocus=$keyboardFocus;writable=$writable;empty=$empty}
      $observations+=@{index=$i;proof=$focusProof}
      # A not-yet-focused exact same empty control may settle; any semantic
      # identity/ownership/selection/value mismatch halts before typing.
      if(!$sameRun -or !$identity.identityExact -or !$identity.sameBounds -or !$repoIdentity.identityExact -or !$originalOwner -or !$repoOriginalOwner -or !$writable -or !$empty){break}
      if($compareFocus -and $keyboardFocus){$focusElement=$b;break}
    }
  }finally{Restart-Emit ('agent-'+$phase+'-composer-focus-diagnostic.json') @{onceSetFocus=$true;observations=$observations;baselineAdmission=$false;noTypedInput=$true}}
  if($null -eq $focusElement -or !$focusProof.nativeFocusCompare -or !$focusProof.keyboardFocus){throw 'Exact composer focus not proven; no typed input'}
  # Final immediate check on the held exact native control and selected repo.
  $null=Agent-RunIdentity
  $currentFocus=[Windows.Automation.AutomationElement]::FocusedElement;$q=$null
  $ready=($null -ne $currentFocus -and [Windows.Automation.Automation]::Compare($currentFocus,$focusElement) -and $currentFocus.Current.HasKeyboardFocus -and $focusElement.Current.HasKeyboardFocus -and $focusElement.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$q) -and !([Windows.Automation.ValuePattern]$q).Current.IsReadOnly -and ([Windows.Automation.ValuePattern]$q).Current.Value -ceq '')
  if(!$ready){throw 'Exact composer final focus/value changed; no typed input'}
  $finalRepo=Agent-RepoObservation;$finalRepoProof=Agent-CompareIdentity $repoScope.control $finalRepo.scope.control $repoBefore.element $finalRepo.element
  $finalControl=Agent-Control $focusElement;$finalControlProof=Agent-CompareIdentity $before $finalControl $a $focusElement
  if(!$finalRepoProof.identityExact -or $finalRepo.scope.control.uiaPid -notin $agentRun.webviewDescendantIds -or !$finalControlProof.identityExact -or !$finalControlProof.sameBounds -or $finalControl.uiaPid -notin $agentRun.webviewDescendantIds){throw 'Exact final composer/selected repo identity changed; no typed input'}
  $null=Agent-RunIdentity;$lastFocus=[Windows.Automation.AutomationElement]::FocusedElement;$q=$null
  $ready=($null -ne $lastFocus -and [Windows.Automation.Automation]::Compare($lastFocus,$focusElement) -and $lastFocus.Current.HasKeyboardFocus -and $focusElement.Current.HasKeyboardFocus -and $focusElement.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$q) -and !([Windows.Automation.ValuePattern]$q).Current.IsReadOnly -and ([Windows.Automation.ValuePattern]$q).Current.Value -ceq '')
  if(!$ready){throw 'Exact immediate composer focus/value not proven; no typed input'}
  [Windows.Forms.SendKeys]::SendWait($value)
  $c=Find-VisibleExact $label @('ControlType.Edit');$q=$null;$focusNow=[Windows.Automation.AutomationElement]::FocusedElement;$after=Agent-Control $c
  $postIdentity=Agent-CompareIdentity $before $after $a $c
  $postRepo=Agent-RepoObservation;$postRepoIdentity=Agent-CompareIdentity $repoScope.control $postRepo.scope.control $repoBefore.element $postRepo.element
  $postFocus=($null -ne $focusNow -and [Windows.Automation.Automation]::Compare($focusNow,$c) -and $focusNow.Current.HasKeyboardFocus -and $c.Current.HasKeyboardFocus)
  if(!$postFocus -or !$postIdentity.identityExact -or !$postIdentity.sameBounds -or $after.uiaPid -notin $agentRun.webviewDescendantIds -or !$postRepoIdentity.identityExact -or $postRepo.scope.control.uiaPid -notin $agentRun.webviewDescendantIds -or !$c.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$q) -or ([Windows.Automation.ValuePattern]$q).Current.IsReadOnly -or ([Windows.Automation.ValuePattern]$q).Current.Value -cne $value){throw 'Native composer readback or exact ownership differs'}
  $runFinal=Agent-RunIdentity
  Restart-Emit ('agent-'+$phase+'-input.json') @{before=$before;after=$after;focusWitness=$focusWitness;focusProof=$focusProof;repoAfterFocus=$repoAfterFocus;finalBeforeInput=$finalControl;finalRepoBeforeInput=$finalRepo.scope;finalControlProof=$finalControlProof;finalRepoProof=$finalRepoProof;finalFocus=$ready;postIdentity=$postIdentity;postRepo=$postRepo.scope;postRepoIdentity=$postRepoIdentity;postFocus=$postFocus;runFinal=$runFinal;focused=$true;value=$value;once=$true;noFallback=$true;inputMethod='focus-targeted-native-keyboard-readback';repoScope=$repoScope}
}
function Agent-Wait([scriptblock]$fn,[string]$what,[int]$seconds=40){
  $deadline=(Get-Date).AddSeconds($seconds);do{try{$v=& $fn;if($v){return $v}}catch [IO.IOException]{};Start-Sleep -Milliseconds 200}while((Get-Date)-lt$deadline);throw ('Exact Agent timeout: '+$what)
}
function Agent-Read([string]$n){
  $p=Join-Path $agentJournal $n;if(!(Test-Path -LiteralPath $p -PathType Leaf)){return $null}
  $i=Get-Item -LiteralPath $p;if($i.Attributes -band [IO.FileAttributes]::ReparsePoint -or $i.Length -gt 131072){throw 'Unexpected Agent journal file'}
  # The exact synthetic fixture emits ISO UTC strings. Default
  # ConvertFrom-Json coerces them to DateTime and changes string equality.
  if(!(Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')){throw 'Exact journal string-preserving JSON parser unavailable'}
  return (Get-Content -Raw -LiteralPath $p|ConvertFrom-Json -AsHashtable -DateKind String)
}
function Agent-Proc($row,[int]$seq){
  Restart-OnlyPrimary $agentRun ('agent-child-'+$seq)
  if($row.seq -ne $seq -or $row.thread -cne $agentThread -or $row.exe -ine $agentBin -or (Get-FileHash -LiteralPath $agentBin -Algorithm SHA256).Hash.ToLowerInvariant() -cne $agentBinSha){throw 'Exact synthetic fixture identity mismatch'}
  $all=@(Get-CimInstance Win32_Process -Filter "Name='codex.exe'" -Property ProcessId,ParentProcessId,ExecutablePath,CreationDate,CommandLine)
  if($all.Count -ne 1){throw 'Extra or missing actual CLI process'}
  $process=$all[0];$childPid=[int]$row.pid
  $native=Get-Process -Id $childPid
  try {
  $held=$native.SafeHandle
  if($held.IsInvalid -or $held.IsClosed -or $native.HasExited -or $process.ProcessId -ne $childPid -or $process.ParentProcessId -ne $app.Id -or $process.ExecutablePath -ine $agentBin -or $native.Path -ine $agentBin){throw 'Exact direct app-owned CLI missing'}
  $cmd=@([ExactAgentArguments]::Parse($process.CommandLine))
  if($cmd[0] -ine $agentBin -or (Restart-GitKey @($cmd[1..($cmd.Count-1)])) -cne (Restart-GitKey @($row.argv))){throw 'Actual independent native argv differs'}
  $actualStart=$native.StartTime.ToUniversalTime().ToString('o')
  $cimStart=$process.CreationDate.ToUniversalTime()
  $journalString=$row.procStart -is [string]
  $parsed=[datetime]::MinValue
  $utcRoundtrip=($journalString -and $row.procStart -cmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$' -and [datetime]::TryParseExact($row.procStart,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind,[ref]$parsed) -and $parsed.Kind -eq [DateTimeKind]::Utc -and $parsed.ToString('o',[Globalization.CultureInfo]::InvariantCulture) -ceq $row.procStart)
  $selfExact=($utcRoundtrip -and $actualStart -ceq $row.procStart)
  $cimWithinOriginalBound=[Math]::Abs(($cimStart-[datetime]$actualStart).TotalSeconds) -le 0.01
  $creationProof=@{journalTypeString=$journalString;utcRoundtrip=$utcRoundtrip;selfExact=$selfExact;cimWithinOriginalBound=$cimWithinOriginalBound}
  Restart-Emit ('agent-child-'+$seq+'-creation-diagnostic.json') @{sequence=$seq;creation=$creationProof;baselineAdmission=$false}
  if(!$selfExact -or !$cimWithinOriginalBound){throw 'Exact native process creation differs'}
  $again=@(Get-CimInstance Win32_Process -Filter "ProcessId=$childPid" -Property ProcessId,ParentProcessId,ExecutablePath,CreationDate,CommandLine)
  if($again.Count -ne 1 -or $again[0].ParentProcessId -ne $app.Id -or $again[0].ExecutablePath -ine $agentBin -or $again[0].CreationDate -ne $process.CreationDate -or $again[0].CommandLine -cne $process.CommandLine -or $app.StartTime.ToUniversalTime().ToString('o') -cne $agentRun.start -or $native.HasExited -or $held.IsInvalid -or $held.IsClosed -or $native.StartTime.ToUniversalTime().ToString('o') -cne $actualStart -or (Get-FileHash -LiteralPath $agentBin -Algorithm SHA256).Hash.ToLowerInvariant() -cne $agentBinSha){throw 'Native child/app identity changed on reread'}
  return @{pid=$childPid;ppid=$process.ParentProcessId;creation=$actualStart;cimCreation=$cimStart.ToString('o');creationProof=$creationProof;exe=$agentBin;argv=$cmd;exeSha256=$agentBinSha;stableReread=$true;appPid=$app.Id;appStart=$agentRun.start;exactSingleProcess=$true;heldProcessHandle=$true;cwdAuthority='closed-fixture-self-read-plus-independent-git-not-kernel-cwd'}
  }finally{$native.Dispose()}
}
function Agent-Transcript([string]$worktree,[int]$count){
  $dir=Join-Path $profile 'sessions';if(!(Test-Path -LiteralPath $dir -PathType Container)){return $null}
  $files=@(Get-ChildItem -LiteralPath $dir -Filter '*.jsonl' -File)
  if(!$files.Count){return $null};if($files.Count -ne 1 -or $files[0].Attributes -band [IO.FileAttributes]::ReparsePoint -or $files[0].Length -gt 1048576){throw 'Wrong actual App transcript roster'}
  $rows=@(Get-Content -LiteralPath $files[0].FullName|ForEach-Object {$_|ConvertFrom-Json -AsHashtable})
  if(@($rows|Where-Object {$_.t -ceq 'result'}).Count -lt $count){return $null}
  $judge=Agent-Oracle @('transcript',$repo,$worktree,$files[0].FullName,[string]$count,$agentBefore.head)
  return @{rows=$rows;receipt=$judge;fileName=$files[0].Name}
}
function Agent-Release([string]$name){
  if($name -cnotin @('0.release','1.release')){throw 'Exact local marker only'}
  $p=Join-Path $agentJournal $name;$f=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$bytes=[Text.Encoding]::UTF8.GetBytes("release`n");$f.Write($bytes,0,$bytes.Length)}finally{$f.Dispose()}
}
function Agent-Run {
  Restart-Emit 'agent-startup-before.json' @{startupFolders=(Agent-StartupFolders);baselineAdmission=$false;noBusinessAction=$true}
  $script:agentRun=Restart-Launch 'first';Restart-Emit 'agent-launch.json' $agentRun
  $registration=Restart-Registration $true;$ids=Restart-Ids $registration;$script:agentRepoTab=$ids.tab
  $selected=Restart-Selected 'agent-repo' $ids.tab;Restart-Emit 'agent-repo-selected.json' $selected
  Agent-Action 'Repository tools' @('ControlType.Button') 'tools';Agent-Action 'Agent' @('ControlType.MenuItem') 'agent-menu' $true
  $delegate=Find-VisibleExact 'Delegate a task' @('ControlType.TabItem');$p=$null
  if(!$delegate.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p) -or !([Windows.Automation.SelectionItemPattern]$p).Current.IsSelected){throw 'Exact native Delegate tab not selected'}
  Restart-Emit 'agent-delegate-selected.json' @{control=(Agent-Control $delegate);selected=$true}
  Agent-Input 'Describe a task for the agent' $firstPrompt 'first'
  if((Restart-GitKey (Agent-Oracle @('snapshot',$repo))) -cne (Restart-GitKey $agentBefore) -or @(Get-ChildItem -LiteralPath $agentJournal).Count -or @(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count){throw 'Unapproved Agent activity before Send'}
  Restart-Emit 'agent-pre-send.json' @{git=(Agent-Oracle @('snapshot',$repo));journalCount=0;cliCount=0;noAction=$true}
  Agent-Action 'Send' @('ControlType.Button') 'first-send'
  $first=Agent-Wait {Agent-Read '0.start.json'} 'first actual CLI'
  $proc0=Agent-Proc $first 0;$worktree=$first.cwd
  $git0=Agent-Oracle @('linked',$repo,$worktree,$profile,$agentBefore.head)
  $stop=Find-VisibleExact 'Stop' @('ControlType.Button');$stopId=Agent-Control $stop
  if(Test-Path -LiteralPath (Join-Path $agentJournal '1.start.json')){throw 'Extra CLI while busy'}
  Restart-Emit 'agent-first-exec.json' @{journal=$first;actualProcess=$proc0;linkedGit=$git0;stopControl=$stopId}
  Agent-Release '0.release'
  $done0=Agent-Wait {Agent-Read '0.done.json'} 'first local response';$tr0=Agent-Wait {Agent-Transcript $worktree 1} 'first actual App transcript'
  $null=Agent-Wait {!(Get-Process -Id $first.pid -ErrorAction SilentlyContinue)} 'first exact CLI exit'
  $response0=Agent-Control (Find-VisibleExact 'Fixture first native session response' @('ControlType.Text'))
  Restart-Emit 'agent-first-terminal.json' @{localResult=$done0;transcript=$tr0;nativeResponse=$response0;exactChildExited=$true}
  Agent-Input 'Reply to the agent' $nextPrompt 'resume'
  if(@(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count){throw 'Unexpected CLI before resume Send'}
  Restart-Emit 'agent-pre-resume.json' @{linkedGit=(Agent-Oracle @('linked',$repo,$worktree,$profile,$agentBefore.head));cliCount=0;originalExited=$true;noAction=$true}
  Agent-Action 'Send' @('ControlType.Button') 'resume-send'
  $next=Agent-Wait {Agent-Read '1.start.json'} 'actual explicit resume CLI'
  $proc1=Agent-Proc $next 1;if($next.pid -eq $first.pid -or $next.procStart -ceq $first.procStart -or $next.cwd -ine $worktree){throw 'Wrong resumed actual process or session checkout'}
  $git1=Agent-Oracle @('linked',$repo,$worktree,$profile,$agentBefore.head)
  if((Restart-GitKey $git1) -cne (Restart-GitKey $git0)){throw 'Actual resume changed Git'}
  Restart-Emit 'agent-resume-exec.json' @{journal=$next;actualProcess=$proc1;linkedGit=$git1;originalExited=$true;stopControl=(Agent-Control (Find-VisibleExact 'Stop' @('ControlType.Button')))}
  Agent-Release '1.release'
  $done1=Agent-Wait {Agent-Read '1.done.json'} 'resumed local response';$tr1=Agent-Wait {Agent-Transcript $worktree 2} 'same actual App transcript resumed'
  $null=Agent-Wait {!(Get-Process -Id $next.pid -ErrorAction SilentlyContinue)} 'resumed exact CLI exit'
  $response1=Agent-Control (Find-VisibleExact 'Fixture exact resumed native session response' @('ControlType.Text'))
  Restart-Emit 'agent-resume-terminal.json' @{localResult=$done1;transcript=$tr1;nativeResponse=$response1;exactChildExited=$true}
  $git2=Agent-Oracle @('linked',$repo,$worktree,$profile,$agentBefore.head)
  if((Restart-GitKey $git2) -cne (Restart-GitKey $git0) -or @(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count -or @(Get-ChildItem -LiteralPath $agentJournal).Count -ne 6){throw 'Final local Git/CLI journal differs'}
  $exit=Restart-NormalClose $agentRun 'first'
  if((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)){throw 'Signed release asset changed'}
  Restart-Emit 'agent-final.json' @{linkedGit=$git2;normalExit=$exit;assetUnchanged=$true;syntheticOnly=$true;noExternalProvider=$true;noRealAccount=$true;noUnapprovedGitWrite=$true;baselineAdmission=$false}
}

function Agent-FailureCleanup {
  if(!$script:agentBinSha){return}
  $rows=@(Get-CimInstance Win32_Process -Filter "Name='codex.exe'" -Property ProcessId,ParentProcessId,ExecutablePath,CreationDate)
  foreach($r in $rows){
    if($r.ExecutablePath -ine $agentBin -or !$agentRun -or $r.ParentProcessId -ne $agentRun.pid -or (Get-FileHash -LiteralPath $agentBin -Algorithm SHA256).Hash.ToLowerInvariant() -cne $agentBinSha){throw 'Refuse foreign CLI cleanup'}
    $p=Get-Process -Id $r.ProcessId -ErrorAction SilentlyContinue
    if(!$p){continue}
    try {
      $held=$p.SafeHandle;if($held.IsInvalid -or $held.IsClosed -or $p.HasExited -or $p.Path -ine $agentBin -or [Math]::Abs(($r.CreationDate.ToUniversalTime()-$p.StartTime.ToUniversalTime()).TotalSeconds) -ge 0.01){throw 'Refuse recycled CLI PID/handle'}
      $script:agentForcedCleanup=$true;$p.Kill();if(!$p.WaitForExit(10000)){throw 'Held fixture CLI did not exit'}
    }finally{$p.Dispose()}
  }
}
