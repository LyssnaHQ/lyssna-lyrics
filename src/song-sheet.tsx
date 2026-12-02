import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ExternalLink, X } from "lucide-react";
import { getHost } from "./host";
import { createPortal } from "./host-dom";
import { readSettings } from "./settings";
import { sheetSkeletonDocument } from "./song-sheet-skeleton";

const site = "https://lyssna.org";
const songIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const trackIdPattern = /^[A-Za-z0-9]{22}$/;
const sheetPath = /^\/(?:song|u)\/[^/?#\\]+\/?$/;

export function lyssnaSongUrl(songId: string) {
  return songIdPattern.test(songId) ? `${site}/song/${songId}` : undefined;
}

export function lyssnaProfileUrl(username: string) {
  return `${site}/u/${encodeURIComponent(username)}`;
}

export const SongSheetContext = createContext<((url: string) => void) | null>(null);

export function SongSheetScope({ children, container }: { children: ReactNode; container?: HTMLElement }) {
  const [url, setUrl] = useState<string>();
  const close = useCallback(() => setUrl(undefined), []);
  const sheet = url && <SongSheet key={url} url={url} onClose={close} />;
  return <SongSheetContext.Provider value={setUrl}>
    {children}
    {sheet && (container ? createPortal(sheet, container) : sheet)}
  </SongSheetContext.Provider>;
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
  const [reduceMotion] = useState(() => readSettings().reduce_motion);
  const target = new URL(address);
  const profile = target.pathname.startsWith("/u/");
  const hasBack = visited.current.length > 1;
  const pageName = profile ? "profile" : "song page";

  const navigate = useCallback((next: string) => {
    setStatus("loading");
    setShowSkeleton(true);
    setAddress(next);
    setPage(site + new URL(next).pathname);
  }, []);

  const goBack = useCallback(() => {
    if (visited.current.length <= 1) return;
    visited.current.pop();
    navigate(visited.current.at(-1)!);
  }, [navigate]);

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
    const syncActions = () => {
      const iframe = frame.current;
      if (!iframe?.contentWindow) return;
      const frameBounds = iframe.getBoundingClientRect();
      const actionBounds = buttons.getBoundingClientRect();
      // Use the smallest accepted inset when the buttons sit above the iframe.
      const right = actionBounds.bottom <= frameBounds.top ? 1 : Math.ceil(frameBounds.right - actionBounds.left);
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
        // Profile embeds use the plugin's Back button in the reserved header.
        if (target.pathname.startsWith("/u/")) target.searchParams.set("opened", "");
        else target.searchParams.delete("opened");
        if (visited.current.at(-1) === target.href) return;
        visited.current.push(target.href);
        navigate(target.href);
      }
      if (event.data?.type === "lyssna:sheet-back") goBack();
      if (event.data?.type === "lyssna:sheet-play" && typeof event.data.id === "string" &&
          trackIdPattern.test(event.data.id)) {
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
    buttons.querySelector("button")?.focus({ preventScroll: true });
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
        previousFocus.focus({ preventScroll: true });
    };
  }, [goBack, navigate, onClose]);

  useEffect(() => {
    const view = dialog.current?.ownerDocument.defaultView;
    if (!view || status === "failed" || !showSkeleton) return;
    const activeFrame = frame.current;
    const animate = !reduceMotion && !view.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = status === "loading"
      ? view.setTimeout(() => {
        if (frame.current === activeFrame) setStatus(current => current === "loading" ? "failed" : current);
      }, 8_000)
      : view.setTimeout(() => setShowSkeleton(false), animate ? 140 : 0);
    return () => view.clearTimeout(timer);
  }, [address, status, showSkeleton, reduceMotion]);

  return <div ref={dialog} className="lyssna-song-sheet" role="dialog" popover="manual" aria-label={`Lyssna ${pageName}`}
    onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
      else if (event.key === "F11") event.stopPropagation();
    }}>
    <div className="lyssna-song-sheet-scrim" aria-hidden="true" onClick={onClose} />
    <div className="lyssna-song-sheet-content" data-profile={profile || undefined}>
      <div className="lyssna-song-sheet-toolbar">
        {profile && hasBack && <button type="button" className="lyssna-song-sheet-back" onClick={() => {
          actions.current?.querySelector("button")?.focus({ preventScroll: true });
          goBack();
        }}><ChevronLeft size={15} /> Back</button>}
        <div className="lyssna-song-sheet-actions" ref={actions}>
          <a href={page} target="_blank" rel="noopener noreferrer" aria-label="Open in browser" title="Open in browser">
            <ExternalLink size={15} /> <span>Open in browser</span>
          </a>
          <button type="button" onClick={onClose} aria-label={`Close Lyssna ${pageName}`}><X size={18} /></button>
        </div>
      </div>
      <div className="lyssna-song-sheet-page">
        {status === "loading" && <span className="lyssna-song-sheet-loading-label" role="status">Loading {pageName}…</span>}
        {status === "failed" && <p className="lyssna-song-sheet-error" role="status">
          The {pageName} couldn’t load here. You can open it in your browser.
        </p>}
        <iframe key={address} ref={frame} src={address} title={`Lyssna ${pageName}`} data-loading={status === "loading" || undefined}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
        {showSkeleton && status !== "failed" && <iframe className="lyssna-song-sheet-placeholder"
          title="" aria-hidden="true" tabIndex={-1} sandbox="" data-ready={status === "ready" || undefined}
          data-reduce-motion={reduceMotion || undefined} srcDoc={sheetSkeletonDocument(profile, !profile && hasBack, reduceMotion)} />}
      </div>
    </div>
  </div>;
}
