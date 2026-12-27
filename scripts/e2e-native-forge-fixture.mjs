// Test-only protocol server. No external requests, credential discovery or file writes.
import http from 'node:http';
import https from 'node:https';

export const GL = 'gitlab.e2e.test';
export const GH = 'github.e2e.test';
const repos = ['team/project', 'team/other'];
const token = 'synthetic-e2e-token';
const person = (username) => ({ id: {'fixture-user':1,'fixture-next':2,'fixture-other':3}[username], username, name: username, login: username });
const timestamp = '2026-01-01T00:00:00Z';
const projectId=repo=>repos.indexOf(repo)+1;
const head='a'.repeat(40),base='b'.repeat(40);
const pipelineId=(repo,n)=>projectId(repo)*1000+n;
function rows(host, repo, viewer) {
  return Array.from({length: 280}, (_, index) => {
    const n = index + 1;
    const state = n > 270 ? 'closed' : n > 260 ? 'merged' : 'opened';
    const role = n % 4;
    const author = person(role === 1 ? viewer : 'fixture-other');
    const assignees = role === 2 ? [person(viewer)] : [];
    const reviewers = role === 3 ? [person(viewer)] : [];
    const title = 'Synthetic change ' + n;
    const url = 'https://' + host + '/' + repo + (host === GL ? '/-/merge_requests/' : '/pull/') + n;
    return {id:n, iid:n, number:n, title, description:'Synthetic description', web_url:url, url, html_url:url, state:host === GL ? state : state === 'opened' ? 'OPEN' : state.toUpperCase(),
      source_branch:'fixture/change-' + n, target_branch:'main', updated_at:timestamp, updatedAt:timestamp, created_at:timestamp, createdAt:timestamp,
      author, user:author, labels:host === GL ? ['Synthetic',...(n===4?['TeamFixture']:[])] : {nodes:[{name:'Synthetic',color:'446688'}]},
      assignees:host === GL ? assignees : {nodes:assignees,pageInfo:{hasNextPage:false}}, reviewers,
      reviewRequests:{nodes:reviewers.map(p=>({requestedReviewer:p})),pageInfo:{hasNextPage:false}},
      repository:{nameWithOwner:repo,name:repo.split('/').at(-1)}, isDraft:false, draft:false,
      source_project_id:projectId(repo),target_project_id:projectId(repo),sha:head,has_conflicts:false,detailed_merge_status:'mergeable',diff_refs:{base_sha:base,start_sha:base,head_sha:head},
      head_pipeline:n%4===0?null:{id:pipelineId(repo,n),project_id:projectId(repo),status:n%4===2?'failed':'success'},
      headPipeline:n%4===0?null:{status:n%4===2?'FAILED':'SUCCESS'}, mergeable:'MERGEABLE', headRefName:'fixture/change-'+n, baseRefName:'main'};
  });
}
function json(res, status, value, headers={}) {
  res.writeHead(status, {'Content-Type':'application/json', 'Cache-Control':'no-store', ...headers});
  res.end(JSON.stringify(value));
}
const error = (res,status,message) => json(res,status,{message});
function selectRole(row, viewer, role) {
  const assignees = row.assignees.nodes ?? row.assignees;
  return role === 'author' ? row.author.login === viewer : role === 'assignee' ? assignees.some(p=>p.login===viewer) : role === 'reviewer' ? row.reviewers.some(p=>p.login===viewer) : true;
}
function projectName(raw){
  const decoded=decodeURIComponent(raw);
  return /^[12]$/.test(decoded)?repos[Number(decoded)-1]:decoded;
}
function pagination(url,res,list){
  const page=positive(url.searchParams.get('page')??'1',100);
  const size=positive(url.searchParams.get('per_page')??'100',100);
  if(!page||!size)return error(res,400,'Invalid pagination');
  return json(res,200,list.slice((page-1)*size,page*size),{'X-Next-Page':page*size<list.length?String(page+1):''});
}
function filterGitLab(url,list,viewer){
  const state=url.searchParams.get('state')??'opened';
  if(!['opened','merged','closed','all'].includes(state))return null;
  const scope=url.searchParams.get('scope')??'all';
  if(!['all','assigned_to_me','created_by_me'].includes(scope))return null;
  const reviewer=url.searchParams.get('reviewer_username');
  if(reviewer!==null&&(scope!=='all'||reviewer!==viewer))return null;
  const role=reviewer!==null?'reviewer':scope==='assigned_to_me'?'assignee':scope==='created_by_me'?'author':undefined;
  const labels=url.searchParams.get('labels');
  return list.filter(r=>(state==='all'||r.state===state)&&selectRole(r,viewer,role)&&(!labels||r.labels.includes(labels)));
}
function positive(value, max) {
  if (!/^\d+$/.test(value)) return null;
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>=1&&n<=max ? n:null;
}

