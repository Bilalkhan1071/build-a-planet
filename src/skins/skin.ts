import type { Vector3 } from 'three';

/**
 * A skin is everything about how the world looks. The simulation only supplies
 * plain fields (height, green, ice, wet, rain, prints), so new skins such as
 * Overprint or Lamplight can be added without touching it.
 */
export interface Skin {
  id: string;
  name: string;
  /** GLSL bodies. The renderer prepends the shared uniforms and lookups. */
  planet: string;
  clouds: string;
  backdrop: string;
  crumbs: string;
  /** Animals and rocks. */
  solid: string;
  ring: string;
  aurora: string;
  /** Direction towards the main light, in room space. */
  light: Vector3;
}
