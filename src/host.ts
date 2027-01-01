import { isBoolean, isNumber, isString } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { codePointCount } from "./code-points";
import { deleteIfCurrent, setBounded } from "./bounded-cache";
import { cancelImmediateEvent } from "./listen";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { checkLocalPlayback, getConnectDevicesApi, isLocalDevice, requireLocalPlayback } from "./spotify-connect";
import { hosts } from "./host-react";
import { normalizeIsrc } from "./spotify-track-metadata";
import { spotifyImageUrl } from "./spotify-image";
import { canStreamCanvas, canvasUrl, videoCanvas } from "./canvas-media";
import { catalogueAlbum, catalogueId, cataloguePlaylist, catalogueTrack, isSongUri, localSongTags, spotifySongKey } from "./spotify-song";
import type { SpotifyImage } from "./spotify-album";
import { albumArtwork, artwork, playbackTrack, type SpotifyTrack } from "./playback-track";
import { attachSpotifyTooltip } from "./spotify-tooltip";
import { catalogueArtists, createCatalogue, recordingCatalogue, type CatalogueArtists } from "./spotify-catalogue";

export type { Track } from "./playback-track";

type Removal = () => void;
type RepeatMode = "off" | "context" | "track";
type ButtonOptions = { label: string; icon: string; onClick: () => void };
type Button = { active: boolean; element?: HTMLElement; remove(): void };
type LyricsButton = {
  setActive(active: boolean): void;
  remove(): void;
  sync?(controls: HTMLElement | null): void;
};
type HistoryLocation = { pathname: string; search?: string; hash?: string };
const viewPath = (location?: HistoryLocation) => location?.pathname
  ? `${location.pathname}${location.search ?? ""}${location.hash ?? ""}`
  : undefined;
const spotifyVolumeBar = '[data-testid="volume-bar"], .main-nowPlayingBar-volumeBar';
type HostConfig = {
  version?: unknown;
  extensions?: unknown;
  custom_apps?: unknown;
  customApps?: unknown;
  apps?: unknown;
  current_theme?: unknown;
};
type SpotifyHistory = {
  location: HistoryLocation;
  entries?: HistoryLocation[];
  index?: number;
  go?(offset: number): void;
  push?(path: string): void;
  replace(path: string): void;
  listen(callback: (location?: HistoryLocation, action?: string) => void): Removal;
};
export type AudioSegment = { start: number; duration: number; pitches: number[]; loudness_max: number; loudness_max_time?: number; loudness_start?: number; loudness_end?: number };
type AudioAnalysis = { segments?: AudioSegment[]; beats?: { start: number; duration: number }[]; track?: { duration?: number; tempo?: number } };
type ImageSource = { url?: string; width?: number; maxWidth?: number };
export type SpotifyHttp = { get(url: string): Promise<unknown> };
type SpotifyLibrary = {
  contains(...uris: string[]): Promise<boolean[]>;
  add(options: { uris: string[] }): Promise<unknown>;
  remove(options: { uris: string[] }): Promise<unknown>;
};
export type SpotifyMenuProps = { onClose?: () => void };
type SpotifyMenus = {
  RightClickMenu?: ComponentType<{ menu: ReactElement; children: ReactElement; onHide?: () => void }>;
  Menu?: ComponentType<SpotifyMenuProps & { children: ReactNode }>;
  MenuItem?: ComponentType<{ disabled?: boolean; children: ReactNode }>;
  AlbumMenu?: ComponentType<SpotifyMenuProps & { uri: string; artistUri?: string; isInLibrary?: boolean }>;
  TrackMenu?: ComponentType<SpotifyMenuProps & { uri: string; saveTrackUri: string; albumUri: string; artists: { uri: string }[] }>;
};
type ClipboardAPI = { copy?(value: string): Promise<void> | void };
type NativeWindowAPI = { setWindowButtonsVisibility?(visible: boolean): Promise<void> };
type SpotifyLayoutStorage = { getItem(key: string): unknown; setItem(key: string, value: number): void };
type PlaybackToggle = { getValue(): Promise<boolean>; setValue(value: boolean): Promise<unknown> };
type HeaderImages = { sources?: ImageSource[] };
type TrackCredit = { name?: string; role?: string };
type CatalogueResult = {
  errors?: unknown[];
  data?: { trackUnion?: { playability?: { playable?: boolean; reason?: string }; canvas?: CanvasInfo | null; creditsTrait?: {
    contributors?: { items?: TrackCredit[] };
  } }; albumUnion?: {
    name?: string;
    artists?: CatalogueArtists;
    coverArt?: HeaderImages;
    date?: { isoString?: string; year?: number };
    tracksV2?: { totalCount?: number; items?: { track?: {
      uri?: string;
      name?: string;
      duration?: { totalMilliseconds?: number };
      artists?: CatalogueArtists;
      playability?: { playable?: boolean };
    } }[] };
  }; artistUnion?: {
    headerImage?: { data?: HeaderImages };
    visuals?: { headerImage?: HeaderImages; gallery?: { items?: HeaderImages[] } };
  }; searchV2?: {
    topResultsV2?: { itemsV2?: { item?: { data?: {
      uri?: string;
      name?: string;
      artists?: CatalogueArtists;
      albumOfTrack?: { coverArt?: HeaderImages };
    } } }[] };
  } };
};
export type CanvasInfo = {
  fileId?: string;
  type?: string;
  url?: string;
  retry?: () => void;
  fallback?: (failedUrl?: string) => Promise<CanvasInfo | null | undefined> | undefined;
};
type CanvasLookup = { pending: Promise<CanvasInfo | null | undefined>; info?: CanvasInfo };
type PlayerState = {
  item?: SpotifyTrack;
  playbackId?: string;
  sessionId?: string;
  isPaused?: boolean;
  positionAsOfTimestamp?: number;
  is_paused?: boolean;
  position_as_of_timestamp?: number;
  context?: { uri?: string; url?: string; metadata?: Record<string, string> };
  restrictions?: { disallowSeekingReasons?: string[]; canToggleRepeatTrack?: boolean; disallowTogglingRepeatTrackReasons?: string[] };
  signals?: string[];
  nextItems?: SpotifyTrack[];
};
type PlayerAction = { data?: { action?: string }; defaultPrevented?: boolean };
type PlaybackQueue = { current: SpotifyTrack | null; queued: SpotifyTrack[]; nextUp: SpotifyTrack[] };
type QueueUpdate = { data?: PlaybackQueue };
type PlayerAPI = {
  pause?(): Promise<void>;
  resume?(): Promise<void>;
  _state?: PlayerState | null;
  getQueue?(): PlaybackQueue | Promise<PlaybackQueue>;
  addToQueue?(items: { uri: string }[]): Promise<void>;
  sendSignal?(signal: string, parameters?: string): unknown;
  setRepeat?(mode: number): unknown;
  play?(source: { uri: string; url?: string }, context: Record<string, unknown>, options: {
    skipTo: { uri: string; uid?: string }; seekTo: number; initiallyPaused: boolean; alwaysPlaySomething: boolean;
  }): unknown;
  skipTo?(item: SpotifyTrack): unknown;
  _events?: {
    addListener(event: "update", listener: () => void): void;
    addListener(event: "queue_update", listener: (event: QueueUpdate) => void): void;
    addListener(event: "action", listener: (event: PlayerAction) => void): void;
    removeListener?: {
      (event: "update", listener: () => void): void;
      (event: "queue_update", listener: (event: QueueUpdate) => void): void;
      (event: "action", listener: (event: PlayerAction) => void): void;
    };
  };
};
type VolumeEvent = { data?: { volume?: number }; volume?: number };
type VolumeEvents = {
  addListener?(event: "volume", listener: (event: VolumeEvent) => void): Removal | void;
  removeListener?(event: "volume", listener: (event: VolumeEvent) => void): void;
};
type PlaybackAPI = { getEvents?(): VolumeEvents; _events?: VolumeEvents };

