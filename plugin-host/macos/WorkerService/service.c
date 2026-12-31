/* Private separately sandboxed XPC Worker. No provider, shell, path,
 * credential or host API. This helper must be independently signed with the
 * fixed minimal entitlements and a real host Team ID. The default build
 * intentionally refuses every connection; never an ad-hoc production grant.
 */
#include <CoreFoundation/CoreFoundation.h>
#include <Security/SecCode.h>
#include <Security/SecRequirement.h>
#include <Security/SecRandom.h>
#include <dispatch/dispatch.h>
#include <xpc/xpc.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <time.h>
#include "session_gate.h"
#ifndef GE_WORKER_TEAM_ID
#define GE_WORKER_TEAM_ID ""
#endif
#define MAX_REQUEST (8u+16u+16u+32u+32u+4u+4u+1024u*1024u+64u*1024u)
#define MAX_RESPONSE (8u+16u+16u+32u+32u+1u+4u+64u*1024u)
extern size_t ge_worker_xpc_execute(const uint8_t *,size_t,uint8_t *,size_t);
static atomic_bool accepted=ATOMIC_VAR_INIT(false);
static bool valid_team(void) {
    const char *s=GE_WORKER_TEAM_ID;
    if(strlen(s)!=10u)return false;
    for(size_t i=0;i<10u;i++)if(!((s[i]>='A'&&s[i]<='Z')||(s[i]>='0'&&s[i]<='9')))return false;
    return true;
}
static bool actual_host(xpc_object_t message) {
    if(!valid_team()||xpc_get_type(message)!=XPC_TYPE_DICTIONARY)return false;
    // Public API binds the actual message sender's audit token. Neither a
    // dictionary PID nor a prior connection-origin claim authorizes this call.
    SecCodeRef code=NULL;
    if(SecCodeCreateWithXPCMessage(message,0,&code)!=errSecSuccess||!code)return false;
    CFStringRef text=CFStringCreateWithFormat(kCFAllocatorDefault,NULL,
        CFSTR("anchor apple generic and identifier \"io.github.flowforever.gitdesktop\" and certificate leaf[subject.OU] = \"%s\""),GE_WORKER_TEAM_ID);
    SecRequirementRef requirement=NULL;bool okay=false;
    if(text&&SecRequirementCreateWithString(text,0,&requirement)==errSecSuccess&&requirement)
        okay=SecCodeCheckValidity(code,kSecCSConsiderExpiration|kSecCSEnforceRevocationChecks,requirement)==errSecSuccess;
    if(requirement)CFRelease(requirement);if(text)CFRelease(text);CFRelease(code);
    return okay;
}
// The signed exact installed release receipt and independently current
// native owner intent verifier are not yet provisioned inside this helper.
// A matching Team ID or source version alone is NOT operation authority.
// Keep the real dispatch boundary closed: no build flag or environment
// variable may turn this into a production grant.
static bool authorized_owner_frame(xpc_object_t message,const uint8_t *frame,size_t size,
                                   const ge_xpc_gate *transport) {
    // A future independent signed owner envelope MUST bind both nonces and
    // the exact bounded frame, current installation/release/target and owner.
    // Transport correlation and actual host code identity do not provide it.
    (void)message;(void)frame;(void)size;(void)transport;
    return false;
}
static uint64_t monotonic_ns(void) {
    return clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
}
static void connection(xpc_connection_t peer) {
    // Exactly one connection and one run for this disposable helper. No
    // connection reuse, persistent app credentials or provider session.
    if(!valid_team()||atomic_exchange_explicit(&accepted,true,memory_order_acq_rel)){
        xpc_connection_cancel(peer);return;
    }
    xpc_retain(peer); // exact sole connection retained through bounded lifetime
    ge_xpc_gate *state=calloc(1,sizeof(*state));if(!state)_exit(125);
    uint8_t challenge[GE_XPC_CHALLENGE_BYTES];
    if(SecRandomCopyBytes(kSecRandomDefault,sizeof(challenge),challenge)!=errSecSuccess||
       !ge_xpc_init(state,monotonic_ns(),challenge,sizeof(challenge)))_exit(125);
    dispatch_queue_t events=dispatch_queue_create("ge.worker.xpc.events",DISPATCH_QUEUE_SERIAL);
    if(!events)_exit(125);
    xpc_connection_set_target_queue(peer,events);
    // Hard outer watchdog covers authentication, queueing, compilation and
    // execution. It is independent of Wasmtime fuel/epoch and event queue.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,10LL*NSEC_PER_SEC),
        dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{_exit(124);});
    xpc_connection_set_event_handler(peer,^(xpc_object_t message){
        if(xpc_get_type(message)==XPC_TYPE_ERROR){
            // Trusted helper exits on host disconnect/interruption even while
            // the separate compute queue is executing. This is not a kernel
            // process-tree cleanup claim; no descendant is requested.
            _exit(125);
        }
        if(xpc_get_type(message)!=XPC_TYPE_DICTIONARY||!actual_host(message))_exit(125);
        const char *kind=xpc_dictionary_get_string(message,"kind");size_t nonce_len=0;
        const uint8_t *nonce=xpc_dictionary_get_data(message,"nonce",&nonce_len);
        if(!kind||!nonce||nonce_len!=GE_XPC_NONCE_BYTES)_exit(125);
        if(state->phase==GE_XPC_NEW){
            if(strcmp(kind,"hello")!=0||xpc_dictionary_get_count(message)!=2u||
               !ge_xpc_hello(state,monotonic_ns(),nonce,nonce_len))_exit(125);
            xpc_object_t reply=xpc_dictionary_create_reply(message);if(!reply)_exit(125);
            xpc_dictionary_set_string(reply,"kind","ready");
            xpc_dictionary_set_data(reply,"nonce",state->nonce,sizeof(state->nonce));
            xpc_dictionary_set_data(reply,"challenge",state->challenge,sizeof(state->challenge));
            if(!ge_xpc_lease(state,monotonic_ns()))_exit(124);
            xpc_connection_send_message(peer,reply);xpc_release(reply);return;
        }
        size_t challenge_len=0;
        const uint8_t *echo=xpc_dictionary_get_data(message,"challenge",&challenge_len);
        if(strcmp(kind,"run")!=0||xpc_dictionary_get_count(message)!=4u||
           !ge_xpc_run(state,monotonic_ns(),nonce,nonce_len,echo,challenge_len))_exit(125);
        size_t size=0;const uint8_t *frame=xpc_dictionary_get_data(message,"frame",&size);
        if(!frame||size==0||size>MAX_REQUEST||!authorized_owner_frame(message,frame,size,state))_exit(125);
        if(!ge_xpc_lease(state,monotonic_ns()))_exit(124);
        uint8_t *owned=malloc(size);if(!owned)_exit(125);memcpy(owned,frame,size);
        xpc_object_t reply=xpc_dictionary_create_reply(message);if(!reply){free(owned);_exit(125);}
        // Event queue owns mutable phase. The compute block captures a
        // by-value immutable transport snapshot, never event-borrowed bytes.
        const ge_xpc_gate run=*state;
        // The reply object and fixed bounded data are owned before asynchronous
        // computation; no event-borrowed pointer crosses the callback.
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
            if(!ge_xpc_lease(&run,monotonic_ns()))_exit(124);
            uint8_t *out=malloc(MAX_RESPONSE);if(!out){free(owned);xpc_release(reply);_exit(125);}
            size_t n=ge_worker_xpc_execute(owned,size,out,MAX_RESPONSE);free(owned);
            if(n==0||n>MAX_RESPONSE){free(out);xpc_release(reply);_exit(125);}
            if(!ge_xpc_lease(&run,monotonic_ns()))_exit(124);
            xpc_dictionary_set_string(reply,"kind","result");
            xpc_dictionary_set_data(reply,"nonce",run.nonce,sizeof(run.nonce));
            xpc_dictionary_set_data(reply,"challenge",run.challenge,sizeof(run.challenge));
            xpc_dictionary_set_data(reply,"frame",out,n);free(out);
            if(!ge_xpc_lease(&run,monotonic_ns()))_exit(124);
            xpc_connection_send_message(peer,reply);xpc_release(reply);
            // Flush the one response then exit; never accept another operation.
            xpc_connection_send_barrier(peer,^{_exit(0);});
        });
    });
    xpc_connection_resume(peer);
}
int main(void) {
    if(!valid_team())return 125;
    xpc_main(connection);
    return 125;
}
