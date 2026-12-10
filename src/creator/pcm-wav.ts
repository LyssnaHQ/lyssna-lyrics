export function pcmWavHeader(frames: number, sampleRate: number, bytesPerSample: number, channels: number) {
  const bytesPerFrame = channels * bytesPerSample;
  const byteLength = frames * bytesPerFrame;
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, 36 + byteLength, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // PCM
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * bytesPerFrame, true);
  header.setUint16(32, bytesPerFrame, true);
  header.setUint16(34, bytesPerSample * 8, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, byteLength, true);
  return header.buffer;
}
