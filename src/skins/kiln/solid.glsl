// KILN figures and rocks: small matte clay things. Colors above 1 glow.
in vec3 vNor;
in vec3 vPos;
in vec3 vTint;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNor), up = normalize(vPos);
  float r = length(vPos), along = dot(vPos, uLight);
  // In the planet's shadow?
  float off = length(vPos - uLight * along);
  float lightHere = along > 0.0 ? 1.0 : smoothstep(0.97, 1.03, off);
  float d = clamp(dot(n, uLight) * 0.85 + 0.15, 0.0, 1.0) * lightHere;
  vec3 tint = min(vTint, vec3(1.0));
  vec3 lit = tint * (vec3(1.0, 0.93, 0.82) * 2.6 * mix(0.45, 1.0, uSun) * d + mix(vec3(0.12, 0.09, 0.08), vec3(0.26, 0.31, 0.30), dot(n, up) * 0.5 + 0.5));
  lit *= mix(vec3(1.0), vec3(0.26, 0.34, 0.50), uNight);
  lit += max(vTint - 0.9, 0.0) * 1.3;
  lit = lit / (1.0 + max(lit - 0.62, 0.0) * 0.72);
  outColor = vec4(pow(lit, vec3(1.0 / 2.2)), 1.0);
}
