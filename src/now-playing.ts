import type { Host, Track } from "./host";
import { isLocalArtwork } from "./lyssna/local-artwork";

const panelContent = '[data-testid="NPV_Panel_OpenDiv"]';
const panelBody = ".main-nowPlayingView-panel";
const nativePreview = '[data-testid="lyrics-npv-section"]';
const trackVisual = '[data-testid="track-visual-enhancement"]';
const canvasSurface = '[data-canvas-surface], .main-nowPlayingView-canvasVisualEnhancement, .canvasVideoContainerNPV';
const nowPlayingWidget = '[data-testid="now-playing-widget"], [data-testid="now-playing-widget-v2"], .main-nowPlayingWidget-nowPlaying';

export function findPlaybarCover(page: Document = document) {
  return page.querySelector<HTMLElement>(
    `:is(${nowPlayingWidget}) .cover-art:has(> img)`,
  );
}

export function findLocalPlaybarArtwork(track: Track) {
  const cover = findPlaybarCover();
  const widget = cover?.closest(nowPlayingWidget);
  const image = cover?.querySelector<HTMLImageElement>(":scope > img");
  if (!widget || !image?.complete || !image.naturalWidth) return;
  const url = image.currentSrc || image.src;
  if (!isLocalArtwork(url)) return;
  const info = widget.querySelector(".main-nowPlayingWidget-trackInfo");
  const title = widget.querySelector('[data-testid="context-item-link"], .main-trackInfo-name')?.textContent?.trim();
  const artist = widget.querySelector('[data-testid="now-playing-widget-v2-byline"], .main-trackInfo-artists')?.textContent?.trim();
  const labels = Array.from(info?.children ?? [], child => child.textContent.trim());
  const matchesTitle = title ? title === track.title : labels.includes(track.title);
  const matchesText = (text: string | undefined) => !!text && (text === track.artist || text === track.artists);
  const matchesArtist = artist ? matchesText(artist) : labels.some(matchesText);
  if (matchesTitle && matchesArtist) return url;
}

export function findNowPlayingCover(panel: HTMLElement | null) {
  if (!panel || panel.querySelector(canvasSurface)) return null;
  return panel.querySelector<HTMLElement>(
    ':is([data-testid="cover-art-slot"], .main-nowPlayingView-coverArtContainer):has(img):not(:has(video:not(.lyssna-spotify-motion-cover video)))',
  );
}

function findPanel() {
  return document.querySelector<HTMLElement>(
    `aside.NowPlayingView, aside[aria-label="Now playing view" i], aside#Desktop_PanelContainer_Id:has(${panelContent}, ${panelBody}, ${trackVisual}, [data-canvas-surface], [data-testid="cover-art-slot"]), .now-playing-view`,
  ) ?? document.querySelector<HTMLElement>(panelContent);
}

// Disable Peek keeps Spotify's native panel mounted so its toggle still
// works. A hidden panel must not count as an open Lyssna rendering target.
function hiddenPeek(panel: HTMLElement) {
  return document.documentElement.classList.contains("spotify-plus-disable-peek") &&
    !!panel.closest('[data-spotify-plus-peek-hidden="true"], .Root__right-sidebar-peek.Root__right-sidebar-collapsed, .Root__right-sidebar-peekContent[aria-hidden="true"]');
}

