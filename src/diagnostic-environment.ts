import { marketplaceIndex } from "./marketplace-index";
import { spicetify, spotikit } from "./host";

type PlatformData = {
  client_version_quintuple?: unknown;
  client_version_quadruple?: unknown;
  client_version_triple?: unknown;
  os_version?: unknown;
  app_platform?: unknown;
};

const version = (value: unknown) => typeof value === "string" &&
  /^\d+(?:\.\d+){1,5}(?:\.g[0-9a-f]{5,16})?(?:-[a-z0-9.-]{1,24})?$/i.test(value) ? value : undefined;

function label(value: unknown) {
  return typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()+&'-]{0,95}$/u.test(value.trim())
    ? value.trim() : undefined;
}

function filename(value: unknown) {
  if (typeof value !== "string") return;
  try {
    const url = /^https?:\/\//i.test(value);
    const path = url ? new URL(value).pathname : value.split(/[?#]/u, 1)[0];
    const name = path.split(/[\\/]/u).at(-1);
    return label(url && name ? decodeURIComponent(name) : name);
  } catch { return undefined; }
}

function installedItems(value: unknown) {
  const items = typeof value === "string" ? value.split("|") : Array.isArray(value) ? value : [];
  const names = items.map((item: unknown) => {
    if (item && typeof item === "object") {
      const addon = item as { id?: unknown; name?: unknown };
      return label(addon.name) ?? filename(addon.id);
    }
    return filename(item);
  }).filter((name): name is string => !!name);
  return [...new Set(names)].sort();
}

const marketplaceInstallKey = "marketplace:installed-extensions";

async function marketplaceExtensions(view: Window) {
  let timeout: number | undefined;
  try {
    const encoded = await Promise.race([
      marketplaceIndex(view, marketplaceInstallKey).catch(() => undefined),
      new Promise<undefined>(resolve => { timeout = view.setTimeout(resolve, 500); }),
    ]) ?? view.localStorage.getItem(marketplaceInstallKey);
    const list: unknown = typeof encoded === "string" ? JSON.parse(encoded) : undefined;
    if (!Array.isArray(list)) return [];
    // Marketplace keys include author and path. Keep only the project and entry filename.
    const names = list.flatMap((key: unknown) => {
      const match = typeof key === "string" && /^marketplace:installed:[^/]+\/([^/]+)\/(.+)$/u.exec(key);
      if (!match) return [];
      const project = label(match[1]);
      const entry = filename(match[2]);
      return project ? [entry ? `${project} (${entry})` : project] : [];
    });
    return [...new Set(names)].sort();
  } catch { return []; }
  finally { view.clearTimeout(timeout); }
}

export async function diagnosticEnvironment(view: Window) {
  const kit = spotikit();
  const spice = spicetify();
  const data = (kit?.Platform?.PlatformData ?? spice?.Platform?.PlatformData) as PlatformData | undefined;
  const { userAgent, language } = view.navigator;
  const platform = /Windows/i.test(userAgent) ? "Windows" : /Macintosh/i.test(userAgent) ? "macOS"
    : /Linux/i.test(userAgent) ? "Linux" : "unknown";
  const architecture = `${label(data?.app_platform) ?? ""} ${userAgent}`;
  const clientVersion = version(data?.client_version_quintuple) ?? version(kit?.Platform?.version)
    ?? version(spice?.Platform?.version) ?? version(data?.client_version_quadruple)
    ?? version(/Spotify\/(\d+(?:\.\d+)+(?:\.g[0-9a-f]+)?)/i.exec(userAgent)?.[1]) ?? version(data?.client_version_triple);
  return {
    spotify: clientVersion,
    mod: kit ? "SpotiKit" : spice ? "Spicetify" : undefined,
    spicetify: spice && {
      version: version(spice.Config?.version),
      extensions: installedItems(spice.Config?.extensions),
      marketplaceExtensions: await marketplaceExtensions(view),
      apps: installedItems(spice.Config?.custom_apps ?? spice.Config?.customApps),
      theme: label(spice.Config?.current_theme),
    },
    spotikit: kit && {
      version: version(kit.version ?? kit.Config?.version),
      extensions: installedItems(kit.Config?.extensions),
      apps: installedItems(kit.Config?.apps ?? kit.Config?.custom_apps ?? kit.Config?.customApps),
    },
    platform,
    osVersion: version(data?.os_version),
    architecture: /arm64|aarch64/i.test(architecture) ? "arm64" : /x86_64|x64|win64|amd64/i.test(architecture) ? "x64"
      : /i[3-6]86|\bx86\b/i.test(architecture) ? "x86" : undefined,
    chromium: /(?:Chrome|Chromium)\/([\d.]+)/i.exec(userAgent)?.[1],
    language: /^[a-z]{2,3}(?:-[a-z\d]{2,8}){0,2}$/i.test(language) ? language : undefined,
    viewportWidth: view.innerWidth,
    viewportHeight: view.innerHeight,
    pixelRatio: view.devicePixelRatio,
    fullscreen: !!view.document.fullscreenElement,
  };
}
