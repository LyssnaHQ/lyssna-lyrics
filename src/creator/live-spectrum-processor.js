class LiveSpectrumProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const { pauseBufferMs } = processorOptions;
    this.replay = new Float32Array(Math.round(sampleRate / 10) * 2);
    this.replayOffset = 0;
    this.preroll = new Float32Array(Math.round(sampleRate * pauseBufferMs / 1000) * 2);
    this.prerollOffset = 0;
    this.prerollLength = 0;
    this.port.onmessage = ({ data }) => this.control(data);
  }

  control({ id, until, resume, finishAt }) {
    this.nextId = undefined;
    if (this.id !== undefined && finishAt > currentFrame) {
      this.until = finishAt;
      this.nextId = id;
      return;
    }
    if (until !== undefined && this.id !== undefined) {
      this.until = until;
      if (currentFrame >= until) this.closeReplay();
      return;
    }
    this.closeReplay();
    this.id = id;
    if (resume && this.prerollLength && Math.abs(this.prerollEnd - currentFrame) <= this.blockFrames) {
      const first = (this.prerollOffset - this.prerollLength + this.preroll.length) % this.preroll.length;
      const tail = this.preroll.subarray(first, first + this.prerollLength);
      const samples = new Float32Array(this.prerollLength);
      samples.set(tail);
      samples.set(this.preroll.subarray(0, this.prerollLength - tail.length), tail.length);
      this.port.postMessage({ id, firstFrame: this.prerollEnd - samples.length / 2, samples }, [samples.buffer]);
    }
  }

  closeReplay() {
    if (this.id === undefined) return;
    this.sendReplay();
    this.port.postMessage({ closed: this.id });
    this.id = undefined;
    this.until = undefined;
  }

  sendReplay() {
    if (!this.replayOffset) return;
    const capacity = this.replay.length;
    const samples = this.replay.subarray(0, this.replayOffset);
    this.port.postMessage({ id: this.id, firstFrame: this.replayStart, samples }, [samples.buffer]);
    this.replay = new Float32Array(capacity);
    this.replayOffset = 0;
  }

  process([input = []]) {
    const [left, right = left] = input;
    if (!left?.length) return true;
    this.blockFrames = left.length;
    if (this.id !== undefined && currentFrame !== this.nextBlock) this.sendReplay();
    this.nextBlock = currentFrame + left.length;
    for (let i = 0; i < left.length; i++) {
      const frame = currentFrame + i;
      // Keep only the last pauseBufferMs in RAM. The main thread trims
      // requested preroll to the allowed recording window and song clock.
      if (this.prerollEnd !== frame) this.prerollLength = 0;
      this.preroll[this.prerollOffset] = left[i];
      this.preroll[this.prerollOffset + 1] = right[i];
      this.prerollOffset = (this.prerollOffset + 2) % this.preroll.length;
      this.prerollLength = Math.min(this.preroll.length, this.prerollLength + 2);
      this.prerollEnd = frame + 1;
      if (this.until !== undefined && frame >= this.until) {
        this.closeReplay();
        this.id = this.nextId;
        this.nextId = undefined;
      }
      if (this.id === undefined) continue;
      if (this.replayOffset === 0) this.replayStart = frame;
      this.replay[this.replayOffset++] = left[i];
      this.replay[this.replayOffset++] = right[i];
      if (this.replayOffset === this.replay.length) this.sendReplay();
    }
    return true;
  }
}

registerProcessor("lyssna-live-spectrum", LiveSpectrumProcessor);
