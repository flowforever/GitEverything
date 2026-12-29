import { workerInvocationContract,workerInvocationAvailabilityCommand,decodeWorkerInvocationAvailability,
  type WorkerInvocationAvailability } from "./worker-invocation.mjs";
const status: WorkerInvocationAvailability | undefined = decodeWorkerInvocationAvailability({});
if(status){
  const kind: "unavailable" = status.kind;
  void kind;
  // @ts-expect-error availability is never a grant or run ID
  void status.runId;
  // @ts-expect-error immutable bounded receipt
  status.maxInputBytes = 1;
}
const command: "preview_worker_invocation_availability" = workerInvocationAvailabilityCommand;
const max: 65536 = workerInvocationContract.maxInputBytes;
void command; void max;
