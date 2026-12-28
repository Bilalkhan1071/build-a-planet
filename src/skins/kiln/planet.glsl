// KILN: the planet as a glazed pot.
//   bare land  -> matte clay with throwing rings
//   vegetation -> copper-green glaze that pools in valleys and breaks on ridges
//   sea        -> cobalt glaze, thin and pale at the coast, dark where it pools
//   ice        -> white crackle glaze
in vec3 vDir;
out vec4 outColor;

uniform vec3 uBrush;      // where the finger points
uniform float uBrushR;
uniform float uBrushOn;
uniform vec3 uBrushTint;

const vec3 CLAY = vec3(0.485, 0.150, 0.075);
const vec3 SAND = vec3(0.720, 0.390, 0.190);
const vec3 WET = vec3(0.200, 0.062, 0.034);
const vec3 KEY = vec3(1.0, 0.93, 0.82) * 2.7;
const vec3 WALL = vec3(0.420, 0.505, 0.470);

vec3 bump(vec3 n, vec3 d, vec3 slope, float k) {
  slope = slope * 2.0 - 1.0;
  return normalize(n - k * (slope - d * dot(d, slope)));
}

// What the glaze reflects: a plain room, and a soft round glint from the sun.
vec3 studio(vec3 r, float blur) {
  float toSun = max(dot(r, uLight), 0.0);
  vec3 c = mix(vec3(0.30, 0.20, 0.13), WALL * 0.85, smoothstep(-0.6, 0.5, r.y));
  c *= mix(vec3(1.0), vec3(0.16, 0.22, 0.34), uNight);
  float glint = pow(toSun, mix(42.0, 9.0, blur * 2.0)) * mix(2.4, 0.9, blur * 2.0);
  return c + mix(KEY, vec3(0.75, 0.95, 1.25), uNight) * glint;
}

