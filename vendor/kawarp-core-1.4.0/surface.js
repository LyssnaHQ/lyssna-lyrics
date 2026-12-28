// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// All buffers and shader programs belong to this one WebGL context.
export class Surface {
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
                gl.getExtension("EXT_color_buffer_half_float")) && gl.HALF_FLOAT;
        } else {
            const half = gl.getExtension("OES_texture_half_float");
            this.halfFloatType = half && gl.getExtension("OES_texture_half_float_linear") &&
                half.HALF_FLOAT_OES;
        }
    }
    createShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        if (!shader)
            throw new Error("Failed to create shader");
        gl.shaderSource(shader, this.gl2 && type === gl.FRAGMENT_SHADER
            ? `precision highp sampler2D;\n${source}`
            : source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const error = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`Shader compile error: ${error}`);
        }
        return shader;
    }
    createProgram(fragmentSource) {
        const gl = this.gl;
        const fragmentShader = this.createShader(gl.FRAGMENT_SHADER, fragmentSource);
        const program = gl.createProgram();
        if (!program)
            throw new Error("Failed to create program");
        gl.attachShader(program, this.vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.bindAttribLocation(program, 0, "a_position");
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const error = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(`Program link error: ${error}`);
        }
        gl.deleteShader(fragmentShader);
        return program;
    }
    createBuffer(data) {
        const gl = this.gl;
        const buffer = gl.createBuffer();
        if (!buffer)
            throw new Error("Failed to create buffer");
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return buffer;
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
        const rgba8 = this.gl2 ? gl.RGBA8 : gl.RGBA;
        const format = half && this.gl2 ? gl.RGBA16F : rgba8;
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
        const gl = this.gl2;
        if (!gl?.drawingBufferStorage || !this.halfFloatType)
            return;
        gl.drawingBufferStorage(gl.RGBA16F, Math.max(1, this.canvas.width), Math.max(1, this.canvas.height));
    }
    deleteFramebuffer(fbo) {
        this.gl.deleteFramebuffer(fbo.framebuffer);
        this.gl.deleteTexture(fbo.texture);
    }
}
