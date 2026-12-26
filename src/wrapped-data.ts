import { catalogueTrack } from "./spotify-song";
const wrappedPayloadLimit = 1024 * 1024;

export type WrappedSong = { uri: string; title: string; artists: string; image?: string; preview?: string; startMs?: number };
export type WrappedLine = { text: string; size: number; boxed?: string; colour?: string; byline?: boolean };
export type WrappedPicture = { url: string; alt?: string };
export type WrappedVideo = ({ id: string; url?: string } | { id?: never; url: string }) & {
  ms?: number;
  thumbnail?: string;
};
export type WrappedArtistCard = {
  name: string;
  rank: number;
  image?: string;
  sticker?: string;
  foil?: string;
  colour?: string;
  colours: string[];
  backColours: string[];
  stats: { slot: string; label: string; value: string }[];
  topSong?: { label: string; title: string; image?: string };
};
export type WrappedPackArt = { wrapper?: string; title?: string; light?: string; logo?: string; border?: string };
export type WrappedQuiz = {
  choices: { text: string; detail?: string; image?: string; uri?: string }[];
  answer?: number;
  right: WrappedLine[];
  wrong: WrappedLine[];
  reveal: WrappedLine[];
  revealSong?: WrappedSong;
  before?: number;
  after?: number;
};
export type WrappedStory = {
  id: string;
  label: string;
  summary?: string;
  background?: string;
  accent?: string;
  number?: number;
  texture?: string;
  audio?: WrappedSong;
  audioUrl?: string;
  audioGroup?: string;
  lines: WrappedLine[];
  facts: { name: string; value: number }[];
  songs: WrappedSong[];
  pictures: WrappedPicture[];
  video?: WrappedVideo;
  scene?: { video?: WrappedVideo; thumbnail?: string; tracks: WrappedSong[] };
  pack?: { variant: string; art: WrappedPackArt; cards: WrappedArtistCard[] };
  tiers?: WrappedLine[];
  quiz?: WrappedQuiz;
  save?: { uri: string; label: string; done: string; name?: string };
};
export type Wrapped = { format: "lyssna-wrapped"; version: 1; stories: WrappedStory[] };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown, limit = 500) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function select<T>(items: unknown, limit: number, read: (item: unknown) => T | undefined): T[] {
  if (!Array.isArray(items)) return [];
  const result: T[] = [];
  const end = Math.min(items.length, limit);
  for (let i = 0; i < end; i++) {
    const value = read(items[i]);
    if (value !== undefined) result.push(value);
  }
  return result;
}

const color = (value: unknown) =>
  typeof value === "string" && /^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(value) ? value : undefined;
const spotifyTrack = (value: unknown): value is string => typeof value === "string" && catalogueTrack.test(value);
const integer = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

export function wrappedImage(value: unknown, texture = false) {
  if (typeof value !== "string" || value.length > 500) return;
  if (!texture) {
    const image = /^spotify:image:([a-f\d]+)$/i.exec(value)?.[1];
    if (image) return `https://i.scdn.co/image/${image}`;
    const mosaic = /^spotify:mosaic:((?:[a-f\d]{40}:?){3}[a-f\d]{40})$/i.exec(value)?.[1];
    if (mosaic) return `https://mosaic.scdn.co/640/${mosaic.replaceAll(":", "")}`;
  }
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return;
  if (texture ? url.hostname === "campaigns-service.spotifycdn.com"
    : url.hostname === "i.scdn.co" || url.hostname === "mosaic.scdn.co" ||
      (url.hostname === "pickasso.spotifycdn.com" && url.pathname.startsWith("/image/")) ||
      /^image-cdn-[a-z0-9-]+\.spotifycdn\.com$/.test(url.hostname)) {
    return url.href;
  }
}

