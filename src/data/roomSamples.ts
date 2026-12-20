import type { RoomSample, RoomType, SampleItem, Vec2, WallSide } from '../types';
import { getSpec } from './furniture';

/** 自由摆放，position 是房间本地坐标（房间中心为原点） */
const at = (specId: string, x: number, z: number, rotationY = 0): SampleItem => ({
  specId,
  position: [x, z],
  rotationY,
});

/**
 * 贴墙摆放。along 是沿墙方向的中心偏移（north/south 为 x，west/east 为 z）。
 * 写样例时不用手算进深，避免家具扎进墙里。
 * 东西墙会转 90 度，所以进深取 size[2]，长边才是沿墙方向的 size[0]。
 */
const on = (
  size: Vec2,
  side: WallSide,
  specId: string,
  along: number,
  wallOffset = 0,
): SampleItem => {
  const [w, d] = size;
  const fd = getSpec(specId)!.size[2];
  switch (side) {
    case 'north':
      return at(specId, along, -d / 2 + fd / 2 + wallOffset, 0);
    case 'south':
      return at(specId, along, d / 2 - fd / 2 - wallOffset, Math.PI);
    case 'west':
      return at(specId, -w / 2 + fd / 2 + wallOffset, along, Math.PI / 2);
    case 'east':
      return at(specId, w / 2 - fd / 2 - wallOffset, along, -Math.PI / 2);
  }
};

const win = (wall: WallSide, offset: number, width: number, height = 1.5, sill = 0.7) => ({
  wall,
  offset,
  width,
  sill,
  height,
  kind: 'window' as const,
});
const door = (wall: WallSide, offset: number, width = 0.9) => ({
  wall,
  offset,
  width,
  sill: 0,
  height: 2.1,
  kind: 'door' as const,
});

export const roomTypes: { id: RoomType; label: string; group: string }[] = [
  { id: 'living', label: '客厅', group: '公共区' },
  { id: 'dining', label: '餐厅', group: '公共区' },
  { id: 'kitchen', label: '厨房', group: '公共区' },
  { id: 'hall', label: '过道', group: '公共区' },
  { id: 'entry', label: '玄关', group: '公共区' },
  { id: 'balcony', label: '阳台', group: '公共区' },
  { id: 'master', label: '主卧', group: '私密区' },
  { id: 'bedroom', label: '次卧', group: '私密区' },
  { id: 'kids', label: '儿童房', group: '私密区' },
  { id: 'study', label: '书房', group: '私密区' },
  { id: 'bath', label: '卫生间', group: '湿区' },
];

const L: Vec2 = [3.6, 3.6];
const LM: Vec2 = [4.6, 4.2];
const LL: Vec2 = [5.6, 4.8];
// 大尺寸户型：用户说「40 平的横厅」时，样例库里得有挨得上的那间，否则生成出来的面积永远偏小
const LML: Vec2 = [6.4, 5.0]; // living-ml 32.0㎡
const LXL: Vec2 = [7.2, 5.6]; // living-xl 40.3㎡

