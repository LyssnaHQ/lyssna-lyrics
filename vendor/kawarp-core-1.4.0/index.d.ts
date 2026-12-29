// Lyssna's subset of @kawarp/core 1.4.0.
export default class Kawarp {
  constructor(canvas: HTMLCanvasElement, onStartError?: () => void);
  readonly pendingShaders: Promise<void> | undefined;
  readonly hasImage: boolean;
  readonly fading: boolean;
  cancelImage(): void;
  loadImage(src: string): Promise<boolean>;
  loadImageElement(source: HTMLCanvasElement): void;
  loadVideo(video: HTMLVideoElement, options: {
    sampleWidth: 72 | 96;
    sampleHeight: 96 | 128;
    onError: (error: unknown) => void;
  }): void;
  unloadVideo(): void;
  pause(): void;
  restart(sampleVideo: boolean): void;
  renderFrame(): void;
  dispose(): void;
}
