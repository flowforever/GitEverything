import { effectiveBindings } from "@/lib/hotkeys/default-binding";
import { ACTIONS, type ActionId } from "@/lib/hotkeys/registry";
import type { SettingsPanel } from "@/lib/stores/ui";
import type { GlobalResult } from "./results";

// Static, reviewed metadata only. Never collect form state, input values,
// keychain previews, DOM text, URLs, account names or secrets.
type Setting = {
  label: string;
  description: string;
  anchor?: string;
  terms?: string;
  shortcut?: ActionId;
  needs?: "autoFetch" | "analyticsEnabled";
};
type Panel = {
  id: SettingsPanel;
  label: string;
  ai?: boolean;
  items: Setting[];
};
export const SEARCH_SETTINGS: readonly Panel[] = [
  {
    id: "general",
    label: "General",
    items: [
      {
        anchor: "close-to-tray",
        label: "Keep running in the tray when the window is closed",
        description: "Background operation and reopen the window.",
        terms: "exit quit close tray",
      },
      {
        anchor: "github-work",
        label: "Include GitHub pull requests in My Works",
        description: "Combine GitHub PRs with GitLab MRs.",
        terms: "provider work overview",
      },
      {
        anchor: "clipboard-mr",
        label: "Open GitLab MR links from the clipboard",
        description:
          "Recognize direct copied MR links; offer Watch for eligible links.",
        terms: "watch paste clipboard",
      },
      {
        anchor: "hide-ai",
        label: "Hide AI features",
        description: "Hide AI screens and pause automations.",
        terms: "disable assistant",
      },
      {
        anchor: "auto-fetch",
        label: "Automatically fetch from your remotes",
        description: "Background git fetch while the window is focused.",
        terms: "sync automatic polling",
      },
      {
        anchor: "fetch-interval",
        label: "Fetch interval",
        description: "Set the automatic fetch cadence.",
        needs: "autoFetch",
        terms: "polling refresh",
      },
      {
        anchor: "auto-stash",
        label:
          "Automatically stash and reapply on pull, merge, rebase, and branch switch",
        description: "Preserve working changes during Git operations.",
      },
      {
        anchor: "reapply-stash",
        label: "Reapply stashed changes after switching branches",
        description: "Restore previous worktree edits.",
      },
      {
        anchor: "draft-prs",
        label: "Create pull requests as drafts",
        description: "Default new PR or MR to a draft.",
      },
      {
        anchor: "link-previews",
        label: "Fetch link previews",
        description: "Allow loading linked site previews.",
        terms: "network privacy",
      },
      {
        anchor: "analytics",
        label: "Send anonymous usage data",
        description: "Control analytics telemetry.",
        terms: "privacy opt out",
      },
      {
        anchor: "record-replay",
        label: "Allow masked session recordings",
        description: "Optional masked analytics recordings.",
        needs: "analyticsEnabled",
        terms: "privacy replay",
      },
    ],
  },
  {
    id: "appearance",
    label: "Appearance",
    items: [
      {
        anchor: "color-scheme",
        label: "Color scheme",
        description: "System, light or dark mode.",
        terms: "theme dark light",
      },
      {
        anchor: "theme",
        label: "Theme",
        description: "Select light/dark appearance palette.",
        terms: "colors accent",
      },
      {
        anchor: "app-background",
        label: "App background",
        description:
          "Choose static, dynamic, local media, day/night wallpaper and readability settings.",
        terms:
          "wallpaper background image video dynamic theme blur visibility tint",
      },
      {
        anchor: "workspace-layout",
        label: "Workspace layout",
        description: "Horizontal, expanded vertical or compact vertical tabs.",
        terms: "sidebar navigation tab arrangement",
      },
      {
        anchor: "language",
        label: "Interface language",
        description: "Choose UI display language.",
        terms: "locale English Chinese",
      },
      {
        anchor: "zoom",
        label: "Interface zoom",
        description: "Scale the whole app and diffs.",
        terms: "size font magnification",
      },
    ],
  },
  {
    id: "notifications",
    label: "Notifications",
    items: [
      {
        anchor: "notification-matrix",
        label: "Notification channels",
        description: "Configure per-source notifications and delivery channel.",
        terms: "alerts desktop inbox",
      },
      {
        anchor: "notification-checks",
        label: "PR checks scope",
        description:
          "Select which pull request check notifications to receive.",
        terms: "pipeline CI",
      },
    ],
  },
  {
    id: "keyboard",
    label: "Keyboard",
    items: [
      {
        anchor: "keyboard-filter",
        label: "Filter shortcuts",
        description: "Find and rebind keyboard shortcuts.",
        terms: "hotkeys keybindings",
      },
      ...ACTIONS.map((action) => ({
        anchor: `keyboard:${action.id}`,
        label: `Shortcut for ${action.label}`,
        description: "Configure this keyboard shortcut.",
        terms: `${action.category} ${action.label}`,
        shortcut: action.id,
      })),
    ],
  },
  {
    id: "accounts",
    label: "Accounts",
    items: [
      {
        anchor: "github-account",
        label: "GitHub accounts",
        description: "Connect and manage GitHub accounts and hosts.",
        terms: "sign in login credentials tokens",
      },
      {
        anchor: "gitlab-account",
        label: "GitLab accounts",
        description: "Connect and manage GitLab accounts and hosts.",
        terms: "sign in login credentials tokens",
      },
      {
        anchor: "bitbucket-account",
        label: "Bitbucket accounts",
        description: "Connect and manage Bitbucket accounts.",
        terms: "sign in login credentials API token",
      },
    ],
  },
  {
    id: "jira",
    label: "Jira connections",
    items: [
      {
        anchor: "jira-add",
        label: "Add Jira connection",
        description: "Connect a Jira instance.",
      },
    ],
  },
  {
    id: "browser-integration",
    label: "Browser Integration",
    items: [
      {
        anchor: "browser-install",
        label: "Browsers",
        description: "Install and refresh the Chrome or Edge extension.",
        terms: "Chrome Edge plugin",
      },
      {
        anchor: "browser-hosts",
        label: "GitLab hosts",
        description: "Enable selected GitLab host routing.",
        terms: "browser",
      },
      {
        anchor: "browser-auto-open",
        label: "Automatically open GitLab MRs",
        description: "Open a matching MR for an authorized site.",
        terms: "browser sync auto launch",
      },
      {
        anchor: "browser-background",
        label: "Open in background",
        description: "Keep your active tab and browser focus unchanged.",
      },
    ],
  },
  {
    id: "extensions",
    label: "Extensions",
    items: [
      {
        anchor: "extension-developer-mode",
        label: "Developer mode",
        description: "Manage extension development.",
      },
      {
        anchor: "extension-install-remote",
        label: "Install from GitHub or npm",
        description: "Preview a remote extension installation.",
      },
      {
        anchor: "extension-install-local",
        label: "Install from folder",
        description: "Choose a local extension folder.",
      },
    ],
  },
  {
    id: "git",
    label: "Git",
    items: [
      {
        anchor: "git-identity",
        label: "Git identity",
        description: "Set global Git author name and email.",
        terms: "author committer",
      },
      {
        anchor: "default-branch",
        label: "Default branch",
        description: "Default branch name for new repositories.",
        terms: "master main",
      },
      {
        anchor: "line-endings",
        label: "Line endings",
        description: "Configure Git line endings.",
        terms: "CRLF LF autocrlf",
      },
      {
        anchor: "repository-git-identity",
        label: "This repository's identity",
        description: "Configure repository-specific Git author name and email.",
      },
    ],
  },
  {
    id: "syntax",
    label: "Syntax",
    items: [
      {
        anchor: "syntax-mappings",
        label: "Extension mappings",
        description: "Configure file extension syntax.",
      },
      {
        anchor: "syntax-custom-language",
        label: "Add custom language",
        description: "Import a custom syntax grammar.",
      },
    ],
  },
  {
    id: "editor",
    label: "External editor",
    items: [
      {
        anchor: "editor",
        label: "Editor",
        description: "Choose installed or custom external editor.",
        terms: "VSCode open file",
      },
    ],
  },
  {
    id: "terminal",
    label: "Terminal",
    items: [
      {
        anchor: "terminal",
        label: "Terminal",
        description: "Choose installed terminal or custom command.",
        terms: "shell command terminal path",
      },
    ],
  },
  {
    id: "ai",
    label: "AI",
    ai: true,
    items: [
      {
        anchor: "ai-provider",
        label: "AI provider",
        description: "Configure generation provider, model and credentials.",
        terms: "LLM API key model",
      },
      {
        anchor: "ai-model",
        label: "Generation model",
        description: "Choose model for commit message and PR generation.",
      },
      {
        anchor: "ai-api-key",
        label: "Provider API key",
        description: "Manage keychain credential for the selected provider.",
      },
      {
        anchor: "review-provider",
        label: "Review provider",
        description: "Select the provider used by AI review.",
      },
      {
        anchor: "review-context-size",
        label: "Review context",
        description: "Set size of the context provided for review.",
      },
      {
        anchor: "review-effort",
        label: "Review effort",
        description: "Set reasoning effort for supported review providers.",
      },
      {
        anchor: "review-timeout",
        label: "Review timeout",
        description: "Choose review timeout.",
      },
      {
        anchor: "default-agent",
        label: "Default harness",
        description: "Select default agent harness.",
      },
      {
        anchor: "default-agent-model",
        label: "Default model",
        description: "Set model for new agent sessions.",
      },
      {
        anchor: "default-agent-effort",
        label: "Thinking effort",
        description: "Set agent default reasoning effort.",
      },
      {
        anchor: "agent-isolation",
        label: "Isolation",
        description: "Configure sandbox isolation mode.",
      },
      {
        anchor: "global-instructions",
        label: "Global instructions",
        description: "Edit shared AI generation instructions.",
      },
      {
        anchor: "ai-ignore",
        label: "Excluded files",
        description: "Configure file patterns excluded from AI inputs.",
      },
      {
        anchor: "review-model",
        label: "Review model",
        description: "Choose review model.",
        terms: "AI MR PR review",
      },
      {
        anchor: "agent-sessions",
        label: "Agent sessions",
        description: "Configure harness defaults and sandbox.",
        terms: "Codex Claude agent",
      },
      {
        anchor: "ai-hosts",
        label: "Allowed hosts",
        description: "Control hosts for AI access.",
        terms: "network allowlist",
      },
    ],
  },
  {
    id: "commands",
    label: "Slash commands",
    ai: true,
    items: [
      {
        anchor: "slash-command-add",
        label: "Add command",
        description: "Configure reusable agent slash prompts.",
      },
    ],
  },
  {
    id: "mcp-servers",
    label: "MCP servers",
    ai: true,
    items: [
      {
        anchor: "mcp-browse",
        label: "Browse MCP servers",
        description: "Browse registries.",
      },
      {
        anchor: "mcp-import",
        label: "Import MCP servers",
        description: "Import configured MCP servers.",
      },
      {
        anchor: "mcp-add",
        label: "Add server",
        description: "Register an MCP server.",
      },
    ],
  },
  {
    id: "agent-integrations",
    label: "Agent integrations",
    ai: true,
    items: [
      {
        anchor: "local-agents",
        label: "Local agents",
        description: "Connect installed agent integrations.",
        terms: "Codex Claude Code OpenCode",
      },
      {
        anchor: "codex-home",
        label: "Custom Codex Home",
        description: "Override the detected Codex Home location.",
        terms: "directory path",
      },
      {
        anchor: "agent-auto-track",
        label: "Automatically track added repositories",
        description: "Track local edits in added repositories.",
        terms: "activity hook worktree",
      },
    ],
  },
  {
    id: "automations",
    label: "Automations",
    ai: true,
    items: [
      {
        anchor: "automation-review-draft",
        label: "Review draft PRs when created",
        description: "Configure automated reviews of drafts.",
      },
      {
        anchor: "automation-lifecycle",
        label: "Automation lifecycle",
        description: "Configure trigger, action and notification behavior.",
      },
    ],
  },
  {
    id: "about",
    label: "About",
    items: [
      {
        anchor: "updates",
        label: "Check for updates",
        description: "Check GitEverything version and updates.",
        terms: "release upgrade update version",
      },
      {
        anchor: "diagnostic-range",
        label: "Diagnostic log time range",
        description: "Select the time range of local diagnostic logs.",
      },
      {
        anchor: "diagnostic-report",
        label: "Generate log report",
        description: "Generate a private diagnostic report locally.",
      },
    ],
  },
];

