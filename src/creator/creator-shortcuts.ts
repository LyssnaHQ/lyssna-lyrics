import { storedShortcutGroups, type Shortcut } from "./preference-ids";

export { shortcutAvailable, type Shortcut } from "./preference-ids";

export type ShortcutPins = {
  hidden: ReadonlySet<Shortcut>;
  change: (hidden: Set<Shortcut>) => void;
};
export const shortcutKey = "lyssna.ttml-unpinned-shortcuts";

export function readHiddenShortcuts(saved: string | null) {
  const hidden = new Set<Shortcut>();
  try {
    const ids: unknown = JSON.parse(saved ?? "[]");
    if (Array.isArray(ids)) {
      for (const [, group] of storedShortcutGroups) for (const id of group) if (ids.includes(id)) hidden.add(id);
    }
  } catch { /* Fall back to the complete toolbar. */ }
  return hidden;
}
