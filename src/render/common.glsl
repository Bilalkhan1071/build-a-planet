// Shared by every skin. All positions are in the planet's own space, where the
// ball has radius 1, so the simulation data never has to be rotated.
precision highp float;
precision highp samplerCube;
precision highp sampler3D;

uniform samplerCube uSurface; // height, green, ice, wet
uniform samplerCube uTouch;   // fingerprint u, v, strength, ash
uniform samplerCube uMatter;  // water depth, warmth by hand, ember glow, flame
uniform samplerCube uFlow;    // river, molten rock
uniform samplerCube uAir;     // sea-level temperature, rain, damp air, smoke
uniform samplerCube uWind;    // wind, planet space
uniform float uRing;          // 0 = none, 1 = full ring
uniform vec4 uBolts[3];       // lightning: direction, brightness
uniform float uSea;           // sea level
uniform float uNight;        // 0 = day, 1 = night in the whole room
uniform float uSun;           // sun strength
uniform float uNatural;       // 1 = natural view, 0 = data view
uniform sampler3D uNoise;     // rgb = slope, a = value
uniform vec3 uLight;          // towards the light, planet space
uniform vec3 uRoomLight;      // the same, in room space
uniform vec3 uEye;            // camera, planet space
uniform float uTime;
uniform float uReveal;        // 0 = bare clay, 1 = fully glazed
uniform int uShadowSteps;
uniform int uCloudSteps;

// The grid spaces cells by equal angle; a cube map spaces them by tangent.
// atan() converts between the two.
vec3 warp(vec3 d) {
  vec3 a = abs(d);
  return atan(d / max(a.x, max(a.y, a.z))) * 1.2732395;
}
// Heights are measured from today's sea level.
vec4 surfaceAt(vec3 d) { vec4 s = textureLod(uSurface, warp(d), 0.0); s.r -= uSea; return s; }
vec4 touchAt(vec3 d) { return textureLod(uTouch, warp(d), 0.0); }
vec4 airAt(vec3 d) { return textureLod(uAir, warp(d), 0.0); }
vec4 matterAt(vec3 d) { return textureLod(uMatter, warp(d), 0.0); }
// Thickness of the ring at a distance from the middle: fine grooves and one clear gap.
float ringAt(float r) {
  float edge = smoothstep(1.38, 1.43, r) * smoothstep(1.85, 1.79, r);
  float gap = 1.0 - smoothstep(0.030, 0.016, abs(r - 1.655));
  float grooves = 0.55 + 0.9 * (textureLod(uNoise, vec3(r * 7.0, 0.31, 0.77), 0.0).a - 0.25) + 0.35 * (textureLod(uNoise, vec3(r * 27.0, 0.6, 0.1), 0.0).a - 0.5);
  return clamp(edge * gap * grooves, 0.0, 1.0) * smoothstep(0.12, 0.85, uRing) * 0.88;
}
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Evenly spread dither. Smoother to the eye than random noise.
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// How much of the sky above direction d is cloud. The ground uses the same
// function for its shadows, so clouds and shadows always agree.
float cloudCover(vec3 d) {
  float a = uTime * 0.012;
  float c = cos(a), s = sin(a);
  vec3 q = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
  float big = textureLod(uNoise, q * vec3(0.23, 0.36, 0.23) + vec3(0.13, uTime * 0.0009, 0.41), 0.0).a;
  float mid = textureLod(uNoise, q * vec3(0.62, 0.95, 0.62) + 0.37, 0.0).a;
  // Clouds gather where the simulation says it rains.
  float belt = 0.012;
  return smoothstep(0.545, 0.72, big * 0.56 + mid * 0.44 + belt + (airAt(d).g - 0.40) * 0.17);
}
