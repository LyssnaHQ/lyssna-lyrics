const cdn = "https://cdn.jsdelivr.net/npm/";
const onnx = "onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/dist/";

async function download(path, sha256) {
  const url = cdn + path;
  const cache = await self.caches?.open("lyssna-dj-voice-v1").catch(() => undefined);
  const cached = await cache?.match(url).catch(() => undefined);
  const response = cached ?? await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(75_000) });
  if (!response.ok) throw new Error("Speech engine download failed");
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") !== sha256) {
    await cache?.delete(url).catch(() => {});
    throw new Error("Speech engine integrity check failed");
  }
  if (!cached) await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

function moduleURL(bytes) {
  return URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
}

async function prepare() {
  const [runtime, onnxRuntime, wasmBinary] = await Promise.all([
    download("@huggingface/transformers@3.8.1/dist/transformers.min.js", "aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa"),
    download(onnx + "ort.wasm.min.mjs", "0cb5ac5be2c414d5b9e361f857108630c6d6e24a5ab9be3cf5f761de55289e94"),
    download(onnx + "ort-wasm-simd-threaded.wasm", "f061472c6e77d6d50d079aacdc0ff9b63fee287ddd2cbf46cf62438d3891de2b"),
  ]);
  const module = moduleURL(runtime);
  const ortModule = moduleURL(onnxRuntime);
  try {
    const ort = await import(ortModule);
    Object.assign(ort.env.wasm, {
      numThreads: 1, proxy: false, initTimeout: 15_000,
      wasmPaths: { mjs: cdn + onnx + "ort-wasm-simd-threaded.mjs" }, wasmBinary,
    });
    // Use the CPU-only runtime. Its glue module needs a network URL in Spotify's webview.
    globalThis[Symbol.for("onnxruntime")] = ort;
    const { env, pipeline } = await import(module);
    env.allowLocalModels = false;
    return await pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
      device: "auto",
      session_options: { executionProviders: ["wasm"] },
      dtype: "q8",
      revision: "79fb389fc764e7c395bd330e9531d9d32ada7049",
    });
  } finally {
    URL.revokeObjectURL(module);
    URL.revokeObjectURL(ortModule);
  }
}

let recognizer;
self.onmessage = async ({ data: samples }) => {
  try {
    if (!samples) {
      recognizer = await prepare();
      self.postMessage({ ready: true });
      return;
    }
    // Only model and runtime downloads use the network. The audio stays in this worker.
    const result = await recognizer(samples, { max_new_tokens: 96 });
    self.postMessage({ text: result.text.trim() });
  } catch (error) {
    self.postMessage({ error: true, detail: error instanceof Error ? error.message : String(error) });
  }
};
