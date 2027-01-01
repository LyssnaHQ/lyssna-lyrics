import { ignoreFailure } from "./ignore-failure";
import { focusWithoutScroll } from "./focus";
import { preferredPanel } from "./enhancements/features/peek-controls";
import type { Host, Track } from "./host";
import { isLocalArtwork } from "./lyssna/local-artwork";

const panelContent = '[data-testid="NPV_Panel_OpenDiv"]';
const panelBody = ".main-nowPlayingView-panel";
const nativePreview = '[data-testid="lyrics-npv-section"]';
const trackVisual = '[data-testid="track-visual-enhancement"]';
const canvasSurface = '[data-canvas-surface], .main-nowPlayingView-canvasVisualEnhancement, .canvasVideoContainerNPV';
const nowPlayingWidget = '[data-testid="now-playing-widget"], [data-testid="now-playing-widget-v2"], .main-nowPlayingWidget-nowPlaying';

export function findPlaybarCover(page: ParentNode = document) {
  return page.querySelector<HTMLElement>(
    `:is(${nowPlayingWidget}) .cover-art:has(> img)`,
  );
}

export function findLocalPlaybarArtwork(track: Track, playbar: Element) {
  const cover = findPlaybarCover(playbar);
  const widget = cover?.closest(nowPlayingWidget);
  const image = cover?.querySelector<HTMLImageElement>(":scope > img");
  if (!widget || !image?.complete || !image.naturalWidth) return;
  const url = image.currentSrc || image.src;
  if (!isLocalArtwork(url)) return;
  const title = widget.querySelector('[data-testid="context-item-link"], .main-trackInfo-name')?.textContent?.trim();
  const artist = widget.querySelector('[data-testid="now-playing-widget-v2-byline"], .main-trackInfo-artists')?.textContent?.trim();
  const labels = title && artist ? [] : Array.from(widget.querySelector(".main-nowPlayingWidget-trackInfo")?.children ?? [],
    child => child.textContent.trim());
  const matchesTitle = title ? title === track.title : labels.includes(track.title);
  const matchesText = (text: string | undefined) => !!text && (text === track.artist || text === track.artists);
  const matchesArtist = artist ? matchesText(artist) : labels.some(matchesText);
  if (matchesTitle && matchesArtist) return url;
}

export function findNowPlayingCover(panel: HTMLElement | null) {
  if (!panel || panel.classList.contains("lyssna-npv-expanded-panel") || panel.querySelector(canvasSurface)) return null;
  return panel.querySelector<HTMLElement>(
    ':is([data-testid="cover-art-slot"], .main-nowPlayingView-coverArtContainer):has(img):not(:has(video:not(.lyssna-spotify-motion-cover video)))',
  );
}

function findPanel() {
  return preferredPanel(document,
    `aside.NowPlayingView, aside[aria-label="Now playing view" i], aside#Desktop_PanelContainer_Id:has(${panelContent}, ${panelBody}, ${trackVisual}, [data-canvas-surface], [data-testid="cover-art-slot"]), .now-playing-view, ${panelContent}`);
}

// Disable Peek keeps Spotify's native panel mounted so its toggle still
// works. A hidden panel must not count as an open Lyssna rendering target.
function hiddenPeek(panel: HTMLElement) {
  return document.documentElement.classList.contains("spotify-plus-disable-peek") &&
    !!panel.closest('[data-spotify-plus-peek-hidden="true"], .Root__right-sidebar-peek.Root__right-sidebar-collapsed, .Root__right-sidebar-peekContent[aria-hidden="true"]');
}

export function findNowPlaying() {
  const panel = findPanel();
  return panel && !hiddenPeek(panel) ? panel : null;
}

function userVideo(video: HTMLVideoElement) {
  const page = video.ownerDocument;
  return video.controls || !!video.srcObject || video === page.pictureInPictureElement || video === page.fullscreenElement;
}

/** Keep native videos attached while covered. A panel and its artwork can
 * hide the same Canvas, so only the last one to uncover it should resume it. */
