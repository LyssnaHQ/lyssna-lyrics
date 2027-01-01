import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaNeedsStaffAccess } from "../lyssna-account";
import { readActAs } from "../lyssna-act-as";
import { consumeProblem, lyssnaResponseError } from "../lyssna-api";
import { syllableGuide } from "./syllable-guide";
import { dictionaryToken } from "./ttml-syllables";

export function dictionaryModerator() {
  if (readActAs()) return;
  const profile = cachedLyssnaProfile();
  return (profile?.role === "moderator" || profile?.role === "admin") && !lyssnaNeedsStaffAccess(true)
    ? profile.id : undefined;
}

export const menuWord = (text: string) => dictionaryToken(text).key;
export const hasEntry = (word: string) => syllableGuide().dictionary[word] !== undefined;

export async function saveSplit(account: string, word: string, parts: string[], note = "") {
  if (!account || dictionaryModerator() !== account)
    throw new Error("Check your staff access before saving.");
  const response = await lyssnaAccountRequest(`/v1/admin/syllables/words/${word.replace(/'/g, "%27")}`,
    { parts, note: note.trim() || undefined }, "PUT", account, true);
  if (!response) throw new Error("Couldn't save the shared split. Check your staff access.");
  if (!response.ok) {
    const problem = await consumeProblem(response);
    if (problem?.message) throw new Error(problem.message);
    throw await lyssnaResponseError(response, "save the shared split", problem?.error);
  }
  // Use the acknowledged edit while the next guide version propagates.
  // Only a full guide response replaces the persistent cache and ETag.
  const lengths = parts.slice(0, -1).map(part => part.length);
  syllableGuide().dictionary[word] = lengths.length > 1 ? lengths : lengths[0] ?? 0;
}
