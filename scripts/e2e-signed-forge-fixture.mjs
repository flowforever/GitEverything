// Independent signed-release Forge service candidate. Routing and real Git
// objects only; never starts or modifies the application. No real credentials.
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import {createHash} from 'node:crypto';
import {NATIVE_AI_REVIEW_POST_BODY} from './e2e-native-mr-ai-review-contract.mjs';
import {spawnSync} from 'node:child_process';
import {lstatSync,mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,writeFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {GL,GH,startForgeFixture} from './e2e-native-forge-fixture.mjs';
import {edgeMrFileContents,edgeMrChanges,edgeMrMatches} from './e2e-native-mr-edge.mjs';
import {HOSTILE_TITLE,HOSTILE_DESCRIPTION,DENIAL} from './e2e-native-forge-security-content.mjs';

const TOKEN='synthetic-e2e-token';
const ROOT_REPO='team/project', BRANCH='fixture/change-4', FILE='fixture.txt';
const OID=/^[a-f0-9]{40}$/;
const PROJECT='/api/v4/projects/team%2Fproject';
const VIEWERS=['fixture-user','fixture-next'];
const ID={'fixture-user':1,'fixture-next':2};
export function createSignedForgeGitFixture(parent,{includeEdge=false,localMode="unique"}={}){
  assert.equal(typeof includeEdge,"boolean");
  assert.ok(["unique","missing","ambiguous"].includes(localMode));assert.ok(!includeEdge||localMode==="unique");
  assert.equal(realpathSync(parent),parent,'canonical private fixture parent required');
  const stat=lstatSync(parent);
  assert.ok(stat.isDirectory()&&stat.uid===process.getuid()&&(stat.mode&0o077)===0,'owner-private fixture parent required');
  const root=mkdtempSync(path.join(parent,'signed-forge-')),home=path.join(root,'home');
  mkdirSync(home,{mode:0o700});
  const env={PATH:'/usr/bin:/bin',HOME:home,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:'file',LC_ALL:'C',
    GIT_AUTHOR_NAME:'Synthetic Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_AUTHOR_DATE:'2026-01-01T00:00:00Z',
    GIT_COMMITTER_NAME:'Synthetic Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid',GIT_COMMITTER_DATE:'2026-01-01T00:00:00Z'};
  const repo=path.join(root,'FixtureCheckout'),linked=path.join(root,'FixtureLinked');
  mkdirSync(repo,{mode:0o700});
  const git=(dir,...args)=>{
    assert.ok(dir.startsWith(root+path.sep)&&realpathSync(dir)===dir,'Git fixture escaped');
    const r=spawnSync('/usr/bin/git',['-C',dir,...args],{env,encoding:'utf8',timeout:10000});
    assert.equal(r.status,0,'fixture Git command failed: '+args[0]+' '+r.stderr);
    return r.stdout;
  };
  const writeEdge=(dir,phase)=>{
    if(!includeEdge)return;
    for(const [file,contents] of Object.entries(edgeMrFileContents(phase))){
      const target=path.join(dir,file);assert.ok(target.startsWith(dir+path.sep));
      mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
      writeFileSync(target,contents);
      git(dir,'add',file);
    }
  };
  try{
    git(repo,'init','-b','main');git(repo,'config','commit.gpgsign','false');
    git(repo,'remote','add','origin','https://'+GL+'/'+ROOT_REPO+'.git');
    writeFileSync(path.join(repo,FILE),'before\n');git(repo,'add',FILE);writeEdge(repo,'base');git(repo,'commit','-m','Synthetic comparison base');
    const base=git(repo,'rev-parse','HEAD').trim();
    git(repo,'worktree','add','-b',BRANCH,linked);
    writeFileSync(path.join(linked,FILE),'after\n');git(linked,'add',FILE);writeEdge(linked,'head');git(linked,'commit','-m','Synthetic comparison head');
    const head=git(linked,'rev-parse','HEAD').trim();
    assert.match(base,OID);assert.match(head,OID);assert.notEqual(base,head);
    const rawBase=git(linked,'show',base+':'+FILE),rawHead=git(linked,'show',head+':'+FILE);
    const change=git(linked,'diff',base,head,'--',FILE);
    const hunk=change.slice(change.indexOf('@@'));
    assert.equal(hunk,'@@ -1 +1 @@\n-before\n+after\n');
    writeFileSync(path.join(linked,FILE),'local-staged\n');git(linked,'add',FILE);
    writeFileSync(path.join(linked,FILE),'local-unstaged\n');
    const extraRepos=[],extraLinked=[];
    if(localMode==='missing')git(linked,'branch','-m','fixture/not-mr');
    if(localMode==='ambiguous'){
      const clone=path.join(root,'FixtureOtherCheckout'),other=path.join(root,'FixtureOtherLinked');
      git(repo,'clone','--no-hardlinks','--branch','main',repo,clone);
      git(clone,'remote','set-url','origin','https://'+GL+'/'+ROOT_REPO+'.git');
      git(clone,'worktree','add','-b',BRANCH,other,head);
      writeFileSync(path.join(other,FILE),'another-local-staged\n');git(other,'add',FILE);
      writeFileSync(path.join(other,FILE),'another-local-unstaged\n');
      extraRepos.push(clone);extraLinked.push(other);
    }
    const snapshot=()=>[repo,linked,...extraRepos,...extraLinked].map(dir=>({dir,head:git(dir,'rev-parse','HEAD').trim(),
      index:git(dir,'ls-files','--stage'),branch:git(dir,'branch','--show-current').trim(),
      status:git(dir,'status','--porcelain'),file:readFileSync(path.join(dir,FILE),'utf8'),
      origin:git(dir,'remote','get-url','origin').trim()}));
    return {root,repo,linked,base,head,includeEdge,localMode,extraRepos,extraLinked,file:FILE,sourceBranch:BRANCH,rawBase,rawHead,hunk,snapshot,
      close:()=>rmSync(root,{recursive:true,force:true})};
  }catch(e){rmSync(root,{recursive:true,force:true});throw e;}
}
// Only literal generated private origin state is exposed. App-facing API calls
// arrive over actual HTTP(S); test controls are function calls, never routes.
export async function startSignedForgeFixture({git,port=0,tls,standardPortIsolation=false,allowSyntheticWrites=false,allowAiReviewNote=false,allowIssueCreate=false,securityContent=false,observeRequest}={}){
  assert.ok(git&&OID.test(git.base)&&OID.test(git.head)&&git.base!==git.head&&git.sourceBranch===BRANCH&&git.file===FILE);
  assert.equal(git.hunk,'@@ -1 +1 @@\n-before\n+after\n');assert.equal(git.rawBase,'before\n');assert.equal(git.rawHead,'after\n');
  assert.ok(port===0||port===443,'fixture only ephemeral or genuine default https');
  if(port===443){
    assert.ok(tls&&standardPortIsolation,'standard HTTPS only under reviewed isolated runner');
    assert.deepEqual(readdirSync('/sys/class/net').sort(),['lo'],'dedicated network-none namespace required');
    assert.ok(!readFileSync('/proc/net/route','utf8').split('\n').some(line=>/^\S+\s+00000000/.test(line)),'default route forbidden');
  }
  const delegate=new Map(),journal=[],outcomes=new Map(),holds=new Map();
  let viewer='fixture-user',server,closed=false,accountBracket=null;
  assert.ok([allowSyntheticWrites,allowAiReviewNote,allowIssueCreate,securityContent].every(v=>typeof v==='boolean')&&[allowSyntheticWrites,allowAiReviewNote,allowIssueCreate,securityContent].filter(Boolean).length<=1);
  if(securityContent&&port===443)assert.equal(process.env.GE_NATIVE_SCENARIO,'forge-gui-security-clipboard');
  const completedTodos=new Map(),notes=[],approvals=new Set();
  let mrState='opened',createdIssue=null;
  const issueRow=(iid,account,state='opened',title='Synthetic change '+iid,description='Synthetic exact issue detail '+iid)=>({iid,id:5000+iid,title,description,state,web_url:'https://'+GL+'/team/project/-/issues/'+iid,author:{id:3,username:'fixture-other',name:'fixture-other'},assignees:iid===2?[{id:ID[account],username:account,name:account}]:[],labels:['Synthetic'],created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',discussion_locked:false,confidential:false});
  const change={old_path:FILE,new_path:FILE,new_file:false,renamed_file:false,deleted_file:false,diff:git.hunk};
  // Validate the exact actual Git objects before exposing any optional long files.
  const edgeChanges=git.includeEdge?edgeMrChanges(git):[];
  const exactMr=/^\/api\/v4\/projects\/(?:team%2Fproject|1)\/merge_requests\/(\d+)(?:\/(.*))?$/;
  function safeReply(res,status,body,headers={}){
    if(res.destroyed)return;
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers});res.end(JSON.stringify(body));
  }
  function typed(row,number){
    if(number===4)return {...row,...(securityContent?{title:HOSTILE_TITLE,description:HOSTILE_DESCRIPTION}:{}),sha:git.head,diff_refs:{base_sha:git.base,start_sha:git.base,head_sha:git.head},source_branch:BRANCH,target_branch:'main'};
    return row;
  }
  function updateRow(row,outcome,account){
    if(outcome==='missing-reviewers')delete row.reviewers;
    if(outcome==='invalid-assignee')row.assignees=[{username:'fixture-other'}];
    if(outcome==='participant')row.reviewers=[{id:ID[account],username:account}];
    if(outcome==='closed')row.state='closed';
    if(outcome==='merged')row.state='merged';
    return row;
  }
  const authorize=(host,headers)=>host===GL?(headers['private-token']===TOKEN||headers.authorization==='Bearer '+TOKEN):(headers.authorization==='token '+TOKEN||headers.authorization==='Bearer '+TOKEN);
  const allowedGet=(host,url)=>host===GL?(url.pathname==='/api/v4/user'||url.pathname==='/api/v4/version'||url.pathname==='/api/v4/merge_requests'||url.pathname==='/api/v4/issues'||url.pathname==='/api/v4/todos'||/^\/api\/v4\/projects\/(?:team%2F(?:project|other)|[12])(?:\/.*)?$/.test(url.pathname)):(url.pathname==='/api/v3/user'||url.pathname==='/api/v3/'&&!url.search);
  async function delegateRead(inner,host,req,body){
    return await new Promise((resolve,reject)=>{
      const r=http.request({host:'127.0.0.1',port:inner.port,path:req.url,method:req.method,
        headers:{Host:host,Authorization:'Bearer '+TOKEN,'Content-Type':'application/json'}},response=>{
        let bytes='';response.on('data',chunk=>{bytes+=chunk;if(bytes.length>2*1024*1024)response.destroy(Error('oversize fixture response'));});
        response.on('end',()=>{try{resolve({status:response.statusCode,body:JSON.parse(bytes),headers:response.headers});}catch(e){reject(e);}});
        response.on('error',reject);
      });
      r.on('error',reject);r.setTimeout(6000,()=>r.destroy(Error('inner fixture timeout')));r.end(body);
    });
  }
  try{
    for(const name of VIEWERS)delegate.set(name,await startForgeFixture({viewer:name}));
    const handler=async(req,res)=>{
      try{
        const host=req.headers.host;
        if(![GL,GH].includes(host))return safeReply(res,421,{message:'Unknown synthetic authority'});
        if(!authorize(host,req.headers))return safeReply(res,401,{message:'Synthetic credential required'});
        if(!req.url?.startsWith('/')||req.url.startsWith('//')||req.url.length>4096)return safeReply(res,400,{message:'Invalid origin path'});
        const url=new URL(req.url,'https://'+host);
        const readable=req.method==='GET'&&allowedGet(host,url);
        const graph=req.method==='POST'&&url.pathname==='/api/graphql'&&!url.search;
        const exactAiNote=allowAiReviewNote&&host===GL&&!url.search&&req.method==='POST'&&url.pathname===PROJECT+'/merge_requests/4/notes';
        const exactIssueCreate=allowIssueCreate&&host===GL&&!url.search&&req.method==='POST'&&url.pathname===PROJECT+'/issues';
        const mutation=exactAiNote||exactIssueCreate||allowSyntheticWrites&&host===GL&&!url.search&&(
          (req.method==='POST'&&(/^\/api\/v4\/todos\/(1004|1008)\/mark_as_done$/.test(url.pathname)||[PROJECT+'/merge_requests/4/notes',PROJECT+'/merge_requests/4/approve',PROJECT+'/merge_requests/4/unapprove',PROJECT+'/issues'].includes(url.pathname)))||
          (req.method==='PUT'&&(/^\/api\/v4\/projects\/team%2Fproject\/merge_requests\/4\/notes\/900[1-8]$/.test(url.pathname)||[PROJECT+'/merge_requests/4',PROJECT+'/merge_requests/4/merge'].includes(url.pathname))));
        if(!readable&&!graph&&!mutation)return safeReply(res,404,{message:'Unsupported synthetic read'});
        let body='';
        if(graph||mutation)for await(const chunk of req){body+=chunk;if(body.length>32768)return safeReply(res,413,{message:'Oversize request'});}
        if(readable&&(req.headers['transfer-encoding']||Number(req.headers['content-length']??0)!==0))return safeReply(res,400,{message:'Read cannot have a body'});
        const account=viewer,detail=host===GL?exactMr.exec(url.pathname):null;
        const n=detail?Number(detail[1]):0,suffix=detail?.[2]??'';
        const outcome=detail?outcomes.get(n)??'normal':'normal';
        const entry={host,method:req.method,path:url.pathname,account,stage:'received',outcome};
        // The actual watch resolver endpoint has this exact query. Ordinary
        // MR details, changes, list reads and foreign identities cannot
        // consume the bracket. Only the isolated !16 fixture can arm it.
        const exactBracketDetail=!!accountBracket&&host===GL&&req.method==='GET'&&n===16&&suffix===''&&
          url.pathname===PROJECT+'/merge_requests/16'&&url.search==='?with_labels_details=true';
        if(exactBracketDetail){entry.watchDetailSequence=++accountBracket.sequence;
          if(entry.watchDetailSequence===1)accountBracket.first=entry;
        }
        // Record only bounded synthetic queue state/role/page, not raw query
        // text or headers. This binds UI paging to actual provider requests.
        if(host===GL&&url.pathname==='/api/v4/merge_requests'){
          const state=url.searchParams.get('state')??'opened',scope=url.searchParams.get('scope')??'all',page=url.searchParams.get('page')??'1';
          if(['opened','merged','closed','all'].includes(state)&&['all','created_by_me','assigned_to_me'].includes(scope)&&/^\d{1,3}$/.test(page)){
            entry.queue={state,role:url.searchParams.get('reviewer_username')===account?'reviewer':scope==='created_by_me'?'author':scope==='assigned_to_me'?'assignee':'all',page:Number(page),label:['Synthetic','TeamFixture'].includes(url.searchParams.get('labels'))?url.searchParams.get('labels'):null};
          }
        }
        if(host===GH&&graph){try{
          const input=JSON.parse(body),v=input.variables??input;
          const m=/^is:pr (is:open|is:merged|is:closed is:unmerged) (author|assignee|review-requested):([a-z-]+) sort:updated-desc$/.exec(v.q??'');
          const cursor=v.cursor==null||v.cursor===''?1:/^fixture-page-\d{1,3}$/.test(v.cursor)?Number(v.cursor.slice(13)):null;
          if(m&&m[3]===account&&Number.isInteger(cursor))entry.queue={state:({'is:open':'opened','is:merged':'merged','is:closed is:unmerged':'closed'})[m[1]],role:m[2]==='review-requested'?'reviewer':m[2],page:cursor,label:null};
        }catch{/* malformed graph remains rejected by delegated fixture */}}
        journal.push(entry); // no tokens, request body or arbitrary URL/query
        if(observeRequest)observeRequest({...entry});
        const finish=(status,payload,headers={})=>{entry.status=status;entry.stage='released';safeReply(res,status,payload,headers);};
        const person={id:ID[account],username:account,name:account,login:account};
        if(securityContent&&account==='fixture-next'&&host===GL&&req.method==='GET'&&(
          (detail&&n===4&&suffix==='changes')||
          url.pathname===PROJECT+'/repository/files/'+FILE+'/raw'||
          url.pathname===PROJECT+'/repository/commits/'+git.head+'/diff'
        ))return finish(403,{message:DENIAL});
        if(mutation){
          // Deliberately small stateful service. Strict fixed fixture routes,
          // bodies and identity; never forward mutation to the inner server.
          let fields;
          try{
            if(!body.trim())fields={};
            else if(req.headers['content-type']?.includes('application/json'))fields=JSON.parse(body);
            else if(req.headers['content-type']?.includes('application/x-www-form-urlencoded')){
              const params=new URLSearchParams(body);assert.equal(new Set(params.keys()).size,[...params.keys()].length);
              fields=Object.fromEntries(params);
            }else throw Error('unsupported content type');
            assert.ok(fields&&typeof fields==='object'&&!Array.isArray(fields));
          }catch{return finish(400,{message:'Invalid synthetic mutation fields'});}
          const keys=Object.keys(fields).sort().join(',');
          if(exactAiNote){
            if(account!=='fixture-user'||keys!=='body'||fields.body!==NATIVE_AI_REVIEW_POST_BODY||notes.length!==0)return finish(400,{message:'Unsupported synthetic AI review note'});
            const row={id:9001,body:fields.body,author:person,system:false,created_at:'2026-01-01T00:00:00Z'};
            notes.push(row);entry.mutation='ai-review-note-post';entry.target=row.id;entry.bodySha256=createHash('sha256').update(fields.body).digest('hex');return finish(201,row);
          }
          const todo=/^\/api\/v4\/todos\/(1004|1008)\/mark_as_done$/.exec(url.pathname);
          if(todo&&keys===''){
            const id=Number(todo[1]),done=completedTodos.get(account)??new Set();done.add(id);completedTodos.set(account,done);
            entry.mutation='todo-done';entry.target=id;return finish(200,{id,state:'done'});
          }
          const note=PROJECT+'/merge_requests/4/notes';
          if(req.method==='POST'&&url.pathname===PROJECT+'/issues'&&keys==='description,title'&&(!exactIssueCreate||account==='fixture-user')&&fields.title==='Synthetic native issue'&&fields.description==='Synthetic exact issue body'&&!createdIssue){
            createdIssue=issueRow(300,account,'opened',fields.title,fields.description);
            createdIssue.author=person;entry.mutation='issue-create';entry.target=300;return finish(201,createdIssue);
          }
          if(req.method==='POST'&&url.pathname===note&&keys==='body'&&fields.body==='LGTM'&&!notes.some(n=>n.body==='LGTM')){
            const row={id:9001+notes.length,body:'LGTM',author:person,system:false,created_at:'2026-01-01T00:00:00Z'};
            notes.push(row);entry.mutation='lgtm-comment';entry.target=row.id;return finish(201,row);
          }
          if(req.method==='POST'&&url.pathname===note&&keys==='body'&&fields.body==='Synthetic signed review note'&&notes.length<8){
            const row={id:9001+notes.length,body:fields.body,author:person,system:false,created_at:'2026-01-01T00:00:00Z'};
            notes.push(row);entry.mutation='note-post';entry.target=row.id;return finish(201,row);
          }
          if(req.method==='PUT'&&url.pathname.startsWith(note+'/')&&keys==='body'&&fields.body==='Synthetic signed review note edited'){
            const noteId=Number(url.pathname.slice(note.length+1)),row=notes.find(x=>x.id===noteId&&x.author.id===ID[account]);
            if(!row)return finish(404,{message:'Unknown owned synthetic note'});
            row.body=fields.body;entry.mutation='note-edit';entry.target=noteId;return finish(200,row);
          }
          if(keys===''&&(url.pathname.endsWith('/approve')||url.pathname.endsWith('/unapprove'))){
            const approve=url.pathname.endsWith('/approve');if(approve)approvals.add(account);else approvals.delete(account);
            entry.mutation=approve?'approve':'unapprove';entry.target=4;return finish(200,{id:4,user_has_approved:approve});
          }
          if(url.pathname===PROJECT+'/merge_requests/4'&&keys==='remove_source_branch,squash'&&String(fields.squash)==='false'&&String(fields.remove_source_branch)==='false'){
            entry.mutation='merge-attrs';entry.target=4;return finish(200,{iid:4,state:mrState,sha:git.head,squash:false,remove_source_branch:false});
          }
          if(url.pathname===PROJECT+'/merge_requests/4'&&keys==='state_event'&&['close','reopen'].includes(fields.state_event)){
            mrState=fields.state_event==='close'?'closed':'opened';entry.mutation=fields.state_event;entry.target=4;return finish(200,{iid:4,state:mrState,sha:git.head});
          }
          if(url.pathname===PROJECT+'/merge_requests/4/merge'&&keys==='sha,should_remove_source_branch,squash'&&String(fields.squash)==='false'&&String(fields.should_remove_source_branch)==='false'){
            entry.target=4;
            if(fields.sha!==git.head){entry.mutation='merge-refused-stale';return finish(409,{message:'SHA does not match HEAD'});}
            if(mrState!=='opened'){entry.mutation='merge-refused-state';return finish(405,{message:'MR is not open'});}
            mrState='merged';entry.mutation='merge';entry.revision=fields.sha;return finish(200,{iid:4,state:mrState,sha:git.head});
          }
          return finish(400,{message:'Unsupported synthetic mutation fields'});
        }
        let result;
        if(host===GL&&url.pathname==='/api/v4/todos'&&url.searchParams.get('state')==='pending'&&!url.searchParams.has('action')&&!url.searchParams.has('type')){
          const done=completedTodos.get(account)??new Set(),rows=[];
          if(!['1',null].includes(url.searchParams.get('page')))return finish(200,[],{'X-Next-Page':''});
          for(const iid of [4,8]){
            const id=1000+iid;if(done.has(id))continue;
            const r=await delegateRead(delegate.get(account),host,{url:PROJECT+'/merge_requests/'+iid,method:'GET'},'');
            assert.equal(r.status,200);rows.push({id,action_name:'mentioned',state:'pending',target_type:'MergeRequest',target_url:r.body.web_url,target:typed(r.body,iid),updated_at:'2026-01-01T00:00:00Z'});
          }
          return finish(200,rows,{'X-Next-Page':''});
        }
        if((allowSyntheticWrites||allowIssueCreate)&&host===GL&&readable&&!url.search&&account==='fixture-user'&&url.pathname===PROJECT+'/members/all/1'){
          return finish(200,{...person,access_level:40});
        }
        if(host===GL&&url.pathname===PROJECT+'/issues'){
          const state=url.searchParams.get('state')??'opened',page=Number(url.searchParams.get('page')??'1'),size=Number(url.searchParams.get('per_page')??'100');
          if(!['opened','closed'].includes(state)||!Number.isInteger(page)||page<1||page>10||!Number.isInteger(size)||size<1||size>100)return finish(400,{message:'Unsupported synthetic issue list'});
          const all=Array.from({length:state==='opened'?215:5},(_,i)=>issueRow(state==='opened'?i+1:216+i,account,state));
          if(state==='opened'&&createdIssue)all.unshift(createdIssue);
          return finish(200,all.slice((page-1)*size,page*size),{'X-Next-Page':page*size<all.length?String(page+1):''});
        }
        const issueMatch=host===GL&&/^\/api\/v4\/projects\/team%2Fproject\/issues\/(\d+)(?:\/(.*))?$/.exec(url.pathname);
        if(issueMatch){
          const iid=Number(issueMatch[1]),suffix=issueMatch[2]??'';
          const row=iid===300?createdIssue:iid>=1&&iid<=220?issueRow(iid,account,iid<=215?'opened':'closed'):null;
          if(!row)return finish(404,{message:'Unknown synthetic issue'});
          if(!suffix)return finish(200,row);
          if(suffix==='notes')return finish(200,[{id:7000+iid,body:'Synthetic issue note '+iid,author:person,system:false,created_at:'2026-01-01T00:00:00Z'}],{'X-Next-Page':''});
          if(['resource_label_events','resource_state_events','resource_milestone_events','award_emoji','links'].includes(suffix))return finish(200,[],{'X-Next-Page':''});
          return finish(404,{message:'Unsupported synthetic issue route'});
        }
        const rawMatch=host===GL&&/^\/api\/v4\/projects\/team%2Fproject\/repository\/files\/([^/]+)\/raw$/i.exec(url.pathname);
        const rawName=rawMatch?decodeURIComponent(rawMatch[1]):null;
        if(rawName&&git.includeEdge&&Object.hasOwn(edgeMrFileContents('base'),rawName)){
          const ref=url.searchParams.get('ref');if(![git.base,git.head].includes(ref))return finish(404,{message:'Unknown exact comparison ref'});
          entry.stage='released';entry.status=200;
          res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});
          res.end(edgeMrFileContents(ref===git.base?'base':'head')[rawName]);return;
        }
        const rawFile=host===GL&&url.pathname===PROJECT+'/repository/files/'+FILE+'/raw';
        if(rawFile){
          const ref=url.searchParams.get('ref');
          if(![git.base,git.head].includes(ref))return safeReply(res,404,{message:'Unknown exact comparison ref'});
          entry.stage='released';entry.status=200;
          res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end(ref===git.base?git.rawBase:git.rawHead);return;
        }
        if(host===GL&&url.pathname===PROJECT+'/repository/commits/'+git.head+'/diff'){
          entry.stage='released';entry.status=200;return safeReply(res,200,[change,...edgeChanges],{'X-Next-Page':''});
        }
        // Normal CLI login validates the exact synthetic user and token scope.
        // Only the narrowly recognized read-only viewer operation is added;
        // other GraphQL continues through the strict canonical fixture.
        const viewerQuery=graph&&host===GH&&(()=>{try{
          const input=JSON.parse(body);
          return typeof input.query==='string'&&/^query(?: [A-Za-z0-9_]+)? ?\{ ?viewer ?\{ ?(?:login|id|databaseId)(?:[ ,]+(?:login|id|databaseId))* ?\} ?\}$/.test(input.query.replace(/\s+/g,' ').trim());
        }catch{return false;}})();
        if(host===GH&&url.pathname==='/api/v3/'&&!url.search)result={status:200,body:{current_user_url:'https://'+GH+'/api/v3/user'},headers:{}};
        else if(viewerQuery)result={status:200,body:{data:{viewer:{login:account,id:'fixture-account-'+ID[account],databaseId:ID[account]}}},headers:{}};
        else if(host===GL&&url.pathname==='/api/v4/version'&&!url.search)result={status:200,body:{version:'18.0.0',revision:'synthetic'},headers:{}};
        else result=await delegateRead(delegate.get(account),host,req,body);
        if(result.status===200&&detail&&suffix===''&&outcome==='unavailable')result={status:503,body:{message:'Synthetic MR unavailable'},headers:{}};
        else if(result.status===200&&detail&&suffix===''&&outcome!=='normal')result.body=updateRow(result.body,outcome,account);
        if(result.status===200&&detail&&n===4){
          if(!suffix||suffix==='changes'){
            result.body=typed(result.body,n);
            if(outcome==='normal')result.body.state=mrState;
          }
          if(suffix==='notes'&&Array.isArray(result.body))result.body=result.body.concat(notes);
          if(suffix==='approvals')result.body={...result.body,user_has_approved:approvals.has(account),approved_by:[...approvals].map(name=>({user:{id:ID[name],username:name,name}}))};
          if(suffix==='changes'){
            if(git.includeEdge)assert.ok(edgeMrMatches(ROOT_REPO,n,result.body,git));
            result.body.changes=[change,...edgeChanges];
          }
          if(suffix==='commits')result.body=result.body.map(row=>({...row,id:git.head}));
        }
        // The corresponding list row cannot contradict exact detail OIDs.
        if(result.status===200&&host===GL&&Array.isArray(result.body)){
          result.body=result.body.map(row=>row.iid===4&&row.web_url==='https://'+GL+'/'+ROOT_REPO+'/-/merge_requests/4'?{...typed(row,4),state:mrState}:row);
          if(allowSyntheticWrites&&[PROJECT+'/merge_requests','/api/v4/merge_requests'].includes(url.pathname)){
            const requested=url.searchParams.get('state')??'opened';
            const same=row=>row.web_url==='https://'+GL+'/'+ROOT_REPO+'/-/merge_requests/4';
            if(requested!=='all'&&requested!==mrState)result.body=result.body.filter(row=>!same(row));
            if(requested===mrState&&mrState!=='opened'&&['1',null].includes(url.searchParams.get('page'))&&
                (url.searchParams.get('scope')??'all')==='all'&&!url.searchParams.has('reviewer_username')){
              const r=await delegateRead(delegate.get(account),host,{method:'GET',url:PROJECT+'/merge_requests/4'},'');
              assert.equal(r.status,200);if(!result.body.some(same))result.body.push({...typed(r.body,4),state:mrState});
            }
          }
        }
        if(result.status===200&&(allowSyntheticWrites||allowAiReviewNote)&&graph&&host===GL&&result.body?.data){
          for(const slot of Object.values(result.body.data)){
            if(slot?.fullPath!==ROOT_REPO||slot.mergeRequest?.iid!=='4')continue;
            slot.mergeRequest.approved=approvals.size>0;
            slot.mergeRequest.approvedBy={nodes:[...approvals].map(name=>({id:'gid://gitlab/User/'+ID[name]}))};
            slot.mergeRequest.notes={nodes:notes.map(row=>({author:{id:'gid://gitlab/User/'+row.author.id},body:row.body,system:false}))};
          }
        }
        entry.stage='captured';entry.status=result.status;
        if(exactBracketDetail&&entry.watchDetailSequence===2){
          const bracket=accountBracket;
          assert.ok(bracket.first?.stage==='released'&&bracket.first.status===200&&bracket.first.account==='fixture-user');
          assert.equal(account,'fixture-user');assert.equal(result.status,200);
          const firstIndex=journal.indexOf(bracket.first),detailIndex=journal.indexOf(entry);
          const beforeIndex=journal.findIndex((r,i)=>i>firstIndex&&i<detailIndex&&r.host===GL&&r.method==='GET'&&r.path==='/api/v4/user'&&r.account==='fixture-user'&&r.stage==='released'&&r.status===200);
          assert.ok(beforeIndex>firstIndex,'old authenticated identity must precede held second watch detail');
          bracket.entry=entry;bracket.observation={firstIndex,beforeIndex,detailIndex,
            first:{...bracket.first},before:{...journal[beforeIndex]},detail:{...entry}};
          bracket.observe();await bracket.wait;
          if(bracket.aborted){entry.stage='released';safeReply(res,503,{message:'Synthetic bracket aborted'});return;}
          assert.equal(viewer,'fixture-next','exact account must switch before held detail release');
        }
        const hold=detail&&suffix===''?holds.get(n):null;
        if(hold&&!hold.captured){hold.captured=true;hold.observe();await hold.wait;if(holds.get(n)===hold)holds.delete(n);}
        entry.stage='released';
        const responseHeaders=result.headers['x-next-page']!==undefined?{'X-Next-Page':result.headers['x-next-page']}:{};
        if(host===GH&&result.status===200)responseHeaders['X-OAuth-Scopes']='repo, read:org, gist';
        safeReply(res,result.status,result.body,responseHeaders);
      }catch{safeReply(res,500,{message:'Fixture protocol assertion failed'});}
    };
    server=tls?https.createServer(tls,handler):http.createServer(handler);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
    return {port:server.address().port,
      setViewer(name){assert.ok(VIEWERS.includes(name),'synthetic accounts only');viewer=name;},
      setMrOutcome(n,outcome){assert.ok([4,8,12,272].includes(n));assert.ok(['normal','missing-reviewers','invalid-assignee','participant','closed','merged','unavailable'].includes(outcome));outcomes.set(n,outcome);},
      holdMr(n){assert.ok([4,8,12].includes(n)&&!holds.has(n));let release,observe;
        const wait=new Promise(r=>{release=r;});const captured=new Promise(r=>{observe=r;});
        holds.set(n,{captured:false,wait,release,observe});return {captured,release};},
      holdAccountBracket(){
        assert.equal(accountBracket,null);assert.equal(viewer,'fixture-user');
        let release,observe;const wait=new Promise(r=>{release=r;});const captured=new Promise(r=>{observe=r;});
        const bracket={sequence:0,wait,release,observe,first:null,entry:null,observation:null,aborted:false,released:false};
        accountBracket=bracket;
        return Object.freeze({captured,observation(){assert.ok(bracket.observation&&bracket.entry?.stage==='captured');return structuredClone(bracket.observation);},
          release(){assert.ok(!bracket.released&&bracket.observation&&bracket.entry?.stage==='captured'&&viewer==='fixture-next');bracket.released=true;bracket.release();},
          abort(){if(!bracket.released){bracket.aborted=true;bracket.released=true;bracket.release();}}
        });
      },
      journal:()=>journal.map(row=>({...row})),
      syntheticState:()=>({mrState,notes:notes.map(row=>({id:row.id,authorId:row.author.id,bodyKind:row.body==='Synthetic signed review note'?'original-fixture-body':'edited-fixture-body'})),approvalAccountIds:[...approvals].map(name=>ID[name]),completedTodos:[...completedTodos].map(([name,ids])=>({accountId:ID[name],ids:[...ids]}))}),
      async close(){if(closed)return;closed=true;if(accountBracket&&!accountBracket.released){accountBracket.aborted=true;accountBracket.released=true;accountBracket.release();}for(const p of holds.values())p.release();holds.clear();await new Promise(r=>server.close(r));for(const d of delegate.values())await d.close();}
    };
  }catch(e){if(accountBracket&&!accountBracket.released){accountBracket.aborted=true;accountBracket.released=true;accountBracket.release();}for(const p of holds.values())p.release();if(server?.listening)await new Promise(r=>server.close(r));for(const d of delegate.values())await d.close();throw e;}
}
