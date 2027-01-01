import { onAbort } from "./listen";
import { ignoreFailure } from "./ignore-failure";
import { fetchSpotifyMedia } from "./spotify-media";
type Profile = { id: number; file_type: string; video_codec?: string; video_height?: number; video_bitrate?: number; max_bitrate?: number };
type Timing = { start_time_millis?: number; end_time_millis?: number; segment_length?: number };
type Manifest = Timing & {
  base_urls?: string[];
  initialization_template?: string;
  segment_template?: string;
  contents?: (Timing & { profiles?: Profile[]; encryption_infos?: unknown[] })[];
};

async function getManifest(fileId: string, signal: AbortSignal, priority: () => RequestPriority) {
  const response = await fetchSpotifyMedia((authenticated) =>
    `/manifests/v9/${authenticated ? "json/sources" : "unauth/json/sources"}/${fileId}/options/supports_drm`, signal, priority);
  if (!response.ok) throw new Error(`Canvas manifest HTTP ${response.status}`);
  return await response.json() as Manifest;
}

export function mediaReady(target: EventTarget, name: string, signal: AbortSignal, action?: () => void) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const listeners = new AbortController();
    function settle(error?: unknown) {
      listeners.abort();
      if (error) reject(error);
      else resolve();
    }
    const options = { once: true, signal: listeners.signal };
    target.addEventListener(name, () => settle(), options);
    target.addEventListener("error", () => settle(new Error("Canvas playback failed")), options);
    signal.addEventListener("abort", () => settle(signal.reason), options);
    try { action?.(); }
    catch (error) { settle(error); }
  });
}

export function canStreamCanvas(fileId?: string): fileId is string {
  return !!fileId && /^[a-f0-9]{16,80}$/i.test(fileId) && typeof globalThis.MediaSource?.isTypeSupported === "function";
}

export function videoCanvas(type?: string) {
  return !type || /^VIDEO(?:_|$)/i.test(type);
}

export function canvasUrl(value?: string, type?: string) {
  if (!value || !videoCanvas(type)) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password &&
        /\.(?:scdn\.co|spotifycdn\.(?:com|net))$/i.test(url.hostname)) return url.href;
  } catch { /* Keep the cover when Spotify has no usable Canvas URL. */ }
}

// A successful download need not produce a decodable frame. Keep watching
// for playback errors after startup, but only time the first visible load.
export function watchCanvasVideo(video: HTMLVideoElement, onError: () => void) {
  const page = video.ownerDocument;
  const view = page.defaultView ?? window;
  let timer: number | undefined;
  let delay: number;
  function ready() {
    view.clearTimeout(timer);
    page.removeEventListener("visibilitychange", schedule);
    video.removeEventListener("loadeddata", ready);
  }
  function stop() {
    ready();
    video.removeEventListener("error", fail);
  }
  function fail() {
    stop();
    onError();
  }
  function schedule() {
    view.clearTimeout(timer);
    if (!page.hidden) timer = view.setTimeout(() => {
      if (page.hidden) return;
      if (video.readyState < video.HAVE_CURRENT_DATA) fail();
      else ready();
    }, delay);
  }
  function waitForFrame(ms: number) {
    delay = ms;
    video.addEventListener("loadeddata", ready);
    page.addEventListener("visibilitychange", schedule);
    schedule();
  }
  video.addEventListener("error", fail);
  return { waitForFrame, fail, stop };
}