// Distance to the nearest crack of a 3D cell pattern.
float crackle(vec3 p) {
  vec3 b = floor(p), f = fract(p);
  float a1 = 9.0, a2 = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z), c = b + g;
    vec3 o = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
    float d = length(g + o - f);
    if (d < a1) { a2 = a1; a1 = d; } else if (d < a2) a2 = d;
  }
  return a2 - a1;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 L = uLight;
  vec4 s = surfaceAt(d);
  vec4 touch = touchAt(d);
  vec4 matter = matterAt(d);
  vec4 air = airAt(d);
  vec4 flow = textureLod(uFlow, warp(d), 0.0);
  float rainHere = air.g;
  float h = s.r;

  // Slope and curvature from four neighbors.
  vec3 t = normalize(abs(d.y) < 0.9 ? cross(vec3(0, 1, 0), d) : cross(vec3(1, 0, 0), d));
  vec3 b = cross(d, t);
  const float E = 0.0088;
  float hx0 = surfaceAt(normalize(d - t * E)).r, hx1 = surfaceAt(normalize(d + t * E)).r;
  float hy0 = surfaceAt(normalize(d - b * E)).r, hy1 = surfaceAt(normalize(d + b * E)).r;
  vec3 slope = (t * (hx1 - hx0) + b * (hy1 - hy0)) / (2.0 * E);
  float hollow = (hx0 + hx1 + hy0 + hy1) * 0.25 - h;
  // Wider neighborhood: valleys get less light.
  const float W = 0.035;
  float around = (max(surfaceAt(normalize(d - t * W)).r, 0.0) + max(surfaceAt(normalize(d + t * W)).r, 0.0)
                + max(surfaceAt(normalize(d - b * W)).r, 0.0) + max(surfaceAt(normalize(d + b * W)).r, 0.0)) * 0.25;
  float ao = clamp(1.0 - (around - max(h, 0.0)) * 17.0, 0.35, 1.12);

  vec4 fine = textureLod(uNoise, d * 3.1, 0.0);
  vec4 grit = textureLod(uNoise, d * 11.0, 0.0);
  vec4 broad = textureLod(uNoise, d * 0.9 + 0.2, 0.0);

  // On arrival, glaze pours from the top down.
  float pour = smoothstep(0.0, 0.10, uReveal * 2.5 - (1.0 - d.y) + (fine.a - 0.5) * 0.5 - 0.15);
  float sea = smoothstep(0.0009, -0.0009, h) * pour;
  float lake = smoothstep(0.0003, 0.0016, matter.r) * pour;
  // Rivers: thin glaze running in a groove, wider as they gather water.
  float river = smoothstep(0.07, 0.24, flow.r + (fine.a - 0.5) * 0.05) * smoothstep(-0.001, 0.0006, h) * pour;
  lake = max(lake, river);
  sea = max(sea, lake);
  float ice = smoothstep(0.35, 0.62, s.b + (fine.a - 0.5) * 0.35) * pour;
  float wet = s.a;

  // --- clay ---
  vec3 n = normalize(d - slope * smoothstep(-0.004, 0.002, h) * mix(0.0, 1.0, 1.0 - sea));
  float rings = sin(d.y * 150.0 + broad.a * 5.0);
  vec3 ringDir = normalize(vec3(0, 1, 0) - d * d.y + 1e-4);
  vec3 nClay = normalize(n + ringDir * rings * 0.045 * (1.0 - wet));
  nClay = bump(nClay, d, fine.rgb, 0.10);
  nClay = bump(nClay, d, grit.rgb, 0.15 * (1.0 - wet * 0.8));

  // Fingerprint: bent loops, like the pad of a thumb.
  vec2 fp = touch.xy;
  float loop = length(vec2(fp.x * 1.05, fp.y < 0.0 ? fp.y * 0.55 : fp.y)) + 0.05 * sin(fp.x * 4.0 + fp.y * 3.0);
  float ridge = sin(loop * 46.0);
  float printed = touch.b * (1.0 - s.g) * smoothstep(0.0, 0.002, h);
  vec3 across = normalize(cross(uBrush, d) + 1e-3);
  nClay = normalize(nClay + (t * cos(loop * 46.0 + 0.6) + across * 0.1) * printed * 0.24);

  float dryness = smoothstep(0.52, 0.12, rainHere);
  vec3 clay = mix(CLAY, SAND, dryness * 0.75 + (broad.a - 0.5) * 0.5);
  clay *= 0.88 + 0.25 * grit.a;
  clay = mix(clay, vec3(0.10, 0.045, 0.03), smoothstep(0.73, 0.79, grit.a) * 0.6);
  clay = mix(clay, clay * vec3(0.72, 0.62, 0.58), smoothstep(0.05, 0.15, h) * 0.65);
  clay = mix(clay, WET * (0.9 + 0.5 * fine.a), wet * 0.86);
  clay *= 1.0 + printed * ridge * 0.20;
  clay = mix(clay, vec3(0.040, 0.034, 0.032) * (0.6 + 0.9 * grit.a), touch.a * 0.9); // ash
  // Overfired ground goes dark and cindery.
  float scorch = smoothstep(0.30, 0.75, matter.g);
  clay = mix(clay, vec3(0.085, 0.045, 0.035) * (0.7 + 0.8 * fine.a), scorch * 0.72);

  // --- green glaze ---
  float coat = s.g * (0.86 + hollow * 300.0) + (fine.a - 0.5) * 0.42 * s.g;
  coat = clamp(coat, 0.0, 1.4) * pour;
  float green = smoothstep(0.16, 0.34, coat);
  vec3 thin = vec3(0.29, 0.155, 0.045);
  vec3 celadon = vec3(0.190, 0.345, 0.200);
  vec3 copper = vec3(0.026, 0.120, 0.072);
  vec3 glaze = mix(thin, celadon, smoothstep(0.20, 0.58, coat));
  glaze = mix(glaze, copper, smoothstep(0.62, 1.12, coat + (rainHere - 0.5) * 0.85));
  vec3 nGlaze = bump(normalize(d - slope * 0.72), d, fine.rgb, 0.075);

  // --- cobalt sea ---
  float depth = max(max(-h, 0.0), max(matter.r * 1.5, river * (0.004 + 0.010 * flow.r)));
  vec3 q = d * 2.3 + vec3(uTime * 0.0045, uTime * -0.003, 0.0);
  vec4 swell = textureLod(uNoise, q, 0.0);
  vec4 swell2 = textureLod(uNoise, d * 5.3 - vec3(0.0, uTime * 0.006, uTime * 0.005), 0.0);
  vec3 nSea = normalize(d - slope * 0.5 * smoothstep(0.007, 0.0, depth));
  nSea = bump(nSea, d, swell.rgb, 0.016);
  nSea = bump(nSea, d, swell2.rgb, 0.007);
  float pool = 1.0 - exp(-depth * 34.0);
  pool = clamp(pool + (swell.a - 0.5) * 0.22 * pool + (broad.a - 0.5) * 0.2 * pool, 0.0, 1.0);
  pool = max(pool, lake * 0.20);
  vec3 seaCol = mix(vec3(0.36, 0.44, 0.33), vec3(0.075, 0.235, 0.270), smoothstep(0.0, 0.17, pool));
  seaCol = mix(seaCol, vec3(0.016, 0.066, 0.215), smoothstep(0.14, 0.56, pool));
  seaCol = mix(seaCol, vec3(0.007, 0.019, 0.085), smoothstep(0.58, 0.98, pool));

  // Moving water catches the light in little dashes.
  float ripple = textureLod(uNoise, d * 13.0 + vec3(uTime * 0.05, -uTime * 0.03, uTime * 0.04), 0.0).a;
  vec3 riverCol = mix(vec3(0.045, 0.215, 0.330), vec3(0.30, 0.56, 0.60), smoothstep(0.52, 0.72, ripple) * 0.6);
  seaCol = mix(seaCol, riverCol, river * (1.0 - smoothstep(0.0, 0.004, matter.r)));

  // --- mix the materials ---
  vec3 col = mix(clay, glaze, green);
  vec3 N = normalize(mix(nClay, nGlaze, green));
  float gloss = mix(wet * 0.55, 0.75, green);
  float blur = mix(0.35, 0.10, green);

  col = mix(col, seaCol, sea);
  N = normalize(mix(N, nSea, sea));
  gloss = mix(gloss, 1.0, sea);
  blur = mix(blur, 0.0, sea);

  if (ice > 0.01) {
    float crack = crackle(d * 15.0 + fine.a * 0.8);
    float fineCrack = crackle(d * 37.0 + 5.0);
    vec3 iceCol = mix(vec3(0.80, 0.83, 0.78), vec3(0.62, 0.74, 0.74), smoothstep(0.4, 0.65, broad.a));
    iceCol *= mix(0.52, 1.0, smoothstep(0.0, 0.050, crack)) * mix(0.82, 1.0, smoothstep(0.0, 0.07, fineCrack));
    float rim = smoothstep(0.0, 0.5, ice) * (1.0 - smoothstep(0.5, 1.0, ice));
    iceCol = mix(iceCol, vec3(0.47, 0.35, 0.22), rim * 0.55);
    col = mix(col, iceCol, ice);
    N = normalize(mix(N, bump(normalize(d - slope * 0.8), d, fine.rgb, 0.05), ice));
    gloss = mix(gloss, 0.8, ice);
    blur = mix(blur, 0.06, ice);
  }

  // --- light ---
  float up = max(h, 0.0);
  vec3 P = d * (1.0 + up);
  float day = dot(d, L);
  float shadow = step(-0.25, day);
  if (day > -0.25) {
    float x = 0.007;
    for (int i = 0; i < 12; i++) {
      if (i >= uShadowSteps) break;
      vec3 p = P + (L + d * 0.04) * x;
      float r = length(p);
      if (r > 1.21) break;
      float over = max(surfaceAt(p / r).r, 0.0) + 1.0 - r;
      shadow = min(shadow, 1.0 - smoothstep(-0.002, 0.010 + x * 0.10, over));
      x *= 1.42;
    }
  }
  if (uRing > 0.12 && L.y * P.y < 0.0) { // the ring's shadow
    vec3 hit = P - L * (P.y / L.y);
    shadow *= 1.0 - 0.72 * ringAt(length(hit.xz));
  }
  shadow *= 1.0 - 0.52 * cloudCover(normalize(P + L * 0.09)) * pour;

  float facing = dot(N, L);
  float diffuse = clamp(facing * 0.92 + 0.08, 0.0, 1.0) * smoothstep(-0.12, 0.16, day) * shadow;
  vec3 V = normalize(uEye - P);
  vec3 fillDir = normalize(vec3(0.0, 1.0, 0.0) - L * 0.3);
  vec3 ambient = mix(vec3(0.13, 0.090, 0.070), vec3(0.235, 0.285, 0.285), dot(N, fillDir) * 0.5 + 0.5) * ao;
  ambient *= mix(0.42, 1.0, smoothstep(-0.55, 0.35, day));
  vec3 lit = col * (mix(KEY * mix(0.45, 1.0, uSun), vec3(0.20, 0.31, 0.52), uNight) * diffuse + ambient * mix(vec3(1.0), vec3(0.20, 0.27, 0.40), uNight));

  float cosV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.045 + 0.72 * pow(1.0 - cosV, 5.0);
  vec3 refl = studio(reflect(-V, N), blur);
  float seen = mix(0.30, 1.0, shadow) * mix(0.35, 1.0, smoothstep(-0.4, 0.25, day));
  lit += refl * fresnel * gloss * seen * mix(1.0, ao, 0.6);

  // Kiln heat: hairline cracks that only show on the dark side.
  float seam = min(abs(fine.a - 0.5 + (grit.a - 0.5) * 0.18), abs(textureLod(uNoise, d * 1.9 + 0.6, 0.0).a - 0.5) * 1.2);
  float hot = smoothstep(0.50, 0.66, textureLod(uNoise, d * 0.62 + 0.55, 0.0).a) * smoothstep(0.0, 0.004, h) * (1.0 - ice);
  // Scorched ground cracks open anywhere, and glows by day as well.
  float torch = smoothstep(0.05, 0.8, matter.b) * smoothstep(0.0, 0.003, h) * (1.0 - lake);
  hot = max(hot, max(scorch * 0.9, torch) * smoothstep(0.0, 0.004, h) * (1.0 - lake));
  float line = smoothstep(0.020, 0.002, seam) * hot;
  float glowNear = smoothstep(0.10, 0.0, seam) * hot;
  float night = max(max(smoothstep(0.10, -0.30, day), uNight * 0.9), max(torch, scorch * 0.35));
  float flicker = 0.85 + 0.15 * sin(uTime * 1.3 + broad.a * 30.0);
  lit *= 1.0 - line * 0.45;
  lit += (vec3(3.4, 0.80, 0.10) * line + vec3(0.42, 0.065, 0.008) * glowNear) * night * flicker * pour;
  lit += vec3(0.95, 0.20, 0.025) * torch * torch * (0.35 + 0.65 * fine.a);

  // After dark, tiny sea life glows where the water is shallow.
  float shallows = sea * (1.0 - ice) * smoothstep(0.030, 0.002, depth) * (1.0 - river);
  lit += vec3(0.015, 0.42, 0.46) * shallows * smoothstep(0.42, 0.75, swell.a * 0.5 + ripple * 0.5) * uNight;

  // Lava: bright cracks under a crust that closes as it cools.
  if (flow.g > 0.01) {
    float crust = textureLod(uNoise, d * 8.5 + vec3(uTime * 0.02, 0.0, uTime * 0.015), 0.0).a;
    float hotRock = smoothstep(0.02, 0.35, flow.g);
    // Glow follows thin seams between dark plates. Fresh lava has wider seams.
    float seamAt = abs(crust - 0.5) * 2.0 + abs(grit.a - 0.5) * 0.35;
    float open = smoothstep(0.10 + 0.34 * flow.g, 0.02 + 0.10 * flow.g, seamAt);
    vec3 molten = mix(vec3(0.95, 0.10, 0.008), vec3(3.4, 1.55, 0.30), open * open * smoothstep(0.1, 0.8, flow.g));
    vec3 basalt = vec3(0.030, 0.024, 0.024) * (0.5 + 1.6 * diffuse);
    lit = mix(lit, mix(basalt, molten, open), hotRock);
    lit += vec3(0.6, 0.10, 0.01) * flow.g * 0.35;
  }

  // Wildfire: a ragged, flickering front.
  float lick = textureLod(uNoise, d * 7.0 + vec3(0.0, uTime * 0.55, uTime * 0.3), 0.0).a;
  float flame = smoothstep(0.12, 0.75, matter.a * (0.55 + 0.95 * lick));
  lit = mix(lit, mix(vec3(1.5, 0.22, 0.015), vec3(3.4, 1.75, 0.35), smoothstep(0.45, 1.0, flame * lick * 1.7)), flame);
  lit += vec3(0.75, 0.16, 0.02) * matter.a * 0.45;

  for (int i = 0; i < 3; i++) { vec3 b = d - uBolts[i].xyz; lit += col * vec3(1.6, 1.8, 2.2) * uBolts[i].w * exp(-dot(b, b) * 55.0) * uNatural; }

  // Thin breath of air around the rim.
  float rimAir = pow(1.0 - clamp(dot(d, V), 0.0, 1.0), 4.0) * smoothstep(0.05, 0.0, up);
  lit = mix(lit, vec3(0.60, 0.72, 0.68) * (0.18 + 1.0 * smoothstep(-0.3, 0.6, day)) * mix(vec3(1.0), vec3(0.22, 0.32, 0.50), uNight), rimAir * 0.42);

  // Data views pour over the planet from the top, like a new glaze.
  if (uViewA > 0 || uViewB > 0) {
    float turned = smoothstep(0.0, 0.05, uViewMix * 2.45 - (1.0 - d.y) + (fine.a - 0.5) * 0.35 - 0.2);
    vec3 relief = normalize(d - slope * 0.75 * smoothstep(-0.002, 0.002, h));
    vec3 lamp = normalize(V + normalize(cross(V, vec3(0.2, 1.0, 0.1))) * 0.5 + vec3(0.0, 0.55, 0.0));
    float plate = 0.50 + 0.52 * clamp(dot(relief, lamp), 0.0, 1.0);
    vec3 a = uViewA > 0 ? dataColor(uViewA, d, h, matter.r, air, matter.g) * plate : lit;
    vec3 b2 = uViewB > 0 ? dataColor(uViewB, d, h, matter.r, air, matter.g) * plate : lit;
    lit = mix(a, b2, turned);
  }

  // Brush preview: a hand-drawn slip line around where the clay will rise.
  if (uBrushOn > 0.001) {
    float wob = (fine.a - 0.5) * 0.10;
    float dist = distance(d, uBrush) / uBrushR + wob;
    float px = fwidth(dist);
    float ring = smoothstep(0.030 + px, 0.012, abs(dist - 0.86));
    lit = mix(lit, uBrushTint, ring * 0.90 * uBrushOn);
    lit *= 1.0 + 0.16 * uBrushOn * smoothstep(0.86, 0.0, dist);
  }

  lit = lit / (1.0 + max(lit - 0.62, 0.0) * 0.72); // gentle highlight rolloff
  outColor = vec4(pow(max(lit, 0.0), vec3(1.0 / 2.2)), 1.0);
}
