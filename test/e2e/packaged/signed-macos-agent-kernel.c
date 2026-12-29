/* External native kernel observer, no production code. Fixed synthetic CLI only. */
#include <libproc.h>
#include <sys/proc_info.h>
#include <sys/sysctl.h>
#include <sys/types.h>
#include <unistd.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
static int pidnum(const char *s){char *e=NULL;long n=strtol(s,&e,10);return (e&&!*e&&n>1&&n<=INT32_MAX)?(int)n:0;}
static int same(struct proc_bsdinfo *a,struct proc_bsdinfo *b){
 return a->pbi_pid==b->pbi_pid&&a->pbi_ppid==b->pbi_ppid&&a->pbi_pgid==b->pbi_pgid&&a->pbi_uid==b->pbi_uid&&a->pbi_ruid==b->pbi_ruid&&a->pbi_start_tvsec==b->pbi_start_tvsec&&a->pbi_start_tvusec==b->pbi_start_tvusec;
}
static int info(int p,int parent,struct proc_bsdinfo *x){
 memset(x,0,sizeof(*x));
 return proc_pidinfo(p,PROC_PIDTBSDINFO,0,x,sizeof(*x))==(int)sizeof(*x)&&x->pbi_pid==(uint32_t)p&&x->pbi_ppid==(uint32_t)parent&&x->pbi_pgid==(uint32_t)p&&x->pbi_uid==geteuid()&&x->pbi_ruid==getuid()&&x->pbi_start_tvsec>0&&x->pbi_start_tvusec<1000000;
}
struct info_assessment {int available,pid,parent,group,uid,start;};
static struct info_assessment assess_info(int p,int parent,struct proc_bsdinfo *x){
 struct info_assessment z={0};memset(x,0,sizeof(*x));
 z.available=proc_pidinfo(p,PROC_PIDTBSDINFO,0,x,sizeof(*x))==(int)sizeof(*x);
 if(z.available){
  z.pid=x->pbi_pid==(uint32_t)p;z.parent=x->pbi_ppid==(uint32_t)parent;
  z.group=x->pbi_pgid==(uint32_t)p;z.uid=x->pbi_uid==geteuid()&&x->pbi_ruid==getuid();
  z.start=x->pbi_start_tvsec>0&&x->pbi_start_tvusec<1000000;
 }
 return z;
}
static int all_info(struct info_assessment z){return z.available&&z.pid&&z.parent&&z.group&&z.uid&&z.start;}
static const char *jb(int value){return value?"true":"false";}
/* Only an already-owned child path may be queried. The alternate framework
   layout classification is diagnostic only, NEVER accepted as exact image. */
