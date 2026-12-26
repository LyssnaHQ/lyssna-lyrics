import type { ScrollSpring } from "../lyric-motion";
import type { Body, Field } from "../space-gravity";
import { buffersFor, pack, unpack } from "../space-gravity-buffers";

// Numeric subset of Lyssna Desktop's wasm-bindgen interface (679211d).
// Regenerate the companion binary with scripts/trim-lyric-engine.mjs.
interface EngineExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  __wbindgen_export(size: number, alignment: number): number;
  __wbindgen_export3(ptr: number, size: number, alignment: number): void;
  __wbindgen_add_to_stack_pointer(delta: number): number;
  glideScroll(from: number, to: number, elapsed: number): number;
  lineBlur(distance: number): number;
  tuneMotion(legacy: boolean, idle: number, wordScale: number, letterScale: number, lift: number, glow: number,
    scaleHz: number, scaleDamping: number, liftHz: number, liftDamping: number,
    glowHz: number, glowDamping: number, blur: number): void;
  stepScroll(out: number, position: number, velocity: number, target: number, seconds: number): void;
  stepBodies(out: number, active: number, length: number, dt: number, field: number, geometry: number,
    vx: number, vy: number, exiting: number, exitingLength: number): void;
  spawnBody(out: number, body: number, length: number, occupied: number, occupiedLength: number,
    field: number, geometry: number, reduced: boolean, across: number, down: number, phase: number): void;
  staticLayout(out: number, bodies: number, length: number, sizes: number, lines: number,
    field: number, geometry: number): void;
}

export function bindEngine(module: WebAssembly.Module) {
  // The original function table retains the Rust string conversion import.
  // wasm-bindgen reserves its first 1,028 handles for built-in values.
  const strings: string[] = [];
  const instance = new WebAssembly.Instance(module, {
    "./lyric_engine_bg.js": {
      __wbindgen_generic_0000000000000001(ptr: number, length: number) {
        const bytes = new Uint8Array(engine.memory.buffer, ptr, length);
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        return 1028 + strings.push(text) - 1;
      },
    },
  });
  const engine = instance.exports as EngineExports;
  const { memory, __wbindgen_export: allocate, __wbindgen_export3: free,
    __wbindgen_add_to_stack_pointer: stack } = engine;
  let floats = new Float64Array(memory.buffer);
  let view = new DataView(memory.buffer);

  // Rust takes ownership of input vectors. Allocation or a call into Rust
  // can grow memory, detaching every previous view.
  function copy(values: Float64Array) {
    const ptr = allocate(values.byteLength, 8) >>> 0;
    if (!floats.byteLength) floats = new Float64Array(memory.buffer);
    floats.set(values, ptr / 8);
    return ptr;
  }

  function copySizes(values: Uint32Array) {
    const ptr = allocate(values.byteLength, 4) >>> 0;
    new Uint32Array(memory.buffer, ptr, values.length).set(values);
    return ptr;
  }

  // Each returned vector is a little-endian (pointer, length) pair on
  // the shadow stack. Consume it in place before freeing it. Readers
  // must stay synchronous and never retain or invalidate the memory view.
  function vector(run: (out: number) => void, read: (values: Float64Array, at: number) => void) {
    const out = stack(-16);
    try {
      run(out);
      if (view.buffer !== memory.buffer) view = new DataView(memory.buffer);
      const ptr = view.getUint32(out, true);
      const length = view.getUint32(out + 4, true);
      try {
        if (!floats.byteLength) floats = new Float64Array(memory.buffer);
        read(floats, ptr / 8);
      } finally {
        free(ptr, length * 8, 8);
      }
    } finally {
      stack(16);
    }
  }

  return {
    glideScroll: engine.glideScroll,
    lineBlur: engine.lineBlur,
    tuneMotion: engine.tuneMotion,
    stepScroll(spring: ScrollSpring, seconds: number) {
      vector(out => engine.stepScroll(out, spring.position, spring.velocity, spring.target, seconds),
        (values, at) => {
          spring.position = values[at];
          spring.velocity = values[at + 1];
        });
    },
    stepBodies(bodies: Body[], dt: number, field: Field, vx: number, vy: number, exiting: Body[]) {
      const buffers = buffersFor(field);
      const active = buffers.active = pack(bodies, buffers.active);
      const leaving = buffers.exiting = pack(exiting, buffers.exiting);
      const geometry = buffers.geometry;
      vector(out => engine.stepBodies(out, copy(active), active.length, dt,
        copy(geometry), geometry.length, vx, vy, copy(leaving), leaving.length),
        (values, at) => {
          unpack(bodies, values, at);
          unpack(exiting, values, at + active.length);
        });
    },
    spawnBody(body: Body, occupied: Body[], field: Field,
      reduced: boolean, across: number, down: number, phase: number) {
      const single = [body];
      const input = pack(single), others = pack(occupied), geometry = buffersFor(field).geometry;
      vector(out => engine.spawnBody(out, copy(input), input.length, copy(others), others.length,
        copy(geometry), geometry.length, reduced, across, down, phase),
        (values, at) => unpack(single, values, at));
    },
    staticLayout(lines: Body[][], field: Field) {
      const bodies = lines.flat();
      const sizes = Uint32Array.from(lines, line => line.length);
      const input = pack(bodies), geometry = buffersFor(field).geometry;
      vector(out => engine.staticLayout(out, copy(input), input.length, copySizes(sizes), sizes.length,
        copy(geometry), geometry.length),
        (values, at) => unpack(bodies, values, at));
    },
  };
}
