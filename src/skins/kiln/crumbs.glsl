// Crumbs, drops, sparks and flakes: each point is shaded as a tiny lit ball.
in vec4 vPaint; // rgb = color, a = how much it glows by itself
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  vec3 n = vec3(p.x, -p.y, sqrt(1.0 - r));
  float l = clamp(dot(n, uRoomLight), 0.0, 1.0);
  vec3 c = vPaint.rgb * mix(0.25 + 1.9 * l, 1.5, vPaint.a);
  outColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}
