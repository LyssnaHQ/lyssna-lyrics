// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// All buffers and shader programs belong to this one WebGL context.
export class Surface {
    #gl2;
    #flipY;
    #positionBuffer;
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
                gl.getExtension("EXT_color_buffer_half_float")) && gl.HALF_FLOAT;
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
        gl.shaderSource(shader, this.#gl2 && type === gl.FRAGMENT_SHADER
            ? `precision highp sampler2D;\n${source}`
            : source);
        gl.compileShader(shader);
        return shader;
    }
    createPrograms(vertexSource, fragmentSources, makePositions) {
        const gl = this.gl;
        const vertex = this.#createShader(gl.VERTEX_SHADER, vertexSource);
        try {
            for (const name of Object.keys(fragmentSources)) {
                const program = gl.createProgram();
                if (!program) throw new Error("Failed to create program");
                this.programs[name] = program;
                const fragment = this.#createShader(gl.FRAGMENT_SHADER, fragmentSources[name]);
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
            if (gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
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
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.UNSIGNED_BYTE, false, 0, 0);
    }
    // The caller selects the program, uniforms and viewport. Consecutive
    // passes at the same size can keep the viewport and change only the target.
    drawInto(texture, target) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // The context is private. Set the orientation on the first upload
    // and when switching between cover artwork and video.
    upload(source, flipY) {
        const gl = this.gl;
        if (this.#flipY !== flipY) {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
            this.#flipY = flipY;
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    createTexture() {
        const gl = this.gl;
        const texture = gl.createTexture();
        if (!texture)
            throw new Error("Failed to create texture");
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return texture;
    }
    createFramebuffer(width, height) {
        const gl = this.gl;
        const texture = this.createTexture();
        const framebuffer = gl.createFramebuffer();
        if (!framebuffer) {
            gl.deleteTexture(texture);
            throw new Error("Failed to create framebuffer");
        }
        // WebGL1 uses RGBA for both formats. WebGL2 uses sized formats.
        const half = this.halfFloatType;
        const rgba8 = this.#gl2 ? gl.RGBA8 : gl.RGBA;
        const format = half && this.#gl2 ? gl.RGBA16F : rgba8;
        gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, half || gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        // Some drivers allow sampling half floats but cannot render to them.
        if (half && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            this.halfFloatType = null;
            gl.texImage2D(gl.TEXTURE_2D, 0, rgba8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        return { framebuffer, texture, width, height };
    }
    applyFloatDrawingBuffer() {
        const gl = this.#gl2;
        if (!gl?.drawingBufferStorage || !this.halfFloatType)
            return;
        gl.drawingBufferStorage(gl.RGBA16F, Math.max(1, this.canvas.width), Math.max(1, this.canvas.height));
    }
    deleteFramebuffer(fbo) {
        this.gl.deleteFramebuffer(fbo.framebuffer);
        this.gl.deleteTexture(fbo.texture);
    }
}
