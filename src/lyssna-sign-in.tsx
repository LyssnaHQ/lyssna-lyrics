import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { beginLyssnaHandoff, beginLyssnaSignIn, finishLyssnaHandoff, finishLyssnaSignIn, lyssnaSignupUrl,
  type SignIn, type SignInHandoff } from "./lyssna-account";

type Pending = { handoff: SignInHandoff; manual?: never } | { manual: SignIn; handoff?: never };
type Phase = "starting" | "polling" | "connecting";

export function LyssnaSignIn({ signup = false }: { signup?: boolean }) {
  const [pending, setPending] = useState<Pending>();
  const [phase, setPhase] = useState<Phase>();
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const operation = useRef<AbortController>(null);
  const browserLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => { if (pending) browserLink.current?.focus({ preventScroll: true }); }, [pending]);

  async function run(nextPhase: Phase, task: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setPhase(nextPhase);
    setError("");
    try {
      await task(controller.signal);
    } catch (why) {
      if (controller.signal.aborted) return;
      if (nextPhase === "polling") setPending(undefined);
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

  function start() {
    void run("starting", async signal => {
      const handoff = await beginLyssnaHandoff(signal);
      const request = handoff ? { handoff } : { manual: await beginLyssnaSignIn() };
      if (!signal.aborted) setPending(request);
    });
  }

  const handoff = pending?.handoff;
  const manual = pending?.manual;
  const url = handoff?.url ?? manual?.url;
  const primary = signup ? "wrapped-signup" : "pill outline";
  const secondary = signup ? "wrapped-sign-in-cancel" : "pill outline";
  return <div className="lyssna-sign-in">
    {!url ? <button type="button" className={primary} disabled={phase === "starting"} onClick={start}>
      {phase === "starting" ? "Preparing sign-in…" : signup ? "Sign up now" : "Sign in"}
      {signup && phase !== "starting" && <ArrowRight size={18} aria-hidden="true" />}
    </button> : <form className="lyssna-account-form" onSubmit={event => {
      event.preventDefault();
      if (manual && code.trim()) void run("connecting", async signal => {
        await finishLyssnaSignIn(manual, code, signal);
        if (!signal.aborted) cancel();
      });
    }}>
      {handoff && <p className="lyssna-sign-in-instructions">
        Match this code on lyssna.org <strong>{handoff.checkCode}</strong>
      </p>}
      {manual && <p className="lyssna-sign-in-instructions">Approve on Lyssna, then paste the sign-in result here.</p>}
      <a ref={browserLink} className={primary} href={signup ? lyssnaSignupUrl(url) : url} target="_blank" rel="noopener noreferrer"
        onClick={() => {
          if (handoff) void run("polling", async signal => {
            await finishLyssnaHandoff(handoff, signal);
            if (!signal.aborted) cancel();
          });
        }}>{signup ? "Continue to lyssna.org" : "Open Lyssna sign-in"}</a>
      {manual && <>
        <input type="text" aria-label="Lyssna sign-in result" placeholder="Paste sign-in result" autoComplete="off" spellCheck={false}
          maxLength={2048} disabled={phase === "connecting"} value={code} onChange={event => setCode(event.target.value)} />
        <button type="submit" className={primary} disabled={phase === "connecting" || !code.trim()}>
          {phase === "connecting" ? "Connecting…" : "Connect"}
        </button>
      </>}
      <button type="button" className={secondary} onClick={cancel}>Cancel</button>
      {phase === "polling" && <p className="lyssna-sign-in-instructions" role="status">Waiting for approval on lyssna.org…</p>}
    </form>}
    {error && <p className={signup ? "wrapped-sign-in-error" : "settings-alert"} role="alert">{error}</p>}
  </div>;
}
