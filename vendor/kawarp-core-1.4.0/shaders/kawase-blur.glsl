// Four bilinear taps serve both video downsampling and Kawase blur.
// Pass separate UV distances for rectangular video targets.
uniform vec2 u_offset;

void main() {
  vec2 other = vec2(u_offset.x, -u_offset.y);
  gl_FragColor = 0.25 * (
    texture2D(u_texture, v_uv - u_offset) +
    texture2D(u_texture, v_uv + other) +
    texture2D(u_texture, v_uv - other) +
    texture2D(u_texture, v_uv + u_offset)
  );
}
