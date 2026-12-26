// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// All buffers and shader programs belong to this one WebGL context.
export class Surface {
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
        // The renderer owns this canvas. Fix the same attribute locations
        // across programs so setupAttributes only runs once per context.
        gl.bindAttribLocation(program, 0, "a_position");
        gl.bindAttribLocation(program, 1, "a_texCoord");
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
    createFramebuffer(width, height, useHighPrecision = false) {
        if (this.gl2) {
            return this.createSizedFramebuffer(width, height, useHighPrecision && this.halfFloatRenderTargets
                ? this.gl2.RGBA16F
                : this.gl2.RGBA8);
        }
        const gl = this.gl;
        const texture = this.createTexture();
        const canUseHalfFloat = useHighPrecision && this.halfFloatExt && this.halfFloatLinearExt;
        const type = canUseHalfFloat
            ? this.halfFloatExt.HALF_FLOAT_OES
            : gl.UNSIGNED_BYTE;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, type, null);
        const framebuffer = gl.createFramebuffer();
        if (!framebuffer)
            throw new Error("Failed to create framebuffer");
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        return { framebuffer, texture, width, height };
    }
    /**
     * WebGL2 render target with an explicit internal format. Float formats fall
     * back to RGBA8 when the driver reports them incomplete.
     */
    createSizedFramebuffer(width, height, internalFormat) {
        const gl = this.gl2;
        const texture = this.createTexture();
        const pixelType = internalFormat === gl.RGBA16F ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, pixelType, null);
        const framebuffer = gl.createFramebuffer();
        if (!framebuffer)
            throw new Error("Failed to create framebuffer");
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        if (internalFormat !== gl.RGBA8 &&
            gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            this.halfFloatRenderTargets = false;
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        return { framebuffer, texture, width, height };
    }
    applyFloatDrawingBuffer() {
        const gl = this.gl2;
        if (!gl?.drawingBufferStorage || !this.halfFloatRenderTargets)
            return;
        gl.drawingBufferStorage(gl.RGBA16F, Math.max(1, this.canvas.width), Math.max(1, this.canvas.height));
    }
    deleteFramebuffer(fbo) {
        this.gl.deleteFramebuffer(fbo.framebuffer);
        this.gl.deleteTexture(fbo.texture);
    }
}
