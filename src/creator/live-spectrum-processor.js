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
    this.bufferPause(left, right);

    // Split only the block that crosses a stop or a track boundary.
    if (this.until <= this.nextBlock - 1) {
      const split = Math.max(0, Math.ceil(this.until - currentFrame));
      this.record(left, right, 0, split);
      this.closeReplay();
      this.id = this.nextId;
      this.nextId = undefined;
      this.record(left, right, split, left.length);
    } else {
      this.record(left, right, 0, left.length);
    }
    return true;
  }

  // Keep only the last pauseBufferMs. The main thread trims requested
  // preroll to the allowed recording window and song clock.
  bufferPause(left, right) {
    const capacity = this.preroll.length;
    if (!capacity) return;
    if (this.prerollEnd !== currentFrame) this.prerollLength = 0;
    let offset = this.prerollOffset;
    for (let start = 0; start < left.length;) {
      const end = Math.min(left.length, start + (capacity - offset) / 2);
      offset = writeStereo(this.preroll, offset, left, right, start, end);
      if (offset === capacity) offset = 0;
      start = end;
    }
    this.prerollOffset = offset;
    this.prerollLength = Math.min(capacity, this.prerollLength + left.length * 2);
    this.prerollEnd = this.nextBlock;
  }

  record(left, right, start, end) {
    if (this.id === undefined) return;
    while (start < end) {
      if (!this.replayOffset) this.replayStart = currentFrame + start;
      const limit = Math.min(end, start + (this.replay.length - this.replayOffset) / 2);
      this.replayOffset = writeStereo(this.replay, this.replayOffset, left, right, start, limit);
      if (this.replayOffset === this.replay.length) this.sendReplay();
      start = limit;
    }
  }
}

function writeStereo(target, offset, left, right, start, end) {
  for (let i = start; i < end; i++) {
    target[offset++] = left[i];
    target[offset++] = right[i];
  }
  return offset;
}

registerProcessor("lyssna-live-spectrum", LiveSpectrumProcessor);
