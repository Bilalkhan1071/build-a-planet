import * as THREE from 'three';
import { TILE, TILE_CELLS } from '../sim/grid';
import { fromHalf } from '../sim/half';
import type { TilePatch } from '../sim/protocol';

function makeCube(faces: Uint16Array[], n: number): THREE.CubeTexture {
  const images = faces.map((f) => {
    const t = new THREE.DataTexture(f, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    t.needsUpdate = true;
    return t;
  });
  // three.js accepts raw data faces here, though its types only mention images.
  const cube = new THREE.CubeTexture(images as unknown as HTMLImageElement[]);
  cube.format = THREE.RGBAFormat;
  cube.type = THREE.HalfFloatType;
  cube.magFilter = THREE.LinearFilter;
  cube.minFilter = THREE.LinearFilter;
  cube.generateMipmaps = false;
  cube.needsUpdate = true;
  return cube;
}

/** Face, column and row for a direction, matching the simulation grid. */
function texel(d: THREE.Vector3, n: number): [face: number, at: number] {
  const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
  let face: number, a: number, b: number, m: number;
  if (ax >= ay && ax >= az) { m = ax; face = d.x > 0 ? 0 : 1; a = d.x > 0 ? -d.z : d.z; b = -d.y; }
  else if (ay >= az) { m = ay; face = d.y > 0 ? 2 : 3; a = d.x; b = d.y > 0 ? d.z : -d.z; }
  else { m = az; face = d.z > 0 ? 4 : 5; a = d.z > 0 ? d.x : -d.x; b = -d.y; }
  const cell = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(((Math.atan(v / m) * 4) / Math.PI * 0.5 + 0.5) * n)));
  return [face, cell(b) * n + cell(a)];
}

/** Coarse weather maps. Small enough to send whole. */
export class WeatherMap {
  readonly air: THREE.CubeTexture;
  readonly wind: THREE.CubeTexture;
  private readonly airData: Uint16Array[];
  private readonly windData: Uint16Array[];

  constructor(readonly n: number) {
    const faces = () => Array.from({ length: 6 }, () => new Uint16Array(n * n * 4));
    this.air = makeCube((this.airData = faces()), n);
    this.wind = makeCube((this.windData = faces()), n);
  }

  set(air: Uint16Array, wind: Uint16Array): void {
    const size = this.n * this.n * 4;
    for (let f = 0; f < 6; f++) {
      this.airData[f]!.set(air.subarray(f * size, (f + 1) * size));
      this.windData[f]!.set(wind.subarray(f * size, (f + 1) * size));
    }
    this.refill();
  }

  copyFrom(o: WeatherMap): void {
    o.airData.forEach((f, i) => { this.airData[i]!.set(f); });
    o.windData.forEach((f, i) => { this.windData[i]!.set(f); });
    this.refill();
  }

  refill(): void { this.air.needsUpdate = true; this.wind.needsUpdate = true; }

  at(d: THREE.Vector3): { temp: number; rain: number; wind: THREE.Vector3 } {
    const [f, i] = texel(d, this.n), a = this.airData[f]!, w = this.windData[f]!, o = i * 4;
    return { temp: fromHalf(a[o]!), rain: fromHalf(a[o + 1]!), wind: new THREE.Vector3(fromHalf(w[o]!), fromHalf(w[o + 1]!), fromHalf(w[o + 2]!)) };
  }
}

/**
 * The simulation's fields as GPU cube maps. After the first upload, only tiles
 * that changed are sent. The CPU copy is kept complete so a lost graphics
 * context can be refilled, and so the pointer can feel the terrain.
 */
export class Fields {
  readonly surface: THREE.CubeTexture;
  readonly touch: THREE.CubeTexture;
  readonly matter: THREE.CubeTexture;
  readonly flow: THREE.CubeTexture;
  private readonly surfaceData: Uint16Array[];
  private readonly touchData: Uint16Array[];
  private readonly matterData: Uint16Array[];
  private readonly flowData: Uint16Array[];
  private pending: TilePatch[] = [];
  private uploaded = false;

