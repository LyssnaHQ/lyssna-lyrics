// Four bilinear taps average a 4x4 source footprint for reductions up to 4x
precision highp float;
uniform sampler2D u_texture;
uniform vec2 u_texelSize;
varying vec2 v_texCoord;

void main() {
  vec2 offset = u_texelSize * 0.25;
  gl_FragColor = 0.25 * (
    texture2D(u_texture, v_texCoord + vec2(-offset.x, -offset.y)) +
    texture2D(u_texture, v_texCoord + vec2(offset.x, -offset.y)) +
    texture2D(u_texture, v_texCoord + vec2(-offset.x, offset.y)) +
    texture2D(u_texture, v_texCoord + vec2(offset.x, offset.y))
  );
}
