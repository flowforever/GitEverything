// Standalone measurement tool, not linked to or injected into the application.
#include <libproc.h>
#include <sys/proc_info.h>
#include <sys/resource.h>
#include <stdio.h>
#include <unistd.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
  int n=proc_listallpids(NULL,0);
  if(n<=0||n>100000)return 2;
  int cap=n+1024;
  pid_t *p=calloc((size_t)cap,sizeof(pid_t)); if(!p)return 2;
  int count=proc_listallpids(p,cap*sizeof(pid_t));
  if(count<0||count>=cap)return 2;
  for(int i=0;i<count;i++){
    if(p[i]<2)continue;
    struct proc_bsdinfo b={0}, after={0};
    if(proc_pidinfo(p[i],PROC_PIDTBSDINFO,0,&b,sizeof(b))!=sizeof(b))continue;
    char path[PROC_PIDPATHINFO_MAXSIZE]={0};
    if(proc_pidpath(p[i],path,sizeof(path))<=0)path[0]=0;
    struct rusage_info_v4 ru={0};
    int ok=proc_pid_rusage(p[i],RUSAGE_INFO_V4,(rusage_info_t*)&ru)==0;
    if(proc_pidinfo(p[i],PROC_PIDTBSDINFO,0,&after,sizeof(after))!=sizeof(after) ||
       b.pbi_start_tvsec!=after.pbi_start_tvsec||b.pbi_start_tvusec!=after.pbi_start_tvusec)continue;
    // Only executable classification (not command arguments or arbitrary paths).
    int webkit=strstr(path,"/System/Library/")!=NULL && strstr(path,"com.apple.WebKit.")!=NULL;
    printf("%d\t%u\t%llu\t%llu\t%d\t%d\t%llu\t%llu\t%llu\n",p[i],b.pbi_ppid,
      (unsigned long long)b.pbi_start_tvsec,(unsigned long long)b.pbi_start_tvusec,webkit,ok,
      (unsigned long long)ru.ri_phys_footprint,(unsigned long long)ru.ri_user_time,(unsigned long long)ru.ri_system_time);
  }
  free(p);return 0;
}
