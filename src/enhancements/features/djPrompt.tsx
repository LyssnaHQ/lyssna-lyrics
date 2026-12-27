import { codePointCount } from "../../code-points";
import { focusWithoutScroll } from "../../focus";
import { cancelEvent, preventDefault, stopPropagation } from "../../listen";
import { dismissOnBackdrop } from "../../backdrop";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { logDiagnostic } from "../../diagnostics";
import { DJ_COVER } from "../../dj-interlude";
import { isDJPlaylist, maxDJPromptLength, validDJPrompt, type Host, type Root } from "../../host";
import { waitForPlayer } from "../../playback";
import { getSetting } from "../config";
import { createContextMenuItem } from "./contextMenu";
import { djVoiceAvailable, recognizeDJPrompt, type DJVoiceStage } from "./djVoice";

const djButton = "button:is([data-testid='dj-jump-button'], .Gf9V3C4X_WPPfvjwXujC, .lyssna-dj)";
const nowPlayingPanel = ".main-nowPlayingView-panel, aside.NowPlayingView, aside[aria-label='Now playing view' i], aside:has([data-testid='NPV_Panel_OpenDiv'])";
const sidebarControls = "a, button, input, textarea, select, [contenteditable], [role='button'], [role='menuitem']";
const promptIcon = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8l-3 2zM5 6h6M5 9h4"/></svg>';

type DJPromptTarget = { session: string } | { playlistUri: string };
type DJPromptInput = "text" | "voice";

function DJPrompt({ host, target, close, submit }: {
  host: Host; target: DJPromptTarget; close: () => void; submit(prompt: string, inputKind: DJPromptInput): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const voiceCapture = useRef<AbortController>(undefined);
  const title = useId();
  const help = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [voiceStage, setVoiceStage] = useState<DJVoiceStage>();
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [voiceSupported] = useState(djVoiceAvailable);
  const count = codePointCount(text.trim());
  const playlistUri = "playlistUri" in target ? target.playlistUri : undefined;
  const willStartDJ = playlistUri && !host.djPromptSession(playlistUri);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (!element.offsetWidth || !element.offsetHeight) {
      element.close();
      host.notifyError("Couldn’t open Ask DJ.");
      return;
    }
    focusWithoutScroll(input.current);
    return () => { voiceCapture.current?.abort(); element.close(); };
  }, [host]);

  function send(prompt: string, inputKind: DJPromptInput = "text") {
    const element = dialog.current;
    if (voiceCapture.current || !element?.open) return;
    if (!validDJPrompt(prompt)) {
      setError("Enter a request of 1 to 500 characters with no unsupported characters.");
      return;
    }
    element.close();
    submit(prompt, inputKind);
  }

  function stopListening() {
    const capture = voiceCapture.current;
    voiceCapture.current = undefined;
    capture?.abort();
    setVoiceStage(undefined);
    focusWithoutScroll(input.current);
  }

  async function listen() {
    if (!voiceSupported || voiceCapture.current) return;
    const capture = new AbortController();
    voiceCapture.current = capture;
    setError("");
    setVoiceLevel(0);
    setVoiceStage("permission");
    const setupTimer = window.setTimeout(() => {
      if (voiceCapture.current !== capture) return;
      stopListening();
      setError("On-device voice setup timed out. Try again or type your request.");
    }, 90_000);
    capture.signal.addEventListener("abort", () => window.clearTimeout(setupTimer), { once: true });
    try {
      const transcript = await recognizeDJPrompt(capture.signal, (stage) => {
        if (stage === "listening" || stage === "transcribing") window.clearTimeout(setupTimer);
        if (voiceCapture.current === capture) setVoiceStage(stage);
      }, (level) => { if (voiceCapture.current === capture) setVoiceLevel(level); });
      if (voiceCapture.current !== capture || capture.signal.aborted || !dialog.current?.open) return;
      voiceCapture.current = undefined;
      setVoiceStage(undefined);
      setText(transcript);
      send(transcript, "voice");
    } catch (reason) {
      if (voiceCapture.current !== capture || capture.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "Couldn’t start the microphone.");
    } finally {
      window.clearTimeout(setupTimer);
      if (voiceCapture.current === capture) stopListening();
    }
  }

  return <dialog ref={dialog} className="lyssna-dj-prompt" aria-labelledby={title} aria-describedby={help}
    onClose={() => { voiceCapture.current?.abort(); close(); }}
    onKeyDown={stopPropagation}
    {...dismissOnBackdrop(() => dialog.current?.close())}>
    <form onSubmit={(event) => { preventDefault(event); send(text); }}>
      <header>
        <img src={DJ_COVER} alt="" width={44} height={44} />
        <div>
          <h2 id={title}>Ask DJ</h2>
          <p id={help}>{willStartDJ ? "DJ plays its intro before your request." : "Tell DJ what you want to hear."}</p>
        </div>
      </header>
      <textarea ref={input} aria-label="DJ request" placeholder="Describe music, artists, or a mood"
        value={text} readOnly={!!voiceStage} onChange={(event) => setText(event.currentTarget.value)} />
      <p className="lyssna-dj-prompt-count" data-over-limit={count > maxDJPromptLength || undefined}>
        {count} / {maxDJPromptLength}
      </p>
      {voiceStage ? <p className="lyssna-dj-prompt-voice-status" role="status">
        {voiceStage === "permission" ? "Waiting for microphone access…" : voiceStage === "preparing"
          ? "Getting the microphone ready…" : voiceStage === "listening"
            ? "Listening… Pause when you’re done to send your request." : "Recognizing your request. First use downloads about 55 MB."}
      </p> : voiceSupported && <p className="lyssna-dj-prompt-voice-status">
        English voice requests are transcribed on this device, then sent to DJ as text.
      </p>}
      {voiceStage === "listening" && <meter className="lyssna-dj-voice-meter" min={0} max={1} value={voiceLevel}
        aria-label="Microphone input level" />}
      {error && <p className="lyssna-dj-prompt-error" role="alert">{error}</p>}
      <footer>
        {voiceSupported && (voiceStage ? <button className="lyssna-dj-microphone" type="button" onClick={stopListening}>
          <Square size={14} aria-hidden="true" /> Cancel voice
        </button> : <button className="lyssna-dj-microphone" type="button" onClick={() => void listen()}>
          <Mic size={16} aria-hidden="true" /> Ask DJ
        </button>)}
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" disabled={!!voiceStage || !count || count > maxDJPromptLength}>
          Send to DJ
        </button>
      </footer>
    </form>
  </dialog>;
}

