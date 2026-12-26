export type PlaylistTrack = {
  uri?: string;
  uid?: string;
  isPlayable?: boolean;
  isBanned?: boolean;
  is19PlusOnly?: boolean;
  metadata?: Record<string, string>;
};

export type SkipTarget = { uri?: string; uid?: string; index?: number };
type QueueItem = { uri: string; uid: string; metadata?: Record<string, string> };

export function sortedQueue(items: (PlaylistTrack | null | undefined)[], target?: SkipTarget) {
  const indexed = target?.index === undefined ? undefined : items[target.index];
  const selected = target?.uid ? items.find(item => item?.uid === target.uid)
    : target?.uri && indexed?.uri !== target.uri ? items.find(item => item?.uri === target.uri) : indexed;
  if (!selected && (target?.uid || target?.uri || target?.index !== undefined)) throw new Error("The selected track moved.");

  const queue = new Array<QueueItem>(items.length);
  let count = 0;
  let index = selected ? -1 : 0;
  for (const item of items) {
    if (!item?.uri || item.isPlayable === false || item.isBanned || item.is19PlusOnly) continue;
    if (index < 0 && item === selected) index = count;
    queue[count] = {
      uri: item.uri, uid: item.uid || "lyssna-" + count,
      metadata: item.uri.startsWith("spotify:local:") ? { ...item.metadata, is_local: "true" } : item.metadata,
    };
    count++;
  }
  queue.length = count;
  if (!queue[index]) throw new Error("The selected track is unavailable.");
  return { queue, index };
}

export function localQueue<T extends PlaylistTrack>(target: T, data: {
  tracks: T[];
  replacements: ReadonlyMap<T, Pick<QueueItem, "uri" | "metadata">>;
}) {
  const originalByUid = new Map<string, T>();
  const items: QueueItem[] = [];
  let index = -1;
  for (let i = 0; i < data.tracks.length; i++) {
    const item = data.tracks[i];
    if (!item?.uri || item.isBanned || item.is19PlusOnly) continue;
    const replacement = data.replacements.get(item);
    if (item.isPlayable === false && !replacement) continue;
    // Local playback maps back to original rows, even when earlier rows were skipped.
    const uid = item.uid || "lyssna-" + i;
    if (index < 0 && item === target) index = items.length;
    originalByUid.set(uid, item);
    items.push({ uid, uri: replacement?.uri ?? item.uri, metadata: replacement?.metadata ?? item.metadata });
  }
  // A later duplicate can change which original a UID refers to.
  if (originalByUid.size !== items.length) index = items.findIndex(item => originalByUid.get(item.uid) === target);
  if (index < 0) throw new Error("The matched row is no longer in the playlist.");
  return { originalByUid, items, index };
}
