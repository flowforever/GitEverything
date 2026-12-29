import copy,importlib.util,pathlib,sys,unittest
P=pathlib.Path
s=importlib.util.spec_from_file_location("fixture",P(__file__).with_name("e2e-packaged-macos-agent-fixture.py"));f=importlib.util.module_from_spec(s);s.loader.exec_module(f)
class Oracle(unittest.TestCase):
    def setUp(self):
        self.repo=P("/private/synthetic/FixtureRepo");self.sid="abcdef123456";self.wt=P("/private/synthetic/profile/worktrees/0123456789abcdef")/self.sid
        self.head="a"*40;self.tree="b"*40;self.branch="gd/session/"+self.sid
        self.before={"head":self.head,"tree":self.tree,"branch":"main","index":"exact","status":"","remote":"","common":str(self.repo/".git"),"refs":"refs/heads/main "+self.head,"worktrees":""}
        self.main={**self.before,"refs":"refs/heads/"+self.branch+" "+self.head+"\nrefs/heads/main "+self.head,"worktrees":"worktree "+str(self.repo)+"\nHEAD "+self.head+"\nbranch refs/heads/main\n\nworktree "+str(self.wt)+"\nHEAD "+self.head+"\nbranch refs/heads/"+self.branch}
        self.linked={**self.main,"branch":self.branch}
        self.argv=["exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true","--skip-git-repo-check","--json","-c",'model_reasoning_effort="low"',"-m",f.MODEL,"-"]
        self.row={"seq":0,"thread":f.THREAD,"argv":self.argv,"pid":3,"ppid":2,"pgid":3}
        self.actual={"pid":3,"ppid":2,"pgid":3,"argvExact":True,"cwdExact":True,"executableExact":True,"startSeconds":"100","startMicroseconds":"11"}
        self.rows=[{"t":"session","id":self.sid,"repoPath":str(self.repo),"worktreePath":str(self.wt),"base":self.head,"agent":"codex","isolation":"worktree","model":f.MODEL,"effort":"low","branch":self.branch},{"t":"meta","nativeSessionId":f.THREAD}]
        for i,p in enumerate((f.FIRST,f.NEXT)):
            self.rows += [{"t":"turn","seq":i,"prompt":p,"model":f.MODEL},{"t":"result","seq":i,"status":"done","narration":f.RESULTS[i],"commitHash":None,"costUsd":None,"error":None}]
    def test_git(self):
        f.verify_git(self.before,self.main,self.linked,self.repo,self.wt,self.sid)
        for key,value in (("head","c"*40),("index","other"),("branch","other"),("common","/other"),("status"," M fixture.txt"),("remote","origin"),("worktrees",self.linked["worktrees"]+"\n\nworktree /other"),("refs","extra")):
            with self.subTest(key=key),self.assertRaises(ValueError):
                f.verify_git(self.before,self.main,{**self.linked,key:value},self.repo,self.wt,self.sid)
    def test_argv(self):
        self.assertEqual(f.argv_mode(self.argv),0)
        resume=self.argv[:5]+["resume",f.THREAD]+self.argv[5:]
        self.assertEqual(f.argv_mode(resume),1)
        for bad in (resume[:6]+["--last"]+resume[7:],self.argv+["other"],self.argv[:2]+["danger-full-access"]+self.argv[3:]):
            with self.assertRaises(ValueError):f.argv_mode(bad)
    def test_prompt(self):
        f.validate_prompt(0,"fixed context\n\n"+f.FIRST);f.validate_prompt(1,f.NEXT)
        for seq,x in ((0,f.FIRST),(0,f.NEXT+"\n\n"+f.FIRST),(1,"prefix "+f.NEXT)):
            with self.assertRaises(ValueError):f.validate_prompt(seq,x)
    def test_kernel(self):
        f.verify_child(self.row,self.actual,0,2)
        for k,v in (("pid",4),("ppid",5),("pgid",4),("argvExact",False),("cwdExact",False),("executableExact",False),("startSeconds","0"),("startMicroseconds","1000000")):
            with self.subTest(k=k),self.assertRaises(ValueError):f.verify_child(self.row,{**self.actual,k:v},0,2)
    def test_transcript(self):
        self.assertEqual(f.transcript(self.rows,self.repo,self.wt,self.before,2,[f.FIRST,f.NEXT]),self.sid)
        for idx,k,v in ((0,"base","bad"),(0,"worktreePath","/other"),(0,"branch","other"),(1,"nativeSessionId","foreign"),(2,"seq",1),(5,"status","error"),(5,"narration","wrong"),(5,"commitHash","unknown")):
            rows=copy.deepcopy(self.rows);rows[idx][k]=v
            with self.subTest(k=k),self.assertRaises(ValueError):f.transcript(rows,self.repo,self.wt,self.before,2,[f.FIRST,f.NEXT])
        with self.assertRaises(ValueError):f.transcript(self.rows+[self.rows[-1]],self.repo,self.wt,self.before,2,[f.FIRST,f.NEXT])
if __name__=="__main__":unittest.main()
