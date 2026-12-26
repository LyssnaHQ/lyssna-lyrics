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
  // the shadow stack. Copy it before releasing its Rust allocation.
  function vector(run: (out: number) => void) {
    const out = stack(-16);
    try {
      run(out);
      if (view.buffer !== memory.buffer) view = new DataView(memory.buffer);
      const ptr = view.getUint32(out, true);
      const length = view.getUint32(out + 4, true);
      try {
        if (!floats.byteLength) floats = new Float64Array(memory.buffer);
        return floats.slice(ptr / 8, ptr / 8 + length);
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
    stepScroll(position: number, velocity: number, target: number, seconds: number) {
      return vector(out => engine.stepScroll(out, position, velocity, target, seconds));
    },
    stepBodies(active: Float64Array, dt: number, field: Float64Array,
      vx: number, vy: number, exiting: Float64Array) {
      return vector(out => engine.stepBodies(out, copy(active), active.length, dt,
        copy(field), field.length, vx, vy, copy(exiting), exiting.length));
    },
    spawnBody(body: Float64Array, occupied: Float64Array, field: Float64Array,
      reduced: boolean, across: number, down: number, phase: number) {
      return vector(out => engine.spawnBody(out, copy(body), body.length, copy(occupied), occupied.length,
        copy(field), field.length, reduced, across, down, phase));
    },
    staticLayout(bodies: Float64Array, sizes: Uint32Array, field: Float64Array) {
      return vector(out => engine.staticLayout(out, copy(bodies), bodies.length, copySizes(sizes), sizes.length,
        copy(field), field.length));
    },
  };
}