// Spotify owns the grid. Animate only the space it just gave the panel,
// leaving its saved width and the user's resize handle alone.
export function slideNowPlaying(main: HTMLElement, reduceMotion: () => boolean) {
  let previous = main.getBoundingClientRect();
  let viewport = window.innerWidth;
  let slide: Animation[] = [];
  const stop = () => {
    for (const animation of slide) {
      animation.onfinish = null;
      animation.cancel();
    }
    slide = [];
  };
  const observer = new ResizeObserver(() => {
    const bounds = main.getBoundingClientRect();
    const space = previous.right - bounds.right;
    const resized = viewport !== window.innerWidth || previous.left !== bounds.left;
    previous = bounds;
    viewport = window.innerWidth;
    if (slide.length) {
      if (resized || (space < -2 && !findNowPlaying())) stop();
      return;
    }
    // Ignore library changes, manual drags and Spotify's collapsed Peek.
    if (resized || space < 120 || !bounds.width || reduceMotion() ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const panel = findNowPlaying();
    const sidebar = panel?.closest<HTMLElement>(".Root__right-sidebar") ?? panel;
    if (!sidebar || Math.abs(sidebar.offsetWidth - space) > 64) return;
    const margin = parseFloat(getComputedStyle(main).marginRight) || 0;
    const timing = { duration: 420, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
    slide = [
      main.animate([{ marginRight: (margin - space) + "px" }, { marginRight: margin + "px" }], timing),
      sidebar.animate([{ translate: space + "px" }, { translate: "0px" }], timing),
    ];
    slide[0].onfinish = stop;
  });
  observer.observe(main);
  return () => {
    observer.disconnect();
    stop();
  };
}

export function findNowPlaying() {
  const panel = findPanel();
  return panel && !hiddenPeek(panel) ? panel : null;
}

/** Spotify can start a new Canvas on every track even inside a hidden Peek.
 * Leave its media source attached and resume only loops we paused. */
export function nowPlayingPeek(isPlaying: () => boolean) {
  let hidden: HTMLElement | null = null;
  const paused = new WeakMap<HTMLVideoElement, string>();
  function decorative(video: HTMLVideoElement) {
    return video.muted && video.loop && !video.controls && !video.srcObject &&
      video !== video.ownerDocument.pictureInPictureElement && !!video.closest(canvasSurface);
  }
  function pause(video: HTMLVideoElement) {
    if (video.paused || !decorative(video)) return;
    paused.set(video, video.currentSrc || video.src);
    video.pause();
  }
  function onPlay(event: Event) {
    if (event.target instanceof HTMLVideoElement) pause(event.target);
  }
  function release() {
    if (!hidden) return;
    hidden.removeEventListener("play", onPlay, true);
    hidden.removeEventListener("playing", onPlay, true);
    for (const video of hidden.querySelectorAll("video")) {
      if (paused.get(video) === (video.currentSrc || video.src) && video.isConnected && video.paused &&
          decorative(video) && isPlaying() && !video.closest(".lyssna-npv-album-artwork"))
        void video.play().catch(() => {});
      paused.delete(video);
    }
    hidden = null;
  }
  return {
    sync() {
      const panel = findPanel();
      const next = panel && hiddenPeek(panel) ? panel : null;
      if (hidden !== next) {
        release();
        hidden = next;
        hidden?.addEventListener("play", onPlay, true);
        hidden?.addEventListener("playing", onPlay, true);
      }
      hidden?.querySelectorAll("video").forEach(pause);
      return hidden ? null : panel;
    },
    dispose: release,
  };
}

export function nowPlayingCanvas(panel: HTMLElement) {
  if (panel.classList.contains("lyssna-npv-expanded-panel")) return;
  const video = panel.querySelector<HTMLVideoElement>(`:is(${canvasSurface}) video, video:is(${canvasSurface})`);
  if (video && video.readyState >= video.HAVE_CURRENT_DATA && !video.closest(".lyssna-npv-album-artwork")) return video;
}

export function placeNowPlayingPreview(panel: HTMLElement, preview: HTMLElement) {
  const stock = panel.querySelector(nativePreview);
  if (stock) {
    if (stock.previousElementSibling !== preview) stock.before(preview);
    return;
  }

  const content = panel.querySelector(panelBody) ?? panel.querySelector(panelContent) ?? panel;
  // When Spotify has no preview for the track, place ours after the song
  // header or artwork, ahead of the sidebar's other sections.
  const header = content.querySelector(`.main-nowPlayingView-nowPlayingWidget, .main-trackInfo-container, ${trackVisual}, [data-testid="cover-art-slot"], [data-canvas-surface]`);
  let section = header;
  while (section?.parentElement && section.parentElement !== content) section = section.parentElement;
  if (section?.parentElement === content) {
    if (section.nextElementSibling !== preview) section.after(preview);
  } else if (preview.parentElement !== content) content.append(preview);
}

export function nowPlayingArtistCard(host: Host) {
  let active: { layout: Element; name: HTMLAnchorElement; artistUri: string; parts: Element[]; clear(): void } | undefined;
  function clear() {
    active?.clear();
    active = undefined;
  }

  function preparePhoto(artistUri: string, trackId?: string) {
    const photo = host.artistGalleryPhoto(artistUri, trackId);
    if (!photo) return;
    const image = new Image();
    image.className = "lyssna-npv-artist-photo";
    image.alt = "";
    image.decoding = "async";
    const ready = photo.then(async (url) => {
      if (!url) return false;
      image.src = url;
      await image.decode();
      return true;
    }).catch(() => false);
    return { artistUri, image, ready };
  }

  let prepared: ReturnType<typeof preparePhoto>;
  function prefetch() {
    const track = host.track();
    const artistUri = track?.artistUri;
    if (artistUri === prepared?.artistUri) return;
    const photo = prepared = artistUri ? preparePhoto(artistUri, track?.local ? undefined : track?.id) : undefined;
    if (photo) void photo.ready.then((loaded) => {
      if (!loaded && prepared === photo) prepared = undefined;
    });
  }
  let unwatch: (() => void) | undefined;
  function stop() {
    unwatch?.();
    unwatch = undefined;
    clear();
    prepared = undefined;
  }

  return {
    sync(panel: HTMLElement | null) {
      if (!panel) return stop();
      if (!unwatch) {
        unwatch = host.watch(prefetch);
        prefetch();
      }
      const section = panel.querySelector(":is(.main-nowPlayingView-aboutArtist, .main-nowPlayingView-aboutArtistV2)");
      const name = section?.querySelector<HTMLAnchorElement>('a[href*="/artist/"]');
      const id = name?.pathname.match(/\/artist\/([A-Za-z0-9]{22})\/?$/)?.[1];
      const details = name?.parentElement;
      const layout = details?.parentElement;
      const artistUri = id && `spotify:artist:${id}`;
      if (active && layout === active.layout && active.name === name && active.artistUri === artistUri &&
          active.parts.every((part) => layout.contains(part))) return;
      clear();

      const portrait = details?.previousElementSibling;
      const stats = Array.from(details?.children ?? []).find((element) => element.matches("div:has(> button)"));
      const bio = stats?.nextElementSibling;
      if (!name || !artistUri || !layout || !details || !portrait?.querySelector("button") || !stats || !bio) return;

      const track = host.track();
      const photo = prepared?.artistUri === artistUri ? prepared :
        preparePhoto(artistUri, track?.artistUri === artistUri && !track.local ? track.id : undefined);
      if (!photo) return;

      const { image, ready } = photo;
      const parts = [
        [layout, "layout"], [portrait, "portrait"], [details, "details"],
        [name, "name"], [stats, "stats"], [bio, "bio"],
      ] as const;
      const entry = active = { layout, name, artistUri, parts: parts.map(([element]) => element), clear() {
        image.remove();
        for (const [element, part] of parts) element.classList.remove(`lyssna-npv-artist-${part}`);
      } };
      function show() {
        if (active !== entry || !layout?.isConnected || !entry.parts.every((part) => layout.contains(part))) return;
        for (const [element, part] of parts) element.classList.add(`lyssna-npv-artist-${part}`);
        portrait?.append(image);
      }
      if (image.complete && image.naturalWidth) show();
      else void ready.then((loaded) => { if (loaded) show(); });
    },
    dispose: stop,
  };
}

export function nowPlayingArtwork(isPlaying: () => boolean) {
  let shown: { surface: HTMLElement; cover: string; image: HTMLImageElement; clear(): void } | undefined;

  function clear() {
    shown?.clear();
    shown = undefined;
  }

  return {
    sync(panel?: HTMLElement | null, cover?: string) {
      const canvas = cover ? panel?.querySelector<HTMLElement>(canvasSurface) : undefined;
      const surface = canvas?.closest<HTMLElement>(`div:has(> ${trackVisual})`) ??
        canvas?.closest<HTMLElement>(".main-nowPlayingView-canvasContainer, .main-nowPlayingView-coverArtContainer") ??
        (canvas instanceof HTMLVideoElement ? canvas.parentElement : canvas);
      if (shown && shown.surface === surface && shown.cover === cover && shown.image.parentElement === surface) return;
      clear();
      if (!surface || !cover) return;

      const image = surface.ownerDocument.createElement("img");
      image.className = "lyssna-npv-album-cover";
      image.alt = "Album artwork";
      image.decoding = "async";
      const paused = new Set<HTMLVideoElement>();
      function pause(video: HTMLVideoElement) {
        if (video.paused) return;
        paused.add(video);
        video.pause();
      }
      const onPlay = (event: Event) => {
        if (event.target instanceof HTMLVideoElement) pause(event.target);
      };
      const show = () => {
        if (shown?.image !== image || !image.naturalWidth) return;
        surface.classList.add("lyssna-npv-album-artwork");
        surface.addEventListener("play", onPlay, true);
        surface.querySelectorAll("video").forEach(pause);
      };
      shown = { surface, cover, image, clear() {
        image.removeEventListener("load", show);
        surface.removeEventListener("play", onPlay, true);
        surface.classList.remove("lyssna-npv-album-artwork");
        image.remove();
        if (isPlaying()) for (const video of paused) {
          if (video.isConnected) void video.play().catch(() => {});
        }
      } };
      image.addEventListener("load", show);
      image.src = cover;
      surface.append(image);
      if (image.complete) show();
    },
    dispose: clear,
  };
}
