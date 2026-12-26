import { readLocalJson, writeLocalJson } from "./local-storage";
import { motionPreference } from "./motion-preference";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { ArrowRight, LoaderCircle, MicVocal, Music, Pause, Play, RotateCw, X } from "lucide-react";
import { lyssnaLogo, type Host } from "./host";
import { lookupPlaylistUriByName } from "./enhancements/playlistFolders";
import { hasLyssnaSession, subscribeLyssnaAccount } from "./lyssna-account";
import { LyssnaSignIn } from "./lyssna-sign-in";
import { FeedbackNotice } from "./feedback-notice";
import { Ambience } from "./lyssna/ambience";
import { IS_MAC } from "./creator/environment";
import { lyricsChanged } from "./local-lyrics";
import { MotionArtwork, useAlbumMotionArtwork } from "./motion-artwork";
import { playbarSelectors } from "./playbar-controls";
import { usePlayback } from "./playback";
import { readSettingFlag, readSettings, settingsEvent } from "./settings";
import { SongSheetScope } from "./song-sheet";
import { requireLocalPlayback } from "./spotify-connect";
import { spotifySongKey, spotifySongUri } from "./spotify-song";
import { isListeningPlaceStory, storyDuration, wrappedHero, wrappedStoryAudioClip, wrappedStoryHolds, wrappedStorySong, wrappedStorySoundtrack, type Wrapped, type WrappedSong, type WrappedStory } from "./wrapped-data";
import { countdownPlaces, storyLayout, withPlace, wrappedPlaylistStory, type WrappedEntry } from "./wrapped-layout";
import { loadSpotifyWrapped, wrappedPlaylistCover } from "./wrapped-spotify";
import { createWrappedPlayback } from "./wrapped-playback";
import { observeWrappedFooter } from "./wrapped-footer";
import { LEAD_MS, SaveButton, StoryContent, StoryDownload, summaryContext } from "./wrapped-story";
import { WrappedRing } from "./wrapped-ring";
import type { WrappedAudioLevels } from "./wrapped-audio-levels";
import { WrappedCanvas } from "./wrapped-canvas";
import { WrappedClipAudio } from "./wrapped-audio";
import { WrappedVideo } from "./wrapped-video";
import { listeningPlacePanorama } from "./wrapped-place";
import { preloadWrappedLyrics, prepareWrappedLyricCue, wrappedTrackDuration, type WrappedLyricCache } from "./wrapped-lyrics";
import lyricsStyles from "./lyssna/lyrics.css?inline";
import feedbackCss from "./feedback-notice.css?inline";
import styles from "./wrapped-view.css?inline";

const HOLD_MS = 220;
const soundtrackExitMs = 220;
const availabilityIntervalMs = 6 * 60 * 60 * 1000;
const storyControls = "button, a, .wrapped-footer, .lyssna-sign-in";
const ignoreNavigation = `${storyControls}, [data-playable]`;
const ignoreSecondaryNavigation = `${storyControls}, [data-playable]:not(.wrapped-deck)`;
const thanksStory: WrappedStory = {
  id: "lyssna-thanks", label: "Thanks for being part of Lyssna", lines: [], facts: [], songs: [], pictures: [],
};

type RenderCaptions = (uri: string, preloadedLyrics: WrappedLyricCache) => ReactNode;
type ConsolePlaylist = { rank: number; title: string };
const playlistConsole = window as Window & {
  lyssnaWrappedPlaylists?: {
    add(title: string, spotifyLink?: string): ConsolePlaylist[];
    remove(rankOrTitle: number | string): ConsolePlaylist[];
    reset(): ConsolePlaylist[];
  };
};

function playlistUri(link: string) {
  if (typeof link !== "string") throw new TypeError("Use a Spotify playlist link or URI.");
  const supplied = link.trim();
  const existing = /^spotify:playlist:([a-z\d]{22})$/i.exec(supplied)?.[1];
  if (existing) return `spotify:playlist:${existing}`;
  const url = URL.parse(supplied);
  const id = url?.origin === "https://open.spotify.com" &&
    /^\/(?:intl-[a-z-]+\/)?playlist\/([a-z\d]{22})\/?$/i.exec(url.pathname)?.[1];
  if (id) return `spotify:playlist:${id}`;
  throw new TypeError("Use a Spotify playlist link or URI.");
}

function artistPackTrack(layout?: ReturnType<typeof storyLayout>) {
  return layout?.packSongs?.find(song => song.uri === layout.entries[0]?.uri) ?? layout?.packSongs?.[0];
}

function upcomingTrack(stories: WrappedStory[], index: number, current?: WrappedSong) {
  for (let at = index + 1; at < stories.length; at++) {
    const item = stories[at];
    let song = wrappedStorySong(item);
    if (!song && (item.pack?.variant === "intro" || item.id === "artist-cards-1"))
      song = artistPackTrack(storyLayout(item, stories[at + 1]));
    if (song && (song.uri !== current?.uri || song.preview !== current?.preview)) return song;
  }
}

function playlistInfo(stories: WrappedStory[]) {
  const playlists = new Map<string, string | undefined>();
  let playlistRanking: { id: string; entries: WrappedEntry[] } | undefined;
  for (const item of stories) {
    if (!wrappedPlaylistStory(item)) continue;
    const { entries } = storyLayout(item);
    if (entries.length) playlistRanking ??= { id: item.id, entries };
    for (const entry of entries) playlists.set(entry.title, entry.image);
  }
  return { playlists, playlistRanking };
}

