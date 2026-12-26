// Lyssna's subset of @kawarp/core 1.4.0.
export default class Kawarp {
  constructor(canvas: HTMLCanvasElement, saturation: number);
  readonly transitionDuration: number;
  setOptions(options: { warpIntensity: number; animationSpeed: number; saturation: number }): void;
  cancelImage(): void;
  loadImage(src: string): Promise<boolean>;
  loadImageElement(source: HTMLCanvasElement): void;
  loadVideo(video: HTMLVideoElement, options: {
    sampleWidth: number;
    sampleHeight: number;
    frameRate: number;
    smoothing: number;
    onError: (error: unknown) => void;
  }): void;
  unloadVideo(): void;
  resize(): void;
  restart(sampleVideo: boolean): void;
  renderFrame(): void;
  dispose(): void;
}
