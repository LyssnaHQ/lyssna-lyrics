// On WebGL2 the horizontal and vertical passes share this shader.
// Each write transposes the result. The second pass reads the first
// sourceHeight columns of the 128 by 128 scratch texture.
uniform sampler2D u_kernel;

vec4 resizeVideo(vec4 axis) {
  // XY select the first table row and its count. ZW scale the source
  // rectangle. Negative Z distinguishes filtering from downsampling.
  // The second half of the output uses the same weights in reverse.
  float at = 2.0 * min(v_uv.y, 1.0 - v_uv.y);
  float origin = step(0.5, v_uv.y) * -axis.z;
  float scale = -axis.z - 2.0 * origin;
  float y = v_uv.x * axis.w;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 19; i++) {
    if (float(i) >= axis.y) break;
    float row = (axis.x + float(i)) / 44.0;
    vec4 taps = texture2D(u_kernel, vec2(at, row));
    sum += texture2D(u_texture, vec2(origin + taps.x * scale, y)) * taps.y;
    sum += texture2D(u_texture, vec2(origin + taps.z * scale, y)) * taps.w;
  }
  return sum;
}
