// KILN clouds: tufts of kiln steam. A short ray-march through a thin shell.
in vec3 vDir;
out vec4 outColor;

const float LO = 1.045;
const float HI = 1.165;

float density(vec3 p, float r, float cover) {
  float x = (r - LO) / (HI - LO);
  float dome = smoothstep(0.0, 0.16, x) * (1.0 - smoothstep(0.12, 1.0, x / max(cover, 0.05)));
  float curl = textureLod(uNoise, p * 1.55 + vec3(uTime * 0.004, 0.0, uTime * 0.003), 0.0).a;
  float puff = textureLod(uNoise, p * 4.6 - vec3(0.0, uTime * 0.008, 0.0), 0.0).a;
  return clamp(cover * dome * 1.7 - (1.0 - curl) * 0.52 - (1.0 - puff) * 0.26, 0.0, 1.0);
}

void main() {
  if (uNatural < 0.01) discard;
  vec3 ro = uEye, rd = normalize(vDir * HI - uEye);
  float b = dot(ro, rd), c = dot(ro, ro);
  float disc = b * b - c + HI * HI;
  if (disc <= 0.0) discard;
  float near = -b - sqrt(disc), far = -b + sqrt(disc);
  float ground = b * b - c + 1.0;
  if (ground > 0.0) far = -b - sqrt(ground);

  // Stride through clear air, then take small careful steps inside a cloud.
  float fineStep = 0.33 / float(uCloudSteps);
  float stride = fineStep * 1.7;
  float stepLen = fineStep;
  float x = near + fineStep * dither(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float left = 1.0;
  bool inside = false;
  for (int i = 0; i < 84; i++) {
    if (i >= uCloudSteps || left < 0.03 || x > far) break;
    vec3 p = ro + rd * x;
    float r = length(p);
    vec3 d = p / r;
    stepLen = stride;
    if (r > LO && r < HI) {
      vec4 s = surfaceAt(d);
      if (r < 1.0 + s.r) break; // behind a mountain
      float smoke = smoothstep(0.02, 0.8, airAt(d).a);
      float cover = cloudCover(d) + s.a * 0.40 + smoke * 0.75; // wet clay steams, fires smoke
      cover *= smoothstep(0.55, 1.0, uReveal);
      if (cover <= 0.02) inside = false;
      else if (!inside && i > 0) { // strode into a cloud: back up and walk in, so edges stay smooth
        inside = true;
        x -= stride - fineStep;
        continue;
      } else {
        inside = true;
        stepLen = fineStep;
        float den = density(p, r, min(cover, 1.0));
        if (den > 0.002) {
          vec3 pl = p + uLight * 0.034;
          float rl = length(pl);
          float shade = exp(-3.1 * density(pl, rl, min(cloudCover(pl / rl) + s.a * 0.40, 1.0)));
          float day = smoothstep(-0.22, 0.32, dot(d, uLight));
          vec3 lit = mix(vec3(0.42, 0.50, 0.50), vec3(1.16, 1.10, 0.99), shade * (0.45 + 0.55 * smoothstep(LO, HI - 0.05, r)));
          lit = mix(vec3(0.19, 0.235, 0.23), lit, day);
          lit *= mix(vec3(1.0), vec3(0.15, 0.21, 0.33), uNight);
          lit = mix(lit, vec3(0.13, 0.115, 0.105) * (1.0 - 0.6 * uNight) * (0.6 + 0.9 * shade) + vec3(0.35, 0.09, 0.01) * smoke * (1.0 - smoothstep(LO, LO + 0.05, r)), smoke * 0.85);
          for (int k = 0; k < 3; k++) { vec3 b = d - uBolts[k].xyz; lit += vec3(1.5, 1.7, 2.1) * uBolts[k].w * exp(-dot(b, b) * 90.0); }
          float a = 1.0 - exp(-den * stepLen * mix(34.0, 62.0, day));
          sum += lit * a * left;
          left *= 1.0 - a;
        }
      }
    }
    x += stepLen;
  }
  float alpha = (1.0 - left) * uNatural;
  sum *= uNatural;
  if (alpha < 0.003) discard;
  vec3 col = pow(sum / alpha, vec3(1.0 / 2.2));
  outColor = vec4(col * alpha, alpha);
}
