// Four bilinear taps serve both video downsampling and Kawase blur.
// Pass separate UV distances for rectangular video targets.
precision highp float;
uniform sampler2D u_texture;
uniform vec2 u_offset;
varying vec2 v_texCoord;

void main() {
  gl_FragColor = 0.25 * (
    texture2D(u_texture, v_texCoord - u_offset) +
    texture2D(u_texture, v_texCoord + vec2(u_offset.x, -u_offset.y)) +
    texture2D(u_texture, v_texCoord + vec2(-u_offset.x, u_offset.y)) +
    texture2D(u_texture, v_texCoord + u_offset)
  );
}
