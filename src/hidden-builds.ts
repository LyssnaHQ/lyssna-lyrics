import { isString } from "./value-types";
import { readLocalJson, writeLocalJson, tryReadLocal } from "./local-storage";
type SavedHiddenBuild = { key: string; version?: string };

// The launcher uses this key to pick the build to load on startup.
const activeKey = "lyssna-lyrics.v1.hidden-build";
const savedKey = "lyssna-lyrics.v1.saved-hidden-builds";
const keyPattern = /^[A-Za-z0-9_-]{32}$/;

export function activeHiddenBuildKey() {
  return tryReadLocal(activeKey) ?? undefined;
}

export function hiddenBuildAsset(filename: string) {
  const key = activeHiddenBuildKey();
  if (key && keyPattern.test(key)) return "https://ipixelgalaxy.com/lyssna-plugin/builds/hidden/" + key + "/" + filename;
}

export function readSavedHiddenBuilds(): SavedHiddenBuild[] {
  try {
    const value: unknown = readLocalJson(savedKey, []);
    if (Array.isArray(value)) return value.filter((item): item is SavedHiddenBuild =>
      isString(item?.key) && keyPattern.test(item.key) && (item.version === undefined || isString(item.version)));
  } catch { /* Unavailable storage leaves the launcher in charge of the active build. */ }
  return [];
}

export function rememberHiddenBuild(key: string, version?: string) {
  if (!keyPattern.test(key)) throw new Error("Enter the 32-character build key.");
  const builds = readSavedHiddenBuilds();
  const index = builds.findIndex(build => build.key === key);
  if (index < 0) builds.push({ key, version });
  else if (version && builds[index].version !== version) builds[index] = { key, version };
  else return builds;
  writeLocalJson(savedKey, builds);
  return builds;
}

export function forgetHiddenBuild(key: string) {
  const builds = readSavedHiddenBuilds().filter(build => build.key !== key);
  writeLocalJson(savedKey, builds);
  return builds;
}
