import asset from "./romanization-asset.json";

type Engine = {
  memory: WebAssembly.Memory;
  prepare_input(length: number): number;
  romanize(): number;
  output_ptr(): number;
};
type Request = { id: number; request: string; root?: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
let standard: Promise<Engine> | undefined;

async function download(url: string, sha256: string, privateCopy = false) {
  const response = await fetch(url, {
    credentials: "omit", signal: AbortSignal.timeout(20_000),
    redirect: privateCopy ? "error" : "follow", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Romanization engine HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, value => value.toString(16).padStart(2, "0")).join("") !== sha256) {
    throw new Error("Romanization engine integrity check failed");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const { instance } = await WebAssembly.instantiateStreaming(
    new Response(stream, { headers: { "Content-Type": "application/wasm" } }),
  );
  return instance.exports as Engine;
}

async function loadStandard() {
  const repo = "LyssnaHQ/lyssna-lyrics";
  let lastError;
  for (const url of [
    `https://cdn.jsdelivr.net/gh/${repo}@master/${asset.path}`,
    `https://cdn.jsdelivr.net/gh/${repo}@canary/${asset.path}`,
    `https://raw.githubusercontent.com/${repo}/master/${asset.path}`,
    `https://raw.githubusercontent.com/${repo}/canary/${asset.path}`,
  ]) {
    try {
      return await download(url, asset.sha256);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const digests = import.meta.env.LYSSNA_PRIVATE_ENGINE as string[] | undefined;
const engines: Promise<Engine>[] = [];
let root: string | undefined;

function standardEngine() {
  return standard ??= loadStandard();
}

function privateEngine(root: string, index: number) {
  if (standard) return standard;
  const digest = digests![index];
  const name = "lyric-romanize-" + digest.slice(0, 12) + ".wasm.gz";
  return engines[index] ??= download(root + name, digest, true).catch(standardEngine);
}

// This hint only affects the first download. Rust checks the actual lyrics
// and timed words and requests the correct dictionary if the hint was wrong.
function dictionary(request: string) {
  if (digests!.length === 1) return 0;
  if (/[\u3041-\u3096\u30a1-\u30fa]/.test(request)) return 2;
  return /\p{Script=Han}/u.test(request) ? 1 : 0;
}

function read(wasm: Engine, input: Uint8Array) {
  const offset = wasm.prepare_input(input.length);
  new Uint8Array(wasm.memory.buffer, offset, input.length).set(input);
  const length = wasm.romanize();
  if (length <= 0) return length;
  return decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.output_ptr(), length));
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const { id, request } = data;
  try {
    if (digests) root ??= data.root;
    const engine = digests && root ? privateEngine(root, dictionary(request)) : standardEngine();
    const input = encoder.encode(request);
    let lines = read(await engine, input);
    if (digests && root && typeof lines === "number" && lines < 0) {
      lines = read(await privateEngine(root, -lines), input);
    }
    self.postMessage({ id, lines: typeof lines === "string" ? lines : null });
  } catch {
    self.postMessage({ id, lines: null });
  }
};
