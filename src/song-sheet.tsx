import { createContext, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, X } from "lucide-react";
import { getHost } from "./host";
import { createPortal } from "./host-dom";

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
  const pageName = new URL(address).pathname.startsWith("/u/") ? "profile" : "song page";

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
    const timer = view.setTimeout(() => setStatus("failed"), 8_000);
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
        view.clearTimeout(timer);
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
        setAddress(target.href);
      }
      if (event.data?.type === "lyssna:sheet-back" && visited.current.length > 1) {
        visited.current.pop();
        setAddress(visited.current.at(-1)!);
      }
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
      view.clearTimeout(timer);
      const restoreFocus = element.matches(":focus-within");
      if (element.matches(":popover-open")) element.hidePopover();
      if (restoreFocus && previousFocus instanceof view.HTMLElement && previousFocus.isConnected)
        previousFocus.focus({ preventScroll: true });
    };
  }, [onClose]);

  return <div ref={dialog} className="lyssna-song-sheet" role="dialog" popover="manual" aria-label={`Lyssna ${pageName}`}
    onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
      else if (event.key === "F11") event.stopPropagation();
    }}>
    <div className="lyssna-song-sheet-scrim" aria-hidden="true" onClick={onClose} />
    <div className="lyssna-song-sheet-content">
      <div className="lyssna-song-sheet-actions" ref={actions}>
        <a href={page} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Open in browser</a>
        <button type="button" onClick={onClose} aria-label={`Close Lyssna ${pageName}`}><X size={18} /></button>
      </div>
      {status !== "ready" && <p role="status">{status === "loading" ? `Loading ${pageName}…`
        : `The ${pageName} couldn’t load here. You can open it in your browser.`}</p>}
      <iframe key={address} ref={frame} src={address} title={`Lyssna ${pageName}`}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
    </div>
  </div>;
}
