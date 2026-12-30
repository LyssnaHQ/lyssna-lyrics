// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import * as GL from "./constants.js";
import { BLUR_SIZE, FILTER_HEIGHT, videoFilter } from "./filter.js";
import { needsGrid, positions, QUAD_START } from "./mesh.js";
import { creationFailed, linkPrograms, waitForPrograms } from "./programs.js";

// Chromium usually caches these programs after their first link. Skip
// the timer on later views, but still check their links before drawing.
const linkedVersions = new Set();

// All buffers and shader programs belong to this one WebGL context.
export class Surface {
    #links;
    #filter;
    #flipY;
    #positionBuffer;
    #hasGrid;
    #primary;
    #secondTexture;
    #screenWidth;
    #screenHeight;
    programs = {};

    constructor(canvas) {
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
        if (gl2) {
            this.halfFloatType = (gl.getExtension("EXT_color_buffer_float") ||
                gl.getExtension("EXT_color_buffer_half_float")) && GL.HALF_FLOAT;
        } else {
            const half = gl.getExtension("OES_texture_half_float");
            this.halfFloatType = half && gl.getExtension("OES_texture_half_float_linear") &&
                half.HALF_FLOAT_OES;
        }
    }
    createPrograms() {
        const gl = this.gl;
        linkPrograms(gl, this.programs, this.gl2);
        // Use the time while the driver links to prepare the vertex buffer.
        this.#positionBuffer = gl.createBuffer() ?? creationFailed("buffer");
        gl.bindBuffer(GL.ARRAY_BUFFER, this.#positionBuffer);
        this.#uploadPositions(needsGrid(this.canvas.width, this.canvas.height));
        gl.enableVertexAttribArray(0);
        // Normalized bytes use the float input layout compiled at link time
        // on ANGLE. The vertex shader recovers exact grid coordinates.
        gl.vertexAttribPointer(0, 2, GL.UNSIGNED_BYTE, true, 0, 0);
    }
    // A ready bitmap or video can arrive before the shaders. Let the
    // caller wait without blocking the UI thread in getProgramParameter.
    pendingLinks() {
        if (!linkedVersions.has(!!this.gl2))
            this.#links ??= waitForPrograms(this.gl, this.programs);
        return this.#links?.ready;
    }
    #stopWaiting() {
        this.#links?.finish();
        this.#links = null;
    }
    checkPrograms() {
        this.#stopWaiting();
        const gl = this.gl;
        for (const program of Object.values(this.programs)) {
            if (gl.getProgramParameter(program, GL.LINK_STATUS)) continue;
            // A failed compile also fails the link. Fetch logs only here.
            const errors = [gl.getProgramInfoLog(program)];
            for (const shader of gl.getAttachedShaders(program) ?? [])
                errors.push(gl.getShaderInfoLog(shader));
            throw new Error("Program link error: " + errors.join("\n"));
        }
        linkedVersions.add(!!this.gl2);
    }
    releaseResources() {
        this.#stopWaiting();
        const gl = this.gl;
        if (gl.isContextLost()) linkedVersions.clear();
        gl.useProgram(null);
        for (const program of Object.values(this.programs)) gl.deleteProgram(program);
        if (this.#filter) gl.deleteTexture(this.#filter);
        if (this.#positionBuffer) gl.deleteBuffer(this.#positionBuffer);
    }
    // This is the only array buffer bound in the context. A small surface
    // starts with the triangle and quad. Add the grid at most once.
    #uploadPositions(grid) {
        this.gl.bufferData(GL.ARRAY_BUFFER, positions(grid), GL.STATIC_DRAW);
        this.#hasGrid = grid;
    }
    // The active unit is always zero between operations. A new video
    // sample can replace a pending one without rebinding its upload.
    #bindPrimary(texture) {
        if (this.#primary === texture) return;
        this.gl.bindTexture(GL.TEXTURE_2D, texture);
        this.#primary = texture;
    }
    bindSecond(texture) {
        if (this.#secondTexture === texture) return;
        const gl = this.gl;
        gl.activeTexture(GL.TEXTURE1);
        gl.bindTexture(GL.TEXTURE_2D, texture);
        gl.activeTexture(GL.TEXTURE0);
        this.#secondTexture = texture;
    }
    // Between uploads the output program, viewport and both inputs can
    // stay bound. Any offscreen draw invalidates the screen viewport.
    bindOutput(current, width, height, previous = current) {
        const grid = needsGrid(width, height);
        if (this.#primary === previous && this.#secondTexture === current &&
            this.#screenWidth === width && this.#screenHeight === height) return grid;
        if (grid && !this.#hasGrid) this.#uploadPositions(true);
        const gl = this.gl;
        gl.useProgram(grid ? this.programs.grid : this.programs.output);
        gl.bindFramebuffer(GL.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        this.#bindPrimary(previous);
        // WebGL requires a complete texture for both samplers, even
        // when a single cover skips the second sample in the shader.
        this.bindSecond(current);
        this.#screenWidth = width;
        this.#screenHeight = height;
        return grid;
    }
    // The caller selects the program, uniforms and viewport. Consecutive
    // passes at the same size can keep the viewport and change only the target.
    drawInto(texture, target) {
        this.#screenWidth = 0;
        const gl = this.gl;
        gl.bindFramebuffer(GL.FRAMEBUFFER, target.framebuffer);
        this.#bindPrimary(texture);
        gl.drawArrays(GL.TRIANGLE_STRIP, QUAD_START, 4);
    }
    // createTexture already bound the new cover. Video frames reuse
    // a dedicated texture and upload with the opposite orientation.
    upload(source, videoTexture) {
        if (videoTexture) this.#bindPrimary(videoTexture);
        this.#setFlip(!!videoTexture);
        this.gl.texImage2D(GL.TEXTURE_2D, 0, GL.RGBA, GL.RGBA, GL.UNSIGNED_BYTE, source);
    }
    #setFlip(flipY) {
        if (this.#flipY !== flipY) {
            this.gl.pixelStorei(GL.UNPACK_FLIP_Y_WEBGL, flipY);
            this.#flipY = flipY;
        }
    }
    // A WebGL2 video uses one read-only lookup texture for both grids.
    // Create it on the first sample and keep it on its own texture unit.
    prepareFilter() {
        if (this.#filter !== undefined) return !!this.#filter;
        // If allocation fails, keep the copy path for this context.
        this.#filter = null;
        const gl = this.gl;
        const texture = gl.createTexture();
        if (!texture) return false;
        try {
            this.#setFlip(false);
            gl.activeTexture(GL.TEXTURE2);
            gl.bindTexture(GL.TEXTURE_2D, texture);
            gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.NEAREST);
            gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.NEAREST);
            gl.texImage2D(GL.TEXTURE_2D, 0, GL.RGBA32F, BLUR_SIZE / 2, FILTER_HEIGHT,
                0, GL.RGBA, GL.FLOAT, videoFilter());
            this.#filter = texture;
        } catch {
            gl.deleteTexture(texture);
            return false;
        } finally {
            gl.activeTexture(GL.TEXTURE0);
        }
        return true;
    }
    createTexture() {
        const gl = this.gl;
        const texture = gl.createTexture() ?? creationFailed("texture");
        this.#bindPrimary(texture);
        gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, GL.CLAMP_TO_EDGE);
        gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, GL.CLAMP_TO_EDGE);
        // Magnification already defaults to linear on a fresh texture.
        gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.LINEAR);
        return texture;
    }
    // Keep the framebuffer and texture attached across long pauses.
    // Restore each target in the format it used before going idle.
    setStageStorage(stages, active, keepLast) {
        const end = keepLast ? stages.length - 1 : stages.length;
        for (let i = 0; i < end; i++) this.#setStorage(stages[i], active);
        // A hidden canvas might not submit another frame for hours.
        if (!active) this.gl.flush();
    }
    #setStorage({ texture, width, height, type }, active) {
        const gl = this.gl;
        this.#bindPrimary(texture);
        const format = this.gl2 ? (type === GL.UNSIGNED_BYTE ? GL.RGBA8 : GL.RGBA16F) : GL.RGBA;
        gl.texImage2D(GL.TEXTURE_2D, 0, format, active ? width : 0, active ? height : 0,
            0, GL.RGBA, type, null);
    }
    createFramebuffer(width, height) {
        this.#screenWidth = 0;
        const gl = this.gl;
        const texture = this.createTexture();
        const framebuffer = gl.createFramebuffer();
        if (!framebuffer) {
            this.deleteTexture(texture);
            creationFailed("framebuffer");
        }
        const target = { framebuffer, texture, width, height, type: this.halfFloatType || GL.UNSIGNED_BYTE };
        this.#setStorage(target, true);
        gl.bindFramebuffer(GL.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(GL.FRAMEBUFFER, GL.COLOR_ATTACHMENT0, GL.TEXTURE_2D, texture, 0);
        // Some drivers allow sampling half floats but cannot render to them.
        if (this.halfFloatType && gl.checkFramebufferStatus(GL.FRAMEBUFFER) !== GL.FRAMEBUFFER_COMPLETE) {
            this.halfFloatType = null;
            target.type = GL.UNSIGNED_BYTE;
            this.#setStorage(target, true);
        }
        return target;
    }
    applyFloatDrawingBuffer() {
        const gl = this.gl2;
        if (!gl?.drawingBufferStorage || !this.halfFloatType)
            return;
        gl.drawingBufferStorage(GL.RGBA16F, Math.max(1, this.canvas.width), Math.max(1, this.canvas.height));
    }
    deleteTexture(texture) {
        if (this.#primary === texture) this.#primary = null;
        if (this.#secondTexture === texture) this.#secondTexture = null;
        this.gl.deleteTexture(texture);
    }
    deleteFramebuffer(fbo) {
        this.gl.deleteFramebuffer(fbo.framebuffer);
        this.deleteTexture(fbo.texture);
    }
}
