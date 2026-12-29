# Read-only ownership census. Exact source: tao 0.37.1 crate SHA256
# f37f381f4e048e6cdf038b5705f8cf14ad108279d46eb968140a7b291aba9400
# and single-instance2.5.5 SHA256 726b6da0dd5bd1344f84f4108a622c07d01923baacb5c803a605189672c5352f
# derive helper classes/titles from actual immutable test-config identifier;
# #245 signed Windows observed exact 16x16/empty-client and full style values.
function Exact-HelperKind($w){
 $kind=if($w.WindowClass -ceq 'io.github.flowforever.giteverything.e2e-sic' -and $w.Title -ceq 'io.github.flowforever.giteverything.e2e-siw'){'single-instance'}elseif($w.WindowClass -ceq 'Tao Thread Event Target' -and $w.Title -ceq ''){'tao-event-target'}else{return ''}
 if(!$w.StableOwner -or !$w.VisibleStyle -or $w.Minimized -or !$w.CloakKnown -or $w.Cloak -ne 0 -or $w.OwnerHwnd -ne 0 -or !$w.FullKnown -or !$w.FrameKnown -or !$w.ClientKnown -or !$w.TitleKnown -or !$w.StyleKnown -or !$w.ExStyleKnown -or $w.Style -ne 2483027968 -or $w.ExStyle -ne 134742176){return ''}
 foreach($r in @($w.Full,$w.Frame)){if($r.Left -ne 0 -or $r.Top -ne 0 -or $r.Right -ne 16 -or $r.Bottom -ne 16){return ''}}
 if($w.Client.Left -ne 0 -or $w.Client.Top -ne 0 -or $w.Client.Right -ne 0 -or $w.Client.Bottom -ne 0){return ''}
 return $kind
}
function Classify-Owned($w){
 if(!$w.StableOwner){return 'unknown'}
 if($w.WindowClass -cin @('io.github.flowforever.giteverything.e2e-sic','Tao Thread Event Target')){
  $h=Exact-HelperKind $w;if($h){return ('proven-helper-'+$h)};return 'unknown'
 }
 if(!$w.VisibleStyle){return 'hidden-style'}
 if(!$w.CloakKnown -or $w.Cloak -ne 0 -or $w.Minimized -or !$w.FullKnown -or !$w.FrameKnown -or !$w.ClientKnown -or !$w.TitleKnown -or !$w.StyleKnown -or !$w.ExStyleKnown){return 'unknown'}
 if($w.Full.Right -le $w.Full.Left -or $w.Full.Bottom -le $w.Full.Top -or $w.Frame.Right -le $w.Frame.Left -or $w.Frame.Bottom -le $w.Frame.Top -or $w.Client.Right -le $w.Client.Left -or $w.Client.Bottom -le $w.Client.Top){return 'unknown'}
 return 'visible-content'
}
