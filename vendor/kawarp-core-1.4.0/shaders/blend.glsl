// Mix album crossfades and ease between video samples.
precision highp float;
uniform sampler2D u_texture1;
uniform sampler2D u_texture2;
uniform vec2 u_blend;
varying vec2 v_texCoord;

void main() {
  vec4 color1 = texture2D(u_texture1, v_texCoord);
  vec4 color2 = texture2D(u_texture2, v_texCoord);
  // Snap the last storage step for video so identical samples converge
  // even when the interval ends before the blend reaches halfway.
  vec4 close = step(abs(color2 - color1), vec4(u_blend.y));
  gl_FragColor = mix(color1, color2, max(vec4(u_blend.x), close));
}
