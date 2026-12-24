import { useEffect, useState } from "react";
import { onLyssnaProfile } from "./lyssna-account";
import { cappedFps, frameDue } from "./lyssna/frame-cap";
import { LyricAnimator } from "./lyssna/lyric-animator";
import { useNewYear } from "./new-year";
import { effectVolume, lowerNewYearMusic } from "./new-year-volume";
import { assetLoader } from "./optional-assets";
import { preceding } from "./playback";
import asset from "./seasonal-asset.json";

export const seasonalRuntime = { cappedFps, frameDue, LyricAnimator, preceding, effectVolume, lowerNewYearMusic };
type Effects = typeof import("./seasonal-effects");
type Props = Omit<Parameters<Effects["SeasonalEffects"]>[0], "season">;

const download = assetLoader(asset.path, asset.integrity, "master");
let loaded: Effects | undefined;
let pending: Promise<Effects> | undefined;

async function importEffects() {
  const compressed = await download();
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const url = URL.createObjectURL(new Blob([await new Response(stream).arrayBuffer()], { type: "text/javascript" }));
  try {
    const effects: Effects = await import(/* @vite-ignore */ url);
    effects.connect(seasonalRuntime);
    loaded = effects;
    return effects;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function load() {
  return pending ??= importEffects().catch(error => {
    pending = undefined;
    throw error;
  });
}

export function preloadAdminEffects() {
  return onLyssnaProfile(profile => {
    if (profile.role === "admin") void load().catch(() => {});
  });
}

export function SeasonalEffects(props: Props) {
  const { view, settings, snowfall } = props;
  const enabled = settings.lyrics_new_year_countdown || settings.lyrics_new_year_fireworks;
  const season = useNewYear(view, enabled);
  const active = snowfall || (enabled && !!season.midnight);
  const [effects, setEffects] = useState(() => loaded);
  useEffect(() => {
    if (!active || effects) return;
    let disposed = false;
    let timer = 0;
    function request() {
      load().then(module => {
        if (!disposed) setEffects(module);
      }).catch(() => {
        if (!disposed) timer = view.setTimeout(request, 60_000);
      });
    }
    request();
    return () => {
      disposed = true;
      view.clearTimeout(timer);
    };
  }, [active, effects, view]);

  if (!active || !effects) return null;
  return <>
    <style>{effects.styles}</style>
    <effects.SeasonalEffects {...props} season={season} />
  </>;
}
