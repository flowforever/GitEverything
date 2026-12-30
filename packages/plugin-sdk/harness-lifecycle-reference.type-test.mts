// Type-only compile fixture: no runtime invocation or authority.
import {createHarnessLifecycleReference,type LifecycleBinding,type LifecycleHostGrant,type LifecycleReceipt} from "./harness-lifecycle-reference.mjs";
declare const binding: LifecycleBinding;
declare const grant: LifecycleHostGrant;
const ledger=createHarnessLifecycleReference(grant,()=>1);
const request=ledger.request({grantId:grant.grantId,binding,requestId:"read",operation:"readQueue",input:{queueRevision:7}});
const receipt:Readonly<LifecycleReceipt>=ledger.acceptHostObservation({grantId:grant.grantId,binding,requestId:"read",operation:"readQueue",result:{revision:7,entries:[]}});
if(receipt.operation==="cancelRun"){
 const notTerminal:false=receipt.result.terminal;
 void notTerminal;
}
const candidate=ledger.acceptHostSettlement({grantId:grant.grantId,binding,requestId:"cancel",outcome:"cancelled"});
const unpublished:false=candidate.terminalPublished;
const terminal=ledger.confirmHostIdle({grantId:grant.grantId,binding,requestId:"cancel",observedBinding:{...binding,runId:null},queueRevision:8,queueEmpty:true});
void terminal;void request;void unpublished;
// @ts-expect-error - generic v1 receipt cannot carry lifecycle clear authority.
ledger.acceptHostObservation({type:"receipt",grantId:grant.grantId,binding,requestId:"clear",operation:"clearQueue",state:"handled"});
// @ts-expect-error - a raw draft string is not an owned immutable draft identity.
ledger.acceptHostObservation({grantId:grant.grantId,binding,requestId:"read",operation:"readQueue",result:{revision:7,entries:["raw text"]}});
// @ts-expect-error - acknowledgement must never assert terminal completion.
ledger.acceptHostObservation({grantId:grant.grantId,binding,requestId:"cancel",operation:"cancelRun",result:{acknowledged:true,terminal:true}});
// @ts-expect-error - final idle must prove empty queue.
ledger.confirmHostIdle({grantId:grant.grantId,binding,requestId:"cancel",observedBinding:binding,queueRevision:8,queueEmpty:false});
