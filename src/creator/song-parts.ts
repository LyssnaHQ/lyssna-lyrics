/**
 * The section headers in Genius's song sections guide, each with the names
 * Genius's headers-in-other-languages page gives it. A tag in any of them
 * is saved under the English name, as Apple Music's TTML does. Pre-Drop
 * and Post-Drop are not in the guide but are common on Genius's pages, so
 * they count too.
 */
const PARTS: Record<string, string[]> = {
  Intro: [
    "инеш",
    "киирии",
    "ངོ་སྤྲོད་",
    "namtun",
    "toiseach",
    "ඉන්ට්‍රෝ",
    "інтра",
    "увод",
    "ievads",
    "įžanga",
    "sissejuhatus",
    "परिचय",
    "sarrera",
    "alkusoitto",
    "introdutzione",
    "giriş",
    "인트로",
    "uvod",
    "въведение",
    "whakaupoko",
    "inleiding",
    "مقدمه",
    "mở đầu",
    "kirispe",
    "кіріспе",
    "tús",
    "úvod",
    "hyrja",
    "前奏",
    "introductio",
    "byrjun",
    "פתיח",
    "المقدمة",
    "интро",
    "introducción",
    "introdução",
    "introduzione",
    "introduction",
    "イントロ",
  ],
  Verse: [
    "bom ‘ay’",
    "rann",
    "posmas",
    "бадаг",
    "လင်္ကာ",
    "salm",
    "श्लोक",
    "bertsoa",
    "säkeistö",
    "строфа",
    "istrofa",
    "verso",
    "bölüm",
    "벌스",
    "куплет",
    "whiti",
    "vers",
    "estrofa",
    "lời",
    "strofa",
    "shýmaq",
    "шумақ",
    "véarsa",
    "verze",
    "zwrotka",
    "sloka",
    "ጥቅስ",
    "主歌",
    "versum",
    "vísa",
    "sloha",
    "المقطع",
    "estrofe",
    "strophe",
    "couplet",
    "ヴァース",
    "バース",
  ],
  "Pre-Chorus": [
    "ҡушымта алды",
    "хос ырыа иннигэр",
    "བསྐྱར་ཚིག་སྔོན་མ་",
    "‘ay’ raq ‘ay'hom vorgh",
    "ro-shèist",
    "ප්‍රී-කෝරස්",
    "перадпрыпеў",
    "предрефрен",
    "anglal o refreno",
    "priekšpiedziedājums",
    "prieš-priedainis",
    "eelrefrään",
    "पूर्व-सहगान",
    "aurrerrepika",
    "esikertosäe",
    "пред-рефрен",
    "pre-torrada",
    "pre-retrouso",
    "ön nakarat",
    "프리코러스",
    "predrefren",
    "предприпев",
    "korihi mua",
    "pre-refren",
    "pre-tornada",
    "پیش هم‌خوان",
    "tiền điệp khúc",
    "pre-refrain",
    "aldyńǵy qaıyrma",
    "алдыңғы қайырма",
    "réamhchurfá",
    "przedrefren",
    "před refrénem",
    "የቅድመ-የመዘምራን",
    "pararefreni",
    "導歌",
    "praechorus",
    "fyrir-viðlag",
    "pred-refrén",
    "קדם־פזמון",
    "قبل اللازمة",
    "pré-refrão",
    "pre-hook",
    "pré-refrain",
    "pre-ritornello",
    "brygga",
    "pre-coro",
    "pre-estribillo",
    "prechorus",
    "pre chorus",
    "プリコーラス",
  ],
  Chorus: [
    "хос ырыата",
    "‘ay’ bomqa'lu'bogh",
    "naqarot",
    "කෝරස්",
    "прыпеў",
    "piedziedājums",
    "priedainis",
    "найрал дуу",
    "refrään",
    "सहगान",
    "errepika",
    "kertosäe",
    "retrouso",
    "nakarat",
    "코러스",
    "припев",
    "korihi",
    "koor",
    "приспів",
    "tornada",
    "هم‌خوان",
    "کورس",
    "điệp khúc",
    "qaıyrma",
    "қайырма",
    "curfá",
    "refrén",
    "መዘምራን",
    "refreni",
    "副歌",
    "chorum",
    "viðlag",
    "omkvæd",
    "פזמון",
    "اللازمة",
    "refrão",
    "refräng",
    "coro",
    "estribillo",
    "ritornello",
    "kehrreim",
    "サビ",
    "コーラス",
    "후렴",
  ],
  "Post-Chorus": [
    "ҡушымта арты",
    "хос ырыа кэнниттэн",
    "བསྐྱར་ཚིག་རྗེས་མ་",
    "‘ay’ raq ‘ay'hom veb",
    "söngnaqarot",
    "iar-shèist",
    "පෝස්ට්-කෝරස්",
    "постпрыпеў",
    "пострефрен",
    "palal o refreno",
    "pēcpiedziedājums",
    "po-priedainis",
    "найрал дууны дараах",
    "järelrefrään",
    "पोस्ट-सहगान",
    "posterrepika",
    "jälkikertosäe",
    "пост-рефрен",
    "post-torrada",
    "post-retrouso",
    "arka nakarat",
    "포스트코러스",
    "postrefren",
    "следприпев",
    "постприспів",
    "post-refren",
    "post-tornada",
    "پس هم‌خوان",
    "sau điệp khúc",
    "post-refrain",
    "iarchurfá",
    "zarefren",
    "po refrénu",
    "ድህረ-ዘፈኞች",
    "pasrefreni",
    "後副歌",
    "后副歌",
    "post chorum",
    "eftir-viðlag",
    "post-omkvæd",
    "post-refrén",
    "בתר־פזמון",
    "بعد اللازمة",
    "pós-refrão",
    "post-hook",
    "post-ritornello",
    "post-refräng",
    "постприпев",
    "post-coro",
    "post-estribillo",
    "postchorus",
    "post chorus",
    "ポストコーラス",
  ],
  Hook: ["መንጠቆ", "הוק", "gancho"],
  Refrain: [
    "ҡушымта",
    "рефрен",
    "refren",
    "рэфрэн",
    "пришпив",
    "repeticija",
    "цэнэглэ",
    "leloa",
    "kerto",
    "toistuva säe",
    "refrán",
    "pripev",
    "pripjev",
    "refrany",
    "برگردان",
    "przyśpiewka",
    "ተጣራ",
    "përcjellësja",
    "refreng",
    "refreno",
    "refræn",
    "חיזורת",
    "estribilho",
  ],
  Bridge: [
    "бридж",
    "ཟམ་",
    "‘ay’ qubbid",
    "köprik",
    "drochaid",
    "බ්‍රිජ්",
    "брыдж",
    "мост",
    "most",
    "tilts",
    "tiltas",
    "гүүр",
    "sild",
    "ब्रिज",
    "zubia",
    "silta",
    "c-osa",
    "väliosa",
    "ponte",
    "köprü",
    "브릿지",
    "brug",
    "punte",
    "pont",
    "پل",
    "droichead",
    "přechod",
    "ድልድይ",
    "bro",
    "過渡",
    "过渡",
    "pontem",
    "brú",
    "kontraststykke",
    "prechod",
    "גשר",
    "جسر",
    "stick",
    "puente",
    "brücke",
    "ブリッジ",
  ],
  Breakdown: [
    "брейкдаун",
    "breykdaun",
    "ब्रेकडाउन",
    "rytminvaihdos",
    "chuyển đoạn",
    "ruptura",
  ],
  Interlude: [
    "интерлюдия",
    "བར་མཚམས་",
    "oraliq",
    "інтэрлюдыя",
    "interludija",
    "интермедиа",
    "अन्तराल",
    "interludioa",
    "välisoitto",
    "interlùdiu",
    "ara",
    "인털루드",
    "interludijum",
    "tussenspel",
    "інтерлюдія",
    "interludiu",
    "interludi",
    "میان‌نوا",
    "dạo giữa",
    "idirlinn",
    "interludium",
    "mezihra",
    "የተኮሳተፈ",
    "ndërhyrja",
    "mellomspill",
    "interludo",
    "millispil",
    "mellemstykke",
    "mellemspil",
    "medzihra",
    "فاصل",
    "interlúdio",
    "intermède",
    "interludio",
    "mellanspel",
    "zwischenspiel",
    "間奏",
    "간주",
  ],
  Segue: [
    "күсеү",
    "көһүү",
    "ötiş",
    "siirtymä",
    "преход",
    "перехід",
    "ይከተላል",
    "ndërrimi",
    "sequor",
    "переход",
  ],
  Part: ["өлөш", "osa", "част", "część", "pjesa", "teil"],
  Skit: [
    "скит",
    "སྐད་ཆའི་རྩེད་མོ་",
    "скіт",
    "skeč",
    "puheosuus",
    "iscenedda",
    "اسکیت",
    "ኪት",
    "dialogu",
    "סקיט",
    "dialogue",
  ],
  Spoken: ["hitzez", "falado", "parlat", "hablado", "spoken word"],
  Instrumental: [
    "инструментал",
    "རོལ་ཆ་རྐྱང་",
    "qoq",
    "інструментал",
    "багаж хэрэгсэл",
    "instrumentaal",
    "वाद्य",
    "instrumentala",
    "instrumentaali",
    "istrumentale",
    "enstrümantal",
    "기악",
    "instrumentele",
    "ceol uirlise",
    "መሳሪያ",
    "instrumentalis",
    "אינסטרומנטלי",
    "إنسترومنتال",
    "strumentale",
    "instrumentale",
  ],
  "Instrumental Break": [
    "инструменталь проигрыш",
    "проигрыш",
    "çolğu qismi",
    "instrumentinė pertrauka",
    "soitinosa",
    "instrumentaalitauko",
    "инструментална пауза",
    "idircheol",
    "ndërhyrja instrumentale",
    "hljóðfærahlé",
  ],
  "Instrumental Intro": [
    "инструменталь инеш",
    "инструментал киириитэ",
    "çolğu kiriş qismi",
    "инструментално въведение",
    "hyrja instrumentale",
    "инструментальное интро",
  ],
  "Instrumental Outro": [
    "инструменталь бөтөм",
    "инструментал аутрота",
    "çolğu çiqiş qismi",
    "инструментален финал",
    "mbyllja instrumentale",
    "инструментальное аутро",
  ],
  Solo: [
    "соло",
    "chu'",
    "сола",
    "एकल",
    "soolo",
    "assolu",
    "تک خوانی",
    "تک نوازی",
    "ብቻ",
    "solus",
    "assolo",
  ],
  "Guitar Solo": [],
  "Drum Solo": [],
  "Saxophone Solo": [],
  Snippet: ["katkelma", "maistiainen", "snipetti"],
  Build: [
    "преддроп",
    "bild",
    "бүтээх",
    "кульмінація",
    "build-up",
    "build up",
    "buildup",
  ],
  "Pre-Drop": ["predrop", "pre drop"],
  Drop: ["дроп", "унагаах", "ड्राप", "አስቀምጥ", "דרופ"],
  "Post-Drop": ["postdrop", "post drop"],
  Outro: [
    "бөтөм",
    "аутро",
    "མཇུག་",
    "‘o'megh",
    "çiqiş",
    "crìochnachadh",
    "අවුට්‍රෝ",
    "аўтра",
    "законченє",
    "agor",
    "nobeigums",
    "pabaiga",
    "дуусах",
    "आउट्रो",
    "loppusoitto",
    "завршеток",
    "concruos",
    "çıkış",
    "아웃트로",
    "završetak",
    "финал",
    "whakamutunga",
    "پایانی",
    "đoạn kết",
    "deireadh",
    "závěr",
    "mbyllja",
    "尾奏",
    "conclusio",
    "endir",
    "záver",
    "סגיר",
    "الخاتمة",
    "saída",
    "final",
    "アウトロ",
  ],
  Silence: [],
  Scatting: ["scat-laulu", "scat"],
  Yodeling: ["jodlaus"],
  "Non-Lyrical Vocals": [
    "вокализ",
    "импровизированнай вокал",
    "‘ay’ dap",
    "sözsiz vokal",
    "уянгын бус хоолой",
    "sanaton laulu",
    "vokalisaatio",
    "імпровізований вокал",
    "wokaliza",
    "vokale pa tekst",
    "vocalises",
    "импровизированный вокал",
  ],
};
const NAMES = new Map<string, string>();
for (const [name, aliases] of Object.entries(PARTS))
  for (const alias of [name.toLowerCase(), ...aliases])
    if (!NAMES.has(alias)) NAMES.set(alias, name);

