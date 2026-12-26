import type { WrappedArtistCard, WrappedLine, WrappedPackArt, WrappedPicture, WrappedSong, WrappedStory } from "./wrapped-data";

export function lineKind(size: number) {
  if (size >= 1 && size <= 3) return "headline";
  if (size === 4 || size === 17) return "title";
  if (size === 5 || size === 7 || size === 10) return "detail";
  return "body";
}

/** What the card shows: songs and pictures once, not also as text. */
export type WrappedFeature = { image?: string; uri?: string; caption?: string };
export type WrappedEntry = {
  rank?: number;
  image?: string;
  title: string;
  eyebrow?: string;
  sub?: string;
  /** The song, when the entry is one, so it can be played. */
  uri?: string;
  note?: string;
  details?: WrappedPair[];
  artistCard?: WrappedArtistCard;
  /** A second picture that goes with this one, such as an artist's top song. */
  extra?: { image: string; title: string; uri?: string };
};

function labelledRank(label: string) {
  const number = /^(?:your\s+)?#(\d{1,2})(?:\s|$)/i.exec(label)?.[1];
  if (number) return Number(number);
  if (/^your top (?:album|artist|song|playlist|podcast|audiobook)\s*$/i.test(label)) return 1;
}

function rankEntries(entries: WrappedEntry[]) {
  return entries.length > 1 && entries.every(entry => entry.rank !== undefined)
    ? entries.sort((left, right) => left.rank! - right.rank!) : entries;
}

const RANK = /^#?([1-9]\d?)$/;

const playlistHeading = /^(?:your\s+)?top playlists$/i;

export function wrappedPlaylistStory(story: WrappedStory) {
  return /^top-playlists?(?:-|$)/i.test(story.id) ||
    story.lines.some(line => playlistHeading.test(line.text));
}

/** Pictures named in the text, each with the lines around its name. */
function storyEntries(story: WrappedStory) {
  const lines = story.lines;
  const alts = new Set(story.pictures.map((picture) => picture.alt));
  const named = new Set(lines.map((line) => line.text));
  const used = new Set<number>();
  const small = (at: number) =>
    at > 0 &&
    at < lines.length &&
    !used.has(at) &&
    !alts.has(lines[at].text) &&
    ["body", "detail"].includes(lineKind(lines[at].size));
  const items: WrappedEntry[] = [];
  const pictures = story.pictures;
  const topAlbums = /^top-albums(?:-|$)/i.test(story.id);
  for (let index = 0; index < pictures.length; index++) {
    const picture = pictures[index];
    if (!picture.alt) continue;
    const at = lines.findIndex(
      (line, place) => !used.has(place) && line.text === picture.alt,
    );
    if (at < 0) continue;
    used.add(at);
    const item: WrappedEntry = { image: picture.url, title: picture.alt };
    const rank = topAlbums && RANK.exec(lines[at - 1]?.text ?? "");
    if (rank) {
      item.rank = Number(rank[1]);
      used.add(at - 1);
      const credit = lines[at + 1]?.text;
      if (credit && !alts.has(credit) && !RANK.test(credit)) {
        item.sub = credit;
        used.add(at + 1);
      }
      items.push(item);
      continue;
    }
    if (small(at - 1) && lines[at - 1].size !== lines[at].size) {
      item.eyebrow = lines[at - 1].text;
      item.rank = labelledRank(item.eyebrow);
      used.add(at - 1);
    }
    for (const next of [at + 1, at + 2]) {
      if (!small(next) || lines[next].size === lines[at].size) break;
      const short = [7, 10].includes(lines[next].size);
      if (short && !item.sub) item.sub = lines[next].text;
      else if (!short && !item.note) item.note = lines[next].text;
      else break;
      used.add(next);
    }
    const companion = pictures[index + 1];
    if (companion?.alt && !named.has(companion.alt)) {
      item.extra = {
        image: companion.url,
        title: companion.alt,
        uri: story.songs.find((song) => song.title === companion.alt)?.uri,
      };
      index++;
    }
    items.push(item);
  }
  if (items.length >= 2)
    return { items: rankEntries(items), rest: lines.filter((_, place) => !used.has(place)) };
  // Titles and artists listed in pairs after the words, one pair a picture.
  const size = lines.at(-1)?.size;
  let start = lines.length;
  while (start > 0 && lines[start - 1].size === size) start--;
  const pairs = lines.length - start;
  if (pictures.length >= 2 && pairs === pictures.length * 2)
    return {
      items: pictures.map((picture, at): WrappedEntry => ({
        image: picture.url,
        title: lines[start + at * 2].text,
        sub: lines[start + at * 2 + 1].text,
      })),
      rest: lines.slice(0, start),
    };
  return null;
}

