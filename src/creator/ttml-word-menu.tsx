import { creatorPreferenceChanged } from "./preference-event";
import { dismissOnBackdrop } from "../backdrop";
import { useCreatorEnvironment, useCreatorMenuDismiss } from "./environment";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { BookOpen, Check, ChevronRight, Info, type LucideIcon } from "lucide-react";
import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaNeedsStaffAccess, subscribeLyssnaAccount } from "../lyssna-account";
import { readActAs, subscribeActAs } from "../lyssna-act-as";
import { lyssnaResponseError } from "../lyssna-api";
import { syllableGuide } from "./syllable-guide";
import { type LearnedSplits, cutAt, fitSplitToTiming, learnedKey, learnFrom, normalizeApostrophes, suggestSplit } from "./ttml-syllables";
import { type CreatorUnit, type GeniusChanges, romajiSyllables, splitDetails, wordDirection } from "./ttml-creator-model";

type SingerChoice = { label: string; checked: boolean; run: () => void };
export type MenuAction = {
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  checked?: boolean;
} & ({ run: () => void; submenu?: never } | { submenu: SingerChoice[]; run?: never });

export function WordMenu({
  x,
  y,
  groups,
  label = "Word actions",
  onClose,
}: {
  x: number;
  y: number;
  groups: MenuAction[][];
  label?: string;
  onClose: () => void;
}) {
  const { view: window } = useCreatorEnvironment();
  const element = useRef<HTMLDivElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ label: string; trigger: HTMLButtonElement; focus: boolean }>();
  const choices = open && groups.flat().find(action => action.label === open.label)?.submenu;
  const [place, setPlace] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const box = element.current?.getBoundingClientRect();
    if (!box) return;
    setPlace({
      left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)),
    });
  }, [window, x, y]);
  useLayoutEffect(() => {
    const panel = submenu.current;
    const menu = element.current?.getBoundingClientRect();
    if (!open || !menu || !panel) return;
    const row = open.trigger.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const left = menu.right + box.width + 8 <= window.innerWidth ? menu.right : menu.left - box.width;
    panel.style.left = Math.max(8, left) + "px";
    panel.style.top = Math.max(8, Math.min(row.top - 8, window.innerHeight - box.height - 8)) + "px";
    if (open.focus) panel.querySelector("button")?.focus({ preventScroll: true });
  }, [open, window, place]);
  useCreatorMenuDismiss(true, onClose, element, submenu);
  return (<>
    <div
      ref={element}
      onScroll={() => setOpen(undefined)}
      className="song-menu popover ttml-menu"
      role="menu"
      aria-label={label}
      style={place}
    >
      {groups.map((group, index) => (
        <div key={index} className="ttml-menu-group">
          {group.map((action) => (
            <button
              key={action.label}
              role="menuitem"
              aria-haspopup={action.submenu ? "menu" : undefined}
              aria-expanded={action.submenu ? open?.label === action.label : undefined}
              disabled={action.disabled}
              onMouseEnter={event => setOpen(action.submenu
                ? { label: action.label, trigger: event.currentTarget, focus: false } : undefined)}
              onKeyDown={event => {
                if (!action.submenu || event.key !== "ArrowRight") return;
                event.preventDefault();
                setOpen({ label: action.label, trigger: event.currentTarget, focus: true });
              }}
              onClick={event => {
                if (action.submenu) {
                  setOpen({ label: action.label, trigger: event.currentTarget, focus: event.detail === 0 });
                  return;
                }
                onClose();
                action.run();
              }}
            >
              <action.icon size={15} className="ttml-menu-icon" aria-hidden="true" />
              <span className="ttml-menu-label">{action.label}</span>
              {action.submenu && <ChevronRight size={14} className="menu-chevron" aria-hidden="true" />}
              {action.checked && <Check size={14} className="menu-chevron" />}
            </button>
          ))}
        </div>
      ))}
    </div>
    {open && choices && <div ref={submenu} className="song-menu popover ttml-menu" role="menu"
      aria-label={open.label} onKeyDown={event => {
        if (event.key !== "ArrowLeft") return;
        event.preventDefault();
        open.trigger.focus({ preventScroll: true });
        setOpen(undefined);
      }}>
      {choices.map(choice => <button key={choice.label} role="menuitemradio" aria-checked={choice.checked}
        onClick={() => { onClose(); choice.run(); }}>
        <span className="ttml-menu-label">{choice.label}</span>
        {choice.checked && <Check size={14} className="menu-chevron" aria-hidden="true" />}
      </button>)}
    </div>}
  </>);
}

