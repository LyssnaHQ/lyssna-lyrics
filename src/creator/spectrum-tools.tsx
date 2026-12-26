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
function tool(Icon: LucideIcon, label: string, accessibleLabel = label) {
  const image = <Icon size={15} aria-hidden="true" />;
  const caption = <span>{label}</span>;
  return (props: ComponentPropsWithRef<"button">, active = false) => (
    <button type="button" className={spectrumToolClass(active)} aria-label={accessibleLabel} {...props}>
      {image} {caption}
    </button>
  );
}

export function createSpectrumTools() {
  return {
    zoomOut: tool(ZoomOut, "Zoom out", "Zoom out of the spectrogram"),
    zoomIn: tool(ZoomIn, "Zoom in", "Zoom in on the spectrogram"),
    allLines: tool(Eye, "Show every line"),
    chosenLines: tool(EyeOff, "Show every line"),
    follow: tool(ArrowRightToLine, "Follow playback"),
    center: tool(Crosshair, "Center playhead"),
    voice: tool(MicVocal, "Voice view"),
    logPitch: tool(Music2, "Log pitch"),
    logVolume: tool(SlidersHorizontal, "Log volume"),
    colors: tool(Settings2, "Colors", "Spectrogram colors"),
  };
}
