// Read-only kernel identity observer for disposable macOS native handoff.
#include <libproc.h>
#include <sys/proc_info.h>
#include <stdint.h>
#include <string.h>
#include <unistd.h>
static inline int ge_handoff_identity(pid_t pid,const char *expected,uint64_t *sec,uint64_t *usec,uint32_t *parent,uint32_t *uid,uint32_t *euid){
    if(pid<=1||!expected||expected[0]!='/')return 0;
    struct proc_bsdinfo a,b; memset(&a,0,sizeof(a));memset(&b,0,sizeof(b));
    if(proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&a,sizeof(a))!=sizeof(a)||a.pbi_pid!=(uint32_t)pid||a.pbi_uid!=geteuid()||a.pbi_ruid!=getuid()||a.pbi_ppid<=1||!a.pbi_start_tvsec||a.pbi_start_tvusec>=1000000)return 0;
    char p[PROC_PIDPATHINFO_MAXSIZE];memset(p,0xff,sizeof(p));
    int n=proc_pidpath(pid,p,sizeof(p));
    if(n<=0||(size_t)n>=sizeof(p)||p[n]!='\0'||memchr(p,'\0',(size_t)n)||strcmp(p,expected))return 0;
    if(proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&b,sizeof(b))!=sizeof(b)||a.pbi_pid!=b.pbi_pid||a.pbi_ppid!=b.pbi_ppid||a.pbi_uid!=b.pbi_uid||a.pbi_ruid!=b.pbi_ruid||a.pbi_start_tvsec!=b.pbi_start_tvsec||a.pbi_start_tvusec!=b.pbi_start_tvusec)return 0;
    *sec=a.pbi_start_tvsec;*usec=a.pbi_start_tvusec;*parent=a.pbi_ppid;*uid=a.pbi_ruid;*euid=a.pbi_uid;return 1;
}
