import type { ComponentPropsWithRef } from "react";
import {
  ArrowRightToLine, Crosshair, Eye, EyeOff, MicVocal, Music2, Settings2, SlidersHorizontal,
  ZoomIn, ZoomOut, type LucideIcon,
} from "lucide-react";

export function spectrumToolClass(active: boolean) {
  return active ? "ttml-spectrum-tool lyssna-editor-audio-picker on" : "ttml-spectrum-tool lyssna-editor-audio-picker";
}

// Reuse both children during playhead updates. Only the button state and
// callbacks depend on the current viewport, audio and recording status.
function toolContent(Icon: LucideIcon, label: string) {
  return <><Icon size={15} aria-hidden="true" /> <span>{label}</span></>;
}

function tool(Icon: LucideIcon, label: string, accessibleLabel: string) {
  const content = toolContent(Icon, label);
  return (props: ComponentPropsWithRef<"button">, active = false) => (
    <button type="button" className={spectrumToolClass(active)} aria-label={accessibleLabel} title={label} {...props}>
      {content}
    </button>
  );
}

function toggle(Icon: LucideIcon, label: string, highlight = true) {
  const content = toolContent(Icon, label);
  return (pressed: boolean, title: string, onClick: () => void, disabled?: boolean) => (
    <button type="button" className={spectrumToolClass(highlight && pressed)} aria-label={label}
      aria-pressed={pressed} title={title} onClick={onClick} disabled={disabled}>
      {content}
    </button>
  );
}

export function createSpectrumTools() {
  return {
    zoomOut: tool(ZoomOut, "Zoom out", "Zoom out of the spectrogram"),
    zoomIn: tool(ZoomIn, "Zoom in", "Zoom in on the spectrogram"),
    allLines: toggle(Eye, "Show every line"),
    chosenLines: toggle(EyeOff, "Show every line"),
    follow: toggle(ArrowRightToLine, "Follow playback"),
    center: toggle(Crosshair, "Center playhead"),
    voice: toggle(MicVocal, "Voice view"),
    logPitch: toggle(Music2, "Log pitch", false),
    logVolume: toggle(SlidersHorizontal, "Log volume", false),
    colors: tool(Settings2, "Colors", "Spectrogram colors"),
  };
}
