import { ignoreFailure } from "../ignore-failure";

export const hangulFamily = '"Lyssna Hangul"';

export function hangulSample(text?: string) {
  if (text) return /\p{Script=Hangul}/u.exec(text)?.[0];
}

// One matching character loads the whole Hangul range in this document.
// The browser shares the request across the queue, sidebar and lyrics page.
export function loadHangul(page: Document, sample: string) {
  return page.fonts?.load(`700 1em ${hangulFamily}`, sample).catch(ignoreFailure);
}
