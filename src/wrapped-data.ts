const wrappedPayloadLimit = 1024 * 1024;

export type WrappedSong = { uri: string; title: string; artists: string; image?: string; preview?: string; startMs?: number };
export type WrappedStory = {
  id: string;
  label: string;
  summary?: string;
  background?: string;
  accent?: string;
  number?: number;
  texture?: string;
  audio?: WrappedSong;
  lines: { text: string; size: number; boxed?: string }[];
  facts: { name: string; value: number }[];
  songs: WrappedSong[];
  pictures: { url: string; alt?: string }[];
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
  return items.slice(0, limit).flatMap((item) => {
    const value = read(item);
    return value === undefined ? [] : [value];
  });
}

const color = (value: unknown) =>
  typeof value === "string" && /^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(value) ? value : undefined;

function spotifyImage(value: unknown, texture = false) {
  if (typeof value !== "string" || value.length > 500) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return;
  if (texture ? url.hostname === "campaigns-service.spotifycdn.com"
    : url.hostname === "i.scdn.co" || /^image-cdn-[a-z0-9-]+\.spotifycdn\.com$/.test(url.hostname)) {
    return url.href;
  }
}

function song(value: unknown): WrappedSong | undefined {
  const source = record(value);
  const { uri, preview } = source;
  const title = text(source.title);
  if (!title || typeof uri !== "string" || !/^spotify:track:[a-zA-Z0-9]{22}$/.test(uri)) return;
  const start = source.start_ms;
  return {
    uri, title, artists: text(source.artists), image: spotifyImage(source.image),
    preview: typeof preview === "string" && /^https:\/\/p\.scdn\.co\/mp3-preview\/[a-zA-Z0-9]{1,80}$/.test(preview) ? preview : undefined,
    startMs: typeof start === "number" && Number.isSafeInteger(start) && start >= 0 && start <= 3_600_000 ? start : undefined,
  };
}

export function wrappedStorySong(story: WrappedStory) {
  return story.audio ?? story.songs.find(track => track.preview) ?? story.songs[0];
}

function story(value: unknown): WrappedStory | undefined {
  const source = record(value);
  const id = text(source.id, 150);
  if (!id) return;
  const lines = select(source.lines, 80, (item) => {
    const line = record(item);
    const words = text(line.text, 2000);
    if (words) return { text: words, size: typeof line.size === "number" ? line.size : 0, boxed: color(line.boxed) };
  });
  const facts = select(source.facts, 60, (item) => {
    const fact = record(item);
    const name = text(fact.name, 60);
    if (name && typeof fact.value === "number" && Number.isFinite(fact.value)) return { name, value: fact.value };
  });
  const pictures = select(source.pictures, 30, (item) => {
    const picture = record(item);
    const url = spotifyImage(picture.url);
    if (url) return { url, alt: text(picture.alt) || undefined };
  });
  const songs = select(source.songs, 30, song);
  const audio = song(source.audio);
  const number = typeof source.number === "number" && Number.isSafeInteger(source.number) ? source.number : undefined;
  if (!lines.length && !songs.length && !pictures.length && !audio && !facts.length && number === undefined) return;
  return {
    id, label: text(source.label), summary: text(source.summary) || undefined,
    background: color(source.background), accent: color(source.accent), texture: spotifyImage(source.texture, true),
    number, audio, lines, facts, songs, pictures,
  };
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
  if (story.number !== undefined) return { value: story.number, label: "" };
  const fact = story.facts.find(({ name, value }) => Number.isSafeInteger(value) && !/input$/i.test(name));
  if (!fact) return;
  const words = fact.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return { value: fact.value, label: words.charAt(0).toUpperCase() + words.slice(1) };
}

export function storyDuration(story: WrappedStory) {
  const words = story.lines.reduce((count, line) => count + line.text.split(/\s+/).length, 0);
  return Math.min(16_000, Math.max(7000, 5500 + words * 160));
}

export function wrappedStoryHolds(stories: WrappedStory[], index: number) {
  const story = stories[index];
  const next = stories[index + 1];
  if (!next || story.summary || /^(?:summary|outro)(?:-|$)/i.test(story.id)) return true;
  const section = (id?: string) => id?.replace(/-\d+$/, "");
  const group = section(story.id);
  const endsSection = group !== section(next.id) && !/^intro(?:-|$)/i.test(story.id);
  return endsSection && (group === section(stories[index - 1]?.id) || story.songs.length > 1);
}
