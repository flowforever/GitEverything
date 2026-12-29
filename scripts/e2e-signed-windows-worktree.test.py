import copy,importlib.util,ntpath,pathlib,unittest,re,json,tempfile
from unittest.mock import patch
P=pathlib.Path;HERE=P(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('wt',HERE/'e2e-signed-windows-worktree.py');w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)
ROOT=r'C:\runner\ge-signed-win-ui-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
def fixture():
    rows={}
    for name in w.NAMES:
        owner,linked,b=w.expected_pair(name);head='a'*40 if owner==w.NAMES[0] else 'b'*40;common=ntpath.join(ROOT,owner,'.git')
        rows[name]={'root':ntpath.join(ROOT,name),'common':common,'gitdir':common if name==owner else ntpath.join(common,'worktrees',linked),'head':head,'tree':w.tree(b),'branch':'main' if name==owner else w.BRANCH,'status':'','remotes':'','history':'1','refs':f'{head} refs/heads/main\n{head} refs/heads/{w.BRANCH}','index':f'100644 {w.blob(b)} 0\t{w.FILE}','trackedSha256':w.sha(b),'worktrees':[{'path':ntpath.join(ROOT,owner),'head':head,'branch':'refs/heads/main'},{'path':ntpath.join(ROOT,linked),'head':head,'branch':'refs/heads/'+w.BRANCH}]}
    return rows
