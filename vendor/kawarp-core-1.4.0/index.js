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
const CROSSFADE_MS = 500;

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
    #previousUniform;
    #fade = null;
    #blurOffset;
    #blendUniform;
    #motionUniform;
    // As long as the same cover owns the context only time changes.
    // A zero width forces the next draw to restore all output bindings.
    #coverWidth = 0;
    #coverHeight = 0;
    // Animation state
    #lastFrameTime = 0;
    #accumulatedTime = 0;
    isPlaying = false;
    #disposed = false;
    hasImage = false;
    sampler = null;
    // A pending cover serves as the poster until the first video frame.
    #imageRequest = null;
    constructor(canvas) {
        super(canvas);
        try {
            this.#initialize();
        } catch (error) {
            this.dispose();
            throw error;
        }
    }
    #initialize() {
        const gl = this.gl;
        // Only the output stage reads the interpolated warp coordinates.
        this.createPrograms(WARP_SHADER + VERTEX_SHADER, {
            blur: KAWASE_BLUR_SHADER,
            blend: BLEND_SHADER,
            copy: COPY_SHADER,
            output: WARP_SHADER + OUTPUT_SHADER,
        }, positions);
        const { blur, blend, output } = this.programs;
        // This context belongs to the renderer. Keep unit zero active
        // except when binding a second input for blending.
        gl.useProgram(blend);
        gl.uniform1i(gl.getUniformLocation(blend, "u_texture2"), 1);
        // Video downsizing uses the same blur shader and offset.
        this.#blurOffset = gl.getUniformLocation(blur, "u_offset");
        this.#blendUniform = gl.getUniformLocation(blend, "u_blend");
        this.#motionUniform = gl.getUniformLocation(output, "u_motion");
        this.#previousUniform = gl.getUniformLocation(output, "u_previous");
        // Use high precision where available to avoid banding.
        this.album = this.createAlbumTarget();
        this.applyFloatDrawingBuffer();
    }
    get fading() {
        return !!this.#fade;
    }
    createAlbumTarget() {
        return this.createFramebuffer(BLUR_SIZE, BLUR_SIZE);
    }
    cancelImage() {
        this.#imageRequest?.abort();
        this.#imageRequest = null;
    }
    async loadImage(src) {
        this.cancelImage();
        if (!src || this.#disposed) return false;
        const request = this.#imageRequest = new AbortController();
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
            if (this.#imageRequest === request) this.#imageRequest = null;
            bitmap?.close?.();
        }
    }
    loadImageElement(source, poster = false) {
        this.#coverWidth = 0;
        // The two album textures hold the complete crossfade. No later
        // draw needs the full-size source once its fixed blur is submitted.
        const gl = this.gl;
        const texture = this.createTexture();
        try {
            this.upload(source, false);
            if (!poster) this.unloadVideo();
            this.processNewImage(texture);
        } finally {
            gl.deleteTexture(texture);
        }
    }
    loadVideo(video, options) {
        if (this.#disposed) return;
        this.#coverWidth = 0;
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
    #bindSecond(texture) {
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.activeTexture(gl.TEXTURE0);
    }
    blendInto(from, to, target, amount, step) {
        const gl = this.gl;
        gl.useProgram(this.programs.blend);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        this.#bindSecond(to.texture);
        gl.uniform2f(this.#blendUniform, amount, step);
        this.drawInto(from.texture, target);
    }
    // Both samplers must be complete even if the shader skips the mix.
    // Point both at the album outside a crossfade.
    #setFade(fade) {
        const gl = this.gl;
        gl.useProgram(this.programs.output);
        gl.uniform1i(this.#previousUniform, fade ? 1 : 0);
        this.#fade = fade;
    }
    // Keep the previous album as the starting point for a crossfade.
    processNewImage(texture, fade = true) {
        if (this.hasImage && fade) {
            // Keep the displayed album intact if scratch allocation fails.
            const next = this.#fade?.from ?? this.createAlbumTarget();
            try {
                this.blurSourceInto(texture, next);
            } catch (error) {
                if (!this.#fade) this.deleteFramebuffer(next);
                throw error;
            }
            this.#setFade({ from: this.album, start: performance.now() });
            this.album = next;
        } else {
            this.#endTransition();
            this.blurSourceInto(texture, this.album);
        }
        this.hasImage = true;
    }
    #endTransition() {
        if (!this.#fade) return;
        this.deleteFramebuffer(this.#fade.from);
        this.#setFade(null);
    }
    // Set the viewport and select the blur program once for a chain of passes.
    blurPass(texture, target, x, y) {
        this.gl.uniform2f(this.#blurOffset, x, y);
        this.drawInto(texture, target);
    }
    // Resample once to a square before applying the eight Kawase passes.
    blurSourceInto(texture, targetFBO) {
        const gl = this.gl;
        // Alternate between the destination and one scratch texture. Pick
        // the first write so the last blur always lands in the destination.
        // A new video sample replaces the old easing start, so the
        // previous start is safe to reuse until the next swap.
        let scratch;
        if (this.sampler)
            scratch = this.sampler.from ??= this.createAlbumTarget();
        else
            scratch = this.createAlbumTarget();
        let source = BLUR_PASSES % 2 ? scratch : targetFBO;
        gl.useProgram(this.programs.copy);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        this.drawInto(texture, source);

        gl.useProgram(this.programs.blur);
        for (let i = 0; i < BLUR_PASSES; i++) {
            const target = source === targetFBO ? scratch : targetFBO;
            const offset = (i + 0.5) / BLUR_SIZE;
            this.blurPass(source.texture, target, offset, offset);
            source = target;
        }
        if (!this.sampler) this.deleteFramebuffer(scratch);
    }
    pause() {
        this.isPlaying = false;
        this.sampler?.suspend();
    }
    // Ambience owns the frame clock. Drain a pending video frame without
    // starting a second animation loop, then resume sampling if requested.
    restart(sampleVideo) {
        if (this.#disposed)
            return;
        if (!this.isPlaying) {
            this.isPlaying = true;
            this.#lastFrameTime = performance.now();
            this.sampler?.restart(this.#lastFrameTime);
        }
        this.isPlaying = false;
        this.renderFrame();
        this.isPlaying = sampleVideo;
    }
    renderFrame() {
        const now = performance.now();
        const dt = (now - this.#lastFrameTime) / 1000;
        this.#lastFrameTime = now;
        this.#accumulatedTime += dt;
        this.render(now);
    }
    dispose() {
        if (this.#disposed)
            return;
        this.#disposed = true;
        this.cancelImage();
        this.isPlaying = false;
        this.unloadVideo();
        this.#endTransition();
        if (this.album) this.deleteFramebuffer(this.album);
        this.releaseResources();
    }
    render(timestamp = performance.now()) {
        if (this.#disposed || !this.hasImage)
            return;
        this.sampler?.advance(timestamp);
        const gl = this.gl;
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        let previous = 0;
        const fade = this.#fade;
        if (fade) {
            // A video callback may have delivered a new source after the frame timestamp.
            const elapsed = Math.max(0, timestamp - fade.start);
            if (elapsed >= CROSSFADE_MS) {
                this.#endTransition();
            } else {
                previous = 0.5 + 0.5 * Math.cos(elapsed / CROSSFADE_MS * Math.PI);
            }
        }
        // The output shader also handles crossfades. Until the cover or
        // viewport changes, the next frame only needs a new motion uniform.
        if (this.#coverWidth !== width || this.#coverHeight !== height) {
            gl.useProgram(this.programs.output);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, width, height);
            gl.bindTexture(gl.TEXTURE_2D, this.album.texture);
            if (this.#fade) this.#bindSecond(this.#fade.from.texture);
            if (!this.sampler) {
                this.#coverWidth = width;
                this.#coverHeight = height;
            }
        }
        // Below this size, drawing the grid can cost more than the noise.
        const grid = width * height >= 256 * 192;
        gl.uniform3f(this.#motionUniform, this.#accumulatedTime, grid ? 1 : 0, previous);
        gl.drawArrays(gl.TRIANGLE_STRIP, grid ? 4 : 0, grid ? GRID_VERTICES : 4);
    }
}
