import { mediaReady } from "./canvas-media";
import { fetchSpotifyMedia } from "./spotify-media";
import type { WrappedVideo } from "./wrapped-data";
import { playSoftwareScene, type SoftwareScene } from "./wrapped-place-video";
import { assetLoader } from "./optional-assets";

const voiceDecoder = assetLoader("crates/wrapped-audio/wrapped-audio.wasm",
  "sha256-Pp7ahVfRWD6rK6YAryQwPHbKt3UKFukyoPuTtpAT5uI=");

type Profile = { id: number; mime_type: string; file_type: string; max_bitrate: number; video_codec?: string; audio_codec?: string };
type Manifest = {
  contents?: { profiles: Profile[]; segment_length?: number; encryption_infos?: unknown[];
    start_time_millis?: number; end_time_millis?: number }[];
  base_urls?: string[];
  initialization_template?: string;
  segment_template?: string;
  start_time_millis?: number;
  end_time_millis?: number;
};
type AudioDecoderExports = {
  memory: WebAssembly.Memory;
  prepare_input(length: number): number;
  decode(): number;
  output_ptr(): number;
};

const mime = (profile: Profile) => `${profile.mime_type}; codecs="${profile.video_codec ?? profile.audio_codec}"`;
const supported = (profile: Profile) => globalThis.MediaSource?.isTypeSupported(mime(profile));

async function decodeVoice(chunks: ArrayBuffer[], signal: AbortSignal) {
  const wasm = await voiceDecoder();
  signal.throwIfAborted();
  const { instance } = await WebAssembly.instantiate(wasm);
  signal.throwIfAborted();
  const engine = instance.exports as unknown as AudioDecoderExports;
  const length = chunks.reduce((sum, part) => sum + part.byteLength, 0);
  const pointer = engine.prepare_input(length);
  const input = new Uint8Array(engine.memory.buffer, pointer, length);
  let offset = 0;
  for (const chunk of chunks) {
    input.set(new Uint8Array(chunk), offset);
    offset += chunk.byteLength;
  }
  const decoded = engine.decode();
  if (!decoded) throw new Error("The artist’s voice couldn’t be decoded.");
  const wave = new Uint8Array(engine.memory.buffer, engine.output_ptr(), decoded).slice();
  return new Blob([wave], { type: "audio/wav" });
}