def receipts():
    git=fixture();a={'platform':'windows','version':'0.15.111','packageUnchanged':True,'sourceAssetSha256':w.r.SLOTS['windows'][2][7:],'exeSha256':'c'*64,'exe':ntpath.join(ROOT,'installed','gitdesktop-flowforever.exe'),'pid':10,'window':20,'start':'2026-12-01T00:00:00Z','profile':'private','webviewDescendantIds':[10,11]};b={**a,'pid':30,'window':40,'start':'2026-12-01T00:01:00Z','webviewDescendantIds':[30,31]}
    names=w.NAMES;reg=lambda ns:[{'name':n,'path':ntpath.join(ROOT,n)} for n in ns]
    def sel(rt,n,phase):return {'pid':rt['pid'],'window':rt['window'],'uiaPid':rt['webviewDescendantIds'][1],'role':'ControlType.TabItem','id':w.r.ids(ntpath.join(ROOT,n),'windows')['tab'],'foregroundOwned':True,'selected':True,'nativeAccessibility':True,'runtimeId':[1,2],'bounds':[30,30,40,40],'screenshot':phase+'-selected.png','screenshotSha256':'d'*64}
    def normal(rt):return {'pid':rt['pid'],'window':rt['window'],'normalRequest':'CloseMainWindow','exitCode':0,'exactPidAbsent':True,'exactWindowAbsent':True,'ownedInstanceAbsent':True,'forcedTermination':False}
    an,az,ad=w.r.SLOTS['windows'];produ=dict(zip(('jobId','artifactId','metadataSize','sha256'),w.r.PRODUCERS['windows']))
    out={'wt-baseline.json':{'root':ROOT,'git':git,'registration':[],'nativeShellVerb':'"'+a['exe']+'" --open-folder "%1\\."'},'wt-first.json':{'runtime':a,'registration':reg(names[:1]),'selected':sel(a,names[0],'wt-primary-alpha'),'exit':normal(a),'actualGit':git},'wt-second.json':{'runtime':b,'registration':reg(names[:2]),'selected':sel(b,names[1],'wt-primary-beta'),'actualGit':git},'wt-exit.json':{'runtime':b,'exit':normal(b),'actualGit':git,'registration':reg(names[:2]),'signedAssetUnchanged':True,'baselineAdmission':False},'wt-cleanup.json':{'fixtureRemoved':True,'profileRemoved':True,'bundleOrInstallRemoved':True,'noFixtureAppRunning':True,'forcedCleanup':False,'baselineAdmission':False},'native-ui-package-proof.json':{'platform':'windows','version':'0.15.111','releaseCommit':w.r.BASE,'asset':{'name':an,'bytes':az,'digest':ad},'producer':produ}}
    def ctrl(name,role,rid,id=''): return {'name':name,'role':role,'id':id,'pid':30,'window':40,'uiaPid':31,'runtimeId':[rid],'bounds':[30,30,100,50],'enabled':True}
    for phase,label,id,op,role in [('alpha-repositories','Repositories','work-tab-repositories','SelectionItemPattern','ControlType.TabItem'),('alpha-manage','Manage all worktrees','','InvokePattern','ControlType.Button'),('beta-all','Worktrees','work-tab-all-worktrees','SelectionItemPattern','ControlType.TabItem')]:
        c=ctrl(label,role,7,id);out['wt-'+phase+'-locator.json']=c;out['wt-'+phase+'-action.json']={'control':c,'operation':op,'once':True,'noFallback':True}
    for phase,linked in [('alpha',names[2]),('beta',names[3])]:
        rows=[]
        for i,n in enumerate(names[2:]):
            row=ctrl('row','ControlType.ListItem',10+i);leaves=[{'control':ctrl(text,'ControlType.Text',100+i*10+j),'ancestorChain':[{k:row[k] for k in ('uiaPid','role','runtimeId')}]} for j,text in enumerate((names[i],w.BRANCH,'Linked',ROOT,'\\'+n))]
            rows.append({'owner':names[i],'linked':n,'branch':w.BRANCH,'kind':'Linked','ownerCount':1,'branchCount':1,'linkedCount':1,'ancestorDepth':1,'buttonAncestorChain':[{k:row[k] for k in ('uiaPid','role','runtimeId')}],'pathParts':[ROOT,'\\'+n],'pathClass':'exact-split','patternEvidence':[{'kind':'row-name','length':3,'exact':False,'pathLike':False}],'sourceMapping':{'owner':names[i],'repoPath':git[names[i]]['root'],'commonDir':git[names[i]]['common'],'linkedCheckout':git[n]['root'],'branch':w.BRANCH},'textLeaves':leaves,'row':row,'rowVisibleIntersection':row['bounds'],'control':ctrl('Open worktree','ControlType.Button',20+i),'invokeAvailable':True})
        loc={'rows':rows,'target':linked,'actualGit':git,'registration':reg(names[:2]),'pathScreenshot':{'file':'wt-'+phase+'-rows.png','sha256':'d'*64},'sourceMappingScope':'frozen-all-worktrees-entry-to-exact-private-git-row'};out['wt-'+phase+'-row-locator.json']=loc;out['wt-'+phase+'-row-action.json']={**loc,'operation':'InvokePattern','once':True,'noFallback':True};out['wt-'+phase+'-selected.json']={'selected':sel(b,linked,'wt-'+phase),'actualGit':git,'linked':linked,'otherSelection':{'id':w.r.ids(ntpath.join(ROOT,names[3] if phase=='alpha' else names[2]),'windows')['tab'],'count':0 if phase=='alpha' else 1,'selected':False,'controls':[] if phase=='alpha' else [{**ctrl('other','ControlType.TabItem',99,w.r.ids(ntpath.join(ROOT,names[2]),'windows')['tab']),'selectionItemIsSelected':False}]},'baselineAdmission':False}
    desk={'left':0,'top':0,'right':1024,'bottom':768}
    before={'left':23,'top':16,'right':1001,'bottom':697};after={'left':9,'top':2,'right':1015,'bottom':714}
    work={'left':0,'top':0,'right':1024,'bottom':730}
    out['wt-desktop-before.json']={'desktop':desk,'monitorCount':1,'noDisplayChange':True,'baselineAdmission':False}
    out['wt-desktop-after.json']=copy.deepcopy(out['wt-desktop-before.json'])
    out['wt-beta-window-frame-after.json']={'pid':b['pid'],'hwnd':b['window'],'afterVisible':before}
    out['wt-window-widen.json']={'pid':b['pid'],'window':b['window'],'start':b['start'],'before':before,'after':after,'desktop':desk,'work':work,'requested':{'left':2,'top':2,'width':1020,'height':726},'once':True,'baselineAdmission':False}
    raw=[]
    for stage,rt in [('first-normal-close',a),('wt-alpha-repositories',b),('wt-alpha-manage',b),('wt-alpha-open',b),('wt-alpha-selected',b),('wt-beta-all',b),('wt-beta-open',b),('wt-beta-selected',b),('restored-normal-close',b)]:
        win={'hwnd':rt['window'],'pid':rt['pid'],'stableOwner':True,'visibleStyle':True,'minimized':False,'fullKnown':True,'frameKnown':True,'clientKnown':True,'cloakKnown':True,'cloak':0,'ownerHwnd':0,'windowClass':'SyntheticWindow','title':'Synthetic','titleKnown':True,'styleKnown':True,'exStyleKnown':True,'style':0,'exStyle':0,'full':before if rt==a else after,'frame':before if rt==a else after,'client':desk,'classification':'onscreen'}
        raw.append({'stage':stage,'pid':rt['pid'],'expectedHwnd':rt['window'],'desktop':desk,'windows':[win],'possibleOnscreen':[rt['window']]})
    return out,raw
