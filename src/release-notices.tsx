import { focusWithoutScroll } from "./focus";
import { preventDefault, stopPropagation } from "./listen";
import { readLocal, writeLocal } from "./local-storage";
import { motionPreference } from "./motion-preference";
import { hasTermsDecision, saveTermsDecision } from "./terms-decision";
import { previewNewYear } from "./new-year";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowUpRight, MicVocal, TriangleAlert, X } from "lucide-react";
import type { Host, Root } from "./host";
import type { BuildOptions } from "./build-options";
import { applySpotifyTweaksPreset, setSetting } from "./enhancements/config";
import { legacyPreferencesMigrated } from "./settings";
import { SupportLinks } from "./support-links";
import { noticeSurface } from "./notice-surface";
import type { LyssnaNotifications } from "./lyssna-notifications";
import { dismissSpicyPullNotice, spicyRequestUrl, watchSpicyPullNotice } from "./spicy-pull-notice";
import { lastPublicBuildKey } from "./settings-badges";

const guide = "https://lyssna.org/guides";
const canaryNotesUrl = "https://ipixelgalaxy.com/lyssna-plugin/rewrite/v1.0/patch-notes.md";
const lastCanaryBuildKey = "lyssna-lyrics.v1.last-canary-build";
const tweaksSetupKey = "lyssna-lyrics.v1.spotify-tweaks-setup";
const integrationEvent = "lyssna-lyrics:integration-state";
const checkInterval = 5 * 60_000;
const canaryCheckInterval = 2 * 60_000;
const ease = "cubic-bezier(0.23, 1, 0.32, 1)";
const openExternal = (url: string) => window.open(url, "_blank", "noopener,noreferrer");

function compareVersions(a: string, b: string) {
  const [aCore, ...aSuffix] = a.split("-");
  const [bCore, ...bSuffix] = b.split("-");
  const before = aCore.split(".").map(Number);
  const after = bCore.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    if (before[index] !== after[index]) return before[index] - after[index];
  }
  if (!aSuffix.length || !bSuffix.length) return bSuffix.length - aSuffix.length;
  return aSuffix.join("-").localeCompare(bSuffix.join("-"), "en", { numeric: true });
}

type PatchNotesMode = "range" | "canary" | "release";
type UpdateNotice = { kind: "toast" } | { kind: "details"; origin?: DOMRect };

// Port of the Legacy patch notes parser by iPixelGalaxy.
function getPatchNotes(markdown: string, from: string, to: string, mode: PatchNotesMode) {
  const releases: { version: string; notes: string[] }[] = [];
  let release: (typeof releases)[number] | undefined;
  let current: string[] = [];
  const finishNote = () => {
    if (current.length) release?.notes.push(current.join(" "));
    current = [];
  };
  for (const line of markdown.replace(/\r/g, "").split("\n")) {
    const heading = /^##\s+v?(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)\s*$/i.exec(line);
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
    if (heading) {
      finishNote();
      release = { version: heading[1], notes: [] };
      releases.push(release);
    }
    else if (bullet) { finishNote(); current = [bullet[1].trim()]; }
    else if (current.length && line.trim() && !line.startsWith("#")) current.push(line.trim());
  }
  finishNote();
  if (mode === "release") return releases.filter(release => release.version === to && release.notes.length);
  if (mode === "canary") {
    const latest = releases.findIndex(release => release.version === to);
    if (latest < 0 || from === to) return [];
    const previous = releases.findIndex(release => release.version === from);
    // Canary versions contain commit hashes. The history is newest first.
    return releases.slice(latest, previous > latest ? previous : latest + 1).filter(release => release.notes.length);
  }
  return releases.filter(release => release.notes.length && compareVersions(release.version, from) > 0 && compareVersions(release.version, to) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

function inlineMarkdown(text: string) {
  const tokens: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    if (index > cursor) tokens.push(text.slice(cursor, index));
    if (match[2]) tokens.push(<a key={index} href={match[2]} target="_blank" rel="noopener noreferrer">{match[1]}</a>);
    else if (match[3]) tokens.push(<strong key={index}>{match[3]}</strong>);
    else tokens.push(<code key={index}>{match[4]}</code>);
    cursor = index + match[0].length;
  }
  if (cursor < text.length) tokens.push(text.slice(cursor));
  return tokens;
}

function PatchNotes({ url, from, to, mode }: { url: string; from: string; to: string; mode: PatchNotesMode }) {
  const [notes, setNotes] = useState<ReturnType<typeof getPatchNotes>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) })
      .then((response) => {
        if (!response.ok) throw new Error("Couldn’t load patch notes.");
        return response.text();
      })
      .then((markdown) => {
        if (!controller.signal.aborted) setNotes(getPatchNotes(markdown, from, to, mode));
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [url, from, to, mode, attempt]);
  return <section className="release-notes" aria-label="Patch notes" aria-live="polite">
    <h3>What changed</h3>
    {failed ? <p>Couldn’t load patch notes. <button type="button" className="release-text-button" onClick={() => {
      setFailed(false);
      setAttempt((value) => value + 1);
    }}>Retry</button></p>
      : !notes ? <p>Loading patch notes…</p>
      : !notes.length ? <p>No patch notes are available for this update.</p>
      : mode === "canary" ? notes.map(({ version, notes }) => <div className="release-note-group" key={version}>
        <h4>v{version}</h4>
        <ul>{notes.map((text, index) => <li key={index}>{inlineMarkdown(text)}</li>)}</ul>
      </div>) : <ul>{notes.flatMap(({ version, notes }) => notes.map((text, index) =>
        <li key={`${version}-${index}`}>{inlineMarkdown(text)}</li>))}</ul>}
  </section>;
}

