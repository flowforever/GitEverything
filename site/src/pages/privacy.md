---
layout: ../layouts/LegalLayout.astro
title: "Privacy — GitEverything"
description: "Product privacy, local diagnostics, network requests for connected services and website hosting."
---

# Privacy Policy — GitEverything

This policy applies to GitEverything releases that incorporate the analytics
removal in [issue #472](https://github.com/flowforever/GitEverything/issues/472),
not to earlier releases or the separate upstream GitDesktop product. The
[GitEverything repository](https://github.com/flowforever/GitEverything) and
[official user manual](https://flowforever.github.io/GitEverything/) are managed
separately from the upstream gitdesktop.app website.

## Product tracking and diagnostics

GitEverything does not intentionally collect or send product usage analytics,
session recordings, advertising identifiers, or automatic crash reports to a
product analytics service. The former analytics controls and tracking client
have been removed. This change does not delete records already received by a
third-party service while an earlier version was in use.

Settings, workspaces, and diagnostic logs are stored locally. Diagnostic reports
can be generated, reviewed, copied or saved by you under Settings → About.
GitEverything does not automatically submit these reports. Only share a report
you have reviewed.

## Network requests for features

GitEverything is not an entirely offline application. Features that need remote
services can contact those services, which have their own data handling and
retention policies:

- Connected GitHub, GitLab and Bitbucket accounts and Git remotes receive the
  requests needed for Git and repository operations, review and issue actions,
  synchronization and configured background refresh. Your authentication is
  used for those services; content that you explicitly publish is delivered
  there.
- Version checks and installer downloads contact GitHub Releases. Background
  update checks are controlled in Settings → About; opening About also checks
  for updates. An update request may expose ordinary connection metadata such
  as your IP address to the release host.
- Using an AI feature can send prompts, diffs, issue text and other required
  context to the AI provider you configure. Local CLI agents use their own
  installation, account, tools and provider settings. Their behavior, data
  handling and telemetry are governed by the respective providers. A local
  model can keep inference on the machine; check any configured remote tools
  and MCP servers separately.
- Configured Jira, MCP and other service integrations can contact their
  configured endpoints. Third-party extensions may use the capabilities
  permitted by their host and user grants; they are not covered by a promise
  that an independent tool or service never collects data.
- Untrusted descriptions and Markdown do not automatically load arbitrary
  external media; eligible repository and forge attachments use the existing
  scoped loader, and external media is offered as an explicit browser link.
  User and commit-author avatars use device-local initials rather than sending
  author identifiers to a public image service. Link previews can contact the
  linked site on hover or focus when enabled (Settings → General). Explicit
  external links and package description queries to public registries may expose
  the destination, package name or ordinary
  connection information to those services.

## Website and documentation

The GitEverything website and user manual do not include intentional
product-analytics or advertising-tracking scripts. The public hosting
provider processes ordinary access data needed to deliver pages. Links to
third-party websites and downloads are handled by those websites. The
repository also includes inherited marketing-site source, which looks up public
release information from GitHub. We do not make any claim about the separate
upstream site, its hosting account settings, or historical data collected by it.

## Questions and updates

See the project's [issue tracker](https://github.com/flowforever/GitEverything/issues)
for questions about product privacy, but do not post credentials, private
repository data or personal diagnostic information publicly. The policy may
change as integrations change; consult the source and release notes for the
version you use.
