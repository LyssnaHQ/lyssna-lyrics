import { isNumber, isString } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { catalogueId } from "./spotify-song";
import { bytesToHex } from "./hex";
import { deleteIfCurrent, setBounded } from "./bounded-cache";
import type { Track, TtmlTrack } from "./host";
import { spotifyHex, spotifyId } from "./spotify-id";
import { fetchSpotifyMedia } from "./spotify-media";

const decoder = new TextDecoder();
type TrackMetadata = Partial<TtmlTrack> & { isrcs: string[] };
const cache = new Map<string, Promise<TrackMetadata | undefined>>();

const canonicalIsrc = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

export function normalizeIsrc(value?: string) {
  if (!isString(value)) return;
  if (value.length === 12 && canonicalIsrc.test(value)) return value;
  const isrc = value.trim().replaceAll("-", "").toUpperCase();
  if (isrc.length === 12 && canonicalIsrc.test(isrc)) return isrc;
}

type NativeArtist = { name: string; gid?: string };
type ExternalId = { type: string; id: string };
type Alternative = { external_id?: ExternalId[] };
type NativeTrack = {
  name?: string;
  artist?: NativeArtist[];
  number?: number;
  disc_number?: number;
  duration?: number;
  explicit?: boolean;
  external_id?: ExternalId[];
  alternative?: Alternative[];
  album?: {
    name?: string;
    artist?: { name: string }[];
    type?: string;
    label?: string;
    date?: { year?: number; month?: number; day?: number };
    cover_group?: { image?: { file_id?: string; width?: number; height?: number }[] };
    external_id?: ExternalId[];
    copyright?: { type: string; text: string }[];
  };
};

type Field = Uint8Array | number;

function readFields(bytes: Uint8Array, handlers: Record<number, (field: Field) => void>) {
  let offset = 0;
  function varint() {
    let value = 0;
    for (let shift = 0; offset < bytes.length && shift < 70; shift += 7) {
      const byte = bytes[offset++];
      if (shift < 32) value |= (byte & 127) << shift;
      if (byte < 128) return value >>> 0;
    }
    throw new Error("Invalid Spotify metadata.");
  }
  while (offset < bytes.length) {
    const tag = varint();
    const visit = handlers[tag >>> 3];
    switch (tag & 7) {
      case 0: {
        const value = varint();
        visit?.(value);
        break;
      }
      case 1: offset += 8; break;
      case 2: {
        const length = varint();
        if (length > bytes.length - offset) throw new Error("Invalid Spotify metadata length.");
        const end = offset + length;
        visit?.(bytes.subarray(offset, end));
        offset = end;
        break;
      }
      case 5: offset += 4; break;
      default: throw new Error("Unsupported Spotify metadata field.");
    }
  }
}

const fieldText = (field: Field | undefined) => field instanceof Uint8Array ? decoder.decode(field) : "";
const signed = (field: Field) => isNumber(field) ? (field >>> 1) ^ -(field & 1) : undefined;

// Artist and external ID records both store their data in fields 1 and 2.
// Keep the last occurrence of each, including when they arrive out of order.
function readPair(bytes: Uint8Array) {
  const pair: Field[] = [];
  readFields(bytes, {
    1: value => pair[0] = value,
    2: value => pair[1] = value,
  });
  return pair;
}

function readExternalId(bytes: Uint8Array) {
  const [type, id] = readPair(bytes);
  return { type: fieldText(type), id: fieldText(id) };
}

function fromProtobuf(bytes: Uint8Array): NativeTrack {
  const artist: NativeArtist[] = [];
  const external_id: ExternalId[] = [];
  const alternative: Alternative[] = [];
  const track: NativeTrack = { external_id, artist, alternative };
  readFields(bytes, {
    2: field => track.name = fieldText(field),
    4: field => {
      if (!(field instanceof Uint8Array)) return;
      const [gid, name] = readPair(field);
      artist.push({ name: fieldText(name), gid: gid instanceof Uint8Array && gid.length === 16 ? bytesToHex(gid) : undefined });
    },
    5: field => track.number = signed(field),
    6: field => track.disc_number = signed(field),
    7: field => track.duration = signed(field),
    9: field => track.explicit = field === 1,
    10: field => {
      if (field instanceof Uint8Array) external_id.push(readExternalId(field));
    },
    13: field => {
      if (!(field instanceof Uint8Array)) return;
      const externalIds: ExternalId[] = [];
      readFields(field, {
        10: value => {
          if (value instanceof Uint8Array) externalIds.push(readExternalId(value));
        },
      });
      alternative.push({ external_id: externalIds });
    },
  });
  return track;
}

