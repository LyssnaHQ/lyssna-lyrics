import { ignoreFailure } from "./ignore-failure";
import type { Line } from "./lyssna/types";
import { artistLabel, catalogueTrack } from "./spotify-song";
import { listen } from "./listen";
import { getLyricHost, type RecordingHost, type Track } from "./host";
import { enabledSources, readRecordingLyrics, songLyricSource } from "./lyric-sources";
import { hasTermsDecision } from "./terms-decision";
import { readLookupSettings } from "./lyric-lookup-settings";
import { normalizeIsrc, spotifyTrackMetadata } from "./spotify-track-metadata";

type Recording = {
  uri?: string;
  isrc?: string;
  durationMs?: number;
};
type Request = Recording & {
  respond: (result: ReturnType<typeof lookup>) => void;
};

type CompanionLine = Pick<Line, "start_ms" | "end_ms" | "text" | "background">;
const maxLines = 2000;
const requestEvent = "lyssna-lyrics:beatsaber-request";
let companionHost: RecordingHost | undefined;

async function lookup(host: RecordingHost, request: Recording) {
  const id = catalogueTrack.exec(request.uri ?? "")?.[1];
  const isrc = normalizeIsrc(request.isrc);
  if (!id && !isrc) return;

  const metadata = id ? await spotifyTrackMetadata(id) : undefined;
  const track: Track = id ? {
    id, title: metadata?.name ?? "", artists: artistLabel(metadata?.artists),
    album: metadata?.album?.name, cover: "", isrc: isrc ?? metadata?.external_ids?.isrc,
  } : { id: `spotify:local:::${isrc}`, title: "", artists: "", cover: "", local: true, isrc };
  const duration = metadata?.duration_ms ?? (Number.isFinite(request.durationMs) ? Number(request.durationMs) : 0);
  const settings = readLookupSettings();
  const sources = enabledSources(settings);
  const { lyrics } = await readRecordingLyrics(track, duration, id ? sources : sources.filter(source =>
    source === "lyssna" || source === "apple" || source === "lrcred"), host, {
    preferred: id ? songLyricSource(track) : undefined,
    timedOnly: true,
    appleSyncPreference: settings.lyrics_apple_sync_preference === "apple" ? "apple" : "off",
    displayUncurated: settings.lyrics_display_uncurated,
    allowLrcRedAi: settings.lrcred_allow_ai_syncs,
  });
  if (!lyrics?.synced || lyrics.instrumental) return;

  const offsetMs = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  const source = lyrics.lines;
  // Skip leading spacers before reserving the capped response buffer.
  let i = 0;
  while (i < source.length && !source[i]?.text.trim()) i++;
  const lines = new Array<CompanionLine>(Math.min(maxLines, source.length - i));
  let count = 0;
  for (; i < source.length && count < maxLines; i++) {
    const line = source[i];
    if (!line?.text.trim()) continue;
    lines[count++] = {
      start_ms: line.start_ms, end_ms: line.end_ms,
      text: line.text.slice(0, 512), background: line.background,
    };
  }
  lines.length = count;
  return { uri: request.uri || undefined, isrc, offsetMs, lines };
}

export function readBeatSaberLyrics(recording: Recording) {
  return hasTermsDecision("accepted") ? lookup(companionHost ??= getLyricHost(), recording) : Promise.resolve(undefined);
}

export function startBeatSaberLyrics(host: RecordingHost) {
  const respond = (event: Event) => {
    const request = (event as CustomEvent<Request>).detail;
    if (typeof request?.respond !== "function") return;
    request.respond(lookup(host, request).catch(ignoreFailure));
  };
  return listen(window, requestEvent, respond);
}
