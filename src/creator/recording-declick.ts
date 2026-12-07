// Old recordings do not retain join positions. Look for an isolated step
// between smooth samples instead of filtering the whole recording.
export function repairRecordingClicks(chunks: Uint8Array[], sampleRate: number, bytesPerSample: number) {
  const bytesPerFrame = bytesPerSample * 2;
  const fadeFrames = Math.max(2, Math.round(sampleRate / 1000));
  const probeFrames = Math.min(12, fadeFrames - 1);
  const weights = Array.from({ length: fadeFrames }, (_, frame) => (1 + Math.cos(Math.PI * frame / (fadeFrames - 1))) / 4);
  const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const views = chunks.map(viewOf);
  const mostSignificantBytes = bytesPerSample - 2;
  const minimumStep = 128; // About 0.4% of full scale, measured in 16-bit units.
  const maxValue = bytesPerSample === 3 ? 0x7fffff : 0x7fff;

  for (let index = 0; index < views.length; index++) {
    const view = views[index];
    const previous = views[index - 1];
    const next = views[index + 1];
    const frames = view.byteLength / bytesPerFrame;
    const before = (previous?.byteLength ?? 0) / bytesPerFrame;
    const after = (next?.byteLength ?? 0) / bytesPerFrame;
    const first = Math.max(0, fadeFrames - before);
    const last = Math.min(frames - 1, frames + after - fadeFrames);
    if (first > last) continue;

    function sample(frame: number, channel: number, correction?: number) {
      const source = frame < 0 ? previous : frame >= frames ? next : view;
      const offset = (frame < 0 ? before + frame : frame >= frames ? frame - frames : frame) * bytesPerFrame + channel * bytesPerSample;
      const high = source.getInt16(offset + mostSignificantBytes, true);
      const value = bytesPerSample === 3 ? (high << 8) + source.getUint8(offset) : high;
      if (correction !== undefined) {
        const adjusted = Math.max(-maxValue - 1, Math.min(maxValue, Math.round(value + correction)));
        if (bytesPerSample === 3) source.setUint8(offset, adjusted & 0xff);
        source.setInt16(offset + mostSignificantBytes, adjusted >> (mostSignificantBytes * 8), true);
      }
      return value;
    }

    function isolatedStep(frame: number, channel: number) {
      const start = sample(frame - 1, channel);
      const end = sample(frame, channel);
      const jump = Math.abs(end - start);
      let left = start;
      let right = end;
      let leftSlope = 0;
      let rightSlope = 0;
      for (let distance = 1; distance <= probeFrames; distance++) {
        const earlier = sample(frame - 1 - distance, channel);
        const later = sample(frame + distance, channel);
        leftSlope = Math.max(leftSlope, Math.abs(left - earlier));
        rightSlope = Math.max(rightSlope, Math.abs(right - later));
        if (jump <= 8 * Math.max(leftSlope, rightSlope)) return false;
        left = earlier;
        right = later;
      }
      // Leave true silence at the edges of missing audio alone.
      return (start !== 0 || leftSlope > 0) && (end !== 0 || rightSlope > 0);
    }

    for (let frame = first; frame <= last; frame++) {
      const at = frame * bytesPerFrame + mostSignificantBytes;
      const prior = frame ? view : previous;
      const priorAt = (frame ? at : prior.byteLength + at) - bytesPerFrame;
      const left = Math.abs(view.getInt16(at, true) - prior.getInt16(priorAt, true));
      const right = Math.abs(view.getInt16(at + bytesPerSample, true) - prior.getInt16(priorAt + bytesPerSample, true));
      if (!(left >= minimumStep && isolatedStep(frame, 0)) && !(right >= minimumStep && isolatedStep(frame, 1))) continue;

      // Match the surrounding slope with a short correction on each side.
      // Every sample stays at its original timestamp.
      for (let channel = 0; channel < 2; channel++) {
        const left = sample(frame - 1, channel);
        const right = sample(frame, channel);
        const slope = (left - sample(frame - 2, channel) + sample(frame + 1, channel) - right) / 2;
        const step = right - left - slope;
        for (let distance = 0; distance < fadeFrames; distance++) {
          const correction = step * weights[distance];
          sample(frame - 1 - distance, channel, correction);
          sample(frame + distance, channel, -correction);
        }
      }
      frame += fadeFrames - 1;
    }
  }
}
