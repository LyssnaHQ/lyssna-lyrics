// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import { VideoSampler } from "./video.js";
import { Surface } from "./surface.js";
import WARP_SHADER from "./shaders/warp.glsl?raw";
import VERTEX_SHADER from "./shaders/vertex.glsl?raw";
import KAWASE_BLUR_SHADER from "./shaders/kawase-blur.glsl?raw";
import BLEND_SHADER from "./shaders/blend.glsl?raw";
import COPY_SHADER from "./shaders/copy.glsl?raw";
import OUTPUT_SHADER from "./shaders/output.glsl?raw";

const BLUR_SIZE = 128;
const BLUR_PASSES = 8;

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
    sampler = null;
    // A pending cover serves as the poster until the first video frame.
    imageRequest = null;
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
            this.loadImageElement(bitmap, !!this.sampler);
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
    loadVideo(video, options) {
        if (this.disposed) return;
        if (this.sampler?.video !== video) {
            const sampler = new VideoSampler(this, video);
            this.unloadVideo();
            this.sampler = sampler;
        }
        this.sampler.configure(options);
    }
    unloadVideo() {
        this.sampler?.dispose();
        this.sampler = null;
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
        else if (this.sampler)
            scratch = this.sampler.from ??= this.createAlbumTarget();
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
        if (!this.fade && !this.sampler) this.deleteFramebuffer(scratch);
    }
    // Ambience owns the frame clock. Drain a pending video frame without
    // starting a second animation loop, then resume sampling if requested.
    restart(sampleVideo) {
        if (this.disposed)
            return;
        if (!this.isPlaying) {
            this.isPlaying = true;
            this.lastFrameTime = performance.now();
            this.sampler?.restart(this.lastFrameTime);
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
        this.sampler?.advance(timestamp);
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
