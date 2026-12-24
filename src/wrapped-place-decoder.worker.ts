import { BlobSource, EncodedPacketSink, Input, MP4 } from "mediabunny";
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
  return { lengthSize, sets };
}

function annexB(packet: Uint8Array, lengthSize: number, sets: Uint8Array[]) {
  const units = [...sets];
  for (let at = 0; at < packet.length;) {
    let length = 0;
    for (let i = 0; i < lengthSize; i++) length = length * 256 + packet[at++];
    if (!length || at + length > packet.length) throw new Error("Invalid AVC sample.");
    units.push(packet.subarray(at, at + length));
    at += length;
  }
  const data = new Uint8Array(units.reduce((sum, unit) => sum + startCode.length + unit.length, 0));
  let offset = 0;
  for (const unit of units) {
    data.set(startCode, offset);
    data.set(unit, offset + startCode.length);
    offset += startCode.length + unit.length;
  }
  return data;
}

async function* decode(decoder: Decoder, file: Blob) {
  const input = new Input({ formats: [MP4], source: new BlobSource(file) });
  const context = decoder.ok_decoder_create();
  const outputSize = decoder.ok_alloc(4);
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
    const track = await input.getPrimaryVideoTrack();
    const config = await track?.getDecoderConfig();
    const bytes = config?.description;
    if (!context || !outputSize || !track || !bytes) throw new Error("Can’t prepare the scene video.");
    const { lengthSize, sets } = avcParameters(ArrayBuffer.isView(bytes)
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes));
    for await (const packet of new EncodedPacketSink(track).packets()) {
      const data = annexB(packet.data, lengthSize, packet.type === "key" ? sets : []);
      const address = decoder.ok_alloc(data.length);
      if (!address) throw new Error("Can’t allocate a video sample.");
      new Uint8Array(decoder.memory.buffer, address, data.length).set(data);
      try { decoder.ok_decoder_decode(context, address, data.length, BigInt(Math.round(packet.timestamp * 1_000_000))); }
      finally { decoder.ok_free(address); }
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
    decoder.ok_free(outputSize);
    decoder.ok_decoder_destroy(context);
    input.dispose();
  }
}

let decoder: Promise<Decoder> | undefined;
let frames: AsyncGenerator<VideoFrame> | undefined;
globalThis.onmessage = async ({ data }: MessageEvent<Blob | null>) => {
  try {
    if (data) {
      await frames?.return(undefined);
      frames = decode(await (decoder ??= loadDecoder()), data);
    }
    const result = await frames?.next();
    if (result?.value) {
      (globalThis as unknown as Worker).postMessage(result.value, [result.value]);
    } else globalThis.postMessage(null);
  } catch {
    globalThis.postMessage("decode-error");
  }
};
