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
  for value in (p.TITLE+" !4",p.TITLE+" ! 4 @fixture-user Open — 1 year ago main",p.TITLE+" !4 Pipeline: Not available Author: @fixture-user Open Pipeline: Not available 1 year ago Target branch: main"):
   self.assertTrue(m.mr_aggregate(value))
  for value in (p.TITLE,p.TITLE+" !40",p.TITLE+" !4 foreign",p.OTHER_TITLE+" !4","prefix "+p.TITLE+" !4",p.TITLE+" !4 @foreign Open — 1 year ago main"):
   self.assertFalse(m.mr_aggregate(value))
  for other in (replace(n,ancestry=(("document web","gitdesktop"),("scroll pane","Other"))),replace(n,attrs={**attrs,"toolkit":"Other"}),replace(n,states={**state,"ENABLED":False}),replace(n,rect=(10,20,500,60)),replace(n,role="label"),replace(n,name=p.TITLE+" !40")):
   self.assertEqual(m.mr_row_matches(c,[other],region)[0],[])
  self.assertEqual(len(m.mr_row_matches(c,[n,replace(n,rect=(10,90,200,60))],region)[0]),2)
  bare=replace(n,name="")
  leafanc=anc+(("button",""),)
  title=a.Node("", "static",123,"/fixture",(20,25,70,15),state,leafanc,"",{"tag":"span","toolkit":"WebKitGTK"},p.TITLE,None,None,None)
  iid=replace(title,text="!4",rect=(20,45,20,15))
  result,_=m.mr_row_matches(c,[bare,title,iid],region)
  self.assertEqual(result[0][1]["mode"],"distinct-leaves")
  for bad in (replace(iid,text="!40"),replace(iid,pid=124),replace(iid,rect=(290,45,20,15)),replace(iid,ancestry=(("document web","other"),)),replace(iid,states={**state,"EDITABLE":True})):
   self.assertEqual(m.mr_row_matches(c,[bare,title,bad],region)[0],[])
  self.assertEqual(m.mr_row_matches(c,[bare,title],region)[0],[])
  self.assertEqual(m.mr_row_matches(c,[bare,title,iid,replace(iid,rect=(40,45,20,15))],region)[0],[])
 def test_exact_gui_route(self):
  spec=importlib.util.spec_from_file_location('scope',Path(__file__).with_name('e2e-packaged-linux-mr-core-scope.py'))
  g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
  w=(Path(__file__).resolve().parent.parent/'.github/workflows/e2e-regression.yml').read_text()
  self.assertTrue(g.exact_gui_route(w))
  marker='--add-host gitlab.e2e.test:127.0.0.1'
  for bad in (w.replace(marker,''),w.replace(marker,'') .replace('docker run --rm --network none','docker run --rm --network none '+marker,1),w.replace(marker,marker+' '+marker)):
   with self.assertRaises(ValueError):g.exact_gui_route(bad)
if __name__=='__main__':unittest.main(verbosity=2)
