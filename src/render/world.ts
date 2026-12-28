import * as THREE from 'three';
import type { FromWorker } from '../sim/protocol';
import type { Skin } from '../skins/skin';
import { buildBall } from './ball';
import common from './common.glsl?raw';
import { Crumbs } from './crumbs';
import { Fields, WeatherMap } from './fields';

const PLANET_VERT = /* glsl */ `
out vec3 vDir;
void main() {
  vDir = position;
  float lift = max(surfaceAt(position).r, 0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position * (1.0 + lift), 1.0);
}`;
const CLOUD_VERT = /* glsl */ `
out vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 1.172, 1.0);
}`;
const BACKDROP_VERT = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
const CRUMB_VERT = /* glsl */ `
in float size;
in vec4 paint;
uniform float uPixels;
out vec4 vPaint;
void main() {
  vPaint = paint;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_PointSize = size * uPixels / -p.z;
}`;

/** Quality steps down, never up, so the picture does not flicker between levels. */
const LEVELS = [
  { ratio: 1.75, shadow: 11, cloud: 36 },
  { ratio: 1.5, shadow: 8, cloud: 30 },
  { ratio: 1.15, shadow: 6, cloud: 22 },
  { ratio: 0.85, shadow: 3, cloud: 15 },
];

export interface Layout { cx: number; cy: number; radius: number }

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 40);
  readonly planet = new THREE.Group();
  readonly crumbs: Crumbs;
  fields: Fields | null = null;
  weather: WeatherMap | null = null;
  /** The planet as it was before the last change. */
  private before: { fields: Fields; weather: WeatherMap; sea: number; sun: number } | null = null;
  private comparing = false;
  /** Dial values as drawn. They ease towards `sea` and `sun`. */
  sea = 0;
  sun01 = 1;
  private view = 0;
  private readonly spindle: THREE.Mesh;
  private spindleWant = 0;
  level = 0;
  zoom = 1;
  /** Average milliseconds between frames. */
  frameMs = 16;
  private slow = 0;
  private distance = 6;
  private width = 1;
  private height = 1;
  private layout: Layout = { cx: 0.5, cy: 0.5, radius: 0.4 };
  private readonly scene = new THREE.Scene();
  private readonly u;

  constructor(canvas: HTMLCanvasElement, skin: Skin) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    const blank = new THREE.Data3DTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, 1);
    blank.needsUpdate = true;
    this.u = {
      uSurface: { value: null as THREE.CubeTexture | null },
      uTouch: { value: null as THREE.CubeTexture | null },
      uMatter: { value: null as THREE.CubeTexture | null },
      uAir: { value: null as THREE.CubeTexture | null }, uWind: { value: null as THREE.CubeTexture | null },
      uSea: { value: 0 }, uSun: { value: 1 }, uNatural: { value: 1 },
      uViewA: { value: 0 }, uViewB: { value: 0 }, uViewMix: { value: 1 },
      uNoise: { value: blank },
      uLight: { value: skin.light.clone() },
      uRoomLight: { value: skin.light.clone() },
      uBrushTint: { value: new THREE.Vector3(0.93, 0.9, 0.8) },
      uEye: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uReveal: { value: 0 },
      uShadowSteps: { value: 11 }, uCloudSteps: { value: 36 },
      uBrush: { value: new THREE.Vector3(0, 0, 1) }, uBrushR: { value: 0.1 }, uBrushOn: { value: 0 },
      uCenter: { value: new THREE.Vector2() }, uRadius: { value: 0.4 }, uAspect: { value: 1 }, uPixels: { value: 1 },
    };
    const material = (vert: string, frag: string, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, uniforms: this.u,
        vertexShader: `${common}\n${vert}`, fragmentShader: `${common}\n${frag}`, ...extra,
      });

    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const wall = new THREE.Mesh(tri, material(BACKDROP_VERT, skin.backdrop, { depthTest: false, depthWrite: false }));
    wall.renderOrder = -1;
    const ball = new THREE.Mesh(buildBall(160), material(PLANET_VERT, skin.planet));
    const clouds = new THREE.Mesh(buildBall(24), material(CLOUD_VERT, skin.clouds, {
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    clouds.renderOrder = 1;
    for (const m of [wall, ball, clouds]) m.frustumCulled = false;
    this.crumbs = new Crumbs(material(CRUMB_VERT, skin.crumbs));
    // The potter's spindle. Shows which way the planet is tipped.
    this.spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.62, 10), new THREE.MeshBasicMaterial({ color: 0x2a2320 }));
    this.spindle.visible = false;
    this.planet.add(ball, clouds, this.crumbs.points, this.spindle);
    this.scene.add(wall, this.planet);

    canvas.addEventListener('webglcontextrestored', () => { for (const f of [this.fields, this.weather, this.before?.fields, this.before?.weather]) f?.refill(); });
  }

  receive(m: FromWorker): void {
    if (m.type === 'world') {
      if (this.fields) { this.fields.apply(m.patch); return; } // a fresh planet reuses the same textures
      this.fields = new Fields(m.n);
      this.fields.apply(m.patch);
      this.useMaps();
    } else if (m.type === 'climate') {
      this.weather ??= new WeatherMap(m.n);
      this.weather.set(m.air, m.wind);
      this.useMaps();
    } else if (m.type === 'patch') this.fields?.apply(m.patch);
    else if (m.type === 'noise') {
      const t = new THREE.Data3DTexture(m.data, m.size, m.size, m.size);
      t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      this.u.uNoise.value = t;
    }
  }

  /** Point the shaders at today's planet, or at the one before the last change. */
  private useMaps(): void {
    const from = this.comparing && this.before ? this.before : { fields: this.fields, weather: this.weather };
    this.u.uSurface.value = from.fields?.surface ?? null;
    this.u.uTouch.value = from.fields?.touch ?? null;
    this.u.uMatter.value = from.fields?.matter ?? null;
    this.u.uAir.value = from.weather?.air ?? null;
    this.u.uWind.value = from.weather?.wind ?? null;
  }

  /** Call just before anything changes. */
  remember(): void {
    if (!this.fields || !this.weather) return;
    this.before ??= { fields: new Fields(this.fields.n), weather: new WeatherMap(this.weather.n), sea: 0, sun: 1 };
    this.before.fields.copyFrom(this.fields);
    this.before.weather.copyFrom(this.weather);
    this.before.sea = this.u.uSea.value;
    this.before.sun = this.u.uSun.value;
  }
  forget(): void { this.before = null; this.compare(false); }
  get compareState(): boolean { return this.comparing; }
  get canCompare(): boolean { return this.before !== null; }
  compare(on: boolean): void { this.comparing = on && this.before !== null; this.useMaps(); }

  /** 0 natural, 1 warmth, 2 wind, 3 rain, 4 biomes. */
  setView(view: number, instant: boolean): void {
    if (view === this.view) return;
    this.u.uViewA.value = this.view;
    this.u.uViewB.value = this.view = view;
    this.u.uViewMix.value = instant ? 1 : 0;
  }

  showSpindle(on: boolean): void { this.spindleWant = on ? 1 : 0; }

  /** What the weather is like at a spot, for the little label. */
  weatherAt(d: THREE.Vector3): { height: number; water: number; temp: number; rain: number; wind: THREE.Vector3 } | null {
    if (!this.fields || !this.weather) return null;
    const w = this.weather.at(d), m = this.fields.matterAt(d), height = this.fields.heightAt(d) - this.sea;
    return { height, water: m.water, temp: w.temp - Math.max(height, 0) * 230 + m.warm * 45, rain: w.rain, wind: w.wind };
  }

  private glide(dt: number): void {
    const k = Math.min(1, dt * 7), past = this.comparing ? this.before : null;
    this.u.uSea.value += ((past?.sea ?? this.sea) - this.u.uSea.value) * (past ? 1 : k);
    this.u.uSun.value += ((past?.sun ?? this.sun01) - this.u.uSun.value) * k;
    this.u.uViewMix.value = Math.min(1, this.u.uViewMix.value + dt / 0.9);
    if (this.u.uViewMix.value >= 1) this.u.uViewA.value = this.view;
    this.u.uNatural.value += ((this.view === 0 ? 1 : 0) - this.u.uNatural.value) * Math.min(1, dt * 5);
    const s = this.spindle.scale.y + (this.spindleWant - this.spindle.scale.y) * Math.min(1, dt * 9);
    this.spindle.scale.y = Math.max(s, 0.01);
    this.spindle.visible = s > 0.78;
  }

  set time(t: number) { this.u.uTime.value = t; }
  set reveal(r: number) { this.u.uReveal.value = r; }

  /** Direction towards the sun, in room space. */
  get sun(): THREE.Vector3 { return this.u.uRoomLight.value; }

  setBrush(dir: THREE.Vector3 | null, radius: number, tint: THREE.Vector3, dt: number): void {
    this.u.uBrushTint.value.lerp(tint, Math.min(1, dt * 12));
    if (dir) this.u.uBrush.value.copy(dir);
    this.u.uBrushR.value += (radius - this.u.uBrushR.value) * Math.min(1, dt * 18);
    const on = this.u.uBrushOn;
    on.value += ((dir ? 1 : 0) - on.value) * Math.min(1, dt * 16);
  }

  resize(width: number, height: number, layout: Layout): void {
    this.width = width; this.height = height; this.layout = layout;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, LEVELS[this.level]!.ratio));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    // Slide the picture, not the camera, so an off-center planet keeps its shape.
    this.camera.setViewOffset(width, height, (0.5 - layout.cx) * width, (0.5 - layout.cy) * height, width, height);
    this.u.uAspect.value = width / height;
  }

  /** Planet radius on screen, in CSS pixels. */
  get screenRadius(): number { return this.layout.radius * this.height * this.zoom; }

  private place(): void {
    const half = (this.camera.fov * Math.PI) / 360;
    // Silhouette of a ball: tan(angle) = 1 / sqrt(distance^2 - 1).
    const tan = this.layout.radius * this.zoom * 2 * Math.tan(half);
    this.distance = Math.sqrt(1 + 1 / (tan * tan));
    this.camera.position.set(0, 0, this.distance);
    this.camera.updateMatrixWorld();
    this.u.uCenter.value.set(this.layout.cx * (this.width / this.height), 1 - this.layout.cy);
    this.u.uRadius.value = this.layout.radius * this.zoom;
    this.u.uPixels.value = (this.height * this.renderer.getPixelRatio()) / Math.tan(half);
    const inv = this.planet.quaternion.clone().invert();
    this.u.uEye.value.copy(this.camera.position).applyQuaternion(inv);
    this.u.uLight.value.copy(this.sun).applyQuaternion(inv);
  }

  private readonly caster = new THREE.Raycaster();

  /** Where the pointer meets the terrain, in planet space, or null for the wall behind. */
  pick(x: number, y: number): THREE.Vector3 | null {
    const { origin, direction } = this.ray(x, y);
    const inv = this.planet.quaternion.clone().invert();
    const o = origin.clone().applyQuaternion(inv), d = direction.clone().applyQuaternion(inv);
    const b = o.dot(d), c = o.lengthSq();
    const start = b * b - c + 1.22 * 1.22;
    if (start <= 0) return null;
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    const from = -b - Math.sqrt(start);
    for (let t = from; t < -b + 0.1; t += 0.012) {
      p.copy(o).addScaledVector(d, t);
      const r = p.length();
      n.copy(p).divideScalar(r);
      if (r <= 1 + Math.max((this.fields?.heightAt(n) ?? 0) - this.sea, 0)) return n;
    }
    return null;
  }

  /** Point on an imaginary smooth ball, in room space. Slides around the rim when off the planet. */
  grab(x: number, y: number): THREE.Vector3 {
    const { origin, direction } = this.ray(x, y);
    const b = origin.dot(direction), disc = b * b - origin.lengthSq() + 1;
    return origin.clone().addScaledVector(direction, disc > 0 ? -b - Math.sqrt(disc) : -b).normalize();
  }

  private ray(x: number, y: number): THREE.Ray {
    this.caster.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera);
    return this.caster.ray;
  }

  render(dt: number): void {
    this.glide(dt);
    this.place();
    if (!this.fields || !this.weather) return;
    this.fields.flush(this.renderer);
    this.crumbs.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Steps quality down after about a second of slow frames. Returns true if it changed. */
  watchSpeed(ms: number): boolean {
    if (ms > 250) return false; // tab switch, not a slow frame
    this.frameMs += (ms - this.frameMs) * 0.05;
    this.slow = this.frameMs > 21 ? this.slow + 1 : 0;
    if (this.slow < 50 || this.level >= LEVELS.length - 1) return false;
    this.level++;
    this.applyLevel();
    return true;
  }

  applyLevel(): void {
    const l = LEVELS[this.level]!;
    this.u.uShadowSteps.value = l.shadow;
    this.u.uCloudSteps.value = l.cloud;
    this.slow = 0; this.frameMs = 16;
    this.resize(this.width, this.height, this.layout);
  }
}
