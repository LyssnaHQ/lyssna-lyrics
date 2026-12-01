import { useId, useLayoutEffect, useRef, useState } from "react";
import { DJ_COVER } from "../../dj-interlude";
import { maxDJPromptLength, type Host, type Root } from "../../host";
import { getSetting } from "../config";

const djButton = "button:is([data-testid='dj-jump-button'], .Gf9V3C4X_WPPfvjwXujC, .lyssna-dj)";
const nowPlayingPanel = ".main-nowPlayingView-panel, aside.NowPlayingView, aside[aria-label='Now playing view' i], aside:has([data-testid='NPV_Panel_OpenDiv'])";
const sidebarControls = "a, button, input, textarea, select, [contenteditable], [role='button'], [role='menuitem']";

function DJPrompt({ host, session, close }: { host: Host; session: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const title = useId();
  const help = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const count = Array.from(text.trim()).length;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (!element.offsetWidth || !element.offsetHeight) {
      element.close();
      host.notifyError("Couldn’t open Ask DJ.");
      return;
    }
    input.current?.focus({ preventScroll: true });
    return () => { element.close(); };
  }, [host]);

  async function send() {
    if (sending || !count || count > maxDJPromptLength) return;
    if (!getSetting("djPrompting")) {
      dialog.current?.close();
      return;
    }
    setSending(true);
    setError("");
    try {
      await host.promptDJ(text, session);
      dialog.current?.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t send your DJ request.");
      setSending(false);
    }
  }

  return <dialog ref={dialog} className="lyssna-dj-prompt" aria-labelledby={title} aria-describedby={help}
    onClose={close} onCancel={(event) => { if (sending) event.preventDefault(); }}
    onKeyDown={(event) => event.stopPropagation()}
    onClick={(event) => { if (!sending && event.target === event.currentTarget) dialog.current?.close(); }}>
    <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <header>
        <img src={DJ_COVER} alt="" width={44} height={44} />
        <div>
          <h2 id={title}>Ask DJ</h2>
          <p id={help}>Tell DJ what you want to hear.</p>
        </div>
      </header>
      <textarea ref={input} aria-label="DJ request" placeholder="Describe music, artists, or a mood"
        value={text} readOnly={sending} onChange={(event) => setText(event.currentTarget.value)} />
      <p className="lyssna-dj-prompt-count" data-over-limit={count > maxDJPromptLength || undefined}>
        {count} / {maxDJPromptLength}
      </p>
      {error && <p className="lyssna-dj-prompt-error" role="alert">{error}</p>}
      <footer>
        <button type="button" disabled={sending} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" disabled={sending || !count || count > maxDJPromptLength}>
          {sending ? "Sending…" : "Send to DJ"}
        </button>
      </footer>
    </form>
  </dialog>;
}

export function startDJPromptController(host: Host) {
  let root: Root | undefined;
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
    if (root) return;
    const container = document.createElement("div");
    container.className = "lyssna-dj-prompt-mount";
    document.body.append(container);
    root = host.mount(container);
    root.render(<DJPrompt host={host} session={session} close={() => {
      root?.unmount();
      root = undefined;
      container.remove();
    }} />);
  }, true);
}