const SPLIT_KEY = "lyssna.ttml-split-options";
const REPLACE_KEY = "lyssna.ttml-replace-options";

function loadChoices<K extends string>(
  key: string,
  defaults: Record<K, boolean>,
): Record<K, boolean> {
  const next = { ...defaults };
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (saved && typeof saved === "object")
      for (const name of Object.keys(defaults) as K[]) {
        const value = (saved as Record<string, unknown>)[name];
        if (typeof value === "boolean") next[name] = value;
      }
  } catch {
    // Unreadable choices fall back to the defaults.
  }
  return next;
}

function saveChoices(key: string, choices: Record<string, boolean>) {
  try {
    localStorage.setItem(key, JSON.stringify(choices));
    creatorPreferenceChanged();
  } catch {
    // The choice still applies this time.
  }
}

export interface SplitChoice {
  offsets: number[];
  automatic?: number[];
  applyAll: boolean;
  ignoreCase: boolean;
  learned?: { key: string; offsets: number[] };
}

export interface ReplaceChoice {
  value: string;
  replaceAll: boolean;
  matchCase: boolean;
}

export function ReplaceDialog({
  word,
  onConfirm,
  onClose,
}: {
  word: string;
  onConfirm: (choice: ReplaceChoice) => void;
  onClose: () => void;
}) {
  const { view: window } = useCreatorEnvironment();
  const [value, setValue] = useState(word);
  const [saved] = useState(() =>
    loadChoices(REPLACE_KEY, { replaceAll: false, matchCase: false }),
  );
  const [replaceAll, setReplaceAll] = useState(saved.replaceAll);
  const [matchCase, setMatchCase] = useState(saved.matchCase);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.select(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const confirm = () => {
    saveChoices(REPLACE_KEY, { replaceAll, matchCase });
    onConfirm({ value, replaceAll, matchCase });
  };

  return (
    <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(onClose)}>
      <form
        className="ttml-dialog"
        role="dialog"
        aria-label="Replace word"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          confirm();
        }}
      >
        <h3>Replace word</h3>
        <label className="ttml-field">
          New word:
          <input
            ref={input} dir="auto"
            value={value}
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <label className="ttml-check">
          <input
            type="checkbox"
            checked={replaceAll}
            onChange={(event) => setReplaceAll(event.target.checked)}
          />
          Replace all identical words
        </label>
        <label className={`ttml-check${replaceAll ? "" : " off"}`}>
          <input
            type="checkbox"
            checked={matchCase}
            disabled={!replaceAll}
            onChange={(event) => setMatchCase(event.target.checked)}
          />
          Match case
        </label>
        <div className="ttml-dialog-row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Confirm
          </button>
        </div>
      </form>
    </div>
  );
}

function dictionaryModerator() {
  const profile = cachedLyssnaProfile();
  return (profile?.role === "moderator" || profile?.role === "admin") && !lyssnaNeedsStaffAccess(true)
    ? profile.id : undefined;
}

function SplitPoints({ word, cuts, onChange, disabled }: {
  word: string; cuts: Set<number>; onChange(cuts: Set<number>): void; disabled?: boolean;
}) {
  const [direction, setDirection] = useState(() => wordDirection(word));
  return <>
    <div className="ttml-splitter" dir={direction} aria-label="Split points">
    {Array.from(word, (char, i) => <span className="ttml-split-char" key={i}>
      {i > 0 && <button type="button" className={`ttml-split-gap${cuts.has(i) ? " on" : ""}`}
        disabled={disabled} aria-label={`Split before letter ${i + 1}`} aria-pressed={cuts.has(i)}
        onClick={() => {
          const next = new Set(cuts);
          if (!next.delete(i)) next.add(i);
          onChange(next);
        }} />}
      {char}
    </span>)}
    </div>
    <div className="ttml-dialog-row end">
      <button type="button" disabled={disabled} onClick={() => setDirection(direction === "ltr" ? "rtl" : "ltr")}>
        {direction === "ltr" ? "Show right to left" : "Show left to right"}
      </button>
    </div>
  </>;
}