async function listeningPlaceTracks(host: Host, story: WrappedStory) {
  const layout = storyLayout(story);
  if (layout.songs.length >= 2) return layout.songs.slice(0, 2);
  if (layout.entries.length < 2) return [];
  const trackName = (value: string) => value.normalize("NFKC").trim().toLowerCase();
  const known = story.audio ? [...story.songs, story.audio] : story.songs;
  const tracks = await Promise.all(layout.entries.slice(0, 2).map(async entry => {
    const titleLine = story.lines.findIndex(line => line.text === entry.title);
    const credit = entry.sub ?? (titleLine >= 0 ? story.lines[titleLine + 1]?.text : undefined);
    const primaryArtist = credit?.split(/,\s*/)[0];
    if (!primaryArtist) return;
    const artist = trackName(primaryArtist);
    const title = trackName(entry.title);
    const existing = known.find(song => trackName(song.title) === title && trackName(song.artists.split(/,\s*/)[0]) === artist);
    if (existing) return existing;
    const query = `${entry.title} ${primaryArtist}`;
    const results = await host.searchTrackSuggestions(query).catch(() => []);
    const matches = results.filter(track => trackName(track.name) === title && track.artists.some(item => trackName(item.name) === artist));
    const match = matches.find(track => track.album?.images?.some(image => sameArtwork(entry.image, image.url))) ?? matches[0];
    if (match) return { uri: match.uri, title: entry.title, artists: credit ?? primaryArtist, image: entry.image };
  }));
  return tracks.filter(track => track !== undefined);
}

function rememberedListeningAge(account: string | undefined, stories: WrappedStory[], firstSoundtrack: number, story?: WrappedStory) {
  const quiz = story?.quiz;
  if (!account || !story || !quiz || !/^listening-age(?:-|$)/i.test(story.id)) return;
  let year: string | undefined;
  for (const item of stories) {
    year = item.lines.find(line => /\bfirst song you played in 20\d\d\b/i.test(line.text))?.text;
    if (year) break;
  }
  const firstSong = firstSoundtrack < 0 ? undefined : wrappedStorySong(stories[firstSoundtrack])?.uri;
  const recap = JSON.stringify([story.id, year, firstSong, quiz.before, quiz.after, quiz.answer, quiz.choices.map(choice => choice.text)]);
  const key = `lyssna-lyrics.wrapped-listening-age.${encodeURIComponent(account)}`;
  let answer: number | undefined;
  try {
    const saved = readLocalJson(key);
    if (saved?.recap === recap && Number.isInteger(saved.answer) && quiz.choices[saved.answer]) answer = saved.answer;
  } catch { /* Treat unavailable storage as an unanswered quiz. */ }
  return { key, recap, answer };
}