function song(value: unknown): WrappedSong | undefined {
  const source = record(value);
  const { uri, preview } = source;
  const title = text(source.title);
  if (!title || !spotifyTrack(uri)) return;
  const start = source.start_ms;
  return {
    uri, title, artists: text(source.artists), image: wrappedImage(source.image),
    preview: typeof preview === "string" && /^https:\/\/p\.scdn\.co\/mp3-preview\/[a-zA-Z0-9]{1,80}$/.test(preview) ? preview : undefined,
    startMs: typeof start === "number" && Number.isSafeInteger(start) && start >= 0 && start <= 3_600_000 ? start : undefined,
  };
}

export function wrappedStorySong(story: WrappedStory): WrappedSong | undefined {
  return story.audio ?? story.songs.find(track => track.startMs !== undefined) ?? story.songs.find(track => track.preview) ?? story.songs[0];
}

export function wrappedStorySoundtrack(stories: WrappedStory[], index: number) {
  const story = stories[index];
  if (!story) return;
  const own = wrappedStorySong(story);
  if (own) return own;
  for (let previous = index - 1; story.audioGroup && stories[previous]?.audioGroup === story.audioGroup; previous--) {
    if (stories[previous].audio) return stories[previous].audio;
  }
}

const campaignAudioHost = "campaigns-service.spotifycdn.com";
const campaignAudio2026: Readonly<Record<string, string>> = {
  "listening-age": "listening-age-intro-109bd5af6cc38980e675a9a48fe3e43f",
  "relationship-status-intro": "relationship-status-intro-1419eef0051f5ccb5eea034ff2aadeae",
  "relationship-status-reveal": "relationship-status-reveal-sound-d48c8c6142a2d83806af048c6987765d",
  "wrapped-places": "listening-places-intro-track-393e279d34573d4648808c25b17522a4",
  "artist-cards": "artist-cards-intro-1b02c21611170620f0e5a410b59cb02c",
  "wrapped-twin-intro": "wrapped-twin-intro-4d117ca4020ee3368c53d37a28c1e50f",
  "time-machine": "time-machine-intro-eaa82da783a1c9d82cba5ac4aa15f96a",
};

function wrappedAudioUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return;
  const url = URL.parse(value);
  if (url?.protocol !== "https:" || url.username || url.password || url.port) return;
  if (url.hostname === campaignAudioHost && /^\/wrapped-\d{4}\/tracks\/[\w-]+\.mp3$/.test(url.pathname) ||
      url.hostname === "p.scdn.co" && /^\/mp3-preview\/[a-z\d]+$/i.test(url.pathname)) return url.href;
}

export function wrappedStoryAudioClip(story: WrappedStory, campaign2026: boolean) {
  if (story.audio) return;
  if (story.audioUrl) return story.audioUrl;
  // Older recap responses omit the campaign clip when there is no track URI.
  if (!campaign2026 || !story.audioGroup || !Object.hasOwn(campaignAudio2026, story.audioGroup)) return;
  return `https://${campaignAudioHost}/wrapped-2026/tracks/${campaignAudio2026[story.audioGroup]}.mp3`;
}

export function isListeningPlaceStory(story: WrappedStory) {
  return story.id === "wrapped-places-2" ||
    (story.id.startsWith("wrapped-places-") && story.lines.some(line => /^your listening place$/i.test(line.text)));
}

function spotifyMediaUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return;
  const url = URL.parse(value);
  if (url?.protocol === "https:" && !url.username && !url.password && !url.port &&
    /\.(?:scdn\.co|spotifycdn\.com)$/.test(url.hostname)) return url.href;
}

