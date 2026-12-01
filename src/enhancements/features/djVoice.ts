type SpeechResult = { isFinal: boolean; 0?: { transcript: string } };
type LocalRecognition = {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  onaudiostart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track: MediaStreamTrack): void;
  abort(): void;
};
type SpeechOptions = { langs: string[]; processLocally: true };
type SpeechRecognition = {
  new(): LocalRecognition;
  available(options: SpeechOptions): Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  install(options: SpeechOptions): Promise<boolean>;
};
export type DJVoiceStage = "permission" | "preparing" | "listening" | "transcribing";

export function localDJRecognition() {
  const view = window as Window & { SpeechRecognition?: SpeechRecognition; webkitSpeechRecognition?: SpeechRecognition };
  const engine = view.SpeechRecognition ?? view.webkitSpeechRecognition;
  if (typeof navigator.mediaDevices?.getUserMedia === "function" && typeof engine === "function" && typeof engine.available === "function" &&
      typeof engine.install === "function" && "processLocally" in engine.prototype) return engine;
}

const language = "en-US";
const speechErrors: Record<string, string> = {
  "audio-capture": "No microphone was available. Check your input device and Spotify’s microphone permissions.",
  "not-allowed": "Microphone access was denied. Check Spotify’s microphone permissions.",
  "service-not-allowed": "On-device voice recognition isn’t available in this Spotify client.",
  "language-not-supported": "On-device English voice recognition isn’t available in this Spotify client.",
};

async function prepareSpeech(engine: SpeechRecognition, signal: AbortSignal) {
  const options: SpeechOptions = { langs: [language], processLocally: true };
  const availability = await engine.available(options);
  signal.throwIfAborted();
  if (availability === "unavailable") throw new Error(speechErrors["language-not-supported"]);
  if (availability !== "available" && !await engine.install(options)) {
    throw new Error("Couldn’t install Spotify’s on-device speech language pack. You can still type a request.");
  }
}

function monitorInput(stream: MediaStream, level: (level: number) => void) {
  let audio: AudioContext | undefined;
  try {
    const context = audio = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    void context.resume().catch(() => {});
    const timer = window.setInterval(() => {
      if (context.state !== "running") return;
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      level(Math.min(1, rms * 6));
    }, 80);
    return () => {
      window.clearInterval(timer);
      source.disconnect();
      void context.close().catch(() => {});
    };
  } catch {
    void audio?.close().catch(() => {});
  }
}

export async function recognizeDJPrompt(engine: SpeechRecognition, signal: AbortSignal, stage: (stage: DJVoiceStage) => void,
  level: (level: number) => void) {
  let stream: MediaStream | undefined;
  let stopMeter: (() => void) | undefined;
  let closed = false;
  const closeMicrophone = () => {
    closed = true;
    stopMeter?.();
    stream?.getTracks().forEach(track => track.stop());
    stopMeter = undefined;
    stream = undefined;
  };
  signal.addEventListener("abort", closeMicrophone, { once: true });
  try {
    const microphone = navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: { ideal: 1 }, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    } }).then(acquired => {
      if (closed) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      stage("preparing");
      return acquired.getAudioTracks()[0];
    }, (error: unknown) => {
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
      throw new Error(denied ? speechErrors["not-allowed"] : speechErrors["audio-capture"]);
    });
    const [track] = await Promise.all([microphone, prepareSpeech(engine, signal)]);
    signal.throwIfAborted();
    if (!track || !stream) throw new Error(speechErrors["audio-capture"]);
    let heardInput: boolean | undefined;
    stopMeter = monitorInput(stream, (value) => {
      heardInput = heardInput === true || value > 0.025;
      level(value);
    });
    const noSpeech = () => new Error(heardInput === false
      ? "No sound reached Spotify. Check your default microphone and input level."
      : "DJ couldn’t recognize speech. Try again or type your request.");
    return await transcribeTrack(engine, track, signal, stage, noSpeech);
  } finally {
    signal.removeEventListener("abort", closeMicrophone);
    closeMicrophone();
  }
}

function transcribeTrack(engine: SpeechRecognition, track: MediaStreamTrack, signal: AbortSignal,
  stage: (stage: DJVoiceStage) => void, noSpeech: () => Error) {
  const recognition = new engine();
  recognition.lang = language;
  recognition.processLocally = true;
  recognition.continuous = false;
  recognition.interimResults = false;

  return new Promise<string>((resolve, reject) => {
    let transcript = "";
    const clean = () => {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      recognition.onaudiostart = recognition.onspeechend = recognition.onresult = recognition.onerror = recognition.onend = null;
    };
    const fail = (reason: unknown) => {
      clean();
      recognition.abort();
      reject(reason);
    };
    const abort = () => fail(signal.reason);
    const timeout = window.setTimeout(() => fail(new Error("Voice request timed out. Try a shorter request.")), 30_000);

    recognition.onaudiostart = () => stage("listening");
    recognition.onspeechend = () => stage("transcribing");
    recognition.onresult = ({ results }) => {
      transcript = Array.from(results)
        .filter(result => result.isFinal)
        .map(result => result[0]?.transcript)
        .join(" ").trim();
    };
    recognition.onerror = ({ error }) => fail(error === "no-speech" ? noSpeech()
      : new Error(speechErrors[error] ?? "Couldn’t recognize your request. Try again or type it."));
    recognition.onend = () => {
      clean();
      if (transcript) resolve(transcript);
      else reject(noSpeech());
    };
    signal.addEventListener("abort", abort, { once: true });
    try { recognition.start(track); }
    catch (error) { fail(error); }
  });
}
