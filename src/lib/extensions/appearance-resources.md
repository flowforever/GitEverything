# Built-in appearance resources

Appearance Settings and the theme runtime consume the same fixed bundled theme
catalog: 23 choices (System, 11 light and 11 dark), including the new Apple Neutral Light/Dark pair. New installs follow System with Apple Neutral in both remembered schemes; valid saved choices remain unchanged. The original 20 palettes retain their accent and semantic colors. The common host-only material is separate from the palette; external declarative resources are excluded. Ten retired built-in white-workspace
IDs migrate to their exact corresponding light palettes on read and write. Core retains
DOM application, CSS surfaces and semantic colors, preference healing,
remembered light/dark selection, OS reaction and store rollback/mirror.

The built-in locale resource provides the existing English/Simplified
Chinese preference and bundled dictionary. The real language picker and
runtime consume it; persisted setting, unsupported-locale and untranslated
string fallback, and cross-window mirrors are unchanged. Files, code and
remote/user strings are not translated.

The existing Review and shared file-tree icons consume a fixed file/folder
resource. The original bundled GitLab SVG artwork, attribution, filename
mapping, fallback and neutral folder tint remain unchanged. A filename
cannot become an external image URL. Native installed app brand/icon is not
changed or made externally configurable.

## External declarative theme resources (Developer preview)

An external resource-only v1 package may declare one to eight versioned
themes via `contributes.themes`. Each resource has a package-local ID, plain
title, explicit light or dark mode, and four canonical opaque uppercase
hexadecimal colors: primary, primaryForeground, accent and ring. Core applies
these through the fixed host accent-token adapter on neutral Classic surfaces;
semantic status, diff colors, locale, file artwork and OS branding stay host
owned. The native parser, SDK and renderer all reject unknown fields, low
contrast, mixed contributions, permissions, arbitrary CSS, resource URLs,
scripts, other encodings, and v2 Harness descriptors. This grants no data,
credential, process, native, broker or provider authority.

The existing installed-snapshot lifecycle requires Developer Mode and explicit
enablement of the exact package. Appearance offers a separate explicit resource
selection; the existing 31-choice built-in model is unchanged and remains the
fallback. Only the exact package ID, version, digest, source lock digest and
resource ID are stored as a local preference, never CSS or colors. The renderer
revalidates current native registry identity before applying, and immediately
drops overrides on registry change/read failure. A revoked, removed,
replaced or version-changed package clears the old reference; enabling a new
snapshot does not restore its predecessor's theme. Registry notifications,
focus and cross-window selection changes recheck the same native state.

Example: `examples/plugins/theme-resource`. External translations, file
artwork, fonts, arbitrary surfaces/CSS and executable theme plugins are not
supported by this resource format.
