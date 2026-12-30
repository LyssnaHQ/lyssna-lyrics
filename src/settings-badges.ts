import { shortcutBadge, shortcutGroups } from "./creator/creator-shortcuts";
import { automationBadge, creatorAutomations } from "./creator/automations";

export const lastPublicBuildKey = "lyssna-lyrics.v1.last-public-build";
const storageKey = "lyssna-lyrics.v1.settings-badges";
const badgeLifetime = 24 * 60 * 60 * 1000;

// Use the SettingRow key or source:<id>. For submenu rows, list their entry rows as parents.
const revisions: Record<string, { revision: number; label?: "Updated"; parents?: readonly string[] }> = {
  escape: { revision: 1, label: "Updated" },
  "cloud-settings": { revision: 4, label: "Updated" },
  seasonal: { revision: 3, label: "Updated" },
  "seasonal-preview": { revision: 1, parents: ["seasonal"] },
  lyrics_snowfall: { revision: 2, label: "Updated", parents: ["seasonal"] },
  lyrics_snow_density: { revision: 1, parents: ["seasonal"] },
  lyrics_snow_size: { revision: 1, parents: ["seasonal"] },
  lyrics_snow_speed: { revision: 1, parents: ["seasonal"] },
  lyrics_snow_wind: { revision: 1, parents: ["seasonal"] },
  lyrics_snow_music: { revision: 1, parents: ["seasonal"] },
  lyrics_snow_frost: { revision: 2, label: "Updated", parents: ["seasonal"] },
  lyrics_snow_glow: { revision: 1, parents: ["seasonal"] },
  lyrics_new_year_countdown: { revision: 7, label: "Updated", parents: ["seasonal"] },
  lyrics_new_year_fireworks: { revision: 4, label: "Updated", parents: ["seasonal"] },
  lyrics_new_year_firework_volume: { revision: 3, label: "Updated", parents: ["seasonal"] },
  lyrics_new_year_every_midnight: { revision: 2, label: "Updated", parents: ["seasonal"] },
  lyrics_new_year_lower_music: { revision: 1, parents: ["seasonal"] },
  lyrics_compact_snap: { revision: 1 },
  lyrics_text_blur: { revision: 1 },
  space_gravity: { revision: 1, label: "Updated" },
  gravity_max_rotation: { revision: 1 },
  gravity_rotation_speed: { revision: 1 },
  gravity_bounce: { revision: 1 },
  gravity_current_line: { revision: 1 },
  "word-filter": { revision: 3, label: "Updated" },
  "manage-storage": { revision: 4, label: "Updated" },
  recording_details_cache: { revision: 1, parents: ["manage-storage"] },
  playlist_recording_progress: { revision: 13, label: "Updated", parents: ["manage-storage"] },
  ...Object.fromEntries(shortcutGroups.flatMap(([, group]) => group.map(([id]) => [shortcutBadge(id), { revision: 2, label: "Updated" as const }]))),
  [shortcutBadge("translate")]: { revision: 1 },
  [shortcutBadge("formatCheck")]: { revision: 5, label: "Updated" },
  [shortcutBadge("split")]: { revision: 3, label: "Updated" },
  liquid_glass: { revision: 1, label: "Updated" },
  "creator-pin-reset": { revision: 1 },
  "creator-automation": { revision: 1 },
  "creator-automation-start": { revision: 2, label: "Updated", parents: ["creator-automation"] },
  ...Object.fromEntries(creatorAutomations.map(([key]) => [automationBadge(key), { revision: 1, parents: ["creator-automation"] }])),
  [automationBadge("lyrics")]: { revision: 2, label: "Updated", parents: ["creator-automation"] },
  [automationBadge("sections")]: { revision: 3, label: "Updated", parents: ["creator-automation"] },
  [automationBadge("singers")]: { revision: 3, label: "Updated", parents: ["creator-automation"] },
  "creator-suggest-duet": { revision: 4, label: "Updated", parents: ["creator-automation"] },
  "creator-duet-primary-share": { revision: 2, label: "Updated", parents: ["creator-automation"] },
  "creator-auto-split": { revision: 5, label: "Updated", parents: ["creator-automation"] },
  "auto-detect-bpm": { revision: 1, label: "Updated", parents: ["creator-automation"] },
  "predictive": { revision: 1, label: "Updated", parents: ["creator-automation"] },
  "creator-forget-splits": { revision: 1 },
  "fix-ing-splits": { revision: 3, label: "Updated" },
  "submission-playlist-kind": { revision: 2, label: "Updated" },
  "submission-playlist": { revision: 13, label: "Updated" },
  "submission-playlist-order": { revision: 2, label: "Updated" },
  "submission-playlist-minor": { revision: 3, label: "Updated" },
  "submission-playlist-schedule": { revision: 4, label: "Updated" },
  experimental_word_sync: { revision: 5, label: "Updated" },
  split_existing_words: { revision: 7, label: "Updated" },
  slide_sidebars: { revision: 2, label: "Updated" },
  lyrics_sections: { revision: 2, label: "Updated" },
  "pinned-footer": { revision: 2, label: "Updated" },
  "diagnostic-log": { revision: 1, label: "Updated" },
  connection_status: { revision: 3, label: "Updated" },
  size: { revision: 4, label: "Updated" },
  ttml_creator: { revision: 1, label: "Updated" },
  recording_output: { revision: 3, label: "Updated" },
  auto_record: { revision: 8, label: "Updated" },
  recording_retry_missing: { revision: 5, label: "Updated" },
  reset: { revision: 1, label: "Updated" },
  "creator-romanization-view": { revision: 2, label: "Updated" },
  lyrics_translate: { revision: 1 },
  romanized: { revision: 3, label: "Updated" },
  lyrics_translations: { revision: 3, label: "Updated" },
  romaji_as_written: { revision: 1, label: "Updated" },
  "source:lyssna": { revision: 1, label: "Updated" },
  lyrics_display_uncurated: { revision: 1, label: "Updated" },
  "source:unison": { revision: 3, label: "Updated" },
  "source:lrclib": { revision: 1, label: "Updated" },
  performanceIdleLayers: { revision: 1, parents: ["enhanceSpotifyPerformance"] },
  disablePeek: { revision: 1, label: "Updated" },
  showPlaylistMenuCoverArt: { revision: 2, label: "Updated" },
  playlistOverrideFolderIds: { revision: 1, label: "Updated" },
  dragPlaylistColumns: { revision: 2, label: "Updated" },
  canvas_lyrics: { revision: 1, label: "Updated" },
  hideAccountMenuItem: { revision: 1, label: "Updated" },
  restoreOldShareMenu: { revision: 1, label: "Updated" },
  starryNightBottomBar: { revision: 1 },
  deferMarketplaceCatalog: { revision: 4, label: "Updated", parents: ["enhanceSpotifyPerformance"] },
  lyrics_visualiser: { revision: 1, label: "Updated" },
  lyrics_rainbow: { revision: 2, label: "Updated" },
};

