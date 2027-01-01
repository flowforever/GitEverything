import type { RemoteLens } from "./remote-lens";

export interface AutoMergeTarget {
  provider: "github" | "gitlab";
  lens: RemoteLens;
  number: number;
  url: string;
  viewer: string;
}

export interface AutoMergeState {
  enabled: boolean;
  canEnable: boolean;
  canDisable: boolean;
  status: string;
  pipelineStatus: string;
  state: string;
  headSha: string;
  requestKey: string;
  url: string;
  viewer: string;
  id: string;
}

export interface AutoMergeChange {
  target: AutoMergeTarget;
  enable: boolean;
  strategy: string;
  deleteBranch: boolean;
  headSha: string;
  requestKey: string;
}
