/* Test-only helper: activate the single loopback device in the fresh network
 * namespace. No external interface, route or address configuration. */
#include <sys/socket.h>
#include <sys/ioctl.h>
#include <net/if.h>
#include <string.h>
#include <unistd.h>
#include <stdio.h>
int main(void) {
  int fd=socket(AF_INET,SOCK_DGRAM|SOCK_CLOEXEC,0);
  if(fd<0){perror("socket"); return 1;}
  struct ifreq ifr={0};
  memcpy(ifr.ifr_name,"lo",3);
  if(ioctl(fd,SIOCGIFFLAGS,&ifr)<0 || !(ifr.ifr_flags&IFF_LOOPBACK)){perror("loopback flags");close(fd);return 1;}
  ifr.ifr_flags |= IFF_UP;
  if(ioctl(fd,SIOCSIFFLAGS,&ifr)<0){perror("loopback up");close(fd);return 1;}
  close(fd); return 0;
}
