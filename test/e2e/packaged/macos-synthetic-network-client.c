/* Disposable native synthetic TCP client, no app/provider/external target. */
#define _DARWIN_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

static int fail(const char *fixed,int code){
    if(code<0||code>65535)code=0;
    printf("{\"stage\":\"failure\",\"category\":\"%s\",\"errno\":%d}\n",fixed,code);
    fflush(stdout);return 1;
}
static int same_env(const char *name,const char *exact){
    const char *value=getenv(name);return value&&strcmp(value,exact)==0;
}
static int hexval(char c){
    return c>='0'&&c<='9'?c-'0':c>='a'&&c<='f'?c-'a'+10:-1;
}
static int valid_root(const char *root,const char *temp,const char *image){
    char canon[PATH_MAX],parent[PATH_MAX],expected[PATH_MAX];
    struct stat st;
    if(!root||!temp||!image||!realpath(root,canon)||strcmp(canon,root)||!realpath(temp,parent))return 0;
    size_t n=strlen(parent);const char *suffix="/ge-mac-network-";
    if(strncmp(root,parent,n)||strncmp(root+n,suffix,strlen(suffix))||strlen(root+n+strlen(suffix))!=32)return 0;
    for(const char *p=root+n+strlen(suffix);*p;p++)if(hexval(*p)<0)return 0;
    if(lstat(root,&st)||!S_ISDIR(st.st_mode)||st.st_uid!=geteuid()||(st.st_mode&0777)!=0700)return 0;
    int k=snprintf(expected,sizeof(expected),"%s/client",root);
    if(k<1||(size_t)k>=sizeof(expected)||strcmp(image,expected)||!realpath(image,canon)||strcmp(canon,image))return 0;
    return !lstat(image,&st)&&S_ISREG(st.st_mode)&&st.st_nlink==1&&st.st_uid==geteuid()&&(st.st_mode&0777)==0700;
}
static int private_ip(uint32_t host){
    return (host>>24)==10||(host>>20)==0xac1||(host>>16)==0xc0a8;
}
static int result(int connected,int code){
    if(code<0||code>65535)return fail("connect",0);
    printf("{\"stage\":\"result\",\"connected\":%s,\"errno\":%d}\n",connected?"true":"false",code);
    fflush(stdout);return 0;
}
int main(int argc,char **argv){
#ifndef __APPLE__
    (void)argc;(void)argv;return fail("scope",0);
#else
    if(!same_env("GITHUB_ACTIONS","true")||!same_env("RUNNER_ENVIRONMENT","github-hosted")||
       !same_env("RUNNER_OS","macOS")||!same_env("GITHUB_REPOSITORY","flowforever/GitEverything")||
       !same_env("GITHUB_REPOSITORY_ID","1460836179")||!same_env("GITHUB_EVENT_NAME","workflow_dispatch")||
       !same_env("GITHUB_REF","refs/heads/test/e2e-macos-sandbox-synthetic-diagnostic")||
       !same_env("GE_MAC_SYNTHETIC_NETWORK_ONLY","1"))return fail("scope",0);
    if(!valid_root(getenv("GE_MAC_SYNTHETIC_ROOT"),getenv("RUNNER_TEMP"),argv[0]))return fail("root",0);
    char parent[32];(void)snprintf(parent,sizeof(parent),"%ld",(long)getppid());
    if(!same_env("GE_MAC_DIAGNOSTIC_PARENT",parent))return fail("parent",0);
    if(argc!=5||strcmp(argv[1],"--child")||strlen(argv[4])!=64)return fail("args",0);
    unsigned char token[32];for(size_t i=0;i<32;i++){
        int hi=hexval(argv[4][i*2]),lo=hexval(argv[4][i*2+1]);if(hi<0||lo<0)return fail("args",0);
        token[i]=(unsigned char)((hi<<4)|lo);
    }
    struct sockaddr_in target;memset(&target,0,sizeof(target));target.sin_family=AF_INET;
#if defined(__APPLE__) && defined(__MACH__)
    target.sin_len=sizeof(target);
#endif
    char *end=NULL;long port=strtol(argv[3],&end,10);
    if(!end||*end||port<1024||port>65535||inet_pton(AF_INET,argv[2],&target.sin_addr)!=1)return fail("endpoint",0);
    char canonical[INET_ADDRSTRLEN];if(!inet_ntop(AF_INET,&target.sin_addr,canonical,sizeof(canonical))||strcmp(canonical,argv[2]))return fail("endpoint",0);
    uint32_t host=ntohl(target.sin_addr.s_addr);
    if(strcmp(argv[2],"127.0.0.1")&&(!same_env("GE_MAC_DIAGNOSTIC_LOCAL_HOST",argv[2])||!private_ip(host)))return fail("endpoint",0);
    target.sin_port=htons((uint16_t)port);
    if(signal(SIGPIPE,SIG_IGN)==SIG_ERR)return fail("ready",errno);
    printf("{\"stage\":\"ready\",\"pid\":%ld,\"parent\":%ld}\n",(long)getpid(),(long)getppid());fflush(stdout);
    char go[5]={0};if(!fgets(go,sizeof(go),stdin)||strcmp(go,"go\n"))return fail("ready",0);
    int fd=socket(AF_INET,SOCK_STREAM,0);if(fd<0)return result(0,errno);
    if(fcntl(fd,F_SETFL,O_NONBLOCK)<0){int e=errno;close(fd);return fail("connect",e);}
    int ret=connect(fd,(struct sockaddr *)&target,sizeof(target));int e=ret==0?0:errno;
    if(e==EINPROGRESS||e==EWOULDBLOCK){
        if(fd>=FD_SETSIZE){close(fd);return fail("connect",0);}
        fd_set set;FD_ZERO(&set);FD_SET(fd,&set);struct timeval tv={3,0};
        int n=select(fd+1,NULL,&set,NULL,&tv);
        if(n>0){socklen_t len=sizeof(e);if(getsockopt(fd,SOL_SOCKET,SO_ERROR,&e,&len)!=0)e=errno;}
        else e=n==0?ETIMEDOUT:errno;
    }
    if(e){close(fd);return result(0,e);}
    if(fcntl(fd,F_SETFL,0)<0){e=errno;close(fd);return fail("challenge",e);}
    struct timeval timeout={3,0};
    if(setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&timeout,sizeof(timeout))||setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,sizeof(timeout))){e=errno;close(fd);return fail("challenge",e);}
    size_t sent=0;while(sent<sizeof(token)){
        ssize_t n=send(fd,token+sent,sizeof(token)-sent,0);if(n<=0){e=errno;close(fd);return fail("challenge",e);}sent+=(size_t)n;
    }
    unsigned char reply=0;if(recv(fd,&reply,1,0)!=1||reply!='K'){e=errno;close(fd);return fail("challenge",e);}
    close(fd);return result(1,0);
#endif
}