class Tests(unittest.TestCase):
    def test_path_projection_is_categorical_only(self):
        src=P(__file__).with_name("e2e-signed-windows-worktree.ps1").read_text()
        body=src.split("function WT-PathProjection",1)[1].split("function WT-Rows",1)[0]
        self.assertIn("containsFixtureBasename",body);self.assertIn("containsEitherLinkedName",body);self.assertIn("ellipsis",body)
        self.assertIn("[Windows.Automation.ValuePattern]::Pattern",body);self.assertNotIn("LegacyIAccessiblePattern",body);self.assertIn("$value.IndexOf($otherOwner,[StringComparison]::OrdinalIgnoreCase)",body)
        self.assertNotIn("InvokePattern",body);self.assertNotIn("SetCursorPos",body);self.assertNotIn("name=$leaf",body)
        self.assertIn("pathProjection=(WT-PathProjection $text $pair[1])",src)
        self.assertIn("($split -or $joined)",src)
    def test_two_same_branch_distinct_common_exact(self):w.validate_git(fixture(),ROOT)
    def test_refuse_wrong_common_cross_repo_or_other_mutation(self):
        a,b=w.NAMES[2:];base=fixture()
        for key,value in [('common',base[b]['common']),('gitdir',base[b]['gitdir']),('head',base[b]['head']),('branch','main'),('status',' M fixture.txt'),('remotes','evil'),('trackedSha256',base[b]['trackedSha256']),('worktrees',base[b]['worktrees']),('refs',base[b]['refs'])]:
            x=copy.deepcopy(base);x[a][key]=value
            with self.assertRaises(ValueError):w.validate_git(x,ROOT)
        with self.assertRaises(ValueError):w.validate_git(base,'C:\\users\\real')
    def test_full_receipt_semantics_and_cross_selection_negatives(self):
        def check(data,roster,ok):
            with tempfile.TemporaryDirectory() as temp:
                path=P(temp).resolve()
                for n,row in data.items():(path/n).write_text(json.dumps(row))
                (path/'restart-window-rosters.jsonl').write_text('\n'.join(json.dumps(row) for row in roster))
                # PNG decoding itself belongs to inherited restart proof;
                # this synthetic offline test isolates the receipt semantics.
                with patch.object(w.r,'png',return_value={'sha256':'d'*64}):
                    if ok:self.assertTrue(w.verify_receipts(path)['bothNativeLinkedOpen'])
                    else:
                        with self.assertRaises(ValueError):w.verify_receipts(path)
        base,roster=receipts();check(base,roster,True)
        hybrid=copy.deepcopy(base)
        for phase in ("alpha","beta"):
            for row in hybrid['wt-'+phase+'-row-locator.json']['rows']:
                row['pathClass']='source-git-unique';row['pathParts']=[];row['textLeaves']=row['textLeaves'][:3]
        check(hybrid,roster,True)
        for change in (lambda r:r['patternEvidence'][0].update(pathLike=True),lambda r:r['sourceMapping'].update(linkedCheckout="C:/foreign"),lambda r:r['textLeaves'][0]['control'].update(name="C:/contradiction"),lambda r:r['textLeaves'][-1]['control'].update(name="fixturelinkedbeta"),lambda r:r.update(pathParts=["C:/guessed"])):
            data=copy.deepcopy(hybrid);change(data['wt-alpha-row-locator.json']['rows'][0]);check(data,roster,False)
        native=copy.deepcopy(hybrid);row=native['wt-alpha-row-locator.json']['rows'][0];row['pathClass']='native-pattern-exact';row['pathParts']=[row['sourceMapping']['linkedCheckout']];row['patternEvidence'][0].update(exact=True,pathLike=True);check(native,roster,True)

        for key,mutate in [('wt-alpha-row-action.json',lambda x:x.update(target=w.NAMES[3])),('wt-alpha-row-locator.json',lambda x:x['rows'][0].update(pathParts=[ROOT,'\\'+w.NAMES[3]])),('wt-alpha-selected.json',lambda x:x['selected'].update(id=w.r.ids(ntpath.join(ROOT,w.NAMES[3]),'windows')['tab'])),('wt-beta-selected.json',lambda x:x['otherSelection'].update(selected=True)),('wt-beta-selected.json',lambda x:x['otherSelection']['controls'][0].update(selectionItemIsSelected=True)),('wt-alpha-row-locator.json',lambda x:x['rows'][0]['textLeaves'][0]['control'].update(uiaPid=999)),('wt-beta-row-action.json',lambda x:x.update(once=False)),('wt-exit.json',lambda x:x['exit'].update(forcedTermination=True)),('wt-cleanup.json',lambda x:x.update(profileRemoved=False))]:
            data=copy.deepcopy(base);mutate(data[key]);check(data,roster,False)
        for mutate in (lambda row:row['textLeaves'][0]['control'].update(uiaPid=999),lambda row:row['textLeaves'][0]['ancestorChain'][-1].update(runtimeId=[999]),lambda row:row['textLeaves'][0]['control'].update(name=w.NAMES[1]),lambda row:row['textLeaves'][-1]['control'].update(name='\\'+w.NAMES[3]),lambda row:row['textLeaves'][1]['control'].update(runtimeId=row['textLeaves'][0]['control']['runtimeId'])):
            data=copy.deepcopy(base);both=[data['wt-alpha-row-locator.json'],data['wt-alpha-row-action.json']]
            # deepcopy preserves shared nested objects, so change just one
            # underlying roster and all equality checks still pass.
            mutate(both[0]['rows'][0]);check(data,roster,False)
        # Actual group receipt: right clipping only on structural ListItem.
        data=copy.deepcopy(base);row=data['wt-alpha-row-locator.json']['rows'][0];row['row']['bounds']=[24,30,1096,50];row['rowVisibleIntersection']=[24,30,1015,50];check(data,roster,True)
        for bad in ('left','top','wide','overhang','button','leaf','forged-intersection','foreign-button-chain'):
            data=copy.deepcopy(base);row=data['wt-alpha-row-locator.json']['rows'][0];row['row']['bounds']=[24,30,1096,50];row['rowVisibleIntersection']=[24,30,1015,50]
            if bad=='left':row['row']['bounds'][0]=0
            elif bad=='top':row['row']['bounds'][1]=0
            elif bad=='wide':row['row']['bounds'][2]=1097
            elif bad=='overhang':row['row']['bounds']=[90,30,1162,50]
            elif bad=='button':row['control']['bounds']=[1000,30,1020,50]
            elif bad=='leaf':row['textLeaves'][0]['control']['bounds']=[1000,30,1020,50]
            elif bad=='foreign-button-chain':row['buttonAncestorChain'][0]['runtimeId']=[999]
            else:row['rowVisibleIntersection'][2]=1096
            check(data,roster,False)
        other=copy.deepcopy(roster);other[2]['possibleOnscreen'].append(99);check(base,other,False)
        for name,mutate in [('wt-desktop-before.json',lambda x:x.update(noDisplayChange=False)),('wt-desktop-before.json',lambda x:x.update(monitorCount=2)),('wt-desktop-after.json',lambda x:x['desktop'].update(right=1025)),('wt-window-widen.json',lambda x:x.update(window=99)),('wt-window-widen.json',lambda x:x.update(after={**x['after'],'right':1025})),('wt-window-widen.json',lambda x:x.update(after={**x['after'],'right':1000})),('wt-window-widen.json',lambda x:x.update(once=False))]:
            data=copy.deepcopy(base);mutate(data[name]);check(data,roster,False)
        other=copy.deepcopy(roster);other[1]['desktop']['right']=1025;check(base,other,False)
    def test_unchanged_desktop_only_owned_resize(self):
        body=(HERE/'e2e-signed-windows-worktree.ps1').read_text()
        self.assertNotRegex(body,r'EnumDisplaySettings|ChangeDisplaySettings|WtHostedDisplay')
        self.assertIn('GetSystemMetrics(80) -ne 1',body)
        self.assertIn('try {WT-RunScenario}',body)
        self.assertIn('Hosted desktop geometry changed',body)
        self.assertEqual(body.count('[OwnedSignedWindow]::SetWindowPos('),1)
        self.assertIn('WT-WidenOwnedWindow $second',body)
    def test_no_ambiguous_ui_fallback(self):
        body=(HERE/'e2e-signed-windows-worktree.ps1').read_text();self.assertNotRegex(body,r'SendKeys|Click|mouse_event|SetCursorPos|Invoke-Exact')
        for t in ('ControlType.ListItem','FixtureLinkedAlpha','FixtureLinkedBeta','FixtureWorktree','Open worktree','Restart-Selected','InvokePattern','SelectionItemPattern','row-locator','row-action','Restart-NormalClose'):
            self.assertIn(t,body)
        self.assertEqual(body.count('git -C '),6);self.assertLess(body.index('git -C '),body.index('function Run-WorktreeScenario'))
    def test_row_geometry_retry_is_read_only_and_fail_closed(self):
        body=(HERE/'e2e-signed-windows-worktree.ps1').read_text()
        identity=body.split('function WT-ControlIdentity',1)[1].split('function WT-ExactAction',1)[0]
        rows=body.split('function WT-Rows',1)[1].split('function WT-OtherSelection',1)[0]
        opened=body.split('function WT-Open',1)[1].split('function Run-WorktreeScenario',1)[0]
        for witness in ('$ownerOK=$c.ProcessId -in $owners','$onscreen=!$c.IsOffscreen','$runtimeOK=$rid.Count -gt 0 -and $rid.Count -le 32','$b.Width -gt 0 -and $b.Height -gt 0','$b.Left -ge $rect.Left -and $b.Right -le $rect.Right -and $b.Top -ge $rect.Top -and $b.Bottom -le $rect.Bottom','[double]::IsNaN','[double]::IsInfinity'):
            self.assertIn(witness,identity)
        self.assertIn('if(!$ownerOK -or !$onscreen -or !$enabledOK -or !$runtimeOK -or !$positive -or (!$contained -and !$structuralRightClip))',identity);self.assertIn("$rowStage -ceq 'row-container'",identity);self.assertIn('($b.Right-$b.Left) -eq 1072',identity)
        self.assertIn("if($ownerOK -and $enabledOK -and $runtimeOK -and $finite -and (!$onscreen -or !$positive -or !$contained)){throw [InvalidOperationException]::new('WT strict row geometry transient')}",identity)
        self.assertEqual(identity.count("throw [InvalidOperationException]"),1)
        self.assertIn("throw 'Native exact worktree control not visible/owned'",identity)
        self.assertIn("if($script:wtRejectCount -lt 12)",identity)
        receipt=identity.split('$script:wtLastReject=@{',1)[1].split('}',1)[0]
        for forbidden in ('$c.Name','$c.AutomationId','$rid','runtimeId=','text='):
            self.assertNotIn(forbidden,receipt)
        for exact in ("$button=WT-ControlIdentity $e $rect $owners $false 'row-button'","$rowId=WT-ControlIdentity $row $rect $owners $true 'row-container'","$leafId=WT-ControlIdentity $leaf $rect $owners $false 'row-text'"):
            self.assertIn(exact,rows)
        self.assertIn("catch [InvalidOperationException]{if($_.Exception.Message -cne 'WT strict row geometry transient'){throw};$invalid=$true}",rows)
        self.assertIn('AddSeconds(30)',rows);self.assertIn('lastRejected=$script:wtLastReject',rows)
        self.assertIn('if(!$invalid -and $rows.Count -eq 2',rows)
        self.assertNotRegex(rows,r'\.Invoke\(\)|\.Select\(\)|SendKeys|Click')
        self.assertLess(opened.index('$a=WT-Rows $beforeGit $registration'),opened.index(').Invoke()'))
        self.assertLess(opened.index('Exact pair of same-branch rows changed before activation'),opened.index(').Invoke()'))
        self.assertEqual(opened.count(').Invoke()'),1)
    def test_exact_separate_workflow(self):
        t=(HERE.parent/'.github/workflows/e2e-regression.yml').read_text();self.assertEqual(t.count('- {scenario:'),1);self.assertNotIn('scenario: core-worktree-repo',t);self.assertIn('test/e2e-signed-windows-core-matrix',t);self.assertNotRegex(t,r'cargo build|pnpm build|tauri build|pull_request:|schedule:');self.assertEqual(t.count('download-prior'),1)
    def test_exact_diagnostic_no_link_click(self):
        body=(HERE/'e2e-signed-windows-worktree.ps1').read_text()
        run=body.split('function WT-RunScenario',1)[1].split('function Run-WorktreeScenario',1)[0]
        self.assertIn('WT-Rows $baseline $reg',run)
        self.assertNotIn('WT-Open ',run)
        self.assertIn('wt-diagnostic-no-business.json',run)
        self.assertIn('$diagnostic[-1].patternEvidence=$patterns',body)
        self.assertIn('$diagnostic[-1].patternContradictionCount=$patternContradiction',body)
        main=(HERE/'e2e-packaged-windows-ui.ps1').read_text()
        self.assertIn("$env:GE_SIGNED_NATIVE_UI -cne 'core-agent-session'",main)
        self.assertNotIn('signed-worktree-proof.json',main)
if __name__=='__main__':unittest.main()