type Action = { label: string; run(): void };
type DialogOptions = {
  title: string;
  className?: string;
  content: ReactNode[];
  primary: Action;
  secondary: string;
  secondaryAction?(): void;
  hideLinks?: boolean;
  focusHeading?: boolean;
  origin?: DOMRect;
  dismiss?(): void;
};
type PreviewWindow = Window & { LyssnaLyrics?: Record<string, unknown> };

function ReleaseDialog({ title, className, content, primary, secondary, secondaryAction, hideLinks, focusHeading, origin, dismiss, close }: DialogOptions & { close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const primaryButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const startedOutside = useRef(false);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const morph = useRef<Animation>(undefined);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    focusWithoutScroll(focusHeading ? heading.current : primaryButton.current);
    if (origin && !motionPreference().matches) {
      const bounds = element.getBoundingClientRect();
      const x = origin.left + origin.width / 2 - bounds.left - bounds.width / 2;
      const y = origin.top + origin.height / 2 - bounds.top - bounds.height / 2;
      morph.current = element.animate([
        { transform: `translate(${x}px, ${y}px) scale(${origin.width / bounds.width})`, opacity: 0 },
        { opacity: 1, offset: 0.35 },
        { transform: "none", opacity: 1 },
      ], { duration: 420, easing: ease });
    }
    return () => {
      clearTimeout(closing.current);
      morph.current?.cancel();
      element.close();
    };
  }, [focusHeading, origin]);

  function leave(action?: () => void) {
    if (closing.current !== undefined) return;
    morph.current?.cancel();
    dialog.current?.classList.add("release-closing");
    closing.current = setTimeout(() => {
      close();
      action?.();
    }, 200);
  }
  function outside(event: React.PointerEvent<HTMLDialogElement> | React.MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  }
  const stagger = (index: number) => ({ "--release-step": index }) as CSSProperties;
  return <dialog ref={dialog} className={className ? `release-dialog ${className}` : "release-dialog"} aria-labelledby={titleId}
    onKeyDown={stopPropagation}
    onCancel={(event) => { preventDefault(event); leave(dismiss); }}
    onPointerDown={(event) => { startedOutside.current = outside(event); }}
    onClick={(event) => { if (startedOutside.current && outside(event)) leave(dismiss); }}>
    <header style={stagger(0)}>
      <p className="release-brand"><MicVocal size={16} aria-hidden="true" />Lyssna Lyrics</p>
      <h2 id={titleId} ref={heading} tabIndex={focusHeading ? -1 : undefined}>{title}</h2>
    </header>
    {content.map((node, index) => <div className="release-content" key={index} style={stagger(index + 1)}>{node}</div>)}
    <footer className="release-actions" style={stagger(content.length + 1)}>
      {!hideLinks && <SupportLinks />}
      <div className="release-actions-main">
        <button type="button" className="release-quiet" onClick={() => leave(secondaryAction ?? dismiss)}>{secondary}</button>
        <button ref={primaryButton} type="button" className="release-primary" onClick={() => leave(primary.run)}>{primary.label}</button>
      </div>
    </footer>
  </dialog>;
}

