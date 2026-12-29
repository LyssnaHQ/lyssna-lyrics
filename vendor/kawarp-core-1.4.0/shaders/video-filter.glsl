// WebGL2 transposes on each pass, so both axes share this shader.
// XY are the first table row and source length relative to the grid.
// ZW scale the portion of the texture occupied by the source image.
uniform vec4 u_axis;
uniform sampler2D u_kernel;

// Each table texel supplies coordinates and weights for two bilinear
// reads. Together they cover four source pixels along one row.
void sampleRow(inout vec4 sum, vec4 line, float row) {
  vec4 taps = texture2D(u_kernel, vec2(line.x, row / 44.0));
  sum += texture2D(u_texture, vec2(line.y + taps.x * line.z, line.w)) * taps.y;
  sum += texture2D(u_texture, vec2(line.y + taps.z * line.z, line.w)) * taps.w;
}

vec4 filterVideo(vec4 axis) {
  // Mirror the table for the second half of the output.
  float at = 2.0 * min(v_uv.y, 1.0 - v_uv.y);
  float origin = step(0.5, v_uv.y) * axis.z;
  float scale = axis.z - 2.0 * origin;
  float y = v_uv.x * axis.w;
  if (y > 1.0) return vec4(0.0);
  vec4 sum = vec4(0.0);
  vec4 line = vec4(at, origin, scale, y);

  // The blur extends 36 grid pixels from the center. Include the
  // half pixel for bilinear resizing. Near the edge the remaining
  // rows are empty if the last sample fits in the first 44 or 56.
  float end = (at * 64.0 + 36.0) * axis.y + 0.5;

  // Short constant loops let drivers schedule the reads together.
  // All three grids use the first 11 rows, split into 3 and 8.
  for (int i = 0; i < 3; i++) sampleRow(sum, line, axis.x + float(i));
  for (int i = 3; i < 11; i++) sampleRow(sum, line, axis.x + float(i));

  if (end <= 44.0 || axis.y <= 72.0 / 128.0) return sum;
  for (int i = 11; i < 14; i++) sampleRow(sum, line, axis.x + float(i));
  if (end <= 56.0 || axis.y <= 96.0 / 128.0) return sum;
  for (int i = 14; i < 19; i++) sampleRow(sum, line, axis.x + float(i));
  return sum;
}

void main() {
  gl_FragColor = filterVideo(u_axis);
}