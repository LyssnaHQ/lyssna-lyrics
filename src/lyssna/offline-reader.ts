import { fillDerivedReadings } from "./derived-readings";
import { isNumber } from "../value-types";

// Default mappings and spacing rules from transliteration 2.7.0 (MIT).
// Keep its Han ranges stable across Chromium versions.
const hanPattern = /[\u2E80-\u2E99\u2E9B-\u2EF3\u2F00-\u2FD5\u3005\u3007\u3021-\u3029\u3038-\u303B\u3400-\u4DBF\u4E00-\u9FFC\uF900-\uFA6D\uFA70-\uFAD9\u{16FF0}-\u{16FF1}\u{20000}-\u{2A6DD}\u{2A700}-\u{2B734}\u{2B740}-\u{2B81D}\u{2B820}-\u{2CEA1}\u{2CEB0}-\u{2EBE0}\u{2F800}-\u{2FA1D}\u{30000}-\u{3134A}]/u;
const separator = /[\s\p{P}]/u;
const initial = ["g", "gg", "n", "d", "dd", "r", "m", "b", "bb", "s", "ss", "", "j", "jj", "c", "k", "t", "p", "h"];
const medial = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "weo", "we", "wi", "yu", "eu", "yi", "i"];
const final = ["", "g", "gg", "gs", "n", "nj", "nh", "d", "l", "lg", "lm", "lb", "ls", "lt", "lp", "lh", "m", "b", "bs", "s", "ss", "ng", "j", "c", "k", "t", "p", "h"];

function checkTable(valid: boolean) {
  if (!valid) throw new Error("Invalid reading table");
}

const hanCount = 0xa000 - 0x4e00;
const pageEnd = (bytes: Uint8Array, offset: number) =>
  offset + 2 + bytes[offset] + (bytes[offset + 1] << 8);

function unpackPage(page: Uint8Array, offset: number, capacity = 256) {
  const end = pageEnd(page, offset);
  const values = new Array<string>(capacity);
  let index = 0;
  let previous = "";
  for (let i = offset + 2; i < end;) {
    // Empty entries have no suffix. Marker 8 lowercases the last reading,
    // 1 through 7 reuse a prefix and the high bit marks a first letter.
    const marker = page[i++];
    if (!marker) {
      values[index++] = previous = "";
      continue;
    }
    let text = marker >= 128 ? String.fromCharCode(marker - 128)
      : marker === 8 ? previous.toLowerCase()
      : previous.slice(0, marker);
    while (i < end && page[i] >= 10 && page[i] < 128)
      text += String.fromCharCode(page[i++]);
    values[index++] = previous = text;
  }
  // Omit trailing slots. The number of Han terms determines the
  // indices of the single-use readings at the end of the dictionary.
  return index === capacity ? values : values.slice(0, index);
}

function unpackHan(bytes: Uint8Array, start: number) {
  const direct = bytes[0];
  const terms = unpackPage(bytes, start, 1024);
  const offset = pageEnd(bytes, start);
  // Each Han character has one code. Only uncommon readings have
  // additional bytes. Singletons count back from the end of the table.
  let cursor = offset + hanCount;
  // Each dictionary index fits in ten bits. Keep the low byte at
  // the character offset and pack four pairs of high bits together.
  const low = bytes.slice(offset, cursor);
  const high = new Uint8Array(low.length / 4);
  let single = terms.length;
  let id = 0;
  for (let i = 0; i < low.length; i++) {
    const code = low[i];
    if (code < direct) {
      id = code;
      continue;
    }
    // Code 254 reuses the preceding index.
    if (code === 255) id = --single;
    else if (code !== 254) id = direct + (code - direct) * 256 + bytes[cursor++];
    low[i] = id;
    high[i >> 2] |= (id >> 8) << ((i & 3) * 2);
  }
  checkTable(cursor === bytes.length);
  return { terms, low, high };
}

