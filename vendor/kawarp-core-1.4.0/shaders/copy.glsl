// Combine video resampling with the first half-pixel Kawase pass.
// A zero size selects ordinary resampling for full-size still images.
uniform vec2 u_size;

void main() {
  if (u_size.x == 0.0) {
    gl_FragColor = texture2D(u_texture, v_uv);
    return;
  }
  // A half-pixel offset is a 1:2:1 filter on the destination grid.
  // Our video sample is no larger than the grid, so this needs at
  // most four adjacent texels per axis. Pair them for bilinear reads.
  // p is in source texels. a and b are the two outer weights.
  // w is the total weight of the right pair. Both pairs have a
  // nonzero weight because the destination step d is positive.
  vec2 p = v_uv * u_size - 0.5;
  vec2 t = fract(p);
  vec2 d = u_size / 128.0;
  vec2 a = 0.25 * max(d - t, 0.0);
  vec2 b = 0.25 * max(d + t - 1.0, 0.0);
  vec2 w = t + a - b;
  vec2 base = floor(p) + 0.5;
  vec2 lo = (base - a / (1.0 - w)) / u_size;
  vec2 hi = (base + 1.0 + b / w) / u_size;
  gl_FragColor = mix(
    mix(texture2D(u_texture, lo), texture2D(u_texture, vec2(hi.x, lo.y)), w.x),
    mix(texture2D(u_texture, vec2(lo.x, hi.y)), texture2D(u_texture, hi), w.x),
    w.y);
}
