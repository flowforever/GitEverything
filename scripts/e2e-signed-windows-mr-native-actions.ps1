# Candidate-only Windows signed MR UIA action layer; no installer or network provisioning here.
# Source-bound to 0.15.111 frozen PullRequestsPanel/RemotePrView/DiffSurface/ReviewQuickRun.
# Only invoke after exact signed Windows install, synthetic provider, Git baseline and preflight.
$mrTabId='work-tab-%5B%22127.0.0.1%22%2C%22team%2Fproject%22%2C4%5D'
function MR-Witness($element,[bool]$enabled){
    $c=$element.Current;$r=Verify-Window;$owners=Own-ProcessIds;$b=$c.BoundingRectangle;$id=@($element.GetRuntimeId())
    if ($c.ProcessId -notin $owners -or $c.IsOffscreen -or ($enabled -and !$c.IsEnabled) -or !$id.Count -or $id.Count -gt 32 -or $b.Width -le 0 -or $b.Height -le 0 -or $b.Left -lt $r.Left -or $b.Top -lt $r.Top -or $b.Right -gt $r.Right -or $b.Bottom -gt $r.Bottom) {throw 'Invalid owned MR control'}
    foreach ($v in @($b.Left,$b.Top,$b.Right,$b.Bottom)) {if ([Double]::IsNaN($v) -or [Double]::IsInfinity($v)){throw 'Invalid MR geometry'}}
    return @{pid=$app.Id;window=$app.MainWindowHandle.ToInt64();uiaPid=$c.ProcessId;role=$c.ControlType.ProgrammaticName;name=$c.Name;id=$c.AutomationId;runtimeId=$id;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom);windowBounds=@($r.Left,$r.Top,$r.Right,$r.Bottom);enabled=$c.IsEnabled}
}
function MR-Ancestor($e,[string]$name,[string[]]$roles) {
    $walker=[Windows.Automation.TreeWalker]::RawViewWalker;$owners=Own-ProcessIds
    $top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle);$p=$e
    for($i=0;$i -lt 60;$i++){
        $p=$walker.GetParent($p);if($null -eq $p -or [Windows.Automation.Automation]::Compare($p,$top)){break}
        $c=$p.Current;if($c.ProcessId -notin $owners){throw 'Foreign MR accessibility ancestor'}
        if($c.Name -ceq $name -and $c.ControlType.ProgrammaticName -cin $roles){return (MR-Witness $p $false)}
    }
    return $null
}
function MR-Candidates([string]$name,[string[]]$roles,[string]$ancestor,[string[]]$ancestorRoles,[bool]$enabled){
    $r=Verify-Window;$owners=Own-ProcessIds;$top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $cond=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$name
    $matches=@()
    foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)){
        $c=$e.Current;if($c.Name -cne $name -or $c.ControlType.ProgrammaticName -cnotin $roles -or $c.ProcessId -notin $owners -or $c.IsOffscreen){continue}
        $a=if($ancestor){MR-Ancestor $e $ancestor $ancestorRoles}else{$null}
        if($ancestor -and $null -eq $a){continue}
        $w=MR-Witness $e $enabled
        $matches+=@{element=$e;witness=@{control=$w;ancestor=$a}}
        if($matches.Count -gt 1){throw 'Ambiguous exact owned MR control'}
    }
    return $matches
}
function MR-Observe([scriptblock]$query){
    $deadline=(Get-Date).AddSeconds(35)
    do{
        $a=@(& $query);if($a.Count -eq 1){
            Start-Sleep -Milliseconds 200;$b=@(& $query)
            if($b.Count -eq 1 -and (Restart-GitKey $a[0].witness) -ceq (Restart-GitKey $b[0].witness)){return $b[0]}
        }
        Start-Sleep -Milliseconds 200
    }while((Get-Date)-lt$deadline)
    throw 'Exact owned MR witness unavailable; no fallback'
}
function MR-Act([scriptblock]$query,[string]$phase,[scriptblock]$assertIdentity){
    & $assertIdentity
    $x=MR-Observe $query
    Restart-Emit ('mr-'+$phase+'-locator.json') $x.witness
    $null=Verify-Window
    $last=@(& $query)
    if($last.Count -ne 1 -or ![Windows.Automation.Automation]::Compare($x.element,$last[0].element) -or (Restart-GitKey $last[0].witness) -cne (Restart-GitKey $x.witness)){throw 'Exact native MR target or ancestor changed before one action'}
    $e=$last[0].element;$p=$null;$op=''
    if($last[0].witness.control.role -cin @('ControlType.TabItem','ControlType.TreeItem') -and $e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p)){$op='SelectionItemPattern'}
    elseif($last[0].witness.control.role -ceq 'ControlType.Button' -and $e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$p)){$op='InvokePattern'}
    else{throw 'Exact source UIA action unavailable'}
    $null=Verify-Window
    if((Restart-GitKey (MR-Witness $e $true)) -cne (Restart-GitKey $last[0].witness.control)){throw 'Exact MR control changed before one action'}
    if($op -ceq 'SelectionItemPattern'){([Windows.Automation.SelectionItemPattern]$p).Select()}else{([Windows.Automation.InvokePattern]$p).Invoke()}
    Restart-Emit ('mr-'+$phase+'-action.json') @{witness=$x.witness;operation=$op;once=$true;noFallback=$true}
}
function MR-Row(){
    $top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle);$owners=Own-ProcessIds
    $condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty),([Windows.Automation.ControlType]::Button)
    $matches=@();$diag=@()
    $all=$top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition);if($all.Count -gt 2500){throw 'Unbounded MR button census'}
    foreach($e in $all){
        $c=$e.Current;if($c.ProcessId -notin $owners -or $c.IsOffscreen){continue}
        $name=($c.Name -replace '\s+',' ').Trim()
        # Lexically bounded exact Linux-observed aggregate source shape OR
        # complete distinct title and IID text leaves from this same button.
        $aggregate=$name -cmatch '^Fixture signed MR scope ! ?4(?: (?:Pipeline: ?)?(?:Not available|—))?(?: (?:Author: ?)?@fixture-user Open(?: (?:Pipeline: ?)?(?:Not available|—))? 1 year ago (?:Target branch: ?)?main)?$'
        $leaves=@();$leafCondition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty),([Windows.Automation.ControlType]::Text)
        $rowLeaves=$e.FindAll([Windows.Automation.TreeScope]::Descendants,$leafCondition);if($rowLeaves.Count -gt 128){throw 'Unbounded MR row text census'}
        foreach($leaf in $rowLeaves){
            $lc=$leaf.Current;if($lc.IsOffscreen -or $lc.ProcessId -notin $owners){continue}
            if($lc.Name -cin @('Fixture signed MR scope','!4','! 4')){
                $a=MR-Ancestor $leaf $c.Name @('ControlType.Button')
                if($null -eq $a -or ($a.runtimeId -join ',') -cne (@($e.GetRuntimeId()) -join ',')){continue}
                $leaves+=@(MR-Witness $leaf $false)
            }
        }
        $titles=@($leaves|Where-Object {$_.name -ceq 'Fixture signed MR scope'})
        $iids=@($leaves|Where-Object {$_.name -cin @('!4','! 4')})
        $pair=$titles.Count -eq 1 -and $iids.Count -eq 1 -and ($titles[0].runtimeId -join ',') -cne ($iids[0].runtimeId -join ',')
        if(!$aggregate -and !$pair){continue}
        $owner=MR-Ancestor $e 'FixtureRepo' @('ControlType.Pane','ControlType.Group')
        if($null -eq $owner){continue}
        $w=MR-Witness $e $true
        $matches+=@{element=$e;witness=@{control=$w;ancestor=$owner;mode=$(if($aggregate){'aggregate'}else{'distinct-leaves'});title=$(if($pair){$titles[0]}else{$null});iid=$(if($pair){$iids[0]}else{$null})}}
        if($matches.Count -gt 1){throw 'Ambiguous exact MR row'}
    }
    return $matches
}
function MR-Selected([string]$phase,[string]$id){
    $w=Restart-Selected ('mr-'+$phase) $id
    Restart-Emit ('mr-'+$phase+'-selected.json') $w
    return $w
}
function Run-MRNativeActions($runtime,[string]$repoTab,[string]$head,[scriptblock]$assertGit,[scriptblock]$assertForge){
    # Caller supplies independently verified Git and exact app-child TLS
    # comparison oracles; these are not replaceable by a UI-only condition.
    if($head -cnotmatch '^[0-9a-f]{40}$'){throw 'Exact Git fixture HEAD unavailable'}
    $null=MR-Selected 'repository' $repoTab
    MR-Act {MR-Candidates 'Merge Requests' @('ControlType.TabItem') 'FixtureRepo' @('ControlType.Pane','ControlType.Group') $true} 'repository-mrs' $assertGit
    $mrRepoTab=MR-Observe {MR-Candidates 'Merge Requests' @('ControlType.TabItem') 'FixtureRepo' @('ControlType.Pane','ControlType.Group') $true}
    $p=$null;if(!$mrRepoTab.element.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p) -or !([Windows.Automation.SelectionItemPattern]$p).Current.IsSelected){throw 'Exact repository MR section not selected'}
    $null=MR-Selected 'repository-mrs' $repoTab
    MR-Act {MR-Row} 'open' $assertGit
    $null=MR-Selected 'opened' $mrTabId
    & $assertForge
    MR-Act {MR-Candidates 'Changes (1)' @('ControlType.Button') 'Review sections' @('ControlType.Group','ControlType.Pane','ControlType.ToolBar') $true} 'changes' $assertForge
    $null=MR-Selected 'changes' $mrTabId
    MR-Act {MR-Candidates 'fixture-mr.txt' @('ControlType.TreeItem') 'Changed files' @('ControlType.Tree') $true} 'file' $assertForge
    $file=MR-Observe {MR-Candidates 'fixture-mr.txt' @('ControlType.TreeItem') 'Changed files' @('ControlType.Tree') $true}
    $p=$null;if(!$file.element.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$p) -or !([Windows.Automation.SelectionItemPattern]$p).Current.IsSelected){throw 'Exact changed file not selected'}
    $diffWitnesses=@()
    foreach($token in @('FIXTURE_MR_OLD_LINE','FIXTURE_MR_NEW_HEAD_LINE')){
        $x=MR-Observe {MR-Candidates $token @('ControlType.Text') 'Diff of fixture-mr.txt' @('ControlType.Group','ControlType.Pane') $false}
        $vp=$null;if($x.element.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$vp) -and !([Windows.Automation.ValuePattern]$vp).Current.IsReadOnly){throw 'Diff source token is editable'}
        $diffWitnesses+=@($x.witness)
        Restart-Emit ('mr-diff-'+$token+'.json') @{witness=$x.witness;screenshot=(Snapshot ('mr-diff-'+$token));readonlyTextRole=$true;noFallback=$true}
    }
    if($diffWitnesses.Count -ne 2 -or ($diffWitnesses[0].control.runtimeId -join ',') -ceq ($diffWitnesses[1].control.runtimeId -join ',') -or ($diffWitnesses[0].control.bounds -join ',') -ceq ($diffWitnesses[1].control.bounds -join ',') -or (Restart-GitKey $diffWitnesses[0].ancestor) -cne (Restart-GitKey $diffWitnesses[1].ancestor)){throw 'Source lines not distinct in the same exact native diff group'}
    & $assertForge
    MR-Act {MR-Candidates 'Review' @('ControlType.Button') 'Review sections' @('ControlType.Group','ControlType.Pane','ControlType.ToolBar') $true} 'review' $assertForge
    $null=MR-Selected 'review' $mrTabId
    $expected='Review 4 · 1 Changed files · HEAD '+$head.Substring(0,8)
    $selected=Restart-Exact $mrTabId @('ControlType.TabItem') $true
    $selectedName=$selected.Current.Name
    if(!$selectedName -or $selectedName.Length -gt 256){throw 'Exact selected MR tab name unavailable'}
    $x=MR-Observe {MR-Candidates $expected @('ControlType.Text') $selectedName @('ControlType.Pane','ControlType.Group') $false}
    Restart-Emit 'mr-review-head.json' @{witness=$x.witness;screenshot=(Snapshot 'mr-review-head');noFallback=$true}
    & $assertForge;& $assertGit
}
