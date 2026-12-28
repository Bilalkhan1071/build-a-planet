// Data views, drawn as if each map were a differently glazed plate. Color never
// works alone: warmth and rain carry scored contour lines, wind moves, and each
// biome has its own engraved pattern. The biome colors were checked by script for
// color-blind separation across all pairs (worst case 12.4, target 8).
uniform int uViewA;
uniform int uViewB;
uniform float uViewMix;

vec3 hex(int c) {
  vec3 v = vec3(float((c >> 16) & 255), float((c >> 8) & 255), float(c & 255)) / 255.0;
  return pow(v, vec3(2.2));
}
float contour(float v, float width) {
  float f = abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 1e-5);
  return 1.0 - smoothstep(width, width + 1.0, f);
}
vec3 warmthColor(float t) {
  vec3 c = mix(hex(0x1b2f6e), hex(0x6f97cf), smoothstep(-40.0, -10.0, t));
  c = mix(c, hex(0xece6d6), smoothstep(-10.0, 10.0, t));
  c = mix(c, hex(0xe09a58), smoothstep(10.0, 30.0, t));
  return mix(c, hex(0x8c2a14), smoothstep(30.0, 55.0, t));
}
vec3 rainColor(float r) {
  vec3 c = mix(hex(0xf1e8d2), hex(0x8fbcc0), smoothstep(0.05, 0.40, r));
  c = mix(c, hex(0x2f7497), smoothstep(0.40, 0.70, r));
  return mix(c, hex(0x0f2c57), smoothstep(0.70, 1.0, r));
}

// Streaks along the wind: smear fine noise in the direction the air moves, fading
// from head to tail so the direction shows even in a still picture.
float streaks(vec3 d, vec3 w) {
  float speed = length(w);
  vec3 dir = w / max(speed, 1e-4);
  float sum = 0.0;
  for (int phase = 0; phase < 2; phase++) {
    float k = fract(uTime * 0.35 + float(phase) * 0.5), a = 0.0, n = 0.0;
    for (int i = 0; i < 16; i++) {
      float back = float(i) / 15.0;
      vec3 p = normalize(d - dir * (back * 0.060 + k * 0.10) * (0.35 + speed));
      a += smoothstep(0.60, 0.78, textureLod(uNoise, p * 10.5 + float(phase) * 0.37, 0.0).a) * back;
      n += back;
    }
    sum += a / n * (1.0 - abs(k * 2.0 - 1.0));
  }
  return clamp(sum * 1.9, 0.0, 1.0) * smoothstep(0.10, 0.34, speed); // calm air leaves no mark
}

float line(float v, float duty) { return smoothstep(duty, duty - 0.25, abs(fract(v) - 0.5) * 2.0); }

vec3 biomeColor(vec3 d, float t, float r) {
  vec3 q = d * 58.0;
  if (t < -10.0) return hex(0xf3f1ea);
  if (t < 1.0) { // tundra: dots
    vec3 c = abs(fract(q * 0.75) - 0.5);
    return hex(0xc18dde) * mix(1.0, 0.45, smoothstep(0.24, 0.16, length(c)));
  }
  if (r < 0.26 || t > 47.0) return hex(0xc26427) * mix(1.0, 0.72, line(q.y + 0.35 * sin(q.x * 0.9) + 0.35 * sin(q.z * 0.9), 0.35)); // desert: ripples
  if (r < 0.44) return hex(0xb0b919) * mix(1.0, 0.62, line((q.x + q.y + q.z) * 0.62, 0.35)); // grassland: slant
  if (t > 19.0 && r > 0.6) return hex(0x3c4cb0) * mix(1.0, 1.75, max(line((q.x + q.y) * 0.8, 0.3), line((q.z - q.y) * 0.8, 0.3))); // jungle: weave
  return hex(0x0b978b) * mix(1.0, 0.55, line(length(fract(q * 0.42) - 0.5) * 3.0, 0.4)); // forest: tree rings
}

vec3 dataColor(int view, vec3 d, float h, float water, vec4 air, float warm) {
  float t = air.r - max(h, 0.0) * 230.0 + warm * 45.0;
  float r = air.g;
  vec3 c;
  if (view == 1) {
    c = warmthColor(t);
    c *= 1.0 - 0.42 * contour(t / 10.0, 0.5);
    c = mix(c, hex(0x1d2430), smoothstep(2.0, 0.8, abs(t) / max(fwidth(t), 1e-4)) * 0.85); // the freezing line
  } else if (view == 2) {
    vec3 w = textureLod(uWind, warp(d), 0.0).xyz;
    float speed = length(w);
    c = mix(hex(0xdcd8c6), hex(0x5d8a86), smoothstep(0.05, 0.55, speed));
    c = mix(c, hex(0x1f4650), smoothstep(0.55, 1.0, speed));
    c = mix(c, hex(0x2a2320), streaks(d, w) * (1.0 - smoothstep(0.5, 0.8, speed)) * 0.85);
    c = mix(c, hex(0xfffbe9), streaks(d, w) * smoothstep(0.5, 0.8, speed) * 0.9);
  } else if (view == 3) {
    c = rainColor(r);
    c *= 1.0 - 0.38 * contour(r * 6.0, 0.4);
  } else {
    c = h < 0.0 || water > 0.0006 ? hex(0x39464a) : biomeColor(d, t, r);
    if (h < 0.0 && t < -10.0) c = hex(0xf3f1ea) * 0.9;
  }
  float coast = smoothstep(2.2, 0.9, abs(h) / max(fwidth(h), 1e-6));
  coast *= smoothstep(0.10, 0.34, dot(d, normalize(uEye - d))); // no scribbles at the rim
  return mix(c, hex(0x2a2320), coast * 0.8);
}
