"""Negative guards only; synthetic fixtures are never native success."""
import hashlib
from pathlib import Path
import runpy
import unittest
M=runpy.run_path(str(Path(__file__).with_name('e2e-native-app-settings-damage-scope.py')))
class Scope(unittest.TestCase):
 def test_scope_rejects_other_scenario_checkout_parent_extra_path_mode(self):
  entries={p:f'100644 blob {b}\t{p}' for p,b in M['SOURCE_BLOBS'].items()}
  entries.update({p:f'100644 blob {"d"*40}\t{p}' for p in M['CI_PATHS']})
  ctx={'source':'a'*40,'scenario':M['SCENARIO']}
  args=[ctx['source'],ctx,M['PARENT'],M['TREE'],'',entries];M['validate_scope'](*args)
  for i,v in [(0,'b'*40),(1,{**ctx,'scenario':'core'}),(2,'b'*40),(3,'b'*40),(4,' M src/App.tsx'),(5,{**entries,'src/App.tsx':'evil'}),(5,{**entries,next(iter(entries)):'120000 blob '})]:
   with self.assertRaises(ValueError): M['validate_scope'](*(args[:i]+[v]+args[i+1:]))
 def test_raw_declines_failure_foreign_reuse_changed_corrupt_bytes_and_no_cleanup(self):
  f=M['frozen'];ctx={'source':'a'*40,'tree':'b'*40,'scenario':M['SCENARIO'],'run':123,'sourceIdentity':{'fake':True}}
  rep={'scenario':M['SCENARIO'],'platform':'linux','layer':'native','outcome':'subchecks-passed','githubRunId':'123','sourceSha':ctx['source'],'sourceTree':ctx['tree'],'sourceIdentity':ctx['sourceIdentity'],'checks':[{'id':'GE-APP-002','name':M['MARKER'],'result':'passed','details':M['DETAILS']}]}
  p={'currentTest':ctx,'scope':f['SCOPE'],'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False,'historicalBuild':{'context':f['PRIOR'],'tree':f['TREE'],'job':{'jobId':f['JOB']},'artifact':{'artifactId':f['ARTIFACT'],'sha256':f['ARCHIVE']},'manifestSha256':f['MANIFEST'],'binarySha256':f['BINARY'],'driverSha256':f['DRIVER']}}
  damage=hashlib.sha256(b'{"settings":{"fixture-deliberately-truncated":').hexdigest()
  r={'before':'a'*64,'after':'b'*64,'deliberateDamage':damage,'failed':damage,'error':"Couldn't save settings: fixture. Your changes are still here. Save again to retry.",'otherDurableBytesUnchanged':True,'explicitFixtureRestore':True,'explicitRetry':True}
  proc={'sha256':f['BINARY'],'allExited':True,'binaryUnchanged':True,'launches':[{'pid':123,'start':'42'}]}
  def snapshot(checked,dirty):
   return {'labels':1,'labelFor':'hidden','inputId':'hidden','inputTag':'INPUT','inputType':'checkbox','inputHidden':'true','inputChecked':checked,'inputIdUnique':True,'switches':1,'switchId':'switch','switchIdUnique':True,'switchParent':True,'checked':str(checked).lower(),'active':['settings'],'rails':1,'general':True,'saveButtons':1 if dirty else 0,'dirty':dirty}
  obs=[{'stage':stage,'snapshot':snapshot(checked,dirty)} for stage,checked,dirty in [('initial',False,False),('draft',True,True),('failed-save',True,True),('retry',True,False)]]
  args=[ctx,rep,p,r,proc,{'driverSha256':f['DRIVER']},{'removedExactFixture':True,'childExitCode':0},obs]
  M['validate_raw'](*args)
  for i,v in [(1,{**rep,'outcome':'failed'}),(1,{**rep,'sourceSha':'c'*40}),(1,{**rep,'checks':[]}),(2,{**p,'caseResultsReused':True}),(2,{**p,'historicalBuild':{**p['historicalBuild'],'binarySha256':'x'*64}}),(3,{**r,'failed':'a'*64}),(3,{**r,'explicitRetry':False}),(4,{**proc,'allExited':False}),(6,{'removedExactFixture':False,'childExitCode':0}),(7,obs[:3]),(7,[*obs[:-1],{**obs[-1],'snapshot':{**obs[-1]['snapshot'],'inputChecked':False}}])]:
   with self.assertRaises(ValueError):M['validate_raw'](*(args[:i]+[v]+args[i+1:]))
if __name__=='__main__':unittest.main()
