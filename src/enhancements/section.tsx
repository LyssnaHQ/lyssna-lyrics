import { useContext, useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Gauge, ListMusic, Menu, PanelsTopLeft, Share2, type LucideIcon } from "lucide-react";
import { getSettings, getCachedPlaylistFolders, hasStandalonePerformanceAdviser, setSetting, subscribeSettings,
  type EnhancementKey, type PerformanceKey, type PlaylistFolderEntry } from "./config";
import { refreshPlaylistFolderCache } from "./playlistFolders";
import { matchesSetting, SettingRow, SettingsQuery, SettingsSection } from "../lyssna/setting-row";
import { Toggle } from "../lyssna/toggle";
import { externalEnhancementOwner } from "./index";
import type { ReportFeedback } from "../feedback-notice";

type ToggleDefinition = { key: EnhancementKey; label: string; description?: string };
export const performanceSettingsEntry = "enhanceSpotifyPerformance";
const performanceSettings: { key: PerformanceKey; label: string; description: string }[] = [
  { key: "performanceIdleLayers", label: "Reduce idle graphics layers", description: "Let Spotify free up graphics memory when buttons are idle and artwork finishes fading in. Keeps hover effects and lyric animations." },
  { key: "performanceHeaderBlur", label: "Remove sticky header blur", description: "Use a solid background behind Spotify's sticky headers." },
  { key: "performanceHomePlayButton", label: "Hide Home play buttons while scrolling", description: "Show card play buttons again when scrolling stops." },
  { key: "performanceCssPatches", label: "Runtime CSS patches", description: "Reduce style recalculations from track-peek and unused selectors." },
  { key: "performancePauseCoverArt", label: "Pause rotating cover art", description: "Pause decorative cover animations added by themes and snippets." },
  { key: "performancePauseOffscreen", label: "Pause offscreen animations", description: "Resume repeating animations when they come back into view." },
  { key: "lyssnaPerformanceFixes", label: "Lyssna performance fixes", description: "Keep volume drags responsive, group Spotify updates, skip unnecessary Now Playing refreshes while browsing, and reduce Creator redraws during previews." },
  { key: "deferMarketplaceCatalog", label: "Load Marketplace catalog on demand", description: "Download a shared catalog when Marketplace opens and search it locally. If the catalog is unavailable, browse in batches of up to 20 manifests." },
];
const groups: { title: string; icon: LucideIcon; columns?: boolean; hide?: boolean; settings: ToggleDefinition[] }[] = [
  { title: "Hide from profile menu", icon: Menu, columns: true, hide: true, settings: [
    { key: "hideYourUpdatesSection", label: "Your Updates" },
    { key: "hideHomeConfigMenuItem", label: "Home Config" },
    { key: "hideAccountMenuItem", label: "Account" },
    { key: "hideProfileMenuItem", label: "Profile" },
    { key: "hideRecentsMenuItem", label: "Recents" },
    { key: "hideSupportMenuItem", label: "Support" },
    { key: "hidePrivateSessionMenuItem", label: "Private Session" },
    { key: "hideLogOutMenuItem", label: "Log Out" },
  ] },
  { title: "Spotify buttons and panels", icon: PanelsTopLeft, columns: true, settings: [
    { key: "starryNightBottomBar", label: "Keep Starry Night's playbar at the bottom", description: "Use Spotify's bottom playback bar and small cover art outside TTML Creator too." },
    { key: "hideFriendActivityButton", label: "Hide Friend Activity button" },
    { key: "hideLyricsButton", label: "Hide Spotify lyrics button", description: "Keeps the Lyssna Lyrics button available." },
    { key: "hideMiniplayerButton", label: "Hide Miniplayer button" },
    { key: "disablePeek", label: "Disable Peek", description: "Hide Spotify's floating preview. Closing Now Playing unloads its lyrics and background and pauses hidden Canvas loops." },
    { key: "djPrompting", label: "DJ prompting", description: "Ask for music from the DJ item in Your Library, the blue DJ button, or the DJ sidebar." },
  ] },
  { title: "Devices and sharing", icon: Share2, columns: true, settings: [
    { key: "restoreOldDevicePicker", label: "Classic device picker", description: "Show devices in a compact popover instead of the sidebar." },
    { key: "restoreOldShareMenu", label: "Refined share menu", description: "Replace Share with Copy Clean URL on playlists. Use Copy/Share for other items." },
    { key: "showTrackCopyMenu", label: "Track copy menu", description: "Add track ID, song and artist names, and ISRC to Copy/Share." },
  ] },
];

export function PerformanceSettings() {
  const settings = useSyncExternalStore(subscribeSettings, getSettings);
  const adviserInstalled = hasStandalonePerformanceAdviser();
  return <div className="lyrics-settings-group">
    {performanceSettings.map(({ key, label, description }) =>
      <SettingRow key={key} settingId={key} label={label} help={description}
        unavailable={key !== "performanceIdleLayers" && key !== "lyssnaPerformanceFixes" && key !== "deferMarketplaceCatalog" && adviserInstalled
          ? "Managed by the installed Performance Adviser extension." : undefined}>
        <Toggle label={label} checked={settings[key]} onChange={value => setSetting(key, value)} />
      </SettingRow>,
    )}
  </div>;
}

const folderKeywords = "Spotify Tweaks playlists playlist folders add to playlist scan refresh library";