function WrappedView({ host, account, renderCaptions, nowPlayingOpen, suspended, onStart, onAvailability, suspend, close }: {
  host: Host; account?: string; renderCaptions: RenderCaptions;
  nowPlayingOpen: boolean; suspended: boolean;
  onStart: () => void;
  onAvailability: (available: boolean) => void;
  suspend: () => void;
  close: () => void;
}) {
  const [recap, setRecap] = useState<Wrapped>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [countFinished, setCountFinished] = useState(false);
  const [chosenAnswer, setChosenAnswer] = useState<number | null>(null);
  const [selection, setSelection] = useState<WrappedSong>();
  const [settings, setSettings] = useState(readSettings);
  const [systemReduceMotion, setSystemReduceMotion] = useState(() => motionPreference().matches);
  const reduceMotion = settings.reduce_motion || systemReduceMotion;
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [music, setMusic] = useState(true);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [playingStory, setPlayingStory] = useState<string>();
  const [canvasStaging, setCanvasStaging] = useState<HTMLDivElement | null>(null);
  const [backgroundCanvas, setBackgroundCanvas] = useState<HTMLDivElement | null>(null);
  const [readyCanvases, setReadyCanvases] = useState<ReadonlySet<string>>(() => new Set());
  const [playlistCovers, setPlaylistCovers] = useState<ReadonlyMap<string, { uri: string; image?: string }>>();
  const [editedPlaylists, setEditedPlaylists] = useState<WrappedEntry[]>();
  const [placeTracks, setPlaceTracks] = useState<ReadonlyMap<WrappedStory, WrappedSong[]>>();
  const placeTiming = useRef<{ story: WrappedStory; remaining: number }>(undefined);
  const hold = useRef<{ timer: number; held: boolean }>(undefined);
  const startButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const storyProgress = useRef<HTMLElement>(null);
  const playback = useRef<ReturnType<typeof createWrappedPlayback>>(undefined);
  const genreBars = useRef<HTMLSpanElement>(null);
  const mediaLevels = useRef<WrappedAudioLevels>(undefined);
  const showingArtistVideo = useRef(false);
  const stories = useMemo(() => recap ? [...recap.stories, thanksStory] : [], [recap]);
  const { playlists, playlistRanking } = useMemo(() => playlistInfo(stories), [stories]);
  const preloadedLyrics = useMemo<WrappedLyricCache>(() => new Map(), [host]);
  const places = useMemo(() => countdownPlaces(stories), [stories]);
  const summary = useMemo(() => summaryContext(recap?.stories ?? []), [recap]);
  const campaign2026 = useMemo(() => stories.some(item =>
    item.texture?.startsWith("https://campaigns-service.spotifycdn.com/wrapped-2026/")), [stories]);
  const firstSoundtrack = useMemo(() => stories.findIndex(item => item.audio || item.songs.length), [stories]);
  const intro = !recap;
  const current = stories[index];
  const finale = current === thanksStory;
  const branded = intro || finale;
  const next = stories[index + 1];
  const place = current && places.get(current.id);
  const placeSongs = current?.scene?.tracks.length ? current.scene.tracks : current && placeTracks?.get(current);
  const story = useMemo(() => current && withPlace(current, place?.label), [current, place]);
  const listeningPlace = !!story && isListeningPlaceStory(story);
  const placeClip = listeningPlace ? story?.scene?.video ?? story?.video : undefined;
  const placePanorama = story && listeningPlace
    ? story.scene?.thumbnail ?? placeClip?.thumbnail ?? listeningPlacePanorama(story) : undefined;
  const placeScene = listeningPlace && !!(placePanorama || placeClip);
  const artistVideo = listeningPlace ? undefined : story?.video;
  const layout = useMemo(() => {
    if (!story) return;
    const result = storyLayout(story, next, summary.artists);
    if (playlistRanking?.id === story.id) return { ...result, entries: editedPlaylists ?? playlistRanking.entries.slice(0, 5) };
    if (!placeSongs?.length || !result.entries.length) return result;
    return { ...result, entries: result.entries.map(entry => ({
      ...entry, uri: placeSongs.find(song => song.title === entry.title)?.uri ?? entry.uri,
    })) };
  }, [story, next, placeSongs, summary.artists, playlistRanking, editedPlaylists]);
  const openingSong = index < firstSoundtrack ? wrappedStorySong(stories[firstSoundtrack]) : undefined;
  const firstYearSong = layout?.years[0]?.song;
  const rememberedAge = useMemo(() => rememberedListeningAge(account, stories, firstSoundtrack, current), [account, stories, firstSoundtrack, current]);
  const answered = chosenAnswer ?? rememberedAge?.answer ?? null;
  const listeningAge = !!story?.quiz && /^listening-age(?:-|$)/i.test(story.id);
  const revealQuiz = listeningAge && answered !== null ? story.quiz : undefined;
  const upcomingAgeSong = listeningAge && !revealQuiz ? story.quiz?.revealSong
    : current?.id === "listening-age-1" && next?.id === "listening-age-2" ? next.quiz?.revealSong : undefined;
  const clipAudio = current && !revealQuiz && !selection && !firstYearSong && !placeScene && !artistVideo
    ? wrappedStoryAudioClip(current, campaign2026) : undefined;
  const soundtrack = revealQuiz ? revealQuiz.revealSong : clipAudio ? undefined : placeScene ? selection
    : selection ?? placeSongs?.[0] ?? firstYearSong ??
    wrappedStorySoundtrack(stories, index) ?? artistPackTrack(layout) ?? openingSong;
  const twinTrack = current?.id === "wrapped-twin-4" ? wrappedStorySong(current) : undefined;
  const save = story?.save ?? (twinTrack ? { uri: twinTrack.uri, label: "Save to Liked Songs", done: "Saved to Liked Songs" } : undefined);
  const inlinePlaylist = !!save?.uri.startsWith("spotify:playlist:") && !!layout && !layout.cards.length && !placeScene;
  const waitingForAnswer = !!story?.quiz && answered === null;
  const minutesCount = !!story && /^minutes-listened(?:-|$)/i.test(story.id) && !!wrappedHero(story);
  const finishCount = useCallback(() => setCountFinished(true), []);
  const interactiveResult = !!(minutesCount || artistVideo || placeScene || story?.quiz || layout?.years.length || layout?.cards.length || layout?.picks.length || layout?.deck);
  const holds = !!story && (interactiveResult || reduceMotion ||
    wrappedStoryHolds(stories, index));
  const slideDuration = current && (place?.rank === 2 || place?.rank === 3 ? 16_000 : storyDuration(current));
  const autoplayLabel = holds ? "This recap card advances manually" : paused ? "Resume stories" : "Pause stories";

  const native = usePlayback(host);
  const nativeUri = native.track?.id ? spotifySongUri(native.track.id) : undefined;
  const playingUri = playingStory === nativeUri ? nativeUri : undefined;
  const trackId = spotifySongKey(playingUri);
  const shownSoundtrack = playingUri && native.track
    ? {
      uri: playingUri, title: native.track.title, artists: native.track.artists,
      image: native.track.cover || (playingUri === soundtrack?.uri ? soundtrack.image : undefined),
    }
    : soundtrack;
  const canvasTrack = trackId ?? spotifySongKey(music ? soundtrack?.uri : undefined);
  const nextCanvasTrack = useMemo(() => {
    const secondPlaceId = spotifySongKey(placeSongs?.[1]?.uri);
    if (!selection && secondPlaceId && secondPlaceId !== canvasTrack) return secondPlaceId;
    for (let at = index + 1; at < stories.length; at++) {
      const id = spotifySongKey(wrappedStorySong(stories[at])?.uri);
      if (id && id !== canvasTrack) return id;
    }
  }, [stories, index, canvasTrack, placeSongs, selection]);
  const canvasTracks = !suspended && !finale && settings.canvas_lyrics && !reduceMotion && music && !artistVideo && !placeScene
    ? [canvasTrack, nextCanvasTrack].filter((id): id is string => !!id) : [];
  const feature = layout?.feature;
  const nativeCover = trackId === canvasTrack ? native.track?.cover : undefined;
  const cover = nativeCover || soundtrack?.image || "";
  const featureMatches = !!feature && !!canvasTrack && (spotifySongKey(feature.uri) === canvasTrack ||
    sameArtwork(feature.image, cover) || sameArtwork(feature.image, soundtrack?.image));
  const canvasReady = !!canvasTrack && canvasTracks.includes(canvasTrack) && readyCanvases.has(canvasTrack);
  const animateCover = !suspended && !!trackId && featureMatches && !place && !canvasReady && settings.apple_animated_artwork !== "off" && !reduceMotion;
  const motion = useAlbumMotionArtwork(playingUri ? native.track : undefined, animateCover);
  const setCanvasReady = useCallback((id: string, ready: boolean) => {
    setReadyCanvases(previous => {
      if (previous.has(id) === ready) return previous;
      const next = new Set(previous);
      if (ready) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const player = createWrappedPlayback(host, setPlayingStory, (song, duration) =>
      prepareWrappedLyricCue(host, song, duration, readSettings(), preloadedLyrics));
    playback.current = player;
    const media = motionPreference();
    const syncMotion = () => setSystemReduceMotion(media.matches);
    const syncSettings = () => setSettings(readSettings());
    const invalidateLyrics = () => preloadedLyrics.clear();
    media.addEventListener("change", syncMotion);
    window.addEventListener(settingsEvent, syncSettings);
    window.addEventListener(lyricsChanged, invalidateLyrics);
    return () => {
      media.removeEventListener("change", syncMotion);
      window.removeEventListener(settingsEvent, syncSettings);
      window.removeEventListener(lyricsChanged, invalidateLyrics);
      window.clearTimeout(hold.current?.timer);
      playback.current = undefined;
      player.dispose();
    };
  }, [host, preloadedLyrics]);

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    const { signal } = controller;
    void requireLocalPlayback().then(() => {
      signal.throwIfAborted();
      return loadSpotifyWrapped(signal);
    }).then(wrapped => {
      if (controller.signal.aborted) return;
      onAvailability(!!wrapped);
      if (!wrapped) {
        setError("Spotify has no Wrapped stories for this account.");
        setLoading(false);
        return;
      }
      setRecap(wrapped);
    }, reason => {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "Try again in a moment.");
      setLoading(false);
    });
    return () => controller.abort();
  }, [loading, onAvailability]);

  useEffect(() => {
    if (suspended) return;
    (intro ? startButton : closeButton).current?.focus({ preventScroll: true });
  }, [intro, suspended]);

  useEffect(() => {
    if (!suspended) return;
    window.clearTimeout(hold.current?.timer);
    hold.current = undefined;
    setHolding(false);
    playback.current?.stop(false, !!artistVideo);
  }, [host, suspended, artistVideo]);

  useEffect(() => {
    if (suspended || !current) return;
    const leavingArtistVideo = showingArtistVideo.current && !artistVideo;
    showingArtistVideo.current = !!artistVideo;
    if (artistVideo) return;
    const silent = !soundtrack && !clipAudio && (placeScene || /^listening-age(?:-|$)/i.test(current.id));
    if (!music || silent) playback.current?.stop(true);
    else if (soundtrack) playback.current?.follow(soundtrack);
    else if (leavingArtistVideo && !clipAudio) playback.current?.resumeAfterVideo();
  }, [host, music, soundtrack, current, artistVideo, suspended, placeScene, clipAudio]);

  const pauseSpotifySoundtrack = useCallback(() => playback.current?.pauseForVideo(), []);
  const restoreVideoSoundtrack = useCallback(() => {
    playback.current?.resumeAfterVideo();
  }, []);

  useEffect(() => {
    const places = stories.filter(item => isListeningPlaceStory(item) && !item.scene?.tracks.length);
    if (!places.length) return;
    let live = true;
    void Promise.all(places.map(async item => [item, await listeningPlaceTracks(host, item)] as const)).then(tracks => {
      if (live) setPlaceTracks(new Map(tracks));
    });
    return () => { live = false; };
  }, [host, stories]);

  useEffect(() => {
    const first = placeSongs?.[0];
    const second = placeSongs?.[1];
    if (suspended || placeScene || !current || !first || !second || selection || !music || !native.playing ||
      playingUri !== first.uri || holding || (paused && !holds)) return;
    const timing = placeTiming.current?.story === current
      ? placeTiming.current : { story: current, remaining: storyDuration(current) / 2 };
    placeTiming.current = timing;
    const started = performance.now();
    const timer = window.setTimeout(() => setSelection(second), timing.remaining);
    return () => {
      window.clearTimeout(timer);
      timing.remaining = Math.max(0, timing.remaining - (performance.now() - started));
    };
  }, [current, placeSongs, selection, music, native.playing, playingUri, holding, paused, holds, suspended, placeScene]);

  useEffect(() => {
    let live = true;
    void Promise.all([...playlists].map(async ([title, cover]) => {
      const uri = await lookupPlaylistUriByName(title);
      if (!uri || !live) return;
      const image = cover ?? await wrappedPlaylistCover(uri, host);
      return [title, { uri, image }] as const;
    })).then(covers => {
      if (live) setPlaylistCovers(new Map(covers.filter(cover => cover !== undefined)));
    }).catch(() => {});
    return () => { live = false; };
  }, [playlists, host]);

  useEffect(() => {
    if (!playlistRanking) return;
    const removed = new Set<WrappedEntry>();
    const added: WrappedEntry[] = [];
    const visible = () => [...playlistRanking.entries, ...added].filter(entry => !removed.has(entry)).slice(0, 5);
    const list = () => visible().map(({ title }, index) => ({ rank: index + 1, title }));
    function update() {
      const entries = visible().map((entry, index) => ({ ...entry, rank: index + 1, eyebrow: undefined }));
      setEditedPlaylists(entries);
      return list();
    }
    const commands = {
      add(title: string, spotifyLink?: string) {
        if (typeof title !== "string" || !title.trim()) throw new TypeError("Enter a playlist name.");
        title = title.trim();
        const entries = visible();
        if (entries.length >= 5) throw new Error("Remove a playlist to free up a spot first.");
        if (entries.some(entry => entry.title.toLowerCase() === title.toLowerCase())) {
          throw new Error("That playlist name is already in the ranking.");
        }
        const entry: WrappedEntry = { title, uri: spotifyLink === undefined ? undefined : playlistUri(spotifyLink) };
        added.push(entry);
        void (async () => {
          const uri = entry.uri ?? await lookupPlaylistUriByName(title);
          if (!uri || playlistConsole.lyssnaWrappedPlaylists !== commands || !added.includes(entry) || removed.has(entry)) return;
          const image = await wrappedPlaylistCover(uri, host);
          if (playlistConsole.lyssnaWrappedPlaylists !== commands || !added.includes(entry) || removed.has(entry)) return;
          Object.assign(entry, { uri, image });
          update();
        })().catch(() => {});
        return update();
      },
      remove(rankOrTitle: number | string) {
        if (typeof rankOrTitle !== "number" && typeof rankOrTitle !== "string") {
          throw new TypeError("Use a playlist rank or full name.");
        }
        const entries = visible();
        const matches = typeof rankOrTitle === "number"
          ? entries.filter((_, index) => index + 1 === rankOrTitle)
          : entries.filter(entry => entry.title.toLowerCase() === rankOrTitle.trim().toLowerCase());
        if (!matches.length) throw new Error("Playlist not found in the current Wrapped ranking.");
        if (matches.length > 1) throw new Error("More than one playlist has that name. Use its rank instead.");
        removed.add(matches[0]);
        return update();
      },
      reset() {
        removed.clear();
        added.length = 0;
        setEditedPlaylists(undefined);
        return list();
      },
    };
    playlistConsole.lyssnaWrappedPlaylists = commands;
    return () => {
      if (playlistConsole.lyssnaWrappedPlaylists === commands) delete playlistConsole.lyssnaWrappedPlaylists;
    };
  }, [playlistRanking, host]);

  useEffect(() => {
    if (suspended || !music || !current || finale) return;
    const player = playback.current;
    const upcoming = upcomingAgeSong ?? upcomingTrack(stories, index, soundtrack);
    if (!upcoming) return;
    const controller = new AbortController();
    if (upcomingAgeSong) {
      const id = spotifySongKey(upcomingAgeSong.uri);
      if (id) void wrappedTrackDuration(id);
      void player?.prepare(upcomingAgeSong);
      void preloadWrappedLyrics(host, upcomingAgeSong, settings, preloadedLyrics, controller.signal);
      return () => controller.abort();
    }
    const timer = window.setTimeout(() => {
      if (upcoming.uri !== soundtrack?.uri) void preloadWrappedLyrics(host, upcoming, settings, preloadedLyrics, controller.signal);
      if (upcoming.preview !== soundtrack?.preview) void player?.prepare(upcoming);
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [host, music, stories, index, current, finale, soundtrack, suspended, settings, preloadedLyrics, upcomingAgeSong]);

  function jump(next: number) {
    if (!stories.length || next < 0 || next >= stories.length || next === index) return;
    if (revealQuiz?.revealSong) playback.current?.stop(true);
    placeTiming.current = undefined;
    setCountFinished(false);
    setChosenAnswer(null);
    setSelection(undefined);
    setIndex(next);
  }

  function step(delta: number) { jump(index + delta); }

  function advance() {
    if (minutesCount && !countFinished && !reduceMotion) finishCount();
    else step(1);
  }

  function answerQuiz(answer: number) {
    if (answered !== null || !story?.quiz?.choices[answer]) return;
    setChosenAnswer(answer);
    if (!rememberedAge) return;
    try {
      writeLocalJson(rememberedAge.key, { recap: rememberedAge.recap, answer });
    } catch { /* The result remains visible for this visit. */ }
  }

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") close();
    else if (!story || (event.target instanceof Element && event.target.closest(".lyssna-sign-in"))) return;
    else if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") advance();
    else if (event.key === " " && story && !holds && !(event.target instanceof HTMLButtonElement)) setPaused(value => !value);
    else if (waitingForAnswer && /^[1-9]$/.test(event.key) && Number(event.key) <= (story?.quiz?.choices.length ?? 0)) {
      answerQuiz(Number(event.key) - 1);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  function press(event: PointerEvent<HTMLElement>) {
    if (!story || event.button !== 0 || (IS_MAC && event.ctrlKey) ||
      !(event.target instanceof Element) || event.target.closest(ignoreNavigation)) return;
    window.clearTimeout(hold.current?.timer);
    hold.current = { held: false, timer: window.setTimeout(() => {
      if (!hold.current) return;
      hold.current.held = true;
      setHolding(true);
    }, HOLD_MS) };
  }

  function release() {
    window.clearTimeout(hold.current?.timer);
    setHolding(false);
  }

  function cancelPress() {
    release();
    hold.current = undefined;
  }

  function clickStory(event: MouseEvent<HTMLElement>, direction: number) {
    const held = hold.current?.held;
    cancelPress();
    if (!story || event.defaultPrevented || !(event.target instanceof Element)) return;
    if (event.target.closest(direction < 0 ? ignoreSecondaryNavigation : ignoreNavigation)) return;
    if (direction > 0 && IS_MAC && event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (direction < 0) step(-1);
    else if (!held) advance();
  }

  const grain = story?.texture ?? stories.find(item => item.texture)?.texture;
  const storyStyle = {
    "--wrapped-bg": branded ? "#101612" : story?.background ?? "#171522",
    "--wrapped-accent": branded ? "#1ed760" : story?.accent ?? "#cded74",
    "--wrapped-grain": !branded && grain ? `url(${JSON.stringify(grain)})` : "none",
    "--lead": reduceMotion ? "0ms" : `${LEAD_MS}ms`,
  } as CSSProperties;
  const meter = reduceMotion ? undefined : mediaLevels;
  const ring = story && !finale && !suspended && <WrappedRing host={host} trackId={trackId}
    playing={!!playingUri && native.playing} genreBars={genreBars} color={story.accent ?? "#cded74"}
    reduceMotion={reduceMotion} meter={meter} place={placeScene} />;
  const showStoryFooter = !!story && !!layout && !finale && !artistVideo;
  const footerSong = showStoryFooter && !suspended && (music || playingUri) ? shownSoundtrack : undefined;
  const canShowCaptions = showStoryFooter && !layout.cards.length && !listeningAge && (!nowPlayingOpen || settings.lyrics_hide_npv);
  const reserveCaptions = canShowCaptions && !!soundtrack && !placeScene;

  useLayoutEffect(() => footer && placeScene ? observeWrappedFooter(footer) : undefined, [footer, placeScene]);

  return <section className={`wrapped-view${reduceMotion ? " reduce-motion" : ""}`} aria-label="Your Spotify Wrapped"
    data-place-scene={placeScene || undefined} data-caption-room={reserveCaptions || undefined} style={storyStyle} onKeyDown={keys}
    onPointerDown={press} onPointerUp={release} onPointerLeave={cancelPress} onPointerCancel={cancelPress}
    onClick={event => clickStory(event, 1)} onContextMenu={event => {
      if (intro) event.preventDefault();
      else clickStory(event, -1);
    }}>
    <div className="wrapped-backdrop" aria-hidden="true">
      {!finale && story && shownSoundtrack?.image && <img className="wrapped-backdrop-cover" src={shownSoundtrack.image}
        alt="" decoding="async" data-canvas-ready={canvasReady || undefined} />}
      <div className="wrapped-canvas-staging" ref={setCanvasStaging} />
      <div className="wrapped-canvas" ref={setBackgroundCanvas} />
      {canvasStaging && canvasTracks.map(id => <WrappedCanvas key={id} host={host} trackId={id} staging={canvasStaging}
        target={story && id === canvasTrack ? backgroundCanvas : null} onReady={setCanvasReady} />)}
      {branded ? <div className="wrapped-intro-grooves" /> : <><span className="wrapped-blob one" /><span className="wrapped-blob two" /></>}
      {!placeScene && ring}
      {story && !finale && <span key={`${story.id}:${index}`} className="wrapped-burst" />}
    </div>
    {clipAudio && <WrappedClipAudio key={clipAudio} url={clipAudio} host={host}
      playing={music && !suspended} beforePlay={pauseSpotifySoundtrack} meter={meter} />}
    {(!intro || error) && <header className="wrapped-top">
      {!intro && <nav ref={storyProgress} className="wrapped-progress" aria-label="Wrapped stories" onKeyDown={event => {
        const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!direction) return;
        const next = index + direction;
        if (next < 0 || next >= stories.length) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.querySelectorAll("button")[next]?.focus();
        jump(next);
      }}>
        {stories.map((item, at) => <button type="button" className={at < index || (at === index && holds && !waitingForAnswer) ? "seen" : ""}
          key={`${item.id}:${at}`} aria-current={at === index ? "step" : undefined}
          aria-label={`${at + 1}. ${item.lines[0]?.text || item.label || "Story"}`} tabIndex={at === index ? 0 : -1}
          onClick={() => jump(at)}>
          {at === index && !holds && <i style={{ animationDuration: `${slideDuration}ms`,
            animationPlayState: paused || holding || suspended ? "paused" : "running" }} onAnimationEnd={() => { if (!suspended) step(1); }} />}
        </button>)}
      </nav>}
      <div className="wrapped-controls">
        {story && !artistVideo && <button type="button" aria-label="Play music as stories change" title="Play music as stories change"
          aria-pressed={music} onClick={() => setMusic(value => !value)}><Music size={18} /></button>}
        {story && !artistVideo && <button type="button" aria-label={autoplayLabel} title={autoplayLabel} disabled={holds}
          onClick={() => setPaused(value => !value)}>
          {paused || holds ? <Play size={18} fill="currentColor" /> : <Pause size={18} fill="currentColor" />}
        </button>}
        <button ref={closeButton} type="button" aria-label="Close Wrapped" title="Close Wrapped" onClick={close}><X size={20} /></button>
      </div>
    </header>}
    {intro ? <article className="wrapped-story wrapped-intro">
      <div className="wrapped-intro-content">
        <h1>Spotify Wrapped</h1>
        <p><span>Brought to you by</span><strong><MicVocal size={19} aria-hidden="true" /> Lyssna Lyrics</strong></p>
        <button ref={startButton} type="button" aria-disabled={loading}
          aria-describedby={error ? "lyssna-wrapped-error lyssna-wrapped-privacy" : "lyssna-wrapped-privacy"}
          onClick={() => {
            if (loading) return;
            onStart();
            setError("");
            setLoading(true);
          }}>
          {loading ? <><LoaderCircle size={18} className="spin" aria-hidden="true" />
            Loading Wrapped...</> :
            error ? <><RotateCw size={16} aria-hidden="true" /> Try again</> :
            <>Get Started <ArrowRight size={18} aria-hidden="true" /></>}
        </button>
        {error && <FeedbackNotice id="lyssna-wrapped-error" tone="error">{error}</FeedbackNotice>}
        <p id="lyssna-wrapped-privacy" className="wrapped-intro-privacy">
          When you select Get Started, Lyssna’s server temporarily uses your Spotify session token to fetch your Wrapped.
          The server discards your token and recap after the request.
        </p>
      </div>
    </article> : finale ? <WrappedThankYou /> : artistVideo ? <article className="wrapped-story artist-message-story" aria-label="Artist message">
      <WrappedVideo key={artistVideo.id ?? artistVideo.url} clip={artistVideo} host={host} paused={suspended} levels={meter}
        onEnd={restoreVideoSoundtrack} onBeforePlay={pauseSpotifySoundtrack} />
    </article> : story && layout ? (
      <div className="wrapped-stage">
        <StoryContent key={`story:${story.id}:${index}`} story={story} layout={layout} playingUri={playingUri} summary={summary} genreBars={genreBars}
          countFinished={minutesCount && countFinished} onCountFinished={minutesCount ? finishCount : undefined}
          reduceMotion={reduceMotion} answered={answered} onAnswer={answerQuiz}
          placeScene={placeScene ? { panorama: placePanorama, background: placeClip &&
            <WrappedVideo clip={placeClip} host={host} backdrop sceneAudio muted={!music || !!selection || !!playingUri}
              paused={reduceMotion || paused || holding || suspended} levels={meter} />,
            onCenterTrack: (entry, manual) => {
              const uri = entry?.uri;
              setSelection(uri ? placeSongs?.find(song => song.uri === uri) ?? story.songs.find(song => song.uri === uri)
                ?? (story.audio?.uri === uri ? story.audio : { uri, title: entry.title, artists: entry.sub ?? "", image: entry.image }) : undefined);
              if (manual) setMusic(true);
            } } : undefined}
          playlistCovers={wrappedPlaylistStory(story) ? playlistCovers : undefined}
          playlistSave={inlinePlaylist && save && <SaveButton key={save.uri} save={save} host={host} suspended={suspended} showCover />}
          onOpenPlaylist={uri => { if (host.navigate(`/playlist/${uri.split(":").at(-1)}`)) suspend(); }}
          onPlay={uri => {
            const song = placeSongs?.find(item => item.uri === uri) ??
              story.songs.find(item => item.uri === uri) ?? (story.audio?.uri === uri ? story.audio : undefined);
            if (song) {
              setSelection(song);
              setMusic(true);
            } else playback.current?.playTrack(uri);
          }}
          onPick={song => { setSelection(song); setMusic(true); }}
          onAdvance={() => {
            storyProgress.current?.querySelectorAll("button")[index + 1]?.focus({ preventScroll: true });
            step(1);
          }}
          renderFeature={item => {
            const image = item.image || (featureMatches ? cover : undefined);
            if (!image && !featureMatches) return null;
            return <figure className="wrapped-feature">
              {image && <img src={image} alt="" draggable={false} />}
              {animateCover && motion && <MotionArtwork cover={motion} playing />}
              {item.caption && <figcaption>{item.caption}</figcaption>}
            </figure>;
          }} />
        {placeScene && ring}
      </div>
    ) : null}
    <div className="wrapped-footer" ref={setFooter}>
      <Soundtrack song={footerSong} reduceMotion={reduceMotion} onPlay={uri => playback.current?.playTrack(uri)}>
        {canShowCaptions && footerSong && playingStory && renderCaptions(playingStory, preloadedLyrics)}
      </Soundtrack>
      {showStoryFooter && save && !inlinePlaylist && <SaveButton key={save.uri} save={save} host={host} suspended={suspended} />}
      {showStoryFooter && <StoryDownload key={`download:${story.id}:${index}`} story={story} layout={layout} answer={answered} summary={summary}
        playlistCovers={wrappedPlaylistStory(story) ? playlistCovers : undefined} />}
    </div>
  </section>;
}

function WrappedThankYou() {
  const signedIn = useSyncExternalStore(subscribeLyssnaAccount, hasLyssnaSession);
  return <article className="wrapped-story wrapped-intro wrapped-thanks" aria-labelledby="lyssna-wrapped-thanks">
    <div className="wrapped-intro-content">
      <MicVocal size={38} aria-hidden="true" />
      <h1 id="lyssna-wrapped-thanks">{thanksStory.label}</h1>
      <p>Lyssna Lyrics Wrapped is planned for 2027 and will be available to signed-in Lyssna users.</p>
      {signedIn ? <p role="status"><strong>You’re signed in to Lyssna.</strong></p> : <LyssnaSignIn signup />}
    </div>
  </article>;
}

function Soundtrack({ song, reduceMotion, onPlay, children }: {
  song?: WrappedSong; reduceMotion: boolean; onPlay: (uri: string) => void; children?: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [retained, setRetained] = useState<{ song: WrappedSong; children: ReactNode }>();
  const [retainedCaptions, setRetainedCaptions] = useState<ReactNode>();
  const shown = song ? { song, children } : retained;
  const captions = shown?.children || retainedCaptions;
  const collapsing = !!(song && !children && retainedCaptions);
  const present = !!shown;

  useLayoutEffect(() => {
    const box = panel.current;
    const inner = content.current;
    if (!box || !inner) return;
    const resize = () => box.style.setProperty("--wrapped-now-height", `${inner.offsetHeight + 2}px`);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [present]);

  useLayoutEffect(() => {
    const box = panel.current;
    if (!box) return;
    if (song) {
      box.style.removeProperty("--wrapped-now-exit-width");
      box.style.removeProperty("--wrapped-now-exit-height");
      setRetained({ song, children });
      return;
    }
    if (reduceMotion) { setRetained(undefined); return; }
    box.style.setProperty("--wrapped-now-exit-width", `${box.offsetWidth}px`);
    box.style.setProperty("--wrapped-now-exit-height", `${box.offsetHeight}px`);
    const timer = window.setTimeout(() => setRetained(undefined), soundtrackExitMs);
    return () => window.clearTimeout(timer);
  }, [song, children, reduceMotion]);

  useLayoutEffect(() => {
    if (children || reduceMotion) {
      setRetainedCaptions(children);
      return;
    }
    const timer = window.setTimeout(() => setRetainedCaptions(undefined), soundtrackExitMs);
    return () => window.clearTimeout(timer);
  }, [children, reduceMotion]);

  if (!shown) return null;
  const track = shown.song;
  return <aside ref={panel} className="wrapped-now" aria-label="Wrapped soundtrack" data-exiting={!song || undefined}
    aria-hidden={!song || undefined} inert={!song || undefined}>
    {captions && track.image && <div className="wrapped-now-ambience lyssna-lyrics-view">
      <Ambience image={track.image} animate={!!song && !reduceMotion} reduceMotion={reduceMotion} />
    </div>}
    <div className="wrapped-now-content" ref={content}>
      {captions && <div className="wrapped-now-lyrics" data-collapsing={collapsing || undefined} aria-hidden={collapsing || undefined}
        inert={collapsing || undefined}><div>{captions}</div></div>}
      <button type="button" className="wrapped-now-song" aria-label={`Play full song: ${track.title}`} title="Play full song in Spotify"
        onClick={() => onPlay(track.uri)}>
        {track.image && <img src={track.image} alt="" draggable={false} />}
        <span><strong>{track.title}</strong><small>{track.artists}</small></span>
      </button>
    </div>
  </aside>;
}

function sameArtwork(one?: string, other?: string) {
  if (one && one === other) return true;
  const suffix = /\/image\/[0-9a-f]{16}([0-9a-f]{24})/;
  const left = one?.match(suffix)?.[1];
  return !!left && left === other?.match(suffix)?.[1];
}

export function startWrapped(host: Host, renderCaptions: RenderCaptions, onOpen: () => void) {
  // Remove recaps saved by earlier Canary builds.
  try { indexedDB.deleteDatabase("lyssna-wrapped"); }
  catch { /* Access to browser storage may be disabled. */ }

  const slot = document.createElement("div");
  slot.className = "lyssna-wrapped-slot";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "lyssna-wrapped-trigger";
  trigger.innerHTML = `${lyssnaLogo}<span>Wrapped</span>`;
  trigger.setAttribute("aria-label", "Spotify Wrapped");
  slot.append(trigger);
  const resumeControls = document.createElement("div");
  resumeControls.className = "lyssna-wrapped-resume";
  resumeControls.setAttribute("role", "group");
  resumeControls.setAttribute("aria-label", "Suspended Wrapped");
  const resumeButton = document.createElement("button");
  resumeButton.type = "button";
  resumeButton.className = "lyssna-wrapped-resume-open";
  resumeButton.innerHTML = `${lyssnaLogo}<span>Resume Wrapped</span>`;
  const dismissButton = document.createElement("button");
  dismissButton.type = "button";
  dismissButton.className = "lyssna-wrapped-resume-close";
  dismissButton.setAttribute("aria-label", "Close Wrapped");
  dismissButton.title = "Close Wrapped";
  dismissButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg>';
  resumeControls.append(resumeButton, dismissButton);
  const logo = trigger.querySelector("svg");
  const triggerLabel = trigger.querySelector("span");
  const reducedMotion = motionPreference();
  let logoSpin: Animation | undefined;
  let view: { element: HTMLElement; root: ReturnType<Host["mount"]>; account?: string;
    nowPlayingOpen: boolean; started: boolean; suspended: boolean; render(): void } | undefined;
  let nowPlayingPanel: HTMLElement | null = null;
  let resumePlaybar: Element | null = null;
  const resumeSize = new ResizeObserver(placeResume);
  const nowPlayingSize = new ResizeObserver(syncNowPlayingVisibility);
  let unavailable: { account?: string; timer: number } | undefined;

  function syncTrigger() {
    const search = document.querySelector(".main-globalNav-searchContainer > .main-globalNav-searchInputSection");
    if (!search || (unavailable && !view)) slot.remove();
    else if (search.nextElementSibling !== slot) search.after(slot);
  }

  // Get Started already checks eligibility through Lyssna. Only a confirmed
  // absence hides the button, and expiry restores it without polling Spotify.
  function onAvailability(available: boolean) {
    clearAvailability();
    if (!available) unavailable = { account: view?.account, timer: window.setTimeout(() => {
      unavailable = undefined;
      syncTrigger();
    }, availabilityIntervalMs) };
  }

  function clearAvailability() {
    window.clearTimeout(unavailable?.timer);
    unavailable = undefined;
  }

  function spinLogo() {
    if (logoSpin?.playState === "running" || reducedMotion.matches || readSettingFlag("reduce_motion")) return;
    logoSpin = logo?.animate({ transform: ["rotate(0turn)", "rotate(1turn)"] }, {
      duration: 620,
      easing: "cubic-bezier(.45, 0, .3, 1)",
    });
  }

  function spinWithLabel(event: TransitionEvent) {
    if (event.target === triggerLabel && event.propertyName === "opacity" &&
      trigger.matches(":hover, :focus-visible")) spinLogo();
  }

  function isNowPlayingOpen() {
    return !!nowPlayingPanel?.checkVisibility({ visibilityProperty: true }) &&
      !nowPlayingPanel.closest('[aria-hidden="true"], [inert], .Root__right-sidebar-collapsed');
  }

  function syncNowPlayingVisibility() {
    if (!view) return;
    const nowPlayingOpen = isNowPlayingOpen();
    if (nowPlayingOpen === view.nowPlayingOpen) return;
    view.nowPlayingOpen = nowPlayingOpen;
    view.render();
  }

  function placeResume() {
    const bounds = resumePlaybar?.getBoundingClientRect();
    if (bounds && bounds.height > 0) {
      resumeControls.style.setProperty("--wrapped-playbar-offset", `${Math.max(0, window.innerHeight - bounds.top)}px`);
    } else {
      resumeControls.style.removeProperty("--wrapped-playbar-offset");
    }
  }

  function syncResumePosition() {
    const bar = document.querySelector(playbarSelectors.bar);
    if (resumePlaybar !== bar) {
      resumeSize.disconnect();
      resumePlaybar = bar;
      if (bar) resumeSize.observe(bar);
    }
    placeResume();
  }

  function hideResume() {
    resumeSize.disconnect();
    resumePlaybar = null;
    window.removeEventListener("resize", placeResume);
    resumeControls.remove();
  }

  function close(refocus = true) {
    if (!view) return;
    const current = view;
    view = undefined;
    nowPlayingSize.disconnect();
    current.root.unmount();
    current.element.remove();
    hideResume();
    trigger.setAttribute("aria-expanded", "false");
    if (unavailable) slot.remove();
    else if (refocus) trigger.focus();
  }

  function suspend() {
    if (!view || view.suspended) return;
    if (!view.started) { close(false); return; }
    view.suspended = true;
    view.element.classList.add("lyssna-wrapped-suspended");
    view.element.inert = true;
    trigger.setAttribute("aria-expanded", "false");
    document.body.append(resumeControls);
    syncResumePosition();
    window.addEventListener("resize", placeResume);
    view.render();
  }

  function attachView(main: HTMLElement, element: HTMLElement) {
    if (element.parentElement === main) return;
    if (element.isConnected && typeof main.moveBefore === "function") main.moveBefore(element, null);
    else main.append(element);
  }

  function resume() {
    const current = view;
    const main = host.mainView();
    if (!current?.suspended || !main) return;
    if (host.spotifyUsername() !== current.account) { close(false); return; }
    onOpen();
    attachView(main, current.element);
    current.nowPlayingOpen = isNowPlayingOpen();
    current.suspended = false;
    current.element.classList.remove("lyssna-wrapped-suspended");
    current.element.inert = false;
    trigger.setAttribute("aria-expanded", "true");
    hideResume();
    current.render();
  }

  function toggle() {
    if (view) {
      if (view.suspended) resume();
      else suspend();
      return;
    }
    const main = host.mainView();
    if (!main) return;
    onOpen();
    const element = document.createElement("div");
    element.className = "lyssna-wrapped-host";
    const shadow = element.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${lyricsStyles}\n${feedbackCss}${styles}`;
    const mount = document.createElement("div");
    mount.className = "wrapped-mount";
    shadow.append(style, mount);
    main.append(element);
    const root = host.mount(mount);
    const account = host.spotifyUsername();
    const session = {
      element, root, account, nowPlayingOpen: isNowPlayingOpen(), started: false, suspended: false,
      render(): void {
        root.render(<SongSheetScope container={element.ownerDocument.body}>
          <WrappedView host={host} account={account} renderCaptions={renderCaptions} nowPlayingOpen={session.nowPlayingOpen}
            suspended={session.suspended} onStart={() => { session.started = true; }} onAvailability={onAvailability} suspend={suspend} close={close} />
        </SongSheetScope>);
      },
    };
    view = session;
    if (nowPlayingPanel) nowPlayingSize.observe(nowPlayingPanel);
    trigger.setAttribute("aria-expanded", "true");
    session.render();
  }

  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", toggle);
  trigger.addEventListener("transitionstart", spinWithLabel);
  resumeButton.addEventListener("click", resume);
  const dismissResume = () => close();
  dismissButton.addEventListener("click", dismissResume);

  return {
    suspend,
    setNowPlayingPanel(panel: HTMLElement | null) {
      if (panel !== nowPlayingPanel) {
        nowPlayingSize.disconnect();
        nowPlayingPanel = panel;
        if (view && panel) nowPlayingSize.observe(panel);
      }
      syncNowPlayingVisibility();
    },
    sync() {
      const main = host.mainView();
      const account = host.spotifyUsername();
      if (view && view.account !== account) close(false);
      if (unavailable && unavailable.account !== account) clearAvailability();
      syncTrigger();
      if (view?.suspended) syncResumePosition();
      else if (view && main) attachView(main, view.element);
    },
    dispose() {
      clearAvailability();
      close(false);
      trigger.removeEventListener("click", toggle);
      trigger.removeEventListener("transitionstart", spinWithLabel);
      resumeButton.removeEventListener("click", resume);
      dismissButton.removeEventListener("click", dismissResume);
      logoSpin?.cancel();
      slot.remove();
    },
  };
}
