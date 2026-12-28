import { fillDerivedReadings } from "./derived-readings";
import { isNumber } from "../value-types";

// Default mappings and spacing rules from transliteration 2.7.0 (MIT).
// Keep its Han ranges stable across Chromium versions.
const hanPattern = /[\u2E80-\u2E99\u2E9B-\u2EF3\u2F00-\u2FD5\u3005\u3007\u3021-\u3029\u3038-\u303B\u3400-\u4DBF\u4E00-\u9FFC\uF900-\uFA6D\uFA70-\uFAD9\u{16FF0}-\u{16FF1}\u{20000}-\u{2A6DD}\u{2A700}-\u{2B734}\u{2B740}-\u{2B81D}\u{2B820}-\u{2CEA1}\u{2CEB0}-\u{2EBE0}\u{2F800}-\u{2FA1D}\u{30000}-\u{3134A}]/u;
const separator = /[\s\p{P}]/u;
const initial = ["g", "gg", "n", "d", "dd", "r", "m", "b", "bb", "s", "ss", "", "j", "jj", "c", "k", "t", "p", "h"];
const medial = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "weo", "we", "wi", "yu", "eu", "yi", "i"];
const final = ["", "g", "gg", "gs", "n", "nj", "nh", "d", "l", "lg", "lm", "lb", "ls", "lt", "lp", "lh", "m", "b", "bs", "s", "ss", "ng", "j", "c", "k", "t", "p", "h"];

const pageEnd = (bytes: Uint8Array, offset: number) =>
  offset + 2 + bytes[offset] + (bytes[offset + 1] << 8);

function unpackPage(page: Uint8Array, offset: number) {
  const end = pageEnd(page, offset);
  const values = new Array<string>(256);
  let previous = "";
  let index = 0;
  for (let i = offset + 2; i < end;) {
    // A leading byte contains a shared prefix length or a marked first letter.
    const marker = page[i++];
    let text = marker >= 128 ? String.fromCharCode(marker - 128)
      : marker ? previous.slice(0, marker) : "";
    while (i < end && page[i] >= 10 && page[i] < 128)
      text += String.fromCharCode(page[i++]);
    values[index++] = previous = text;
  }
  return values;
}

/** Read the compact dictionary created by scripts/reading-table.mjs. */
export function offlineReader(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const first = bytes.indexOf(1);
  if (first < 0) throw new Error("Invalid reading table");
  const terms = new TextDecoder().decode(bytes.subarray(0, first)).split("\0");
  // Keep one packed buffer and replace offsets with decoded pages on demand.
  const pages: (number | string[])[] = [];
  const direct = bytes[first + 1];
  let remaining = bytes[first + 2];
  let offset = first + 3;
  for (let i = 0; i < remaining; i++) {
    const id = bytes[offset++];
    pages[id] = offset - first;
    offset = pageEnd(bytes, offset);
  }
  let packed: Uint8Array | undefined = bytes.slice(first, offset);
  // Each Han character has one code. Only uncommon readings have
  // additional bytes. Singletons count back from the end of the table.
  let cursor = offset + (0xa000 - 0x4e00);
  const han = new Uint16Array(bytes.subarray(offset, cursor));
  let single = terms.length;
  for (let i = 0; i < han.length; i++) {
    const code = han[i];
    if (code < direct) continue;
    if (code === 254) han[i] = han[i - 1];
    else if (code === 255) han[i] = --single;
    else han[i] = direct + (code - direct) * 256 + bytes[cursor++];
  }
  if (cursor !== bytes.length) throw new Error("Invalid reading table");

  // Cache at most 19 x 21 prefixes instead of 11,172 full syllables.
  const hangul: string[] = [];
  function lookup(code: number) {
    if (code >= 0x4e00 && code < 0xa000) return terms[han[code - 0x4e00]];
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
      if (--remaining === 0) packed = undefined;
    }
    return page?.[code & 255] ?? "";
  }

  // Only mixed text with Han needs spacing. Cache Unicode properties
  // for the script pages it actually uses. Zero denotes an unseen entry.
  const kinds: Uint8Array[] = [];
  function kindOf(code: number) {
    if (code >= 0xac00 && code <= 0xd7a3) return 0;
    if (code < 128) return classify(code);
    const page = kinds[code >>> 8] ??= new Uint8Array(256);
    const offset = code & 255;
    if (!page[offset]) page[offset] = classify(code) + 1;
    return page[offset] - 1;
  }

  return function transliterate(text: string) {
    const spaceWords = hanPattern.test(text);
    let result = "";
    let previous = 0;
    let last = "";
    // The dictionary only has BMP entries. Unmapped surrogate code units
    // produce no output, while hanPattern still detects astral Han above.
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      const value = code < 128 ? text[i] : lookup(code);
      if (!value) continue;
      if (spaceWords) {
        // The build verifies that dense Han readings contain letters only.
        const plain = code >= 0x4e00 && code <= 0x9ffc;
        const kind = plain ? HAN : kindOf(code);
        if (needsSpace(previous, kind) && (plain || !separator.test(value)) &&
            (!last || !separator.test(last.slice(-1)))) result += " ";
        previous = kind;
        last = plain ? "" : value;
      }
      result += value;
    }
    return result;
  };
}

// A character can be both Latin and numeric (Roman numerals, for example).
const HAN = 1, LATIN = 2, NUMBER = 4;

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
