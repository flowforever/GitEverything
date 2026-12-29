# Inert exact native Windows sync fixture. No coordinate/OCR/fallback action.
$syncOracle=Join-Path $PSScriptRoot 'e2e-signed-windows-git-sync.py'
$pullLabel='Pull '+[char]0x2014+' 1 commit to pull from origin/main'
$dialogLabel='Stash your changes and pull?'
$pushDescription='Push '+[char]0x2014+' 1 commit to push to origin/main'
function Sync-Op([string]$operation,[string]$phase='',[string]$previous=''){
  if ($operation -cin @('setup','snapshot')) {$raw=& python -B $syncOracle $operation $root}
  elseif ($operation -cin @('seed','check') -and $phase -cin @('incoming','fetched','pulled','outgoing','pushed','conflict','conflict-fetched','cancelled','post-exit') -and $previous -cin @('baseline','incoming','fetched','pulled','outgoing','pushed','conflict','conflict-fetched','cancelled')) {
    $raw=& python -B $syncOracle $operation $root $phase (Join-Path $out ('sync-'+$previous+'.json'))
  } else {throw 'Unknown signed local-sync oracle operation'}
  if ($LASTEXITCODE -ne 0) {throw "Exact local-sync oracle failed: $operation/$phase"}
  return (($raw -join "`n")|ConvertFrom-Json -AsHashtable)
}
function Sync-Wait([string]$phase,[string]$previous){
  $deadline=(Get-Date).AddSeconds(35)
  do {try{$row=Sync-Op check $phase $previous;Restart-Emit ('sync-'+$phase+'.json') $row;return $row}catch{Start-Sleep -Milliseconds 250}}while((Get-Date)-lt$deadline)
  throw "Exact actual local-sync transition failed: $phase"
}
function Sync-Identity($e){
  $c=$e.Current;$id=@($e.GetRuntimeId());$b=$c.BoundingRectangle
  if (!$id.Count){throw 'Synthetic sync native runtime ID missing'}
  return @{pid=$app.Id;window=$app.MainWindowHandle.ToInt64();uiaPid=$c.ProcessId;name=$c.Name;role=$c.ControlType.ProgrammaticName;runtimeId=$id;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom);enabled=$c.IsEnabled}
}
function Sync-NamedAncestry($e,$top,$owners){
  $walker=[Windows.Automation.TreeWalker]::RawViewWalker;$p=$e;$rows=@()
  for($depth=0;$depth -lt 60;$depth++){
    $p=$walker.GetParent($p)
    if ($null -eq $p){throw 'Detached synthetic sync element'}
    if ([Windows.Automation.Automation]::Compare($p,$top)){break}
    $c=$p.Current
    if ($c.ProcessId -notin $owners){throw 'Foreign ancestor of synthetic sync control'}
    if ($c.Name -cin @('Sync actions','Repository tools','Sync',$dialogLabel)){
      $rid=@($p.GetRuntimeId())
      if (!$rid.Count){throw 'Native sync ancestor identity missing'}
      $b=$c.BoundingRectangle
      $rows+=@{name=$c.Name;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;runtimeId=$rid;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom)}
    }
  }
  if ($depth -ge 60){throw 'Unbounded native sync ancestry'}
  return ,$rows
}
function Sync-Locate([string]$label,[string]$role,[string]$kind,[bool]$required=$true){
  if ($label -cnotin @('Fetch',$pullLabel,'Repository tools','Push','Stash and reapply','Cancel') -or $role -cnotin @('ControlType.Button','ControlType.MenuItem') -or $kind -cnotin @('sync','tools','push','dialog')){throw 'Unknown synthetic native sync control'}
  $deadline=(Get-Date).AddSeconds($(if($required){25}else{1}))
  do{
    $rect=Verify-Window;$owners=Own-ProcessIds;$top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $cond=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$label
    $matches=@();$census=@()
    foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)){
      try{
        $c=$e.Current
        if ($c.ProcessId -notin $owners -or $c.Name -cne $label){continue}
        $b=$c.BoundingRectangle;$inside=$b.Width -gt 0 -and $b.Height -gt 0 -and $b.Left -ge $rect.Left -and $b.Top -ge $rect.Top -and $b.Right -le $rect.Right -and $b.Bottom -le $rect.Bottom
        $anc=Sync-NamedAncestry $e $top $owners
        $sync=@($anc|Where-Object {$_.name -ceq 'Sync actions' -and $_.role -ceq 'ControlType.Group'})
        $menu=@($anc|Where-Object {$_.name -ceq 'Repository tools' -and $_.role -ceq 'ControlType.Menu'})
        $group=@($anc|Where-Object {$_.name -ceq 'Sync' -and $_.role -ceq 'ControlType.Group'})
        $dialog=@($anc|Where-Object {$_.name -ceq $dialogLabel -and $_.role -cin @('ControlType.Window','ControlType.Pane','ControlType.Group')})
        $context=($kind -ceq 'sync' -and $sync.Count -eq 1) -or ($kind -ceq 'tools' -and $menu.Count -eq 0) -or ($kind -ceq 'push' -and $menu.Count -eq 1 -and $group.Count -eq 1) -or ($kind -ceq 'dialog' -and $dialog.Count -eq 1)
        $p=$null;$invoke=$e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)
        $p=$null;$expand=$e.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p)
        $census+=@{name=$label;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;enabled=$c.IsEnabled;offscreen=$c.IsOffscreen;insideWindow=$inside;ancestry=$anc;invoke=$invoke;expand=$expand}
        if ($census.Count -gt 32){throw 'Unbounded exact source-label sync census'}
        if ($kind -ceq 'push' -and $c.HelpText -cnotin @('',$pushDescription)){continue}
        if ($c.ControlType.ProgrammaticName -ceq $role -and !$c.IsOffscreen -and $c.IsEnabled -and $inside -and $context){$matches+=@{element=$e;id=(Sync-Identity $e);ancestry=$anc}}
      }catch [Windows.Automation.ElementNotAvailableException]{continue}
    }
    if ($matches.Count -eq 1){return $matches[0]}
    if ($matches.Count -gt 1){break}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  if (!$required -and !$matches.Count -and !$census.Count){return $null}
  Restart-Emit ('sync-locator-failure-'+($kind+'-'+$label -replace '[^A-Za-z0-9]','_')+'.json') @{label=$label;role=$role;kind=$kind;matches=$matches.Count;ownedCandidates=$census;baselineAdmission=$false}
  throw "Exact source-named owned sync target missing or ambiguous: $kind"
}
function Sync-Action([string]$label,[string]$role,[string]$kind,[string]$phase,$runtime,$tabId,$expected=$null){
  Restart-OnlyPrimary $runtime ('sync-'+$phase+'-owner')
  $registered=Restart-Registration $true
  if ($registered -ine $repo){throw 'Owned sync checkout registration changed'}
  if ($kind -cin @('dialog','push')) {
    $prior=if($kind -ceq 'push'){'tools'}else{'dirty-pull'}
    $previous=(Get-Content -Raw (Join-Path $out ('sync-'+$prior+'-selection.json'))|ConvertFrom-Json -AsHashtable)
    if ($previous.registered -ine $registered -or $previous.selected.id -cne $tabId){throw 'Popup has no preceding selected fixture proof'}
    Restart-Emit ('sync-'+$phase+'-selection.json') @{registered=$registered;previousPhase=$prior;selected=$previous.selected}
  } else {
    Restart-Emit ('sync-'+$phase+'-selection.json') @{registered=$registered;previousPhase=$null;selected=(Restart-Selected ('sync-'+$phase+'-before') $tabId)}
  }
  $one=Sync-Locate $label $role $kind;$two=Sync-Locate $label $role $kind
  if ((Restart-GitKey $one.id) -cne (Restart-GitKey $two.id) -or (Restart-GitKey $one.ancestry) -cne (Restart-GitKey $two.ancestry)){throw 'Exact native sync control changed'}
  if ($null -ne $expected -and (Restart-GitKey (Sync-Op snapshot)) -cne (Restart-GitKey $expected)){throw 'Actual Git changed before one-shot user action'}
  $p=$null
  if (!$two.element.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){throw 'Exact source click InvokePattern unavailable'}
  Restart-Emit ('sync-'+$phase+'-locator.json') @{control=$two.id;ancestry=$two.ancestry}
  if ($kind -cnotin @('dialog','push')) {
    $chosen=Restart-Exact $tabId @('ControlType.TabItem') $true
    $record=(Get-Content -Raw (Join-Path $out ('sync-'+$phase+'-selection.json'))|ConvertFrom-Json -AsHashtable).selected
    if ((Restart-GitKey @($chosen.GetRuntimeId())) -cne (Restart-GitKey $record.runtimeId) -or $chosen.Current.ProcessId -ne $record.uiaPid){throw 'Selected tab changed before sync action'}
  }
  $null=Verify-Window
  ([Windows.Automation.InvokePattern]$p).Invoke()
  Restart-Emit ('sync-'+$phase+'-action.json') @{control=$two.id;ancestry=$two.ancestry;operation='InvokePattern';once=$true;noFallback=$true}
}
function Sync-OpenTools($runtime,$tabId,$expected){
  Restart-OnlyPrimary $runtime 'sync-tools-owner'
  $registered=Restart-Registration $true
  if ($registered -ine $repo){throw 'Owned sync checkout registration changed'}
  Restart-Emit 'sync-tools-selection.json' @{registered=$registered;previousPhase=$null;selected=(Restart-Selected 'sync-tools-before' $tabId)}
  $one=Sync-Locate 'Repository tools' 'ControlType.Button' 'tools';$two=Sync-Locate 'Repository tools' 'ControlType.Button' 'tools'
  if ((Restart-GitKey $one.id) -cne (Restart-GitKey $two.id) -or (Restart-GitKey $expected) -cne (Restart-GitKey (Sync-Op snapshot))){throw 'Exact tools trigger or Git changed'}
  $p=$null
  if (!$one.element.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ExpandCollapsePattern]$p).Current.ExpandCollapseState -ne [Windows.Automation.ExpandCollapseState]::Collapsed){throw 'Exact tools disclosure not proven collapsed'}
  $p=$null
  if (!$two.element.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ExpandCollapsePattern]$p).Current.ExpandCollapseState -ne [Windows.Automation.ExpandCollapseState]::Collapsed){throw 'Exact tools disclosure state changed'}
  $chosen=Restart-Exact $tabId @('ControlType.TabItem') $true
  $record=(Get-Content -Raw (Join-Path $out 'sync-tools-selection.json')|ConvertFrom-Json -AsHashtable).selected
  if ((Restart-GitKey @($chosen.GetRuntimeId())) -cne (Restart-GitKey $record.runtimeId) -or $chosen.Current.ProcessId -ne $record.uiaPid){throw 'Selected tab changed before tools disclosure'}
  $null=Verify-Window
  ([Windows.Automation.ExpandCollapsePattern]$p).Expand()
  $push=Sync-Locate 'Push' 'ControlType.MenuItem' 'push'
  $after=Sync-Locate 'Repository tools' 'ControlType.Button' 'tools';$p=$null
  if ((Restart-GitKey $one.id.runtimeId) -cne (Restart-GitKey $after.id.runtimeId) -or $one.id.uiaPid -ne $after.id.uiaPid -or !$after.element.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ExpandCollapsePattern]$p).Current.ExpandCollapseState -ne [Windows.Automation.ExpandCollapseState]::Expanded){throw 'Exact tools disclosure did not expand on same native control'}
  if ((Restart-GitKey $expected) -cne (Restart-GitKey (Sync-Op snapshot))){throw 'Opening tools changed Git'}
  Restart-Emit 'sync-tools-action.json' @{control=$one.id;afterControl=$after.id;operation='ExpandCollapsePattern';beforeState='Collapsed';afterState='Expanded';pushControl=$push.id;pushAncestry=$push.ancestry;once=$true;noFallback=$true}
}
function Run-SyncScenario{
  $null=Restart-Registration $false
  $present=@($verbs|Where-Object {Test-Path -LiteralPath $_})
  if ($present.Count -ne 1){throw 'Exact actual shell verb absent/ambiguous'}
  $verb=Get-Item -LiteralPath $present[0];$command=Get-Item -LiteralPath (Join-Path $present[0] 'command')
  if ($verb.GetValue('MUIVerb') -cne 'Open in GitEverything' -or $command.GetValue('') -ine ('"'+$binary+'" --open-folder "%1\."')){throw 'Wrong actual native shell target'}
  $base=Sync-Op snapshot;Restart-Emit 'sync-baseline.json' $base
  if ((Restart-GitKey $base) -cne (Restart-GitKey (Get-Content -Raw (Join-Path $out 'sync-setup.json')|ConvertFrom-Json -AsHashtable))){throw 'Synthetic setup changed before launch'}
  $runtime=Restart-Launch 'first';$registered=Restart-Registration $true;$ids=Restart-Ids $registered
  $selected=Restart-Selected 'sync-start' $ids.tab
  Restart-Emit 'sync-actual-ingress.json' @{runtime=$runtime;selected=$selected;registered=$registered;nativeShellVerb=$command.GetValue('');baselineAdmission=$false}
  if ((Restart-GitKey (Sync-Op snapshot)) -cne (Restart-GitKey $base)){throw 'Signed shell ingress unexpectedly changed Git'}
  $incoming=Sync-Op seed incoming baseline;Restart-Emit 'sync-incoming.json' $incoming
  Sync-Action 'Fetch' 'ControlType.Button' 'sync' 'fetched' $runtime $ids.tab $incoming
  $fetched=Sync-Wait fetched incoming;Restart-Emit 'sync-fetched-screenshot.json' (Snapshot 'sync-fetched')
  Sync-Action $pullLabel 'ControlType.Button' 'sync' 'pulled' $runtime $ids.tab $fetched
  $pulled=Sync-Wait pulled fetched;Restart-Emit 'sync-pulled-screenshot.json' (Snapshot 'sync-pulled')
  $outgoing=Sync-Op seed outgoing pulled;Restart-Emit 'sync-outgoing.json' $outgoing
  Sync-OpenTools $runtime $ids.tab $outgoing
  Sync-Action 'Push' 'ControlType.MenuItem' 'push' 'pushed' $runtime $ids.tab $outgoing
  $pushed=Sync-Wait pushed outgoing;Restart-Emit 'sync-pushed-screenshot.json' (Snapshot 'sync-pushed')
  $conflict=Sync-Op seed conflict pushed;Restart-Emit 'sync-conflict.json' $conflict
  Sync-Action 'Fetch' 'ControlType.Button' 'sync' 'conflict-fetched' $runtime $ids.tab $conflict
  $protected=Sync-Wait conflict-fetched conflict
  Sync-Action $pullLabel 'ControlType.Button' 'sync' 'dirty-pull' $runtime $ids.tab $protected
  $offer=Sync-Locate 'Stash and reapply' 'ControlType.Button' 'dialog';$cancel=Sync-Locate 'Cancel' 'ControlType.Button' 'dialog'
  if ((Restart-GitKey $offer.ancestry) -cne (Restart-GitKey $cancel.ancestry) -or (Restart-GitKey (Sync-Op snapshot)) -cne (Restart-GitKey $protected)){throw 'Wrong native protected Pull dialog or Git mutated before consent'}
  Restart-Emit 'sync-protection-dialog.json' @{offer=$offer.id;cancel=$cancel.id;ancestry=$offer.ancestry;gitBeforeConsent=$protected}
  Restart-Emit 'sync-protection-screenshot.json' (Snapshot 'sync-protection')
  Sync-Action 'Cancel' 'ControlType.Button' 'dialog' 'cancelled' $runtime $ids.tab $protected
  $null=Sync-Locate 'Stash and reapply' 'ControlType.Button' 'dialog' $false
  $null=Restart-Exact $ids.tab @('ControlType.TabItem') $true
  $cancelled=Sync-Wait cancelled conflict-fetched
  Restart-Emit 'sync-cancelled-screenshot.json' (Snapshot 'sync-cancelled')
  $exit=Restart-NormalClose $runtime 'first'
  $post=Sync-Op check post-exit cancelled
  if ((Restart-Registration $true) -ine $registered -or (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)){throw 'Normal close changed registered checkout or signed asset'}
  Restart-Emit 'sync-exit.json' @{exit=$exit;runtime=$runtime;actualPostExitGit=$post;signedPackageUnchanged=$true;baselineAdmission=$false}
}
