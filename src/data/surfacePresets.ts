/**
 * 墙面/地板材质预设（任务 C 阶段 2）。
 *
 * 占位说明：协商清单里这份数据最终放在 src/data/materials.ts（国际版所有权）；
 * 为了不阻塞双线并行，先由国内版放在独立文件，导出签名与协商清单一致。
 * 国际版接手时二选一：整体迁入 materials.ts 并删除本文件，或留在本文件维护，
 * 回复协商文档确认即可——两侧都只依赖下面的导出，迁移不影响调用方。
 */
export interface SurfacePreset {
  id: string; // 'wall-cream' / 'floor-oak' …
  surface: 'wall' | 'floor';
  name: string;
  color: string;
  rough?: number;
  /** 对应 textures.ts 要补的程序化底图种类；缺省 = 纯色 */
  texture?: 'plaster' | 'wood' | 'tile' | 'concrete';
  /**
   * Poly Haven 真实扫描贴图资产 id（public/textures/polyhaven/<id>/ 下有
   * <id>_diffuse/nor_gl/rough_1k.jpg 三通道，CC0）。全屋写实 PBR（2026-11-24）：
   * 渲染层读到本字段优先用真实贴图，color 作为 tint 相乘；缺省回退程序化底图。
   */
  photoTexture?: string;
}

/**
 * 色号全部取自 styles.ts 五套色板里 wall / floor / stone 角色的那一只，
 * 所以「挑材质」出来的墙地不会和任何风格打架；写实方向（阶段 3）在此基础上补纹理。
 */
export const surfacePresets: SurfacePreset[] = [
  // ── 墙面 ────────────────────────────────────────────────
  { id: 'wall-warmwhite', surface: 'wall', name: '暖白乳胶漆', color: '#ece7de', rough: 0.9, texture: 'plaster', photoTexture: 'beige_wall_001' },
  { id: 'wall-purewhite', surface: 'wall', name: '云白乳胶漆', color: '#f6f7f3', rough: 0.92, texture: 'plaster', photoTexture: 'beige_wall_001' },
  { id: 'wall-cream', surface: 'wall', name: '奶油白墙', color: '#f4e9da', rough: 0.9, texture: 'plaster', photoTexture: 'beige_wall_001' },
  { id: 'wall-greige', surface: 'wall', name: '清水灰墙', color: '#aaa69e', rough: 0.85, texture: 'concrete', photoTexture: 'concrete_wall_005' },
  { id: 'wall-clay', surface: 'wall', name: '赤陶墙', color: '#c57758', rough: 0.88, texture: 'plaster', photoTexture: 'plastered_wall_02' },

  // ── 地板 ────────────────────────────────────────────────
  { id: 'floor-oak', surface: 'floor', name: '原木橡木', color: '#b5a087', rough: 0.6, texture: 'wood', photoTexture: 'wood_floor' },
  { id: 'floor-ash', surface: 'floor', name: '灰白蜡木', color: '#d4c6af', rough: 0.55, texture: 'wood', photoTexture: 'wood_floor' },
  { id: 'floor-honey', surface: 'floor', name: '蜜色木地板', color: '#ddc19d', rough: 0.58, texture: 'wood', photoTexture: 'wood_floor' },
  { id: 'floor-walnut', surface: 'floor', name: '深胡桃木', color: '#6d5643', rough: 0.5, texture: 'wood', photoTexture: 'wood_floor' },
  { id: 'floor-terrazzo', surface: 'floor', name: '水磨石砖', color: '#bcb7ab', rough: 0.45, texture: 'tile', photoTexture: 'terrazzo_tiles' },
  { id: 'floor-concrete', surface: 'floor', name: '清水混凝土地', color: '#8e8d8a', rough: 0.78, texture: 'concrete', photoTexture: 'concrete_wall_005' },
];

export const surfacesByKind: Record<'wall' | 'floor', SurfacePreset[]> = {
  wall: surfacePresets.filter((p) => p.surface === 'wall'),
  floor: surfacePresets.filter((p) => p.surface === 'floor'),
};

/** 链接里出现未知 id 时返回 undefined，渲染层按「未设置」处理，跟随全屋风格 */
export const surfaceById = (id: string): SurfacePreset | undefined => surfacePresets.find((p) => p.id === id);
