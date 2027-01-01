import { useLayoutEffect, useRef, useState } from "react";
import { cutAt, suggestSplit } from "./ttml-syllables";
import { hasEntry, menuWord, saveSplit } from "./shared-dictionary";

export type SplitTarget = { word: string; account?: string };
export function splitTarget(text?: string, account?: string): SplitTarget | undefined {
  if (!text) return;
  const word = menuWord(text);
  if (word.length >= 2 && word.length <= 40 && /^[a-z]+(?:'[a-z]+)*$/.test(word))
    return { word, account };
}

export function LyricSplitDialog({ target, copy, close }: {
  target: SplitTarget;
  copy(text: string): Promise<unknown>;
  close(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { word, account } = target;
  const [original] = useState(() => hasEntry(word) ? cutAt(word, suggestSplit(word)).join("/") : "");
  const [cuts, setCuts] = useState(() => new Set(suggestSplit(word)));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const parts = cutAt(word, [...cuts].sort((a, b) => a - b));
  const preview = parts.join("/");
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function submit() {
    if (saving || done) return;
    setSaving(true);
    setError("");
    try {
      if (account) {
        const current = hasEntry(word) ? cutAt(word, suggestSplit(word)).join("/") : "";
        if (current !== original) throw new Error("The entry changed. Reopen this word to review it.");
        await saveSplit(account, word, parts);
      } else {
        await copy("Suggested syllable split for " + word + " - " + preview);
      }
      setDone(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not finish. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog ref={dialog} className="lyric-split-dialog" aria-label="Syllable split"
      onCancel={event => { event.preventDefault(); if (!saving) close(); }}
      onKeyDown={event => event.stopPropagation()}>
      <strong>{account ? "Shared syllable dictionary" : "Suggest a split"}</strong>
      <p>{original ? "Current entry - " + original : "No shared entry"}</p>
      <p>Choose where each syllable starts.</p>
      <div className="lyric-cuts" dir="ltr">
        {Array.from(word, (letter, index) => index === 0 ? <span key={index}>{letter}</span> :
          <button key={index} type="button" aria-pressed={cuts.has(index)}
            aria-label={"Split before letter " + (index + 1)} disabled={saving || done}
            onClick={() => {
              const next = new Set(cuts);
              if (!next.delete(index)) next.add(index);
              setCuts(next);
            }}>{letter}</button>)}
      </div>
      <strong dir="ltr">{preview}</strong>
      <p role="status">{done ? account ? "Saved for everyone." : "Suggestion copied. Share it with a moderator."
        : account ? "Saving changes the dictionary for everyone." : "Copy your suggestion to share with a moderator."}</p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" disabled={saving} onClick={close}>{done ? "Done" : "Cancel"}</button>
        {!done && <button type="button" disabled={saving || preview === original} onClick={submit}>
          {account ? cuts.size ? "Save for everyone" : "Keep whole for everyone" : "Copy suggestion"}
        </button>}
      </footer>
    </dialog>
  );
}
