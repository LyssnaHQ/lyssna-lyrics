import { useCommittedRef } from "../component-refs";
import { cancelImmediateEvent, listen } from "../listen";
import { Dropdown, type DropdownOption } from "../dropdown";
import { Fragment, memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { X } from "lucide-react";
import { SettingRow } from "./setting-row";
import { SliderReset } from "./settings-range";
import { OverlayScrollbar } from "../overlay-scrollbar";
import { FeedbackNotice, type Feedback } from "../feedback-notice";
import {
  ANIMATOR_DEFAULTS,
  ANIMATOR_PRESETS,
  ANIMATOR_PRESET_LABELS,
  animatorValues,
  choosePreset,
  hasPresetName,
  presetOf,
  type AnimatorDetail,
  type AnimatorPreset,
  type AnimatorSettings,
} from "./animator-tuning";
import {
  ANIMATOR_DETAILS,
  DEFAULT_PRESET_ID,
  deletePreset,
  importCode,
  loadPreset,
  randomize,
  resetValues,
  savePreset,
  savedPreset,
  setValue,
  shareCode,
  visibleParameters,
  type AnimatorParameter,
} from "./animator-presets";

const presetOptions = ANIMATOR_PRESETS.map(name => [name, ANIMATOR_PRESET_LABELS[name]] as const);
const detailOptions = ANIMATOR_DETAILS.map(level => [level, level] as const);

function savedOptions(saved: AnimatorSettings["saved"], placeholder: boolean) {
  const options: DropdownOption[] = [];
  if (placeholder) options.push(["", "Choose…", { disabled: true }]);
  options.push([DEFAULT_PRESET_ID, "Default"]);
  if (Array.isArray(saved)) {
    for (const item of saved) {
      if (hasPresetName(item)) options.push([item.id, item.name]);
    }
  }
  return options;
}

// The webview refuses clipboard reads while its document lacks focus, so
// the app reads the clipboard natively.
const readClipboard = () =>
  navigator.clipboard.readText();

/** Preset selection, with Manage for Custom tuning. */
export function AnimatorPresetControl({
  animator = {},
  onChange,
  onManage,
}: {
  animator?: AnimatorSettings;
  onChange: (animator: AnimatorSettings) => void;
  onManage: () => void;
}) {
  const preset = presetOf(animator);
  return (
    <span className="animator-preset-control">
      <Dropdown
        className="settings-select"
        aria-label="Animator preset"
        value={preset}
        onChange={choice =>
          onChange(
            choosePreset(animator, choice as AnimatorPreset),
          )
        }
        options={presetOptions} />
      {preset === "Custom" && (
        <button className="pill outline" onClick={onManage}>
          Manage
        </button>
      )}
    </span>
  );
}

function ValueSlider({
  parameter,
  value,
  onChange,
}: {
  parameter: AnimatorParameter;
  value: number;
  onChange: (value: number) => void;
}) {
  const defaultValue = ANIMATOR_DEFAULTS[parameter.id];
  const clamped = Math.min(parameter.max, Math.max(parameter.min, value));
  const fill = (clamped - parameter.min) / (parameter.max - parameter.min) * 100;
  const [draft, setDraft] = useState<string>();
  const typed = draft ?? String(value);
  // Only a changed slider value clears an in-progress text edit.
  useEffect(() => { if (draft !== undefined) setDraft(undefined); }, [value]);
  const commit = () => {
    const number = Number(typed);
    if (typed.trim() && Number.isFinite(number)) onChange(number);
    else setDraft(undefined);
  };
  return (
    <span className="animator-slider">
      <SliderReset label={parameter.label} disabled={value === defaultValue}
        onClick={() => onChange(defaultValue)} />
      <input
        type="range"
        aria-label={parameter.label}
        min={parameter.min}
        max={parameter.max}
        step={parameter.step}
        value={clamped}
        style={{ ["--fill" as string]: `${fill}%` }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <input
        className="number-field"
        aria-label={`${parameter.label} value`}
        inputMode="decimal"
        value={typed}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      {parameter.unit && (
        <span className="animator-unit">{parameter.unit}</span>
      )}
    </span>
  );
}

type Edit = (id: AnimatorParameter["id"], value: number) => void;

// Editing a slider should leave the other sliders and their inputs alone.
const ParameterRow = memo(function ParameterRow({ parameter, value, edit }: {
  parameter: AnimatorParameter;
  value: number;
  edit: RefObject<Edit>;
}) {
  return (
    <SettingRow label={parameter.label} help={parameter.description} stacked>
      <ValueSlider parameter={parameter} value={value} onChange={next => edit.current(parameter.id, next)} />
    </SettingRow>
  );
});

/** The Animator Behavior panel: saved presets, share codes, detail
 * level and live Custom tuning. */
export function AnimatorBehavior({
  animator = {},
  onChange,
  onBack,
}: {
  animator?: AnimatorSettings;
  onChange: (animator: AnimatorSettings) => void;
  onBack: () => void;
}) {
  const detail = ANIMATOR_DETAILS.includes(animator.detail as AnimatorDetail)
    ? animator.detail!
    : "Basic";
  const edit = useCommittedRef<Edit>((id, value) => onChange(setValue(animator, id, value)));
  const values = useMemo(() => animatorValues(animator), [animator]);
  const [name, setName] = useState("");
  const [feedback, setFeedback] = useState<Feedback>();
  const [presetToLoad, setPresetToLoad] = useState(animator.selected ?? "");
  useEffect(
    () => setPresetToLoad(animator.selected ?? ""),
    [animator.selected],
  );
  const placeholder = !presetToLoad;
  const options = useMemo(() => savedOptions(animator.saved, placeholder), [animator.saved, placeholder]);
  const { visible, groups } = useMemo(() => {
    const visible = visibleParameters(detail);
    const groups: Record<string, AnimatorParameter[]> = Object.create(null);
    for (const item of visible) (groups[item.group] ??= []).push(item);
    return { visible, groups: Object.entries(groups) };
  }, [detail]);
  const importFrom = (code: string) => {
    const result = importCode(animator, code.trim());
    onChange(result.settings);
    setFeedback({ message: `Imported ${result.name}.`, tone: "success" });
  };
  return (
    <div className="animator-behavior">
      <div className="animator-toolbar">
        <button className="pill outline" onClick={onBack}>
          Back
        </button>
        <button
          className="pill outline"
          onClick={() => onChange(randomize(animator, visible))}
        >
          Randomize
        </button>
      </div>
      <h3 className="animator-heading">Presets</h3>
      <SettingRow
        label="Saved preset"
        help="Loading a preset copies it into working Custom tuning."
      >
        <span className="animator-preset-control">
          <Dropdown
            className="settings-select"
            aria-label="Saved preset"
            value={presetToLoad}
            onChange={choice => setPresetToLoad(choice)}
            options={options} />
          <button
            className="pill outline"
            disabled={!presetToLoad}
            onClick={() => onChange(loadPreset(animator, presetToLoad))}
          >
            Load
          </button>
        </span>
      </SettingRow>
      <div className="animator-preset-actions">
        <input
          className="number-field animator-name"
          value={name}
          maxLength={80}
          placeholder="Preset name"
          aria-label="Preset name"
          onChange={(event) => setName(event.target.value)}
        />
        <button
          className="pill outline"
          disabled={!name.trim()}
          onClick={() => {
            onChange(savePreset(animator, name));
            setName("");
          }}
        >
          Save
        </button>
        <button
          className="pill outline"
          disabled={!presetToLoad || presetToLoad === DEFAULT_PRESET_ID}
          onClick={() => {
            onChange(deletePreset(animator, presetToLoad));
            setPresetToLoad("");
          }}
        >
          Delete Current
        </button>
        <button
          className="pill outline"
          onClick={() => {
            const shared = presetToLoad === DEFAULT_PRESET_ID
              ? { name: "Default", values: ANIMATOR_DEFAULTS }
              : savedPreset(animator, presetToLoad) ?? savedPreset(animator, animator.selected);
            const code = shareCode(shared?.name ?? name, shared ? shared.values : animator.custom);
            navigator.clipboard
              .writeText(code)
              .then(() => setFeedback({ message: "Preset copied to clipboard.", tone: "success" }))
              .catch(() => setFeedback({ message: "Couldn’t copy the preset.", tone: "error" }));
          }}
        >
          Share
        </button>
        <button
          className="pill outline"
          onClick={() => {
            // A code typed into the name box imports without the clipboard.
            if (/^SLA?P1:/.test(name.trim())) {
              try {
                importFrom(name);
                setName("");
              } catch (error) {
                setFeedback({ message: error instanceof Error ? error.message : "Couldn’t import the preset.", tone: "error" });
              }
              return;
            }
            readClipboard()
              .then((code) => {
                if (!code.trim())
                  throw new Error("Clipboard has no preset code.");
                importFrom(code);
              })
              .catch((error) => setFeedback({
                message: error instanceof Error ? error.message : "Couldn’t import the preset.", tone: "error",
              }));
          }}
        >
          Import
        </button>
      </div>
      {feedback && <FeedbackNotice className="animator-message" tone={feedback.tone}>{feedback.message}</FeedbackNotice>}
      <h3 className="animator-heading">Animator Behavior</h3>
      <SettingRow
        label="Detail level"
        help="Levels add controls; changing level never changes saved values."
      >
        <Dropdown
          className="settings-select"
          aria-label="Detail level"
          value={detail}
          onChange={choice =>
            onChange({
              ...animator,
              detail: choice as AnimatorDetail,
            })
          }
          options={detailOptions} />
      </SettingRow>
      <SettingRow
        label="Reset all to Default"
        help="Resets saved Custom tuning only."
      >
        <button
          className="pill outline"
          onClick={() => onChange(resetValues(animator))}
        >
          Reset all
        </button>
      </SettingRow>
      {groups.map(([group, parameters]) => (
        <Fragment key={group}>
          <h3 className="animator-heading">{group}</h3>
          {parameters.map(parameter => (
            <ParameterRow key={parameter.id} parameter={parameter} value={values[parameter.id]} edit={edit} />
          ))}
        </Fragment>
      ))}
      {(detail === "Full" || detail === "Full + Extras") && (
        <p className="setting-help">
          More Full controls will appear as renderer options are made
          configurable.
        </p>
      )}
    </div>
  );
}

/** Custom tuning beside the lyrics so each change shows live. */
export function AnimatorPanel({
  view,
  animator,
  onChange,
  onBack,
  onClose,
}: {
  view: Window;
  animator?: AnimatorSettings;
  onChange: (animator: AnimatorSettings) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      cancelImmediateEvent(event);
      onClose();
    };
    return listen(view.document, "keydown", closeOnEscape, true);
  }, [view, onClose]);
  return (
    <aside
      className="animator-panel lyrics-settings"
      role="dialog"
      aria-label="Animator Behavior"
    >
      <header className="animator-panel-header">
        <h2>Animator Behavior</h2>
        <button
          className="icon-button"
          title="Close Animator Behavior"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>
      <div className="settings-scroll-frame">
        <div className="animator-panel-body lyrics-settings-group overlay-scroll-content" ref={scroll}>
          <AnimatorBehavior animator={animator} onChange={onChange} onBack={onBack} />
        </div>
        <OverlayScrollbar scroll={scroll} label="Scroll animator settings" observeContent />
      </div>
    </aside>
  );
}
