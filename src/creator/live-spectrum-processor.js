class LiveSpectrumProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const { pauseBufferMs } = processorOptions;
    this.replay = new Float32Array(Math.round(sampleRate / 10) * 2);
    this.replayOffset = 0;
    this.takes = [];
    this.preroll = new Float32Array(Math.round(sampleRate * pauseBufferMs / 1000) * 2);
    this.prerollOffset = 0;
    this.prerollLength = 0;
    this.port.onmessage = ({ data }) => this.control(data);
  }

  control({ id, until, resume, finishAt, drain }) {
    this.finishDue();
    // Playback controls describe the newest take, which may still be
    // waiting for the last block of the previous track.
    const latest = this.takes.at(-1);
    if (id === undefined && until !== undefined && latest) {
      latest.until = until;
      this.finishDue();
      return;
    }
    if (id !== undefined && latest && (finishAt > currentFrame || (resume && latest.until > currentFrame))) {
      if (finishAt > currentFrame) latest.until = finishAt;
      this.takes.push({ id });
      return;
    }
    // A seek or stop supersedes any queued transitions. Acknowledge
    // even a take that received no samples so its window can be released.
    while (this.takes.length) this.closeReplay();
    if (drain) this.port.postMessage({ drained: true });
    if (id === undefined) return;
    this.takes.push({ id });
    if (resume && this.prerollLength && Math.abs(this.prerollEnd - currentFrame) <= this.blockFrames) {
      const first = (this.prerollOffset - this.prerollLength + this.preroll.length) % this.preroll.length;
      const tail = this.preroll.subarray(first, first + this.prerollLength);
      const samples = new Float32Array(this.prerollLength);
      samples.set(tail);
      samples.set(this.preroll.subarray(0, this.prerollLength - tail.length), tail.length);
      this.port.postMessage({ id, firstFrame: this.prerollEnd - samples.length / 2, samples }, [samples.buffer]);
    }
  }

  finishDue() {
    while (this.takes[0]?.until <= currentFrame) this.closeReplay();
  }

  closeReplay() {
    this.sendReplay();
    this.port.postMessage({ closed: this.takes.shift().id });
  }

  sendReplay() {
    if (!this.replayOffset) return;
    const capacity = this.replay.length;
    const samples = this.replayOffset === capacity ? this.replay : this.replay.subarray(0, this.replayOffset);
    this.bufferPause(this.replayStart, samples);
    this.port.postMessage({ id: this.takes[0].id, firstFrame: this.replayStart, samples }, [samples.buffer]);
    this.replay = new Float32Array(capacity);
    this.replayOffset = 0;
  }

  process([input = []]) {
    const [left, right = left] = input;
    if (!left?.length) {
      this.sendReplay();
      this.finishDue();
      return true;
    }
    this.blockFrames = left.length;
    if (this.replayOffset && currentFrame !== this.nextBlock) this.sendReplay();
    this.nextBlock = currentFrame + left.length;

    // Include the exact block end. A paused source may never deliver
    // a following block to flush the last partial packet.
    let start = 0;
    while (this.takes[0]?.until <= this.nextBlock) {
      const split = Math.max(start, Math.ceil(this.takes[0].until - currentFrame));
      this.record(left, right, start, split);
      this.closeReplay();
      start = split;
    }
    if (this.takes.length) this.record(left, right, start, left.length);
    else if (start < left.length) this.bufferPause(currentFrame + start, left, right, start);
    return true;
  }

  // Copy already interleaved replay packets into the pause buffer just
  // before transfer. Only idle input needs its own stereo conversion.
  bufferPause(first, left, right, start = 0) {
    const capacity = this.preroll.length;
    if (!capacity) return;
    if (this.prerollEnd !== first) this.prerollLength = 0;
    const frames = right ? left.length - start : left.length / 2;
    const last = start + frames;
    let offset = this.prerollOffset;
    while (start < last) {
      const end = Math.min(last, start + (capacity - offset) / 2);
      if (right) offset = writeStereo(this.preroll, offset, left, right, start, end);
      else {
        this.preroll.set(start || end < last ? left.subarray(start * 2, end * 2) : left, offset);
        offset += (end - start) * 2;
      }
      if (offset === capacity) offset = 0;
      start = end;
    }
    this.prerollOffset = offset;
    this.prerollLength = Math.min(capacity, this.prerollLength + frames * 2);
    this.prerollEnd = first + frames;
  }

  record(left, right, start, end) {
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
