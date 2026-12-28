// KILN ring: clay dust in fine turned grooves, with the planet's shadow across it.
in vec3 vPos;
out vec4 outColor;
void main() {
  float r = length(vPos.xz);
  float a = ringAt(r);
  if (a < 0.004) discard;
  float along = dot(vPos, uLight), off = length(vPos - uLight * along);
  float lit = along > 0.0 ? 1.0 : smoothstep(0.96, 1.05, off);
  float grain = textureLod(uNoise, vec3(vPos.xz * 3.0, r * 5.0), 0.0).a;
  vec3 c = mix(vec3(0.55, 0.27, 0.15), vec3(0.86, 0.72, 0.52), smoothstep(0.3, 0.7, textureLod(uNoise, vec3(r * 5.3, 0.2, 0.7), 0.0).a));
  c *= (0.10 + 1.15 * lit * mix(0.5, 1.0, uSun)) * (0.8 + 0.4 * grain);
  c *= mix(vec3(1.0), vec3(0.22, 0.29, 0.44), uNight);
  outColor = vec4(pow(c, vec3(1.0 / 2.2)) * a, a);
}