function storyVideo(value: unknown, scene = false): WrappedVideo | undefined {
  if (!value) return;
  const media = record(value);
  const manifest = typeof media.url === "string" ? URL.parse(media.url) : undefined;
  const manifestId = manifest?.origin === "https://spclient.wg.spotify.com" && !manifest.username && !manifest.password
    ? /^\/manifests\/v9\/(?:hls|json)\/sources\/([a-f\d]{32})\/(?:master\.m3u8|options\/supports_drm)$/i.exec(manifest.pathname)?.[1]
    : undefined;
  const id = text(media.id ?? media.manifest_id ?? manifestId);
  const url = spotifyMediaUrl(media.url);
  const duration = integer(media.ms);
  const fields = { ms: duration !== undefined && duration >= (scene ? 1 : 1_000) && duration <= (scene ? 180_000 : 600_000) ? duration : undefined,
    thumbnail: spotifyMediaUrl(media.thumbnail ?? media.thumbnail_url) };
  if (/^[0-9a-f]{16,80}$/i.test(id)) return { id, url, ...fields };
  if (url) return { url, ...fields };
}

function packPicture(value: unknown) {
  const url = typeof value === "string" ? value : record(value).url;
  return wrappedImage(url) ?? wrappedImage(url, true);
}

function packColour(value: unknown) {
  const shade = color(value);
  return shade?.length === 9 ? `#${shade.slice(3)}${shade.slice(1, 3)}` : shade;
}

function storyPack(value: unknown, artistCards: unknown): WrappedStory["pack"] {
  if (!value && !Array.isArray(artistCards)) return;
  const pack = record(value);
  const art = {
    wrapper: packPicture(pack.wrapper_image), title: packPicture(pack.title_image), light: packPicture(pack.opening_light),
    logo: packPicture(pack.logo), border: packPicture(pack.artist_border),
  };
  const cards = select(artistCards, 10, (item): WrappedArtistCard | undefined => {
    const card = record(item);
    const name = text(card.name);
    const rank = integer(card.rank);
    if (!name || !rank || rank > 99) return;
    const stats = select(card.stats, 6, value => {
      const stat = record(value);
      const slot = text(stat.slot, 24);
      const label = text(stat.label, 100);
      const statValue = text(stat.value, 100);
      const secondary = text(stat.secondary, 100);
      if (/^(?:front_(?:left|right)|back_(?:top|mid)_(?:left|right))$/.test(slot) && label && statValue) {
        return { slot, label, value: secondary ? `${statValue}${secondary}` : statValue };
      }
    });
    const top = record(card.top_song);
    const title = text(top.name);
    return {
      name, rank, stats, image: packPicture(card.image), sticker: packPicture(card.sticker), foil: packPicture(card.text_foil),
      colour: packColour(card.text_colour), colours: select(card.colours, 20, packColour),
      backColours: select(card.back_colours, 20, packColour),
      topSong: title ? { title, label: text(top.label) || "Top song", image: packPicture(top.art) } : undefined,
    };
  });
  if (cards.length || Object.values(art).some(Boolean)) return { variant: text(pack.variant), art, cards };
}

function lines(value: unknown) {
  return select(value, 80, (item): WrappedLine | undefined => {
    const line = record(item);
    const words = text(line.text, 2000);
    if (!words) return;
    return { text: words, size: integer(line.size) ?? 0, boxed: color(line.boxed), colour: color(line.colour) };
  });
}

function storyQuiz(value: unknown): WrappedQuiz | undefined {
  const quiz = record(value);
  if (!Array.isArray(quiz.choices)) return;
  const originalAnswer = integer(quiz.answer);
  let answer: number | undefined;
  const choices: WrappedQuiz["choices"] = [];
  for (let i = 0; i < quiz.choices.length && i < 12; i++) {
    const choice = record(quiz.choices[i]);
    const name = text(choice.text);
    if (!name) continue;
    if (i === originalAnswer) answer = choices.length;
    choices.push({ text: name, detail: text(choice.detail) || undefined, image: wrappedImage(choice.image),
      uri: spotifyTrack(choice.uri) ? choice.uri : undefined });
  }
  if (!choices.length) return;
  const revealSong = record(quiz.reveal_song);
  return { choices, answer,
    right: lines(quiz.right), wrong: lines(quiz.wrong), reveal: lines(quiz.reveal),
    revealSong: song({ ...revealSong, preview: revealSong.preview ?? quiz.reveal_audio_url }),
    before: integer(quiz.before), after: integer(quiz.after) };
}

