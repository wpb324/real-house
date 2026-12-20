import type { MaterialRole } from '../types';

/**
 * 材质卡数据：一件家具的某个表面可以换成哪种料。
 * 只做数据，卡片界面和 FurnitureMesh 的消费由界面侧接；存储仍然只写 colorOverride，不新增字段。
 */
export interface MaterialPreset {
  id: string;
  role: MaterialRole;
  name: string;
  color: string;
  rough?: number;
  metal?: number;
  grain?: 'wood' | 'fabric' | 'stone' | null;
  photoTexture?: string;
}

/**
 * 色号全部取自 styles.ts 那五套色板里对应角色的那一只，所以「换风格」和「挑材质」不会互相打架：
 * 材质只是给同一个角色补上质感和一个更贴近实物的说法。
 */
export const materialPresets: MaterialPreset[] = [
  // ── 木饰面 ──────────────────────────────────────────────
  { id: 'wood-oak', role: 'wood', name: '灰橡木', color: '#917254', rough: 0.62, metal: 0.02, grain: 'wood', photoTexture: 'white_oak_veneer' },
  { id: 'wood-ash', role: 'wood', name: '白蜡木', color: '#bc9165', rough: 0.58, metal: 0.02, grain: 'wood', photoTexture: 'ash_veneer' },
  { id: 'wood-teak', role: 'wood', name: '奶咖柚木', color: '#c79a68', rough: 0.66, metal: 0.01, grain: 'wood', photoTexture: 'white_oak_veneer' },
  { id: 'wood-walnut', role: 'wood', name: '烟熏胡桃', color: '#6f4f38', rough: 0.48, metal: 0.05, grain: 'wood', photoTexture: 'black_walnut_veneer_01' },
  { id: 'wood-maple', role: 'wood', name: '蜜糖枫木', color: '#c18d56', rough: 0.6, metal: 0.02, grain: 'wood', photoTexture: 'white_oak_veneer' },

  // ── 主布料 ──────────────────────────────────────────────
  { id: 'fabric-linen', role: 'fabric', name: '亚麻橄榄', color: '#8a8b78', rough: 0.95, metal: 0, grain: 'fabric', photoTexture: 'knitted_fleece' },
  { id: 'fabric-cotton', role: 'fabric', name: '雾蓝棉麻', color: '#7f949e', rough: 0.92, metal: 0, grain: 'fabric', photoTexture: 'knitted_fleece' },
  { id: 'fabric-flannel', role: 'fabric', name: '驼色绒布', color: '#d5c0ab', rough: 0.88, metal: 0, grain: 'fabric', photoTexture: 'knitted_fleece' },
  { id: 'fabric-burlap', role: 'fabric', name: '粗麻灰褐', color: '#8a7f74', rough: 0.97, metal: 0, grain: 'fabric', photoTexture: 'wool_boucle' },
  { id: 'fabric-velvet', role: 'fabric', name: '薄荷天鹅绒', color: '#6db297', rough: 0.82, metal: 0, grain: 'fabric', photoTexture: 'knitted_fleece' },

  // ── 点缀色（靠垫、毯子、小件）────────────────────────────
  { id: 'accent-clay', role: 'accent', name: '灰米陶', color: '#a69782', rough: 0.55, metal: 0.02, grain: null, photoTexture: 'knitted_fleece' },
  { id: 'accent-indigo', role: 'accent', name: '靛蓝釉', color: '#567987', rough: 0.35, metal: 0.04, grain: null, photoTexture: 'knitted_fleece' },
  { id: 'accent-terracotta', role: 'accent', name: '赤陶', color: '#c57758', rough: 0.6, metal: 0.01, grain: null, photoTexture: 'knitted_fleece' },
  { id: 'accent-rust', role: 'accent', name: '铁锈红', color: '#a8552f', rough: 0.5, metal: 0.03, grain: null, photoTexture: 'knitted_fleece' },
  { id: 'accent-coral', role: 'accent', name: '珊瑚粉', color: '#d06f67', rough: 0.45, metal: 0.02, grain: null, photoTexture: 'knitted_fleece' },

  // ── 金属 ────────────────────────────────────────────────
  { id: 'metal-iron', role: 'metal', name: '哑光黑铁', color: '#4c4943', rough: 0.42, metal: 0.9, grain: null, photoTexture: 'metal_plate' },
  { id: 'metal-steel', role: 'metal', name: '拉丝钢', color: '#4e5559', rough: 0.3, metal: 1, grain: null, photoTexture: 'metal_plate' },
  { id: 'metal-alu', role: 'metal', name: '烤黑铝', color: '#3f4245', rough: 0.5, metal: 0.82, grain: null, photoTexture: 'metal_plate' },
  { id: 'metal-bronze', role: 'metal', name: '古铜', color: '#665e55', rough: 0.35, metal: 0.95, grain: null, photoTexture: 'metal_plate' },
  { id: 'metal-graphite', role: 'metal', name: '石墨灰钢', color: '#504c48', rough: 0.28, metal: 1, grain: null, photoTexture: 'metal_plate' },

  // ── 石材 ────────────────────────────────────────────────
  { id: 'stone-terrazzo', role: 'stone', name: '水磨石', color: '#bcb7ab', rough: 0.55, metal: 0.02, grain: 'stone' },
  { id: 'stone-soap', role: 'stone', name: '皂灰岩', color: '#c2cdca', rough: 0.6, metal: 0.01, grain: 'stone' },
  { id: 'stone-marble', role: 'stone', name: '奶白大理石', color: '#d3c7b7', rough: 0.34, metal: 0.03, grain: 'stone' },
  { id: 'stone-concrete', role: 'stone', name: '清水混凝土', color: '#8e8d8a', rough: 0.78, metal: 0, grain: 'stone' },
  { id: 'stone-travertine', role: 'stone', name: '洞石', color: '#cec3b1', rough: 0.7, metal: 0, grain: 'stone' },

  // ── 绿植 ────────────────────────────────────────────────
  { id: 'green-fiddle', role: 'green', name: '琴叶榕', color: '#65725b', rough: 0.85, metal: 0, grain: null },
  { id: 'green-monstera', role: 'green', name: '龟背竹', color: '#6a8274', rough: 0.8, metal: 0, grain: null },
  { id: 'green-olive', role: 'green', name: '橄榄枝', color: '#7a8869', rough: 0.82, metal: 0, grain: null },
  { id: 'green-moss', role: 'green', name: '深绿苔藓', color: '#4c6b4f', rough: 0.9, metal: 0, grain: null },
  { id: 'green-eucalyptus', role: 'green', name: '尤加利', color: '#618d6c', rough: 0.78, metal: 0, grain: null },
];

/** 家具 spec 的 roles 直接拿来查候选；wall / floor / fabricAlt 走风格色板，不在材质卡里 */
const cardedRoles: MaterialRole[] = ['wood', 'fabric', 'accent', 'metal', 'stone', 'green'];

export const materialsByRole: Record<string, MaterialPreset[]> = Object.fromEntries(
  cardedRoles.map((role) => [role, materialPresets.filter((m) => m.role === role)]),
);

export const materialById = (id: string): MaterialPreset | undefined =>
  materialPresets.find((m) => m.id === id);

const defaultFurniturePhotos: Partial<Record<MaterialRole, string>> = {
  wood: 'white_oak_veneer',
  fabric: 'knitted_fleece',
  fabricAlt: 'knitted_fleece',
  accent: 'knitted_fleece',
  metal: 'metal_plate',
};

export const furniturePhotoTexture = (role: MaterialRole, color: string): string | undefined => {
  const normalized = color.toLowerCase();
  const exact = materialPresets.find((m) => m.role === role && m.color.toLowerCase() === normalized);
  return exact?.photoTexture ?? defaultFurniturePhotos[role];
};
