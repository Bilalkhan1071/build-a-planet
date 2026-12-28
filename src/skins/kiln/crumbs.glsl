// Clay crumbs: each point is shaded as a tiny lit ball.
in float vTone;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  vec3 n = vec3(p.x, -p.y, sqrt(1.0 - r));
  float l = clamp(dot(n, normalize(vec3(-0.58, 0.56, 0.6))), 0.0, 1.0);
  vec3 c = mix(vec3(0.20, 0.062, 0.034), vec3(0.52, 0.18, 0.09), vTone) * (0.25 + 1.9 * l);
  outColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}