function legacyListeningAge(story: WrappedStory) {
  if (story.quiz || !/^listening-age(?:-|$)/i.test(story.id)) return story;
  const after = story.facts.find(fact => fact.name === "listeningAge")?.value ??
    Number(/^Your listening age is (\d+)\b/i.exec(story.summary ?? "")?.[1]);
  if (!Number.isSafeInteger(after) || after <= 0) return story;
  const firstChoice = story.lines.findIndex(line => /^younger$/i.test(line.text));
  if (firstChoice < 2 || !/^the same$/i.test(story.lines[firstChoice + 1]?.text ?? "") ||
      !/^older$/i.test(story.lines[firstChoice + 2]?.text ?? "")) return story;

  const choices = story.lines.slice(firstChoice, firstChoice + 3).map(line => ({ text: line.text }));
  const reveal = story.lines.slice(firstChoice + 3);
  const right = story.lines.slice(firstChoice - 2, firstChoice - 1);
  const wrong = story.lines.slice(firstChoice - 1, firstChoice);
  // The older API flattens the quiz and drops its starting age.
  const verdict = reveal[0]?.text ?? "";
  const stayedSame = /\b(?:stayed the same|unchanged|same age)\b/i.test(verdict);
  const previous = story.facts.find(fact => /^(?:lastYearListeningAge|previousListeningAge|listeningAgeLastYear)$/.test(fact.name))?.value;
  const before = previous !== undefined && Number.isSafeInteger(previous) && previous > 0 ? previous : stayedSame ? after : undefined;
  const answer = before !== undefined ? Math.sign(after - before) + 1
    : /\byounger\b/i.test(verdict) ? 0 : /\bolder\b/i.test(verdict) ? 2 : undefined;
  const prompt = story.lines.slice(0, firstChoice - 2).filter(line =>
    before !== undefined || !/your listening age last year was/i.test(line.text));
  return { ...story, lines: prompt, quiz: { choices, answer, right, wrong, reveal, before, after } };
}

function listeningMinutesTiers(story: WrappedStory): WrappedStory {
  if (!/^minutes-listened(?:-|$)/i.test(story.id) || story.number === undefined) return story;
  if (story.tiers?.length) {
    const tags = new Set(story.tiers.map(tier => tier.text));
    return { ...story, lines: story.lines.filter(line => !tags.has(line.text)) };
  }

  // Older Wrapped responses flatten the tags into the lines around the count.
  const label = story.lines.findIndex(line => /^minutes listened$/i.test(line.text));
  const header = story.lines[label];
  if (!header?.boxed) return story;
  let end = label + 1;
  while (end < story.lines.length) {
    const line = story.lines[end];
    if (line.boxed !== header.boxed || line.size !== header.size ||
        /\p{N}/u.test(line.text) || exceedsWordLimit(line.text, 5)) break;
    end++;
  }
  if (end - label < 3) return story;
  return { ...story, tiers: story.lines.slice(label + 1, end), lines: [...story.lines.slice(0, label + 1), ...story.lines.slice(end)] };
}

