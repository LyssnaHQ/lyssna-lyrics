import { listen } from "./listen";
import { createIcon } from "./icon";
import { previewSeason, useNewYear } from "./new-year";
import { Dropdown } from "./dropdown";
import { dismissOnBackdrop } from "./backdrop";
import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactElement, type ReactNode, type RefObject, type UIEventHandler } from "react";
import {
  Activity, AlignLeft, AppWindow, Archive, AudioLines, BadgeInfo, ChevronLeft, ChevronUp, FileText, Film,
  FlaskConical, Gauge, Hammer, HardDrive, Highlighter, Image, Keyboard, Languages, LayoutTemplate, ListFilter, ListMusic, ListOrdered,
  Maximize, Orbit, Palette, PanelRight, PanelsTopLeft, PenLine, Pin, RefreshCw, RotateCcw, Search, Settings2,
  SlidersHorizontal, Snowflake, Sparkles, Timer, Trash2, Type, UserRound, WandSparkles, Wrench, X, type LucideIcon,
} from "lucide-react";
import EnhancementsSection, { PerformanceSettings, performanceSettingsEntry } from "./enhancements/section";
import { getSettings as readSpotifyTweaks, useStarryNightInstalled } from "./enhancements/config";
import { diagnosticLoggingEnabled, exportDiagnosticLog, subscribeDiagnosticLogging } from "./diagnostics";
import { AnimatorPanel } from "./lyssna/animator-settings";
import { appFontStyles, FontControl } from "./font-settings";
import { HiddenSettings, matchesSetting, SettingRow, SettingsQuery, SettingsSection, Toggle, UnreadSettings } from "./lyssna/setting-row";
import { dismissSettingsBadges, readSettingsBadges, startSettingsBadgeCountdown, submenuBadgeIds, subscribeSettingsBadges } from "./settings-badges";
import { SettingsRange } from "./lyssna/settings-range";
import { visualRows } from "./lyssna/visual-settings";
import { lyricSources, refreshLyrics, sourceIds } from "./lyric-sources";
import { defaults, maxBackgroundBrightness, maxSavedAudioGainDb, type Settings } from "./settings";
import { LyricsLibrary, SourcesManager } from "./settings-library";
import { exportSettings, importSettings } from "./settings-transfer";
import { queueSettingsReset, type SettingsReset } from "./settings-reset";
import { pictureInPicture } from "./popout";
import { quickEffects } from "./quick-effects";
import { AccountSettings, useSettingsAccount } from "./account-settings";
import { StoredDataSettings } from "./creator/stored-data-settings";
import { recordingOutputs, watchRecordingOutputs } from "./creator/recording-output";
import { usesMeasuredSpotifyVolume } from "./creator/spotify-volume-curve";
import { activeHiddenBuildKey, forgetHiddenBuild, readSavedHiddenBuilds, rememberHiddenBuild } from "./hidden-builds";
import { OverlayScrollbar } from "./overlay-scrollbar";
import { SupportLinks } from "./support-links";
import { useAnchoredPopover } from "./anchored-popover";
import { FeedbackNotice, type Feedback, type ReportFeedback } from "./feedback-notice";
import type { Host, Track } from "./host";

export type Channel = "stable" | "beta" | "canary";
export const channelLabels: Record<Channel, string> = { stable: "Stable", beta: "Beta", canary: "Canary" };
export type BuildOptions = {
  channel: Channel;
  channels: Record<Channel, string | null>;
  selectChannel: (channel: Channel) => Promise<void>;
  hiddenVersion?: string;
  selectHiddenBuild?: (key: string) => Promise<void>;
  clearHiddenBuild?: () => void;
  lyssnaSignIn?: boolean;
  patchNotesUrl?: string;
  latestVersion?: (signal: AbortSignal) => Promise<string | null>;
  showLoading?: () => () => void;
};

const Firework = createIcon("firework", [
  ["path", { d: "M12 22v-8m0-8V2M9 7 6 4m9 3 3-3M8 10Q4 8 2 11m14-1q4-2 6 1M9 13q-3 1-3 4m9-4q3 1 3 4", key: "burst" }],
  ["path", { d: "M12 10h.01M2 6h.01M22 6h.01M2 16h.01M22 16h.01", key: "sparks" }],
]);
const mainTabs = [
  ["Appearance", Palette], ["Lyrics", AlignLeft], ["Effects", FlaskConical], ["Views", AppWindow],
  ["Spotify Tweaks", WandSparkles], ["Sources", FileText], ["Tools", Wrench], ["Advanced", SlidersHorizontal],
] as const;
const creatorTabs = [["Settings", Settings2], ["Shortcuts", Pin], ["Controls", Keyboard]] as const;
type CreatorTab = (typeof creatorTabs)[number][0];
type Tab = (typeof mainTabs)[number][0] | CreatorTab | "Account" | "Seasonal effects";
type Section<T extends Tab = Tab> = [tab: T, title: string, icon: LucideIcon, rows: ReactNode[], columns?: boolean | 3, menu?: "automation", detail?: string];
export type CreatorSettingsSection = Section<CreatorTab>;
export type RenderCreatorSettings = (sections: CreatorSettingsSection[], close: () => void, controlsAction: ReactNode) => ReactNode;
const placeKey = "lyssna-lyrics.settings-place";
const submenus = {
  automation: "Automation",
  library: "TTML Database",
  storage: "Manage Stored Data",
  performance: "Spotify Performance",
  hidden: "Hidden Settings",
  credits: "Credits and licences",
};
type Submenu = keyof typeof submenus;
type Place = { tab: Tab; scroll: number; submenu?: Submenu; submenuScroll?: number };
const oldTabs: Record<string, Tab> = {
  General: "Appearance", Library: "Sources", Layout: "Views", About: "Advanced", Credits: "Advanced",
};

function readPlace(remember: boolean): Place {
  try {
    const place = remember && JSON.parse(localStorage.getItem(placeKey) ?? "null");
    if (place && typeof place.tab === "string") {
      if (place.submenu === "seasonal" || place.tab === "Seasonal effects") {
        const scroll = place.submenu === "seasonal" ? place.submenuScroll : place.scroll;
        return { tab: "Seasonal effects", scroll: Number.isFinite(scroll) ? scroll : 0 };
      }
      if (place.submenu === "account" || place.tab === "Account") {
        const scroll = place.submenu === "account" ? place.submenuScroll : place.scroll;
        return { tab: "Account", scroll: Number.isFinite(scroll) ? scroll : 0 };
      }
      const oldTab = Object.hasOwn(oldTabs, place.tab) ? oldTabs[place.tab] : undefined;
      const tab = place.submenu === "sources" ? "Sources" : place.submenu === "storage" ? "Tools"
        : place.submenu === "performance" ? "Spotify Tweaks"
        : place.submenu === "hidden" || place.submenu === "credits" ? "Advanced"
        : oldTab ?? mainTabs.find(([label]) => label === place.tab)?.[0];
      if (tab) return {
        tab, scroll: !oldTab && Number.isFinite(place.scroll) ? place.scroll : 0,
        submenu: place.tab === "Credits" || place.tab === "About" ? "credits"
          : Object.hasOwn(submenus, place.submenu) ? place.submenu : undefined,
        submenuScroll: Number.isFinite(place.submenuScroll) ? place.submenuScroll : undefined,
      };
    }
  } catch { /* Open the first tab if settings storage is unavailable. */ }
  return { tab: mainTabs[0][0], scroll: 0 };
}

function writePlace(place: Place) {
  try { localStorage.setItem(placeKey, JSON.stringify(place)); } catch { /* Navigation still works. */ }
}

const sourceSearch = Object.values(lyricSources).flatMap(({ name, help }) => [name, help]).join(" ");
function visualRowKey(row: ReactNode) {
  return isValidElement(row) && row.key !== null ? String(row.key) : "";
}

