import { Vector3 } from 'three';
import type { Skin } from '../skin';
import backdrop from './backdrop.glsl?raw';
import clouds from './clouds.glsl?raw';
import crumbs from './crumbs.glsl?raw';
import planet from './planet.glsl?raw';
import aurora from './aurora.glsl?raw';
import ring from './ring.glsl?raw';
import solid from './solid.glsl?raw';
import views from './views.glsl?raw';

export const kiln: Skin = {
  id: 'kiln', name: 'Kiln', planet: `${views}\n${planet}`, clouds, backdrop, crumbs, solid, ring, aurora,
  light: new Vector3(-0.58, 0.56, 0.6).normalize(),
};
