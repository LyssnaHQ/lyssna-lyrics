// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import { Surface } from "./surface.js";
import WARP_SHADER from "./shaders/warp.glsl?raw";
import VERTEX_SHADER from "./shaders/vertex.glsl?raw";
import KAWASE_BLUR_SHADER from "./shaders/kawase-blur.glsl?raw";
import BLEND_SHADER from "./shaders/blend.glsl?raw";
import COPY_SHADER from "./shaders/copy.glsl?raw";
import OUTPUT_SHADER from "./shaders/output.glsl?raw";

const BLUR_SIZE = 128;
const BLUR_PASSES = 8;
// Follow foreground playback at 15 samples per second. Let fast cuts
// ease into the background between uploads, independent of the warp clock.
const VIDEO_INTERVAL_MS = 1000 / 15;
const VIDEO_SMOOTHING_MS = 100;
// A media-time jump larger than this between frames is a seek, not playback.
const VIDEO_SEEK_THRESHOLD_SECONDS = 0.25;
// Time constants after the last video frame before easing snaps and goes idle
const VIDEO_SMOOTHING_SETTLE_RESPONSES = 8;

// A quad for small draws and a 64 x 64 grid for the full-size warp.
// Two coordinate units per cell keep half-cell offsets exact in bytes.
const GRID = 64; // vertex.glsl divides by twice this value.
const GRID_VERTICES = 2 * GRID * (GRID + 2);
function positions() {
    const data = new Uint8Array(8 + GRID_VERTICES * 2);
    data.set([0, 0, 128, 0, 0, 128, 128, 128]);
    let offset = 8;
    // Alternate direction so adjacent strips meet at the same corner.
    // Stagger alternate rows and clip the extra column at each edge.
    for (let y = 0; y < GRID; y++) {
        for (let i = 0; i <= GRID + 1; i++) {
            const x = y % 2 ? GRID + 1 - i : i;
            for (let row = y; row <= y + 1; row++) {
                data[offset++] = Math.max(0, Math.min(2 * GRID, 2 * x - 1 + row % 2));
                data[offset++] = row * 2;
            }
        }
    }
    return data;
}