function SettingsScrollArea({ scroll, label, contentKey, onScroll, children }: {
  scroll: RefObject<HTMLDivElement | null>;
  label: string;
  contentKey?: string;
  onScroll?: UIEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  return <div className="settings-scroll-frame">
    <div className="lyrics-settings-scroll overlay-scroll-content" ref={scroll} onScroll={onScroll}>{children}</div>
    <OverlayScrollbar scroll={scroll} label={label} contentKey={contentKey}
      alignTo=".lyrics-settings-group, .settings-source-card" observeContent fadeEdges />
  </div>;
}

export function SettingsPanel({ host, settings, change, close, options, track, view = window, developerMode, initialSubmenu, removeRecording, canvasFrame, creatorSections, controlsAction }: {
  host: Host;
  settings: Settings;
  change: (patch: Partial<Settings>) => void;
  close: () => void;
  options: BuildOptions;
  track?: Track;
  view?: Window;
  developerMode?: boolean;
  initialSubmenu?: "storage";
  removeRecording(uri: string): Promise<void>;
  canvasFrame?: CanvasFrameControl;
  creatorSections?: CreatorSettingsSection[];
  controlsAction?: ReactNode;
}) {
  const tabs = creatorSections ? creatorTabs : mainTabs;
  const starryNight = useStarryNightInstalled();
  const rememberPlace = !creatorSections && settings.settings_remember_place;
  const id = useId();
  const tabId = (label: Tab) => `${id}-${label.toLowerCase().replaceAll(" ", "-")}`;
  const titleId = `${id}-title`;
  const contentId = `${id}-content`;
  const channelsId = `${id}-builds`;
  const trackId = track?.id;
  const [initial] = useState<Place>(() => creatorSections ? { tab: "Settings", scroll: 0 }
    : initialSubmenu ? { tab: "Tools", scroll: 0, submenu: initialSubmenu } : readPlace(rememberPlace));
  const [outputs, setOutputs] = useState(recordingOutputs);
  useEffect(() => watchRecordingOutputs(() => setOutputs(recordingOutputs())), []);
  const [tab, setTab] = useState(initial.tab);
  const [submenu, setSubmenu] = useState(initial.submenu);
  const [query, setQuery] = useState("");
  const { midnight: newYear, preview } = useNewYear(view, !creatorSections);
  const SeasonalIcon = newYear ? Firework : Snowflake;
  const pendingBadges = useSyncExternalStore(subscribeSettingsBadges, readSettingsBadges);
  const [badgeMenu, setBadgeMenu] = useState<{ category: Tab; x: number; y: number; trigger: HTMLButtonElement }>();
  const badgePopover = useRef<HTMLDivElement>(null);
  const [tuning, setTuning] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [buildKey, setBuildKey] = useState("");
  const [buildError, setBuildError] = useState("");
  const [savedBuilds, setSavedBuilds] = useState(readSavedHiddenBuilds);
  const [showChannels, setShowChannels] = useState(false);
  const [channelError, setChannelError] = useState("");
  const [transferring, setTransferring] = useState(false);
  const [resetQueued, setResetQueued] = useState(false);
  const [resetError, setResetError] = useState(false);
  const [exportingLog, setExportingLog] = useState(false);
  const [notice, setNotice] = useState<Feedback>();
  const [fading, setFading] = useState<Feedback>();
  const playlistNotice = useCallback((feedback?: Feedback) => {
    setNotice(feedback);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const fade = window.setTimeout(() => setFading(notice), 2800);
    const timer = window.setTimeout(() => setNotice(current => current === notice ? undefined : current), 3000);
    return () => { window.clearTimeout(fade); window.clearTimeout(timer); };
  }, [notice]);
  const [marker, setMarker] = useState<{ left: number; width: number }>();
  const modal = useRef<HTMLDialogElement>(null);
  const resetDialog = useRef<HTMLDialogElement>(null);
  const cancelReset = useRef<HTMLButtonElement>(null);
  const resetTitle = useId();
  const resetDescription = useId();
  const channelsTrigger = useRef<HTMLButtonElement>(null);
  const channelsPopover = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const channelScroll = useRef<HTMLDivElement>(null);
  const mainScroll = useRef(initial.scroll);
  const submenuScroll = useRef(initial.submenuScroll ?? 0);
  const parentSubmenu = useRef<{ key: Submenu; scroll: number }>(undefined);
  const backButton = useRef<HTMLButtonElement>(null);
  const openedFrom = useRef<Submenu>(initialSubmenu);
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const transferInput = useRef<HTMLInputElement>(null);
  const [signInRequested, setSignInRequested] = useState(false);
  const consumeSignInRequest = useCallback(() => setSignInRequested(false), []);
  const searching = !!query.trim();
  const headerSelected = tab === "Account" || tab === "Seasonal effects";
  const account = useSettingsAccount(!tuning);
  const profile = account.signedIn ? account.profile : undefined;
  const admin = profile?.role === "admin";
  const badges = newYear || admin || !pendingBadges.size ? pendingBadges : new Set([...pendingBadges].filter(id => !id.startsWith("lyrics_new_year_")));
  const canSnow = settings.lyrics_snowfall;
  const canBurst = settings.lyrics_new_year_fireworks && !settings.reduce_motion;
  const canCelebrate = settings.lyrics_new_year_countdown || canBurst;
  const previews = [
    ["snow", "Snowfall", canSnow], ["countdown", "Countdown", settings.lyrics_new_year_countdown],
    ["midnight", "Local midnight", canCelebrate], ["hour", "Full hour", canCelebrate],
    ["half", "Half hour", canCelebrate], ["fireworks", "Fireworks", canBurst],
  ] as const;
  const [failedAvatar, setFailedAvatar] = useState<string>();
  const avatar = profile?.avatarUrl;
  const includeDependentRows = searching || submenu === "hidden";
  const visuals = visualRows(settings, change, () => setTuning(true), includeDependentRows);
  const fonts = appFontStyles(settings);
  const { flag, range } = visuals;
  const version = options.hiddenVersion ?? options.channels[options.channel];
  const diagnosticLogging = useSyncExternalStore(subscribeDiagnosticLogging, diagnosticLoggingEnabled);
  const activeBuild = options.hiddenVersion ? "Hidden build" : channelLabels[options.channel];
  const { selectHiddenBuild, clearHiddenBuild } = options;
  const activeHiddenKey = activeHiddenBuildKey();
  const hidden = new Set(settings.hidden_settings.filter(id => id !== "source-order" && id !== "seasonal"));
  const hiding = {
    allow: settings.settings_allow_hiding,
    buttons: settings.settings_hide_buttons,
    hidden,
    hide: (id: string) => change({ hidden_settings: [...new Set([...hidden, id])] }),
  };

  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [tuning]);
  useAnchoredPopover(view, showChannels, channelsTrigger, channelsPopover, { alignRightTo: ".build-channel-actions" });

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = submenu ? submenuScroll.current : mainScroll.current;
    if (submenu) backButton.current?.focus({ preventScroll: true });
    else if (openedFrom.current) {
      const root = scroll.current?.getRootNode() as Document | ShadowRoot | undefined;
      root?.getElementById(`lyssna-open-${openedFrom.current}`)?.focus({ preventScroll: true });
      openedFrom.current = undefined;
    }
  }, [submenu, tuning, view]);
  useLayoutEffect(() => {
    const button = tabButtons.current[tabs.findIndex(([label]) => label === tab)];
    const list = button?.parentElement;
    if (!button || !list || tuning || submenu) return;
    const measure = () => setMarker({ left: button.offsetLeft, width: button.offsetWidth });
    measure();
    if (button.offsetLeft < list.scrollLeft) list.scrollLeft = button.offsetLeft;
    else if (button.offsetLeft + button.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = button.offsetLeft + button.offsetWidth - list.clientWidth;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    observer.observe(button);
    return () => observer.disconnect();
  }, [tab, tuning, submenu]);

  const report: ReportFeedback = (message, tone = "info") => setNotice(message ? { message, tone } : undefined);

  function select(next: Tab, signIn = false) {
    setTab(next);
    setSignInRequested(signIn);
    setQuery("");
    setNotice(undefined);
    mainScroll.current = 0;
    scroll.current?.scrollTo({ top: 0 });
    if (rememberPlace) writePlace({ tab: next, scroll: 0 });
  }

  function openSubmenu(next: Submenu) {
    const top = scroll.current?.scrollTop ?? 0;
    if (submenu) parentSubmenu.current = { key: submenu, scroll: top };
    else mainScroll.current = top;
    submenuScroll.current = 0;
    openedFrom.current = next;
    setNotice(undefined);
    setSubmenu(next);
    if (rememberPlace) writePlace({ tab, scroll: mainScroll.current, submenu: next, submenuScroll: 0 });
  }

  function back() {
    setNotice(undefined);
    const parent = parentSubmenu.current;
    parentSubmenu.current = undefined;
    if (parent) submenuScroll.current = parent.scroll;
    setSubmenu(parent?.key);
    if (rememberPlace) writePlace({ tab, scroll: mainScroll.current, submenu: parent?.key, submenuScroll: parent?.scroll });
  }

  useEffect(() => {
    if (!submenu) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (event.composedPath().some(node => (node as Element).matches?.('[role="combobox"][aria-expanded="true"]'))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      back();
    }
    return listen(view, "keydown", onEscape, true);
  }, [submenu, tab, rememberPlace, view]);

  function submenuButton(menu: Submenu, title: string) {
    return <button type="button" className="pill outline" id={`lyssna-open-${menu}`} onClick={() => openSubmenu(menu)}>{title}</button>;
  }

  function openChannels() {
    if (showChannels) {
      setShowChannels(false);
      return;
    }
    setChannelError("");
    setBuildError("");
    try {
      setSavedBuilds(activeHiddenKey ? rememberHiddenBuild(activeHiddenKey, options.hiddenVersion) : readSavedHiddenBuilds());
    } catch (error) {
      setBuildError(error instanceof Error ? error.message : "Couldn’t load saved build keys.");
    }
    setShowChannels(true);
  }

  function addHiddenBuild() {
    const key = buildKey.trim();
    if (switching || !key || !selectHiddenBuild) return;
    void runBuildAction(async () => {
      const saved = readSavedHiddenBuilds().some(build => build.key === key);
      // Save before switching because the launcher reloads after validating the key.
      setSavedBuilds(rememberHiddenBuild(key));
      try { await selectHiddenBuild(key); }
      catch (error) {
        if (!saved) setSavedBuilds(forgetHiddenBuild(key));
        throw error;
      }
      setBuildKey("");
    }, setBuildError);
  }

  function removeHiddenBuild(key: string) {
    void runBuildAction(() => {
      setSavedBuilds(forgetHiddenBuild(key));
      if (key === activeHiddenKey) clearHiddenBuild?.();
    }, setBuildError);
  }

  async function runBuildAction(action: () => void | Promise<void>, reportError: (message: string) => void) {
    setSwitching(true);
    reportError("");
    try {
      await action();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Couldn’t load that build.");
    } finally {
      setSwitching(false);
    }
  }

  async function transfer(file?: File) {
    setTransferring(true);
    try {
      if (file) {
        const { patch, skipped } = await importSettings(file);
        change(patch);
        if (skipped) report(`Settings imported. Skipped ${skipped} unsupported lyric files.`, "warning");
        else report("Settings and TTML imported.", "success");
      } else {
        await exportSettings(settings);
        report("Settings exported.", "success");
      }
    } catch (error) {
      report(error instanceof Error ? error.message : "Couldn’t transfer settings.", "error");
    } finally {
      setTransferring(false);
    }
  }

  function openReset() {
    setResetError(false);
    resetDialog.current?.showModal();
    cancelReset.current?.focus();
  }

  function reset(kind: SettingsReset) {
    setResetQueued(true);
    setResetError(false);
    try {
      queueSettingsReset(kind);
    } catch {
      setResetQueued(false);
      setResetError(true);
    }
  }

  async function exportLog() {
    setExportingLog(true);
    let tweaks: ReturnType<typeof readSpotifyTweaks> | undefined;
    try { tweaks = readSpotifyTweaks(); } catch { /* The rest of the log can still export. */ }
    try {
      await exportDiagnosticLog(view, {
        build: version,
        channel: options.hiddenVersion ? "hidden" : options.channel,
        disablePeek: tweaks?.disablePeek,
        oldDevicePicker: tweaks?.restoreOldDevicePicker,
        enhanceSpotifyPerformance: tweaks?.enhanceSpotifyPerformance,
        creatorEnabled: settings.ttml_creator,
        reduceMotion: settings.reduce_motion,
        liquidGlass: settings.liquid_glass,
      });
      report("Diagnostic log exported.", "success");
    } catch {
      report("Couldn’t export the diagnostic log.", "error");
    } finally {
      setExportingLog(false);
    }
  }

  const emptyTrack = trackId ? undefined : "Play a song first.";
  const offset = trackId ? settings.lyric_song_offsets[trackId] ?? 0 : 0;
  function changeSongOffset(value: number) {
    if (!trackId) return;
    const lyric_song_offsets = { ...settings.lyric_song_offsets };
    if (value === 0) delete lyric_song_offsets[trackId];
    else lyric_song_offsets[trackId] = value;
    change({ lyric_song_offsets });
  }
  const visualRowsByKey = new Map([...visuals.Look, ...visuals.Display, ...visuals.Effects, ...visuals.Layout]
    .map((row) => [visualRowKey(row), row]));
  const rowsFor = (...keys: string[]) => keys.map((key) => visualRowsByKey.get(key));
  const sections: Section[] = creatorSections?.map((section): Section => {
    if (!section[5] || searching || submenu === section[5]) return section;
    return ["Settings", "Editor", section[2], [
      <SettingRow key="creator-automation" label="Automation"
        help="Choose what Creator fills in or adjusts automatically.">
        {submenuButton("automation", "Manage")}
      </SettingRow>,
    ]];
  }) ?? [
    ["Appearance", "Fonts", Type, [
      <SettingRow key="lyric-font" label="Lyrics font" help="Choose a font or type an installed family name."
        keywords="font typeface spotify mix installed">
        <FontControl field="lyric_font" settings={settings} change={change} view={view} />
      </SettingRow>,
      <SettingRow key="custom_fonts_enabled" label="App font" help="Used in Lyssna menus and controls."
        keywords="font typeface spotify mix installed">
        <FontControl field="ui_font" settings={settings} change={change} view={view} />
      </SettingRow>,
      ...rowsFor("size"),
    ]],
    ["Appearance", "Background", Palette, [
      ...rowsFor("background"),
      range("lyrics_background_brightness", "Dynamic background brightness", "Adjust the brightness of animated and still artwork backgrounds.",
        "background brightness ambience dynamic animated artwork dim", [0, maxBackgroundBrightness, 1], "%",
        !["animated", "static"].includes(settings.lyrics_background)),
      ...rowsFor("lyrics_background_blur"),
    ]],
    ["Appearance", "Artwork", Image, rowsFor("animated_covers", "cover_animation"), true],
    ["Appearance", "Canvas", Film, [
      ...rowsFor("canvas_lyrics"),
      <CanvasFrameSlider key={`canvas-frame:${trackId ?? "none"}`} control={canvasFrame} />,
    ]],
    ["Appearance", "Interface", PanelsTopLeft, [
      flag("liquid_glass", "Liquid Glass", "Use translucent glass for the lyrics toolbar and dialogs.", "theme glass blur translucent"),
      flag("reduce_motion", "Reduce motion", "Turn off animated backgrounds and word animations.", "animation accessibility"),
    ], true],
    ["Appearance", "Animation performance", Gauge, [
      flag("animation_fps_cap_enabled", "Limit animation frame rate", "Cap how often lyrics, scrolling and the moving background redraw, to save power.", "fps frame rate"),
      range("animation_fps_cap", "Animation frame rate", "The most frames per second animations draw while the limit is on.",
        "fps frame rate", [15, 240, 1], " fps", !settings.animation_fps_cap_enabled),
    ]],
    ["Lyrics", "Language", Languages, rowsFor("word-filter", "romanized", "lyrics_translations", "lyrics_translate", "romaji_as_written")],
    ["Lyrics", "Credits", BadgeInfo, rowsFor("pinned-footer", "lyrics_credits_follow")],
    ["Lyrics", "Timing and scrolling", Timer, [
      <SettingRow key="global-offset" label="Lyric timing offset" help="Positive values show lyrics earlier." keywords="delay timing offset">
        <SettingsRange label="Lyric timing offset" value={settings.lyric_offset_ms} min={-10_000} max={10_000} unit=" ms" signed
          canReset={settings.lyric_offset_ms !== defaults.lyric_offset_ms} onChange={(lyric_offset_ms) => change({ lyric_offset_ms })}
          onReset={() => change({ lyric_offset_ms: defaults.lyric_offset_ms })} />
      </SettingRow>,
      <SettingRow key="song-offset" label="This song's offset" help="Added to the global lyric timing offset." unavailable={emptyTrack}>
        <SettingsRange key={trackId} label="This song's offset" value={offset} min={-10_000} max={10_000} unit=" ms" signed
          disabled={!trackId} canReset={offset !== 0} onChange={changeSongOffset} onReset={() => changeSongOffset(0)} />
      </SettingRow>,
      ...rowsFor("experimental_word_sync", "split_existing_words", "lyrics_early_scroll", "lyrics_early_scroll_ms", "lyrics_smooth_scroll", "lyrics_compact_snap", "lyrics_follow_button"),
    ]],
    ["Lyrics", "Line layout", LayoutTemplate, rowsFor("lyrics_right_align", "lyrics_flip_duet", "lyrics_wide_duet", "lyrics_line_hover", "lyrics_sections"), true],
    ["Lyrics", "Loading and missing lyrics", ListFilter, rowsFor("lyrics_skeleton", "lyrics_no_lyrics_notice"), true],
    ["Effects", "Animation and text effects", Sparkles, rowsFor("animator", "lyrics_rainbow")],
    ["Effects", "Lyric modes", AlignLeft, rowsFor("lyrics_simple", "lyrics_minimal", "lyrics_keep_overlaps"), true],
    ["Effects", "Space Gravity", Orbit, [
      ...rowsFor("space_gravity", "gravity_max_rotation", "gravity_rotation_speed",
        "gravity_bounce", "gravity_current_line", "gravity_word_density"),
      (settings.space_gravity || includeDependentRows) && visualRowsByKey.get("lyrics_seek_compensation"),
    ]],
    ["Effects", "Highlighter", Highlighter, rowsFor("lyrics_highlighter", "highlighter-colour", "gravity_links", "gravity_link_width")],
    ["Effects", "Music effects", AudioLines, rowsFor("lyrics_visualiser", "lyrics_visualiser_opacity")],
    ["Seasonal effects", "Admin", FlaskConical, admin ? [
      <SettingRow key="seasonal-preview" stacked label="Preview seasonal events"
        help={preview ? `${previews.find(([mode]) => mode === preview)?.[1]} is running on this Spotify instance only.`
          : "Start a preview on this Spotify instance only. Enable the effects below first. Midnight previews start 12 seconds before the event."}
        keywords="test snow countdown fireworks local midnight hour half stop">
        <div className="settings-actions">
          {previews.map(([mode, label, enabled]) =>
            <button key={mode} type="button" className="pill outline" aria-pressed={preview === mode} disabled={!enabled}
              onClick={() => { previewSeason(mode); close(); }}>{label}</button>)}
          <button type="button" className="pill outline" disabled={!preview} onClick={() => previewSeason()}>Stop preview</button>
        </div>
      </SettingRow>,
    ] : []],
    ["Seasonal effects", "Winter", Snowflake, [
      <SettingRow key="lyrics_snowfall" label="Snowfall" help="Choose which songs get winter effects during the winter event. Reduce motion keeps the snow still."
        keywords="snow snowflake winter christmas seasonal all songs off">
        <Dropdown className="settings-select" aria-label="Snowfall"
          value={!canSnow ? "off" : settings.lyrics_snow_all ? "all" : "winter"}
          onChange={choice => change({ lyrics_snowfall: choice !== "off", lyrics_snow_all: choice === "all" })}>
          <option value="winter">Winter songs</option><option value="all">All songs</option><option value="off">Off</option>
        </Dropdown>
      </SettingRow>,
      range("lyrics_snow_density", "Snow density", "Adjust how many flakes appear.", "winter snowfall amount", [25, 200, 5], "%"),
      range("lyrics_snow_size", "Flake size", "Choose fine snow or larger crystals.", "winter snowfall", [50, 200, 5], "%"),
      range("lyrics_snow_speed", "Fall speed", "Set how quickly snow falls.", "winter snowfall", [25, 200, 5], "%"),
      range("lyrics_snow_wind", "Wind", "Negative values blow flakes left. Positive values blow them right.", "winter snowfall drift", [-100, 100, 5], "%"),
      flag("lyrics_snow_music", "React to music", "Let snow brighten, drift and fall faster with the beat.", "winter snowfall bass"),
      flag("lyrics_snow_frost", "Frosted edges", "Add frost around the lyrics view and Now Playing lyrics card.", "winter snowfall ice"),
      flag("lyrics_snow_glow", "Icy lyric glow", "Give the words being sung a cool blue glow.", "winter snowfall frost"),
    ]],
    ["Seasonal effects", "New Year", Firework, newYear || admin ? [
      flag("lyrics_new_year_countdown", "New Year countdown", "Count down to local midnight and follow the next cities until every time zone reaches New Year.", "seasonal clock"),
      flag("lyrics_new_year_fireworks", "New Year fireworks", "Celebrate midnight in each time zone, including half-hour and quarter-hour offsets. Reduce motion turns off fireworks.", "seasonal"),
      range("lyrics_new_year_firework_volume", "New Year sound volume",
        "Adjust the crowd countdown, cheers and fireworks. Set to 0% for silence. Muted during Lyssna recording.",
        "seasonal new year countdown fireworks audio sound effects", [0, 100, 1], "%", !canCelebrate),
      flag("lyrics_new_year_lower_music", "Lower music during the countdown",
        "Fade the music down for the final ten seconds and bring it back after the celebration. Adjusting Spotify's volume takes over.",
        "seasonal new year countdown crowd volume"),
      flag("lyrics_new_year_every_midnight", "Full celebration in every time zone",
        "Show the ten-second countdown, New Year greeting and 12-second fireworks finale at every midnight. Uses your countdown and fireworks settings.", "seasonal stream friends world"),
    ] : []],
    ["Views", "Artwork and layout", LayoutTemplate, rowsFor("lyrics_compact", "lyrics_hide_artwork", "lyrics_artwork_right", "lyrics_up_next"), true],
    ["Views", "Controls and details", SlidersHorizontal, rowsFor("toolbar-position", "year")],
    ["Views", "Full screen", Maximize, rowsFor("always-show", "fullscreen-volume", "escape", "fullscreen_animate_close", "glass_seek")],
    ["Views", "Separate windows", AppWindow, [
      flag("cinema_lyrics", "Enable lyrics pop-out", "Show the Picture-in-Picture button in the playbar.",
        "cinema window external popup", pictureInPicture ? undefined : "This Spotify client does not support Picture-in-Picture windows."),
      flag("cinema_window", "Enable Cinema Lyrics Window", developerMode === true
        ? "Add a playbar button that opens the full lyrics view in a separate window."
        : "The separate lyrics window requires Spotify DevTools. Enable it with spicetify enable-devtools.",
      "cinema window external popup devtools"),
    ]],
    ["Views", "Now Playing sidebar", PanelRight, rowsFor("lyrics_hide_npv", "lyrics_hide_npv_empty", "npv_ambience"), true],
    ["Sources", "Providers and imports", ListMusic, [
      flag("lyrics_display_uncurated", "Display uncurated lyrics",
        "Show Lyssna syncs that are still awaiting review when available.", "lyssna community pending approval review"),
      <SettingRow key="lyrics_prefer_apple_word_sync" label="Apple Music word sync"
        help="Off hides the alternate sync notice. Prefer Community shows the notice when both syncs are available. Prefer Apple also gives Apple Music priority when both sources have word sync."
        keywords="prefer apple word sync music lyssna community availability source priority switch">
        <Dropdown className="settings-select" aria-label="Apple Music word sync" value={settings.lyrics_apple_sync_preference}
          onChange={choice => change({ lyrics_apple_sync_preference: choice as Settings["lyrics_apple_sync_preference"] })}>
          <option value="off">Off</option>
          <option value="community">Prefer Community</option>
          <option value="apple">Prefer Apple</option>
        </Dropdown>
      </SettingRow>,
      <SettingRow key="ttml-library" label="Browse TTML Database" help="Open your saved lyrics." keywords="local lyrics download remove">
        {submenuButton("library", "Browse")}
      </SettingRow>,
    ]],
    ["Sources", "Refresh and cache", RefreshCw, [
      <SettingRow key="lyrics_cache_button" label="Lyrics View Cache Button" help="Choose what the refresh button does in the lyrics toolbar."
        keywords="cache-action refresh clear reload">
        <div className="settings-actions">
          <Dropdown className="settings-select" aria-label="Lyrics cache button action" value={settings.lyrics_cache_action}
            onChange={choice => change({ lyrics_cache_action: choice as Settings["lyrics_cache_action"] })}>
            <option value="song">Clear current song</option><option value="reload">Reload current song</option><option value="all">Clear Lyssna cache</option>
          </Dropdown>
          <Toggle label="Show lyrics cache button" checked={settings.lyrics_cache_button}
            onChange={(lyrics_cache_button) => change({ lyrics_cache_button })} />
        </div>
      </SettingRow>,
      <SettingRow key="lyrics-cache" label="Cache Actions" help="Clear Cache also resets per-song source choices. Saved imports are kept." keywords="storage cache clear refresh">
        <div className="settings-actions">
          <button type="button" className="pill outline" disabled={!trackId} onClick={() => {
            refreshLyrics(track, "song");
            report("Cleared the current song’s cache.", "success");
          }}>Clear Current Song</button>
          <button type="button" className="pill outline" onClick={() => {
            refreshLyrics(track, "all");
            report("Lyric cache and per-song source choices cleared.", "success");
          }}>Clear Cache</button>
        </div>
      </SettingRow>,
    ]],
    ["Sources", "Source priority", ListOrdered, [
      matchesSetting(query, "Manage sources order priority availability Allow AI Syncs", sourceSearch) &&
        <SourcesManager key="sources" settings={settings} change={change} />,
    ]],
    ["Tools", "Creator and recording", PenLine, [
      flag("ttml_creator", "TTML Creator", "Add an editor button beside fullscreen in the playbar to write and time lyrics for the playing song.",
        "ttml creator maker editor sync timing word by word karaoke amll make lyrics"),
      (settings.ttml_creator || searching) && <SettingRow key="auto_record" label="Auto Record"
        help="Record while sharing Spotify audio on this computer. Crossfade and AutoMix turn off temporarily during capture. Playlists repeat until all songs reach 100% V4, then pause. Enable Skip if V4 is 100% in the meter to jump to gaps. Prompt asks to share at startup. Switching devices stops recording."
        keywords="automatic recording capture audio spectrogram startup skip missing repeat playlist pause"
        unavailable={settings.ttml_creator ? undefined : "Turn on TTML Creator first."}>
        <Dropdown className="settings-select" aria-label="Auto Record" disabled={!settings.ttml_creator}
          value={!settings.auto_record ? "off" : settings.auto_record_prompt ? "prompt" : "on"}
          onChange={value => change({ auto_record: value !== "off", auto_record_prompt: value === "prompt" })}>
          <option value="off">Off</option>
          <option value="on">On</option>
          <option value="prompt">Prompt</option>
        </Dropdown>
      </SettingRow>,
      (settings.ttml_creator || searching) && flag("recording_retry_missing", "Auto-retry missing audio",
        "Retry missing audio up to three times per gap with more lead-in after a failed match, even in Reviewer mode or on Repeat One.",
        "recording retry automatic repair skip missing dropout V4", settings.ttml_creator ? undefined : "Turn on TTML Creator first."),
      (settings.ttml_creator || searching) && (!!outputs.length || !!settings.recording_output) &&
        <SettingRow key="recording_output" label="Recording output"
          help="Choose the default output for recording at 100% Spotify volume. You can change it each time you share."
          keywords="audio speakers headphones device capture volume" unavailable={settings.ttml_creator ? undefined : "Turn on TTML Creator first."}>
          <Dropdown className="settings-select" aria-label="Recording output" disabled={!settings.ttml_creator}
            value={settings.recording_output} onChange={recording_output => change({ recording_output })}>
            <option value="">Current Spotify output</option>
            {settings.recording_output && !outputs.some(device => device.id === settings.recording_output) &&
              <option value={settings.recording_output} disabled>Device unavailable</option>}
            {outputs.map(device => <option key={device.id} value={device.id}>
              {device.description}{device.interface ? " (" + device.interface + ")" : ""}
            </option>)}
          </Dropdown>
        </SettingRow>,
      (settings.ttml_creator || searching) && !usesMeasuredSpotifyVolume(view) &&
        <SettingRow key="saved_audio_gain_db" label="Saved audio gain"
          help="Raise saved Spotify recordings above 50% volume to match Spotify playback."
          keywords="recording playback volume loudness boost gain decibels"
          unavailable={settings.ttml_creator ? undefined : "Turn on TTML Creator first."}>
          <SettingsRange label="Saved audio gain" value={settings.saved_audio_gain_db} min={0} max={maxSavedAudioGainDb}
            step={0.5} unit=" dB" signed disabled={!settings.ttml_creator} canReset={settings.saved_audio_gain_db !== 0}
            onChange={(saved_audio_gain_db) => change({ saved_audio_gain_db })}
            onReset={() => change({ saved_audio_gain_db: 0 })} />
        </SettingRow>,
    ]],
    ["Tools", "Storage", HardDrive, [
      <SettingRow key="manage-storage" label="Manage Stored Data" help="Manage recordings and cached animated cover art."
        keywords="clear cache storage disk audio cover art delete export spectral waveform playlist recording progress">
        {submenuButton("storage", "Manage")}
      </SettingRow>,
    ]],
    ["Tools", "Diagnostics", Activity, [
      <SettingRow key="diagnostic-log" label="Diagnostic logging" help="Record recent activity to help troubleshoot issues."
        keywords="export log debugging support">
        <div className="settings-actions">
          <button type="button" className="pill outline" disabled={exportingLog} onClick={() => void exportLog()}>Export log</button>
          <Toggle label="Diagnostic logging" checked={diagnosticLogging} onChange={(diagnostic_logging) => change({ diagnostic_logging })} />
        </div>
      </SettingRow>,
    ]],
    ["Advanced", "Backups", Archive, [
      <SettingRow key="settings-transfer" label="Import and export settings" help="Transfer Lyssna preferences, animator presets, per-song offsets and imported TTML." keywords="backup restore transfer">
        <div className="settings-actions">
          <input ref={transferInput} hidden type="file" accept=".json" aria-label="Import settings file" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void transfer(file);
          }} />
          <button type="button" className="pill outline" disabled={transferring} onClick={() => transferInput.current?.click()}>Import</button>
          <button type="button" className="pill outline" disabled={transferring} onClick={() => void transfer()}>Export</button>
        </div>
      </SettingRow>,
    ]],
    ["Advanced", "Preferences", Settings2, [
      flag("connection_status", "Connection status", "Show Lyssna API ping in Spotify's top bar. Click it to check services and copy diagnostics.", "network health latency status ping"),
      flag("settings_remember_place", "Remember settings location", "Reopen Settings on the tab and at the place it was closed.", "tab location remember reopen"),
      flag("fullscreen_remember_state", "Remember fullscreen state", "Restore your last fullscreen mode. Display fullscreen may need a click in the lyrics after Spotify reopens.", "remember fullscreen full screen restore reopen cinema"),
      flag("fullscreen_f_shortcut", "Press F for fullscreen", "Press F in Spotify to open or toggle fullscreen lyrics.", "fullscreen full screen keyboard shortcut"),
      flag("settings_allow_hiding", "Allow hiding settings", "Hide settings you never change. Restore them from Hidden settings."),
      (settings.settings_allow_hiding || searching) && flag("settings_hide_buttons", "Show hide buttons", "Put a hide button beside each setting's name.",
        "hide hidden settings buttons eye", settings.settings_allow_hiding ? undefined : "Turn on Allow hiding settings first."),
    ], true],
    ["Advanced", "Settings and build information", Hammer, [
      settings.settings_allow_hiding && <SettingRow key="manage-hidden" label="Manage Hidden Settings" help="Restore settings hidden from the main window.">
        {submenuButton("hidden", "Manage")}
      </SettingRow>,
      <SettingRow key="credits" label={submenus.credits} keywords="Inter Metropolis Adobe Blank Kawarp Lucide about credits licenses">
        {submenuButton("credits", "View")}
      </SettingRow>,
      searching && <SettingRow key="channel" label="Build Channels" help={`${activeBuild}${version ? ` · v${version}` : ""}`}
        keywords="current build version canary stable beta access key private test release hidden build channel">
        <button type="button" className="pill outline" aria-haspopup="dialog" aria-expanded={showChannels} aria-controls={channelsId}
          onClick={openChannels}>Manage</button>
      </SettingRow>,
    ]],
    ["Advanced", "Reset", RotateCcw, [
      <SettingRow key="reset" label="Reset Lyssna Lyrics" help="Restore default settings or delete local Lyssna data."
        keywords="factory reset restore defaults clear delete">
        <button type="button" className="pill outline" aria-haspopup="dialog" disabled={transferring} onClick={openReset}>Reset</button>
      </SettingRow>,
    ]],
  ];
  const visibleSections: Section[] = [];
  const restoring = submenu === "hidden";
  const hiddenRows = new Map<string, ReactElement<ComponentProps<typeof SettingRow>>>();
  const unreadByCategory = new Map<Tab, string[]>();
  const badgeMenuFor = (category: Tab) => unreadByCategory.has(category) ? (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const trigger = event.currentTarget;
    const { left, bottom } = trigger.getBoundingClientRect();
    const hasPointer = event.clientX !== 0 || event.clientY !== 0;
    setBadgeMenu({ category, trigger, x: hasPointer ? event.clientX : left, y: hasPointer ? event.clientY : bottom });
  } : undefined;
  function addCategoryBadges(category: Tab, ids: readonly string[]) {
    const unread = ids.filter(id => badges.has(id));
    if (!unread.length) return;
    const current = unreadByCategory.get(category);
    if (current) current.push(...unread);
    else unreadByCategory.set(category, unread);
  }
  if (badges.size && profile?.id) addCategoryBadges("Account", ["cloud-settings", "submission-playlist", "submission-playlist-order", "submission-playlist-minor", "submission-playlist-schedule"]);
  if (badges.size && !creatorSections) {
    if (starryNight) addCategoryBadges("Spotify Tweaks", ["starryNightBottomBar"]);
    addCategoryBadges("Seasonal effects", ["seasonal"]);
    addCategoryBadges("Sources", sourceIds.map(id => `source:${id}`));
    addCategoryBadges("Spotify Tweaks", ["hideAccountMenuItem", "restoreOldShareMenu", performanceSettingsEntry, ...submenuBadgeIds(performanceSettingsEntry)]);
  }
  for (const section of sections) {
    const [category, , , rows, , menu] = section;
    const visible = !tuning && (submenu ? menu === submenu : searching || (!menu && category === tab));
    if (!rows.length || (!visible && !restoring && !badges.size)) continue;
    const canHide = category !== "Tools" && category !== "Advanced" && category !== "Shortcuts";
    const prepared: ReactNode[] = [];
    for (const row of rows) {
      if (!isValidElement(row) || row.type !== SettingRow || row.key === null) {
        if (visible) prepared.push(row);
        continue;
      }
      let setting = row as ReactElement<ComponentProps<typeof SettingRow>>;
      const id = String(row.key);
      if (badges.size) addCategoryBadges(category, [id, ...submenuBadgeIds(id)]);
      // Inactive tabs contribute badge counts, but need no controls or callbacks.
      if (!visible && !(restoring && hidden.has(id))) continue;
      if (!canHide || id === "seasonal-preview") {
        if (visible) prepared.push(cloneElement(setting, { settingId: id }));
        continue;
      }
      const effect = quickEffects.find(option => option.id === id);
      if (effect) {
        const pins = settings.pinned_lyric_effects;
        const pinned = pins.includes(id);
        const title = `${pinned ? "Unpin" : "Pin"} ${effect.label} ${pinned ? "from" : "to"} the lyrics toolbar`;
        setting = cloneElement(setting, {}, <>
          <button className="icon-button setting-pin" type="button" title={title}
            aria-label={`Pin ${effect.label} to the lyrics toolbar`} aria-pressed={pinned}
            onClick={() => change({ pinned_lyric_effects: pinned ? pins.filter((pin) => pin !== id) : [...pins, id] })}>
            <Pin size={14} />
          </button>
          {setting.props.children}
        </>);
      }
      if (restoring) hiddenRows.set(id, setting);
      else prepared.push(cloneElement(setting, { hideId: id, settingId: id }));
    }
    if (visible) {
      const copy: Section = [...section];
      copy[3] = prepared;
      visibleSections.push(copy);
    }
  }
  const hiddenSettings = !restoring ? [] : [...hidden].map((id) => {
    const row = hiddenRows.get(id) ?? <SettingRow key={id} label={id.replaceAll("_", " ")} />;
    const label = typeof row.props.label === "string" ? row.props.label : id;
    return cloneElement(row, { settingId: id, labelAction: <button type="button" className="pill outline setting-restore"
      aria-label={`Show ${label} in Settings`} onClick={() => change({ hidden_settings: settings.hidden_settings.filter((item) => item !== id) })}>Show</button> });
  });
  const menuBadges = badgeMenu && !submenu && !tuning ? unreadByCategory.get(badgeMenu.category) : undefined;
  const openedCategoryBadges = !searching && !submenu && !tuning ? unreadByCategory.get(tab) : undefined;
  useEffect(() => {
    if (openedCategoryBadges) startSettingsBadgeCountdown(openedCategoryBadges);
  }, [openedCategoryBadges]);
  const showBadgeMenu = !!menuBadges?.length;
  useLayoutEffect(() => {
    if (!badgeMenu) return;
    const menu = badgePopover.current;
    if (!menu || !showBadgeMenu) {
      setBadgeMenu(undefined);
      return;
    }
    if (!menu.matches(":popover-open")) menu.showPopover({ source: badgeMenu.trigger });
    menu.style.left = `${Math.max(8, Math.min(badgeMenu.x, view.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(badgeMenu.y, view.innerHeight - menu.offsetHeight - 8))}px`;
    menu.querySelector("button")?.focus({ preventScroll: true });
  }, [badgeMenu, showBadgeMenu, view]);

  function closeBadgeMenu() {
    badgePopover.current?.hidePopover();
    badgeMenu?.trigger.focus({ preventScroll: true });
    setBadgeMenu(undefined);
  }

  const backdropClass = `modal-backdrop lyrics-settings-backdrop${settings.liquid_glass ? " liquid-glass" : ""}${settings.reduce_motion ? " reduce-motion" : ""}${tuning ? " lyssna-animator-backdrop" : ""}`;
  const content = <div className={backdropClass} style={fonts}
    {...dismissOnBackdrop(close)}>
    {!tuning && view === window && view.document.querySelector(".body-drag-top") &&
      <div className="lyssna-settings-window-grab" aria-hidden="true" />}
    {tuning ? <AnimatorPanel view={view} animator={settings.lyrics_animator} onChange={(lyrics_animator) => change({ lyrics_animator })}
      onBack={() => setTuning(false)} onClose={close} /> : <section className={`lyrics-settings plugin-settings${submenu ? " plugin-settings-submenu" : ""}`}>
      <header className="lyrics-settings-head">
        {submenu && <button type="button" ref={backButton} className="pill outline settings-submenu-back" onClick={back}>
          <ChevronLeft size={16} />Back
        </button>}
        <h2 id={titleId}>{submenu ? submenus[submenu] : <><Settings2 size={20} />{creatorSections ? "TTML Creator settings" : "Lyssna Lyrics settings"}</>}</h2>
        {!submenu && <div className="lyrics-settings-head-actions">
          {tab === "Controls" && controlsAction}
          {!creatorSections && <button id={tabId("Seasonal effects")} type="button" className="lyrics-settings-seasonal"
            title="Seasonal effects" aria-label={unreadByCategory.has("Seasonal effects") ? "Seasonal effects, unread settings" : "Seasonal effects"}
            data-unread-settings={unreadByCategory.has("Seasonal effects") || undefined}
            onContextMenu={badgeMenuFor("Seasonal effects")}
            aria-pressed={tab === "Seasonal effects" && !searching} aria-controls={contentId}
            onClick={() => { dismissSettingsBadges(["seasonal"]); select("Seasonal effects"); }}>
            <SeasonalIcon size={18} aria-hidden="true" />
          </button>}
          <button id={tabId("Account")} type="button" className="lyrics-settings-account"
            data-unread-settings={unreadByCategory.has("Account") || undefined}
            onContextMenu={badgeMenuFor("Account")}
            aria-label={profile ? `Account settings for ${profile.username}` : account.signedIn ? "Account settings" : "Sign in to Lyssna"}
            aria-pressed={tab === "Account" && !searching} aria-controls={contentId}
            onClick={() => select("Account", !account.signedIn && options.lyssnaSignIn === true)}>
            {avatar && avatar !== failedAvatar ? <img src={avatar} alt="" onError={() => setFailedAvatar(avatar)} />
              : <UserRound size={16} aria-hidden="true" />}
            <span>{profile?.username ?? (account.signedIn ? "Account" : "Sign in")}</span>
          </button>
          <label className="lyrics-settings-search"><Search size={15} /><input aria-label="Search settings" placeholder="Search settings…" value={query}
            onChange={(event) => { setQuery(event.target.value); scroll.current?.scrollTo({ top: 0 }); }} /></label>
        </div>}
        <button type="button" className="icon-button" aria-label="Close settings" onClick={close}><X size={18} /></button>
      </header>
      {!submenu && <div className="lyrics-settings-tabs" role="tablist" aria-label="Settings categories">
        <span className="lyrics-settings-marker" aria-hidden="true" style={marker && !searching && !headerSelected
          ? { opacity: 1, transform: `translateX(${marker.left}px)`, width: marker.width } : { opacity: 0 }} />
        {tabs.map(([label, Icon], index) => <button type="button" key={label} ref={(element) => { tabButtons.current[index] = element; }}
          role="tab" aria-selected={tab === label && !searching} className={tab === label && !searching ? "active" : ""}
          aria-label={unreadByCategory.has(label) ? `${label}, unread settings` : undefined}
          aria-haspopup={unreadByCategory.has(label) ? "menu" : undefined}
          data-unread-settings={unreadByCategory.has(label) || undefined}
          id={tabId(label)} aria-controls={contentId}
          tabIndex={(!searching && tab === label) || ((searching || headerSelected) && index === 0) ? 0 : -1}
          onContextMenu={badgeMenuFor(label)}
          onClick={() => select(label)} onKeyDown={(event) => {
            let next: number;
            if (event.key === "Home") next = 0;
            else if (event.key === "End") next = tabs.length - 1;
            else if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
            else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
            else return;
            event.preventDefault();
            select(tabs[next][0]);
            tabButtons.current[next]?.focus();
          }}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </div>}
      {showBadgeMenu && <div ref={badgePopover} className="lyssna-quick-popover lyssna-quick-source-list" popover="auto"
        role="menu" aria-label={`${badgeMenu?.category} settings actions`}
        onToggle={(event) => {
          if (event.newState === "closed" && !event.currentTarget.matches(":popover-open")) setBadgeMenu(undefined);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setBadgeMenu(undefined);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closeBadgeMenu();
        }}>
        <button type="button" className="lyssna-quick-choice" role="menuitem" onClick={() => {
          closeBadgeMenu();
          if (menuBadges) dismissSettingsBadges(menuBadges);
        }}>Mark as seen</button>
      </div>}
      <UnreadSettings.Provider value={badges}><SettingsScrollArea scroll={scroll} label="Scroll settings" contentKey={`${submenu ?? tab}:${query}`} onScroll={(event) => {
        const top = event.currentTarget.scrollTop;
        if (submenu) submenuScroll.current = top;
        else if (!searching) mainScroll.current = top;
        if (rememberPlace && (submenu || !searching)) {
          writePlace({ tab, scroll: mainScroll.current, submenu, submenuScroll: submenu ? top : undefined });
        }
      }}>
        {submenu === "library" && <LyricsLibrary notice={report} />}
        {submenu === "storage" && <StoredDataSettings host={host} notice={report} reduceMotion={settings.reduce_motion} removeRecording={removeRecording}
          playlistProgress={settings.playlist_recording_progress} setPlaylistProgress={playlist_recording_progress => change({ playlist_recording_progress })} />}
        {submenu === "performance" && <PerformanceSettings />}
        {submenu === "hidden" && (hiddenSettings.length ? <div className="lyrics-settings-group">{hiddenSettings}</div>
          : <p className="settings-submenu-empty">No hidden settings.</p>)}
        {submenu === "credits" && <div className="lyrics-settings-group">
          <SettingRow label="Inter" help="Lyrics typeface by the Inter Project Authors. SIL Open Font License." />
          <SettingRow label="Metropolis" help="Interface typeface by Chris Simpson. Unlicense." />
          <SettingRow label="Adobe Blank 2" help="Detects missing characters in custom lyric fonts. SIL Open Font License." />
          <SettingRow label="Kawarp" help="Artwork ambience by Better Lyrics. MIT." />
          <SettingRow label="Lucide" help="Interface icons by the Lucide contributors. ISC and MIT." />
        </div>}
        {(!submenu || submenu === "automation") && <HiddenSettings.Provider value={hiding}><SettingsQuery.Provider value={query}>
          <div id={contentId} className={`lyrics-settings-content${tab === "Controls" && !searching ? " ttml-controls-grid" : ""}`}
            data-searching={searching || undefined}
            role={searching ? "region" : "tabpanel"}
            aria-label={searching ? "Search results" : undefined} aria-labelledby={searching ? undefined : tabId(tab)}>
            {searching && <SettingsSection category="Settings" title="Account" icon={UserRound}>
                <SettingRow label="Lyssna account" keywords="cloud sync settings preferences devices profile sign in login sign out reviewer moderator admin staff access submissions playlist cover order sort refresh minor contributions">
                <button type="button" className="pill outline" onClick={() => select("Account")}>Open account</button>
              </SettingRow>
            </SettingsSection>}
            {!searching && tab === "Account" &&
              <AccountSettings ready={options.lyssnaSignIn === true} host={host} track={track} playlistNotice={playlistNotice}
                consumeSignInRequest={signInRequested ? consumeSignInRequest : undefined} {...account} />}
            {visibleSections.map(([key, title, icon, rows, columns, , detail]) => (
              <SettingsSection key={`${key}-${title}`} category={key} title={title} icon={icon} columns={columns} detail={detail}>{rows}</SettingsSection>
            ))}
            {!creatorSections && (searching || tab === "Spotify Tweaks") && <EnhancementsSection notice={report} starryNight={starryNight}
              managePerformance={submenuButton("performance", "Manage")} />}
            <p className="lyrics-settings-empty">No settings match.</p>
          </div>
        </SettingsQuery.Provider></HiddenSettings.Provider>}
      </SettingsScrollArea></UnreadSettings.Provider>
      {notice && <FeedbackNotice className={notice === fading ? "settings-feedback fading" : "settings-feedback"} tone={notice.tone} onDismiss={() => setNotice(undefined)}>
        {notice.message}
      </FeedbackNotice>}
      {!submenu && <footer className="lyrics-settings-footer">
        <SupportLinks />
        <button type="button" id="lyssna-open-builds" ref={channelsTrigger} className="settings-footer-action settings-build-trigger"
          aria-haspopup="dialog" aria-expanded={showChannels} aria-controls={channelsId}
          aria-label={`Build Channels, ${activeBuild}${version ? ` v${version}` : ""}`}
          title={`Build Channels · ${activeBuild}${version ? ` · v${version}` : ""}`} onClick={openChannels}>
          <span>{activeBuild}{version ? ` · v${version}` : ""}</span><ChevronUp size={13} aria-hidden="true" />
        </button>
      </footer>}
      <div ref={channelsPopover} id={channelsId} className="lyrics-settings lyssna-build-channels"
        popover="auto" role="dialog" aria-label="Build Channels"
        onToggle={event => {
          if (event.currentTarget.matches(":popover-open")) {
            event.currentTarget.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
          } else setShowChannels(false);
        }}>
        <SettingsScrollArea scroll={channelScroll} label="Scroll build channels">
          <div className="lyrics-settings-group">
            {(Object.keys(options.channels) as Channel[]).map((channel) => {
              const current = channel === options.channel && !clearHiddenBuild;
              const buildVersion = options.channels[channel];
              return <SettingRow key={channel} label={channelLabels[channel]}
                help={buildVersion ? <span title={`v${buildVersion}`}>v{buildVersion}</span> : "No build published."}>
                <div className="build-channel-actions">
                  <button type="button" className="pill outline build-channel-switch" disabled={switching || current || !buildVersion}
                    onClick={() => void runBuildAction(() => options.selectChannel(channel), setChannelError)}>
                    {current ? "Current" : clearHiddenBuild ? "Switch and reload" : "Switch"}
                  </button>
                </div>
              </SettingRow>;
            })}
            {selectHiddenBuild && savedBuilds.map(build => {
              const selected = build.key === activeHiddenKey;
              const current = selected && !!options.hiddenVersion;
              const ending = build.key.slice(-4);
              const name = build.version ? `v${build.version}` : "Hidden build";
              return <SettingRow key={build.key} label={<span title={name}>{name}</span>}
                help={`${selected && !current ? "Unavailable · " : ""}Key ending in ${ending}`}>
                <div className="build-channel-actions">
                  <button type="button" className="pill outline build-channel-remove" disabled={switching} title="Remove saved build"
                    aria-label={`Remove hidden build ending in ${ending}`} onClick={() => removeHiddenBuild(build.key)}>
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                  <button type="button" className="pill outline build-channel-switch" disabled={switching || current}
                    aria-label={current ? "Current hidden build" : `Switch to hidden build ending in ${ending}`}
                    onClick={() => void runBuildAction(() => selectHiddenBuild(build.key), setBuildError)}>
                    {current ? "Current" : selected ? "Retry" : "Switch"}
                  </button>
                </div>
              </SettingRow>;
            })}
          </div>
          {selectHiddenBuild && showChannels && (
            <form className="lyssna-build-key-form" aria-label="Add hidden build key" onSubmit={(event) => {
              event.preventDefault();
              addHiddenBuild();
            }}>
              <input type="password" autoComplete="off" aria-label="Hidden build key" placeholder="Paste hidden build key"
                value={buildKey} disabled={switching} maxLength={64} onChange={(event) => {
                  setBuildKey(event.target.value);
                  setBuildError("");
                }} />
              <div className="build-key-actions">
                {clearHiddenBuild && !savedBuilds.some(build => build.key === activeHiddenKey) &&
                  <button type="button" className="pill outline build-channel-remove" disabled={switching}
                    title="Remove active build key" aria-label="Remove active build key"
                    onClick={() => void runBuildAction(clearHiddenBuild, setBuildError)}><Trash2 size={15} aria-hidden="true" /></button>}
                <button type="submit" className="pill outline" disabled={switching || !buildKey.trim()}>Apply and reload</button>
              </div>
            </form>
          )}
          {buildError && <FeedbackNotice tone="error">{buildError}</FeedbackNotice>}
          {channelError && <FeedbackNotice tone="error">{channelError}</FeedbackNotice>}
        </SettingsScrollArea>
      </div>
    </section>}
  </div>;
  return tuning ? content : <dialog ref={modal} className="lyssna-settings-dialog" aria-labelledby={titleId}
    onCancel={(event) => {
      event.preventDefault();
      if (channelsPopover.current?.matches(":popover-open")) setShowChannels(false);
      else if (submenu) back();
      else close();
    }}>{content}
    <dialog ref={resetDialog} style={fonts} className={`dialog load-ttml settings-reset-dialog${settings.liquid_glass ? " liquid-glass" : ""}`}
      aria-labelledby={resetTitle} aria-describedby={resetDescription}
      onCancel={(event) => {
        event.stopPropagation();
        if (resetQueued) event.preventDefault();
      }} onKeyDown={(event) => event.stopPropagation()}>
      <header className="load-ttml-head"><h2 id={resetTitle}>Reset Lyssna Lyrics?</h2></header>
      <div className="load-ttml-body">
        <div className="settings-reset-copy" id={resetDescription}>
          <p>Spotify will reload. This cannot be undone.</p>
          <p><strong>Reset all settings</strong> restores defaults for preferences, Spotify Tweaks, and song offsets.</p>
          <p><strong>Reset all Lyssna data</strong> also deletes local lyrics, drafts, saved presets, recordings, and caches, and signs you out of Lyssna on this device.</p>
        </div>
        {resetError && <FeedbackNotice tone="error">Could not start the reset. Try again.</FeedbackNotice>}
        <div className="load-ttml-actions settings-reset-actions">
          <button ref={cancelReset} type="button" disabled={resetQueued} onClick={() => resetDialog.current?.close()}>Cancel</button>
          <button type="button" disabled={resetQueued} onClick={() => reset("settings")}>Reset all settings</button>
          <button type="button" disabled={resetQueued} onClick={() => reset("data")}>Reset all Lyssna data</button>
        </div>
      </div>
    </dialog>
  </dialog>;
}

type CanvasFrameControl = {
  video: HTMLVideoElement | null; heldFrame?: number;
  hold(seconds: number): void; release(): void;
};

function CanvasFrameSlider({ control }: { control?: CanvasFrameControl }) {
  const video = control?.video;
  const heldFrame = control?.heldFrame;
  const [timeline, setTimeline] = useState<{ video: HTMLVideoElement; max: number; seconds: number }>();
  useEffect(() => {
    if (!video) return;
    const sync = () => {
      const max = Number.isFinite(video.duration) ? Math.max(0, Math.ceil(video.duration * 100) - 1) : 0;
      setTimeline({ video, max, seconds: video.currentTime });
    };
    const events = ["loadedmetadata", "durationchange", "timeupdate", "emptied"];
    for (const event of events) video.addEventListener(event, sync);
    sync();
    return () => { for (const event of events) video.removeEventListener(event, sync); };
  }, [video]);
  const current = timeline && timeline.video === video ? timeline : undefined;
  const max = current?.max ?? 0;
  const value = Math.min(max, Math.round((heldFrame ?? current?.seconds ?? 0) * 100));
  return <SettingRow label="Canvas frame" help="Pick a frame to freeze. Reset resumes Canvas playback."
    unavailable={max ? undefined : "Open lyrics with an active Canvas."}>
    <SettingsRange label="Canvas frame" value={value / 100} min={0} max={(max || 1) / 100} step={0.01} unit=" s"
      disabled={!max} canReset={heldFrame !== undefined} onChange={(seconds) => control?.hold(seconds)}
      onReset={() => control?.release()} />
  </SettingRow>;
}