export function nowPlayingMedia(isPlaying: () => boolean) {
  let hidden: HTMLElement | null = null;
  let overlay: HTMLElement | null = null;
  type Paused = { source: string; loop: boolean };
  const paused = new Map<HTMLVideoElement, Paused>();
  let resuming = false;
  function source(video: HTMLVideoElement) {
    // The artwork container can also host a user-controlled player.
    if (userVideo(video)) return;
    return video.currentSrc || video.src;
  }
  function decorative(video: HTMLVideoElement) {
    return video.muted && video.loop && !!video.closest(canvasSurface);
  }
  function covered(video: HTMLVideoElement) {
    return overlay?.contains(video) || (hidden?.contains(video) && decorative(video));
  }
  function pause(video: HTMLVideoElement) {
    if (video.paused || !covered(video)) return;
    const url = source(video);
    if (!url) return;
    paused.set(video, { source: url, loop: decorative(video) });
    video.pause();
  }
  function onPlay(event: Event) {
    if (event.target instanceof HTMLVideoElement) pause(event.target);
  }
  function ownsPause(video: HTMLVideoElement, saved: Paused) {
    return video.isConnected && video.paused && !video.ended && saved.source === source(video) &&
      (!saved.loop || decorative(video));
  }
  function resumeVisible() {
    resuming = false;
    for (const [video, saved] of paused) {
      const resume = ownsPause(video, saved);
      if (resume && covered(video)) continue;
      paused.delete(video);
      if (resume && isPlaying()) void video.play().catch(ignoreFailure);
    }
  }
  function watch(previous: HTMLElement | null, next: HTMLElement | null) {
    if (previous !== next) {
      if (previous && previous !== hidden && previous !== overlay) {
        previous.removeEventListener("play", onPlay, true);
        previous.removeEventListener("playing", onPlay, true);
      }
      next?.addEventListener("play", onPlay, true);
      next?.addEventListener("playing", onPlay, true);
    }
    // A panel move can uncover a video and place it under another cover
    // in the same commit. Resume only after both placements have settled.
    if (!resuming && paused.size) for (const [video, saved] of paused) {
      if (covered(video) && ownsPause(video, saved)) continue;
      resuming = true;
      queueMicrotask(resumeVisible);
      break;
    }
    if (hidden?.isConnected) for (const video of hidden.getElementsByTagName("video")) pause(video);
    if (overlay?.isConnected && !hidden?.contains(overlay))
      for (const video of overlay.getElementsByTagName("video")) pause(video);
  }
  function setHidden(next: HTMLElement | null) {
    const previous = hidden;
    hidden = next;
    watch(previous, next);
  }
  const artwork = nowPlayingArtwork(next => {
    const previous = overlay;
    overlay = next;
    watch(previous, next);
  });
  return {
    artwork,
    sync(panel = findPanel()) {
      const peek = panel && hiddenPeek(panel);
      // Expanded lyrics hide only the native content. Keep our card mounted.
      const expanded = panel?.matches(".lyssna-npv-expanded-panel:not(.lyssna-npv-hide-lyrics)");
      setHidden(peek || expanded ? panel : null);
      return peek ? null : panel;
    },
    dispose() {
      artwork.dispose();
      setHidden(null);
    },
  };
}

export type SidebarMotionVideo = (panel: HTMLElement) => HTMLVideoElement | undefined;

export function nowPlayingVideo(panel: HTMLElement, motionVideo?: SidebarMotionVideo) {
  // This collection stays live across track and layout changes.
  const videos = panel.getElementsByTagName("video");
  return () => {
    if (panel.classList.contains("lyssna-npv-expanded-panel")) return;
    let canvas = false;
    let still: HTMLVideoElement | undefined;
    for (const video of videos) {
      if (!video.closest(canvasSurface)) continue;
      canvas = true;
      // Spotify can retain a paused or loading element beside the new
      // Canvas. Decorative video wrappers can legitimately be aria-hidden.
      if (video.error || video.readyState < video.HAVE_CURRENT_DATA || userVideo(video) ||
          video.closest("[hidden], .lyssna-npv-album-artwork")) continue;
      if (!video.paused && !video.ended) return video;
      still ??= video;
    }
    return canvas ? still : motionVideo?.(panel);
  };
}

export function placeNowPlayingPreview(panel: HTMLElement, preview: HTMLElement) {
  function move(parent: Element, before: ChildNode | null = null) {
    // Keep focus and running lyric animations when toggling expansion or
    // moving a live card next to Spotify's late-mounted preview.
    if (preview.isConnected && parent.isConnected && typeof parent.moveBefore === "function")
      return parent.moveBefore(preview, before);
    const focused = preview.isConnected && preview.ownerDocument.activeElement;
    const restore = focused instanceof HTMLElement && preview.contains(focused);
    parent.insertBefore(preview, before);
    if (restore && focused.isConnected) focusWithoutScroll(focused);
  }
  if (preview.classList.contains("lyssna-npv-expanded")) {
    if (preview.parentElement !== panel) move(panel);
    return;
  }
  const stock = panel.querySelector(nativePreview);
  if (stock?.parentElement) {
    if (stock.previousElementSibling !== preview) move(stock.parentElement, stock);
    return;
  }

  const content = panel.querySelector(panelBody) ?? panel.querySelector(panelContent) ?? panel;
  // When Spotify has no preview for the track, place ours after the song
  // header or artwork, ahead of the sidebar's other sections.
  const header = content.querySelector(`.main-nowPlayingView-nowPlayingWidget, .main-trackInfo-container, ${trackVisual}, [data-testid="cover-art-slot"], [data-canvas-surface]`);
  let section = header;
  while (section?.parentElement && section.parentElement !== content) section = section.parentElement;
  if (section?.parentElement === content) {
    if (section.nextElementSibling !== preview) move(content, section.nextSibling);
  } else if (preview.parentElement !== content) move(content);
}

