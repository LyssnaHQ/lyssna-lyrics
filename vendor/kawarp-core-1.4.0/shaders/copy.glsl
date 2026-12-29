// XY selects a sampling grid. ZW gives the tap offsets.
// With offsets, use a four-tap blur or two reductions on the grid.
// Without offsets, copy a still or resize and blur the video grid.
uniform vec4 u_resize;

vec4 row(vec3 u, float y, vec3 w) {
  return texture2D(u_texture, vec2(u.x, y)) * w.x +
         texture2D(u_texture, vec2(u.y, y)) * w.y +
         texture2D(u_texture, vec2(u.z, y)) * w.z;
}

// A read at the center of a half-size texel averages a 2 x 2 block.
// Each pair of taps in the next reduction lies within one texel of
// the nearest center. Interpolate those three centers per axis.
vec4 downsample(vec2 size, vec2 offset) {
  vec2 p = v_uv * size;
  vec2 i = floor(p);
  vec2 x = p - (i + 0.5);
  vec2 d = offset * size;
  // The two outer weights sum to max(abs(x), d) and differ by x.
  vec2 outer = max(abs(x), d);
  vec2 a = (outer - x) * 0.5;
  vec2 b = (outer + x) * 0.5;
  vec2 c = 1.0 - outer;
  // Clamp on the half-size grid before reading the original image.
  vec2 lo = (max(i - 1.0, 0.0) + 0.5) / size;
  vec2 mid = (i + 0.5) / size;
  vec2 hi = (min(i + 1.0, size - 1.0) + 0.5) / size;
  vec3 u = vec3(lo.x, mid.x, hi.x);
  vec3 w = vec3(a.x, c.x, b.x);
  return row(u, lo.y, w) * a.y + row(u, mid.y, w) * c.y + row(u, hi.y, w) * b.y;
}

void main() {
  vec2 size = u_resize.xy;
  if (u_resize.z > 0.0) {
    gl_FragColor = size.x == 0.0 ? blur(u_resize.zw) : downsample(size, u_resize.zw);
    return;
  }
  if (size.x == 0.0) {
    gl_FragColor = texture2D(u_texture, v_uv);
    return;
  }
  // A half-pixel offset is a 1:2:1 filter on the destination grid.
  // Our video sample is no larger than the grid, so this needs at
  // most four adjacent texels per axis. Pair them for bilinear reads.
  // p is in source texels. a and b are the two outer weights.
  // w is the total weight of the right pair. Both pairs have a
  // nonzero weight because the destination step d is positive.
  vec2 p = v_uv * size - 0.5;
  vec2 t = fract(p);
  vec2 d = size / 128.0;
  vec2 a = 0.25 * max(d - t, 0.0);
  vec2 b = 0.25 * max(d + t - 1.0, 0.0);
  vec2 w = t + a - b;
  vec2 base = floor(p) + 0.5;
  vec2 lo = (base - a / (1.0 - w)) / size;
  vec2 hi = (base + 1.0 + b / w) / size;
  gl_FragColor = mix(
    mix(texture2D(u_texture, lo), texture2D(u_texture, vec2(hi.x, lo.y)), w.x),
    mix(texture2D(u_texture, vec2(lo.x, hi.y)), texture2D(u_texture, hi), w.x),
    w.y);
}
