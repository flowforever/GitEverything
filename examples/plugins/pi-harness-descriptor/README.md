# Example inert Pi Agent descriptor

This sample declares synthetic Pi Agent metadata for developer validation. The version 1.12.0 matches the checked-in offline reference; the all-a profile SHA-256 is an illustrative value, not a verified profile or signature. The declared capabilities are metadata, not current supported production capabilities or grants. Current external Pi and OpenCode provider mappings expose no supported production capabilities.

Validate from the source checkout:

```sh
node packages/plugin-cli/cli.mjs validate examples/plugins/pi-harness-descriptor --app-version 0.14.0
node packages/plugin-cli/cli.mjs test examples/plugins/pi-harness-descriptor --app-version 0.14.0
```

These checks validate inert package shape and archive contract only. In a compatible Preview, inspect the installed descriptor as Not paired / activation unavailable. Do not enable or use it to start a process. It cannot pair a companion, grant permissions, create/attach/send/cancel a real Session, start Pi, expose a repository or provide credentials. The actual offline protocol demonstration in packages/plugin-sdk/pi-rpc-reference-demo.mjs starts only its checked-in synthetic fixture. Real provider and native authority remain unimplemented/closed in the referenced source.

Do not publish this placeholder as a verified provider package or substitute it for the separate signed profile and owner authorization.
