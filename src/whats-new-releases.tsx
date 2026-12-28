import { isBoolean } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { showContextMenu } from "./anchored-popover";
import { cancelEvent } from "./listen";
import { cloneElement, Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement, type ReactNode, type RefObject } from "react";
import { CircleCheck, CirclePlus, Disc3, Play, RefreshCw, X } from "lucide-react";
import type { Host, SpotifyMenuProps } from "./host";
import { TrackArtwork } from "./spotify-artwork";
import { SpotifyReleaseMenuBoundary, SpotifyReleaseMenuScope, useSpotifyReleaseMenu } from "./spotify-release-menu-scope";
import { CatalogueLink } from "./track-metadata";
import type { SpotifyReleaseBadge } from "./whats-new-topbar";
import { release, releasePage, type Filter, type Release } from "./whats-new-feed";

function ResolvingTrackMenu({ host, loadTrack, onResolve, ...menuProps }: SpotifyMenuProps & {
  host: Host; loadTrack: () => Promise<string | null>; onResolve(uri: string | null): void;
}) {
  const { Menu, MenuItem } = host.spotifyMenus ?? {};
  useEffect(() => {
    let open = true;
    void loadTrack().then(uri => { if (open) onResolve(uri); });
    return () => { open = false; };
  }, [loadTrack, onResolve]);
  return Menu && MenuItem ? <Menu {...menuProps}><MenuItem disabled>Looking up track...</MenuItem></Menu> : null;
}

type MenuPosition = { x: number; y: number };

function menuPosition(event: MouseEvent<HTMLElement>): MenuPosition {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  const { left, bottom } = event.currentTarget.getBoundingClientRect();
  return { x: left, y: bottom };
}

function ReleaseFallbackMenu({ row, initial, label, actions }: {
  row: ReactElement<{ onContextMenu?: (event: MouseEvent<HTMLLIElement>) => void; children?: ReactNode }>;
  initial: RefObject<MenuPosition | undefined>;
  label: string;
  actions(): { label: string; run(): void }[];
}) {
  const [position, setPosition] = useState(() => initial.current);
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element || !position) return;
    showContextMenu(element, position, window);
  }, [position]);
  return cloneElement(row, {
    onContextMenu: event => {
      cancelEvent(event);
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      setPosition(menuPosition(event));
    },
  }, row.props.children, position && <div ref={menu} className="review-options" popover="auto" role="group" aria-label={label}>
    {actions().map(action => <button key={action.label} type="button" onClick={() => {
      menu.current?.hidePopover();
      action.run();
    }}>{action.label}</button>)}
  </div>);
}

