import { catalogueTrack } from "../spotify-song";
type Fiber = { memoizedProps?: Record<string, unknown>; return?: Fiber; alternate?: Fiber; stateNode?: { current?: Fiber } };
export const rowSelector = ".main-trackList-trackListRow, [data-testid='tracklist-row']";
const unavailableSelector = "[aria-disabled='true'], [data-disabled], .main-trackList-trackListRow--disabled, .uWhqNrxEmH2qfzeRF1d2";

// React uses the same property name across rows from one renderer.
let fiberKey: string | undefined;

export function* rowProps(element: Element, limit: number, committed = false) {
  const fields = element as unknown as Record<string, unknown>;
  if (!fiberKey || !Object.hasOwn(fields, fiberKey)) {
    fiberKey = Object.keys(fields).find(key => key.startsWith("__reactFiber$"));
  }
  let fiber = fiberKey ? fields[fiberKey] as Fiber : undefined;
  // Persistent sort controls can still point at the previous React tree
  // immediately after a header click. Avoid this walk for scrolling rows.
  if (committed && fiber?.alternate) {
    let root = fiber;
    while (root.return) root = root.return;
    if (root.alternate && root.stateNode?.current === root.alternate) fiber = fiber.alternate;
  }
  for (; fiber && limit > 0; fiber = fiber.return, limit--) {
    if (fiber.memoizedProps) yield fiber.memoizedProps;
  }
}

export function findRowProps(element: Element, limit: number, matches: (props: Record<string, unknown>) => boolean) {
  for (const props of rowProps(element, limit)) {
    if (matches(props)) return props;
  }
}

export function spotifyTrackRow(row: HTMLElement, committed = false) {
  let unavailable = row.matches(unavailableSelector) || !!row.closest("[role='row'][aria-disabled='true']");
  let uri = row.dataset.uri;
  let context: string | undefined;
  let uid: string | undefined;
  let index: number | undefined;
  let restricted = false;
  // Unavailable tracks may render a plain title. Read the row component's
  // own track URI before relying on a link in the row.
  for (const props of rowProps(row, 8, committed)) {
    const item = props.item as { uri?: string; uid?: string } | undefined;
    const candidate = props.uri ?? item?.uri;
    if (typeof candidate !== "string" || !catalogueTrack.test(candidate)) continue;
    if (uri && catalogueTrack.test(uri) && uri !== candidate) break;
    uri = candidate;
    const rowUid = props.uid ?? item?.uid;
    if (typeof rowUid === "string") uid ??= rowUid;
    unavailable ||= props.isPlayable === false;
    if (typeof props.contextUri === "string") context ??= props.contextUri;
    if (typeof props.index === "number") index ??= props.index;
    restricted ||= !!(props.isArtistBanned || props.isBannedInContext || props.ageRestricted);
  }
  if (uri === undefined) {
    const link = row.querySelector<HTMLAnchorElement>("a[href^='/track/']");
    uri = link?.pathname.match(/^\/track\/([A-Za-z0-9]{22})$/)?.[0].replace("/track/", "spotify:track:");
  }
  if (uri && catalogueTrack.test(uri)) return { row, uri, uid, context, index, unavailable, restricted };
}