let releaseToast: HTMLElement | undefined;
const releaseToastListeners = new Set<(toast?: HTMLElement) => void>();

export function watchReleaseToast(listener: (toast?: HTMLElement) => void) {
  releaseToastListeners.add(listener);
  listener(releaseToast);
  return () => { releaseToastListeners.delete(listener); };
}

function reportReleaseToast(toast?: HTMLElement) {
  releaseToast = toast;
  releaseToastListeners.forEach(listener => listener(toast));
}

function ReleaseToast({ title, description, action, dismiss, warning }: {
  title: string; description: string; action: { label: string; run(origin?: DOMRect): void }; dismiss(): void; warning?: boolean;
}) {
  const toast = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = toast.current;
    const bar = document.querySelector(".Root__now-playing-bar") ?? document.querySelector('[data-testid="now-playing-bar"]');
    if (!element) return;
    const place = () => {
      const bounds = bar?.getBoundingClientRect();
      if (bounds && bounds.height > 0) {
        // Sidebar players such as Starry Night can start near the title bar.
        // Only reserve space for a bottom player with room above it.
        const bottom = bounds.bottom >= window.innerHeight - 24 && bounds.top >= element.offsetHeight + 24;
        const offset = bottom ? Math.max(0, window.innerHeight - bounds.top) : 12;
        element.style.setProperty("--release-playbar-offset", `${offset}px`);
      } else {
        element.style.removeProperty("--release-playbar-offset");
      }
      reportReleaseToast(element);
    };
    place();
    const observer = new ResizeObserver(place);
    if (bar) observer.observe(bar);
    observer.observe(element, { box: "border-box" });
    element.addEventListener("animationend", place);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      element.removeEventListener("animationend", place);
      window.removeEventListener("resize", place);
      if (releaseToast === element) reportReleaseToast();
    };
  }, []);
  return <aside className="release-toast" ref={toast} aria-label="Lyssna Lyrics notice">
    {warning && <TriangleAlert size={18} aria-hidden="true" />}
    <div className="release-toast-copy" role="status"><strong>{title}</strong><p>{description}</p></div>
    <button type="button" className="release-primary" onClick={() => action.run(toast.current?.getBoundingClientRect())}>{action.label}</button>
    <button type="button" className="release-toast-dismiss" aria-label="Dismiss notice" onClick={dismiss}><X size={14} /></button>
  </aside>;
}

function termsDialog(accept: () => void, decline?: () => void, dismiss?: () => void): DialogOptions {
  return {
    title: "Terms of Service and Privacy Policy",
    className: "release-terms",
    hideLinks: true,
    focusHeading: true,
    content: [
      <p>Review Lyssna’s <a href="https://lyssna.org/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and{" "}
        <a href="https://lyssna.org/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> before starting Lyssna Lyrics.</p>,
    ],
    primary: { label: "Accept", run: accept },
    secondary: "Decline",
    secondaryAction: decline,
    dismiss,
  };
}

export function startTermsConsent(host: Host, glass: boolean, accept: () => void) {
  const { mount, container } = noticeSurface();
  mount.toggleAttribute("data-liquid-glass", glass);
  document.body.append(mount);
  const root = host.mount(container);
  let disposed = false;
  const removeMenu = host.profileMenuItem("Lyssna Lyrics terms", open);
  const previewWindow = window as PreviewWindow;
  const previousShowTerms = previewWindow.LyssnaLyrics?.showTerms;
  previewWindow.LyssnaLyrics = { ...previewWindow.LyssnaLyrics, showTerms: open };

  function save(decision: "accepted" | "declined") {
    try { saveTermsDecision(decision); }
    catch { host.notifyError("Couldn’t save your Lyssna Lyrics terms choice for next time."); }
  }

  function showInactive() {
    if (disposed) return;
    root.render(<ReleaseToast title="Lyssna Lyrics is off"
      description="Accept the terms and privacy policy to start Lyssna Lyrics. You can reopen them from your Spotify profile menu."
      action={{ label: "Review terms", run: open }} dismiss={() => root.render(null)} />);
  }

  function open() {
    if (disposed) return;
    const confirm = () => {
      save("accepted");
      dispose();
      accept();
    };
    const decline = () => {
      save("declined");
      showInactive();
    };
    root.render(<ReleaseDialog {...termsDialog(confirm, decline, showInactive)} close={() => root.render(null)} />);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    const api = previewWindow.LyssnaLyrics;
    if (api?.showTerms === open) {
      if (previousShowTerms === undefined) delete api.showTerms;
      else api.showTerms = previousShowTerms;
    }
    removeMenu();
    root.unmount();
    mount.remove();
  }

  if (hasTermsDecision("declined")) showInactive();
  else open();
  return { open, dispose };
}

