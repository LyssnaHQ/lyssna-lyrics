import { quantizePcm24 } from "./pcm24";
export const opusSampleRate = 48_000;
const channels = 2;
const packetDuration = 20_000;

export type OpusRecording = {
  bytes: Uint8Array<ArrayBuffer>;
  packetSizes: Uint16Array<ArrayBuffer>;
  description: Uint8Array<ArrayBuffer>;
};

// Pre-V4 recordings may contain compressed tiles.
export async function decodeRecordingOpus(recording: OpusRecording, frames: number) {
  const pcm = new Uint8Array(frames * channels * 3);
  let written = 0;
  let plane: Float32Array<ArrayBuffer> | undefined;
  const decoder = new AudioDecoder({
    output(audio) {
      try {
        const count = Math.min(frames - written, audio.numberOfFrames);
        if (count <= 0) return;
        if (!plane || plane.length < count) plane = new Float32Array(count);
        for (let channel = 0; channel < channels; channel++) {
          audio.copyTo(plane, { planeIndex: channel, frameCount: count, format: "f32-planar" });
          for (let frame = 0; frame < count; frame++) {
            const offset = ((written + frame) * channels + channel) * 3;
            const sample = quantizePcm24(plane[frame]);
            pcm[offset] = sample;
            pcm[offset + 1] = sample >> 8;
            pcm[offset + 2] = sample >> 16;
          }
        }
        written += count;
      } finally { audio.close(); }
    },
    error() { /* flush rejects if the client cannot decode the tile. */ },
  });
  try {
    decoder.configure({ codec: "opus", sampleRate: opusSampleRate, numberOfChannels: channels, description: recording.description });
    let offset = 0;
    let timestamp = 0;
    for (const size of recording.packetSizes) {
      decoder.decode(new EncodedAudioChunk({ type: "key", timestamp, duration: packetDuration,
        data: recording.bytes.subarray(offset, offset + size) }));
      offset += size;
      timestamp += packetDuration;
    }
    await decoder.flush();
    if (written !== frames) throw new Error("Couldn’t decode the full Opus recording segment.");
    return pcm;
  } finally { if (decoder.state !== "closed") decoder.close(); }
}
