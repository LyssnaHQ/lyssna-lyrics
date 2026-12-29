// Four bilinear taps serve both video downsampling and Kawase blur.
// Pass separate UV distances for rectangular video targets.
vec4 blur(vec2 offset) {
  vec2 other = vec2(offset.x, -offset.y);
  return 0.25 * (
    texture2D(u_texture, v_uv - offset) +
    texture2D(u_texture, v_uv + other) +
    texture2D(u_texture, v_uv - other) +
    texture2D(u_texture, v_uv + offset)
  );
}
