// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import { Surface } from "./surface.js";
import {
    VERTEX_SHADER,
    KAWASE_BLUR_SHADER,
    BLEND_SHADER,
    TINT_SHADER,
    DOMAIN_WARP_SHADER,
    OUTPUT_SHADER,
    DOWNSAMPLE_SHADER,
    SMOOTHING_SHADER
} from "./shaders.js";

const BLUR_SIZE = 128;
const DEFAULT_VIDEO_OPTIONS = {
    sampleWidth: 128,
    sampleHeight: 72,
    downsampleFactor: 2,
    frameRate: 0,
    smoothing: 0,
};
// A media-time jump larger than this between frames is a seek, not playback.
const VIDEO_SEEK_THRESHOLD_SECONDS = 0.25;
// Time constants after the last video frame before easing snaps and goes idle
const VIDEO_SMOOTHING_SETTLE_RESPONSES = 8;
const boundedOption = (value, fallback, min, max) => typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
export default class Kawarp extends Surface {
    canvas;
    gl;
    halfFloatExt = null;
    halfFloatLinearExt = null;
    // Shader programs
    blurProgram;
    blendProgram;
    tintProgram;
    warpProgram;
    outputProgram;
    // Buffers
    positionBuffer;
    texCoordBuffer;
    // Source texture (original image)
    sourceTexture;
    // Small FBOs for blur (BLUR_SIZE x BLUR_SIZE)
    blurFBO1;
    blurFBO2;
    // Album FBOs for crossfade (BLUR_SIZE x BLUR_SIZE)
    currentAlbumFBO;
    nextAlbumFBO;
    // Full-res FBO for warp output
    warpFBO;
    // Animation state
    lastFrameTime = 0;
    accumulatedTime = 0;
    isPlaying = false;
    disposed = false;
    // Transition state
    isTransitioning = false;
    transitionStartTime = 0;
    transitionDuration = 500;
    // Options
    _warpIntensity = 1;
    _blurPasses = 8;
    _animationSpeed = 1;
    _targetAnimationSpeed = 1;
    _saturation;
    _tintColor = [0, 0, 0];
    _tintIntensity = 0;
    _dithering = 0.008;
    _scale = 1;
    hasImage = false;
    // WebGL2 high-precision state (null/false on the default WebGL1 path)
    gl2;
    halfFloatRenderTargets = false;
    // Texture the blur reads from: the image source or the latest video frame
    activeSourceTexture;
    // Video source state
    video = null;
    // An in-flight image load is dropped only when a later loadVideo call has
    // since put a video frame on screen
    videoLoadCount = 0;
    // videoLoadCount of the last video that put a frame on screen
    shownVideoLoad = 0;
    videoOptions = { ...DEFAULT_VIDEO_OPTIONS };
    videoCallbackId = null;
    videoUploadTexture = null;
    videoStages = [];
    videoHistory = [];
    videoHistoryIndex = 0;
    hasVideoHistory = false;
    // Latest downsampled frame the history is easing toward, null once settled
    videoSmoothingTarget = null;
    videoSmoothingTargetAt = 0;
    videoSmoothedAt = 0;
    // Smallest change the history format can store; 0 for float32
    videoHistoryStep = 0;
    // Ideal time of the last sample on the frameRate cadence
    videoSampleSlot = Number.NEGATIVE_INFINITY;
    videoTargetsStale = true;
    videoSourceWidth = 0;
    videoSourceHeight = 0;
    videoFrameTime = 0;
    videoMediaTime = 0;
    videoFrameShown = false;
    videoFramePending = false;
    retainedVideoFrame = null;
    samplingPrograms = null;
    // Cached attribute locations
    attribs;
    // Cached uniform locations
    uniforms;
    constructor(canvas, saturation) {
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
        this._saturation = saturation;
        // Create shader programs
        this.blurProgram = this.createProgram(VERTEX_SHADER, KAWASE_BLUR_SHADER);
        this.blendProgram = this.createProgram(VERTEX_SHADER, BLEND_SHADER);
        this.tintProgram = this.createProgram(VERTEX_SHADER, TINT_SHADER);
        this.warpProgram = this.createProgram(VERTEX_SHADER, DOMAIN_WARP_SHADER);
        this.outputProgram = this.createProgram(VERTEX_SHADER, OUTPUT_SHADER);
        // Cache attribute locations (same for all programs since they use same vertex shader)
        this.attribs = {
            position: gl.getAttribLocation(this.blurProgram, "a_position"),
            texCoord: gl.getAttribLocation(this.blurProgram, "a_texCoord"),
        };
        // Cache uniform locations
        this.uniforms = {
            blur: {
                resolution: gl.getUniformLocation(this.blurProgram, "u_resolution"),
                texture: gl.getUniformLocation(this.blurProgram, "u_texture"),
                offset: gl.getUniformLocation(this.blurProgram, "u_offset"),
            },
            blend: {
                texture1: gl.getUniformLocation(this.blendProgram, "u_texture1"),
                texture2: gl.getUniformLocation(this.blendProgram, "u_texture2"),
                blend: gl.getUniformLocation(this.blendProgram, "u_blend"),
            },
            warp: {
                texture: gl.getUniformLocation(this.warpProgram, "u_texture"),
                time: gl.getUniformLocation(this.warpProgram, "u_time"),
                intensity: gl.getUniformLocation(this.warpProgram, "u_intensity"),
            },
            tint: {
                texture: gl.getUniformLocation(this.tintProgram, "u_texture"),
                tintColor: gl.getUniformLocation(this.tintProgram, "u_tintColor"),
                tintIntensity: gl.getUniformLocation(this.tintProgram, "u_tintIntensity"),
            },
            output: {
                texture: gl.getUniformLocation(this.outputProgram, "u_texture"),
                saturation: gl.getUniformLocation(this.outputProgram, "u_saturation"),
                dithering: gl.getUniformLocation(this.outputProgram, "u_dithering"),
                time: gl.getUniformLocation(this.outputProgram, "u_time"),
                scale: gl.getUniformLocation(this.outputProgram, "u_scale"),
                resolution: gl.getUniformLocation(this.outputProgram, "u_resolution"),
            },
        };
        // Create buffers
        this.positionBuffer = this.createBuffer(new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]));
        this.texCoordBuffer = this.createBuffer(new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]));
        // Create source texture
        this.sourceTexture = this.createTexture();
        this.activeSourceTexture = this.sourceTexture;
        // Create small FBOs for blur operations (high precision to avoid banding)
        this.blurFBO1 = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        this.blurFBO2 = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        // Create album FBOs for crossfade (high precision to avoid banding)
        this.currentAlbumFBO = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        this.nextAlbumFBO = this.createFramebuffer(BLUR_SIZE, BLUR_SIZE, true);
        const initW = Math.max(1, canvas.width || 640);
        const initH = Math.max(1, canvas.height || 360);
        this.warpFBO = this.createFramebuffer(initW, initH, true);
        this.applyFloatDrawingBuffer();
    }
    setOptions({ warpIntensity, animationSpeed, saturation }) {
        this._warpIntensity = Math.max(0, Math.min(1, warpIntensity));
        this._targetAnimationSpeed = Math.max(0, Math.min(16, animationSpeed));
        this._saturation = Math.max(0, Math.min(3, saturation));
    }
    // Image loading methods
    async loadImage(src) {
        if (!src)
            return;
        const videoLoadsAtStart = this.videoLoadCount;
        let bitmap = null;
        try {
            const res = await fetch(src, { mode: "cors" });
            if (res.ok) {
                const blob = await res.blob();
                bitmap = await createImageBitmap(blob);
            }
        }
        catch {
            // ignore fetch failure and proceed to image fallback
        }
        if (!bitmap) {
            bitmap = await new Promise((resolve, reject) => {
                const img = new Image();
                img.crossOrigin = "anonymous";
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
                img.src = src;
            });
        }
        if (this.disposed || this.shownVideoLoad > videoLoadsAtStart) {
            if ("close" in bitmap)
                bitmap.close();
            return;
        }
        const posterForVideo = !!this.video && this.videoLoadCount !== videoLoadsAtStart;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        if ("close" in bitmap &&
            typeof bitmap.close === "function") {
            bitmap.close();
        }
        this.processNewImage(this.sourceTexture, posterForVideo);
    }
    loadImageElement(source) {
        this.showImageElement(source, false);
    }
    showImageElement(source, posterForVideo) {
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.sourceTexture);
        this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, source);
        this.processNewImage(this.sourceTexture, posterForVideo);
    }
    /**
     * Use a playing video as the source. Each decoded frame is imported on the
     * GPU, downsampled in stages, optionally smoothed over time, and blurred in
     * place. The first frame crossfades from the current image (instantly on a
     * stopped instance). Video renders
     * upright; images keep their historical flipped orientation.
     *
     * Calling again with the same element only updates the options. A stopped
     * instance skips frames from a playing video and draws single frames from a
     * paused one, so seeking while paused stays visible.
     */
    loadVideo(video, options = {}) {
        if (this.disposed)
            return;
        if (typeof video.requestVideoFrameCallback !== "function") {
            throw new Error("Video sources require requestVideoFrameCallback");
        }
        const isNewVideo = this.video !== video;
        if (isNewVideo) {
            this.videoLoadCount++;
            this.unloadVideo();
            this.video = video;
            this.videoFrameShown = false;
            this.hasVideoHistory = false;
            this.videoSampleSlot = Number.NEGATIVE_INFINITY;
        }
        const nextOptions = {
            sampleWidth: Math.round(boundedOption(options.sampleWidth, DEFAULT_VIDEO_OPTIONS.sampleWidth, 1, 1024)),
            sampleHeight: Math.round(boundedOption(options.sampleHeight, DEFAULT_VIDEO_OPTIONS.sampleHeight, 1, 1024)),
            downsampleFactor: boundedOption(options.downsampleFactor, DEFAULT_VIDEO_OPTIONS.downsampleFactor, 1.25, 4),
            frameRate: boundedOption(options.frameRate, DEFAULT_VIDEO_OPTIONS.frameRate, 0, 240),
            smoothing: boundedOption(options.smoothing, DEFAULT_VIDEO_OPTIONS.smoothing, 0, 10000),
            onError: options.onError,
        };
        const previousOptions = this.videoOptions;
        if (isNewVideo ||
            nextOptions.sampleWidth !== previousOptions.sampleWidth ||
            nextOptions.sampleHeight !== previousOptions.sampleHeight ||
            nextOptions.downsampleFactor !== previousOptions.downsampleFactor ||
            nextOptions.smoothing > 0 !== previousOptions.smoothing > 0) {
            this.videoTargetsStale = true;
        }
        this.videoOptions = nextOptions;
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
        const { frameRate } = this.videoOptions;
        if (frameRate > 0 && !video.paused) {
            const interval = 1000 / frameRate;
            // Slack keeps jittery frame timing from halving the rate
            if (now < this.videoSampleSlot + interval * 0.75)
                return;
        }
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
        const elapsedMs = now - this.videoFrameTime;
        try {
            this.prepareVideoTargets(video.videoWidth, video.videoHeight);
            gl.activeTexture(gl.TEXTURE0);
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
        let frameTexture = this.videoUploadTexture;
        for (const stage of this.videoStages) {
            this.drawDownsample(frameTexture, stage);
            frameTexture = stage.texture;
        }
        const { smoothing } = this.videoOptions;
        let easedByRenderLoop = false;
        if (smoothing > 0) {
            const expectedMediaAdvance = (elapsedMs / 1000) * video.playbackRate;
            const seeked = Math.abs(mediaTime - this.videoMediaTime - expectedMediaAdvance) >
                VIDEO_SEEK_THRESHOLD_SECONDS;
            const snap = !this.hasVideoHistory ||
                !this.videoFrameShown ||
                !this.isPlaying ||
                video.paused ||
                seeked;
            if (snap) {
                frameTexture = this.drawSmoothing(frameTexture, 1);
                this.videoSmoothingTarget = null;
            }
            else {
                if (!this.videoSmoothingTarget)
                    this.videoSmoothedAt = now;
                this.videoSmoothingTarget = frameTexture;
                this.videoSmoothingTargetAt = now;
                easedByRenderLoop = true;
            }
            this.hasVideoHistory = true;
        }
        else {
            this.hasVideoHistory = false;
        }
        const { frameRate } = this.videoOptions;
        if (frameRate > 0) {
            const interval = 1000 / frameRate;
            // Advance on a fixed cadence; restart it after falling behind
            this.videoSampleSlot =
                now - this.videoSampleSlot > interval * 2
                    ? now
                    : this.videoSampleSlot + interval;
        }
        this.videoFrameTime = now;
        this.videoMediaTime = mediaTime;
        if (!easedByRenderLoop)
            this.showVideoFrame(frameTexture);
    }
    // Easing per animation frame keeps a low frame rate source from stepping
    advanceVideoSmoothing(timestamp) {
        const target = this.videoSmoothingTarget;
        if (!target)
            return;
        const { smoothing } = this.videoOptions;
        const settled = timestamp - this.videoSmoothingTargetAt >=
            smoothing * VIDEO_SMOOTHING_SETTLE_RESPONSES;
        const elapsedMs = Math.max(0, timestamp - this.videoSmoothedAt);
        this.videoSmoothedAt = timestamp;
        const response = settled ? 1 : 1 - Math.exp(-elapsedMs / smoothing);
        this.activeSourceTexture = this.drawSmoothing(target, response);
        this.releaseRetainedVideoFrame();
        this.blurSourceInto(this.nextAlbumFBO);
        if (settled)
            this.videoSmoothingTarget = null;
    }
    showVideoFrame(texture) {
        if (this.videoFrameShown) {
            this.activeSourceTexture = texture;
            this.releaseRetainedVideoFrame();
            this.blurSourceInto(this.nextAlbumFBO);
        }
        else {
            this.videoFrameShown = true;
            this.shownVideoLoad = this.videoLoadCount;
            this.processNewImage(texture);
            // A stopped instance cannot animate the crossfade, so show the frame outright
            if (!this.isPlaying)
                this.isTransitioning = false;
        }
        if (!this.isPlaying)
            this.render(this.accumulatedTime);
    }
    prepareVideoTargets(videoWidth, videoHeight) {
        if (!this.videoTargetsStale &&
            videoWidth === this.videoSourceWidth &&
            videoHeight === this.videoSourceHeight) {
            return;
        }
        this.releaseVideoTargets();
        this.videoUploadTexture ??= this.createTexture();
        const { sampleWidth, sampleHeight, downsampleFactor, smoothing } = this.videoOptions;
        let width = videoWidth;
        let height = videoHeight;
        while (width > sampleWidth * downsampleFactor ||
            height > sampleHeight * downsampleFactor) {
            const nextWidth = Math.max(sampleWidth, Math.ceil(width / downsampleFactor));
            const nextHeight = Math.max(sampleHeight, Math.ceil(height / downsampleFactor));
            // Rounding up can stop shrinking tiny stages; the final stage covers the rest
            if (nextWidth === width && nextHeight === height)
                break;
            width = nextWidth;
            height = nextHeight;
            this.videoStages.push(this.createFramebuffer(width, height, true));
        }
        this.videoStages.push(this.createFramebuffer(sampleWidth, sampleHeight, true));
        if (smoothing > 0) {
            for (let i = 0; i < 2; i++) {
                this.videoHistory.push(this.createFramebuffer(sampleWidth, sampleHeight, true));
            }
            const halfFloatHistory = this.gl2
                ? this.halfFloatRenderTargets
                : !!(this.halfFloatExt && this.halfFloatLinearExt);
            this.videoHistoryStep = halfFloatHistory ? 1 / 1024 : 1 / 255;
        }
        this.hasVideoHistory = false;
        this.videoSourceWidth = videoWidth;
        this.videoSourceHeight = videoHeight;
        this.videoTargetsStale = false;
    }
    /**
     * Free video render targets. The one the blur currently reads from is
     * retained so re-blurring keeps working until another source replaces it.
     */
    releaseVideoTargets() {
        for (const target of [...this.videoStages, ...this.videoHistory]) {
            if (target.texture === this.activeSourceTexture) {
                this.releaseRetainedVideoFrame();
                this.retainedVideoFrame = target;
            }
            else {
                this.deleteFramebuffer(target);
            }
        }
        this.videoStages = [];
        this.videoHistory = [];
        this.videoSmoothingTarget = null;
        this.videoTargetsStale = true;
    }
    releaseRetainedVideoFrame() {
        if (!this.retainedVideoFrame ||
            this.retainedVideoFrame.texture === this.activeSourceTexture) {
            return;
        }
        this.deleteFramebuffer(this.retainedVideoFrame);
        this.retainedVideoFrame = null;
    }
    getSamplingPrograms() {
        if (this.samplingPrograms)
            return this.samplingPrograms;
        const gl = this.gl;
        const downsample = this.createProgram(VERTEX_SHADER, DOWNSAMPLE_SHADER);
        const smoothing = this.createProgram(VERTEX_SHADER, SMOOTHING_SHADER);
        this.samplingPrograms = {
            downsample,
            smoothing,
            downsampleUniforms: {
                texture: gl.getUniformLocation(downsample, "u_texture"),
                texelSize: gl.getUniformLocation(downsample, "u_texelSize"),
            },
            smoothingUniforms: {
                texture: gl.getUniformLocation(smoothing, "u_texture"),
                history: gl.getUniformLocation(smoothing, "u_history"),
                response: gl.getUniformLocation(smoothing, "u_response"),
                minStep: gl.getUniformLocation(smoothing, "u_minStep"),
            },
        };
        return this.samplingPrograms;
    }
    drawDownsample(source, target) {
        const gl = this.gl;
        const programs = this.getSamplingPrograms();
        gl.useProgram(programs.downsample);
        this.setupAttributes();
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source);
        gl.uniform1i(programs.downsampleUniforms.texture, 0);
        gl.uniform2f(programs.downsampleUniforms.texelSize, 1 / target.width, 1 / target.height);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    drawSmoothing(source, response) {
        const gl = this.gl;
        const programs = this.getSamplingPrograms();
        const history = this.videoHistory[this.videoHistoryIndex];
        this.videoHistoryIndex = 1 - this.videoHistoryIndex;
        const target = this.videoHistory[this.videoHistoryIndex];
        if (!history || !target)
            return source;
        gl.useProgram(programs.smoothing);
        this.setupAttributes();
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, history.texture);
        gl.uniform1i(programs.smoothingUniforms.history, 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source);
        gl.uniform1i(programs.smoothingUniforms.texture, 0);
        gl.uniform1f(programs.smoothingUniforms.response, response);
        gl.uniform1f(programs.smoothingUniforms.minStep, this.videoHistoryStep);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        return target.texture;
    }
    /**
     * Process a new image: blur it and start transition
     * This is the key optimization - blur only runs here, not every frame!
     */
    processNewImage(texture = this.sourceTexture, keepVideo = false) {
        if (texture === this.sourceTexture && !keepVideo)
            this.unloadVideo();
        this.activeSourceTexture = texture;
        this.releaseRetainedVideoFrame();
        if (!this.hasImage) {
            this.blurSourceInto(this.nextAlbumFBO);
            this.blurSourceInto(this.currentAlbumFBO);
            this.hasImage = true;
            this.isTransitioning = false;
            return;
        }
        const previousAlbumFBO = this.currentAlbumFBO;
        this.currentAlbumFBO = this.nextAlbumFBO;
        this.nextAlbumFBO = previousAlbumFBO;
        this.blurSourceInto(this.nextAlbumFBO);
        this.isTransitioning = true;
        this.transitionStartTime = performance.now();
    }
    /**
     * Blur the source texture into the target FBO (with tint applied before blur)
     */
    blurSourceInto(targetFBO) {
        const gl = this.gl;
        // Step 1: Apply tint to source texture → blurFBO1
        gl.useProgram(this.tintProgram);
        this.setupAttributes();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFBO1.framebuffer);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.activeSourceTexture);
        gl.uniform1i(this.uniforms.tint.texture, 0);
        gl.uniform3fv(this.uniforms.tint.tintColor, this._tintColor);
        gl.uniform1f(this.uniforms.tint.tintIntensity, this._tintIntensity);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        // Step 2: Kawase blur passes on the tinted texture
        gl.useProgram(this.blurProgram);
        this.setupAttributes();
        gl.uniform2f(this.uniforms.blur.resolution, BLUR_SIZE, BLUR_SIZE);
        gl.uniform1i(this.uniforms.blur.texture, 0);
        let readFBO = this.blurFBO1;
        let writeFBO = this.blurFBO2;
        for (let i = 0; i < this._blurPasses; i++) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, writeFBO.framebuffer);
            gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
            gl.bindTexture(gl.TEXTURE_2D, readFBO.texture);
            gl.uniform1f(this.uniforms.blur.offset, i + 0.5);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
            const swap = readFBO;
            readFBO = writeFBO;
            writeFBO = swap;
        }
        // Step 3: Copy final blur result to target FBO
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO.framebuffer);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        gl.bindTexture(gl.TEXTURE_2D, readFBO.texture);
        gl.uniform1f(this.uniforms.blur.offset, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    resize() {
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        if (this.warpFBO.width !== width || this.warpFBO.height !== height) {
            if (this.warpFBO)
                this.deleteFramebuffer(this.warpFBO);
            this.warpFBO = this.createFramebuffer(width, height, true);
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
        this._animationSpeed +=
            (this._targetAnimationSpeed - this._animationSpeed) * 0.05;
        this.accumulatedTime += dt * this._animationSpeed;
        this.render(this.accumulatedTime, now);
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.isPlaying = false;
        this.unloadVideo();
        const gl = this.gl;
        if (this.retainedVideoFrame)
            this.deleteFramebuffer(this.retainedVideoFrame);
        if (this.samplingPrograms) {
            gl.deleteProgram(this.samplingPrograms.downsample);
            gl.deleteProgram(this.samplingPrograms.smoothing);
        }
        gl.deleteProgram(this.blurProgram);
        gl.deleteProgram(this.blendProgram);
        gl.deleteProgram(this.tintProgram);
        gl.deleteProgram(this.warpProgram);
        gl.deleteProgram(this.outputProgram);
        gl.deleteBuffer(this.positionBuffer);
        gl.deleteBuffer(this.texCoordBuffer);
        gl.deleteTexture(this.sourceTexture);
        this.deleteFramebuffer(this.blurFBO1);
        this.deleteFramebuffer(this.blurFBO2);
        this.deleteFramebuffer(this.currentAlbumFBO);
        this.deleteFramebuffer(this.nextAlbumFBO);
        this.deleteFramebuffer(this.warpFBO);
    }
    render(time, timestamp = performance.now()) {
        if (this.disposed || !this.hasImage)
            return;
        this.advanceVideoSmoothing(timestamp);
        const gl = this.gl;
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        if (this.warpFBO.width !== width || this.warpFBO.height !== height) {
            this.deleteFramebuffer(this.warpFBO);
            this.warpFBO = this.createFramebuffer(width, height, true);
        }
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
            gl.useProgram(this.blendProgram);
            this.setupAttributes();
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFBO1.framebuffer);
            gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.currentAlbumFBO.texture);
            gl.uniform1i(this.uniforms.blend.texture1, 0);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, this.nextAlbumFBO.texture);
            gl.uniform1i(this.uniforms.blend.texture2, 1);
            const easedBlend = 0.5 - 0.5 * Math.cos(blendFactor * Math.PI);
            gl.uniform1f(this.uniforms.blend.blend, easedBlend);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
            currentTexture = this.blurFBO1.texture;
        }
        else {
            currentTexture = this.nextAlbumFBO.texture;
        }
        // Warp upscales the blended result to full resolution
        gl.useProgram(this.warpProgram);
        this.setupAttributes();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.warpFBO.framebuffer);
        gl.viewport(0, 0, width, height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, currentTexture);
        gl.uniform1i(this.uniforms.warp.texture, 0);
        gl.uniform1f(this.uniforms.warp.time, time);
        gl.uniform1f(this.uniforms.warp.intensity, this._warpIntensity);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        // Output with saturation and dithering
        gl.useProgram(this.outputProgram);
        this.setupAttributes();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.bindTexture(gl.TEXTURE_2D, this.warpFBO.texture);
        gl.uniform1i(this.uniforms.output.texture, 0);
        gl.uniform1f(this.uniforms.output.saturation, this._saturation);
        gl.uniform1f(this.uniforms.output.dithering, this._dithering);
        gl.uniform1f(this.uniforms.output.time, time);
        gl.uniform1f(this.uniforms.output.scale, this._scale);
        gl.uniform2f(this.uniforms.output.resolution, width, height);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    setupAttributes() {
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
        gl.enableVertexAttribArray(this.attribs.position);
        gl.vertexAttribPointer(this.attribs.position, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordBuffer);
        gl.enableVertexAttribArray(this.attribs.texCoord);
        gl.vertexAttribPointer(this.attribs.texCoord, 2, gl.FLOAT, false, 0, 0);
    }
}
