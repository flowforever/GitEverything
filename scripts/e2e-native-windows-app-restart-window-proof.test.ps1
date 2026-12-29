$ErrorActionPreference='Stop'
. ./scripts/e2e-native-windows-app-restart-window-proof.ps1
function Check([bool]$v){if(!$v){throw 'Exact helper classifier negative/positive failed'}}
function Helper($class,$title){
 return @{WindowClass=$class;Title=$title;StableOwner=$true;VisibleStyle=$true;Minimized=$false;CloakKnown=$true;Cloak=0;OwnerHwnd=0;FullKnown=$true;FrameKnown=$true;ClientKnown=$true;TitleKnown=$true;StyleKnown=$true;ExStyleKnown=$true;Style=2483027968;ExStyle=134742176;Full=@{Left=0;Top=0;Right=16;Bottom=16};Frame=@{Left=0;Top=0;Right=16;Bottom=16};Client=@{Left=0;Top=0;Right=0;Bottom=0}}
}
$tao=Helper 'Tao Thread Event Target' ''
$instance=Helper 'io.github.flowforever.giteverything.e2e-sic' 'io.github.flowforever.giteverything.e2e-siw'
Check ((Classify-Owned $tao) -ceq 'proven-helper-tao-event-target')
Check ((Classify-Owned $instance) -ceq 'proven-helper-single-instance')
foreach($pair in @(@('StableOwner',$false),@('Title','foreign'),@('Style',2415919104),@('ExStyle',0),@('OwnerHwnd',12),@('CloakKnown',$false),@('Cloak',1),@('ClientKnown',$false),@('FullKnown',$false),@('FrameKnown',$false),@('Minimized',$true),@('VisibleStyle',$false),@('Client',@{Left=0;Top=0;Right=1;Bottom=1}),@('Frame',@{Left=0;Top=0;Right=15;Bottom=16}))){
 $v=$instance.Clone();$v[$pair[0]]=$pair[1];Check ((Classify-Owned $v) -ceq 'unknown')
}
$other=Helper 'Unknown Class' '';Check ((Classify-Owned $other) -ceq 'unknown')
$other=Helper 'Unknown Class' 'Content';$other.Client=@{Left=0;Top=0;Right=400;Bottom=300};$other.Full=@{Left=0;Top=0;Right=400;Bottom=300};$other.Frame=@{Left=0;Top=0;Right=400;Bottom=300};Check ((Classify-Owned $other) -ceq 'visible-content')
$wrong=Helper 'io.github.flowforever.gitdesktop-sic' 'io.github.flowforever.gitdesktop-siw';Check ((Classify-Owned $wrong) -ceq 'unknown')
Write-Output 'Exact helper positive/negative synthetic checks passed; no native/window execution'
