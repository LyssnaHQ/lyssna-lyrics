import { focusWithoutScroll } from "./focus";
import { preventDefault } from "./listen";
import { useEffect, useRef, useState } from "react";
import { FeedbackNotice } from "./feedback-notice";
import { beginLyssnaHandoff, beginLyssnaSignIn, finishLyssnaHandoff, finishLyssnaSignIn, lyssnaSignInUrl,
  type LyssnaSignInAction, type SignIn, type SignInHandoff, type ReconnectAccount } from "./lyssna-account";

type Pending = { handoff: SignInHandoff; manual?: never } | { manual: SignIn; handoff?: never };
type Phase = "starting" | "polling" | "connecting";
const accountOptions = [
  { action: "register", label: "Create account" },
  { action: "approve", label: "Sign in" },
] as const;

export function LyssnaSignIn({ signup = false, reconnect, consumeSignInRequest }: {
  signup?: boolean; reconnect?: ReconnectAccount; consumeSignInRequest?: () => void;
}) {
  const [action, setAction] = useState<LyssnaSignInAction>("approve");
  const [pending, setPending] = useState<Pending>();
  const [phase, setPhase] = useState<Phase>();
  const [error, setError] = useState("");
  const [handoffUnavailable, setHandoffUnavailable] = useState(false);
  const [code, setCode] = useState("");
  const operation = useRef<AbortController>(null);
  const browserLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => { if (pending) focusWithoutScroll(browserLink.current); }, [pending]);

  async function run(nextPhase: "starting" | "connecting", task: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setPhase(nextPhase);
    setError("");
    try {
      await task(controller.signal);
    } catch (why) {
      if (controller.signal.aborted) return;
      if (nextPhase === "starting") setPending(undefined);
      setError(why instanceof Error && why.name === "Error" ? why.message : "Couldn’t contact Lyssna. Try again.");
    } finally {
      if (operation.current === controller && !controller.signal.aborted) {
        operation.current = null;
        setPhase(undefined);
      }
    }
  }

  function cancel() {
    operation.current?.abort();
    operation.current = null;
    setPhase(undefined);
    setPending(undefined);
    setCode("");
    setError("");
  }

  function start(nextAction: LyssnaSignInAction = "approve", useCode = false) {
    void run("starting", async signal => {
      setAction(nextAction);
      if (useCode) {
        const manual = await beginLyssnaSignIn(reconnect);
        if (signal.aborted) return;
        setPending({ manual });
        if (reconnect) {
          try { window.open(manual.url, "_blank", "noopener,noreferrer"); }
          catch { /* The approval link is still available in Settings. */ }
        }
        return;
      }
      setHandoffUnavailable(false);
      const handoff = await beginLyssnaHandoff(signal);
      if (signal.aborted) return;
      if (!handoff) {
        setHandoffUnavailable(true);
        setError("This Lyssna server couldn’t start automatic sign-in (HANDOFF_UNSUPPORTED). Use a code instead.");
        return;
      }
      setPending({ handoff });
      setPhase("polling");
      try {
        window.open(lyssnaSignInUrl(handoff.url, nextAction), "_blank", "noopener,noreferrer");
      } catch { /* Keep the approval link available if the browser does not open. */ }
      await finishLyssnaHandoff(handoff, signal, reconnect, message => { if (!signal.aborted) setError(message); });
      if (!signal.aborted) cancel();
    });
  }

  useEffect(() => {
    if (!consumeSignInRequest) return;
    const timer = window.setTimeout(() => {
      consumeSignInRequest();
      start();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [consumeSignInRequest]);

  const handoff = pending?.handoff;
  const manual = pending?.manual;
  const url = handoff?.url ?? manual?.url;
  const primary = signup ? "wrapped-signup" : "pill outline";
  const secondary = signup ? "wrapped-sign-in-cancel" : "pill outline";
  return <div className="lyssna-sign-in">
    {!url && (signup ? <div className="wrapped-account-options">
      {accountOptions.map(option => <button key={option.action} type="button" className={primary}
        data-action={option.action} disabled={phase === "starting"} onClick={() => start(option.action)}>
        {option.label}
      </button>)}
      {phase === "starting" && <p className="lyssna-sign-in-instructions" role="status">Preparing sign-in…</p>}
    </div> : <button type="button" className={primary} disabled={phase === "starting"} onClick={() => start()}>
      {phase === "starting" ? "Preparing sign-in…" : !reconnect ? "Sign in" : "sync" in reconnect ? "Connect sync" : "Connect staff access"}
    </button>)}
    {url && <form className="lyssna-account-form" onSubmit={event => {
      preventDefault(event);
      if (manual && code.trim()) void run("connecting", async signal => {
        await finishLyssnaSignIn(manual, code, signal);
        if (!signal.aborted) cancel();
      });
    }}>
      {handoff && <p className="lyssna-sign-in-instructions">
        Check that this code matches on lyssna.org <strong>{handoff.checkCode}</strong>
      </p>}
      {manual && <p className="lyssna-sign-in-instructions">Approve on Lyssna, then paste the sign-in result here.</p>}
      <a ref={browserLink} className={primary} href={lyssnaSignInUrl(url, action)} target="_blank" rel="noopener noreferrer">
        {signup ? "Continue to lyssna.org" : "Open Lyssna sign-in"}
      </a>
      {manual && <>
        <input type="text" aria-label="Lyssna sign-in result" placeholder="Paste sign-in result" autoComplete="off" spellCheck={false}
          maxLength={2048} disabled={phase === "connecting"} value={code} onChange={event => setCode(event.target.value)} />
        <button type="submit" className={primary} disabled={phase === "connecting" || !code.trim()}>
          {phase === "connecting" ? "Connecting…" : "Connect"}
        </button>
      </>}
      <button type="button" className={secondary} onClick={cancel}>Cancel</button>
      {phase === "polling" && <p className="lyssna-sign-in-instructions" role="status">
        Approve on lyssna.org, then return to Spotify.
      </p>}
    </form>}
    {!pending && handoffUnavailable && <button type="button" className={secondary} disabled={phase === "starting"}
      onClick={() => start(action, true)}>Use a code instead</button>}
    {signup && <p className="wrapped-account-terms">
      By signing in, you agree to Lyssna’s <a href="https://lyssna.org/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
      {" and "}<a href="https://lyssna.org/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>.
    </p>}
    {error && <FeedbackNotice tone="error">{error}</FeedbackNotice>}
  </div>;
}