export function startDJPromptController(host: Host) {
  let root: Root | undefined;
  let requestInFlight = false;

  async function request(target: DJPromptTarget, prompt: string, inputKind: DJPromptInput) {
    if (requestInFlight || !getSetting("djPrompting")) return;
    requestInFlight = true;
    let dispatchStarted = false;
    try {
      const playlistUri = "playlistUri" in target ? target.playlistUri : undefined;
      let session = "session" in target ? target.session : host.djPromptSession(playlistUri);
      const startingDJ = !!playlistUri && !session;
      if (startingDJ && playlistUri) {
        await host.playTrack(playlistUri);
        await waitForPlayer(host, () => !!host.djPromptSession(playlistUri, true), 8000);
        session = host.djPromptSession(playlistUri, true);
        if (!session) throw new Error("Spotify didn’t make DJ requests available. Try again once DJ is playing.");
        if (host.djNarrating()) {
          const startedSession = session;
          logDiagnostic?.("dj", "startup.intro");
          const settled = await waitForPlayer(host, () => host.djPromptSession(playlistUri) !== startedSession ||
            (!host.djNarrating() && !!host.djPromptSession(playlistUri, true)), 25_000);
          if (host.djPromptSession(playlistUri) !== startedSession) throw new Error("The DJ session changed. Reopen Ask DJ to try again.");
          if (!settled) throw new Error("DJ is still speaking. Try again once a song starts.");
        }
      }
      if (!session) throw new Error("Spotify couldn’t start DJ. Try again.");
      if (!getSetting("djPrompting")) return;
      logDiagnostic?.("dj", "dispatch", { inputKind, startingDJ, narrating: host.djNarrating() });
      dispatchStarted = true;
      await host.promptDJ(prompt, session, inputKind);
      logDiagnostic?.("dj", "dispatch.complete");
    } catch (reason) {
      logDiagnostic?.("dj", "request.failed", { dispatchStarted });
      host.notifyError(reason instanceof Error ? reason.message : "Couldn’t send your DJ request.");
    } finally {
      requestInFlight = false;
    }
  }

  function open(target: DJPromptTarget) {
    if (root || requestInFlight || !getSetting("djPrompting")) return;
    const container = document.createElement("div");
    container.className = "lyssna-dj-prompt-mount";
    document.body.append(container);
    root = host.mount(container);
    root.render(<DJPrompt host={host} target={target} submit={(prompt, inputKind) => void request(target, prompt, inputKind)} close={() => {
      root?.unmount();
      root = undefined;
      container.remove();
    }} />);
  }

  document.addEventListener("contextmenu", (event) => {
    if (event.defaultPrevented || !getSetting("djPrompting")) return;
    const target = event.composedPath()[0];
    if (!(target instanceof Element)) return;
    const inDJPanel = target.closest(nowPlayingPanel) && !target.closest(sidebarControls);
    if (!target.closest(djButton) && !inDJPanel) return;
    const session = host.djPromptSession();
    if (!session) return;
    cancelEvent(event);
    open({ session });
  }, true);

  const showAskDJ = (uris: string[]) => getSetting("djPrompting") && uris.length === 1 && isDJPlaylist(uris[0]);
  createContextMenuItem("Ask DJ", (uris) => {
    if (showAskDJ(uris)) open({ playlistUri: uris[0] });
  }, showAskDJ, promptIcon).register();
}
