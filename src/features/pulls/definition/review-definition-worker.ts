import { runHostCodeNavigation } from "./host-code-navigation-provider";

self.onmessage = ({ data }: MessageEvent<unknown>) => {
  self.postMessage(runHostCodeNavigation(data));
};