const ReleaseRow = memo(function ReleaseRow({ item, host, saved, onSaved }: {
  item: Release; host: Host; saved?: boolean; onSaved(uri: string, saved: boolean): void;
}) {
  const [saving, setSaving] = useState(false);
  const [menuTrack, setMenuTrack] = useState<string | null>();
  const nativeMenu = useSpotifyReleaseMenu();
  const lastMenuPosition = useRef<MenuPosition>(undefined);
  const trackRequest = useRef<ReturnType<Host["albumTracks"]>>(undefined);
  const loadTracks = useCallback(() => trackRequest.current ??= host.albumTracks(item.uri).catch(error => {
    trackRequest.current = undefined;
    throw error;
  }), [host, item.uri]);
  const loadTrack = useCallback(() => loadTracks().then(tracks => {
    if (tracks.length === 1) return tracks[0].uri;
    let match: string | null = null;
    for (const track of tracks) {
      if (track.name.localeCompare(item.title, undefined, { sensitivity: "accent" })) continue;
      if (match !== null) return null;
      match = track.uri;
    }
    return match;
  }).catch(() => null), [loadTracks, item.title]);
  const action = saved ? "Remove from Your Library" : "Save to Your Library";
  const onMenuClose = () => {
    const library = host.spotifyLibrary;
    if (saved === undefined || !library) return;
    void library.contains(item.uri).then(([stored]) => {
      if (isBoolean(stored)) onSaved(item.uri, stored);
    }).catch(ignoreFailure);
  };
  const toggle = async () => {
    const library = host.spotifyLibrary;
    if (!library) return;
    setSaving(true);
    try {
      const options = { uris: [item.uri] };
      if (saved) await library.remove(options);
      else await library.add(options);
      onSaved(item.uri, !saved);
    } catch {
      host.notifyError("Couldn't update Your Library. Try again.");
    } finally {
      setSaving(false);
    }
  };
  const play = () => void host.playTrack(item.uri).catch(() => host.notifyError("Spotify couldn't play this release."));
  const album = item.kind !== "Episode";
  const namedArtists = item.artists.filter(artist => artist.name);
  const row = <li className="whats-new-release">
    <button type="button" className="whats-new-cover" aria-label={`Open ${item.title}`} onClick={() => host.navigate(item.path)}>
      <TrackArtwork src={item.cover} loading="lazy" />
    </button>
    <div className="whats-new-release-text">
      <CatalogueLink host={host} uri={item.uri} className="whats-new-title">{item.title}</CatalogueLink>
      {album && namedArtists.length > 0 && <span title={namedArtists.map(artist => artist.name).join(", ")}>{namedArtists.map(({ uri, name }, index) =>
        <Fragment key={`${uri ?? name}:${index}`}>{index > 0 && ", "}<CatalogueLink host={host} uri={uri}>{name}</CatalogueLink></Fragment>,
      )}</span>}
      {item.byline && <span>{item.byline}</span>}
      <small>{album ? <CatalogueLink host={host} uri={item.uri}>{item.kind}</CatalogueLink> : item.kind}{item.date && ` · ${item.date}`}</small>
    </div>
    <div className="whats-new-release-actions">
      {saved !== undefined && <button type="button" className={`review-icon${saved ? " saved" : ""}`} disabled={saving}
        aria-label={`${action} · ${item.title}`} title={action} onClick={() => void toggle()}>
        {saved ? <CircleCheck size={17} /> : <CirclePlus size={17} />}
      </button>}
      {item.playable && <button type="button" className="review-icon whats-new-release-play" aria-label={`Play ${item.title}`} title="Play"
        onClick={play}>
        <Play size={16} fill="currentColor" />
      </button>}
    </div>
  </li>;
  const fallback = <ReleaseFallbackMenu row={row} initial={lastMenuPosition} label={`Actions for ${item.title}`} actions={() => [
    { label: "Open in Spotify", run: () => host.navigate(item.path) },
    ...(item.playable ? [{ label: "Play", run: play }] : []),
    ...(item.playable && host.queueSpotifyItems ? [{
      label: "Add to queue",
      run: () => void (album ? loadTracks().then(tracks => tracks.map(track => track.uri))
        : Promise.resolve([item.uri]))
        .then(uris => host.queueSpotifyItems?.(uris))
        .catch(() => host.notifyError("Spotify couldn't add this release to the queue.")),
    }] : []),
    ...(saved !== undefined && !saving ? [{ label: action, run: () => void toggle() }] : []),
    { label: "Copy Spotify link", run: () => void host.copyText(`https://open.spotify.com${item.path}`)
      .catch(() => host.notifyError("Couldn't copy the Spotify link.")) },
  ]} />;
  const { RightClickMenu, AlbumMenu, TrackMenu, Menu, MenuItem } = host.spotifyMenus ?? {};
  if (!nativeMenu || !RightClickMenu || !AlbumMenu || !album) return fallback;
  const menuArtists = item.artists.flatMap(({ uri }) => uri ? [{ uri }] : []);
  const menu = menuTrack && TrackMenu ? <TrackMenu uri={menuTrack} saveTrackUri={menuTrack} albumUri={item.uri} artists={menuArtists} />
    : menuTrack === undefined && TrackMenu && Menu && MenuItem && item.kind === "Single"
      ? <ResolvingTrackMenu host={host} loadTrack={loadTrack} onResolve={setMenuTrack} />
      : <AlbumMenu uri={item.uri} artistUri={menuArtists[0]?.uri} isInLibrary={saved} />;
  return <SpotifyReleaseMenuBoundary fallback={fallback}>
    <RightClickMenu onHide={onMenuClose} menu={menu}>
      {cloneElement(row, { onContextMenuCapture: (event: MouseEvent<HTMLLIElement>) => { lastMenuPosition.current = menuPosition(event); } })}
    </RightClickMenu>
  </SpotifyReleaseMenuBoundary>;
});

const filters: [Filter, string][] = [["all", "All"], ["ALBUM", "Music"], ["EPISODE", "Podcasts & Shows"]];

export function WhatsNewPanel({ host, active, openNative, releaseBadge, onClose }: {
  host: Host; active: boolean; openNative(): void; releaseBadge?: SpotifyReleaseBadge; onClose(): void;
}) {
  const scroll = useRef<HTMLElement>(null);
  return <aside className="review-panel whats-new-panel spotify-releases" ref={scroll} aria-label="What's New">
    <header className="review-head">
      <h3>What's New</h3>
      <button type="button" className="review-icon" aria-label="Close What's New" title="Close" onClick={onClose}><X size={17} /></button>
    </header>
    <WhatsNewReleases host={host} active={active} scroll={scroll} openNative={openNative} releaseBadge={releaseBadge} />
  </aside>;
}

