type SpeechResult = { isFinal: boolean; 0?: { transcript: string } };
type LocalRecognition = {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
};
type SpeechOptions = { langs: string[]; processLocally: true };
type SpeechRecognition = {
  new(): LocalRecognition;
  available(options: SpeechOptions): Promise<"available" | "downloadable" | "downloading" | "unavailable">;
  install(options: SpeechOptions): Promise<boolean>;
};
export type DJVoiceStage = "preparing" | "listening" | "transcribing";

export function localDJRecognition() {
  const view = window as Window & { SpeechRecognition?: SpeechRecognition; webkitSpeechRecognition?: SpeechRecognition };
  const engine = view.SpeechRecognition ?? view.webkitSpeechRecognition;
  if (typeof engine === "function" && typeof engine.available === "function" &&
      typeof engine.install === "function" && "processLocally" in engine.prototype) return engine;
}

const language = "en-US";
const speechErrors: Record<string, string> = {
  "audio-capture": "No microphone was available. Check your input device and Spotify’s microphone permissions.",
  "not-allowed": "Microphone access was denied. Check Spotify’s microphone permissions.",
  "service-not-allowed": "On-device voice recognition isn’t available in this Spotify client.",
  "language-not-supported": "On-device English voice recognition isn’t available in this Spotify client.",
  "no-speech": "DJ didn’t hear a request. Try again.",
};

export async function recognizeDJPrompt(engine: SpeechRecognition, signal: AbortSignal, stage: (stage: DJVoiceStage) => void) {
  const options: SpeechOptions = { langs: [language], processLocally: true };
  const availability = await engine.available(options);
  signal.throwIfAborted();
  if (availability === "unavailable") throw new Error(speechErrors["language-not-supported"]);
  if (availability !== "available" && !await engine.install(options)) {
    throw new Error("Couldn’t install Spotify’s on-device speech language pack. You can still type a request.");
  }
  signal.throwIfAborted();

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
      recognition.onstart = recognition.onspeechend = recognition.onresult = recognition.onerror = recognition.onend = null;
    };
    const fail = (reason: unknown) => {
      clean();
      recognition.abort();
      reject(reason);
    };
    const abort = () => fail(signal.reason);
    const timeout = window.setTimeout(() => fail(new Error("Voice request timed out. Try a shorter request.")), 30_000);

    recognition.onstart = () => stage("listening");
    recognition.onspeechend = () => stage("transcribing");
    recognition.onresult = ({ results }) => {
      transcript = Array.from(results)
        .filter(result => result.isFinal)
        .map(result => result[0]?.transcript)
        .join(" ").trim();
    };
    recognition.onerror = ({ error }) => fail(new Error(speechErrors[error] ?? "Couldn’t recognize your request. Try again or type it."));
    recognition.onend = () => {
      clean();
      if (transcript) resolve(transcript);
      else reject(new Error(speechErrors["no-speech"]));
    };
    signal.addEventListener("abort", abort, { once: true });
    try { recognition.start(); }
    catch (error) { fail(error); }
  });
}
