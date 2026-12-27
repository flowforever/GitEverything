// Test-only protocol server. No external requests, credential discovery or file writes.
import http from 'node:http';
import https from 'node:https';

export const GL = 'gitlab.e2e.test';
export const GH = 'github.e2e.test';
const repos = ['team/project', 'team/other'];
const token = 'synthetic-e2e-token';
const person = (username) => ({ id: username === 'fixture-user' ? 1 : 2, username, name: username, login: username });
const timestamp = '2026-01-01T00:00:00Z';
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
      author, user:author, labels:host === GL ? ['Synthetic'] : {nodes:[{name:'Synthetic',color:'446688'}]},
      assignees:host === GL ? assignees : {nodes:assignees,pageInfo:{hasNextPage:false}}, reviewers,
      reviewRequests:{nodes:reviewers.map(p=>({requestedReviewer:p})),pageInfo:{hasNextPage:false}},
      repository:{nameWithOwner:repo,name:repo.split('/').at(-1)}, isDraft:false, draft:false,
      headPipeline:{status:'SUCCESS'}, mergeable:'MERGEABLE', headRefName:'fixture/change-'+n, baseRefName:'main'};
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
function positive(value, max) {
  if (!/^\d+$/.test(value)) return null;
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>=1&&n<=max ? n:null;
}

export async function startForgeFixture({port=0, tls, viewer='fixture-user', fail=[]}={}) {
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
    journal.push({host,method:req.method,path}); // never record headers, token or body
    if(failures.has(host+path)) return error(res,503,'Synthetic provider outage');
    if(req.method==='GET' && path===(host===GL?'/api/v4/user':'/api/v3/user')) return json(res,200,person(viewer));
    if(host===GL && req.method==='GET') {
      const match=/^\/api\/v4\/projects\/([^/]+)(?:\/merge_requests(?:\/(\d+))?)?$/.exec(path);
      if(match){
        let repo; try {repo=decodeURIComponent(match[1]);} catch {return error(res,400,'Malformed project');}
        if(!repos.includes(repo))return error(res,404,'Unknown synthetic project');
        if(!path.includes('/merge_requests')) return json(res,200,{id:repos.indexOf(repo)+1,path_with_namespace:repo,web_url:'https://'+host+'/'+repo});
        let list=rows(host,repo,viewer);
        if(match[2]) {
          const row=list.find(r=>r.iid===Number(match[2]));
          return row?json(res,200,row):error(res,404,'Unknown synthetic MR');
        }
        const state=url.searchParams.get('state')??'opened';
        if(!['opened','merged','closed','all'].includes(state))return error(res,400,'Unknown MR state');
        if(state!=='all')list=list.filter(r=>r.state===state);
        const page=positive(url.searchParams.get('page')??'1',100);
        const size=positive(url.searchParams.get('per_page')??'100',100);
        if(!page||!size)return error(res,400,'Invalid pagination');
        return json(res,200,list.slice((page-1)*size,page*size),{'X-Next-Page':page*size<list.length?String(page+1):''});
      }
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
        repo=repos[0];state={'is:open':'OPEN','is:merged':'MERGED','is:closed is:unmerged':'CLOSED'}[m[1]];
        role=m[2]==='review-requested'?'reviewer':m[2];
      }else{repo=v.owner+'/'+v.name;state=v.state;}
      if(!repos.includes(repo)||!['OPEN','MERGED','CLOSED'].includes(state))return error(res,400,'Invalid scope');
      const page=v.cursor==null||v.cursor===''?1:(/^fixture-page-\d+$/.test(v.cursor)?positive(String(v.cursor).slice(13),100):null);
      if(!page)return error(res,400,'Invalid cursor');
      const list=rows(host,repo,viewer).filter(r=>r.state===state&&selectRole(r,viewer,role));
      const connection={nodes:list.slice((page-1)*100,page*100),pageInfo:{hasNextPage:page*100<list.length,endCursor:page*100<list.length?'fixture-page-'+(page+1):null}};
      return json(res,200,{data:search?{search:connection}:{repository:{pullRequests:connection}}});
    }
    return error(res,404,'Unsupported synthetic route');
  };
  const server=tls?https.createServer(tls,handler):http.createServer(handler);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return {port:server.address().port,journal:()=>journal.map(row=>({...row})),close:()=>new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))};
}
