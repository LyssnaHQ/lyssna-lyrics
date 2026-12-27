import { creatorAutomations } from "./automations";

// Creator stores checkboxes as 1/0, enums as text and other preferences as JSON.
type Field = [string, string, "flag" | "text" | "json"];
let fields: { group: string; child?: string; key: string; format: Field[2] }[] | undefined;

export function creatorFields() {
  return fields ??= ([
    ...["classic_tabs", "predict_after_pause", "replay_on_double_click", "suggest_duet", "auto_split_new_drafts",
      "auto_detect_bpm", "show_fix_ing_splits", "show_preview", "recording_export"]
      .map((name): Field => [name, name.replaceAll("_", "-"), "flag"]),
    ["sync_romanization", "sync-roman", "flag"],
    ["word_romanization", "word-roman", "flag"],
    ["keys", "keys", "json"],
    ["duet_primary_share", "duet-primary-share", "json"],
    ["automation_start", "automation-start", "text"],
    ...creatorAutomations.map(([id]): Field => ["automations." + id, "auto-" + id, "flag"]),
    ["romanization_view", "romanization-view", "text"],
    ["timing_assistance", "timing-assistance", "json"],
    ["beat_division", "spectrum-division", "json"],
    ["hidden_shortcuts", "unpinned-shortcuts", "json"],
    ["split_options", "split-options", "json"],
    ["replace_options", "replace-options", "json"],
    ["learned_splits", "splits", "json"],
    ["spectrogram.open", "spectrogram", "flag"],
    ["spectrogram.pitch_gain", "pitch-gain", "json"],
    ...["voice", "gain", "follow", "every_line", "centered", "snap", "zoom", "pitch_scale", "volume_scale",
      "palette", "color_stops"].map((name): Field => ["spectrogram." + name, "spectrum-" + name.replaceAll("_", "-"), "json"]),
  ] satisfies Field[]).map(([path, suffix, format]) => {
    const [group, child] = path.split(".");
    return { group, child, key: "lyssna.ttml-" + suffix, format };
  });
}
