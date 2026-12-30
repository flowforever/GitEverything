/* Actual portable C transport-state tests only. No XPC call, signer, provider,
 * package, native authority or executable Component. */
#include "session_gate.h"
#include <assert.h>
#include <stdio.h>

static const uint8_t host[GE_XPC_NONCE_BYTES]={1};
static const uint8_t other_host[GE_XPC_NONCE_BYTES]={2};
static const uint8_t entropy[GE_XPC_CHALLENGE_BYTES]={3};
static const uint8_t other_entropy[GE_XPC_CHALLENGE_BYTES]={4};
static const uint8_t zero[GE_XPC_CHALLENGE_BYTES]={0};
static const uint64_t start=100;

static ge_xpc_gate init(void) {
    ge_xpc_gate g={0};
    assert(ge_xpc_init(&g,start,entropy,sizeof(entropy)));
    return g;
}
static ge_xpc_gate ready(void) {
    ge_xpc_gate g=init();
    assert(ge_xpc_hello(&g,start+1,host,sizeof(host)));
    return g;
}

int main(void) {
    // Exact one hello followed by one run, and immutable result bound to the
    // same private transport identities while the monotonic lease is live.
    ge_xpc_gate g=ready();
    assert(g.phase==GE_XPC_READY);
    assert(ge_xpc_equal(g.nonce,host,sizeof(host)));
    assert(ge_xpc_equal(g.challenge,entropy,sizeof(entropy)));
    assert(ge_xpc_run(&g,start+2,host,sizeof(host),entropy,sizeof(entropy)));
    assert(g.phase==GE_XPC_RUNNING&&ge_xpc_lease(&g,g.deadline-1));
    assert(!ge_xpc_lease(&g,g.deadline)&&!ge_xpc_lease(&g,g.last-1));
    assert(!ge_xpc_run(&g,start+3,host,sizeof(host),entropy,sizeof(entropy)));
    assert(g.phase==GE_XPC_RETIRED);
    assert(!ge_xpc_lease(&g,start+3));
    assert(!ge_xpc_init(&g,start,entropy,sizeof(entropy)));
    assert(!ge_xpc_hello(&g,start+3,host,sizeof(host)));

    // Prior-session challenge replay, host nonce substitution, incorrect
    // widths including maximum-sized inputs, absent and zero entropy.
    g=ready();assert(!ge_xpc_run(&g,start+2,host,sizeof(host),other_entropy,sizeof(other_entropy)));
    g=ready();assert(!ge_xpc_run(&g,start+2,other_host,sizeof(other_host),entropy,sizeof(entropy)));
    g=ready();assert(!ge_xpc_run(&g,start+2,host,sizeof(host)-1,entropy,sizeof(entropy)));
    g=ready();assert(!ge_xpc_run(&g,start+2,host,sizeof(host),entropy,SIZE_MAX));
    g=ready();assert(!ge_xpc_run(&g,start+2,host,sizeof(host),NULL,sizeof(entropy)));
    g=init();assert(!ge_xpc_hello(&g,start+1,zero,sizeof(host)));
    g=init();assert(!ge_xpc_hello(&g,start+1,host,SIZE_MAX));
    g=init();assert(!ge_xpc_hello(&g,start+1,NULL,sizeof(host)));
    g=(ge_xpc_gate){0};assert(!ge_xpc_init(&g,start,zero,sizeof(zero)));
    g=(ge_xpc_gate){0};assert(!ge_xpc_init(&g,start,NULL,sizeof(entropy)));

    // No run before hello, duplicate hello, repeated entropy initialization,
    // arithmetic overflow, exact boundary expiration and monotonic rollback.
    g=init();assert(!ge_xpc_run(&g,start+1,host,sizeof(host),entropy,sizeof(entropy)));
    g=ready();assert(!ge_xpc_hello(&g,start+2,host,sizeof(host)));
    g=init();assert(!ge_xpc_init(&g,start,entropy,sizeof(entropy)));
    g=(ge_xpc_gate){0};assert(!ge_xpc_init(&g,UINT64_MAX,entropy,sizeof(entropy)));
    g=(ge_xpc_gate){0};assert(!ge_xpc_init(&g,0,entropy,sizeof(entropy)));
    g=init();assert(!ge_xpc_hello(&g,g.deadline,host,sizeof(host)));
    g=ready();assert(!ge_xpc_run(&g,g.deadline,host,sizeof(host),entropy,sizeof(entropy)));
    g=ready();assert(!ge_xpc_run(&g,start,host,sizeof(host),entropy,sizeof(entropy)));
    g=init();assert(!ge_xpc_hello(&g,start-1,host,sizeof(host)));
    g=ready();assert(!ge_xpc_retire(&g));
    assert(!ge_xpc_lease(&g,start+2));
    g=ready();g.phase=(ge_xpc_phase)99;
    assert(!ge_xpc_lease(&g,start+2));
    assert(!ge_xpc_run(&g,start+2,host,sizeof(host),entropy,sizeof(entropy)));
    assert(!ge_xpc_run(&g,start+2,host,sizeof(host),entropy,sizeof(entropy)));
    puts("worker XPC transport session gate: exact one-shot and denial checks passed (no authority)");
    return 0;
}