export function nowPlayingArtistCard(host: Host) {
  let active: { layout: Element; name: HTMLAnchorElement; pathname: string; artistUri: string; intact(): boolean; clear(): void } | undefined;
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
      const pathname = name?.pathname;
      const details = name?.parentElement;
      const layout = details?.parentElement;
      const current = active && layout === active.layout && active.name === name && active.intact() ? active : undefined;
      if (current && current.pathname === pathname) return;
      const id = pathname?.match(/\/artist\/([A-Za-z0-9]{22})\/?$/)?.[1];
      const artistUri = id && `spotify:artist:${id}`;
      if (current && current.artistUri === artistUri) return;
      clear();

      if (!name || !pathname || !artistUri || !layout || !details) return;
      const portrait = details.previousElementSibling;
      const stats = details.querySelector(":scope > div:has(> button)");
      const bio = stats?.nextElementSibling;
      if (!stats || !bio || !portrait?.querySelector("button")) return;

      const track = host.track();
      const photo = prepared?.artistUri === artistUri ? prepared :
        preparePhoto(artistUri, track?.artistUri === artistUri && !track.local ? track.id : undefined);
      if (!photo) return;

      const { image, ready } = photo;
      const parts = [
        [layout, "layout"], [portrait, "portrait"], [details, "details"],
        [name, "name"], [stats, "stats"], [bio, "bio"],
      ] as const;
      const entry = active = {
        layout, name, pathname, artistUri,
        intact() {
          for (const [element] of parts) if (!layout.contains(element)) return false;
          return true;
        },
        clear() {
          image.remove();
          for (const [element, part] of parts) element.classList.remove(`lyssna-npv-artist-${part}`);
        },
      };
      function show() {
        if (active !== entry || !layout?.isConnected || !entry.intact()) return;
        for (const [element, part] of parts) element.classList.add(`lyssna-npv-artist-${part}`);
        portrait?.append(image);
      }
      if (image.complete && image.naturalWidth) show();
      else void ready.then((loaded) => { if (loaded) show(); });
    },
    dispose: stop,
  };
}

function nowPlayingArtwork(setOverlay: (surface: HTMLElement | null) => void) {
  let shown: { surface: HTMLElement; cover: string; image: HTMLImageElement } | undefined;

  function update() {
    if (!shown) return;
    const { surface, image } = shown;
    // Reserve the square on the first layout. Keep the native visual in
    // that crop until the cover loads, and undo the reservation on error.
    const attached = image.parentElement === surface;
    surface.classList.toggle("lyssna-npv-album-slot", attached && (!image.complete || !!image.naturalWidth));
    if (attached && !image.complete) return;
    const ready = attached && !!image.naturalWidth;
    surface.classList.toggle("lyssna-npv-album-artwork", ready);
    setOverlay(ready ? surface : null);
  }

  function clear() {
    if (!shown) return;
    const { surface, image } = shown;
    shown = undefined;
    image.removeEventListener("load", update);
    image.removeEventListener("error", update);
    surface.classList.remove("lyssna-npv-album-artwork", "lyssna-npv-album-slot");
    image.remove();
    setOverlay(null);
  }

  return {
    sync(panel?: HTMLElement | null, cover?: string) {
      const canvas = cover ? panel?.querySelector<HTMLElement>(canvasSurface) : undefined;
      const surface = canvas?.closest<HTMLElement>(`div:has(> ${trackVisual})`) ??
        canvas?.closest<HTMLElement>(".main-nowPlayingView-canvasContainer, .main-nowPlayingView-coverArtContainer") ??
        (canvas instanceof HTMLVideoElement ? canvas.parentElement : canvas);
      if (!surface || !cover) return clear();
      for (const video of surface.getElementsByTagName("video")) if (userVideo(video)) return clear();
      if (shown && (shown.surface !== surface || shown.image.parentElement !== surface)) clear();
      if (shown?.cover === cover) return;
      if (!shown) {
        const image = surface.ownerDocument.createElement("img");
        image.className = "lyssna-npv-album-cover";
        image.alt = "Album artwork";
        image.decoding = "async";
        image.addEventListener("load", update);
        image.addEventListener("error", update);
        shown = { surface, cover, image };
        surface.append(image);
      }
      // Keep the square slot and paused Canvas through a cover change.
      // A failed replacement gives the surface back to Spotify.
      shown.cover = cover;
      shown.image.src = cover;
      update();
    },
    dispose: clear,
  };
}
