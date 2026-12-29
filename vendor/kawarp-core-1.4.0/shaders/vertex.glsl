attribute vec2 a_position;
void main() {
  // Normalized bytes 0..128 map to their grid positions. The triangle's
  // far vertices use 255, which maps to twice the viewport extent.
  v_uv = floor(a_position * 256.0) / 128.0;
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
  v_warp = warpUV(v_uv);
}
