import { avcStream } from "./fragmented-avc";
import { assetLoader } from "./optional-assets";

const videoDecoder = assetLoader("@enaium/openh264-kmp@1.0.1-fixed.2.7.0/openh264_wasm.wasm",
  "sha256-ATTkkY8BOZy8H+iKzVImkq5w2jkYaeRRK4HCUG0gHWY=", "npm");

type Decoder = {
  memory: WebAssembly.Memory;
  _initialize(): void;
  ok_alloc(size: number): number;
  ok_free(pointer: number): void;
  ok_decoder_create(): number;
  ok_decoder_destroy(context: number): void;
  ok_decoder_decode(context: number, data: number, length: number, timestamp: bigint): number;
  ok_decoder_flush(context: number): number;
  ok_decoder_frame_blob(context: number, size: number): number;
};

async function loadDecoder() {
  const bytes = await videoDecoder();
  let decoder: Decoder;
  const view = () => new DataView(decoder.memory.buffer);
  const { instance } = await WebAssembly.instantiate(bytes, {
    env: { emscripten_notify_memory_growth() {}, __syscall_unlinkat: () => -1, __syscall_renameat: () => -1 },
    wasi_snapshot_preview1: {
      fd_write(_fd: number, iovs: number, count: number, written: number) {
        let length = 0;
        for (let at = 0; at < count; at++) length += view().getUint32(iovs + at * 8 + 4, true);
        view().setUint32(written, length, true);
        return 0;
      },
      fd_read: () => 8, fd_seek: () => 8, fd_close: () => 0,
      clock_time_get(_clock: number, _precision: bigint, out: number) {
        view().setBigUint64(out, BigInt(Math.round(performance.now() * 1_000_000)), true);
        return 0;
      },
      environ_sizes_get(count: number, size: number) {
        view().setUint32(count, 0, true);
        view().setUint32(size, 0, true);
        return 0;
      },
      environ_get: () => 0,
    },
  });
  decoder = instance.exports as unknown as Decoder;
  decoder._initialize();
  return decoder;
}

const startCode = Uint8Array.of(0, 0, 0, 1);

function avcParameters(bytes: Uint8Array) {
  const lengthSize = (bytes[4] & 3) + 1;
  let at = 6;
  const sets: Uint8Array[] = [];
  const readSets = (count: number) => {
    for (let n = 0; n < count; n++) {
      const length = bytes[at] * 256 + bytes[at + 1];
      at += 2;
      if (!length || at + length > bytes.length) throw new Error("Invalid AVC configuration.");
      sets.push(bytes.subarray(at, at + length));
      at += length;
    }
  };
  if (bytes.length < 7 || bytes[0] !== 1) throw new Error("Missing AVC configuration.");
  readSets(bytes[5] & 31);
  readSets(bytes[at++]);
  const prefix = new Uint8Array(sets.reduce((size, set) => size + 4 + set.length, 0));
  let offset = 0;
  for (const set of sets) {
    prefix.set(startCode, offset);
    prefix.set(set, offset + 4);
    offset += 4 + set.length;
  }
  return { lengthSize, prefix };
}

// MP4 uses length-prefixed units. OpenH264 accepts Annex B start codes.
// Rewrite the prefixes in decoder scratch space, keeping the source for replay.
function writeSample(packet: Uint8Array, lengthSize: number, prefix: Uint8Array | undefined,
  reserve: (size: number) => Uint8Array) {
  const offset = prefix?.length ?? 0;
  const readLength = (at: number) => {
    let size = 0;
    for (let i = 0; i < lengthSize; i++) size = size * 256 + packet[at + i];
    if (!size || at + lengthSize + size > packet.length) throw new Error("Invalid AVC sample.");
    return size;
  };
  // The common four-byte format keeps its original size. Shorter lengths
  // need an extra pass to count the bytes added by expanding each prefix.
  let size = offset + packet.length;
  if (lengthSize < 4) {
    for (let at = 0; at < packet.length; at += lengthSize + readLength(at)) size += 4 - lengthSize;
  }
  const output = reserve(size);
  if (prefix) output.set(prefix);
  if (lengthSize === 4) output.set(packet, offset);
  let dest = offset;
  for (let at = 0; at < packet.length;) {
    const length = readLength(at);
    output.set(startCode, dest);
    at += lengthSize;
    if (lengthSize < 4) output.set(packet.subarray(at, at + length), dest + 4);
    dest += length + 4;
    at += length;
  }
  return size;
}

function* decode(decoder: Decoder, input: ReturnType<typeof avcStream>) {
  const context = decoder.ok_decoder_create();
  const outputSize = decoder.ok_alloc(4);
  let capacity = 0;
  let address = 0;
  function reserve(size: number) {
    if (size > capacity) {
      if (address) decoder.ok_free(address);
      capacity = size;
      address = decoder.ok_alloc(capacity);
      if (!address) throw new Error("Cannot allocate a video sample.");
    }
    // Decoder calls can grow WebAssembly memory and detach earlier views.
    return new Uint8Array(decoder.memory.buffer, address, size);
  }
  let timestamp = 0;
  let frameDuration = 40_000;

  function frame() {
    const address = decoder.ok_decoder_frame_blob(context, outputSize);
    if (!address) return;
    const header = new DataView(decoder.memory.buffer, address, 64);
    const width = header.getUint32(8, true);
    const height = header.getUint32(12, true);
    const size = header.getUint32(56, true);
    const pixels = new Uint8Array(decoder.memory.buffer, address + 64, size);
    const result = new VideoFrame(pixels, {
      format: "I420", codedWidth: width, codedHeight: height, timestamp, duration: frameDuration,
    });
    timestamp += frameDuration;
    return result;
  }

  try {
    if (!context || !outputSize) throw new Error("Could not prepare the scene video.");
    const { lengthSize, prefix } = avcParameters(input.description);
    for (const packet of input.packets()) {
      const size = writeSample(packet.data, lengthSize, packet.key ? prefix : undefined, reserve);
      decoder.ok_decoder_decode(context, address, size, BigInt(Math.round(packet.timestamp * 1_000_000)));
      if (packet.duration > 0) frameDuration = Math.round(packet.duration * 1_000_000);
      const image = frame();
      if (image) yield image;
    }
    for (let pending = 0; pending < 32 && decoder.ok_decoder_flush(context) === 1; pending++) {
      const image = frame();
      if (!image) break;
      yield image;
    }
  } finally {
    if (address) decoder.ok_free(address);
    decoder.ok_free(outputSize);
    decoder.ok_decoder_destroy(context);
  }
}

let decoder: Promise<Decoder> | undefined;
let frames: Generator<VideoFrame> | undefined;
let scene: ReturnType<typeof avcStream> | undefined;
globalThis.onmessage = async ({ data }: MessageEvent<ArrayBuffer[] | "replay" | null>) => {
  try {
    if (data) {
      frames?.return(undefined);
      if (data !== "replay") scene = avcStream(data);
      if (!scene) throw new Error("Missing video segments.");
      frames = decode(await (decoder ??= loadDecoder()), scene);
    }
    const result = frames?.next();
    if (result?.value) {
      (globalThis as unknown as Worker).postMessage(result.value, [result.value]);
    } else globalThis.postMessage(null);
  } catch {
    globalThis.postMessage("decode-error");
  }
};
