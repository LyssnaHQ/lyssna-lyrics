import { onVisibilityChange } from "./listen";
import { ignoreFailure } from "./ignore-failure";
import { useEffect, useRef } from "react";
import type { Host } from "./host";
import { sendLyssnaExternalPlay, sendLyssnaPlay } from "./lyssna-api";
import type { Lyrics } from "./lyssna/types";
import { hasLyssnaSession, lyssnaAccess } from "./lyssna-account";

let currentTrack: string | undefined;
let playbackId: string | undefined;
let reported = false;

function syncListen(host: Host, isShown?: () => boolean) {
  const track = host.trackId();
  const playback = host.playbackId();
  // A control update for an already counted play needs no layout check.
  // An unseen area must not advance the playback identity on its own.
  if (isShown) {
    if (reported && track === currentTrack && (!playback || playback === playbackId)) return false;
    if (!isShown()) return false;
  }
  if (track !== currentTrack || (playback && playbackId && playback !== playbackId)) {
    reported = false;
    playbackId = undefined;
  }
  currentTrack = track;
  playbackId = playback || playbackId;
  return !reported;
}

export function trackLyssnaListens(host: Host) {
  syncListen(host);
  return host.watchControls(() => { syncListen(host); });
}

export function useLyssnaPlay(host: Host, trackId: string, songId: string | undefined, external: Lyrics["external"], playing: boolean, view: Window) {
  const externalId = external?.id;
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const area = marker.current?.closest<HTMLElement>(".lyrics-body, .lyssna-now-playing-lines, .lyrics-popout-lyrics");
    if (!area || (!songId && !externalId) || !playing) return;
    let visible = false;
    const isShown = () => area.isConnected &&
      area.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false;
    const report = () => {
      if (!visible || view.document.hidden || !host.playing() || !syncListen(host, isShown) || currentTrack !== trackId) return;
      reported = true;
      const listen = playbackId;
      // lyrics from outside Lyssna have no song: the play is counted for the install
      if (!songId) {
        if (externalId) sendLyssnaExternalPlay("apple_music", externalId);
        return;
      }
      if (hasLyssnaSession()) void lyssnaAccess().then((token) => {
        syncListen(host);
        if (currentTrack === trackId && playbackId === listen && visible && host.playing() && !view.document.hidden && isShown()) {
          sendLyssnaPlay(songId, token);
        }
      }).catch(ignoreFailure);
      else sendLyssnaPlay(songId);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting && entry.intersectionRatio > 0;
      report();
    });
    observer.observe(area);
    const stopVisibility = onVisibilityChange(report, view.document);
    const stop = host.watchControls(report);
    return () => {
      visible = false;
      observer.disconnect();
      stopVisibility();
      stop();
    };
  }, [host, trackId, songId, externalId, playing, view]);
  return marker;
}
