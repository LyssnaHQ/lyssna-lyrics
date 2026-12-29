// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
import * as GL from "./constants.js";
import WARP_SHADER from "./shaders/warp.glsl?raw";
import VERTEX_SHADER from "./shaders/vertex.glsl?raw";
import KAWASE_BLUR_SHADER from "./shaders/kawase-blur.glsl?raw";
import BLEND_SHADER from "./shaders/blend.glsl?raw";
import COPY_SHADER from "./shaders/copy.glsl?raw";
import FILTER_SHADER from "./shaders/video-filter.glsl?raw";
import RESIZE_SHADER from "./shaders/resize.glsl?raw";
import OUTPUT_SHADER from "./shaders/output.glsl?raw";

export function creationFailed(type) {
    throw new Error("Failed to create " + type);
}

// Schedule all links before checking status. The caller can finish buffer
// setup while the driver compiles and release partially built programs on error.
export function linkPrograms(gl, programs, gl2) {
    // Choose the warp stage at link time. On large surfaces this keeps
    // the four noise evaluations out of the fragment shader entirely.
    const output = WARP_SHADER + OUTPUT_SHADER;
    const fragments = {
        blend: BLEND_SHADER,
        copy: KAWASE_BLUR_SHADER + RESIZE_SHADER + COPY_SHADER,
        output: output + "void main(){drawCover(warpUV(v_uv));}",
        grid: output + "void main(){drawCover(v_warp);}",
    };
    // Keep reductions and copies independent of the longer video filter.
    // WebGL1 uses the resize and conventional blur in the copy program.
    if (gl2) fragments.filter = FILTER_SHADER;
    // Copy and filter read unit zero. The blend and output programs keep
    // the current endpoint on unit one so only their previous input changes.
    const sampler = (gl2 ? "precision highp sampler2D;" : "") + "uniform sampler2D u_texture;";
    const createShader = (type, source) => {
        const shader = gl.createShader(type) ?? creationFailed("shader");
        gl.shaderSource(shader, "precision highp float;varying vec2 v_uv;" + source);
        gl.compileShader(shader);
        return shader;
    };
    const vertex = createShader(GL.VERTEX_SHADER, WARP_SHADER + VERTEX_SHADER);
    try {
        for (const name of Object.keys(fragments)) {
            const program = gl.createProgram() ?? creationFailed("program");
            programs[name] = program;
            const fragment = createShader(GL.FRAGMENT_SHADER, sampler + fragments[name]);
            gl.attachShader(program, vertex);
            gl.attachShader(program, fragment);
            gl.deleteShader(fragment);
            gl.bindAttribLocation(program, 0, "a_position");
            gl.linkProgram(program);
        }
    } finally {
        gl.deleteShader(vertex);
    }
}

const MAX_LINK_WAIT_MS = 160;

// LINK_STATUS may block until the GPU compiler finishes. Wait only if
// this extension reports outstanding work, with the synchronous path
// as a fallback for drivers that never report completion.
export function waitForPrograms(gl, programs) {
    const status = gl.getExtension("KHR_parallel_shader_compile")?.COMPLETION_STATUS_KHR;
    if (!status) return;
    const links = Object.values(programs);
    const pending = () => {
        while (links.length) {
            if (gl.getProgramParameter(links.at(-1), status) === false) return true;
            links.pop();
        }
        return false;
    };
    if (!pending()) return;

    let finish;
    const ready = new Promise(resolve => {
        const limit = performance.now() + MAX_LINK_WAIT_MS;
        const check = () => {
            if (performance.now() < limit && pending()) timer = setTimeout(check, 1);
            else resolve();
        };
        let timer = setTimeout(check, 1);
        // Disposing the context must also release queued cover uploads.
        finish = () => {
            clearTimeout(timer);
            resolve();
        };
    });
    return { ready, finish };
}
