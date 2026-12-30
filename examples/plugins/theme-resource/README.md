# Neutral Ocean (declarative theme resource example)

In the extension development preview, install this local directory with the
existing manifest review flow, enable its exact snapshot explicitly, and select
Ocean Light or Ocean Dark in Settings → Appearance → Extension themes.

Resource schema version 1 allows only a canonical uppercase opaque hexadecimal
primary, primaryForeground, accent and ring color on the host's neutral light
or dark base. Host validation rejects insufficient contrast and arbitrary
CSS, URLs, alpha colors, native code, scripts and permissions. Theme packages
are resource-only declarative v1 packages, with no other contribution kinds.
No script or data access is needed.

Your previously selected built-in theme remains the fallback. Updating,
disabling, removing the package or leaving Developer Mode invalidates the
selected exact resource. A replacement must be explicitly selected. The
settings mirror stores the selected package identity only, not CSS or colors.