export async function playCanvasMedia(video: HTMLVideoElement, fileId: string, signal: AbortSignal,
  priority: () => RequestPriority) {
  if (!canStreamCanvas(fileId)) throw new Error("Canvas media is unavailable");
  const failed = new AbortController();
  const deadline = AbortSignal.any([signal, failed.signal, AbortSignal.timeout(10_000)]);
  const manifest = await getManifest(fileId, deadline, priority);
  deadline.throwIfAborted();
  const content = manifest.contents?.[0];
  const bases = Array.isArray(manifest.base_urls) ? [...new Set(manifest.base_urls.filter(Boolean))] : [];
  const init = manifest.initialization_template;
  const segment = manifest.segment_template;
  if (!Array.isArray(content?.profiles) || content.encryption_infos?.length || !bases.length || !init || !segment)
    throw new Error("Incomplete Canvas manifest");

  // Keep the existing WebM preference. Some manifests only offer MP4
  // video, and some clients can play only one of the two formats.
  const mime = (profile: Profile) => `video/${profile.file_type}; codecs="${profile.video_codec}"`;
  const bitrate = (profile: Profile) => profile.video_bitrate ?? profile.max_bitrate ?? 0;
  const profile = content.profiles.filter(item => (item.file_type === "webm" || item.file_type === "mp4") &&
      item.video_codec && MediaSource.isTypeSupported(mime(item)))
    .sort((a, b) => Number(b.file_type === "webm") - Number(a.file_type === "webm") ||
      (b.video_height ?? 0) - (a.video_height ?? 0) || bitrate(b) - bitrate(a))[0];
  const start = content.start_time_millis ?? manifest.start_time_millis ?? 0;
  const end = content.end_time_millis ?? manifest.end_time_millis ?? 0;
  const step = (content.segment_length ?? manifest.segment_length ?? 4) * 1_000;
  const count = Math.ceil((end - start) / step);
  if (!profile || !Number.isFinite(start) || start < 0 || !Number.isFinite(end) || step <= 0 ||
      !Number.isInteger(count) || count < 1 || count > 60) throw new Error("Canvas format is unavailable");

  let preferred = 0;
  async function chunk(template: string, milliseconds = 0) {
    const path = template.replaceAll("{{profile_id}}", String(profile.id))
      .replaceAll("{{file_type}}", profile.file_type).replaceAll("{{segment_timestamp}}", String(Math.round(milliseconds / 1_000)));
    // Retry just this segment using Spotify's other locations. Keep the
    // same deadline and prefer a working alternate for subsequent chunks.
    const first = preferred;
    for (let attempt = 0; attempt < bases.length; attempt++) {
      const index = (first + attempt) % bases.length;
      try {
        const url = new URL(bases[index] + path);
        if (url.protocol !== "https:" || url.username || url.password) continue;
        const response = await fetch(url, { signal: deadline, credentials: "omit", priority: priority() });
        if (!response.ok) {
          void response.body?.cancel().catch(ignoreFailure);
          continue;
        }
        const bytes = await response.arrayBuffer();
        if (!bytes.byteLength) continue;
        if (attempt) preferred = index;
        return bytes;
      } catch { deadline.throwIfAborted(); }
    }
    throw new Error("Canvas segment is unavailable");
  }

  // Fetch ahead while the MediaSource opens. Handle every rejection as
  // soon as it happens, including chunks the decoder hasn't reached yet.
  const pending: Promise<ArrayBuffer>[] = [];
  let next = 0;
  const fill = () => {
    while (pending.length < 3 && next <= count) {
      const request = next === 0 ? chunk(init) : chunk(segment, start + (next - 1) * step);
      void request.catch(error => failed.abort(error));
      pending.push(request);
      next++;
    }
  };

  const media = new MediaSource();
  const url = URL.createObjectURL(media);
  function detach() {
    URL.revokeObjectURL(url);
    if (video.getAttribute("src") === url) {
      video.removeAttribute("src");
      video.load();
    }
  }
  const removeAbort = onAbort(signal, detach);
  try {
    fill();
    await mediaReady(media, "sourceopen", deadline, () => { video.src = url; });
    const buffer = media.addSourceBuffer(mime(profile));
    // Append in order without waiting for slower, later segments.
    while (pending.length) {
      const bytes = await pending.shift()!;
      await mediaReady(buffer, "updateend", deadline, () => buffer.appendBuffer(bytes));
      fill();
    }
    media.endOfStream();
  } catch (error) {
    failed.abort(error);
    removeAbort();
    if (!signal.aborted) detach();
    throw error;
  }
}
