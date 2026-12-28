// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import { Surface } from "./surface.js";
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
export default class Kawarp extends Surface {
    canvas;
    gl;
    halfFloatExt = null;
    halfFloatLinearExt = null;
    // Shader programs
    vertexShader;
    blurProgram;
    blendProgram;
    copyProgram;
    outputProgram;
    // Buffers
    positionBuffer;
    // Scratch texture shared by blur and crossfade
    blurFBO;
    // Album FBOs for crossfade (BLUR_SIZE x BLUR_SIZE)
    currentAlbumFBO;
    nextAlbumFBO;
    // Animation state
    lastFrameTime = 0;
    accumulatedTime = 0;
    isPlaying = false;
    disposed = false;
    // Transition state
    isTransitioning = false;
    transitionStartTime = 0;
    transitionDuration = 500;
    hasImage = false;
    // WebGL2 high-precision state (null/false on the default WebGL1 path)
    gl2;
    halfFloatRenderTargets = false;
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
        super();
        this.canvas = canvas;
        const contextAttributes = {
            alpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: true,
            powerPreference: "high-performance",
        };
        const gl2 = canvas.getContext("webgl2", contextAttributes);
        const gl = gl2 ?? canvas.getContext("webgl", contextAttributes);
        if (!gl)
            throw new Error("WebGL not supported");
        this.gl = gl;
        this.gl2 = gl2;
        this.halfFloatExt = gl.getExtension("OES_texture_half_float");
        this.halfFloatLinearExt = gl.getExtension("OES_texture_half_float_linear");
        if (gl2) {
            this.halfFloatRenderTargets =
                !!gl2.getExtension("EXT_color_buffer_float") ||
                    !!gl2.getExtension("EXT_color_buffer_half_float");
        }
        // All passes share one vertex shader and the same full-screen quad.
        this.vertexShader = this.createShader(gl.VERTEX_SHADER, VERTEX_SHADER);
        this.blurProgram = this.createProgram(KAWASE_BLUR_SHADER);
        this.blendProgram = this.createProgram(BLEND_SHADER);
        this.copyProgram = this.createProgram(COPY_SHADER);
        this.outputProgram = this.createProgram(OUTPUT_SHADER);
        // This context belongs to the renderer. Keep unit zero active
        // except when binding a second input for blending.
        gl.useProgram(this.blendProgram);
        gl.uniform1i(gl.getUniformLocation(this.blendProgram, "u_texture2"), 1);
        // Cache uniform locations
        this.uniforms = {
            blurOffset: gl.getUniformLocation(this.blurProgram, "u_offset"),
            blend: gl.getUniformLocation(this.blendProgram, "u_blend"),
            time: gl.getUniformLocation(this.outputProgram, "u_time"),
        };
        // Create buffers
        this.positionBuffer = this.createBuffer(new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]));
        // All programs use attribute zero. The vertex shader derives the
        // matching texture coordinates from these clip-space corners.
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        // Use high precision where available to avoid banding.
        this.blurFBO = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        // Create album FBOs for crossfade (high precision to avoid banding)
        this.currentAlbumFBO = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        this.nextAlbumFBO = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        this.applyFloatDrawingBuffer();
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
        let snap;
        try {
            const reset = this.prepareVideoTargets(video.videoWidth, video.videoHeight);
            snap = reset || !this.isPlaying || video.paused || seeked;
            gl.bindTexture(gl.TEXTURE_2D, this.videoUploadTexture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        }
        catch (error) {
            const { onError } = this.videoOptions;
            this.unloadVideo();
            onError?.(error);
            return;
        }
        finally {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        }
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
            const from = this.nextAlbumFBO;
            this.nextAlbumFBO = this.videoFrom;
            this.videoFrom = from;
            this.videoBlendStart = this.videoSmoothedAt;
        }
        if (timestamp - this.videoFrameTime >= VIDEO_SMOOTHING_MS * VIDEO_SMOOTHING_SETTLE_RESPONSES) {
            // The texture already contains the final color.
            const spare = this.nextAlbumFBO;
            this.nextAlbumFBO = this.videoBlur;
            this.videoBlur = spare;
            this.videoSmoothingTarget = null;
            return;
        }
        const elapsedMs = Math.max(0, timestamp - this.videoBlendStart);
        this.videoSmoothedAt = timestamp;
        const response = 1 - Math.exp(-elapsedMs / VIDEO_SMOOTHING_MS);
        this.blendInto(this.videoFrom, this.videoBlur, this.nextAlbumFBO, response, this.videoStep);
    }
    showVideoFrame(texture) {
        if (this.videoFrameShown) {
            this.blurSourceInto(texture, this.nextAlbumFBO);
        }
        else {
            this.videoFrameShown = true;
            this.cancelImage();
            this.processNewImage(texture);
            // A stopped instance cannot animate the crossfade, so show the frame outright
            if (!this.isPlaying)
                this.isTransitioning = false;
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
            this.videoStages.push(this.createFramebuffer(width, height, true));
        }
        this.videoStages.push(this.createFramebuffer(sampleWidth, sampleHeight, true));
        this.videoBlur = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        this.videoFrom = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        const halfFloat = this.gl2 ? this.halfFloatRenderTargets : this.halfFloatExt && this.halfFloatLinearExt;
        // Largest half-float spacing below 1, or a threshold halfway
        // between one and two 8-bit levels to allow sampling roundoff.
        this.videoStep = halfFloat ? 1 / 2048 : 1.5 / 255;
        this.videoSourceWidth = videoWidth;
        this.videoSourceHeight = videoHeight;
        this.videoTargetsStale = false;
        return true;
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
            gl.drawArrays(gl.TRIANGLES, 0, 6);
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
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    // Keep the previous album as the starting point for a crossfade.
    processNewImage(texture) {
        if (!this.hasImage) {
            this.blurSourceInto(texture, this.nextAlbumFBO);
            // The first transition swaps next into current before reading it.
            this.hasImage = true;
            this.isTransitioning = false;
            return;
        }
        const previousAlbumFBO = this.currentAlbumFBO;
        this.currentAlbumFBO = this.nextAlbumFBO;
        this.nextAlbumFBO = previousAlbumFBO;
        this.blurSourceInto(texture, this.nextAlbumFBO);
        this.isTransitioning = true;
        this.transitionStartTime = performance.now();
    }
    // Resample once to a square before applying the eight Kawase passes.
    blurSourceInto(texture, targetFBO) {
        const gl = this.gl;
        // Alternate between the destination and one scratch texture. Pick
        // the first write so the last blur always lands in the destination.
        let source = BLUR_PASSES % 2 ? this.blurFBO : targetFBO;
        gl.useProgram(this.copyProgram);
        gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        gl.useProgram(this.blurProgram);
        for (let i = 0; i < BLUR_PASSES; i++) {
            const target = source === targetFBO ? this.blurFBO : targetFBO;
            gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
            gl.bindTexture(gl.TEXTURE_2D, source.texture);
            const offset = (i + 0.5) / BLUR_SIZE;
            gl.uniform2f(this.uniforms.blurOffset, offset, offset);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
            source = target;
        }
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
        this.deleteFramebuffer(this.blurFBO);
        this.deleteFramebuffer(this.currentAlbumFBO);
        this.deleteFramebuffer(this.nextAlbumFBO);
    }
    render(time, timestamp = performance.now()) {
        if (this.disposed || !this.hasImage)
            return;
        this.advanceVideoSmoothing(timestamp);
        const gl = this.gl;
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        // Calculate transition blend factor
        let blendFactor = 1.0;
        if (this.isTransitioning) {
            // A source can arrive after this frame's timestamp (video frame callbacks
            // run before animation frames); a zero duration must not divide into NaN
            const elapsed = Math.max(0, timestamp - this.transitionStartTime);
            blendFactor =
                this.transitionDuration > 0
                    ? Math.min(1.0, elapsed / this.transitionDuration)
                    : 1.0;
            if (blendFactor >= 1.0) {
                this.isTransitioning = false;
            }
        }
        let currentTexture;
        if (this.isTransitioning && blendFactor < 1.0) {
            const easedBlend = 0.5 - 0.5 * Math.cos(blendFactor * Math.PI);
            this.blendInto(this.currentAlbumFBO, this.nextAlbumFBO, this.blurFBO, easedBlend);
            currentTexture = this.blurFBO.texture;
        }
        else {
            currentTexture = this.nextAlbumFBO.texture;
        }
        // Warp, color and dither in one pass. The output uses the same
        // pixel grid, so no full-resolution intermediate texture is needed.
        gl.useProgram(this.outputProgram);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.bindTexture(gl.TEXTURE_2D, currentTexture);
        gl.uniform1f(this.uniforms.time, time);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
}
