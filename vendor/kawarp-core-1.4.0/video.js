// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// Follow foreground playback at 15 samples per second. Let fast cuts
// ease into the background between uploads, independent of the warp clock.
const VIDEO_INTERVAL_MS = 1000 / 15;
const VIDEO_SMOOTHING_MS = 100;
// A media-time jump larger than this between frames is a seek, not playback.
const VIDEO_SEEK_THRESHOLD_SECONDS = 0.25;
// Time constants after the last video frame before easing snaps and goes idle
const VIDEO_SMOOTHING_SETTLE_RESPONSES = 8;
// Avoid reallocating video input buffers on quick window switches.
const INPUT_IDLE_MS = 30_000;

// A sample can be waiting for reduction, waiting for blur or easing
// between the previous and current colors. Zero means the frame settled.
const PENDING = 1;
const REDUCED = 2;
const EASING = 3;

// Each video owns its callbacks, sampling clock and intermediate textures.
// The renderer keeps the last displayed album when the video is detached.
export class VideoSampler {
    #engine;
    #options = null;
    #callbackId = null;
    #uploadTexture = null;
    #stages = [];
    #idleTimer;
    // The output shader reads these two blurred colors and the weight
    // of the older one when advance() returns this sampler.
    from = null;
    to = null;
    weight = null;
    #blendStart = 0;
    #step = 0;
    #smoothing = 0;
    #smoothedAt = 0;
    // Ideal time of the last sample on the fixed cadence
    #sampleSlot = Number.NEGATIVE_INFINITY;
    // Width zero invalidates all stages until the next nonempty frame.
    #sourceWidth = 0;
    #sourceHeight;
    #frameTime;
    #mediaTime;
    #frameShown = false;
    #framePending = false;

