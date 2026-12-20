/**
 * 三层结构，从粗到细：
 *   房间样例 RoomSample  —— 一个「成品房间」：占地尺寸 + 门窗 + 预置家具
 *   已放置模块 PlacedModule —— 样例被摆到画布上的某个位置
 *   家具实例 PlacedItem   —— 模块内部的家具，坐标是房间本地坐标系
 *
 * 「户型」= 一组 PlacedModule 的排布结果，不是预设。
 * 预设的整套户型（houseTemplates）本质上只是一份模块排布快照。
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type WallSide = 'north' | 'south' | 'east' | 'west';

/** 墙上的洞口（窗 / 门）。offset 从该墙起点沿墙方向量，单位米。 */
export interface Opening {
  wall: WallSide;
  offset: number;
  width: number;
  /** 洞口底边离地高度；门为 0 */
  sill: number;
  height: number;
  kind: 'window' | 'door';
}

export type RoomType =
  | 'living'
  | 'dining'
  | 'kitchen'
  | 'hall'
  | 'bath'
  | 'master'
  | 'bedroom'
  | 'kids'
  | 'study'
  | 'balcony'
  | 'entry';

/** 家具表面在风格预设里对应的角色，切风格时按角色换色 */
export type MaterialRole =
  | 'wood'
  | 'fabric'
  | 'fabricAlt'
  | 'accent'
  | 'metal'
  | 'stone'
  | 'green'
  | 'wall'
  | 'floor';

export type FurnitureCategory =
  | 'seating'
  | 'table'
  | 'storage'
  | 'bed'
  | 'lighting'
  | 'decor'
  | 'fixture';

/** 程序几何也用于外部模型加载期间的占位。 */
export type PrimitiveKind =
  | 'sofa'
  | 'armchair'
  | 'chair'
  | 'diningTable'
  | 'coffeeTable'
  | 'sideTable'
  | 'sideboard'
  | 'wardrobe'
  | 'bookshelf'
  | 'bed'
  | 'floorLamp'
  | 'rug'
  | 'plant'
  | 'tvStand'
  | 'tv'
  | 'desk'
  | 'counter'
  | 'fridge'
  | 'toilet'
  | 'vanity'
  | 'shower'
  | 'bathtub'
  | 'washer'
  | 'mirror';

export interface FurnitureSpec {
  id: string;
  name: string;
  category: FurnitureCategory;
  /** 包围盒 宽(x) × 高(y) × 深(z)，单位米，原点在底面中心 */
  size: Vec3;
  primitive: PrimitiveKind;
  model?: string;
  modelRotation?: number;
  modelMaterials?: Record<string, MaterialRole>;
  /** 该家具会用到哪些材质角色，供换色面板列出 */
  roles: MaterialRole[];
  /** 必须靠墙摆放 */
  needsWall?: boolean;
  /** 可以叠放在这些家具（spec id）上面：压上去时自动抬到柜面高度，并豁免这一对的碰撞 */
  stacksOn?: string[];
  keywords: string[];
}

/** 样例里的预置家具，position 是房间本地坐标（房间中心为原点） */
export interface SampleItem {
  specId: string;
  position: Vec2;
  rotationY: number;
}

export interface RoomSample {
  id: string;
  type: RoomType;
  name: string;
  blurb: string;
  /** 占地 宽(x) × 深(z)，单位米 */
  size: Vec2;
  height: number;
  floorRole: MaterialRole;
  openings: Opening[];
  furniture: SampleItem[];
}

/** 渲染用的「本地房间」，由样例解出，几何层只认这个 */
export interface RoomSpec {
  id: string;
  type: RoomType;
  name: string;
  size: Vec2;
  height: number;
  openings: Opening[];
  floorRole: MaterialRole;
}

export interface PlacedModule {
  id: string;
  sampleId: string;
  /** 模块中心在画布上的世界坐标 */
  x: number;
  z: number;
  /** 只能是 90 度的整数倍 */
  rotationY: number;
  /** 本间墙面/地板用的 surfacePreset id；未设置的面试跟随全屋风格色板 */
  finishes?: { wall?: string; floor?: string };
}

export interface PlacedItem {
  /** 实例 id */
  id: string;
  moduleId: string;
  specId: string;
  /** 房间本地坐标，底面中心 */
  position: Vec3;
  rotationY: number;
  /** 覆盖某个材质角色的颜色 */
  colorOverride?: Partial<Record<MaterialRole, string>>;
}

/** 风格预设：一套调色板 + 光照氛围 */
export interface StylePreset {
  id: string;
  name: string;
  enName: string;
  blurb: string;
  palette: Record<MaterialRole, string>;
  mood: {
    sky: string;
    ground: string;
    sun: string;
    sunIntensity: number;
    exposure: number;
    /** 场景底色，和墙面拉开明暗对比，让模型像摆在展台上的娃娃屋 */
    bg: string;
    base: string;
  };
}

/** 整套户型模板 = 一组模块排布 */
export interface HouseTemplate {
  id: string;
  name: string;
  tagline: string;
  modules: { sampleId: string; x: number; z: number; rotationY: number }[];
}