/** The Genius section a header names, like "Verse" for "Verso 2: Ana",
 *  or undefined for anything else. */
export function songPart(header: string): string | undefined {
  const text = header
    .split(SINGER)[0]
    .replace(/\s*\(.*?\)\s*/g, " ")
    .replace(/\s+\d+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return NAMES.get(text.toLowerCase()) ?? hyphenatedParts.get(songPartKey(text));
}

// Genius writes "[Verse 1: Nicki Minaj]"; "[Verse 1 - Nicki Minaj]" works too.
const SINGER = /:| [-–—] /;

export interface SongSection {
  part: string;
  /** Who sings it, when the song has more than one artist. */
  singer?: string;
}

/** The section a header names, with who sings it when it says. */
export function songSection(header: string): SongSection | undefined {
  const part = songPart(header);
  if (!part) return;
  const at = header.search(SINGER);
  const singer =
    at < 0
      ? ""
      : header
          .slice(at)
          .replace(/^(:| [-–—] )/, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 80);
  return singer ? { part, singer } : { part };
}

/** How a section reads: "Verse - Nicki Minaj". */
export const sectionLabel = (section: SongSection) =>
  section.singer ? `${section.part} - ${section.singer}` : section.part;

export const SONG_PARTS = Object.keys(PARTS);

export const songPartKey = (text: string) => text.toLowerCase().replace(/[\s\p{Dash_Punctuation}]+/gu, "");
const hyphenatedParts = new Map(SONG_PARTS.filter(part => part.includes("-")).map(part => [songPartKey(part), part]));

// Use only the sung text, including backing vocals. Names, translations and
// section labels have their own casing. Uncased scripts give no case signal.
export function lowercaseSections(lines: readonly ({ text: string } | { units: readonly { text: string }[] })[]) {
  let lowercase = false;
  const hasUpper = (text: string) => {
    lowercase ||= /\p{Lowercase}/u.test(text);
    return /[\p{Uppercase}\p{Lt}]/u.test(text);
  };
  for (const line of lines) {
    if ("units" in line ? line.units.some(unit => hasUpper(unit.text)) : hasUpper(line.text)) return false;
  }
  return lowercase;
}

export function normalizeSongPart(part: string): string {
  const text = part.trim();
  const number = /\d+$/.exec(text);
  const name = number ? text.slice(0, number.index) : text;
  const canonical = hyphenatedParts.get(songPartKey(name));
  if (!canonical) return part;
  return number ? `${canonical} ${number[0]}` : canonical;
}

const plainPartName = (text: string) => text.toLowerCase().replace(/[-–—\s]+/g, " ");
const bareParts = new Map(SONG_PARTS.map((part) => [plainPartName(part), part]));

export function bareSongPart(line: string): string | undefined {
  const name = line.trim().replace(/\s*:$/, "").replace(/\s+\d+$/, "");
  return bareParts.get(plainPartName(name)) ?? hyphenatedParts.get(songPartKey(name));
}

/** "Kanye West, Kanye West & JAY-Z" as each artist once, in order. */
export const artistNames = (singer: string) => [
  ...new Set(
    singer
      .split(/\s*(?:,|&|\band\b)\s*/i)
      .map((name) => name.trim())
      .filter(Boolean),
  ),
];

// In "A & B, C, D & E" only the last ampersand separates voices.
// A trailing comma closes an explicit group, including a lone shared voice.
export function voicesOf(singer: string): string[] {
  if (!singer.includes(",")) return artistNames(singer);
  const parts = singer.split(",");
  const last = parts.pop()!;
  const names = parts.map(part => artistNames(part).join(" & ")).filter(Boolean);
  const final = artistNames(last);
  if (final.length > 1) names.push(final.slice(0, -1).join(" & "));
  if (final.length) names.push(final[final.length - 1]);
  return names;
}

export function singerList(voices: readonly string[]): string {
  if (voices.length === 2 && voices.every(name => !name.includes(" & "))) return voices.join(" & ");
  return voices.join(", ") + (voices.at(-1)?.includes(" & ") ? "," : "");
}

export const singerSeparator = (index: number, count: number) =>
  index === 0 ? "" : index === count - 1 ? " & " : ", ";

export function voiceStyle(index: number) {
  if (index < 0) return;
  return index < 3 ? (["first", "second", "third"] as const)[index] : `voice-${index + 1}` as const;
}

export function voiceStyleIndex(sungBy?: string): number | undefined {
  if (!sungBy) return undefined;
  if (sungBy === "first") return 0;
  if (sungBy === "second") return 1;
  if (sungBy === "third") return 2;
  const match = /^voice-(\d+)$/.exec(sungBy);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return parsed >= 1 ? parsed - 1 : undefined;
}
