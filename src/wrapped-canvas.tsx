import { useLayoutEffect, useState } from "react";
import type { CanvasInfo, Host } from "./host";
import { createPortal } from "./host-dom";
import { CanvasArtwork, useCanvas } from "./spotify-artwork";

export function WrappedCanvas({ host, trackId, staging, target, onReady }: {
  host: Host;
  trackId: string;
  staging: HTMLElement;
  target: HTMLElement | null;
  onReady(trackId: string, ready: boolean): void;
}) {
  const info = useCanvas(host, trackId, true);
  const [unavailable, setUnavailable] = useState<CanvasInfo>();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [surface] = useState(() => {
    const element = staging.ownerDocument.createElement("div");
    element.className = "wrapped-canvas-layer";
    return element;
  });

  useLayoutEffect(() => {
    const destination = target?.isConnected ? target : staging;
    // Move the decoded video into the slide without restarting its MediaSource.
    if (surface.isConnected && typeof destination.moveBefore === "function") destination.moveBefore(surface, null);
    else destination.append(surface);
  }, [surface, staging, target]);
  useLayoutEffect(() => () => surface.remove(), [surface]);

  useLayoutEffect(() => {
    if (!video || info === unavailable) return;
    function reveal() {
      surface.dataset.ready = "";
      onReady(trackId, true);
    }
    function hide() {
      delete surface.dataset.ready;
      onReady(trackId, false);
    }
    video.addEventListener("loadeddata", reveal);
    video.addEventListener("emptied", hide);
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) reveal();
    return () => {
      video.removeEventListener("loadeddata", reveal);
      video.removeEventListener("emptied", hide);
      hide();
    };
  }, [info, onReady, surface, trackId, unavailable, video]);

  return info && info !== unavailable ? createPortal(<CanvasArtwork info={info} cover=""
    playing={!!target} preparing={target ? undefined : "wrapped"} onUnavailable={setUnavailable} onVideo={setVideo} />, surface) : null;
}
