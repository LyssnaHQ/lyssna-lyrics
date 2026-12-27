import { isBoolean, isString } from "./value-types";
import { readLocalJson, writeLocalJson } from "./local-storage";
const key = "lyssna-lyrics.v1.view-session";
const previousKey = "lyssna-lyrics.v1.active-view";

export type FullscreenMode = "display" | "cinema";
export type ViewSession = { route?: string; lyrics: boolean; fullscreenMode?: FullscreenMode };

export function readViewSession(): ViewSession | undefined {
  try {
    const saved = readLocalJson(key);
    if (isBoolean(saved?.lyrics)) {
      const route = isString(saved.route) && /^\/(?!\/)[^\\\x00-\x1f]*$/.test(saved.route)
        ? saved.route
        : undefined;
      const fullscreenMode = saved.lyrics && saved.fullscreen === true
        ? saved.fullscreenMode === "cinema" ? "cinema" : "display"
        : undefined;
      return { route, lyrics: saved.lyrics, fullscreenMode };
    }
    if (sessionStorage.getItem(previousKey) === "open") return { lyrics: true };
  } catch (error) {
    console.warn("[Lyssna Lyrics] Could not read the last view", error);
  }
}

export function saveViewSession(session: ViewSession) {
  try {
    // Keep the flag readable by older builds, which restore either mode inside the window.
    writeLocalJson(key, { ...session, fullscreen: session.fullscreenMode ? true : undefined });
    sessionStorage.removeItem(previousKey);
  } catch (error) {
    console.warn("[Lyssna Lyrics] Could not save the current view", error);
  }
}
