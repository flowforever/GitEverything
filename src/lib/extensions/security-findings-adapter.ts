import { useBitbucketFindings } from "@/lib/bitbucket/security-findings";
import { forgeReady, forgeSupports } from "@/lib/git/queries";
import type { ForgeProvider, ForgeStatus } from "@/lib/git/types";
import {
  useCodeScanningAlerts,
  useDependabotAlerts,
  useRepoAdvisories,
  useSecretScanningAlerts,
} from "@/lib/github/security-findings";
import { useGitLabFindings } from "@/lib/gitlab/security-findings";
import type { FindingsLimits, SelectedFinding } from "@/lib/stores/ui";

/** Trusted built-in only. No manifest callbacks, credential access, network
 * destinations, scan invocation or mutation API. The existing Forge commands
 * own read authorization and exact repository scope. */
export const SECURITY_FINDINGS_ID = "ge.security" as const;
export const SECURITY_FINDINGS_CONTRIBUTION = Object.freeze({
  id: SECURITY_FINDINGS_ID,
  authority: "host-read-only-forge-findings" as const,
  contributes: Object.freeze([
    "repo.security.list",
    "repo.security.detail",
  ] as const),
});

const PROVIDER_BY_FINDING = Object.freeze({
  alert: "github",
  codeScanning: "github",
  secretScanning: "github",
  advisory: "github",
  glFinding: "gitlab",
  bbFinding: "bitbucket",
} satisfies Record<SelectedFinding["type"], ForgeProvider>);

function scope(status: ForgeStatus | undefined | null) {
  const ready = forgeReady(status);
  const supported = forgeSupports(status, "securityFindings");
  const provider = status?.provider;
  const enabled = ready && supported;
  return {
    provider,
    ready,
    supported,
    enabled,
    github: enabled && provider === "github",
    gitlab: enabled && provider === "gitlab",
    bitbucket: enabled && provider === "bitbucket",
    // Disabled queries may still contain cached data. Do not dispatch a
    // foreign provider selection or explicit retry through that cache.
    ownsSelection: (selection: SelectedFinding | null | undefined) =>
      !!selection &&
      !!provider &&
      Object.hasOwn(PROVIDER_BY_FINDING, selection.type) &&
      provider === PROVIDER_BY_FINDING[selection.type],
  };
}

export const hostSecurityFindings = Object.freeze({
  resolve(id: string) {
    if (id !== SECURITY_FINDINGS_ID)
      throw new Error("Unsupported host security contribution");
    return SECURITY_FINDINGS_CONTRIBUTION;
  },
  scope,
});

/** One routing implementation for the two original components. Hooks remain
 * unconditional; only the current ready provider can fetch. Core query keys,
 * pagination, errors and stale windows are unchanged. */
export function useSecurityFindingsContribution({
  repoPath,
  status,
  limits,
  active,
}: {
  repoPath: string;
  status: ForgeStatus | undefined | null;
  limits: FindingsLimits;
  active: boolean;
}) {
  const route = hostSecurityFindings.scope(status);
  const alerts = useDependabotAlerts(
    repoPath,
    route.github,
    active,
    limits.alerts,
  );
  const codeScanning = useCodeScanningAlerts(
    repoPath,
    route.github,
    active,
    limits.codeScanning,
  );
  const secrets = useSecretScanningAlerts(
    repoPath,
    route.github,
    active,
    limits.secretScanning,
  );
  const advisories = useRepoAdvisories(
    repoPath,
    route.github,
    active,
    limits.advisories,
  );
  const gl = useGitLabFindings(repoPath, route.gitlab, active, limits.gitlab);
  const bb = useBitbucketFindings(
    repoPath,
    route.bitbucket,
    active,
    limits.bitbucket,
  );
  return { route, alerts, codeScanning, secrets, advisories, gl, bb };
}