export async function startForgeFixture({port=0, tls, viewer='fixture-user', fail=[], observeRequest}={}) {
  if (port !== 0 && port !== 443) throw new Error('Fixture port must be ephemeral or standard HTTPS');
  if (port === 443 && !tls) throw new Error('Standard port requires supplied trusted fixture TLS material');
  if (!['fixture-user','fixture-next'].includes(viewer)) throw new Error('Synthetic viewers only');
  const failures=new Set(fail);
  const journal=[];
  const handler=async(req,res)=>{
    // Header is a fixture protocol identity, not a real DNS lookup.
    const host=req.headers.host;
    if (![GL,GH].includes(host)) return error(res,421,'Unknown synthetic authority');
    const auth=host===GL ? req.headers['private-token']===token || req.headers.authorization==='Bearer '+token : req.headers.authorization==='token '+token || req.headers.authorization==='Bearer '+token;
    if(!auth) return error(res,401,'Synthetic credential required');
    if(!req.url?.startsWith('/') || req.url.startsWith('//')) return error(res,400,'Origin-form path required');
    const url=new URL(req.url,'https://'+host);
    const path=url.pathname;
    const row={host,method:req.method,path}; // never record headers, token or body
    journal.push(row);
    // Optional test-only synchronous process attribution while the genuine
    // CLI is waiting for its response; do not change transport or payload.
    if(observeRequest) observeRequest({...row});
    if(failures.has(host+path)) return error(res,503,'Synthetic provider outage');
    if(req.method==='GET' && path===(host===GL?'/api/v4/user':'/api/v3/user')) {Object.assign(row,{account:viewer,stage:'released',status:200});return json(res,200,person(viewer));}
    if(host===GL && req.method==='GET') {
      if(path==='/api/v4/merge_requests'||path==='/api/v4/issues'){
        let list=repos.flatMap(repo=>rows(host,repo,viewer));
        if(path.endsWith('/issues'))list=list.filter(r=>r.iid<=8).map(r=>({...r,web_url:r.web_url.replace('/merge_requests/','/issues/'),url:r.url.replace('/merge_requests/','/issues/')}));
        list=filterGitLab(url,list,viewer);
        return list?pagination(url,res,list):error(res,400,'Invalid account scope');
      }
      if(path==='/api/v4/todos'){
        const action=url.searchParams.get('action'),state=url.searchParams.get('state');
        if(!['mentioned','directly_addressed'].includes(action)||!['pending','done'].includes(state)||url.searchParams.get('type')!=='MergeRequest')return error(res,400,'Unsupported Todo scope');
        const pid=url.searchParams.get('project_id');
        if(pid!==null&&!['1','2'].includes(pid))return error(res,400,'Unknown project');
        const list=state==='pending'&&action==='mentioned'?repos.filter(repo=>pid===null||Number(pid)===projectId(repo)).flatMap(repo=>[2,3,4].map(iid=>({id:projectId(repo)*1000+iid,action_name:action,state,target_type:'MergeRequest',project:{id:projectId(repo)},target:rows(host,repo,viewer)[iid-1],updated_at:timestamp}))):[];
        return pagination(url,res,list);
      }
      const match=/^\/api\/v4\/projects\/([^/]+)(?:\/(.*))?$/.exec(path);
      if(match){
        let repo; try {repo=projectName(match[1]);} catch {return error(res,400,'Malformed project');}
        if(!repos.includes(repo))return error(res,404,'Unknown synthetic project');
        const route=match[2]??'';
        if(!route)return json(res,200,{id:projectId(repo),path_with_namespace:repo,web_url:'https://'+host+'/'+repo});
        if(route==='labels')return pagination(url,res,[{name:'Synthetic',color:'#446688'},{name:'TeamFixture',color:'#668844'}]);
        const jobs=/^pipelines\/(\d+)\/jobs$/.exec(route);
        if(jobs){
          const row=rows(host,repo,viewer).find(r=>r.head_pipeline?.id===Number(jobs[1]));
          return row?pagination(url,res,[{id:row.head_pipeline.id,name:'Synthetic build',status:row.head_pipeline.status,web_url:'https://'+host+'/'+repo+'/-/jobs/'+row.head_pipeline.id}]):error(res,404,'Unknown synthetic pipeline');
        }
        const mr=/^merge_requests(?:\/(\d+)(?:\/(.*))?)?$/.exec(route);
        if(!mr)return error(res,404,'Unsupported synthetic project route');
        let list=rows(host,repo,viewer);
        if(!mr[1]){
          list=filterGitLab(url,list,viewer);
          return list?pagination(url,res,list):error(res,400,'Invalid project scope');
        }
        const row=list.find(r=>r.iid===Number(mr[1]));
        if(!row)return error(res,404,'Unknown synthetic MR');
        switch(mr[2]??''){
          case '':return json(res,200,row);
          case 'changes':return json(res,200,{...row,changes:[{old_path:'fixture.txt',new_path:'fixture.txt',new_file:false,renamed_file:false,deleted_file:false,diff:'@@ -1 +1 @@\n-before\n+after\n'}],overflow:false});
          case 'commits':return pagination(url,res,[{id:head,title:'Synthetic change',message:'Synthetic change\n\nSynthetic body',author_name:'Fixture',created_at:timestamp}]);
          case 'notes':return pagination(url,res,[{id:row.iid,system:false,body:'Synthetic comment',author:person('fixture-other'),created_at:timestamp}]);
          case 'reviewers':return pagination(url,res,row.reviewers.map(user=>({user,state:'unreviewed'})));
          case 'approvals':return json(res,200,{user_has_approved:false,approved_by:[],approvals_required:1,approvals_left:1});
          case 'discussions':case 'resource_label_events':case 'resource_state_events':case 'draft_notes':return pagination(url,res,[]);
          default:return error(res,404,'Unsupported synthetic MR detail');
        }
      }
    }
    if(host===GL && req.method==='POST' && path==='/api/graphql'){
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>32768)return error(res,413,'Fixture request too large');}
      let input;try{input=JSON.parse(body);}catch{return error(res,400,'Invalid JSON');}
      const query=input.query;
      if(typeof query!=='string')return error(res,400,'Invalid query');
      const slots=[...query.matchAll(/slot(\d+): project\(fullPath: "([^"]+)"\) \{ fullPath mergeRequest\(iid: "(\d+)"\)/g)];
      if(!slots.length||slots.length>4||slots.some((m,i)=>Number(m[1])!==i||!repos.includes(m[2])))return error(res,400,'Invalid status identity');
      const data={currentUser:{id:'gid://gitlab/User/'+person(viewer).id}};
      for(const m of slots){
        const row=rows(host,m[2],viewer).find(r=>r.iid===Number(m[3]));
        data['slot'+m[1]]={fullPath:m[2],mergeRequest:row?{iid:String(row.iid),approved:false,headPipeline:row.headPipeline,approvedBy:{nodes:[]},notes:{nodes:[]}}:null};
      }
      return json(res,200,{data});
    }
    if(host===GH && req.method==='POST' && path==='/api/graphql') {
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>32768)return error(res,413,'Fixture request too large');}
      let input;try{input=JSON.parse(body);}catch{return error(res,400,'Invalid JSON');}
      const v=input.variables??input;
      const query=input.query??'';
      if(typeof query!=='string'||!v||typeof v!=='object')return error(res,400,'Invalid query');
      const search=query.includes('search(query:$q');
      const repoQuery=query.includes('pullRequests(states:[$state]');
      if(search===repoQuery)return error(res,400,'Unsupported GraphQL operation');
      let repo,state,role;
      if(search){
        const m=/^is:pr (is:open|is:merged|is:closed is:unmerged) (author|assignee|review-requested):([a-z-]+) sort:updated-desc$/.exec(v.q??'');
        if(!m||m[3]!==viewer)return error(res,400,'Wrong synthetic query identity');
        repo=null;state={'is:open':'OPEN','is:merged':'MERGED','is:closed is:unmerged':'CLOSED'}[m[1]];
        role=m[2]==='review-requested'?'reviewer':m[2];
      }else{repo=v.owner+'/'+v.name;state=v.state;}
      if((!search&&!repos.includes(repo))||!['OPEN','MERGED','CLOSED'].includes(state))return error(res,400,'Invalid scope');
      const page=v.cursor==null||v.cursor===''?1:(/^fixture-page-\d+$/.test(v.cursor)?positive(String(v.cursor).slice(13),100):null);
      if(!page)return error(res,400,'Invalid cursor');
      const list=(search?repos.flatMap(repo=>rows(host,repo,viewer)):rows(host,repo,viewer)).filter(r=>r.state===state&&selectRole(r,viewer,role));
      const connection={nodes:list.slice((page-1)*100,page*100),pageInfo:{hasNextPage:page*100<list.length,endCursor:page*100<list.length?'fixture-page-'+(page+1):null}};
      return json(res,200,{data:search?{search:connection}:{repository:{pullRequests:connection}}});
    }
    return error(res,404,'Unsupported synthetic route');
  };
  const server=tls?https.createServer(tls,handler):http.createServer(handler);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return {port:server.address().port,journal:()=>journal.map(row=>({...row})),close:()=>new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))};
}
