const clipFadeSeconds = 0.006;
const startLeadSeconds = 0.01;

export type EditorAudioClip = {
  read: (eventDeltaMs?: number) => number;
  stop: () => void;
  setLevel: (level: number) => void;
};

type ClipInput = {
  buffer: AudioBuffer;
  offsetMs: number;
  durationMs: number;
  rate: number;
  level: number;
  current: () => boolean;
  onEnd: () => void;
};

export async function scheduleEditorAudioClip(context: AudioContext, {
  buffer, offsetMs, durationMs, rate, level, current, onEnd,
}: ClipInput): Promise<EditorAudioClip | undefined> {
  if (!current() || !Number.isFinite(offsetMs) || offsetMs < 0 || !Number.isFinite(durationMs) || durationMs <= 0 ||
    !Number.isFinite(rate) || rate <= 0) return;

  const framesPerMs = buffer.sampleRate / 1000;
  const firstFrame = Math.round(offsetMs * framesPerMs);
  const endFrame = Math.round((offsetMs + durationMs) * framesPerMs);
  // Playback through the transport can cover a selection outside this buffer.
  if (firstFrame >= buffer.length || endFrame > buffer.length || firstFrame >= endFrame) return;

  if (context.state !== "running") await context.resume();
  if (!current()) return;

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  const envelope = context.createGain();
  const volume = context.createGain();
  volume.gain.value = Number.isFinite(level) ? Math.max(0, level) : 0;

  const sourceSeconds = (endFrame - firstFrame) / buffer.sampleRate;
  const playbackSeconds = sourceSeconds / rate;
  const fade = Math.min(clipFadeSeconds, playbackSeconds / 4);
  const start = context.currentTime + startLeadSeconds;
  const end = start + playbackSeconds;
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(1, start + fade);
  envelope.gain.setValueAtTime(1, end - fade);
  envelope.gain.linearRampToValueAtTime(0, end);

  // The source duration uses buffer time, while the gain ramps use output time.
  let stoppedAt: number | undefined;
  const read = (eventDeltaMs = 0) => stoppedAt ??
    Math.max(0, Math.min(sourceSeconds, (context.currentTime - start + eventDeltaMs / 1000) * rate)) * 1000;

  function disconnect(at: number) {
    stoppedAt = at;
    source.onended = null;
    source.disconnect();
    envelope.disconnect();
    volume.disconnect();
  }

  source.onended = () => {
    disconnect(sourceSeconds * 1000);
    if (current()) onEnd();
  };
  try {
    source.connect(envelope).connect(volume).connect(context.destination);
    source.start(start, firstFrame / buffer.sampleRate, sourceSeconds);
  } catch (error) {
    disconnect(0);
    throw error;
  }

  return {
    read,
    stop() {
      if (stoppedAt !== undefined) return;
      disconnect(read());
      source.stop();
    },
    setLevel(next) {
      if (stoppedAt === undefined && Number.isFinite(next) && next >= 0) {
        volume.gain.setTargetAtTime(next, context.currentTime, 0.008);
      }
    },
  };
}
