export function makeTemplate(id, template) {
  const publisher=id.split(".")[0];
  const common={schemaVersion:1,id,displayName:template==="review-skill"?"Review Skill Pack":template==="mywork-dashboard"?"My Work Dashboard":template==="structured-dashboard"?"Structured Dashboard":"Repo Dashboard",publisher,version:"1.0.0",engines:{gitEverything:">=0.14.0 <1.0.0",pluginApi:"^1.0.0"},runtime:{kind:"declarative"},activationEvents:[],permissions:[]};
  if(template==="review-skill")return {...common,contributes:{reviewProfiles:[{id:"code-review",title:"Code review",description:"Draft a review prompt for the selected MR.",prompt:"Review the selected immutable MR comparison. Identify correctness risks, regressions and missing tests. For each issue, provide severity, evidence, exact file and line when verified, and a concrete recommendation. Report coverage gaps separately. Do not edit files or publish comments."}],views:[]}};
  if(template==="repo-dashboard")return {...common,contributes:{reviewProfiles:[],views:[{id:"repo-dashboard",title:"Repo Dashboard",location:"repo.tab",kind:"dashboard",description:"Static example of host-owned dashboard data.",sections:[{title:"Project guide",items:[{label:"Review policy",value:"Read-only review; publish only after confirmation"},{label:"Git workflow",value:"Inspect changes before staging or committing"}]},{title:"Runtime status",items:[{label:"Branch, Worktree and CI",value:"Live data unavailable in the declarative preview"}]}]}]}};
  if(template==="mywork-dashboard")return {...common,contributes:{reviewProfiles:[],views:[{id:"mywork-dashboard",title:"My Work Guide",location:"myWork.queue",kind:"dashboard",description:"Static guidance beside the existing work queues.",sections:[{title:"Review checklist",items:[{label:"Before review",value:"Confirm the exact comparison and review scope"},{label:"Before publishing",value:"Recheck findings and confirm publication explicitly"}]},{title:"Data access",items:[{label:"Work queues and accounts",value:"No live data access in this declarative dashboard"}]}]}]}};
  if(template==="structured-dashboard")return {...common,contributes:{reviewProfiles:[],views:[
    {id:"repo-guide",title:"Structured Repo Guide",location:"repo.tab",kind:"structured",nodes:[
      {id:"steps",type:"table",label:"Review steps",columns:[{id:"step",label:"Step"},{id:"status",label:"Status"}],rows:[{id:"prepare",cells:["Prepare comparison","Example pending"]},{id:"inspect",cells:["Inspect changes","Example ready"]}]},
      {id:"example-progress",type:"progress",label:"Example progress",value:50},
      {id:"history",type:"button",label:"Open repository History",commandId:"repo.history",enabled:true},
      {id:"disabled",type:"button",label:"Open Worktrees (disabled example)",commandId:"repo.worktrees",enabled:false}
    ]},
    {id:"work-guide",title:"Structured My Work Guide",location:"myWork.queue",kind:"structured",nodes:[
      {id:"steps",type:"table",label:"Work guide",columns:[{id:"task",label:"Task"}],rows:[{id:"review",cells:["Review assigned changes"]}]},
      {id:"mentioned",type:"button",label:"Open Mentioned Me",commandId:"myWork.mentioned",enabled:true}
    ]}
  ]}};
  throw new Error("invalid-template");
}