function SharedSplit({ account, word, initial, onBack, onSaved }: {
  account: string; word: string; initial: number[]; onBack(): void; onSaved(): void;
}) {
  const [cuts, setCuts] = useState(() => new Set(initial));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const parts = cutAt(word, [...cuts]);
  const entry = syllableGuide().dictionary[word];
  let at = 0;
  const current = entry === undefined ? undefined : cutAt(word, (Array.isArray(entry) ? entry : [entry]).map(n => at += n));
  const save = async () => {
    if (saving || saved || dictionaryModerator() !== account || readActAs()) return;
    setSaving(true);
    setError("");
    try {
      const response = await lyssnaAccountRequest(`/v1/admin/syllables/words/${word.replace(/'/g, "%27")}`,
        { parts, note: note.trim() || undefined }, "PUT", account, true);
      if (!response) throw new Error("Couldn't save the shared split. Check your staff access.");
      if (!response.ok) {
        const problem = await response.json().catch(() => undefined);
        if (problem?.message) throw new Error(problem.message);
        throw await lyssnaResponseError(response, "save the shared split", problem?.error);
      }
      // Use the acknowledged edit while the next guide version propagates.
      // Only a full guide response replaces the persistent cache and ETag.
      const lengths = parts.slice(0, -1).map(part => part.length);
      syllableGuide().dictionary[word] = lengths.length > 1 ? lengths : lengths[0] ?? 0;
      setSaved(true);
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save the shared split.");
    } finally { setSaving(false); }
  };
  return <>
    <h3>Shared syllable dictionary</h3>
    <p className="ttml-dialog-note"><Info size={16} />
      Changes apply to everyone using Lyssna. This does not edit your draft or personal splits.</p>
    <SplitPoints word={word} cuts={cuts} onChange={setCuts} disabled={saving || saved} />
    {saved ? <p role="status">Saved <strong>{parts.join("/")}</strong> for everyone.</p> : <>
      <div className="ttml-dialog-row">
        <span>{current ? `Current split: ${current.join("/")}` : "No shared entry"}</span>
        <button type="button" disabled={saving || !cuts.size} onClick={() => setCuts(new Set())}>Keep whole</button>
      </div>
      <label className="ttml-field">Reason (optional)
        <input value={note} maxLength={300} disabled={saving} onChange={event => setNote(event.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
    </>}
    <div className="ttml-dialog-row end">
      <button type="button" disabled={saving} onClick={onBack}>Back to split</button>
      {!saved && <button className="primary" type="button" disabled={saving || current?.join("/") === parts.join("/")} onClick={save}>
        {saving ? "Saving..." : `${current ? "Update" : "Add"} ${parts.join("/")} for everyone`}
      </button>}
    </div>
  </>;
}

export function SplitDialog({
  adjust = false,
  units,
  index,
  learned,
  onForget,
  onConfirm,
  onClose,
}: {
  adjust?: boolean;
  units: CreatorUnit[];
  index: number;
  learned: LearnedSplits;
  onForget: (key: string) => void;
  onConfirm: (choice: SplitChoice) => void;
  onClose: () => void;
}) {
  const { view: window } = useCreatorEnvironment();
  const moderator = useSyncExternalStore(subscribeLyssnaAccount, dictionaryModerator);
  const acting = useSyncExternalStore(subscribeActAs, () => !!readActAs());
  const [shared, setShared] = useState<{ account: string; cuts: number[] }>();
  const details = splitDetails(units, index);
  const { start, end } = details;
  const whole = details.word.text;
  const sharedKey = normalizeApostrophes(learnedKey(whole));
  const canShare = moderator && !acting && sharedKey.length <= 40 && /^[a-z]+(?:'[a-z]+)*$/.test(sharedKey);
  const unit = adjust ? details.word : units[index];
  const word = unit.text;
  const key = learnedKey(word);
  const [full, setFull] = useState(() => suggestSplit(word, learned));
  const suggestion = fitSplitToTiming(word, full, unit);
  const [offsets, setOffsets] = useState<Set<number>>(
    () => new Set(adjust ? details.cuts : suggestion),
  );
  const [options, setOptions] = useState(() =>
    loadChoices(SPLIT_KEY, {
      applyAll: false,
      remember: true,
      ignoreCase: true,
    }),
  );
  const suggested =
    offsets.size === suggestion.length &&
    suggestion.every((at) => offsets.has(at));
  const update = (patch: Partial<typeof options>) =>
    setOptions((current) => ({ ...current, ...patch }));
  const confirm = () => {
    const list = [...offsets].sort((a, b) => a - b);
    let custom: SplitChoice["learned"];
    if (options.remember) {
      // Compare full rules so a short word's timing never becomes a saved override.
      const saved = learned[key];
      const defaults = suggestSplit(word, {});
      const choice = learnFrom(word, suggested ? full : list);
      const matches = (cuts: number[]) => cuts.length === choice.offsets.length &&
        cuts.every((cut, index) => cut === choice.offsets[index]);
      if (matches(learnFrom(word, defaults).offsets)) {
        if (Array.isArray(saved)) onForget(key);
      } else if (!Array.isArray(saved) || !matches(saved)) {
        custom = choice;
      }
    }
    saveChoices(SPLIT_KEY, options);
    onConfirm({
      offsets: list,
      automatic: suggested ? full : undefined,
      applyAll: !adjust && options.applyAll,
      ignoreCase: options.ignoreCase,
      learned: custom,
    });
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(onClose)}>
      <div
        className="ttml-dialog ttml-word-split"
        role="dialog"
        aria-label={canShare && shared ? "Shared syllable dictionary" : adjust ? "Adjust split" : "Split word"}
        onClick={(event) => event.stopPropagation()}
      >
        {canShare && shared?.account === moderator ? <SharedSplit account={moderator} word={sharedKey} initial={shared.cuts}
          onBack={() => setShared(undefined)} onSaved={() => {
            if (end - start !== 1 || Array.isArray(learned[key])) return;
            const next = suggestSplit(word, {});
            setFull(next);
            setOffsets(new Set(fitSplitToTiming(word, next, unit)));
          }} /> : <>
        <h3>{adjust ? "Adjust split" : "Split word"}</h3>
        <p className="ttml-dialog-note">
          <Info size={16} />
          {adjust ? "Moving a split keeps the existing timings. Adding or removing splits redistributes timing within the affected pieces."
            : suggestion.length < full.length
            ? suggestion.length
              ? "Fewer splits are suggested to fit this word's timing. You can adjust the split points."
              : "This word is too quick for an automatic split. You can still split it manually."
            : "After splitting, the new syllables evenly divide the original word's start and end time."}
        </p>
        <SplitPoints word={word} cuts={offsets} onChange={setOffsets} />
        <div className="ttml-dialog-row end">
          {canShare && <button type="button" onClick={() => {
            let at = 0;
            const cuts = adjust || end - start === 1 ? suggested ? full : [...offsets].sort((a, b) => a - b)
              : units.slice(start, end - 1).map(part => at += Array.from(part.text).length);
            setShared({ account: moderator, cuts: learnFrom(whole, cuts).offsets });
          }}><BookOpen size={15} /> Shared dictionary</button>}
          <button
            disabled={!suggestion.length || suggested}
            onClick={() => setOffsets(new Set(suggestion))}
            title={
              suggestion.length
                ? "Fill in the suggested syllable splits"
                : full.length ? "Too fast for an automatic split" : "No syllable split found for this word"
            }
          >
            Syllable split
          </button>
          {Array.isArray(learned[key]) && (
            <button
              type="button"
              title="Stop suggesting the split you saved for this word"
              onClick={() => {
                onForget(key);
                const fresh = suggestSplit(word, {});
                setFull(fresh);
                setOffsets(new Set(fitSplitToTiming(word, fresh, unit)));
              }}
            >
              Forget split
            </button>
          )}
        </div>
        {!adjust && <label className="ttml-check">
          <input
            type="checkbox"
            checked={options.applyAll}
            onChange={(event) => update({ applyAll: event.target.checked })}
          />
          {suggested ? "Split all identical words using each word's timing" : "Apply this split to all identical words"}
        </label>}
        <label className="ttml-check">
          <input
            type="checkbox"
            checked={options.remember}
            onChange={(event) => update({ remember: event.target.checked })}
          />
          Remember custom splits
        </label>
        {!adjust && <label className={`ttml-check${options.applyAll ? "" : " off"}`}>
          <input
            type="checkbox"
            checked={options.ignoreCase}
            disabled={!options.applyAll}
            onChange={(event) => update({ ignoreCase: event.target.checked })}
          />
          Ignore case
        </label>}
        <div className="ttml-dialog-row end">
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={adjust ? offsets.size === details.cuts.length && details.cuts.every(cut => offsets.has(cut)) : !offsets.size}
            onClick={confirm}
          >
            Confirm
          </button>
        </div>
        </>}
      </div>
    </div>
  );
}

/** Splits a word's reading into pieces that are timed one by one. */
export function ReadingSplitDialog({
  word,
  reading,
  matches = 0,
  onConfirm,
  onClose,
}: {
  word: string;
  reading: string;
  /** Other words with the same reading. */
  matches?: number;
  onConfirm: (reading: string, everywhere: boolean) => void;
  onClose: () => void;
}) {
  const [everywhere, setEverywhere] = useState(true);
  const chars = Array.from(reading.replace(/\|/g, ""));
  const [offsets, setOffsets] = useState<Set<number>>(() => {
    const given = new Set<number>();
    let at = 0;
    for (const char of reading) {
      if (char === "|") given.add(at);
      else at++;
    }
    return given;
  });
  const suggestion = romajiSyllables(chars.join(""));

  const confirm = () =>
    onConfirm(
      chars.map((char, index) => (offsets.has(index) ? `|${char}` : char)).join(""),
      matches > 0 && everywhere,
    );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(onClose)}>
      <div
        className="ttml-dialog"
        role="dialog"
        aria-label="Split reading"
        onClick={(event) => event.stopPropagation()}
      >
        <h3>Split reading of {word}</h3>
        <p className="ttml-dialog-note">
          <Info size={16} />
          Each piece is timed on its own while syncing; the word keeps one
          start and end. Untimed pieces share the word's time evenly.
        </p>
        <SplitPoints word={chars.join("")} cuts={offsets} onChange={setOffsets} />
        <div className="ttml-dialog-row end">
          <button
            disabled={!suggestion.length}
            onClick={() => setOffsets(new Set(suggestion))}
            title="Split where each syllable starts"
          >
            Syllable split
          </button>
          <button
            disabled={!offsets.size}
            onClick={() => setOffsets(new Set())}
          >
            Join all
          </button>
        </div>
        {matches > 0 && (
          <label className="ttml-check">
            <input
              type="checkbox"
              checked={everywhere}
              onChange={(event) => setEverywhere(event.target.checked)}
            />
            Split the {matches} other {matches === 1 ? "word" : "words"} read "
            {chars.join("")}" the same way
          </label>
        )}
        <div className="ttml-dialog-row end">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={confirm}>
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * What Sections or Lyrics fixes from Genius changed, beside the draft so
 * each change can be looked at before keeping it.
 */
export function GeniusReview({
  changes,
  onGo,
  onKeep,
  onUndo,
  canUndo = true,
  onMakeLeads,
  onAddMissing,
  onFix,
  onIgnore,
}: {
  changes: GeniusChanges;
  onGo: (line: number) => void;
  onKeep: () => void;
  onUndo: () => void;
  /** Off once the draft was edited by hand, which Undo would discard. */
  canUndo?: boolean;
  /** Makes these lines background vocals, or lead lines. */
  onMakeLeads: (lines: number[], background: boolean) => void;
  onAddMissing: () => void;
  /** Puts in characters a line lacks against Genius. */
  onFix: (line: number, genius: string) => void;
  /** Stops listing a difference, where Genius has it wrong. */
  onIgnore: (each: GeniusChanges["differs"][number]) => void;
}) {
  const go = (line: number, label: string, key: string | number) => (
    <button
      key={key}
      className="ttml-review-chip"
      title={`Go to line ${line + 1}`}
      onClick={() => onGo(line)}
    >
      {label}
    </button>
  );
  const plural = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  const [showEarlier, setShowEarlier] = useState(false);
  const title =
    changes.kind === "sections" ? "Sections from Genius" : "Fix lyrics from Genius";
  return (
    <div
      className="ttml-dialog ttml-review"
      role="dialog"
      aria-label={title}
    >
      <h3>{title}</h3>
      {changes.kind === "sections" && (
        <section>
          <h4>
            {changes.sections.length
              ? plural(changes.sections.length, "section", "sections")
              : "No new sections"}
          </h4>
          <div className="ttml-review-chips">
            {changes.sections.map((each, index) =>
              go(each.line, `${each.line + 1} · ${each.part}`, index),
            )}
          </div>
        </section>
      )}
      {changes.kind === "lyrics" &&
        !changes.backgrounds.length &&
        !changes.commas.length &&
        !changes.leads.length &&
        !changes.echoes.length &&
        !changes.missing.length &&
        !changes.differs.length && (
          <section>
            <h4>Your lyrics match Genius</h4>
          </section>
        )}
      {changes.backgrounds.length > 0 && (
        <section>
          <h4>
            Moved to background vocals ({changes.backgrounds.length})
          </h4>
          <div className="ttml-review-chips">
            {changes.backgrounds.map((each, index) =>
              go(each.line, `${each.line + 1} · ${each.text}`, index),
            )}
          </div>
        </section>
      )}
      {changes.singers.map((group) => (
        <section key={group.voice}>
          <h4>
            Sung by {group.voice} ({plural(group.lines.length, "line", "lines")})
          </h4>
          <div className="ttml-review-chips">
            {group.lines.map((line) => go(line, `${line + 1}`, line))}
          </div>
        </section>
      ))}
      {changes.leads.length > 0 && (
        <section>
          <h4>Background lines Genius sings as main lines</h4>
          <div className="ttml-review-chips">
            {changes.leads.map((each) =>
              go(each.line, `${each.line + 1} · ${each.text}`, each.line),
            )}
          </div>
          <button
            className="ttml-review-action"
            onClick={() =>
              onMakeLeads(
                changes.leads.map((each) => each.line),
                false,
              )
            }
          >
            Make {changes.leads.length === 1 ? "it a main line" : "them main lines"}
          </button>
        </section>
      )}
      {changes.echoes.length > 0 && (
        <section>
          <h4>Main lines Genius has in brackets</h4>
          <div className="ttml-review-chips">
            {changes.echoes.map((each) =>
              go(each.line, `${each.line + 1} · ${each.text}`, each.line),
            )}
          </div>
          <button
            className="ttml-review-action"
            onClick={() =>
              onMakeLeads(
                changes.echoes.map((each) => each.line),
                true,
              )
            }
          >
            Make {changes.echoes.length === 1 ? "it a background vocal" : "them background vocals"}
          </button>
        </section>
      )}
      {changes.missing.length > 0 && (
        <section>
          <h4>On Genius but missing from your draft</h4>
          <div className="ttml-review-chips">
            {changes.missing.map((each, index) =>
              go(
                Math.max(each.after, 0),
                `${each.after + 1} · ${each.background ? `(${each.text})` : each.text}`,
                index,
              ),
            )}
          </div>
          <button className="ttml-review-action" onClick={onAddMissing}>
            Add {changes.missing.length === 1 ? "it" : "them"}, untimed
          </button>
        </section>
      )}
      {changes.differs.length > 0 && (
        <section>
          <h4>Differs from Genius</h4>
          <div className="ttml-review-chips">
            {changes.differs.map((each) => (
              <span key={each.line} className="ttml-review-pair">
                {go(each.line, `${each.line + 1} · Genius: ${each.genius}`, "go")}
                {each.fixable && (
                  <button
                    className="ttml-review-chip primary"
                    title="Put in what this line lacks; timings stay"
                    onClick={() => onFix(each.line, each.genius)}
                  >
                    Fix
                  </button>
                )}
                <button
                  className="ttml-review-chip"
                  title="Genius has it wrong; stop pointing this out"
                  onClick={() => onIgnore(each)}
                >
                  Ignore
                </button>
              </span>
            ))}
          </div>
        </section>
      )}
      {changes.commas.length > 0 && (
        <section>
          <h4>Removed a comma left at the end of the line</h4>
          <div className="ttml-review-chips">
            {changes.commas.map((line) => go(line, `${line + 1}`, line))}
          </div>
        </section>
      )}
      {changes.mixed.length > 0 && (
        <section>
          <h4>Words sung by another voice</h4>
          <div className="ttml-review-chips">
            {changes.mixed.map((line) => go(line, `${line + 1}`, line))}
          </div>
        </section>
      )}
      {changes.earlier.length > 0 && (
        <section>
          <button
            className="ttml-review-action"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier(!showEarlier)}
          >
            {showEarlier ? "Hide" : "Show"} what was already there (
            {changes.earlier.length})
          </button>
          {showEarlier && (
            <div className="ttml-review-chips">
              {changes.earlier.map((each, index) =>
                go(each.line, `${each.line + 1} · ${each.label}`, index),
              )}
            </div>
          )}
        </section>
      )}
      <div className="ttml-dialog-row end">
        {canUndo && (
          <button onClick={onUndo} title="Put the draft back as it was">
            Undo
          </button>
        )}
        <button className="primary" onClick={onKeep}>
          Keep
        </button>
      </div>
    </div>
  );
}
