// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import * as GL from "./constants.js";
import { BLUR_SIZE, BLUR_PASSES, FILTER_ROWS } from "./filter.js";
import { requestCover } from "./cover.js";
import { VideoSampler } from "./video.js";
import { Surface } from "./surface.js";
import { GRID_START, GRID_VERTICES } from "./mesh.js";

const CROSSFADE_MS = 500;

export default class Kawarp extends Surface {
    #fade = null;
    #resizeUniform;
    #filterUniform;
    #blendUniform;
    #motionUniform;
    #gridUniform;
    // Animation state
    #lastFrameTime = 0;
    #accumulatedTime = 0;
    isPlaying = false;
    #disposed = false;
    hasImage = false;
    sampler = null;
    // A pending cover serves as the poster until the first video frame.
    #cancelCover = null;
    #onStartError;

    // Direct callers get initialization errors synchronously. Ambience can
    // retry later, so let the driver link while artwork is being decoded.
    constructor(canvas, onStartError) {
        super(canvas);
        try {
            this.createPrograms();
            if (onStartError) {
                this.#onStartError = onStartError;
                this.gl.flush();
            } else {
                this.#initialize();
            }
        } catch (error) {
            this.dispose();
            throw error;
        }
    }
    get pendingShaders() {
        if (this.#onStartError) return this.pendingLinks();
    }
    #prepare() {
        if (!this.#onStartError) return;
        const fail = this.#onStartError;
        this.#onStartError = null;
        try {
            this.#initialize();
        } catch (error) {
            this.dispose();
            fail();
            throw error;
        }
    }
    #initialize() {
        const gl = this.gl;
        this.checkPrograms();
        const { blend, copy, filter, output, grid } = this.programs;
        const uniform = (program, name) => gl.getUniformLocation(program, name);
        // Easing swaps its starting texture on each sample. Keep the
        // destination on unit one and use unit zero for changing inputs.
        for (const program of [blend, output, grid]) {
            gl.useProgram(program);
            gl.uniform1i(uniform(program, "u_texture"), 1);
        }
        // Offscreen passes share the quad, with a separate sampling footprint.
        this.#resizeUniform = uniform(copy, "u_resize");
        if (filter) {
            gl.useProgram(filter);
            gl.uniform1i(uniform(filter, "u_kernel"), 2);
            this.#filterUniform = uniform(filter, "u_axis");
        }
        this.#blendUniform = uniform(blend, "u_blend");
        this.#motionUniform = uniform(output, "u_motion");
        this.#gridUniform = uniform(grid, "u_motion");
        // Keep half-float precision through the blur and blend passes.
        // Use the browser's compositable format for the final canvas.
        this.album = this.createAlbumTarget();
    }
    get fading() {
        return !!this.#fade;
    }
    createAlbumTarget() {
        return this.createFramebuffer(BLUR_SIZE, BLUR_SIZE);
    }
    cancelImage() {
        this.#cancelCover?.();
    }
    loadImage(src) {
        this.cancelImage();
        if (!src || this.#disposed) return Promise.resolve(false);
        return new Promise((resolve, reject) => {
            this.#cancelCover = requestCover(src, this, (image, error) => {
                this.#cancelCover = null;
                if (error) return reject(error);
                // A failed upload should affect only the current context.
                try {
                    if (image) this.loadImageElement(image, !!this.sampler);
                    resolve(!!image);
                } catch (cause) {
                    reject(cause);
                }
            });
        });
    }
    loadImageElement(source, poster = false) {
        if (this.#disposed) return;
        this.#prepare();
        // The two album textures hold the complete crossfade. No later
        // draw needs the full-size source once its fixed blur is submitted.
        const texture = this.createTexture();
        try {
            this.upload(source);
            if (!poster) this.unloadVideo();
            this.processNewImage({ texture });
        } finally {
            this.deleteTexture(texture);
        }
    }
    loadVideo(video, options) {
        if (this.#disposed) return;
        this.#prepare();
        if (this.sampler?.video !== video) {
            const sampler = new VideoSampler(this, video);
            this.unloadVideo();
            this.sampler = sampler;
        }
        this.sampler.configure(options);
    }
    unloadVideo() {
        this.sampler?.dispose(!this.#disposed);
        this.sampler = null;
    }
    blendInto(from, to, target, amount, step) {
        const gl = this.gl;
        gl.useProgram(this.programs.blend);
        gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        this.bindSecond(to.texture);
        gl.uniform2f(this.#blendUniform, amount, step);
        this.drawInto(from.texture, target);
    }
    // Keep the previous album as the starting point for a crossfade.
    processNewImage(source, fade = true) {
        if (this.hasImage && fade) {
            // Keep the displayed album intact if scratch allocation fails.
            const next = this.#fade?.from ?? this.createAlbumTarget();
            try {
                this.blurSourceInto(source, next);
            } catch (error) {
                if (!this.#fade) this.deleteFramebuffer(next);
                throw error;
            }
            this.#fade = { from: this.album, start: performance.now() };
            this.album = next;
        } else {
            this.#endTransition();
            this.blurSourceInto(source, this.album);
        }
        this.hasImage = true;
    }
    #endTransition() {
        if (!this.#fade) return;
        this.deleteFramebuffer(this.#fade.from);
        this.#fade = null;
    }
    // Select copy once for all reductions leading into the video blur.
    downsample(source, stages, beforeIdle) {
        const gl = this.gl;
        gl.useProgram(this.programs.copy);
        // The final stage can already hold a sample from before a long pause.
        if (!source) return stages.at(-1);
        for (const target of stages) {
            gl.viewport(0, 0, target.width, target.height);
            this.#blurPass(source, target, 0.25 / target.width, 0.25 / target.height);
            source = target.texture;
        }
        if (beforeIdle) {
            // ANGLE can retain inputs from its last draw even after a flush.
            // Switch to the existing album targets with an empty viewport
            // so neither the image nor the smoothing history changes.
            gl.viewport(0, 0, 0, 0);
            this.drawInto(this.album.texture, this.sampler.from);
            gl.flush();
        }
        return stages.at(-1);
    }
    // A nonzero half-size grid combines two reductions. The other
    // passes use only the four tap offsets on the current texture.
    #blurPass(texture, target, x, y) {
        this.gl.uniform4f(this.#resizeUniform, target.halfWidth ?? 0, target.halfHeight ?? 0, x, y);
        this.drawInto(texture, target);
    }
    // The first pass transposes while filtering horizontally, so the
    // same shader can filter the other axis and restore orientation.
    #filterVideo(input, scratch, target) {
        const x = FILTER_ROWS[input.width];
        const y = FILTER_ROWS[input.height];
        if (x == null || y == null || !this.prepareFilter()) return false;
        const gl = this.gl;
        gl.useProgram(this.programs.filter);
        const height = input.height / BLUR_SIZE;
        // Sample the table at texel centers. The transposed image
        // occupies only the first input.height columns of scratch.
        gl.uniform4f(this.#filterUniform, x + 0.5, input.width / BLUR_SIZE, 1, 1 / height);
        this.drawInto(input.texture, scratch);
        gl.uniform4f(this.#filterUniform, y + 0.5, height, height, 1);
        this.drawInto(scratch.texture, target);
        return true;
    }
    blurSourceInto(input, targetFBO, mixed) {
        const gl = this.gl;
        // A new video sample replaces the old easing start, so the
        // previous start is safe to reuse until the next swap.
        const scratch = this.sampler
            ? (this.sampler.from ??= this.createAlbumTarget())
            : this.createAlbumTarget();
        const { width, height } = input;
        // A history mix already set the viewport. Otherwise a video
        // reduction left the copy program selected for the fallback.
        if (!mixed) gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
        if (this.gl2 && width && this.sampler && this.#filterVideo(input, scratch, targetFBO)) return;
        if (mixed || !width) gl.useProgram(this.programs.copy);

        // WebGL1 can combine a small video resize and the first blur.
        // Stills and unsupported grids use the ordinary copy and all
        // eight passes. Pick the first target so the last write lands
        // in the destination in either case.
        const frame = !this.gl2 && width && width <= BLUR_SIZE && height <= BLUR_SIZE ? input : null;
        const start = frame ? 1 : 0;
        let source = (BLUR_PASSES - start) % 2 ? scratch : targetFBO;
        gl.uniform4f(this.#resizeUniform, frame?.width ?? 0, frame?.height ?? 0, 0, 0);
        this.drawInto(input.texture, source);

        for (let i = start; i < BLUR_PASSES; i++) {
            const target = source === targetFBO ? scratch : targetFBO;
            const offset = (i + 0.5) / BLUR_SIZE;
            this.#blurPass(source.texture, target, offset, offset);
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
        if (!sampleVideo) this.sampler?.releaseWhenIdle();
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
        this.#onStartError = null;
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
        const easing = this.sampler?.advance(timestamp);
        const gl = this.gl;
        const width = Math.max(1, this.canvas.width);
        const height = Math.max(1, this.canvas.height);
        let previous = easing?.weight ?? 0;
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
        // Sample the two video endpoints directly between uploads. During
        // a cover fade the sampler has already blended them into the album.
        const from = (easing ?? this.#fade)?.from;
        const to = easing?.to ?? this.album;
        const grid = this.bindOutput(to.texture, width, height, from?.texture);
        const motion = grid ? this.#gridUniform : this.#motionUniform;
        gl.uniform4f(motion, this.#accumulatedTime, width, height, previous);
        gl.drawArrays(GL.TRIANGLE_STRIP, grid ? GRID_START : 0, grid ? GRID_VERTICES : 3);
    }
}
