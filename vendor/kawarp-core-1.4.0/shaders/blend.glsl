// Ease between consecutive blurred video samples.
uniform sampler2D u_previous;
uniform vec2 u_blend;

void main() {
  vec4 previous = texture2D(u_previous, v_uv);
  vec4 current = texture2D(u_texture, v_uv);
  // Snap the last storage step for video so identical samples converge
  // even when the interval ends before the blend reaches halfway.
  vec4 close = step(abs(current - previous), vec4(u_blend.y));
  gl_FragColor = mix(previous, current, max(vec4(u_blend.x), close));
}