export default class Kawarp extends Surface {
    // Shader programs
    vertexShader;
    blurProgram;
    blendProgram;
    copyProgram;
    outputProgram;
    // Buffers
    positionBuffer;
    album;
    // The output doubles as blur scratch space while a fade is active.
    fade = null;
    // Animation state
    lastFrameTime = 0;
    accumulatedTime = 0;
    isPlaying = false;
    disposed = false;
    transitionDuration = 500;
    hasImage = false;
    // Video source state
    video = null;
    // A pending cover serves as the poster until the first video frame.
    imageRequest = null;
    videoOptions = null;
    videoCallbackId = null;
    videoUploadTexture = null;
    videoStages = [];
    videoBlur = null;
    videoFrom = null;
    videoBlendStart = 0;
    videoStep = 0;
    // A fresh sample starts as the last downsampled texture. Once shown
    // it points to videoBlur until a new sample arrives or easing settles.
    videoSmoothingTarget = null;
    videoSmoothedAt = 0;
    // Ideal time of the last sample on the fixed cadence
    videoSampleSlot = Number.NEGATIVE_INFINITY;
    videoTargetsStale = true;
    videoSourceWidth = 0;
    videoSourceHeight = 0;
    videoFrameTime = 0;
    videoMediaTime = 0;
    videoFrameShown = false;
    videoFramePending = false;
    // Cached uniform locations
    uniforms;
    constructor(canvas) {
        super(canvas);
        const gl = this.gl;
        // Only the output stage reads the interpolated warp coordinates.
        this.vertexShader = this.createShader(gl.VERTEX_SHADER, WARP_SHADER + VERTEX_SHADER);
        this.blurProgram = this.createProgram(KAWASE_BLUR_SHADER);
        this.blendProgram = this.createProgram(BLEND_SHADER);
        this.copyProgram = this.createProgram(COPY_SHADER);
        this.outputProgram = this.createProgram(WARP_SHADER + OUTPUT_SHADER);
        // This context belongs to the renderer. Keep unit zero active
        // except when binding a second input for blending.
        gl.useProgram(this.blendProgram);
        gl.uniform1i(gl.getUniformLocation(this.blendProgram, "u_texture2"), 1);
        // Cache uniform locations
        this.uniforms = {
            blurOffset: gl.getUniformLocation(this.blurProgram, "u_offset"),
            blend: gl.getUniformLocation(this.blendProgram, "u_blend"),
            motion: gl.getUniformLocation(this.outputProgram, "u_motion"),
        };
        this.positionBuffer = this.createBuffer(positions());
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.UNSIGNED_BYTE, false, 0, 0);
        // Use high precision where available to avoid banding.
        this.album = this.createAlbumTarget();
        this.applyFloatDrawingBuffer();
    }
    createAlbumTarget() {
        return this.createFramebuffer(BLUR_SIZE, BLUR_SIZE);
    }
    cancelImage() {
        this.imageRequest?.abort();
        this.imageRequest = null;
    }
    async loadImage(src) {
        this.cancelImage();
        if (!src || this.disposed) return false;
        const request = this.imageRequest = new AbortController();
        const { signal } = request;
        let bitmap;
        try {
            try {
                const res = await fetch(src, { mode: "cors", signal });
                if (res.ok) {
                    const blob = await res.blob();
                    if (signal.aborted) return false;
                    bitmap = await createImageBitmap(blob);
                }
            } catch {
                // Try the image element when fetch or bitmap decoding fails.
            }
            if (!bitmap && !signal.aborted) {
                bitmap = await new Promise((resolve, reject) => {
                    const img = new Image();
                    img.crossOrigin = "anonymous";
                    img.onload = () => resolve(img);
                    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
                    signal.onabort = () => {
                        img.removeAttribute("src");
                        resolve(null);
                    };
                    img.src = src;
                });
            }
            if (signal.aborted) return false;
            this.loadImageElement(bitmap, !!this.video);
            return true;
        } finally {
            signal.onabort = null;
            if (this.imageRequest === request) this.imageRequest = null;
            bitmap?.close?.();
        }
    }
    loadImageElement(source, poster = false) {
        // The two album textures hold the complete crossfade. No later
        // draw needs the full-size source once its fixed blur is submitted.
        const gl = this.gl;
        const texture = this.createTexture();
        try {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
            if (!poster) this.unloadVideo();
            this.processNewImage(texture);
        } finally {
            gl.deleteTexture(texture);
        }
    }
    // The first visible frame replaces the poster. While stopped, only
    // draw paused seeks. Video is upright, images keep their flipped orientation.
    loadVideo(video, options) {
        if (this.disposed)
            return;
        if (typeof video.requestVideoFrameCallback !== "function") {
            throw new Error("Video sources require requestVideoFrameCallback");
        }
        const isNewVideo = this.video !== video;
        if (isNewVideo) {
            this.unloadVideo();
            this.video = video;
            this.videoFrameShown = false;
            this.videoSampleSlot = Number.NEGATIVE_INFINITY;
        }
        if (isNewVideo ||
            options.sampleWidth !== this.videoOptions.sampleWidth ||
            options.sampleHeight !== this.videoOptions.sampleHeight) {
            this.videoTargetsStale = true;
        }
        this.videoOptions = options;
        this.requestVideoFrame();
        if (video.readyState >= video.HAVE_CURRENT_DATA &&
            (isNewVideo || (video.paused && this.videoTargetsStale))) {
            this.processVideoFrame(performance.now(), video.currentTime);
        }
    }
    /**
     * Stop following the video. The last frame stays on screen until the next
     * image or video is loaded.
     */
    unloadVideo() {
        const video = this.video;
        if (!video)
            return;
        if (this.videoCallbackId !== null) {
            video.cancelVideoFrameCallback(this.videoCallbackId);
            this.videoCallbackId = null;
        }
        video.removeEventListener("pause", this.resumeVideoCallbacks);
        this.video = null;
        this.videoOptions = null;
        this.videoFramePending = false;
        this.releaseVideoTargets();
        if (this.videoUploadTexture) {
            this.gl.deleteTexture(this.videoUploadTexture);
            this.videoUploadTexture = null;
        }
    }
    requestVideoFrame() {
        if (!this.video || this.videoCallbackId !== null)
            return;
        this.videoCallbackId = this.video.requestVideoFrameCallback(this.handleVideoFrame);
    }
    handleVideoFrame = (now, metadata) => {
        this.videoCallbackId = null;
        const video = this.video;
        if (!video || this.disposed)
            return;
        // Stay idle until start(), but wake on pause so a paused seek still redraws
        if (!this.isPlaying && !video.paused) {
            this.videoFramePending = true;
            video.addEventListener("pause", this.resumeVideoCallbacks, {
                once: true,
            });
            return;
        }
        this.requestVideoFrame();
        // Allow some jitter without halving the rate. Paused seeks draw immediately.
        if (!video.paused && now < this.videoSampleSlot + VIDEO_INTERVAL_MS * 0.75)
            return;
        this.processVideoFrame(now, metadata.mediaTime);
    };
    resumeVideoCallbacks = () => {
        this.requestVideoFrame();
    };
    processVideoFrame(now, mediaTime) {
        const video = this.video;
        if (!video ||
            video.readyState < video.HAVE_CURRENT_DATA ||
            video.videoWidth === 0 ||
            video.videoHeight === 0) {
            return;
        }
        const gl = this.gl;
        const expectedAdvance = (now - this.videoFrameTime) / 1000 * video.playbackRate;
        const seeked = Math.abs(mediaTime - this.videoMediaTime - expectedAdvance) > VIDEO_SEEK_THRESHOLD_SECONDS;
        try {
            const reset = this.prepareVideoTargets(video.videoWidth, video.videoHeight);
            const snap = reset || !this.isPlaying || video.paused || seeked;
            if (!snap && !this.videoBlur)
                this.prepareSmoothing();
            gl.bindTexture(gl.TEXTURE_2D, this.videoUploadTexture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
            this.acceptVideoFrame(now, mediaTime, snap);
        } catch (error) {
            const { onError } = this.videoOptions;
            this.unloadVideo();
            onError?.(error);
        } finally {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        }
    }
    acceptVideoFrame(now, mediaTime, snap) {
        const frameTexture = this.downsampleVideo();
        // Advance on a fixed cadence. Restart after falling behind.
        this.videoSampleSlot = now - this.videoSampleSlot > VIDEO_INTERVAL_MS * 2
            ? now
            : this.videoSampleSlot + VIDEO_INTERVAL_MS;
        this.videoFrameTime = now;
        this.videoMediaTime = mediaTime;
        if (snap) {
            this.videoSmoothingTarget = null;
            this.showVideoFrame(frameTexture);
        } else {
            if (!this.videoSmoothingTarget)
                this.videoSmoothedAt = now;
            this.videoSmoothingTarget = frameTexture;
        }
    }
    // Easing per animation frame keeps a low frame rate source from stepping
    advanceVideoSmoothing(timestamp) {
        const target = this.videoSmoothingTarget;
        if (!target)
            return;
        // Blur once per visible sample. Between samples the blur is linear,
        // so blend the blurred endpoints using the total elapsed time.
        // Keep the last shown color as the fixed start to avoid rounding
        // the result back into the history on every animation frame.
        if (target !== this.videoBlur.texture) {
            this.blurSourceInto(target, this.videoBlur);
            this.videoSmoothingTarget = this.videoBlur.texture;
            const from = this.album;
            this.album = this.videoFrom;
            this.videoFrom = from;
            this.videoBlendStart = this.videoSmoothedAt;
        }
        if (timestamp - this.videoFrameTime >= VIDEO_SMOOTHING_MS * VIDEO_SMOOTHING_SETTLE_RESPONSES) {
            // The texture already contains the final color.
            const spare = this.album;
            this.album = this.videoBlur;
            this.videoBlur = spare;
            this.videoSmoothingTarget = null;
            return;
        }
        const elapsedMs = Math.max(0, timestamp - this.videoBlendStart);
        this.videoSmoothedAt = timestamp;
        const response = 1 - Math.exp(-elapsedMs / VIDEO_SMOOTHING_MS);
        this.blendInto(this.videoFrom, this.videoBlur, this.album, response, this.videoStep);
    }
    showVideoFrame(texture) {
        if (this.videoFrameShown) {
            this.blurSourceInto(texture, this.album);
        }
        else {
            this.videoFrameShown = true;
            this.cancelImage();
            // A stopped instance cannot animate a crossfade.
            this.processNewImage(texture, this.isPlaying);
        }
        if (!this.isPlaying)
            this.render(this.accumulatedTime);
    }
    // A new source or shape has no color history to blend from.
    prepareVideoTargets(videoWidth, videoHeight) {
        if (!this.videoTargetsStale &&
            videoWidth === this.videoSourceWidth &&
            videoHeight === this.videoSourceHeight) {
            return false;
        }
        this.releaseVideoTargets();
        this.videoUploadTexture ??= this.createTexture();
        const { sampleWidth, sampleHeight } = this.videoOptions;
        let width = videoWidth;
        let height = videoHeight;
        while (width > sampleWidth * 2 || height > sampleHeight * 2) {
            width = Math.max(sampleWidth, Math.ceil(width / 2));
            height = Math.max(sampleHeight, Math.ceil(height / 2));
            this.videoStages.push(this.createFramebuffer(width, height));
        }
        this.videoStages.push(this.createFramebuffer(sampleWidth, sampleHeight));
        this.videoSourceWidth = videoWidth;
        this.videoSourceHeight = videoHeight;
        this.videoTargetsStale = false;
        return true;
    }
    // Allocate history only when easing between samples. A paused seek
    // can already have scratch space from its initial blur.
    prepareSmoothing() {
        this.videoBlur = this.createAlbumTarget();
        this.videoFrom ??= this.createAlbumTarget();
        // Largest half-float spacing below 1, or a threshold halfway
        // between one and two 8-bit levels to allow sampling roundoff.
        this.videoStep = this.halfFloatType ? 1 / 2048 : 1.5 / 255;
    }
    releaseVideoTargets() {
        for (const target of this.videoStages) this.deleteFramebuffer(target);
        if (this.videoBlur) this.deleteFramebuffer(this.videoBlur);
        if (this.videoFrom) this.deleteFramebuffer(this.videoFrom);
        this.videoFrom = null;
        this.videoStages.length = 0;
        this.videoBlur = null;
        this.videoSmoothingTarget = null;
        this.videoTargetsStale = true;
    }
    downsampleVideo() {
        const gl = this.gl;
        let source = this.videoUploadTexture;
        gl.useProgram(this.blurProgram);
        for (const target of this.videoStages) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
            gl.viewport(0, 0, target.width, target.height);
            gl.bindTexture(gl.TEXTURE_2D, source);
            gl.uniform2f(this.uniforms.blurOffset, 0.25 / target.width, 0.25 / target.height);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            source = target.texture;
        }
        return source;
    }
    blendInto(from, to, target, amount, step = 0) {
        const gl = this.gl;
        gl.useProgram(this.blendProgram);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, to.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.uniform2f(this.uniforms.blend, amount, step);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // Keep the previous album as the starting point for a crossfade.
    processNewImage(texture, fade = true) {
        if (this.hasImage && fade) {
            // An interrupted fade can reuse both textures.
            if (!this.fade) {
                const from = this.createAlbumTarget();
                try {
                    this.fade = { from, output: this.createAlbumTarget() };
                } catch (error) {
                    this.deleteFramebuffer(from);
                    throw error;
                }
            }
            const transition = this.fade;
            const next = transition.from;
            transition.from = this.album;
            this.album = next;
            transition.start = performance.now();
        } else {
            this.endTransition();
        }
        this.blurSourceInto(texture, this.album);
        this.hasImage = true;
    }
    endTransition() {
        if (!this.fade) return;
        this.deleteFramebuffer(this.fade.from);
        this.deleteFramebuffer(this.fade.output);
        this.fade = null;
    }
    // Resample once to a square before applying the eight Kawase passes.
    blurSourceInto(texture, targetFBO) {
        const gl = this.gl;
        // Alternate between the destination and one scratch texture. Pick
        // the first write so the last blur always lands in the destination.
        // A new video sample replaces the old easing start, so the
        // previous start is safe to reuse until the next swap.
        let scratch;
        if (this.fade)
            scratch = this.fade.output;
        else if (this.video)
            scratch = this.videoFrom ??= this.createAlbumTarget();
        else
            scratch = this.createAlbumTarget();
        let source = BLUR_PASSES % 2 ? scratch : targetFBO;
        gl.useProgram(this.copyProgram);
        gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.useProgram(this.blurProgram);
        for (let i = 0; i < BLUR_PASSES; i++) {
            const target = source === targetFBO ? scratch : targetFBO;
            gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
            gl.bindTexture(gl.TEXTURE_2D, source.texture);
            const offset = (i + 0.5) / BLUR_SIZE;
            gl.uniform2f(this.uniforms.blurOffset, offset, offset);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            source = target;
        }
        if (!this.fade && !this.video) this.deleteFramebuffer(scratch);
    }
    // Ambience owns the frame clock. Drain a pending video frame without
    // starting a second animation loop, then resume sampling if requested.
    restart(sampleVideo) {
        if (this.disposed)
            return;
        if (!this.isPlaying) {
            this.isPlaying = true;
            this.lastFrameTime = performance.now();
            if (this.video) {
                this.video.removeEventListener("pause", this.resumeVideoCallbacks);
                this.requestVideoFrame();
                if (this.videoFramePending) {
                    this.videoFramePending = false;
                    this.processVideoFrame(this.lastFrameTime, this.video.currentTime);
                }
            }
        }
        this.isPlaying = false;
        this.renderFrame();
        this.isPlaying = sampleVideo;
    }
    renderFrame() {
        const now = performance.now();
        const dt = (now - this.lastFrameTime) / 1000;
        this.lastFrameTime = now;
        this.accumulatedTime += dt;
        this.render(this.accumulatedTime, now);
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.cancelImage();
        this.isPlaying = false;
        this.unloadVideo();
        const gl = this.gl;
        gl.deleteShader(this.vertexShader);
        gl.deleteProgram(this.blurProgram);
        gl.deleteProgram(this.blendProgram);
        gl.deleteProgram(this.copyProgram);
        gl.deleteProgram(this.outputProgram);
        gl.deleteBuffer(this.positionBuffer);
        this.endTransition();
        this.deleteFramebuffer(this.album);
    }
    render(time, timestamp = performance.now()) {
        if (this.disposed || !this.hasImage)
            return;
        this.advanceVideoSmoothing(timestamp);
        const gl = this.gl;
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        let currentTexture = this.album.texture;
        const fade = this.fade;
        if (fade) {
            // A video callback may have delivered a new source after the frame timestamp.
            const elapsed = Math.max(0, timestamp - fade.start);
            if (elapsed >= this.transitionDuration) {
                this.endTransition();
            } else {
                const easedBlend = 0.5 - 0.5 * Math.cos(elapsed / this.transitionDuration * Math.PI);
                this.blendInto(fade.from, this.album, fade.output, easedBlend);
                currentTexture = fade.output.texture;
            }
        }
        // Warp, color and dither in one pass. The output uses the same
        // pixel grid, so no full-resolution intermediate texture is needed.
        gl.useProgram(this.outputProgram);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.bindTexture(gl.TEXTURE_2D, currentTexture);
        // Below this size, drawing the grid can cost more than the noise.
        const grid = width * height >= 256 * 192;
        gl.uniform2f(this.uniforms.motion, time, grid ? 1 : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, grid ? 4 : 0, grid ? GRID_VERTICES : 4);
    }
}