type CreatorPlaybackContext = { source: { uri: string; url?: string }; track: { uri: string; uid?: string } };

export type Spicetify = {
  Config?: HostConfig;
  ReactComponent?: SpotifyMenus;
  Platform?: Record<string, unknown>;
  _platform?: { isDeveloperMode?: boolean };
  showNotification?(message: string, error?: boolean): void;
  Menu?: { Item: new (label: string, enabled: boolean, onClick: () => void, icon?: string) => {
    register(): void; deregister(): void;
  } };
  CosmosAsync?: SpotifyHttp;
  GraphQL?: {
    Definitions: Record<string, unknown>;
    Request(definition: unknown, variables: Record<string, unknown>): Promise<CatalogueResult>;
  };
  getAudioData?(uri: string): Promise<AudioAnalysis | null>;
  Queue?: { nextTracks?: { contextTrack?: SpotifyTrack; uri?: string }[] };
  Player: {
    data?: PlayerState;
    origin?: PlayerAPI;
    getProgress(): number;
    getDuration?(): number;
    getRepeat?(): number;
    getShuffle?(): boolean;
    getVolume?(): number;
    getHeart?(): boolean;
    isPlaying(): boolean;
    seek(ms: number): void;
    playUri?(uri: string): unknown;
    togglePlay(): void;
    next?(): void;
    back?(): void;
    setVolume?(level: number): void;
    setRepeat?(mode: number): void;
    toggleShuffle?(): void;
    toggleHeart?(): void;
    addEventListener(event: string, callback: (event: unknown) => void): void;
    removeEventListener(event: string, callback: (event: unknown) => void): void;
  };
  Playbar: { Button: new (label: string, icon: string, click: () => void, disabled: boolean, active: boolean, registerOnCreate: boolean) => {
    active: boolean; element: HTMLButtonElement; register(): void; deregister(): void;
  } };
};

type SpotiKit = {
  version?: unknown;
  ReactComponent?: SpotifyMenus;
  Config?: HostConfig;
  Platform: Record<string, unknown>;
  Http: SpotifyHttp;
  Audio?: { analysis(uri: string): Promise<AudioAnalysis | null> };
  GraphQL?: {
    definitions?: Record<string, unknown>;
    request?(definition: unknown, variables: Record<string, unknown>): Promise<CatalogueResult>;
  };
  URI?: object;
  Queue?: { next: { uri?: string; title: string; artist: string; image: string }[] };
  Player: {
    track: SpotifyTrack | null;
    state: PlayerState | null;
    isPlaying: boolean;
    position: number;
    duration: number;
    repeat: RepeatMode;
    shuffle: boolean;
    volume: number;
    liked: boolean;
    seek(ms: number): void;
    playUri?(uri: string): unknown;
    toggle(): void;
    next(): void;
    previous(): void;
    setVolume(level: number): void;
    setRepeat?(mode: RepeatMode): unknown;
    setShuffle?(on: boolean): unknown;
    setLiked?(liked: boolean): unknown;
    on(event: string, listener: (event: unknown) => void): Removal;
  };
  Playbar?: { add(options: ButtonOptions): Button };
  ProfileMenu?: { add(options: { label: string; icon: string; onSelect(): void }): { remove(): void } };
  Topbar: { add(options: ButtonOptions): Button };
};

export type Root = { render(node: ReactNode): void; unmount(): void };
type CatalogueAlbum = {
  uri?: string;
  name?: string;
  artists?: { name: string }[];
  images?: { url: string; width?: number; height?: number }[];
  release_date?: string;
  album_type?: string;
  total_tracks?: number;
  tracks?: { items?: (TtmlTrack & { is_playable?: boolean })[] };
  genres?: string[];
  label?: string;
  copyrights?: { type: string; text: string }[];
  external_ids?: { upc?: string; ean?: string };
};
export type TtmlTrack = {
  uri: string;
  name: string;
  duration_ms?: number;
  artists: { name: string; uri?: string; id?: string }[];
  album?: CatalogueAlbum;
  disc_number?: number;
  track_number?: number;
  explicit?: boolean;
  external_ids?: { isrc?: string };
};

export function cataloguePath(uri?: string) {
  const match = /^(?:spotify:)(album|artist|episode|track):([A-Za-z0-9]{22})$/.exec(uri ?? "");
  return match ? `/${match[1]}/${match[2]}` : undefined;
}

export const spicetify = () => hosts.Spicetify as (typeof hosts.Spicetify & Spicetify) | undefined;
export const spotikit = () => hosts.SpotiKit as (typeof hosts.SpotiKit & SpotiKit) | undefined;

// Lyssna's player uses Lucide Mic2, an alias of MicVocal.
export const lyssnaLogo = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 7.601-5.994 8.19a1 1 0 0 0 .1 1.298l.817.818a1 1 0 0 0 1.314.087L15.09 12"/><path d="M16.5 21.174C15.5 20.5 14.372 20 13 20c-2.058 0-3.928 2.356-6 2-2.072-.356-2.775-3.369-1.5-4.5"/><circle cx="16" cy="7" r="5"/></svg>';

const repeatModes = ["off", "context", "track"] as const;
const djPlaylists = new Set([
  "spotify:playlist:37i9dQZF1EYkqdzj48dyYq",
  "spotify:playlist:37i9dQZF1EYkqdzj8OSOas",
  "spotify:playlist:37i9dQZF1EYkqdzjdvy3mw",
  "spotify:playlist:37i9dQZF1EYkqdzjicdiyA",
  "spotify:playlist:37i9dQZF1EYkqdzjmSSxKE",
  "spotify:playlist:37i9dQZF1EYkqdzjrzxMWI",
]);
export const sortedPlaylistContext = /^spotify:trackset:Lyssna (?:Random|Recorded) ([A-Za-z0-9]{22}) [\da-f-]{36}$/;

export function isDJPlaylist(uri?: string) {
  return uri !== undefined && djPlaylists.has(uri);
}

function isDJContext(context?: PlayerState["context"]) {
  return context?.metadata?.lexicon_set_type === "your_dj" || isDJPlaylist(context?.uri);
}

export const maxDJPromptLength = 500;

export function validDJPrompt(text: string) {
  const prompt = text.trim();
  return !!prompt && codePointCount(prompt) <= maxDJPromptLength &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(prompt);
}

function encodeDJPrompt(prompt: string, input: "text" | "voice") {
  const bytes = new TextEncoder().encode(prompt);
  // Spotify expects UTF-8 text with input type VOICE (1) or TEXT (2).
  const header = [0x0a];
  let length = bytes.length;
  while (length >= 128) {
    header.push((length & 0x7f) | 0x80);
    length >>>= 7;
  }
  header.push(length);
  return btoa(String.fromCharCode(...header, ...bytes, 0x10, input === "voice" ? 0x01 : 0x02));
}

function isDJNarration(state?: PlayerState | null) {
  if (!state?.item) return false;
  const { item } = state;
  if (item.provider?.startsWith("narration") ||
    state.restrictions?.disallowSeekingReasons?.some((reason) => reason.includes("narration"))) return true;
  return isDJContext(state.context) && (item.metadata?.is_narration === "true" || item.type === "unknown");
}
const nativeLyricsButton = 'button[data-testid="lyrics-button"]';
const otherLyricsButtons = `${nativeLyricsButton}, #LyssnaLyrics_PageButton, #LyssnaLyrics_FullscreenButton`;
const homeButton = '[data-testid="home-button"], .main-globalNav-searchContainer > button.main-globalNav-navLink:not(.custom-navlink), #global-nav-bar a[href="/"], #global-nav-bar a[href="/home"]';
const lyricsRoute = (location?: HistoryLocation) => /^\/(?:lyrics|spicylyrics|lyssnalyrics)(?:\/|$)/i.test(location?.pathname ?? "");

