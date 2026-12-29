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
  # Actual group #312: the frozen 67rem (1072px) ListItem can extend 81px
  # right of the owned viewport although its actionable button is now fully
  # visible. Never act on this structural ancestor, and never clip any leaf.
  $structuralRightClip=$rowStage -ceq 'row-container' -and $c.ControlType.ProgrammaticName -ceq 'ControlType.ListItem' -and $finite -and $positive -and $b.Left -ge $rect.Left -and $b.Left -lt $rect.Right -and $b.Top -ge $rect.Top -and $b.Bottom -le $rect.Bottom -and ($b.Right-$b.Left) -eq 1072 -and $b.Right -gt $rect.Right -and ($b.Right-$rect.Right) -le 128
  if(!$ownerOK -or !$onscreen -or !$enabledOK -or !$runtimeOK -or !$positive -or (!$contained -and !$structuralRightClip)){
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
function WT-PathProjection([string[]]$text,[string]$linked){
  # Only categorical evidence from already-owned visible leaves of this exact
  # row. No raw unknown text, no additional AX traversal, no path acceptance.
  $expected=(Join-Path $root $linked);$base=[IO.Path]::GetFileName($root)
  $result=@()
  foreach($leaf in $text){
    if($leaf.Length -gt 1024){throw 'Unbounded path projection'}
    $n=$leaf.Replace('/','\')
    $result+=@{length=$leaf.Length;directoryExact=($n -ieq $root);tailExact=($n -ceq ('\'+$linked));fullExact=($n -ieq $expected);basenameExact=($n -ceq $linked);
      containsFixtureBasename=($n.IndexOf($linked,[StringComparison]::OrdinalIgnoreCase) -ge 0);containsEitherLinkedName=($n.IndexOf("FixtureLinkedAlpha",[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $n.IndexOf("FixtureLinkedBeta",[StringComparison]::OrdinalIgnoreCase) -ge 0);containsRootBasename=($n.IndexOf($base,[StringComparison]::OrdinalIgnoreCase) -ge 0);
      absoluteLike=($n -match '^[A-Za-z]:\\');extendedPrefix=$n.StartsWith('\\?\');separator=$n.Contains('\');ellipsis=($n.Contains([char]0x2026) -or $n.Contains('...'));
      otherOwner=($n -cin @('FixtureRepo','FixtureBeta'));exactBranch=($n -ceq 'FixtureWorktree');exactLinkedKind=($n -ceq 'Linked')}
  }
  return ,$result
}
function WT-ReadOwnedRowPath($row,$rowId,$rect,$owners,[string]$linked){
  # Read-only native aggregate patterns, exact same already admitted row.
  $values=@(@{kind='row-name';value=[string]$row.Current.Name})
  $p=$null
  if($row.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$p)){
    $values+=@{kind='text-pattern';value=([Windows.Automation.TextPattern]$p).DocumentRange.GetText(1025)}
  }
  $p=$null
  if($row.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$p)){
    $values+=@{kind='value-pattern';value=[string]([Windows.Automation.ValuePattern]$p).Current.Value}
  }
  if((Restart-GitKey (WT-ControlIdentity $row $rect $owners $true 'row-container')) -cne (Restart-GitKey $rowId)){throw 'Owned row changed during path observation'}
  $expected=(Join-Path $root $linked);$result=@()
  $otherOwner=if($linked -ceq "FixtureLinkedAlpha"){"FixtureBeta"}else{"FixtureRepo"}
  foreach($item in $values){
    $value=[string]$item.value;if($value.Length -gt 1024){throw 'Unbounded native row aggregate'}
    $projection=(WT-PathProjection @($value) $linked)[0]
    $result+=@{kind=$item.kind;length=$value.Length;exact=($value.Replace('/','\') -ieq $expected);
      pathLike=($value.IndexOf($otherOwner,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $projection.separator -or $projection.containsFixtureBasename -or $projection.containsEitherLinkedName -or $projection.containsRootBasename -or $projection.ellipsis -or $projection.absoluteLike -or $projection.extendedPrefix)}
  }
  return ,$result
}
function WT-Rows($baseline,$registration){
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
        $walker=[Windows.Automation.TreeWalker]::RawViewWalker;$parent=$e;$row=$null;$buttonChain=@()
        for($depth=0;$depth -lt 60;$depth++){
          $parent=$walker.GetParent($parent);if($null -eq $parent -or [Windows.Automation.Automation]::Compare($parent,$top)){break}
          $pc=$parent.Current;if($pc.ProcessId -notin $owners){throw 'Foreign native row ancestor'}
          $prid=@($parent.GetRuntimeId());if(!$prid.Count -or $prid.Count -gt 32){throw 'Missing exact native button ancestor ID'}
          $buttonChain+=@{uiaPid=$pc.ProcessId;role=$pc.ControlType.ProgrammaticName;runtimeId=$prid}
          if($pc.ControlType.ProgrammaticName -ceq 'ControlType.ListItem'){$row=$parent;break}
        }
        if($null -eq $row){$invalid=$true;continue}
        $rowId=WT-ControlIdentity $row $rect $owners $true 'row-container'
        $visibleRow=@($rowId.bounds[0],$rowId.bounds[1],[Math]::Min($rowId.bounds[2],$rect.Right),$rowId.bounds[3])
        if($button.bounds[0] -lt $visibleRow[0] -or $button.bounds[1] -lt $visibleRow[1] -or $button.bounds[2] -gt $visibleRow[2] -or $button.bounds[3] -gt $visibleRow[3]){throw 'Actionable worktree button outside exact visible row intersection'}
        $text=@();$leaves=@();$textCondition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty),([Windows.Automation.ControlType]::Text)
        foreach($leaf in $row.FindAll([Windows.Automation.TreeScope]::Descendants,$textCondition)){
          $lc=$leaf.Current;if($lc.ProcessId -notin $owners){throw 'Foreign native row leaf'}
          if(!$lc.IsOffscreen){
            $leafId=WT-ControlIdentity $leaf $rect $owners $false 'row-text'
            if($leafId.bounds[0] -lt $visibleRow[0] -or $leafId.bounds[1] -lt $visibleRow[1] -or $leafId.bounds[2] -gt $visibleRow[2] -or $leafId.bounds[3] -gt $visibleRow[3]){throw 'Native text leaf outside exact visible row intersection'}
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
          $diagnostic+=@{fixture=$pair[1];ownerCount=$ownCount;branchCount=$branchCount;linkedCount=$linkedCount;dirCount=$dir.Count;tailCount=$tail.Count;fullCount=$full.Count;leafCount=$text.Count;rowRole=$rowId.role;buttonEnabled=$button.enabled;pathProjection=(WT-PathProjection $text $pair[1])}
          $otherOwner=if($pair[0] -ceq 'FixtureRepo'){'FixtureBeta'}else{'FixtureRepo'}
          $otherLinked=if($pair[1] -ceq 'FixtureLinkedAlpha'){'FixtureLinkedBeta'}else{'FixtureLinkedAlpha'}
          $foreignText=@($text|Where-Object {$_ -ieq $otherOwner -or $_.IndexOf($otherLinked,[StringComparison]::OrdinalIgnoreCase) -ge 0}).Count
          if($ownCount -eq 1 -and $branchCount -eq 1 -and $linkedCount -eq 1 -and !$foreignText){
            $patterns=WT-ReadOwnedRowPath $row $rowId $rect $owners $pair[1]
            $projection=WT-PathProjection $text $pair[1]
            $leafPathLike=@($projection|Where-Object {$_.separator -or $_.containsFixtureBasename -or $_.containsEitherLinkedName -or $_.containsRootBasename -or $_.ellipsis -or $_.absoluteLike -or $_.extendedPrefix}).Count
            $patternExact=@($patterns|Where-Object {$_.exact}).Count
            $patternContradiction=@($patterns|Where-Object {$_.pathLike -and !$_.exact}).Count
            $diagnostic[-1].patternEvidence=$patterns
            $diagnostic[-1].leafPathLikeCount=$leafPathLike
            $diagnostic[-1].patternExactCount=$patternExact
            $diagnostic[-1].patternContradictionCount=$patternContradiction
            $classification=$null;$pathParts=@()
            if(($split -or $joined) -and !$patternContradiction){
              $classification=if($split){'exact-split'}else{'exact-full'}
              $pathParts=if($split){@($dir[0],$tail[0])}else{@($full[0])}
            }elseif(!$leafPathLike -and !$patternContradiction -and $patternExact -ge 1){
              $classification='native-pattern-exact';$pathParts=@((Join-Path $root $pair[1]))
            }elseif(!$leafPathLike -and !$patternContradiction -and !$patternExact){
              # Exact source AllWorktreesPage -> WorktreeEntry binds repo name
              # and one Git linked entry. Independent registered repo and
              # Git common-dir/branch/checkout roster must already be exact.
              $classification='source-git-unique'
            }
            if($classification){
              $diagnostic[-1].classification=$classification
              $registered=@($registration|Where-Object {$_.name -ceq $pair[0]})
              $main=$baseline[$pair[0]];$link=$baseline[$pair[1]]
              if($registered.Count -ne 1 -or $registered[0].path -ine (Join-Path $root $pair[0]) -or $main.root -ine $registered[0].path -or $link.root -ine (Join-Path $root $pair[1]) -or $main.common -ine $link.common -or $link.branch -cne 'FixtureWorktree' -or $main.worktrees.Count -ne 2){throw 'Exact unique private source/Git worktree mapping absent'}
              $mapping=@{owner=$pair[0];repoPath=$main.root;commonDir=$main.common;linkedCheckout=$link.root;branch=$link.branch}
              $match+=@{owner=$pair[0];linked=$pair[1];pathParts=$pathParts;ownerCount=$ownCount;branchCount=$branchCount;linkedCount=$linkedCount;pathClass=$classification;patternEvidence=$patterns;sourceMapping=$mapping}
            }
          }
        }
        if($diagnostic.Count -gt 16){throw 'Unbounded native row census'}
        if($match.Count -ne 1){$invalid=$true;continue}
        $p=$null;$invoke=$e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p);if($button.enabled -and !$invoke){$invalid=$true;continue}
        $rows+=@{element=$e;witness=@{owner=$match[0].owner;linked=$match[0].linked;branch='FixtureWorktree';kind='Linked';pathParts=@($match[0].pathParts);pathClass=$match[0].pathClass;patternEvidence=$match[0].patternEvidence;sourceMapping=$match[0].sourceMapping;ownerCount=$match[0].ownerCount;branchCount=$match[0].branchCount;linkedCount=$match[0].linkedCount;ancestorDepth=($depth+1);buttonAncestorChain=$buttonChain;textLeaves=$leaves;row=$rowId;rowVisibleIntersection=$visibleRow;control=$button;invokeAvailable=$invoke}}
        if($rows.Count -gt 2){throw 'Unexpected extra enabled worktree row'}
      }catch [Windows.Automation.ElementNotAvailableException]{$invalid=$true}
      catch [InvalidOperationException]{if($_.Exception.Message -cne 'WT strict row geometry transient'){throw};$invalid=$true}
    }
    if(!$invalid -and $rows.Count -eq 2 -and @($rows.witness.linked|Select-Object -Unique).Count -eq 2){Restart-Emit ('wt-row-diagnostic-'+[Guid]::NewGuid().ToString('n')+'.json') @{candidates=$diagnostic;possibleRows=2;noAction=$true;baselineAdmission=$false};return ,$rows}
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
  $beforeGit=WT-Git;$registration=WT-Registration 2
  if((Restart-GitKey $beforeGit) -cne (Restart-GitKey $baseline)){throw "Private Git roster changed before row selection"}
  $a=WT-Rows $beforeGit $registration;$shot=Snapshot ("wt-"+$phase+"-rows");$b=WT-Rows $beforeGit $registration
  if((Restart-GitKey (WT-Git)) -cne (Restart-GitKey $beforeGit) -or (Restart-GitKey (WT-Registration 2)) -cne (Restart-GitKey $registration)){throw "Exact private Git/registration changed before action"}
  $aw=@($a.witness|Sort-Object linked);$bw=@($b.witness|Sort-Object linked)
  if((Restart-GitKey $aw) -cne (Restart-GitKey $bw)){throw 'Exact pair of same-branch rows changed before activation'}
  $target=@($b|Where-Object {$_.witness.linked -ceq $linked});if($target.Count -ne 1 -or !$target[0].witness.control.enabled -or !$target[0].witness.invokeAvailable){throw 'Exact linked row ambiguous or disabled'}
  Restart-Emit ('wt-'+$phase+'-row-locator.json') @{rows=$aw;target=$linked;actualGit=$beforeGit;registration=$registration;pathScreenshot=$shot;sourceMappingScope="frozen-all-worktrees-entry-to-exact-private-git-row"}
  $p=$null;if(!$target[0].element.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){throw 'Exact row invoke unavailable'}
  $null=Verify-Window;([Windows.Automation.InvokePattern]$p).Invoke()
  Restart-Emit ('wt-'+$phase+'-row-action.json') @{rows=$bw;target=$linked;actualGit=$beforeGit;registration=$registration;pathScreenshot=$shot;sourceMappingScope="frozen-all-worktrees-entry-to-exact-private-git-row";operation='InvokePattern';once=$true;noFallback=$true}
  $selected=Restart-Selected ('wt-'+$phase) (Restart-Ids (Join-Path $root $linked)).tab
  Restart-OnlyPrimary $runtime ('wt-'+$phase+'-selected')
  $other=if($phase -ceq 'alpha'){WT-OtherSelection 'FixtureLinkedBeta' $false}else{WT-OtherSelection 'FixtureLinkedAlpha' $true}
  $git=WT-Git;if((Restart-GitKey $git) -cne (Restart-GitKey $baseline)){throw 'Actual linked open changed Git'}
  Restart-Emit ('wt-'+$phase+'-selected.json') @{selected=$selected;actualGit=$git;linked=$linked;otherSelection=$other;baselineAdmission=$false}
}
# Actual #298: both owned Open worktree buttons clipped 10 physical pixels on
# the 1024x768 hosted display. Keep all accessibility geometry gates intact.
# #303 failed before launch: hosted display mode cannot be queried.
# Never mutate display settings; use the existing owned HWND only.
function WT-ObserveDesktop {
  if(!$worktreeMode -or $env:GE_WIN_MATRIX_SCENARIO -cne 'core-worktree-repo' -or $env:GE_SIGNED_NATIVE_UI -cne 'core-worktree-repo' -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-signed-windows-core-matrix' -or [OwnedSignedWindow]::GetSystemMetrics(80) -ne 1){throw 'Exact dedicated single-monitor hosted Worktree only'}
  return ActualDesktop
}
function WT-WidenOwnedWindow($runtime){
  $null=Verify-Window;$before=Verify-Window;$desktop=ActualDesktop
  $work=New-Object OwnedSignedWindow+Rect
  if($app.Id -ne $runtime.pid -or $app.MainWindowHandle.ToInt64() -ne $runtime.window -or $app.StartTime.ToUniversalTime().ToString('o') -cne $runtime.start -or ![OwnedSignedWindow]::MonitorWork($app.MainWindowHandle,[ref]$work) -or !(Frame-Contained $work $desktop)){throw 'Exact owned Worktree window/work area changed'}
  $w=$work.Right-$work.Left-4;$h=$work.Bottom-$work.Top-4
  if($w -lt 1000 -or $h -lt 680){throw 'Wide hosted Worktree work area inadequate'}
  $null=Verify-Window
  if(![OwnedSignedWindow]::SetWindowPos($app.MainWindowHandle,[IntPtr]::Zero,$work.Left+2,$work.Top+2,$w,$h,0x14)){throw 'Exact Worktree owned window resize refused'}
  $deadline=(Get-Date).AddSeconds(10);$ready=$false
  do{
    $after=Verify-Window
    if((Frame-Contained $after $work) -and ($after.Right-$after.Left) -ge (($before.Right-$before.Left)+12) -and ($after.Bottom-$after.Top) -ge ($before.Bottom-$before.Top)){$ready=$true;break}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  if(!$ready -or (Restart-GitKey (Frame-Record (WT-ObserveDesktop))) -cne (Restart-GitKey (Frame-Record $desktop)) -or $app.Id -ne $runtime.pid -or $app.MainWindowHandle.ToInt64() -ne $runtime.window -or $app.StartTime.ToUniversalTime().ToString('o') -cne $runtime.start){throw 'Exact wide owned Worktree window not established'}
  Restart-Emit 'wt-window-widen.json' @{pid=$runtime.pid;window=$runtime.window;start=$runtime.start;before=(Frame-Record $before);after=(Frame-Record $after);desktop=(Frame-Record $desktop);work=(Frame-Record $work);requested=@{left=($work.Left+2);top=($work.Top+2);width=$w;height=$h};once=$true;baselineAdmission=$false}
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
  try{
    $null=Restart-Exact 'work-tab-all-worktrees' @('ControlType.TabItem') $true
    $null=WT-Rows $baseline $reg
  }finally{
    if((Restart-GitKey (WT-Git)) -cne (Restart-GitKey $baseline) -or (Restart-GitKey (WT-Registration 2)) -cne (Restart-GitKey $reg)){throw 'Diagnostic changed exact private Git or registration'}
    Restart-Emit 'wt-diagnostic-no-business.json' @{unchangedGit=$true;unchangedRegistration=$true;noRowAction=$true;baselineAdmission=$false}
    $exit=Restart-NormalClose $second 'restored'
    Restart-Emit 'wt-diagnostic-exit.json' @{normalExit=$exit;baselineAdmission=$false}
  }

}

function Run-WorktreeScenario {
  $desktop=WT-ObserveDesktop
  if((Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)){throw 'Unexpected existing app'}
  Restart-Emit 'wt-desktop-before.json' @{desktop=(Frame-Record $desktop);monitorCount=1;noDisplayChange=$true;baselineAdmission=$false}
  try {WT-RunScenario}
  finally {
    $after=WT-ObserveDesktop
    if((Restart-GitKey (Frame-Record $after)) -cne (Restart-GitKey (Frame-Record $desktop))){throw 'Hosted desktop geometry changed'}
    Restart-Emit 'wt-desktop-after.json' @{desktop=(Frame-Record $after);monitorCount=1;noDisplayChange=$true;baselineAdmission=$false}
  }
}
