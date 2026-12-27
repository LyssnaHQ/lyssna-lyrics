import { decompress } from "../inline-assets";
import type { ReadingMessage } from "./romanization-client";
import { engineParts } from "./romanization-parts";
import asset from "./romanization-asset.json";

type Engine = {
  memory: WebAssembly.Memory;
  prepare_input(length: number): number;
  romanize(): number;
  output_ptr(): number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
let standard: Promise<Engine> | undefined;

async function download(url: string, sha256: string, privateCopy = false) {
  const response = await fetch(url, {
    credentials: "omit", signal: AbortSignal.timeout(20_000),
    redirect: specs && privateCopy ? "error" : "follow", referrerPolicy: "no-referrer",
    // Private names are content-addressed and every response is verified.
    cache: specs && privateCopy ? "force-cache" : "default",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, value => value.toString(16).padStart(2, "0")).join("") !== sha256) {
    throw new Error("Engine digest mismatch");
  }
  return new Uint8Array(bytes);
}

async function instantiate(...parts: BufferSource[]) {
  const response = decompress(...parts);
  response.headers.set("Content-Type", "application/wasm");
  const { instance } = await WebAssembly.instantiateStreaming(response);
  return instance.exports as Engine;
}

async function loadStandard() {
  const repo = "LyssnaHQ/lyssna-lyrics";
  let lastError;
  for (const origin of [`https://cdn.jsdelivr.net/gh/${repo}@`, `https://raw.githubusercontent.com/${repo}/`]) {
    for (const ref of ["master", "canary"]) {
      try {
        return await instantiate(await download(origin + ref + "/" + asset.path, asset.sha256));
      } catch (error) {
        lastError = error;
      }
    }
  }
  throw lastError;
}

type EngineSpec = string | [code: string, dictionary: string, ...sizes: number[]];
const specs = import.meta.env.LYSSNA_PRIVATE_ENGINE as EngineSpec[] | undefined;
const engines: Promise<Engine>[] = [];
let root: string | undefined;

function standardEngine() {
  return standard ??= loadStandard();
}

async function loadPrivate(root: string, spec: EngineSpec) {
  const fetchPart = (digest: string, extension = ".bin") =>
    download(root + "lyric-romanize-" + digest.slice(0, 12) + extension, digest, true);
  if (typeof spec === "string") return instantiate(await fetchPart(spec, ".wasm.gz"));
  const [code, dictionary, ...sizes] = spec;
  const [body, data] = await Promise.all([fetchPart(code), fetchPart(dictionary)]);
  return instantiate(...engineParts(body, data, sizes));
}

function privateEngine(root: string, index: number) {
  if (standard) return standard;
  return engines[index] ??= loadPrivate(root, specs![index]).catch(standardEngine);
}

// This hint only affects the first download. Rust checks the actual lyrics
// and timed words and requests the correct dictionary if the hint was wrong.
function dictionary(request: string) {
  if (specs!.length === 1) return 0;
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

self.onmessage = async ({ data }: MessageEvent<ReadingMessage>) => {
  const { id, request } = data;
  try {
    if (specs) root ??= data.root;
    const engine = specs && root ? privateEngine(root, data.supplied ? 0 : dictionary(request)) : standardEngine();
    const input = encoder.encode(request);
    let lines = read(await engine, input);
    if (specs && root && typeof lines === "number" && lines < 0) {
      lines = read(await privateEngine(root, -lines), input);
    }
    self.postMessage({ id, lines: typeof lines === "string" ? lines : null });
  } catch {
    self.postMessage({ id, lines: null });
  }
};
