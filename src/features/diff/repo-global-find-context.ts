import { createContext } from "react";
import type { DiffFindSeed } from "./DiffTextSearch";

/** Optional repository-level handoff for an existing page-local find bar. */
export const RepoGlobalFindContext = createContext<
  ((seed: DiffFindSeed) => boolean) | null
>(null);
