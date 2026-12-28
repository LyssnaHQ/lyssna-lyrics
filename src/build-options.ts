export type Channel = "stable" | "beta" | "canary";
export const channelLabels: Record<Channel, string> = { stable: "Stable", beta: "Beta", canary: "Canary" };
export type BuildOptions = {
  channel: Channel;
  channels: Record<Channel, string | null>;
  selectChannel: (channel: Channel) => Promise<void>;
  hiddenVersion?: string;
  selectHiddenBuild?: (key: string) => Promise<void>;
  clearHiddenBuild?: () => void;
  lyssnaSignIn?: boolean;
  patchNotesUrl?: string;
  latestVersion?: (signal: AbortSignal) => Promise<string | null>;
  showLoading?: () => () => void;
};
