// Shared by the vertex and output stages. Keep displacement unclamped
// until the final sample so interpolation works at the image edges.
// Seconds, width, height, previous frame weight.
uniform vec4 u_motion;
varying vec2 v_warp;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
// Center the lattice coordinates to keep the polynomial below 2^22.
vec2 center289(vec2 x) { return x - floor(x * (1.0 / 289.0) + 0.5) * 289.0; }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                      -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  float right = float(x0.x > x0.y);
  vec2 i1 = vec2(right, 1.0 - right);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = center289(i);
  // The double permutation reduces to one polynomial modulo 289.
  // All terms containing 34 squared vanish since 34 * 34 = 4 * 289.
  vec3 y = i.y + vec3(0.0, i1.y, 1.0);
  // The three triangle corners add zero, one and two to x + y.
  vec3 sum = i.x + i.y + vec3(0.0, 1.0, 2.0);
  vec3 p = mod289(sum + 34.0 * (sum * sum + y * y));
  vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
  m = m*m; m = m*m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 a = x - floor(x + 0.5);
  m *= 1.79284291400159 - 0.85373472095314 * (a*a + h*h);
  vec3 g = a * vec3(x0.x, x12.xz) + h * vec3(x0.y, x12.yw);
  return 130.0 * dot(m, g);
}

vec2 warpUV(vec2 uv) {
  float weight = 1.0 - smoothstep(0.0, 0.7, length(uv - 0.5));
  // Leave the corners fixed without evaluating either noise octave.
  if (weight == 0.0) return uv;
  float t = u_motion.x * 0.05;

  // Large-scale movement (slow, big blobs)
  float n1 = snoise(uv * 0.35 + vec2(t, t * 0.7));
  float n2 = snoise(uv * 0.35 + vec2(-t * 0.8, t * 0.5) + vec2(50.0, 50.0));

  // Medium-scale detail (adds organic movement)
  float n3 = snoise(uv * 0.9 + vec2(t * 1.2, -t) + vec2(100.0, 0.0));
  float n4 = snoise(uv * 0.9 + vec2(-t, t * 1.1) + vec2(0.0, 100.0));

  // Combine two octaves
  return uv + vec2(
    n1 * 0.65 + n3 * 0.35,
    n2 * 0.65 + n4 * 0.35
  ) * weight;
}