export async function loadWrappedVideo(element: HTMLVideoElement, clip: WrappedVideo, withVoice: boolean, signal: AbortSignal,
  output?: SoftwareScene) {
  function clearVideo() {
    element.pause();
    element.removeAttribute("src");
    element.load();
  }

  const directUrl = clip.url;
  if (directUrl) {
    const direct = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
    signal.addEventListener("abort", clearVideo, { once: true });
    try {
      await mediaReady(element, "loadeddata", direct, () => { element.src = directUrl; });
      signal.throwIfAborted();
      return { wave: undefined, voiceData: withVoice ? directUrl : undefined, voiceAvailable: withVoice, software: false };
    } catch (error) {
      signal.removeEventListener("abort", clearVideo);
      clearVideo();
      signal.throwIfAborted();
      if (!clip.id) throw error;
    }
  }

  const scene = output && !output.onEnd;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(24_000)]);
  const response = await fetchSpotifyMedia(`/manifests/v9/json/sources/${clip.id}/options/supports_drm`, deadline);
  if (!response.ok) throw new Error("Spotify’s video manifest is unavailable.");
  const manifest = await response.json() as Manifest;
  const content = manifest.contents?.[0];
  const bases = manifest.base_urls ?? [];
  const init = manifest.initialization_template;
  const segment = manifest.segment_template;
  const start = manifest.start_time_millis ?? content?.start_time_millis ?? 0;
  const end = manifest.end_time_millis ?? content?.end_time_millis ?? clip.ms ?? 0;
  const period = (content?.segment_length ?? 4) * 1_000;
  const count = Math.ceil((end - start) / period);
  if (!Array.isArray(content?.profiles) || !bases.length || !init || !segment || content.encryption_infos?.length ||
      !Number.isInteger(count) || count < 1 || count > 60 || start < 0 || end - start > (scene ? 180_000 : 90_000)) {
    throw new Error("This Wrapped video format is unavailable.");
  }

  const profiles = content.profiles.filter(profile => profile.file_type === "mp4" || profile.file_type === "webm")
    .sort((a, b) => b.max_bitrate - a.max_bitrate);
  const videoProfiles = profiles.filter(profile => profile.mime_type.startsWith("video/") && profile.video_codec);
  const native = videoProfiles.filter(supported);
  const software = output ? videoProfiles.filter(profile => /^avc[13]\./.test(profile.video_codec!)) : [];
  const candidates = native.length ? native : software;
  const picture = scene || !native.length
    ? candidates.find(profile => profile.max_bitrate <= (native.length ? 1_800_000 : 850_000)) ?? candidates.at(-1)
    : candidates[0];
  const audioProfiles = withVoice ? profiles.filter(profile => profile.mime_type === "audio/mp4" && profile.audio_codec) : [];
  const voice = audioProfiles.find(supported) ?? audioProfiles.find(profile => profile.audio_codec === "mp4a.40.2");
  if (!picture) throw new Error("This Spotify client can’t play the video format.");

  async function chunk(template: string, profile: Profile, millis = 0) {
    for (const base of bases) {
      try {
        const url = new URL(base + template.replaceAll("{{profile_id}}", String(profile.id))
          .replaceAll("{{file_type}}", profile.file_type).replaceAll("{{segment_timestamp}}", String(Math.round(millis / 1_000))));
        if (url.protocol !== "https:" || url.username || url.password || url.port ||
            !/\.(?:scdn\.co|spotifycdn\.com)$/.test(url.hostname)) continue;
        const part = await fetch(url, { credentials: "omit", redirect: "error", signal: deadline });
        if (!part.ok || Number(part.headers.get("content-length")) > 8 * 1024 * 1024) continue;
        const bytes = await part.arrayBuffer();
        if (bytes.byteLength <= 8 * 1024 * 1024) return bytes;
      } catch { deadline.throwIfAborted(); }
    }
    throw new Error("Spotify’s video segment is unavailable.");
  }

  async function load(profile: Profile) {
    const header = await chunk(init!, profile);
    if (/pssh|tenc|encv|enca/.test(new TextDecoder().decode(header))) throw new Error("This Wrapped video is encrypted.");
    const parts = [header];
    for (let first = 0; first < count; first += 5) {
      parts.push(...await Promise.all(Array.from({ length: Math.min(5, count - first) }, (_, index) =>
        chunk(segment!, profile, start + (first + index) * period))));
    }
    return parts;
  }

  const [videoParts, voiceParts] = await Promise.all([load(picture), voice && load(voice).catch(() => undefined)]);
  const audioInVideo = native.length && voice && voiceParts && supported(voice) ? voice : undefined;
  const separateVoice = () => voiceParts ? decodeVoice(voiceParts, deadline).catch(() => undefined) : undefined;
  async function playWithSoftware() {
    if (!output) throw new Error("Software video is unavailable.");
    const wave = await separateVoice();
    deadline.throwIfAborted();
    const replay = await playSoftwareScene(output, videoParts, signal);
    return { wave, voiceData: wave, voiceAvailable: !!wave, software: true, replay };
  }

  if (!native.length) return playWithSoftware();
  const wave = !audioInVideo ? await separateVoice() : undefined;
  deadline.throwIfAborted();
  const media = new MediaSource();
  const source = URL.createObjectURL(media);
  function detach() {
    URL.revokeObjectURL(source);
    clearVideo();
  }
  signal.addEventListener("abort", detach, { once: true });
  try {
    await mediaReady(media, "sourceopen", deadline, () => { element.src = source; });
    const videoBuffer = media.addSourceBuffer(mime(picture));
    async function append(buffer: SourceBuffer, parts: ArrayBuffer[]) {
      for (const part of parts) await mediaReady(buffer, "updateend", deadline, () => buffer.appendBuffer(part));
    }
    const audioBuffer = audioInVideo ? media.addSourceBuffer(mime(audioInVideo)) : undefined;
    await Promise.all([append(videoBuffer, videoParts), audioBuffer && append(audioBuffer, voiceParts!)]);
    media.endOfStream();
    if (element.error) throw new Error("Spotify's video couldn't be decoded.");
    if (!scene && element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await mediaReady(element, "loadeddata", AbortSignal.any([signal, AbortSignal.timeout(4_000)]));
    }
    const voiceData = wave ?? (audioInVideo && voiceParts ? new Blob(voiceParts, { type: audioInVideo.mime_type }) : undefined);
    return { wave, voiceData, voiceAvailable: !!voiceData, software: false };
  } catch (error) {
    signal.removeEventListener("abort", detach);
    detach();
    deadline.throwIfAborted();
    if (software.includes(picture)) return playWithSoftware();
    throw error;
  }
}
