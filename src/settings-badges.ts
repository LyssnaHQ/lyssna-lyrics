import { isNumber } from "./value-types";
import { createChangeListeners } from "./change-listeners";
import { tryReadLocal, writeLocal } from "./local-storage";
import { isRecord } from "./lyssna/transfer-format";
import { automationBadge, automationIds, shortcutBadge, shortcutIds } from "./creator/preference-ids";

export const lastPublicBuildKey = "lyssna-lyrics.v1.last-public-build";
const storageKey = "lyssna-lyrics.v1.settings-badges";
const badgeLifetime = 24 * 60 * 60 * 1000;

type BadgeRevision = { revision: number; label?: "Updated"; parents?: readonly string[] };
const updated = (revision: number, parents?: readonly string[]): BadgeRevision =>
  ({ revision, label: "Updated", parents });
const newBadge = { revision: 1 };

const seasonal = ["seasonal"];
const storage = ["manage-storage"];
const automation = ["creator-automation"];
const performanceSettings = ["enhanceSpotifyPerformance"];
const newSeasonal = { revision: 1, parents: seasonal };
const newAutomation = { revision: 1, parents: automation };
const shortcut = updated(2);

// Use the SettingRow key or source:<id>. For submenu rows, list their entry rows as parents.
const revisions: Record<string, BadgeRevision> = {
  escape: updated(1),
  "fullscreen-volume": updated(1),
  "cloud-settings": updated(4),
  "global-offset": updated(1),
  "song-offset": updated(1),
  seasonal: updated(3),
  "seasonal-preview": newSeasonal,
  seasonal_utc_offset: updated(2, seasonal),
  lyrics_snowfall: updated(2, seasonal),
  lyrics_snow_density: newSeasonal,
  lyrics_snow_size: newSeasonal,
  lyrics_snow_speed: newSeasonal,
  lyrics_snow_wind: newSeasonal,
  lyrics_snow_music: newSeasonal,
  lyrics_snow_frost: updated(2, seasonal),
  lyrics_snow_glow: newSeasonal,
  lyrics_new_year_countdown: updated(7, seasonal),
  lyrics_new_year_fireworks: updated(4, seasonal),
  lyrics_new_year_firework_volume: updated(3, seasonal),
  lyrics_new_year_every_midnight: updated(2, seasonal),
  lyrics_new_year_lower_music: newSeasonal,
  lyrics_compact_snap: newBadge,
  space_gravity: updated(1),
  gravity_max_rotation: newBadge,
  gravity_rotation_speed: newBadge,
  gravity_bounce: newBadge,
  gravity_current_line: newBadge,
  "word-filter": updated(3),
  "manage-storage": updated(4),
  recording_details_cache: { revision: 1, parents: storage },
  playlist_recording_progress: updated(13, storage),
  ...Object.fromEntries(shortcutIds.map(id => [shortcutBadge(id), shortcut])),
  [shortcutBadge("translate")]: newBadge,
  [shortcutBadge("formatCheck")]: updated(5),
  [shortcutBadge("split")]: updated(4),
  liquid_glass: updated(1),
  "creator-pin-reset": newBadge,
  "creator-automation": newBadge,
  "creator-automation-start": updated(2, automation),
  ...Object.fromEntries(automationIds.map(key => [automationBadge(key), newAutomation])),
  [automationBadge("lyrics")]: updated(2, automation),
  [automationBadge("sections")]: updated(3, automation),
  [automationBadge("singers")]: updated(3, automation),
  [automationBadge("format")]: updated(2, automation),
  "creator-suggest-duet": updated(4, automation),
  "creator-duet-primary-share": updated(2, automation),
  "creator-auto-split": updated(6, automation),
  "auto-detect-bpm": updated(1, automation),
  "predictive": updated(1, automation),
  "fix-ing-splits": updated(4),
  "submission-playlist-kind": updated(2),
  "submission-playlist": updated(13),
  "submission-playlist-order": updated(2),
  "submission-playlist-minor": updated(3),
  "submission-playlist-schedule": updated(4),
  experimental_word_sync: updated(6),
  split_existing_words: updated(8),
  slide_sidebars: updated(6),
  lyrics_hide_npv_empty: updated(1),
  npv_ambience: updated(1),
  animated_covers: updated(1),
  cover_animation: updated(1),
  lyrics_interactive_menu: updated(2),
  lyrics_text_blur: updated(3),
  lyrics_sections: updated(4),
  "pinned-footer": updated(2),
  "diagnostic-log": updated(1),
  connection_status: updated(3),
  size: updated(4),
  ttml_creator: updated(1),
  recording_output: updated(3),
  auto_record: updated(8),
  recording_retry_missing: updated(6),
  reset: updated(1),
  "creator-romanization-view": updated(2),
  lyrics_translate: newBadge,
  romanized: updated(3),
  lyrics_translations: updated(3),
  romaji_as_written: updated(1),
  "source:lyssna": updated(1),
  lyrics_display_uncurated: updated(1),
  "source:unison": updated(3),
  "source:lrclib": updated(1),
  performanceIdleLayers: { revision: 1, parents: performanceSettings },
  lyssnaPerformanceFixes: updated(1, performanceSettings),
  disablePeek: updated(3),
  showPlaylistMenuCoverArt: updated(2),
  playlistOverrideFolderIds: updated(1),
  dragPlaylistColumns: updated(2),
  canvas_lyrics: updated(2),
  hideAccountMenuItem: updated(1),
  restoreOldShareMenu: updated(1),
  starryNightBottomBar: newBadge,
  deferMarketplaceCatalog: updated(4, performanceSettings),
  lyrics_visualiser: updated(1),
  lyrics_rainbow: updated(2),
};

