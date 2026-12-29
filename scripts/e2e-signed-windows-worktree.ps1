# Exact synthetic local worktree lane; no app/provider/remote writes after launch.
$wtOracle=Join-Path $PSScriptRoot 'e2e-signed-windows-worktree.py'
function Prepare-WorktreeFixture {
  $beta=Join-Path $root 'FixtureBeta';New-Item -ItemType Directory -Path $beta|Out-Null
  git -C $beta init -b main;if($LASTEXITCODE){throw 'FixtureBeta init failed'}
  [IO.File]::WriteAllText((Join-Path $beta 'fixture.txt'),"synthetic independent beta fixture`n",[Text.UTF8Encoding]::new($false))
  git -C $beta config core.autocrlf false;if($LASTEXITCODE){throw 'FixtureBeta config failed'}
  git -C $beta add -- fixture.txt;if($LASTEXITCODE){throw 'FixtureBeta index failed'}
  git -C $beta -c 'user.name=GitEverything Test' -c 'user.email=test@example.invalid' -c commit.gpgsign=false commit -m 'fixture beta baseline';if($LASTEXITCODE){throw 'FixtureBeta commit failed'}
  git -C $repo worktree add -b FixtureWorktree (Join-Path $root 'FixtureLinkedAlpha');if($LASTEXITCODE){throw 'FixtureAlpha linked setup failed'}
  git -C $beta worktree add -b FixtureWorktree (Join-Path $root 'FixtureLinkedBeta');if($LASTEXITCODE){throw 'FixtureBeta linked setup failed'}
}
function WT-Git {
  $raw=& python -B $wtOracle snapshot $root;if($LASTEXITCODE){throw 'Exact read-only worktree Git oracle failed'}
  return (($raw -join "`n")|ConvertFrom-Json -AsHashtable)
}
function WT-Registration([int]$count){
  $deadline=(Get-Date).AddSeconds(35)
  do{
    try{
      $s=(Get-Content -Raw -LiteralPath (Join-Path $profile 'settings.json')|ConvertFrom-Json).settings
      if($s.analyticsEnabled -ne $false -or $s.recordReplay -ne $false -or $s.autoFetch -ne $false -or $s.autoCheckUpdates -ne $false -or $s.closeToTray -ne $false){throw 'Private profile preference changed'}
      $rows=@($s.recentRepos);if($count -eq 0){if($rows.Count -eq 0){return ,@()};throw 'Pre-registered checkout refused'}
      $expected=@('FixtureRepo','FixtureBeta')|Select-Object -First $count
      if($rows.Count -eq $count -and @($rows|Where-Object {$_.name -cin $expected -and [IO.Path]::GetFullPath($_.path) -ieq (Join-Path $root $_.name)}).Count -eq $count -and @($rows.name|Select-Object -Unique).Count -eq $count){return ,@($rows|Sort-Object name|ForEach-Object {@{name=$_.name;path=$_.path}})}
    }catch [IO.IOException]{}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  throw 'Exact two-repo actual registration unavailable'
}
$script:wtRejectCount=0;$script:wtLastReject=$null
function WT-ControlIdentity($e,$rect,$owners,[bool]$requireEnabled=$true,[string]$rowStage=''){
  $c=$e.Current;$b=$c.BoundingRectangle;$rid=@($e.GetRuntimeId())
  $ownerOK=$c.ProcessId -in $owners;$onscreen=!$c.IsOffscreen;$enabledOK=!$requireEnabled -or $c.IsEnabled;$runtimeOK=$rid.Count -gt 0 -and $rid.Count -le 32
  $bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom)
  $finite=@(($bounds+@($b.Width,$b.Height))|Where-Object {[double]::IsNaN($_) -or [double]::IsInfinity($_)}).Count -eq 0
  $positive=$finite -and $b.Width -gt 0 -and $b.Height -gt 0
  $contained=$finite -and $b.Left -ge $rect.Left -and $b.Right -le $rect.Right -and $b.Top -ge $rect.Top -and $b.Bottom -le $rect.Bottom
  if(!$ownerOK -or !$onscreen -or !$enabledOK -or !$runtimeOK -or !$positive -or !$contained){
    if($rowStage -cin @('row-button','row-container','row-text')){
      # Read-only categorical receipt, never arbitrary names, IDs or text.
      $script:wtLastReject=@{stage=$rowStage;role=$c.ControlType.ProgrammaticName;ownerOK=$ownerOK;onscreen=$onscreen;enabledOK=$enabledOK;runtimeOK=$runtimeOK;finite=$finite;positive=$positive;contained=$contained;pid=$app.Id;window=$app.MainWindowHandle.ToInt64();bounds=$(if($finite){$bounds}else{@()});windowBounds=@($rect.Left,$rect.Top,$rect.Right,$rect.Bottom);noAction=$true;baselineAdmission=$false}
      if($script:wtRejectCount -lt 12){$script:wtRejectCount++;Restart-Emit ('wt-row-rejection-{0:d2}.json' -f $script:wtRejectCount) $script:wtLastReject}
      if($ownerOK -and $enabledOK -and $runtimeOK -and $finite -and (!$onscreen -or !$positive -or !$contained)){throw [InvalidOperationException]::new('WT strict row geometry transient')}
    }
    throw 'Native exact worktree control not visible/owned'
  }
  return @{pid=$app.Id;window=$app.MainWindowHandle.ToInt64();uiaPid=$c.ProcessId;name=$c.Name;role=$c.ControlType.ProgrammaticName;id=$c.AutomationId;runtimeId=$rid;bounds=$bounds;enabled=$c.IsEnabled}
}
function WT-ExactAction([string]$label,[string]$id,[string]$phase,$runtime){
  Restart-OnlyPrimary $runtime ('wt-'+$phase)
  if($id){$e=Restart-Exact $id @('ControlType.TabItem') $false}else{$e=Find-VisibleExact $label @('ControlType.Button')}
  $first=WT-ControlIdentity $e (Verify-Window) (Own-ProcessIds)
  if($first.name -cne $label){throw 'Exact source control name mismatch'}
  if($id){$again=Restart-Exact $id @('ControlType.TabItem') $false}else{$again=Find-VisibleExact $label @('ControlType.Button')}
  $second=WT-ControlIdentity $again (Verify-Window) (Own-ProcessIds)
  if((Restart-GitKey $first) -cne (Restart-GitKey $second)){throw 'Native exact control changed'}
  $p=$null
  # Native tab selection is one explicit SelectionItem operation. Buttons use Invoke only.
  if($id){if(!$again.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p)){throw 'Exact native tab selection unavailable'};$op='SelectionItemPattern'}else{if(!$again.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){throw 'Exact native button Invoke unavailable'};$op='InvokePattern'}
  Restart-Emit ('wt-'+$phase+'-locator.json') $first
  $null=Verify-Window
  if($id){([Windows.Automation.SelectionItemPattern]$p).Select()}else{([Windows.Automation.InvokePattern]$p).Invoke()}
  Restart-Emit ('wt-'+$phase+'-action.json') @{control=$second;operation=$op;once=$true;noFallback=$true}
}
function WT-Rows {
  $script:wtLastReject=$null
  # Frozen source WorktreeEntry: exact list item, repository, branch, Linked,
  # PathText split dir + basename, exact button caption. No coordinate fallback.
  $deadline=(Get-Date).AddSeconds(30)
  do{
    $rect=Verify-Window;$owners=Own-ProcessIds;$top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),'Open worktree'
    $rows=@();$invalid=$false;$diagnostic=@()
    foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
      try{
        $c=$e.Current;if($c.ProcessId -notin $owners -or $c.IsOffscreen -or $c.ControlType.ProgrammaticName -cne 'ControlType.Button'){continue}
        $button=WT-ControlIdentity $e $rect $owners $false 'row-button'
        $walker=[Windows.Automation.TreeWalker]::RawViewWalker;$parent=$e;$row=$null
        for($depth=0;$depth -lt 60;$depth++){
          $parent=$walker.GetParent($parent);if($null -eq $parent -or [Windows.Automation.Automation]::Compare($parent,$top)){break}
          $pc=$parent.Current;if($pc.ProcessId -notin $owners){throw 'Foreign native row ancestor'}
          if($pc.ControlType.ProgrammaticName -ceq 'ControlType.ListItem'){$row=$parent;break}
        }
        if($null -eq $row){$invalid=$true;continue}
        $rowId=WT-ControlIdentity $row $rect $owners $true 'row-container'
        $text=@();$leaves=@();$textCondition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty),([Windows.Automation.ControlType]::Text)
        foreach($leaf in $row.FindAll([Windows.Automation.TreeScope]::Descendants,$textCondition)){
          $lc=$leaf.Current;if($lc.ProcessId -notin $owners){throw 'Foreign native row leaf'}
          if(!$lc.IsOffscreen){
            $leafId=WT-ControlIdentity $leaf $rect $owners $false 'row-text'
            if($leafId.role -cne 'ControlType.Text' -or $leafId.name.Length -gt 1024){throw 'Unexpected native row text'}
            $chain=@();$cur=$leaf;$reached=$false
            for($ld=0;$ld -lt 60;$ld++){
              $cur=$walker.GetParent($cur);if($null -eq $cur){break}
              $cc=$cur.Current;if($cc.ProcessId -notin $owners){throw 'Foreign native text ancestor'}
              $crid=@($cur.GetRuntimeId());if(!$crid.Count -or $crid.Count -gt 32){throw 'Missing exact native text ancestor ID'}
              $chain+=@{uiaPid=$cc.ProcessId;role=$cc.ControlType.ProgrammaticName;runtimeId=$crid}
              if([Windows.Automation.Automation]::Compare($cur,$row)){$reached=$true;break}
              if($cc.ControlType.ProgrammaticName -ceq 'ControlType.ListItem'){throw 'Text belongs to another nested native row'}
            }
            if(!$reached){throw 'Native text not confined to exact row ancestor'}
            $text+=@($leafId.name);$leaves+=@{control=$leafId;ancestorChain=$chain}
          };if($text.Count -gt 30){throw 'Unbounded row text roster'}
        }
        $match=@()
        foreach($pair in @(@('FixtureRepo','FixtureLinkedAlpha'),@('FixtureBeta','FixtureLinkedBeta'))){
          # PathText DOM has exactly two text spans. Permit only slash style
          # differences, never suffix-only, guessed path, or generic branch.
          $dir=@($text|Where-Object {$_ -is [string] -and $_.Replace('/','\') -ieq $root})
          $tail=@($text|Where-Object {$_ -is [string] -and $_.Replace('/','\') -ceq ('\'+$pair[1])})
          $full=@($text|Where-Object {$_ -is [string] -and $_.Replace('/','\') -ieq (Join-Path $root $pair[1])})
          $ownCount=@($text|Where-Object {$_ -ceq $pair[0]}).Count;$branchCount=@($text|Where-Object {$_ -ceq 'FixtureWorktree'}).Count;$linkedCount=@($text|Where-Object {$_ -ceq 'Linked'}).Count
          # Native UIA may project the same finite PathText DOM as one exact
          # full text node or two exact spans. No suffix-only acceptance.
          $split=$dir.Count -eq 1 -and $tail.Count -eq 1 -and $full.Count -eq 0
          $joined=$full.Count -eq 1 -and $dir.Count -eq 0 -and $tail.Count -eq 0
          $diagnostic+=@{fixture=$pair[1];ownerCount=$ownCount;branchCount=$branchCount;linkedCount=$linkedCount;dirCount=$dir.Count;tailCount=$tail.Count;fullCount=$full.Count;leafCount=$text.Count;rowRole=$rowId.role;buttonEnabled=$button.enabled}
          $otherOwner=if($pair[0] -ceq 'FixtureRepo'){'FixtureBeta'}else{'FixtureRepo'}
          $otherLinked=if($pair[1] -ceq 'FixtureLinkedAlpha'){'FixtureLinkedBeta'}else{'FixtureLinkedAlpha'}
          $foreignText=@($text|Where-Object {$_ -ceq $otherOwner -or $_.Contains($otherLinked)}).Count
          if($ownCount -eq 1 -and $branchCount -eq 1 -and $linkedCount -eq 1 -and !$foreignText -and ($split -or $joined)){
            $pathParts=if($split){@($dir[0],$tail[0])}else{@($full[0])}
            $match+=@{owner=$pair[0];linked=$pair[1];pathParts=$pathParts;ownerCount=$ownCount;branchCount=$branchCount;linkedCount=$linkedCount;pathClass=$(if($split){'exact-split'}else{'exact-full'})}
          }
        }
        if($diagnostic.Count -gt 16){throw 'Unbounded native row census'}
        if($match.Count -ne 1){$invalid=$true;continue}
        $p=$null;$invoke=$e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p);if($button.enabled -and !$invoke){$invalid=$true;continue}
        $rows+=@{element=$e;witness=@{owner=$match[0].owner;linked=$match[0].linked;branch='FixtureWorktree';kind='Linked';pathParts=@($match[0].pathParts);pathClass=$match[0].pathClass;ownerCount=$match[0].ownerCount;branchCount=$match[0].branchCount;linkedCount=$match[0].linkedCount;ancestorDepth=($depth+1);textLeaves=$leaves;row=$rowId;control=$button;invokeAvailable=$invoke}}
        if($rows.Count -gt 2){throw 'Unexpected extra enabled worktree row'}
      }catch [Windows.Automation.ElementNotAvailableException]{$invalid=$true}
      catch [InvalidOperationException]{if($_.Exception.Message -cne 'WT strict row geometry transient'){throw};$invalid=$true}
    }
    if(!$invalid -and $rows.Count -eq 2 -and @($rows.witness.linked|Select-Object -Unique).Count -eq 2){return ,$rows}
    Start-Sleep -Milliseconds 250
  }while((Get-Date)-lt$deadline)
  Restart-Emit ('wt-row-locator-failure-'+[Guid]::NewGuid().ToString('n')+'.json') @{candidates=$diagnostic;possibleRows=$rows.Count;lastRejected=$script:wtLastReject;noAction=$true;baselineAdmission=$false}
  throw 'Both exact owned linked rows not established; no guessed action'
}
function WT-OtherSelection([string]$linked,[bool]$mustExist){
  $rect=Verify-Window;$owners=Own-ProcessIds;$top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
  $id=(Restart-Ids (Join-Path $root $linked)).tab
  $condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::AutomationIdProperty),$id
  $matches=@()
  foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
    $c=$e.Current
    if($c.AutomationId -cne $id -or $c.ControlType.ProgrammaticName -cne 'ControlType.TabItem' -or $c.ProcessId -notin $owners){throw 'Foreign same-branch other tab'}
    $p=$null;if(!$e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p)){throw 'Other tab selection state unavailable'}
    if(([Windows.Automation.SelectionItemPattern]$p).Current.IsSelected){throw 'Wrong same-branch other repository also selected'}
    $control=WT-ControlIdentity $e $rect $owners;$control.selectionItemIsSelected=([Windows.Automation.SelectionItemPattern]$p).Current.IsSelected
    if($control.selectionItemIsSelected -ne $false){throw 'Other tab selection changed'}
    $matches+=@($control)
  }
  if(($mustExist -and $matches.Count -ne 1) -or (!$mustExist -and $matches.Count -ne 0)){throw 'Other same-branch tab roster unexpected'}
  return @{id=$id;count=$matches.Count;selected=$false;controls=$matches}
}
function WT-Open([string]$linked,[string]$phase,$runtime,$baseline){
  Restart-OnlyPrimary $runtime ('wt-'+$phase+'-open')
  $null=Restart-Exact 'work-tab-all-worktrees' @('ControlType.TabItem') $true
  $a=WT-Rows;$b=WT-Rows
  $aw=@($a.witness|Sort-Object linked);$bw=@($b.witness|Sort-Object linked)
  if((Restart-GitKey $aw) -cne (Restart-GitKey $bw)){throw 'Exact pair of same-branch rows changed before activation'}
  $target=@($b|Where-Object {$_.witness.linked -ceq $linked});if($target.Count -ne 1 -or !$target[0].witness.control.enabled -or !$target[0].witness.invokeAvailable){throw 'Exact linked row ambiguous or disabled'}
  Restart-Emit ('wt-'+$phase+'-row-locator.json') @{rows=$aw;target=$linked}
  $p=$null;if(!$target[0].element.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){throw 'Exact row invoke unavailable'}
  $null=Verify-Window;([Windows.Automation.InvokePattern]$p).Invoke()
  Restart-Emit ('wt-'+$phase+'-row-action.json') @{rows=$bw;target=$linked;operation='InvokePattern';once=$true;noFallback=$true}
  $selected=Restart-Selected ('wt-'+$phase) (Restart-Ids (Join-Path $root $linked)).tab
  Restart-OnlyPrimary $runtime ('wt-'+$phase+'-selected')
  $other=if($phase -ceq 'alpha'){WT-OtherSelection 'FixtureLinkedBeta' $false}else{WT-OtherSelection 'FixtureLinkedAlpha' $true}
  $git=WT-Git;if((Restart-GitKey $git) -cne (Restart-GitKey $baseline)){throw 'Actual linked open changed Git'}
  Restart-Emit ('wt-'+$phase+'-selected.json') @{selected=$selected;actualGit=$git;linked=$linked;otherSelection=$other;baselineAdmission=$false}
}
# Actual #298: both owned Open worktree buttons clipped 10 physical pixels on
# the 1024x768 hosted display. Keep all accessibility geometry gates intact.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WtHostedDisplay {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct Mode {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Device;
    public ushort SpecVersion, DriverVersion, Size, Extra;
    public uint Fields;
    public int X,Y;
    public uint Orientation,FixedOutput;
    public short Color,Duplex,YResolution,TTOption,Collate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Form;
    public ushort LogPixels;
    public uint Bpp,Width,Height,Flags,Frequency,ICMMethod,ICMIntent,MediaType,DitherType,Reserved1,Reserved2,PanningWidth,PanningHeight;
  }
  [DllImport("user32.dll",EntryPoint="EnumDisplaySettingsW",CharSet=CharSet.Unicode,ExactSpelling=true)]
  private static extern bool EnumMode(string device,int index,ref Mode mode);
  [DllImport("user32.dll",EntryPoint="ChangeDisplaySettingsW",CharSet=CharSet.Unicode,ExactSpelling=true)]
  private static extern int ChangeMode(ref Mode mode,uint flags);
  private static Mode Blank(){if(Marshal.SizeOf(typeof(Mode))!=220)throw new InvalidOperationException("unexpected DEVMODEW ABI");return new Mode{Size=220,Extra=0,Device="",Form=""};}
  public static Mode Current(){Mode m=Blank();if(!EnumMode(null,-1,ref m)||m.Extra!=0||m.Size!=220)throw new InvalidOperationException("current hosted display mode unavailable");return m;}
  public static bool Same(Mode a,Mode b){return a.X==b.X&&a.Y==b.Y&&a.Width==b.Width&&a.Height==b.Height&&a.Bpp==b.Bpp&&a.Frequency==b.Frequency&&a.Orientation==b.Orientation&&a.FixedOutput==b.FixedOutput&&a.Flags==b.Flags;}
  public static Mode Choose(Mode original){
    if(original.X!=0||original.Y!=0||original.Orientation!=0||original.Bpp!=32)throw new InvalidOperationException("unsupported original hosted display mode");
    if(original.Width>=1600&&original.Width<=1920&&original.Height>=900&&original.Height<=1080)return original;
    Mode best=Blank();int rank=99;bool ended=false;
    for(int i=0;i<512;i++){
      Mode m=Blank();if(!EnumMode(null,i,ref m)){ended=true;break;}
      if(m.Extra!=0||m.Size!=220||m.X!=original.X||m.Y!=original.Y||m.Bpp!=original.Bpp||m.Orientation!=original.Orientation||m.FixedOutput!=original.FixedOutput||m.Flags!=original.Flags)continue;
      int r=m.Width==1600&&m.Height==900?0:m.Width==1920&&m.Height==1080?2:99;
      if(r==99)continue;if(m.Frequency!=original.Frequency)r++;
      if(r<rank){best=m;rank=r;}
    }
    if(!ended||rank==99)throw new InvalidOperationException("no bounded supported wide hosted display mode");
    return best;
  }
  // CDS_TEST (2) only, then dynamic change (0); never update the registry.
  public static int Test(Mode m){return ChangeMode(ref m,2);}
  public static int Apply(Mode m){return ChangeMode(ref m,0);}
}
'@
$script:wtOriginalMode=$null;$script:wtModeTested=$false
function WT-ModeRecord($m){
  return @{x=[int]$m.X;y=[int]$m.Y;width=[int]$m.Width;height=[int]$m.Height;bpp=[int]$m.Bpp;frequency=[int]$m.Frequency;orientation=[int]$m.Orientation;fixedOutput=[int]$m.FixedOutput;flags=[int]$m.Flags}
}
function WT-DesktopMatches($d,$m){return $d.Left -eq $m.X -and $d.Top -eq $m.Y -and ($d.Right-$d.Left) -eq $m.Width -and ($d.Bottom-$d.Top) -eq $m.Height}
function WT-PrepareDisplay {
  if(!$worktreeMode -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-signed-windows-worktree-core' -or [OwnedSignedWindow]::GetSystemMetrics(80) -ne 1 -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)){throw 'Exact dedicated single-monitor hosted Worktree display only'}
  $script:wtOriginalMode=[WtHostedDisplay]::Current();$before=ActualDesktop
  if(!(WT-DesktopMatches $before $script:wtOriginalMode)){throw 'Current mode and actual desktop disagree'}
  $chosen=[WtHostedDisplay]::Choose($script:wtOriginalMode)
  $changed=![WtHostedDisplay]::Same($script:wtOriginalMode,$chosen)
  if($changed){
    if([WtHostedDisplay]::Test($chosen) -ne 0 -or [WtHostedDisplay]::Test($script:wtOriginalMode) -ne 0){throw 'Supported hosted display mode test refused'}
    $script:wtModeTested=$true
    if([WtHostedDisplay]::Apply($chosen) -ne 0){throw 'Dynamic hosted display mode refused'}
  }
  $deadline=(Get-Date).AddSeconds(10);$ready=$false
  do{
    $active=[WtHostedDisplay]::Current();$desktop=ActualDesktop
    if([WtHostedDisplay]::Same($chosen,$active) -and (WT-DesktopMatches $desktop $active) -and [OwnedSignedWindow]::GetSystemMetrics(80) -eq 1){$ready=$true;break}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  if(!$ready){throw 'Actual wide hosted display mode not established'}
  Restart-Emit 'wt-display-setup.json' @{original=(WT-ModeRecord $script:wtOriginalMode);selected=(WT-ModeRecord $chosen);active=(WT-ModeRecord $active);desktopBefore=(Frame-Record $before);desktopActive=(Frame-Record $desktop);modeChanged=$changed;bothModesTested=$script:wtModeTested;monitorCount=1;noRegistry=$true;baselineAdmission=$false}
}
function WT-RestoreDisplay {
  if($null -eq $script:wtOriginalMode){return}
  $original=$script:wtOriginalMode;$current=[WtHostedDisplay]::Current()
  if(![WtHostedDisplay]::Same($original,$current)){
    if([WtHostedDisplay]::Test($original) -ne 0 -or [WtHostedDisplay]::Apply($original) -ne 0){throw 'Exact original hosted display restoration refused'}
  }
  $deadline=(Get-Date).AddSeconds(10);$restored=$false
  do{
    $actual=[WtHostedDisplay]::Current();$desktop=ActualDesktop
    if([WtHostedDisplay]::Same($original,$actual) -and (WT-DesktopMatches $desktop $actual) -and [OwnedSignedWindow]::GetSystemMetrics(80) -eq 1){$restored=$true;break}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  if(!$restored){throw 'Original hosted display mode not restored'}
  Restart-Emit 'wt-display-restore.json' @{original=(WT-ModeRecord $original);restored=(WT-ModeRecord $actual);desktopRestored=(Frame-Record $desktop);monitorCount=1;noRegistry=$true;baselineAdmission=$false}
}
function WT-WidenOwnedWindow($runtime){
  $null=Verify-Window;$before=Verify-Window;$desktop=ActualDesktop
  $work=New-Object OwnedSignedWindow+Rect
  if($app.Id -ne $runtime.pid -or $app.MainWindowHandle.ToInt64() -ne $runtime.window -or $app.StartTime.ToUniversalTime().ToString('o') -cne $runtime.start -or ![OwnedSignedWindow]::MonitorWork($app.MainWindowHandle,[ref]$work) -or !(Frame-Contained $work $desktop)){throw 'Exact owned Worktree window/work area changed'}
  $w=$work.Right-$work.Left-32;$h=$work.Bottom-$work.Top-32
  if($w -lt 1440 -or $h -lt 800){throw 'Wide hosted Worktree work area inadequate'}
  $null=Verify-Window
  if(![OwnedSignedWindow]::SetWindowPos($app.MainWindowHandle,[IntPtr]::Zero,$work.Left+16,$work.Top+16,$w,$h,0x14)){throw 'Exact Worktree owned window resize refused'}
  $deadline=(Get-Date).AddSeconds(10);$ready=$false
  do{
    $after=Verify-Window
    if((Frame-Contained $after $work) -and ($after.Right-$after.Left) -ge 1400 -and ($after.Bottom-$after.Top) -ge 760){$ready=$true;break}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  if(!$ready -or $app.Id -ne $runtime.pid -or $app.MainWindowHandle.ToInt64() -ne $runtime.window -or $app.StartTime.ToUniversalTime().ToString('o') -cne $runtime.start){throw 'Exact wide owned Worktree window not established'}
  Restart-Emit 'wt-window-widen.json' @{pid=$runtime.pid;window=$runtime.window;start=$runtime.start;before=(Frame-Record $before);after=(Frame-Record $after);desktop=(Frame-Record $desktop);work=(Frame-Record $work);requested=@{left=($work.Left+16);top=($work.Top+16);width=$w;height=$h};once=$true;baselineAdmission=$false}
}
function WT-RunScenario {
  $null=WT-Registration 0
  $present=@($verbs|Where-Object {Test-Path -LiteralPath $_});if($present.Count -ne 1){throw 'Exact native shell ingress unavailable'}
  $verb=Get-Item -LiteralPath $present[0];$cmd=Get-Item -LiteralPath (Join-Path $present[0] 'command')
  if($verb.GetValue('MUIVerb') -cne 'Open in GitEverything' -or $cmd.GetValue('') -ine ('"'+$binary+'" --open-folder "%1\."')){throw 'Wrong shell ingress'}
  $baseline=WT-Git;Restart-Emit 'wt-baseline.json' @{root=$root;git=$baseline;registration=@();nativeShellVerb=$cmd.GetValue('')}
  $first=Restart-Launch 'first';$reg=WT-Registration 1;$initial=Restart-Selected 'wt-primary-alpha' (Restart-Ids $repo).tab
  $exit=Restart-NormalClose $first 'first';$null=WT-Registration 1
  Restart-Emit 'wt-first.json' @{runtime=$first;registration=$reg;selected=$initial;exit=$exit;actualGit=(WT-Git)}
  $second=Restart-Launch 'wt-beta';$reg=WT-Registration 2;$initial=Restart-Selected 'wt-primary-beta' (Restart-Ids (Join-Path $root 'FixtureBeta')).tab
  if($first.pid -eq $second.pid -or $first.start -ceq $second.start -or $first.exeSha256 -cne $second.exeSha256){throw 'Distinct signed app launch identity not established'}
  Restart-Emit 'wt-second.json' @{runtime=$second;registration=$reg;selected=$initial;actualGit=(WT-Git)}
  WT-WidenOwnedWindow $second
  WT-ExactAction 'Repositories' 'work-tab-repositories' 'alpha-repositories' $second
  $null=Restart-Exact 'work-tab-repositories' @('ControlType.TabItem') $true
  WT-ExactAction 'Manage all worktrees' '' 'alpha-manage' $second
  WT-Open 'FixtureLinkedAlpha' 'alpha' $second $baseline
  WT-ExactAction 'Worktrees' 'work-tab-all-worktrees' 'beta-all' $second
  WT-Open 'FixtureLinkedBeta' 'beta' $second $baseline
  $exit=Restart-NormalClose $second 'restored';$after=WT-Git;$regAfter=WT-Registration 2
  if((Restart-GitKey $after) -cne (Restart-GitKey $baseline) -or (Restart-GitKey $regAfter) -cne (Restart-GitKey $reg) -or (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)){throw 'Actual linked journey changed fixture state'}
  Restart-Emit 'wt-exit.json' @{runtime=$second;exit=$exit;actualGit=$after;registration=$regAfter;signedAssetUnchanged=$true;baselineAdmission=$false}
}

function Run-WorktreeScenario {
  try {WT-PrepareDisplay;WT-RunScenario}
  finally {WT-RestoreDisplay}
}
