import type { AiProviderId } from "@/lib/ai/types";
import type { AgentRunDefaults, AppSettings } from "@/lib/settings/api";
import { DEFAULT_AGENT_IDS, healAgentRunDefaults } from "@/lib/settings/heal";

/** Fixed host-owned contribution. These are the existing Core CLI choices,
 * not executable extension registrations. No manifest, plugin identity,
 * provider endpoint, command, credential, or transport can enter this map. */
export const AGENT_PROVIDERS_ID = "ge.agent-providers" as const;
export const AGENT_PROVIDERS_CONTRIBUTION = Object.freeze({
  id: AGENT_PROVIDERS_ID,
  contributes: Object.freeze([
    "agent.composer.provider",
    "mr.chat.provider",
    "plan.provider",
    "research.provider",
    "settings.ai.defaultProvider",
    "review.cliProvider",
  ] as const),
  authority: "host-existing-builtin-selection" as const,
  externalExecutionAuthorized: false as const,
});

export type AgentKind = (typeof DEFAULT_AGENT_IDS)[number];
const agentKinds = Object.freeze([...DEFAULT_AGENT_IDS]);

const profiles = Object.freeze({
  claude: Object.freeze({
    provider: "claude-cli",
    compact: "Claude",
    picker: "Claude",
  }),
  codex: Object.freeze({
    provider: "codex-cli",
    compact: "Codex",
    picker: "Codex",
  }),
  copilot: Object.freeze({
    provider: "copilot-cli",
    compact: "Copilot",
    picker: "GitHub Copilot",
  }),
  opencode: Object.freeze({
    provider: "opencode-cli",
    compact: "opencode",
    picker: "opencode",
  }),
} satisfies Record<
  AgentKind,
  { provider: AiProviderId; compact: string; picker: string }
>);

function labels(key: "compact" | "picker") {
  return Object.freeze(
    Object.fromEntries(
      agentKinds.map((kind) => [kind, profiles[kind][key]]),
    ) as Record<AgentKind, string>,
  );
}

const compactLabels = labels("compact");
const pickerItems = labels("picker");
const defaultItems = Object.freeze({
  auto: "Auto — follow the AI provider",
  ...pickerItems,
});

export function isAgentKind(value: unknown): value is AgentKind {
  return (
    typeof value === "string" &&
    (agentKinds as readonly string[]).includes(value)
  );
}

export function providerKind(provider: AiProviderId): AgentKind | null {
  return (
    agentKinds.find((kind) => profiles[kind].provider === provider) ?? null
  );
}

export function kindProvider(kind: AgentKind): AiProviderId {
  return profiles[kind].provider;
}

/** New conversations only. Existing sessions retain their recorded agent,
 * model, effort and original Core resume/auth/cancellation behavior. */
export function defaultAgentKind(
  settings?: Pick<AppSettings, "defaultAgent" | "ai">,
): AgentKind {
  if (!settings) return "claude";
  return isAgentKind(settings.defaultAgent)
    ? settings.defaultAgent
    : (providerKind(settings.ai.provider) ?? "claude");
}

export function agentDefaultsFor(
  settings: Pick<AppSettings, "agentDefaults"> | null | undefined,
  agent: AgentKind,
): AgentRunDefaults {
  return healAgentRunDefaults(settings?.agentDefaults?.[agent]);
}

const selectNew = (value: unknown): AgentKind =>
  isAgentKind(value) ? value : "claude";

function selectDefault(
  value: unknown,
): { accepted: true; agent: AgentKind | undefined } | { accepted: false } {
  if (value === "auto") return { accepted: true, agent: undefined };
  if (isAgentKind(value)) return { accepted: true, agent: value };
  return { accepted: false };
}

const contribution = Object.freeze({
  compactLabels,
  pickerItems,
  defaultItems,
  selectNew,
  selectDefault,
  isAgentKind,
  providerKind,
  kindProvider,
  defaultAgentKind,
  agentDefaultsFor,
});

export const hostAgentProviders = Object.freeze({
  resolve(id: string) {
    if (id !== AGENT_PROVIDERS_ID)
      throw new Error("Unsupported host agent provider contribution");
    return contribution;
  },
});
