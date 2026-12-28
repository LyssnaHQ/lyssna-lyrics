attribute vec2 a_position;
void main() {
  // Two units per grid cell, including the half-cell offset on alternate rows.
  v_texCoord = a_position / 128.0;
  gl_Position = vec4(v_texCoord * 2.0 - 1.0, 0.0, 1.0);
  v_warp = u_motion.y > 0.0 ? warpUV(v_texCoord) : v_texCoord;
}
