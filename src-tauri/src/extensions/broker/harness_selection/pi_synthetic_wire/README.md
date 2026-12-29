# Synthetic Pi receipt projection fixtures

These seven intentionally small, hand-authored JSONL scenarios use illustrative Pi RPC field shapes. All identifiers and text are invented for these tests; they contain no captured session recording, actual request or response content, user information, execution paths, timestamps, provider credentials, or actual execution metadata. They are not evidence of a live Pi run.

The native Rust tests project only the fields required by the receipt ledger: prompt acknowledgement and start; final assistant reason, agent settlement, and same-session idle; expressly permitted local cancellation; nonempty queue retirement; idle abort refusal; and rejection of a foreign or reopened session. Denied tool execution must not turn a completed assistant run into a false failure. The final error/mismatched settlement cases are separately covered by direct ledger unit tests.

Fixture paths, bytes, LF termination, and record counts are pinned by the exact scope guard. Changing fixtures requires reviewing those pins. This is local synthetic contract evidence only, not a production wire parser, runtime authorization, provider integration, package validation, or formal E2E admission.
