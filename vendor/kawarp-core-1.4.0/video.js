// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// Follow foreground playback at 15 samples per second. Let fast cuts
// ease into the background between uploads, independent of the warp clock.
const VIDEO_INTERVAL_MS = 1000 / 15;
const VIDEO_SMOOTHING_MS = 100;
// A media-time jump larger than this between frames is a seek, not playback.
const VIDEO_SEEK_THRESHOLD_SECONDS = 0.25;
// Time constants after the last video frame before easing snaps and goes idle
const VIDEO_SMOOTHING_SETTLE_RESPONSES = 8;

// Each video owns its callbacks, sampling clock and intermediate textures.
// The renderer keeps the last displayed album when the video is detached.
export class VideoSampler {
    #engine;
    #options = null;
    #callbackId = null;
    #uploadTexture = null;
    #stages = [];
    // The output shader reads these two blurred colors and the weight
    // of the older one when advance() returns this sampler.
    from = null;
    to = null;
    weight = null;
    #blendStart = 0;
    #step = 0;
    // A pending sample points to the upload texture. Once shown it
    // points to the blur target until the next sample or settling.
    #smoothingTarget = null;
    #smoothedAt = 0;
    // Ideal time of the last sample on the fixed cadence
    #sampleSlot = Number.NEGATIVE_INFINITY;
    // Width zero invalidates all stages until the next nonempty frame.
    #sourceWidth = 0;
    #sourceHeight = 0;
    #frameTime = 0;
    #mediaTime = 0;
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
        const first = !this.#options;
        if (first || options.sampleWidth !== this.#options.sampleWidth ||
            options.sampleHeight !== this.#options.sampleHeight) {
            this.#sourceWidth = 0;
        }
        this.#options = options;
        this.#requestFrame();
        const video = this.video;
        if (video.readyState >= video.HAVE_CURRENT_DATA &&
            (first || (video.paused && !this.#sourceWidth))) {
            // The clock presents new sources immediately after attaching.
            this.#processFrame(performance.now(), video.currentTime, !first);
        }
    }
    suspend() {
        if (this.#callbackId !== null) {
            this.video.cancelVideoFrameCallback(this.#callbackId);
            this.#callbackId = null;
        }
        this.video.removeEventListener("pause", this.#requestFrame);
        this.#framePending = true;
    }
    dispose(keepFrame) {
        this.suspend();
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
        // While stopped, wake on pause so a paused seek still redraws.
        if (!this.#engine.isPlaying && !video.paused) {
            this.#framePending = true;
            video.addEventListener("pause", this.#requestFrame, {
                once: true,
            });
            return;
        }
        this.#requestFrame();
        // Allow some jitter without halving the rate. Paused seeks draw immediately.
        if (!video.paused && now < this.#sampleSlot + VIDEO_INTERVAL_MS * 0.75)
            return;
        this.#processFrame(now, metadata.mediaTime, true);
    };
    #processFrame(now, mediaTime, drawIfStopped = false) {
        const engine = this.#engine;
        const video = this.video;
        if (video.readyState < video.HAVE_CURRENT_DATA ||
            video.videoWidth === 0 ||
            video.videoHeight === 0) {
            return;
        }
        const expectedAdvance = (now - this.#frameTime) / 1000 * video.playbackRate;
        const seeked = Math.abs(mediaTime - this.#mediaTime - expectedAdvance) > VIDEO_SEEK_THRESHOLD_SECONDS;
        try {
            const reset = this.#prepareTargets(video.videoWidth, video.videoHeight);
            const snap = reset || !engine.isPlaying || video.paused || seeked;
            if (!snap && !this.to)
                this.#prepareSmoothing();
            engine.upload(video, this.#uploadTexture);
            this.#acceptFrame(now, mediaTime, snap);
            // Paused seeks have no animation loop to display the new frame.
            if (drawIfStopped && !engine.isPlaying) engine.render();
        } catch (error) {
            this.#fail(error);
        }
    }
    #fail(error) {
        const { onError } = this.#options;
        this.#engine.unloadVideo();
        onError?.(error);
    }
    #acceptFrame(now, mediaTime, snap) {
        // Advance on a fixed cadence. Restart after falling behind.
        this.#sampleSlot = now - this.#sampleSlot > VIDEO_INTERVAL_MS * 2
            ? now
            : this.#sampleSlot + VIDEO_INTERVAL_MS;
        this.#frameTime = now;
        this.#mediaTime = mediaTime;
        if (snap) {
            this.weight = null;
            this.#smoothingTarget = null;
            this.#showFrame(this.#downsample());
        } else {
            if (!this.#smoothingTarget)
                this.#smoothedAt = now;
            this.#smoothingTarget = this.#uploadTexture;
        }
    }
    // Easing per animation frame keeps a low frame rate source from stepping
    advance(timestamp) {
        const engine = this.#engine;
        const target = this.#smoothingTarget;
        if (!target)
            return;
        // Blur once per visible sample. Between samples the blur is linear,
        // so blend the blurred endpoints using the total elapsed time.
        // Keep the last shown color as the fixed start to avoid rounding
        // the result back into the history on every animation frame.
        if (target !== this.to) {
            // A newer upload can replace a sample before this draw.
            // Reduce only the one that will reach the screen.
            let frame;
            try {
                frame = this.#downsample();
            } catch (error) {
                return this.#fail(error);
            }
            this.#storeMix();
            engine.blurSourceInto(frame, this.to);
            this.#smoothingTarget = this.to;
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
            this.#smoothingTarget = null;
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
    // Store the last shown color once before replacing or releasing them.
    #storeMix() {
        if (this.weight === null) return;
        const engine = this.#engine;
        engine.blendInto(this.from, this.to, engine.album, 1 - this.weight, this.#step);
        this.weight = null;
    }
    #showFrame(frame) {
        const engine = this.#engine;
        if (this.#frameShown) {
            engine.blurSourceInto(frame, engine.album);
        } else {
            this.#frameShown = true;
            engine.cancelImage();
            // A stopped instance cannot animate a crossfade.
            engine.processNewImage(frame, engine.isPlaying);
        }
    }
    // A new source or shape has no color history to blend from.
    #prepareTargets(videoWidth, videoHeight) {
        const engine = this.#engine;
        if (videoWidth === this.#sourceWidth && videoHeight === this.#sourceHeight) {
            return false;
        }
        this.#releaseTargets();
        this.#uploadTexture ??= engine.createTexture();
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
        this.#smoothingTarget = null;
    }
    #downsample() {
        const engine = this.#engine;
        const gl = engine.gl;
        let source = this.#uploadTexture;
        let blurring = false;
        for (const target of this.#stages) {
            gl.viewport(0, 0, target.width, target.height);
            if (target.halfWidth) {
                engine.downsamplePair(source, target);
                blurring = false;
            } else {
                if (!blurring) gl.useProgram(engine.programs.blur);
                blurring = true;
                engine.blurPass(source, target, 0.25 / target.width, 0.25 / target.height);
            }
            source = target.texture;
        }
        return this.#stages.at(-1);
    }
}
