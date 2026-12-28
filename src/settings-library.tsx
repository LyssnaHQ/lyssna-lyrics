import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { downloadTtml, listLocalLyrics, lyricsChanged, removeLocalLyrics } from "./local-lyrics";
import { lyricSources, orderedSources } from "./lyric-sources";
import { SettingBadge } from "./lyssna/setting-row";
import { Toggle } from "./lyssna/toggle";
import type { TransferLyrics } from "./lyssna/transfer-format";
import { defaults, type Settings } from "./settings";
import { FeedbackNotice, type ReportFeedback } from "./feedback-notice";

export function SourcesManager({ settings, change }: {
  settings: Settings;
  change: (patch: Partial<Settings>) => void;
}) {
  const order = orderedSources(settings.lyrics_source_order);
  return <div className="settings-source-manager">
    <ol className="settings-source-cards" aria-label="Lyric source priority">{order.map((id, index) => {
      const { name, help } = lyricSources[id];
      const enabled = !settings.lyrics_sources_disabled.includes(id);
      function move(step: number) {
        const next = [...order];
        [next[index], next[index + step]] = [next[index + step], next[index]];
        change({ lyrics_source_order: next });
      }
      return <li key={id}>
        <div className="settings-source-card" data-disabled={!enabled || undefined}>
          <span className="settings-source-rank" aria-hidden="true">{index + 1}</span>
          <span className="settings-source-summary">
            <strong>{name}<SettingBadge id={`source:${id}`} name={name} /></strong>
            <span>{help}</span>
          </span>
          <div className="settings-source-actions">
            {id === "lrcred" && <label className="settings-source-option">
              <span>Allow AI Syncs</span>
              <Toggle label="Allow AI Syncs" checked={settings.lrcred_allow_ai_syncs}
                onChange={(lrcred_allow_ai_syncs) => change({ lrcred_allow_ai_syncs })} />
            </label>}
            <button type="button" className="icon-button" aria-label={`Move ${name} up`} title="Move up"
              disabled={index <= 2} onClick={() => move(-1)}><ArrowUp size={16} /></button>
            <button type="button" className="icon-button" aria-label={`Move ${name} down`} title="Move down"
              disabled={index < 2 || index === order.length - 1} onClick={() => move(1)}><ArrowDown size={16} /></button>
            <Toggle label={name} checked={enabled} onChange={(on) => change({
              lyrics_sources_disabled: on ? settings.lyrics_sources_disabled.filter((item) => item !== id) : [...settings.lyrics_sources_disabled, id],
            })} />
          </div>
        </div>
      </li>;
    })}</ol>
    <footer className="settings-source-footer">
      <span className="settings-source-summary"><span>Word sync comes first, then line sync, then plain lyrics. Source order breaks ties.</span></span>
      <button type="button" className="pill outline" onClick={() => change({
        lyrics_sources_disabled: defaults.lyrics_sources_disabled,
        lyrics_source_order: defaults.lyrics_source_order,
        lrcred_allow_ai_syncs: defaults.lrcred_allow_ai_syncs,
      })}>Reset</button>
    </footer>
  </div>;
}

export function LyricsLibrary({ notice }: { notice: ReportFeedback }) {
  const [entries, setEntries] = useState<TransferLyrics[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function update() {
      try {
        const items = await listLocalLyrics();
        if (active) { setEntries(items); setFailed(false); }
      } catch {
        if (active) setFailed(true);
      }
    }
    window.addEventListener(lyricsChanged, update);
    void update();
    return () => { active = false; window.removeEventListener(lyricsChanged, update); };
  }, []);
  if (failed) return <FeedbackNotice tone="error">Couldn’t read saved lyrics.</FeedbackNotice>;
  return entries?.length ? <ul className="settings-source-cards" aria-label="Imported lyrics">
    {entries.map((entry) => <li className="settings-source-card" key={entry.uri}>
      <span className="settings-source-summary"><strong>{entry.name || entry.uri}</strong>{entry.artists && <span>{entry.artists}</span>}</span>
      <div className="settings-source-actions">
        <button type="button" className="pill outline" onClick={() => downloadTtml(entry)}>Download</button>
        <button type="button" className="pill outline" onClick={() => {
          void removeLocalLyrics(entry.uri).then(() => notice("Removed saved lyrics.", "success"), () => notice("Couldn’t remove saved lyrics.", "error"));
        }}>Remove</button>
      </div>
    </li>)}
  </ul> : <p className="settings-submenu-empty" role="status">
    {entries ? "No imported lyrics." : "Loading saved lyrics…"}
  </p>;
}
