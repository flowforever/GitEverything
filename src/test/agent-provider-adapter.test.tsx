import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AgentPicker } from "@/features/sessions/AgentPickers";
import {
  type AgentKind,
  agentDefaultsFor,
  defaultAgentKind,
  isAgentKind,
  kindProvider,
  providerKind,
} from "@/lib/ai/agent";
import {
  AGENT_PROVIDERS_CONTRIBUTION,
  AGENT_PROVIDERS_ID,
  hostAgentProviders,
} from "@/lib/extensions/agent-provider-adapter";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";

const calls = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: calls.invoke }));

const host = hostAgentProviders.resolve(AGENT_PROVIDERS_ID);

describe("fixed host agent provider contribution", () => {
  it("shares the exact existing CLI identities, display labels and Core provider mapping", () => {
    expect(host.pickerItems).toEqual({
      claude: "Claude",
      codex: "Codex",
      copilot: "GitHub Copilot",
      opencode: "opencode",
    });
    expect(host.compactLabels.copilot).toBe("Copilot");
    expect(host.defaultItems.auto).toBe("Auto — follow the AI provider");
    expect(providerKind).toBe(host.providerKind);
    expect(kindProvider).toBe(host.kindProvider);
    expect(agentDefaultsFor).toBe(host.agentDefaultsFor);
    expect(defaultAgentKind).toBe(host.defaultAgentKind);
    expect(isAgentKind).toBe(host.isAgentKind);
    for (const kind of Object.keys(host.pickerItems) as AgentKind[]) {
      expect(providerKind(kindProvider(kind))).toBe(kind);
    }
    expect(providerKind("openai")).toBeNull();
  });

  it("does not admit installed-manifest or arbitrary external adapter choices", () => {
    expect(AGENT_PROVIDERS_CONTRIBUTION.externalExecutionAuthorized).toBe(
      false,
    );
    expect(Object.isFrozen(host)).toBe(true);
    expect(Object.isFrozen(host.pickerItems)).toBe(true);
    expect(Object.isFrozen(host.defaultItems)).toBe(true);
    for (const value of [
      "pi",
      "python",
      "ge.third-party",
      "__proto__",
      "",
      {},
      null,
    ]) {
      expect(isAgentKind(value)).toBe(false);
      expect(host.selectDefault(value)).toEqual({ accepted: false });
      expect(host.selectNew(value)).toBe("claude");
    }
    expect(() => hostAgentProviders.resolve("ge.third-party")).toThrow();
    expect(() => hostAgentProviders.resolve("__proto__")).toThrow();
    expect(host.selectDefault("auto")).toEqual({
      accepted: true,
      agent: undefined,
    });
    expect(host.selectDefault("codex")).toEqual({
      accepted: true,
      agent: "codex",
    });
    expect(calls.invoke).not.toHaveBeenCalled();
  });

  it("retains default priority and only selected per-provider run defaults", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      ai: { ...DEFAULT_SETTINGS.ai, provider: "codex-cli" as const },
      defaultAgent: undefined,
      agentDefaults: {
        claude: { model: "private-claude", effort: "low" },
        codex: { model: "custom-codex", effort: "high" },
      },
    };
    expect(defaultAgentKind()).toBe("claude");
    expect(defaultAgentKind(settings)).toBe("codex");
    expect(defaultAgentKind({ ...settings, defaultAgent: "claude" })).toBe(
      "claude",
    );
    expect(
      defaultAgentKind({
        ...settings,
        ai: { ...settings.ai, provider: "openai" },
      }),
    ).toBe("claude");
    expect(agentDefaultsFor(settings, "codex")).toEqual({
      model: "custom-codex",
      effort: "high",
    });
    expect(agentDefaultsFor(settings, "opencode")).toEqual({
      model: "",
      effort: "",
    });
  });

  it("uses the actual shared picker without probing agents or inventing plugin choices", async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    function Example() {
      const [value, setValue] = useState<AgentKind>("codex");
      return (
        <AgentPicker
          value={value}
          onChange={(chosen) => {
            changed(chosen);
            setValue(chosen);
          }}
        />
      );
    }
    render(<Example />);
    const trigger = screen.getByRole("combobox", { name: "Agent" });
    expect(trigger).toHaveTextContent("Codex");
    await user.click(trigger);
    expect(
      (await screen.findAllByRole("option")).map((row) => row.textContent),
    ).toEqual(["Claude", "Codex", "GitHub Copilot", "opencode"]);
    await user.click(screen.getByRole("option", { name: "Claude" }));
    expect(changed).toHaveBeenLastCalledWith("claude");
    expect(trigger).toHaveTextContent("Claude");
    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "opencode" }));
    expect(changed).toHaveBeenLastCalledWith("opencode");
    expect(trigger).toHaveTextContent("opencode");
    expect(calls.invoke).not.toHaveBeenCalled();
  });
});
