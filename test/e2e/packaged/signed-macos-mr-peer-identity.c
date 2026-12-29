// Test-only external peer identity; no product code or credential material.
#include <libproc.h>
#include <sys/proc_info.h>
#include <stdint.h>
#include <unistd.h>
#include <string.h>
__attribute__((visibility("default")))
int ge_mr_identity(int32_t pid,uint64_t *sec,uint64_t *usec,uint32_t *parent,uint32_t *uid,uint32_t *euid,char *path,uint32_t cap){
    struct proc_bsdinfo a,b;
    memset(&a,0,sizeof(a));memset(&b,0,sizeof(b));
    if(pid<=1 || cap!=PROC_PIDPATHINFO_MAXSIZE || proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&a,sizeof(a))!=(int)sizeof(a) ||
       a.pbi_pid!=(uint32_t)pid || a.pbi_ppid<=1 || a.pbi_uid!=geteuid() || a.pbi_ruid!=getuid() || !a.pbi_start_tvsec || a.pbi_start_tvusec>=1000000) return 0;
    memset(path,0xff,cap);int n=proc_pidpath(pid,path,cap);
    if(n<=0 || (uint32_t)n>=cap || path[n]!='\0' || memchr(path,'\0',n)!=NULL || proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&b,sizeof(b))!=(int)sizeof(b) ||
       a.pbi_pid!=b.pbi_pid || a.pbi_ppid!=b.pbi_ppid || a.pbi_uid!=b.pbi_uid || a.pbi_ruid!=b.pbi_ruid || a.pbi_start_tvsec!=b.pbi_start_tvsec || a.pbi_start_tvusec!=b.pbi_start_tvusec) return 0;
    *sec=a.pbi_start_tvsec;*usec=a.pbi_start_tvusec;*parent=a.pbi_ppid;*uid=a.pbi_ruid;*euid=a.pbi_uid;return 1;
}
