import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const geoCache = new Map<string, THREE.BufferGeometry>();

/**
 * 圆角盒：半径按最小边夹住，薄板（门皮、玻璃、书页）自动退回普通盒。
 * 墙体和家具都用它，所以缓存放这儿共用一份显存。
 */
export function rbox(w: number, h: number, d: number, r: number) {
  const rad = Math.min(r, Math.min(w, h, d) / 2 - 0.001);
  const key = `b${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${rad.toFixed(3)}`;
  let g = geoCache.get(key);
  if (!g) {
    g = rad > 0.006 ? new RoundedBoxGeometry(w, h, d, 2, rad) : new THREE.BoxGeometry(w, h, d);
    geoCache.set(key, g);
  }
  return g;
}

const sphereCache = new Map<string, THREE.SphereGeometry>();

/** 单位球：靠 mesh.scale 拉成叶片、果实、花器，一份几何能变出所有圆滚滚的零件 */
export function sphere(segments = 16) {
  const key = `s${segments}`;
  let g = sphereCache.get(key);
  if (!g) {
    g = new THREE.SphereGeometry(1, segments, segments);
    sphereCache.set(key, g);
  }
  return g;
}
