import { isString } from "./value-types";
import { localDate } from "./local-date";
import { useEffect, useRef, useState } from "react";
import { FeedbackNotice, type Feedback } from "./feedback-notice";
import { clearActAs, readActAs, setActAs, subscribeActAs, type ActAs } from "./lyssna-act-as";
import { lyssnaAccountRequest } from "./lyssna-account";
import { SettingRow } from "./lyssna/setting-row";

type Match = { id: string; username: string };

const clock = localDate({ timeStyle: "short" });

/** Finds accounts by name (any part of it) or by user ID; reserved accounts come first. */
async function findAccounts(query: string): Promise<Match[]> {
  const response = await lyssnaAccountRequest(`/v1/users/act-as?limit=8&q=${encodeURIComponent(query.trim())}`);
  if (!response?.ok) throw new Error(response?.status === 403 ? "Only admins can act as another user." : "Couldn’t search Lyssna. Try again.");
  const list: unknown = await response.json().catch(() => null);
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is Match => isString(item?.id) && isString(item?.username));
}

export function ActAsSettings() {
  const [active, setActive] = useState<ActAs | undefined>(readActAs);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [feedback, setFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  useEffect(() => subscribeActAs(() => setActive(readActAs())), []);

  useEffect(() => {
    const mine = ++latest.current;
    const text = query.trim();
    setMatches([]);
    setFeedback(undefined);
    if (!text) {
      setBusy(false);
      return;
    }
    setBusy(true);
    const timer = window.setTimeout(() => {
      findAccounts(text).then(
        (found) => {
          if (mine !== latest.current) return;
          setMatches(found);
          if (!found.length) setFeedback({ message: "No account matches.", tone: "info" });
        },
        (why) => {
          if (mine === latest.current) setFeedback({ message: why instanceof Error ? why.message : "Couldn’t search Lyssna.", tone: "error" });
        },
      ).finally(() => { if (mine === latest.current) setBusy(false); });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  return <SettingRow label={active ? `Acting as ${active.username}` : "Act as another user"}
    keywords="admin upload as reserved account act as impersonate user uuid">
    {active ? <button type="button" className="pill outline" onClick={clearActAs}
      title={`Acting as ${active.username} until ${clock(active.until)}.`}>Stop acting as {active.username}</button>
    : <div className="lyssna-account-form lyssna-act-as-form">
      <input type="text" aria-label="Account name or user ID" placeholder="Name or user ID" autoComplete="off"
        spellCheck={false} maxLength={80} value={query} onChange={(event) => setQuery(event.target.value)} />
      {matches.length > 0 && <div className="settings-actions">
        {matches.map((match) => <button key={match.id} type="button" className="pill outline" disabled={busy}
          onClick={() => { setActAs(match); setQuery(""); setMatches([]); }}>{match.username}</button>)}
      </div>}
      {feedback && <FeedbackNotice tone={feedback.tone}>{feedback.message}</FeedbackNotice>}
    </div>}
  </SettingRow>;
}