export default function EnhancementsSection({ notice, managePerformance, starryNight }: { notice: ReportFeedback; managePerformance: ReactNode; starryNight: boolean }) {
  const settings = useSyncExternalStore(subscribeSettings, getSettings);
  const [folders, setFolders] = useState<PlaylistFolderEntry[]>(getCachedPlaylistFolders);
  useEffect(() => subscribeSettings(() => setFolders(getCachedPlaylistFolders())), []);
  const [scanning, setScanning] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const folderPanelId = useId();
  const query = useContext(SettingsQuery).trim();
  const folderSearch = useMemo(() =>
    `${folderKeywords} ${folders.map(folder => folder.path || folder.label).join(" ")}`, [folders]);
  const visibleFolders = useMemo(() => {
    if (!foldersOpen) return [];
    const filtered = matchesSetting(query, folderKeywords) ? folders.slice() :
      folders.filter(folder => matchesSetting(query, folderKeywords, folder.path || folder.label));
    return filtered.sort((a, b) => (a.path || a.label).localeCompare(b.path || b.label));
  }, [folders, foldersOpen, query]);
  const showFolders = foldersOpen && (matchesSetting(query, folderKeywords) || visibleFolders.length > 0);
  const selectedFolders = showFolders && new Set(settings.playlistOverrideFolderIds);
  const owner = externalEnhancementOwner();
  function change<Key extends EnhancementKey>(key: Key, value: ReturnType<typeof getSettings>[Key]) {
    setSetting(key, value);
  }
  const scan = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const found = await refreshPlaylistFolderCache();
      if (!found.length) notice("No playlist folders found.");
    } catch { notice("Couldn’t load playlist folders. Try again.", "error"); }
    finally { setScanning(false); }
  };
  return <>
    {owner && <SettingRow label={`${owner} controls Spotify tweaks`} help="Changes here apply when this plugin controls Spotify’s interface." />}
    <SettingsSection category="Spotify Tweaks" title="Performance" icon={Gauge}>
      <SettingRow settingId={performanceSettingsEntry} label="Enhance Spotify Performance" help="Apply the performance tweaks selected in Manage."
        keywords={performanceSettings.flatMap(({ label, description }) => [label, description]).join(" ")}>
        <div className="settings-actions">
          {managePerformance}
          <Toggle label="Enhance Spotify Performance" checked={settings.enhanceSpotifyPerformance}
            onChange={value => change("enhanceSpotifyPerformance", value)} />
        </div>
      </SettingRow>
    </SettingsSection>
    {groups.map(group => <SettingsSection key={group.title} category="Spotify Tweaks" title={group.title} icon={group.icon} columns={group.columns}>
      {group.settings.map(setting => {
        if (setting.key === "starryNightBottomBar" && !starryNight) return null;
        const label = group.hide ? `Hide ${setting.label}` : setting.label;
        return <SettingRow key={setting.key} settingId={setting.key} label={setting.label} help={setting.description} keywords={`${label} ${group.title}`}>
          <Toggle label={label} checked={settings[setting.key] === true} onChange={value => change(setting.key, value)} />
        </SettingRow>;
      })}
    </SettingsSection>)}
    <SettingsSection category="Spotify Tweaks" title="Playlists" icon={ListMusic}>
      <SettingRow settingId="dragPlaylistColumns" label="Reorder playlist columns" help="Drag column headings left or right when the Progress column is visible.">
        <Toggle label="Reorder playlist columns" checked={settings.dragPlaylistColumns} onChange={value => change("dragPlaylistColumns", value)} />
      </SettingRow>
      <SettingRow label="Random playlist sort" help="Add Random to the playlist sort menu. Select it again to reshuffle.">
        <Toggle label="Random playlist sort" checked={settings.randomPlaylistSort} onChange={value => change("randomPlaylistSort", value)} />
      </SettingRow>
      <SettingRow label="Custom playlist folders" help="Choose which folders appear in Add to playlist." keywords={folderKeywords}>
        <Toggle label="Custom playlist folders" checked={settings.overridePlaylistFolderBehavior}
          onChange={value => change("overridePlaylistFolderBehavior", value)} />
      </SettingRow>
      <SettingRow settingId="playlistOverrideFolderIds" label="Playlist folders" help={`${settings.playlistOverrideFolderIds.length} selected. Scans at startup and every 6 hours.`}
        keywords={folderSearch}>
        <button className="pill outline" type="button" aria-expanded={showFolders} aria-controls={showFolders ? folderPanelId : undefined}
          onClick={() => setFoldersOpen(!foldersOpen)}>{showFolders ? "Close folders" : "Choose folders"}</button>
      </SettingRow>
      {selectedFolders && <div className="settings-folder-list" id={folderPanelId}>
        <div className="lyrics-settings-group" role="group" aria-label="Choose playlist folders">
          <SettingRow label="Refresh folders" keywords={folderSearch}>
            <button className="pill outline" type="button" disabled={scanning} onClick={() => void scan()}>{scanning ? "Scanning…" : "Scan library"}</button>
          </SettingRow>
          {visibleFolders.map(folder => <SettingRow key={folder.id} label={folder.path || folder.label} keywords={folderKeywords}>
            <Toggle label={folder.path || folder.label} checked={selectedFolders.has(folder.id)} onChange={enabled => {
              const selected = new Set(selectedFolders);
              if (enabled) selected.add(folder.id); else selected.delete(folder.id);
              change("playlistOverrideFolderIds", [...selected]);
            }} />
          </SettingRow>)}
          {!folders.length && <SettingRow label="No folders cached" help="Scan your library to find playlist folders." keywords={folderKeywords} />}
        </div>
      </div>}
      <SettingRow settingId="showPlaylistMenuCoverArt" label="Playlist cover art" help="Preload covers when Spotify starts for the Add to playlist menu.">
        <Toggle label="Playlist cover art" checked={settings.showPlaylistMenuCoverArt} onChange={value => change("showPlaylistMenuCoverArt", value)} />
      </SettingRow>
    </SettingsSection>
  </>;
}