export function settingResults(
  t: (s: string) => string,
  state:
    | {
        hideAi?: boolean;
        autoFetch?: boolean;
        analyticsEnabled?: boolean;
        hotkeys?: Record<string, string | null>;
      }
    | undefined,
): GlobalResult[] {
  const bindings = effectiveBindings(state?.hotkeys);
  return SEARCH_SETTINGS.filter(
    (panel) => !panel.ai || state?.hideAi === false,
  ).flatMap((panel) => [
    {
      key: `settings:${panel.id}`,
      label: t(panel.label),
      detail: "Settings",
      keywords: panel.label,
      category: "Settings" as const,
      target: { kind: "settings" as const, panel: panel.id },
    },
    ...panel.items
      .filter((item) => !item.needs || state?.[item.needs] === true)
      .map((item) => ({
        key: `setting:${panel.id}:${item.anchor ?? item.label}`,
        label: t(item.label),
        detail: `${t(panel.label)} · ${t(item.description)}`,
        keywords: `${panel.label} ${item.label} ${item.description} ${item.terms ?? ""} ${item.shortcut ? (bindings.get(item.shortcut) ?? "unbound") : ""}`,
        category: "Settings" as const,
        target: {
          kind: "settings" as const,
          panel: panel.id,
          anchor: item.anchor,
        },
      })),
  ]);
}
