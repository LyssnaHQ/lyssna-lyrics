attribute vec2 a_position;
void main() {
  // Recover the byte before scaling. Each grid cell spans two units.
  v_uv = floor(a_position * 255.0 + 0.5) / 128.0;
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
  v_warp = warpUV(v_uv);
}
