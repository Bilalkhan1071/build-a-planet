import * as THREE from 'three';
import { FACES, faceToDir } from '../sim/grid';

/** Cube-sphere mesh. The vertex shader lifts each point to its terrain height. */
export function buildBall(segments: number): THREE.BufferGeometry {
  const side = segments + 1;
  const pos = new Float32Array(FACES * side * side * 3);
  const index = new Uint32Array(FACES * segments * segments * 6);
  const d = [0, 0, 0];
  let v = 0, k = 0;
  for (let face = 0; face < FACES; face++) {
    const base = face * side * side;
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      faceToDir(face, (2 * i) / segments - 1, (2 * j) / segments - 1, d);
      pos.set(d, v); v += 3;
    }
    for (let j = 0; j < segments; j++) for (let i = 0; i < segments; i++) {
      const a = base + j * side + i, b = a + 1, c = a + side, e = c + 1;
      index.set([a, c, b, b, c, e], k); k += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}
