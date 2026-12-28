import { spotifyFiberKey } from "../spotify-fiber";
import { isNumber, isString } from "../value-types";
import { catalogueTrack, spotifySongUri } from "../spotify-song";

type Fiber = { memoizedProps?: Record<string, unknown>; return?: Fiber; alternate?: Fiber; stateNode?: { current?: Fiber } };
export const rowSelector = ".main-trackList-trackListRow, [data-testid='tracklist-row']";
const unavailableSelector = "[aria-disabled='true'], [data-disabled], .main-trackList-trackListRow--disabled, .uWhqNrxEmH2qfzeRF1d2";

// React uses the same property name across rows from one renderer.
let fiberKey: string | undefined;

function rowFiber(element: Element, committed: boolean) {
  const fields = element as unknown as Record<string, unknown>;
  if (!fiberKey || !Object.hasOwn(fields, fiberKey)) {
    fiberKey = spotifyFiberKey(element);
  }
  let fiber = fiberKey ? fields[fiberKey] as Fiber : undefined;
  // Persistent sort controls can still point at the previous React tree
  // immediately after a header click. Avoid this walk for scrolling rows.
  if (committed && fiber?.alternate) {
    let root = fiber;
    while (root.return) root = root.return;
    if (root.alternate && root.stateNode?.current === root.alternate) fiber = fiber.alternate;
  }
  return fiber;
}

export function* rowProps(element: Element, limit: number, committed = false) {
  for (let fiber = rowFiber(element, committed); fiber && limit > 0; fiber = fiber.return, limit--) {
    if (fiber.memoizedProps) yield fiber.memoizedProps;
  }
}

export function findRowProps(element: Element, limit: number, matches: (props: Record<string, unknown>) => boolean) {
  for (const props of rowProps(element, limit)) {
    if (matches(props)) return props;
  }
}

function readTrackRow(row: HTMLElement, committed: boolean) {
  let unavailable = false;
  const dataUri = row.dataset.uri;
  let uri = dataUri && catalogueTrack.test(dataUri) ? dataUri : undefined;
  let context: string | undefined;
  let uid: string | undefined;
  let index: number | undefined;
  let restricted = false;
  // Unavailable tracks may render a plain title. Read the row component's
  // own track URI before relying on a link in the row.
  let depth = 0;
  for (let fiber = rowFiber(row, committed); fiber && depth < 8; fiber = fiber.return, depth++) {
    const props = fiber.memoizedProps;
    if (!props) continue;
    const item = props.item as { uri?: string; uid?: string } | undefined;
    const candidate = props.uri ?? item?.uri;
    if (!isString(candidate)) continue;
    if (candidate !== uri) {
      if (!catalogueTrack.test(candidate)) continue;
      if (uri) break;
      uri = candidate;
    }
    const rowUid = props.uid ?? item?.uid;
    if (isString(rowUid)) uid ??= rowUid;
    unavailable ||= props.isPlayable === false;
    if (isString(props.contextUri)) context ??= props.contextUri;
    if (isNumber(props.index)) index ??= props.index;
    restricted ||= !!(props.isArtistBanned || props.isBannedInContext || props.ageRestricted);
  }
  if (!uri && dataUri === undefined) {
    const link = row.querySelector<HTMLAnchorElement>("a[href^='/track/']");
    const id = link?.pathname.match(/^\/track\/([A-Za-z0-9]{22})$/)?.[1];
    if (id) uri = spotifySongUri(id);
  }
  if (uri) return { row, uri, uid, context, index, unavailable, restricted };
}

// Playlist labels only need identity. Check DOM playback restrictions for
// actions that actually replace or play a track.
export function playlistTrackRow(row: HTMLElement, committed = false): { uri: string; uid?: string; context?: string } | undefined {
  return readTrackRow(row, committed);
}

export function spotifyTrackRow(row: HTMLElement, committed = false) {
  const track = readTrackRow(row, committed);
  if (track) track.unavailable ||= row.matches(unavailableSelector) || !!row.closest("[role='row'][aria-disabled='true']");
  return track;
}