export const roomSamples: RoomSample[] = [
  // ── 客厅 ────────────────────────────────────────────────
  {
    id: 'living-s',
    type: 'living',
    name: '小客厅',
    blurb: '双人沙发 + 电视墙',
    size: L,
    height: 2.8,
    floorRole: 'floor',
    // 窗往西让一截：东边那段墙留给通往玄关的门
    openings: [win('south', 0.6, 1.8, 1.5, 0.5), door('west', 1.9, 0.9)],
    furniture: [
      on(L, 'south', 'sofa-2', 0),
      on(L, 'north', 'tvStand', 0),
      at('coffee-table', 0, 0.2),
      at('rug-small', 0, 0.5),
      at('plant', -1.35, 1.3),
      at('floor-lamp', 1.45, 1.05),
    ],
  },
  {
    id: 'living-m',
    type: 'living',
    name: '标准客厅',
    blurb: '三人沙发 + 单椅 + 书架',
    size: LM,
    height: 2.8,
    floorRole: 'floor',
    openings: [win('south', 1.2, 2.6, 1.6, 0.45), door('east', 1.6, 0.9)],
    furniture: [
      on(LM, 'south', 'sofa-3', -0.4),
      on(LM, 'north', 'tvStand', -0.4),
      // 电视压在电视柜上：叠放豁免这一对的碰撞，渲染时自动抬到柜面高度
      on(LM, 'north', 'tv', -0.4),
      on(LM, 'west', 'bookshelf', -0.8, 0.08),
      // 单椅让开门洞：这扇东门和餐厅的西门在同一条线上，串门就从这儿走
      on(LM, 'east', 'armchair', 1.3),
      at('coffee-table', -0.4, 0.45),
      at('side-table', 1.25, 0.2),
      at('plant-small', 1.65, 0.65),
      at('rug-large', -0.4, 0.6),
      at('floor-lamp', -1.9, 1.6),
      at('plant', 1.9, -1.6),
    ],
  },
  {
    id: 'living-l',
    type: 'living',
    name: '大客厅',
    blurb: '转角双沙发 + 餐边柜',
    size: LL,
    height: 2.8,
    floorRole: 'floor',
    openings: [win('south', 1.4, 3.4, 1.8, 0.4), door('west', 0.5, 0.95)],
    furniture: [
      on(LL, 'south', 'sofa-3', -0.8),
      // 西墙双人沙发南移 0.6m 让开西门洞：原位压住门口保留区，门洞只剩 0.50m 净宽
      on(LL, 'west', 'sofa-2', 0),
      on(LL, 'north', 'tvStand', 0.2),
      on(LL, 'north', 'sideboard-cab', -1.9),
      on(LL, 'east', 'bookshelf', 1.4),
      at('coffee-table', -0.4, 0.7),
      at('rug-large', -0.6, 0.9),
      at('plant', 2.4, -1.8),
      at('floor-lamp', -2.4, 1.9),
    ],
  },
  {
    id: 'living-ml',
    type: 'living',
    name: '中大客厅',
    blurb: '三人沙发 + 单椅 + 餐边柜',
    size: LML,
    height: 2.8,
    floorRole: 'floor',
    openings: [win('south', 0.8, 3.0, 1.7, 0.45), door('east', 1.4, 0.9)],
    furniture: [
      on(LML, 'south', 'sofa-3', -1.0),
      on(LML, 'north', 'tvStand', -1.0),
      on(LML, 'north', 'sideboard-cab', 1.4),
      on(LML, 'west', 'bookshelf', -1.2),
      // 单椅挪到南半段：东门洞在 z -1.1..-0.2，别让椅子把门堵上
      on(LML, 'east', 'armchair', 1.2),
      at('coffee-table', -1.0, 0.5),
      at('rug-large', -1.0, 0.8),
      at('plant', 2.4, -2.0),
      at('floor-lamp', -2.6, 1.9),
    ],
  },
  {
    id: 'living-xl',
    type: 'living',
    name: '大横厅',
    blurb: '三人沙发 + 单椅 + 电视墙 + 餐边柜',
    size: LXL,
    height: 3.0,
    floorRole: 'floor',
    // 长边沿 x：南窗才开得下 3.6m 的落地大窗，西门留给串门
    openings: [win('south', 1.0, 3.6, 1.8, 0.4), door('west', 1.2, 0.95)],
    furniture: [
      on(LXL, 'south', 'sofa-3', -1.4),
      on(LXL, 'north', 'tvStand', -1.4),
      on(LXL, 'north', 'sideboard-cab', 1.6),
      // 西墙整面让给门洞（z -1.6..-0.6），家具一件都不往这边靠
      on(LXL, 'east', 'armchair', 1.0),
      at('coffee-table', -1.4, 0.6),
      at('rug-large', -1.4, 1.0),
      at('plant', 2.6, 2.2),
      at('floor-lamp', -3.1, 1.9),
    ],
  },

  // ── 餐厅 ────────────────────────────────────────────────
  {
    id: 'dining-4',
    type: 'dining',
    name: '四人餐区',
    blurb: '四人桌 + 餐边柜',
    size: [3.2, 3.0],
    height: 2.8,
    floorRole: 'floor',
    openings: [win('north', 0.5, 1.8, 1.4, 0.8), door('west', 1.6, 0.9)],
    furniture: [
      at('dining-table', 0, 0),
      at('chair', -0.5, -0.95),
      at('chair', 0.5, -0.95),
      at('chair', -0.5, 0.95, Math.PI),
      at('chair', 0.5, 0.95, Math.PI),
      on([3.2, 3.0], 'east', 'sideboard-cab', 0),
      at('plant', -1.2, 1.1),
    ],
  },
  {
    id: 'dining-6',
    type: 'dining',
    name: '六人餐厅',
    blurb: '六人长桌 + 落地灯',
    size: [4.0, 3.4],
    height: 2.8,
    floorRole: 'floor',
    openings: [win('south', 0.9, 2.2, 1.6, 0.5), door('north', 2.6, 0.9)],
    furniture: [
      at('dining-table-6', 0, 0),
      at('chair', -0.6, -1.0),
      at('chair', 0.6, -1.0),
      at('chair', -0.6, 1.0, Math.PI),
      at('chair', 0.6, 1.0, Math.PI),
      at('chair', -1.5, 0, Math.PI / 2),
      at('chair', 1.5, 0, -Math.PI / 2),
      at('plant', -1.6, -1.3),
      at('floor-lamp', 1.6, -1.3),
    ],
  },
  {
    id: 'dining-m',
    type: 'dining',
    name: '长桌餐厅',
    blurb: '六人长桌 + 餐边柜',
    size: [4.0, 3.5],
    height: 2.8,
    floorRole: 'floor',
    // 西门开在北半段：南半段挨着过道的房门，别把两家门洞对在同一处
    openings: [win('south', 1.0, 2.4, 1.6, 0.45), door('west', 2.4, 0.9)],
    furniture: [
      at('dining-table-6', 0, 0),
      at('chair', -0.5, -1.0),
      at('chair', 0.5, -1.0),
      at('chair', -0.5, 1.0, Math.PI),
      at('chair', 0.5, 1.0, Math.PI),
      at('chair', -1.5, 0, Math.PI / 2),
      at('chair', 1.5, 0, -Math.PI / 2),
      on([4.0, 3.5], 'north', 'sideboard-cab', 1.2),
      at('plant', -1.6, -1.4),
      at('floor-lamp', 1.6, 1.4),
    ],
  },

  {
    id: 'dining-showroom',
    type: 'dining',
    name: '写实餐厅',
    blurb: '四人餐桌 + 餐边柜 + 新落地灯',
    size: [4.0, 3.5],
    height: 2.8,
    floorRole: 'floor',
    openings: [
      win('south', 1.0, 2.4, 1.6, 0.45),
      door('west', 1.25),
      door('north', 0.75),
    ],
    furniture: [
      at('dining-table', -0.3, 0),
      at('chair', -0.9, -0.7),
      at('chair', 0.3, -0.7),
      at('chair', -0.9, 0.7, Math.PI),
      at('chair', 0.3, 0.7, Math.PI),
      on([4.0, 3.5], 'east', 'sideboard-cab', -1.05),
      at('floor-lamp', 1.79, 0.9),
      at('plant', -1.6, -1.4),
    ],
  },

  // ── 厨房 ────────────────────────────────────────────────
  {
    id: 'kitchen-l',
    type: 'kitchen',
    name: '一字型厨房',
    blurb: '单排橱柜 + 冰箱 + 洗衣机',
    size: [3.2, 2.0],
    height: 2.8,
    floorRole: 'stone',
    openings: [win('south', 0.6, 1.4, 0.9, 0.95), door('east', 0.45, 0.85)],
    furniture: [
      on([3.2, 2.0], 'south', 'counter-kit', -0.5),
      on([3.2, 2.0], 'south', 'fridge', 1.15),
      on([3.2, 2.0], 'north', 'counter-kit', 0.6),
      on([3.2, 2.0], 'north', 'washer', -1.25),
    ],
  },
  {
    id: 'kitchen-u',
    type: 'kitchen',
    name: 'L 型厨房',
    blurb: '转角橱柜 + 双冰箱位',
    size: [3.6, 2.6],
    height: 2.8,
    floorRole: 'stone',
    // 东门洞往北挪开冰箱：原位置被东南角冰箱压住门口保留区，门洞只剩 0.40m 净宽
    openings: [win('south', 0.6, 1.6, 0.9, 0.95), door('east', 1.0, 0.85)],
    furniture: [
      on([3.6, 2.6], 'south', 'counter-kit', -0.4),
      on([3.6, 2.6], 'south', 'fridge', 1.3),
      // 北墙东段留出来：三居室里儿童房就从这儿开门，别让橱柜把门堵死
      on([3.6, 2.6], 'north', 'counter-s', 0),
      on([3.6, 2.6], 'north', 'washer', -0.75),
      on([3.6, 2.6], 'west', 'counter-s', -0.7),
    ],
  },

  // ── 卫生间 ──────────────────────────────────────────────
  {
    id: 'bath-s',
    type: 'bath',
    name: '标准卫生间',
    blurb: '淋浴 + 马桶 + 洗手台',
    size: [2.4, 1.9],
    height: 2.8,
    floorRole: 'stone',
    openings: [win('north', 0.7, 0.9, 0.9, 1.4), door('south', 0.8, 0.8)],
    furniture: [
      on([2.4, 1.9], 'west', 'shower', -0.45),
      on([2.4, 1.9], 'north', 'toilet', 0.75),
      on([2.4, 1.9], 'east', 'vanity', 0.5),
      at('rug-small', -0.2, 0.4),
    ],
  },
  {
    id: 'bath-m',
    type: 'bath',
    name: '主卧卫生间',
    blurb: '浴缸 + 淋浴 + 双台盆位',
    size: [3.0, 2.2],
    height: 2.8,
    floorRole: 'stone',
    openings: [win('north', 1.0, 1.0, 0.9, 1.5), door('west', 0.4, 0.8)],
    furniture: [
      on([3.0, 2.2], 'south', 'bathtub', -0.5),
      on([3.0, 2.2], 'north', 'vanity', 0.8),
      // 马桶东移出西门洞的 0.45m 保留区：原位离西墙只有 0.39m，门洞只剩 0.48m 净宽
      on([3.0, 2.2], 'north', 'toilet', -0.6),
      on([3.0, 2.2], 'east', 'shower', -0.1),
      on([3.0, 2.2], 'west', 'mirror', 0.6),
    ],
  },

  // ── 主卧 ────────────────────────────────────────────────
  {
    id: 'master-s',
    type: 'master',
    name: '小主卧',
    blurb: '1.8 米床 + 衣柜 + 边柜',
    size: [3.6, 3.4],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 0.4, 1.8, 1.6, 0.5), door('south', 2.45, 0.85)],
    furniture: [
      on([3.6, 3.4], 'north', 'bed-18', 0.2),
      on([3.6, 3.4], 'west', 'wardrobe', -0.8),
      on([3.6, 3.4], 'east', 'sideboard-cab', 0.7),
      at('plant', -1.4, 1.35),
      at('floor-lamp', -0.9, 1.4),
      at('rug-small', 0.4, 1.1),
    ],
  },
  {
    id: 'master-m',
    type: 'master',
    name: '带书桌主卧',
    blurb: '1.8 米床 + 衣柜 + 靠窗书桌',
    size: [4.2, 3.8],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 0.6, 1.6, 1.6, 0.5), door('east', 2.6, 0.85)],
    furniture: [
      on([4.2, 3.8], 'north', 'bed-18', 0.4),
      on([4.2, 3.8], 'west', 'wardrobe', -0.9),
      on([4.2, 3.8], 'east', 'sideboard-cab', -1.2),
      on([4.2, 3.8], 'south', 'desk', -1.0),
      at('chair', -1.0, 0.95),
      at('plant', 1.7, 1.4),
      at('rug-small', 0.6, 1.2),
    ],
  },
  {
    id: 'master-l',
    type: 'master',
    name: '大主卧',
    blurb: '1.8 米床 + 衣柜 + 靠窗书桌',
    size: [5.0, 4.0],
    height: 2.8,
    floorRole: 'wood',
    // 书桌和窗都在南墙东段；衣柜占西墙北段，西门洞就开在南段，进门不撞柜门
    openings: [win('south', 2.9, 2.0, 1.6, 0.5), door('west', 2.4, 0.85)],
    furniture: [
      on([5.0, 4.0], 'north', 'bed-18', 0),
      on([5.0, 4.0], 'west', 'wardrobe', -1.1),
      on([5.0, 4.0], 'east', 'sideboard-cab', -1.2),
      on([5.0, 4.0], 'south', 'desk', 1.2),
      at('chair', 1.2, 0.95),
      at('rug-small', 0, 1.0),
      at('floor-lamp', -1.6, 1.5),
      at('plant', -0.1, 1.6),
    ],
  },

  {
    id: 'master-showroom',
    type: 'master',
    name: '写实主卧',
    blurb: '1.8 米床 + 衣柜 + 靠窗书桌',
    size: [5.0, 4.0],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 2.9, 2.0, 1.6, 0.5), door('south', 0.75)],
    furniture: [
      on([5.0, 4.0], 'north', 'bed-18', 0.2),
      on([5.0, 4.0], 'west', 'wardrobe', -1.2),
      on([5.0, 4.0], 'east', 'sideboard-cab', -0.7),
      on([5.0, 4.0], 'south', 'desk', 1.2),
      at('chair', 1.2, 1.1, Math.PI),
      at('rug-small', 0.2, 1.0),
      at('floor-lamp', -1.65, 0.9),
      at('plant', 1.8, 0.85),
    ],
  },

  // ── 次卧 / 儿童房 / 书房 ────────────────────────────────
  {
    id: 'bedroom-s',
    type: 'bedroom',
    name: '次卧',
    blurb: '1.5 米床 + 书桌 + 书架',
    size: [3.2, 3.0],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 0.9, 1.6, 1.5, 0.5), door('west', 0.4, 0.85)],
    furniture: [
      // 1.5 米真实床的床体加长，床整体靠东，给西门和南窗留出通道。
      on([3.2, 3.0], 'north', 'bed-15', -0.25),
      on([3.2, 3.0], 'east', 'wardrobe', -0.6),
      on([3.2, 3.0], 'south', 'desk', 0.75),
      at('chair', 0.75, 0.5),
      on([3.2, 3.0], 'west', 'bookshelf', 0.5),
    ],
  },
  {
    id: 'bedroom-m',
    type: 'bedroom',
    name: '大次卧',
    blurb: '1.5 米床 + 靠窗书桌 + 衣柜',
    size: [4.0, 3.0],
    height: 2.8,
    floorRole: 'wood',
    // 床挪到北墙东段，西墙这一侧整面留空，进门的走道才不会被床尾堵住
    openings: [win('south', 0.5, 1.8, 1.5, 0.5), door('west', 0.3, 0.85)],
    furniture: [
      on([4.0, 3.0], 'north', 'bed-15', 0.6),
      on([4.0, 3.0], 'east', 'wardrobe', -0.7),
      on([4.0, 3.0], 'south', 'desk', -1.2),
      at('chair', -1.2, 0.8),
      at('floor-lamp', 1.45, 1.15),
      at('plant', 0.8, 1.15),
    ],
  },
  {
    id: 'kids-s',
    type: 'kids',
    name: '儿童房',
    blurb: '1.2 米床 + 学习桌 + 书架',
    size: [3.0, 2.8],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 0.8, 1.5, 1.4, 0.5), door('east', 1.8, 0.85)],
    furniture: [
      // 1.2 米真实儿童床的床尾更长，向南让开书桌。
      on([3.0, 2.8], 'north', 'bed-12', -0.65),
      on([3.0, 2.8], 'east', 'wardrobe', -0.6),
      // 带书架书桌比平书桌窄 0.4m，桌子连同椅子西移，给东门留出净宽。
      on([3.0, 2.8], 'south', 'desk-study', 0.5),
      at('chair', 0.5, 0.5),
      on([3.0, 2.8], 'north', 'bookshelf', 0.45),
      at('rug-small', 0.4, -0.4),
    ],
  },
  {
    id: 'kids-m',
    type: 'kids',
    name: '大儿童房',
    blurb: '1.2 米床 + 学习桌 + 游戏垫',
    size: [3.6, 3.0],
    height: 2.8,
    floorRole: 'wood',
    // 衣柜占东墙北段，东门就开在南段，进门不会被柜门挡住
    openings: [win('south', 0.4, 1.6, 1.4, 0.5), door('east', 2.0, 0.85)],
    furniture: [
      on([3.6, 3.0], 'north', 'bed-12', -0.9),
      on([3.6, 3.0], 'east', 'wardrobe', -0.4),
      on([3.6, 3.0], 'south', 'desk', 0.5),
      at('chair', 0.5, 0.5),
      on([3.6, 3.0], 'north', 'bookshelf', 0.75),
      at('rug-small', -0.2, 0.6),
      at('plant', -1.4, 0.9),
    ],
  },
  {
    id: 'study-s',
    type: 'study',
    name: '小书房',
    blurb: '书桌 + 双面书架 + 边几',
    size: [3.0, 2.8],
    height: 2.8,
    floorRole: 'wood',
    // 书架都让到南半段，西窗和东门各留一段实墙，光进得来、门也开得出
    openings: [win('west', 0.35, 1.2, 1.5, 0.6), door('east', 1.6, 0.85)],
    furniture: [
      on([3.0, 2.8], 'north', 'desk', 0),
      at('chair', 0, -0.5, Math.PI),
      on([3.0, 2.8], 'west', 'bookshelf', 0.8),
      on([3.0, 2.8], 'east', 'bookshelf', -0.6),
      at('side-table', 0.7, 1.0),
      at('floor-lamp', -0.75, 1.1),
    ],
  },
  {
    id: 'study-m',
    type: 'study',
    name: '书房',
    blurb: '书桌 + 双面书架 + 单椅',
    size: [3.4, 3.0],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('west', 0.6, 1.6, 1.5, 0.6), door('east', 0.5, 0.85)],
    furniture: [
      on([3.4, 3.0], 'north', 'desk-study', 0),
      at('chair', 0, -0.5, Math.PI),
      on([3.4, 3.0], 'west', 'bookshelf', 0.6),
      on([3.4, 3.0], 'east', 'bookshelf', 0.6),
      on([3.4, 3.0], 'south', 'armchair', 0),
      at('side-table', 0.8, 1.1),
      at('floor-lamp', -1.4, -1.1),
    ],
  },

  // ── 过道 ────────────────────────────────────────────────
  // 不设门洞：门由整户拼装时按邻墙自动开。采光窗放长墙高处，
  // 两端短墙留实，几条过道并排接起来时中间还能开门。
  {
    id: 'hall-s',
    type: 'hall',
    name: '短过道',
    blurb: '把玄关和几间房门接起来',
    size: [2.8, 1.4],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 0.95, 0.7, 0.8, 1.4)],
    furniture: [at('rug-small', 0, 0.05), at('plant-small', 1.05, -0.35)],
  },
  {
    id: 'hall-m',
    type: 'hall',
    name: '过道',
    blurb: '一条走廊串起卧室和卫生间',
    size: [4.8, 1.4],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 1.25, 0.7, 0.8, 1.4)],
    furniture: [at('rug-small', -1.2, 0.05), at('rug-small', 1.2, 0.05), at('plant-small', 2.05, -0.35)],
  },
  {
    id: 'hall-l',
    type: 'hall',
    name: '长走廊',
    blurb: '一路把几间卧室都串上',
    size: [7.2, 1.4],
    height: 2.8,
    floorRole: 'wood',
    openings: [win('south', 2.45, 0.7, 0.8, 1.4)],
    furniture: [
      at('rug-small', -2.4, 0.05),
      at('rug-small', 0, 0.05),
      at('rug-small', 2.4, 0.05),
      at('plant-small', 3.15, -0.35),
    ],
  },

  // ── 阳台 / 玄关 ─────────────────────────────────────────
  {
    id: 'balcony-l',
    type: 'balcony',
    name: '生活阳台',
    blurb: '洗衣机 + 单人座椅 + 绿植',
    size: [3.6, 1.6],
    height: 2.8,
    floorRole: 'stone',
    openings: [win('south', 0.6, 2.4, 1.4, 0.6), door('north', 1.3, 0.8)],
    furniture: [
      on([3.6, 1.6], 'west', 'washer', 0),
      on([3.6, 1.6], 'east', 'plant', -0.4),
      at('side-table', 0.2, 0.3),
      at('chair', -0.4, 0.5, Math.PI),
      at('plant-small', 1.4, 0.5),
    ],
  },
  {
    id: 'balcony-s',
    type: 'balcony',
    name: '观景阳台',
    blurb: '两把椅子看出去',
    size: [2.4, 1.5],
    height: 2.8,
    floorRole: 'stone',
    openings: [win('south', 0.4, 1.6, 1.5, 0.4), door('north', 0.8, 0.8)],
    furniture: [
      at('chair', -0.6, 0.2, Math.PI),
      at('side-table', 0.1, 0.2),
      at('plant', 0.85, -0.35),
    ],
  },
  {
    id: 'entry-m',
    type: 'entry',
    name: '玄关',
    blurb: '鞋柜 + 穿衣镜 + 地垫',
    size: [2.2, 1.5],
    height: 2.8,
    floorRole: 'stone',
    // 窗和鞋柜都放在外墙一侧：朝屋里的北墙得留出来，跟客厅/餐厅之间才好开门
    openings: [door('south', 0.6, 0.95), win('east', 0.5, 0.7, 1.0, 1.4)],
    furniture: [
      on([2.2, 1.5], 'east', 'sideboard-cab', 0.05),
      on([2.2, 1.5], 'west', 'mirror', 0.3),
      at('rug-small', -0.05, 0.2),
      at('plant-small', -0.85, -0.4),
    ],
  },
];

export const getSample = (id: string) => roomSamples.find((s) => s.id === id);

export const samplesByType = (t: RoomType) => roomSamples.filter((s) => s.type === t);

export const areaOf = (s: RoomSample) => s.size[0] * s.size[1];
