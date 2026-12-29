import json,sys,types,unittest
from pathlib import Path
import importlib.util
spec=importlib.util.spec_from_file_location('private_forge',Path(__file__).with_name('e2e-packaged-linux-mr-fixture.py'))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
SEED={"base":"b"*40,"head":"c"*40,"hunk":"@@ -1 +1 @@\n-"+p.OLD+"\n+"+p.NEW+"\n"}
class Tests(unittest.TestCase):
 def test_exact_target(self):
  status,r=p.respond(SEED,p.HOST,"GET","/api/v4/projects/team%2Fproject/merge_requests/4/changes",True)
  self.assertEqual(status,200)
  self.assertEqual(r["sha"],SEED["head"]);self.assertEqual(r["diff_refs"]["head_sha"],SEED["head"])
  self.assertEqual(r["changes"][0]["diff"],SEED["hunk"])
  self.assertEqual(r["web_url"],"https://gitlab.e2e.test/team/project/-/merge_requests/4")
 def test_reject_mutations_foreign(self):
  for host,method,path,auth,code in (
   ("gitlab.com","GET","/api/v4/user",True,421),(p.HOST,"GET","/api/v4/user",False,401),
   (p.HOST,"POST","/api/v4/projects/1/merge_requests/4/notes",True,405),
   (p.HOST,"PUT","/api/v4/projects/1/merge_requests/4",True,405),
   (p.HOST,"GET","/api/v4/projects/team%2Fother/merge_requests/4/changes",True,404),
   (p.HOST,"GET","/api/v4/projects/team%2Fproject/merge_requests/5/changes",True,404),
   (p.HOST,"GET","//foreign/path",True,400)):
   self.assertEqual(p.respond(SEED,host,method,path,auth)[0],code)
 def test_same_iid_decoy(self):
  _,r=p.respond(SEED,p.HOST,"GET","/api/v4/merge_requests",True)
  self.assertEqual([x["iid"] for x in r],[4,4]);self.assertNotEqual(r[0]["web_url"],r[1]["web_url"]);self.assertNotEqual(r[0]["sha"],r[1]["sha"])
 def test_graphql_read_only(self):
  query='query { slot0: project(fullPath: "team/project") { fullPath mergeRequest(iid: "4") { iid approved headPipeline { status }  } }  }'
  self.assertEqual(p.respond(SEED,p.HOST,"POST","/api/graphql",True,{"query":query})[0],200)
  decoy=query.replace("team/project","team/other")
  self.assertEqual(p.respond(SEED,p.HOST,"POST","/api/graphql",True,{"query":decoy})[0],200)
  ci='query($path:ID!){ project(fullPath: $path){ mergeRequests(iids: ["4"]){ nodes{ iid headPipeline{ status } } } } }'
  self.assertEqual(p.respond(SEED,p.HOST,"POST","/api/graphql",True,{"query":ci,"variables":{"path":"team/project"}})[0],200)
  for q in (query.replace("query","mutation"),query.replace("team/project","foreign/repo"),query.replace('"4"','"5"'),query.replace("headPipeline { status }","headPipeline { status } unexpected { id }")):
   self.assertEqual(p.respond(SEED,p.HOST,"POST","/api/graphql",True,{"query":q})[0],400)
 def test_observed_account_background_scope(self):
  for path in ("/api/v4/issues?state=opened&scope=created_by_me","/api/v4/todos?state=pending&per_page=100","/api/v4/todos?type=MergeRequest&action=mentioned&state=done"):
   self.assertEqual(p.respond(SEED,p.HOST,"GET",path,True),(200,[]))
  self.assertEqual(p.respond(SEED,p.HOST,"GET","/api/v4/todos?state=invalid",True)[0],400)
  self.assertEqual(p.respond(SEED,p.HOST,"GET","/api/v4/merge_requests?scope=assigned_to_me",True),(200,[]))
  self.assertEqual(len(p.respond(SEED,p.HOST,"GET","/api/v4/merge_requests?scope=created_by_me",True)[1]),2)
  self.assertEqual(p.respond(SEED,p.HOST,"GET","/api/v4/merge_requests?scope=all&reviewer_username=fixture-user",True),(200,[]))
 def test_exact_api_routes(self):
  for route in ("","changes","commits","notes","discussions","approvals","reviewers"):
   status,_=p.respond(SEED,p.HOST,"GET","/api/v4/projects/1/merge_requests/4"+("/"+route if route else ""),True)
   self.assertEqual(status,200)

 def test_exact_socket_owner_tuple(self):
  header="sl local_address rem_address st tx_queue tr tm->when retrnsmt uid timeout inode"
  # Accepted source port 12345 -> exact client endpoint, not server direction.
  client="0: 0100007F:3039 0100007F:01BB 01 00000000:00000000 00:00000000 00000000 0 0 123456"
  server="1: 0100007F:01BB 0100007F:3039 01 00000000:00000000 00:00000000 00000000 0 0 123457"
  unrelated="2: 0100007F:303A 0100007F:01BB 01 00000000:00000000 00:00000000 00000000 0 0 999999"
  self.assertEqual(p.socket_inode("\n".join((header,client,server,unrelated)),("127.0.0.1",12345),("127.0.0.1",443)),"123456")
  for rows,peer,dest in (
   ("\n".join((header,server,unrelated)),("127.0.0.1",12345),("127.0.0.1",443)),
   ("\n".join((header,client,client)),("127.0.0.1",12345),("127.0.0.1",443)),
   ("\n".join((header,client.replace(" 01 "," 06 "))),("127.0.0.1",12345),("127.0.0.1",443)),
   ("\n".join((header,client)),("192.0.2.1",12345),("127.0.0.1",443)),
   ("\n".join((header,client)),("127.0.0.1",12345),("127.0.0.1",444)),
  ):
   with self.assertRaises(ValueError):p.socket_inode(rows,peer,dest)
 def test_unique_fd_owner(self):
  self.assertEqual(p.one_owner({123:[3,4]}),(123,[3,4]))
  for owners in ({},{123:[3],124:[4]},{123:[]},{123:[-1]}):
   with self.assertRaises(ValueError):p.one_owner(owners)
 def test_exact_owned_mr_row(self):
  def load(name,path):
   spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(path))
   obj=importlib.util.module_from_spec(spec);sys.modules[name]=obj;spec.loader.exec_module(obj);return obj
  from dataclasses import replace
  m=load("mr_row","e2e-packaged-linux-mr-core.py")
  c=load("mr_core_ax","e2e-packaged-ax-core.py")
  a=load("mr_diff_ax","e2e-packaged-diff-ax.py")
  state={"VISIBLE":True,"SHOWING":True,"ENABLED":True,"SENSITIVE":True,"DEFUNCT":False,"EDITABLE":False}
  anc=(("document web","gitdesktop"),("scroll pane","FixtureRepo"),("section",""))
  attrs={"tag":"button","toolkit":"WebKitGTK","computed-role":"button"}
  n=a.Node(p.TITLE+" !4 Author: @fixture-user Open Pipeline: Not available 1 year ago Target branch: main","button",123,"/fixture",(10,20,200,60),state,anc,"",attrs,None,None,None,None)
  region=(0,0,300,200)
  result,diag=m.mr_row_matches(c,[n],region)
  self.assertEqual(result[0][0],n);self.assertEqual(result[0][1]["mode"],"aggregate");self.assertEqual(diag["matches"],1)
  from unittest.mock import Mock,patch
  ax=Mock();ax.scan.side_effect=[[n],[],[n],[]]
  ui=types.SimpleNamespace(ax=ax);driver=types.SimpleNamespace(geometry=lambda:(300,200))
  locator=m.MRRowLocator(c,ui,driver)
  with patch.object(m.f,"write") as exclusive:
   self.assertEqual(locator(),[n]);self.assertEqual(locator(),[n])
   self.assertEqual(ax.scan.call_count,4);exclusive.assert_not_called()
   self.assertEqual(locator.witness["mode"],"aggregate")
   locator.flush(Path("/evidence"));exclusive.assert_called_once_with(Path("/evidence/mr-row-locator-diagnostics.json"),diag)
  for value in (p.TITLE+" !4",p.TITLE+" ! 4 @fixture-user Open — 1 year ago main",p.TITLE+" !4 Pipeline: Not available Author: @fixture-user Open Pipeline: Not available 1 year ago Target branch: main"):
   self.assertTrue(m.mr_aggregate(value))
  for value in (p.TITLE,p.TITLE+" !40",p.TITLE+" !4 foreign",p.OTHER_TITLE+" !4","prefix "+p.TITLE+" !4",p.TITLE+" !4 @foreign Open — 1 year ago main"):
   self.assertFalse(m.mr_aggregate(value))
  for other in (replace(n,ancestry=(("document web","gitdesktop"),("scroll pane","Other"))),replace(n,attrs={**attrs,"toolkit":"Other"}),replace(n,states={**state,"ENABLED":False}),replace(n,rect=(10,20,500,60)),replace(n,role="label"),replace(n,name=p.TITLE+" !40")):
   self.assertEqual(m.mr_row_matches(c,[other],region)[0],[])
  self.assertEqual(len(m.mr_row_matches(c,[n,replace(n,rect=(10,90,200,60))],region)[0]),2)
  ax=Mock();ax.scan.side_effect=[[n],[n,n]];dup_locator=m.MRRowLocator(c,types.SimpleNamespace(ax=ax),driver)
  with self.assertRaisesRegex(ValueError,"ambiguous"):dup_locator()
  bare=replace(n,name="")
  leafanc=anc+(("button",""),)
  title=a.Node("", "static",123,"/fixture",(20,25,70,15),state,leafanc,"",{"tag":"span","toolkit":"WebKitGTK"},p.TITLE,None,None,None)
  iid=replace(title,text="!4",rect=(20,45,20,15))
  result,_=m.mr_row_matches(c,[bare,title,iid],region)
  self.assertEqual(result[0][1]["mode"],"distinct-leaves")
  ax=Mock();ax.scan.side_effect=[[n],[],[bare,title,iid],[]]
  locator=m.MRRowLocator(c,types.SimpleNamespace(ax=ax),driver)
  with patch.object(m.f,"write") as exclusive:
   self.assertEqual(locator(),[n])
   with self.assertRaisesRegex(ValueError,"witness changed"):locator()
   exclusive.assert_not_called();locator.flush(Path("/evidence"));exclusive.assert_called_once()
  for bad in (replace(iid,text="!40"),replace(iid,pid=124),replace(iid,rect=(290,45,20,15)),replace(iid,ancestry=(("document web","other"),)),replace(iid,states={**state,"EDITABLE":True})):
   self.assertEqual(m.mr_row_matches(c,[bare,title,bad],region)[0],[])
  self.assertEqual(m.mr_row_matches(c,[bare,title],region)[0],[])
  self.assertEqual(m.mr_row_matches(c,[bare,title,iid,replace(iid,rect=(40,45,20,15))],region)[0],[])
 def test_exact_mr_file_and_distinct_source_leaves(self):
  def load(name,path):
   spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(path))
   obj=importlib.util.module_from_spec(spec);sys.modules[name]=obj;spec.loader.exec_module(obj);return obj
  from dataclasses import replace
  from unittest.mock import Mock
  m=load("mr_row","e2e-packaged-linux-mr-core.py")
  c=load("mr_core_ax","e2e-packaged-ax-core.py")
  a=load("mr_diff_ax","e2e-packaged-diff-ax.py")
  owner="!4 "+p.TITLE;scope=(("document web","gitdesktop"),("scroll pane",owner))
  state={"VISIBLE":True,"SHOWING":True,"ENABLED":True,"SENSITIVE":True,"DEFUNCT":False,"EDITABLE":False,"SELECTED":True}
  def node(name,role,anc,attrs,rect,text=None,pid=123):
   return a.Node(name,role,pid,"/fixture",rect,state,anc,"",attrs,text,None,None,None)
  ft=node("Changed files","section",scope+(("landmark","File list"),),{"tag":"div","toolkit":"WebKitGTK","computed-role":"generic","xml-roles":"tree"},(10,100,100,200))
  row=node(p.FILE+"\n\n1 line added, 1 line deleted","button",ft.ancestry+(("section","Changed files"),("section","")),{"tag":"button","toolkit":"WebKitGTK","computed-role":"button","xml-roles":"treeitem"},(15,120,80,20))
  self.assertEqual(m.mr_file_nodes(c,[ft,row],owner,p.FILE,("SELECTED",),(0,0,350,250)),[row])
  for bad in (replace(row,pid=124),replace(row,name=p.FILE+"\n\n2 lines added, 1 line deleted"),replace(row,ancestry=scope+(("landmark","Local Changes"),)),replace(row,states={**state,"SELECTED":False}),replace(row,attrs={**row.attrs,"xml-roles":"button"}),replace(row,rect=(340,120,80,20))):
   self.assertEqual(m.mr_file_nodes(c,[ft,bad],owner,p.FILE,("SELECTED",),(0,0,350,250)),[])
  self.assertEqual(m.mr_file_nodes(c,[ft,row,row],owner,p.FILE,("SELECTED",),(0,0,350,250)),[row,row])
  group=node("Diff of "+p.FILE,"panel",scope+(("landmark","File changes"),),{"tag":"div","toolkit":"WebKitGTK","computed-role":"group","xml-roles":"group"},(100,100,150,30))
  anc=group.ancestry+((group.role,group.name),("section",""))
  old=node(p.OLD,"static",anc,{"tag":"span","toolkit":"WebKitGTK"},(110,110,70,10))
  # Native Text leaf below short projected group: ancestry, not group box,
  # establishes scope while the real visible window encloses both leaves.
  new=node("","text",anc,{"tag":"span","toolkit":"WebKitGTK"},(110,140,70,10),p.NEW)
  region=(0,0,350,250);tokens=(p.OLD,p.NEW)
  group2,leaves,diag=m.mr_token_nodes(c,[group,old,new],owner,p.FILE,tokens,region)
  self.assertEqual(group2,group);self.assertEqual(leaves,[old,new]);self.assertEqual((diag["oldCount"],diag["newCount"]),(1,1))
  for wrong in (replace(new,pid=124),replace(new,ancestry=scope+(("panel","Diff of other.txt"),)),replace(new,states={**state,"EDITABLE":True}),replace(new,text=p.NEW+" extra"),replace(new,rect=(110,300,70,10))):
   self.assertEqual(m.mr_token_nodes(c,[group,old,wrong],owner,p.FILE,tokens,region)[1],[])
  for wrong in (replace(new,rect=old.rect),replace(new,name=p.OLD),old):
   with self.assertRaises(ValueError):m.mr_token_nodes(c,[group,old,wrong],owner,p.FILE,tokens,region)
  with self.assertRaises(ValueError):m.mr_token_nodes(c,[group,old,new,new],owner,p.FILE,tokens,region)
  self.assertEqual(m.merge_exact_native_scans([old,old],[old]),[old,old])
  self.assertEqual(m.merge_exact_native_scans([old],[old,old]),[old,old])
  self.assertEqual(m.merge_exact_native_scans([],[old,old]),[old,old])
  self.assertEqual(m.merge_exact_native_scans([old],[old]),[old])
  # Actual signed capture exposed two adjacent wide section rows, no native
  # Text tokens. Only a unique, equal-geometry, fully contained pair qualifies.
  r1=replace(old,name="",role="section",text=None,rect=(80,120,250,20))
  r2=replace(r1,rect=(80,140,250,20))
  self.assertEqual(m.visual_source_rows(c,[group,r1,r2],group,region),[r1,r2])
  self.assertEqual(m.visual_source_rows(c,[group,r1,replace(r2,pid=124)],group,region),[])
  self.assertEqual(m.visual_source_rows(c,[group,r1,replace(r2,rect=(110,140,250,20))],group,region),[])
  with self.assertRaises(ValueError):m.visual_source_rows(c,[group,r1,r2,r2],group,region)
  self.assertEqual(m.exact_visual_row_token("- "+p.OLD+"\n"),"- "+p.OLD)
  for bad in ("- "+p.OLD+"\nextra","x"*257):
   with self.assertRaises(ValueError):m.exact_visual_row_token(bad)

  with self.assertRaises(ValueError):m.mr_token_nodes(c,m.merge_exact_native_scans([group,old,new],[new,new]),owner,p.FILE,tokens,region)

  ax=Mock();ax.scan.side_effect=[[group,old,new],[],[group,old,new],[],[group,old,new],[]]
  ui=Mock(ax=ax);ui._wait.side_effect=lambda call,label:call()[0];ui._record.side_effect=lambda n,label:{"node":n}
  d=Mock();d.geometry.return_value=(350,250);loc=m.MRDiffLocator(c,ui,d,owner)
  self.assertEqual(len(loc.observe()["observations"]),2);self.assertEqual(ui._record.call_count,2)
  ax=Mock();ax.scan.side_effect=[[group,old,new],[],[group,old,replace(new,rect=(115,140,70,10))],[]]
  ui=Mock(ax=ax);ui._wait.side_effect=lambda call,label:call()[0]
  loc=m.MRDiffLocator(c,ui,d,owner)
  with self.assertRaisesRegex(ValueError,"changed before observation"):loc.observe()
  ui._record.assert_not_called()
 def test_exact_gui_route(self):
  spec=importlib.util.spec_from_file_location('scope',Path(__file__).with_name('e2e-packaged-linux-mr-core-scope.py'))
  g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
  w=(Path(__file__).resolve().parent.parent/'.github/workflows/e2e-regression.yml').read_text()
  self.assertTrue(g.exact_gui_route(w))
  marker='--add-host gitlab.e2e.test:127.0.0.1'
  for bad in (w.replace(marker,''),w.replace(marker,'') .replace('docker run --rm --network none','docker run --rm --network none '+marker,1),w.replace(marker,marker+' '+marker)):
   with self.assertRaises(ValueError):g.exact_gui_route(bad)
if __name__=='__main__':unittest.main(verbosity=2)
