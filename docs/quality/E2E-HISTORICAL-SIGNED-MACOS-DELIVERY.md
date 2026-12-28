# Historical signed macOS private DMG delivery

Exact independent candidate for the signed-core
`delivery-install-launch-remove / macos` cell only. The previously admitted
Windows installed delivery and Linux portable runtime records are unchanged.
Signed-core denominator stays 27; canonical functional/native and physical
evidence remain separate.

- Run 52200572637, attempt 1, tested source
  d9b952e8270c7127e8c041afe6182f97db378545,
  tree d606f5d0fe5790021a6dc774e0a34939886505d0.
- Sole actual Mac consumer job 161421320010 and scope job 161421180955
  passed; two other consumer jobs explicitly skipped. Raw artifact
  18012111991, 124270 bytes, SHA256
  abeefe8bd75ef11272f255fdb83664529c6448dd8b654a92790683c0c65be8c8.
- Prior immutable signed Mac producer job 161099105469, raw ZIP
  17972436745, 109381455 bytes, SHA256
  336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97.
  Consumer independently reverified the two published release signatures;
  no prior UI outcome was reused.
- Actual version 0.15.111 read-only DMG mount, private copied app, local
  strict code-signature verification, unique PID-owned foreground window,
  exact Repositories AXRadioButton and genuine screenshot. Exactly one
  targeted native Cmd+Q, direct child wait status 0, independent
  PID/bundle/window retirement while the window server remains active.
  No signal or global input and no permission change. Private bundle,
  synthetic profile and fixture root removed; original signed DMG and
  exact fixture Git state unchanged until disposal.

The prior Mac upgrade/rollback test used signal termination and ignored the
wait status; that raw cannot prove this delivery cell. This newer run actually
proves normal native Quit. Scope does not establish Gatekeeper, notarization,
updater execution, system-wide installation, physical input, or canonical
Case coverage. No new application build or repeated prior platform run.

Offline replay of the exact authenticated ZIP (no metadata claim from a
fixture):

```sh
python3 -B scripts/e2e-signed-macos-delivery-historical.py RAW_ZIP docs/quality/baseline/evidence/historical-signature-proof-015110-015111
GE_SIGNED175_RAW=RAW_ZIP python3 -B scripts/e2e-signed-macos-delivery-historical.test.py
```

The corresponding protected live admission audit must independently authenticate
the exact run, job roster, producer and consumer upload identity, raw bytes,
source tree and prior cryptographic evidence before admitting a ledger row.
