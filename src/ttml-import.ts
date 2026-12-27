import { readTtmlDocument } from "./ttml-document";
import { collapseWhitespace } from "./whitespace";
import type { Host, TtmlTrack, Track } from "./host";
import { loadLocalLyrics, saveLocalLyrics, type LoadMode } from "./local-lyrics";
import type { TransferLyrics } from "./lyssna/transfer-format";
import { artistLabel, catalogueId, spotifySongUri } from "./spotify-song";

export type BulkFile = { filename: string; file: File };
export type BulkLyric = { filename: string; song: TtmlTrack | null; query: string; error: string | null; invalid?: boolean };

const sizeLimit = 2_000_000;
const amll = "http://www.example.com/ns/amll";

export const importError = (error: unknown) => error instanceof Error ? error.message : "Couldn’t load lyrics.";

async function readFile(file: File) {
  if (file.size > sizeLimit) throw new Error("Lyric file exceeds 2 MB.");
  if (!/\.(ttml|xml|lrc)$/i.test(file.name)) throw new Error("Choose a TTML, XML or LRC lyric file.");
  return { text: await file.text(), kind: /\.lrc$/i.test(file.name) ? "lrc" as const : "ttml" as const };
}

export async function importLyricFile(file: File, song: Track, mode: LoadMode, currentSong: () => string | undefined) {
  const input = await readFile(file);
  if (mode === "temporary" && currentSong() !== song.id) throw new Error("The song changed before the lyrics loaded.");
  await loadLocalLyrics({ ...input, uri: spotifySongUri(song.id), name: song.title, artists: song.artists, image: song.cover }, mode);
}

type LyricFile = Awaited<ReturnType<typeof readFile>>;

function bulkMetadata(input: LyricFile) {
  const xml = input.kind === "ttml" ? readTtmlDocument(input.text) : undefined;
  let embeddedId: string | undefined;
  let title: string | undefined;
  let rawIsrc: string | undefined;
  const artists: string[] = [];
  for (const meta of xml?.getElementsByTagNameNS("*", "meta") ?? []) {
    const value = meta.getAttribute("value")?.trim();
    if (!value) continue;
    switch (meta.getAttribute("key")) {
      case "musicName": title ??= value; break;
      case "artists": artists.push(value); break;
      case "isrc": rawIsrc ??= value.replace(/-/g, "").toUpperCase(); break;
      case "spotifyId": {
        const id = value.slice(value.lastIndexOf(":") + 1);
        if (catalogueId.test(id)) embeddedId ??= id;
      }
    }
  }
  // Keep a valid embedded ID untouched, including the original XML formatting.
  return { embeddedId, title, rawIsrc, artists, unstamped: embeddedId ? undefined : xml };
}

function songHint(filename: string, input: LyricFile) {
  const { embeddedId, title, rawIsrc, artists, unstamped } = bulkMetadata(input);
  const stem = filename.replace(/\.[^.]+$/, "");
  const filenameId = stem.split(/[^a-z0-9]+/i).find((word) => catalogueId.test(word) && /[a-z]/i.test(word) && /\d/.test(word));
  const isrc = rawIsrc && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(rawIsrc) ? rawIsrc : undefined;
  const words = title ? [title, ...artists].join(" ")
    : (filenameId ? stem.replace(filenameId, " ") : stem).replace(/ - |[_.]/g, " ");
  return { id: embeddedId ?? filenameId, isrc, query: collapseWhitespace(words), unstamped };
}

// All selected releases of a file share the same tree. Only the new ID changes.
function spotifyIdWriter(xml: Document) {
  const root = xml.documentElement;
  const head = Array.from(root.children).find((child) => child.localName === "head") ?? xml.createElementNS(root.namespaceURI, "head");
  if (!head.parentNode) root.prepend(head);
  const metadata = Array.from(head.children).find((child) => child.localName === "metadata") ?? xml.createElementNS(root.namespaceURI, "metadata");
  if (!metadata.parentNode) head.prepend(metadata);
  const meta = xml.createElementNS(amll, "amll:meta");
  meta.setAttribute("key", "spotifyId");
  metadata.append(meta);
  const serializer = new XMLSerializer();
  return (id: string) => {
    meta.setAttribute("value", id);
    return serializer.serializeToString(xml);
  };
}

function saveMatches(input: LyricFile, songs: TtmlTrack[], unstamped?: Document) {
  const writeId = unstamped && spotifyIdWriter(unstamped);
  return saveLocalLyrics(songs.map((song): TransferLyrics => ({
    ...input, uri: song.uri, name: song.name, artists: artistLabel(song.artists),
    image: song.album?.images?.at(-1)?.url,
    text: writeId ? writeId(song.uri.slice("spotify:track:".length)) : input.text,
  })));
}

export async function attachBulkLyrics(file: BulkFile, songs: TtmlTrack[]) {
  const input = await readFile(file.file);
  await saveMatches(input, songs, songs.length ? bulkMetadata(input).unstamped : undefined);
}

export async function loadBulkLyrics(files: BulkFile[], host: Host, signal: AbortSignal) {
  const results: BulkLyric[] = [];
  const matches = new Map<string, TtmlTrack | undefined>();
  for (const { file, filename } of files) {
    signal.throwIfAborted();
    let input;
    let hint;
    try {
      input = await readFile(file);
      hint = songHint(filename, input);
    } catch (error) {
      results.push({ filename, song: null, query: "", error: importError(error), invalid: true });
      continue;
    }
    const result: BulkLyric = { filename, song: null, query: hint.query, error: null };
    results.push(result);
    const key = hint.id ? `track:${hint.id}` : hint.isrc && `isrc:${hint.isrc}`;
    if (!key) continue;
    try {
      if (!matches.has(key)) {
        const match = hint.id ? await host.lookupTrack(hint.id) : (await host.searchTracks(key, 1))[0];
        matches.set(key, match);
      }
      signal.throwIfAborted();
      const track = matches.get(key);
      if (!track) result.error = "Spotify didn’t find the song this file names.";
      else {
        await saveMatches(input, [track], hint.unstamped);
        result.song = track;
      }
    } catch (error) {
      signal.throwIfAborted();
      result.error = importError(error);
    }
  }
  return results;
}