export function startReleaseNotices(host: Host, options: BuildOptions, notifications: LyssnaNotifications) {
  const installed = options.hiddenVersion ?? options.channels[options.channel];
  if (!installed) return () => {};
  const version = installed;
  const canary = options.channel === "canary" && !options.hiddenVersion;
  const interval = canary ? canaryCheckInterval : checkInterval;
  const publicTestChannel = options.channel !== "stable" && !options.hiddenVersion;
  const betaSeries = (build: string) => options.channel === "beta" && !options.hiddenVersion
    ? /^(\d+\.\d+\.\d+)-[a-f0-9]{7,40}$/i.exec(build)?.[1] : undefined;
  const patchNotes = canary ? canaryNotesUrl : options.patchNotesUrl;
  // Keep the in-app Markdown feed separate from the page opened in a browser.
  const historyUrl = publicTestChannel
    ? `https://github.com/LyssnaHQ/lyssna-lyrics/blob/master/.change_notes/${canary || betaSeries(version) ? "CANARY_PATCH_NOTES.md" : "PATCH_NOTES.md"}`
    : patchNotes;
  function notesFor(to: string): { url: string | undefined; mode: PatchNotesMode } {
    // Beta can skip many Canary builds. Show just the promoted entry.
    if (betaSeries(to) || (publicTestChannel && /^\d+\.\d+\.\d+$/.test(to)))
      return { url: canaryNotesUrl, mode: "release" };
    return { url: patchNotes, mode: canary ? "canary" : "range" };
  }
  // The channel manifest orders development builds with the same base
  // version. Commit hashes have no chronological order.
  function hasUpdate(next: string, current: string) {
    const series = betaSeries(next);
    if (canary || (series && series === betaSeries(current))) return next !== current;
    return compareVersions(next, current) > 0;
  }
  const controller = new AbortController();
  const previewWindow = window as PreviewWindow;
  const { mount, container } = noticeSurface();
  let root: Root | undefined;
  let noticeId = 0;
  let notice: "other" | UpdateNotice | undefined;
  let startupPending = !options.hiddenVersion;
  let pullRecipient: string | undefined;
  let visiblePull: string | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let loadingTimer: ReturnType<typeof setTimeout> | undefined;
  let stopLoading: (() => void) | undefined;

  function render(node: ReactNode, update?: UpdateNotice) {
    if (controller.signal.aborted) return;
    clearTimeout(toastTimer);
    if (!root) {
      document.body.append(mount);
      root = host.mount(container);
    }
    visiblePull = undefined;
    notice = node === null ? undefined : update ?? "other";
    mount.toggleAttribute("data-notice-visible", node !== null);
    root.render(node);
  }
  const close = () => {
    render(null);
    queueMicrotask(showSpicyPull);
  };
  const show = (dialog: DialogOptions, update?: UpdateNotice) => {
    const replace = update && notice !== "other" && notice?.kind === update.kind;
    render(<ReleaseDialog {...dialog} key={replace ? noticeId : ++noticeId} close={close} />, update);
  };
  function showSpicyPull() {
    const accountId = pullRecipient;
    if (!accountId || startupPending || notice || controller.signal.aborted) return;
    const dismiss = () => {
      dismissSpicyPullNotice(accountId);
      if (pullRecipient === accountId) pullRecipient = undefined;
    };
    const profile = `https://lyssna.org/u/${encodeURIComponent(accountId)}`;
    show({
      title: "Request copies of your Spicy Lyrics syncs",
      content: [
        <p>Some TTML syncs on your Lyssna profile were pulled at the request of Spicy Lyrics. Use the request form to prepare an email asking for copies of the TTML files you contributed there.</p>,
        <p>You can also use <strong>Download my data</strong> on <a href={profile} target="_blank" rel="noopener noreferrer">your Lyssna profile</a> to export your Lyssna data and TTML files.</p>,
      ],
      primary: { label: "Open request form", run: () => {
        if (pullRecipient !== accountId) return;
        dismiss();
        openExternal(spicyRequestUrl);
      } },
      secondary: "Dismiss",
      secondaryAction: dismiss,
      dismiss,
      hideLinks: true,
      focusHeading: true,
    });
    visiblePull = accountId;
  }
  const showFirstLoad = () => show({
    title: "Welcome to Lyssna Lyrics",
    content: [
      <p>Click the microphone in Spotify’s playbar to open your lyrics. Use the gear to customize the view and choose your lyric sources.</p>,
      <p className="release-small"><a className="release-guide" href={guide} target="_blank" rel="noopener noreferrer">
        Read the getting-started guide <ArrowUpRight size={14} aria-hidden="true" />
      </a></p>,
    ],
    primary: { label: "Get started", run() {} },
    secondary: "Close",
  });
  function showSpotifyTweaks(existing: boolean, choose: (keep: boolean) => void) {
    show({
      title: "Spotify Tweaks",
      content: [
        existing
          ? <p>Lyssna aims to improve your Spotify experience. The first version didn’t ask if you’d like Lyssna to clean up Spotify for you. Would you like Lyssna Lyrics to keep your Spotify Tweaks settings or disable them?</p>
          : <p>Lyssna Lyrics has built-in tools to clean up Spotify’s interface and improve how it works. Would you like to use Lyssna’s suggested defaults?</p>,
        <p className="release-small">You can change these settings later under Lyssna Settings → Spotify Tweaks. Enhance Spotify Performance stays on either way.</p>,
      ],
      hideLinks: true,
      primary: { label: existing ? "Keep settings" : "Yes", run: () => choose(true) },
      secondary: existing ? "Disable tweaks" : "No",
      secondaryAction: () => choose(false),
      dismiss: () => choose(existing),
    });
  }

  function showFirstRun() {
    if (!startupPending) showSpotifyTweaks(false, showFirstLoad);
  }

  function showUpdatedDialog(from: string, to: string, notesFrom = from) {
    const upgraded = from !== "0.0.0" && to !== "0.0.0" && hasUpdate(to, from);
    const { url, mode } = notesFor(to);
    show({
      title: `${upgraded ? "Updated" : "Changed"} to ${to}`,
      content: [
        <p>You were on <strong>{from}</strong>. You are now on <strong>{to}</strong>.</p>,
        ...(upgraded && url && notesFrom !== to ? [<PatchNotes url={url} from={notesFrom} to={to} mode={mode} />] : []),
      ],
      primary: historyUrl ? { label: "See all patch notes", run: () => openExternal(historyUrl) } : { label: "Got it", run() {} },
      secondary: "Close",
    });
  }

  function presentUpdate(to: string, apply: () => void, view: UpdateNotice = { kind: "toast" }) {
    const warn = () => {
      render(<ReleaseToast key={++noticeId} title={`Staying on ${version}`} warning
        description="Updating allows us to provide you with features and bug fixes that have never been seen before 👀"
        action={{ label: "Update", run: () => { close(); apply(); } }} dismiss={close} />);
      toastTimer = setTimeout(close, 9000);
    };
    if (view.kind === "toast") {
      const replace = notice !== "other" && notice?.kind === "toast";
      render(<ReleaseToast key={replace ? noticeId : ++noticeId} title={`Lyssna Lyrics ${to} is out`}
        description={`You’re on ${version}.`} dismiss={warn}
        action={{ label: "Details", run: (origin) => presentUpdate(to, apply, { kind: "details", origin }) }} />, view);
      return;
    }
    const { url, mode } = notesFor(to);
    show({
      title: `Version ${to} is out`,
      content: [
        <p>You’re on <strong>{version}</strong>. Updating reloads Spotify, which takes a few seconds.</p>,
        ...(url ? [<PatchNotes key={to} url={url} from={version} to={to} mode={mode} />] : []),
        ...(historyUrl && mode !== "release" ? [<p className="release-small">See what changed in the <a href={historyUrl} target="_blank" rel="noopener noreferrer">patch notes</a>.</p>] : []),
      ],
      primary: { label: "Update and reload", run: apply },
      secondary: "Not now",
      focusHeading: true,
      dismiss: warn,
      origin: view.origin,
    }, view);
  }

  const demoVersion = version.split("-")[0].split(".").map((part, index) => index === 2 ? Number(part) + 1 : part).join(".");
  const previews = {
    newYear: previewNewYear,
    showTerms() {
      if (!startupPending) show(termsDialog(() => {}));
    },
    showStartup() {
      clearTimeout(loadingTimer);
      stopLoading?.();
      stopLoading = options.showLoading?.();
      loadingTimer = setTimeout(() => { stopLoading?.(); stopLoading = undefined; }, 4000);
    },
    showFirstLoad,
    showFirstRun,
    showUpdateAvailable(to = demoVersion) {
      presentUpdate(to, () => showUpdatedDialog(version, to));
    },
    showUpdatedDialog(from = version, to = demoVersion) { showUpdatedDialog(from, to); },
  };
  function exposePreviews() {
    const api = previewWindow.LyssnaLyrics;
    if (api?.showStartup !== previews.showStartup) previewWindow.LyssnaLyrics = { ...api, ...previews };
  }
  // Legacy exposes its own console tools before reporting that it loaded.
  window.addEventListener(integrationEvent, exposePreviews);
  exposePreviews();

  if (!options.hiddenVersion) {
    const initialNotices = () => {
      const previous = readLocal(lastPublicBuildKey);
      const previousCanary = canary ? readLocal(lastCanaryBuildKey) : null;
      const existing = !!previous || legacyPreferencesMigrated();
      const finish = () => {
        startupPending = false;
        if (controller.signal.aborted) return;
        if (canary && previousCanary !== version) writeLocal(lastCanaryBuildKey, version);
        if (previous === version) return;
        writeLocal(lastPublicBuildKey, version);
        if (!previous) showFirstLoad();
        else if (/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(previous)) showUpdatedDialog(previous, version, previousCanary ?? previous);
      };
      if (readLocal(tweaksSetupKey)) {
        finish();
        return;
      }
      if (!existing) applySpotifyTweaksPreset(false);
      const choose = (keep: boolean) => {
        try {
          if (existing && keep) setSetting("enhanceSpotifyPerformance", true);
          else applySpotifyTweaksPreset(keep);
          writeLocal(tweaksSetupKey, keep ? "yes" : "no");
        } catch { host.notifyError("Couldn’t save Spotify Tweaks preferences."); }
        finish();
      };
      showSpotifyTweaks(existing, choose);
    };
    try { initialNotices(); } catch { startupPending = false; }

    let announced: string | null = null;
    const latestVersion = options.latestVersion;
    if (latestVersion) {
      const check = async () => {
        try {
          const latest = await latestVersion(controller.signal);
          if (!latest || startupPending || controller.signal.aborted) return;
          if (!hasUpdate(latest, version)) {
            if (announced && notice && notice !== "other") close();
            announced = null;
          } else if (latest !== announced && notice !== "other") {
            presentUpdate(latest, () => window.location.reload(), notice);
            announced = latest;
          }
        } catch { /* Keep the current build after an update check fails. */ }
        finally { if (!controller.signal.aborted) checkTimer = setTimeout(check, interval); }
      };
      checkTimer = setTimeout(check, notice ? interval : 1000);
    }
  }

  const stopSpicyPull = watchSpicyPullNotice(notifications, (accountId) => {
    pullRecipient = accountId;
    if (visiblePull && visiblePull !== accountId) close();
    showSpicyPull();
  });

  return () => {
    controller.abort();
    stopSpicyPull();
    clearTimeout(checkTimer);
    clearTimeout(toastTimer);
    clearTimeout(loadingTimer);
    stopLoading?.();
    window.removeEventListener(integrationEvent, exposePreviews);
    const api = previewWindow.LyssnaLyrics;
    if (api?.showStartup === previews.showStartup) {
      const remaining = { ...api };
      for (const [name, command] of Object.entries(previews)) {
        if (remaining[name] === command) delete remaining[name];
      }
      if (Object.keys(remaining).length) previewWindow.LyssnaLyrics = remaining;
      else delete previewWindow.LyssnaLyrics;
    }
    root?.unmount();
    mount.remove();
  };
}