  constructor(readonly n: number) {
    const faces = () => Array.from({ length: 6 }, () => new Uint16Array(n * n * 4));
    this.surfaceData = faces();
    this.touchData = faces();
    this.matterData = faces();
    this.flowData = faces();
    this.surface = this.makeCube(this.surfaceData);
    this.touch = this.makeCube(this.touchData);
    this.matter = this.makeCube(this.matterData);
    this.flow = this.makeCube(this.flowData);
  }

  private makeCube(faces: Uint16Array[]): THREE.CubeTexture { return makeCube(faces, this.n); }

  private origin(tile: number): [face: number, x: number, y: number] {
    const side = this.n / TILE, local = tile % (side * side);
    return [Math.floor(tile / (side * side)), (local % side) * TILE, Math.floor(local / side) * TILE];
  }

  apply(patch: TilePatch): void {
    patch.tiles.forEach((tile, k) => {
      const [face, x, y] = this.origin(tile);
      for (let row = 0; row < TILE; row++) {
        const from = (k * TILE_CELLS + row * TILE) * 4, to = ((y + row) * this.n + x) * 4;
        this.surfaceData[face]!.set(patch.surface.subarray(from, from + TILE * 4), to);
        this.touchData[face]!.set(patch.touch.subarray(from, from + TILE * 4), to);
        this.matterData[face]!.set(patch.matter.subarray(from, from + TILE * 4), to);
        this.flowData[face]!.set(patch.flow.subarray(from, from + TILE * 4), to);
      }
    });
    if (this.uploaded) this.pending.push(patch);
  }

  /** Call once per frame, before drawing. */
  flush(renderer: THREE.WebGLRenderer): void {
    if (!this.uploaded) {
      renderer.initTexture(this.surface);
      renderer.initTexture(this.touch);
      renderer.initTexture(this.matter);
      renderer.initTexture(this.flow);
      this.uploaded = true;
      return;
    }
    if (!this.pending.length) return;
    this.send(renderer, this.surface, 'surface');
    this.send(renderer, this.touch, 'touch');
    this.send(renderer, this.matter, 'matter');
    this.send(renderer, this.flow, 'flow');
    this.pending = [];
  }

  private send(renderer: THREE.WebGLRenderer, texture: THREE.CubeTexture, layer: 'surface' | 'touch' | 'matter' | 'flow'): void {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const handle = (renderer.properties.get(texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!handle) return;
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_CUBE_MAP, handle);
    renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const patch of this.pending) {
      patch.tiles.forEach((tile, k) => {
        const [face, x, y] = this.origin(tile);
        const at = k * TILE_CELLS * 4;
        gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, x, y, TILE, TILE, gl.RGBA, gl.HALF_FLOAT,
          patch[layer].subarray(at, at + TILE_CELLS * 4));
      });
    }
  }

  /** After a lost graphics context, send everything again. */
  refill(): void {
    this.pending = [];
    this.uploaded = false;
    this.surface.needsUpdate = true;
    this.touch.needsUpdate = true;
    this.matter.needsUpdate = true;
    this.flow.needsUpdate = true;
  }

  /** Remember another planet's fields as they are now. Sent to the GPU only when looked at. */
  copyFrom(o: Fields): void {
    for (const layer of ['surfaceData', 'touchData', 'matterData', 'flowData'] as const) o[layer].forEach((f, i) => { this[layer][i]!.set(f); });
    this.refill();
  }

  /** Clay height under a unit direction, measured from the ball, not the sea. */
  heightAt(d: THREE.Vector3): number { const [f, i] = texel(d, this.n); return fromHalf(this.surfaceData[f]![i * 4]!); }
  /** Water depth and warmth by hand. */
  matterAt(d: THREE.Vector3): { water: number; warm: number } {
    const [f, i] = texel(d, this.n);
    return { water: fromHalf(this.matterData[f]![i * 4]!), warm: fromHalf(this.matterData[f]![i * 4 + 1]!) };
  }
}
