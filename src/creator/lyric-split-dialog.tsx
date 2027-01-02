import { useLayoutEffect, useRef, useState } from "react";
import { hasLyssnaSession, lyssnaAccountRequest } from "../lyssna-account";
import { consumeProblem, lyssnaResponseError } from "../lyssna-api";
import { cutAt, suggestSplit } from "./ttml-syllables";
import { hasEntry, menuWord } from "./shared-dictionary";

import { SharedSplit, SplitPoints } from "./split-editor";
import { Info } from "lucide-react";
import dialogCss from "./editor-dialogs.css?inline";

export type SplitTarget = { word: string; account?: string };
export function splitTarget(text?: string, account?: string): SplitTarget | undefined {
  if (!text) return;
  const word = menuWord(text);
  if (word.length >= 2 && word.length <= 40 && /^[a-z]+(?:'[a-z]+)*$/.test(word))
    return { word, account };
}

export function LyricSplitDialog({ target, songId, close }: {
  target: SplitTarget;
  songId?: string;
  close(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { word, account } = target;
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="lyric-split-dialog" aria-label="Syllable split"
      onCancel={event => {
        event.preventDefault();
        if (!dialog.current?.querySelector(".ttml-dismiss:disabled")) close();
      }}
      onKeyDown={event => event.stopPropagation()}>
      <style>{dialogCss}</style>
      <div className="ttml-creator">
        <div className="ttml-dialog ttml-word-split">
          {account
            ? <SharedSplit account={account} word={word} initial={suggestSplit(word)} onBack={close} />
            : <SplitProposal word={word} songId={songId} close={close} />}
        </div>
      </div>
    </dialog>
  );
}

function SplitProposal({ word, songId, close }: {
  word: string;
  songId?: string;
  close(): void;
}) {
  const [cuts, setCuts] = useState(() => new Set(suggestSplit(word)));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const parts = cutAt(word, [...cuts].sort((a, b) => a - b));
  const preview = parts.join("/");
  const current = hasEntry(word) ? cutAt(word, suggestSplit(word)).join("/") : "";
  async function submit() {
    if (saving || done || preview === current) return;
    setSaving(true);
    setError("");
    try {
      const body = { word, parts, ...(songId ? { song_id: songId } : {}) };
      const response = await lyssnaAccountRequest("/v1/syllables/en/suggestions", body);
      const signIn = "Sign in to Lyssna to suggest a split.";
      if (!response) throw new Error(hasLyssnaSession() ? "Couldn't reach Lyssna. Please try again." : signIn);
      if (response.status !== 200 && response.status !== 201) {
        const problem = await consumeProblem(response);
        const message = typeof problem?.message === "string" ? problem.message : "";
        if (response.status === 401) throw new Error(message ? message + " " + signIn : signIn);
        if (message) throw new Error(message);
        throw await lyssnaResponseError(response, "send the suggestion", problem?.error);
      }
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't send the suggestion. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  return <>
    <h3>Suggest a split</h3>
    <p className="ttml-dialog-note"><Info size={16} />
      Click between letters to split the word. Approved splits arrive with the shared dictionary.
    </p>
    <SplitPoints word={word} cuts={cuts} onChange={setCuts} disabled={saving || done} />
    {done ? <p role="status">Sent. A moderator will look at it.</p> :
      <div className="ttml-dialog-row">
        <span>{current ? "Current split: " + current : "No shared entry"}</span>
        <button type="button" disabled={saving || !cuts.size} onClick={() => setCuts(new Set())}>Keep whole</button>
      </div>}
    {error && <p role="alert">{error}</p>}
    <div className="ttml-dialog-row end">
      <button type="button" className="ttml-dismiss" disabled={saving} onClick={close}>{done ? "Done" : "Cancel"}</button>
      {!done && <button type="button" className="primary" disabled={saving || preview === current} onClick={submit}>
        {saving ? "Sending..." : "Send " + preview}
      </button>}
    </div>
  </>;
}
