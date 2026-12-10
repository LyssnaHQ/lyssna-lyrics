export const lastPublicBuildKey = "lyssna-lyrics.v1.last-public-build";
const storageKey = "lyssna-lyrics.v1.settings-badges";

// Use the SettingRow key or source:<id>. Increment its revision when it changes for users.
const revisions: Record<string, { revision: number; label?: "Updated" }> = {
  "creator-romanization-view": { revision: 1 },
  romanized: { revision: 1, label: "Updated" },
  lyrics_translations: { revision: 1, label: "Updated" },
  romaji_as_written: { revision: 1, label: "Updated" },
  "source:unison": { revision: 1 },
};

type BadgeState = { version: string; revisions: Record<string, number>; pending: string[] };

const subscribers = new Set<() => void>();
let state: BadgeState | undefined;
let pending: ReadonlySet<string> = new Set();

function update(next: BadgeState) {
  state = next;
  pending = new Set(next.pending);
  try { localStorage.setItem(storageKey, JSON.stringify(next)); }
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
  update({ version, revisions: installedRevisions, pending: ids });
}

export const readSettingsBadges = () => pending;
export const settingsBadgeLabel = (id: string) => revisions[id]?.label ?? "New";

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
