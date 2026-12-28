# Built-in appearance resources

The real Appearance Settings and theme runtime consume the same fixed
bundled theme catalog: all 31 choices, original swatches, light/dark and
white-workspace palettes, exact accent tokens and rail tints. Core retains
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

These fixed trusted internal contributions do not grant manifest-defined CSS,
arbitrary resource URLs, script execution, translation overrides, additional
locale installation or theme installation. Those future public resource
lifecycles require explicit host validation; no claims of that support here.
