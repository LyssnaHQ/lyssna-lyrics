class LiveSpectrumProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const { rows, interval, pauseBufferMs } = processorOptions;
    this.hop = sampleRate * interval / 1000;
    this.rows = rows;
    this.analyse = createSpectrumAnalyser(sampleRate, rows);
    this.ring = new Float32Array(SPECTRUM_WINDOW_SIZE);
    this.position = 0;
    this.amplitudes = new Float32Array(rows);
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
    this.nextSequence = undefined;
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
    this.nextSequence = undefined;
    this.ring.fill(0);
  }

  sendReplay() {
    if (!this.replayOffset) return;
    const capacity = this.replay.length;
    const samples = this.replay.subarray(0, this.replayOffset);
    this.port.postMessage({ id: this.id, firstFrame: this.replayStart, samples }, [samples.buffer]);
    this.replay = new Float32Array(capacity);
    this.replayOffset = 0;
  }

  sample(sequence) {
    const center = this.position + this.ring.length / 2;
    this.analyse(this.ring, this.ring, center, this.amplitudes, 0, this.ring.length - 1);
    this.port.postMessage({ sequence, amplitudes: this.amplitudes }, [this.amplitudes.buffer]);
    this.amplitudes = new Float32Array(this.rows);
  }

  process([input = []]) {
    const [left, right = left] = input;
    if (!left?.length) return true;
    this.blockFrames = left.length;
    if (this.id !== undefined && (this.nextSequence === undefined || currentFrame !== this.nextBlock)) {
      this.sendReplay();
      this.nextSequence = Math.ceil((currentFrame + this.ring.length) / this.hop - 0.5);
    }
    this.nextBlock = currentFrame + left.length;
    let nextFrame = Math.round((this.nextSequence + 0.5) * this.hop);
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
        if (this.id !== undefined) {
          this.nextSequence = Math.ceil((frame + this.ring.length) / this.hop - 0.5);
          nextFrame = Math.round((this.nextSequence + 0.5) * this.hop);
        }
      }
      if (this.id === undefined) continue;
      if (this.replayOffset === 0) this.replayStart = frame;
      this.replay[this.replayOffset++] = left[i];
      this.replay[this.replayOffset++] = right[i];
      if (this.replayOffset === this.replay.length) this.sendReplay();
      if (this.until !== undefined) continue;
      this.ring[this.position] = (left[i] + right[i]) / 2;
      this.position = (this.position + 1) & (this.ring.length - 1);
      if (currentFrame + i + 1 < nextFrame) continue;
      this.sample(this.nextSequence++);
      nextFrame = Math.round((this.nextSequence + 0.5) * this.hop);
    }
    return true;
  }
}

registerProcessor("lyssna-live-spectrum", LiveSpectrumProcessor);
