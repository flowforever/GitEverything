export interface ReviewDefinitionInput {
  mode?: "references";
  path: string;
  line: number;
  column: number;
  lineText: string;
  paths: readonly string[];
  files: Readonly<Record<string, string | null>>;
}

export interface ReviewDefinitionTarget {
  path: string;
  line: number;
  column: number;
  name: string;
}

export interface ReviewDefinitionResult {
  read: string[];
  partial?: boolean;
  missingConfigPackages?: string[];
  resolved?: boolean;
  workspacePackageUnavailable?: "internal" | "incomplete";
  unresolvedPackageImport?: { packageName: string; specifier: string };
  targets: ReviewDefinitionTarget[];
}

export const MAX_DEFINITION_WORKSPACE_MANIFESTS = 192;

export const DEFINITION_FILE_RE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

export const isSourceConfig = (path: string) => /\.json$/i.test(path);