function story(value: unknown): WrappedStory | undefined {
  const source = record(value);
  const id = text(source.id, 150);
  if (!id) return;
  const storyLines = lines(source.lines);
  const facts = select(source.facts, 60, (item) => {
    const fact = record(item);
    const name = text(fact.name, 60);
    if (name && typeof fact.value === "number" && Number.isFinite(fact.value)) return { name, value: fact.value };
  });
  const pictures = select(source.pictures, 30, (item) => {
    const picture = record(item);
    const url = wrappedImage(picture.url);
    if (url) return { url, alt: text(picture.alt) || undefined };
  });
  const songs = select(source.songs, 30, song);
  const audio = song(source.audio);
  const number = integer(source.number);
  const quiz = storyQuiz(source.quiz);
  const save = record(source.save);
  const saveUri = text(save.uri);
  const video = storyVideo(source.video);
  const sceneData = record(source.scene);
  const sceneVideo = storyVideo(sceneData.video, true);
  const sceneThumbnail = spotifyMediaUrl(record(sceneData.video).thumbnail);
  const sceneTracks = select(sceneData.tracks, 2, song);
  const scene = sceneVideo || sceneThumbnail || sceneTracks.length
    ? { video: sceneVideo, thumbnail: sceneThumbnail, tracks: sceneTracks } : undefined;
  const pack = storyPack(source.pack, source.cards);
  if (!storyLines.length && !songs.length && !pictures.length && !audio && !facts.length && number === undefined &&
    !quiz && !video && !scene && !pack) return;
  return listeningMinutesTiers(legacyListeningAge({
    id, label: text(source.label), summary: text(source.summary) || undefined,
    background: color(source.background), accent: color(source.accent), texture: wrappedImage(source.texture, true),
    number, audio, audioUrl: wrappedAudioUrl(source.audio_url), audioGroup: text(source.audio_group) || undefined,
    lines: storyLines, facts, songs, pictures, video, scene, pack, quiz,
    tiers: lines(source.tiers),
    save: /^spotify:playlist:[A-Za-z0-9]{22}$/.test(saveUri) ? { uri: saveUri, label: text(save.label) || "Save to Your Library",
      done: text(save.done) || "Saved to Your Library", name: text(save.name) || undefined } : undefined,
  }));
}

export function parseWrapped(raw: string): Wrapped {
  const error = () => new Error("Invalid Wrapped recap.");
  if (raw.length > wrappedPayloadLimit) throw error();
  let source: Record<string, unknown>;
  try { source = record(JSON.parse(raw)); } catch { throw error(); }
  if (source.format !== "lyssna-wrapped" || source.version !== 1) throw error();
  const stories = select(source.stories, 100, story);
  if (!stories.length) throw new Error("This recap has no stories to show.");
  return { format: "lyssna-wrapped", version: 1, stories };
}

export function wrappedHero(story: WrappedStory) {
  if (story.quiz) return;
  if (story.number !== undefined) return { value: story.number, label: "" };
  const fact = story.facts.find(({ name, value }) => Number.isSafeInteger(value) && !/input$/i.test(name));
  if (!fact) return;
  const words = fact.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return { value: fact.value, label: words.charAt(0).toUpperCase() + words.slice(1) };
}

// Match split(/\s+/).length, including empty edge tokens. Stop as soon
// as the caller's display threshold is exceeded.
function wrappedWords(text: string, limit: number) {
  const gaps = /\s+/g;
  let words = 1;
  while (words <= limit && gaps.test(text)) words++;
  return words;
}

export function exceedsWordLimit(text: string, limit: number) {
  return wrappedWords(text, limit) > limit;
}

export function wrappedLineWords(lines: WrappedLine[], limit: number) {
  let words = 0;
  for (const line of lines) {
    words += wrappedWords(line.text, limit - words);
    if (words > limit) break;
  }
  return words;
}

export function storyDuration(story: WrappedStory) {
  // 58 words already reach the 13-second cap.
  let words = wrappedLineWords(story.lines, 57);
  if (story.quiz?.reveal && words <= 57) words += wrappedLineWords(story.quiz.reveal, 57 - words);
  return Math.min(13_000, Math.max(5200, 3800 + words * 160));
}

export function wrappedStoryHolds(stories: WrappedStory[], index: number) {
  const story = stories[index];
  const next = stories[index + 1];
  if (!next || /^(?:summary|outro)(?:-|$)/i.test(story.id)) return true;
  const section = (id?: string) => id?.replace(/-\d+$/, "");
  const group = section(story.id);
  const endsSection = group !== section(next.id) && !/^intro(?:-|$)/i.test(story.id);
  return endsSection && (group === section(stories[index - 1]?.id) || story.songs.length > 1);
}