function WhatsNewReleases({ host, active, scroll, openNative, releaseBadge }: {
  host: Host; active: boolean; scroll: RefObject<HTMLElement | null>; openNative(): void; releaseBadge?: SpotifyReleaseBadge;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState(() => new Map<string, Release>());
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [nextOffset, setNextOffset] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failedOffset, setFailedOffset] = useState<number>();
  const request = useRef(0);
  const pending = useRef(false);
  const last = useRef<{ filter: Filter; fetchedAt: number } | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async (offset: number) => {
    if (offset && pending.current) return;
    const id = ++request.current;
    pending.current = true;
    setBusy(true);
    setFailedOffset(undefined);
    if (!offset) setNextOffset(undefined);
    try {
      const feed = await releasePage(host, offset, filter);
      if (id !== request.current) return;
      const batch = feed.items.map(release).filter((item): item is Release => !!item);
      setItems(before => {
        // Overlapping pages replace metadata without changing the first position.
        const updated = new Map(offset ? before : undefined);
        for (const item of batch) updated.set(item.uri, item);
        return updated;
      });
      last.current = { filter, fetchedAt: Date.now() };
      setNextOffset(feed.next);
      const library = host.spotifyLibrary;
      if (library && typeof library.contains === "function" && typeof library.add === "function" &&
        typeof library.remove === "function" && batch.length) {
        void library.contains(...batch.map(item => item.uri)).then(states => {
          if (id !== request.current || !Array.isArray(states)) return;
          setSaved(current => {
            const updated = { ...current };
            for (let i = 0; i < batch.length; i++) updated[batch[i].uri] = !!states[i];
            return updated;
          });
        }).catch(ignoreFailure);
      }
      const { unseen } = feed;
      const seen = !unseen.length || await host.markWhatsNewSeen(unseen).then(() => true, () => false);
      if (seen && id === request.current) releaseBadge?.markSeen(unseen, !offset && filter === "all");
    } catch {
      if (id === request.current) setFailedOffset(offset);
    } finally {
      if (id === request.current) {
        setBusy(false);
        pending.current = false;
      }
    }
  }, [host, filter, releaseBadge]);

  useEffect(() => {
    if (!active) return;
    const changed = last.current?.filter !== filter;
    if (changed) setItems(new Map());
    if (changed || releaseBadge?.hasNewReleases() || Date.now() - (last.current?.fetchedAt ?? 0) >= 5 * 60_000) void load(0);
  }, [active, filter, load, releaseBadge]);
  useEffect(() => {
    if (!active || busy || nextOffset === undefined || failedOffset !== undefined || !end.current || !scroll.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void load(nextOffset);
    }, { root: scroll.current });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [active, busy, failedOffset, load, nextOffset, scroll]);

  const onSaved = useCallback((uri: string, stored: boolean) => {
    setSaved(before => before[uri] === stored ? before : { ...before, [uri]: stored });
  }, []);
  const groups = useMemo(() => {
    const fresh: ReactElement[] = [];
    const earlier: ReactElement[] = [];
    for (const item of items.values()) {
      const group = item.fresh ? fresh : earlier;
      group.push(<ReleaseRow key={item.uri} item={item} host={host} saved={saved[item.uri]} onSaved={onSaved} />);
    }
    const render = (title: string, rows: ReactElement[]) => rows.length > 0 && <section className="whats-new-group">
      <h4>{title}</h4>
      <ul className="review-list">{rows}</ul>
    </section>;
    return <>{render("New", fresh)}{render("Earlier", earlier)}</>;
  }, [items, host, saved, onSaved]);

  return <SpotifyReleaseMenuScope active={active}><div className="whats-new-pane" hidden={!active}>
    <div className="whats-new-controls">
      <div className="review-choice" role="group" aria-label="Release type">
        {filters.map(([id, name]) => <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? "active" : ""}
          onClick={() => setFilter(id)}>{name}</button>)}
      </div>
      <button type="button" className="review-icon" aria-label="Refresh releases" title="Refresh releases" disabled={busy}
        onClick={() => void load(0)}><RefreshCw size={15} /></button>
    </div>
    {groups}
    {busy && <p className="review-empty" role="status">Loading releases...</p>}
    {failedOffset !== undefined ? <div className="whats-new-message">
      <p role="alert">Couldn't load Spotify releases.</p>
      <div className="review-buttons"><button onClick={() => void load(failedOffset)}>Retry</button>
        <button onClick={openNative}>Open Spotify feed</button></div>
    </div> : !busy && !items.size && nextOffset === undefined && <p className="review-empty"><Disc3 size={14} /> No releases here yet.</p>}
    {nextOffset !== undefined && <div ref={end} className="whats-new-list-end" aria-hidden="true" />}
  </div></SpotifyReleaseMenuScope>;
}
