import { focusFirstButton, focusWithoutScroll } from "./focus";
import { catalogueId } from "./spotify-song";
import { cancelEvent, preventDefault, stopPropagation } from "./listen";
import { motionPreference } from "./motion-preference";
import { dismissOnBackdrop } from "./backdrop";
import { createContext, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Award, ExternalLink, Music2, Play, UserRound, X } from "lucide-react";
import { getHost } from "./host";
import { createPortal } from "./host-dom";
import { readSettingFlag } from "./settings";
import { sheetSkeletonDocument } from "./song-sheet-skeleton";
import { findUnisonSpotifyTrack, readUnisonProfile, readUnisonSubmissions, unisonProfileUrl, unisonSongUrl,
  type UnisonSubmission } from "./unison-profile";
import type { Lyrics } from "./lyssna/types";

const site = "https://lyssna.org";
const songIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const sheetPath = /^\/(?:(?:song|u)\/[^/?#\\]+|me|[a-z0-9._-]{3,24}|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\/?$/i;

export function lyssnaSongUrl(songId: string) {
  return songIdPattern.test(songId) ? `${site}/song/${songId}` : undefined;
}

export function lyssnaProfileUrl(username: string) {
  return `${site}/${encodeURIComponent(username)}`;
}

type UnisonProfile = NonNullable<Lyrics["unison"]>;
type SheetTarget = string | UnisonProfile;

export function openCreditSheet(event: MouseEvent<HTMLAnchorElement>, open: ((target: SheetTarget) => void) | null,
  target: SheetTarget = event.currentTarget.href) {
  if (!open || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  preventDefault(event);
  open(target);
}

export const SongSheetContext = createContext<((target: SheetTarget) => void) | null>(null);

export function SongSheetScope({ children, container }: { children: ReactNode; container?: HTMLElement }) {
  const [target, setTarget] = useState<SheetTarget>();
  const close = useCallback(() => setTarget(undefined), []);
  const sheet = typeof target === "string" ? <SongSheet key={target} url={target} onClose={close} />
    : target && <UnisonProfileSheet key={`${target.submitter.keyId}:${target.videoId}`} profile={target} onClose={close} />;
  return <SongSheetContext.Provider value={setTarget}>
    {children}
    {sheet && (container ? createPortal(sheet, container) : sheet)}
  </SongSheetContext.Provider>;
}

function UnisonProfileSheet({ profile, onClose }: { profile: UnisonProfile; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [failedAvatar, setFailedAvatar] = useState<string>();
  const [details, setDetails] = useState<Awaited<ReturnType<typeof readUnisonProfile>> | null>(null);
  const [submissions, setSubmissions] = useState<Awaited<ReturnType<typeof readUnisonSubmissions>> | null>(null);
  const [playingSubmission, setPlayingSubmission] = useState<number>();
  const [playError, setPlayError] = useState<{ videoId: string; message: string }>();
  const playRequest = useRef<AbortController | undefined>(undefined);
  const { videoId, submitter } = profile;
  const { keyId } = submitter;
  const name = details?.displayName ?? submitter.displayName;
  const avatar = details?.avatar ?? submitter.avatar;
  const backdrop = details?.banner ?? avatar;
  const level = details?.level ?? submitter.level;
  const nextLevel = details?.nextLevel;
  const levelProgress = nextLevel ? nextLevel.progress / nextLevel.target * 100 : 0;
  const stats = [
    { label: "Songs synced", value: details?.songs },
    { label: "Upvotes", value: details?.upvotes },
    { label: "Badges", value: details?.badgeCount ?? submitter.badgeCount },
  ].filter(stat => stat.value !== undefined);
  const profileUrl = unisonProfileUrl(keyId, details?.handle);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => {
      playRequest.current?.abort();
      element.close();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)]);
    void readUnisonProfile(keyId, signal).catch(() => undefined).then(result => {
      if (!controller.signal.aborted) setDetails(result);
    });
    void readUnisonSubmissions(keyId, signal).catch(() => undefined).then(result => {
      if (!controller.signal.aborted) setSubmissions(result);
    });
    return () => controller.abort();
  }, [keyId]);

  async function playSubmission(song: UnisonSubmission) {
    if (playRequest.current) return;
    const controller = new AbortController();
    playRequest.current = controller;
    setPlayingSubmission(song.id);
    setPlayError(undefined);
    try {
      const host = getHost();
      const uri = await findUnisonSpotifyTrack(song, host, controller.signal);
      if (controller.signal.aborted) return;
      if (!uri) {
        setPlayError({ videoId: song.videoId, message: "Couldn't find this song on Spotify." });
        return;
      }
      await host.playTrack(uri);
      if (!controller.signal.aborted) onClose();
    } catch {
      if (!controller.signal.aborted) setPlayError({ videoId: song.videoId, message: "Spotify couldn't play this song." });
    } finally {
      playRequest.current = undefined;
      if (!controller.signal.aborted) setPlayingSubmission(undefined);
    }
  }

  return <dialog ref={dialog} className="lyssna-song-sheet lyssna-unison-profile-sheet" aria-labelledby={title}
    onCancel={(event) => { preventDefault(event); onClose(); }}
    {...dismissOnBackdrop(onClose)}
    onKeyDown={(event) => {
      if (event.key === "Escape") { cancelEvent(event); onClose(); }
      else if (event.key === "F11") stopPropagation(event);
    }}>
    <div className="lyssna-song-sheet-content lyssna-unison-profile-content">
      {backdrop && <img key={backdrop} className="lyssna-unison-profile-banner" src={backdrop} alt=""
        referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} />}
      <div className="lyssna-song-sheet-actions">
        <a href={profileUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Open in browser</a>
        <button type="button" onClick={onClose} aria-label="Close Unison profile" autoFocus><X size={18} /></button>
      </div>
      <div className="lyssna-unison-profile-scroll">
        <header className="lyssna-unison-profile-header">
          <div className="lyssna-unison-profile-info">
            <div className="lyssna-unison-profile-labels">
              <span>Unison</span>
              {details?.tier && <span className="lyssna-unison-tier">{details.tier}</span>}
            </div>
            <div className="lyssna-unison-profile-identity">
              <div className="lyssna-unison-avatar-ring" aria-hidden="true"
                style={nextLevel ? { background: `conic-gradient(#ffcf77 ${levelProgress}%, #ffffff26 0)` } : undefined}>
                <div className="lyssna-unison-profile-avatar">
                  {avatar && avatar !== failedAvatar ? <img src={avatar} alt="" referrerPolicy="no-referrer"
                    onError={() => setFailedAvatar(avatar)} /> : <UserRound size={28} />}
                </div>
              </div>
              <div>
                <h2 id={title}>{name}</h2>
                {details?.handle && <p>@{details.handle}</p>}
              </div>
            </div>
            {!!details?.badges.length && <ul className="lyssna-unison-profile-badges" aria-label="Featured badges">
              {details.badges.map(badge => <li key={badge.key} title={badge.name} aria-label={badge.name}>
                <img src={badge.image} alt="" decoding="async" referrerPolicy="no-referrer"
                  onError={event => { event.currentTarget.hidden = true; }} />
                <Award size={17} aria-hidden="true" />
              </li>)}
            </ul>}
            {stats.length > 0 && <dl className="lyssna-unison-profile-stats">
              {stats.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value?.toLocaleString()}</dd></div>)}
            </dl>}
          </div>
          <div className="lyssna-unison-profile-summary">
            {details?.rank !== undefined && <p className="lyssna-unison-standing">
              Ranked <strong>#{details.rank.toLocaleString()}</strong> among Unison curators
            </p>}
            {level !== undefined && <p className="lyssna-unison-profile-level">
              <strong>Level {level}</strong>
              {nextLevel && <span>{nextLevel.remaining.toLocaleString()} XP to level {level + 1}</span>}
            </p>}
            <a className="lyssna-unison-lyrics-link" href={unisonSongUrl(videoId)} target="_blank" rel="noopener noreferrer">
              Lyrics for this song on Unison <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </header>
        <div className="lyssna-unison-profile-body">
          {submissions?.length ? <section>
            <h3>Recent submissions</h3>
            <ul className="lyssna-unison-submissions">
              {submissions.map(song => <li key={song.id}><button type="button" onClick={() => void playSubmission(song)}
                disabled={playingSubmission !== undefined} aria-busy={playingSubmission === song.id || undefined}
                title={`Play ${song.title} in Spotify`}>
                <span className="lyssna-unison-submission-art" aria-hidden="true">
                  <img src={song.artwork} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                    onError={event => { event.currentTarget.hidden = true; }} />
                  <Music2 size={20} />
                </span>
                <span className="lyssna-unison-submission-name">
                  <strong>{song.title}</strong>
                  <small>{playingSubmission === song.id ? "Finding song..." : song.artist}</small>
                </span>
                {song.syncType && <small className="lyssna-unison-submission-sync">{song.syncType}</small>}
                <Play size={16} aria-hidden="true" />
              </button></li>)}
            </ul>
          </section> : null}
          {playError && <p role="status">{playError.message}{" "}
            <a className="lyssna-unison-lyrics-link" href={unisonSongUrl(playError.videoId)} target="_blank"
              rel="noopener noreferrer">Open on Unison <ExternalLink size={13} aria-hidden="true" /></a>
          </p>}
          {(details === null || submissions === null) && <p role="status">Loading Unison profile...</p>}
          {details !== null && submissions !== null && (!details || !submissions) &&
            <p role="status">Some profile details are unavailable here.</p>}
        </div>
      </div>
    </div>
  </dialog>;
}

function SongSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const [address, setAddress] = useState(() => `${url}?embed&client=spicetify&navigation=sheet&opened=${Date.now()}`);
  const visited = useRef([address]);
  const [page, setPage] = useState(url);
  const [status, setStatus] = useState<"loading" | "failed" | "ready">("loading");
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [reduceMotion] = useState(() => readSettingFlag("reduce_motion"));
  const target = new URL(address);
  const profile = !target.pathname.startsWith("/song/");
  const hasBack = !target.searchParams.has("opened");
  const pageName = profile ? "profile" : "song page";

  useLayoutEffect(() => {
    const element = dialog.current!;
    const buttons = actions.current!;
    const document = element.ownerDocument;
    const view = document.defaultView!;
    const titleBar = document.getElementById("global-nav-bar") ?? document.getElementById("body-drag-top");
    let previousFocus = document.activeElement;
    while (previousFocus?.shadowRoot?.activeElement) previousFocus = previousFocus.shadowRoot.activeElement;
    const syncTitleBar = () => {
      const bounds = titleBar?.getBoundingClientRect();
      const bottom = bounds?.height && !document.fullscreenElement ? bounds.bottom : 0;
      element.style.setProperty("--sheet-titlebar-end", `${bottom}px`);
    };
    const navigate = (next: string) => {
      setStatus("loading");
      setShowSkeleton(true);
      setAddress(next);
      setPage(site + new URL(next).pathname);
    };
    const syncActions = () => {
      const iframe = frame.current;
      if (!iframe?.contentWindow) return;
      const right = Math.ceil(iframe.getBoundingClientRect().right - buttons.getBoundingClientRect().left);
      iframe.contentWindow.postMessage({ type: "lyssna:sheet-actions", right }, site);
    };
    const receive = (event: MessageEvent) => {
      if (event.origin !== site || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "lyssna:sheet-close") onClose();
      if (event.data?.type === "lyssna:sheet-ready" && typeof event.data.path === "string" &&
          sheetPath.test(event.data.path)) {
        setStatus("ready");
        setPage(site + event.data.path);
        syncActions();
      }
      if (event.data?.type === "lyssna:sheet-navigate" && typeof event.data.href === "string") {
        let target: URL;
        try { target = new URL(event.data.href, site); }
        catch { return; }
        if (target.origin !== site || target.username || target.password || !sheetPath.test(target.pathname)) return;
        target.searchParams.set("embed", "");
        target.searchParams.set("client", "spicetify");
        target.searchParams.set("navigation", "sheet");
        target.searchParams.delete("opened");
        if (visited.current.at(-1) === target.href) return;
        visited.current.push(target.href);
        navigate(target.href);
      }
      if (event.data?.type === "lyssna:sheet-back" && visited.current.length > 1) {
        visited.current.pop();
        navigate(visited.current.at(-1)!);
      }
      if (event.data?.type === "lyssna:sheet-play" && typeof event.data.id === "string" &&
          catalogueId.test(event.data.id)) {
        const host = getHost();
        const id = event.data.id;
        void host.playTrack(`spotify:track:${id}`).then(
          () => { if (element.isConnected) onClose(); },
          () => { view.open(`https://open.spotify.com/track/${id}`, "_blank", "noopener,noreferrer"); },
        );
      }
    };
    view.addEventListener("message", receive);
    syncTitleBar();
    element.showPopover();
    focusFirstButton(buttons);
    document.addEventListener("fullscreenchange", syncTitleBar);
    const observer = new ResizeObserver(() => {
      syncTitleBar();
      syncActions();
    });
    observer.observe(element);
    observer.observe(buttons);
    if (titleBar) observer.observe(titleBar);
    return () => {
      observer.disconnect();
      document.removeEventListener("fullscreenchange", syncTitleBar);
      view.removeEventListener("message", receive);
      const restoreFocus = element.matches(":focus-within");
      if (element.matches(":popover-open")) element.hidePopover();
      if (restoreFocus && previousFocus instanceof view.HTMLElement && previousFocus.isConnected)
        focusWithoutScroll(previousFocus);
    };
  }, [onClose]);

  useEffect(() => {
    const view = dialog.current?.ownerDocument.defaultView;
    if (!view || status === "failed" || !showSkeleton) return;
    const activeFrame = frame.current;
    const animate = !reduceMotion && !motionPreference(view).matches;
    const timer = status === "loading"
      ? view.setTimeout(() => {
        if (frame.current === activeFrame) setStatus(current => current === "loading" ? "failed" : current);
      }, 8_000)
      : view.setTimeout(() => setShowSkeleton(false), animate ? 140 : 0);
    return () => view.clearTimeout(timer);
  }, [address, status, showSkeleton, reduceMotion]);

  return <div ref={dialog} className="lyssna-song-sheet" role="dialog" popover="manual" aria-label={`Lyssna ${pageName}`}
    onKeyDown={event => {
      if (event.key === "Escape") { cancelEvent(event); onClose(); }
      else if (event.key === "F11") stopPropagation(event);
    }}>
    <div className="lyssna-song-sheet-scrim" aria-hidden="true" onClick={onClose} />
    <div className="lyssna-song-sheet-content">
      <div className="lyssna-song-sheet-actions" ref={actions}>
        <a href={page} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Open in browser</a>
        <button type="button" onClick={onClose} aria-label={`Close Lyssna ${pageName}`}><X size={18} /></button>
      </div>
      {status === "loading" && <span className="lyssna-song-sheet-loading-label" role="status">Loading {pageName}…</span>}
      {status === "failed" && <p className="lyssna-song-sheet-error" role="status">
        The {pageName} couldn’t load here. You can open it in your browser.
      </p>}
      <iframe key={address} ref={frame} src={address} title={`Lyssna ${pageName}`} data-loading={status === "loading" || undefined}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
      {showSkeleton && status !== "failed" && <iframe className="lyssna-song-sheet-placeholder"
        title="" aria-hidden="true" tabIndex={-1} sandbox="" data-ready={status === "ready" || undefined}
        data-reduce-motion={reduceMotion || undefined} srcDoc={sheetSkeletonDocument(profile, hasBack, reduceMotion)} />}
    </div>
  </div>;
}