export function submenuBadgeIds(entryId: string) {
  return Object.keys(revisions).filter(id => revisions[id].parents?.includes(entryId));
}

type BadgeState = { version: string; revisions: Record<string, number>; pending: string[]; expires?: Record<string, number> };

const subscribers = new Set<() => void>();
let state: BadgeState | undefined;
let pending: ReadonlySet<string> = new Set();
let expiryTimer: number | undefined;

function update(next: BadgeState) {
  window.clearTimeout(expiryTimer);
  const now = Date.now();
  const expires: Record<string, number> = {};
  const ids = next.pending.filter(id => {
    const deadline = next.expires?.[id];
    if (typeof deadline !== "number" || !Number.isFinite(deadline)) return true;
    if (deadline <= now) return false;
    expires[id] = deadline;
    return true;
  });
  state = { ...next, pending: ids, expires };
  pending = new Set(ids);
  const deadline = Math.min(...Object.values(expires));
  if (Number.isFinite(deadline)) {
    expiryTimer = window.setTimeout(() => { if (state) update(state); }, Math.min(badgeLifetime, deadline - now));
  }
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { /* Badges still work for the current session. */ }
  subscribers.forEach(listener => listener());
}

export function initializeSettingsBadges(version: string | null | undefined) {
  if (!version) return;
  let previous = state;
  let lastPublicBuild: string | null = null;
  try {
    lastPublicBuild = localStorage.getItem(lastPublicBuildKey);
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as BadgeState | null;
    if (saved?.version && saved.revisions && Array.isArray(saved.pending)) previous = saved;
  } catch { /* Missing or invalid history starts with the available build information. */ }
  const ids = previous?.version === version ? previous.pending.filter(id => Object.hasOwn(revisions, id))
    : previous || (lastPublicBuild && lastPublicBuild !== version)
      ? Object.keys(revisions).filter(id => revisions[id].revision > (previous?.revisions[id] ?? 0))
      : [];
  // Moving back to an older channel does not make a previously installed revision new again.
  const installedRevisions = { ...previous?.revisions };
  for (const [id, { revision }] of Object.entries(revisions)) {
    installedRevisions[id] = Math.max(revision, installedRevisions[id] ?? 0);
  }
  update({ version, revisions: installedRevisions, pending: ids, expires: previous?.version === version ? previous.expires : undefined });
}

export const readSettingsBadges = () => pending;
export const settingsBadgeLabel = (id: string) => revisions[id]?.label ?? "New";
export const settingsBadgeExpiry = (id: string) => state?.expires?.[id];

export function subscribeSettingsBadges(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}

export function dismissSettingsBadges(ids: Iterable<string>) {
  if (!state) return;
  const seen = new Set(ids);
  const remaining = state.pending.filter(id => !seen.has(id));
  if (remaining.length === state.pending.length) return;
  update({ ...state, pending: remaining });
}

export function startSettingsBadgeCountdown(ids: readonly string[]) {
  if (!state) return;
  const previous = state.expires;
  const fresh = ids.filter(id => pending.has(id) && previous?.[id] === undefined);
  if (!fresh.length) return;
  const expires = { ...previous };
  const deadline = Date.now() + badgeLifetime;
  for (const id of fresh) expires[id] = deadline;
  update({ ...state, expires });
}
