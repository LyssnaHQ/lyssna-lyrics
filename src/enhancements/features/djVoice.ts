import { preventDefault } from "../../listen";
import { startScriptWorker } from "../../inline-assets";
import inputSource from "./dj-voice-input.js?inline-script";
import workerSource from "./dj-voice-worker.js?inline-script";

export type DJVoiceStage = "permission" | "preparing" | "listening" | "transcribing";

type WorkerReply = { ready?: boolean; text?: string; error?: boolean };

const sampleRate = 16_000;
const maxInputSeconds = 18;
const noInputSeconds = 8;
const speechThreshold = 0.008;
const speechEndSeconds = 1;

export function djVoiceAvailable() {
  return typeof navigator.mediaDevices?.getUserMedia === "function" && typeof Worker === "function" &&
    typeof AudioWorkletNode === "function" && typeof WebAssembly === "object";
}

function scriptURL(source: string) {
  return URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
}

function runWorker(worker: Worker, signal: AbortSignal, samples?: Float32Array<ArrayBuffer>) {
  return new Promise<WorkerReply>((resolve, reject) => {
    signal.throwIfAborted();
    const failure = () => new Error(samples ? "Couldn’t transcribe the request. Try again or type it."
      : "Couldn’t load the on-device speech model. Try again or type your request.");
    const done = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.onmessage = worker.onerror = null;
    };
    const fail = (reason: unknown) => { done(); reject(reason); };
    const abort = () => fail(signal.reason);
    const timeout = window.setTimeout(() => fail(failure()), samples ? 30_000 : 85_000);
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      done();
      if (data.error) reject(failure());
      else resolve(data);
    };
    worker.onerror = event => { preventDefault(event); fail(failure()); };
    signal.addEventListener("abort", abort, { once: true });
    worker.postMessage(samples ?? null, samples ? [samples.buffer] : []);
  });
}

async function recordSpeech(stream: MediaStream, signal: AbortSignal, listening: () => void, level: (level: number) => void) {
  const audio = new AudioContext({ sampleRate });
  const url = scriptURL(inputSource);
  try {
    await audio.audioWorklet.addModule(url);
    signal.throwIfAborted();
    const input = new AudioWorkletNode(audio, "lyssna-dj-voice-input", { channelCount: 1, channelCountMode: "explicit" });
    const source = audio.createMediaStreamSource(stream);
    // The worklet reads the mic and produces silence. Connecting its output keeps it processing.
    source.connect(input).connect(audio.destination);
    void audio.resume().catch(() => {});
    return await new Promise<Float32Array<ArrayBuffer>>((resolve, reject) => {
      const samples = new Float32Array(maxInputSeconds * sampleRate);
      let written = 0;
      let firstVoice = 0;
      let lastVoice = 0;
      let voiced = 0;
      const noInput = () => new Error("No speech reached Spotify. Check your microphone and input level.");
      const clean = () => {
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
        input.port.onmessage = null;
        input.port.close();
      };
      const fail = (reason: unknown) => { clean(); reject(reason); };
      const abort = () => fail(signal.reason);
      const timeout = window.setTimeout(() => fail(noInput()), (maxInputSeconds + 2) * 1000);
      signal.addEventListener("abort", abort, { once: true });
      input.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        const block = data.subarray(0, samples.length - written);
        samples.set(block, written);
        written += block.length;
        const rms = Math.sqrt(block.reduce((sum, sample) => sum + sample * sample, 0) / block.length);
        level(Math.min(1, rms * 6));
        if (rms >= speechThreshold) {
          firstVoice ||= written;
          lastVoice = written;
          voiced += block.length;
        }
        if (voiced >= sampleRate * 0.18 && (written === samples.length || written - lastVoice >= sampleRate * speechEndSeconds)) {
          clean();
          resolve(samples.slice(Math.max(0, firstVoice - sampleRate * 0.4), Math.min(written, lastVoice + sampleRate * 0.2)));
        } else if (written === samples.length || (voiced < sampleRate * 0.18 && written >= sampleRate * noInputSeconds)) {
          fail(noInput());
        }
      };
      listening();
    });
  } finally {
    URL.revokeObjectURL(url);
    void audio.close().catch(() => {});
  }
}

export async function recognizeDJPrompt(cancelled: AbortSignal, stage: (stage: DJVoiceStage) => void, level: (level: number) => void) {
  const session = new AbortController();
  const signal = AbortSignal.any([cancelled, session.signal]);
  signal.throwIfAborted();
  let stream: MediaStream | undefined;
  let worker: Worker | undefined;
  let closed = false;
  const closeMicrophone = () => {
    closed = true;
    stream?.getTracks().forEach(track => track.stop());
  };
  signal.addEventListener("abort", closeMicrophone, { once: true });
  try {
    worker = startScriptWorker(workerSource);
    const microphone = navigator.mediaDevices.getUserMedia({
      audio: { channelCount: { ideal: 1 }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    }).then(acquired => {
      if (closed) acquired.getTracks().forEach(track => track.stop());
      else {
        stream = acquired;
        stage("preparing");
      }
      return acquired;
    }, (error: unknown) => {
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
      throw new Error(denied ? "Microphone access was denied. Check Spotify’s microphone permissions."
        : "No microphone was available. Check your input device and Spotify’s microphone permissions.");
    });
    const recording = microphone.then(async acquired => {
      signal.throwIfAborted();
      const samples = await recordSpeech(acquired, signal, () => stage("listening"), level);
      closeMicrophone();
      stage("transcribing");
      return samples;
    });
    const [samples] = await Promise.all([recording, runWorker(worker, signal)]);
    signal.throwIfAborted();
    const { text } = await runWorker(worker, signal, samples);
    if (!text) throw new Error("DJ couldn’t recognize speech. Try again or type your request.");
    return text;
  } finally {
    session.abort();
    worker?.terminate();
  }
}
