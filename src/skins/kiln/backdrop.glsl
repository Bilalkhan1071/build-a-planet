// KILN backdrop: a plastered studio wall with the planet's soft shadow on it.
in vec2 vUv;
out vec4 outColor;
uniform vec2 uCenter;  // planet center, in units of screen height
uniform float uRadius; // planet radius, same units
uniform float uAspect;

void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 q = (p - uCenter) / uRadius;
  float lightFall = smoothstep(2.6, -0.4, length(q - uRoomLight.xy * 2.1));
  vec3 wall = mix(vec3(0.300, 0.370, 0.345), vec3(0.560, 0.635, 0.590), lightFall);
  float plaster = textureLod(uNoise, vec3(p * 0.9, 0.3), 0.0).a * 0.65 + textureLod(uNoise, vec3(p * vec2(2.2, 5.0), 0.7), 0.0).a * 0.35;
  wall *= 0.95 + plaster * 0.10;
  vec2 away = -uRoomLight.xy;
  float front = smoothstep(-0.35, 0.35, uRoomLight.z);
  vec2 s = (q - away * 0.50) * vec2(1.0, 1.03);
  float shade = smoothstep(1.42, 0.55, length(s));
  float core = smoothstep(1.14, 0.80, length(q - away * 0.22));
  wall *= 1.0 - (0.46 * shade + 0.22 * core) * mix(0.35, 1.0, front);
  wall = pow(wall, vec3(1.0 / 2.2));
  outColor = vec4(wall + (hash12(gl_FragCoord.xy) - 0.5) * 0.014, 1.0);
}