function artistMetadata({ name, gid }: NativeArtist) {
  if (!gid || !/^[a-f0-9]{32}$/i.test(gid)) return { name };
  return { name, uri: "spotify:artist:" + spotifyId(gid) };
}

function normalize(raw: NativeTrack, id: string): TrackMetadata {
  const album = raw.album;
  const date = album?.date;
  const release = date?.year && [date.year, date.month, date.month ? date.day : undefined]
    .filter(Boolean).map((part) => String(part).padStart(2, "0")).join("-");
  const albumId = (type: string) => album?.external_id?.find((entry) => entry.type?.toLowerCase() === type)?.id;
  const codes = new Set<string>();
  function collectIsrcs(ids?: ExternalId[]) {
    let first: string | undefined;
    if (!ids) return;
    for (const { type, id } of ids) {
      if (type?.toLowerCase() !== "isrc") continue;
      const code = normalizeIsrc(id);
      if (!code) continue;
      first ??= code;
      codes.add(code);
    }
    return first;
  }
  // Alternative recordings are lookup candidates, never the primary ISRC.
  const primary = collectIsrcs(raw.external_id);
  if (raw.alternative) for (const alt of raw.alternative) collectIsrcs(alt.external_id);
  return {
    uri: `spotify:track:${id}`, name: raw.name, artists: raw.artist?.filter(({ name }) => !!name).map(artistMetadata),
    duration_ms: raw.duration,
    track_number: raw.number, disc_number: raw.disc_number, explicit: raw.explicit,
    external_ids: { isrc: primary }, isrcs: [...codes],
    album: album && {
      name: album.name, album_type: album.type?.toLowerCase(), label: album.label, release_date: release || undefined,
      artists: album.artist?.filter(({ name }) => !!name), copyrights: album.copyright,
      external_ids: { upc: albumId("upc"), ean: albumId("ean") },
      images: album.cover_group?.image?.flatMap(({ file_id, width, height }) => /^[a-f\d]{40}$/i.test(file_id ?? "")
        ? [{ url: `https://i.scdn.co/image/${file_id}`, width, height }] : []),
    },
  };
}

// DJ can shorten both the playing and queued items. Match lyrics to the
// original recording by ID, omitting the length if Spotify can't supply it.
export async function lyricTrackLength(track: Pick<Track, "id" | "local" | "dj">, duration: number) {
  if (track.local || (!track.dj && duration > 0)) return duration;
  const length = (await spotifyTrackMetadata(track.id))?.duration_ms;
  return isNumber(length) && Number.isFinite(length) && length > 0 ? length : 0;
}

export function spotifyTrackMetadata(id: string) {
  if (!catalogueId.test(id)) return Promise.resolve(undefined);
  const cached = cache.get(id);
  if (cached) return cached;
  const hex = spotifyHex(id);
  if (!hex) return Promise.resolve(undefined);
  const pending = fetchSpotifyMedia(`/metadata/4/track/${hex}?market=from_token`, AbortSignal.timeout(4_000))
    .then(async (response) => {
      if (!response.ok) return;
      const content = response.headers.get("Content-Type") ?? "";
      const raw = content.includes("json") ? await response.json() as NativeTrack
        : fromProtobuf(new Uint8Array(await response.arrayBuffer()));
      return normalize(raw, id);
    }).catch(ignoreFailure).then((result) => {
      // ISRC, duration and alternate recording lookups can all miss in one pass.
      if (!result) window.setTimeout(() => {
        deleteIfCurrent(cache, id, pending);
      }, 60_000);
      return result;
    });
  return setBounded(cache, id, pending, 128);
}
