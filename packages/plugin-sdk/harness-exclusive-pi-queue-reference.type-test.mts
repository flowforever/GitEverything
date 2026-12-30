import {createExclusivePiQueueReference,type ExclusivePiProof,type ExclusivePiGrant,type ExclusivePiQueuedReceipt} from "./harness-exclusive-pi-queue-reference.mjs";
declare const proof:ExclusivePiProof;
declare const grant:ExclusivePiGrant;
const ledger=createExclusivePiQueueReference(proof,grant,()=>1);
const writer=ledger.claimWriter(proof.channel);
const packet:string|null=writer.take();
const request=ledger.request({grantId:grant.grantId,channel:proof.channel,requestId:"r",approvalId:"approval",capability:"steerActiveRun",draftText:"fixed"});
const ack:ExclusivePiQueuedReceipt|null=ledger.observe(proof.channel,{type:"response",id:"r",command:"steer",success:true,data:{disposition:"queued"}});
if(ack){const terminal:false=ack.terminal;void terminal;}
const observed=ledger.readOwnedQueue({grantId:grant.grantId,channel:proof.channel,requestId:"query"});
const destructive:false=observed.clearAuthorized;
void packet;void request;void destructive;
// @ts-expect-error - no mutable/raw draft text in any receipt.
request.draftText;
// @ts-expect-error - raw provider abort is not an authorized observation.
ledger.observe(proof.channel,{type:"response",id:"r",command:"abort",success:true,data:{disposition:"queued"}});
// @ts-expect-error - no generic writer API exists.
writer.write("arbitrary");
// @ts-expect-error - a Pi grant cannot declare atomic clear.
const impossible:ExclusivePiGrant={...grant,capabilities:["clearQueue"]};
void impossible;
