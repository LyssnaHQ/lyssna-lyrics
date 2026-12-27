import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { useAnchoredPopover } from "./anchored-popover";
import { FeedbackNotice } from "./feedback-notice";
import { focusWithoutScroll } from "./focus";
import { activeHiddenBuildKey, forgetHiddenBuild, readSavedHiddenBuilds, rememberHiddenBuild } from "./hidden-builds";
import { preventDefault } from "./listen";
import { SettingRow } from "./lyssna/setting-row";
import { SettingsScrollArea } from "./overlay-scrollbar";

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

export function useBuildChannels(view: Window, options: BuildOptions, channelsId: string) {
  const [switching, setSwitching] = useState(false);
  const [buildKey, setBuildKey] = useState("");
  const [buildError, setBuildError] = useState("");
  const [savedBuilds, setSavedBuilds] = useState<ReturnType<typeof readSavedHiddenBuilds>>();
  const [showChannels, setShowChannels] = useState(false);
  const [channelError, setChannelError] = useState("");
  const channelsTrigger = useRef<HTMLButtonElement>(null);
  const channelsPopover = useRef<HTMLDivElement>(null);
  const channelScroll = useRef<HTMLDivElement>(null);
  const { selectHiddenBuild, clearHiddenBuild } = options;
  // Keep the popover target available to both triggers. Mount its scroll
  // area on first use and keep it mounted so reopening preserves position.
  const activeHiddenKey = savedBuilds ? activeHiddenBuildKey() : undefined;
  useAnchoredPopover(view, showChannels, channelsTrigger, channelsPopover, { alignRightTo: ".build-channel-actions" });

  function dismissChannels() {
    if (!channelsPopover.current?.matches(":popover-open")) return false;
    setShowChannels(false);
    return true;
  }

  function openChannels() {
    if (showChannels) {
      setShowChannels(false);
      return;
    }
    setChannelError("");
    setBuildError("");
    try {
      const active = activeHiddenBuildKey();
      setSavedBuilds(active ? rememberHiddenBuild(active, options.hiddenVersion) : readSavedHiddenBuilds());
    } catch (error) {
      if (!savedBuilds) setSavedBuilds(readSavedHiddenBuilds());
      setBuildError(error instanceof Error ? error.message : "Couldn’t load saved build keys.");
    }
    setShowChannels(true);
  }

  function addHiddenBuild() {
    const key = buildKey.trim();
    if (switching || !key || !selectHiddenBuild) return;
    void runBuildAction(async () => {
      const saved = readSavedHiddenBuilds().some(build => build.key === key);
      // Save before switching because the launcher reloads after validating the key.
      setSavedBuilds(rememberHiddenBuild(key));
      try { await selectHiddenBuild(key); }
      catch (error) {
        if (!saved) setSavedBuilds(forgetHiddenBuild(key));
        throw error;
      }
      setBuildKey("");
    }, setBuildError);
  }

  function removeHiddenBuild(key: string) {
    void runBuildAction(() => {
      setSavedBuilds(forgetHiddenBuild(key));
      if (key === activeHiddenKey) clearHiddenBuild?.();
    }, setBuildError);
  }

  async function runBuildAction(action: () => void | Promise<void>, reportError: (message: string) => void) {
    setSwitching(true);
    reportError("");
    try {
      await action();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Couldn’t load that build.");
    } finally {
      setSwitching(false);
    }
  }

  const channelPanel = <div ref={channelsPopover} id={channelsId} className="lyrics-settings lyssna-build-channels"
    popover="auto" role="dialog" aria-label="Build Channels"
    onToggle={event => {
      if (event.currentTarget.matches(":popover-open")) {
        focusWithoutScroll(event.currentTarget.querySelector<HTMLButtonElement>("button:not(:disabled)"));
      } else setShowChannels(false);
    }}>
    {savedBuilds && <SettingsScrollArea scroll={channelScroll} label="Scroll build channels">
      <div className="lyrics-settings-group">
        {(Object.keys(options.channels) as Channel[]).map((channel) => {
          const current = channel === options.channel && !clearHiddenBuild;
          const buildVersion = options.channels[channel];
          return <SettingRow key={channel} label={channelLabels[channel]}
            help={buildVersion ? <span title={`v${buildVersion}`}>v{buildVersion}</span> : "No build published."}>
            <div className="build-channel-actions">
              <button type="button" className="pill outline build-channel-switch" disabled={switching || current || !buildVersion}
                onClick={() => void runBuildAction(() => options.selectChannel(channel), setChannelError)}>
                {current ? "Current" : clearHiddenBuild ? "Switch and reload" : "Switch"}
              </button>
            </div>
          </SettingRow>;
        })}
        {selectHiddenBuild && savedBuilds.map(build => {
          const selected = build.key === activeHiddenKey;
          const current = selected && !!options.hiddenVersion;
          const ending = build.key.slice(-4);
          const name = build.version ? `v${build.version}` : "Hidden build";
          return <SettingRow key={build.key} label={<span title={name}>{name}</span>}
            help={`${selected && !current ? "Unavailable · " : ""}Key ending in ${ending}`}>
            <div className="build-channel-actions">
              <button type="button" className="pill outline build-channel-remove" disabled={switching} title="Remove saved build"
                aria-label={`Remove hidden build ending in ${ending}`} onClick={() => removeHiddenBuild(build.key)}>
                <Trash2 size={15} aria-hidden="true" />
              </button>
              <button type="button" className="pill outline build-channel-switch" disabled={switching || current}
                aria-label={current ? "Current hidden build" : `Switch to hidden build ending in ${ending}`}
                onClick={() => void runBuildAction(() => selectHiddenBuild(build.key), setBuildError)}>
                {current ? "Current" : selected ? "Retry" : "Switch"}
              </button>
            </div>
          </SettingRow>;
        })}
      </div>
      {selectHiddenBuild && showChannels && (
        <form className="lyssna-build-key-form" aria-label="Add hidden build key" onSubmit={(event) => {
          preventDefault(event);
          addHiddenBuild();
        }}>
          <input type="password" autoComplete="off" aria-label="Hidden build key" placeholder="Paste hidden build key"
            value={buildKey} disabled={switching} maxLength={64} onChange={(event) => {
              setBuildKey(event.target.value);
              setBuildError("");
            }} />
          <div className="build-key-actions">
            {clearHiddenBuild && !savedBuilds.some(build => build.key === activeHiddenKey) &&
              <button type="button" className="pill outline build-channel-remove" disabled={switching}
                title="Remove active build key" aria-label="Remove active build key"
                onClick={() => void runBuildAction(clearHiddenBuild, setBuildError)}><Trash2 size={15} aria-hidden="true" /></button>}
            <button type="submit" className="pill outline" disabled={switching || !buildKey.trim()}>Apply and reload</button>
          </div>
        </form>
      )}
      {buildError && <FeedbackNotice tone="error">{buildError}</FeedbackNotice>}
      {channelError && <FeedbackNotice tone="error">{channelError}</FeedbackNotice>}
    </SettingsScrollArea>}
  </div>;

  return { showChannels, openChannels, channelsTrigger, channelPanel, dismissChannels };
}