    constructor(engine, video) {
        if (typeof video.requestVideoFrameCallback !== "function") {
            throw new Error("Video sources require requestVideoFrameCallback");
        }
        this.#engine = engine;
        this.video = video;
    }
    configure(options) {
        const previous = this.#options;
        const first = !previous;
        if (first || options.sampleWidth !== previous.sampleWidth ||
            options.sampleHeight !== previous.sampleHeight) {
            this.#sourceWidth = 0;
        }
        this.#options = options;
        this.#requestFrame();
        if (first || (!this.#sourceWidth && this.video.paused)) {
            // The clock presents new sources immediately after attaching.
            this.#processFrame(performance.now(), this.video.currentTime, !first);
        }
    }
    // Keep the album and easing endpoints. If playback stopped between
    // upload and draw, save the small color map for a delayed first draw.
    releaseWhenIdle() {
        if (this.#idleTimer || !this.#uploadTexture) return;
        this.#idleTimer = setTimeout(this.#releaseInput, INPUT_IDLE_MS);
    }
    #releaseInput = () => {
        this.#idleTimer = undefined;
        const engine = this.#engine;
        try {
            if (this.#smoothing === PENDING) {
                // Give the GPU one sample interval to finish this reduction.
                // A new frame can still cancel the release.
                engine.downsample(this.#uploadTexture, this.#stages, true);
                this.#smoothing = REDUCED;
                this.#idleTimer = setTimeout(this.#releaseInput, VIDEO_INTERVAL_MS);
                return;
            }
            engine.deleteTexture(this.#uploadTexture);
            this.#uploadTexture = null;
            engine.setStageStorage(this.#stages, false, this.#smoothing === REDUCED);
        } catch (error) {
            this.#fail(error);
        }
    };
    #cancelRelease() {
        if (!this.#idleTimer) return;
        clearTimeout(this.#idleTimer);
        this.#idleTimer = undefined;
    }
    #stopListening() {
        if (this.#callbackId !== null) {
            this.video.cancelVideoFrameCallback(this.#callbackId);
            this.#callbackId = null;
        }
        this.video.removeEventListener("pause", this.#requestFrame);
    }
    suspend() {
        this.#stopListening();
        this.#framePending = true;
        this.releaseWhenIdle();
    }
    dispose(keepFrame) {
        this.#stopListening();
        this.#cancelRelease();
        if (!keepFrame) this.weight = null;
        this.#releaseTargets();
        if (this.#uploadTexture) this.#engine.deleteTexture(this.#uploadTexture);
    }
    restart(now) {
        this.video.removeEventListener("pause", this.#requestFrame);
        this.#requestFrame();
        if (this.#framePending) {
            this.#framePending = false;
            this.#processFrame(now, this.video.currentTime);
        }
    }
    #requestFrame = () => {
        if (this.#callbackId === null && this.#engine.sampler === this)
            this.#callbackId = this.video.requestVideoFrameCallback(this.#handleFrame);
    };
    #handleFrame = (now, metadata) => {
        if (this.#callbackId === null) return;
        this.#callbackId = null;
        const video = this.video;
        const paused = video.paused;
        // While stopped, wake on pause so a paused seek still redraws.
        if (!this.#engine.isPlaying && !paused) {
            this.#framePending = true;
            video.addEventListener("pause", this.#requestFrame, {
                once: true,
            });
            return;
        }
        this.#requestFrame();
        // Allow some jitter without halving the rate. Paused seeks draw immediately.
        if (!paused && now < this.#sampleSlot + VIDEO_INTERVAL_MS * 0.75)
            return;
        this.#processFrame(now, metadata.mediaTime, true, paused);
    };
    #seeked(now, mediaTime) {
        const expected = (now - this.#frameTime) / 1000 * this.video.playbackRate;
        return Math.abs(mediaTime - this.#mediaTime - expected) > VIDEO_SEEK_THRESHOLD_SECONDS;
    }
    #processFrame(now, mediaTime, drawIfStopped, paused) {
        const engine = this.#engine;
        const video = this.video;
        if (video.readyState < video.HAVE_CURRENT_DATA) return;
        const { videoWidth, videoHeight } = video;
        if (!videoWidth || !videoHeight) return;
        try {
            this.#cancelRelease();
            const reset = this.#prepareTargets(videoWidth, videoHeight);
            paused ??= video.paused;
            const snap = reset || !engine.isPlaying || paused || this.#seeked(now, mediaTime);
            if (!snap && !this.to)
                this.#prepareSmoothing();
            this.#uploadTexture ??= engine.createTexture();
            engine.upload(video, this.#uploadTexture);
            // Advance on a fixed cadence. Restart after falling behind.
            this.#sampleSlot = now - this.#sampleSlot > VIDEO_INTERVAL_MS * 2
                ? now
                : this.#sampleSlot + VIDEO_INTERVAL_MS;
            this.#frameTime = now;
            this.#mediaTime = mediaTime;
            if (snap) {
                this.#showFrame();
            } else {
                if (!this.#smoothing)
                    this.#smoothedAt = now;
                this.#smoothing = PENDING;
            }
            // Paused seeks have no animation loop to display the new frame.
            if (drawIfStopped && !engine.isPlaying) engine.render();
            if (paused) this.releaseWhenIdle();
        } catch (error) {
            this.#fail(error);
        }
    }
    #fail(error) {
        const { onError } = this.#options;
        this.#engine.unloadVideo();
        onError?.(error);
    }
    // Easing per animation frame keeps a low frame rate source from stepping
    advance(timestamp) {
        const engine = this.#engine;
        if (!this.#smoothing) return;
        // Blur once per visible sample. Between samples the blur is linear,
        // so blend the blurred endpoints using the total elapsed time.
        // Keep the last shown color as the fixed start to avoid rounding
        // the result back into the history on every animation frame.
        if (this.#smoothing !== EASING) {
            // A newer upload can replace a sample before this draw.
            // With no new upload, reuse the color map saved at idle.
            try {
                const source = this.#smoothing === PENDING ? this.#uploadTexture : null;
                const frame = engine.downsample(source, this.#stages);
                const mixed = this.#storeMix();
                engine.blurSourceInto(frame, this.to, mixed);
            } catch (error) {
                return this.#fail(error);
            }
            this.#smoothing = EASING;
            const from = engine.album;
            engine.album = this.from;
            this.from = from;
            this.#blendStart = this.#smoothedAt;
        }
        if (timestamp - this.#frameTime >= VIDEO_SMOOTHING_MS * VIDEO_SMOOTHING_SETTLE_RESPONSES) {
            // The texture already contains the final color.
            this.weight = null;
            const spare = engine.album;
            engine.album = this.to;
            this.to = spare;
            this.#smoothing = 0;
            return;
        }
        const elapsedMs = Math.max(0, timestamp - this.#blendStart);
        this.#smoothedAt = timestamp;
        this.weight = Math.exp(-elapsedMs / VIDEO_SMOOTHING_MS);
        // A simultaneous cover fade needs both texture units for itself.
        if (engine.fading) this.#storeMix();
        else return this;
    }
    // Between samples the output shader can mix the two endpoints directly.
    // Tell the blur whether this pass set its viewport and changed programs.
    #storeMix() {
        if (this.weight === null) return false;
        const engine = this.#engine;
        engine.blendInto(this.from, this.to, engine.album, 1 - this.weight, this.#step);
        this.weight = null;
        return true;
    }
    // Seeks and replacements draw immediately without easing.
    #showFrame() {
        this.weight = null;
        this.#smoothing = 0;
        const engine = this.#engine;
        const frame = engine.downsample(this.#uploadTexture, this.#stages);
        if (this.#frameShown) {
            engine.blurSourceInto(frame, engine.album);
        } else {
            this.#frameShown = true;
            engine.cancelImage();
            // A stopped instance cannot animate a crossfade.
            engine.processNewImage(frame, engine.isPlaying);
        }
    }
    // Resuming a matching source keeps its color history. A new shape resets it.
    #prepareTargets(videoWidth, videoHeight) {
        const engine = this.#engine;
        if (videoWidth === this.#sourceWidth && videoHeight === this.#sourceHeight) {
            if (!this.#uploadTexture) {
                // The final target still holds its sample until the next upload.
                engine.setStageStorage(this.#stages, true, this.#smoothing === REDUCED);
            }
            return false;
        }
        this.#releaseTargets();
        const { sampleWidth, sampleHeight } = this.#options;
        let width = videoWidth;
        let height = videoHeight;
        do {
            // Merge two reductions when the first exactly halves both
            // axes and the result would still need a second reduction.
            const pair = width % 2 === 0 && height % 2 === 0 &&
                width >= sampleWidth * 2 && height >= sampleHeight * 2 &&
                (width > sampleWidth * 2 || height > sampleHeight * 2);
            const scale = pair ? 4 : 2;
            const target = engine.createFramebuffer(
                Math.max(sampleWidth, Math.ceil(width / scale)),
                Math.max(sampleHeight, Math.ceil(height / scale)));
            // At exactly 4:1 the four ordinary taps already average a
            // 4 x 4 block. Otherwise reconstruct the omitted half-size
            // grid in the resize shader, including its clamped edges.
            if (pair && (width !== target.width * 4 || height !== target.height * 4)) {
                target.halfWidth = width / 2;
                target.halfHeight = height / 2;
            }
            this.#stages.push(target);
            width = target.width;
            height = target.height;
        } while (width > sampleWidth || height > sampleHeight);
        this.#sourceWidth = videoWidth;
        this.#sourceHeight = videoHeight;
        return true;
    }
    // Allocate history only when easing between samples. A paused seek
    // can already have scratch space from its initial blur.
    #prepareSmoothing() {
        const engine = this.#engine;
        this.to = engine.createAlbumTarget();
        this.from ??= engine.createAlbumTarget();
        // Largest half-float spacing below 1, or a threshold halfway
        // between one and two 8-bit levels to allow sampling roundoff.
        this.#step = engine.halfFloatType ? 1 / 2048 : 1.5 / 255;
    }
    #releaseTargets() {
        this.#storeMix();
        const engine = this.#engine;
        for (const target of this.#stages) engine.deleteFramebuffer(target);
        if (this.to) engine.deleteFramebuffer(this.to);
        if (this.from) engine.deleteFramebuffer(this.from);
        this.from = null;
        this.#stages.length = 0;
        this.to = null;
        this.#smoothing = 0;
    }
}
