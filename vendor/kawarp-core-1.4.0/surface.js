// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import * as GL from "./constants.js";
// All buffers and shader programs belong to this one WebGL context.
export class Surface {
    #gl2;
    #flipY;
    #positionBuffer;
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
        this.#gl2 = gl2;
        if (gl2) {
            this.halfFloatType = (gl.getExtension("EXT_color_buffer_float") ||
                gl.getExtension("EXT_color_buffer_half_float")) && GL.HALF_FLOAT;
        } else {
            const half = gl.getExtension("OES_texture_half_float");
            this.halfFloatType = half && gl.getExtension("OES_texture_half_float_linear") &&
                half.HALF_FLOAT_OES;
        }
    }
    #createShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        if (!shader)
            throw new Error("Failed to create shader");
        // The quad and grid share the same UV varying. Every fragment
        // program samples its primary texture on unit zero.
        let header = "precision highp float;varying vec2 v_uv;";
        if (type === GL.FRAGMENT_SHADER) {
            if (this.#gl2) header += "precision highp sampler2D;";
            header += "uniform sampler2D u_texture;";
        }
        gl.shaderSource(shader, header + source);
        gl.compileShader(shader);
        return shader;
    }
    createPrograms(vertexSource, fragmentSources, makePositions) {
        const gl = this.gl;
        const vertex = this.#createShader(GL.VERTEX_SHADER, vertexSource);
        try {
            for (const name of Object.keys(fragmentSources)) {
                const program = gl.createProgram();
                if (!program) throw new Error("Failed to create program");
                this.programs[name] = program;
                const fragment = this.#createShader(GL.FRAGMENT_SHADER, fragmentSources[name]);
                gl.attachShader(program, vertex);
                gl.attachShader(program, fragment);
                gl.deleteShader(fragment);
                gl.bindAttribLocation(program, 0, "a_position");
                gl.linkProgram(program);
            }
        } finally {
            gl.deleteShader(vertex);
        }
        // Upload the mesh while every shader is in flight. Querying link
        // status earlier can block compilation of the remaining programs.
        this.#bindPositions(makePositions());
        for (const program of Object.values(this.programs)) {
            if (gl.getProgramParameter(program, GL.LINK_STATUS)) continue;
            // A failed compile also fails the link. Fetch logs only here.
            const errors = [gl.getProgramInfoLog(program)];
            for (const shader of gl.getAttachedShaders(program) ?? [])
                errors.push(gl.getShaderInfoLog(shader));
            throw new Error("Program link error: " + errors.join("\n"));
        }
    }
    releaseResources() {
        const gl = this.gl;
        gl.useProgram(null);
        for (const program of Object.values(this.programs)) gl.deleteProgram(program);
        if (this.#positionBuffer) gl.deleteBuffer(this.#positionBuffer);
    }
    #bindPositions(data) {
        const gl = this.gl;
        this.#positionBuffer = gl.createBuffer();
        if (!this.#positionBuffer) throw new Error("Failed to create buffer");
        gl.bindBuffer(GL.ARRAY_BUFFER, this.#positionBuffer);
        gl.bufferData(GL.ARRAY_BUFFER, data, GL.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, GL.UNSIGNED_BYTE, false, 0, 0);
    }
    // The active unit is always zero outside bindSecond. A new video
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
    bindOutput(texture, width, height, second = texture) {
        if (this.#primary === texture && this.#secondTexture === second &&
            this.#screenWidth === width && this.#screenHeight === height) return;
        const gl = this.gl;
        gl.useProgram(this.programs.output);
        gl.bindFramebuffer(GL.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        this.#bindPrimary(texture);
        // WebGL requires a complete texture for both samplers, even
        // when a single cover skips the second sample in the shader.
        this.bindSecond(second);
        this.#screenWidth = width;
        this.#screenHeight = height;
    }
    // The caller selects the program, uniforms and viewport. Consecutive
    // passes at the same size can keep the viewport and change only the target.
    drawInto(texture, target) {
        this.#screenWidth = 0;
        const gl = this.gl;
        gl.bindFramebuffer(GL.FRAMEBUFFER, target.framebuffer);
        this.#bindPrimary(texture);
        gl.drawArrays(GL.TRIANGLE_STRIP, 0, 4);
    }
    // createTexture already bound the new cover. Video frames reuse
    // a dedicated texture and upload with the opposite orientation.
    upload(source, videoTexture) {
        this.#screenWidth = 0;
        const gl = this.gl;
        const flipY = !!videoTexture;
        if (videoTexture) this.#bindPrimary(videoTexture);
        if (this.#flipY !== flipY) {
            gl.pixelStorei(GL.UNPACK_FLIP_Y_WEBGL, flipY);
            this.#flipY = flipY;
        }
        gl.texImage2D(GL.TEXTURE_2D, 0, GL.RGBA, GL.RGBA, GL.UNSIGNED_BYTE, source);
    }
    createTexture() {
        this.#screenWidth = 0;
        const gl = this.gl;
        const texture = gl.createTexture();
        if (!texture)
            throw new Error("Failed to create texture");
        this.#bindPrimary(texture);
        gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, GL.CLAMP_TO_EDGE);
        gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, GL.CLAMP_TO_EDGE);
        // Magnification already defaults to linear on a fresh texture.
        gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.LINEAR);
        return texture;
    }
    createFramebuffer(width, height) {
        const gl = this.gl;
        const texture = this.createTexture();
        const framebuffer = gl.createFramebuffer();
        if (!framebuffer) {
            this.deleteTexture(texture);
            throw new Error("Failed to create framebuffer");
        }
        // WebGL1 uses RGBA for both formats. WebGL2 uses sized formats.
        const half = this.halfFloatType;
        const rgba8 = this.#gl2 ? GL.RGBA8 : GL.RGBA;
        const format = half && this.#gl2 ? GL.RGBA16F : rgba8;
        gl.texImage2D(GL.TEXTURE_2D, 0, format, width, height, 0, GL.RGBA, half || GL.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(GL.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(GL.FRAMEBUFFER, GL.COLOR_ATTACHMENT0, GL.TEXTURE_2D, texture, 0);
        // Some drivers allow sampling half floats but cannot render to them.
        if (half && gl.checkFramebufferStatus(GL.FRAMEBUFFER) !== GL.FRAMEBUFFER_COMPLETE) {
            this.halfFloatType = null;
            gl.texImage2D(GL.TEXTURE_2D, 0, rgba8, width, height, 0, GL.RGBA, GL.UNSIGNED_BYTE, null);
        }
        return { framebuffer, texture, width, height };
    }
    applyFloatDrawingBuffer() {
        const gl = this.#gl2;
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
