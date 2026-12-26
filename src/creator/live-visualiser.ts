import { spectrumBars } from "../lyssna/visualiser-frame";
import { createSpectrumAnalyser, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis.js";
import { LIVE_ROWS } from "./spectrum-storage";

export const signalFloor = 10 ** (-120 / 20);

export function createLiveSampler(analyser: AnalyserNode, inspect: (samples: Float32Array) => void) {
  const samples = new Float32Array(SPECTRUM_WINDOW_SIZE);
  const amplitudes = new Float32Array(LIVE_ROWS);
  const analyse = createSpectrumAnalyser(analyser.context.sampleRate, LIVE_ROWS);
  let heard = false;
  return (bars: Uint8Array) => {
    analyser.getFloatTimeDomainData(samples);
    inspect(samples);
    analyse(samples, samples, samples.length / 2, amplitudes);
    // Keep estimated levels until the first signal reaches the analyser.
    if (!heard) {
      let peak = 0;
      for (let row = 0; row < LIVE_ROWS; row++) peak = Math.max(peak, amplitudes[row]);
      if (peak <= signalFloor) return false;
      heard = true;
    }
    spectrumBars(bars, amplitudes);
    return true;
  };
}