/** A reveal about one artist: their picture comes first, then their songs'. */
function leadPicture(story: WrappedStory) {
  if (story.pictures.length < 2) return null;
  const named = new Set(story.lines.map((line) => line.text));
  if (story.pictures.some((picture) => picture.alt && named.has(picture.alt)))
    return null;
  const songs = new Set(story.songs.map((song) => song.title));
  const first = story.pictures[0];
  if (!first.alt || songs.has(first.alt) || songs.size === 0) return null;
  return first;
}

export type WrappedYear = {
  year: string;
  text?: string;
  image?: string;
  song?: WrappedSong;
};
export type WrappedCard = {
  title: string;
  image?: string;
  caption?: string;
  sections: { label: string; values: { text: string; big: boolean }[] }[];
};
export type WrappedPair = { label: string; value: string };

const artistStat = /^(first stream|tracks played|days listened|listening power|top fan(?:\s*%)?|global fan(?:\s*(?:#|rank))?|top song)(?=\s|:|$)\s*(?::\s*)?(.*)$/i;

export function rankedArtistCards(story: WrappedStory) {
  const ranked: WrappedArtistCard[] = [];
  for (let rank = 1; rank <= 5; rank++) {
    const card = story.pack?.cards.find(card => card.rank === rank);
    if (!card) break;
    ranked.push(card);
  }
  return ranked;
}

function pictureUrls(pictures: WrappedPicture[]) {
  const urls = new Map<string, string>();
  for (const { alt, url } of pictures) if (alt) urls.set(alt, url);
  return urls;
}

function artistCardPack(story: WrappedStory, reveal?: WrappedStory) {
  if (!reveal || (story.pack?.variant !== "intro" || reveal.pack?.variant !== "reveal") &&
    (story.id !== "artist-cards-1" || reveal.id !== "artist-cards-2")) return;
  const songs = reveal.songs.map(song => ({
    ...song,
    image: song.image ?? reveal.pictures.find(picture => picture.alt === song.title)?.url,
  }));
  // Packs usually resolve a card by title. Split only the credits we need.
  const credits: string[][] = [];
  const trackFor = (artist: string, title?: string) => songs.find((song, i) =>
    (title === undefined || song.title === title) &&
    (credits[i] ??= song.artists.split(/,\s*/)).includes(artist));
  if (reveal.pack?.cards.length) {
    const entries = [...reveal.pack.cards].sort((a, b) => b.rank - a.rank).map((card): WrappedEntry => {
      const track = (card.topSong && trackFor(card.name, card.topSong.title)) ?? trackFor(card.name);
      return { title: card.name, rank: card.rank, image: card.image, uri: track?.uri, artistCard: card };
    });
    return { entries, packSongs: songs, packArt: {
      wrapper: story.pack?.art.wrapper ?? reveal.pack.art.wrapper,
      title: story.pack?.art.title ?? reveal.pack.art.title,
      logo: story.pack?.art.logo ?? reveal.pack.art.logo,
      light: reveal.pack.art.light, border: reveal.pack.art.border,
    } };
  }
  const heading = reveal.lines.findIndex(line => /^your top artist$/i.test(line.text));
  const topArtistNote = heading >= 0 ? reveal.lines[heading + 1]?.text : undefined;
  const entries: WrappedEntry[] = [];
  for (const picture of reveal.pictures) {
    const title = picture.alt;
    if (!title || entries.some(entry => entry.title === title)) continue;
    const song = trackFor(title);
    if (!song) continue;
    const rank = entries.length + 1;
    entries.push({
      title, rank, image: picture.url, uri: song.uri,
      note: rank === 1 ? topArtistNote : undefined,
      details: [{ label: "Featured track", value: song.title }],
      extra: song.image ? { image: song.image, title: song.title } : undefined,
    });
    if (entries.length === 5) break;
  }
  if (entries.length < 2) return;
  return { entries: entries.reverse(), packSongs: songs };
}

function artistDeck(story: WrappedStory) {
  if (!/artist/i.test(story.id) && !story.lines.some(line => /^your top artists?$/i.test(line.text))) return;
  const songs = story.audio ? [story.audio, ...story.songs] : story.songs;
  // A freeform deck can mention each artist many times. Keep the first song.
  const artists = new Map<string, WrappedSong>();
  for (const song of songs) {
    for (const artist of song.artists.split(/,\s*/)) {
      if (!artists.has(artist)) artists.set(artist, song);
    }
  }
  const named = pictureUrls(story.pictures);
  const starts: number[] = [];
  for (let i = 0; i < story.lines.length; i++) {
    const { text } = story.lines[i];
    if (!artists.has(text) && !(named.has(text) && labelledRank(story.lines[i - 1]?.text ?? ""))) continue;
    if (artistStat.test(text)) continue;
    starts.push(i);
    if (starts.length > 5) return;
  }
  if (!starts.length) return;
  const entries = starts.map((start, index): WrappedEntry => {
    const title = story.lines[start].text;
    const eyebrow = story.lines[start - 1]?.text ?? "";
    const rank = labelledRank(eyebrow);
    const end = starts[index + 1] ?? story.lines.length;
    const details: WrappedPair[] = [];
    let topSong: WrappedSong | undefined;
    for (let at = start + 1; at < end; at++) {
      const match = artistStat.exec(story.lines[at].text);
      if (!match) {
        if (/^top\s+[\d.,]+%\s+fan$/i.test(story.lines[at].text)) details.push({ label: "Fan ranking", value: story.lines[at].text });
        continue;
      }
      const next = story.lines[at + 1]?.text;
      const value = match[2].trim() || (at + 1 < end && next && !artistStat.test(next) && !labelledRank(next) ? next : "");
      if (!value) continue;
      details.push({ label: match[1], value });
      if (/^top song$/i.test(match[1])) topSong = songs.find(song => song.title === value);
    }
    const song = topSong ?? artists.get(title);
    return { title, rank, eyebrow: rank ? eyebrow : undefined, image: named.get(title), uri: song?.uri, details };
  });
  if (!entries.some(entry => entry.details?.length || (entries.length > 1 && entry.image))) return;
  const heading = story.lines.find(line => /^your top artists?$/i.test(line.text));
  return { entries: rankEntries(entries), lines: heading ? [heading] : [{ text: "Your top artists", size: 4 }] };
}

const YEAR = /^(19|20)\d\d$/;
const HEADING_BOX = "#232323";

/** "2018", what happened that year, "2019"...: one picture a year. */
function storyYears(story: WrappedStory) {
  const lines = story.lines;
  const first = lines.findIndex((line) => YEAR.test(line.text));
  if (first < 0 || lines.filter((line) => YEAR.test(line.text)).length < 3)
    return null;
  const years: WrappedYear[] = [];
  for (const line of lines.slice(first)) {
    if (YEAR.test(line.text)) years.push({ year: line.text });
    else {
      const last = years[years.length - 1];
      last.text = last.text ? `${last.text} ${line.text}` : line.text;
    }
  }
  const covers = story.pictures.length
    ? story.pictures.map((picture) => picture.url)
    : story.songs.map((song) => song.image);
  years.forEach((year, at) => {
    year.image = covers[at];
    const song = story.songs[at];
    if (song && story.songs.length >= years.length) year.song = song;
  });
  return { years, rest: lines.slice(0, first) };
}

/** Top songs and playlists: each title-sized line starts the next place. */
function storyRanked(story: WrappedStory, playlists: boolean) {
  const ranks: number[] = [];
  const lines: WrappedLine[] = [];
  const starts: number[] = [];
  let previousRank = 0;
  for (const line of story.lines) {
    const rank = RANK.exec(line.text);
    if (rank) {
      previousRank = Number(rank[1]);
      continue;
    }
    if (line.size === 17 && !(playlists && playlistHeading.test(line.text))) {
      starts.push(lines.length);
      ranks.push(previousRank || starts.length);
    }
    previousRank = 0;
    lines.push(line);
  }
  if (starts.length < (playlists ? 1 : 3)) return null;
  const songs = new Map<string, WrappedSong>();
  for (const song of story.songs) songs.set(song.title, song);
  const named = pictureUrls(story.pictures);
  const items = starts.map((start, place) => {
    const title = lines[start].text;
    const song = songs.get(title);
    const item: WrappedEntry = {
      title,
      rank: ranks[place],
      uri: song?.uri,
      image:
        song?.image ??
        named.get(title) ??
        (story.pictures.length === starts.length
          ? story.pictures[place].url
          : undefined),
    };
    const end = starts[place + 1] ?? lines.length;
    for (let i = start + 1; i < end; i++) {
      const line = lines[i];
      if (
        !item.sub &&
        (line.text === song?.artists || line.text.split(/\s+/).length <= 6)
      )
        item.sub = line.text;
      else item.note = item.note ? `${item.note} ${line.text}` : line.text;
    }
    if (!item.sub && song) item.sub = song.artists;
    return item;
  });
  return { items: rankEntries(items), rest: lines.slice(0, starts[0]) };
}

const titleCase = (text: string) =>
  text.split(/\s+/).every((word) => !/^\p{Ll}/u.test(word));

/** The year's summary: a card per "Your ..." heading, each a set of labelled
 * values, the way Spotify lays out its shareable summary. */
function storyCards(story: WrappedStory, rankedArtists: readonly string[]) {
  if (!story.id.startsWith("summary")) return null;
  const cards: WrappedCard[] = [];
  for (const line of story.lines) {
    const text = line.text.trim();
    if (text.startsWith("Your ") || !cards.length) {
      cards.push({ title: text, sections: [] });
      continue;
    }
    const card = cards[cards.length - 1];
    if (line.size === 6 && titleCase(text)) {
      card.sections.push({ label: text, values: [] });
      continue;
    }
    const section = card.sections[card.sections.length - 1];
    if (section)
      section.values.push({ text, big: line.size >= 1 && line.size <= 3 });
  }
  // "Top Artist: Top 0.05% fan" leaves the name to the "Top Artists" list.
  const artists = cards.flatMap(card => card.sections).find(section => /^top artists$/i.test(section.label));
  if (artists && rankedArtists.length &&
    (rankedArtists.length === 5 || artists.values.every(value => rankedArtists.includes(value.text)))) {
    artists.values = rankedArtists.map(text => ({ text, big: false }));
  }
  const lists = cards.flatMap((card) =>
    card.sections.filter((section) => section.values.length > 2),
  );
  for (const card of cards)
    for (const section of card.sections) {
      if (section.values.length > 2) continue;
      const list = lists.find((item) => item.label === `${section.label}s`);
      const name = list?.values[0]?.text;
      if (name && !section.values.some((value) => value.text === name))
        section.values.unshift({ text: name, big: true });
      section.values.forEach((value, at) => (value.big = at === 0));
    }
  const kept = cards.filter((card) => card.sections.length);
  if (!kept.length) return null;
  kept.forEach((card, at) => (card.image = story.pictures[at]?.url));
  return kept;
}

const ordinal = (place: number) => {
  const tens = place % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
};

const yearOrdinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

export function timeMachineHeading(text: string, yearIndex: number) {
  const year = yearOrdinals[yearIndex] ?? ordinal(yearIndex + 1);
  return text.replace(/\bfirst(?=\s+year\b)/i, first => first === "First" ? year[0].toUpperCase() + year.slice(1) : year);
}

/** The countdown to the top song: each song's story gets its place above
 * the title, counting down to the top one. */
export function countdownPlaces(stories: WrappedStory[]) {
  const places = new Map<string, { rank: number; label: string }>();
  const groups = new Map<string, WrappedStory[]>();
  for (const story of stories) {
    const group = story.id.replace(/-\d+$/, "");
    if (!/song/.test(group)) continue;
    const named = story.audio && story.lines[0]?.text === story.audio.title;
    if (named) groups.set(group, [...(groups.get(group) ?? []), story]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.forEach((story, at) => {
      const place = group.length - at;
      const own = story.lines.find((line) =>
        /^your top song$/i.test(line.text.trim()),
      );
      places.set(story.id, { rank: place, label: place === 1 ? (own?.text ?? "Your top song") : `${ordinal(place)} place` });
    });
  }
  return places;
}

/** The story with its countdown place set above its title. */
export function withPlace(story: WrappedStory, place?: string) {
  if (!place) return story;
  return {
    ...story,
    lines: [
      { text: place, size: 6 },
      ...story.lines.filter((line) => line.text !== place),
    ],
  };
}

export type WrappedPick = { label: string; songs: WrappedSong[] };

/** A heading over a few same-sized names, such as genres, with their songs
 * sent in order, an even share each. */
function storyPicks(story: WrappedStory) {
  const [heading, ...names] = story.lines;
  if (
    !heading ||
    names.length < 3 ||
    names.some(
      (line) =>
        line.size !== names[0].size ||
        lineKind(line.size) === "body" ||
        line.text.split(/\s+/).length > 4,
    )
  )
    return null;
  const share = story.songs.length / names.length;
  if (share < 1 || !Number.isInteger(share)) return null;
  return {
    heading,
    picks: names.map((line, at) => ({
      label: line.text,
      songs: story.songs.slice(at * share, (at + 1) * share),
    })),
  };
}

/** Short label and value lines after the heading, such as "Age" and "28". */
function storyFacts(lines: WrappedLine[]) {
  const heading = lines.findIndex(
    (line) => !["body", "detail"].includes(lineKind(line.size)),
  );
  if (heading < 0) return null;
  const tail = lines.slice(heading + 1);
  if (
    tail.length < 4 ||
    tail.length % 2 !== 0 ||
    tail.some(
      (line) =>
        !["body", "detail"].includes(lineKind(line.size)) ||
        line.text.split(/\s+/).length > 3,
    )
  )
    return null;
  const facts: WrappedPair[] = [];
  for (let at = 0; at < tail.length; at += 2)
    facts.push({ label: tail[at].text, value: tail[at + 1].text });
  return { facts, rest: lines.slice(0, heading + 1) };
}

export function storyLayout(story: WrappedStory, next?: WrappedStory, rankedArtists: readonly string[] = []) {
  const cards = storyCards(story, rankedArtists);
  if (cards) return { ...emptyLayout, cards };
  const playlists = wrappedPlaylistStory(story);
  if (playlists) {
    const ranked = storyRanked(story, true);
    if (ranked) return finish(story, { ...emptyLayout, lines: ranked.rest, entries: ranked.items });
  }
  const pack = artistCardPack(story, next);
  if (pack) return finish(story, { ...emptyLayout, ...pack, lines: story.lines, deck: "artist" });
  const ranking = story.pack?.variant === "list" ? rankedArtistCards(story) : [];
  if (ranking.length === 5) {
    const heading = story.lines.find(line => /^your top artists$/i.test(line.text)) ?? { text: "Your top artists", size: 4 };
    const entries = ranking.map(({ name, rank, image, topSong }): WrappedEntry => ({
      title: name, rank, image,
      extra: topSong?.image ? { title: topSong.title, image: topSong.image,
        uri: story.songs.find(song => song.title === topSong.title)?.uri } : undefined,
    }));
    return finish(story, { ...emptyLayout, lines: [heading], entries });
  }
  const artists = artistDeck(story);
  if (artists) return finish(story, { ...emptyLayout, ...artists, deck: "artist" });
  const years = storyYears(story);
  if (years)
    return finish(story, {
      ...emptyLayout,
      lines: years.rest,
      years: years.years,
    });
  const picks = storyPicks(story);
  if (picks)
    return finish(story, {
      ...emptyLayout,
      lines: [picks.heading],
      picks: picks.picks,
    });
  const ranked = !playlists && storyRanked(story, false);
  if (ranked)
    return finish(story, {
      ...emptyLayout,
      lines: ranked.rest,
      entries: ranked.items,
    });
  const layout = { ...emptyLayout, ...baseLayout(story) };
  if (layout.entries.length >= 2 && layout.entries.every(entry => entry.rank && /album/i.test(entry.eyebrow ?? ""))) {
    layout.deck = "album";
  }
  const facts = layout.entries.length ? null : storyFacts(layout.lines);
  if (facts) {
    layout.lines = facts.rest;
    layout.facts = facts.facts;
    layout.dense = false;
  }
  return finish(story, layout);
}

const emptyLayout = {
  lines: [] as WrappedLine[],
  pictures: [] as WrappedPicture[],
  songs: [] as WrappedSong[],
  entries: [] as WrappedEntry[],
  facts: [] as WrappedPair[],
  years: [] as WrappedYear[],
  cards: [] as WrappedCard[],
  picks: [] as WrappedPick[],
  deck: undefined as "album" | "artist" | undefined,
  packSongs: undefined as WrappedSong[] | undefined,
  packArt: undefined as WrappedPackArt | undefined,
  feature: null as WrappedFeature | null,
  dense: false,
  spotlight: false,
};

function finish(story: WrappedStory, layout: typeof emptyLayout) {
  const audio = story.audio;
  // Lines without a size are mostly the answer a card builds up to.
  const sized = layout.lines.map((line) =>
    line.size === 0 && line.text.split(/\s+/).length <= 4
      ? { ...line, size: 4 }
      : line,
  );
  // Spotify's heading is sometimes set small beside its graphics; with the
  // graphics gone it should still read as the heading.
  if (
    sized.length &&
    !sized.some((line) => !["body", "detail"].includes(lineKind(line.size)))
  )
    sized[0] = { ...sized[0], size: 4 };
  const lines: WrappedLine[] = [];
  for (let at = 0; at < sized.length; at++) {
    const line = sized[at];
    const next = sized[at + 1];
    // A song named on one line and its artists on the next read as one.
    if (audio && line.text === audio.title && next?.text === audio.artists) {
      lines.push({ ...line, text: `${audio.title} by ${audio.artists}` });
      at++;
      continue;
    }
    const heading = ["headline", "title"].includes(lineKind(line.size));
    const before = lines[lines.length - 1];
    if (
      before &&
      ["headline", "title"].includes(lineKind(before.size)) &&
      [7, 10].includes(line.size) &&
      line.text.split(/\s+/).length <= 5
    ) {
      lines.push({ ...line, byline: true });
      continue;
    }
    lines.push(heading && !line.boxed ? { ...line, boxed: HEADING_BOX } : line);
  }
  return { ...layout, lines };
}

function baseLayout(story: WrappedStory) {
  // Each picture's own lines belong with it; the songs are only the
  // clips the story plays.
  const grouped = storyEntries(story);
  if (grouped)
    return {
      lines: grouped.rest,
      pictures: [],
      songs: [],
      entries: grouped.items,
      feature: null as WrappedFeature | null,
      dense: false,
      spotlight: false,
    };
  const lead = leadPicture(story);
  if (lead)
    return {
      lines: story.lines,
      pictures: [],
      songs: [],
      entries: [] as WrappedEntry[],
      feature: { image: lead.url, caption: lead.alt } as WrappedFeature | null,
      dense: false,
      spotlight: false,
    };
  const songs = story.songs.slice(0, 12);
  const audio = story.audio;
  const listeningPlace = story.lines.some(line => /^your listening place$/i.test(line.text));
  if (listeningPlace && audio && !songs.some(song => song.uri === audio.uri)) songs.unshift(audio);
  // A story about one song or one picture shows it big, beside the words.
  const aboutSong =
    !!audio &&
    songs.length === 0 &&
    (story.pictures.some((picture) => picture.alt === audio.title) ||
      story.lines.some((line) => line.text.includes(audio.title)));
  const lone =
    story.pictures.length === 1 && songs.length === 0
      ? story.pictures[0]
      : null;
  const feature = aboutSong
    ? { image: audio?.image ?? lone?.url, uri: audio?.uri }
    : lone
      ? { image: lone.url, uri: undefined }
      : null;
  const named = new Set(
    songs.flatMap((song) => [song.title, song.artists]).filter(Boolean),
  );
  // Song covers sent again as pictures: the songs already show them.
  const pictures =
    feature || story.pictures.length <= songs.length
      ? []
      : story.pictures.filter(
          (picture) => !picture.alt || !named.has(picture.alt),
        );
  for (const picture of pictures) if (picture.alt) named.add(picture.alt);
  const lines = story.lines.filter(
    (line) => !named.has(line.text) && !named.has(line.text.split(" by ")[0]),
  );
  const words = lines.reduce(
    (total, line) => total + line.text.split(/\s+/).length,
    0,
  );
  return {
    lines,
    pictures: pictures.slice(0, 6),
    songs: songs.length === 1 && !listeningPlace ? [] : songs,
    entries: [] as WrappedEntry[],
    feature,
    dense: words > 55 || lines.length > 9,
    spotlight:
      !feature &&
      pictures.length === 0 &&
      songs.length === 0 &&
      !story.quiz &&
      story.number == null &&
      lines.length <= 3,
  };
}
