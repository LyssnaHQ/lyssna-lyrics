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
  // Covers and video samples share the same warp during a transition.
  if (u_motion.w > 0.0)
    color = mix(color, texture2D(u_previous, uv), u_motion.w);

  vec2 center = v_uv - 0.5;
  color.rgb *= 1.0 - dot(center, center) * 0.3;

  float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  // Lyssna uses Kawarp's maximum color boost on every surface.
  color.rgb = mix(vec3(gray), color.rgb, 3.0);

  // The unwarped UV covers the full viewport. Recover the pixel index
  // from that varying so the grain stays fixed to the screen.
  float noise = hash(floor(vec3(v_uv * abs(u_motion.yz), u_motion.x * 60.0)));
  color.rgb += (noise - 0.5) * 0.008;

  gl_FragColor = color;
}
