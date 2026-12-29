# Inert helper loaded only into the exact signed Windows fixture launcher.
# Frozen ChangesPanel/CommitBox labels, not assumed Windows runtime UIA proof.
# No fallback click, no user/real remote access, no Git mutation after launch.
$indexOracle=Join-Path $PSScriptRoot 'e2e-signed-windows-index-commit.py'
function Index-Oracle([string]$phase='snapshot'){
  if ($phase -cin @('snapshot','baseline')) {$raw=& python -B $indexOracle $phase $repo}
  elseif ($phase -cin @('staged','unstaged','restaged','draft','committed')) {
    $raw=& python -B $indexOracle phase $repo $phase (Join-Path $out 'index-baseline.json')
  } else {throw 'Unknown read-only index phase'}
  if ($LASTEXITCODE -ne 0) {throw "Exact Git oracle not established: $phase"}
  return (($raw -join "`n")|ConvertFrom-Json -AsHashtable)
}
function Index-Wait([string]$phase){
  $deadline=(Get-Date).AddSeconds(30)
  do {try {$row=Index-Oracle $phase;Restart-Emit ('index-'+$phase+'.json') $row;return $row} catch {Start-Sleep -Milliseconds 250}}while((Get-Date)-lt$deadline)
  throw "Actual Git state not reached after one-shot action: $phase"
}
# Fixed known synthetic names only; diagnostics neither discover a new selector
# nor expose arbitrary UI contents. Traverse only the verified owned HWND root.
function Index-Locate([string]$label,[string]$role,[bool]$commitScope,[bool]$required=$true){
  if ($label -cnotin @('Stage all','Unstage all','Commit','Commit title','Commit (1) to main') -or $role -cnotin @('ControlType.Button','ControlType.Edit')) {throw 'Unknown native index control'}
  $deadline=(Get-Date).AddSeconds($(if($required){25}else{1}))
  do {
    $rect=Verify-Window;$owners=Own-ProcessIds
    $top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $cond=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$label
    $matches=@();$census=@()
    foreach ($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)) {
      try {
        $c=$e.Current
        if ($c.ProcessId -notin $owners -or $c.Name -cne $label) {continue}
        $b=$c.BoundingRectangle;$inside=$b.Width -gt 0 -and $b.Height -gt 0 -and $b.Left -ge $rect.Left -and $b.Top -ge $rect.Top -and $b.Right -le $rect.Right -and $b.Bottom -le $rect.Bottom
        # Commit form is the exact source-named region; require just one
        # owned matching ancestor, regardless of OS projection of region.
        $ancestorCount=0;$parent=$e;$walker=[Windows.Automation.TreeWalker]::RawViewWalker
        for($depth=0;$depth -lt 60;$depth++){
          $parent=$walker.GetParent($parent);if ($null -eq $parent){break}
          if ([Windows.Automation.Automation]::Compare($parent,$top)){break}
          $pc=$parent.Current
          if ($pc.ProcessId -notin $owners){throw 'Foreign ancestor in fixture native tree'}
          if ($pc.Name -ceq 'Commit form'){$ancestorCount++}
        }
        if ($depth -ge 60){throw 'Unbounded fixture native ancestor chain'}
        $p=$null;$invoke=$e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)
        $p=$null;$value=$e.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$p)
        $census+=@{name=$label;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;enabled=$c.IsEnabled;offscreen=$c.IsOffscreen;insideWindow=$inside;commitAncestorCount=$ancestorCount;invoke=$invoke;value=$value}
        if ($census.Count -gt 16){throw 'Unbounded exact-name native census'}
        if ($c.ControlType.ProgrammaticName -ceq $role -and !$c.IsOffscreen -and $c.IsEnabled -and $inside -and (!$commitScope -or $ancestorCount -eq 1)) {$matches+=,$e}
      }catch [Windows.Automation.ElementNotAvailableException]{continue}
    }
    if ($matches.Count -eq 1){return $matches[0]}
    if ($matches.Count -gt 1){break}
    Start-Sleep -Milliseconds 200
  }while((Get-Date)-lt$deadline)
  if (!$required -and !$matches.Count -and !$census.Count){return $null}
  Restart-Emit ('index-target-failure-'+($label -replace '[^A-Za-z0-9]','_')+'.json') @{label=$label;role=$role;commitScope=$commitScope;possibleMatches=$matches.Count;ownedCandidates=$census;baselineAdmission=$false}
  throw "Exact visible owned index control missing or ambiguous: $label"
}
function Index-Identity($element){
  $c=$element.Current;$rid=@($element.GetRuntimeId());$b=$c.BoundingRectangle
  if (!$rid.Count){throw 'Native index runtime ID missing'}
  return @{pid=$app.Id;window=$app.MainWindowHandle.ToInt64();uiaPid=$c.ProcessId;name=$c.Name;role=$c.ControlType.ProgrammaticName;runtimeId=$rid;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom);enabled=$c.IsEnabled}
}
function Index-Invoke([string]$label,[string]$phase,[bool]$commitScope,$runtime,$tabId){
  Restart-OnlyPrimary $runtime ('index-'+$phase+'-owner')
  $null=Restart-Exact $tabId @('ControlType.TabItem') $true
  $e=Index-Locate $label 'ControlType.Button' $commitScope;$id=Index-Identity $e
  $again=Index-Locate $label 'ControlType.Button' $commitScope;$id2=Index-Identity $again
  if ((Restart-GitKey $id) -cne (Restart-GitKey $id2)){throw 'Exact native index control changed before action'}
  Restart-Emit ('index-'+$phase+'-locator.json') $id
  $p=$null
  if (!$again.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){throw 'Exact native InvokePattern unavailable'}
  $null=Verify-Window
  ([Windows.Automation.InvokePattern]$p).Invoke()
  Restart-Emit ('index-'+$phase+'-action.json') @{control=$id;operation='InvokePattern';once=$true;noFallback=$true}
}
function Index-FillTitle($runtime,$tabId){
  Restart-OnlyPrimary $runtime 'index-title-owner'
  $null=Restart-Exact $tabId @('ControlType.TabItem') $true
  $e=Index-Locate 'Commit title' 'ControlType.Edit' $true;$id=Index-Identity $e
  $p=$null
  if (!$e.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ValuePattern]$p).Current.Value -cne ''){throw 'Exact initially empty native title edit unavailable'}
  $again=Index-Locate 'Commit title' 'ControlType.Edit' $true
  if ((Restart-GitKey $id) -cne (Restart-GitKey (Index-Identity $again))){throw 'Exact native edit changed'}
  Restart-Emit 'index-title-locator.json' $id
  $again.SetFocus()
  $active=[Windows.Automation.AutomationElement]::FocusedElement
  if ($null -eq $active -or $active.Current.ProcessId -notin (Own-ProcessIds) -or (@($active.GetRuntimeId()) -join ',') -cne (@($id.runtimeId) -join ',')){throw 'Exact owned title focus not established'}
  if ((Restart-GitKey (Index-Identity $active)) -cne (Restart-GitKey $id)){throw 'Exact title focus changed'}
  $null=Verify-Window
  # Single fixed literal with no SendKeys metacharacters. No arbitrary input.
  [Windows.Forms.SendKeys]::SendWait('Released GUI commit fixture')
  $null=Verify-Window
  $after=Index-Locate 'Commit title' 'ControlType.Edit' $true
  $p=$null
  if ((Restart-GitKey (Index-Identity $after)) -cne (Restart-GitKey $id) -or !$after.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$p) -or ([Windows.Automation.ValuePattern]$p).Current.Value -cne 'Released GUI commit fixture'){throw 'Typed exact native commit title not observed'}
  Restart-Emit 'index-title-action.json' @{control=$id;operation='focused-native-text';once=$true;value='Released GUI commit fixture';noFallback=$true}
}
function Run-IndexScenario {
  # Actual prior Windows shell-open route, exact registry verb and selected
  # synthetic checkout. Do not replay or claim duplicate/restart.
  $null=Restart-Registration $false
  $present=@($verbs|Where-Object {Test-Path -LiteralPath $_})
  if ($present.Count -ne 1){throw 'Exact actual shell verb absent/ambiguous'}
  $verb=Get-Item -LiteralPath $present[0];$command=Get-Item -LiteralPath (Join-Path $present[0] 'command')
  if ($verb.GetValue('MUIVerb') -cne 'Open in GitEverything' -or $command.GetValue('') -ine ('"'+$binary+'" --open-folder "%1\."')){throw 'Wrong actual native shell target'}
  $baseline=Index-Oracle baseline
  Restart-Emit 'index-baseline.json' $baseline
  $runtime=Restart-Launch 'first';$registered=Restart-Registration $true;$ids=Restart-Ids $registered
  $selected=Restart-Selected 'index-start' $ids.tab
  Restart-Emit 'index-actual-ingress.json' @{runtime=$runtime;selected=$selected;registered=$registered;nativeShellVerb=$command.GetValue('');baselineAdmission=$false}
  if ((Restart-GitKey (Index-Oracle)) -cne (Restart-GitKey $baseline)){throw 'Signed shell ingress unexpectedly mutated Git'}
  Index-Invoke 'Stage all' 'staged' $false $runtime $ids.tab
  $null=Index-Wait 'staged';Restart-Emit 'index-staged-screenshot.json' (Snapshot 'index-staged')
  Index-Invoke 'Unstage all' 'unstaged' $false $runtime $ids.tab
  $null=Index-Wait 'unstaged';Restart-Emit 'index-unstaged-screenshot.json' (Snapshot 'index-unstaged')
  Index-Invoke 'Stage all' 'restaged' $false $runtime $ids.tab
  $null=Index-Wait 'restaged'
  # Disclosure may already be expanded. Read-only exact edit probe first;
  # only exact inaccessible/absent control is not treated as a success.
  if ($null -eq (Index-Locate 'Commit title' 'ControlType.Edit' $true $false)) {
    $toggle=Index-Locate 'Commit' 'ControlType.Button' $true
    $expand=$null
    if (!$toggle.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$expand) -or ([Windows.Automation.ExpandCollapsePattern]$expand).Current.ExpandCollapseState -ne [Windows.Automation.ExpandCollapseState]::Collapsed) {
      Restart-Emit 'index-commit-disclosure-unproved.json' @{control=Index-Identity $toggle;baselineAdmission=$false}
      throw 'Cannot prove exact native Commit disclosure collapsed'
    }
    Index-Invoke 'Commit' 'disclose-commit' $true $runtime $ids.tab
  }
  Index-FillTitle $runtime $ids.tab
  $null=Index-Wait 'draft';Restart-Emit 'index-draft-screenshot.json' (Snapshot 'index-draft')
  Index-Invoke 'Commit (1) to main' 'committed' $true $runtime $ids.tab
  $committed=Index-Wait 'committed';Restart-Emit 'index-committed-screenshot.json' (Snapshot 'index-committed')
  $exit=Restart-NormalClose $runtime 'first'
  if ((Restart-GitKey (Index-Oracle)) -cne (Restart-GitKey $committed) -or (Restart-Registration $true) -ine $registered){throw 'Normal close changed committed fixture'}
  if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)){throw 'Signed package changed'}
  Restart-Emit 'index-exit.json' @{exit=$exit;runtime=$runtime;actualPostExitGit=$committed;signedPackageUnchanged=$true;baselineAdmission=$false}
}