/** Read the compact dictionary created by scripts/reading-table.mjs. */
export function offlineReader(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  // Keep one packed buffer and replace offsets with decoded pages on demand.
  const pages: (number | string[])[] = new Array(256);
  let remaining = bytes[1];
  let offset = 2;
  for (let i = 0; i < remaining; i++) {
    const id = bytes[offset++];
    pages[id] = offset;
    offset = pageEnd(bytes, offset);
  }
  checkTable(pageEnd(bytes, offset) + hanCount <= bytes.length);
  // Keep the Han index packed until requested. After decoding it, retain
  // only the script pages that may still need their first lookup.
  let packed: Uint8Array | undefined = bytes;
  let dense: ReturnType<typeof unpackHan> | undefined;

  function lookupHan(code: number) {
    if (!dense) {
      dense = unpackHan(packed!, offset);
      packed = remaining ? packed!.slice(0, offset) : undefined;
    }
    const index = code - 0x4e00;
    const top = (dense.high[index >> 2] >> ((index & 3) * 2)) & 3;
    return dense.terms[(top << 8) | dense.low[index]];
  }

  // Cache at most 19 x 21 prefixes instead of 11,172 full syllables.
  const hangul: string[] = [];
  function lookup(code: number) {
    if (code >= 0xac00 && code <= 0xd7a3) {
      const offset = code - 0xac00;
      const index = Math.floor(offset / 28);
      const prefix = hangul[index] ??= initial[Math.floor(index / 21)] + medial[index % 21];
      return prefix + final[offset % 28];
    }
    const index = code >>> 8;
    let page = pages[index];
    if (isNumber(page)) {
      page = pages[index] = unpackPage(packed!, page);
      fillDerivedReadings(index, page);
      if (--remaining === 0 && dense) packed = undefined;
    }
    return page?.[code & 255] ?? "";
  }

  // Only mixed text with Han needs spacing. Cache Unicode properties
  // for the script pages it actually uses. Zero denotes an unseen entry.
  const kinds: Uint8Array[] = [];
  function kindOf(code: number, value: string) {
    if (code >= 0xac00 && code <= 0xd7a3) return 0;
    const page = kinds[code >>> 8] ??= new Uint8Array(256);
    const offset = code & 255;
    if (!page[offset]) {
      let kind = classify(code);
      // A separator anywhere in a reading prevents an extra space
      // before it. A trailing separator also prevents one after it.
      if (separator.test(value)) {
        if (separator.test(value.slice(-1))) kind = 0;
        kind |= SEPARATED;
      }
      page[offset] = kind + 1;
    }
    return page[offset] - 1;
  }

  return function transliterate(text: string) {
    let result = "";
    if (!hanPattern.test(text)) {
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        result += code < 128 ? text[i] : lookup(code);
      }
      return result;
    }

    let previous = 0;
    // The dictionary only has BMP entries. Unmapped surrogate code units
    // produce no output, while hanPattern still detects astral Han above.
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      // The dense table contains only letters. Every nonzero kind
      // separates from Han, and a Han reading never ends in punctuation.
      if (code >= 0x4e00 && code <= 0x9ffc) {
        const reading = lookupHan(code);
        if (!reading) continue;
        if (previous) result += " ";
        result += reading;
        previous = HAN;
        continue;
      }
      if ((code & 0xf800) === 0xd800) continue;
      const value = code < 128 ? text[i] : lookup(code);
      if (!value) continue;
      const kind = kindOf(code, value);
      if (!(kind & SEPARATED) && needsSpace(previous, kind)) result += " ";
      previous = kind & (HAN | LATIN | NUMBER);
      result += value;
    }
    return result;
  };
}

// A character can be both Latin and numeric (Roman numerals, for example).
const HAN = 1, LATIN = 2, NUMBER = 4, SEPARATED = 8;

function classify(code: number) {
  if (code < 128) {
    if (code >= 48 && code <= 57) return NUMBER;
    const lower = code | 32;
    return lower >= 97 && lower <= 122 ? LATIN : 0;
  }
  const char = String.fromCharCode(code);
  return (hanPattern.test(char) ? HAN : 0) |
    (/\p{Script_Extensions=Latin}/u.test(char) ? LATIN : 0) |
    (/\p{Number}/u.test(char) ? NUMBER : 0);
}

function needsSpace(previous: number, current: number) {
  return (previous & HAN) ||
    ((previous & LATIN) && (current & (HAN | NUMBER))) ||
    ((previous & NUMBER) && (current & (HAN | LATIN)));
}
