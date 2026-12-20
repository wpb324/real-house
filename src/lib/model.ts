import * as THREE from 'three';
import type { FurnitureSpec, MaterialRole } from '../types';

/**
 * 对外部烘焙低模（材质名以 MAT_ 开头）按材质角色做物理 PBR 校准：
 * 压低日景下过亮的泛白反照率、消除床品/地毯的塑料高光、区分木质/陶瓷/金属反射层次；
 * Poly Haven 实景扫描模型（非 MAT_）保留原厂 PBR 校准，避免二次干涉。
 */
function calibrateBakedMaterial(material: THREE.MeshStandardMaterial, role?: MaterialRole) {
  if (!material.name.startsWith('MAT_')) return;
  if (role === 'wood') {
    material.color.multiplyScalar(0.82);
    material.roughness = Math.max(material.roughness, 0.72);
    material.metalness = Math.min(material.metalness, 0.04);
    material.envMapIntensity = 0.55;
  } else if (role === 'fabric' || role === 'accent') {
    material.color.multiplyScalar(0.88);
    material.roughness = Math.max(material.roughness, 0.94);
    material.metalness = 0;
    material.envMapIntensity = 0.32;
  } else if (role === 'stone') {
    material.roughness = Math.min(material.roughness, 0.28);
    material.metalness = Math.min(material.metalness, 0.02);
    material.envMapIntensity = 0.85;
  } else if (role === 'metal') {
    material.roughness = Math.min(Math.max(material.roughness, 0.36), 0.46);
    material.metalness = Math.max(material.metalness, 0.36);
    material.envMapIntensity = 0.9;
  } else if (!material.name.includes('Screen') && !material.name.includes('Special') && !material.name.includes('Water')) {
    material.color.multiplyScalar(0.9);
    material.roughness = Math.max(material.roughness, 0.86);
    material.metalness = Math.min(material.metalness, 0.05);
    material.envMapIntensity = 0.42;
  }
}

export function prepareFurnitureModel(source: THREE.Object3D, spec: FurnitureSpec) {
  const object = new THREE.Group();
  object.add(source.clone(true));
  object.rotation.y = spec.modelRotation ?? 0;
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  const size = bounds.getSize(new THREE.Vector3());
  if (size.toArray().some((n) => !Number.isFinite(n) || n <= 0)) throw new Error('家具模型尺寸无效');
  const scale = Math.min(spec.size[0] / size.x, spec.size[1] / size.y, spec.size[2] / size.z);
  const center = bounds.getCenter(new THREE.Vector3());
  object.scale.setScalar(scale);
  object.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  object.updateMatrixWorld(true);

  const materials = new Map<THREE.Material, { material: THREE.Material; role?: MaterialRole; color?: THREE.Color }>();
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    const clone = (sourceMaterial: THREE.Material) => {
      let entry = materials.get(sourceMaterial);
      if (!entry) {
        const cloned = sourceMaterial.clone();
        const role = spec.modelMaterials?.[sourceMaterial.name];
        if (cloned instanceof THREE.MeshStandardMaterial) {
          calibrateBakedMaterial(cloned, role);
          if (cloned.map && cloned.map.anisotropy < 4) cloned.map.anisotropy = 4;
        }
        entry = {
          material: cloned,
          role,
          color: cloned instanceof THREE.MeshStandardMaterial ? cloned.color.clone() : undefined,
        };
        materials.set(sourceMaterial, entry);
      }
      return entry.material;
    };
    node.material = Array.isArray(node.material) ? node.material.map(clone) : clone(node.material);
  });
  return { object, materials: [...materials.values()] };
}
