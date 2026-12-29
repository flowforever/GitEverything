/* Transport correlation only, never installed identity, owner consent or a
 * confinement proof. Native helper provides entropy and monotonic time. */
#ifndef GE_WORKER_XPC_SESSION_GATE_H
#define GE_WORKER_XPC_SESSION_GATE_H
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

#define GE_XPC_NONCE_BYTES 16u
#define GE_XPC_CHALLENGE_BYTES 32u
#define GE_XPC_LIFETIME_NS UINT64_C(10000000000)

typedef enum { GE_XPC_NEW=0, GE_XPC_READY, GE_XPC_RUNNING, GE_XPC_RETIRED } ge_xpc_phase;
typedef struct {
    ge_xpc_phase phase;
    uint64_t started;
    uint64_t deadline;
    uint64_t last;
    uint8_t nonce[GE_XPC_NONCE_BYTES];
    uint8_t challenge[GE_XPC_CHALLENGE_BYTES];
} ge_xpc_gate;

static inline bool ge_xpc_nonzero(const uint8_t *bytes,size_t length) {
    uint8_t x=0;
    if(!bytes)return false;
    for(size_t i=0;i<length;i++)x|=bytes[i];
    return x!=0;
}
static inline bool ge_xpc_equal(const uint8_t *a,const uint8_t *b,size_t length) {
    uint8_t x=0;
    if(!a||!b)return false;
    for(size_t i=0;i<length;i++)x|=a[i]^b[i];
    return x==0;
}
static inline bool ge_xpc_current(uint64_t started,uint64_t deadline,uint64_t now) {
    return started!=0&&deadline>started&&deadline-started==GE_XPC_LIFETIME_NS&&
        now>=started&&now<deadline;
}
static inline bool ge_xpc_lease(const ge_xpc_gate *gate,uint64_t now) {
    return gate&&(gate->phase==GE_XPC_NEW||gate->phase==GE_XPC_READY||gate->phase==GE_XPC_RUNNING)&&
        now>=gate->last&&ge_xpc_current(gate->started,gate->deadline,now);
}
static inline bool ge_xpc_retire(ge_xpc_gate *gate) {
    if(gate)gate->phase=GE_XPC_RETIRED;
    return false;
}
static inline bool ge_xpc_init(ge_xpc_gate *gate,uint64_t now,const uint8_t *challenge,size_t length) {
    /* The initialized state is never reinitialized or resumed. */
    if(!gate||gate->phase!=GE_XPC_NEW||gate->started!=0||now==0||
        now>UINT64_MAX-GE_XPC_LIFETIME_NS||length!=GE_XPC_CHALLENGE_BYTES||
        !ge_xpc_nonzero(challenge,length))return ge_xpc_retire(gate);
    gate->started=now;
    gate->last=now;
    gate->deadline=now+GE_XPC_LIFETIME_NS;
    memcpy(gate->challenge,challenge,GE_XPC_CHALLENGE_BYTES);
    return true;
}
static inline bool ge_xpc_hello(ge_xpc_gate *gate,uint64_t now,const uint8_t *nonce,size_t length) {
    if(!gate||gate->phase!=GE_XPC_NEW||!ge_xpc_lease(gate,now)||
        length!=GE_XPC_NONCE_BYTES||!ge_xpc_nonzero(nonce,length))return ge_xpc_retire(gate);
    memcpy(gate->nonce,nonce,GE_XPC_NONCE_BYTES);
    gate->last=now;
    gate->phase=GE_XPC_READY;
    return true;
}
static inline bool ge_xpc_run(ge_xpc_gate *gate,uint64_t now,const uint8_t *nonce,size_t nonce_length,
                             const uint8_t *challenge,size_t challenge_length) {
    if(!gate||gate->phase!=GE_XPC_READY||!ge_xpc_lease(gate,now)||
        nonce_length!=GE_XPC_NONCE_BYTES||challenge_length!=GE_XPC_CHALLENGE_BYTES||
        !ge_xpc_equal(nonce,gate->nonce,GE_XPC_NONCE_BYTES)||
        !ge_xpc_equal(challenge,gate->challenge,GE_XPC_CHALLENGE_BYTES))return ge_xpc_retire(gate);
    gate->last=now;
    gate->phase=GE_XPC_RUNNING;
    return true;
}
#endif
