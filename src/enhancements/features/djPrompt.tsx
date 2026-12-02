import { useId, useLayoutEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { logDiagnostic } from "../../diagnostics";
import { DJ_COVER } from "../../dj-interlude";
import { isDJPlaylist, maxDJPromptLength, type Host, type Root } from "../../host";
import { waitForPlayer } from "../../playback";
import { getSetting } from "../config";
import { createContextMenuItem } from "./contextMenu";
import { djVoiceAvailable, recognizeDJPrompt, type DJVoiceStage } from "./djVoice";

const djButton = "button:is([data-testid='dj-jump-button'], .Gf9V3C4X_WPPfvjwXujC, .lyssna-dj)";
const nowPlayingPanel = ".main-nowPlayingView-panel, aside.NowPlayingView, aside[aria-label='Now playing view' i], aside:has([data-testid='NPV_Panel_OpenDiv'])";
const sidebarControls = "a, button, input, textarea, select, [contenteditable], [role='button'], [role='menuitem']";
const promptIcon = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8l-3 2zM5 6h6M5 9h4"/></svg>';

type DJPromptTarget = { session: string } | { playlistUri: string };

function DJPrompt({ host, target, close }: { host: Host; target: DJPromptTarget; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const requestInFlight = useRef(false);
  const voiceCapture = useRef<AbortController>(undefined);
  const title = useId();
  const help = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [waitingForIntro, setWaitingForIntro] = useState(false);
  const [voiceStage, setVoiceStage] = useState<DJVoiceStage>();
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [voiceSupported] = useState(djVoiceAvailable);
  const count = Array.from(text.trim()).length;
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
    input.current?.focus({ preventScroll: true });
    return () => { voiceCapture.current?.abort(); element.close(); };
  }, [host]);

  async function send(prompt: string, inputKind: "text" | "voice" = "text") {
    if (requestInFlight.current || voiceCapture.current || !dialog.current?.open) return;
    const length = Array.from(prompt.trim()).length;
    if (!length || length > maxDJPromptLength) {
      if (inputKind === "voice") setError("Your request is too long. Shorten it and try again.");
      return;
    }
    if (!getSetting("djPrompting")) {
      dialog.current?.close();
      return;
    }
    requestInFlight.current = true;
    setSending(true);
    setError("");
    let dispatchStarted = false;
    try {
      const startingDJ = !!playlistUri && !host.djPromptSession(playlistUri);
      if (startingDJ) {
        await host.playTrack(playlistUri);
        const ready = await waitForPlayer(host, () => !!host.djPromptSession(playlistUri, true), 8000);
        if (!ready) throw new Error("Spotify didn’t make DJ requests available. Try again once DJ is playing.");
        if (host.djNarrating()) {
          setWaitingForIntro(true);
          const settled = await waitForPlayer(host, () => !host.djPromptSession(playlistUri) ||
            (!host.djNarrating() && !!host.djPromptSession(playlistUri, true)), 25_000);
          setWaitingForIntro(false);
          if (!settled) throw new Error("DJ is still speaking. Try again once a song starts.");
          if (!host.djPromptSession(playlistUri)) throw new Error("The DJ session changed. Reopen Ask DJ to try again.");
        }
      }
      if (!dialog.current?.open) return;
      const session = "session" in target ? target.session : host.djPromptSession(target.playlistUri);
      if (!session) throw new Error("Spotify couldn’t start DJ. Try again.");
      logDiagnostic("dj", "dispatch", { inputKind, startingDJ, narrating: host.djNarrating() });
      dispatchStarted = true;
      await host.promptDJ(prompt, session, inputKind);
      logDiagnostic("dj", "dispatch.complete");
      dialog.current?.close();
    } catch (reason) {
      logDiagnostic("dj", "request.failed", { dispatchStarted });
      requestInFlight.current = false;
      setWaitingForIntro(false);
      setError(reason instanceof Error ? reason.message : "Couldn’t send your DJ request.");
      setSending(false);
    }
  }

  function stopListening() {
    const capture = voiceCapture.current;
    voiceCapture.current = undefined;
    capture?.abort();
    setVoiceStage(undefined);
    input.current?.focus({ preventScroll: true });
  }

  async function listen() {
    if (!voiceSupported || requestInFlight.current || voiceCapture.current) return;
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
      await send(transcript, "voice");
    } catch (reason) {
      if (voiceCapture.current !== capture || capture.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "Couldn’t start the microphone.");
    } finally {
      window.clearTimeout(setupTimer);
      if (voiceCapture.current === capture) stopListening();
    }
  }

  return <dialog ref={dialog} className="lyssna-dj-prompt" aria-labelledby={title} aria-describedby={help}
    onClose={() => { voiceCapture.current?.abort(); close(); }} onCancel={(event) => { if (requestInFlight.current) event.preventDefault(); }}
    onKeyDown={(event) => event.stopPropagation()}
    onClick={(event) => { if (!requestInFlight.current && event.target === event.currentTarget) dialog.current?.close(); }}>
    <form onSubmit={(event) => { event.preventDefault(); void send(text); }}>
      <header>
        <img src={DJ_COVER} alt="" width={44} height={44} />
        <div>
          <h2 id={title}>Ask DJ</h2>
          <p id={help}>{willStartDJ ? "Sending a request will start DJ." : "Tell DJ what you want to hear."}</p>
        </div>
      </header>
      <textarea ref={input} aria-label="DJ request" placeholder="Describe music, artists, or a mood"
        value={text} readOnly={sending || !!voiceStage} onChange={(event) => setText(event.currentTarget.value)} />
      <p className="lyssna-dj-prompt-count" data-over-limit={count > maxDJPromptLength || undefined}>
        {count} / {maxDJPromptLength}
      </p>
      {voiceStage ? <p className="lyssna-dj-prompt-voice-status" role="status">
        {voiceStage === "permission" ? "Waiting for microphone access…" : voiceStage === "preparing"
          ? "Getting the microphone ready…" : voiceStage === "listening"
            ? "Listening… Pause when you’re done to send your request." : "Recognizing your request. First use downloads about 55 MB."}
      </p> : voiceSupported && !sending && <p className="lyssna-dj-prompt-voice-status">
        English voice requests are transcribed on this device, then sent to DJ as text.
      </p>}
      {voiceStage === "listening" && <meter className="lyssna-dj-voice-meter" min={0} max={1} value={voiceLevel}
        aria-label="Microphone input level" />}
      {error && <p className="lyssna-dj-prompt-error" role="alert">{error}</p>}
      <footer>
        {voiceSupported && (voiceStage ? <button className="lyssna-dj-microphone" type="button" onClick={stopListening}>
          <Square size={14} aria-hidden="true" /> Cancel voice
        </button> : <button className="lyssna-dj-microphone" type="button" disabled={sending} onClick={() => void listen()}>
          <Mic size={16} aria-hidden="true" /> Ask DJ
        </button>)}
        <button type="button" disabled={sending} onClick={() => { if (!requestInFlight.current) dialog.current?.close(); }}>Cancel</button>
        <button type="submit" disabled={sending || !!voiceStage || !count || count > maxDJPromptLength}>
          {waitingForIntro ? "Waiting for DJ’s intro…" : sending ? "Sending…" : "Send to DJ"}
        </button>
      </footer>
    </form>
  </dialog>;
}

export function startDJPromptController(host: Host) {
  let root: Root | undefined;
  function open(target: DJPromptTarget) {
    if (root || !getSetting("djPrompting")) return;
    const container = document.createElement("div");
    container.className = "lyssna-dj-prompt-mount";
    document.body.append(container);
    root = host.mount(container);
    root.render(<DJPrompt host={host} target={target} close={() => {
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
    event.preventDefault();
    event.stopPropagation();
    open({ session });
  }, true);

  const showAskDJ = (uris: string[]) => getSetting("djPrompting") && uris.length === 1 && isDJPlaylist(uris[0]);
  createContextMenuItem("Ask DJ", (uris) => {
    if (showAskDJ(uris)) open({ playlistUri: uris[0] });
  }, showAskDJ, promptIcon).register();
}
