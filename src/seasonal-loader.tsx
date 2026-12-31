import { ignoreFailure } from "./ignore-failure";
import { logDiagnostic, registerDiagnosticSampler } from "./diagnostics";
import { decompress, importModule } from "./inline-assets";
import { useEffect, useState } from "react";
import { onLyssnaProfile } from "./lyssna-account";
import { cappedFps, frameDue } from "./lyssna/frame-cap";
import { LyricAnimator } from "./lyssna/lyric-animator";
import { useNewYear } from "./new-year";
import { effectVolume, lowerNewYearMusic } from "./new-year-volume";
import { assetLoader } from "./optional-assets";
import { winterOffset } from "./seasonal-clock";
import { splitGraphemes } from "./segmentation";
import { preceding } from "./timeline";
import asset from "./seasonal-asset.json";

export const seasonalRuntime = {
  cappedFps, frameDue, LyricAnimator, preceding, effectVolume, lowerNewYearMusic, winterOffset, splitGraphemes,
};
type Effects = typeof import("./seasonal-effects");
type Props = Omit<Parameters<Effects["SeasonalEffects"]>[0], "season">;

const download = assetLoader(asset.path, asset.integrity, "master");
let loaded: Effects | undefined;
let pending: Promise<Effects> | undefined;

async function importEffects() {
  const compressed = await download();
  const effects = await importModule<Effects>(await decompress(compressed).blob());
  effects.connect(seasonalRuntime);
  loaded = effects;
  return effects;
}

function load() {
  return pending ??= importEffects().catch(error => {
    pending = undefined;
    throw error;
  });
}

export function preloadAdminEffects() {
  return onLyssnaProfile(profile => {
    if (profile.role === "admin") void load().catch(ignoreFailure);
  });
}

export function SeasonalEffects(props: Props) {
  const { view, settings, snowfall } = props;
  const enabled = settings.lyrics_new_year_countdown || settings.lyrics_new_year_fireworks;
  const season = useNewYear(view, enabled, settings.seasonal_utc_offset);
  const active = snowfall || (enabled && !!season.midnight);
  const [effects, setEffects] = useState(() => loaded);
  useEffect(() => registerDiagnosticSampler(() => {
    logDiagnostic?.("lyrics", "seasonal-effects", {
      countdown: settings.lyrics_new_year_countdown, fireworks: settings.lyrics_new_year_fireworks,
      spotifyOffsetMinutes: -new Date().getTimezoneOffset(),
      eventOffsetMinutes: settings.seasonal_utc_offset ?? winterOffset(Date.now()) ?? -new Date().getTimezoneOffset(),
      active: !!season.midnight, loaded: !!effects, hidden: view.document.hidden,
    });
  }), [settings, season.midnight, effects, view]);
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
