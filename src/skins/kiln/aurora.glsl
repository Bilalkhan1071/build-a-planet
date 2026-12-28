// KILN auroras: thin curtains near the poles, only where it is night.
in vec3 vPos;
in float vHigh;
out vec4 outColor;
void main() {
  vec3 d = normalize(vPos);
  float night = max(smoothstep(0.12, -0.30, dot(d, uLight)), uNight);
  if (night * uNatural < 0.01) discard;
  float fold = textureLod(uNoise, vec3(d.x * 1.4 + uTime * 0.010, uTime * 0.012, d.z * 1.4), 0.0).a;
  float rays = textureLod(uNoise, vec3(d.x * 5.0, uTime * 0.04, d.z * 5.0), 0.0).a;
  float a = smoothstep(0.38, 0.74, fold) * (0.55 + 0.45 * smoothstep(0.25, 0.80, rays));
  a *= smoothstep(0.0, 0.10, vHigh) * pow(1.0 - vHigh, 2.2) * night * uNatural * smoothstep(0.7, 1.0, uReveal);
  vec3 c = mix(vec3(0.30, 0.95, 0.58), vec3(0.18, 0.35, 0.95), smoothstep(0.15, 0.8, vHigh));
  outColor = vec4(c * a * mix(0.50, 0.95, uNight), 0.0);
}