const registered = Object.keys(revisions);
const noChildren: readonly string[] = [];
let submenus: Map<string, string[]> | undefined;

export function submenuBadgeIds(entryId: string): readonly string[] {
  if (!submenus) {
    submenus = new Map();
    for (const id of registered) {
      const parents = revisions[id].parents;
      if (!parents) continue;
      for (const parent of parents) {
        const children = submenus.get(parent);
        if (children) children.push(id);
        else submenus.set(parent, [id]);
      }
    }
  }
  return submenus.get(entryId) ?? noChildren;
}

type BadgeState = { version: string; revisions: Record<string, number>; pending: string[]; expires?: Record<string, number> };

const subscribers = createChangeListeners();
let state: BadgeState | undefined;
let pending: ReadonlySet<string> = new Set();
let expiryTimer: number | undefined;

function update(next: BadgeState, saved?: string | null) {
  window.clearTimeout(expiryTimer);
  const now = Date.now();
  const expires: Record<string, number> = {};
  let earliest = Infinity;
  const ids = next.pending.filter(id => {
    const deadline = next.expires?.[id];
    if (!isNumber(deadline) || !Number.isFinite(deadline)) return true;
    if (deadline <= now) return false;
    expires[id] = deadline;
    earliest = Math.min(earliest, deadline);
    return true;
  });
  state = { ...next, pending: ids, expires };
  pending = new Set(ids);
  if (Number.isFinite(earliest)) {
    expiryTimer = window.setTimeout(() => { if (state) update(state); }, Math.min(badgeLifetime, earliest - now));
  }
  try {
    const text = JSON.stringify(state);
    if (text !== saved) writeLocal(storageKey, text);
  } catch { /* Badges still work for the current session. */ }
  subscribers.notify();
}

export function initializeSettingsBadges(version: string | null | undefined) {
  if (!version) return;
  let previous = state;
  const saved = tryReadLocal(storageKey);
  if (saved) try {
    const history = JSON.parse(saved);
    if (history?.version && history.revisions && Array.isArray(history.pending)) {
      // Reuse the parsed map. Normalize malformed records before adding revisions.
      if (!isRecord(history.revisions)) history.revisions = { ...history.revisions };
      previous = history;
    }
  } catch { /* Missing or invalid history starts with the available build information. */ }
  const lastPublicBuild = !previous && tryReadLocal(lastPublicBuildKey);
  const sameBuild = previous?.version === version ? previous : undefined;
  const upgrading = !sameBuild && (previous || (lastPublicBuild && lastPublicBuild !== version));
  const ids = sameBuild ? sameBuild.pending.filter(id => Object.hasOwn(revisions, id)) : [];
  // Moving back to an older channel does not make a previously installed revision new again.
  const installed = previous?.revisions ?? {};
  for (const id of registered) {
    const { revision } = revisions[id];
    const prior = installed[id] ?? 0;
    if (isNumber(prior) && prior >= revision) continue;
    if (upgrading && revision > prior) ids.push(id);
    installed[id] = Math.max(revision, prior);
  }
  update({ version, revisions: installed, pending: ids, expires: sameBuild?.expires }, saved);
}

export const readSettingsBadges = () => pending;
export const settingsBadgeLabel = (id: string) => revisions[id]?.label ?? "New";
export const settingsBadgeExpiry = (id: string) => state?.expires?.[id];

export const subscribeSettingsBadges = subscribers.subscribe;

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
