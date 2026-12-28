#define _GNU_SOURCE
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <sys/poll.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#ifndef SO_PEERPIDFD
#define SO_PEERPIDFD 77
#endif
/* Fixed synthetic companion; no provider, external network, secrets or commands. */
int main(int argc,char **argv) {
    if(argc!=4)return 2;
    const char *path=argv[1],*mode=argv[3];
    if(strlen(path)>=sizeof(((struct sockaddr_un*)0)->sun_path))return 3;
    int fd=socket(AF_UNIX,SOCK_SEQPACKET|SOCK_CLOEXEC,0);
    if(fd<0)return 4;
    struct sockaddr_un addr={.sun_family=AF_UNIX};strcpy(addr.sun_path,path);
    if(connect(fd,(struct sockaddr*)&addr,sizeof(addr)))return 5;
    struct ucred peer={0};socklen_t n=sizeof(peer);
    if(getsockopt(fd,SOL_SOCKET,SO_PEERCRED,&peer,&n)||n!=sizeof(peer)||peer.pid!=atoi(argv[2])||peer.uid!=getuid()||peer.gid!=getgid())return 6;
    int pfd=-1;n=sizeof(pfd);
    if(getsockopt(fd,SOL_SOCKET,SO_PEERPIDFD,&pfd,&n)||n!=sizeof(pfd)||pfd<0)return 7;
    struct pollfd guard={.fd=pfd,.events=POLLIN};if(poll(&guard,1,0)!=0)return 8;
    if(send(fd,"ready",5,MSG_NOSIGNAL)!=5)return 9;
    char msg[32];ssize_t r=recv(fd,msg,sizeof(msg),0);
    if(r!=4||memcmp(msg,"next",4))return 10;
    if(!strcmp(mode,"fork")){
        pid_t child=fork();if(child<0)return 11;
        if(child==0){int ok=send(fd,"foreign",7,MSG_NOSIGNAL)==7;_exit(ok?0:12);}
        int status;if(waitpid(child,&status,0)!=child||!WIFEXITED(status)||WEXITSTATUS(status))return 13;
    }else if(!strcmp(mode,"rights")){
        int sample=open("/dev/null",O_RDONLY|O_CLOEXEC);if(sample<0)return 14;
        char data[]="rights";struct iovec v={.iov_base=data,.iov_len=6};
        union{struct cmsghdr align;char bytes[CMSG_SPACE(sizeof(int))];} control={0};
        struct msghdr h={.msg_iov=&v,.msg_iovlen=1,.msg_control=control.bytes,.msg_controllen=sizeof(control.bytes)};
        struct cmsghdr *c=CMSG_FIRSTHDR(&h);c->cmsg_level=SOL_SOCKET;c->cmsg_type=SCM_RIGHTS;c->cmsg_len=CMSG_LEN(sizeof(int));
        memcpy(CMSG_DATA(c),&sample,sizeof(sample));ssize_t sent=sendmsg(fd,&h,MSG_NOSIGNAL);close(sample);if(sent!=6)return 15;
    }else if(!strcmp(mode,"oversize")){
        char large[9000];memset(large,'x',sizeof(large));if(send(fd,large,sizeof(large),MSG_NOSIGNAL)!=sizeof(large))return 16;
    }else if(!strcmp(mode,"exit")){close(pfd);close(fd);return 0;}
    else if(!strcmp(mode,"normal")){if(send(fd,"second",6,MSG_NOSIGNAL)!=6)return 17;}
    else return 18;
    /* Keep the original connected peer alive until host closes/acknowledges. */
    recv(fd,msg,sizeof(msg),0);close(pfd);close(fd);return 0;
}
