import { isString } from "./value-types";
import { cloneElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Pin } from "lucide-react";
import { matchesRow, SettingRow } from "./lyssna/setting-row";
import { quickEffects } from "./quick-effects";
import { submenuBadgeIds } from "./settings-badges";
import type { Settings } from "./settings";
import type { Section, Submenu, Tab } from "./settings-panel";

type RowElement = ReactElement<ComponentProps<typeof SettingRow>>;

type RowOptions = {
  tab: Tab;
  submenu?: Submenu;
  query: string;
  searching: boolean;
  settings: Settings;
  change: (patch: Partial<Settings>) => void;
  hidden: ReadonlySet<string>;
  badges?: ReadonlySet<string>;
  addCategoryBadges: (category: Tab, ids: readonly string[]) => void;
};

/** Keep the original sections intact, including those supplied by the creator. */
export function prepareSettingsRows(sections: Section[], {
  tab, submenu, query, searching, settings, change, hidden, badges, addCategoryBadges,
}: RowOptions) {
  const visibleSections: Section[] = [];
  const hiddenRows = submenu === "hidden" ? new Map<string, RowElement>() : undefined;
  for (const section of sections) {
    const [category, , , rows, , menu] = section;
    const visible = submenu ? menu === submenu : searching || (!menu && category === tab);
    if (!rows.length || (!visible && !hiddenRows && !badges)) continue;
    const canHide = category !== "Tools" && category !== "Advanced" && category !== "Shortcuts";
    const location = visible && searching ? `${category} ${section[1]}` : undefined;
    const prepared: ReactNode[] = [];
    for (const row of rows) {
      if (!isValidElement(row) || row.type !== SettingRow || row.key === null) {
        if (visible) prepared.push(row);
        continue;
      }
      let setting = row as RowElement;
      const id = String(row.key);
      if (badges) {
        const children = submenuBadgeIds(id);
        if (children.length || badges.has(id)) addCategoryBadges(category, [id, ...children]);
      }
      // Inactive tabs contribute badge counts, but need no controls or callbacks.
      if (!visible && !(hiddenRows && hidden.has(id))) continue;
      if (location) {
        const { label, help, keywords } = setting.props;
        if (!matchesRow(query, label, help, keywords, location)) {
          // Preserve positions of unkeyed siblings without mounting a hidden row.
          prepared.push(null);
          continue;
        }
      }
      if (!canHide || id === "seasonal-preview") {
        if (visible) prepared.push(cloneElement(setting, location ? { settingId: id, matchedQuery: query } : { settingId: id }));
        continue;
      }
      const effect = quickEffects.find(option => option.id === id);
      if (effect) {
        const pins = settings.pinned_lyric_effects;
        const pinned = pins.includes(id);
        const title = `${pinned ? "Unpin" : "Pin"} ${effect.label} ${pinned ? "from" : "to"} the lyrics toolbar`;
        setting = cloneElement(setting, {}, <>
          <button className="icon-button setting-pin" type="button" title={title}
            aria-label={`Pin ${effect.label} to the lyrics toolbar`} aria-pressed={pinned}
            onClick={() => change({ pinned_lyric_effects: pinned ? pins.filter((pin) => pin !== id) : [...pins, id] })}>
            <Pin size={14} />
          </button>
          {setting.props.children}
        </>);
      }
      if (hiddenRows) hiddenRows.set(id, setting);
      else prepared.push(cloneElement(setting, location
        ? { hideId: id, settingId: id, matchedQuery: query }
        : { hideId: id, settingId: id }));
    }
    if (visible) {
      const copy: Section = [...section];
      copy[3] = prepared;
      visibleSections.push(copy);
    }
  }
  const hiddenSettings = !hiddenRows ? [] : [...hidden].map((id) => {
    const row = hiddenRows.get(id) ?? <SettingRow key={id} label={id.replaceAll("_", " ")} />;
    const label = isString(row.props.label) ? row.props.label : id;
    return cloneElement(row, { settingId: id, labelAction: <button type="button" className="pill outline setting-restore"
      aria-label={`Show ${label} in Settings`} onClick={() => change({ hidden_settings: settings.hidden_settings.filter((item) => item !== id) })}>Show</button> });
  });
  return { visibleSections, hiddenSettings };
}