static const char *path_class(int pid,const char *expected,int framework){
 char path[PROC_PIDPATHINFO_MAXSIZE]={0};int n=proc_pidpath(pid,path,sizeof(path));
 if(n<=0||(size_t)n>=sizeof(path)||strlen(path)!=(size_t)n)return "unavailable";
 if(!strcmp(path,expected))return "exact";
 if(framework){
  const char *base=strrchr(expected,'/');
  if(base&&base-expected>=4&&!memcmp(base-4,"/bin",4)&&!strncmp(base+1,"python3",7)){
   const char *x=base+8;int simple=1;for(;*x;x++)if((*x<'0'||*x>'9')&&*x!='.')simple=0;
   size_t root=(size_t)(base-4-expected);
   const char *suffix="/Resources/Python.app/Contents/MacOS/Python";
   if(simple&&strlen(path)==root+strlen(suffix)&&!memcmp(path,expected,root)&&!strcmp(path+root,suffix))return "same-root-framework-layout";
  }
 }
 return "other";
}
static int path_is(int pid,const char *expected){
 char path[PROC_PIDPATHINFO_MAXSIZE]={0};int n=proc_pidpath(pid,path,sizeof(path));
 return n>0&&(size_t)n<sizeof(path)&&strlen(path)==(size_t)n&&!strcmp(path,expected);
}
int main(int argc,char **argv){
 if(argc!=8)return 2;
 int pid=pidnum(argv[1]),parent=pidnum(argv[2]),seq=(!strcmp(argv[7],"0")?0:!strcmp(argv[7],"1")?1:-1);
 if(!pid||!parent||pid==parent||seq<0)return 2;
 struct proc_bsdinfo a,b;
 struct info_assessment assessed=assess_info(pid,parent,&a);
 const char *childImage="not-checked",*parentImage="not-checked";
 if(assessed.available&&assessed.pid&&assessed.parent&&assessed.uid){
  childImage=path_class(pid,argv[3],1);parentImage=path_class(parent,argv[4],0);
 }
 if(!all_info(assessed)||strcmp(childImage,"exact")||strcmp(parentImage,"exact")){
  printf("{\"stage\":\"initial-kernel-identity\",\"info\":%s,\"pid\":%s,\"parentPid\":%s,\"pgid\":%s,\"uid\":%s,\"start\":%s,\"childImage\":\"%s\",\"parentImage\":\"%s\"}\n",
      jb(assessed.available),jb(assessed.pid),jb(assessed.parent),jb(assessed.group),jb(assessed.uid),jb(assessed.start),childImage,parentImage);
  return 3;
 }
 struct proc_vnodepathinfo v;
 memset(&v,0,sizeof(v));
 if(proc_pidinfo(pid,PROC_PIDVNODEPATHINFO,0,&v,sizeof(v))!=(int)sizeof(v)||!memchr(v.pvi_cdir.vip_path,0,sizeof(v.pvi_cdir.vip_path))||strcmp(v.pvi_cdir.vip_path,argv[6]))return 4;
 int m[3]={CTL_KERN,KERN_PROCARGS2,pid};size_t n=262144;char *buf=calloc(1,n);if(!buf)return 5;
 if(sysctl(m,3,buf,&n,NULL,0)||n<sizeof(int)||n>262144){free(buf);return 5;}
 int ac;memcpy(&ac,buf,sizeof(ac));char *p=buf+sizeof(ac),*end=buf+n,*z=memchr(p,0,end-p);
 if(!z){free(buf);return 5;}p=z+1;while(p<end&&!*p)p++;
 const char *expected[20]={argv[3],"-I",argv[5],"exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true"};
 int count=8;
 if(seq){expected[count++]="resume";expected[count++]="fixture-isolated-agent-thread";}
 expected[count++]="--skip-git-repo-check";expected[count++]="--json";expected[count++]="-c";expected[count++]="model_reasoning_effort=\"low\"";expected[count++]="-m";expected[count++]="fixture-model";expected[count++]="-";
 if(ac!=count){free(buf);return 6;}
 for(int i=0;i<count;i++){
  if(p>=end||!(z=memchr(p,0,end-p))||strcmp(p,expected[i])){free(buf);return 6;}p=z+1;
 }
 free(buf);
 memset(&v,0,sizeof(v));
 if(proc_pidinfo(pid,PROC_PIDVNODEPATHINFO,0,&v,sizeof(v))!=(int)sizeof(v)||!memchr(v.pvi_cdir.vip_path,0,sizeof(v.pvi_cdir.vip_path))||strcmp(v.pvi_cdir.vip_path,argv[6]))return 7;
 if(!info(pid,parent,&b)||!same(&a,&b)||!path_is(pid,argv[3])||!path_is(parent,argv[4]))return 7;
 printf("{\"pid\":%d,\"ppid\":%d,\"pgid\":%u,\"startSeconds\":\"%llu\",\"startMicroseconds\":\"%llu\",\"argvExact\":true,\"cwdExact\":true,\"executableExact\":true}\n",pid,parent,a.pbi_pgid,(unsigned long long)a.pbi_start_tvsec,(unsigned long long)a.pbi_start_tvusec);
 return 0;
}
