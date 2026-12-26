// Moves at least one storage step toward the target, so half-float and 8-bit
// history cannot stall short of it when the per-frame response is tiny
precision highp float;
uniform sampler2D u_texture;
uniform sampler2D u_history;
uniform float u_response;
uniform float u_minStep;
varying vec2 v_texCoord;

void main() {
  vec4 history = texture2D(u_history, v_texCoord);
  vec4 current = texture2D(u_texture, v_texCoord);
  vec4 blended = mix(history, current, u_response);
  vec4 remaining = current - history;
  vec4 minimal = history + sign(remaining) * min(abs(remaining), vec4(u_minStep));
  gl_FragColor = mix(
    minimal,
    blended,
    step(abs(minimal - history), abs(blended - history))
  );
}