function customAppRoutes(config?: HostConfig) {
  const configured = config?.custom_apps ?? config?.customApps;
  const entries: unknown[] = isString(configured) ? configured.split("|") : Array.isArray(configured) ? configured : [];
  return entries.filter(isString)
    .map((entry) => entry.trim().toLowerCase()).filter(Boolean);
}

function largestArtistImage(images: ImageSource[] = []) {
  let preferred: { url: string; width: number } | undefined;
  for (const image of images) {
    if (!image.url) continue;
    const url = artwork(image.url);
    if (!/^https:\/\/(?:i\.scdn\.co|image-cdn-[a-z0-9-]+\.spotifycdn\.com)\//i.test(url)) continue;
    const width = image.maxWidth ?? image.width ?? 0;
    if (!preferred || width > preferred.width) preferred = { url, width };
  }
  return preferred?.url;
}

function headerImage(result: CatalogueResult) {
  const artist = result?.data?.artistUnion;
  return largestArtistImage(artist?.headerImage?.data?.sources ?? artist?.visuals?.headerImage?.sources);
}

function firstGalleryImage(result?: CatalogueResult) {
  return largestArtistImage(result?.data?.artistUnion?.visuals?.gallery?.items?.[0]?.sources);
}

function npvArtistVariables(artistUri: string, trackId: string) {
  return {
    artistUri, trackUri: `spotify:track:${trackId}`, contributorsLimit: 10, contributorsOffset: 0,
    enableRelatedVideos: false, enableRelatedAudioTracks: false,
  };
}

function hostServices() {
  const kit = spotikit();
  const spice = spicetify();
  const dom = (kit?.ReactDOM ?? spice?.ReactDOM) as {
    createRoot?: (container: HTMLElement) => Root;
    render?: (node: ReactNode, container: HTMLElement) => void;
    unmountComponentAtNode?: (container: HTMLElement) => void;
  } | undefined;
  if ((!kit && !spice) || !dom) throw new Error("Spotify host is unavailable");
  const spotifyWeb = kit?.Http ?? spice?.CosmosAsync;
  return { kit, spice, dom, spotifyWeb };
}

export type SpotifyGraph = () => NonNullable<SpotiKit["GraphQL"]>;

// The companion only reads tracks and lyrics. Keep playback, menus and
// layout services out of its standalone entry point.
export function getLyricHost() {
  return recordingCatalogue(hostServices().spotifyWeb);
}

export type RecordingHost = ReturnType<typeof getLyricHost>;
export type LyricHost = ReturnType<typeof createCatalogue>;

export function getHost() {
  const { kit, spice, dom, spotifyWeb } = hostServices();
  const graph: SpotifyGraph = () => {
    const spiceGraph = spice?.GraphQL;
    const kitGraph = kit?.GraphQL;
    return {
      definitions: kitGraph?.definitions ?? spiceGraph?.Definitions,
      request: kitGraph?.request?.bind(kitGraph) ?? spiceGraph?.Request?.bind(spiceGraph),
    };
  };
  const { searchTracks, albumTracks, lookupTrack, lookupTracks, lookupIsrc, spotifyLyrics } = createCatalogue(spotifyWeb, graph);
  const history = () => (kit?.Platform.History ?? spice?.Platform?.History) as SpotifyHistory | undefined;
  const viewLocation = () => viewPath(history()?.location);
  function watchRoute(listener: (location: string | undefined, action?: string) => void) {
    const routes = history();
    let previous = viewPath(routes?.location);
    return routes?.listen?.((_location, action) => {
      const current = viewLocation();
      // Spotify replaces the history entry when reselecting the current playlist.
      if (current === previous && action !== "PUSH" && action !== "POP" && action !== "REPLACE") return;
      previous = current;
      listener(current, action);
    });
  }
  const layoutStorage = (kit?.Platform.LocalStorageAPI ?? spice?.Platform?.LocalStorageAPI) as SpotifyLayoutStorage | undefined;
  const customApps = new Set(["marketplace", "lyrics-plus", ...customAppRoutes(spice?.Config), ...customAppRoutes(kit?.Config)]);
  const nativeWindow = (kit?.Platform.NativeAPI ?? spice?.Platform?.NativeAPI) as NativeWindowAPI | undefined;
  const writeVolume = async (level: number, expectedLock?: number, valid?: () => boolean) => {
    if (await checkLocalPlayback() && lockedVolume === expectedLock && (!valid || valid())) {
      return kit ? kit.Player.setVolume(level) : spice?.Player.setVolume?.(level);
    }
  };
  let lockedVolume: number | undefined;
  let volumeBeforeLock: number | undefined;
  let volumeWrite = Promise.resolve();
  let windowButtonUpdate = Promise.resolve();
  const otherMainView = (location?: HistoryLocation) => {
    const [route, app] = location?.pathname.toLowerCase().slice(1).split("/") ?? [];
    return lyricsRoute(location) || customApps.has(route === "app" ? app : route);
  };

  const artistHeaders = new Map<string, Promise<string | undefined>>();
  const artistGalleryPhotos = new Map<string, Promise<string | undefined>>();
  const releaseYears = new Map<string, Promise<string | undefined>>();
  const trackCredits = new Map<string, Promise<TrackCredit[]>>();
  const canvases = new Map<string, CanvasLookup>();
  const analyses = new Map<string, Promise<AudioAnalysis | null>>();
  const currentTrack = () => kit?.Player.state?.item ?? kit?.Player.track ?? spice?.Player.data?.item;
  let readQueue: (() => PlaybackQueue | undefined) | undefined;
  // SpotiKit can expose a newer display track than the queue state.
  // Keep the same priority for metadata, identity checks and audio capture.
  const displayTrack = () => kit?.Player.track ?? currentTrack();
  // A display item may precede its image. Keep the matching prepared
  // artwork available even after the queue starts warming another song.
  let queuedCover: { id: string; url: string } | undefined;
  let playingCover: typeof queuedCover;
  function track() {
    const display = displayTrack();
    const song = playbackTrack(display);
    if (!song || song.local) return song;
    if (isDJContext(playerState()?.context)) song.dj = true;
    if (song.cover) return song;
    const state = currentTrack();
    if (state && state !== display && state.uri === display?.uri) song.cover = albumArtwork(state);
    const current = readQueue?.()?.current;
    if (!song.cover && current && current.uri === display?.uri) song.cover = albumArtwork(current);
    if (queuedCover?.id === song.id) playingCover = queuedCover;
    if (playingCover?.id === song.id) song.cover ||= playingCover.url;
    return song;
  }
  // Control events often reuse the same track, including when Spotify
  // updates the track object in place. Cache by URI, never by object.
  let lastUri: string | undefined;
  let lastId: string | undefined;
  function trackId() {
    const uri = displayTrack()?.uri;
    if (uri !== lastUri) {
      lastId = spotifySongKey(uri);
      lastUri = uri;
    }
    return lastId;
  }
  async function lookupAlbum(uri?: string) {
    const id = catalogueAlbum.exec(uri ?? "")?.[1];
    if (!spotifyWeb || !id) return;
    return await spotifyWeb.get(`https://api.spotify.com/v1/albums/${id}`) as CatalogueAlbum | undefined;
  }
  const playerAPI = () => (kit?.Platform.PlayerAPI as PlayerAPI | undefined) ?? spice?.Player.origin;
  const queuePlayer = (kit?.Platform.PlayerAPI ?? spice?.Platform?.PlayerAPI) as PlayerAPI | undefined;
  const playerState = (player = playerAPI()) => player?._state ?? kit?.Player.state ?? spice?.Player.data;
  const playing = () => kit ? kit.Player.isPlaying : spice?.Player.isPlaying() ?? false;
  async function toggleIf(needed: () => boolean) {
    if (await checkLocalPlayback() && needed()) return kit ? kit.Player.toggle() : spice?.Player.togglePlay();
  }
  async function nextIf(needed: () => boolean) {
    if (await checkLocalPlayback() && needed()) return kit ? kit.Player.next() : spice?.Player.next?.();
  }
  function djPromptSession(state = playerState()) {
    if (isDJContext(state?.context)) return state?.sessionId || state?.context?.uri;
  }

  function djAction() {
    const player = playerAPI();
    const state = playerState(player);
    if (!player || !state) return;
    if (player.sendSignal && state.signals?.includes("jump")) return () => player.sendSignal?.("jump");
    if (!player.skipTo || !state.item || !isDJContext(state.context) || isDJNarration(state)) return;
    const queue = state.nextItems;
    const jump = queue?.find((item) => item.metadata?.jump_track) ??
      queue?.find((item) => item.metadata?.["narration.intro.ssml"] || item.metadata?.["narration.jump.ssml"]);
    if (jump) return () => player.skipTo?.(jump);
  }

  function creatorPlaybackContext(trackUri: string): CreatorPlaybackContext | undefined {
    const player = playerAPI();
    const state = playerState(player);
    const context = state?.context;
    const item = state?.item;
    if (!player?.play || item?.uri !== trackUri || !context?.uri) return;
    const track = { uri: trackUri, uid: item.uid };
    if (item.uid && /^hm:\/\/lexicon-session-provider\/context-resolve\/v2\/session\?/.test(context.url ?? "")) {
      return { source: { uri: context.uri, url: context.url }, track };
    }
    if (item.provider === "context" && !isDJContext(context) && /^spotify:(?:album|playlist):[A-Za-z0-9]{22}$/.test(context.uri)) {
      return { source: { uri: context.uri }, track };
    }
  }
  // Queue edits can arrive without a player update. Spotify's ordered
  // queue already excludes hidden entries and puts manual picks first.
  function upcomingTrack(index: number) {
    const state = playerState();
    const item = state?.item ?? currentTrack();
    const orderedQueue = readQueue?.();
    const current = orderedQueue?.current;
    if (current?.uri && current.uri === item?.uri && (!current.uid || !item.uid || current.uid === item.uid) &&
        Array.isArray(orderedQueue?.queued) && Array.isArray(orderedQueue.nextUp)) {
      const { queued, nextUp } = orderedQueue;
      // An explicitly empty queue must not fall back to a removed song.
      return (index < queued.length ? queued[index] : nextUp[index - queued.length]) ?? null;
    }
    return state?.nextItems?.[index] ?? spice?.Queue?.nextTracks?.[index]?.contextTrack;
  }
  const upcomingUri = (index = 0, item = upcomingTrack(index)) =>
    item === null ? undefined : item?.uri ?? spice?.Queue?.nextTracks?.[index]?.uri ?? kit?.Queue?.next?.[index]?.uri;

  // Queue order determines the candidate. The player, display and raw
  // queue can supply different metadata for that same URI at different times.
  function matchingArtwork<T>(uri: string, read: (item: SpotifyTrack) => T | undefined) {
    const state = currentTrack();
    if (state?.uri === uri) {
      const value = read(state);
      if (value !== undefined) return value;
    }
    const player = playerState();
    const orderedQueue = readQueue?.();
    const next = orderedQueue?.queued?.[0] ?? orderedQueue?.nextUp?.[0];
    for (const item of [kit?.Player.track, player?.item, orderedQueue?.current, next,
      player?.nextItems?.[0], spice?.Queue?.nextTracks?.[0]?.contextTrack]) {
      if (item?.uri !== uri || item === state) continue;
      const value = read(item);
      if (value !== undefined) return value;
    }
  }
  function directCanvas(trackUri: string, failedUrl?: string): Promise<CanvasInfo> | undefined {
    const url = matchingArtwork(trackUri, ({ metadata }) => {
      const value = metadata && canvasUrl(metadata["canvas.url"], metadata["canvas.type"]);
      if (value !== failedUrl) return value;
    });
    if (url) return Promise.resolve({ url });
  }
  // An explicit still image ends the search. Incomplete video metadata
  // can still be filled in by a different item with the same URI.
  function usableCanvas(info: CanvasInfo) {
    if (!videoCanvas(info.type)) return null;
    if (canStreamCanvas(info.fileId) || canvasUrl(info.url)) return info;
  }
  function canvasMetadata(trackUri: string) {
    const info = matchingArtwork(trackUri, ({ metadata }) => {
      if (!metadata?.["canvas.fileId"] && !metadata?.["canvas.url"]) return;
      return usableCanvas({
        fileId: metadata["canvas.fileId"], type: metadata["canvas.type"], url: metadata["canvas.url"],
        fallback: failed => directCanvas(trackUri, failed) ?? queryCanvas(trackUri),
      });
    });
    return info === undefined ? canvases.get(trackUri)?.info : info;
  }
  function queryCanvas(trackUri: string) {
    const cached = canvases.get(trackUri);
    if (cached) return cached.pending;
    const { definitions, request } = graph();
    if (!definitions?.canvas || !request) return;
    const definition = definitions.canvas;
    // Spotify's GraphQL API takes no abort signal. Bound the shared wait
    // so a stalled preload cannot block a later foreground lookup.
    let timer: number | undefined;
    const pending = Promise.race([
      Promise.resolve().then(() => request(definition, { trackUri })),
      new Promise<never>((_, reject) => { timer = window.setTimeout(reject, 10_000); }),
    ]).then((result) => {
      const canvas = result.data?.trackUnion?.canvas;
      if (canvas === undefined || (!canvas && result.errors?.length)) throw new Error("Incomplete Canvas lookup");
      if (!canvas) return null;
      const info = usableCanvas(canvas);
      if (!info) {
        // Don't retry an unsupported format on a timer or cache an
        // incomplete source that could improve by the time playback starts.
        if (info === undefined) deleteIfCurrent(canvases, trackUri, entry);
        return null;
      }
      // A failed preload must not pin an expired URL for the actual song.
      // Leave newer lookups and other mounted decoders alone.
      const retry = () => { deleteIfCurrent(canvases, trackUri, entry); };
      entry.info = { fileId: info.fileId, type: info.type, url: info.url, retry,
        fallback: failed => directCanvas(trackUri, failed) ?? (failed ? queryCanvas(trackUri) : undefined) };
      return entry.info;
    }).catch(() => {
      deleteIfCurrent(canvases, trackUri, entry);
      return undefined;
    }).finally(() => window.clearTimeout(timer));
    const entry: CanvasLookup = { pending };
    return setBounded(canvases, trackUri, entry, 50).pending;
  }
  function artistHeader(artistUri: string, trackId: string) {
    const cached = artistHeaders.get(artistUri);
    if (cached) return cached;
    const { definitions, request } = graph();
    if (!definitions || !request) return;
    const npv = definitions.queryNpvArtist;
    const overview = definitions.queryArtistOverview;
    if (!npv && !overview) return;
    const pending = (async () => {
      if (npv) {
        const image = await request(npv, npvArtistVariables(artistUri, trackId)).then(headerImage).catch((error) => {
          if (!overview) throw error;
        });
        if (image) return image;
      }
      if (overview) return headerImage(await request(overview, { uri: artistUri, locale: "", preReleaseV2: false, offset: 0, limit: 10 }));
    })().catch(() => {
      artistHeaders.delete(artistUri);
      return undefined;
    });
    artistHeaders.set(artistUri, pending);
    return pending;
  }

  function artistGalleryPhoto(artistUri: string, trackId?: string) {
    const cached = artistGalleryPhotos.get(artistUri);
    if (cached) return cached;
    const { definitions, request } = graph();
    const about = definitions?.queryArtistAboutModal;
    const npv = definitions?.queryNpvArtist;
    if (!request || (!about && !(npv && trackId))) return;

    const pending = (async () => {
      const aboutPhoto = about ? await request(about, { artistUri }).then(firstGalleryImage).catch(ignoreFailure) : undefined;
      if (aboutPhoto) return aboutPhoto;
      if (npv && trackId) return firstGalleryImage(await request(npv, npvArtistVariables(artistUri, trackId)));
    })().catch(() => {
      deleteIfCurrent(artistGalleryPhotos, artistUri, pending);
      return undefined;
    });
    return setBounded(artistGalleryPhotos, artistUri, pending, 50);
  }

  function releaseYear(uri: string) {
    const cached = releaseYears.get(uri);
    if (cached) return cached;
    const { definitions, request } = graph();
    if (!definitions?.getAlbum || !request) return;
    const pending = request(definitions.getAlbum, { uri, locale: "", offset: 0, limit: 1 }).then((result) => {
      const date = result.data?.albumUnion?.date;
      return /^(\d{4})(?:-|$)/.exec(date?.isoString ?? String(date?.year ?? ""))?.[1];
    }).catch(() => {
      releaseYears.delete(uri);
      return undefined;
    });
    releaseYears.set(uri, pending);
    return pending;
  }

  return {
    profileMenuItem(label: string, onSelect: () => void, menuIcon = lyssnaLogo.replace('width="20" height="20"', 'width="16" height="16"')): Removal {
      if (kit?.ProfileMenu) {
        const item = kit.ProfileMenu.add({ label, icon: menuIcon, onSelect });
        return () => item.remove();
      }
      if (spice?.Menu) {
        const item = new spice.Menu.Item(label, false, onSelect, menuIcon);
        item.register();
        return () => item.deregister();
      }
      return () => {};
    },
    get developerMode() {
      const flag = kit?.Platform.isDeveloperMode ?? spice?.Platform?.isDeveloperMode ?? spice?._platform?.isDeveloperMode;
      return isBoolean(flag) ? flag : undefined;
    },
    notifyError(message: string) {
      if (spice?.showNotification) spice.showNotification(message, true);
      else console.warn(`[Lyssna Lyrics] ${message}`);
    },
    setWindowButtonsVisible(visible: boolean) {
      if (!nativeWindow?.setWindowButtonsVisibility) return;
      windowButtonUpdate = windowButtonUpdate.catch(ignoreFailure).then(() => nativeWindow.setWindowButtonsVisibility?.(visible));
      return windowButtonUpdate;
    },
    async copyText(text: string, view: Window = window) {
      const clipboard = (kit?.Platform.ClipboardAPI ?? spice?.Platform?.ClipboardAPI) as ClipboardAPI | undefined;
      if (clipboard?.copy) await clipboard.copy(text);
      else await view.navigator.clipboard.writeText(text);
    },
    trackId,
    trackUri: () => trackId() ? lastUri : undefined,
    track,
    // Only a deliberate lyric click may seek the active Spotify Connect session.
    // Recording, repeat recovery and other automatic seeks stay local.
    async seekLyric(trackId: string, ms: number) {
      const state = playerState();
      if (spotifySongKey((state?.item ?? currentTrack())?.uri) !== trackId) return;
      if (state?.restrictions?.disallowSeekingReasons?.length) throw new Error("Seeking is unavailable.");
      return kit ? kit.Player.seek(ms) : spice?.Player.seek(ms);
    },
    async seek(ms: number, needed = () => true) {
      if (await checkLocalPlayback() && needed()) return kit ? kit.Player.seek(ms) : spice?.Player.seek(ms);
    },
    async trackPlayability(uri: string) {
      const { definitions, request } = graph();
      if (!definitions?.getTrack || !request || !uri.startsWith("spotify:track:")) return;
      const result = await request(definitions.getTrack, { uri });
      return result.data?.trackUnion?.playability;
    },
    async playTrack(uri: string) {
      await requireLocalPlayback();
      const player = kit?.Player ?? spice?.Player;
      if (!player?.playUri) throw new Error("This Spotify client cannot open saved songs.");
      await player.playUri(uri);
    },
    async playTrackAt(uri: string, positionMs: number) {
      await requireLocalPlayback();
      const player = playerAPI();
      if (!player?.play) return false;
      await player.play({ uri }, {}, {
        skipTo: { uri }, seekTo: Math.max(0, Math.round(positionMs)), initiallyPaused: false, alwaysPlaySomething: false,
      });
      return true;
    },
    async whatsNew(offset: number, type?: "ALBUM" | "EPISODE", limit = 24): Promise<unknown> {
      const { definitions, request } = graph();
      const definition = definitions?.queryWhatsNewFeed;
      if (!definition || !request) throw new Error("Spotify’s release feed is unavailable here.");
      return request(definition, {
        offset, limit, onlyUnPlayedItems: false, includedContentTypes: type ? [type] : [],
        includeEpisodeContentRatingsV2: false,
      });
    },
    async markWhatsNewSeen(ids: string[]) {
      const { definitions, request } = graph();
      const definition = definitions?.SetItemsStateInWhatsNewFeed;
      if (!definition || !request) throw new Error("Spotify’s release feed updates are unavailable.");
      const result = await request(definition, { items: { items: ids.map(id => ({ id, state: "SEEN" })) } }) as
        { data?: { setItemsStateInWhatsNewFeed?: unknown }; errors?: unknown[] } | undefined;
      if (!result?.data?.setItemsStateInWhatsNewFeed || result.errors?.length) {
        throw new Error("Spotify couldn’t mark releases as seen.");
      }
    },
    spotifyLibrary: (kit?.Platform.LibraryAPI ?? spice?.Platform?.LibraryAPI) as SpotifyLibrary | undefined,
    spotifyMenus: spice?.ReactComponent ?? kit?.ReactComponent,
    queueSpotifyItems: typeof queuePlayer?.addToQueue === "function" ? async (uris: string[]) => {
      await requireLocalPlayback();
      if (!uris.length) throw new Error("This release has no available tracks.");
      await queuePlayer.addToQueue?.(uris.map(uri => ({ uri })));
    } : undefined,
    searchTracks,
    async lookupPlaylistCover(uri: string) {
      const id = cataloguePlaylist.exec(uri)?.[1];
      if (!id || !spotifyWeb) return;
      const images = await spotifyWeb.get(`https://api.spotify.com/v1/playlists/${id}/images`) as SpotifyImage[] | undefined;
      return Array.isArray(images) ? images.find(image => isString(image?.url))?.url : undefined;
    },
    async searchTrackSuggestions(searchTerm: string): Promise<TtmlTrack[]> {
      const { definitions, request } = graph();
      const definition = definitions?.searchModalResults;
      if (!definition || !request) throw new Error("Spotify desktop search is unavailable.");
      const result = await request(definition, {
        searchTerm, offset: 0, limit: 6, numberOfTopResults: 6,
        includeAudiobooks: false, includePreReleases: false, includeAuthors: false,
        includePodcasts: false, includeLocalConcertsField: false,
      });
      const items = result.data?.searchV2?.topResultsV2?.itemsV2;
      if (!Array.isArray(items)) throw new Error("Spotify desktop search is unavailable.");
      const suggestions: TtmlTrack[] = [];
      for (const { item } of items) {
        const track = item?.data;
        if (!track?.name || !track.uri || !isSongUri(track.uri)) continue;
        const artists = catalogueArtists(track.artists) ?? [];
        const images = track.albumOfTrack?.coverArt?.sources?.flatMap(source => source.url ? [{ url: source.url }] : []);
        suggestions.push({ uri: track.uri, name: track.name, artists, album: { images } });
      }
      return suggestions;
    },
    albumTracks,
    lookupTrack,
    lookupTracks,
    async lookupSongwriters(id: string, role?: "lyricist") {
      if (!catalogueId.test(id)) return;
      let cached = trackCredits.get(id);
      if (!cached) {
        const { definitions, request } = graph();
        const definition = definitions?.queryTrackCreditsGroupedModal;
        if (!definition || !request) return;
        const pending = request(definition, { trackUri: `spotify:track:${id}`, contributorsLimit: 100, contributorsOffset: 0 })
          .then(result => result.data?.trackUnion?.creditsTrait?.contributors?.items ?? [])
          .catch(() => {
            deleteIfCurrent(trackCredits, id, pending);
            return [];
          });
        cached = setBounded(trackCredits, id, pending, 96);
      }
      const roles = role === "lyricist" ? /\blyricists?\b/i : /writer|composer|lyricist/i;
      const writers = new Set<string>();
      for (const credit of await cached) {
        const name = credit.name?.trim();
        if (name && roles.test(credit.role ?? "")) writers.add(name);
      }
      return [...writers];
    },
    lookupIsrc,
    lookupAlbum,
    async lookupAlbumPreview(uri: string) {
      const { definitions, request } = graph();
      if (definitions?.getAlbum && request) {
        const result = await request(definitions.getAlbum, { uri, locale: "", offset: 0, limit: 10 }).catch(ignoreFailure);
        const album = result?.data?.albumUnion;
        if (album?.name) {
          const track = album.tracksV2?.items?.find(({ track }) =>
            track?.name && isSongUri(track.uri) && track.playability?.playable !== false)?.track;
          const artists = catalogueArtists(track?.artists ?? album.artists);
          const cover = album.coverArt?.sources?.findLast(({ url }) => url)?.url;
          return { title: album.name, artists, cover: cover && artwork(cover),
            track: track?.uri && track.name ? { uri: track.uri, name: track.name } : undefined };
        }
      }
      const album = await lookupAlbum(uri);
      if (album?.name) {
        const track = album.tracks?.items?.find(({ uri, name, is_playable }) => name && isSongUri(uri) && is_playable !== false);
        return { title: album.name, artists: track?.artists ?? album.artists,
          cover: album.images?.findLast(({ url }) => url)?.url, track };
      }
    },
    spotifyLyrics,
    position() {
      const state = playerState();
      if (state?.isPaused ?? state?.is_paused) {
        const paused = state.positionAsOfTimestamp ?? state.position_as_of_timestamp;
        if (isNumber(paused) && Number.isFinite(paused) && paused >= 0) return paused;
      }
      return kit ? kit.Player.position : spice?.Player.getProgress() ?? 0;
    },
    playbackTransition(name: "audioCrossfade" | "autoMix"): PlaybackToggle | undefined {
      const settings = (kit?.Platform.SettingsAPI ?? spice?.Platform?.SettingsAPI) as {
        playback?: Partial<Record<"audioCrossfade" | "autoMix", PlaybackToggle>>;
      } | undefined;
      const control = settings?.playback?.[name];
      if (typeof control?.getValue === "function" && typeof control.setValue === "function") return control;
    },
    duration: () => kit ? kit.Player.duration : spice?.Player.getDuration?.() ?? 0,
    playing,
    paused() {
      const state = playerState();
      return state?.isPaused ?? state?.is_paused ?? !playing();
    },
    toggle: () => toggleIf(() => true),
    toggleIf,
    // Desktop Spotify exposes a synchronous Connect snapshot. Only use
    // explicit commands when we can verify the local target in this turn.
    immediateLocalPlayback() {
      const player = playerAPI();
      if (!player?.pause || !player.resume) return;
      try {
        const active = getConnectDevicesApi()?.getActiveDevice?.();
        if (!active) return;
        if ("then" in active) {
          void active.catch(ignoreFailure);
          return;
        }
        if (!active.id || !isLocalDevice(active)) return;
        return async (play: boolean) => play ? player.resume!() : player.pause!();
      } catch { return; }
    },
    async previous() { if (await checkLocalPlayback()) return kit ? kit.Player.previous() : spice?.Player.back?.(); },
    next: () => nextIf(() => true),
    nextIf,
    volume: () => kit ? kit.Player.volume : spice?.Player.getVolume?.() ?? 0,
    setVolume(level: number) {
      if (lockedVolume === undefined) writeVolume(level);
    },
    setVolumeIf(level: number, valid: () => boolean) {
      return writeVolume(level, undefined, valid);
    },
    lockedVolume: () => lockedVolume,
    lockVolume(level: number, previousLevel?: number, valid?: () => boolean): (() => Promise<void>) | undefined {
      if (lockedVolume !== undefined || typeof (kit?.Player.setVolume ?? spice?.Player.setVolume) !== "function") return;
      volumeBeforeLock ??= previousLevel ?? this.volume();
      lockedVolume = level;
      const disabledBars = new Map<HTMLElement, { children: Set<HTMLElement>; restore(): void }>();
      const disable = (bar: HTMLElement) => {
        if (bar.inert) return;
        let entry = disabledBars.get(bar);
        if (!entry) {
          const label = `Volume is locked at ${Math.round(level * 100)}% while recording.`;
          const title = bar.getAttribute("title");
          const disabled = bar.getAttribute("aria-disabled");
          bar.setAttribute("data-lyssna-volume-locked", "");
          bar.setAttribute("aria-disabled", "true");
          const removeTooltip = attachSpotifyTooltip(bar, label);
          const listeners = new AbortController();
          const block = (event: Event) => { cancelImmediateEvent(event); };
          const options = { capture: true, signal: listeners.signal };
          for (const event of ["pointerdown", "click", "wheel"]) bar.addEventListener(event, block, options);
          const children = new Set<HTMLElement>();
          entry = { children, restore() {
            listeners.abort();
            removeTooltip();
            bar.removeAttribute("data-lyssna-volume-locked");
            if (title !== null) bar.setAttribute("title", title);
            if (disabled === null) bar.removeAttribute("aria-disabled");
            else bar.setAttribute("aria-disabled", disabled);
            for (const child of children) child.inert = false;
          } };
          disabledBars.set(bar, entry);
        }
        for (const child of entry.children) {
          if (child.parentElement === bar) continue;
          child.inert = false;
          entry.children.delete(child);
        }
        for (const child of bar.children) {
          if (!(child instanceof HTMLElement) || child.inert) continue;
          child.inert = true;
          entry.children.add(child);
        }
      };
      const disableBars = (root: HTMLElement) => {
        if (root.matches(spotifyVolumeBar)) disable(root);
        if (root.childElementCount) root.querySelectorAll<HTMLElement>(spotifyVolumeBar).forEach(disable);
      };
      const html = document.documentElement;
      disableBars(html);
      const observer = new MutationObserver((changes) => {
        for (const [bar, { restore }] of disabledBars) {
          if (bar.isConnected) continue;
          restore();
          disabledBars.delete(bar);
        }
        for (const { target, addedNodes } of changes) {
          if (target instanceof HTMLElement && disabledBars.has(target)) disable(target);
          for (const node of addedNodes) if (node instanceof HTMLElement) disableBars(node);
        }
      });
      observer.observe(html, { childList: true, subtree: true });
      // Spotify can round-trip the same slider position through a quantized volume.
      const atTarget = (current: number) => Math.abs(current - level) <= 0.0001;
      const enforceVolume = () => {
        volumeWrite = volumeWrite.then(async () => {
          if (lockedVolume === level && !atTarget(this.volume())) await writeVolume(level, level, valid);
        }).catch(ignoreFailure);
      };
      enforceVolume();
      const unwatch = this.watchVolume((current) => {
        if (!atTarget(current)) enforceVolume();
      });
      return () => {
        unwatch();
        observer.disconnect();
        for (const { restore } of disabledBars.values()) restore();
        lockedVolume = undefined;
        volumeWrite = volumeWrite.then(async () => {
          if (lockedVolume !== undefined) return;
          const previous = volumeBeforeLock;
          try {
            if (previous !== undefined && previous >= 0 && previous <= 1 && (valid || previous !== this.volume())) {
              await writeVolume(previous);
              if (valid) {
                for (let i = 0; i < 30 && Math.abs(previous - this.volume()) > 0.001; i++)
                  await new Promise(resolve => setTimeout(resolve, 50));
              }
            }
          } finally {
            if (lockedVolume === undefined) volumeBeforeLock = undefined;
          }
        }).catch(ignoreFailure);
        return volumeWrite;
      };
    },
    repeat: () => kit ? kit.Player.repeat : repeatModes[spice?.Player.getRepeat?.() ?? 0] ?? "off",
    repeatTrackBlocked() {
      const restrictions = playerState()?.restrictions;
      return restrictions?.canToggleRepeatTrack === false || !!restrictions?.disallowTogglingRepeatTrackReasons?.length;
    },
    async setRepeat(mode: RepeatMode, needed = () => true) {
      if (!await checkLocalPlayback() || !needed()) return;
      if (kit) return kit.Player.setRepeat?.(mode);
      const player = spice?.Player.origin;
      const index = repeatModes.indexOf(mode);
      return player?.setRepeat ? player.setRepeat(index) : spice?.Player.setRepeat?.(index);
    },
    shuffle: () => kit ? kit.Player.shuffle : spice?.Player.getShuffle?.() ?? false,
    async toggleShuffle() { if (await checkLocalPlayback()) return kit ? kit.Player.setShuffle?.(!kit.Player.shuffle) : spice?.Player.toggleShuffle?.(); },
    liked: () => kit ? kit.Player.liked : spice?.Player.getHeart?.() ?? false,
    toggleLiked: () => kit ? kit.Player.setLiked?.(!kit.Player.liked) : spice?.Player.toggleHeart?.(),
    canJumpDJ: () => !!djAction(),
    async jumpDJ() { if (await checkLocalPlayback()) return djAction()?.(); },
    djPromptSession(playlistUri?: string, requirePrompt = false) {
      const state = playerState();
      if (playlistUri && state?.context?.uri !== playlistUri) return;
      if (requirePrompt && !state?.signals?.includes("prompt")) return;
      return djPromptSession(state);
    },
    async promptDJ(text: string, session: string, input: "text" | "voice" = "text") {
      await requireLocalPlayback();
      const player = playerAPI();
      const state = playerState(player);
      if (!state || djPromptSession(state) !== session) throw new Error("The DJ session changed. Reopen Ask DJ to try again.");
      if (!player?.sendSignal || !state.signals?.includes("prompt")) {
        throw new Error("Spotify hasn’t enabled requests for this DJ session.");
      }
      const prompt = text.trim();
      if (!validDJPrompt(prompt)) {
        throw new Error("Enter a request of 1 to 500 characters with no unsupported characters.");
      }
      try {
        await player.sendSignal("prompt", encodeDJPrompt(prompt, input));
      } catch (cause) {
        throw new Error("Spotify couldn’t send your DJ request. Try again.", { cause });
      }
    },
    djNarrating: () => isDJNarration(playerState()),
    playbackId: () => playerState()?.playbackId,
    playbackContextUri: () => playerState()?.context?.uri,
    playbackItemUri: () => currentTrack()?.uri,
    playbackItemUid: () => playerState()?.item?.uid,
    creatorPlaybackContext,
    async restoreCreatorPlaybackContext(snapshot: CreatorPlaybackContext, position: number, playing: boolean) {
      if (!await checkLocalPlayback()) return;
      await playerAPI()?.play?.(snapshot.source, {}, {
        skipTo: snapshot.track, seekTo: Math.max(0, Math.round(position)), initiallyPaused: !playing, alwaysPlaySomething: false,
      });
    },
    artistHeader,
    artistGalleryPhoto,
    releaseYear,
    canvasMetadata,
    queryCanvas,
    navigate(path: string) {
      const routes = history();
      if (!routes) return false;
      if (routes.push) routes.push(path);
      else routes.replace(path);
      return true;
    },
    upcomingUri,
    upcomingCover(trackId: string) {
      const uri = `spotify:track:${trackId}`;
      let url = matchingArtwork(uri, item => {
        const cover = albumArtwork(item);
        if (cover) return spotifyImageUrl(cover);
      });
      if (!url) {
        const queued = kit?.Queue?.next?.[0];
        if (queued?.uri === uri) url = spotifyImageUrl(queued.image);
      }
      if (url) queuedCover = { id: trackId, url };
      return url;
    },
    upcomingLyrics(index = 0) {
      const item = upcomingTrack(index);
      const id = upcomingUri(index, item)?.match(catalogueTrack)?.[1];
      if (!id) return;
      return { id, isrc: normalizeIsrc(item?.metadata?.isrc), duration: Number(item?.metadata?.duration) || 0,
        dj: isDJContext(playerState()?.context) };
    },
    upcomingAlbum() {
      const next = upcomingTrack(0);
      const uri = next?.album?.uri ?? next?.metadata?.album_uri;
      const playing = currentTrack();
      if (uri && uri !== (playing?.album?.uri ?? playing?.metadata?.album_uri))
        return { uri, upc: next?.album?.upc ?? next?.metadata?.album_upc };
    },
    upcoming() {
      const track = upcomingTrack(0);
      if (track === null) return;
      const next = kit?.Queue?.next[0];
      if (next && (!next.uri || !track?.uri || next.uri === track.uri))
        return { title: next.title, artist: next.artist, image: artwork(next.image ?? "") };
      const local = localSongTags(track?.uri ?? spice?.Queue?.nextTracks?.[0]?.uri ?? "");
      const title = track?.name || track?.metadata?.title || local?.title;
      if (title) {
        const image = track ? albumArtwork(track) : "";
        const alternate = [track?.metadata?.image_url, track?.metadata?.image_small_url]
          .map(url => artwork(url ?? "")).find(url => url && url !== image);
        return { title, artist: track?.artists?.[0]?.name || track?.metadata?.artist_name || local?.artist || "", image, alternate };
      }
    },
    analysis: (trackId: string) => {
      if (trackId.startsWith("spotify:local:")) return;
      const cached = analyses.get(trackId);
      if (cached) {
        analyses.delete(trackId);
        analyses.set(trackId, cached);
        return cached;
      }
      const uri = `spotify:track:${trackId}`;
      const load = kit ? kit.Audio?.analysis(uri) : spice?.getAudioData?.(uri);
      if (!load) return;
      // Spotify includes timbre vectors, tatums and other analysis data
      // that the visualiser, timing editor and Wrapped never consume.
      const pending = load.then((data): AudioAnalysis | null => data && ({
        track: data.track && { duration: data.track.duration, tempo: data.track.tempo },
        beats: data.beats?.map(({ start, duration }) => ({ start, duration })),
        segments: data.segments?.map(({ start, duration, pitches, loudness_max, loudness_max_time, loudness_start, loudness_end }) =>
          ({ start, duration, pitches, loudness_max, loudness_max_time, loudness_start, loudness_end })),
      })).catch(() => null);
      return setBounded(analyses, trackId, pending, 3);
    },
    mainView() {
      return document.querySelector<HTMLElement>(".Root__main-view, .main-view-panel, #main-view");
    },
    spotifyUsername() {
      const value = kit?.Platform.username ?? spice?.Platform?.username;
      return isString(value) && value ? value : undefined;
    },
    rightSidebarPanel() {
      try {
        const panel = layoutStorage?.getItem("ui.right_sidebar_content");
        return isString(panel) ? panel : undefined;
      } catch { return undefined; }
    },
    rightSidebarWidth: layoutStorage && typeof layoutStorage.getItem === "function" && typeof layoutStorage.setItem === "function"
      ? {
        read() {
          const width = layoutStorage.getItem("panel-width");
          return isNumber(width) && Number.isFinite(width) && width > 0 ? width : undefined;
        },
        save(width: number) {
          layoutStorage.setItem("panel-width", width);
        },
      } : undefined,
    viewLocation,
    restoreView(path: string) {
      history()?.replace(path);
    },
    async leaveOtherLyricsView() {
      const routes = history();
      if (routes && otherMainView(routes.location)) {
        const index = routes.index ?? 0;
        const previous = routes.entries?.slice(0, index).findLastIndex((location) => !otherMainView(location)) ?? -1;
        const go = routes.go?.bind(routes);
        if (go && previous >= 0) {
          // Browser history can finish after the button handler returns. Wait so
          // its route notification closes the old page before mounting ours.
          let unlisten: Removal | undefined;
          let timeout: number | undefined;
          try {
            await new Promise<void>((resolve) => {
              unlisten = routes.listen(() => { if (!otherMainView(routes.location)) resolve(); });
              timeout = window.setTimeout(resolve, 500);
              go(previous - index);
            });
          } finally {
            clearTimeout(timeout);
            unlisten?.();
          }
        }
        if (otherMainView(routes.location)) routes.replace("/");
        return;
      }
      // Some Spotify clients open lyrics as a Now Playing sidebar variant.
      document.querySelector<HTMLButtonElement>(`${nativeLyricsButton}[aria-pressed="true"]`)?.click();
    },
    watchRoute,
    watchViewSwitch(listener: (source: "route" | "lyrics" | "home", action?: string) => void): Removal {
      const unlisten = watchRoute((_, action) => listener("route", action));
      const selectView = (event: MouseEvent) => {
        if (!(event.target instanceof Element)) return;
        if (event.target.closest(otherLyricsButtons)) listener("lyrics");
        else if (event.target.closest(homeButton)) listener("home");
      };
      document.addEventListener("click", selectView, true);
      return () => {
        unlisten?.();
        document.removeEventListener("click", selectView, true);
      };
    },
    watch(listener: () => void, progress = false): Removal {
      if (kit) {
        const events = progress ? ["track", "playpause", "state"] : ["track", "playpause"];
        const remove = events.map((event) => kit.Player.on(event, listener));
        return () => remove.forEach((dispose) => dispose());
      }
      const events = progress ? ["songchange", "onplaypause", "onprogress"] : ["songchange", "onplaypause"];
      for (const event of events) spice?.Player.addEventListener(event, listener);
      return () => events.forEach((event) => spice?.Player.removeEventListener(event, listener));
    },
    watchPauseIntent(listener: (pause: boolean) => void): Removal {
      const events = playerAPI()?._events ?? queuePlayer?._events;
      if (!events?.addListener || !events.removeListener) return () => {};
      let active = true;
      const onAction = (event: PlayerAction) => {
        const action = event.data?.action;
        if (action !== "pause" && action !== "resume" && action !== "play") return;
        // Let Spotify finish dispatching the cancellable action before observing it.
        queueMicrotask(() => {
          if (active && !event.defaultPrevented) listener(action === "pause");
        });
      };
      events.addListener("action", onAction);
      return () => { active = false; events.removeListener?.("action", onAction); };
    },
    watchQueue(listener: () => void): Removal {
      const api = playerAPI() ?? queuePlayer;
      const events = api?._events;
      if (!events?.addListener || !events.removeListener) return () => {};
      let latest: PlaybackQueue | undefined;
      const update = (event: QueueUpdate) => {
        latest = event.data;
        listener();
      };
      try {
        events.addListener("queue_update", update);
      } catch {
        // Older clients may expose only the player state's nextItems.
        return () => {};
      }
      // Spotify updates its local snapshot before emitting queue_update.
      // An empty queue may wait 500 ms, longer than a near-end preload.
      let snapshot = typeof api?.getQueue === "function" ? api.getQueue.bind(api) : undefined;
      function read() {
        if (snapshot) {
          try {
            const queue = snapshot();
            if (!queue) return latest;
            if (!("then" in queue)) return queue;
            // Probe asynchronous clients once. Never overwrite a newer
            // event or revive a queue after its subscribers have gone.
            void queue.then(initial => {
              if (readQueue !== read || latest) return;
              latest = initial;
              listener();
            }, ignoreFailure);
          } catch { /* Use the event payload when synchronous reads are unavailable. */ }
          snapshot = undefined;
        }
        return latest;
      }
      readQueue = read;
      read();
      return () => {
        events.removeListener?.("queue_update", update);
        readQueue = undefined;
      };
    },
    watchControls(listener: () => void, includeTrack = false): Removal {
      // The display item and the player state can arrive independently.
      if (kit) return includeTrack ? this.watch(listener, true) : kit.Player.on("state", listener);
      const events = spice?.Player.origin?._events;
      if (!events?.removeListener) return this.watch(listener, true);
      const stopTrack = includeTrack ? this.watch(listener) : undefined;
      events.addListener("update", listener);
      return () => { stopTrack?.(); events.removeListener?.("update", listener); };
    },
    watchVolume(listener: (volume: number) => void): Removal {
      const playback = (kit?.Platform.PlaybackAPI ?? spice?.Platform?.PlaybackAPI) as PlaybackAPI | undefined;
      const events = playback?.getEvents?.() ?? playback?._events;
      let last: number | undefined;
      const update = (event?: VolumeEvent) => {
        const volume = event?.data?.volume ?? event?.volume ?? this.volume();
        if (!Number.isFinite(volume) || volume < 0 || volume > 1 || volume === last) return;
        last = volume;
        listener(volume);
      };
      update();
      if (events?.addListener && events.removeListener) {
        const remove = events.addListener("volume", update);
        return typeof remove === "function" ? remove : () => events.removeListener?.("volume", update);
      }
      // Older clients can miss volume changes in player state while paused.
      const timer = window.setInterval(update, 125);
      return () => window.clearInterval(timer);
    },
    button(label: string, click: () => void): LyricsButton {
      if (kit) {
        const button = (kit.Playbar ?? kit.Topbar).add({ label, icon: lyssnaLogo, onClick: click });
        if (kit.Playbar && button.element) button.element.dataset.lyssnaPlaybarLyrics = "";
        const detachTooltip = button.element?.title ? attachSpotifyTooltip(button.element, label) : undefined;
        return {
          setActive(active: boolean) { button.active = active; },
          remove() { detachTooltip?.(); button.remove(); },
        };
      }
      const element = document.createElement("button");
      element.type = "button";
      element.className = "lyssna-playbar-view-button lyssna-playbar-button";
      element.dataset.lyssnaPlaybarLyrics = "";
      element.setAttribute("aria-label", label);
      element.setAttribute("aria-pressed", "false");
      element.innerHTML = lyssnaLogo;
      const detachTooltip = attachSpotifyTooltip(element, label);
      element.addEventListener("click", click);
      return {
        setActive(active: boolean) {
          element.setAttribute("aria-pressed", String(active));
        },
        sync(controls) {
          if (controls && element.parentElement !== controls) controls.prepend(element);
        },
        remove() {
          detachTooltip();
          element.removeEventListener("click", click);
          element.remove();
        },
      };
    },
    mount(container: HTMLElement): Root {
      return dom.createRoot?.(container) ?? {
        render: (node) => dom.render?.(node, container),
        unmount: () => { dom.unmountComponentAtNode?.(container); },
      };
    },
  };
}

export type Host = ReturnType<typeof getHost>;
