uniform sampler2D u_texture;
uniform sampler2D u_previous;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

void main() {
  // Small surfaces cost less to warp per pixel. The sampler clamps at the edge.
  vec2 uv = u_motion.y > 0.0 ? v_warp : warpUV(v_uv);
  vec4 color = texture2D(u_texture, uv);
  // Both covers use the same warp. Blend in the output pass.
  if (u_motion.z > 0.0)
    color = mix(color, texture2D(u_previous, uv), u_motion.z);

  vec2 center = v_uv - 0.5;
  color.rgb *= 1.0 - dot(center, center) * 0.3;

  float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  // Lyssna uses Kawarp's maximum color boost on every surface.
  color.rgb = mix(vec3(gray), color.rgb, 3.0);

  float noise = hash(floor(vec3(gl_FragCoord.xy, u_motion.x * 60.0)));
  color.rgb += (noise - 0.5) * 0.008;

  gl_FragColor = color;
}
