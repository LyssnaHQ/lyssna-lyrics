// Single-disk ZIP, method 0 (stored). The export worker already produces
// complete files and adds them in order, so it needs no compression queue.
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;
const UTF8 = 1 << 11;
const encoder = new TextEncoder();

// Slice-by-8 CRC-32. Each successive table advances a byte's contribution
// through one more zero byte, so eight lookups can run independently.
const crcTable = new Uint32Array(8 * 256);
for (let byte = 0; byte < 256; byte++) {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++)
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  crcTable[byte] = crc;
}
for (let i = 256; i < crcTable.length; i++) {
  const crc = crcTable[i - 256];
  crcTable[i] = (crc >>> 8) ^ crcTable[crc & 255];
}

function updateCrc(crc: number, bytes: Uint8Array) {
  let i = 0;
  if (bytes.length >= 8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (; i + 8 <= bytes.length; i += 8) {
      const first = crc ^ view.getUint32(i, true);
      const last = view.getUint32(i + 4, true);
      crc = crcTable[7 * 256 + (first & 255)] ^
        crcTable[6 * 256 + ((first >>> 8) & 255)] ^
        crcTable[5 * 256 + ((first >>> 16) & 255)] ^
        crcTable[4 * 256 + (first >>> 24)] ^
        crcTable[3 * 256 + (last & 255)] ^
        crcTable[2 * 256 + ((last >>> 8) & 255)] ^
        crcTable[256 + ((last >>> 16) & 255)] ^
        crcTable[last >>> 24];
    }
  }
  for (; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  return crc;
}

async function checksum(blob: Blob) {
  const reader = blob.stream().getReader();
  let crc = MAX32;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return (crc ^ MAX32) >>> 0;
      crc = updateCrc(crc, value);
    }
  } finally {
    reader.releaseLock();
  }
}

// All ZIP records use little-endian fields. Only metadata goes through JS.
class RecordWriter {
  #offset = 0;
  readonly #view: DataView<ArrayBuffer>;

  constructor(length: number) {
    this.#view = new DataView(new ArrayBuffer(length));
  }

  u8(value: number) {
    this.#view.setUint8(this.#offset++, value);
  }

  u16(value: number) {
    this.#view.setUint16(this.#offset, value, true);
    this.#offset += 2;
  }

  u32(value: number) {
    this.#view.setUint32(this.#offset, value, true);
    this.#offset += 4;
  }

  u64(value: number) {
    this.#view.setBigUint64(this.#offset, BigInt(value), true);
    this.#offset += 8;
  }

  bytes(value: Uint8Array) {
    new Uint8Array(this.#view.buffer, this.#offset, value.length).set(value);
    this.#offset += value.length;
  }

  finish() {
    if (this.#offset !== this.#view.byteLength) throw new Error("Invalid ZIP record length.");
    return this.#view.buffer;
  }
}

type Entry = { name: Uint8Array; size: number; crc: number; date: Date; offset: number };

function header({ name, size, crc, date, offset }: Entry, central: boolean) {
  // ZIP64 fields appear only for saturated sizes or offsets, in that order.
  const wideSize = size >= MAX32;
  const wideOffset = central && offset >= MAX32;
  const wideBytes = (wideSize ? 16 : 0) + (wideOffset ? 8 : 0);
  const extra = (wideBytes ? 4 + wideBytes : 0) + 9;
  const record = new RecordWriter((central ? 46 : 30) + name.length + extra);
  record.u32(central ? 0x02014b50 : 0x04034b50);
  if (central) record.u16(45); // Created by ZIP 4.5 on a DOS-compatible host.
  record.u16(wideBytes ? 45 : 20);
  record.u16(UTF8);
  record.u16(0);
  record.u16((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1));
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  record.u16(((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate());
  record.u32(crc);
  record.u32(Math.min(size, MAX32));
  record.u32(Math.min(size, MAX32));
  record.u16(name.length);
  record.u16(extra);
  if (central) {
    record.u16(0); // Comment length
    record.u16(0); // Disk
    record.u16(0); // Internal attributes
    record.u32(0); // External attributes
    record.u32(Math.min(offset, MAX32));
  }
  record.bytes(name);
  if (wideBytes) {
    record.u16(1);
    record.u16(wideBytes);
    if (wideSize) {
      record.u64(size);
      record.u64(size);
    }
    if (wideOffset) record.u64(offset);
  }
  record.u16(0x5455); // Extended timestamp, UTC modification time
  record.u16(5);
  record.u8(1);
  record.u32(Math.floor(date.getTime() / 1000));
  return record.finish();
}

function endOfDirectory(count: number, size: number, offset: number) {
  const wide = count >= MAX16 || size >= MAX32 || offset >= MAX32;
  const record = new RecordWriter(wide ? 56 + 20 + 22 : 22);
  if (wide) {
    record.u32(0x06064b50); // ZIP64 end of central directory
    record.u64(44);
    record.u16(45);
    record.u16(45);
    record.u32(0);
    record.u32(0);
    record.u64(count);
    record.u64(count);
    record.u64(size);
    record.u64(offset);
    record.u32(0x07064b50); // ZIP64 locator
    record.u32(0);
    record.u64(offset + size);
    record.u32(1);
  }
  record.u32(0x06054b50);
  record.u16(0);
  record.u16(0);
  record.u16(Math.min(count, MAX16));
  record.u16(Math.min(count, MAX16));
  record.u32(Math.min(size, MAX32));
  record.u32(Math.min(offset, MAX32));
  record.u16(0);
  return record.finish();
}

export class StoredZip {
  readonly #files: BlobPart[] = [];
  readonly #directory: ArrayBuffer[] = [];
  #offset = 0;

  async add(path: string, blob: Blob, savedAt?: number) {
    const name = encoder.encode(path);
    if (name.length > MAX16) throw new Error("Export filename too long.");
    const date = savedAt ? new Date(savedAt) : new Date();
    const entry = { name, size: blob.size, crc: await checksum(blob), date, offset: this.#offset };
    const local = header(entry, false);
    this.#directory.push(header(entry, true));
    this.#files.push(local, blob);
    this.#offset += local.byteLength + blob.size;
  }

  close() {
    const size = this.#directory.reduce((sum, record) => sum + record.byteLength, 0);
    const end = endOfDirectory(this.#directory.length, size, this.#offset);
    return new Blob([...this.#files, ...this.#directory, end], { type: "application/zip" });
  }
}
