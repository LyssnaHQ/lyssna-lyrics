import { isString } from "../value-types";
import { createContext, useContext, type ReactNode } from "react";
import { Clock, EyeOff, type LucideIcon } from "lucide-react";
import { dismissSettingsBadges, settingsBadgeExpiry, settingsBadgeLabel, submenuBadgeIds } from "../settings-badges";

/** Current settings search text; rows that do not match it are hidden. */
export const SettingsQuery = createContext("");
export const UnreadSettings = createContext<ReadonlySet<string>>(new Set());
const SettingLocation = createContext("");

export function SettingBadge({ id, name }: { id: string; name?: string }) {
  return settingBadge(useContext(UnreadSettings), id, name);
}

function settingBadge(badges: ReadonlySet<string>, id: string, name?: string) {
  if (!badges.has(id)) return null;
  const badge = settingsBadgeLabel(id);
  const label = `Mark ${name || "this setting"} as seen`;
  const expiry = settingsBadgeExpiry(id);
  const title = expiry ? `${label}. Clears automatically ${new Date(expiry).toLocaleString()}.` : label;
  return <button type="button" className="setting-badge" title={title} aria-label={`${badge}. ${title}`}
    onClick={() => dismissSettingsBadges([id])}>{badge}{expiry && <Clock size={10} aria-hidden="true" />}</button>;
}

function submenuBadge(unread: ReadonlySet<string>, id: string) {
  if (!unread.size) return null;
  let label: string | undefined;
  for (const child of submenuBadgeIds(id)) {
    if (!unread.has(child)) continue;
    const badge = settingsBadgeLabel(child);
    if (label && badge !== label) {
      label = "New/Updated";
      break;
    }
    label = badge;
  }
  if (!label) return null;
  return <span className="setting-badge" title={`${label} settings in this submenu`}>{label}</span>;
}

export function SettingsSection({ category, title, icon: Icon, columns, detail, children }: {
  category: string;
  title: string;
  icon: LucideIcon;
  columns?: boolean | 3;
  detail?: string;
  children: ReactNode;
}) {
  const query = useContext(SettingsQuery);
  return <section className="lyrics-settings-section">
    <h3><Icon size={14} aria-hidden="true" />{query.trim() ? `${category} › ${title}` : title}{detail && <small>{detail}</small>}</h3>
    <div className={`lyrics-settings-group${columns ? " settings-toggle-grid" : ""}`} data-columns={columns === 3 ? 3 : undefined}>
      <SettingLocation.Provider value={`${category} ${title}`}>{children}</SettingLocation.Provider>
    </div>
  </section>;
}

/** Hide settings, as in Spicy Lyrics: while hiding is allowed, chosen rows
 *  leave the settings window, and each row can offer a button to hide it. */
export const HiddenSettings = createContext<{
  allow: boolean;
  buttons: boolean;
  hidden: ReadonlySet<string>;
  hide: (id: string) => void;
}>({ allow: false, buttons: false, hidden: new Set(), hide: () => {} });

// Every setting in the panel uses the same query during a render.
let lastQuery = "";
let terms: string[] = [];

export function matchesSetting(
  query: string,
  ...texts: (string | undefined)[]
) {
  if (query !== lastQuery) {
    lastQuery = query;
    terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }
  if (!terms.length) return true;
  // A query term never contains whitespace, so it must fit in one field.
  let folded = 0;
  for (const term of terms) {
    let found = false;
    for (let i = 0; i < texts.length; i++) {
      if (i === folded) {
        texts[i] = texts[i]?.toLowerCase();
        folded++;
      }
      if (texts[i]?.includes(term)) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

export function matchesRow(query: string, label: ReactNode, help: ReactNode, keywords: string | undefined, location: string) {
  return matchesSetting(query, isString(label) ? label : undefined,
    isString(help) ? help : undefined, keywords, location);
}

// The host can predate React's boolean inert prop. Reattach the ref only
// when availability changes, including when an existing row becomes usable.
function blockControl(node: HTMLDivElement | null) {
  if (node) node.inert = true;
}
function enableControl(node: HTMLDivElement | null) {
  if (node) node.inert = false;
}

export function SettingRow({
  label,
  help,
  keywords,
  stacked = false,
  tile = false,
  settingId,
  matchedQuery,
  hideId,
  labelAction,
  unavailable,
  children,
}: {
  label: ReactNode;
  help?: ReactNode;
  keywords?: string;
  stacked?: boolean;
  tile?: boolean;
  settingId?: string;
  /** Direct children of prepared sections already matched this query. */
  matchedQuery?: string;
  /** Lets the row be hidden; set by the settings window. */
  hideId?: string;
  labelAction?: ReactNode;
  /** Greys the row out and says why it does nothing right now. */
  unavailable?: string;
  children?: ReactNode;
}) {
  const query = useContext(SettingsQuery);
  const location = useContext(SettingLocation);
  const hiding = useContext(HiddenSettings);
  const unread = useContext(UnreadSettings);
  if (hideId && hiding.allow && hiding.hidden.has(hideId)) return null;
  if (query && query !== matchedQuery && !matchesRow(query, label, help, keywords, location)) return null;
  const labelText = isString(label) ? label : undefined;
  const badge = settingId && settingBadge(unread, settingId, labelText);
  if (tile) return <div className="setting-row setting-tile">
    {children}
    {badge}
  </div>;
  const hideLabel = `Hide ${labelText ?? "this setting"}`;
  return (
    <div
      className={`setting-row ${stacked ? "stacked" : ""} ${unavailable ? "unavailable" : ""}`}
    >
      <div className="setting-text">
        <span className="setting-label">
          {label}
          {badge}
          {settingId && submenuBadge(unread, settingId)}
          {labelAction}
          {hideId && hiding.allow && hiding.buttons && (
            <button
              type="button"
              className="pill outline setting-hide"
              title={hideLabel}
              aria-label={hideLabel}
              onClick={() => hiding.hide(hideId)}
            >
              <EyeOff size={13} aria-hidden="true" />
            </button>
          )}
        </span>
        {help && <p className="setting-help">{help}</p>}
        {unavailable && <p className="setting-unavailable">{unavailable}</p>}
      </div>
      {children !== undefined && (
        <div className="setting-control" ref={unavailable ? blockControl : enableControl}>
          {children}
        </div>
      )}
    </div>
  );
}

export function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      className="toggle"
      type="checkbox"
      role="switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}
