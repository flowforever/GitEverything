# Offline platform capability descriptor examples

These are schema-4 **inactive metadata fixtures**, not installable executable plugins and not accepted by the old declarative install route. Do not copy them into the ordinary extension registry to get a live service.

- `provider/manifest.json` declares version 1.0.0 of `example.repo-summary` with a read-summary request and changes event.
- `alternate-provider/manifest.json` declares the *same* contract, version, typed operations and digest from a different publisher. This is a syntactically valid implementation declaration only; actual foreign-provider endorsement requires the trusted native catalog.
- `consumer/manifest.json` consumes `example.repo-summary` at `^1.0.0` without naming either provider. Optional missing or ambiguous availability is explicit; the host configures a single exact binding or refuses the request.

Run `node --test scripts/plugin-capability-services.test.mjs scripts/plugin-capability-types.test.mjs` from the repository root to validate the exact digest, schemas, provider interchangeability, stale references, subscription sequencing and Agent tool metadata using deterministic offline synthetic transport. Actual native managed fixtures require a trusted catalog/issuer and the same per-principal authorization. No real provider, process, credential, repository data or external Agent session is accessed by the example.
